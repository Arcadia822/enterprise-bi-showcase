import { AnalyticsEngineError } from './errors.ts';
import { verifySliceSha256 } from './integrity.ts';

export const DEFAULT_OPFS_CACHE_DIR = 'analytics-cache';
export const DEFAULT_INDEXEDDB_CACHE_NAME = 'local_bi_slice_cache';
const INDEXEDDB_STORE_NAME = 'slices';
const DEFAULT_MAX_MEMORY_ENTRIES = 32;

export type SliceCacheTier = 'opfs' | 'indexeddb' | 'memory';

export interface SliceCacheKey {
  readonly domainId: string;
  readonly dataVersion: string;
  readonly permHash: string;
  readonly sliceName: string;
  readonly format: 'parquet' | 'json';
}

export interface SliceCacheStore {
  readonly activeTier: () => SliceCacheTier;
  get(key: SliceCacheKey, expectedSha256: string): Promise<Uint8Array | null>;
  put(key: SliceCacheKey, bytes: Uint8Array, expectedSha256: string): Promise<SliceCacheTier>;
  purgeAll(): Promise<void>;
  close(): Promise<void>;
}

export interface OpfsFileWritableLike {
  write(data: Uint8Array | ArrayBuffer): Promise<void>;
  close(): Promise<void>;
}

export interface OpfsFileLike {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface OpfsFileHandleLike {
  getFile(): Promise<OpfsFileLike>;
  createWritable(): Promise<OpfsFileWritableLike>;
}

export interface OpfsDirectoryHandleLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry?(name: string, options?: { recursive?: boolean }): Promise<void>;
}

export interface IDBRequestLike<T = unknown> {
  readonly result: T;
  readonly error: unknown;
  onsuccess: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface IDBOpenRequestLike<T = IDBDatabaseLike> extends IDBRequestLike<T> {
  onupgradeneeded: ((event: unknown) => void) | null;
  onblocked: ((event: unknown) => void) | null;
}

export interface IDBObjectStoreLike {
  get(key: string): IDBRequestLike<unknown>;
  put(value: unknown, key?: string): IDBRequestLike<unknown>;
  delete(key: string): IDBRequestLike<unknown>;
  clear(): IDBRequestLike<unknown>;
}

export interface IDBTransactionLike {
  readonly error?: unknown;
  objectStore(name: string): IDBObjectStoreLike;
  oncomplete: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onabort: ((event: unknown) => void) | null;
}

export interface IDBDatabaseLike {
  readonly objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string): unknown;
  transaction(storeNames: string | string[], mode?: 'readonly' | 'readwrite'): IDBTransactionLike;
  close(): void;
  onversionchange: ((event: unknown) => void) | null;
}

export interface IDBFactoryLike {
  open(name: string, version?: number): IDBOpenRequestLike<IDBDatabaseLike>;
  deleteDatabase(name: string): IDBOpenRequestLike<unknown>;
}

export interface TieredSliceCacheOptions {
  readonly opfsRootGetter?: () => Promise<OpfsDirectoryHandleLike>;
  readonly opfsCacheDir?: string;
  readonly indexedDbFactory?: IDBFactoryLike;
  readonly indexedDbName?: string;
  readonly maxMemoryEntries?: number;
  readonly preferredTier?: SliceCacheTier;
}

const KEY_SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;

function validateKeySegment(segment: string, fieldName: string): string {
  if (
    typeof segment !== 'string' ||
    segment.length === 0 ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('..') ||
    !KEY_SEGMENT_PATTERN.test(segment)
  ) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      `Invalid cache key segment "${fieldName}": "${String(segment)}"`,
    );
  }
  return segment;
}

function buildValidatedKey(
  key: SliceCacheKey,
  cacheDir: string,
): {
  readonly segments: readonly [string, string, string, string];
  readonly fileName: string;
  readonly fullPath: string;
} {
  const dir = validateKeySegment(cacheDir, 'opfsCacheDir');
  const domainId = validateKeySegment(key.domainId, 'domainId');
  const dataVersion = validateKeySegment(key.dataVersion, 'dataVersion');
  const permHash = validateKeySegment(key.permHash, 'permHash');
  const sliceName = validateKeySegment(key.sliceName, 'sliceName');
  if (key.format !== 'parquet' && key.format !== 'json') {
    throw new AnalyticsEngineError('INVALID_QUERY', `Unsupported cache format "${String(key.format)}"`);
  }
  const fileName = `${sliceName}.${key.format}`;
  const fullPath = `${dir}/${domainId}/${dataVersion}/${permHash}/${fileName}`;
  return {
    segments: [dir, domainId, dataVersion, permHash],
    fileName,
    fullPath,
  };
}

function isNotFoundError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'NotFoundError'
  );
}

function toUint8Array(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    const copy = new Uint8Array(value.byteLength);
    copy.set(value);
    return copy;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value.slice(0));
  }
  if (ArrayBuffer.isView(value)) {
    const copy = new Uint8Array(value.byteLength);
    copy.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return copy;
  }
  return null;
}

function awaitIdbRequest<T>(request: IDBRequestLike<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function awaitIdbTransaction(tx: IDBTransactionLike): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function createTieredSliceCache(options: TieredSliceCacheOptions = {}): SliceCacheStore {
  const opfsCacheDir = validateKeySegment(
    options.opfsCacheDir ?? DEFAULT_OPFS_CACHE_DIR,
    'opfsCacheDir',
  );
  const indexedDbName = options.indexedDbName ?? DEFAULT_INDEXEDDB_CACHE_NAME;
  const maxMemoryEntries = Math.max(1, options.maxMemoryEntries ?? DEFAULT_MAX_MEMORY_ENTRIES);
  const initialTier: SliceCacheTier = options.preferredTier ?? 'opfs';

  let currentTier: SliceCacheTier = initialTier;
  let purgeEpoch = 0;
  let openDb: IDBDatabaseLike | null = null;
  let openDbPromise: Promise<IDBDatabaseLike> | null = null;
  const memoryCache = new Map<string, Uint8Array>();

  const assertSamePurgeEpoch = (expectedEpoch: number): void => {
    if (purgeEpoch !== expectedEpoch) {
      throw new AnalyticsEngineError(
        'ENGINE_TERMINATED',
        'Slice cache was purged during storage operation',
      );
    }
  };

  const getOpfsRoot = async (): Promise<OpfsDirectoryHandleLike> => {
    if (options.opfsRootGetter) {
      return options.opfsRootGetter();
    }
    const storage = (globalThis as { navigator?: { storage?: { getDirectory?: () => Promise<OpfsDirectoryHandleLike> } } }).navigator?.storage;
    if (!storage || typeof storage.getDirectory !== 'function') {
      throw new AnalyticsEngineError('CACHE_UNAVAILABLE', 'OPFS storage.getDirectory is unavailable');
    }
    return storage.getDirectory();
  };

  const getIdbFactory = (): IDBFactoryLike | null => {
    if (options.indexedDbFactory) {
      return options.indexedDbFactory;
    }
    const idb = (globalThis as { indexedDB?: IDBFactoryLike }).indexedDB;
    return idb ?? null;
  };

  const closeIdbConnection = async (): Promise<void> => {
    const pending = openDbPromise;
    openDbPromise = null;
    if (openDb) {
      try {
        openDb.close();
      } catch {}
      openDb = null;
    } else if (pending) {
      try {
        const db = await pending;
        db.close();
      } catch {}
    }
  };

  const getOpenIdb = async (): Promise<IDBDatabaseLike> => {
    if (openDb) {
      return openDb;
    }
    if (openDbPromise) {
      return openDbPromise;
    }
    const factory = getIdbFactory();
    if (!factory || typeof factory.open !== 'function') {
      throw new AnalyticsEngineError('CACHE_UNAVAILABLE', 'IndexedDB is unavailable');
    }

    openDbPromise = new Promise<IDBDatabaseLike>((resolve, reject) => {
      let req: IDBOpenRequestLike<IDBDatabaseLike>;
      try {
        req = factory.open(indexedDbName, 1);
      } catch (err) {
        openDbPromise = null;
        reject(err);
        return;
      }

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(INDEXEDDB_STORE_NAME)) {
          db.createObjectStore(INDEXEDDB_STORE_NAME);
        }
      };

      req.onblocked = () => {
        openDbPromise = null;
        reject(new AnalyticsEngineError('CACHE_UNAVAILABLE', 'IndexedDB open blocked'));
      };

      req.onerror = () => {
        openDbPromise = null;
        reject(req.error ?? new AnalyticsEngineError('CACHE_UNAVAILABLE', 'IndexedDB open failed'));
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {}
          if (openDb === db) {
            openDb = null;
          }
          openDbPromise = null;
        };
        openDb = db;
        openDbPromise = null;
        resolve(db);
      };
    });

    return openDbPromise;
  };

  const opfsGet = async (
    segments: readonly [string, string, string, string],
    fileName: string,
  ): Promise<Uint8Array | null> => {
    const root = await getOpfsRoot();
    let dir = root;
    try {
      for (const seg of segments) {
        dir = await dir.getDirectoryHandle(seg, { create: false });
      }
      const fileHandle = await dir.getFileHandle(fileName, { create: false });
      const file = await fileHandle.getFile();
      const buffer = await file.arrayBuffer();
      return new Uint8Array(buffer);
    } catch (err) {
      if (isNotFoundError(err)) {
        return null;
      }
      throw err;
    }
  };

  const opfsPut = async (
    segments: readonly [string, string, string, string],
    fileName: string,
    bytes: Uint8Array,
    expectedEpoch: number,
  ): Promise<void> => {
    const root = await getOpfsRoot();
    assertSamePurgeEpoch(expectedEpoch);
    let dir = root;
    for (const seg of segments) {
      dir = await dir.getDirectoryHandle(seg, { create: true });
      assertSamePurgeEpoch(expectedEpoch);
    }
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    assertSamePurgeEpoch(expectedEpoch);
    const writable = await fileHandle.createWritable();
    let committed = false;
    try {
      assertSamePurgeEpoch(expectedEpoch);
      await writable.write(bytes);
      assertSamePurgeEpoch(expectedEpoch);
      await writable.close();
      committed = true;
    } finally {
      if (!committed) {
        try {
          await (writable as { abort?: () => Promise<void> }).abort?.();
        } catch {}
      }
    }
    if (purgeEpoch !== expectedEpoch) {
      await opfsDelete(segments, fileName);
      assertSamePurgeEpoch(expectedEpoch);
    }
  };

  const opfsDelete = async (
    segments: readonly [string, string, string, string],
    fileName: string,
  ): Promise<void> => {
    try {
      const root = await getOpfsRoot();
      let dir = root;
      for (const seg of segments) {
        dir = await dir.getDirectoryHandle(seg, { create: false });
      }
      if (typeof dir.removeEntry === 'function') {
        await dir.removeEntry(fileName, { recursive: false });
      }
    } catch {}
  };

  const idbGet = async (fullPath: string, expectedEpoch: number): Promise<Uint8Array | null> => {
    const db = await getOpenIdb();
    assertSamePurgeEpoch(expectedEpoch);
    const tx = db.transaction(INDEXEDDB_STORE_NAME, 'readonly');
    const store = tx.objectStore(INDEXEDDB_STORE_NAME);
    const result = await awaitIdbRequest(store.get(fullPath));
    assertSamePurgeEpoch(expectedEpoch);
    if (result === undefined || result === null) {
      return null;
    }
    const bytes = toUint8Array(result);
    if (bytes === null) {
      await idbDelete(fullPath);
      return null;
    }
    return bytes;
  };

  const idbPut = async (
    fullPath: string,
    bytes: Uint8Array,
    expectedEpoch: number,
  ): Promise<void> => {
    const db = await getOpenIdb();
    assertSamePurgeEpoch(expectedEpoch);
    const tx = db.transaction(INDEXEDDB_STORE_NAME, 'readwrite');
    const store = tx.objectStore(INDEXEDDB_STORE_NAME);
    const txDone = awaitIdbTransaction(tx);
    await awaitIdbRequest(store.put(bytes, fullPath));
    await txDone;
    if (purgeEpoch !== expectedEpoch) {
      await idbDelete(fullPath);
      assertSamePurgeEpoch(expectedEpoch);
    }
  };

  const idbDelete = async (fullPath: string): Promise<void> => {
    try {
      const db = await getOpenIdb();
      const tx = db.transaction(INDEXEDDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(INDEXEDDB_STORE_NAME);
      const txDone = awaitIdbTransaction(tx);
      await awaitIdbRequest(store.delete(fullPath));
      await txDone;
    } catch {}
  };

  const memoryGet = (fullPath: string): Uint8Array | null => {
    const existing = memoryCache.get(fullPath);
    if (!existing) {
      return null;
    }
    memoryCache.delete(fullPath);
    memoryCache.set(fullPath, existing);
    const copy = new Uint8Array(existing.byteLength);
    copy.set(existing);
    return copy;
  };

  const memoryPut = (fullPath: string, bytes: Uint8Array): void => {
    if (memoryCache.has(fullPath)) {
      memoryCache.delete(fullPath);
    } else if (memoryCache.size >= maxMemoryEntries) {
      const oldest = memoryCache.keys().next().value;
      if (oldest !== undefined) {
        memoryCache.delete(oldest);
      }
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    memoryCache.set(fullPath, copy);
  };

  return {
    activeTier: () => currentTier,

    async get(key: SliceCacheKey, expectedSha256: string): Promise<Uint8Array | null> {
      const startEpoch = purgeEpoch;
      const { segments, fileName, fullPath } = buildValidatedKey(key, opfsCacheDir);

      let rawBytes: Uint8Array | null = null;
      let hitTier: SliceCacheTier = currentTier;

      if (currentTier === 'opfs') {
        try {
          rawBytes = await opfsGet(segments, fileName);
          if (purgeEpoch !== startEpoch) {
            return null;
          }
          hitTier = 'opfs';
        } catch {
          if (purgeEpoch !== startEpoch) {
            return null;
          }
          currentTier = 'indexeddb';
        }
      }

      if (rawBytes === null && currentTier === 'indexeddb') {
        try {
          rawBytes = await idbGet(fullPath, startEpoch);
          if (purgeEpoch !== startEpoch) {
            return null;
          }
          hitTier = 'indexeddb';
        } catch {
          if (purgeEpoch !== startEpoch) {
            return null;
          }
          currentTier = 'memory';
        }
      }

      if (rawBytes === null && currentTier === 'memory') {
        rawBytes = memoryGet(fullPath);
        hitTier = 'memory';
      }

      if (rawBytes === null || purgeEpoch !== startEpoch) {
        return null;
      }

      try {
        await verifySliceSha256(rawBytes, expectedSha256, key.sliceName);
        if (purgeEpoch !== startEpoch) {
          return null;
        }
        return rawBytes;
      } catch (err) {
        if (purgeEpoch !== startEpoch) {
          return null;
        }
        if (err instanceof AnalyticsEngineError && err.code === 'INTEGRITY_MISMATCH') {
          if (hitTier === 'opfs') {
            await opfsDelete(segments, fileName);
          } else if (hitTier === 'indexeddb') {
            await idbDelete(fullPath);
          } else {
            memoryCache.delete(fullPath);
          }
          return null;
        }
        throw err;
      }
    },

    async put(
      key: SliceCacheKey,
      bytes: Uint8Array,
      expectedSha256: string,
    ): Promise<SliceCacheTier> {
      const startEpoch = purgeEpoch;
      await verifySliceSha256(bytes, expectedSha256, key.sliceName);
      assertSamePurgeEpoch(startEpoch);

      const { segments, fileName, fullPath } = buildValidatedKey(key, opfsCacheDir);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);

      if (currentTier === 'opfs') {
        try {
          await opfsPut(segments, fileName, copy, startEpoch);
          assertSamePurgeEpoch(startEpoch);
          return 'opfs';
        } catch (err) {
          assertSamePurgeEpoch(startEpoch);
          if (err instanceof AnalyticsEngineError && err.code === 'ENGINE_TERMINATED') {
            throw err;
          }
          currentTier = 'indexeddb';
        }
      }

      if (currentTier === 'indexeddb') {
        try {
          await idbPut(fullPath, copy, startEpoch);
          assertSamePurgeEpoch(startEpoch);
          return 'indexeddb';
        } catch (err) {
          assertSamePurgeEpoch(startEpoch);
          if (err instanceof AnalyticsEngineError && err.code === 'ENGINE_TERMINATED') {
            throw err;
          }
          currentTier = 'memory';
        }
      }

      assertSamePurgeEpoch(startEpoch);
      memoryPut(fullPath, copy);
      return 'memory';
    },

    async purgeAll(): Promise<void> {
      purgeEpoch += 1;
      memoryCache.clear();

      try {
        const root = await getOpfsRoot();
        if (typeof root.removeEntry === 'function') {
          await root.removeEntry(opfsCacheDir, { recursive: true });
        }
      } catch {}

      if (openDb || openDbPromise) {
        try {
          const db = await getOpenIdb();
          const tx = db.transaction(INDEXEDDB_STORE_NAME, 'readwrite');
          const store = tx.objectStore(INDEXEDDB_STORE_NAME);
          const txDone = awaitIdbTransaction(tx);
          await awaitIdbRequest(store.clear());
          await txDone;
        } catch {}
      }

      await closeIdbConnection();

      const factory = getIdbFactory();
      if (factory && typeof factory.deleteDatabase === 'function') {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = (): void => {
            if (settled) {
              return;
            }
            settled = true;
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(finish, 250);
          try {
            const req = factory.deleteDatabase(indexedDbName);
            req.onsuccess = finish;
            req.onerror = finish;
            req.onblocked = finish;
          } catch {
            finish();
          }
        });
      }

      currentTier = initialTier;
    },

    async close(): Promise<void> {
      await closeIdbConnection();
    },
  };
}
