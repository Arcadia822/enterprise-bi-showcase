import {
  isValidAuthProviderId,
  type ApiErrorEnvelope,
  type AuthLogoutResponse,
  type AuthMockLoginResponse,
  type AuthProviderId,
  type AuthProvidersResponse,
  type AuthRefreshResponse,
  type AuthSessionResponse,
  type AuthSessionView,
  type AuthUserIdentity,
  type DeviceRevokeRequest,
  type DeviceRevokeResponse,
  type DeviceSessionsResponse,
  type DeviceVerifyDecisionRequest,
  type DeviceVerifyDecisionResponse,
  type DeviceVerifyLookupResponse,
  type HeartbeatResponse,
} from '@local-bi/contracts';

export interface AuthClientOptions {
  readonly apiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

export type FetchCurrentSessionResult =
  | {
      readonly authenticated: true;
      readonly user: AuthUserIdentity;
      readonly session: AuthSessionView;
      readonly policyRevision?: number;
      readonly accessToken?: string;
      readonly tokenType?: 'Bearer';
      readonly expiresIn?: number;
    }
  | {
      readonly authenticated: false;
      readonly purged: boolean;
      readonly code?: string;
    };

export type RefreshAccessTokenResult =
  | {
      readonly ok: true;
      readonly data: AuthRefreshResponse;
    }
  | {
      readonly ok: false;
      readonly status: number;
      readonly purged: boolean;
      readonly code?: string;
    };

export type LoginWithMockPersonaResult =
  | {
      readonly ok: true;
      readonly data: AuthMockLoginResponse;
    }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code?: string;
      readonly message?: string;
    };

export type DeviceApiResult<T> =
  | {
      readonly ok: true;
      readonly data: T;
    }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code?: string;
      readonly message?: string;
    };

export type LookupDeviceAuthorizationResult = DeviceApiResult<DeviceVerifyLookupResponse>;
export type SubmitDeviceDecisionResult = DeviceApiResult<DeviceVerifyDecisionResponse>;
export type ListDeviceSessionsResult = DeviceApiResult<DeviceSessionsResponse>;
export type RevokeDeviceSessionResult = DeviceApiResult<DeviceRevokeResponse>;

export interface FetchHeartbeatResult {
  readonly httpStatus: number;
  readonly payload: HeartbeatResponse | null;
  readonly unauthenticated: boolean;
}

export const DEFAULT_PRESERVED_LOCAL_KEYS = [
  'locale',
  'theme',
  'appearance-v3',
  'accent',
  'privacyMask',
  'privacy-mask-v1',
] as const;

export const REMEMBERED_ACCOUNT_STORAGE_KEY = 'remembered-account-v1';

const DEFAULT_INDEXEDDB_TIMEOUT_MS = 250;

export interface CacheStorageAdapter {
  keys(): Promise<readonly string[]> | readonly string[];
  delete(cacheName: string): Promise<boolean> | boolean;
}

export interface OpfsDirectoryAdapter {
  keys?: () => AsyncIterable<string> | Iterable<string>;
  entries?: () => AsyncIterable<[string, unknown]> | Iterable<[string, unknown]>;
  removeEntry(name: string, options?: { readonly recursive?: boolean }): Promise<void> | void;
}

export interface IndexedDbDeleteRequestLike {
  onsuccess: ((event?: unknown) => void) | null;
  onerror: ((event?: unknown) => void) | null;
  onblocked: ((event?: unknown) => void) | null;
}

export interface IndexedDbAdapter {
  databases?: () => Promise<readonly { readonly name?: string | null }[]>;
  deleteDatabase(name: string): IndexedDbDeleteRequestLike;
}

export interface PurgeCachesOptions {
  readonly storage?: Storage;
  readonly sessionStorage?: Storage;
  readonly preserveLocalKeys?: readonly string[];
  readonly cacheStorage?: CacheStorageAdapter | null;
  readonly getOpfsDirectory?: (() => Promise<OpfsDirectoryAdapter>) | null;
  readonly indexedDb?: IndexedDbAdapter | null;
  readonly knownIndexedDbNames?: readonly string[];
  readonly indexedDbTimeoutMs?: number;
  readonly clearCaches?: () => Promise<void> | void;
}

function resolveFetch(options?: AuthClientOptions): typeof fetch {
  const impl = options?.fetchImpl ?? globalThis.fetch;
  if (typeof impl !== 'function') {
    throw new Error('Fetch implementation is not available in this environment');
  }
  return impl;
}

function normalizeBaseUrl(apiBaseUrl?: string): string {
  if (!apiBaseUrl) {
    return '';
  }
  const trimmed = apiBaseUrl.trim().replace(/\/+$/, '');
  return trimmed === '/' ? '' : trimmed;
}

function resolveApiUrl(path: string, apiBaseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizeBaseUrl(apiBaseUrl)}${normalizedPath}`;
}

async function readJsonSafely<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function isExplicitPurgePayload(payload: Partial<ApiErrorEnvelope> | null): boolean {
  return (
    payload?.action === 'PURGE_LOCAL_CACHE' ||
    payload?.code === 'SESSION_REVOKED' ||
    payload?.code === 'PURGE_LOCAL_CACHE' ||
    payload?.code === 'KILL_SWITCH_ACTIVE'
  );
}

export function isPolicyRevisionStalePayload(payload: Partial<ApiErrorEnvelope> | null): boolean {
  return (
    payload?.code === 'POLICY_REVISION_STALE' ||
    payload?.action === 'RELOAD_POLICY'
  );
}

function isPurgeEnvelope(status: number, payload: Partial<ApiErrorEnvelope> | null): boolean {
  return status === 403 || isExplicitPurgePayload(payload);
}

function isHeartbeatPayload(value: unknown): value is HeartbeatResponse {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<HeartbeatResponse>;
  return (
    typeof candidate.ok === 'boolean' &&
    (candidate.status === 'active' ||
      candidate.status === 'revoked' ||
      candidate.status === 'epoch_mismatch') &&
    typeof candidate.permHash === 'string' &&
    typeof candidate.securityEpoch === 'number'
  );
}

export function sanitizeClientReturnTo(raw?: string | null): string {
  if (!raw) {
    return '/';
  }
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) {
    return '/';
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return '/';
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) {
    return '/';
  }
  const trimmed = raw.trim();
  const trimmedDecoded = decoded.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    !trimmedDecoded.startsWith('/') ||
    trimmedDecoded.startsWith('//') ||
    trimmedDecoded.startsWith('/\\')
  ) {
    return '/';
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost.invalid');
    const decodedParsed = new URL(trimmedDecoded, 'http://localhost.invalid');
    if (
      parsed.origin !== 'http://localhost.invalid' ||
      decodedParsed.origin !== 'http://localhost.invalid'
    ) {
      return '/';
    }
    if (parsed.pathname.startsWith('//') || decodedParsed.pathname.startsWith('//')) {
      return '/';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}

export function buildSsoLoginUrl(options: {
  readonly provider: AuthProviderId;
  readonly apiBaseUrl?: string;
  readonly returnTo?: string;
  readonly personaId?: string;
  readonly prompt?: 'consent' | 'login' | 'select_account';
}): string {
  if (!isValidAuthProviderId(options.provider)) {
    throw new Error(`Unsupported SSO provider: ${String(options.provider)}`);
  }
  const params = new URLSearchParams();
  if (options.provider === 'mock' && options.personaId) {
    params.set('persona', options.personaId);
  }
  if (options.provider !== 'mock' && options.prompt) {
    params.set('prompt', options.prompt);
  }
  if (options.returnTo !== undefined && options.returnTo !== '') {
    params.set('returnTo', sanitizeClientReturnTo(options.returnTo));
  }
  const qs = params.toString();
  const basePath = `/api/auth/${encodeURIComponent(options.provider)}/login`;
  const path = qs ? `${basePath}?${qs}` : basePath;
  return resolveApiUrl(path, options.apiBaseUrl);
}

export async function fetchAuthProviders(
  options?: AuthClientOptions,
): Promise<AuthProvidersResponse> {
  const fetchImpl = resolveFetch(options);
  const res = await fetchImpl(resolveApiUrl('/api/auth/providers', options?.apiBaseUrl), {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  const payload = await readJsonSafely<AuthProvidersResponse | ApiErrorEnvelope>(res);
  if (!res.ok || !payload || payload.ok !== true) {
    const message =
      payload && 'message' in payload && typeof payload.message === 'string'
        ? payload.message
        : `Failed to load auth providers (HTTP ${res.status})`;
    throw new Error(message);
  }
  return payload;
}

export async function fetchCurrentSession(
  options?: AuthClientOptions,
): Promise<FetchCurrentSessionResult> {
  const fetchImpl = resolveFetch(options);
  const res = await fetchImpl(resolveApiUrl('/api/auth/session', options?.apiBaseUrl), {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  const payload = await readJsonSafely<
    (AuthSessionResponse & {
      readonly accessToken?: unknown;
      readonly tokenType?: unknown;
      readonly expiresIn?: unknown;
    }) | ApiErrorEnvelope
  >(res);
  if (res.ok && payload && payload.ok === true) {
    const accessToken =
      typeof payload.accessToken === 'string' && payload.accessToken.length > 0
        ? payload.accessToken
        : undefined;
    const tokenType = payload.tokenType === 'Bearer' ? ('Bearer' as const) : undefined;
    const expiresIn =
      typeof payload.expiresIn === 'number' && Number.isFinite(payload.expiresIn)
        ? payload.expiresIn
        : undefined;
    return {
      authenticated: true,
      user: payload.user,
      session: payload.session,
      ...(typeof payload.policyRevision === 'number'
        ? { policyRevision: payload.policyRevision }
        : {}),
      ...(accessToken !== undefined ? { accessToken } : {}),
      ...(tokenType !== undefined ? { tokenType } : {}),
      ...(expiresIn !== undefined ? { expiresIn } : {}),
    };
  }
  const errorPayload = payload && payload.ok === false ? payload : null;
  return {
    authenticated: false,
    purged: isPurgeEnvelope(res.status, errorPayload),
    ...(errorPayload?.code ? { code: errorPayload.code } : {}),
  };
}

export interface SingleFlightRefresher {
  refresh(): Promise<RefreshAccessTokenResult>;
  reset(): void;
}

export function createSingleFlightRefresher(
  options?: AuthClientOptions,
  refreshFn: (options?: AuthClientOptions) => Promise<RefreshAccessTokenResult> = refreshAccessToken,
): SingleFlightRefresher {
  let inFlight: Promise<RefreshAccessTokenResult> | null = null;

  return {
    refresh(): Promise<RefreshAccessTokenResult> {
      if (inFlight) {
        return inFlight;
      }
      let rawPromise: Promise<RefreshAccessTokenResult>;
      try {
        rawPromise = Promise.resolve(refreshFn(options));
      } catch (err) {
        rawPromise = Promise.reject(err);
      }
      const tracked = rawPromise.finally(() => {
        if (inFlight === tracked) {
          inFlight = null;
        }
      });
      inFlight = tracked;
      return tracked;
    },
    reset(): void {
      inFlight = null;
    },
  };
}

export async function refreshAccessToken(
  options?: AuthClientOptions,
): Promise<RefreshAccessTokenResult> {
  const fetchImpl = resolveFetch(options);
  const res = await fetchImpl(resolveApiUrl('/api/auth/refresh', options?.apiBaseUrl), {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
  });
  const payload = await readJsonSafely<AuthRefreshResponse | ApiErrorEnvelope>(res);
  if (res.ok && payload && payload.ok === true) {
    return { ok: true, data: payload };
  }
  const errorPayload = payload && payload.ok === false ? payload : null;
  return {
    ok: false,
    status: res.status,
    purged: isPurgeEnvelope(res.status, errorPayload),
    ...(errorPayload?.code ? { code: errorPayload.code } : {}),
  };
}

async function postLoginEndpoint(
  path: string,
  body: Record<string, unknown>,
  options?: AuthClientOptions,
): Promise<LoginWithMockPersonaResult> {
  const fetchImpl = resolveFetch(options);
  const res = await fetchImpl(resolveApiUrl(path, options?.apiBaseUrl), {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const payload = await readJsonSafely<AuthMockLoginResponse | ApiErrorEnvelope>(res);
  if (res.ok && payload && payload.ok === true) {
    return { ok: true, data: payload };
  }
  const errorPayload = payload && payload.ok === false ? payload : null;
  return {
    ok: false,
    status: res.status,
    ...(errorPayload?.code ? { code: errorPayload.code } : {}),
    ...(errorPayload?.message ? { message: errorPayload.message } : {}),
  };
}

export async function loginWithMockPersona(
  personaId: string,
  returnTo?: string,
  options?: AuthClientOptions,
): Promise<LoginWithMockPersonaResult> {
  return postLoginEndpoint(
    '/api/auth/mock/login',
    {
      personaId,
      ...(returnTo !== undefined ? { returnTo: sanitizeClientReturnTo(returnTo) } : {}),
    },
    options,
  );
}

async function requestDeviceEndpoint<T extends { readonly ok: true }>(
  path: string,
  init: RequestInit,
  options?: AuthClientOptions,
): Promise<DeviceApiResult<T>> {
  const fetchImpl = resolveFetch(options);
  const res = await fetchImpl(resolveApiUrl(path, options?.apiBaseUrl), {
    ...init,
    credentials: 'include',
    cache: 'no-store',
  });
  const payload = await readJsonSafely<
    T | ApiErrorEnvelope | { readonly error?: string; readonly error_description?: string }
  >(res);
  if (res.ok && payload && 'ok' in payload && payload.ok === true) {
    return { ok: true, data: payload };
  }
  const errorPayload =
    payload && 'ok' in payload && payload.ok === false ? (payload as Partial<ApiErrorEnvelope>) : null;
  const rfcError =
    payload && 'error' in payload && typeof payload.error === 'string'
      ? {
          code: payload.error,
          message:
            'error_description' in payload && typeof payload.error_description === 'string'
              ? payload.error_description
              : undefined,
        }
      : null;
  const code = errorPayload?.code ?? rfcError?.code;
  const message = errorPayload?.message ?? rfcError?.message;
  return {
    ok: false,
    status: res.status,
    ...(code ? { code } : {}),
    ...(message ? { message } : {}),
  };
}

export async function lookupDeviceAuthorization(
  userCode: string,
  options?: AuthClientOptions,
): Promise<LookupDeviceAuthorizationResult> {
  const encoded = encodeURIComponent(userCode);
  return requestDeviceEndpoint<DeviceVerifyLookupResponse>(
    `/api/auth/device/verify?user_code=${encoded}`,
    { method: 'GET' },
    options,
  );
}

export async function submitDeviceDecision(
  userCode: string,
  decision: 'approve' | 'deny',
  options?: AuthClientOptions,
): Promise<SubmitDeviceDecisionResult> {
  const body: DeviceVerifyDecisionRequest = {
    user_code: userCode,
    decision,
  };
  return requestDeviceEndpoint<DeviceVerifyDecisionResponse>(
    '/api/auth/device/verify',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    options,
  );
}

export async function listDeviceSessions(
  options?: AuthClientOptions,
): Promise<ListDeviceSessionsResult> {
  return requestDeviceEndpoint<DeviceSessionsResponse>(
    '/api/auth/device/sessions',
    { method: 'GET' },
    options,
  );
}

export async function revokeDeviceSession(
  sessionId: string,
  options?: AuthClientOptions,
): Promise<RevokeDeviceSessionResult> {
  const body: DeviceRevokeRequest = {
    session_id: sessionId,
  };
  return requestDeviceEndpoint<DeviceRevokeResponse>(
    '/api/auth/device/revoke',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    options,
  );
}

export async function fetchHeartbeat(
  accessToken?: string | null,
  query?: { readonly simulateRevoked?: boolean },
  options?: AuthClientOptions,
): Promise<FetchHeartbeatResult> {
  const fetchImpl = resolveFetch(options);
  const qs = query?.simulateRevoked ? '?simulateRevoked=1' : '';
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetchImpl(resolveApiUrl(`/api/auth/heartbeat${qs}`, options?.apiBaseUrl), {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers,
  });
  const json = await readJsonSafely<unknown>(res);
  return {
    httpStatus: res.status,
    payload: isHeartbeatPayload(json) ? json : null,
    unauthenticated: res.status === 401,
  };
}

export interface FetchHeartbeatWithSilentRefreshOptions extends AuthClientOptions {
  readonly refreshToken?: () => Promise<RefreshAccessTokenResult>;
}

export type HeartbeatRefreshOutcome =
  | {
      readonly kind: 'heartbeat';
      readonly result: FetchHeartbeatResult;
      readonly refreshed?: AuthRefreshResponse;
    }
  | {
      readonly kind: 'purged';
    }
  | {
      readonly kind: 'expired';
    }
  | {
      readonly kind: 'transient_error';
      readonly status: number;
    };

export async function fetchHeartbeatWithSilentRefresh(
  accessToken: string | null | undefined,
  options?: FetchHeartbeatWithSilentRefreshOptions,
): Promise<HeartbeatRefreshOutcome> {
  const first = await fetchHeartbeat(accessToken, undefined, options);
  if (!first.unauthenticated) {
    return { kind: 'heartbeat', result: first };
  }

  const refresh = options?.refreshToken
    ? await options.refreshToken()
    : await refreshAccessToken(options);
  if (!refresh.ok) {
    if (refresh.purged) {
      return { kind: 'purged' };
    }
    if (refresh.status === 401) {
      return { kind: 'expired' };
    }
    return { kind: 'transient_error', status: refresh.status };
  }

  const retried = await fetchHeartbeat(refresh.data.accessToken, undefined, options);
  if (retried.unauthenticated) {
    return { kind: 'expired' };
  }
  return { kind: 'heartbeat', result: retried, refreshed: refresh.data };
}

export async function logoutSession(
  accessToken?: string | null,
  options?: AuthClientOptions,
): Promise<AuthLogoutResponse> {
  const fetchImpl = resolveFetch(options);
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetchImpl(resolveApiUrl('/api/auth/logout', options?.apiBaseUrl), {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers,
  });
  const payload = await readJsonSafely<AuthLogoutResponse | ApiErrorEnvelope>(res);
  if (res.ok && payload && payload.ok === true && payload.action === 'PURGE_LOCAL_CACHE') {
    return payload;
  }
  if (!res.ok) {
    const message =
      payload && 'message' in payload && typeof payload.message === 'string'
        ? payload.message
        : `Logout failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  return { ok: true, action: 'PURGE_LOCAL_CACHE' };
}

function resolveBrowserStorage(kind: 'localStorage' | 'sessionStorage'): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window[kind] : globalThis[kind];
  } catch {
    return undefined;
  }
}

function resolveCacheStorage(adapter?: CacheStorageAdapter | null): CacheStorageAdapter | null {
  if (adapter === null) {
    return null;
  }
  if (adapter !== undefined) {
    return adapter;
  }
  try {
    if (typeof globalThis !== 'undefined' && 'caches' in globalThis && globalThis.caches) {
      return globalThis.caches;
    }
  } catch {}
  return null;
}

function resolveOpfsGetter(
  getter?: (() => Promise<OpfsDirectoryAdapter>) | null,
): (() => Promise<OpfsDirectoryAdapter>) | null {
  if (getter === null) {
    return null;
  }
  if (getter !== undefined) {
    return getter;
  }
  try {
    const storageApi = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (storageApi && typeof storageApi.getDirectory === 'function') {
      return () => storageApi.getDirectory();
    }
  } catch {}
  return null;
}

function resolveIndexedDb(adapter?: IndexedDbAdapter | null): IndexedDbAdapter | null {
  if (adapter === null) {
    return null;
  }
  if (adapter !== undefined) {
    return adapter;
  }
  try {
    if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
      const nativeIdb = globalThis.indexedDB;
      return {
        databases:
          typeof nativeIdb.databases === 'function' ? () => nativeIdb.databases() : undefined,
        deleteDatabase: (name: string): IndexedDbDeleteRequestLike => {
          const req = nativeIdb.deleteDatabase(name);
          let onSuccessCb: ((event?: unknown) => void) | null = null;
          let onErrorCb: ((event?: unknown) => void) | null = null;
          let onBlockedCb: ((event?: unknown) => void) | null = null;
          return {
            get onsuccess() {
              return onSuccessCb;
            },
            set onsuccess(cb) {
              onSuccessCb = cb;
              req.onsuccess = cb ? (ev) => cb(ev) : null;
            },
            get onerror() {
              return onErrorCb;
            },
            set onerror(cb) {
              onErrorCb = cb;
              req.onerror = cb ? (ev) => cb(ev) : null;
            },
            get onblocked() {
              return onBlockedCb;
            },
            set onblocked(cb) {
              onBlockedCb = cb;
              req.onblocked = cb ? (ev) => cb(ev) : null;
            },
          };
        },
      };
    }
  } catch {}
  return null;
}

function clearPrefixedStorage(
  storage: Storage | undefined,
  prefix: string,
  preservedKeys: readonly string[],
): void {
  if (!storage) {
    return;
  }
  try {
    const fullPrefix = `${prefix}:`;
    const preservedSet = new Set(preservedKeys.map((key) => `${fullPrefix}${key}`));
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith(fullPrefix)) {
        continue;
      }
      if (preservedSet.has(key)) {
        continue;
      }
      keysToRemove.push(key);
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {}
}

async function clearCacheStorage(adapter: CacheStorageAdapter | null): Promise<void> {
  if (!adapter) {
    return;
  }
  try {
    const names = await adapter.keys();
    await Promise.allSettled(
      Array.from(names, (name) => Promise.resolve(adapter.delete(name))),
    );
  } catch {}
}

async function clearOpfsDirectory(
  getDirectory: (() => Promise<OpfsDirectoryAdapter>) | null,
): Promise<void> {
  if (!getDirectory) {
    return;
  }
  try {
    const dir = await getDirectory();
    const names: string[] = [];
    if (typeof dir.keys === 'function') {
      for await (const name of dir.keys()) {
        if (name) {
          names.push(name);
        }
      }
    } else if (typeof dir.entries === 'function') {
      for await (const [name] of dir.entries()) {
        if (name) {
          names.push(name);
        }
      }
    }
    if (names.length === 0) {
      return;
    }
    await Promise.allSettled(
      names.map((name) => Promise.resolve(dir.removeEntry(name, { recursive: true }))),
    );
  } catch {}
}

function deleteIndexedDbDatabase(
  adapter: IndexedDbAdapter,
  name: string,
  timeoutMs: number,
): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      if (timerId !== undefined) {
        globalThis.clearTimeout(timerId);
      }
      resolve();
    };

    try {
      const req = adapter.deleteDatabase(name);
      req.onsuccess = finish;
      req.onerror = finish;
      req.onblocked = finish;
      timerId = globalThis.setTimeout(finish, timeoutMs);
      if (typeof (timerId as { unref?: () => void })?.unref === 'function') {
        (timerId as { unref: () => void }).unref();
      }
    } catch {
      finish();
    }
  });
}

async function clearIndexedDb(
  adapter: IndexedDbAdapter | null,
  knownNames: readonly string[] | undefined,
  timeoutMs: number,
): Promise<void> {
  if (!adapter) {
    return;
  }
  const names = new Set<string>();
  for (const name of knownNames ?? []) {
    if (name) {
      names.add(name);
    }
  }
  if (typeof adapter.databases === 'function') {
    try {
      const records = await adapter.databases();
      for (const record of records) {
        if (typeof record?.name === 'string' && record.name.length > 0) {
          names.add(record.name);
        }
      }
    } catch {}
  }
  if (names.size === 0) {
    return;
  }
  await Promise.allSettled(
    Array.from(names, (name) => deleteIndexedDbDatabase(adapter, name, timeoutMs)),
  );
}

export async function purgeLocalAuthAndDataCaches(
  storagePrefix: string,
  options?: PurgeCachesOptions,
): Promise<void> {
  const localStore = options?.storage ?? resolveBrowserStorage('localStorage');
  const sessionStore = options?.sessionStorage ?? resolveBrowserStorage('sessionStorage');
  const preserveLocalKeys = options?.preserveLocalKeys ?? DEFAULT_PRESERVED_LOCAL_KEYS;

  clearPrefixedStorage(localStore, storagePrefix, preserveLocalKeys);
  const domainBase = storagePrefix.replace(/_bi$/, '');
  if (domainBase) {
    clearPrefixedStorage(localStore, `${domainBase}_ai_chats_v1`, []);
  }
  clearPrefixedStorage(sessionStore, storagePrefix, []);

  if (options?.clearCaches) {
    try {
      await options.clearCaches();
    } catch {}
  }

  const cacheStorage = resolveCacheStorage(options?.cacheStorage);
  const opfsGetter = resolveOpfsGetter(options?.getOpfsDirectory);
  const indexedDb = resolveIndexedDb(options?.indexedDb);
  const indexedDbTimeoutMs = Math.max(1, options?.indexedDbTimeoutMs ?? DEFAULT_INDEXEDDB_TIMEOUT_MS);

  await Promise.allSettled([
    clearCacheStorage(cacheStorage),
    clearOpfsDirectory(opfsGetter),
    clearIndexedDb(indexedDb, options?.knownIndexedDbNames, indexedDbTimeoutMs),
  ]);
}
