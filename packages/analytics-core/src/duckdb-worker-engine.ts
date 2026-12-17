import { AnalyticsEngineError } from './errors.ts';
import { normalizeDuckDbListParams } from './query-compiler.ts';

export interface DuckDbBundleSpec {
  readonly mainModule: string;
  readonly mainWorker: string;
  readonly pthreadWorker?: string | null;
}

export interface DuckDbBundleMap {
  readonly mvp: DuckDbBundleSpec;
  readonly eh?: DuckDbBundleSpec;
  readonly coi?: DuckDbBundleSpec;
}

export interface WorkerLike {
  terminate(): void;
}

export interface ArrowFieldLike {
  readonly name: string;
}

export interface ArrowTableLike {
  readonly schema: {
    readonly fields: readonly ArrowFieldLike[];
  };
  toArray(): readonly unknown[];
}

export interface DuckDbPreparedStatementLike {
  query(...params: unknown[]): Promise<ArrowTableLike>;
  close(): Promise<void>;
}

export interface DuckDbConnectionLike {
  query(text: string): Promise<ArrowTableLike>;
  prepare(text: string): Promise<DuckDbPreparedStatementLike>;
  close(): Promise<void>;
}

export interface AsyncDuckDbLike {
  instantiate(mainModuleURL: string, pthreadWorkerURL?: string | null): Promise<unknown>;
  open(config: { query?: { castBigIntToDouble?: boolean } }): Promise<void>;
  connect(): Promise<DuckDbConnectionLike>;
  registerFileBuffer(name: string, buffer: Uint8Array): Promise<void>;
  terminate(): Promise<void>;
}

export interface DuckDbWasmModuleLike {
  readonly AsyncDuckDB: new (logger: unknown, worker: unknown) => AsyncDuckDbLike;
  readonly VoidLogger?: new () => unknown;
  readonly ConsoleLogger?: new (level?: number) => unknown;
}

export interface DuckDbQueryOptions {
  readonly signal?: AbortSignal;
  readonly queryKey?: string;
}

export interface DuckDbQueryResult<TRow = Record<string, unknown>> {
  readonly rows: readonly TRow[];
  readonly rowCount: number;
  readonly latencyMs: number;
  readonly columns: readonly string[];
}

export interface DuckDbEngineOptions {
  readonly bundles?: DuckDbBundleMap | DuckDbBundleSpec;
  readonly memoryLimit?: string;
  readonly preserveInsertionOrder?: boolean;
  readonly workerFactory?: (url: string) => WorkerLike;
  readonly moduleLoader?: () => Promise<DuckDbWasmModuleLike>;
}

const SLICE_IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const MEMORY_LIMIT_PATTERN = /^\d+(MB|GB|KB)$/i;
const DEFAULT_MEMORY_LIMIT = '256MB';

let defaultDuckDbBundles: DuckDbBundleMap | null = null;

export function registerDefaultDuckDbBundles(bundles: DuckDbBundleMap | null): void {
  defaultDuckDbBundles = bundles;
}

export function getDefaultDuckDbBundles(): DuckDbBundleMap | null {
  return defaultDuckDbBundles;
}

function isBundleSpec(value: DuckDbBundleMap | DuckDbBundleSpec): value is DuckDbBundleSpec {
  return 'mainModule' in value && 'mainWorker' in value;
}

function resolveBundleMap(
  bundles: DuckDbBundleMap | DuckDbBundleSpec | undefined,
): DuckDbBundleMap | null {
  if (!bundles) {
    return defaultDuckDbBundles;
  }
  if (isBundleSpec(bundles)) {
    return { mvp: bundles };
  }
  return bundles;
}

function selectLocalBundle(bundleMap: DuckDbBundleMap | null): DuckDbBundleSpec {
  if (!bundleMap || !bundleMap.mvp?.mainModule || !bundleMap.mvp?.mainWorker) {
    throw new AnalyticsEngineError(
      'ENGINE_INIT_FAILED',
      'DuckDB-WASM local bundles are not configured',
    );
  }

  const isCrossOriginIsolated =
    Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated) &&
    typeof SharedArrayBuffer !== 'undefined';

  if (isCrossOriginIsolated && bundleMap.coi?.mainModule && bundleMap.coi?.mainWorker) {
    return bundleMap.coi;
  }
  if (bundleMap.eh?.mainModule && bundleMap.eh?.mainWorker) {
    return bundleMap.eh;
  }
  return bundleMap.mvp;
}

function validateIdentifier(name: string, label: string): string {
  if (typeof name !== 'string' || !SLICE_IDENTIFIER_PATTERN.test(name)) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Invalid ${label} identifier "${String(name)}"`);
  }
  return name;
}

function normalizeCellValue(value: unknown): unknown {
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }
  return value;
}

function extractRows<TRow>(table: ArrowTableLike): {
  readonly columns: readonly string[];
  readonly rows: readonly TRow[];
} {
  const columns = table.schema.fields.map((field) => field.name);
  const rawRows = table.toArray();
  const rows: TRow[] = [];

  for (const rawRow of rawRows) {
    const jsonRow =
      rawRow !== null &&
      typeof rawRow === 'object' &&
      'toJSON' in rawRow &&
      typeof (rawRow as { toJSON?: unknown }).toJSON === 'function'
        ? ((rawRow as { toJSON: () => Record<string, unknown> }).toJSON())
        : (rawRow as Record<string, unknown>);

    const plain: Record<string, unknown> = {};
    for (const col of columns) {
      plain[col] = normalizeCellValue(jsonRow?.[col]);
    }
    rows.push(plain as TRow);
  }

  return { columns, rows };
}

function isDispatchableWorker(worker: WorkerLike): worker is Worker {
  const candidate = worker as Partial<Worker>;
  return (
    typeof candidate.terminate === 'function' &&
    typeof candidate.postMessage === 'function' &&
    typeof candidate.addEventListener === 'function'
  );
}

export class DuckDbWorkerEngine {
  private readonly options: DuckDbEngineOptions;
  private readonly memoryLimit: string;
  private readonly preserveInsertionOrder: boolean;

  private lifecycleEpoch = 0;
  private initialized = false;
  private terminated = false;
  private initPromise: Promise<void> | null = null;
  private terminatePromise: Promise<void> | null = null;

  private worker: WorkerLike | null = null;
  private db: AsyncDuckDbLike | null = null;
  private conn: DuckDbConnectionLike | null = null;
  private pendingWorker: WorkerLike | null = null;
  private pendingDb: AsyncDuckDbLike | null = null;
  private pendingConn: DuckDbConnectionLike | null = null;

  private mutexTail: Promise<void> = Promise.resolve();
  private readonly pendingAbortRejectors = new Set<(err: AnalyticsEngineError) => void>();
  private readonly registeredViews = new Set<string>();
  private readonly viewColumnsCache = new Map<string, readonly string[]>();
  private readonly queryKeyGenerations = new Map<string, number>();

  constructor(options: DuckDbEngineOptions = {}) {
    this.options = options;
    const rawMemoryLimit = options.memoryLimit ?? DEFAULT_MEMORY_LIMIT;
    if (!MEMORY_LIMIT_PATTERN.test(rawMemoryLimit)) {
      throw new AnalyticsEngineError(
        'ENGINE_INIT_FAILED',
        `Invalid DuckDB memoryLimit "${String(rawMemoryLimit)}"`,
      );
    }
    this.memoryLimit = rawMemoryLimit;
    this.preserveInsertionOrder = options.preserveInsertionOrder === true;
  }

  isInitialized(): boolean {
    return this.initialized && !this.terminated;
  }

  isTerminated(): boolean {
    return this.terminated;
  }

  getRegisteredViews(): readonly string[] {
    return Array.from(this.registeredViews);
  }

  async init(): Promise<void> {
    if (this.terminated) {
      throw new AnalyticsEngineError('ENGINE_TERMINATED', 'DuckDB engine has been terminated');
    }
    if (this.initialized) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    const startEpoch = this.lifecycleEpoch;
    const bundle = selectLocalBundle(resolveBundleMap(this.options.bundles));

    this.initPromise = (async () => {
      let localWorker: WorkerLike | null = null;
      let localDb: AsyncDuckDbLike | null = null;
      let localConn: DuckDbConnectionLike | null = null;

      const teardownPartial = async (): Promise<void> => {
        const ownConn = this.pendingConn === localConn ? localConn : null;
        const ownDb = this.pendingDb === localDb ? localDb : null;
        const ownWorker = this.pendingWorker === localWorker ? localWorker : null;
        this.pendingConn = null;
        this.pendingDb = null;
        this.pendingWorker = null;
        localConn = null;
        localDb = null;
        localWorker = null;

        if (ownConn) {
          try {
            await ownConn.close();
          } catch {}
        }
        if (ownDb) {
          try {
            await ownDb.terminate();
          } catch {}
        }
        if (ownWorker) {
          try {
            ownWorker.terminate();
          } catch {}
        }
      };

      const ensureActiveEpoch = async (): Promise<void> => {
        if (this.terminated || startEpoch !== this.lifecycleEpoch) {
          await teardownPartial();
          throw new AnalyticsEngineError(
            'ENGINE_TERMINATED',
            'DuckDB engine was terminated during initialization',
          );
        }
      };

      try {
        if (this.options.moduleLoader) {
          const mod = await this.options.moduleLoader();
          await ensureActiveEpoch();

          if (this.options.workerFactory) {
            localWorker = this.options.workerFactory(bundle.mainWorker);
          } else {
            if (typeof Worker === 'undefined') {
              throw new AnalyticsEngineError(
                'ENGINE_INIT_FAILED',
                'Web Worker is unavailable in this environment',
              );
            }
            localWorker = new Worker(bundle.mainWorker);
          }
          this.pendingWorker = localWorker;
          await ensureActiveEpoch();

          const logger = mod.VoidLogger
            ? new mod.VoidLogger()
            : mod.ConsoleLogger
              ? new mod.ConsoleLogger()
              : { log: () => {} };

          localDb = new mod.AsyncDuckDB(logger, localWorker);
        } else {
          const wasmMod = await import('@duckdb/duckdb-wasm');
          await ensureActiveEpoch();

          let browserWorker: Worker;
          if (this.options.workerFactory) {
            const createdWorker = this.options.workerFactory(bundle.mainWorker);
            localWorker = createdWorker;
            this.pendingWorker = localWorker;
            if (!isDispatchableWorker(createdWorker)) {
              throw new AnalyticsEngineError(
                'ENGINE_INIT_FAILED',
                'Custom workerFactory must return a Web Worker when using default @duckdb/duckdb-wasm',
              );
            }
            browserWorker = createdWorker;
          } else {
            if (typeof Worker === 'undefined') {
              throw new AnalyticsEngineError(
                'ENGINE_INIT_FAILED',
                'Web Worker is unavailable in this environment',
              );
            }
            browserWorker = new Worker(bundle.mainWorker);
            localWorker = browserWorker;
            this.pendingWorker = localWorker;
          }
          await ensureActiveEpoch();

          localDb = new wasmMod.AsyncDuckDB(new wasmMod.VoidLogger(), browserWorker);
        }
        this.pendingDb = localDb;
        await localDb.instantiate(bundle.mainModule, bundle.pthreadWorker ?? null);
        await ensureActiveEpoch();

        await localDb.open({ query: { castBigIntToDouble: true } });
        await ensureActiveEpoch();

        localConn = await localDb.connect();
        this.pendingConn = localConn;
        await ensureActiveEpoch();

        await localConn.query(`SET memory_limit = '${this.memoryLimit}'`);
        if (!this.preserveInsertionOrder) {
          await localConn.query('SET preserve_insertion_order = false');
        }
        await ensureActiveEpoch();

        this.worker = localWorker;
        this.db = localDb;
        this.conn = localConn;
        this.pendingWorker = null;
        this.pendingDb = null;
        this.pendingConn = null;
        this.initialized = true;
      } catch (err) {
        await teardownPartial();
        if (err instanceof AnalyticsEngineError) {
          throw err;
        }
        throw new AnalyticsEngineError(
          'ENGINE_INIT_FAILED',
          `Failed to initialize DuckDB-WASM engine: ${err instanceof Error ? err.message : String(err)}`,
          err,
        );
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  private raceWithTermination<T>(promise: Promise<T>): Promise<T> {
    if (this.terminated) {
      return Promise.reject(
        new AnalyticsEngineError('ENGINE_TERMINATED', 'DuckDB engine has been terminated'),
      );
    }
    return new Promise<T>((resolve, reject) => {
      const onTerminate = (err: AnalyticsEngineError): void => {
        reject(err);
      };
      this.pendingAbortRejectors.add(onTerminate);
      promise.then(
        (value) => {
          this.pendingAbortRejectors.delete(onTerminate);
          resolve(value);
        },
        (err) => {
          this.pendingAbortRejectors.delete(onTerminate);
          reject(err);
        },
      );
    });
  }

  private enqueue<T>(fn: (db: AsyncDuckDbLike, conn: DuckDbConnectionLike) => Promise<T>): Promise<T> {
    if (this.terminated) {
      return Promise.reject(
        new AnalyticsEngineError('ENGINE_TERMINATED', 'DuckDB engine has been terminated'),
      );
    }
    if (!this.initialized || !this.db || !this.conn) {
      return Promise.reject(
        new AnalyticsEngineError('ENGINE_INIT_FAILED', 'DuckDB engine is not initialized'),
      );
    }

    const run = this.mutexTail.then(async () => {
      if (this.terminated || !this.db || !this.conn) {
        throw new AnalyticsEngineError('ENGINE_TERMINATED', 'DuckDB engine has been terminated');
      }
      return fn(this.db, this.conn);
    });

    this.mutexTail = run.then(
      () => undefined,
      () => undefined,
    );

    return this.raceWithTermination(run);
  }

  async registerParquetSlice(sliceName: string, bytes: Uint8Array): Promise<void> {
    const safeName = validateIdentifier(sliceName, 'sliceName');
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    await this.enqueue(async (db, conn) => {
      const fileName = `${safeName}.parquet`;
      await db.registerFileBuffer(fileName, copy);
      await conn.query(
        `CREATE OR REPLACE VIEW "${safeName}" AS SELECT * FROM read_parquet('${fileName}')`,
      );
      const describeTable = await conn.query(`DESCRIBE SELECT * FROM "${safeName}"`);
      const { rows } = extractRows<{ readonly column_name?: unknown }>(describeTable);
      const cols = rows
        .map((r) => (typeof r.column_name === 'string' ? r.column_name : null))
        .filter((c): c is string => c !== null);
      this.registeredViews.add(safeName);
      this.viewColumnsCache.set(safeName, cols);
    });
  }

  async getViewColumns(viewName: string): Promise<readonly string[]> {
    const safeName = validateIdentifier(viewName, 'viewName');
    if (this.terminated) {
      throw new AnalyticsEngineError('ENGINE_TERMINATED', 'DuckDB engine has been terminated');
    }
    const cached = this.viewColumnsCache.get(safeName);
    if (cached) {
      return cached;
    }

    return this.enqueue(async (_db, conn) => {
      const cachedInside = this.viewColumnsCache.get(safeName);
      if (cachedInside) {
        return cachedInside;
      }
      const describeTable = await conn.query(`DESCRIBE SELECT * FROM "${safeName}"`);
      const { rows } = extractRows<{ readonly column_name?: unknown }>(describeTable);
      const cols = rows
        .map((r) => (typeof r.column_name === 'string' ? r.column_name : null))
        .filter((c): c is string => c !== null);
      this.viewColumnsCache.set(safeName, cols);
      return cols;
    });
  }

  async query<TRow = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
    options: DuckDbQueryOptions = {},
  ): Promise<DuckDbQueryResult<TRow>> {
    if (this.terminated) {
      throw new AnalyticsEngineError('ENGINE_TERMINATED', 'DuckDB engine has been terminated');
    }
    if (options.signal?.aborted) {
      throw new AnalyticsEngineError('QUERY_ABORTED', 'Query aborted before execution');
    }

    const queryKey = options.queryKey;
    let queryGen: number | undefined;
    if (queryKey !== undefined) {
      queryGen = (this.queryKeyGenerations.get(queryKey) ?? 0) + 1;
      this.queryKeyGenerations.set(queryKey, queryGen);
    }

    const normalized = normalizeDuckDbListParams(sql, params);

    const assertNotAbortedOrStale = (): void => {
      if (this.terminated) {
        throw new AnalyticsEngineError('ENGINE_TERMINATED', 'DuckDB engine has been terminated');
      }
      if (options.signal?.aborted) {
        throw new AnalyticsEngineError('QUERY_ABORTED', 'Query aborted');
      }
      if (
        queryKey !== undefined &&
        queryGen !== undefined &&
        this.queryKeyGenerations.get(queryKey) !== queryGen
      ) {
        throw new AnalyticsEngineError(
          'QUERY_ABORTED',
          `Query "${queryKey}" superseded by a newer query`,
        );
      }
    };

    return this.enqueue(async (_db, conn) => {
      assertNotAbortedOrStale();

      const start = performance.now();
      let table: ArrowTableLike;
      if (normalized.params.length === 0) {
        table = await conn.query(normalized.sql);
      } else {
        const stmt = await conn.prepare(normalized.sql);
        try {
          table = await stmt.query(...normalized.params);
        } finally {
          await stmt.close();
        }
      }
      const latencyMs = Math.max(0, performance.now() - start);

      assertNotAbortedOrStale();

      const { columns, rows } = extractRows<TRow>(table);
      return {
        rows,
        rowCount: rows.length,
        latencyMs,
        columns,
      };
    });
  }

  async terminate(): Promise<void> {
    if (this.terminatePromise) {
      return this.terminatePromise;
    }

    this.terminated = true;
    this.initialized = false;
    this.lifecycleEpoch += 1;

    const termErr = new AnalyticsEngineError(
      'ENGINE_TERMINATED',
      'DuckDB engine has been terminated',
    );
    for (const rejectPending of this.pendingAbortRejectors) {
      rejectPending(termErr);
    }
    this.pendingAbortRejectors.clear();

    const connsToClose = new Set<DuckDbConnectionLike>();
    if (this.conn) connsToClose.add(this.conn);
    if (this.pendingConn) connsToClose.add(this.pendingConn);

    const dbsToTerminate = new Set<AsyncDuckDbLike>();
    if (this.db) dbsToTerminate.add(this.db);
    if (this.pendingDb) dbsToTerminate.add(this.pendingDb);

    const workersToTerminate = new Set<WorkerLike>();
    if (this.worker) workersToTerminate.add(this.worker);
    if (this.pendingWorker) workersToTerminate.add(this.pendingWorker);

    this.conn = null;
    this.db = null;
    this.worker = null;
    this.pendingConn = null;
    this.pendingDb = null;
    this.pendingWorker = null;
    this.registeredViews.clear();
    this.viewColumnsCache.clear();
    this.queryKeyGenerations.clear();

    for (const workerToTerminate of workersToTerminate) {
      try {
        workerToTerminate.terminate();
      } catch {}
    }

    const withBoundedTimeout = async (task: () => Promise<void>, timeoutMs: number): Promise<void> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          task().catch(() => undefined),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, timeoutMs);
            if (typeof (timer as { unref?: () => void })?.unref === 'function') {
              (timer as { unref: () => void }).unref();
            }
          }),
        ]);
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    };

    // After worker.terminate(), worker IPC replies (conn.close / db.terminate) will never arrive in real browsers;
    // bound cleanup so terminate() and downstream OPFS/IDB purge never deadlock.
    this.terminatePromise = (async () => {
      for (const connToClose of connsToClose) {
        await withBoundedTimeout(() => connToClose.close(), 50);
      }
      for (const dbToTerminate of dbsToTerminate) {
        await withBoundedTimeout(() => dbToTerminate.terminate(), 50);
      }
    })();

    return this.terminatePromise;
  }
}
