import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  deleteSavedView,
  listSavedViews,
  migrateLegacySavedViews,
  reorderSavedViews,
  upsertSavedView,
} from '@local-bi/analytics-core';
import type {
  AuthProvidersResponse,
  AuthSessionView,
  AuthUserIdentity,
  BiShellAuthPhase,
  BiShellGuestLoginResult,
  BiShellLoginOptions,
  BiShellNotice,
  BiShellRuntimeContext,
  DatasetTaxonomyManifest,
  DetailDrilldownScope,
  DirectoryUserItem,
  DirectoryUsersResponse,
  EffectivePermissionsResponse,
  OrgDirectorySnapshot,
  TwoLayerAuthzSnapshot,
} from '@local-bi/contracts';
import {
  loadPersistedChatState,
} from '@local-bi/ui-kit/arc/blocks/ai-chat/chat-state.ts';
import {
  DEFAULT_DATE_RANGE_PRESETS,
  computeDateRangePreset,
  inferMatchingPreset,
  isValidIsoDate,
  normalizeDateRange,
  type DateRangePresetId,
  type DateRangeValue,
} from '@local-bi/ui-kit/arc/date-range-picker/utils';
import {
  DARK_THEME_CATALOG,
  DEFAULT_APPEARANCE_PREFERENCES,
  LIGHT_THEME_CATALOG,
  isAppearance,
  isDarkPalette,
  isLightPalette,
  normalizeContrastMode,
  resolvePalette,
  resolveScheme,
  themeFamilyById,
  themeFamilyOf,
  type Appearance,
  type AppearancePreferences,
  type ColorScheme,
  type ContrastMode,
  type DarkPaletteId,
  type LightPaletteId,
  type PaletteId,
  type ThemeFamilyId,
} from '@local-bi/ui-kit/theme/factory-themes';
import {
  AUTO_TIMEZONE_PREFERENCE,
  isValidIanaTimezone,
  resolveBrowserTimezone,
  resolveEffectiveTimezone,
  type TimezonePreference,
} from '@local-bi/ui-kit/timezone';
import { TimezoneProvider } from '@local-bi/ui-kit/arc/localized-timestamp';
import { sanitizeAvatarUrl } from '@local-bi/app-shell/avatar-url';
import { EntityRelationProvider } from '@local-bi/ui-kit/arc/entity-relation';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_PERIOD_EXPENSE_POOL,
  NOVAPULSE_RD_SOURCE_ORG,
} from '../../contracts/domain-taxonomy.ts';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import { AI_FEATURES_ENABLED } from '../config/feature-flags.ts';
import {
  FAVORITES_SAVED_VIEW_SCOPE,
  buildDefaultFavorites,
  buildFavoriteSavedViewId,
  deriveFavoriteRouteUrl,
  favoriteEntryToSavedViewPayload,
  filterMigratableLegacyFavorites,
  isLegacyAutoSeededDefaultFavorite,
  isUntouchedLegacyDefaultFavorites,
  reorderFavoriteEntries,
  savedViewRecordToFavoriteEntry,
} from '../data/favorites-store.ts';
import {
  FAVORITABLE_DETAIL_ROUTES,
  FAVORITABLE_VIEW_ROUTES,
  NON_FAVORITABLE_ROUTES,
  ROUTE_STATE_SCHEMAS,
  buildCanonicalRouteUrl,
  buildInheritedSearchForRoute,
  canonicalizeFavoriteRouteUrl,
  canonicalizeSearchParamsForRoute,
  createWorkbenchHistoryState,
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  isFavoritableDetailRoute,
  isFavoritableViewRoute,
  isPeriodExpenseAllowedByPermissions,
  isRouteFavoritable,
  isTableIdAllowedByPermissions,
  mergeWorkbenchHistoryState,
  normalizeCleanPath,
  normalizeFavoriteViewRoute,
  normalizeSafeRelativeRouteUrl,
  parseRouteDateRangeParams,
  parseRoutePathname,
  pruneFilterConditionsByPermissions,
  readWorkbenchHistoryState,
  routeSupportsVariant,
  sanitizeAndPruneRouteUrl,
  serializeRouteDateRangeParams,
  type FavoriteDetailRouteId,
  type FavoriteViewRouteId,
  type WorkbenchHistoryState,
} from '../lib/route-state.ts';
import {
  ACTIVE_BITABLE_PROJECT_STATUSES,
  type BiDataset,
  type CashflowRecord,
  type DatasetDateBounds,
  type DepartmentKey,
  type DrilldownQuery,
  type ProjectItem,
  type ProjectStatusKey,
  type RoleId,
  type RouteId,
  type TimeRangeId,
} from '../data/types.ts';
import {
  getAllClientKeys,
  getAllDepartmentDetailKeys,
  getAllPersonKeys,
  getProjectStatusMeta,
} from '../data/selectors.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  clampDepartmentScope,
  createDefaultEffectivePermissions,
  filterDepartmentOptionsByScope,
  getFirstAllowedRoute,
  isL2SubDeptAllowed,
  isPageAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
  resolveDetailParentRoute,
  scopeDatasetByVariableScope,
  type ParsedVariableScope,
} from '../lib/permissions-scope.ts';
import {
  resetPrivacySessionSalt,
  setPrivacyTokensFromDataset,
} from '../lib/privacy-mask.ts';
import {
  buildRememberedAccountProfile,
  clearRememberedAccount as clearRememberedAccountStorage,
  readRememberedAccount,
  saveRememberedAccount,
  type RememberedAccountProfile,
} from '../lib/remembered-account.ts';
import {
  buildPermissionsTabPath,
  parsePermissionsTabFromSearch,
  type PermissionsTabId,
} from '../lib/permissions-tabs.ts';
import {
  buildNovaPulseEntityRelationIndex,
  createNovaPulseEntityRelationResolver,
} from '../lib/entity-relations.ts';

import type { FilterOperator } from '@local-bi/ui-kit/filters';
import type { MascotStatus } from '@local-bi/ui-kit/arc/ai-mascot/ai-mascot.tsx';

export {
  DARK_THEME_CATALOG,
  LIGHT_THEME_CATALOG,
  type Appearance,
  type ColorScheme,
  type ContrastMode,
  type DarkPaletteId,
  type LightPaletteId,
  type PaletteId,
  type DatasetDateBounds,
  type DateRangePresetId,
  type DateRangeValue,
  type TimezonePreference,
};

export interface CurrentUser {
  nameZh: string;
  nameEn: string;
  username: string;
  email: string;
  departmentZh: string;
  departmentEn: string;
  avatarUrl?: string;
}

const GUEST_USER: CurrentUser = {
  nameZh: '未登录用户',
  nameEn: 'Guest',
  username: 'guest',
  email: 'guest@demo.local',
  departmentZh: '未分配部门',
  departmentEn: 'Unassigned',
};

const DEPT_DISPLAY_LABELS: Record<string, { zh: string; en: string }> = {
  ...Object.fromEntries(
    NOVAPULSE_BUSINESS_UNITS.flatMap((bu) => [
      [bu.key, { zh: bu.labelZh, en: bu.labelEn }],
      [`dept_${bu.key}`, { zh: bu.labelZh, en: bu.labelEn }],
      [bu.sandboxDeptId.toLowerCase(), { zh: bu.sandboxLabelZh, en: bu.sandboxLabelEn }],
    ]),
  ),
  [NOVAPULSE_RD_SOURCE_ORG.key]: {
    zh: NOVAPULSE_RD_SOURCE_ORG.labelZh,
    en: NOVAPULSE_RD_SOURCE_ORG.labelEn,
  },
  [NOVAPULSE_RD_SOURCE_ORG.sandboxDeptId.toLowerCase()]: {
    zh: NOVAPULSE_RD_SOURCE_ORG.sandboxLabelZh,
    en: NOVAPULSE_RD_SOURCE_ORG.sandboxLabelEn,
  },
  [NOVAPULSE_PERIOD_EXPENSE_POOL.key]: {
    zh: NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
    en: NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn,
  },
  [NOVAPULSE_PERIOD_EXPENSE_POOL.sandboxDeptId.toLowerCase()]: {
    zh: NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
    en: NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn,
  },
  ops: { zh: '经营财务中心', en: 'Finance Operations' },
  dept_ops: { zh: '经营财务中心', en: 'Finance Operations' },
};

export { sanitizeAvatarUrl };

function extractDirectoryNameTokens(rawName: string): string[] {
  const trimmed = rawName.trim();
  if (!trimmed) return [];
  const tokens = new Set<string>([trimmed, trimmed.toLowerCase()]);
  const parenMatch = trimmed.match(/^(.+?)[（(]([^）)]+)[）)]\s*$/);
  if (parenMatch) {
    const base = parenMatch[1]?.trim() ?? '';
    const inner = parenMatch[2]?.trim() ?? '';
    if (base) {
      tokens.add(base);
      tokens.add(base.toLowerCase());
    }
    if (inner) {
      tokens.add(inner);
      tokens.add(inner.toLowerCase());
    }
  }
  return Array.from(tokens);
}

export interface DirectoryUserIndex {
  readonly byId: ReadonlyMap<string, DirectoryUserItem>;
  readonly byName: ReadonlyMap<string, DirectoryUserItem | null>;
}

function directoryUserIdentity(user: DirectoryUserItem): string {
  return user.open_id?.trim() || user.userId?.trim() || '';
}

function expandDirectoryUserIdVariants(raw?: string | null): string[] {
  const cleaned = raw?.trim();
  if (!cleaned) return [];
  const out = [cleaned];
  const sepIdx = cleaned.indexOf(':');
  if (sepIdx > 0 && sepIdx < cleaned.length - 1) {
    const bare = cleaned.slice(sepIdx + 1).trim();
    if (bare) out.push(bare);
  } else if (sepIdx === -1) {
    out.push(`feishu:${cleaned}`);
  }
  return out;
}

export function buildDirectoryUserIndex(
  users: readonly DirectoryUserItem[],
): DirectoryUserIndex {
  const byId = new Map<string, DirectoryUserItem>();
  const byName = new Map<string, DirectoryUserItem | null>();
  for (const rawUser of users) {
    const sanitizedUrl = sanitizeAvatarUrl(rawUser.avatarUrl);
    const user: DirectoryUserItem =
      sanitizedUrl !== rawUser.avatarUrl
        ? { ...rawUser, ...(sanitizedUrl !== undefined ? { avatarUrl: sanitizedUrl } : { avatarUrl: undefined }) }
        : rawUser;
    for (const variant of [
      ...expandDirectoryUserIdVariants(user.open_id),
      ...expandDirectoryUserIdVariants(user.userId),
    ]) {
      if (!byId.has(variant)) byId.set(variant, user);
    }
    const currId = directoryUserIdentity(user);
    for (const tok of extractDirectoryNameTokens(user.name ?? '')) {
      const existing = byName.get(tok);
      if (existing === undefined) {
        byName.set(tok, user);
      } else if (existing !== null) {
        const existingId = directoryUserIdentity(existing);
        // Same normalized name belonging to two distinct directory identities -> ambiguous sentinel
        if (!existingId || !currId || existingId !== currId) {
          byName.set(tok, null);
        }
      }
    }
  }
  return { byId, byName };
}

export function lookupDirectoryUser(
  index: DirectoryUserIndex,
  query?: { userId?: string | null; name?: string | null },
): DirectoryUserItem | undefined {
  if (!query) return undefined;
  for (const variant of expandDirectoryUserIdVariants(query.userId)) {
    const hit = index.byId.get(variant);
    if (hit) return hit;
  }
  const rawName = query.name?.trim();
  if (rawName) {
    for (const tok of extractDirectoryNameTokens(rawName)) {
      const hit = index.byName.get(tok);
      if (hit === null) return undefined;
      if (hit) return hit;
    }
  }
  return undefined;
}

const SNAPSHOT_ROOT_SENTINEL_IDS = new Set(['dept_root', '0', 'dept_external']);

function isSnapshotRootDept(
  deptId: string,
  node?: { readonly parentDeptId: string | null },
): boolean {
  const lower = deptId.trim().toLowerCase();
  if (!lower || SNAPSHOT_ROOT_SENTINEL_IDS.has(lower)) {
    return true;
  }
  return node?.parentDeptId === null;
}

export function mapOrgSnapshotToDirectoryUsers(
  snapshot: OrgDirectorySnapshot,
): DirectoryUserItem[] {
  if (!Array.isArray(snapshot.users) || snapshot.users.length === 0) {
    return [];
  }
  const deptMap = new Map<string, OrgDirectorySnapshot['departments'][number]>();
  for (const dept of snapshot.departments ?? []) {
    const id = dept.deptId?.trim();
    if (id && !dept.isDeleted) {
      deptMap.set(id, dept);
    }
  }
  const mapped: DirectoryUserItem[] = [];
  for (const user of snapshot.users) {
    if (user.status !== 'active') continue;
    const attrs = (user.attributes ?? {}) as Record<string, unknown>;
    const rawAvatar =
      typeof attrs.avatarUrl === 'string' ? attrs.avatarUrl : undefined;
    const avatarUrl = sanitizeAvatarUrl(rawAvatar);
    const openId =
      typeof attrs.open_id === 'string' && attrs.open_id.trim()
        ? attrs.open_id.trim()
        : user.externalProvider === 'feishu' && user.externalSubjectId
          ? user.externalSubjectId
          : undefined;
    const jobTitle =
      typeof attrs.jobTitle === 'string' && attrs.jobTitle.trim()
        ? attrs.jobTitle.trim()
        : undefined;
    const email =
      typeof attrs.email === 'string' && attrs.email.trim()
        ? attrs.email.trim()
        : undefined;

    // Mirror platform-core/src/org-sync/dept-hierarchy.ts: walk parentDeptId chain with
    // ancestorDeptIds fallback, deduplicate, strip company root / root sentinels, and emit l1/l2.
    const primary = user.primaryDeptId?.trim() || '';
    const visited = new Set<string>();
    const chainReversed: string[] = [];
    let curr: string | undefined = primary || undefined;
    while (curr && !visited.has(curr)) {
      visited.add(curr);
      chainReversed.push(curr);
      const node = deptMap.get(curr);
      if (!node || node.parentDeptId === null) break;
      const nextParent = node.parentDeptId?.trim();
      if (!nextParent) break;
      curr = nextParent;
    }

    const topReached = chainReversed[chainReversed.length - 1];
    const fallbackAncestors =
      user.ancestorDeptIds && user.ancestorDeptIds.length > 0
        ? user.ancestorDeptIds
        : primary
          ? deptMap.get(primary)?.ancestorDeptIds
          : undefined;

    if (fallbackAncestors && fallbackAncestors.length > 0) {
      const topNode = topReached ? deptMap.get(topReached) : undefined;
      const needsFallbackWalk =
        !topNode || (topNode.parentDeptId !== null && !visited.has(topNode.parentDeptId));
      if (needsFallbackWalk && topReached) {
        const idx = fallbackAncestors.lastIndexOf(topReached);
        if (idx > 0) {
          for (let i = idx - 1; i >= 0; i -= 1) {
            const ancId = fallbackAncestors[i]?.trim();
            if (ancId && !visited.has(ancId)) {
              visited.add(ancId);
              chainReversed.push(ancId);
            }
          }
        } else if (idx === -1 && chainReversed.length === 1 && !deptMap.has(primary)) {
          for (let i = fallbackAncestors.length - 1; i >= 0; i -= 1) {
            const ancId = fallbackAncestors[i]?.trim();
            if (ancId && !visited.has(ancId)) {
              visited.add(ancId);
              chainReversed.push(ancId);
            }
          }
        }
      }
    }

    const orderedIds = chainReversed.reverse();
    const resolvedNodes: Array<{ readonly deptId: string; readonly name: string }> = [];
    for (const deptId of orderedIds) {
      const node = deptMap.get(deptId);
      if (isSnapshotRootDept(deptId, node)) continue;
      const name = node?.name?.trim() || deptId;
      resolvedNodes.push({ deptId, name });
    }

    const l1 = resolvedNodes[0];
    const l2 = resolvedNodes[1];
    const departmentPath = resolvedNodes.map((n) => n.name);
    const primaryNode = primary ? deptMap.get(primary) : undefined;
    const normalizedPrimaryDeptId = primary
      ? isSnapshotRootDept(primary, primaryNode)
        ? 'dept_root'
        : primary
      : '';
    const normalizedDeptIds = (user.deptIds ?? [])
      .map((id: string) => id.trim())
      .filter((id: string) => Boolean(id) && !isSnapshotRootDept(id, deptMap.get(id)));

    mapped.push({
      userId: user.userId,
      ...(openId ? { open_id: openId } : {}),
      name: user.displayName,
      ...(email ? { email } : {}),
      ...(jobTitle ? { jobTitle } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      primaryDeptId: normalizedPrimaryDeptId,
      ...(normalizedDeptIds.length > 0 ? { deptIds: normalizedDeptIds } : {}),
      ...(l1 ? { l1DeptId: l1.deptId, l1DeptName: l1.name } : {}),
      ...(l2 ? { l2DeptId: l2.deptId, l2DeptName: l2.name } : {}),
      departmentPath,
      isDemoData: Boolean(user.isDemoData),
    });
  }
  return mapped;
}

export function deriveCurrentUser(user: AuthUserIdentity | null): CurrentUser {
  if (!user) return GUEST_USER;
  if (user.isGuest === true) {
    return {
      nameZh: '访客',
      nameEn: 'Guest',
      username: user.userId,
      email: '',
      departmentZh: '只读展示',
      departmentEn: 'Read-only Showcase',
    };
  }

  const trimmedDeptName = user.departmentName?.trim();
  const trimmedDeptId = user.departmentId?.trim() ?? '';
  let dept: { zh: string; en: string };
  if (trimmedDeptName) {
    dept = { zh: trimmedDeptName, en: trimmedDeptName };
  } else if (DEPT_DISPLAY_LABELS[trimmedDeptId]) {
    dept = DEPT_DISPLAY_LABELS[trimmedDeptId];
  } else if (
    trimmedDeptId &&
    trimmedDeptId !== 'dept_root' &&
    trimmedDeptId !== 'dept_external'
  ) {
    dept = { zh: trimmedDeptId, en: trimmedDeptId };
  } else {
    dept = { zh: '未分配部门', en: 'Unassigned' };
  }

  const trimmedEmail = user.email?.trim();
  const email = trimmedEmail
    ? trimmedEmail
    : user.isDemoData
      ? `${user.externalSubjectId ?? user.userId}@demo.local`
      : '';

  const avatarUrl = sanitizeAvatarUrl(user.avatarUrl);

  return {
    nameZh: user.displayName,
    nameEn: user.displayName,
    username: user.userId,
    email,
    departmentZh: dept.zh,
    departmentEn: dept.en,
    ...(avatarUrl !== undefined ? { avatarUrl } : {}),
  };
}

export type ThemeMode = ColorScheme;
export type AccentColor =
  | 'neutral'
  | 'blue'
  | 'violet'
  | 'green'
  | 'amber'
  | 'coral'
  | 'rose';

export type SettingsSectionId = 'general' | 'account' | 'appearance' | 'shortcuts';

export type FavoriteKind = 'project' | 'person' | 'department' | 'client' | 'view';
export type FavoriteViewMode = 'table' | 'kanban' | 'timeline' | 'calendar' | 'list';
export type TableDensity = 'compact' | 'standard' | 'comfortable';
export type FavoriteQuickFilter = 'all' | 'active' | 'risk';
export type PersonDetailReturnRoute = RouteId;
export type ProjectDetailTab = 'ledger' | 'budget' | 'activity';
export type {
  FavoriteDetailRouteId,
  FavoriteViewRouteId,
  PermissionsTabId,
  WorkbenchHistoryState,
};

export {
  FAVORITABLE_DETAIL_ROUTES,
  FAVORITABLE_VIEW_ROUTES,
  NON_FAVORITABLE_ROUTES,
  ROUTE_STATE_SCHEMAS,
  buildCanonicalRouteUrl,
  buildInheritedSearchForRoute,
  canonicalizeFavoriteRouteUrl,
  decodeFilterConditionsParam,
  deriveFavoriteRouteUrl,
  encodeFilterConditionsParam,
  isFavoritableDetailRoute,
  isFavoritableViewRoute,
  isRouteFavoritable,
  isTableIdAllowedByPermissions,
  normalizeFavoriteViewRoute,
  pruneFilterConditionsByPermissions,
  routeSupportsVariant,
  sanitizeAndPruneRouteUrl,
};

export const FAVORITABLE_VIEW_ROUTE_META: Record<
  FavoriteViewRouteId,
  { readonly labelZh: string; readonly labelEn: string }
> = {
  projects: { labelZh: '项目表格', labelEn: 'Projects Table' },
  clients: { labelZh: '客户', labelEn: 'Clients' },
  'dept-table': { labelZh: '部门数据表', labelEn: 'Departments Table' },
  'people-table': { labelZh: '人员数据表', labelEn: 'People Table' },
  departments: { labelZh: '部门分析', labelEn: 'Department Analysis' },
  'people-cost': { labelZh: '人员成本', labelEn: 'People Cost' },
  'manager-efficiency': { labelZh: '经理人效', labelEn: 'Manager Efficiency' },
  pivot: { labelZh: '透视分析', labelEn: 'Pivot Analysis' },
  funnel: { labelZh: '漏斗分析', labelEn: 'Funnel Analysis' },
};

export interface DepartmentSelectOption {
  readonly value: DepartmentKey | 'all';
  readonly label: string;
}

export interface ProjectPhaseOption {
  readonly key: string;
  readonly code: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly bucketKey: ProjectStatusKey;
}

export type CustomViewRouteId =
  | 'projects'
  | 'departments'
  | 'dept-table'
  | 'people-table'
  | 'people-cost'
  | 'manager-efficiency'
  | 'activities';

export interface SavedViewFilterCondition {
  field: string;
  operator: FilterOperator;
  values: string[];
}

export interface SavedCustomView {
  id: string;
  route: CustomViewRouteId;
  name: string;
  nameEn?: string;
  builtIn?: boolean;
  departmentScope?: DepartmentKey | 'all';
  search?: string;
  conditions?: SavedViewFilterCondition[];
  viewMode?: FavoriteViewMode;
  quickFilter?: FavoriteQuickFilter;
  groupBy?: string;
  sortKey?: string;
  sortDir?: 1 | -1;
  sortMode?: 'hierarchy' | 'flat';
  visibleColumns?: Record<string, boolean>;
  columnOrder?: string[];
  density?: TableDensity;
  showGridlines?: boolean;
  showSummaryBar?: boolean;
  summaryMetricIds?: string[];
  columnWidths?: Record<string, number>;
  showAllStatuses?: boolean;
  kanbanFieldId?: string;
  kanbanWipLimit?: number | null;
  kanbanSummaryFieldIds?: string[];
  timelineFirstColumnFieldId?: string;
  timelineStartFieldId?: string;
  timelineEndFieldId?: string;
  timelineScale?: 'week' | 'month' | 'quarter';
  timelineZoom?: 'focus2026' | 'full';
  timelineGroupFieldId?: string;
  calendarDateFieldId?: string;
  calendarDisplay?: 'month' | 'agenda';
  calendarWeekStartsOn?: 'monday' | 'sunday';
  calendarTab?: string;
  calendarScope?: 'month' | 'day';
  dateRangePreset?: DateRangePresetId | 'custom';
  dateRange?: DateRangeValue;
}

export interface FavoriteEntry {
  id: string;
  kind: FavoriteKind;
  labelZh: string;
  labelEn: string;
  routeUrl?: string;
  contractNo?: string;
  personKey?: string;
  departmentKey?: string;
  clientKey?: string;
  targetId?: string;
  route?: FavoriteViewRouteId;
  savedViewId?: string;
  viewMode?: FavoriteViewMode;
  quickFilter?: FavoriteQuickFilter;
}

export interface PendingAiPrompt {
  id: number;
  text: string;
}

export interface AiChartChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiChartChatSession {
  id: string;
  title: string;
  messages: AiChartChatMessage[];
  updatedAt: number;
}

export interface WorkbenchContextValue {
  route: RouteId;
  locationSearch: string;
  currentRouteUrl: string;
  historyState: WorkbenchHistoryState | null;
  historyPopSeq: number;
  setRouteQueryParams: (
    patch: Record<string, string | null | undefined>,
    options?: { replace?: boolean; route?: RouteId },
  ) => void;
  registerHistorySnapshotCollector: (
    collector: () => Partial<
      Pick<WorkbenchHistoryState, 'scrollTop' | 'scrollTargets' | 'pageMeta'>
    > | null,
  ) => () => void;
  navigate: (route: RouteId) => void;
  navigateToUrl: (targetUrl: string, options?: { replace?: boolean }) => void;
  permissionsTab: PermissionsTabId;
  setPermissionsTab: (tab: PermissionsTabId) => void;
  openPermissionsTab: (tab: PermissionsTabId) => void;
  selectedProjectContract: string | null;
  projectDetailTab: ProjectDetailTab;
  setProjectDetailTab: (tab: ProjectDetailTab) => void;
  openProjectDetail: (contractNo: string, tab?: ProjectDetailTab) => void;
  closeProjectDetail: () => void;
  selectedPersonKey: string | null;
  personDetailReturnRoute: PersonDetailReturnRoute;
  openPersonDetail: (
    personKey: string,
    fromRoute?: PersonDetailReturnRoute,
  ) => void;
  closePersonDetail: () => void;
  selectedDepartmentKey: string | null;
  departmentDetailReturnRoute: RouteId;
  openDepartmentDetail: (deptKey: string, fromRoute?: RouteId) => void;
  closeDepartmentDetail: () => void;
  selectedClientKey: string | null;
  clientDetailReturnRoute: RouteId;
  openClientDetail: (clientKey: string, fromRoute?: RouteId) => void;
  closeClientDetail: () => void;
  currentUser: CurrentUser;
  role: RoleId;
  setRole: (role: RoleId) => void;
  departmentScope: DepartmentKey | 'all';
  setDepartmentScope: (scope: DepartmentKey | 'all') => void;
  timeRange: TimeRangeId;
  setTimeRange: (range: TimeRangeId) => void;
  datasetDateBounds: DatasetDateBounds;
  dateRange: DateRangeValue;
  dateRangePreset: DateRangePresetId | 'custom';
  isDateRangeCustomized: boolean;
  setDateRange: (range: DateRangeValue, preset?: DateRangePresetId | 'custom') => void;
  setDateRangePreset: (preset: DateRangePresetId) => void;
  resetDateRange: () => void;
  resolvePageDateRange: (pageDefault: 'today' | 'month' | 'ytd') => {
    range: DateRangeValue;
    preset: DateRangePresetId | 'custom';
    isCustomized: boolean;
  };
  includePeriodExpense: boolean;
  setIncludePeriodExpense: (include: boolean) => void;

  appearance: Appearance;
  setAppearance: (appearance: Appearance) => void;
  resolvedScheme: ColorScheme;
  lightTheme: LightPaletteId;
  setLightTheme: (theme: LightPaletteId) => void;
  darkTheme: DarkPaletteId;
  setDarkTheme: (theme: DarkPaletteId) => void;
  activePalette: PaletteId;
  themeFamily: ThemeFamilyId;
  setThemeFamily: (family: ThemeFamilyId) => void;
  contrast: ContrastMode;
  setContrast: (contrast: ContrastMode) => void;
  reduceMotion: boolean;
  setReduceMotion: (reduce: boolean) => void;

  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  accent: AccentColor;
  setAccent: (accent: AccentColor) => void;

  settingsOpen: boolean;
  settingsSection: SettingsSectionId;
  setSettingsSection: (section: SettingsSectionId) => void;
  openSettings: (section?: SettingsSectionId) => void;
  closeSettings: () => void;

  timezonePreference: TimezonePreference;
  resolvedTimezone: string;
  browserTimezone: string;
  setTimezonePreference: (next: TimezonePreference) => void;

  favorites: FavoriteEntry[];
  toggleFavoriteProject: (project: {
    contractNo: string;
    name: string;
    labelEn?: string;
    routeUrl?: string;
  }) => void;
  toggleFavoritePerson: (person: {
    key: string;
    name: string;
    labelEn?: string;
    routeUrl?: string;
  }) => void;
  toggleFavoriteDepartment: (dept: {
    key: string;
    name: string;
    nameEn?: string;
    labelEn?: string;
    routeUrl?: string;
  }) => void;
  toggleFavoriteClient: (client: {
    key: string;
    name: string;
    labelEn?: string;
    routeUrl?: string;
  }) => void;
  toggleFavoriteView: (view: {
    id?: string;
    labelZh: string;
    labelEn: string;
    routeUrl?: string;
    route?: FavoriteViewRouteId;
    savedViewId?: string;
    viewMode?: FavoriteViewMode;
    quickFilter?: FavoriteQuickFilter;
  }) => void;
  removeFavorite: (id: string) => void;
  reorderFavorites: (orderedIds: readonly string[]) => void;
  resetFavorites: () => void;
  isProjectFavorited: (contractNo: string) => boolean;
  isPersonFavorited: (personKey: string) => boolean;
  isDepartmentFavorited: (deptKey: string) => boolean;
  isClientFavorited: (clientKey: string) => boolean;
  isRouteUrlFavorited: (routeUrl?: string) => boolean;
  isViewFavorited: (
    viewModeOrId: FavoriteViewMode | FavoriteViewRouteId | string,
    quickFilterOrSavedViewId?: FavoriteQuickFilter | string,
  ) => boolean;
  projectsViewMode: FavoriteViewMode;
  setProjectsViewMode: (mode: FavoriteViewMode) => void;
  projectsQuickFilter: FavoriteQuickFilter;
  setProjectsQuickFilter: (filter: FavoriteQuickFilter) => void;
  openFavorite: (entry: FavoriteEntry) => void;

  savedViews: SavedCustomView[];
  savedViewApplySeq: number;
  savedViewApplyFromUrl: boolean;
  visibleEntityFilterSets: {
    readonly visiblePersonKeys: ReadonlySet<string>;
    readonly visibleProjectContracts: ReadonlySet<string>;
    readonly visibleProjectNames: ReadonlySet<string>;
    readonly visibleClientKeys: ReadonlySet<string>;
    readonly visibleDepartmentKeys: ReadonlySet<string>;
  } | null;
  activeSavedViewId: (route: CustomViewRouteId) => string | null;
  selectSavedView: (route: CustomViewRouteId, viewId: string | null) => void;
  saveCustomView: (view: Omit<SavedCustomView, 'id' | 'builtIn'>) => SavedCustomView | null;
  deleteCustomView: (id: string) => void;
  resetActiveView: (route: CustomViewRouteId) => void;

  isAuthenticated: boolean;
  isGuest: boolean;
  guestEnabled: boolean;
  authPhase: BiShellAuthPhase;
  authProviders: AuthProvidersResponse | null;
  loadingAuthProviders: boolean;
  authProvidersError: string | null;
  authNotice: BiShellNotice | null;
  signingOut: boolean;
  postLoginPath: string;
  retryAuthProviders: () => void;
  loginWithProvider: (options?: BiShellLoginOptions) => void;
  loginAsGuest: (returnTo?: string) => Promise<BiShellGuestLoginResult>;
  authUser: AuthUserIdentity | null;
  authSession: AuthSessionView | null;
  apiBaseUrl?: string;
  fetchProtected?: typeof fetch;
  fetchImpl?: typeof fetch;
  loginWithFeishu: () => void;
  logout: () => void;
  rememberedAccount: RememberedAccountProfile | null;
  clearRememberedAccount: () => void;

  aiOpen: boolean;
  setAiOpen: (open: boolean) => void;
  aiStatus: MascotStatus;
  setAiStatus: (status: MascotStatus) => void;
  askAi: (prompt: string) => void;
  openAiWithPrompt: (prompt: string) => void;
  pendingAiPrompt: PendingAiPrompt | null;
  clearPendingAiPrompt: () => void;
  aiChartSessions: AiChartChatSession[];
  activeAiChartSessionId: string | null;
  aiChartSyncSeq: number;
  upsertChartAiChat: (session: {
    id: string;
    title: string;
    messages: AiChartChatMessage[];
  }) => void;
  clearActiveChartAiChat: () => void;
  activeDrilldown: DrilldownQuery | null;
  openDrilldown: (query: DrilldownQuery) => void;
  tryDrilldown: (query: DrilldownQuery) => void;
  closeDrilldown: () => void;

  dataset: BiDataset;
  taxonomy: DatasetTaxonomyManifest | null;
  datasetReady: boolean;
  dataLoading: boolean;
  dataError: string | null;
  departmentOptions: readonly DepartmentSelectOption[];
  projectPhaseOptions: readonly ProjectPhaseOption[];
  getDepartmentLabel: (key: DepartmentKey | 'all') => string;

  authz: TwoLayerAuthzSnapshot | null;
  authzReady: boolean;
  effectivePermissions: EffectivePermissionsResponse;
  effectivePermissionsReady: boolean;
  refreshEffectivePermissions: () => Promise<EffectivePermissionsResponse | null>;
  detailScope: DetailDrilldownScope;
  canDrilldown: boolean;
  allowedDetailDepts: readonly string[];
  allowedDetailDeptKeys: readonly DepartmentKey[];
  allowPeriodExpenseDetail: boolean;

  directoryUsers: readonly DirectoryUserItem[];
  resolveDirectoryUser: (query?: { userId?: string | null; name?: string | null }) => DirectoryUserItem | undefined;
  hydrateDirectoryUsersFromOrgSnapshot?: (snapshot: OrgDirectorySnapshot | null) => void;
}

const VALID_ROUTES: readonly RouteId[] = [
  'overview',
  'overview-month',
  'overview-today',
  'activities',
  'departments',
  'projects',
  'clients',
  'dept-table',
  'people-table',
  'pivot',
  'funnel',
  'people-cost',
  'manager-efficiency',
  'project-detail',
  'person-detail',
  'department-detail',
  'client-detail',
  'permissions',
  'login',
  'status',
  'device',
];

const TOP_LEVEL_LIST_ROUTES: readonly RouteId[] = [
  'overview',
  'overview-today',
  'overview-month',
  'activities',
  'projects',
  'clients',
  'departments',
  'dept-table',
  'people-table',
  'people-cost',
  'manager-efficiency',
  'pivot',
  'funnel',
];

function isTopLevelListRoute(route: RouteId | undefined): route is RouteId {
  return Boolean(route && TOP_LEVEL_LIST_ROUTES.includes(route));
}

const VALID_ACCENTS: readonly AccentColor[] = [
  'neutral',
  'blue',
  'violet',
  'green',
  'amber',
  'coral',
  'rose',
];

const NAV_EVENT = 'workbench:navigate';

const VALID_CUSTOM_VIEW_ROUTES: readonly string[] = [
  'projects',
  'departments',
  'dept-table',
  'people-table',
  'people-cost',
  'manager-efficiency',
  'activities',
  'calendar',
];

function storageKey(prefix: string, suffix: string): string {
  return `${prefix}:${suffix}`;
}

export function getScopedStorageKey(baseKey: string, userId?: string | null): string {
  const normalized = typeof userId === 'string' ? userId.trim() : '';
  if (!normalized || normalized === 'guest' || normalized === 'anonymous') {
    return `${baseKey}:anonymous`;
  }
  return `${baseKey}:${normalized}`;
}

function purgeLegacyUnscopedStorage(prefix: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(storageKey(prefix, 'favorites-v3'));
    localStorage.removeItem(storageKey(prefix, 'saved-views-v1'));
  } catch {}
}

export interface VisibleEntityLists {
  visibleProjects: ProjectItem[];
  visibleRecords: CashflowRecord[];
  visibleProjectContracts: ReadonlySet<string>;
  visibleClientQuickStats: ReadonlyMap<
    string,
    { projectCount: number; contractTotalCny: number }
  >;
  visibleClientKeys: string[];
  visiblePersonKeys: string[];
  visiblePersonKeySet: ReadonlySet<string>;
  visibleDepartmentKeys: string[];
  visibleDepartmentKeySet: ReadonlySet<string>;
  laborDenied: boolean;
}

function isDepartmentKeyAllowedByScope(
  deptKey: string,
  effectivePermissions: EffectivePermissionsResponse | null | undefined,
  variableScope: ParsedVariableScope,
  pageId?: string,
): boolean {
  if (deptKey.startsWith('l2:')) {
    const remainder = deptKey.slice(3);
    const colonIdx = remainder.indexOf(':');
    const opts = pageId ? { pageId } : undefined;
    if (colonIdx > 0) {
      const parentKey = remainder.slice(0, colonIdx).trim();
      const l2Name = remainder.slice(colonIdx + 1).trim();
      return isL2SubDeptAllowed(l2Name, parentKey, effectivePermissions, opts);
    }
    return isL2SubDeptAllowed(remainder.trim(), undefined, effectivePermissions, opts);
  }
  return variableScope.isWildcard || variableScope.allowedL1Set.has(deptKey);
}

export function computeVisibleEntityLists(params: {
  dataset: BiDataset;
  allClientKeys: readonly string[];
  allPersonKeys: readonly string[];
  allDepartmentKeys: readonly string[];
  effectivePermissions: EffectivePermissionsResponse | null | undefined;
  variableScope?: ParsedVariableScope;
  pageId?: string;
}): VisibleEntityLists {
  const {
    dataset,
    allClientKeys,
    allPersonKeys,
    allDepartmentKeys,
    effectivePermissions,
    pageId,
  } = params;
  const variableScope = params.variableScope ?? parseVariableScope(effectivePermissions, pageId);
  const dsRestrictionActive = Boolean(
    effectivePermissions && !effectivePermissions.isAdmin && !effectivePermissions.isGuest,
  );

  const visibleProjects = dataset.projects.filter((p) =>
    isProjectAllowedByDataSource(p, effectivePermissions),
  );
  const visibleProjectContracts = new Set(
    visibleProjects.map((p) => p.contractNo.trim()).filter(Boolean),
  );
  const visibleRecords = dataset.records.filter((r) =>
    isRecordAllowedByDataSource(r, effectivePermissions),
  );

  const visibleClientQuickStats = new Map<
    string,
    { projectCount: number; contractTotalCny: number }
  >();
  for (const p of visibleProjects) {
    const clientName = p.client?.trim();
    if (!clientName) continue;
    const prev = visibleClientQuickStats.get(clientName);
    if (prev) {
      prev.projectCount += 1;
      prev.contractTotalCny += p.contractAmountCny;
    } else {
      visibleClientQuickStats.set(clientName, {
        projectCount: 1,
        contractTotalCny: p.contractAmountCny,
      });
    }
  }
  const visibleClientNamesFromRecords = new Set(
    visibleRecords.map((r) => r.counterparty?.trim()).filter((v): v is string => Boolean(v)),
  );
  const hasClientDsRestriction =
    dsRestrictionActive &&
    Boolean(
      effectivePermissions?.dataSources?.contracts ||
        effectivePermissions?.dataSources?.collections,
    );
  const visibleClientKeys = allClientKeys.filter(
    (clientKey) =>
      !hasClientDsRestriction ||
      visibleClientQuickStats.has(clientKey) ||
      visibleClientNamesFromRecords.has(clientKey),
  );

  const hasPersonDsRestriction =
    dsRestrictionActive &&
    Boolean(
      effectivePermissions?.dataSources?.labor_cost ||
        effectivePermissions?.dataSources?.expenses ||
        effectivePermissions?.dataSources?.contracts,
    );
  const laborDenied =
    dsRestrictionActive &&
    (effectivePermissions?.dataSources?.labor_cost?.allowed === false ||
      effectivePermissions?.dataSources?.labor_cost?.mode === 'denied');
  const contractsDenied =
    dsRestrictionActive &&
    (effectivePermissions?.dataSources?.contracts?.allowed === false ||
      effectivePermissions?.dataSources?.contracts?.mode === 'denied');
  const visiblePersonKeys = allPersonKeys.filter((personKey) => {
    if (!hasPersonDsRestriction) {
      return true;
    }
    if (laborDenied && contractsDenied) {
      return visibleRecords.some((r) => r.owner?.trim() === personKey);
    }
    const inProjects = visibleProjects.some(
      (p) => p.salesOwner?.trim() === personKey || p.pm?.trim() === personKey,
    );
    const inRecords = visibleRecords.some((r) => r.owner?.trim() === personKey);
    return inProjects || inRecords;
  });
  const visiblePersonKeySet = new Set(visiblePersonKeys);

  const visibleDepartmentKeys = allDepartmentKeys.filter((deptKey) =>
    isDepartmentKeyAllowedByScope(deptKey, effectivePermissions, variableScope, pageId),
  );
  const visibleDepartmentKeySet = new Set(visibleDepartmentKeys);

  return {
    visibleProjects,
    visibleRecords,
    visibleProjectContracts,
    visibleClientQuickStats,
    visibleClientKeys,
    visiblePersonKeys,
    visiblePersonKeySet,
    visibleDepartmentKeys,
    visibleDepartmentKeySet,
    laborDenied,
  };
}

export interface FilterVisibleFavoritesInput {
  favorites: readonly FavoriteEntry[];
  effectivePermissions: EffectivePermissionsResponse | null | undefined;
  visibleProjectContracts: ReadonlySet<string>;
  visiblePersonKeys: ReadonlySet<string>;
  visibleDepartmentKeys?: ReadonlySet<string>;
  visibleClientKeys?: ReadonlySet<string>;
}

export function filterVisibleFavorites({
  favorites,
  effectivePermissions,
  visibleProjectContracts,
  visiblePersonKeys,
  visibleDepartmentKeys,
  visibleClientKeys,
}: FilterVisibleFavoritesInput): FavoriteEntry[] {
  const variableScope = parseVariableScope(effectivePermissions);
  return favorites.filter((fav) => {
    if (fav.routeUrl && !canonicalizeFavoriteRouteUrl(fav.routeUrl)) {
      return false;
    }
    if (fav.kind === 'view') {
      const rawRoute = fav.route as string | undefined;
      const targetRoute: FavoriteViewRouteId | undefined = rawRoute
        ? normalizeFavoriteViewRoute(rawRoute)
        : fav.routeUrl
          ? normalizeFavoriteViewRoute(
              parseRoutePathname(
                fav.routeUrl.split('?')[0] ?? fav.routeUrl,
                fav.routeUrl.includes('?') ? fav.routeUrl.slice(fav.routeUrl.indexOf('?')) : '',
              ).route,
            )
          : 'projects';
      if (!targetRoute) return false;
      return isPageAllowed(targetRoute, effectivePermissions);
    }
    if (fav.kind === 'project') {
      if (!isPageAllowed('project-detail', effectivePermissions)) return false;
      const contractNo = fav.contractNo?.trim();
      return Boolean(contractNo && visibleProjectContracts.has(contractNo));
    }
    if (fav.kind === 'person') {
      if (!isPageAllowed('person-detail', effectivePermissions)) return false;
      const personKey = fav.personKey?.trim();
      return Boolean(personKey && visiblePersonKeys.has(personKey));
    }
    if (fav.kind === 'department') {
      if (!isPageAllowed('department-detail', effectivePermissions)) return false;
      const deptKey = (fav.departmentKey ?? fav.targetId)?.trim();
      if (!deptKey) return false;
      if (!isDepartmentKeyAllowedByScope(deptKey, effectivePermissions, variableScope)) {
        return false;
      }
      if (visibleDepartmentKeys !== undefined) {
        return visibleDepartmentKeys.has(deptKey);
      }
      return true;
    }
    if (fav.kind === 'client') {
      if (!isPageAllowed('client-detail', effectivePermissions)) return false;
      const clientKey = (fav.clientKey ?? fav.targetId)?.trim();
      if (!clientKey) return false;
      if (visibleClientKeys !== undefined) {
        return visibleClientKeys.has(clientKey);
      }
      return true;
    }
    return false;
  });
}

function normalizeCustomViewRoute(route: string): CustomViewRouteId {
  return route === 'calendar'
    ? 'activities'
    : (route as CustomViewRouteId);
}

const DATE_RANGE_CUSTOM_VIEW_ROUTES = new Set<CustomViewRouteId>([
  'departments',
  'people-cost',
  'manager-efficiency',
]);

export interface SavedViewDateSpec {
  preset: DateRangePresetId | 'custom';
  range?: DateRangeValue;
}

function isValidDateRangePresetId(value: unknown): value is DateRangePresetId {
  return (
    typeof value === 'string' &&
    (DEFAULT_DATE_RANGE_PRESETS as readonly string[]).includes(value)
  );
}

export function resolveSavedViewDateRangeSpec(
  view: Pick<SavedCustomView, 'dateRangePreset' | 'dateRange'> | undefined,
): SavedViewDateSpec | null {
  if (!view) return null;
  if (isValidDateRangePresetId(view.dateRangePreset)) {
    return { preset: view.dateRangePreset };
  }
  if (
    view.dateRange &&
    isValidIsoDate(view.dateRange.startDate) &&
    isValidIsoDate(view.dateRange.endDate)
  ) {
    return {
      preset: 'custom',
      range: normalizeDateRange(view.dateRange),
    };
  }
  return null;
}

export function getSavedViewDateBaseline(
  view: SavedCustomView | undefined,
  pageDefaultPreset: DateRangePresetId = 'ytd',
): SavedViewDateSpec {
  return resolveSavedViewDateRangeSpec(view) ?? { preset: pageDefaultPreset };
}

export function isDateRangeDirtyAgainstBaseline(
  current: { preset: DateRangePresetId | 'custom'; range: DateRangeValue },
  baseline: SavedViewDateSpec,
  bounds?: { minDate?: string; maxDate?: string },
): boolean {
  if (current.preset !== baseline.preset) return true;
  if (current.preset === 'custom') {
    const minDate = bounds?.minDate || undefined;
    const maxDate = bounds?.maxDate || undefined;
    const expected = baseline.range
      ? normalizeDateRange(baseline.range, minDate, maxDate)
      : { startDate: '', endDate: '' };
    const hasValidCurrent =
      isValidIsoDate(current.range.startDate) && isValidIsoDate(current.range.endDate);
    const actual = hasValidCurrent
      ? normalizeDateRange(current.range, minDate, maxDate)
      : {
          startDate: current.range.startDate || '',
          endDate: current.range.endDate || '',
        };
    return actual.startDate !== expected.startDate || actual.endDate !== expected.endDate;
  }
  return false;
}

export function buildSavedViewDatePayload(current: {
  preset: DateRangePresetId | 'custom';
  range: DateRangeValue;
}): Pick<SavedCustomView, 'dateRangePreset' | 'dateRange'> {
  if (current.preset !== 'custom') {
    return { dateRangePreset: current.preset };
  }
  return {
    dateRangePreset: 'custom',
    dateRange: normalizeDateRange(current.range),
  };
}

function sanitizeSavedViewDateFields<
  T extends Pick<SavedCustomView, 'dateRangePreset' | 'dateRange'>,
>(view: T): T {
  const { dateRangePreset: _rawPreset, dateRange: _rawRange, ...rest } = view;
  const spec = resolveSavedViewDateRangeSpec(view);
  if (!spec) {
    return rest as T;
  }
  if (spec.preset !== 'custom') {
    return {
      ...rest,
      dateRangePreset: spec.preset,
    } as T;
  }
  if (spec.range) {
    return {
      ...rest,
      dateRangePreset: 'custom',
      dateRange: spec.range,
    } as T;
  }
  return rest as T;
}

function buildDefaultSavedViews(): SavedCustomView[] {
  return [
    {
      id: 'starter-projects-risk-kanban',
      route: 'projects',
      name: '风险看板',
      nameEn: 'Risk Kanban',
      builtIn: true,
      viewMode: 'kanban',
      quickFilter: 'risk',
      kanbanFieldId: 'stage',
      showAllStatuses: false,
      kanbanWipLimit: null,
      kanbanSummaryFieldIds: [],
    },
    {
      id: 'starter-projects-timeline',
      route: 'projects',
      name: '项目甘特图',
      nameEn: 'Project Gantt',
      builtIn: true,
      viewMode: 'timeline',
      quickFilter: 'all',
      timelineFirstColumnFieldId: 'name',
      timelineStartFieldId: 'ganttStart',
      timelineEndFieldId: 'ganttEnd',
      timelineScale: 'month',
      timelineZoom: 'focus2026',
      timelineGroupFieldId: 'none',
    },
  ];
}

function isValidSavedCustomView(value: unknown): value is SavedCustomView {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { id?: unknown; name?: unknown; route?: unknown };
  if (typeof candidate.id !== 'string' || !candidate.id) return false;
  if (typeof candidate.name !== 'string' || !candidate.name.trim()) return false;
  if (
    typeof candidate.route !== 'string' ||
    !VALID_CUSTOM_VIEW_ROUTES.includes(candidate.route)
  ) {
    return false;
  }
  return true;
}

function loadInitialSavedViews(
  prefix: string,
  userId?: string | null,
): SavedCustomView[] {
  const defaults = buildDefaultSavedViews();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(
      getScopedStorageKey(storageKey(prefix, 'saved-views-v1'), userId),
    );
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    const defaultsById = new Map(defaults.map((d) => [d.id, d]));
    const loaded = parsed.filter(isValidSavedCustomView).map((view) => {
      const starterDefaults = defaultsById.get(view.id);
      return sanitizeSavedViewDateFields({
        ...(starterDefaults ?? null),
        ...view,
        route: normalizeCustomViewRoute(view.route),
        builtIn: view.id.startsWith('starter-') ? true : Boolean(view.builtIn),
        ...(view.id === 'starter-projects-timeline'
          ? { name: '项目甘特图', nameEn: 'Project Gantt' }
          : null),
      });
    });
    const existingIds = new Set(loaded.map((v) => v.id));
    const missingBuiltIns = defaults.filter((d) => !existingIds.has(d.id));
    return missingBuiltIns.length > 0 ? [...missingBuiltIns, ...loaded] : loaded;
  } catch {
    return defaults;
  }
}

export {
  FAVORITES_SAVED_VIEW_SCOPE,
  buildDefaultFavorites,
  buildFavoriteSavedViewId,
  isLegacyAutoSeededDefaultFavorite,
  isUntouchedLegacyDefaultFavorites,
};

function isValidFavoriteEntry(value: unknown): value is FavoriteEntry {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<FavoriteEntry>;
  if (typeof candidate.id !== 'string' || !candidate.id) return false;
  if (
    candidate.kind !== 'project' &&
    candidate.kind !== 'person' &&
    candidate.kind !== 'department' &&
    candidate.kind !== 'client' &&
    candidate.kind !== 'view'
  ) {
    return false;
  }
  if (typeof candidate.labelZh !== 'string' || typeof candidate.labelEn !== 'string') {
    return false;
  }
  if (candidate.routeUrl !== undefined) {
    if (typeof candidate.routeUrl !== 'string' || !canonicalizeFavoriteRouteUrl(candidate.routeUrl)) {
      return false;
    }
  }
  if (candidate.kind === 'project' && typeof candidate.contractNo !== 'string') {
    return false;
  }
  if (
    candidate.kind === 'person' &&
    (typeof candidate.personKey !== 'string' || !candidate.personKey.trim())
  ) {
    return false;
  }
  if (candidate.kind === 'department') {
    const deptKey =
      typeof candidate.departmentKey === 'string' && candidate.departmentKey.trim()
        ? candidate.departmentKey.trim()
        : typeof candidate.targetId === 'string' && candidate.targetId.trim()
          ? candidate.targetId.trim()
          : '';
    if (!deptKey) return false;
  }
  if (candidate.kind === 'client') {
    const clientKey =
      typeof candidate.clientKey === 'string' && candidate.clientKey.trim()
        ? candidate.clientKey.trim()
        : typeof candidate.targetId === 'string' && candidate.targetId.trim()
          ? candidate.targetId.trim()
          : '';
    if (!clientKey) return false;
  }
  if (candidate.kind === 'view' && candidate.route !== undefined) {
    if (
      typeof candidate.route !== 'string' ||
      !normalizeFavoriteViewRoute(candidate.route)
    ) {
      return false;
    }
  }
  return true;
}

function normalizeFavoriteEntry(value: unknown): FavoriteEntry | null {
  if (!isValidFavoriteEntry(value)) return null;
  let next: FavoriteEntry = value;
  if (next.kind === 'view' && next.route) {
    const normalizedRoute = normalizeFavoriteViewRoute(next.route as string);
    if (!normalizedRoute) return null;
    if (normalizedRoute !== next.route) {
      next = { ...next, route: normalizedRoute };
    }
  }
  if (next.kind === 'department') {
    const deptKey = (next.departmentKey ?? next.targetId)?.trim();
    if (deptKey && (next.departmentKey !== deptKey || next.targetId !== deptKey)) {
      next = { ...next, departmentKey: deptKey, targetId: deptKey };
    }
  }
  if (next.kind === 'client') {
    const clientKey = (next.clientKey ?? next.targetId)?.trim();
    if (clientKey && (next.clientKey !== clientKey || next.targetId !== clientKey)) {
      next = { ...next, clientKey, targetId: clientKey };
    }
  }
  if (next.routeUrl !== undefined) {
    const canonicalUrl = canonicalizeFavoriteRouteUrl(next.routeUrl);
    if (!canonicalUrl) return null;
    if (canonicalUrl !== next.routeUrl) {
      next = { ...next, routeUrl: canonicalUrl };
    }
  }
  return next;
}

function readLegacyFavoritesFromStorage(
  prefix: string,
  userId?: string | null,
): {
  readonly hasRawKey: boolean;
  readonly entries: FavoriteEntry[];
  readonly isUntouchedLegacyDefault: boolean;
  readonly strippedLegacyDefault: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      hasRawKey: false,
      entries: [],
      isUntouchedLegacyDefault: false,
      strippedLegacyDefault: false,
    };
  }
  try {
    const raw = localStorage.getItem(
      getScopedStorageKey(storageKey(prefix, 'favorites-v3'), userId),
    );
    if (raw === null) {
      return {
        hasRawKey: false,
        entries: [],
        isUntouchedLegacyDefault: false,
        strippedLegacyDefault: false,
      };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return {
        hasRawKey: true,
        entries: [],
        isUntouchedLegacyDefault: false,
        strippedLegacyDefault: false,
      };
    }
    const rawEntries: FavoriteEntry[] = [];
    for (const item of parsed) {
      const normalized = normalizeFavoriteEntry(item);
      if (normalized) rawEntries.push(normalized);
    }
    const isUntouchedLegacyDefault = isUntouchedLegacyDefaultFavorites(rawEntries);
    const entries = rawEntries.filter((entry) => !isLegacyAutoSeededDefaultFavorite(entry));
    const strippedLegacyDefault = entries.length !== rawEntries.length;
    return {
      hasRawKey: true,
      entries,
      isUntouchedLegacyDefault,
      strippedLegacyDefault,
    };
  } catch {
    return {
      hasRawKey: true,
      entries: [],
      isUntouchedLegacyDefault: false,
      strippedLegacyDefault: false,
    };
  }
}

function loadInitialFavorites(
  prefix: string,
  userId?: string | null,
): FavoriteEntry[] {
  const legacy = readLegacyFavoritesFromStorage(prefix, userId);
  if (legacy.strippedLegacyDefault && legacy.entries.length === 0) {
    try {
      localStorage.removeItem(
        getScopedStorageKey(storageKey(prefix, 'favorites-v3'), userId),
      );
    } catch {}
    return [];
  }
  return legacy.entries;
}

function loadInitialAppearancePreferences(prefix: string): AppearancePreferences {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE_PREFERENCES;
  try {
    const raw = localStorage.getItem(storageKey(prefix, 'appearance-v3'));
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      if (parsed && typeof parsed === 'object') {
        return {
          appearance: isAppearance(parsed.appearance)
            ? parsed.appearance
            : DEFAULT_APPEARANCE_PREFERENCES.appearance,
          contrast: normalizeContrastMode(parsed.contrast),
          lightTheme: isLightPalette(parsed.lightTheme)
            ? parsed.lightTheme
            : DEFAULT_APPEARANCE_PREFERENCES.lightTheme,
          darkTheme: isDarkPalette(parsed.darkTheme)
            ? parsed.darkTheme
            : DEFAULT_APPEARANCE_PREFERENCES.darkTheme,
          reduceMotion: Boolean(parsed.reduceMotion),
        };
      }
    }
    const legacyTheme = localStorage.getItem(storageKey(prefix, 'theme'));
    if (legacyTheme === 'light' || legacyTheme === 'dark') {
      return {
        ...DEFAULT_APPEARANCE_PREFERENCES,
        appearance: legacyTheme,
      };
    }
  } catch {}
  return DEFAULT_APPEARANCE_PREFERENCES;
}

function loadInitialAccent(prefix: string): AccentColor {
  if (typeof window === 'undefined') return 'neutral';
  try {
    const saved = localStorage.getItem(storageKey(prefix, 'accent'));
    if (saved && VALID_ACCENTS.includes(saved as AccentColor)) {
      return saved as AccentColor;
    }
  } catch {}
  return 'neutral';
}

export function loadInitialTimezonePreference(prefix: string): TimezonePreference {
  const browserTz = resolveBrowserTimezone();
  if (typeof window === 'undefined') return browserTz;
  try {
    const key = storageKey(prefix, 'timezone-v1');
    const raw = localStorage.getItem(key);
    if (isValidIanaTimezone(raw)) {
      return raw;
    }
    if (raw === AUTO_TIMEZONE_PREFERENCE) {
      localStorage.setItem(key, browserTz);
      return browserTz;
    }
  } catch {}
  return browserTz;
}

export function persistTimezonePreference(prefix: string, next: TimezonePreference): void {
  if (typeof window === 'undefined') return;
  const safeNext = isValidIanaTimezone(next) ? next : resolveBrowserTimezone();
  try {
    localStorage.setItem(storageKey(prefix, 'timezone-v1'), safeNext);
  } catch {}
}

function readPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

let popstateSequenceCounter = 0;

function extractEffectivePathAndSearch(locationLike: {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}): { pathname: string; search: string; hasRouteHash: boolean } {
  const hasRouteHash = Boolean(locationLike.hash && locationLike.hash.startsWith('#/'));
  if (!hasRouteHash) {
    return {
      pathname: normalizeCleanPath(locationLike.pathname),
      search: locationLike.search ?? '',
      hasRouteHash: false,
    };
  }
  const hashBody = locationLike.hash.slice(1);
  const qIdx = hashBody.indexOf('?');
  const hashPath = qIdx >= 0 ? hashBody.slice(0, qIdx) : hashBody;
  const hashSearch = qIdx >= 0 ? hashBody.slice(qIdx) : '';
  const mergedParams = new URLSearchParams(locationLike.search ?? '');
  if (hashSearch) {
    const hashParams = new URLSearchParams(hashSearch);
    hashParams.forEach((value, key) => {
      mergedParams.set(key, value);
    });
  }
  const qs = mergedParams.toString();
  return {
    pathname: normalizeCleanPath(hashPath),
    search: qs ? `?${qs}` : '',
    hasRouteHash: true,
  };
}

function readLocationSearch(): string {
  if (typeof window === 'undefined') return '';
  return extractEffectivePathAndSearch(window.location).search;
}

function readLocationSnapshot(): string {
  if (typeof window === 'undefined') return '/\u00000';
  const { pathname, search, hasRouteHash } = extractEffectivePathAndSearch(window.location);
  const base = hasRouteHash ? `${pathname}${search}#route` : `${pathname}${search}`;
  return `${base}\u0000${popstateSequenceCounter}`;
}

function splitLocationSnapshot(snapshot: string): {
  pathname: string;
  search: string;
  historyPopSeq: number;
} {
  const sepIdx = snapshot.lastIndexOf('\u0000');
  const rawLoc = sepIdx >= 0 ? snapshot.slice(0, sepIdx) : snapshot;
  const parsedPop = sepIdx >= 0 ? Number(snapshot.slice(sepIdx + 1)) : 0;
  const historyPopSeq = Number.isFinite(parsedPop) ? parsedPop : 0;
  const hashIdx = rawLoc.indexOf('#');
  const clean = hashIdx >= 0 ? rawLoc.slice(0, hashIdx) : rawLoc;
  const qIdx = clean.indexOf('?');
  if (qIdx < 0) return { pathname: clean, search: '', historyPopSeq };
  return { pathname: clean.slice(0, qIdx), search: clean.slice(qIdx), historyPopSeq };
}

function sanitizeRelativeReturnTo(raw?: string | null): string | null {
  if (!raw || raw.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(raw)) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) {
    return null;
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
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost.invalid');
    const decodedParsed = new URL(trimmedDecoded, 'http://localhost.invalid');
    if (
      parsed.origin !== 'http://localhost.invalid' ||
      decodedParsed.origin !== 'http://localhost.invalid' ||
      parsed.pathname.startsWith('//') ||
      decodedParsed.pathname.startsWith('//')
    ) {
      return null;
    }
    const normalizedPath = normalizeCleanPath(parsed.pathname);
    if (
      !normalizedPath ||
      normalizedPath === '/login' ||
      normalizedPath === '/status' ||
      normalizedPath === '/guest' ||
      normalizedPath === '/'
    ) {
      return null;
    }
    return `${normalizedPath}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function resolveReturnTargetFromLocation(locationLike: {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}): string {
  const { pathname, search, hasRouteHash } = extractEffectivePathAndSearch(locationLike);
  if (pathname === '/login') {
    const rawReturnTo = new URLSearchParams(search).get('returnTo');
    return sanitizeRelativeReturnTo(rawReturnTo) ?? '/overview-today';
  }
  if (
    !pathname ||
    pathname === '/status' ||
    pathname === '/guest' ||
    pathname === '/'
  ) {
    return '/overview-today';
  }
  const params = new URLSearchParams(search);
  params.delete('auth_error');
  const errParam = params.get('error');
  if (errParam === 'not_in_allowlist' || errParam === 'login_not_allowed') {
    params.delete('error');
  }
  params.delete('guest');
  const qs = params.toString();
  const hash = locationLike.hash && !hasRouteHash ? locationLike.hash : '';
  return `${pathname}${qs ? `?${qs}` : ''}${hash}`;
}

function readReturnTarget(): string {
  if (typeof window === 'undefined') return '/overview-today';
  return resolveReturnTargetFromLocation(window.location);
}

function pushPath(
  path: string,
  replace = false,
  opts?: {
    readonly snapshotCurrent?: () => Partial<
      Omit<WorkbenchHistoryState, '__cwRouteState' | 'route' | 'fullPath'>
    > | null;
    readonly nextStatePatch?: Partial<
      Omit<WorkbenchHistoryState, '__cwRouteState' | 'route' | 'fullPath'>
    >;
  },
): void {
  if (typeof window === 'undefined') return;
  const qIdx = path.indexOf('?');
  const hIdx = path.indexOf('#');
  const splitIdx =
    qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx;
  const rawPath = splitIdx >= 0 ? path.slice(0, splitIdx) : path;
  const suffix = splitIdx >= 0 ? path.slice(splitIdx) : '';
  const cleanPath = `${normalizeCleanPath(rawPath)}${suffix}`;

  const currentClean = `${normalizeCleanPath(window.location.pathname)}${window.location.search}${window.location.hash}`;
  if (currentClean === cleanPath) {
    return;
  }

  const nextQIdx = cleanPath.indexOf('?');
  const nextPathname = nextQIdx >= 0 ? cleanPath.slice(0, nextQIdx) : cleanPath;
  const nextSearch = nextQIdx >= 0 ? cleanPath.slice(nextQIdx) : '';
  const nextParsed = parseRoutePathname(nextPathname, nextSearch);

  if (replace) {
    const existing = readWorkbenchHistoryState(window.history.state);
    const merged = mergeWorkbenchHistoryState(
      existing,
      nextParsed.route,
      cleanPath,
      opts?.nextStatePatch,
    );
    window.history.replaceState(merged, '', cleanPath);
  } else {
    // Snapshot current entry state (scroll position, return routes, pageMeta) BEFORE navigating away
    const currentParsed = parseRoutePathname(
      window.location.pathname,
      window.location.search,
    );
    const existing = readWorkbenchHistoryState(window.history.state);
    const snapPatch = opts?.snapshotCurrent ? opts.snapshotCurrent() : null;
    const snappedCurrent = mergeWorkbenchHistoryState(
      existing,
      currentParsed.route,
      currentClean,
      snapPatch ?? undefined,
    );
    try {
      window.history.replaceState(snappedCurrent, '', currentClean);
    } catch {}

    const nextState = createWorkbenchHistoryState(
      nextParsed.route,
      cleanPath,
      opts?.nextStatePatch,
    );
    window.history.pushState(nextState, '', cleanPath);
  }
  window.dispatchEvent(new Event(NAV_EVENT));
}

function subscribePath(onChange: () => void) {
  const onPopState = () => {
    popstateSequenceCounter += 1;
    onChange();
  };
  window.addEventListener('popstate', onPopState);
  window.addEventListener('hashchange', onChange);
  window.addEventListener(NAV_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener(NAV_EVENT, onChange);
  };
}

function viewEntryId(
  viewMode: FavoriteViewMode,
  quickFilter: FavoriteQuickFilter = 'all',
): string {
  return `view:${viewMode}:${quickFilter}`;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function WorkbenchProvider({
  runtime,
  children,
}: {
  runtime: BiShellRuntimeContext;
  children?: React.ReactNode;
}) {
  const { locale, t, privacyMask, maskTooltip, registerDepartmentLabels } = useI18n();
  const analytics = useNovaPulseAnalytics();

  useMemo(() => {
    setPrivacyTokensFromDataset(analytics.dataset);
  }, [analytics.dataset]);

  useEffect(() => {
    const entries: Array<{ key: string; labelZh: string; labelEn: string }> = [];
    for (const dept of analytics.dataset.departments) {
      entries.push({
        key: dept.departmentKey,
        labelZh: dept.nameZh,
        labelEn: dept.nameEn,
      });
    }
    for (const dept of analytics.taxonomy?.departments ?? []) {
      entries.push({
        key: dept.key,
        labelZh: dept.labelZh,
        labelEn: dept.labelEn,
      });
    }
    if (entries.length > 0) {
      registerDepartmentLabels(entries);
    }
  }, [analytics.dataset, analytics.taxonomy, registerDepartmentLabels]);
  const storagePrefix = runtime.plugin.storagePrefix;
  const activeDomainId = runtime.plugin.domainId;
  const locationSnapshot = useSyncExternalStore<string>(
    subscribePath,
    readLocationSnapshot,
    () => '/\u00000',
  );
  const { pathname, search: locationSearch, historyPopSeq } = useMemo(
    () => splitLocationSnapshot(locationSnapshot),
    [locationSnapshot],
  );
  const {
    route,
    selectedProjectContract,
    projectDetailTab,
    selectedPersonKey,
    selectedDepartmentKey,
    selectedClientKey,
  } = useMemo(() => parseRoutePathname(pathname, locationSearch), [pathname, locationSearch]);

  const currentRouteUrl = useMemo(
    () => buildCanonicalRouteUrl(pathname, locationSearch),
    [pathname, locationSearch],
  );

  const historyState = useMemo<WorkbenchHistoryState | null>(() => {
    if (typeof window === 'undefined') return null;
    return readWorkbenchHistoryState(window.history.state);
  }, [locationSnapshot]);

  const snapshotCollectorsRef = useRef<
    Set<
      () => Partial<
        Pick<WorkbenchHistoryState, 'scrollTop' | 'scrollTargets' | 'pageMeta'>
      > | null
    >
  >(new Set());

  const registerHistorySnapshotCollector = useCallback(
    (
      collector: () => Partial<
        Pick<WorkbenchHistoryState, 'scrollTop' | 'scrollTargets' | 'pageMeta'>
      > | null,
    ) => {
      snapshotCollectorsRef.current.add(collector);
      return () => {
        snapshotCollectorsRef.current.delete(collector);
      };
    },
    [],
  );

  const authPhase = runtime.authPhase;
  const isAuthenticated = authPhase === 'authenticated';
  const isGuest = false;
  const guestEnabled = false;
  const currentUser = useMemo(() => deriveCurrentUser(runtime.user), [runtime.user]);
  const [directoryUsers, setDirectoryUsers] = useState<readonly DirectoryUserItem[]>([]);

  const fallbackEffectivePermissions = useMemo(
    () =>
      createDefaultEffectivePermissions({
        userId: runtime.user?.userId,
        isAdmin: isAuthenticated && !isGuest && Boolean(runtime.user?.roles.includes('platform_admin')),
        isGuest,
        permHash: runtime.session?.permHash,
      }),
    [isAuthenticated, isGuest, runtime.session?.permHash, runtime.user?.roles, runtime.user?.userId],
  );

  const effectivePermissions =
    analytics.effectivePermissionsReady ||
    analytics.status === 'error' ||
    analytics.status === 'purged'
      ? analytics.effectivePermissions
      : fallbackEffectivePermissions;
  const effectivePermissionsReady = analytics.effectivePermissionsReady;
  const refreshEffectivePermissions = analytics.refreshEffectivePermissions;

  const postLoginPathRef = useRef<string | null>(readReturnTarget());
  const [postLoginPath, setPostLoginPath] = useState<string>(() => readReturnTarget());

  const [personDetailReturnRoute, setPersonDetailReturnRoute] =
    useState<PersonDetailReturnRoute>(
      () => historyState?.returnRoutes?.person ?? 'people-cost',
    );
  const [departmentDetailReturnRoute, setDepartmentDetailReturnRoute] =
    useState<RouteId>(() => historyState?.returnRoutes?.department ?? 'departments');
  const [clientDetailReturnRoute, setClientDetailReturnRoute] =
    useState<RouteId>('clients');

  const returnRoutesRef = useRef({
    person: personDetailReturnRoute,
    department: departmentDetailReturnRoute,
    client: clientDetailReturnRoute,
  });
  returnRoutesRef.current = {
    person: personDetailReturnRoute,
    department: departmentDetailReturnRoute,
    client: clientDetailReturnRoute,
  };

  const collectCurrentHistorySnapshot = useCallback((): Partial<
    Omit<WorkbenchHistoryState, '__cwRouteState' | 'route' | 'fullPath'>
  > => {
    let scrollTop: number | undefined;
    const scrollTargets: Record<string, number> = {};
    const pageMeta: Record<string, unknown> = {};
    for (const collector of snapshotCollectorsRef.current) {
      try {
        const part = collector();
        if (!part) continue;
        if (typeof part.scrollTop === 'number' && Number.isFinite(part.scrollTop)) {
          scrollTop = Math.max(0, part.scrollTop);
        }
        if (part.scrollTargets) {
          for (const [k, v] of Object.entries(part.scrollTargets)) {
            if (typeof v === 'number' && Number.isFinite(v)) {
              scrollTargets[k] = Math.max(0, v);
            }
          }
        }
        if (part.pageMeta) {
          Object.assign(pageMeta, part.pageMeta);
        }
      } catch {}
    }
    return {
      ...(scrollTop !== undefined ? { scrollTop } : null),
      ...(Object.keys(scrollTargets).length > 0 ? { scrollTargets } : null),
      ...(Object.keys(pageMeta).length > 0 ? { pageMeta } : null),
      returnRoutes: { ...returnRoutesRef.current },
    };
  }, []);

  const commitPath = useCallback(
    (
      path: string,
      replace = false,
      nextStatePatch?: Partial<
        Omit<WorkbenchHistoryState, '__cwRouteState' | 'route' | 'fullPath'>
      >,
    ) => {
      pushPath(path, replace, {
        snapshotCurrent: replace ? undefined : collectCurrentHistorySnapshot,
        nextStatePatch: {
          returnRoutes: { ...returnRoutesRef.current },
          ...nextStatePatch,
        },
      });
    },
    [collectCurrentHistorySnapshot],
  );

  const setRouteQueryParams = useCallback(
    (
      patch: Record<string, string | null | undefined>,
      options?: { replace?: boolean; route?: RouteId },
    ) => {
      if (typeof window === 'undefined') return;
      const { pathname: curPath, search: curSearch } = extractEffectivePathAndSearch(
        window.location,
      );
      const parsed = parseRoutePathname(curPath, curSearch);
      if (options?.route && parsed.route !== options.route) {
        return;
      }
      const nextParams = new URLSearchParams(curSearch);
      for (const [key, val] of Object.entries(patch)) {
        if (val === null || val === undefined || val === '') {
          nextParams.delete(key);
        } else {
          nextParams.set(key, val);
        }
      }
      const canonical = canonicalizeSearchParamsForRoute(parsed.route, nextParams);
      const qs = canonical.toString();
      const targetUrl = qs ? `${parsed.pathname}?${qs}` : parsed.pathname;
      commitPath(targetUrl, options?.replace !== false);
    },
    [commitPath],
  );

  const role: RoleId = 'ops_admin';
  const [departmentScope, setDepartmentScopeState] = useState<DepartmentKey | 'all'>(() => {
    const initSearch = readLocationSearch();
    const initParsed = parseRoutePathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      initSearch,
    );
    if (routeSupportsVariant(initParsed.route, 'bu')) {
      const rawBu = new URLSearchParams(initSearch).get('bu')?.trim();
      if (rawBu) return rawBu as DepartmentKey;
    }
    return 'all';
  });
  const [timeRange, setTimeRange] = useState<TimeRangeId>('ytd');
  const [dateRangeState, setDateRangeState] = useState<DateRangeValue>(() => {
    const initSearch = readLocationSearch();
    const initParsed = parseRoutePathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      initSearch,
    );
    if (routeSupportsVariant(initParsed.route, 'dateRange')) {
      const parsedDate = parseRouteDateRangeParams(new URLSearchParams(initSearch));
      if (parsedDate?.preset === 'custom' && parsedDate.range) {
        return parsedDate.range;
      }
    }
    return { startDate: '', endDate: '' };
  });
  const [dateRangePreset, setDateRangePresetState] = useState<DateRangePresetId | 'custom'>(() => {
    const initSearch = readLocationSearch();
    const initParsed = parseRoutePathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      initSearch,
    );
    if (routeSupportsVariant(initParsed.route, 'dateRange')) {
      const parsedDate = parseRouteDateRangeParams(new URLSearchParams(initSearch));
      if (parsedDate) return parsedDate.preset;
    }
    return 'ytd';
  });
  const [isDateRangeCustomized, setIsDateRangeCustomized] = useState<boolean>(() => {
    const initSearch = readLocationSearch();
    const initParsed = parseRoutePathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      initSearch,
    );
    if (routeSupportsVariant(initParsed.route, 'dateRange')) {
      return Boolean(parseRouteDateRangeParams(new URLSearchParams(initSearch)));
    }
    return false;
  });
  const [includePeriodExpense, setIncludePeriodExpenseState] = useState<boolean>(() => {
    const initSearch = readLocationSearch();
    const initParsed = parseRoutePathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      initSearch,
    );
    if (routeSupportsVariant(initParsed.route, 'periodExpense')) {
      return new URLSearchParams(initSearch).get('period') === '1';
    }
    return false;
  });

  const [appearancePrefs, setAppearancePrefs] = useState<AppearancePreferences>(() =>
    loadInitialAppearancePreferences(storagePrefix),
  );
  const [prefersDark, setPrefersDark] = useState<boolean>(readPrefersDark);
  const [accent, setAccentState] = useState<AccentColor>(() => loadInitialAccent(storagePrefix));

  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsSection, setSettingsSection] =
    useState<SettingsSectionId>('appearance');
  const [permissionsTab, setPermissionsTabState] = useState<PermissionsTabId>(() =>
    parsePermissionsTabFromSearch(readLocationSearch()),
  );
  const [prevLocationSnapshot, setPrevLocationSnapshot] = useState<string>(locationSnapshot);
  if (locationSnapshot !== prevLocationSnapshot) {
    setPrevLocationSnapshot(locationSnapshot);
    if (route === 'permissions') {
      const nextUrlTab = parsePermissionsTabFromSearch(locationSearch);
      if (nextUrlTab !== permissionsTab) {
        setPermissionsTabState(nextUrlTab);
      }
    }
  }

  const setPermissionsTab = useCallback(
    (tab: PermissionsTabId) => {
      setPermissionsTabState(tab);
      if (typeof window !== 'undefined' && route === 'permissions') {
        commitPath(buildPermissionsTabPath(tab), true);
      }
    },
    [commitPath, route],
  );

  const openPermissionsTab = useCallback(
    (tab: PermissionsTabId) => {
      setPermissionsTabState(tab);
      if (typeof window !== 'undefined') {
        commitPath(buildPermissionsTabPath(tab), route === 'permissions');
      }
    },
    [commitPath, route],
  );

  const [timezonePreference, setTimezonePreferenceState] = useState<TimezonePreference>(() =>
    loadInitialTimezonePreference(storagePrefix),
  );
  const browserTimezone = useMemo(() => resolveBrowserTimezone(), []);
  const resolvedTimezone = useMemo(
    () => resolveEffectiveTimezone(timezonePreference, browserTimezone),
    [timezonePreference, browserTimezone],
  );

  const storageUserId =
    isAuthenticated && !isGuest ? (runtime.user?.userId?.trim() || null) : null;
  // Do not persist authenticated non-guest state into the shared :anonymous bucket before userId is known.
  const canResolveStorageScope = isAuthenticated && (isGuest || Boolean(storageUserId));
  const storageScopeKey = canResolveStorageScope
    ? `${storagePrefix}::${storageUserId ?? 'anonymous'}`
    : null;
  const favoritesStorageKey = getScopedStorageKey(
    storageKey(storagePrefix, 'favorites-v3'),
    storageUserId,
  );
  const savedViewsStorageKey = getScopedStorageKey(
    storageKey(storagePrefix, 'saved-views-v1'),
    storageUserId,
  );

  const favoritesFetchImpl = runtime.fetchProtected ?? runtime.fetchImpl;
  const favoritesApiBaseUrl = runtime.fetchProtected ? undefined : runtime.apiBaseUrl;
  const isFavoritesDbBacked = Boolean(
    isAuthenticated && !isGuest && storageUserId && favoritesFetchImpl,
  );
  const [remoteFavoritesMode, setRemoteFavoritesMode] = useState<
    'idle' | 'pending' | 'db' | 'local'
  >(() => (isFavoritesDbBacked ? 'pending' : canResolveStorageScope ? 'local' : 'idle'));
  const remoteFavoritesModeRef = useRef<'idle' | 'pending' | 'db' | 'local'>(
    isFavoritesDbBacked ? 'pending' : canResolveStorageScope ? 'local' : 'idle',
  );

  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() =>
    !isFavoritesDbBacked && canResolveStorageScope
      ? loadInitialFavorites(storagePrefix, storageUserId)
      : buildDefaultFavorites(),
  );
  const favoritesRef = useRef<FavoriteEntry[]>(favorites);
  const favoritesSyncEpochRef = useRef<number>(0);
  const favoritesMutationSeqRef = useRef<number>(0);
  const favoritesItemSeqRef = useRef<Map<string, number>>(new Map());
  const favoritesMutatedDuringSyncRef = useRef<Set<string>>(new Set());
  const favoritesRemoteRecordIdRef = useRef<Map<string, string>>(new Map());
  const favoritesWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const favoritesReorderSeqRef = useRef<number>(0);
  const favoritesReorderRollbackBaseRef = useRef<FavoriteEntry[] | null>(null);
  const favoritesPendingResetSeqRef = useRef<number | null>(null);
  const favoritesInitialSyncInFlightRef = useRef<boolean>(false);
  const [projectsViewMode, setProjectsViewModeState] = useState<FavoriteViewMode>(() => {
    const initSearch = readLocationSearch();
    const initParsed = parseRoutePathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      initSearch,
    );
    if (initParsed.route === 'projects') {
      const mode = new URLSearchParams(initSearch).get('mode')?.trim();
      if (
        mode === 'table' ||
        mode === 'kanban' ||
        mode === 'timeline' ||
        mode === 'calendar' ||
        mode === 'list'
      ) {
        return mode;
      }
    }
    return 'table';
  });
  const [projectsQuickFilter, setProjectsQuickFilterState] =
    useState<FavoriteQuickFilter>(() => {
      const initSearch = readLocationSearch();
      const initParsed = parseRoutePathname(
        typeof window !== 'undefined' ? window.location.pathname : '/',
        initSearch,
      );
      if (initParsed.route === 'projects') {
        const qf = new URLSearchParams(initSearch).get('qf')?.trim();
        if (qf === 'all' || qf === 'active' || qf === 'risk') {
          return qf;
        }
      }
      return 'all';
    });

  const setProjectsViewMode = useCallback(
    (mode: FavoriteViewMode) => {
      setProjectsViewModeState(mode);
      if (route === 'projects') {
        setRouteQueryParams({ mode: mode === 'table' ? null : mode }, { route: 'projects' });
      }
    },
    [route, setRouteQueryParams],
  );

  const setProjectsQuickFilter = useCallback(
    (filter: FavoriteQuickFilter) => {
      setProjectsQuickFilterState(filter);
      if (route === 'projects') {
        setRouteQueryParams({ qf: filter === 'all' ? null : filter }, { route: 'projects' });
      }
    },
    [route, setRouteQueryParams],
  );

  const [savedViews, setSavedViews] = useState<SavedCustomView[]>(() =>
    canResolveStorageScope ? loadInitialSavedViews(storagePrefix, storageUserId) : buildDefaultSavedViews(),
  );
  const [activeSavedViewByRoute, setActiveSavedViewByRoute] = useState<
    Partial<Record<CustomViewRouteId, string | null>>
  >(() => {
    const initSearch = readLocationSearch();
    const initParsed = parseRoutePathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      initSearch,
    );
    if (VALID_CUSTOM_VIEW_ROUTES.includes(initParsed.route)) {
      const viewId = new URLSearchParams(initSearch).get('view')?.trim();
      if (viewId) {
        return { [normalizeCustomViewRoute(initParsed.route)]: viewId };
      }
    }
    return {};
  });
  const [savedViewApplySeq, setSavedViewApplySeq] = useState<number>(0);
  const [savedViewApplyFromUrl, setSavedViewApplyFromUrl] = useState<boolean>(false);
  const [hydratedScopeKey, setHydratedScopeKey] = useState<string | null>(() =>
    canResolveStorageScope ? storageScopeKey : null,
  );

  const [aiOpenState, setAiOpenState] = useState<boolean>(false);
  const [rememberedAccount, setRememberedAccount] = useState<RememberedAccountProfile | null>(() =>
    readRememberedAccount(runtime.storage),
  );
  const [aiStatusState, setAiStatusState] = useState<MascotStatus>('idle');
  const aiOpen = AI_FEATURES_ENABLED ? aiOpenState : false;
  const aiStatus: MascotStatus = AI_FEATURES_ENABLED ? aiStatusState : 'idle';
  const setAiOpen = useCallback((open: boolean) => {
    if (!AI_FEATURES_ENABLED) return;
    setAiOpenState(open);
  }, []);
  const setAiStatus = useCallback((status: MascotStatus) => {
    if (!AI_FEATURES_ENABLED) return;
    setAiStatusState(status);
  }, []);
  const [pendingAiPrompt, setPendingAiPrompt] = useState<PendingAiPrompt | null>(null);
  const [aiChartSessions, setAiChartSessions] = useState<AiChartChatSession[]>([]);
  const [activeAiChartSessionId, setActiveAiChartSessionId] = useState<string | null>(null);
  const [aiChartSyncSeq, setAiChartSyncSeq] = useState<number>(0);
  const [activeDrilldown, setActiveDrilldown] = useState<DrilldownQuery | null>(null);

  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const {
      pathname: currentPath,
      search: effectiveSearch,
      hasRouteHash,
    } = extractEffectivePathAndSearch(window.location);
    let canonical = currentPath;
    if ((canonical === '/' || canonical === '/guest') && isAuthenticated) {
      canonical = '/overview-today';
    } else if (canonical === '/calendar') {
      canonical = '/activities';
    }
    let nextSearch = effectiveSearch;
    if (isAuthenticated && nextSearch) {
      const params = new URLSearchParams(nextSearch);
      if (params.has('guest')) {
        params.delete('guest');
        const qs = params.toString();
        nextSearch = qs ? `?${qs}` : '';
      }
    }
    if (
      canonical !== normalizeCleanPath(window.location.pathname) ||
      nextSearch !== window.location.search ||
      hasRouteHash
    ) {
      const nextUrl = `${canonical}${nextSearch}`;
      const existingState = readWorkbenchHistoryState(window.history.state);
      const nextParsed = parseRoutePathname(canonical, nextSearch);
      window.history.replaceState(
        mergeWorkbenchHistoryState(existingState, nextParsed.route, nextUrl),
        '',
        nextUrl,
      );
      window.dispatchEvent(new Event(NAV_EVENT));
    }
  }, [isAuthenticated, locationSnapshot]);

  useIsomorphicLayoutEffect(() => {
    if (authPhase === 'checking') {
      return;
    }
    if (authPhase === 'unauthenticated' && route !== 'login' && route !== 'status') {
      const target = readReturnTarget();
      postLoginPathRef.current = target;
      setPostLoginPath(target);
      const loginUrl =
        target &&
        target !== '/overview-today' &&
        target !== '/' &&
        target !== '/login'
          ? `/login?returnTo=${encodeURIComponent(target)}`
          : '/login';
      pushPath(loginUrl, true);
      return;
    }
    if (authPhase === 'unauthenticated' && route === 'login') {
      const fromUrl = readReturnTarget();
      if (fromUrl !== '/overview-today' && fromUrl !== postLoginPathRef.current) {
        postLoginPathRef.current = fromUrl;
        setPostLoginPath(fromUrl);
      }
      return;
    }
    if (authPhase === 'authenticated' && route === 'login') {
      const target =
        postLoginPathRef.current &&
        postLoginPathRef.current !== '/login' &&
        postLoginPathRef.current !== '/status' &&
        postLoginPathRef.current !== '/'
          ? postLoginPathRef.current
          : '/overview-today';
      postLoginPathRef.current = null;
      setPostLoginPath('/overview-today');
      pushPath(target, true);
      return;
    }
    if (authPhase === 'authenticated' && route !== 'status' && route !== 'device') {
      const hasAdminRole = !isGuest && Boolean(runtime.user?.roles.includes('platform_admin'));
      if (route === 'permissions' && (!hasAdminRole || (effectivePermissionsReady && !effectivePermissions.isAdmin))) {
        pushPath(`/${getFirstAllowedRoute(effectivePermissions)}`, true);
        return;
      }
      if (effectivePermissionsReady && !isPageAllowed(route, effectivePermissions)) {
        pushPath(`/${getFirstAllowedRoute(effectivePermissions)}`, true);
      }
    }
  }, [authPhase, effectivePermissions, effectivePermissionsReady, isGuest, route, runtime.user?.roles]);

  const prevAuthPhaseRef = useRef<BiShellAuthPhase>(authPhase);
  const prevResolvedScopeRef = useRef<string | null>(storageScopeKey);
  const prevAiPermHashRef = useRef<string>(effectivePermissions.permHash || '');
  const prevAiPermUserRef = useRef<string>(effectivePermissions.userId || '');

  // Clear in-memory chart AI sessions & persisted chats on same-user V3 permHash revocation
  // or loginAllowed === false, even when AiAssistantPanel is currently closed/unmounted.
  useEffect(() => {
    const nextUser = effectivePermissions.userId || '';
    const nextHash = effectivePermissions.permHash || '';
    const prevUser = prevAiPermUserRef.current;
    const prevHash = prevAiPermHashRef.current;
    const sameUserHashRevoked = Boolean(
      prevUser && nextUser && prevUser === nextUser && prevHash && nextHash && prevHash !== nextHash,
    );
    const userSwitched = Boolean(prevUser && nextUser && prevUser !== nextUser);
    if (userSwitched) {
      prevAiPermUserRef.current = nextUser;
      prevAiPermHashRef.current = nextHash;
    } else {
      if (nextUser) {
        prevAiPermUserRef.current = nextUser;
      }
      if (nextHash) {
        prevAiPermHashRef.current = nextHash;
      }
    }
    const loginDenied =
      (effectivePermissionsReady && effectivePermissions.loginAllowed === false) ||
      (analytics.status === 'error' && effectivePermissions.loginAllowed === false);
    if (sameUserHashRevoked || userSwitched || loginDenied) {
      setAiChartSessions([]);
      setActiveAiChartSessionId(null);
      setPendingAiPrompt(null);
    }
    if (loginDenied) {
      setAiOpenState(false);
      prevAiPermUserRef.current = '';
      prevAiPermHashRef.current = '';
    }
    if (sameUserHashRevoked || loginDenied) {
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          if (loginDenied) {
            const aiKeys: string[] = [];
            for (let i = 0; i < window.localStorage.length; i += 1) {
              const k = window.localStorage.key(i);
              if (k && k.startsWith('novapulse_ai_chats_v1:')) aiKeys.push(k);
            }
            for (const k of aiKeys) window.localStorage.removeItem(k);
          } else if (nextUser) {
            window.localStorage.removeItem(`novapulse_ai_chats_v1:${nextUser}`);
          }
        } catch {
          // ignore storage errors
        }
      }
    } else if (effectivePermissionsReady && nextUser && nextHash) {
      // Proactively validate/evict stale-scopeTag persisted chat history even when AiAssistantPanel is closed.
      loadPersistedChatState(`novapulse_ai_chats_v1:${nextUser}`, undefined, nextHash);
    }
  }, [
    analytics.status,
    effectivePermissions.permHash,
    effectivePermissions.userId,
    effectivePermissions.loginAllowed,
    effectivePermissionsReady,
  ]);

  useEffect(() => {
    const onPurgeOrReset = () => {
      setAiChartSessions([]);
      setActiveAiChartSessionId(null);
      setPendingAiPrompt(null);
      setAiOpenState(false);
    };
    window.addEventListener('bi:cache-purge', onPurgeOrReset);
    return () => window.removeEventListener('bi:cache-purge', onPurgeOrReset);
  }, []);

  useEffect(() => {
    const prev = prevAuthPhaseRef.current;
    prevAuthPhaseRef.current = authPhase;
    if (authPhase === 'unauthenticated' && prev !== 'unauthenticated') {
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const aiKeys: string[] = [];
          for (let i = 0; i < window.localStorage.length; i += 1) {
            const k = window.localStorage.key(i);
            if (k && k.startsWith('novapulse_ai_chats_v1:')) aiKeys.push(k);
          }
          for (const k of aiKeys) window.localStorage.removeItem(k);
        } catch {
          // ignore storage errors
        }
      }
      setAiChartSessions([]);
      setActiveAiChartSessionId(null);
      setPendingAiPrompt(null);
    }
    if (prev === 'authenticated' && authPhase === 'unauthenticated') {
      purgeLegacyUnscopedStorage(storagePrefix);
      resetPrivacySessionSalt();
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new Event('bi:cache-purge'));
      }
      prevResolvedScopeRef.current = null;
      setHydratedScopeKey(null);
      setActiveDrilldown(null);
      setAiOpenState(false);
      setSettingsOpen(false);
      setPermissionsTabState('allowlist');
      favoritesSyncEpochRef.current += 1;
      favoritesRemoteRecordIdRef.current.clear();
      favoritesItemSeqRef.current.clear();
      favoritesMutatedDuringSyncRef.current.clear();
      favoritesReorderRollbackBaseRef.current = null;
      favoritesPendingResetSeqRef.current = null;
      favoritesInitialSyncInFlightRef.current = false;
      remoteFavoritesModeRef.current = 'idle';
      setRemoteFavoritesMode('idle');
      const defaultFavs = buildDefaultFavorites();
      favoritesRef.current = defaultFavs;
      setFavorites(defaultFavs);
      setSavedViews(buildDefaultSavedViews());
      setActiveSavedViewByRoute({});
      setSavedViewApplyFromUrl(false);
      setIsDateRangeCustomized(false);
      setDateRangePresetState('ytd');
      setDateRangeState({ startDate: '', endDate: '' });
      setTimeRange('ytd');
      setRememberedAccount(readRememberedAccount(runtime.storage));
      return;
    }
    if (canResolveStorageScope && storageScopeKey && hydratedScopeKey !== storageScopeKey) {
      const isUserScopeSwitch =
        prevResolvedScopeRef.current !== null && prevResolvedScopeRef.current !== storageScopeKey;
      if (isUserScopeSwitch) {
        resetPrivacySessionSalt();
        setAiChartSessions([]);
        setActiveAiChartSessionId(null);
        setPendingAiPrompt(null);
        setIsDateRangeCustomized(false);
        setDateRangePresetState('ytd');
        setDateRangeState({ startDate: '', endDate: '' });
        setTimeRange('ytd');
      }
      prevResolvedScopeRef.current = storageScopeKey;
      purgeLegacyUnscopedStorage(storagePrefix);
      if (!isFavoritesDbBacked) {
        const localFavs = loadInitialFavorites(storagePrefix, storageUserId);
        favoritesRef.current = localFavs;
        setFavorites(localFavs);
        remoteFavoritesModeRef.current = 'local';
        setRemoteFavoritesMode('local');
      } else {
        favoritesRef.current = [];
        setFavorites([]);
      }
      const nextSavedViews = loadInitialSavedViews(storagePrefix, storageUserId);
      setSavedViews(nextSavedViews);
      if (isUserScopeSwitch) {
        setActiveSavedViewByRoute({});
        setSavedViewApplyFromUrl(false);
      } else if (typeof window !== 'undefined') {
        const { pathname: curP, search: curS } = extractEffectivePathAndSearch(window.location);
        const curParsed = parseRoutePathname(curP, curS);
        if (VALID_CUSTOM_VIEW_ROUTES.includes(curParsed.route)) {
          const canonicalCustom = normalizeCustomViewRoute(curParsed.route);
          const rawViewId = new URLSearchParams(curS).get('view')?.trim() || null;
          if (
            rawViewId &&
            nextSavedViews.some(
              (v) =>
                v.id === rawViewId && normalizeCustomViewRoute(v.route) === canonicalCustom,
            )
          ) {
            setActiveSavedViewByRoute((prev) => ({
              ...prev,
              [canonicalCustom]: rawViewId,
            }));
          }
        }
      }
      setHydratedScopeKey(storageScopeKey);
    } else if (!canResolveStorageScope && hydratedScopeKey !== null) {
      setHydratedScopeKey(null);
    }
  }, [authPhase, canResolveStorageScope, hydratedScopeKey, isFavoritesDbBacked, runtime.storage, storagePrefix, storageScopeKey, storageUserId]);

  useEffect(() => {
    favoritesSyncEpochRef.current += 1;
    const syncEpoch = favoritesSyncEpochRef.current;
    favoritesReorderRollbackBaseRef.current = null;
    favoritesPendingResetSeqRef.current = null;
    favoritesInitialSyncInFlightRef.current = false;
    favoritesRemoteRecordIdRef.current.clear();
    favoritesItemSeqRef.current.clear();
    favoritesMutatedDuringSyncRef.current.clear();

    if (!isFavoritesDbBacked || !storageUserId || !favoritesFetchImpl) {
      const nextMode = canResolveStorageScope ? 'local' : 'idle';
      remoteFavoritesModeRef.current = nextMode;
      setRemoteFavoritesMode(nextMode);
      favoritesWriteQueueRef.current = Promise.resolve();
      return;
    }

    let cancelled = false;
    favoritesInitialSyncInFlightRef.current = true;
    remoteFavoritesModeRef.current = 'pending';
    setRemoteFavoritesMode('pending');
    favoritesRef.current = [];
    setFavorites([]);

    const syncStartMutationSeq = favoritesMutationSeqRef.current;
    const syncRemoteFavorites = async () => {
      try {
        const remoteRes = await listSavedViews({
          scope: FAVORITES_SAVED_VIEW_SCOPE,
          apiBaseUrl: favoritesApiBaseUrl,
          fetchImpl: favoritesFetchImpl,
        });
        if (cancelled || syncEpoch !== favoritesSyncEpochRef.current) {
          return;
        }

        if (!remoteRes.ok) {
          if (remoteRes.status === 200 && !remoteRes.code) {
            remoteFavoritesModeRef.current = 'local';
            setRemoteFavoritesMode('local');
            if (favoritesMutationSeqRef.current === syncStartMutationSeq) {
              const localFavs = loadInitialFavorites(storagePrefix, storageUserId);
              favoritesRef.current = localFavs;
              setFavorites(localFavs);
            }
            return;
          }
          remoteFavoritesModeRef.current = 'db';
          setRemoteFavoritesMode('db');
          return;
        }

        remoteFavoritesModeRef.current = 'db';
        setRemoteFavoritesMode('db');

        const clearLegacy = () => {
          try {
            localStorage.removeItem(favoritesStorageKey);
          } catch {}
        };

        const pendingResetSeq = favoritesPendingResetSeqRef.current;
        if (pendingResetSeq !== null) {
          favoritesPendingResetSeqRef.current = null;
          clearLegacy();
          for (const record of remoteRes.data) {
            if (cancelled || syncEpoch !== favoritesSyncEpochRef.current) {
              return;
            }
            const parsed = savedViewRecordToFavoriteEntry(record, normalizeFavoriteEntry);
            const itemSeq = parsed ? (favoritesItemSeqRef.current.get(parsed.id) ?? 0) : 0;
            if (itemSeq > pendingResetSeq) {
              continue;
            }
            await deleteSavedView(record.id, {
              apiBaseUrl: favoritesApiBaseUrl,
              fetchImpl: favoritesFetchImpl,
            });
          }
          return;
        }

        const existingRemoteEntries: FavoriteEntry[] = [];
        const seenExistingIds = new Set<string>();
        for (const record of remoteRes.data) {
          const parsed = savedViewRecordToFavoriteEntry(record, normalizeFavoriteEntry);
          if (parsed && !seenExistingIds.has(parsed.id)) {
            seenExistingIds.add(parsed.id);
            existingRemoteEntries.push(parsed);
          }
        }

        const legacy = readLegacyFavoritesFromStorage(storagePrefix, storageUserId);
        let authoritativeRecords = remoteRes.data;

        if (legacy.hasRawKey) {
          if (legacy.isUntouchedLegacyDefault || legacy.entries.length === 0) {
            clearLegacy();
          } else {
            const toMigrate = filterMigratableLegacyFavorites(
              legacy.entries,
              existingRemoteEntries,
            );
            if (toMigrate.length === 0) {
              clearLegacy();
            } else {
              const migrated = await migrateLegacySavedViews({
                legacyItems: toMigrate.map((entry) => ({
                  id: buildFavoriteSavedViewId(storageUserId, entry.id, activeDomainId),
                  ...favoriteEntryToSavedViewPayload(entry),
                })),
                existingRemoteViews: remoteRes.data,
                clearLegacy,
                apiBaseUrl: favoritesApiBaseUrl,
                fetchImpl: favoritesFetchImpl,
              });
              if (cancelled || syncEpoch !== favoritesSyncEpochRef.current) {
                return;
              }
              authoritativeRecords = migrated.views;
            }
          }
        }

        const resetSeqAfterMigrate = favoritesPendingResetSeqRef.current;
        if (resetSeqAfterMigrate !== null) {
          favoritesPendingResetSeqRef.current = null;
          for (const record of authoritativeRecords) {
            if (cancelled || syncEpoch !== favoritesSyncEpochRef.current) {
              return;
            }
            const parsed = savedViewRecordToFavoriteEntry(record, normalizeFavoriteEntry);
            const itemSeq = parsed ? (favoritesItemSeqRef.current.get(parsed.id) ?? 0) : 0;
            if (itemSeq > resetSeqAfterMigrate) {
              continue;
            }
            await deleteSavedView(record.id, {
              apiBaseUrl: favoritesApiBaseUrl,
              fetchImpl: favoritesFetchImpl,
            });
          }
          return;
        }

        const remoteEntries: FavoriteEntry[] = [];
        const nextRecordIds = new Map<string, string>();
        for (const record of authoritativeRecords) {
          const parsed = savedViewRecordToFavoriteEntry(record, normalizeFavoriteEntry);
          if (parsed && !nextRecordIds.has(parsed.id)) {
            remoteEntries.push(parsed);
            nextRecordIds.set(parsed.id, record.id);
          }
        }

        if (favoritesMutationSeqRef.current === syncStartMutationSeq) {
          favoritesRemoteRecordIdRef.current = nextRecordIds;
          favoritesRef.current = remoteEntries;
          setFavorites(remoteEntries);
        } else {
          const mutatedIds = favoritesMutatedDuringSyncRef.current;
          for (const [favId, recId] of nextRecordIds.entries()) {
            if (!mutatedIds.has(favId) && !favoritesRemoteRecordIdRef.current.has(favId)) {
              favoritesRemoteRecordIdRef.current.set(favId, recId);
            }
          }
          setFavorites((current) => {
            const currentIds = new Set(current.map((f) => f.id));
            const missingRemote = remoteEntries.filter(
              (entry) => !mutatedIds.has(entry.id) && !currentIds.has(entry.id),
            );
            const merged = missingRemote.length > 0 ? [...missingRemote, ...current] : current;
            favoritesRef.current = merged;
            return merged;
          });
        }
      } finally {
        if (syncEpoch === favoritesSyncEpochRef.current) {
          favoritesInitialSyncInFlightRef.current = false;
        }
      }
    };

    const syncPromise = syncRemoteFavorites().catch(() => {});
    favoritesWriteQueueRef.current = syncPromise;
    return () => {
      cancelled = true;
    };
  }, [
    activeDomainId,
    canResolveStorageScope,
    favoritesApiBaseUrl,
    favoritesFetchImpl,
    favoritesStorageKey,
    isFavoritesDbBacked,
    storagePrefix,
    storageUserId,
  ]);

  useEffect(() => {
    if (authPhase === 'authenticated' && runtime.user && !runtime.user.isGuest) {
      const providerId =
        runtime.session?.providerId ??
        (runtime.user.externalProvider === 'feishu' || runtime.user.externalProvider === 'mock'
          ? runtime.user.externalProvider
          : runtime.providers?.activeProvider);
      const profile = buildRememberedAccountProfile(runtime.user, providerId);
      if (profile) {
        saveRememberedAccount(runtime.storage, profile);
        setRememberedAccount(profile);
      }
      return;
    }
    if (authPhase === 'unauthenticated') {
      if (
        runtime.notice?.kind === 'purged' ||
        runtime.notice?.code === 'login_not_allowed'
      ) {
        clearRememberedAccountStorage(runtime.storage);
        setRememberedAccount(null);
      } else {
        setRememberedAccount(readRememberedAccount(runtime.storage));
      }
    }
  }, [
    authPhase,
    runtime.notice?.code,
    runtime.notice?.kind,
    runtime.providers?.activeProvider,
    runtime.session?.providerId,
    runtime.storage,
    runtime.user,
  ]);

  // Lazy on-demand /api/directory/users fetch (avoid eager 347 KB download on every boot and on /permissions).
  // Populated on first demand (resolveDirectoryUser on analytics routes or /people-table) OR hydrated from
  // /api/org/directory snapshot when admin visits /permissions!
  const isNonAnalyticsDirectoryRoute =
    route === 'permissions' || route === 'login' || route === 'device' || route === 'status';
  const directoryBootReady =
    analytics.authzReady || analytics.wave1Ready || analytics.datasetReady;
  const directoryStateRef = useRef<{
    loaded: boolean;
    inFlight: boolean;
    etag: string | null;
    controller: AbortController | null;
    sessionKey: string;
  }>({
    loaded: false,
    inFlight: false,
    etag: null,
    controller: null,
    sessionKey: '',
  });
  const directorySessionKey = `${runtime.user?.userId ?? ''}|${runtime.session?.sessionId ?? ''}|${isAuthenticated ? '1' : '0'}`;

  useEffect(() => {
    if (!isAuthenticated) {
      directoryStateRef.current.controller?.abort();
      directoryStateRef.current = {
        loaded: false,
        inFlight: false,
        etag: null,
        controller: null,
        sessionKey: '',
      };
      setDirectoryUsers([]);
      return;
    }
    if (directoryStateRef.current.sessionKey !== directorySessionKey) {
      directoryStateRef.current.controller?.abort();
      directoryStateRef.current = {
        loaded: false,
        inFlight: false,
        etag: null,
        controller: null,
        sessionKey: directorySessionKey,
      };
      setDirectoryUsers([]);
    }
  }, [directorySessionKey, isAuthenticated]);

  useEffect(() => {
    return () => {
      directoryStateRef.current.controller?.abort();
    };
  }, []);

  const ensureDirectoryUsersLoaded = useCallback(() => {
    if (
      !isAuthenticated ||
      !directoryBootReady ||
      isNonAnalyticsDirectoryRoute ||
      typeof runtime.fetchProtected !== 'function'
    ) {
      return;
    }
    const state = directoryStateRef.current;
    if (state.loaded || state.inFlight) {
      return;
    }
    state.inFlight = true;
    const controller = new AbortController();
    state.controller = controller;
    const expectedKey = directorySessionKey;
    const etag = state.etag;

    void (async () => {
      try {
        const res = await runtime.fetchProtected!('/api/directory/users', {
          signal: controller.signal,
          ...(etag ? { headers: { 'If-None-Match': etag } } : {}),
        });
        if (controller.signal.aborted || directoryStateRef.current.sessionKey !== expectedKey) {
          return;
        }
        if (res.status === 304) {
          directoryStateRef.current.loaded = true;
          return;
        }
        if (!res.ok) {
          directoryStateRef.current.loaded = true;
          setDirectoryUsers([]);
          return;
        }
        const nextEtag = res.headers?.get?.('etag');
        if (nextEtag) {
          directoryStateRef.current.etag = nextEtag;
        }
        const payload = (await res.json()) as Partial<DirectoryUsersResponse>;
        if (controller.signal.aborted || directoryStateRef.current.sessionKey !== expectedKey) {
          return;
        }
        directoryStateRef.current.loaded = true;
        if (payload?.ok && Array.isArray(payload.users)) {
          const sanitized = payload.users.map((u) => {
            const safeAvatar = sanitizeAvatarUrl(u.avatarUrl);
            return safeAvatar !== u.avatarUrl
              ? { ...u, ...(safeAvatar !== undefined ? { avatarUrl: safeAvatar } : { avatarUrl: undefined }) }
              : u;
          });
          setDirectoryUsers(sanitized);
        } else {
          setDirectoryUsers([]);
        }
      } catch {
        if (!controller.signal.aborted && directoryStateRef.current.sessionKey === expectedKey) {
          setDirectoryUsers([]);
        }
      } finally {
        if (directoryStateRef.current.controller === controller) {
          directoryStateRef.current.inFlight = false;
          directoryStateRef.current.controller = null;
        }
      }
    })();
  }, [
    directoryBootReady,
    directorySessionKey,
    isAuthenticated,
    isNonAnalyticsDirectoryRoute,
    runtime.fetchProtected,
  ]);

  useEffect(() => {
    if (
      (route === 'people-table' ||
        route === 'clients' ||
        route === 'client-detail' ||
        route === 'person-detail' ||
        route === 'people-cost' ||
        route === 'manager-efficiency') &&
      isAuthenticated &&
      directoryBootReady
    ) {
      ensureDirectoryUsersLoaded();
    }
  }, [directoryBootReady, ensureDirectoryUsersLoaded, isAuthenticated, route]);

  const hydrateDirectoryUsersFromOrgSnapshot = useCallback(
    (snapshot: OrgDirectorySnapshot | null) => {
      if (!snapshot || !Array.isArray(snapshot.users) || snapshot.users.length === 0) {
        return;
      }
      const mapped = mapOrgSnapshotToDirectoryUsers(snapshot);
      if (mapped.length > 0) {
        directoryStateRef.current.loaded = true;
        setDirectoryUsers(mapped);
      }
    },
    [],
  );

  const directoryIndex = useMemo(
    () => buildDirectoryUserIndex(directoryUsers),
    [directoryUsers],
  );

  const resolveDirectoryUser = useCallback(
    (query?: { userId?: string | null; name?: string | null }) => {
      if (
        (query?.userId?.trim() || query?.name?.trim()) &&
        !directoryStateRef.current.loaded &&
        !directoryStateRef.current.inFlight &&
        isAuthenticated &&
        directoryBootReady &&
        !isNonAnalyticsDirectoryRoute
      ) {
        queueMicrotask(() => {
          ensureDirectoryUsersLoaded();
        });
      }
      return lookupDirectoryUser(directoryIndex, query);
    },
    [
      directoryBootReady,
      directoryIndex,
      ensureDirectoryUsersLoaded,
      isAuthenticated,
      isNonAnalyticsDirectoryRoute,
    ],
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const showLoginTitle = authPhase === 'unauthenticated' && route !== 'status';
    document.title =
      route === 'status'
        ? locale === 'zh'
          ? '系统状态 · NovaPulse BI'
          : 'System Status · NovaPulse BI'
        : showLoginTitle
          ? locale === 'zh'
            ? '登录 · NovaPulse BI'
            : 'Sign in · NovaPulse BI'
          : route === 'device'
            ? locale === 'zh'
              ? '设备授权 · NovaPulse BI'
              : 'Device Authorization · NovaPulse BI'
            : 'NovaPulse BI';
  }, [authPhase, locale, route]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setPrefersDark(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedScheme = useMemo(
    () => resolveScheme(appearancePrefs.appearance, prefersDark),
    [appearancePrefs.appearance, prefersDark],
  );

  const activePalette = useMemo(
    () => resolvePalette(appearancePrefs, prefersDark),
    [appearancePrefs, prefersDark],
  );

  const themeFamily = useMemo<ThemeFamilyId>(
    () => themeFamilyOf(activePalette)?.id ?? 'neutral',
    [activePalette],
  );

  // Sync DOM theme/contrast attributes before child effects and paint read computed tokens
  useLayoutEffect(() => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.dataset.theme = resolvedScheme;
      root.dataset.appearance = appearancePrefs.appearance;
      root.dataset.palette = activePalette;
      root.dataset.contrast = appearancePrefs.contrast;
      root.dataset.reduceMotion = appearancePrefs.reduceMotion ? 'true' : 'false';
      delete root.dataset.accent;
    }
  }, [activePalette, appearancePrefs.appearance, appearancePrefs.contrast, appearancePrefs.reduceMotion, resolvedScheme]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(storagePrefix, 'appearance-v3'), JSON.stringify(appearancePrefs));
      localStorage.setItem(storageKey(storagePrefix, 'theme'), resolvedScheme);
      localStorage.setItem(storageKey(storagePrefix, 'accent'), accent);
    } catch {}
  }, [accent, appearancePrefs, resolvedScheme, storagePrefix]);

  useEffect(() => {
    if (!canResolveStorageScope || !storageScopeKey || hydratedScopeKey !== storageScopeKey) return;
    if (isFavoritesDbBacked && remoteFavoritesMode !== 'local') return;
    try {
      localStorage.setItem(favoritesStorageKey, JSON.stringify(favorites));
    } catch {}
  }, [
    canResolveStorageScope,
    favorites,
    favoritesStorageKey,
    hydratedScopeKey,
    isFavoritesDbBacked,
    remoteFavoritesMode,
    storageScopeKey,
  ]);

  useEffect(() => {
    if (!canResolveStorageScope || !storageScopeKey || hydratedScopeKey !== storageScopeKey) return;
    try {
      localStorage.setItem(savedViewsStorageKey, JSON.stringify(savedViews));
    } catch {}
  }, [canResolveStorageScope, hydratedScopeKey, savedViews, savedViewsStorageKey, storageScopeKey]);

  const sourceVariantsRef = useRef({
    departmentScope,
    isDateRangeCustomized,
    dateRangePreset,
    dateRange: dateRangeState,
    includePeriodExpense,
  });
  sourceVariantsRef.current = {
    departmentScope,
    isDateRangeCustomized,
    dateRangePreset,
    dateRange: dateRangeState,
    includePeriodExpense,
  };

  const pruningCtxRef = useRef<Parameters<typeof sanitizeAndPruneRouteUrl>[1]>({
    effectivePermissions,
    effectivePermissionsReady,
    departmentOptions: [],
    allowedL1Keys: [],
    allowPeriodExpenseDetail: analytics.allowPeriodExpenseDetail,
    datasetReady: analytics.datasetReady,
  });

  const navigate = useCallback(
    (next: RouteId) => {
      if (typeof window === 'undefined') return;
      const basePath =
        next === 'project-detail' && selectedProjectContract
          ? `/projects/${encodeURIComponent(selectedProjectContract)}${
              projectDetailTab !== 'ledger' ? `?tab=${projectDetailTab}` : ''
            }`
          : next === 'person-detail' && selectedPersonKey
            ? `/people/${encodeURIComponent(selectedPersonKey)}`
            : next === 'department-detail' && selectedDepartmentKey
              ? `/departments/${encodeURIComponent(selectedDepartmentKey)}`
              : next === 'client-detail' && selectedClientKey
                ? `/clients/${encodeURIComponent(selectedClientKey)}`
                : `/${next}`;
      const inheritedSearch =
        next === 'project-detail' ||
        next === 'person-detail' ||
        next === 'department-detail' ||
        next === 'client-detail'
          ? ''
          : buildInheritedSearchForRoute(next, sourceVariantsRef.current, pruningCtxRef.current);
      commitPath(`${basePath}${inheritedSearch}`, false);
    },
    [
      commitPath,
      projectDetailTab,
      selectedClientKey,
      selectedDepartmentKey,
      selectedPersonKey,
      selectedProjectContract,
    ],
  );

  const explicitUrlNavSeqRef = useRef(0);
  const lastReconciledExplicitNavSeqRef = useRef(0);

  const navigateToUrl = useCallback(
    (targetUrl: string, options?: { replace?: boolean }) => {
      if (typeof window === 'undefined') return;
      const safe = normalizeSafeRelativeRouteUrl(targetUrl);
      if (!safe) return;
      const sanitized = sanitizeAndPruneRouteUrl(safe, pruningCtxRef.current);
      explicitUrlNavSeqRef.current += 1;
      commitPath(sanitized.url, Boolean(options?.replace));
    },
    [commitPath],
  );

  const openProjectDetail = useCallback(
    (contractNo: string, tab?: ProjectDetailTab) => {
      if (typeof window === 'undefined') return;
      const trimmed = contractNo.trim();
      if (!trimmed) return;
      const base = `/projects/${encodeURIComponent(trimmed)}`;
      const targetPath = tab && tab !== 'ledger' ? `${base}?tab=${tab}` : base;
      commitPath(targetPath, false);
    },
    [commitPath],
  );

  const setProjectDetailTab = useCallback(
    (tab: ProjectDetailTab) => {
      if (typeof window === 'undefined' || !selectedProjectContract) return;
      const base = `/projects/${encodeURIComponent(selectedProjectContract)}`;
      const nextParams = new URLSearchParams(window.location.search);
      if (tab === 'ledger') {
        nextParams.delete('tab');
      } else {
        nextParams.set('tab', tab);
      }
      const canonical = canonicalizeSearchParamsForRoute('project-detail', nextParams);
      const qs = canonical.toString();
      commitPath(qs ? `${base}?${qs}` : base, true);
    },
    [commitPath, selectedProjectContract],
  );

  const closeProjectDetail = useCallback(() => {
    if (typeof window === 'undefined') return;
    commitPath('/projects', false);
  }, [commitPath]);

  const openPersonDetail = useCallback(
    (personKey: string, fromRoute?: PersonDetailReturnRoute) => {
      if (typeof window === 'undefined') return;
      const trimmed = personKey.trim();
      if (!trimmed) return;
      let nextReturn = personDetailReturnRoute;
      if (isTopLevelListRoute(fromRoute)) {
        nextReturn = fromRoute;
        setPersonDetailReturnRoute(fromRoute);
      } else if (isTopLevelListRoute(route)) {
        nextReturn = route;
        setPersonDetailReturnRoute(route);
      }
      commitPath(`/people/${encodeURIComponent(trimmed)}`, false, {
        returnRoutes: { ...returnRoutesRef.current, person: nextReturn },
      });
    },
    [commitPath, personDetailReturnRoute, route],
  );

  const closePersonDetail = useCallback(() => {
    if (typeof window === 'undefined') return;
    const target = isTopLevelListRoute(personDetailReturnRoute)
      ? personDetailReturnRoute
      : 'people-cost';
    const inherited = buildInheritedSearchForRoute(
      target,
      sourceVariantsRef.current,
      pruningCtxRef.current,
    );
    commitPath(`/${target}${inherited}`, false);
  }, [commitPath, personDetailReturnRoute]);

  const openDepartmentDetail = useCallback(
    (deptKey: string, fromRoute?: RouteId) => {
      if (typeof window === 'undefined') return;
      const trimmed = deptKey.trim();
      if (!trimmed) return;
      let nextReturn = departmentDetailReturnRoute;
      if (isTopLevelListRoute(fromRoute)) {
        nextReturn = fromRoute;
        setDepartmentDetailReturnRoute(fromRoute);
      } else if (isTopLevelListRoute(route)) {
        nextReturn = route;
        setDepartmentDetailReturnRoute(route);
      }
      commitPath(`/departments/${encodeURIComponent(trimmed)}`, false, {
        returnRoutes: { ...returnRoutesRef.current, department: nextReturn },
      });
    },
    [commitPath, departmentDetailReturnRoute, route],
  );

  const closeDepartmentDetail = useCallback(() => {
    if (typeof window === 'undefined') return;
    const target = isTopLevelListRoute(departmentDetailReturnRoute)
      ? departmentDetailReturnRoute
      : 'departments';
    const inherited = buildInheritedSearchForRoute(
      target,
      sourceVariantsRef.current,
      pruningCtxRef.current,
    );
    commitPath(`/${target}${inherited}`, false);
  }, [commitPath, departmentDetailReturnRoute]);

  const openClientDetail = useCallback(
    (clientKey: string, _fromRoute?: RouteId) => {
      if (typeof window === 'undefined') return;
      const trimmed = clientKey.trim();
      if (!trimmed) return;
      setClientDetailReturnRoute('clients');
      commitPath(`/clients/${encodeURIComponent(trimmed)}`, false, {
        returnRoutes: { ...returnRoutesRef.current, client: 'clients' },
      });
    },
    [commitPath],
  );

  const closeClientDetail = useCallback(() => {
    if (typeof window === 'undefined') return;
    const target: RouteId = isPageAllowed('clients', effectivePermissions)
      ? 'clients'
      : getFirstAllowedRoute(effectivePermissions);
    const inherited = buildInheritedSearchForRoute(
      target,
      sourceVariantsRef.current,
      pruningCtxRef.current,
    );
    commitPath(`/${target}${inherited}`, false);
  }, [commitPath, effectivePermissions]);

  const loginWithProvider = useCallback(
    (options?: BiShellLoginOptions) => {
      runtime.loginWithProvider({
        ...options,
        returnTo: options?.returnTo ?? postLoginPathRef.current ?? '/overview-today',
      });
    },
    [runtime],
  );

  const loginAsGuest = useCallback(
    async (): Promise<BiShellGuestLoginResult> => ({
      ok: false,
      code: 'GUEST_DISABLED',
      message: 'Guest login is unavailable',
    }),
    [],
  );

  const loginWithFeishu = useCallback(() => {
    runtime.loginWithProvider({
      provider: runtime.providers?.activeProvider ?? 'feishu',
      returnTo: postLoginPathRef.current ?? '/overview-today',
    });
  }, [runtime]);

  const logout = useCallback(() => {
    const target = readReturnTarget();
    postLoginPathRef.current = target;
    setPostLoginPath(target);
    purgeLegacyUnscopedStorage(storagePrefix);
    resetPrivacySessionSalt();
    void runtime.logout();
  }, [runtime, storagePrefix]);

  const clearRememberedAccount = useCallback(() => {
    clearRememberedAccountStorage(runtime.storage);
    setRememberedAccount(null);
  }, [runtime.storage]);

  const retryAuthProviders = useCallback(() => {
    runtime.retryProviders();
  }, [runtime]);

  const setRole = useCallback((_nextRole: RoleId) => {}, []);

  const setAppearance = useCallback((appearance: Appearance) => {
    setAppearancePrefs((prev) => ({ ...prev, appearance }));
  }, []);

  const setLightTheme = useCallback((lightTheme: LightPaletteId) => {
    setAppearancePrefs((prev) => ({ ...prev, lightTheme }));
  }, []);

  const setDarkTheme = useCallback((darkTheme: DarkPaletteId) => {
    setAppearancePrefs((prev) => ({ ...prev, darkTheme }));
  }, []);

  const setThemeFamily = useCallback((familyId: ThemeFamilyId) => {
    const family = themeFamilyById(familyId);
    setAppearancePrefs((prev) => ({
      ...prev,
      lightTheme: family.light,
      darkTheme: family.dark,
    }));
  }, []);

  const setContrast = useCallback((contrast: ContrastMode) => {
    setAppearancePrefs((prev) => ({
      ...prev,
      contrast: normalizeContrastMode(contrast),
    }));
  }, []);

  const setReduceMotion = useCallback((reduceMotion: boolean) => {
    setAppearancePrefs((prev) => ({ ...prev, reduceMotion }));
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setAppearancePrefs((prev) => ({ ...prev, appearance: next }));
  }, []);

  const toggleTheme = useCallback(() => {
    setAppearancePrefs((prev) => {
      const current = resolveScheme(prev.appearance, readPrefersDark());
      return { ...prev, appearance: current === 'dark' ? 'light' : 'dark' };
    });
  }, []);

  const setAccent = useCallback((next: AccentColor) => {
    setAccentState(next);
  }, []);

  const openSettings = useCallback((section?: SettingsSectionId) => {
    if (section) {
      setSettingsSection(section);
    }
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const setTimezonePreference = useCallback(
    (next: TimezonePreference) => {
      if (!isValidIanaTimezone(next)) {
        return;
      }
      setTimezonePreferenceState(next);
      persistTimezonePreference(storagePrefix, next);
    },
    [storagePrefix],
  );

  const shouldPersistFavoriteToDb = useCallback(
    () =>
      Boolean(
        isFavoritesDbBacked &&
          storageUserId &&
          favoritesFetchImpl &&
          remoteFavoritesModeRef.current !== 'local',
      ),
    [favoritesFetchImpl, isFavoritesDbBacked, storageUserId],
  );

  const enqueueFavoriteDbWrite = useCallback((task: () => Promise<void>) => {
    favoritesWriteQueueRef.current = favoritesWriteQueueRef.current
      .then(task)
      .catch(() => {});
  }, []);

  const persistAddedFavorite = useCallback(
    (entry: FavoriteEntry) => {
      if (!shouldPersistFavoriteToDb() || !storageUserId || !favoritesFetchImpl) return;
      const syncEpoch = favoritesSyncEpochRef.current;
      const itemSeq = ++favoritesMutationSeqRef.current;
      favoritesItemSeqRef.current.set(entry.id, itemSeq);
      favoritesMutatedDuringSyncRef.current.add(entry.id);
      const recordId =
        favoritesRemoteRecordIdRef.current.get(entry.id) ??
        buildFavoriteSavedViewId(storageUserId, entry.id, activeDomainId);
      favoritesRemoteRecordIdRef.current.set(entry.id, recordId);

      enqueueFavoriteDbWrite(async () => {
        if (
          syncEpoch !== favoritesSyncEpochRef.current ||
          remoteFavoritesModeRef.current === 'local'
        ) {
          return;
        }
        const resolvedRecordId =
          favoritesRemoteRecordIdRef.current.get(entry.id) ?? recordId;
        const res = await upsertSavedView(
          resolvedRecordId,
          favoriteEntryToSavedViewPayload(entry),
          { apiBaseUrl: favoritesApiBaseUrl, fetchImpl: favoritesFetchImpl },
        );
        if (syncEpoch !== favoritesSyncEpochRef.current) return;
        if (!res.ok) {
          if (favoritesItemSeqRef.current.get(entry.id) === itemSeq) {
            favoritesRemoteRecordIdRef.current.delete(entry.id);
            setFavorites((current) => {
              const rolledBack = current.filter((f) => f.id !== entry.id);
              favoritesRef.current = rolledBack;
              return rolledBack;
            });
          }
          return;
        }
        favoritesRemoteRecordIdRef.current.set(entry.id, res.data.id);
      });
    },
    [
      activeDomainId,
      enqueueFavoriteDbWrite,
      favoritesApiBaseUrl,
      favoritesFetchImpl,
      shouldPersistFavoriteToDb,
      storageUserId,
    ],
  );

  const persistRemovedFavorites = useCallback(
    (removed: readonly { readonly entry: FavoriteEntry; readonly index: number }[]) => {
      if (!shouldPersistFavoriteToDb() || !storageUserId || !favoritesFetchImpl) return;
      const syncEpoch = favoritesSyncEpochRef.current;
      for (const { entry, index } of removed) {
        const itemSeq = ++favoritesMutationSeqRef.current;
        favoritesItemSeqRef.current.set(entry.id, itemSeq);
        favoritesMutatedDuringSyncRef.current.add(entry.id);
        const fallbackRecordId =
          favoritesRemoteRecordIdRef.current.get(entry.id) ??
          buildFavoriteSavedViewId(storageUserId, entry.id, activeDomainId);

        enqueueFavoriteDbWrite(async () => {
          if (
            syncEpoch !== favoritesSyncEpochRef.current ||
            remoteFavoritesModeRef.current === 'local'
          ) {
            return;
          }
          const recordId =
            favoritesRemoteRecordIdRef.current.get(entry.id) ?? fallbackRecordId;
          const res = await deleteSavedView(recordId, {
            apiBaseUrl: favoritesApiBaseUrl,
            fetchImpl: favoritesFetchImpl,
          });
          if (syncEpoch !== favoritesSyncEpochRef.current) return;
          if (!res.ok && res.status !== 404) {
            if (favoritesItemSeqRef.current.get(entry.id) === itemSeq) {
              favoritesRemoteRecordIdRef.current.set(entry.id, recordId);
              setFavorites((current) => {
                if (current.some((f) => f.id === entry.id)) return current;
                const clampedIndex = Math.max(0, Math.min(index, current.length));
                const restored = [
                  ...current.slice(0, clampedIndex),
                  entry,
                  ...current.slice(clampedIndex),
                ];
                favoritesRef.current = restored;
                return restored;
              });
            }
            return;
          }
          if (favoritesItemSeqRef.current.get(entry.id) === itemSeq) {
            favoritesRemoteRecordIdRef.current.delete(entry.id);
          }
        });
      }
    },
    [
      activeDomainId,
      enqueueFavoriteDbWrite,
      favoritesApiBaseUrl,
      favoritesFetchImpl,
      shouldPersistFavoriteToDb,
      storageUserId,
    ],
  );

  const toggleFavoriteProject = useCallback(
    (project: { contractNo: string; name: string; labelEn?: string; routeUrl?: string }) => {
      const contractNo = project.contractNo.trim();
      if (!contractNo) return;
      const defaultRouteUrl = canonicalizeFavoriteRouteUrl(
        `/projects/${encodeURIComponent(contractNo)}`,
      )!;
      const targetRouteUrl =
        (project.routeUrl ? canonicalizeFavoriteRouteUrl(project.routeUrl) : null) ??
        defaultRouteUrl;
      const hasCustomQuery = targetRouteUrl !== defaultRouteUrl;
      const entryId = hasCustomQuery
        ? `project:${contractNo}${targetRouteUrl.slice(targetRouteUrl.indexOf('?'))}`
        : `project:${contractNo}`;
      const prev = favoritesRef.current;
      const matches = (f: FavoriteEntry) => {
        if (f.kind !== 'project') return false;
        if (project.routeUrl === undefined) {
          return f.contractNo === contractNo || f.id === entryId;
        }
        if (hasCustomQuery) {
          return f.id === entryId || deriveFavoriteRouteUrl(f) === targetRouteUrl;
        }
        return f.id === entryId || deriveFavoriteRouteUrl(f) === defaultRouteUrl;
      };
      const removed: Array<{ entry: FavoriteEntry; index: number }> = [];
      prev.forEach((f, idx) => {
        if (matches(f)) removed.push({ entry: f, index: idx });
      });
      if (removed.length > 0) {
        const next = prev.filter((f) => !matches(f));
        favoritesRef.current = next;
        setFavorites(next);
        persistRemovedFavorites(removed);
        return;
      }
      const created: FavoriteEntry = {
        id: entryId,
        kind: 'project',
        labelZh: project.name,
        labelEn: project.labelEn ?? project.name,
        routeUrl: targetRouteUrl,
        contractNo,
      };
      const next = [...prev, created];
      favoritesRef.current = next;
      setFavorites(next);
      persistAddedFavorite(created);
    },
    [persistAddedFavorite, persistRemovedFavorites],
  );

  const toggleFavoritePerson = useCallback(
    (person: { key: string; name: string; labelEn?: string; routeUrl?: string }) => {
      const personKey = person.key.trim();
      if (!personKey) return;
      const defaultRouteUrl = canonicalizeFavoriteRouteUrl(
        `/people/${encodeURIComponent(personKey)}`,
      )!;
      const targetRouteUrl =
        (person.routeUrl ? canonicalizeFavoriteRouteUrl(person.routeUrl) : null) ??
        defaultRouteUrl;
      const hasCustomQuery = targetRouteUrl !== defaultRouteUrl;
      const entryId = hasCustomQuery
        ? `person:${personKey}${targetRouteUrl.slice(targetRouteUrl.indexOf('?'))}`
        : `person:${personKey}`;
      const prev = favoritesRef.current;
      const matches = (f: FavoriteEntry) => {
        if (f.kind !== 'person') return false;
        if (person.routeUrl === undefined) {
          return f.personKey === personKey || f.id === entryId;
        }
        if (hasCustomQuery) {
          return f.id === entryId || deriveFavoriteRouteUrl(f) === targetRouteUrl;
        }
        return f.id === entryId || deriveFavoriteRouteUrl(f) === defaultRouteUrl;
      };
      const removed: Array<{ entry: FavoriteEntry; index: number }> = [];
      prev.forEach((f, idx) => {
        if (matches(f)) removed.push({ entry: f, index: idx });
      });
      if (removed.length > 0) {
        const next = prev.filter((f) => !matches(f));
        favoritesRef.current = next;
        setFavorites(next);
        persistRemovedFavorites(removed);
        return;
      }
      const created: FavoriteEntry = {
        id: entryId,
        kind: 'person',
        labelZh: person.name,
        labelEn: person.labelEn ?? person.name,
        routeUrl: targetRouteUrl,
        personKey,
      };
      const next = [...prev, created];
      favoritesRef.current = next;
      setFavorites(next);
      persistAddedFavorite(created);
    },
    [persistAddedFavorite, persistRemovedFavorites],
  );

  const toggleFavoriteDepartment = useCallback(
    (dept: {
      key: string;
      name: string;
      nameEn?: string;
      labelEn?: string;
      routeUrl?: string;
    }) => {
      const deptKey = dept.key.trim();
      if (!deptKey) return;
      const defaultRouteUrl = canonicalizeFavoriteRouteUrl(
        `/departments/${encodeURIComponent(deptKey)}`,
      )!;
      const targetRouteUrl =
        (dept.routeUrl ? canonicalizeFavoriteRouteUrl(dept.routeUrl) : null) ??
        defaultRouteUrl;
      const hasCustomQuery = targetRouteUrl !== defaultRouteUrl;
      const entryId = hasCustomQuery
        ? `department:${deptKey}${targetRouteUrl.slice(targetRouteUrl.indexOf('?'))}`
        : `department:${deptKey}`;
      const prev = favoritesRef.current;
      const matches = (f: FavoriteEntry) => {
        if (f.kind !== 'department') return false;
        if (dept.routeUrl === undefined) {
          return (f.departmentKey ?? f.targetId)?.trim() === deptKey || f.id === entryId;
        }
        if (hasCustomQuery) {
          return f.id === entryId || deriveFavoriteRouteUrl(f) === targetRouteUrl;
        }
        return f.id === entryId || deriveFavoriteRouteUrl(f) === defaultRouteUrl;
      };
      const removed: Array<{ entry: FavoriteEntry; index: number }> = [];
      prev.forEach((f, idx) => {
        if (matches(f)) removed.push({ entry: f, index: idx });
      });
      if (removed.length > 0) {
        const next = prev.filter((f) => !matches(f));
        favoritesRef.current = next;
        setFavorites(next);
        persistRemovedFavorites(removed);
        return;
      }
      const created: FavoriteEntry = {
        id: entryId,
        kind: 'department',
        labelZh: dept.name,
        labelEn: dept.nameEn ?? dept.labelEn ?? dept.name,
        routeUrl: targetRouteUrl,
        departmentKey: deptKey,
        targetId: deptKey,
      };
      const next = [...prev, created];
      favoritesRef.current = next;
      setFavorites(next);
      persistAddedFavorite(created);
    },
    [persistAddedFavorite, persistRemovedFavorites],
  );

  const toggleFavoriteClient = useCallback(
    (client: { key: string; name: string; labelEn?: string; routeUrl?: string }) => {
      const clientKey = client.key.trim();
      if (!clientKey) return;
      const defaultRouteUrl = canonicalizeFavoriteRouteUrl(
        `/clients/${encodeURIComponent(clientKey)}`,
      )!;
      const targetRouteUrl =
        (client.routeUrl ? canonicalizeFavoriteRouteUrl(client.routeUrl) : null) ??
        defaultRouteUrl;
      const hasCustomQuery = targetRouteUrl !== defaultRouteUrl;
      const entryId = hasCustomQuery
        ? `client:${clientKey}${targetRouteUrl.slice(targetRouteUrl.indexOf('?'))}`
        : `client:${clientKey}`;
      const prev = favoritesRef.current;
      const matches = (f: FavoriteEntry) => {
        if (f.kind !== 'client') return false;
        if (client.routeUrl === undefined) {
          return (f.clientKey ?? f.targetId)?.trim() === clientKey || f.id === entryId;
        }
        if (hasCustomQuery) {
          return f.id === entryId || deriveFavoriteRouteUrl(f) === targetRouteUrl;
        }
        return f.id === entryId || deriveFavoriteRouteUrl(f) === defaultRouteUrl;
      };
      const removed: Array<{ entry: FavoriteEntry; index: number }> = [];
      prev.forEach((f, idx) => {
        if (matches(f)) removed.push({ entry: f, index: idx });
      });
      if (removed.length > 0) {
        const next = prev.filter((f) => !matches(f));
        favoritesRef.current = next;
        setFavorites(next);
        persistRemovedFavorites(removed);
        return;
      }
      const created: FavoriteEntry = {
        id: entryId,
        kind: 'client',
        labelZh: client.name,
        labelEn: client.labelEn ?? client.name,
        routeUrl: targetRouteUrl,
        clientKey,
        targetId: clientKey,
      };
      const next = [...prev, created];
      favoritesRef.current = next;
      setFavorites(next);
      persistAddedFavorite(created);
    },
    [persistAddedFavorite, persistRemovedFavorites],
  );

  const activeSavedViewId = useCallback(
    (targetRoute: CustomViewRouteId) =>
      activeSavedViewByRoute[normalizeCustomViewRoute(targetRoute)] ?? null,
    [activeSavedViewByRoute],
  );

  const rawDepartmentOptions = useMemo<readonly DepartmentSelectOption[]>(() => {
    const activeUnits = analytics.dataset.departments;
    const taxUnits =
      activeUnits.length > 0
        ? activeUnits.map((d) => ({
            value: d.departmentKey as DepartmentKey,
            label: locale === 'en' ? d.nameEn : d.nameZh,
          }))
        : (analytics.taxonomy?.departments
            .filter(
              (d) =>
                d.kind !== 'rd_source_org' &&
                d.kind !== 'period_expense_pool' &&
                d.kind !== 'l2_department' &&
                d.kind !== 'l3_department' &&
                !(typeof d.level === 'number' && d.level >= 2),
            )
            .map((d) => ({
              value: d.key as DepartmentKey,
              label: locale === 'en' ? d.labelEn : d.labelZh,
            })) ?? []);

    return [{ value: 'all', label: t.app.allDepartments }, ...taxUnits];
  }, [analytics.dataset.departments, analytics.taxonomy, locale, t.app.allDepartments]);

  const activeVariablePageId = useMemo<RouteId>(() => {
    if (route === 'department-detail') {
      return resolveDetailParentRoute(route, departmentDetailReturnRoute, effectivePermissions);
    }
    if (route === 'person-detail') {
      return resolveDetailParentRoute(route, personDetailReturnRoute, effectivePermissions);
    }
    if (route === 'client-detail') {
      return resolveDetailParentRoute(route, clientDetailReturnRoute, effectivePermissions);
    }
    if (route === 'project-detail') {
      return resolveDetailParentRoute(route, undefined, effectivePermissions);
    }
    return route;
  }, [
    clientDetailReturnRoute,
    departmentDetailReturnRoute,
    effectivePermissions,
    personDetailReturnRoute,
    route,
  ]);

  const departmentOptions = useMemo<readonly DepartmentSelectOption[]>(
    () =>
      filterDepartmentOptionsByScope(
        rawDepartmentOptions,
        effectivePermissions,
        activeVariablePageId,
      ),
    [activeVariablePageId, effectivePermissions, rawDepartmentOptions],
  );

  useIsomorphicLayoutEffect(() => {
    if (
      !effectivePermissionsReady &&
      authPhase === 'authenticated' &&
      analytics.status !== 'error' &&
      analytics.status !== 'purged'
    ) {
      return;
    }
    const clamped = clampDepartmentScope(
      departmentScope,
      departmentOptions,
      effectivePermissions,
      activeVariablePageId,
    );
    if (clamped !== departmentScope) {
      setDepartmentScopeState(clamped);
    }
  }, [
    activeVariablePageId,
    analytics.status,
    authPhase,
    departmentOptions,
    departmentScope,
    effectivePermissions,
    effectivePermissionsReady,
  ]);

  const setIncludePeriodExpense = useCallback(
    (include: boolean) => {
      const allowed = isPeriodExpenseAllowedByPermissions(
        effectivePermissions,
        analytics.allowPeriodExpenseDetail,
      );
      const next = allowed ? Boolean(include) : false;
      sourceVariantsRef.current = {
        ...sourceVariantsRef.current,
        includePeriodExpense: next,
      };
      setIncludePeriodExpenseState(next);
      if (routeSupportsVariant(route, 'periodExpense')) {
        setRouteQueryParams({ period: next ? '1' : null }, { route });
      }
    },
    [analytics.allowPeriodExpenseDetail, effectivePermissions, route, setRouteQueryParams],
  );

  const setDepartmentScope = useCallback(
    (nextScope: DepartmentKey | 'all') => {
      const clamped = clampDepartmentScope(
        nextScope,
        departmentOptions,
        effectivePermissions,
        activeVariablePageId,
      );
      sourceVariantsRef.current = {
        ...sourceVariantsRef.current,
        departmentScope: clamped,
      };
      setDepartmentScopeState(clamped);
      if (routeSupportsVariant(route, 'bu')) {
        const scope = parseVariableScope(effectivePermissions, route);
        const paramVal =
          clamped === 'all' || (!scope.allowUnfilteredAll && scope.allowedL1Keys.length <= 1)
            ? null
            : clamped;
        setRouteQueryParams({ bu: paramVal }, { route });
      }
    },
    [activeVariablePageId, departmentOptions, effectivePermissions, route, setRouteQueryParams],
  );

  const scopedDataset = useMemo(
    () =>
      scopeDatasetByVariableScope(
        analytics.dataset,
        effectivePermissions,
        activeVariablePageId,
      ),
    [activeVariablePageId, analytics.dataset, effectivePermissions],
  );

  const visibleEntitiesForRouteGuard = useMemo(() => {
    const isRestricted = Boolean(
      effectivePermissions &&
        !effectivePermissions.isAdmin &&
        !effectivePermissions.isGuest,
    );
    if (!isRestricted || !analytics.datasetReady) {
      return null;
    }
    return computeVisibleEntityLists({
      dataset: scopedDataset,
      allClientKeys: getAllClientKeys(scopedDataset),
      allPersonKeys: getAllPersonKeys(scopedDataset),
      allDepartmentKeys: getAllDepartmentDetailKeys(scopedDataset),
      effectivePermissions,
      variableScope: parseVariableScope(effectivePermissions, activeVariablePageId),
      pageId: activeVariablePageId,
    });
  }, [activeVariablePageId, analytics.datasetReady, effectivePermissions, scopedDataset]);

  const visibleProjectNamesForRouteGuard = useMemo(() => {
    if (!visibleEntitiesForRouteGuard) return undefined;
    const names = new Set<string>();
    for (const p of scopedDataset.projects) {
      if (visibleEntitiesForRouteGuard.visibleProjectContracts.has(p.contractNo)) {
        if (p.name?.trim()) names.add(p.name.trim());
      }
    }
    return names;
  }, [scopedDataset.projects, visibleEntitiesForRouteGuard]);

  const visibleEntityFilterSets = useMemo(() => {
    if (!visibleEntitiesForRouteGuard) return null;
    return {
      visiblePersonKeys: visibleEntitiesForRouteGuard.visiblePersonKeySet,
      visibleProjectContracts: visibleEntitiesForRouteGuard.visibleProjectContracts,
      visibleProjectNames: visibleProjectNamesForRouteGuard ?? new Set<string>(),
      visibleClientKeys: new Set(visibleEntitiesForRouteGuard.visibleClientKeys),
      visibleDepartmentKeys: visibleEntitiesForRouteGuard.visibleDepartmentKeySet,
    };
  }, [visibleEntitiesForRouteGuard, visibleProjectNamesForRouteGuard]);

  pruningCtxRef.current = {
    effectivePermissions,
    effectivePermissionsReady,
    departmentOptions,
    allowedL1Keys: departmentOptions
      .filter((o) => o.value !== 'all')
      .map((o) => o.value),
    visibleProjectContracts: visibleEntitiesForRouteGuard?.visibleProjectContracts,
    visibleProjectNames: visibleProjectNamesForRouteGuard,
    visiblePersonKeys: visibleEntitiesForRouteGuard?.visiblePersonKeySet,
    visibleDepartmentKeys: visibleEntitiesForRouteGuard?.visibleDepartmentKeySet,
    visibleClientKeys: visibleEntitiesForRouteGuard
      ? new Set(visibleEntitiesForRouteGuard.visibleClientKeys)
      : undefined,
    allowPeriodExpenseDetail: analytics.allowPeriodExpenseDetail,
    datasetReady: analytics.datasetReady,
  };

  // Immediate URL schema + effectivePermissions / RLS pruning on every route/permission/location update
  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    if (authPhase !== 'authenticated') return;
    if (route === 'login' || route === 'status' || route === 'device') return;
    const { pathname: curPath, search: curSearch } = extractEffectivePathAndSearch(window.location);
    const currentFull = `${curPath}${curSearch}`;
    const sanitized = sanitizeAndPruneRouteUrl(currentFull, pruningCtxRef.current);
    if (sanitized.url !== currentFull) {
      commitPath(sanitized.url, true);
    }
  }, [
    analytics.allowPeriodExpenseDetail,
    analytics.datasetReady,
    authPhase,
    commitPath,
    departmentOptions,
    effectivePermissions,
    effectivePermissionsReady,
    locationSnapshot,
    route,
    visibleEntitiesForRouteGuard,
    visibleProjectNamesForRouteGuard,
  ]);

  // Reconcile Workbench-level state from URL + history.state on location change / popstate / perms boot
  const lastReconciledLocationRef = useRef<string>(locationSnapshot);
  const prevPermsReadyForReconcileRef = useRef<boolean>(effectivePermissionsReady);
  useIsomorphicLayoutEffect(() => {
    const isExplicitUrlNav =
      explicitUrlNavSeqRef.current !== lastReconciledExplicitNavSeqRef.current;
    const permsJustBecameReady =
      effectivePermissionsReady && !prevPermsReadyForReconcileRef.current;
    prevPermsReadyForReconcileRef.current = effectivePermissionsReady;
    if (
      lastReconciledLocationRef.current === locationSnapshot &&
      !isExplicitUrlNav &&
      !permsJustBecameReady
    ) {
      return;
    }
    const prevSplit = splitLocationSnapshot(lastReconciledLocationRef.current);
    const isPopTransition = historyPopSeq !== prevSplit.historyPopSeq;
    const isRouteChanged = prevSplit.pathname !== pathname;
    const shouldResetOmittedDefaults = isPopTransition || isExplicitUrlNav;
    lastReconciledLocationRef.current = locationSnapshot;
    lastReconciledExplicitNavSeqRef.current = explicitUrlNavSeqRef.current;

    if (isPopTransition && historyState?.returnRoutes) {
      if (historyState.returnRoutes.person) {
        setPersonDetailReturnRoute(historyState.returnRoutes.person);
      }
      if (historyState.returnRoutes.department) {
        setDepartmentDetailReturnRoute(historyState.returnRoutes.department);
      }
      if (historyState.returnRoutes.client) {
        setClientDetailReturnRoute('clients');
      }
    }

    const params = new URLSearchParams(locationSearch);

    if (routeSupportsVariant(route, 'bu')) {
      const rawBu = params.get('bu')?.trim();
      if (rawBu) {
        const clamped = clampDepartmentScope(
          rawBu as DepartmentKey,
          departmentOptions,
          effectivePermissions,
          route,
        );
        sourceVariantsRef.current = {
          ...sourceVariantsRef.current,
          departmentScope: clamped,
        };
        setDepartmentScopeState((prev) => (prev === clamped ? prev : clamped));
      } else if (shouldResetOmittedDefaults) {
        const defaultBu = clampDepartmentScope(
          'all',
          departmentOptions,
          effectivePermissions,
          route,
        );
        sourceVariantsRef.current = {
          ...sourceVariantsRef.current,
          departmentScope: defaultBu,
        };
        setDepartmentScopeState((prev) => (prev === defaultBu ? prev : defaultBu));
      }
    }

    if (routeSupportsVariant(route, 'dateRange')) {
      const parsedDate = parseRouteDateRangeParams(params);
      if (parsedDate) {
        sourceVariantsRef.current = {
          ...sourceVariantsRef.current,
          isDateRangeCustomized: true,
          dateRangePreset: parsedDate.preset,
          dateRange:
            parsedDate.preset === 'custom' && parsedDate.range
              ? parsedDate.range
              : sourceVariantsRef.current.dateRange,
        };
        setIsDateRangeCustomized(true);
        setDateRangePresetState(parsedDate.preset);
        if (parsedDate.preset === 'custom' && parsedDate.range) {
          setDateRangeState(parsedDate.range);
        }
      } else if (shouldResetOmittedDefaults) {
        sourceVariantsRef.current = {
          ...sourceVariantsRef.current,
          isDateRangeCustomized: false,
          dateRangePreset: 'ytd',
        };
        setIsDateRangeCustomized(false);
        setDateRangePresetState('ytd');
        setTimeRange('ytd');
      }
    }

    if (routeSupportsVariant(route, 'periodExpense')) {
      const wantPeriod =
        params.get('period') === '1' &&
        isPeriodExpenseAllowedByPermissions(
          effectivePermissions,
          analytics.allowPeriodExpenseDetail,
        );
      if (params.has('period') || shouldResetOmittedDefaults) {
        sourceVariantsRef.current = {
          ...sourceVariantsRef.current,
          includePeriodExpense: wantPeriod,
        };
        setIncludePeriodExpenseState((prev) => (prev === wantPeriod ? prev : wantPeriod));
      }
    }

    if (
      route === 'projects' &&
      (shouldResetOmittedDefaults || isRouteChanged || params.has('mode') || params.has('qf'))
    ) {
      const rawMode = params.get('mode')?.trim();
      const nextMode: FavoriteViewMode =
        rawMode === 'kanban' ||
        rawMode === 'timeline' ||
        rawMode === 'calendar' ||
        rawMode === 'list' ||
        rawMode === 'table'
          ? rawMode
          : 'table';
      const rawQf = params.get('qf')?.trim();
      const nextQf: FavoriteQuickFilter =
        rawQf === 'active' || rawQf === 'risk' || rawQf === 'all' ? rawQf : 'all';
      if (params.has('mode') || shouldResetOmittedDefaults) {
        setProjectsViewModeState((prev) => (prev === nextMode ? prev : nextMode));
      }
      if (params.has('qf') || shouldResetOmittedDefaults) {
        setProjectsQuickFilterState((prev) => (prev === nextQf ? prev : nextQf));
      }
    }

    if (VALID_CUSTOM_VIEW_ROUTES.includes(route)) {
      const canonicalCustomRoute = normalizeCustomViewRoute(route);
      const rawView = params.get('view')?.trim() || null;
      if (rawView || shouldResetOmittedDefaults) {
        const exists = rawView
          ? savedViews.some(
              (v) => v.id === rawView && normalizeCustomViewRoute(v.route) === canonicalCustomRoute,
            )
          : false;
        const resolvedViewId = exists ? rawView : null;
        setActiveSavedViewByRoute((prev) =>
          (prev[canonicalCustomRoute] ?? null) === resolvedViewId
            ? prev
            : { ...prev, [canonicalCustomRoute]: resolvedViewId },
        );
        if (shouldResetOmittedDefaults) {
          setSavedViewApplyFromUrl(true);
          setSavedViewApplySeq((seq) => seq + 1);
        }
      }
    }
  }, [
    analytics.allowPeriodExpenseDetail,
    departmentOptions,
    effectivePermissions,
    effectivePermissionsReady,
    historyPopSeq,
    historyState,
    locationSearch,
    locationSnapshot,
    pathname,
    route,
    savedViews,
  ]);

  useIsomorphicLayoutEffect(() => {
    if (
      !effectivePermissionsReady &&
      authPhase === 'authenticated' &&
      analytics.status !== 'error' &&
      analytics.status !== 'purged'
    ) {
      return;
    }
    if (
      includePeriodExpense &&
      !isPeriodExpenseAllowedByPermissions(
        effectivePermissions,
        analytics.allowPeriodExpenseDetail,
      )
    ) {
      setIncludePeriodExpenseState(false);
    }
  }, [
    analytics.allowPeriodExpenseDetail,
    analytics.status,
    authPhase,
    effectivePermissions,
    effectivePermissionsReady,
    includePeriodExpense,
  ]);

  const datasetDateBounds = useMemo<DatasetDateBounds>(() => {
    const sortedDates = scopedDataset.meta.availableDates
      .filter((d) => isValidIsoDate(d))
      .slice()
      .sort((a, b) => a.localeCompare(b));
    const sortedMonths = scopedDataset.meta.availableMonths
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
      .slice()
      .sort((a, b) => a.localeCompare(b));

    let latestNonTransitRecordDate = '';
    let earliestRecordDate = '';
    for (const r of scopedDataset.records) {
      if (!isValidIsoDate(r.date)) continue;
      if (r.direction !== 'in_transit') {
        if (!earliestRecordDate || r.date < earliestRecordDate) earliestRecordDate = r.date;
        if (r.date > latestNonTransitRecordDate) latestNonTransitRecordDate = r.date;
      }
    }

    const currentMonth =
      scopedDataset.meta.currentMonth && /^\d{4}-\d{2}$/.test(scopedDataset.meta.currentMonth)
        ? scopedDataset.meta.currentMonth
        : sortedMonths[sortedMonths.length - 1] || '';

    const referenceDate =
      (isValidIsoDate(scopedDataset.meta.latestBusinessDay)
        ? scopedDataset.meta.latestBusinessDay
        : '') ||
      (isValidIsoDate(scopedDataset.meta.snapshotDate)
        ? scopedDataset.meta.snapshotDate
        : '') ||
      latestNonTransitRecordDate ||
      sortedDates[sortedDates.length - 1] ||
      (currentMonth ? `${currentMonth}-01` : '');

    const earliestAvailableDate = sortedDates[0] || earliestRecordDate || '';
    const earliestMonthStart = sortedMonths[0] ? `${sortedMonths[0]}-01` : '';
    let minDate = '';
    if (earliestAvailableDate && earliestMonthStart) {
      minDate =
        earliestAvailableDate < earliestMonthStart
          ? earliestAvailableDate
          : earliestMonthStart;
    } else {
      minDate = earliestAvailableDate || earliestMonthStart || referenceDate;
    }
    if (minDate && referenceDate && minDate > referenceDate) {
      minDate = referenceDate;
    }

    return {
      minDate,
      maxDate: referenceDate,
      referenceDate,
    };
  }, [scopedDataset]);

  const dateRange = useMemo<DateRangeValue>(() => {
    const { minDate, maxDate, referenceDate } = datasetDateBounds;
    if (!isDateRangeCustomized) {
      if (isValidIsoDate(referenceDate)) {
        return computeDateRangePreset(
          'ytd',
          referenceDate,
          minDate || undefined,
          maxDate || undefined,
        );
      }
      return { startDate: minDate, endDate: maxDate };
    }
    if (dateRangePreset !== 'custom') {
      if (isValidIsoDate(referenceDate)) {
        return computeDateRangePreset(
          dateRangePreset,
          referenceDate,
          minDate || undefined,
          maxDate || undefined,
        );
      }
      return { startDate: '', endDate: '' };
    }
    if (!minDate || !maxDate) {
      return dateRangeState;
    }
    return normalizeDateRange(dateRangeState, minDate, maxDate);
  }, [datasetDateBounds, dateRangePreset, dateRangeState, isDateRangeCustomized]);

  const setDateRange = useCallback(
    (range: DateRangeValue, preset?: DateRangePresetId | 'custom') => {
      const { minDate, maxDate, referenceDate } = datasetDateBounds;
      const normalized = normalizeDateRange(
        range,
        minDate || undefined,
        maxDate || undefined,
      );
      if (!isValidIsoDate(normalized.startDate) || !isValidIsoDate(normalized.endDate)) {
        return;
      }
      const nextPreset: DateRangePresetId | 'custom' =
        preset ??
        (isValidIsoDate(referenceDate)
          ? inferMatchingPreset(
              normalized,
              referenceDate,
              DEFAULT_DATE_RANGE_PRESETS,
              minDate || undefined,
              maxDate || undefined,
            )
          : 'custom');
      sourceVariantsRef.current = {
        ...sourceVariantsRef.current,
        isDateRangeCustomized: true,
        dateRangePreset: nextPreset,
        dateRange: normalized,
      };
      setDateRangeState(normalized);
      setDateRangePresetState(nextPreset);
      setIsDateRangeCustomized(true);
      if (
        nextPreset === 'today' ||
        (normalized.startDate === normalized.endDate && normalized.endDate === referenceDate)
      ) {
        setTimeRange('today');
      } else if (
        nextPreset === 'this_month' ||
        nextPreset === 'last_7_days' ||
        nextPreset === 'last_30_days'
      ) {
        setTimeRange('mtd');
      } else if (nextPreset === 'this_quarter') {
        setTimeRange('q4');
      } else {
        setTimeRange('ytd');
      }
      if (routeSupportsVariant(route, 'dateRange')) {
        setRouteQueryParams(
          serializeRouteDateRangeParams({
            isCustomized: true,
            preset: nextPreset,
            range: normalized,
          }),
          { route },
        );
      }
    },
    [datasetDateBounds, route, setRouteQueryParams],
  );

  const setDateRangePreset = useCallback(
    (preset: DateRangePresetId) => {
      const { minDate, maxDate, referenceDate } = datasetDateBounds;
      sourceVariantsRef.current = {
        ...sourceVariantsRef.current,
        isDateRangeCustomized: true,
        dateRangePreset: preset,
      };
      setDateRangePresetState(preset);
      setIsDateRangeCustomized(true);
      if (preset === 'today') {
        setTimeRange('today');
      } else if (
        preset === 'this_month' ||
        preset === 'last_7_days' ||
        preset === 'last_30_days'
      ) {
        setTimeRange('mtd');
      } else if (preset === 'this_quarter') {
        setTimeRange('q4');
      } else {
        setTimeRange('ytd');
      }
      if (isValidIsoDate(referenceDate)) {
        setDateRangeState(
          computeDateRangePreset(
            preset,
            referenceDate,
            minDate || undefined,
            maxDate || undefined,
          ),
        );
      }
      if (routeSupportsVariant(route, 'dateRange')) {
        setRouteQueryParams(
          { datePreset: preset, dateFrom: null, dateTo: null },
          { route },
        );
      }
    },
    [datasetDateBounds, route, setRouteQueryParams],
  );

  const resetDateRange = useCallback(() => {
    const { minDate, maxDate, referenceDate } = datasetDateBounds;
    sourceVariantsRef.current = {
      ...sourceVariantsRef.current,
      isDateRangeCustomized: false,
      dateRangePreset: 'ytd',
    };
    setIsDateRangeCustomized(false);
    setDateRangePresetState('ytd');
    setDateRangeState(
      isValidIsoDate(referenceDate)
        ? computeDateRangePreset(
            'ytd',
            referenceDate,
            minDate || undefined,
            maxDate || undefined,
          )
        : { startDate: minDate, endDate: maxDate },
    );
    setTimeRange('ytd');
    if (routeSupportsVariant(route, 'dateRange')) {
      setRouteQueryParams(
        { datePreset: null, dateFrom: null, dateTo: null },
        { route },
      );
    }
  }, [datasetDateBounds, route, setRouteQueryParams]);

  const resolvePageDateRange = useCallback(
    (pageDefault: 'today' | 'month' | 'ytd') => {
      if (isDateRangeCustomized) {
        return {
          range: dateRange,
          preset: dateRangePreset,
          isCustomized: true,
        };
      }
      const { minDate, maxDate, referenceDate } = datasetDateBounds;
      if (!isValidIsoDate(referenceDate)) {
        return {
          range: { startDate: '', endDate: '' },
          preset: (pageDefault === 'today'
            ? 'today'
            : pageDefault === 'month'
              ? 'this_month'
              : 'ytd') as DateRangePresetId | 'custom',
          isCustomized: false,
        };
      }
      if (pageDefault === 'today') {
        return {
          range: { startDate: referenceDate, endDate: referenceDate },
          preset: 'today' as const,
          isCustomized: false,
        };
      }
      if (pageDefault === 'month') {
        return {
          range: computeDateRangePreset(
            'this_month',
            referenceDate,
            minDate || undefined,
            maxDate || undefined,
          ),
          preset: 'this_month' as const,
          isCustomized: false,
        };
      }
      return {
        range: computeDateRangePreset(
          'ytd',
          referenceDate,
          minDate || undefined,
          maxDate || undefined,
        ),
        preset: 'ytd' as const,
        isCustomized: false,
      };
    },
    [datasetDateBounds, dateRange, dateRangePreset, isDateRangeCustomized],
  );

  const applySavedViewDateRange = useCallback(
    (matched: SavedCustomView | undefined) => {
      const spec = resolveSavedViewDateRangeSpec(matched);
      if (spec && spec.preset !== 'custom') {
        setDateRangePreset(spec.preset);
      } else if (spec?.preset === 'custom' && spec.range) {
        setDateRange(spec.range, 'custom');
      } else {
        resetDateRange();
      }
    },
    [resetDateRange, setDateRange, setDateRangePreset],
  );

  const selectSavedView = useCallback(
    (targetRoute: CustomViewRouteId, viewId: string | null) => {
      const canonicalRoute = normalizeCustomViewRoute(targetRoute);
      setActiveSavedViewByRoute((prev) => ({ ...prev, [canonicalRoute]: viewId }));
      setSavedViewApplyFromUrl(false);
      setSavedViewApplySeq((seq) => seq + 1);
      const matched = viewId
        ? savedViews.find(
            (v) => v.id === viewId && normalizeCustomViewRoute(v.route) === canonicalRoute,
          )
        : undefined;
      if (matched?.departmentScope) {
        setDepartmentScopeState(
          clampDepartmentScope(
            matched.departmentScope,
            departmentOptions,
            effectivePermissions,
            canonicalRoute,
          ),
        );
      } else if (viewId === null && canonicalRoute !== 'projects') {
        setDepartmentScopeState(
          clampDepartmentScope('all', departmentOptions, effectivePermissions, canonicalRoute),
        );
      }
      if (canonicalRoute === 'projects') {
        if (viewId === null) {
          setProjectsViewModeState('table');
          setProjectsQuickFilterState('all');
        } else if (matched) {
          if (matched.viewMode) setProjectsViewModeState(matched.viewMode);
          if (matched.quickFilter) setProjectsQuickFilterState(matched.quickFilter);
        }
      }
      if (DATE_RANGE_CUSTOM_VIEW_ROUTES.has(canonicalRoute)) {
        applySavedViewDateRange(matched);
      }
      if (route === canonicalRoute) {
        const patch: Record<string, string | null> = {
          view: viewId ?? null,
        };
        if (canonicalRoute === 'projects') {
          const nextMode = viewId === null ? 'table' : (matched?.viewMode ?? 'table');
          const nextQf = viewId === null ? 'all' : (matched?.quickFilter ?? 'all');
          patch.mode = nextMode === 'table' ? null : nextMode;
          patch.qf = nextQf === 'all' ? null : nextQf;
        }
        setRouteQueryParams(patch, { route: canonicalRoute });
      }
    },
    [applySavedViewDateRange, departmentOptions, effectivePermissions, route, savedViews, setRouteQueryParams],
  );

  const saveCustomView = useCallback(
    (view: Omit<SavedCustomView, 'id' | 'builtIn'>): SavedCustomView | null => {
      const canonicalRoute = normalizeCustomViewRoute(view.route);
      const trimmed = view.name.trim();
      const norm = trimmed.toLowerCase();
      if (!norm || norm === '默认视图' || norm === 'default') {
        return null;
      }
      const hitsBuiltIn = savedViews.some(
        (v) =>
          normalizeCustomViewRoute(v.route) === canonicalRoute &&
          Boolean(v.builtIn) &&
          (v.name.trim().toLowerCase() === norm ||
            v.nameEn?.trim().toLowerCase() === norm),
      );
      if (hitsBuiltIn) {
        return null;
      }
      const sanitizedView = sanitizeSavedViewDateFields(view);
      const existingCustom = savedViews.find(
        (v) =>
          normalizeCustomViewRoute(v.route) === canonicalRoute &&
          !v.builtIn &&
          v.name.trim().toLowerCase() === norm,
      );
      if (existingCustom) {
        const updated: SavedCustomView = {
          ...sanitizedView,
          route: canonicalRoute,
          name: trimmed,
          id: existingCustom.id,
          builtIn: false,
        };
        setSavedViews((prev) =>
          prev.map((v) => (v.id === existingCustom.id ? updated : v)),
        );
        setActiveSavedViewByRoute((prev) => ({
          ...prev,
          [canonicalRoute]: existingCustom.id,
        }));
        setSavedViewApplyFromUrl(false);
        setSavedViewApplySeq((seq) => seq + 1);
        return updated;
      }
      const created: SavedCustomView = {
        ...sanitizedView,
        route: canonicalRoute,
        name: trimmed,
        id: `view-${Date.now()}`,
        builtIn: false,
      };
      setSavedViews((prev) => [...prev, created]);
      setActiveSavedViewByRoute((prev) => ({ ...prev, [canonicalRoute]: created.id }));
      setSavedViewApplyFromUrl(false);
      setSavedViewApplySeq((seq) => seq + 1);
      return created;
    },
    [savedViews],
  );

  const deleteCustomView = useCallback(
    (id: string) => {
      const target = savedViews.find((v) => v.id === id);
      if (!target || target.builtIn) return;
      const canonicalRoute = normalizeCustomViewRoute(target.route);
      setSavedViews((prev) => prev.filter((v) => v.id !== id));
      if (activeSavedViewByRoute[canonicalRoute] === id) {
        setActiveSavedViewByRoute((prev) => ({ ...prev, [canonicalRoute]: null }));
        setSavedViewApplyFromUrl(false);
        setSavedViewApplySeq((seq) => seq + 1);
        if (canonicalRoute === 'projects') {
          setProjectsViewMode('table');
          setProjectsQuickFilter('all');
        }
        if (DATE_RANGE_CUSTOM_VIEW_ROUTES.has(canonicalRoute)) {
          resetDateRange();
        }
      }
    },
    [activeSavedViewByRoute, resetDateRange, savedViews],
  );

  const resetActiveView = useCallback(
    (targetRoute: CustomViewRouteId) => {
      const canonicalRoute = normalizeCustomViewRoute(targetRoute);
      const activeId = activeSavedViewByRoute[canonicalRoute] ?? null;
      const matched = activeId
        ? savedViews.find(
            (v) => v.id === activeId && normalizeCustomViewRoute(v.route) === canonicalRoute,
          )
        : undefined;
      if (matched?.departmentScope) {
        setDepartmentScopeState(
          clampDepartmentScope(
            matched.departmentScope,
            departmentOptions,
            effectivePermissions,
            canonicalRoute,
          ),
        );
      } else if (!matched && canonicalRoute !== 'projects') {
        setDepartmentScopeState(
          clampDepartmentScope('all', departmentOptions, effectivePermissions, canonicalRoute),
        );
      }
      if (canonicalRoute === 'projects') {
        if (!matched) {
          setProjectsViewMode('table');
          setProjectsQuickFilter('all');
        } else {
          setProjectsViewMode(matched.viewMode ?? 'table');
          setProjectsQuickFilter(matched.quickFilter ?? 'all');
        }
      }
      if (DATE_RANGE_CUSTOM_VIEW_ROUTES.has(canonicalRoute)) {
        applySavedViewDateRange(matched);
      }
      setSavedViewApplyFromUrl(false);
      setSavedViewApplySeq((seq) => seq + 1);
    },
    [
      activeSavedViewByRoute,
      applySavedViewDateRange,
      departmentOptions,
      effectivePermissions,
      savedViews,
    ],
  );

  const toggleFavoriteView = useCallback(
    (view: {
      id?: string;
      labelZh: string;
      labelEn: string;
      routeUrl?: string;
      route?: FavoriteViewRouteId;
      savedViewId?: string;
      viewMode?: FavoriteViewMode;
      quickFilter?: FavoriteQuickFilter;
    }) => {
      if (!view || typeof view !== 'object') return;
      let canonicalRouteUrl: string | null = null;
      let canonicalRoute: FavoriteViewRouteId | undefined = view.route
        ? normalizeFavoriteViewRoute(view.route)
        : undefined;

      if (view.routeUrl !== undefined) {
        canonicalRouteUrl = canonicalizeFavoriteRouteUrl(view.routeUrl);
        if (!canonicalRouteUrl) {
          return;
        }
        const qIdx = canonicalRouteUrl.indexOf('?');
        const urlPath = qIdx >= 0 ? canonicalRouteUrl.slice(0, qIdx) : canonicalRouteUrl;
        const urlSearch = qIdx >= 0 ? canonicalRouteUrl.slice(qIdx) : '';
        const parsedFromUrl = parseRoutePathname(urlPath, urlSearch);
        const routeFromUrl = normalizeFavoriteViewRoute(parsedFromUrl.route);
        if (!routeFromUrl) {
          return;
        }
        canonicalRoute = canonicalRoute ?? routeFromUrl;
      }

      if (view.route !== undefined && !canonicalRoute) {
        return;
      }
      const resolvedRoute: FavoriteViewRouteId = canonicalRoute ?? 'projects';
      const quickFilter = view.quickFilter ?? 'all';
      if (!canonicalRouteUrl) {
        const derived = deriveFavoriteRouteUrl({
          id: view.id ?? 'tmp',
          kind: 'view',
          labelZh: view.labelZh,
          labelEn: view.labelEn,
          route: resolvedRoute,
          savedViewId: view.savedViewId,
          viewMode: view.viewMode,
          quickFilter: view.viewMode ? quickFilter : view.quickFilter,
        });
        if (!derived) return;
        canonicalRouteUrl = derived;
      }
      const hasQuery = canonicalRouteUrl.includes('?');
      const isProjectsDefaultVariant =
        !hasQuery &&
        !view.savedViewId &&
        resolvedRoute === 'projects' &&
        (!view.viewMode || view.viewMode === 'table') &&
        quickFilter === 'all';
      const entryId =
        view.id ??
        (hasQuery && view.routeUrl !== undefined
          ? `view:url:${canonicalRouteUrl}`
          : canonicalRoute && view.savedViewId
            ? `view:${canonicalRoute}:${view.savedViewId}`
            : view.savedViewId
              ? `view:${view.savedViewId}`
              : isProjectsDefaultVariant
                ? 'view:route:projects'
                : view.viewMode
                  ? viewEntryId(view.viewMode, quickFilter)
                  : canonicalRoute
                    ? `view:route:${canonicalRoute}`
                    : `view:projects:${view.labelEn}`);
      const matchesTarget = (f: FavoriteEntry): boolean => {
        if (f.kind !== 'view') return false;
        if (f.id === entryId) return true;
        if (view.routeUrl !== undefined) {
          const favUrl = deriveFavoriteRouteUrl(f);
          return Boolean(favUrl && favUrl === canonicalRouteUrl);
        }
        if (view.savedViewId) {
          return f.savedViewId === view.savedViewId;
        }
        if (f.savedViewId) return false;
        const favRoute = f.route
          ? normalizeFavoriteViewRoute(f.route)
          : 'projects';
        if (isProjectsDefaultVariant) {
          return (
            f.id === 'view:route:projects' ||
            (favRoute === 'projects' &&
              !f.routeUrl?.includes('?') &&
              (!f.viewMode || f.viewMode === 'table') &&
              (f.quickFilter ?? 'all') === 'all')
          );
        }
        if (view.viewMode) {
          return (
            favRoute === resolvedRoute &&
            f.viewMode === view.viewMode &&
            (f.quickFilter ?? 'all') === quickFilter
          );
        }
        if (canonicalRoute) {
          return (
            f.id === `view:route:${canonicalRoute}` ||
            (favRoute === canonicalRoute && !f.routeUrl?.includes('?'))
          );
        }
        return false;
      };
      const prev = favoritesRef.current;
      const removed: Array<{ entry: FavoriteEntry; index: number }> = [];
      prev.forEach((f, idx) => {
        if (matchesTarget(f)) removed.push({ entry: f, index: idx });
      });
      if (removed.length > 0) {
        const next = prev.filter((f) => !matchesTarget(f));
        favoritesRef.current = next;
        setFavorites(next);
        persistRemovedFavorites(removed);
        return;
      }
      const created: FavoriteEntry = {
        id: entryId,
        kind: 'view',
        labelZh: view.labelZh,
        labelEn: view.labelEn,
        routeUrl: canonicalRouteUrl,
        route: canonicalRoute,
        savedViewId: view.savedViewId,
        viewMode: view.viewMode,
        quickFilter: view.viewMode ? quickFilter : view.quickFilter,
      };
      const next = [...prev, created];
      favoritesRef.current = next;
      setFavorites(next);
      persistAddedFavorite(created);
    },
    [persistAddedFavorite, persistRemovedFavorites],
  );

  const removeFavorite = useCallback(
    (id: string) => {
      const prev = favoritesRef.current;
      const removed: Array<{ entry: FavoriteEntry; index: number }> = [];
      prev.forEach((f, idx) => {
        if (f.id === id) removed.push({ entry: f, index: idx });
      });
      if (removed.length === 0) return;
      const next = prev.filter((f) => f.id !== id);
      favoritesRef.current = next;
      setFavorites(next);
      persistRemovedFavorites(removed);
    },
    [persistRemovedFavorites],
  );

  const reorderFavorites = useCallback(
    (orderedIds: readonly string[]) => {
      if (orderedIds.length === 0) return;
      const prev = favoritesRef.current;
      const next = reorderFavoriteEntries(prev, orderedIds);
      const changed =
        next.length === prev.length &&
        next.some((entry, idx) => entry.id !== prev[idx]?.id);
      if (!changed) return;

      favoritesRef.current = next;
      setFavorites(next);

      if (!shouldPersistFavoriteToDb() || !storageUserId || !favoritesFetchImpl) return;
      if (favoritesReorderRollbackBaseRef.current === null) {
        favoritesReorderRollbackBaseRef.current = prev;
      }
      const syncEpoch = favoritesSyncEpochRef.current;
      const mutSeq = ++favoritesMutationSeqRef.current;
      const seq = ++favoritesReorderSeqRef.current;

      enqueueFavoriteDbWrite(async () => {
        if (
          syncEpoch !== favoritesSyncEpochRef.current ||
          remoteFavoritesModeRef.current === 'local'
        ) {
          return;
        }
        const remoteOrderedIds = next.map(
          (entry) =>
            favoritesRemoteRecordIdRef.current.get(entry.id) ??
            buildFavoriteSavedViewId(storageUserId, entry.id, activeDomainId),
        );
        const res = await reorderSavedViews(FAVORITES_SAVED_VIEW_SCOPE, remoteOrderedIds, {
          apiBaseUrl: favoritesApiBaseUrl,
          fetchImpl: favoritesFetchImpl,
        });
        if (syncEpoch !== favoritesSyncEpochRef.current) {
          return;
        }
        const serverEntries: FavoriteEntry[] = [];
        if (res.ok) {
          for (const record of res.data) {
            const parsed = savedViewRecordToFavoriteEntry(record, normalizeFavoriteEntry);
            if (parsed) {
              favoritesRemoteRecordIdRef.current.set(parsed.id, record.id);
              serverEntries.push(parsed);
            }
          }
        }
        if (seq !== favoritesReorderSeqRef.current) {
          if (res.ok) {
            favoritesReorderRollbackBaseRef.current =
              serverEntries.length > 0 ? serverEntries : next;
          }
          return;
        }
        const baseline = favoritesReorderRollbackBaseRef.current;
        favoritesReorderRollbackBaseRef.current = null;
        if (!res.ok) {
          if (baseline) {
            const baselineIds = baseline.map((entry) => entry.id);
            setFavorites((current) => {
              const rolledBack = reorderFavoriteEntries(current, baselineIds);
              favoritesRef.current = rolledBack;
              return rolledBack;
            });
          }
          return;
        }
        if (serverEntries.length > 0 && mutSeq === favoritesMutationSeqRef.current) {
          const serverFavIds = serverEntries.map((entry) => entry.id);
          setFavorites((current) => {
            const reconciled = reorderFavoriteEntries(current, serverFavIds);
            favoritesRef.current = reconciled;
            return reconciled;
          });
        }
      });
    },
    [
      activeDomainId,
      enqueueFavoriteDbWrite,
      favoritesApiBaseUrl,
      favoritesFetchImpl,
      shouldPersistFavoriteToDb,
      storageUserId,
    ],
  );

  const resetFavorites = useCallback(() => {
    const prev = favoritesRef.current;
    const removed = prev.map((entry, index) => ({ entry, index }));
    const defaults = buildDefaultFavorites();
    favoritesRef.current = defaults;
    setFavorites(defaults);
    if (shouldPersistFavoriteToDb() && favoritesInitialSyncInFlightRef.current) {
      favoritesPendingResetSeqRef.current = ++favoritesMutationSeqRef.current;
    } else if (removed.length === 0) {
      favoritesMutationSeqRef.current += 1;
    }
    if (removed.length > 0) {
      persistRemovedFavorites(removed);
    }
  }, [persistRemovedFavorites, shouldPersistFavoriteToDb]);

  const isProjectFavorited = useCallback(
    (contractNo: string) =>
      favorites.some(
        (f) => f.kind === 'project' && f.contractNo === contractNo.trim(),
      ),
    [favorites],
  );

  const isPersonFavorited = useCallback(
    (personKey: string) =>
      favorites.some(
        (f) => f.kind === 'person' && f.personKey === personKey.trim(),
      ),
    [favorites],
  );

  const isDepartmentFavorited = useCallback(
    (deptKey: string) => {
      const normalized = deptKey.trim();
      if (!normalized) return false;
      return favorites.some(
        (f) =>
          f.kind === 'department' &&
          (f.departmentKey ?? f.targetId)?.trim() === normalized,
      );
    },
    [favorites],
  );

  const isClientFavorited = useCallback(
    (clientKey: string) => {
      const normalized = clientKey.trim();
      if (!normalized) return false;
      return favorites.some(
        (f) =>
          f.kind === 'client' &&
          (f.clientKey ?? f.targetId)?.trim() === normalized,
      );
    },
    [favorites],
  );

  const isRouteUrlFavorited = useCallback(
    (routeUrl?: string) => {
      const canonical = canonicalizeFavoriteRouteUrl(routeUrl ?? currentRouteUrl);
      if (!canonical) return false;
      return favorites.some((f) => deriveFavoriteRouteUrl(f) === canonical);
    },
    [currentRouteUrl, favorites],
  );

  const isViewFavorited = useCallback(
    (
      viewModeOrId: FavoriteViewMode | FavoriteViewRouteId | string,
      quickFilterOrSavedViewId?: FavoriteQuickFilter | string,
    ) => {
      if (
        viewModeOrId === 'table' ||
        viewModeOrId === 'kanban' ||
        viewModeOrId === 'timeline' ||
        viewModeOrId === 'calendar' ||
        viewModeOrId === 'list'
      ) {
        const quickFilter =
          (quickFilterOrSavedViewId as FavoriteQuickFilter | undefined) ?? 'all';
        const isProjectsDefault =
          viewModeOrId === 'table' && quickFilter === 'all';
        return favorites.some((f) => {
          if (f.kind !== 'view' || f.savedViewId) return false;
          const favRoute = f.route
            ? normalizeFavoriteViewRoute(f.route)
            : 'projects';
          if (favRoute !== 'projects') return false;
          if (isProjectsDefault && f.id === 'view:route:projects') return true;
          return (
            f.viewMode === viewModeOrId &&
            (f.quickFilter ?? 'all') === quickFilter
          );
        });
      }
      const canonicalRoute = normalizeFavoriteViewRoute(viewModeOrId);
      if (canonicalRoute) {
        if (
          typeof quickFilterOrSavedViewId === 'string' &&
          quickFilterOrSavedViewId !== '' &&
          quickFilterOrSavedViewId !== 'all' &&
          quickFilterOrSavedViewId !== 'active' &&
          quickFilterOrSavedViewId !== 'risk'
        ) {
          return favorites.some(
            (f) =>
              f.kind === 'view' &&
              (f.route ? normalizeFavoriteViewRoute(f.route) : undefined) ===
                canonicalRoute &&
              f.savedViewId === quickFilterOrSavedViewId,
          );
        }
        return favorites.some((f) => {
          if (f.kind !== 'view' || f.savedViewId) return false;
          if (f.id === `view:route:${canonicalRoute}`) return true;
          const favRoute = f.route
            ? normalizeFavoriteViewRoute(f.route)
            : 'projects';
          if (favRoute !== canonicalRoute) return false;
          if (canonicalRoute === 'projects') {
            return (
              (!f.viewMode || f.viewMode === 'table') &&
              (f.quickFilter ?? 'all') === 'all'
            );
          }
          return true;
        });
      }
      return favorites.some(
        (f) =>
          f.kind === 'view' &&
          (f.id === viewModeOrId || f.savedViewId === viewModeOrId),
      );
    },
    [favorites],
  );

  const openFavorite = useCallback(
    (entry: FavoriteEntry) => {
      const visible = computeVisibleEntityLists({
        dataset: scopedDataset,
        allClientKeys: entry.kind === 'client' ? getAllClientKeys(scopedDataset) : [],
        allPersonKeys: entry.kind === 'person' ? getAllPersonKeys(scopedDataset) : [],
        allDepartmentKeys:
          entry.kind === 'department' ? getAllDepartmentDetailKeys(scopedDataset) : [],
        effectivePermissions,
      });
      if (
        filterVisibleFavorites({
          favorites: [entry],
          effectivePermissions,
          visibleProjectContracts: visible.visibleProjectContracts,
          visiblePersonKeys: visible.visiblePersonKeySet,
          visibleDepartmentKeys: visible.visibleDepartmentKeySet,
          visibleClientKeys:
            entry.kind === 'client' ? new Set(visible.visibleClientKeys) : undefined,
        }).length === 0
      ) {
        return;
      }
      const rawTargetUrl = deriveFavoriteRouteUrl(entry);
      if (!rawTargetUrl) {
        return;
      }
      const sanitized = sanitizeAndPruneRouteUrl(rawTargetUrl, pruningCtxRef.current);
      if (sanitized.redirected) {
        return;
      }

      if (
        entry.kind === 'project' ||
        entry.kind === 'person' ||
        entry.kind === 'department' ||
        entry.kind === 'client'
      ) {
        commitPath(sanitized.url, false);
        return;
      }

      if (entry.kind === 'view') {
        const targetRoute = normalizeFavoriteViewRoute(sanitized.route);
        if (!targetRoute) return;
        const supportsCustomViews = VALID_CUSTOM_VIEW_ROUTES.includes(targetRoute);
        const targetParams = new URLSearchParams(sanitized.search);
        const resolvedSavedViewId = targetParams.get('view')?.trim() || entry.savedViewId || null;

        if (supportsCustomViews) {
          const customRouteId = targetRoute as CustomViewRouteId;
          const matchedSavedView = resolvedSavedViewId
            ? savedViews.find(
                (v) =>
                  v.id === resolvedSavedViewId &&
                  normalizeCustomViewRoute(v.route) === customRouteId,
              )
            : undefined;
          setActiveSavedViewByRoute((prev) => ({
            ...prev,
            [customRouteId]: matchedSavedView ? matchedSavedView.id : null,
          }));
          setSavedViewApplyFromUrl(true);
          setSavedViewApplySeq((seq) => seq + 1);
          if (customRouteId === 'projects') {
            const urlMode = targetParams.get('mode')?.trim() as FavoriteViewMode | undefined;
            const urlQf = targetParams.get('qf')?.trim() as FavoriteQuickFilter | undefined;
            setProjectsViewModeState(
              urlMode ?? matchedSavedView?.viewMode ?? entry.viewMode ?? 'table',
            );
            setProjectsQuickFilterState(
              urlQf ?? matchedSavedView?.quickFilter ?? entry.quickFilter ?? 'all',
            );
          }
        }

        if (routeSupportsVariant(targetRoute, 'bu')) {
          const urlBu = targetParams.get('bu')?.trim();
          const clampedBu = clampDepartmentScope(
            (urlBu || 'all') as DepartmentKey | 'all',
            departmentOptions,
            effectivePermissions,
            targetRoute,
          );
          sourceVariantsRef.current = {
            ...sourceVariantsRef.current,
            departmentScope: clampedBu,
          };
          setDepartmentScopeState(clampedBu);
        }
        if (routeSupportsVariant(targetRoute, 'dateRange')) {
          const parsedDate = parseRouteDateRangeParams(targetParams);
          if (parsedDate) {
            sourceVariantsRef.current = {
              ...sourceVariantsRef.current,
              isDateRangeCustomized: true,
              dateRangePreset: parsedDate.preset,
              dateRange:
                parsedDate.preset === 'custom' && parsedDate.range
                  ? parsedDate.range
                  : sourceVariantsRef.current.dateRange,
            };
            setIsDateRangeCustomized(true);
            setDateRangePresetState(parsedDate.preset);
            if (parsedDate.preset === 'custom' && parsedDate.range) {
              setDateRangeState(parsedDate.range);
            }
          } else {
            sourceVariantsRef.current = {
              ...sourceVariantsRef.current,
              isDateRangeCustomized: false,
              dateRangePreset: 'ytd',
            };
            setIsDateRangeCustomized(false);
            setDateRangePresetState('ytd');
            setTimeRange('ytd');
          }
        }
        if (routeSupportsVariant(targetRoute, 'periodExpense')) {
          const nextPeriod =
            targetParams.get('period') === '1' &&
            isPeriodExpenseAllowedByPermissions(
              effectivePermissions,
              analytics.allowPeriodExpenseDetail,
            );
          sourceVariantsRef.current = {
            ...sourceVariantsRef.current,
            includePeriodExpense: nextPeriod,
          };
          setIncludePeriodExpenseState(nextPeriod);
        }

        explicitUrlNavSeqRef.current += 1;
        commitPath(sanitized.url, false);
      }
    },
    [
      analytics.allowPeriodExpenseDetail,
      commitPath,
      departmentOptions,
      effectivePermissions,
      savedViews,
      scopedDataset,
    ],
  );

  const askAi = useCallback((prompt: string) => {
    if (!AI_FEATURES_ENABLED) return;
    const trimmed = prompt.trim();
    setAiOpenState(true);
    if (trimmed) {
      setPendingAiPrompt({ id: Date.now(), text: trimmed });
    }
  }, []);

  const clearPendingAiPrompt = useCallback(() => {
    setPendingAiPrompt(null);
  }, []);

  const upsertChartAiChat = useCallback(
    (session: { id: string; title: string; messages: AiChartChatMessage[] }) => {
      if (!AI_FEATURES_ENABLED) return;
      const entry: AiChartChatSession = {
        id: session.id,
        title: session.title,
        messages: [...session.messages],
        updatedAt: Date.now(),
      };
      setAiChartSessions((prev) => [
        entry,
        ...prev.filter((existing) => existing.id !== session.id),
      ]);
      setActiveAiChartSessionId(session.id);
      setAiChartSyncSeq((seq) => seq + 1);
    },
    [],
  );

  const clearActiveChartAiChat = useCallback(() => {
    setActiveAiChartSessionId(null);
  }, []);

  const openDrilldown = useCallback(
    (query: DrilldownQuery) => {
      const hasExplicitPeriod = Boolean(
        query.filters?.date ||
          query.filters?.startDate ||
          query.filters?.endDate ||
          query.filters?.month,
      );
      const fallbackDate = hasExplicitPeriod
        ? undefined
        : analytics.dataset.meta.latestBusinessDay || undefined;
      setActiveDrilldown({
        ...query,
        filters: {
          ...query.filters,
          ...(fallbackDate ? { date: fallbackDate } : null),
        },
      });
    },
    [analytics.dataset.meta.latestBusinessDay],
  );

  const tryDrilldown = openDrilldown;

  const closeDrilldown = useCallback(() => {
    setActiveDrilldown(null);
  }, []);

  // Automatically dismiss any open drilldown modal when navigating across routes or hitting Browser Back (CBI-96 + CBI-98).
  const prevDrilldownPathRef = useRef<string>(pathname);
  useEffect(() => {
    if (prevDrilldownPathRef.current !== pathname) {
      prevDrilldownPathRef.current = pathname;
      setActiveDrilldown(null);
    }
  }, [pathname]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = () => {
      setActiveDrilldown(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const getDepartmentLabel = useCallback(
    (key: DepartmentKey | 'all') => {
      if (key === 'all') return t.app.allDepartments;
      if (key === 'rd_period_pool') {
        return locale === 'zh' ? '产研期间费用归集' : 'R&D Period Expense Pool';
      }
      const fromLive = analytics.dataset.departments.find((d) => d.departmentKey === key);
      if (fromLive) {
        return locale === 'en' ? fromLive.nameEn : fromLive.nameZh;
      }
      const fromTax = analytics.taxonomy?.departments.find((d) => d.key === key);
      if (fromTax) {
        return locale === 'en' ? fromTax.labelEn : fromTax.labelZh;
      }
      return key;
    },
    [analytics.dataset.departments, analytics.taxonomy, locale, t.app.allDepartments],
  );

  const projectPhaseOptions = useMemo<readonly ProjectPhaseOption[]>(() => {
    const canonicalByKey = new Map(ACTIVE_BITABLE_PROJECT_STATUSES.map((s) => [s.key, s]));
    const taxPhases = analytics.taxonomy?.enums?.projectPhases;
    if (taxPhases && taxPhases.length > 0) {
      const seen = new Map<string, ProjectPhaseOption>();
      for (const p of taxPhases) {
        const resolved = getProjectStatusMeta(p.key || p.labelZh);
        const canonical = canonicalByKey.get(resolved.bucketKey);
        if (!canonical || seen.has(canonical.key)) continue;
        seen.set(canonical.key, {
          key: canonical.key,
          code: canonical.code,
          labelZh: canonical.labelZh,
          labelEn: canonical.labelEn,
          bucketKey: canonical.bucketKey,
        });
      }
      for (const canonical of ACTIVE_BITABLE_PROJECT_STATUSES) {
        if (!seen.has(canonical.key)) {
          seen.set(canonical.key, {
            key: canonical.key,
            code: canonical.code,
            labelZh: canonical.labelZh,
            labelEn: canonical.labelEn,
            bucketKey: canonical.bucketKey,
          });
        }
      }
      return ACTIVE_BITABLE_PROJECT_STATUSES.map((s) => seen.get(s.key)!);
    }
    return ACTIVE_BITABLE_PROJECT_STATUSES.map((canonical) => ({
      key: canonical.key,
      code: canonical.code,
      labelZh: canonical.labelZh,
      labelEn: canonical.labelEn,
      bucketKey: canonical.bucketKey,
    }));
  }, [analytics.taxonomy]);

  const value = useMemo<WorkbenchContextValue>(
    () => ({
      route,
      locationSearch,
      currentRouteUrl,
      historyState,
      historyPopSeq,
      setRouteQueryParams,
      registerHistorySnapshotCollector,
      navigate,
      navigateToUrl,
      permissionsTab,
      setPermissionsTab,
      openPermissionsTab,
      selectedProjectContract,
      projectDetailTab,
      setProjectDetailTab,
      openProjectDetail,
      closeProjectDetail,
      selectedPersonKey,
      personDetailReturnRoute,
      openPersonDetail,
      closePersonDetail,
      selectedDepartmentKey,
      departmentDetailReturnRoute,
      openDepartmentDetail,
      closeDepartmentDetail,
      selectedClientKey,
      clientDetailReturnRoute,
      openClientDetail,
      closeClientDetail,
      currentUser,
      role,
      setRole,
      departmentScope,
      setDepartmentScope,
      timeRange,
      setTimeRange,
      datasetDateBounds,
      dateRange,
      dateRangePreset,
      isDateRangeCustomized,
      setDateRange,
      setDateRangePreset,
      resetDateRange,
      resolvePageDateRange,
      includePeriodExpense,
      setIncludePeriodExpense,
      appearance: appearancePrefs.appearance,
      setAppearance,
      resolvedScheme,
      lightTheme: appearancePrefs.lightTheme,
      setLightTheme,
      darkTheme: appearancePrefs.darkTheme,
      setDarkTheme,
      activePalette,
      themeFamily,
      setThemeFamily,
      contrast: appearancePrefs.contrast,
      setContrast,
      reduceMotion: appearancePrefs.reduceMotion,
      setReduceMotion,
      theme: resolvedScheme,
      setTheme,
      toggleTheme,
      accent,
      setAccent,
      settingsOpen,
      settingsSection,
      setSettingsSection,
      openSettings,
      closeSettings,
      timezonePreference,
      resolvedTimezone,
      browserTimezone,
      setTimezonePreference,
      favorites,
      toggleFavoriteProject,
      toggleFavoritePerson,
      toggleFavoriteDepartment,
      toggleFavoriteClient,
      toggleFavoriteView,
      removeFavorite,
      reorderFavorites,
      resetFavorites,
      isProjectFavorited,
      isPersonFavorited,
      isDepartmentFavorited,
      isClientFavorited,
      isRouteUrlFavorited,
      isViewFavorited,
      projectsViewMode,
      setProjectsViewMode,
      projectsQuickFilter,
      setProjectsQuickFilter,
      openFavorite,
      savedViews,
      savedViewApplySeq,
      savedViewApplyFromUrl,
      visibleEntityFilterSets,
      activeSavedViewId,
      selectSavedView,
      saveCustomView,
      deleteCustomView,
      resetActiveView,
      isAuthenticated,
      isGuest,
      guestEnabled,
      authPhase,
      authProviders: runtime.providers,
      loadingAuthProviders: runtime.loadingProviders,
      authProvidersError: runtime.providersError,
      authNotice: runtime.notice,
      signingOut: runtime.signingOut,
      postLoginPath,
      retryAuthProviders,
      loginWithProvider,
      loginAsGuest,
      authUser: runtime.user,
      authSession: runtime.session,
      apiBaseUrl: runtime.apiBaseUrl,
      fetchProtected: runtime.fetchProtected,
      fetchImpl: runtime.fetchImpl,
      loginWithFeishu,
      logout,
      rememberedAccount,
      clearRememberedAccount,
      aiOpen,
      setAiOpen,
      aiStatus,
      setAiStatus,
      askAi,
      openAiWithPrompt: askAi,
      pendingAiPrompt,
      clearPendingAiPrompt,
      aiChartSessions,
      activeAiChartSessionId,
      aiChartSyncSeq,
      upsertChartAiChat,
      clearActiveChartAiChat,
      activeDrilldown,
      openDrilldown,
      tryDrilldown,
      closeDrilldown,
      dataset: scopedDataset,
      taxonomy: analytics.taxonomy,
      datasetReady: analytics.datasetReady,
      dataLoading: analytics.dataLoading,
      dataError: analytics.dataError,
      departmentOptions,
      projectPhaseOptions,
      getDepartmentLabel,
      authz: analytics.authz,
      authzReady: analytics.authzReady,
      effectivePermissions,
      effectivePermissionsReady,
      refreshEffectivePermissions,
      detailScope: analytics.detailScope,
      canDrilldown: analytics.canDrilldown,
      allowedDetailDepts: analytics.allowedDetailDepts,
      allowedDetailDeptKeys: analytics.allowedDetailDeptKeys,
      allowPeriodExpenseDetail: analytics.allowPeriodExpenseDetail,
      directoryUsers,
      resolveDirectoryUser,
      hydrateDirectoryUsersFromOrgSnapshot,
    }),
    [
      route,
      locationSearch,
      currentRouteUrl,
      historyState,
      historyPopSeq,
      setRouteQueryParams,
      registerHistorySnapshotCollector,
      navigate,
      navigateToUrl,
      permissionsTab,
      setPermissionsTab,
      openPermissionsTab,
      selectedProjectContract,
      projectDetailTab,
      setProjectDetailTab,
      openProjectDetail,
      closeProjectDetail,
      selectedPersonKey,
      personDetailReturnRoute,
      openPersonDetail,
      closePersonDetail,
      selectedDepartmentKey,
      departmentDetailReturnRoute,
      openDepartmentDetail,
      closeDepartmentDetail,
      selectedClientKey,
      clientDetailReturnRoute,
      openClientDetail,
      closeClientDetail,
      currentUser,
      role,
      setRole,
      departmentScope,
      setDepartmentScope,
      timeRange,
      setTimeRange,
      datasetDateBounds,
      dateRange,
      dateRangePreset,
      isDateRangeCustomized,
      setDateRange,
      setDateRangePreset,
      resetDateRange,
      resolvePageDateRange,
      includePeriodExpense,
      setIncludePeriodExpense,
      appearancePrefs.appearance,
      appearancePrefs.lightTheme,
      appearancePrefs.darkTheme,
      appearancePrefs.contrast,
      appearancePrefs.reduceMotion,
      setAppearance,
      resolvedScheme,
      setLightTheme,
      setDarkTheme,
      activePalette,
      themeFamily,
      setThemeFamily,
      setContrast,
      setReduceMotion,
      setTheme,
      toggleTheme,
      accent,
      setAccent,
      settingsOpen,
      settingsSection,
      openSettings,
      closeSettings,
      timezonePreference,
      resolvedTimezone,
      browserTimezone,
      setTimezonePreference,
      favorites,
      toggleFavoriteProject,
      toggleFavoritePerson,
      toggleFavoriteDepartment,
      toggleFavoriteClient,
      toggleFavoriteView,
      removeFavorite,
      reorderFavorites,
      resetFavorites,
      isProjectFavorited,
      isPersonFavorited,
      isDepartmentFavorited,
      isClientFavorited,
      isRouteUrlFavorited,
      isViewFavorited,
      projectsViewMode,
      setProjectsViewMode,
      projectsQuickFilter,
      setProjectsQuickFilter,
      openFavorite,
      savedViews,
      savedViewApplySeq,
      savedViewApplyFromUrl,
      visibleEntityFilterSets,
      activeSavedViewId,
      selectSavedView,
      saveCustomView,
      deleteCustomView,
      resetActiveView,
      isAuthenticated,
      isGuest,
      guestEnabled,
      authPhase,
      runtime.providers,
      runtime.loadingProviders,
      runtime.providersError,
      runtime.notice,
      runtime.signingOut,
      postLoginPath,
      retryAuthProviders,
      loginWithProvider,
      loginAsGuest,
      runtime.user,
      runtime.session,
      runtime.apiBaseUrl,
      runtime.fetchProtected,
      runtime.fetchImpl,
      loginWithFeishu,
      logout,
      rememberedAccount,
      clearRememberedAccount,
      aiOpen,
      setAiOpen,
      aiStatus,
      setAiStatus,
      askAi,
      pendingAiPrompt,
      clearPendingAiPrompt,
      aiChartSessions,
      activeAiChartSessionId,
      aiChartSyncSeq,
      upsertChartAiChat,
      clearActiveChartAiChat,
      activeDrilldown,
      openDrilldown,
      tryDrilldown,
      closeDrilldown,
      scopedDataset,
      analytics.taxonomy,
      analytics.datasetReady,
      analytics.dataLoading,
      analytics.dataError,
      departmentOptions,
      projectPhaseOptions,
      getDepartmentLabel,
      analytics.authz,
      analytics.authzReady,
      effectivePermissions,
      effectivePermissionsReady,
      refreshEffectivePermissions,
      analytics.detailScope,
      analytics.canDrilldown,
      analytics.allowedDetailDepts,
      analytics.allowedDetailDeptKeys,
      analytics.allowPeriodExpenseDetail,
      directoryUsers,
      resolveDirectoryUser,
      hydrateDirectoryUsersFromOrgSnapshot,
    ],
  );

  const entityRelationIndex = useMemo(
    () => buildNovaPulseEntityRelationIndex(analytics.dataset, effectivePermissions),
    [analytics.dataset, effectivePermissions],
  );

  const entityRelationNavRef = useRef({
    openProjectDetail,
    openClientDetail,
    openDepartmentDetail,
    openPersonDetail,
  });
  entityRelationNavRef.current = {
    openProjectDetail,
    openClientDetail,
    openDepartmentDetail,
    openPersonDetail,
  };

  const entityRelationResolver = useMemo(
    () =>
      createNovaPulseEntityRelationResolver({
        dataset: analytics.dataset,
        effectivePermissions,
        index: entityRelationIndex,
        privacyMask,
        maskTooltip,
        openProjectDetail: (cn) => entityRelationNavRef.current.openProjectDetail(cn),
        openClientDetail: (ck, from) =>
          entityRelationNavRef.current.openClientDetail(ck, from),
        openDepartmentDetail: (dk, from) =>
          entityRelationNavRef.current.openDepartmentDetail(dk, from),
        openPersonDetail: (pk, from) =>
          entityRelationNavRef.current.openPersonDetail(pk, from),
      }),
    [
      analytics.dataset,
      effectivePermissions,
      entityRelationIndex,
      maskTooltip,
      privacyMask,
    ],
  );

  return (
    <WorkbenchContext.Provider value={value}>
      <TimezoneProvider
        preference={timezonePreference}
        browserTimeZone={browserTimezone}
        onPreferenceChange={setTimezonePreference}
      >
        <EntityRelationProvider resolver={entityRelationResolver}>
          {children}
        </EntityRelationProvider>
      </TimezoneProvider>
    </WorkbenchContext.Provider>
  );
}

export function useOptionalWorkbench(): WorkbenchContextValue | null {
  return useContext(WorkbenchContext);
}

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used within a WorkbenchProvider');
  }
  return ctx;
}
