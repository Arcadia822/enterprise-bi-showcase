import type { SavedViewRecord } from '@local-bi/contracts';
import {
  deleteSavedView,
  listSavedViews,
  reorderSavedViews,
  upsertSavedView,
  type SavedViewsClientOptions,
  type UpsertSavedViewBody,
} from '@local-bi/analytics-core';
import { normalizeSafeRelativeUrl } from '../routing/route-state.ts';

export const FAVORITES_SAVED_VIEW_SCOPE = 'favorites';

export interface ShellFavoriteEntry {
  readonly id: string;
  readonly kind: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly routeUrl?: string;
  readonly route?: string;
  readonly targetId?: string;
  readonly savedViewId?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Build a deterministic saved_views primary key for a user favorite,
 * strictly isolated by `domainId` (preserving legacy 2-arg / 'default' IDs).
 */
export function buildFavoriteSavedViewId(
  userId: string,
  favoriteId: string,
  domainId?: string,
): string {
  const userHash = sha256Hex(userId.trim()).slice(0, 24);
  const itemHash = sha256Hex(favoriteId).slice(0, 32);
  const normalizedDomain = domainId?.trim();
  if (normalizedDomain && normalizedDomain !== 'default') {
    const domainHash = sha256Hex(normalizedDomain).slice(0, 12);
    return `fav_${domainHash}_${userHash.slice(0, 16)}_${itemHash}`;
  }
  return `fav_${userHash}_${itemHash}`;
}

export function normalizeShellFavoriteEntry(raw: unknown): ShellFavoriteEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const kind = typeof obj.kind === 'string' ? obj.kind.trim() : '';
  if (!id || !kind) {
    return null;
  }
  const labelZh = typeof obj.labelZh === 'string' && obj.labelZh.trim() ? obj.labelZh.trim() : id;
  const labelEn =
    typeof obj.labelEn === 'string' && obj.labelEn.trim() ? obj.labelEn.trim() : labelZh;
  const routeUrl =
    typeof obj.routeUrl === 'string' ? normalizeSafeRelativeUrl(obj.routeUrl) ?? undefined : undefined;
  const route = typeof obj.route === 'string' && obj.route.trim() ? obj.route.trim() : undefined;
  const targetId =
    typeof obj.targetId === 'string' && obj.targetId.trim() ? obj.targetId.trim() : undefined;
  const savedViewId =
    typeof obj.savedViewId === 'string' && obj.savedViewId.trim()
      ? obj.savedViewId.trim()
      : undefined;
  const meta =
    obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta)
      ? (obj.meta as Readonly<Record<string, unknown>>)
      : undefined;

  return {
    id,
    kind,
    labelZh,
    labelEn,
    ...(routeUrl ? { routeUrl } : {}),
    ...(route ? { route } : {}),
    ...(targetId ? { targetId } : {}),
    ...(savedViewId ? { savedViewId } : {}),
    ...(meta ? { meta } : {}),
  };
}

export function favoriteEntryToSavedViewPayload<TEntry extends ShellFavoriteEntry>(
  entry: TEntry,
  options?: {
    readonly orderIndex?: number;
    readonly domainId?: string;
    readonly canonicalizeUrl?: (url: string) => string | null;
    readonly extraConfig?: Readonly<Record<string, unknown>>;
  },
): UpsertSavedViewBody {
  const candidateName = (entry.labelZh.trim() || entry.labelEn.trim() || entry.id.trim())
    .slice(0, 120)
    .trim();
  const name = candidateName || 'Favorite';
  const config: Record<string, unknown> = {
    id: entry.id,
    kind: entry.kind,
    labelZh: entry.labelZh,
    labelEn: entry.labelEn,
  };
  if (entry.routeUrl !== undefined) {
    const canonicalizer = options?.canonicalizeUrl ?? normalizeSafeRelativeUrl;
    config.routeUrl = canonicalizer(entry.routeUrl) ?? entry.routeUrl;
  }
  if (entry.targetId !== undefined) config.targetId = entry.targetId;
  if (entry.route !== undefined) config.route = entry.route;
  if (entry.savedViewId !== undefined) config.savedViewId = entry.savedViewId;
  if (entry.meta !== undefined) config.meta = entry.meta;
  if (options?.extraConfig) {
    Object.assign(config, options.extraConfig);
  }
  const normalizedDomain = options?.domainId?.trim();
  return {
    ...(normalizedDomain ? { domainId: normalizedDomain } : {}),
    scope: FAVORITES_SAVED_VIEW_SCOPE,
    name,
    config,
    ...(options?.orderIndex !== undefined ? { orderIndex: options.orderIndex } : {}),
  };
}

export function savedViewRecordToFavoriteEntry<
  TEntry = ShellFavoriteEntry,
>(
  record: SavedViewRecord,
  normalizeEntry: ((raw: unknown) => TEntry | null) | undefined = normalizeShellFavoriteEntry as (
    raw: unknown,
  ) => TEntry | null,
  expectedDomainId?: string,
  options?: { readonly strictDomainMatch?: boolean },
): TEntry | null {
  if (!record || record.scope !== FAVORITES_SAVED_VIEW_SCOPE) {
    return null;
  }
  const normalizedExpected = expectedDomainId?.trim();
  const recordDomain = record.domainId?.trim();
  if (normalizedExpected) {
    if (options?.strictDomainMatch) {
      if (recordDomain !== normalizedExpected) {
        return null;
      }
    } else if (recordDomain && recordDomain !== 'default' && recordDomain !== normalizedExpected) {
      return null;
    }
  }
  if (!record.config || typeof record.config !== 'object' || Array.isArray(record.config)) {
    return null;
  }
  const normalizer =
    normalizeEntry ?? (normalizeShellFavoriteEntry as (raw: unknown) => TEntry | null);
  return normalizer(record.config);
}

export function reorderFavoriteEntries<TEntry extends { readonly id: string }>(
  current: readonly TEntry[],
  orderedIds: readonly string[],
): TEntry[] {
  if (current.length <= 1 || orderedIds.length === 0) {
    return [...current];
  }
  const byId = new Map<string, TEntry>(current.map((entry) => [entry.id, entry]));
  const seen = new Set<string>();
  const next: TEntry[] = [];
  for (const id of orderedIds) {
    if (seen.has(id)) continue;
    const found = byId.get(id);
    if (!found) continue;
    seen.add(id);
    next.push(found);
  }
  for (const entry of current) {
    if (!seen.has(entry.id)) {
      next.push(entry);
    }
  }
  return next;
}

export interface DomainFavoritesClient<TEntry extends ShellFavoriteEntry = ShellFavoriteEntry> {
  readonly domainId: string;
  readonly list: () => Promise<TEntry[]>;
  readonly upsert: (userId: string, entry: TEntry, orderIndex?: number) => Promise<void>;
  readonly remove: (userId: string, favoriteId: string) => Promise<void>;
  readonly reorder: (userId: string, orderedFavoriteIds: readonly string[]) => Promise<void>;
}

export function createDomainFavoritesClient<
  TEntry extends ShellFavoriteEntry = ShellFavoriteEntry,
>(options: {
  readonly domainId: string;
  readonly clientOptions?: SavedViewsClientOptions;
  readonly normalizeEntry?: (raw: unknown) => TEntry | null;
  readonly strictDomainMatch?: boolean;
}): DomainFavoritesClient<TEntry> {
  const domainId = options.domainId.trim();
  if (!domainId) {
    throw new Error('createDomainFavoritesClient requires a non-empty domainId');
  }
  const normalize =
    options.normalizeEntry ?? (normalizeShellFavoriteEntry as (raw: unknown) => TEntry | null);
  const clientOpts: SavedViewsClientOptions = {
    ...(options.clientOptions ?? {}),
    domainId,
  };

  return {
    domainId,
    async list(): Promise<TEntry[]> {
      const result = await listSavedViews({
        ...clientOpts,
        scope: FAVORITES_SAVED_VIEW_SCOPE,
      });
      if (!result.ok) {
        return [];
      }
      const out: TEntry[] = [];
      for (const rec of result.data) {
        const entry = savedViewRecordToFavoriteEntry(rec, normalize, domainId, {
          strictDomainMatch: options.strictDomainMatch,
        });
        if (entry) {
          out.push(entry);
        }
      }
      return out;
    },
    async upsert(userId: string, entry: TEntry, orderIndex?: number): Promise<void> {
      const viewId = buildFavoriteSavedViewId(userId, entry.id, domainId);
      const payload = favoriteEntryToSavedViewPayload(entry, {
        orderIndex,
        domainId,
      });
      await upsertSavedView(viewId, payload, clientOpts);
    },
    async remove(userId: string, favoriteId: string): Promise<void> {
      const viewId = buildFavoriteSavedViewId(userId, favoriteId, domainId);
      await deleteSavedView(viewId, clientOpts);
    },
    async reorder(userId: string, orderedFavoriteIds: readonly string[]): Promise<void> {
      const viewIds = orderedFavoriteIds.map((favId) =>
        buildFavoriteSavedViewId(userId, favId, domainId),
      );
      await reorderSavedViews(FAVORITES_SAVED_VIEW_SCOPE, viewIds, clientOpts);
    },
  };
}
