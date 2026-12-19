import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCheck,
  ClipboardCheck,
  Flag,
  ListFilter,
  User,
} from 'lucide-react';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isBudgetReviewAllowedByDataSource,
  isCalendarEventAllowedByDataSource,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
} from '../lib/permissions-scope.ts';
import {
  filterRecords,
  getAllPersonKeys,
  getAllowedDepartments,
  getCalendarEvents,
  makeL2DepartmentKey,
} from '../data/selectors.ts';
import { NOVAPULSE_PERIOD_EXPENSE_POOL } from '../../contracts/domain-taxonomy.ts';
import type {
  CalendarNodeEvent,
  DepartmentKey,
} from '../data/types.ts';
import { weekday } from '@local-bi/ui-kit/arc/blocks/month-calendar/month-calendar-utils.ts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge, type BadgeColor, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  EntityRelationValue,
  useResolvedEntityRelation,
} from '@local-bi/ui-kit/arc/entity-relation';
import {
  MasterDetailItem,
  MasterDetailLayout,
} from '@local-bi/ui-kit/arc/master-detail-layout';
import {
  ContractField,
  Money,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import {
  ACTIVITY_DESCRIPTOR_REGISTRY,
  formatMilestoneStatusTransition,
  getActivityDescriptor,
  isDateWithinCap,
  resolveActivityDateCap,
  resolveMilestoneStatusTransition,
  type ActivityDotTone,
  type ActivityFilterCategory,
  type ActivityInboxItem,
  type ActivityItemKind,
  type ActivityRowBadge,
  type ActivityStatusTransition,
  type ActivitySummarySegment,
} from './activities-descriptors.ts';
import {
  DEFAULT_INITIAL_UNREAD_COUNT,
  MAX_DAILY_ACTIVITY_ITEMS,
  curateActivitiesPerDay,
  isActivityItemUnread,
  readStoredActivityReadIds,
  resolveActivitiesReadStorageKey,
  resolveDefaultUnreadIdSet,
  writeStoredActivityReadIds,
} from './activities-unread.ts';
import styles from './ActivitiesPage.module.css';

export const INITIAL_VISIBLE_COUNT = 30;
export const PAGE_BATCH_SIZE = 30;

interface ParsedPersonTokens {
  full: string;
  fullLower: string;
  primary: string;
  secondary: string;
}

const WEEKDAYS_ZH_FULL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAYS_EN_FULL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMmDd(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  return `${isoDate.slice(5, 7)}/${isoDate.slice(8, 10)}`;
}

function formatInboxDateHeading(isoDate: string, isZh: boolean): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const m = Number(isoDate.slice(5, 7));
  const d = Number(isoDate.slice(8, 10));
  const wd = weekday(isoDate);
  if (isZh) {
    const wdLabel = WEEKDAYS_ZH_FULL[wd] ?? '';
    return wdLabel ? `${m}月${d}日 · ${wdLabel}` : `${m}月${d}日`;
  }
  const monthLabel = EN_MONTHS_SHORT[m - 1] ?? String(m);
  const wdLabel = WEEKDAYS_EN_FULL[wd] ?? '';
  return wdLabel ? `${monthLabel} ${d} · ${wdLabel}` : `${monthLabel} ${d}`;
}

function makeDedupeKey(
  date: string,
  contractNo: string | null | undefined,
  amountCny: number | null | undefined,
): string {
  return `${date}|${contractNo ?? ''}|${Math.round((amountCny ?? 0) * 100)}`;
}

function parsePersonTokensLocal(raw: string): ParsedPersonTokens {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.+?)\s*[（(]([^）)]+)[）)]$/);
  if (!match) {
    const lower = trimmed.toLowerCase();
    return { full: trimmed, fullLower: lower, primary: lower, secondary: lower };
  }
  return {
    full: trimmed,
    fullLower: trimmed.toLowerCase(),
    primary: match[1]!.trim().toLowerCase(),
    secondary: match[2]!.trim().toLowerCase(),
  };
}

function personTokensMatchLocal(a: ParsedPersonTokens, b: ParsedPersonTokens): boolean {
  if (!a.fullLower || !b.fullLower) return false;
  if (a.fullLower === b.fullLower) return true;
  if (a.primary && b.primary && a.primary === b.primary) return true;
  if (a.secondary && b.secondary && a.secondary === b.secondary) return true;
  if (a.fullLower === b.primary || a.fullLower === b.secondary) return true;
  if (b.fullLower === a.primary || b.fullLower === a.secondary) return true;
  return false;
}

function sanitizeCalendarEventObjectName(
  ev: CalendarNodeEvent,
  rawTitle: string,
  fallbackTypeLabel: string,
  resolvedName?: string,
): string {
  const contractNorm = ev.contractNo?.trim() || '';
  const cleanCandidate = (val?: string | null): string => {
    const trimmed = val?.trim() ?? '';
    if (!trimmed) return '';
    if (contractNorm && trimmed === contractNorm) return '';
    return trimmed.replace(/\s*·\s*/g, ' ').trim();
  };

  const direct = cleanCandidate(resolvedName);
  if (direct) return direct;

  let text = rawTitle.trim();
  if (ev.type === 'budget_review') {
    text = text.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim();
  } else if (ev.type === 'spend_major' && text.includes('·')) {
    const parts = text
      .split('·')
      .map((s) => s.trim())
      .filter(Boolean);
    text = parts[parts.length - 1] ?? parts[0] ?? text;
  } else if (ev.type === 'project_milestone' && text.includes('·')) {
    const parts = text
      .split('·')
      .map((s) => s.trim())
      .filter(Boolean);
    text = parts[0] ?? text;
  }

  return cleanCandidate(text) || fallbackTypeLabel;
}

function ActivityKindIcon({ kind }: { kind: ActivityItemKind }) {
  switch (kind) {
    case 'receipt':
      return <ArrowDownLeft size={13} strokeWidth={1.85} aria-hidden="true" />;
    case 'spend':
      return <ArrowUpRight size={13} strokeWidth={1.85} aria-hidden="true" />;
    case 'budget':
      return <ClipboardCheck size={13} strokeWidth={1.85} aria-hidden="true" />;
    case 'risk':
      return <AlertTriangle size={13} strokeWidth={1.85} aria-hidden="true" />;
    case 'milestone':
    default:
      return <Flag size={13} strokeWidth={1.85} aria-hidden="true" />;
  }
}

function getKindBadgeProps(tone: ActivityDotTone): {
  color?: BadgeColor;
  tone?: BadgeTone;
} {
  if (tone === 'green') return { tone: 'success' };
  if (tone === 'sky') return { color: 'sky' };
  if (tone === 'teal') return { color: 'teal' };
  if (tone === 'amber') return { tone: 'warning' };
  return { color: 'rose' };
}

export function ActivitiesPage() {
  const wb = useWorkbench();
  const {
    role,
    dataset,
    departmentOptions,
    departmentScope,
    getDepartmentLabel,
    openDrilldown,
    resolveDirectoryUser,
    effectivePermissions,
    authUser,
    isAuthenticated,
    isGuest,
    locationSearch,
    historyState,
    historyPopSeq,
    setRouteQueryParams,
    registerHistorySnapshotCollector,
  } = wb;
  const analytics = useNovaPulseAnalytics();
  const effectiveAuthzReady = analytics.authzReady || wb.authzReady;
  const detailScope = analytics.authzReady ? analytics.detailScope : wb.detailScope;
  const canDrilldown = analytics.authzReady ? analytics.canDrilldown : wb.canDrilldown;
  const allowedDetailDeptKeys = analytics.authzReady
    ? analytics.allowedDetailDeptKeys
    : wb.allowedDetailDeptKeys;
  const allowPeriodExpenseDetail = analytics.authzReady
    ? analytics.allowPeriodExpenseDetail
    : wb.allowPeriodExpenseDetail;
  const {
    locale,
    t,
    privacyMask,
    maskText,
    maskTooltip,
    formatCompactCurrency,
    formatDate,
    getCategoryLabel,
  } = useI18n();
  const isZh = locale === 'zh';
  const txt = useCallback((zh: string, en: string) => (isZh ? zh : en), [isZh]);
  const ca = t.calendarActivities;

  const availableMonths = useMemo(() => {
    if (dataset.meta.availableMonths.length > 0) {
      return [...dataset.meta.availableMonths].sort((a, b) => a.localeCompare(b));
    }
    const set = new Set<string>();
    for (const d of dataset.departments) {
      for (const m of d.monthly) {
        if (m.month) set.add(m.month);
      }
    }
    for (const r of dataset.records) {
      if (r.month) set.add(r.month);
    }
    for (const ev of dataset.calendarEvents) {
      if (ev.month) set.add(ev.month);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [dataset.calendarEvents, dataset.departments, dataset.meta.availableMonths, dataset.records]);

  const rawCurrentMonth =
    dataset.meta.currentMonth || availableMonths[availableMonths.length - 1] || '';
  const latestBusinessDay =
    dataset.meta.latestBusinessDay ||
    dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
    dataset.meta.snapshotDate ||
    (rawCurrentMonth ? `${rawCurrentMonth}-01` : '');

  const currentDateCap = useMemo(
    () => resolveActivityDateCap(latestBusinessDay),
    [latestBusinessDay],
  );

  const projectByContract = useMemo(
    () => new Map(dataset.projects.map((p) => [p.contractNo, p])),
    [dataset.projects],
  );
  const projectById = useMemo(
    () => new Map(dataset.projects.map((p) => [p.projectId, p])),
    [dataset.projects],
  );
  const authorizedProjectByContract = useMemo(() => {
    const map = new Map<string, (typeof dataset.projects)[number]>();
    for (const p of dataset.projects) {
      if (isProjectAllowedByDataSource(p, effectivePermissions)) {
        map.set(p.contractNo, p);
      }
    }
    return map;
  }, [dataset.projects, effectivePermissions]);
  const rawRecordIds = useMemo(
    () => new Set(dataset.records.map((r) => r.id)),
    [dataset.records],
  );
  const rawBudgetReviewIds = useMemo(
    () => new Set(dataset.budgetReviews.map((br) => br.id)),
    [dataset.budgetReviews],
  );
  const authorizedBudgetReviewById = useMemo(() => {
    const map = new Map<string, (typeof dataset.budgetReviews)[number]>();
    for (const br of dataset.budgetReviews) {
      if (isBudgetReviewAllowedByDataSource(br, effectivePermissions)) {
        map.set(br.id, br);
      }
    }
    return map;
  }, [dataset.budgetReviews, effectivePermissions]);
  const clientNameSet = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of dataset.projects) {
      const client = p.client?.trim();
      if (client && !map.has(client.toLowerCase())) {
        map.set(client.toLowerCase(), client);
      }
    }
    return map;
  }, [dataset.projects]);

  const allPersonKeys = useMemo(() => getAllPersonKeys(dataset), [dataset]);
  const parsedPersonKeys = useMemo(
    () => allPersonKeys.map((key) => ({ key, tokens: parsePersonTokensLocal(key) })),
    [allPersonKeys],
  );
  const resolveMatchedPersonKey = useCallback(
    (actorName?: string, actorUserId?: string | null): string | null => {
      const candidates: string[] = [];
      if (actorName?.trim()) candidates.push(actorName.trim());
      if (actorUserId || actorName) {
        const dirUser = resolveDirectoryUser({ userId: actorUserId, name: actorName });
        if (dirUser?.name?.trim()) candidates.push(dirUser.name.trim());
      }
      for (const candidate of candidates) {
        const q = parsePersonTokensLocal(candidate);
        const hit = parsedPersonKeys.find((entry) => personTokensMatchLocal(entry.tokens, q));
        if (hit) return hit.key;
      }
      return null;
    },
    [parsedPersonKeys, resolveDirectoryUser],
  );

  const readStorageKey = useMemo(
    () =>
      resolveActivitiesReadStorageKey({
        userId: authUser?.userId,
        isAuthenticated,
        isGuest,
      }),
    [authUser?.userId, isAuthenticated, isGuest],
  );

  const [readIds, setReadIds] = useState<Set<string>>(() =>
    readStoredActivityReadIds(readStorageKey),
  );

  useEffect(() => {
    setReadIds(readStoredActivityReadIds(readStorageKey));
  }, [readStorageKey]);

  const markActivityRead = useCallback(
    (id: string) => {
      setReadIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        writeStoredActivityReadIds(readStorageKey, next);
        return next;
      });
    },
    [readStorageKey],
  );

  const [selectedItemId, setSelectedItemId] = useState<string | null>(() => {
    const fromUrl = new URLSearchParams(locationSearch).get('item')?.trim();
    return fromUrl || null;
  });
  const [visibleCount, setVisibleCount] = useState<number>(() => {
    const restored = historyState?.pageMeta?.visibleCount;
    return typeof restored === 'number' && Number.isFinite(restored) && restored > INITIAL_VISIBLE_COUNT
      ? Math.round(restored)
      : INITIAL_VISIBLE_COUNT;
  });
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  const visibleCountRef = useRef<number>(visibleCount);
  visibleCountRef.current = visibleCount;
  const scrollTopRef = useRef<number>(
    typeof historyState?.scrollTargets?.['activities-inbox'] === 'number'
      ? historyState.scrollTargets['activities-inbox']
      : 0,
  );
  const pendingRestoreScrollTopRef = useRef<number | null>(
    typeof historyState?.scrollTargets?.['activities-inbox'] === 'number'
      ? historyState.scrollTargets['activities-inbox']
      : null,
  );

  // Sync selectedItemId & restored scroll/visibleCount on popstate / external URL changes
  const lastAppliedItemParamRef = useRef<string | null>(
    new URLSearchParams(locationSearch).get('item')?.trim() || null,
  );
  useEffect(() => {
    if (wb.route !== 'activities') return;
    const urlItem = new URLSearchParams(locationSearch).get('item')?.trim() || null;
    if (urlItem === lastAppliedItemParamRef.current) return;
    lastAppliedItemParamRef.current = urlItem;
    if (urlItem) {
      setSelectedItemId(urlItem);
    } else {
      setSelectedItemId(null);
    }
  }, [locationSearch, wb.route]);

  useEffect(() => {
    const restoredVisible = historyState?.pageMeta?.visibleCount;
    if (
      typeof restoredVisible === 'number' &&
      Number.isFinite(restoredVisible) &&
      restoredVisible > visibleCountRef.current
    ) {
      setVisibleCount(Math.round(restoredVisible));
    }
    const restoredScroll = historyState?.scrollTargets?.['activities-inbox'];
    if (typeof restoredScroll === 'number' && Number.isFinite(restoredScroll)) {
      pendingRestoreScrollTopRef.current = Math.max(0, restoredScroll);
    }
  }, [historyPopSeq, historyState]);

  const handleSelectItem = useCallback(
    (id: string) => {
      lastAppliedItemParamRef.current = id;
      setSelectedItemId(id);
      markActivityRead(id);
      setRouteQueryParams({ item: id }, { route: 'activities' });
    },
    [markActivityRead, setRouteQueryParams],
  );

  const variableScope = useMemo(
    () => parseVariableScope(effectivePermissions, 'activities'),
    [effectivePermissions],
  );
  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'activities'),
    [departmentOptions, effectivePermissions],
  );
  const allowedL1Set = useMemo(() => new Set<DepartmentKey>(allowedL1Keys), [allowedL1Keys]);

  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const inboxViewportRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef<boolean>(false);
  const loadTimerRef = useRef<number | null>(null);

  const allowedDepts = useMemo(() => {
    const base = getAllowedDepartments(role, dataset);
    if (!variableScope.isWildcard && allowedL1Keys.length > 0) {
      return base.filter((k) => allowedL1Set.has(k));
    }
    return base;
  }, [allowedL1Keys.length, allowedL1Set, dataset, role, variableScope.isWildcard]);

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isActivityDetailDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const isActivityDetailScoped =
    !isAuthzPending && effectiveAuthzReady && !isActivityDetailDenied && detailScope === 'scoped';
  const activityAllowedSet = useMemo(
    () => new Set<DepartmentKey>(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );

  const activityDeptScope = useMemo<DepartmentKey | 'all'>(() => {
    if (allowedDepts.length === 1) return allowedDepts[0]!;
    if (!variableScope.allowUnfilteredAll) {
      return clampDepartmentScope(
        departmentScope,
        departmentOptions,
        effectivePermissions,
        'activities',
      );
    }
    return 'all';
  }, [
    allowedDepts,
    departmentOptions,
    departmentScope,
    effectivePermissions,
    variableScope.allowUnfilteredAll,
  ]);

  const scopedRecords = useMemo(() => {
    if (isActivityDetailDenied) return [];
    return filterRecords(
      { departmentKey: activityDeptScope, includePeriodExpense: false },
      { role, dataset },
    ).filter((rec) => {
      if (!isDateWithinCap(rec.date, currentDateCap)) return false;
      if (!variableScope.isWildcard && allowedL1Set.size > 0 && !allowedL1Set.has(rec.departmentKey)) {
        return false;
      }
      if (
        isActivityDetailScoped &&
        activityAllowedSet.size > 0 &&
        !activityAllowedSet.has(rec.departmentKey)
      ) {
        return false;
      }
      if (!isRecordAllowedByDataSource(rec, effectivePermissions)) return false;
      return true;
    });
  }, [
    activityAllowedSet,
    activityDeptScope,
    allowedL1Set,
    currentDateCap,
    dataset,
    effectivePermissions,
    isActivityDetailDenied,
    isActivityDetailScoped,
    role,
    variableScope.isWildcard,
  ]);

  const scopedRecordById = useMemo(
    () => new Map(scopedRecords.map((r) => [r.id, r])),
    [scopedRecords],
  );

  const isSliceDenied = useCallback(
    (sliceName: string): boolean => {
      if (analytics.authz?.layer2?.[sliceName]?.allowed === false) return true;
      return Boolean(analytics.authz?.slices?.some((s) => s.name === sliceName && !s.allowed));
    },
    [analytics.authz?.layer2, analytics.authz?.slices],
  );

  const scopedCalendarEvents = useMemo(
    () =>
      getCalendarEvents({ departmentKey: activityDeptScope, dataset }).filter((ev) => {
        if (!isDateWithinCap(ev.date, currentDateCap)) return false;
        if (
          !variableScope.isWildcard &&
          ev.departmentKey !== 'all' &&
          allowedL1Set.size > 0 &&
          !allowedL1Set.has(ev.departmentKey)
        ) {
          return false;
        }
        if (ev.type === 'pipeline_sla') {
          return isCalendarEventAllowedByDataSource(ev, effectivePermissions);
        }
        if (isAuthzPending) return false;

        const isCashflowEvent =
          ev.type === 'collection_actual' ||
          ev.type === 'collection_due' ||
          ev.type === 'spend_major';
        if (isCashflowEvent) {
          if (isActivityDetailDenied) return false;
          if (
            isActivityDetailScoped &&
            ev.departmentKey !== 'all' &&
            activityAllowedSet.size > 0 &&
            !activityAllowedSet.has(ev.departmentKey)
          ) {
            return false;
          }
          const backingRecordId = ev.id.startsWith('ev_exp_')
            ? ev.id.slice(7)
            : ev.id.startsWith('ev_coll_')
              ? ev.id.slice(8)
              : ev.id.startsWith('ev_ar_')
                ? ev.id.slice(6)
                : null;
          if (backingRecordId !== null && rawRecordIds.has(backingRecordId)) {
            return scopedRecordById.has(backingRecordId);
          }
          return isCalendarEventAllowedByDataSource(ev, effectivePermissions);
        }

        if (ev.type === 'budget_review') {
          const brPolicy = effectivePermissions?.dataSources?.budget_reviews;
          if (brPolicy) {
            if (isSliceDenied('budget_reviews')) {
              return false;
            }
          } else {
            if (isActivityDetailDenied) return false;
            if (
              isActivityDetailScoped &&
              ev.departmentKey !== 'all' &&
              activityAllowedSet.size > 0 &&
              !activityAllowedSet.has(ev.departmentKey)
            ) {
              return false;
            }
          }
          const backingBrId = ev.id.startsWith('ev_br_') ? ev.id.slice(6) : null;
          if (backingBrId !== null && rawBudgetReviewIds.has(backingBrId)) {
            return authorizedBudgetReviewById.has(backingBrId);
          }
          if (
            brPolicy &&
            (brPolicy.mode === 'expression' ||
              brPolicy.allowedValues.some((v) => v.includes('::')))
          ) {
            return false;
          }
          return isCalendarEventAllowedByDataSource(ev, effectivePermissions);
        }

        if (ev.type === 'project_milestone') {
          const contractsPolicy = effectivePermissions?.dataSources?.contracts;
          if (contractsPolicy) {
            if (isSliceDenied('calendar_milestones') || isSliceDenied('projects')) {
              return false;
            }
          } else {
            if (isActivityDetailDenied) return false;
            if (
              isActivityDetailScoped &&
              ev.departmentKey !== 'all' &&
              activityAllowedSet.size > 0 &&
              !activityAllowedSet.has(ev.departmentKey)
            ) {
              return false;
            }
          }
          const msMatch = ev.id.startsWith('ev_ms_') ? /^ev_ms_\d+_(.+)$/.exec(ev.id) : null;
          const msTail = msMatch?.[1] ?? '';
          const rawProject =
            (ev.contractNo ? projectByContract.get(ev.contractNo) : undefined) ??
            (msTail ? (projectByContract.get(msTail) ?? projectById.get(msTail)) : undefined);
          if (rawProject) {
            return authorizedProjectByContract.has(rawProject.contractNo);
          }
          if (
            contractsPolicy &&
            (contractsPolicy.mode === 'expression' ||
              contractsPolicy.allowedValues.some((v) => v.includes('::')))
          ) {
            return false;
          }
          return isCalendarEventAllowedByDataSource(ev, effectivePermissions);
        }

        return isCalendarEventAllowedByDataSource(ev, effectivePermissions);
      }),
    [
      activityAllowedSet,
      activityDeptScope,
      allowedL1Set,
      authorizedBudgetReviewById,
      authorizedProjectByContract,
      currentDateCap,
      dataset,
      effectivePermissions,
      isActivityDetailDenied,
      isActivityDetailScoped,
      isAuthzPending,
      isSliceDenied,
      projectByContract,
      projectById,
      rawBudgetReviewIds,
      rawRecordIds,
      scopedRecordById,
      variableScope.isWildcard,
    ],
  );

  const allVisibleItems = useMemo<ActivityInboxItem[]>(() => {
    const items: ActivityInboxItem[] = [];

    const recordById = scopedRecordById;
    const budgetReviewById = authorizedBudgetReviewById;

    const eventDedupeKeys = new Set<string>();
    for (const ev of scopedCalendarEvents) {
      if (!isDateWithinCap(ev.date, currentDateCap)) continue;
      if (
        ev.type === 'collection_actual' ||
        ev.type === 'spend_major' ||
        ev.type === 'collection_due'
      ) {
        eventDedupeKeys.add(makeDedupeKey(ev.date, ev.contractNo, ev.amountCny));
      }

      const isRisk = ev.riskKey === 'high' || ev.commitFlag === 'Risk';

      let category: ActivityFilterCategory = 'milestones';
      let kind: ActivityItemKind = 'milestone';
      let sortOrder = 3;
      let amountTone: ActivityInboxItem['amountTone'] = 'neutral';

      if (ev.type === 'collection_actual') {
        category = 'receipts';
        kind = 'receipt';
        sortOrder = 4;
        amountTone = 'positive';
      } else if (ev.type === 'spend_major') {
        category = 'spend';
        kind = 'spend';
        sortOrder = 5;
      } else if (ev.type === 'budget_review') {
        category = 'milestones';
        kind = 'budget';
        sortOrder = 3;
      } else if (ev.type === 'collection_due') {
        category = 'milestones';
        kind = isRisk ? 'risk' : 'milestone';
        sortOrder = 3;
        amountTone = isRisk ? 'warning' : 'neutral';
      } else if (ev.type === 'pipeline_sla') {
        category = 'milestones';
        kind = 'milestone';
        sortOrder = 3;
      }

      const deptLabel =
        ev.departmentKey === 'all'
          ? txt('全公司', 'All BUs')
          : getDepartmentLabel(ev.departmentKey);
      const subText = isZh ? ev.subtitleZh : ev.subtitleEn;
      const matchedProject = ev.contractNo
        ? authorizedProjectByContract.get(ev.contractNo)
        : undefined;
      const matchedBudgetReview = ev.id.startsWith('ev_br_')
        ? budgetReviewById.get(ev.id.slice(6))
        : undefined;
      const matchedRecord = ev.id.startsWith('ev_exp_')
        ? recordById.get(ev.id.slice(7))
        : ev.id.startsWith('ev_coll_')
          ? recordById.get(ev.id.slice(8))
          : ev.id.startsWith('ev_ar_')
            ? recordById.get(ev.id.slice(6))
            : undefined;
      const hasAmount = typeof ev.amountCny === 'number' && ev.amountCny !== 0;
      const rawTitle = isZh ? ev.titleZh : ev.titleEn;
      const resolvedProjectName =
        matchedProject?.name ||
        matchedBudgetReview?.projectName ||
        matchedRecord?.projectName ||
        undefined;
      const objectName = sanitizeCalendarEventObjectName(
        ev,
        rawTitle,
        t.calendarTypes[ev.type],
        resolvedProjectName || matchedRecord?.subCategory,
      );

      const summarySegments: ActivitySummarySegment[] = [];
      let summaryText = '';

      let statusTransition: ActivityStatusTransition | null = null;
      if (ev.type === 'project_milestone') {
        statusTransition = resolveMilestoneStatusTransition({
          locale,
          previousStatusZh: ev.previousStatusZh,
          nextStatusZh: ev.nextStatusZh,
          previousStatusEn: ev.previousStatusEn,
          nextStatusEn: ev.nextStatusEn,
          rawText: subText || rawTitle,
          stageKey: matchedProject?.feishuStatusKey ?? matchedProject?.statusKey ?? null,
        });
      }

      if (ev.type === 'collection_actual') {
        if (hasAmount) {
          const prefix = txt('收到回款 ', 'Received ');
          summarySegments.push(
            { kind: 'plain', text: prefix },
            { kind: 'money', money: ev.amountCny!, signed: true },
          );
          summaryText = `${prefix}${formatCompactCurrency(ev.amountCny!, { signed: true })}`;
        } else {
          summaryText = txt('收到项目回款', 'Collection received');
          summarySegments.push({ kind: 'plain', text: summaryText });
        }
      } else if (ev.type === 'spend_major') {
        if (hasAmount) {
          const prefix = txt('新增支出 ', 'Added spend ');
          summarySegments.push(
            { kind: 'plain', text: prefix },
            { kind: 'money', money: ev.amountCny! },
          );
          summaryText = `${prefix}${formatCompactCurrency(ev.amountCny!)}`;
        } else {
          summaryText = txt('新增大额支出', 'Major spend recorded');
          summarySegments.push({ kind: 'plain', text: summaryText });
        }
      } else if (ev.type === 'budget_review') {
        summaryText = txt('预算评审状态更新', 'Budget review updated');
        summarySegments.push({ kind: 'plain', text: summaryText });
      } else if (ev.type === 'collection_due') {
        if (isRisk) {
          if (hasAmount) {
            const prefix = txt('垫资风险升至高风险 ', 'Risk escalated ');
            summarySegments.push(
              { kind: 'plain', text: prefix },
              { kind: 'money', money: ev.amountCny! },
            );
            summaryText = `${prefix}${formatCompactCurrency(ev.amountCny!)}`;
          } else {
            summaryText = txt('垫资风险升至高风险', 'Risk escalated to high');
            summarySegments.push({ kind: 'plain', text: summaryText });
          }
        } else if (hasAmount) {
          const prefix = txt('预计回款到期 ', 'Expected receipt ');
          summarySegments.push(
            { kind: 'plain', text: prefix },
            { kind: 'money', money: ev.amountCny! },
          );
          summaryText = `${prefix}${formatCompactCurrency(ev.amountCny!)}`;
        } else {
          summaryText = txt('预计回款节点到期', 'Expected receipt due');
          summarySegments.push({ kind: 'plain', text: summaryText });
        }
      } else if (ev.type === 'pipeline_sla') {
        summaryText = txt('数据管线同步完成', 'Pipeline sync completed');
        summarySegments.push({ kind: 'plain', text: summaryText });
      } else if (statusTransition) {
        const transitionText = formatMilestoneStatusTransition(statusTransition);
        summaryText = isZh
          ? `节点变更：${transitionText}`
          : `Status: ${transitionText}`;
        summarySegments.push({ kind: 'plain', text: summaryText });
      } else {
        summaryText = txt('项目节点状态更新', 'Project milestone updated');
        summarySegments.push({ kind: 'plain', text: summaryText });
      }

      const statusBadge: ActivityRowBadge =
        ev.type === 'collection_actual'
          ? { label: txt('已到账', 'Cleared'), tone: 'success' }
          : ev.type === 'spend_major'
            ? { label: txt('大额支出', 'Major Spend'), color: 'sky' }
            : ev.type === 'budget_review'
              ? { label: txt('预算评审', 'Budget'), tone: 'warning' }
              : isRisk
                ? { label: txt('高风险', 'High Risk'), color: 'rose' }
                : ev.riskKey === 'watch'
                  ? { label: txt('关注', 'Watch'), tone: 'warning' }
                  : ev.commitFlag === 'Commit'
                    ? { label: 'Commit', color: 'teal' }
                    : { label: txt('关键节点', 'Milestone'), color: 'teal' };

      const badges: ActivityRowBadge[] = [
        { label: deptLabel, tone: 'neutral' },
        statusBadge,
      ];

      const resolvedActorName =
        (
          matchedRecord?.owner ||
          matchedBudgetReview?.initiator ||
          matchedProject?.salesOwner ||
          matchedProject?.pm ||
          ''
        ).trim() || undefined;
      const resolvedActorUserId =
        matchedRecord?.userId ??
        (matchedProject?.salesOwner && resolvedActorName === matchedProject.salesOwner.trim()
          ? (matchedProject.salesOwnerUserId ?? null)
          : matchedProject?.pm && resolvedActorName === matchedProject.pm.trim()
            ? (matchedProject.pmUserId ?? null)
            : null);

      items.push({
        id: `ev-${ev.id}`,
        kind,
        date: ev.date,
        month: ev.month,
        category,
        sortOrder,
        title: objectName,
        titleProjectName: resolvedProjectName,
        summaryText,
        summarySegments,
        badges,
        amountValue: hasAmount ? ev.amountCny! : undefined,
        amountSigned: ev.type === 'collection_actual',
        amountTone,
        departmentKey: ev.departmentKey,
        departmentLabel: deptLabel,
        filterCategoryKey: ev.type,
        categoryLabel: t.calendarTypes[ev.type],
        isHighRisk: isRisk,
        searchBlob: [
          ev.titleZh,
          ev.titleEn,
          ev.subtitleZh ?? '',
          ev.subtitleEn ?? '',
          ev.contractNo ?? '',
          matchedProject?.name ?? '',
          resolvedActorName ?? '',
          deptLabel,
          t.calendarTypes[ev.type],
        ]
          .join(' ')
          .toLowerCase(),
        contractNo: ev.contractNo,
        projectName: resolvedProjectName,
        counterparty: matchedProject?.client || matchedRecord?.counterparty,
        actorName: resolvedActorName,
        actorUserId: resolvedActorUserId,
        docNo: matchedRecord?.docNo ?? null,
        notes: subText || undefined,
        statusTransition,
        statusLabel: statusTransition
          ? formatMilestoneStatusTransition(statusTransition)
          : isRisk
            ? t.risks[ev.riskKey ?? 'high']
            : ev.riskKey === 'watch'
              ? t.risks.watch
              : ev.commitFlag === 'Commit'
                ? 'Commit'
                : undefined,
        drilldownFilters:
          ev.type === 'project_milestone' ||
          ev.type === 'budget_review' ||
          ev.type === 'pipeline_sla'
            ? undefined
            : ev.drilldownFilters ?? {
                date: ev.date,
                departmentKey: ev.departmentKey,
                contractNo: ev.contractNo ?? undefined,
              },
        drilldownTitleZh: ev.titleZh,
        drilldownTitleEn: ev.titleEn,
      });
    }

    for (const rec of isActivityDetailDenied ? [] : scopedRecords) {
      if (
        effectiveAuthzReady &&
        (rec.departmentKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key ||
          (isActivityDetailScoped && !activityAllowedSet.has(rec.departmentKey)))
      ) {
        continue;
      }
      if (effectiveAuthzReady && !allowPeriodExpenseDetail && rec.isPeriodExpense) continue;
      if (!isDateWithinCap(rec.date, currentDateCap)) continue;
      if (eventDedupeKeys.has(makeDedupeKey(rec.date, rec.contractNo, rec.amountCny))) {
        continue;
      }

      const isMicroOutflow =
        rec.direction === 'outflow' &&
        !(
          Math.abs(rec.amountCny) >= 2000 ||
          rec.categoryKey === 'output_vat' ||
          rec.categoryKey === 'office_amort' ||
          rec.categoryKey === 'corp_reserved' ||
          rec.categoryKey === 'project_procurement' ||
          rec.categoryKey === 'channel_outsource' ||
          rec.categoryKey === 'outsource_cn_q1' ||
          rec.categoryKey === 'outsource_cn_q2plus' ||
          rec.categoryKey === 'outsource_ibg' ||
          rec.categoryKey === 'outsource_rd_pool' ||
          rec.categoryKey === 'severance'
        );
      if (isMicroOutflow) continue;

      const isRisk = rec.riskKey === 'high' || rec.commitFlag === 'Risk';
      const isReceipt = rec.direction === 'inflow';
      const isInTransit = rec.direction === 'in_transit';

      const category: ActivityFilterCategory = isInTransit
        ? 'milestones'
        : isReceipt
          ? 'receipts'
          : 'spend';
      const kind: ActivityItemKind = isInTransit
        ? isRisk
          ? 'risk'
          : 'milestone'
        : isReceipt
          ? 'receipt'
          : 'spend';

      const deptLabel = getDepartmentLabel(rec.departmentKey);
      const itemDeptKey: DepartmentKey | 'all' =
        rec.departmentKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key ? 'all' : rec.departmentKey;
      const catLabel = getCategoryLabel(rec.categoryKey);
      const subDeptName = (rec.ownerL2DeptName || rec.l2DeptName || '').trim();
      const objectName = (rec.projectName || rec.subCategory || catLabel).replace(/\s*·\s*/g, ' ').trim();

      const eventPrefix = isReceipt
        ? txt('收到回款 ', 'Received ')
        : isInTransit
          ? isRisk
            ? txt('垫资风险升至高风险 ', 'Risk escalated ')
            : txt('预计回款待到账 ', 'Expected receipt ')
          : txt('新增支出 ', 'Added spend ');

      const summaryText = `${eventPrefix}${formatCompactCurrency(rec.amountCny, {
        signed: isReceipt,
      })}`;
      const summarySegments: ActivitySummarySegment[] = [
        { kind: 'plain', text: eventPrefix },
        { kind: 'money', money: rec.amountCny, signed: isReceipt },
      ];

      const statusBadge: ActivityRowBadge = isReceipt
        ? { label: txt('已到账', 'Cleared'), tone: 'success' }
        : isRisk
          ? { label: txt('高风险', 'High Risk'), color: 'rose' }
          : isInTransit
            ? rec.riskKey === 'watch'
              ? { label: txt('关注', 'Watch'), tone: 'warning' }
              : rec.commitFlag === 'Commit'
                ? { label: 'Commit', color: 'teal' }
                : { label: txt('在途', 'In-Transit'), color: 'teal' }
            : { label: catLabel, color: 'sky' };

      const badges: ActivityRowBadge[] = [
        { label: deptLabel, tone: 'neutral' },
        statusBadge,
      ];

      items.push({
        id: `rec-${rec.id}`,
        kind,
        date: rec.date,
        month: rec.month,
        category,
        sortOrder: isReceipt ? 4 : isInTransit ? 3 : 5,
        title: objectName,
        titleProjectName: rec.projectName || undefined,
        summaryText,
        summarySegments,
        badges,
        amountValue: rec.amountCny,
        amountSigned: isReceipt,
        amountTone: isReceipt
          ? 'positive'
          : isRisk
            ? 'warning'
            : rec.amountCny < 0
              ? 'positive'
              : 'neutral',
        departmentKey: itemDeptKey,
        departmentLabel: deptLabel,
        subDept: subDeptName || undefined,
        filterCategoryKey: rec.categoryKey,
        categoryLabel: catLabel,
        isHighRisk: isRisk,
        searchBlob: [
          rec.projectName,
          rec.contractNo ?? '',
          rec.counterparty,
          rec.owner,
          rec.subCategory,
          rec.notes ?? '',
          rec.docNo ?? '',
          deptLabel,
          subDeptName,
          catLabel,
        ]
          .join(' ')
          .toLowerCase(),
        contractNo: rec.contractNo,
        projectName: rec.projectName || undefined,
        counterparty: rec.counterparty || undefined,
        actorName: rec.owner || undefined,
        actorUserId: rec.userId ?? null,
        notes: rec.notes || undefined,
        docNo: rec.docNo ?? null,
        statusLabel: isRisk
          ? rec.riskLabel || t.risks[rec.riskKey ?? 'high']
          : rec.riskKey === 'watch'
            ? rec.riskLabel || t.risks.watch
            : rec.commitFlag === 'Commit'
              ? 'Commit'
              : rec.statusKey || undefined,
        drilldownFilters: {
          date: rec.date,
          departmentKey: itemDeptKey,
          direction: rec.direction,
          categoryKey: rec.categoryKey,
          contractNo: rec.contractNo ?? undefined,
        },
        drilldownTitleZh: `${rec.date} ${catLabel}明细`,
        drilldownTitleEn: `${rec.date} ${catLabel} Entries`,
      });
    }

    items.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        a.sortOrder - b.sortOrder ||
        a.id.localeCompare(b.id),
    );

    return curateActivitiesPerDay(items, MAX_DAILY_ACTIVITY_ITEMS);
  }, [
    activityAllowedSet,
    allowPeriodExpenseDetail,
    authorizedBudgetReviewById,
    authorizedProjectByContract,
    currentDateCap,
    effectiveAuthzReady,
    formatCompactCurrency,
    getCategoryLabel,
    getDepartmentLabel,
    isActivityDetailDenied,
    isActivityDetailScoped,
    isZh,
    scopedCalendarEvents,
    scopedRecordById,
    scopedRecords,
    t.calendarTypes,
    t.risks,
    txt,
  ]);

  const defaultUnreadIds = useMemo(
    () => resolveDefaultUnreadIdSet(allVisibleItems, DEFAULT_INITIAL_UNREAD_COUNT),
    [allVisibleItems],
  );

  const unreadCount = useMemo(
    () =>
      allVisibleItems.reduce(
        (acc, item) => acc + (isActivityItemUnread(item.id, defaultUnreadIds, readIds) ? 1 : 0),
        0,
      ),
    [allVisibleItems, defaultUnreadIds, readIds],
  );

  const handleMarkAllRead = useCallback(() => {
    if (allVisibleItems.length === 0) return;
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const item of allVisibleItems) {
        next.add(item.id);
      }
      writeStoredActivityReadIds(readStorageKey, next);
      return next;
    });
  }, [allVisibleItems, readStorageKey]);

  const effectiveVisibleCount = Math.min(visibleCount, allVisibleItems.length);
  const hasMore = effectiveVisibleCount < allVisibleItems.length;

  const paginatedItems = useMemo(
    () => allVisibleItems.slice(0, effectiveVisibleCount),
    [allVisibleItems, effectiveVisibleCount],
  );

  const paginatedGroups = useMemo(() => {
    const groups: Array<{ date: string; items: ActivityInboxItem[] }> = [];
    for (const item of paginatedItems) {
      const last = groups[groups.length - 1];
      if (last && last.date === item.date) {
        last.items.push(item);
      } else {
        groups.push({ date: item.date, items: [item] });
      }
    }
    return groups;
  }, [paginatedItems]);

  const allVisibleCountRef = useRef<number>(allVisibleItems.length);
  allVisibleCountRef.current = allVisibleItems.length;

  const loadNextBatch = useCallback(() => {
    if (loadingRef.current) return;
    if (effectiveVisibleCount >= allVisibleCountRef.current) return;
    loadingRef.current = true;
    setIsLoadingMore(true);

    const commitBatch = () => {
      loadTimerRef.current = null;
      setVisibleCount((prev) =>
        Math.min(allVisibleCountRef.current, prev + PAGE_BATCH_SIZE),
      );
      loadingRef.current = false;
      setIsLoadingMore(false);
    };

    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      loadTimerRef.current = window.setTimeout(commitBatch, 0);
    } else {
      Promise.resolve().then(commitBatch);
    }
  }, [effectiveVisibleCount]);

  useEffect(() => {
    return () => {
      if (loadTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(loadTimerRef.current);
        loadTimerRef.current = null;
      }
      loadingRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!hasMore || isLoadingMore) return;
    const sentinel = sentinelRef.current;
    const viewport = inboxViewportRef.current;
    if (!sentinel || !viewport || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadNextBatch();
        }
      },
      {
        root: viewport,
        rootMargin: '160px 0px',
        threshold: 0,
      },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, loadNextBatch]);

  useEffect(() => {
    return registerHistorySnapshotCollector(() => {
      const liveScrollTop = inboxViewportRef.current?.scrollTop ?? scrollTopRef.current;
      return {
        scrollTargets: { 'activities-inbox': Math.max(0, liveScrollTop) },
        pageMeta: { visibleCount: visibleCountRef.current },
      };
    });
  }, [registerHistorySnapshotCollector]);

  useEffect(() => {
    const viewport = inboxViewportRef.current;
    if (!viewport) return;

    const onScroll = () => {
      const { scrollHeight, scrollTop, clientHeight } = viewport;
      scrollTopRef.current = scrollTop;
      if (!hasMore || loadingRef.current) return;
      if (scrollHeight === 0 && scrollTop === 0) return;
      if (scrollHeight - scrollTop - clientHeight <= 160) {
        loadNextBatch();
      }
    };

    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => viewport.removeEventListener('scroll', onScroll);
  }, [hasMore, loadNextBatch]);

  useEffect(() => {
    const targetScroll = pendingRestoreScrollTopRef.current;
    const viewport = inboxViewportRef.current;
    if (targetScroll === null || !viewport || paginatedItems.length === 0) return;
    pendingRestoreScrollTopRef.current = null;
    viewport.scrollTop = targetScroll;
    scrollTopRef.current = targetScroll;
  }, [historyPopSeq, paginatedItems.length]);

  useEffect(() => {
    if (allVisibleItems.length === 0) {
      if (selectedItemId !== null) {
        setSelectedItemId(null);
      }
      return;
    }
    if (selectedItemId) {
      const fullIdx = allVisibleItems.findIndex((item) => item.id === selectedItemId);
      if (fullIdx >= 0) {
        if (fullIdx >= visibleCount) {
          setVisibleCount(Math.ceil((fullIdx + 1) / PAGE_BATCH_SIZE) * PAGE_BATCH_SIZE);
        }
        return;
      }
      // Requested ?item= is unauthorized or no longer present: downgrade cleanly & scrub URL
      const fallbackId = paginatedItems[0]?.id ?? allVisibleItems[0]!.id;
      setSelectedItemId(fallbackId);
      const urlItem = new URLSearchParams(locationSearch).get('item')?.trim();
      if (urlItem && urlItem !== fallbackId) {
        setRouteQueryParams({ item: null }, { route: 'activities' });
      }
      return;
    }
    if (paginatedItems.length > 0) {
      setSelectedItemId(paginatedItems[0]!.id);
    }
  }, [allVisibleItems, locationSearch, paginatedItems, selectedItemId, setRouteQueryParams, visibleCount]);

  const selectedItem = useMemo(
    () =>
      (selectedItemId ? paginatedItems.find((item) => item.id === selectedItemId) : null) ??
      paginatedItems[0] ??
      null,
    [paginatedItems, selectedItemId],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (wb.activeDrilldown || wb.settingsOpen) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(
            target.closest?.(
              '[contenteditable="true"], [contenteditable=""], [role="menu"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="radiogroup"], [role="dialog"], [role="combobox"], [aria-modal="true"]',
            ),
          ))
      ) {
        return;
      }

      if (
        typeof document !== 'undefined' &&
        document.querySelector?.('[role="dialog"], [aria-modal="true"]')
      ) {
        return;
      }

      if (paginatedItems.length === 0) return;
      event.preventDefault();

      const currentIdx = selectedItem
        ? paginatedItems.findIndex((item) => item.id === selectedItem.id)
        : -1;
      let nextIdx = 0;
      if (event.key === 'ArrowDown') {
        nextIdx = currentIdx < 0 ? 0 : Math.min(paginatedItems.length - 1, currentIdx + 1);
        if (nextIdx >= paginatedItems.length - 1 && hasMore) {
          loadNextBatch();
        }
      } else {
        nextIdx = currentIdx <= 0 ? 0 : currentIdx - 1;
      }
      const nextItem = paginatedItems[nextIdx];
      if (!nextItem) return;
      handleSelectItem(nextItem.id);
      const nextRow = rowRefs.current.get(nextItem.id);
      nextRow?.scrollIntoView?.({ block: 'nearest' });
      if (target && Boolean(target.closest?.('[role="listbox"]'))) {
        nextRow?.focus?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleSelectItem,
    hasMore,
    loadNextBatch,
    paginatedItems,
    selectedItem,
    wb.activeDrilldown,
    wb.settingsOpen,
  ]);

  const selectedDescriptor = selectedItem
    ? getActivityDescriptor(selectedItem.kind, ACTIVITY_DESCRIPTOR_REGISTRY)
    : null;
  const selectedMatchedPersonKey = useMemo(
    () =>
      selectedItem
        ? resolveMatchedPersonKey(selectedItem.actorName, selectedItem.actorUserId)
        : null,
    [resolveMatchedPersonKey, selectedItem],
  );

  const selectedProjectRelationInput = useMemo(
    () =>
      selectedItem && selectedItem.contractNo
        ? {
            entityType: 'project',
            entityId: selectedItem.contractNo,
            displayLabel: selectedItem.projectName ?? selectedItem.contractNo,
            sourceContext: 'activities',
          }
        : null,
    [selectedItem],
  );
  const selectedProjectRelation = useResolvedEntityRelation(selectedProjectRelationInput);

  const selectedPersonRelationInput = useMemo(
    () =>
      selectedItem && (selectedMatchedPersonKey || selectedItem.actorName)
        ? {
            entityType: 'person',
            entityId: selectedMatchedPersonKey ?? selectedItem.actorName ?? '',
            displayLabel: selectedItem.actorName,
            sourceContext: 'activities',
          }
        : null,
    [selectedItem, selectedMatchedPersonKey],
  );
  const selectedPersonRelation = useResolvedEntityRelation(selectedPersonRelationInput);

  return (
    <div className={styles.page}>
      <MasterDetailLayout
        variant="flush"
        listWidth="wide"
        listViewportRef={inboxViewportRef}
        detailAriaLabel={txt('动态详情预览', 'Activity preview')}
        detailTestId="activities-preview-pane"
        listHeader={
          unreadCount > 0 ? (
            <div className={styles.inboxUnreadBar} data-testid="activities-unread-bar">
              <span className={styles.inboxUnreadCount} data-testid="activities-unread-count">
                <span className={styles.unreadDot} aria-hidden="true" />
                <span>{txt(`${unreadCount} 条未读`, `${unreadCount} unread`)}</span>
              </span>
              <button
                type="button"
                className={styles.markAllReadBtn}
                data-testid="activities-mark-all-read"
                onClick={handleMarkAllRead}
              >
                <CheckCheck size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>{txt('全部标为已读', 'Mark all read')}</span>
              </button>
            </div>
          ) : undefined
        }
        list={
          paginatedGroups.length === 0 ? (
            <div className={styles.emptyInboxWrap} data-testid="activities-inbox-list">
              <EmptyState
                icon={<Activity size={20} strokeWidth={1.6} />}
                title={ca.noActivities}
                description={txt(
                  '暂无可显示的业务动态。',
                  'No business activities available.',
                )}
              />
            </div>
          ) : (
            <>
              <div
                role="listbox"
                aria-label={txt('动态列表', 'Activity Inbox')}
                data-testid="activities-inbox-list"
              >
                {paginatedGroups.map((group) => (
                  <div key={group.date} className={styles.inboxDateGroup} role="presentation">
                    <div className={styles.inboxDateHeader} role="presentation">
                      <span>{formatInboxDateHeading(group.date, isZh)}</span>
                      <span className={styles.inboxDateCount}>
                        {`${group.items.length} ${ca.activitiesCount}`}
                      </span>
                    </div>

                    {group.items.map((item) => {
                      const descriptor = getActivityDescriptor(item.kind, ACTIVITY_DESCRIPTOR_REGISTRY);
                      const isSelected = selectedItem?.id === item.id;
                      const isUnread = isActivityItemUnread(item.id, defaultUnreadIds, readIds);
                      const compactSummary = descriptor.getCompactSummary(item, locale);
                      const resolvedActor = item.actorName
                        ? resolveDirectoryUser({ userId: item.actorUserId, name: item.actorName })
                        : undefined;
                      const visibleBadges = (item.badges ?? []).slice(0, 2);

                      return (
                        <MasterDetailItem
                          key={item.id}
                          ref={(node) => {
                            if (node) rowRefs.current.set(item.id, node);
                            else rowRefs.current.delete(item.id);
                          }}
                          role="option"
                          aria-selected={isSelected}
                          tabIndex={isSelected ? 0 : -1}
                          selected={isSelected}
                          data-unread={isUnread ? 'true' : 'false'}
                          data-activity-id={item.id}
                          className={styles.inboxRow}
                          onClick={() => handleSelectItem(item.id)}
                        >
                          {item.actorName ? (
                            <Avatar
                              name={item.actorName}
                              src={resolvedActor?.avatarUrl}
                              masked={privacyMask}
                              size="sm"
                              className={styles.inboxAvatar}
                            />
                          ) : (
                            <span
                              className={styles.inboxKindBadge}
                              data-tone={descriptor.dotTone}
                              aria-hidden="true"
                            >
                              <ActivityKindIcon kind={item.kind} />
                            </span>
                          )}

                          <div className={styles.inboxRowBody}>
                            <div className={styles.inboxRowTop}>
                              <div
                                className={styles.inboxRowTitle}
                                data-testid="activity-row-title"
                                title={maskTooltip(item.title)}
                              >
                                {item.titleProjectName ? (
                                  <ProjectField name={item.titleProjectName} />
                                ) : (
                                  maskText(item.title)
                                )}
                              </div>

                              <span className={styles.inboxRowRight}>
                                <span className={styles.inboxRowDate}>
                                  {formatMmDd(item.date)}
                                </span>
                                {isUnread ? (
                                  <span
                                    className={styles.unreadDot}
                                    data-testid="activity-unread-dot"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </span>
                            </div>

                            <div className={styles.inboxRowBottom}>
                              <span
                                className={styles.inboxRowEvent}
                                data-testid="activity-row-event"
                                title={maskTooltip(compactSummary)}
                              >
                                {item.summarySegments && item.summarySegments.length > 0 ? (
                                  item.summarySegments.map((seg, idx) => (
                                    <Fragment key={idx}>
                                      {seg.kind === 'money' && seg.money !== undefined ? (
                                        <Money value={seg.money} compact signed={seg.signed} />
                                      ) : (
                                        maskText(seg.text ?? '')
                                      )}
                                    </Fragment>
                                  ))
                                ) : (
                                  maskText(compactSummary)
                                )}
                              </span>

                              {visibleBadges.length > 0 ? (
                                <span
                                  className={styles.inboxRowBadges}
                                  data-testid="activity-row-badges"
                                >
                                  {visibleBadges.map((badge, badgeIdx) => (
                                    <Badge
                                      key={`${badge.label}-${badgeIdx}`}
                                      size="sm"
                                      color={badge.color}
                                      tone={badge.tone}
                                      data-testid="activity-row-badge"
                                    >
                                      {badge.label}
                                    </Badge>
                                  ))}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </MasterDetailItem>
                      );
                    })}
                  </div>
                ))}
              </div>

              {hasMore && (
                <div
                  ref={sentinelRef}
                  className={styles.loadSentinel}
                  data-testid="activities-load-sentinel"
                  aria-hidden="true"
                />
              )}
              {isLoadingMore && (
                <div
                  className={styles.loadingMore}
                  data-testid="activities-loading-more"
                  role="status"
                  aria-live="polite"
                >
                  {locale === 'zh' ? '正在加载更多历史动态…' : 'Loading earlier activities…'}
                </div>
              )}
              {!hasMore && allVisibleItems.length > 0 && (
                <div
                  className={styles.endOfHistory}
                  data-testid="activities-end-of-history"
                >
                  {locale === 'zh' ? '已显示全部历史动态' : 'All historical activities loaded'}
                </div>
              )}
            </>
          )
        }
        detail={
          !selectedItem || !selectedDescriptor ? (
            <div className={styles.emptyPreviewWrap}>
              <EmptyState
                icon={<Activity size={22} strokeWidth={1.6} />}
                title={ca.noActivities}
                description={txt(
                  '选择左侧动态条目以查看完整明细。',
                  'Select an activity from the inbox to inspect details.',
                )}
              />
            </div>
          ) : (
            <div className={styles.previewBody}>
              <header className={styles.previewHeader}>
                  <div className={styles.previewHeaderMain}>
                    <div className={styles.previewBadges}>
                      <Badge size="sm" {...getKindBadgeProps(selectedDescriptor.dotTone)}>
                        {selectedDescriptor.getKindLabel(locale)}
                      </Badge>
                      {selectedItem.statusTransition && (
                        <span
                          className={styles.transitionPill}
                          data-testid="activity-status-transition"
                        >
                          <span className={styles.transitionFrom}>
                            {selectedItem.statusTransition.from}
                          </span>
                          <span className={styles.transitionArrow} aria-hidden="true">
                            →
                          </span>
                          <span className={styles.transitionTo}>
                            {selectedItem.statusTransition.to}
                          </span>
                        </span>
                      )}
                      {selectedItem.isHighRisk && (
                        <Badge size="sm" color="rose">
                          {txt('高风险', 'High Risk')}
                        </Badge>
                      )}
                    </div>

                    <h2 className={styles.previewTitle}>
                      {selectedItem.titleProjectName ? (
                        <ProjectField name={selectedItem.titleProjectName} />
                      ) : (
                        maskText(selectedItem.title)
                      )}
                    </h2>

                    <p className={styles.previewMeta}>
                      {[formatDate(selectedItem.date), selectedItem.departmentLabel]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className={styles.previewHeaderRight}>
                    {selectedItem.amountValue !== undefined && (
                      <span
                        className={styles.previewAmountHero}
                        data-tone={selectedItem.amountTone ?? 'neutral'}
                      >
                        <Money
                          value={selectedItem.amountValue}
                          compact={false}
                          signed={selectedItem.amountSigned}
                        />
                      </span>
                    )}

                    <div className={styles.previewActions}>
                      {selectedProjectRelation.navigable && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={selectedProjectRelation.navigate}
                        >
                          <Building2 size={14} strokeWidth={1.75} aria-hidden="true" />
                          <span>{txt('查看项目', 'View Project')}</span>
                        </Button>
                      )}
                      {selectedPersonRelation.navigable && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={selectedPersonRelation.navigate}
                        >
                          <User size={14} strokeWidth={1.75} aria-hidden="true" />
                          <span>{txt('查看人员', 'View Person')}</span>
                        </Button>
                      )}
                      {!isActivityDetailDenied && selectedItem.drilldownFilters && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            openDrilldown({
                              titleZh:
                                selectedItem.drilldownTitleZh ??
                                `${selectedItem.date} 经营流水明细`,
                              titleEn:
                                selectedItem.drilldownTitleEn ??
                                `${selectedItem.date} Operating Entries`,
                              filters: selectedItem.drilldownFilters!,
                            })
                          }
                        >
                          <ListFilter size={14} strokeWidth={1.75} aria-hidden="true" />
                          <span>{txt('查看关联流水', 'Inspect Ledger')}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </header>

                <dl className={styles.propertySheet}>
                  {selectedDescriptor.getPreviewSections(selectedItem, locale).map((section) => {
                    let content: React.ReactNode = '—';
                    switch (section.kind) {
                      case 'date':
                        content = formatDate(selectedItem.date);
                        break;
                      case 'dept': {
                        const subTrim = selectedItem.subDept?.trim();
                        const hasSub =
                          Boolean(subTrim) &&
                          subTrim !== '未标注' &&
                          subTrim !== selectedItem.departmentLabel;
                        const unifiedOrgLabel = hasSub
                          ? `${selectedItem.departmentLabel} / ${subTrim}`
                          : selectedItem.departmentLabel;
                        const canOpenOrg =
                          Boolean(selectedItem.departmentKey) &&
                          selectedItem.departmentKey !== 'all' &&
                          selectedItem.departmentKey !== NOVAPULSE_PERIOD_EXPENSE_POOL.key;
                        const targetOrgKey =
                          hasSub && canOpenOrg
                            ? makeL2DepartmentKey(subTrim!, selectedItem.departmentKey)
                            : selectedItem.departmentKey;
                        content = (
                          <EntityRelationValue
                            entityType="department"
                            entityId={canOpenOrg ? targetOrgKey : ''}
                            label={unifiedOrgLabel}
                            sourceContext="activities"
                            linkClassName={styles.propertyLinkBtn}
                          />
                        );
                        break;
                      }
                      case 'category':
                        content = selectedItem.categoryLabel;
                        break;
                      case 'contract':
                        content = (
                          <EntityRelationValue
                            entityType="project"
                            entityId={selectedItem.contractNo}
                            label={selectedItem.contractNo}
                            sourceContext="activities"
                            linkClassName={styles.propertyLinkBtn}
                          >
                            <ContractField code={selectedItem.contractNo} />
                          </EntityRelationValue>
                        );
                        break;
                      case 'project':
                        content = (
                          <EntityRelationValue
                            entityType="project"
                            entityId={selectedItem.contractNo}
                            label={selectedItem.projectName}
                            sourceContext="activities"
                            linkClassName={styles.propertyLinkBtn}
                          >
                            <ProjectField name={selectedItem.projectName} />
                          </EntityRelationValue>
                        );
                        break;
                      case 'counterparty': {
                        const matchedClient = selectedItem.counterparty
                          ? (clientNameSet.get(selectedItem.counterparty.trim().toLowerCase()) ??
                            selectedItem.counterparty)
                          : '';
                        content = (
                          <EntityRelationValue
                            entityType="client"
                            entityId={matchedClient}
                            label={selectedItem.counterparty}
                            sourceContext="activities"
                            linkClassName={styles.propertyLinkBtn}
                          >
                            <ProjectField name={selectedItem.counterparty} />
                          </EntityRelationValue>
                        );
                        break;
                      }
                      case 'person':
                        content = (
                          <EntityRelationValue
                            entityType="person"
                            entityId={selectedMatchedPersonKey ?? selectedItem.actorName}
                            label={selectedItem.actorName}
                            sourceContext="activities"
                            linkClassName={styles.propertyLinkBtn}
                          >
                            <PersonField
                              name={selectedItem.actorName}
                              userId={selectedItem.actorUserId}
                              showAvatar
                            />
                          </EntityRelationValue>
                        );
                        break;
                      case 'docNo':
                        content = <ContractField code={selectedItem.docNo} />;
                        break;
                      case 'status':
                        content = selectedItem.statusTransition ? (
                          <span
                            className={styles.transitionInline}
                            data-testid="activity-detail-status-transition"
                          >
                            <span className={styles.transitionFrom}>
                              {selectedItem.statusTransition.from}
                            </span>
                            <span className={styles.transitionArrow} aria-hidden="true">
                              →
                            </span>
                            <span className={styles.transitionTo}>
                              {selectedItem.statusTransition.to}
                            </span>
                          </span>
                        ) : (
                          selectedItem.statusLabel ||
                          (selectedItem.isHighRisk
                            ? txt('高风险', 'High Risk')
                            : txt('正常', 'Normal'))
                        );
                        break;
                      case 'notes':
                        content = maskText(selectedItem.notes ?? '');
                        break;
                    }

                    return (
                      <Fragment key={section.kind}>
                        <dt className={styles.propertyTerm}>{section.label}</dt>
                        <dd className={styles.propertyVal}>{content}</dd>
                      </Fragment>
                    );
                  })}
                </dl>
              </div>
          )
        }
      />
    </div>
  );
}

export default ActivitiesPage;
