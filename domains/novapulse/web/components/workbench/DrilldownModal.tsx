import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import {
  DrilldownModal as PlatformDrilldownModal,
  type DrilldownColumn,
  type DrilldownExportPayload,
  type DrilldownModalLabels,
} from '@local-bi/ui-kit/arc/drilldown-modal';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import type { SortState } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { Tooltip } from '@local-bi/ui-kit/arc/tooltip/tooltip.tsx';
import { AI_FEATURES_ENABLED } from '../../config/feature-flags.ts';
import { NOVAPULSE_PERIOD_EXPENSE_POOL } from '../../../contracts/domain-taxonomy.ts';
import {
  useNovaPulseAnalytics,
  type NovaPulseDrilldownQueryResult,
  type NovaPulseLiveLedgerRow,
} from '../../analytics/novapulse-analytics-context.tsx';
import { NOVAPULSE_ANALYTICS_VIEWS } from '../../analytics/novapulse-schemas.ts';
import { useWorkbench } from '../../context/workbench-context.tsx';
import { getAllowedDepartments } from '../../data/selectors.ts';
import type {
  CashflowRecord,
  DepartmentKey,
  DrilldownFilterState,
} from '../../data/types.ts';
import { useI18n } from '../../i18n/context.tsx';
import { novapulseEntityRelation } from '../../lib/entity-relations.ts';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isL2SubDeptAllowed,
  isRecordAllowedByDataSource,
  liveLedgerRowToCashflowRecord,
  parseVariableScope,
  resolveDetailParentRoute,
} from '../../lib/permissions-scope.ts';
import { PII_SENTINEL, obfuscateMoney } from '../../lib/privacy-mask.ts';
import {
  Money,
  PersonField,
  ProjectField,
} from './SensitiveValue.tsx';
import styles from './DrilldownModal.module.css';

const PAGE_BATCH = 80;

type TableRow = CashflowRecord & Record<string, unknown>;

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function liveRowToCashflowRecord(row: NovaPulseLiveLedgerRow): CashflowRecord {
  return liveLedgerRowToCashflowRecord(row);
}

function stripPiiSentinel(value: string): string {
  return value.replaceAll(PII_SENTINEL, '');
}

export function DrilldownModal() {
  const wb = useWorkbench();
  const {
    activeDrilldown,
    closeDrilldown,
    role,
    askAi,
    dataset,
    departmentOptions,
    effectivePermissions,
    route,
    departmentDetailReturnRoute,
    personDetailReturnRoute,
    clientDetailReturnRoute,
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
    maskName,
    maskProject,
    maskContract,
    maskText,
    formatCompactCurrency,
    formatCurrency,
    formatDate,
    getCategoryLabel,
    getDepartmentLabel,
  } = useI18n();

  const latestDay = useMemo(
    () =>
      dataset.meta.latestBusinessDay ||
      dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
      '',
    [dataset.meta.availableDates, dataset.meta.latestBusinessDay],
  );

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [liveFallbackResult, setLiveFallbackResult] =
    useState<NovaPulseDrilldownQueryResult | null>(null);
  const [liveLoading, setLiveLoading] = useState<boolean>(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [drilldownSession, setDrilldownSession] = useState<{
    query: typeof activeDrilldown;
    seq: number;
  }>({ query: activeDrilldown, seq: activeDrilldown ? 1 : 0 });

  if (drilldownSession.query !== activeDrilldown) {
    setDrilldownSession({
      query: activeDrilldown,
      seq: activeDrilldown ? drilldownSession.seq + 1 : drilldownSession.seq,
    });
    setSearchQuery(activeDrilldown?.filters?.search ?? '');
    if (!activeDrilldown) {
      setLiveFallbackResult(null);
      setLiveError(null);
    }
  }

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isDenied =
    isAuthzPending ||
    detailScope === 'denied' ||
    !canDrilldown ||
    (liveFallbackResult?.allowed === false &&
      liveFallbackResult?.deniedReason !== 'slice_unavailable');

  const activeVariablePageId = useMemo(
    () =>
      route === 'department-detail'
        ? resolveDetailParentRoute(route, departmentDetailReturnRoute, effectivePermissions)
        : route === 'person-detail'
          ? resolveDetailParentRoute(route, personDetailReturnRoute, effectivePermissions)
          : route === 'client-detail'
            ? resolveDetailParentRoute(route, clientDetailReturnRoute, effectivePermissions)
            : route === 'project-detail'
              ? resolveDetailParentRoute(route, undefined, effectivePermissions)
              : route,
    [
      clientDetailReturnRoute,
      departmentDetailReturnRoute,
      effectivePermissions,
      personDetailReturnRoute,
      route,
    ],
  );

  const variableScope = useMemo(
    () => parseVariableScope(effectivePermissions, activeVariablePageId),
    [activeVariablePageId, effectivePermissions],
  );
  const variableAllowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, activeVariablePageId),
    [activeVariablePageId, departmentOptions, effectivePermissions],
  );

  const allowedDepts = useMemo<DepartmentKey[]>(() => {
    let base: DepartmentKey[];
    if (effectiveAuthzReady) {
      if (allowedDetailDeptKeys.length > 0) {
        base = [...allowedDetailDeptKeys];
      } else if (detailScope === 'all') {
        base = dataset.departments.map((d) => d.departmentKey);
      } else {
        base = [];
      }
    } else {
      base = getAllowedDepartments(role, dataset);
    }
    if (!variableScope.isWildcard && variableAllowedL1Keys.length > 0) {
      const varSet = new Set(variableAllowedL1Keys);
      return base.filter((k) => varSet.has(k));
    }
    return base;
  }, [
    allowedDetailDeptKeys,
    dataset,
    detailScope,
    effectiveAuthzReady,
    role,
    variableAllowedL1Keys,
    variableScope.isWildcard,
  ]);

  const formatRecordDeptLabel = useCallback(
    (deptKey: string, fallbackName?: string) => {
      if (deptKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key) {
        return locale === 'zh'
          ? NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh
          : NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn;
      }
      const resolved = getDepartmentLabel(deptKey as DepartmentKey | 'all');
      if (resolved && resolved !== deptKey) {
        return resolved;
      }
      return fallbackName || resolved || deptKey;
    },
    [getDepartmentLabel, locale],
  );

  const scopedFilters = useMemo<DrilldownFilterState>(() => {
    if (!activeDrilldown) {
      return {};
    }
    const incoming = activeDrilldown.filters ?? {};
    const requestedDept = incoming.departmentKey ?? 'all';
    const allowedDeptOpts = allowedDepts.map((k) => ({ value: k, label: k }));
    const clampedDept = clampDepartmentScope(
      requestedDept,
      allowedDeptOpts,
      effectivePermissions,
      activeVariablePageId,
    );

    return {
      departmentKey: clampedDept,
      date: incoming.date,
      startDate: incoming.startDate,
      endDate: incoming.endDate,
      month: incoming.month,
      direction: incoming.direction ?? 'all',
      categoryKey: incoming.categoryKey ?? 'all',
      subCategory: incoming.subCategory,
      contractNo: incoming.contractNo,
      owner: incoming.owner,
      subDept: incoming.subDept,
      includePeriodExpense: allowPeriodExpenseDetail
        ? (incoming.includePeriodExpense ?? false)
        : false,
      riskKey: incoming.riskKey ?? 'all',
    };
  }, [
    activeDrilldown,
    activeVariablePageId,
    allowPeriodExpenseDetail,
    allowedDepts,
    effectivePermissions,
  ]);

  const activeFallbackView = analytics.wave2Ready
    ? NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail
    : NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily;
  const shouldUseDuckDbFallback =
    Boolean(activeDrilldown) &&
    !isDenied &&
    dataset.records.length === 0 &&
    (analytics.wave1Ready || analytics.wave2Ready) &&
    analytics.loadedSlices.includes(activeFallbackView);

  const duckDbSearchRaw = privacyMask ? '' : searchQuery;
  const { runDrilldownSearch } = analytics;

  useEffect(() => {
    if (!shouldUseDuckDbFallback) {
      setLiveFallbackResult(null);
      setLiveLoading(false);
      setLiveError(null);
      return undefined;
    }

    let cancelled = false;
    setLiveLoading(true);
    setLiveError(null);

    const mappedDirection =
      scopedFilters.direction === 'inflow'
        ? 'INFLOW'
        : scopedFilters.direction === 'outflow'
          ? 'OUTFLOW'
          : undefined;

    const skipRedundantScopedDeptFilter =
      detailScope === 'scoped' &&
      allowedDetailDeptKeys.length === 1 &&
      scopedFilters.departmentKey === allowedDetailDeptKeys[0];

    const mappedDept =
      !skipRedundantScopedDeptFilter &&
      scopedFilters.departmentKey &&
      scopedFilters.departmentKey !== 'all'
        ? formatRecordDeptLabel(scopedFilters.departmentKey)
        : undefined;

    void runDrilldownSearch({
      searchRaw: duckDbSearchRaw,
      direction: mappedDirection,
      dept: mappedDept,
      contractNo: scopedFilters.contractNo,
      includePeriodExpense: allowPeriodExpenseDetail
        ? scopedFilters.includePeriodExpense
        : false,
      limit: 200,
      viewName: activeFallbackView,
    })
      .then((res) => {
        if (cancelled) return;
        setLiveFallbackResult(res);
        setLiveLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLiveError(err instanceof Error ? err.message : String(err));
        setLiveLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeFallbackView,
    allowPeriodExpenseDetail,
    allowedDetailDeptKeys,
    detailScope,
    duckDbSearchRaw,
    formatRecordDeptLabel,
    runDrilldownSearch,
    scopedFilters.contractNo,
    scopedFilters.departmentKey,
    scopedFilters.direction,
    scopedFilters.includePeriodExpense,
    shouldUseDuckDbFallback,
  ]);

  const queryResult = useMemo(() => {
    if (!activeDrilldown || isDenied) {
      return {
        rows: [] as TableRow[],
        inflowCny: 0,
        outflowCny: 0,
        inTransitCny: 0,
        netCny: 0,
      };
    }

    const baseRecords: CashflowRecord[] =
      dataset.records.length > 0
        ? dataset.records
        : (liveFallbackResult?.rows ?? []).map(liveRowToCashflowRecord);

    const allowedSet = new Set(allowedDepts);
    const includePeriod =
      allowPeriodExpenseDetail && scopedFilters.includePeriodExpense === true;
    const canViewRdPool =
      includePeriod &&
      (variableScope.isWildcard ||
        variableScope.allowedL1Set.has('rd_period_pool') ||
        variableScope.allowedL1Set.has('rd_source_org')) &&
      (!scopedFilters.departmentKey ||
        scopedFilters.departmentKey === 'all' ||
        scopedFilters.departmentKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key);

    const rawSearch = searchQuery.trim().toLowerCase();
    const tokens = rawSearch ? rawSearch.split(/\s+/).filter(Boolean) : [];

    let inflowCny = 0;
    let outflowCny = 0;
    let inTransitCny = 0;
    const matched: TableRow[] = [];

    for (const rec of baseRecords) {
      if (scopedFilters.date && rec.date !== scopedFilters.date) continue;
      if (!scopedFilters.date) {
        if (scopedFilters.startDate && (!rec.date || rec.date < scopedFilters.startDate)) continue;
        if (scopedFilters.endDate && (!rec.date || rec.date > scopedFilters.endDate)) continue;
      }
      if (scopedFilters.month && scopedFilters.month !== 'all' && rec.month !== scopedFilters.month) {
        continue;
      }
      if (rec.departmentKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key) {
        if (
          !canViewRdPool ||
          !isL2SubDeptAllowed(
            rec.ownerL2DeptName || rec.l2DeptName || '',
            NOVAPULSE_PERIOD_EXPENSE_POOL.key,
            effectivePermissions,
            { pageId: activeVariablePageId },
          )
        ) {
          continue;
        }
      } else {
        if (!variableScope.isWildcard && !variableScope.allowedL1Set.has(rec.departmentKey)) {
          continue;
        }
        if (
          !variableScope.isWildcard &&
          variableScope.hasL2Restrictions &&
          !isL2SubDeptAllowed(
            rec.ownerL2DeptName || rec.l2DeptName || '',
            rec.departmentKey,
            effectivePermissions,
            { pageId: activeVariablePageId },
          )
        ) {
          continue;
        }
        if (
          detailScope === 'scoped' &&
          allowedSet.size > 0 &&
          !allowedSet.has(rec.departmentKey)
        ) {
          continue;
        }
      }
      if (!includePeriod && rec.isPeriodExpense) continue;
      if (!isRecordAllowedByDataSource(rec, effectivePermissions)) continue;
      if (
        scopedFilters.departmentKey &&
        scopedFilters.departmentKey !== 'all' &&
        rec.departmentKey !== scopedFilters.departmentKey
      ) {
        continue;
      }
      if (
        scopedFilters.direction &&
        scopedFilters.direction !== 'all' &&
        rec.direction !== scopedFilters.direction
      ) {
        continue;
      }
      if (
        scopedFilters.categoryKey &&
        scopedFilters.categoryKey !== 'all' &&
        rec.categoryKey !== scopedFilters.categoryKey
      ) {
        continue;
      }
      if (scopedFilters.subCategory && rec.subCategory !== scopedFilters.subCategory) {
        continue;
      }
      if (scopedFilters.contractNo && rec.contractNo !== scopedFilters.contractNo) {
        continue;
      }
      if (scopedFilters.owner && rec.owner !== scopedFilters.owner) {
        continue;
      }
      if (scopedFilters.subDept) {
        const recSub = (rec.ownerL2DeptName || rec.l2DeptName || '').trim() || '未标注';
        if (recSub !== scopedFilters.subDept) continue;
      }
      if (
        scopedFilters.riskKey &&
        scopedFilters.riskKey !== 'all' &&
        rec.riskKey !== scopedFilters.riskKey
      ) {
        continue;
      }

      if (tokens.length > 0) {
        const statusLabel =
          (t.drilldown.statuses as Record<string, string>)[rec.statusKey] ?? rec.statusKey;
        const deptLabel = formatRecordDeptLabel(rec.departmentKey, rec.attributionDept);
        const catLabel = getCategoryLabel(rec.categoryKey);
        const searchableParts = privacyMask
          ? [
              rec.date,
              formatDate(rec.date),
              deptLabel,
              catLabel,
              rec.subCategory ?? '',
              rec.projectName ? stripPiiSentinel(maskProject(rec.projectName)) : '',
              rec.counterparty ? stripPiiSentinel(maskProject(rec.counterparty)) : '',
              rec.owner ? stripPiiSentinel(maskName(rec.owner)) : '',
              stripPiiSentinel(
                formatCurrency(
                  rec.direction === 'outflow' ? -rec.amountCny : rec.amountCny,
                  { signed: rec.direction !== 'in_transit', decimals: 2 },
                ),
              ),
              statusLabel,
            ]
          : [
              rec.id,
              rec.docNo ?? '',
              rec.date,
              rec.month,
              rec.departmentKey,
              deptLabel,
              rec.categoryKey,
              catLabel,
              rec.subCategory ?? '',
              rec.contractNo ?? '',
              rec.projectName ?? '',
              rec.counterparty ?? '',
              rec.owner ?? '',
              rec.ownerL2DeptName ?? '',
              rec.l2DeptName ?? '',
              rec.costCenter ?? '',
              statusLabel,
              rec.riskLabel ?? '',
              String(rec.amountCny),
              String(Math.round(rec.amountCny)),
              Math.round(rec.amountCny).toLocaleString('en-US'),
              rec.notes ?? '',
              rec.sourceTable,
              rec.isPeriodExpense ? '期间费用 period expense' : '',
            ];
        const haystack = searchableParts.join(' ').toLowerCase();
        if (!tokens.every((tok) => haystack.includes(tok))) {
          continue;
        }
      }

      matched.push(rec as TableRow);
      if (rec.direction === 'inflow') inflowCny += rec.amountCny;
      else if (rec.direction === 'outflow') outflowCny += rec.amountCny;
      else if (rec.direction === 'in_transit') inTransitCny += rec.amountCny;
    }

    return {
      rows: matched,
      inflowCny,
      outflowCny,
      inTransitCny,
      netCny: inflowCny - outflowCny,
    };
  }, [
    activeDrilldown,
    activeVariablePageId,
    allowPeriodExpenseDetail,
    allowedDepts,
    dataset.records,
    detailScope,
    effectivePermissions,
    formatCurrency,
    formatDate,
    formatRecordDeptLabel,
    getCategoryLabel,
    isDenied,
    liveFallbackResult,
    maskName,
    maskProject,
    privacyMask,
    scopedFilters,
    searchQuery,
    t.drilldown.statuses,
    variableScope,
  ]);

  const defaultSort = useMemo<SortState>(() => {
    const s = activeDrilldown?.defaultSort;
    if (!s) return { key: 'amountCny', direction: 'desc' };
    return { key: s.field, direction: s.dir };
  }, [activeDrilldown]);

  const handleExportCsv = useCallback(
    ({ rows }: DrilldownExportPayload<TableRow>) => {
      if (isDenied || rows.length === 0) return;

      const headers = [
        'ID',
        t.drilldown.columns.date,
        t.drilldown.columns.department,
        t.drilldown.columns.category,
        t.drilldown.columns.subCategory,
        t.drilldown.contractNo,
        t.drilldown.columns.project,
        t.drilldown.columns.counterparty,
        t.drilldown.columns.owner,
        t.drilldown.directionLabel,
        t.drilldown.columns.amount,
        t.drilldown.columns.status,
        t.drilldown.sourceTable,
      ];
      const lines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map((r) => {
          const statusText =
            (t.drilldown.statuses as Record<string, string>)[r.statusKey] ?? r.statusKey;
          return [
            r.docNo || r.id,
            r.date,
            formatRecordDeptLabel(r.departmentKey, r.attributionDept),
            getCategoryLabel(r.categoryKey),
            r.subCategory ?? '',
            r.contractNo ? stripPiiSentinel(maskContract(r.contractNo)) : '',
            r.projectName ? stripPiiSentinel(maskProject(r.projectName)) : '',
            r.counterparty ? stripPiiSentinel(maskProject(r.counterparty)) : '',
            r.owner ? stripPiiSentinel(maskName(r.owner)) : '',
            t.directions[r.direction],
            privacyMask
              ? stripPiiSentinel(obfuscateMoney(r.amountCny.toFixed(2), true))
              : r.amountCny.toFixed(2),
            statusText,
            r.sourceTable,
          ]
            .map(escapeCsvCell)
            .join(',');
        }),
      ];
      const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const rangeSlug =
        scopedFilters.startDate && scopedFilters.endDate
          ? `${scopedFilters.startDate}_${scopedFilters.endDate}`
          : scopedFilters.startDate || scopedFilters.endDate || '';
      const scopeSlug =
        scopedFilters.date || rangeSlug || scopedFilters.month || latestDay || 'records';
      link.download = `cashflow-drilldown-${scopeSlug}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    },
    [
      formatRecordDeptLabel,
      getCategoryLabel,
      isDenied,
      latestDay,
      maskContract,
      maskName,
      maskProject,
      privacyMask,
      scopedFilters.date,
      scopedFilters.endDate,
      scopedFilters.month,
      scopedFilters.startDate,
      t,
    ],
  );

  const title = activeDrilldown
    ? locale === 'zh'
      ? activeDrilldown.titleZh
      : activeDrilldown.titleEn
    : t.drilldown.titleDefault;

  const maskedTitle = maskText(title);

  const columns = useMemo<DrilldownColumn<TableRow>[]>(
    () => [
      {
        key: 'date',
        label: t.drilldown.columns.date,
        sortable: true,
        defaultSortDirection: 'desc',
        width: 112,
        render: (_, row) => (
          <span className={styles.dateCell} title={row.date}>
            {formatDate(row.date)}
          </span>
        ),
      },
      {
        key: 'departmentKey',
        label: t.drilldown.columns.department,
        sortable: true,
        width: 120,
        entityRelation: novapulseEntityRelation('department', {
          keyField: 'departmentKey',
        }),
        entitySourceContext: route,
        sortValue: (row) => formatRecordDeptLabel(row.departmentKey, row.attributionDept),
        render: (_, row) => {
          const label = formatRecordDeptLabel(row.departmentKey, row.attributionDept);
          return (
            <EntityRelationValue
              entityType="department"
              entityId={row.departmentKey}
              label={label}
              sourceContext={route}
              title={privacyMask ? label : row.costCenter ? `${label} · ${row.costCenter}` : label}
              plainClassName={styles.singleLineCell}
            />
          );
        },
      },
      {
        key: 'categoryKey',
        label: t.drilldown.columns.category,
        sortable: true,
        width: 136,
        sortValue: (row) => getCategoryLabel(row.categoryKey),
        render: (_, row) => {
          const cat = getCategoryLabel(row.categoryKey);
          return (
            <span
              className={styles.singleLineCell}
              title={row.subCategory ? `${cat} · ${row.subCategory}` : cat}
            >
              {cat}
            </span>
          );
        },
      },
      {
        key: 'projectName',
        label: t.drilldown.columns.project,
        primary: true,
        sortable: true,
        width: 210,
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'projectName',
        }),
        entitySourceContext: route,
        sortValue: (row) => {
          const primary = row.projectName || row.counterparty || '';
          return privacyMask ? stripPiiSentinel(maskProject(primary)) : primary;
        },
        render: (_, row) => {
          const primary = row.projectName || row.counterparty || '-';
          if (!row.projectName && !row.counterparty) {
            return <span className={styles.singleLineCell}>-</span>;
          }
          const safeLabel = privacyMask ? stripPiiSentinel(maskProject(primary)) : primary;
          const safeTitle = privacyMask
            ? undefined
            : [row.contractNo, row.projectName, row.counterparty]
                .filter(Boolean)
                .join(' · ') || primary;
          return (
            <EntityRelationValue
              entityType="project"
              entityId={row.contractNo}
              label={safeLabel}
              sourceContext={route}
              title={safeTitle}
              plainClassName={styles.singleLineCell}
            >
              <ProjectField name={primary} />
            </EntityRelationValue>
          );
        },
      },
      {
        key: 'counterparty',
        label: t.drilldown.columns.counterparty,
        sortable: true,
        width: 148,
        entityRelation: novapulseEntityRelation('client', {
          keyField: 'counterparty',
        }),
        entitySourceContext: route,
        sortValue: (row) =>
          privacyMask && row.counterparty
            ? stripPiiSentinel(maskProject(row.counterparty))
            : row.counterparty || '',
        render: (_, row) =>
          row.counterparty ? (
            <EntityRelationValue
              entityType="client"
              entityId={row.counterparty}
              label={
                privacyMask
                  ? stripPiiSentinel(maskProject(row.counterparty))
                  : row.counterparty
              }
              sourceContext={route}
              plainClassName={styles.singleLineMuted}
            >
              <ProjectField name={row.counterparty} />
            </EntityRelationValue>
          ) : (
            <span className={styles.singleLineMuted}>-</span>
          ),
      },
      {
        key: 'owner',
        label: t.drilldown.columns.owner,
        sortable: true,
        width: 96,
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'owner',
        }),
        entitySourceContext: route,
        sortValue: (row) =>
          privacyMask && row.owner
            ? stripPiiSentinel(maskName(row.owner))
            : row.owner || '',
        render: (_, row) =>
          row.owner ? (
            <EntityRelationValue
              entityType="person"
              entityId={row.owner}
              label={privacyMask ? stripPiiSentinel(maskName(row.owner)) : row.owner}
              sourceContext={route}
              plainClassName={styles.singleLineCell}
            >
              <PersonField name={row.owner} userId={row.userId} showAvatar />
            </EntityRelationValue>
          ) : (
            <span className={styles.singleLineCell}>-</span>
          ),
      },
      {
        key: 'amountCny',
        label: t.drilldown.columns.amount,
        sortable: true,
        numeric: true,
        defaultSortDirection: 'desc',
        width: 128,
        sortValue: (row) => {
          if (!privacyMask) return row.amountCny;
          const signedVal = row.direction === 'outflow' ? -row.amountCny : row.amountCny;
          const rendered = stripPiiSentinel(
            formatCurrency(signedVal, {
              signed: row.direction !== 'in_transit',
              decimals: 2,
            }),
          );
          return Number(rendered.replace(/[^0-9.-]/g, '')) || 0;
        },
        render: (_, row) => {
          const signedVal =
            row.direction === 'outflow' ? -row.amountCny : row.amountCny;
          const toneClass =
            row.direction === 'inflow'
              ? styles.statPositive
              : row.direction === 'outflow'
                ? styles.statNegative
                : styles.statAccent;
          return (
            <span className={`${styles.amountCell} ${toneClass}`}>
              <Money
                value={signedVal}
                compact={false}
                signed={row.direction !== 'in_transit'}
                decimals={2}
              />
            </span>
          );
        },
      },
      {
        key: 'statusKey',
        label: t.drilldown.columns.status,
        sortable: true,
        width: 148,
        sortValue: (row) =>
          (t.drilldown.statuses as Record<string, string>)[row.statusKey] ?? row.statusKey,
        render: (_, row) => {
          const label =
            (t.drilldown.statuses as Record<string, string>)[row.statusKey] ??
            row.statusKey;
          const tone =
            row.riskKey === 'high'
              ? 'danger'
              : row.riskKey === 'watch'
                ? 'warning'
                : row.direction === 'inflow'
                  ? 'success'
                  : row.direction === 'in_transit'
                    ? 'warning'
                    : 'neutral';
          return (
            <div className={styles.statusCell}>
              <Badge size="sm" tone={tone} dot>
                {label}
              </Badge>
              {row.isPeriodExpense && (
                <Badge size="sm" tone="info">
                  {t.drilldown.periodExpense}
                </Badge>
              )}
            </div>
          );
        },
      },
    ],
    [
      formatCurrency,
      formatDate,
      formatRecordDeptLabel,
      getCategoryLabel,
      maskName,
      maskProject,
      privacyMask,
      route,
      t,
    ],
  );

  const activeSummary = isDenied
    ? {
        count: 0,
        inflowCny: 0,
        outflowCny: 0,
        inTransitCny: 0,
        netCny: 0,
      }
    : {
        count: queryResult.rows.length,
        inflowCny: queryResult.inflowCny,
        outflowCny: queryResult.outflowCny,
        inTransitCny: queryResult.inTransitCny,
        netCny: queryResult.netCny,
      };

  const rangeLabel =
    scopedFilters.startDate && scopedFilters.endDate
      ? `${scopedFilters.startDate} ~ ${scopedFilters.endDate}`
      : scopedFilters.startDate || scopedFilters.endDate || '';
  const scopeDateLabel =
    scopedFilters.date || rangeLabel || scopedFilters.month || latestDay || '';

  const defaultCashflowSummaryHeader = (
    <div className={styles.summaryStrip} data-testid="cashflow-drilldown-summary">
      <div className={styles.summaryStats}>
        <div className={styles.statItem}>
          <span className={styles.statLabel}>{t.drilldown.recordsCount}</span>
          <span className={styles.statValue}>
            {activeSummary.count.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US')}
          </span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statLabel}>{t.directions.inflow}</span>
          <span className={`${styles.statValue} ${styles.statPositive}`}>
            {formatCompactCurrency(activeSummary.inflowCny, { signed: true })}
          </span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statLabel}>{t.directions.outflow}</span>
          <span className={`${styles.statValue} ${styles.statNegative}`}>
            {formatCompactCurrency(-activeSummary.outflowCny)}
          </span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statLabel}>{t.kpi.netCashflow}</span>
          <span
            className={`${styles.statValue} ${
              activeSummary.netCny >= 0 ? styles.statPositive : styles.statNegative
            }`}
          >
            {formatCompactCurrency(activeSummary.netCny, { signed: true })}
          </span>
        </div>
        {activeSummary.inTransitCny > 0 && (
          <div className={styles.statItem}>
            <span className={styles.statLabel}>{t.directions.in_transit}</span>
            <span className={`${styles.statValue} ${styles.statAccent}`}>
              {formatCompactCurrency(activeSummary.inTransitCny)}
            </span>
          </div>
        )}
      </div>

      <div className={styles.summaryMeta}>
        {scopeDateLabel && (
          <span className={styles.dateScopeLabel}>{scopeDateLabel}</span>
        )}
        {!isDenied &&
          (AI_FEATURES_ENABLED ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const scopePhrase = scopeDateLabel ? `${scopeDateLabel} ` : '';
                const summaryPrompt =
                  locale === 'zh'
                    ? `帮我解读 ${scopePhrase}明细「${maskedTitle}」（共 ${activeSummary.count} 条，回款 ${formatCompactCurrency(activeSummary.inflowCny)}，支出 ${formatCompactCurrency(activeSummary.outflowCny)}）并给出分析结论。`
                    : `Summarize the ${scopePhrase}drilldown "${maskedTitle}" (${activeSummary.count} rows, inflow ${formatCompactCurrency(activeSummary.inflowCny)}, outflow ${formatCompactCurrency(activeSummary.outflowCny)}).`;
                closeDrilldown();
                askAi(summaryPrompt);
              }}
            >
              <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
              {t.drilldown.askAi}
            </Button>
          ) : (
            <Tooltip
              content={locale === 'zh' ? 'AI 助手（暂未启用）' : 'AI Assistant (Disabled)'}
              side="top"
            >
              <span
                tabIndex={0}
                style={{ display: 'inline-flex', cursor: 'not-allowed' }}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  disabled
                  aria-disabled="true"
                  data-ai-disabled="true"
                  aria-label={
                    locale === 'zh' ? 'AI 助手（暂未启用）' : 'AI Assistant (Disabled)'
                  }
                  style={{ pointerEvents: 'none' }}
                  onClick={undefined}
                >
                  <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t.drilldown.askAi}
                </Button>
              </span>
            </Tooltip>
          ))}
      </div>
    </div>
  );

  const modalLabels = useMemo<DrilldownModalLabels>(
    () => ({
      close: locale === 'zh' ? '关闭弹窗' : 'Close dialog',
      searchLabel: locale === 'zh' ? '快速搜索' : 'Quick search',
      searchPlaceholder: t.drilldown.searchPlaceholder,
      sortButton: t.displayMenu.sortBy,
      sortDirectionLabel: t.displayMenu.sortBy,
      sortAscending: t.displayMenu.sortAsc,
      sortDescending: t.displayMenu.sortDesc,
      columnsButton: t.displayMenu.columns,
      columnsMenuTitle: t.displayMenu.columns,
      showAllColumns: t.displayMenu.showAllFields,
      exportCsv: t.drilldown.exportCsv,
      clearSearch: locale === 'zh' ? '清空搜索' : 'Clear search',
      loadingTitle: t.drilldown.queryRunning,
      loadingDescription: '',
      errorTitle: t.drilldown.queryFailed,
      emptyTitle: t.drilldown.noRecords,
      emptyDescription:
        locale === 'zh'
          ? '当前没有可查看的明细记录。'
          : 'No detail records available for the current view.',
      emptySearchDescription:
        locale === 'zh'
          ? '未匹配到符合关键词的明细记录，可尝试调整或清空搜索词。'
          : 'No records match your search query. Try adjusting or clearing the search.',
      paginationSummary: (shown, total) =>
        locale === 'zh'
          ? `当前显示前 ${shown} 条，共匹配 ${total} 条记录`
          : `Showing ${shown} of ${total} matching records`,
      loadMore: (batch) =>
        locale === 'zh' ? `再加载 ${batch} 条` : `Load ${batch} more`,
      showAll: t.drilldown.showAll,
    }),
    [locale, t],
  );

  return (
    <PlatformDrilldownModal<TableRow>
      open={Boolean(activeDrilldown)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeDrilldown();
      }}
      title={maskedTitle}
      customHeader={activeDrilldown?.customHeader ?? defaultCashflowSummaryHeader}
      rows={queryResult.rows}
      columns={columns}
      rowKey="id"
      defaultSort={defaultSort}
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      disableClientSearch
      resetKey={drilldownSession.seq}
      pageSize={PAGE_BATCH}
      loading={liveLoading}
      error={liveError}
      disabled={isDenied}
      emptyState={
        isDenied
          ? {
              title: t.drilldown.noRecords,
              description:
                locale === 'zh'
                  ? '当前没有可查看的明细记录。'
                  : 'No detail records available for the current view.',
            }
          : undefined
      }
      onExport={handleExportCsv}
      onBeforeEntityNavigate={closeDrilldown}
      itemName={
        locale === 'zh'
          ? { one: '条明细', other: '条明细' }
          : { one: 'record', other: 'records' }
      }
      labels={modalLabels}
    />
  );
}
