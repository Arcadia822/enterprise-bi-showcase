const ACTIVITIES_READ_STORAGE_PREFIX = 'novapulse-bi:activities-read-v1';
const MAX_STORED_READ_IDS = 2000;
const FALLBACK_STORED_READ_IDS = 500;

export interface ActivitiesReadScope {
  userId?: string | null;
  isAuthenticated: boolean;
  isGuest: boolean;
}

export function resolveActivitiesReadStorageKey(scope: ActivitiesReadScope): string | null {
  if (!scope.isAuthenticated) return null;
  if (scope.isGuest) return `${ACTIVITIES_READ_STORAGE_PREFIX}:guest`;
  const normalized = typeof scope.userId === 'string' ? scope.userId.trim() : '';
  if (!normalized || normalized === 'guest' || normalized === 'anonymous') {
    return null;
  }
  return `${ACTIVITIES_READ_STORAGE_PREFIX}:${normalized}`;
}

function getSafeStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function trimIds(ids: Iterable<string>, limit: number): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  if (unique.length <= limit) return unique;
  return unique.slice(unique.length - limit);
}

export function readStoredActivityReadIds(
  storageKey: string | null,
  storage: Pick<Storage, 'getItem'> | null = getSafeStorage(),
): Set<string> {
  if (!storageKey || !storage) return new Set();
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { ids?: unknown }).ids)
        ? (parsed as { ids: unknown[] }).ids
        : [];
    const out = new Set<string>();
    for (const item of list) {
      if (typeof item === 'string' && item.trim()) {
        out.add(item.trim());
      }
    }
    return out;
  } catch {
    return new Set();
  }
}

export function writeStoredActivityReadIds(
  storageKey: string | null,
  ids: ReadonlySet<string>,
  storage: Pick<Storage, 'setItem'> | null = getSafeStorage(),
): void {
  if (!storageKey || !storage) return;
  const payload = JSON.stringify({ v: 1, ids: trimIds(ids, MAX_STORED_READ_IDS) });
  try {
    storage.setItem(storageKey, payload);
  } catch {
    try {
      const compact = JSON.stringify({ v: 1, ids: trimIds(ids, FALLBACK_STORED_READ_IDS) });
      storage.setItem(storageKey, compact);
    } catch {}
  }
}
