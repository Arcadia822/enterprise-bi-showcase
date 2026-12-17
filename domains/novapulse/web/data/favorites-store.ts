import type { SavedViewRecord } from '@local-bi/contracts';
import type { UpsertSavedViewBody } from '@local-bi/analytics-core';
import {
  FAVORITES_SAVED_VIEW_SCOPE,
  buildFavoriteSavedViewId,
  favoriteEntryToSavedViewPayload as buildShellFavoritePayload,
  reorderFavoriteEntries,
  savedViewRecordToFavoriteEntry,
} from '@local-bi/app-shell/favorites-store';
import type { FavoriteEntry } from '../context/workbench-context.tsx';
import {
  canonicalizeFavoriteRouteUrl,
  normalizeFavoriteViewRoute,
} from '../lib/route-state.ts';

export {
  FAVORITES_SAVED_VIEW_SCOPE,
  buildFavoriteSavedViewId,
  reorderFavoriteEntries,
  savedViewRecordToFavoriteEntry,
};

export function buildDefaultFavorites(): FavoriteEntry[] {
  return [];
}

export function isLegacyAutoSeededDefaultFavorite(entry: FavoriteEntry): boolean {
  return (
    entry.id === 'view:kanban:risk' &&
    entry.kind === 'view' &&
    entry.labelZh === '风险项目看板' &&
    entry.labelEn === 'At-Risk Projects Kanban' &&
    entry.viewMode === 'kanban' &&
    entry.quickFilter === 'risk' &&
    entry.route === undefined &&
    entry.savedViewId === undefined
  );
}

export function isUntouchedLegacyDefaultFavorites(entries: readonly FavoriteEntry[]): boolean {
  return entries.length === 1 && isLegacyAutoSeededDefaultFavorite(entries[0]!);
}

export function favoriteEntryToSavedViewPayload(
  entry: FavoriteEntry,
  orderIndex?: number,
  domainId?: string,
): UpsertSavedViewBody {
  const extraConfig: Record<string, unknown> = {};
  if (entry.contractNo !== undefined) extraConfig.contractNo = entry.contractNo;
  if (entry.personKey !== undefined) extraConfig.personKey = entry.personKey;
  if (entry.departmentKey !== undefined) extraConfig.departmentKey = entry.departmentKey;
  if (entry.clientKey !== undefined) extraConfig.clientKey = entry.clientKey;
  if (entry.viewMode !== undefined) extraConfig.viewMode = entry.viewMode;
  if (entry.quickFilter !== undefined) extraConfig.quickFilter = entry.quickFilter;

  return buildShellFavoritePayload(entry, {
    orderIndex,
    domainId,
    canonicalizeUrl: canonicalizeFavoriteRouteUrl,
    extraConfig,
  });
}

export function filterMigratableLegacyFavorites(
  legacyEntries: readonly FavoriteEntry[],
  existingRemoteEntries: readonly FavoriteEntry[],
): FavoriteEntry[] {
  if (legacyEntries.length === 0 || isUntouchedLegacyDefaultFavorites(legacyEntries)) {
    return [];
  }
  const existingIds = new Set(existingRemoteEntries.map((entry) => entry.id));
  const seen = new Set<string>();
  const result: FavoriteEntry[] = [];
  for (const entry of legacyEntries) {
    if (isLegacyAutoSeededDefaultFavorite(entry)) continue;
    if (existingIds.has(entry.id) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    result.push(entry);
  }
  return result;
}

export function deriveFavoriteRouteUrl(entry: FavoriteEntry): string | null {
  if (entry.routeUrl) {
    return canonicalizeFavoriteRouteUrl(entry.routeUrl);
  }
  if (entry.kind === 'project') {
    const contractNo = entry.contractNo?.trim();
    return contractNo
      ? canonicalizeFavoriteRouteUrl(`/projects/${encodeURIComponent(contractNo)}`)
      : null;
  }
  if (entry.kind === 'person') {
    const personKey = entry.personKey?.trim();
    return personKey
      ? canonicalizeFavoriteRouteUrl(`/people/${encodeURIComponent(personKey)}`)
      : null;
  }
  if (entry.kind === 'department') {
    const deptKey = (entry.departmentKey ?? entry.targetId)?.trim();
    return deptKey
      ? canonicalizeFavoriteRouteUrl(`/departments/${encodeURIComponent(deptKey)}`)
      : null;
  }
  if (entry.kind === 'client') {
    const clientKey = (entry.clientKey ?? entry.targetId)?.trim();
    return clientKey
      ? canonicalizeFavoriteRouteUrl(`/clients/${encodeURIComponent(clientKey)}`)
      : null;
  }
  if (entry.kind === 'view') {
    const targetRoute = entry.route
      ? normalizeFavoriteViewRoute(entry.route)
      : 'projects';
    if (!targetRoute) return null;
    const params = new URLSearchParams();
    if (entry.savedViewId) {
      params.set('view', entry.savedViewId);
    }
    if (targetRoute === 'projects') {
      if (entry.viewMode && entry.viewMode !== 'table') {
        params.set('mode', entry.viewMode);
      }
      if (entry.quickFilter && entry.quickFilter !== 'all') {
        params.set('qf', entry.quickFilter);
      }
    }
    const qs = params.toString();
    return canonicalizeFavoriteRouteUrl(qs ? `/${targetRoute}?${qs}` : `/${targetRoute}`);
  }
  return null;
}

export type { SavedViewRecord };
