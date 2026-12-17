import type { DatasetManifestResponse, SliceManifestItem } from '@local-bi/contracts';
import type { DuckDbWorkerEngine } from './duckdb-worker-engine.ts';
import { AnalyticsEngineError } from './errors.ts';
import { verifySliceSha256 } from './integrity.ts';
import { planSliceLoadWaves } from './manifest-loader.ts';
import type { SliceCacheKey, SliceCacheStore, SliceCacheTier } from './slice-cache.ts';

export type WaveLoaderPhase =
  | 'idle'
  | 'loading_wave1'
  | 'wave1_ready'
  | 'loading_wave2'
  | 'ready'
  | 'error'
  | 'purged';

export interface SliceLoaderProgress {
  readonly phase: WaveLoaderPhase;
  readonly cacheTier: SliceCacheTier | null;
  readonly dataVersion: string | null;
  readonly permHash: string | null;
  readonly loadedSlices: readonly string[];
  readonly cacheHits: readonly string[];
  readonly cacheMisses: readonly string[];
  readonly failedSlices: readonly string[];
  readonly manifest: DatasetManifestResponse | null;
  readonly policyRevisionStale?: boolean;
}

export interface WaveSliceLoaderOptions {
  readonly engine: DuckDbWorkerEngine;
  readonly cache: SliceCacheStore;
  readonly fetchImpl?: typeof fetch;
  readonly onProgress?: (progress: SliceLoaderProgress) => void;
}

export interface LoadManifestAndWavesOptions {
  readonly manifestUrl?: string;
  readonly signal?: AbortSignal;
  readonly loadWave2InBackground?: boolean;
  readonly prioritySliceNames?: readonly string[];
  readonly wave2DelayStrategy?: 'microtask' | 'idle';
}

function scheduleIdleBackgroundTask(
  task: () => void,
  timeoutMs = 150,
): () => void {
  const g = globalThis as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };

  if (typeof g.requestIdleCallback === 'function') {
    const handle = g.requestIdleCallback(task, { timeout: timeoutMs });
    return () => {
      if (typeof g.cancelIdleCallback === 'function') {
        g.cancelIdleCallback(handle);
      }
    };
  }
  let cancelled = false;
  queueMicrotask(() => {
    if (!cancelled) {
      task();
    }
  });
  return () => {
    cancelled = true;
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertValidManifest(raw: unknown): asserts raw is DatasetManifestResponse {
  if (!isPlainRecord(raw)) {
    throw new AnalyticsEngineError('SLICE_FETCH_FAILED', 'Dataset manifest must be a JSON object');
  }
  if (
    typeof raw.domainId !== 'string' ||
    raw.domainId.length === 0 ||
    typeof raw.dataVersion !== 'string' ||
    raw.dataVersion.length === 0 ||
    typeof raw.permHash !== 'string' ||
    raw.permHash.length === 0 ||
    !Array.isArray(raw.slices)
  ) {
    throw new AnalyticsEngineError('SLICE_FETCH_FAILED', 'Dataset manifest is missing required fields');
  }

  for (const slice of raw.slices) {
    if (
      !isPlainRecord(slice) ||
      typeof slice.name !== 'string' ||
      slice.name.length === 0 ||
      (slice.wave !== 1 && slice.wave !== 2) ||
      typeof slice.sha256 !== 'string' ||
      typeof slice.url !== 'string' ||
      slice.url.length === 0 ||
      (slice.format !== 'parquet' && slice.format !== 'json')
    ) {
      throw new AnalyticsEngineError(
        'SLICE_FETCH_FAILED',
        `Invalid slice entry in dataset manifest: ${JSON.stringify(slice)}`,
      );
    }
  }
}

function validateManifest(raw: unknown): DatasetManifestResponse {
  assertValidManifest(raw);
  return raw;
}

function linkAbortSignals(
  externalSignal: AbortSignal | undefined,
  internalController: AbortController,
): () => void {
  if (!externalSignal) {
    return () => {};
  }
  if (externalSignal.aborted) {
    internalController.abort(externalSignal.reason);
    return () => {};
  }
  const onAbort = (): void => {
    internalController.abort(externalSignal.reason);
  };
  externalSignal.addEventListener('abort', onAbort, { once: true });
  return () => {
    externalSignal.removeEventListener('abort', onAbort);
  };
}

export class WaveSliceLoader {
  private readonly engine: DuckDbWorkerEngine;
  private readonly cache: SliceCacheStore;
  private readonly fetchImpl: typeof fetch;
  private readonly onProgress?: (progress: SliceLoaderProgress) => void;

  private runEpoch = 0;
  private phase: WaveLoaderPhase = 'idle';
  private cacheTier: SliceCacheTier | null = null;
  private activeManifest: DatasetManifestResponse | null = null;
  private abortController: AbortController | null = null;
  private cleanupExternalAbort: (() => void) | null = null;
  private cancelWave2Schedule: (() => void) | null = null;
  private wave2Promise: Promise<void> | null = null;
  private policyRevisionStale = false;
  private manifestCacheByUrl = new Map<
    string,
    { readonly etag: string; readonly manifest: DatasetManifestResponse }
  >();

  private readonly loadedSlices = new Set<string>();
  private readonly cacheHits = new Set<string>();
  private readonly cacheMisses = new Set<string>();
  private readonly failedSlices = new Set<string>();
  private readonly inFlightSlices = new Map<string, Promise<boolean>>();

  constructor(options: WaveSliceLoaderOptions) {
    this.engine = options.engine;
    this.cache = options.cache;
    this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.onProgress = options.onProgress;
  }

  getProgress(): SliceLoaderProgress {
    return {
      phase: this.phase,
      cacheTier: this.cacheTier,
      dataVersion: this.activeManifest?.dataVersion ?? null,
      permHash: this.activeManifest?.permHash ?? null,
      loadedSlices: Array.from(this.loadedSlices),
      cacheHits: Array.from(this.cacheHits),
      cacheMisses: Array.from(this.cacheMisses),
      failedSlices: Array.from(this.failedSlices),
      manifest: this.activeManifest,
      ...(this.policyRevisionStale ? { policyRevisionStale: true } : {}),
    };
  }

  private emitProgress(): void {
    this.onProgress?.(this.getProgress());
  }

  private isPurged(): boolean {
    return this.phase === 'purged';
  }

  private assertActiveRun(expectedEpoch: number, signal?: AbortSignal): void {
    if (this.isPurged() || expectedEpoch !== this.runEpoch || this.engine.isTerminated()) {
      throw new AnalyticsEngineError('ENGINE_TERMINATED', 'Slice loader has been purged');
    }
    if (signal?.aborted) {
      throw new AnalyticsEngineError('QUERY_ABORTED', 'Slice load aborted');
    }
  }

  private async loadSingleSlice(
    slice: SliceManifestItem,
    manifest: DatasetManifestResponse,
    expectedEpoch: number,
    signal?: AbortSignal,
  ): Promise<boolean> {
    this.assertActiveRun(expectedEpoch, signal);

    if (this.loadedSlices.has(slice.name)) {
      return true;
    }

    const existing = this.inFlightSlices.get(slice.name);
    if (existing) {
      return existing;
    }

    const promise = (async () => {
      try {
        this.assertActiveRun(expectedEpoch, signal);

        const key: SliceCacheKey = {
          domainId: manifest.domainId,
          dataVersion: manifest.dataVersion,
          permHash: manifest.permHash,
          sliceName: slice.name,
          format: slice.format,
        };

        let bytes = await this.cache.get(key, slice.sha256);
        this.assertActiveRun(expectedEpoch, signal);

        if (bytes !== null) {
          this.cacheHits.add(slice.name);
          this.cacheTier = this.cache.activeTier();
        } else {
          this.cacheMisses.add(slice.name);
          const response = await this.fetchImpl(
            slice.url,
            signal ? { signal, credentials: 'include' } : { credentials: 'include' },
          );
          this.assertActiveRun(expectedEpoch, signal);

          if (response.status !== 200) {
            if (response.status === 409) {
              let stalePayload: { code?: unknown; action?: unknown } | null = null;
              try {
                stalePayload = (await response.json()) as { code?: unknown; action?: unknown };
              } catch {
                stalePayload = null;
              }
              if (
                stalePayload?.code === 'POLICY_REVISION_STALE' ||
                stalePayload?.action === 'RELOAD_POLICY'
              ) {
                this.policyRevisionStale = true;
                throw new AnalyticsEngineError(
                  'POLICY_REVISION_STALE',
                  `Slice "${slice.name}" requires policy hot-reload (HTTP 409)`,
                );
              }
            }
            throw new AnalyticsEngineError(
              'SLICE_FETCH_FAILED',
              `Failed to fetch slice "${slice.name}": HTTP ${response.status}`,
            );
          }

          const buffer = await response.arrayBuffer();
          this.assertActiveRun(expectedEpoch, signal);

          bytes = new Uint8Array(buffer);
          await verifySliceSha256(bytes, slice.sha256, slice.name);
          this.assertActiveRun(expectedEpoch, signal);

          this.cacheTier = await this.cache.put(key, bytes, slice.sha256);
          this.assertActiveRun(expectedEpoch, signal);
        }

        if (slice.format === 'parquet') {
          await this.engine.registerParquetSlice(slice.name, bytes);
          this.assertActiveRun(expectedEpoch, signal);
        }

        this.failedSlices.delete(slice.name);
        this.loadedSlices.add(slice.name);
        this.emitProgress();
        return true;
      } catch (err) {
        if (this.phase !== 'purged' && expectedEpoch === this.runEpoch) {
          this.failedSlices.add(slice.name);
          this.emitProgress();
        }
        throw err;
      } finally {
        this.inFlightSlices.delete(slice.name);
      }
    })();

    this.inFlightSlices.set(slice.name, promise);
    return promise;
  }

  async loadManifestAndWaves(
    options: LoadManifestAndWavesOptions = {},
  ): Promise<SliceLoaderProgress> {
    if (this.phase === 'purged' || this.engine.isTerminated()) {
      throw new AnalyticsEngineError('ENGINE_TERMINATED', 'Slice loader has been purged');
    }

    const manifestUrl = options.manifestUrl ?? '/api/datasets/manifest?format=parquet';
    const loadWave2InBackground = options.loadWave2InBackground !== false;
    const wave2DelayStrategy = options.wave2DelayStrategy ?? 'microtask';

    this.cancelWave2Schedule?.();
    this.cancelWave2Schedule = null;
    this.cleanupExternalAbort?.();
    this.abortController?.abort();

    const controller = new AbortController();
    this.abortController = controller;
    this.cleanupExternalAbort = linkAbortSignals(options.signal, controller);

    const expectedEpoch = ++this.runEpoch;
    this.loadedSlices.clear();
    this.cacheHits.clear();
    this.cacheMisses.clear();
    this.failedSlices.clear();
    this.inFlightSlices.clear();
    this.wave2Promise = null;
    this.policyRevisionStale = false;

    try {
      this.assertActiveRun(expectedEpoch, controller.signal);

      const cachedManifestEntry = this.manifestCacheByUrl.get(manifestUrl);
      const requestHeaders: Record<string, string> | undefined = cachedManifestEntry
        ? { 'If-None-Match': cachedManifestEntry.etag }
        : undefined;
      const response = await this.fetchImpl(manifestUrl, {
        signal: controller.signal,
        credentials: 'include',
        ...(requestHeaders ? { headers: requestHeaders } : {}),
      });
      this.assertActiveRun(expectedEpoch, controller.signal);

      let manifest: DatasetManifestResponse;
      if (response.status === 304 && cachedManifestEntry) {
        manifest = cachedManifestEntry.manifest;
      } else {
        if (response.status !== 200) {
          throw new AnalyticsEngineError(
            'SLICE_FETCH_FAILED',
            `Failed to load dataset manifest: HTTP ${response.status}`,
          );
        }

        const rawJson = (await response.json()) as unknown;
        manifest = validateManifest(rawJson);
        const responseEtag = response.headers?.get?.('etag');
        if (responseEtag) {
          this.manifestCacheByUrl.set(manifestUrl, { etag: responseEtag, manifest });
        }
      }
      this.activeManifest = manifest;

      const waves = planSliceLoadWaves(manifest, {
        prioritySliceNames: options.prioritySliceNames,
      });
      await this.engine.init();
      this.assertActiveRun(expectedEpoch, controller.signal);

      this.phase = 'loading_wave1';
      this.emitProgress();

      await Promise.all(
        waves.wave1.map((slice) =>
          this.loadSingleSlice(slice, manifest, expectedEpoch, controller.signal),
        ),
      );
      this.assertActiveRun(expectedEpoch, controller.signal);

      if (waves.wave2.length === 0) {
        this.phase = 'ready';
        this.emitProgress();
        return this.getProgress();
      }

      this.phase = 'wave1_ready';
      this.emitProgress();

      const runWave2 = async (): Promise<void> => {
        if (this.isPurged() || expectedEpoch !== this.runEpoch || controller.signal.aborted) {
          return;
        }
        this.phase = 'loading_wave2';
        this.emitProgress();
        try {
          await Promise.all(
            waves.wave2.map((slice) =>
              this.loadSingleSlice(slice, manifest, expectedEpoch, controller.signal),
            ),
          );
          if (!this.isPurged() && expectedEpoch === this.runEpoch) {
            this.phase = 'ready';
            this.emitProgress();
          }
        } catch (err) {
          if (!this.isPurged() && expectedEpoch === this.runEpoch) {
            this.phase = 'error';
            this.emitProgress();
          }
          throw err;
        }
      };

      if (loadWave2InBackground) {
        if (wave2DelayStrategy === 'idle') {
          this.wave2Promise = new Promise<void>((resolve) => {
            const onAbort = () => {
              this.cancelWave2Schedule?.();
              this.cancelWave2Schedule = null;
              resolve();
            };
            if (controller.signal.aborted) {
              resolve();
              return;
            }
            controller.signal.addEventListener('abort', onAbort, { once: true });
            this.cancelWave2Schedule = scheduleIdleBackgroundTask(() => {
              controller.signal.removeEventListener('abort', onAbort);
              this.cancelWave2Schedule = null;
              void runWave2()
                .catch(() => {})
                .finally(resolve);
            });
          });
        } else {
          this.wave2Promise = Promise.resolve()
            .then(() => runWave2())
            .catch(() => {});
        }
      } else {
        await runWave2();
      }

      return this.getProgress();
    } catch (err) {
      if (!this.isPurged() && expectedEpoch === this.runEpoch) {
        this.phase = 'error';
        this.emitProgress();
      }
      throw err;
    }
  }

  async ensureSlice(sliceName: string, signal?: AbortSignal): Promise<boolean> {
    if (this.phase === 'purged' || this.engine.isTerminated()) {
      throw new AnalyticsEngineError('ENGINE_TERMINATED', 'Slice loader has been purged');
    }
    if (signal?.aborted) {
      throw new AnalyticsEngineError('QUERY_ABORTED', 'ensureSlice aborted');
    }
    if (this.loadedSlices.has(sliceName)) {
      return true;
    }

    const inFlight = this.inFlightSlices.get(sliceName);
    if (inFlight) {
      return inFlight;
    }

    const manifest = this.activeManifest;
    if (!manifest) {
      return false;
    }
    const slice = manifest.slices.find((s) => s.name === sliceName);
    if (!slice) {
      return false;
    }

    return this.loadSingleSlice(slice, manifest, this.runEpoch, signal ?? this.abortController?.signal);
  }

  async ensureSlices(
    sliceNames: readonly string[],
    signal?: AbortSignal,
  ): Promise<readonly boolean[]> {
    return Promise.all(sliceNames.map((name) => this.ensureSlice(name, signal)));
  }

  async waitForWave2(): Promise<void> {
    if (this.wave2Promise) {
      await this.wave2Promise;
    }
  }

  async abortAndPurge(): Promise<void> {
    this.runEpoch += 1;
    this.phase = 'purged';

    this.cancelWave2Schedule?.();
    this.cancelWave2Schedule = null;
    this.cleanupExternalAbort?.();
    this.cleanupExternalAbort = null;
    this.abortController?.abort();
    this.abortController = null;

    this.inFlightSlices.clear();
    this.loadedSlices.clear();
    this.cacheHits.clear();
    this.cacheMisses.clear();
    this.failedSlices.clear();
    this.manifestCacheByUrl.clear();
    this.activeManifest = null;
    this.cacheTier = null;

    try {
      await this.engine.terminate();
    } finally {
      await this.cache.close();
      await this.cache.purgeAll();
      this.emitProgress();
    }
  }
}
