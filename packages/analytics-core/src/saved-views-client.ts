import type {
  ApiErrorEnvelope,
  SavedViewDeleteResponse,
  SavedViewRecord,
  SavedViewReorderResponse,
  SavedViewsListResponse,
  SavedViewUpsertResponse,
} from '@local-bi/contracts';

export interface SavedViewsClientOptions {
  readonly apiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly domainId?: string;
}

export type SavedViewsApiResult<T> =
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

export interface UpsertSavedViewBody {
  readonly domainId?: string;
  readonly scope: string;
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly orderIndex?: number;
}

export interface LegacySavedViewMigrationItem {
  readonly id: string;
  readonly scope: string;
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
}

export interface MigrateLegacySavedViewsOptions extends SavedViewsClientOptions {
  readonly legacyItems: readonly LegacySavedViewMigrationItem[];
  readonly existingRemoteViews: readonly SavedViewRecord[];
  readonly clearLegacy?: () => void;
}

export interface MigrateLegacySavedViewsResult {
  readonly views: readonly SavedViewRecord[];
  readonly migratedCount: number;
  readonly clearedLegacy: boolean;
}

function resolveFetch(options?: SavedViewsClientOptions): typeof fetch | null {
  const impl = options?.fetchImpl ?? globalThis.fetch;
  return typeof impl === 'function' ? impl : null;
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

export async function listSavedViews(
  options?: SavedViewsClientOptions & { readonly scope?: string },
): Promise<SavedViewsApiResult<readonly SavedViewRecord[]>> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) {
    return { ok: false, status: 0, message: 'Fetch implementation is unavailable' };
  }

  const queryParts: string[] = [];
  if (options?.scope && options.scope.trim().length > 0) {
    queryParts.push(`scope=${encodeURIComponent(options.scope.trim())}`);
  }
  if (options?.domainId && options.domainId.trim().length > 0) {
    queryParts.push(`domainId=${encodeURIComponent(options.domainId.trim())}`);
  }
  const query = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

  try {
    const res = await fetchImpl(resolveApiUrl(`/api/saved-views${query}`, options?.apiBaseUrl), {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    const payload = await readJsonSafely<SavedViewsListResponse | ApiErrorEnvelope>(res);
    if (!res.ok || !payload || payload.ok !== true || !Array.isArray(payload.views)) {
      const err = payload && payload.ok === false ? payload : null;
      return {
        ok: false,
        status: res.status,
        code: err?.code,
        message: err?.message,
      };
    }
    return { ok: true, data: payload.views };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function upsertSavedView(
  id: string,
  body: UpsertSavedViewBody,
  options?: SavedViewsClientOptions,
): Promise<SavedViewsApiResult<SavedViewRecord>> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) {
    return { ok: false, status: 0, message: 'Fetch implementation is unavailable' };
  }

  const requestBody: UpsertSavedViewBody =
    body.domainId !== undefined || !options?.domainId?.trim()
      ? body
      : { ...body, domainId: options.domainId.trim() };

  try {
    const res = await fetchImpl(
      resolveApiUrl(`/api/saved-views/${encodeURIComponent(id)}`, options?.apiBaseUrl),
      {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(requestBody),
      },
    );
    const payload = await readJsonSafely<SavedViewUpsertResponse | ApiErrorEnvelope>(res);
    if (!res.ok || !payload || payload.ok !== true || !payload.view) {
      const err = payload && payload.ok === false ? payload : null;
      return {
        ok: false,
        status: res.status,
        code: err?.code,
        message: err?.message,
      };
    }
    return { ok: true, data: payload.view };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function deleteSavedView(
  id: string,
  options?: SavedViewsClientOptions,
): Promise<SavedViewsApiResult<{ readonly id: string }>> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) {
    return { ok: false, status: 0, message: 'Fetch implementation is unavailable' };
  }

  const deleteQuery =
    options?.domainId && options.domainId.trim().length > 0
      ? `?domainId=${encodeURIComponent(options.domainId.trim())}`
      : '';

  try {
    const res = await fetchImpl(
      resolveApiUrl(`/api/saved-views/${encodeURIComponent(id)}${deleteQuery}`, options?.apiBaseUrl),
      {
        method: 'DELETE',
        credentials: 'include',
      },
    );
    const payload = await readJsonSafely<SavedViewDeleteResponse | ApiErrorEnvelope>(res);
    if (!res.ok || !payload || payload.ok !== true) {
      const err = payload && payload.ok === false ? payload : null;
      return {
        ok: false,
        status: res.status,
        code: err?.code,
        message: err?.message,
      };
    }
    return { ok: true, data: { id: payload.id } };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function reorderSavedViews(
  scope: string,
  orderedIds: readonly string[],
  options?: SavedViewsClientOptions,
): Promise<SavedViewsApiResult<readonly SavedViewRecord[]>> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) {
    return { ok: false, status: 0, message: 'Fetch implementation is unavailable' };
  }

  const reorderBody =
    options?.domainId && options.domainId.trim().length > 0
      ? { scope, orderedIds, domainId: options.domainId.trim() }
      : { scope, orderedIds };

  try {
    const res = await fetchImpl(resolveApiUrl('/api/saved-views/reorder', options?.apiBaseUrl), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(reorderBody),
    });
    const payload = await readJsonSafely<SavedViewReorderResponse | ApiErrorEnvelope>(res);
    if (!res.ok || !payload || payload.ok !== true || !Array.isArray(payload.views)) {
      const err = payload && payload.ok === false ? payload : null;
      return {
        ok: false,
        status: res.status,
        code: err?.code,
        message: err?.message,
      };
    }
    return { ok: true, data: payload.views };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

function mintMigratedSavedViewId(existingById: ReadonlyMap<string, SavedViewRecord>): string {
  const ts = Date.now();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let randomHex: string;
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      randomHex = buf[0]!.toString(16).padStart(8, '0');
    } else {
      randomHex = Math.floor(Math.random() * 0x100000000)
        .toString(16)
        .padStart(8, '0');
    }
    const candidate = `sv_${ts}_${randomHex}`;
    if (!existingById.has(candidate)) {
      return candidate;
    }
  }
  return `sv_${ts}_${Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')}`;
}

export async function migrateLegacySavedViews(
  options: MigrateLegacySavedViewsOptions,
): Promise<MigrateLegacySavedViewsResult> {
  const { legacyItems, existingRemoteViews, clearLegacy, apiBaseUrl, fetchImpl } = options;
  if (legacyItems.length === 0) {
    return {
      views: existingRemoteViews,
      migratedCount: 0,
      clearedLegacy: false,
    };
  }

  const remoteById = new Map<string, SavedViewRecord>(
    existingRemoteViews.map((view) => [view.id, view]),
  );
  const nextOrderByScope = new Map<string, number>();
  for (const view of existingRemoteViews) {
    const currentNext = nextOrderByScope.get(view.scope) ?? 0;
    if (view.orderIndex + 1 > currentNext) {
      nextOrderByScope.set(view.scope, view.orderIndex + 1);
    }
  }

  let migratedCount = 0;
  let allSucceeded = true;
  const mergedViews: SavedViewRecord[] = [...existingRemoteViews];

  for (const item of legacyItems) {
    if (remoteById.has(item.id)) {
      continue;
    }
    const orderIndex = nextOrderByScope.get(item.scope) ?? 0;
    nextOrderByScope.set(item.scope, orderIndex + 1);
    const res = await upsertSavedView(
      item.id,
      {
        scope: item.scope,
        name: item.name,
        config: item.config,
        orderIndex,
      },
      { apiBaseUrl, fetchImpl },
    );
    if (!res.ok) {
      const isOwnershipConflict =
        res.status === 403 &&
        res.code === 'FORBIDDEN' &&
        !(res.message && /guest/i.test(res.message));
      if (isOwnershipConflict) {
        const freshId = mintMigratedSavedViewId(remoteById);
        const retryRes = await upsertSavedView(
          freshId,
          {
            scope: item.scope,
            name: item.name,
            config: item.config,
            orderIndex,
          },
          { apiBaseUrl, fetchImpl },
        );
        if (retryRes.ok) {
          remoteById.set(retryRes.data.id, retryRes.data);
          mergedViews.push(retryRes.data);
          migratedCount += 1;
          continue;
        }
      }
      allSucceeded = false;
      break;
    }
    remoteById.set(res.data.id, res.data);
    mergedViews.push(res.data);
    migratedCount += 1;
  }

  let clearedLegacy = false;
  if (allSucceeded && clearLegacy) {
    clearLegacy();
    clearedLegacy = true;
  }

  mergedViews.sort((a, b) => {
    if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
    const createdCmp = a.createdAt.localeCompare(b.createdAt);
    if (createdCmp !== 0) return createdCmp;
    return a.id.localeCompare(b.id);
  });

  return {
    views: mergedViews,
    migratedCount,
    clearedLegacy,
  };
}
