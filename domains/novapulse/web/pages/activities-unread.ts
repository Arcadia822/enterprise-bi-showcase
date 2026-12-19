const ACTIVITIES_READ_STORAGE_PREFIX = 'novapulse-bi:activities-read-v2';
const MAX_STORED_READ_IDS = 2000;
const FALLBACK_STORED_READ_IDS = 500;

export const DEFAULT_INITIAL_UNREAD_COUNT = 3;
export const MAX_DAILY_ACTIVITY_ITEMS = 4;

export interface CuratableActivityItem {
  readonly id: string;
  readonly date: string;
  readonly kind: string;
  readonly sortOrder: number;
  readonly amountValue?: number;
  readonly isHighRisk?: boolean;
}

const DAILY_KIND_PRIORITY = ['risk', 'milestone', 'receipt', 'spend', 'budget'] as const;

export function curateActivitiesPerDay<T extends CuratableActivityItem>(
  items: readonly T[],
  maxPerDay = MAX_DAILY_ACTIVITY_ITEMS,
): T[] {
  if (maxPerDay <= 0 || items.length === 0) return [];

  const byDate = new Map<string, T[]>();
  const dateOrder: string[] = [];
  for (const item of items) {
    let bucket = byDate.get(item.date);
    if (!bucket) {
      bucket = [];
      byDate.set(item.date, bucket);
      dateOrder.push(item.date);
    }
    bucket.push(item);
  }
  dateOrder.sort((a, b) => b.localeCompare(a));

  const out: T[] = [];
  for (const date of dateOrder) {
    const bucket = byDate.get(date)!;
    if (bucket.length <= maxPerDay) {
      out.push(...bucket);
      continue;
    }

    const picked: T[] = [];
    const pickedIds = new Set<string>();

    // Round 1: pick highest-signal representative for each distinct activity kind
    for (const kind of DAILY_KIND_PRIORITY) {
      if (picked.length >= maxPerDay) break;
      const candidates = bucket
        .filter((it) => it.kind === kind && !pickedIds.has(it.id))
        .sort(
          (a, b) =>
            (b.isHighRisk ? 1 : 0) - (a.isHighRisk ? 1 : 0) ||
            Math.abs(b.amountValue ?? 0) - Math.abs(a.amountValue ?? 0) ||
            a.sortOrder - b.sortOrder ||
            a.id.localeCompare(b.id),
        );
      if (candidates[0]) {
        picked.push(candidates[0]);
        pickedIds.add(candidates[0].id);
      }
    }

    // Round 2: fill remaining daily slots by risk & monetary impact
    if (picked.length < maxPerDay) {
      const remaining = bucket
        .filter((it) => !pickedIds.has(it.id))
        .sort(
          (a, b) =>
            (b.isHighRisk ? 1 : 0) - (a.isHighRisk ? 1 : 0) ||
            Math.abs(b.amountValue ?? 0) - Math.abs(a.amountValue ?? 0) ||
            a.sortOrder - b.sortOrder ||
            a.id.localeCompare(b.id),
        );
      for (const candidate of remaining) {
        if (picked.length >= maxPerDay) break;
        picked.push(candidate);
        pickedIds.add(candidate.id);
      }
    }

    picked.sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        Math.abs(b.amountValue ?? 0) - Math.abs(a.amountValue ?? 0) ||
        a.id.localeCompare(b.id),
    );
    out.push(...picked);
  }

  return out;
}

export function resolveDefaultUnreadIdSet(
  items: readonly { readonly id: string }[],
  initialUnreadCount = DEFAULT_INITIAL_UNREAD_COUNT,
): Set<string> {
  const count = Math.max(0, initialUnreadCount);
  const out = new Set<string>();
  for (let i = 0; i < Math.min(count, items.length); i += 1) {
    out.add(items[i]!.id);
  }
  return out;
}

export function isActivityItemUnread(
  id: string,
  defaultUnreadIds: ReadonlySet<string>,
  readIds: ReadonlySet<string>,
): boolean {
  return defaultUnreadIds.has(id) && !readIds.has(id);
}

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
