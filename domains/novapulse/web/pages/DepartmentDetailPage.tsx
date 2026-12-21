import { useEffect, useMemo, useState } from 'react';
import { Building2 } from 'lucide-react';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge, type BadgeColor, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import {
  LineChart,
  type LineChartDatum,
  type LineChartSeries,
} from '@local-bi/ui-kit/arc/line-chart/line-chart.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl, { type Segment } from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import {
  SortableDataTable,
  type DataColumn,
} from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { SplitBar, type SplitSegment } from '@local-bi/ui-kit/arc/split-bar/split-bar.tsx';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import {
  ContractField,
  Money,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import {
  getDepartmentDetail,
  getProjectStatusMeta,
  makeL2DepartmentKey,
} from '../data/selectors.ts';
import type { CashflowDirection } from '../data/types.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import styles from './DepartmentDetailPage.module.css';

type DepartmentDetailTab = 'trend' | 'projects' | 'members' | 'ledger';
type DepartmentDetailData = NonNullable<ReturnType<typeof getDepartmentDetail>>;

type DeptProjectRow = DepartmentDetailData['projects'][number] &
  Record<string, unknown> & {
    statusLabel: string;
    statusToneKey: string;
  };

type DeptMemberRow = DepartmentDetailData['members'][number] &
  Record<string, unknown> & {
    subDeptLabel: string;
    rolesLabel: string;
  };

type DeptLedgerRow = DepartmentDetailData['recentRecords'][number] &
  Record<string, unknown> & {
    directionLabel: string;
    categoryLabel: string;
    matchedClientKey: string | null;
  };

function getRoleBadgeColor(role: string): BadgeColor | undefined {
  if (role === 'delivery_pm') return 'sky';
  if (role === 'account_manager') return 'teal';
  if (role === 'rd_staff') return 'violet';
  return undefined;
}

function getStatusBadgeProps(tone: string): { color?: BadgeColor; tone?: BadgeTone } {
  if (tone === 'sky' || tone === 'teal' || tone === 'violet' || tone === 'rose') {
    return { color: tone };
  }
  if (tone === 'green') return { tone: 'success' };
  if (tone === 'amber') return { tone: 'warning' };
  return { tone: 'neutral' };
}

function getDirectionBadgeProps(direction: CashflowDirection): { color?: BadgeColor; tone?: BadgeTone } {
  if (direction === 'inflow') return { tone: 'success' };
  if (direction === 'in_transit') return { color: 'sky' };
  return { color: 'rose' };
}

export function DepartmentDetailPage() {
  const wb = useWorkbench();
  const {
    selectedDepartmentKey,
    departmentDetailReturnRoute,
    closeDepartmentDetail,
    resolveDirectoryUser,
    dataset,
    effectivePermissions,
    locationSearch,
    setRouteQueryParams,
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
    formatCompactCurrency,
    formatMonth,
    getCategoryLabel,
  } = useI18n();
  const isZh = locale === 'zh';

  const parseDeptDetailTab = (search: string): DepartmentDetailTab => {
    const raw = new URLSearchParams(search).get('tab')?.trim().toLowerCase();
    if (raw === 'projects' || raw === 'members' || raw === 'ledger' || raw === 'trend') {
      return raw;
    }
    return 'trend';
  };

  const [tabState, setTabState] = useState<{ key: string | null; tab: DepartmentDetailTab }>(() => ({
    key: selectedDepartmentKey,
    tab: parseDeptDetailTab(locationSearch),
  }));
  const activeTab: DepartmentDetailTab =
    tabState.key === selectedDepartmentKey ? tabState.tab : parseDeptDetailTab(locationSearch);

  useEffect(() => {
    const urlTab = parseDeptDetailTab(locationSearch);
    setTabState((prev) =>
      prev.key === selectedDepartmentKey && prev.tab === urlTab
        ? prev
        : { key: selectedDepartmentKey, tab: urlTab },
    );
  }, [locationSearch, selectedDepartmentKey]);

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isRecordsDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const recordsAllowedSet = useMemo(
    () => new Set(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );

  const authorizedDataset = useMemo(() => {
    const base =
      dataset.records.length > 0 || dataset.projects.length > 0
        ? dataset
        : scopeDatasetByVariableScope(
            analytics.dataset,
            effectivePermissions,
            'department-detail',
          );
    if (isRecordsDenied) {
      return { ...base, records: [] };
    }
    if (effectiveAuthzReady || effectivePermissions) {
      return {
        ...base,
        records: base.records.filter((rec) => {
          if (
            effectiveAuthzReady &&
            detailScope === 'scoped' &&
            rec.departmentKey !== 'rd_period_pool' &&
            recordsAllowedSet.size > 0 &&
            !recordsAllowedSet.has(rec.departmentKey)
          ) {
            return false;
          }
          if (effectiveAuthzReady && !allowPeriodExpenseDetail && rec.isPeriodExpense) {
            return false;
          }
          return isRecordAllowedByDataSource(rec, effectivePermissions);
        }),
      };
    }
    return base;
  }, [
    allowPeriodExpenseDetail,
    analytics.dataset,
    dataset,
    detailScope,
    effectiveAuthzReady,
    effectivePermissions,
    isRecordsDenied,
    recordsAllowedSet,
  ]);

  const detail = useMemo(() => {
    if (!selectedDepartmentKey) return null;
    return getDepartmentDetail(selectedDepartmentKey, authorizedDataset);
  }, [authorizedDataset, selectedDepartmentKey]);

  const clientKeyLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of authorizedDataset.projects) {
      const client = p.client?.trim();
      if (!client) continue;
      const lower = client.toLowerCase();
      if (!map.has(lower)) {
        map.set(lower, client);
      }
    }
    return map;
  }, [authorizedDataset.projects]);

  const monthlyChart = useMemo<{
    series: LineChartSeries[];
    data: LineChartDatum[];
    hasData: boolean;
  }>(() => {
    if (!detail || detail.monthlyTrend.length === 0) {
      return { series: [], data: [], hasData: false };
    }

    const hasData = detail.monthlyTrend.some(
      (pt) => pt.inflowCny !== 0 || pt.spendCny !== 0 || pt.netCashflowCny !== 0,
    );

    const series: LineChartSeries[] = [
      {
        key: 'inflow',
        label: t.departmentDetailPage.kpis.inflow,
        color: 'var(--series-1)',
        area: true,
      },
      {
        key: 'spend',
        label: t.departmentDetailPage.kpis.spend,
        color: 'var(--series-2)',
      },
      {
        key: 'net',
        label: t.departmentDetailPage.kpis.netCashflow,
        color: 'var(--series-3)',
        dashed: true,
      },
    ];

    const data: LineChartDatum[] = detail.monthlyTrend.map((pt) => ({
      key: pt.month,
      label: formatMonth(pt.month),
      axisLabel: isZh ? pt.labelZh : pt.labelEn,
      values: {
        inflow: pt.inflowCny,
        spend: pt.spendCny,
        net: pt.netCashflowCny,
      },
    }));

    return { series, data, hasData };
  }, [detail, formatMonth, isZh, t.departmentDetailPage.kpis]);

  const spendMixSplitSegments = useMemo<SplitSegment[]>(() => {
    if (!detail) return [];
    return detail.spendMix
      .filter((item) => item.amountCny > 0)
      .map((item) => ({
        id: item.categoryKey,
        label: getCategoryLabel(item.categoryKey),
        value: item.amountCny,
      }));
  }, [detail, getCategoryLabel]);

  const spendMixTotal = useMemo(
    () => (detail ? detail.spendMix.reduce((sum, item) => sum + item.amountCny, 0) : 0),
    [detail],
  );

  const projectRows = useMemo<DeptProjectRow[]>(() => {
    if (!detail) return [];
    return detail.projects
      .filter((proj) => isProjectAllowedByDataSource(proj, effectivePermissions))
      .map((proj) => {
        const statusMeta = getProjectStatusMeta(proj.feishuStatusKey || proj.statusLabelZh);
        return {
          ...proj,
          statusLabel: isZh ? statusMeta.labelZh : statusMeta.labelEn,
          statusToneKey: statusMeta.tone,
        };
      });
  }, [detail, effectivePermissions, isZh]);

  const projectColumns = useMemo<DataColumn<DeptProjectRow>[]>(
    () => [
      {
        key: 'contractNo',
        label: isZh ? '合同编号' : 'Contract No',
        sortable: true,
        render: (val) => (
          <EntityRelationValue
            entityType="project"
            entityId={String(val || '')}
            label={String(val || '')}
            className={styles.numCell}
          >
            <ContractField code={String(val || '')} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'name',
        label: isZh ? '项目名称' : 'Project',
        sortable: true,
        render: (_, proj) => (
          <EntityRelationValue
            entityType="project"
            entityId={proj.contractNo}
            label={proj.name}
          >
            <ProjectField name={proj.name} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'client',
        label: isZh ? '客户名称' : 'Client',
        sortable: true,
        render: (_, proj) =>
          proj.client?.trim() ? (
            <EntityRelationValue
              entityType="client"
              entityId={proj.client.trim()}
              label={proj.client.trim()}
              sourceContext={departmentDetailReturnRoute}
            >
              <ProjectField name={proj.client} />
            </EntityRelationValue>
          ) : (
            <span className={styles.cellText}>—</span>
          ),
      },
      {
        key: 'salesOwner',
        label: t.departmentDetailPage.accountManagersLabel,
        sortable: true,
        render: (_, proj) =>
          proj.salesOwner?.trim() ? (
            <EntityRelationValue
              entityType="person"
              entityId={proj.salesOwner.trim()}
              label={proj.salesOwner.trim()}
              sourceContext={departmentDetailReturnRoute}
            >
              <PersonField
                name={proj.salesOwner}
                userId={proj.salesOwnerUserId}
                showAvatar
              />
            </EntityRelationValue>
          ) : (
            <span className={styles.cellText}>—</span>
          ),
      },
      {
        key: 'pm',
        label: t.departmentDetailPage.deliveryPmsLabel,
        sortable: true,
        render: (_, proj) =>
          proj.pm?.trim() ? (
            <EntityRelationValue
              entityType="person"
              entityId={proj.pm.trim()}
              label={proj.pm.trim()}
              sourceContext={departmentDetailReturnRoute}
            >
              <PersonField name={proj.pm} userId={proj.pmUserId} showAvatar />
            </EntityRelationValue>
          ) : (
            <span className={styles.cellText}>—</span>
          ),
      },
      {
        key: 'contractAmountCny',
        label: t.projectsPage.contractAmount,
        sortable: true,
        numeric: true,
        render: (val) => <Money value={Number(val)} />,
      },
      {
        key: 'actualCollectionCny',
        label: t.projectsPage.collected,
        sortable: true,
        numeric: true,
        render: (val) => <Money value={Number(val)} />,
      },
      {
        key: 'statusLabel',
        label: isZh ? '状态' : 'Status',
        sortable: true,
        render: (_, proj) => {
          const badgeProps = getStatusBadgeProps(proj.statusToneKey);
          return (
            <Badge size="sm" pill dot {...badgeProps}>
              {proj.statusLabel}
            </Badge>
          );
        },
      },
    ],
    [
      departmentDetailReturnRoute,
      isZh,
      t.departmentDetailPage.accountManagersLabel,
      t.departmentDetailPage.deliveryPmsLabel,
      t.projectsPage.collected,
      t.projectsPage.contractAmount,
    ],
  );

  const memberRows = useMemo<DeptMemberRow[]>(() => {
    if (!detail) return [];
    const parentLabel = isZh ? detail.nameZh : detail.nameEn;
    return detail.members.map((m) => {
      const l2 = m.l2DeptName?.trim();
      const orgDisplay =
        l2 && l2 !== '未标注' && l2 !== parentLabel
          ? `${parentLabel} / ${l2}`
          : l2 && l2 !== '未标注'
            ? l2
            : parentLabel;
      return {
        ...m,
        subDeptLabel: orgDisplay,
        rolesLabel: m.roles.map((r) => t.personDetailPage.roleTags[r]).join(' · '),
      };
    });
  }, [detail, isZh, t.personDetailPage.roleTags]);

  const memberColumns = useMemo<DataColumn<DeptMemberRow>[]>(
    () => [
      {
        key: 'displayName',
        label: isZh ? '成员' : 'Member',
        sortable: true,
        render: (_, member) => (
          <EntityRelationValue
            entityType="person"
            entityId={member.key}
            label={member.displayName}
            sourceContext={departmentDetailReturnRoute}
          >
            <PersonField name={member.displayName} userId={member.userId} showAvatar />
          </EntityRelationValue>
        ),
      },
      {
        key: 'subDeptLabel',
        label: isZh ? '组织' : 'Organization',
        sortable: true,
        render: (_, member) =>
          member.l2DeptName?.trim() && member.l2DeptName.trim() !== '未标注' ? (
            <EntityRelationValue
              entityType="department"
              entityId={makeL2DepartmentKey(
                member.l2DeptName!,
                detail?.departmentKey ?? member.departmentKey,
              )}
              label={member.subDeptLabel}
              sourceContext={departmentDetailReturnRoute}
            />
          ) : (
            <span className={styles.cellText}>{member.subDeptLabel}</span>
          ),
      },
      {
        key: 'rolesLabel',
        label: t.personDetailPage.rolesLabel,
        sortable: true,
        render: (_, member) => (
          <span className={styles.roleBadgesCell}>
            {member.roles.map((r) => (
              <Badge key={r} size="sm" pill color={getRoleBadgeColor(r)} tone="neutral">
                {t.personDetailPage.roleTags[r]}
              </Badge>
            ))}
          </span>
        ),
      },
      {
        key: 'projectCount',
        label: t.departmentDetailPage.memberProjectsLabel,
        sortable: true,
        numeric: true,
        render: (val) => <span className={styles.numCell}>{Number(val)}</span>,
      },
      {
        key: 'totalCostCny',
        label: t.departmentDetailPage.memberCostLabel,
        sortable: true,
        numeric: true,
        render: (val) => <Money value={Number(val)} compact={false} />,
      },
    ],
    [
      departmentDetailReturnRoute,
      detail?.departmentKey,
      isZh,
      t.departmentDetailPage.memberCostLabel,
      t.departmentDetailPage.memberProjectsLabel,
      t.personDetailPage.roleTags,
      t.personDetailPage.rolesLabel,
    ],
  );

  const ledgerRows = useMemo<DeptLedgerRow[]>(() => {
    if (!detail) return [];
    return detail.recentRecords.map((rec) => {
      const cp = rec.counterparty?.trim() ?? '';
      const matchedClientKey = cp ? (clientKeyLookup.get(cp.toLowerCase()) ?? null) : null;
      return {
        ...rec,
        directionLabel: t.directions[rec.direction],
        categoryLabel: getCategoryLabel(rec.categoryKey),
        matchedClientKey,
      };
    });
  }, [clientKeyLookup, detail, getCategoryLabel, t.directions]);

  const ledgerColumns = useMemo<DataColumn<DeptLedgerRow>[]>(
    () => [
      {
        key: 'date',
        label: t.drilldown.columns.date,
        sortable: true,
        render: (val) => <span className={styles.numCell}>{String(val)}</span>,
      },
      {
        key: 'directionLabel',
        label: t.drilldown.directionLabel,
        sortable: true,
        render: (_, rec) => {
          const badgeProps = getDirectionBadgeProps(rec.direction);
          return (
            <Badge size="sm" pill {...badgeProps}>
              {rec.directionLabel}
            </Badge>
          );
        },
      },
      {
        key: 'categoryLabel',
        label: t.drilldown.columns.category,
        sortable: true,
      },
      {
        key: 'projectName',
        label: t.drilldown.columns.project,
        sortable: true,
        render: (_, rec) => (
          <EntityRelationValue
            entityType="project"
            entityId={rec.contractNo}
            label={rec.projectName || rec.contractNo || ''}
            title={
              rec.contractNo && rec.projectName
                ? `${rec.projectName} (${rec.contractNo})`
                : rec.projectName || rec.contractNo || '—'
            }
            plainClassName={styles.cellText}
          >
            {rec.projectName ? (
              <ProjectField name={rec.projectName} />
            ) : rec.contractNo ? (
              <ContractField code={rec.contractNo} />
            ) : (
              '—'
            )}
          </EntityRelationValue>
        ),
      },
      {
        key: 'counterparty',
        label: t.drilldown.columns.counterparty,
        sortable: true,
        render: (_, rec) => {
          const cp = rec.counterparty?.trim();
          if (!cp) return <span className={styles.cellText}>—</span>;
          return (
            <EntityRelationValue
              entityType="client"
              entityId={rec.matchedClientKey ?? cp}
              label={cp}
              sourceContext={departmentDetailReturnRoute}
              plainClassName={styles.cellText}
            >
              <ProjectField name={cp} />
            </EntityRelationValue>
          );
        },
      },
      {
        key: 'owner',
        label: t.drilldown.columns.owner,
        sortable: true,
        render: (_, rec) =>
          rec.owner?.trim() ? (
            <EntityRelationValue
              entityType="person"
              entityId={rec.owner.trim()}
              label={rec.owner.trim()}
              sourceContext={departmentDetailReturnRoute}
            >
              <PersonField name={rec.owner} userId={rec.userId} showAvatar />
            </EntityRelationValue>
          ) : (
            <span className={styles.cellText}>—</span>
          ),
      },
      {
        key: 'amountCny',
        label: t.drilldown.columns.amount,
        sortable: true,
        numeric: true,
        render: (val) => <Money value={Number(val)} compact={false} />,
      },
    ],
    [
      departmentDetailReturnRoute,
      t.drilldown.columns.amount,
      t.drilldown.columns.category,
      t.drilldown.columns.counterparty,
      t.drilldown.columns.date,
      t.drilldown.columns.owner,
      t.drilldown.columns.project,
      t.drilldown.directionLabel,
    ],
  );

  const subViewTabs = useMemo<Segment[]>(
    () => [
      {
        value: 'trend',
        label: t.departmentDetailPage.tabs.overview,
      },
      {
        value: 'projects',
        label: t.departmentDetailPage.tabs.projects,
        accessory: (
          <span className={styles.segCount}>{detail?.projects.length ?? 0}</span>
        ),
      },
      {
        value: 'members',
        label: t.departmentDetailPage.tabs.members,
        accessory: (
          <span className={styles.segCount}>{detail?.members.length ?? 0}</span>
        ),
      },
      {
        value: 'ledger',
        label: t.departmentDetailPage.tabs.records,
        accessory: (
          <span className={styles.segCount}>{ledgerRows.length}</span>
        ),
      },
    ],
    [
      detail?.members.length,
      detail?.projects.length,
      ledgerRows.length,
      t.departmentDetailPage.tabs,
    ],
  );

  if (!detail) {
    return (
      <div className={styles.page} data-testid="department-detail-page">
        <div className={styles.notFoundWrap}>
          <EmptyState
            icon={<Building2 size={22} strokeWidth={1.75} />}
            title={t.departmentDetailPage.notFoundTitle}
            action={
              <Button variant="primary" size="sm" onClick={closeDepartmentDetail}>
                {departmentDetailReturnRoute === 'dept-table'
                  ? locale === 'zh'
                    ? '返回部门数据表'
                    : 'Back to Departments Table'
                  : t.departmentDetailPage.notFoundAction}
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const deptDisplayName = isZh ? detail.nameZh : detail.nameEn;
  const parentOrgDisplay = (isZh ? detail.parentOrgZh : detail.parentOrgEn)?.trim();
  const levelLabel =
    detail.level === 1
      ? t.departmentDetailPage.levelPrimary
      : detail.level === 2
        ? t.departmentDetailPage.levelSub
        : isZh
          ? `${detail.level}级部门`
          : `Level ${detail.level}`;
  const isDeptRecordsWithheld =
    isRecordsDenied ||
    (effectiveAuthzReady &&
      detailScope === 'scoped' &&
      recordsAllowedSet.size > 0 &&
      detail.departmentKey !== 'rd_period_pool' &&
      !recordsAllowedSet.has(detail.departmentKey));
  const isL2RecordsWithheld = detail.level >= 2 && isDeptRecordsWithheld;
  const isPeriodExpenseWithheld =
    detail.level >= 2 &&
    (isL2RecordsWithheld || (effectiveAuthzReady && !allowPeriodExpenseDetail));
  const netTone = isL2RecordsWithheld
    ? 'muted'
    : detail.kpis.netCashflowCny > 0
      ? 'success'
      : detail.kpis.netCashflowCny < 0
        ? 'danger'
        : undefined;

  return (
    <div className={styles.page} data-testid="department-detail-page">
      <div className={styles.layout}>
        <div className={styles.mainCol}>
          <header className={styles.docHeader}>
            <div className={styles.docHeaderRow}>
              <div className={styles.deptIconBox} aria-hidden="true">
                <Building2 size={20} strokeWidth={1.75} />
              </div>
              <div className={styles.docHeaderBody}>
                <div className={styles.deptTitleRow}>
                  <h2 className={styles.deptTitle}>{deptDisplayName}</h2>
                  <Badge size="sm" pill tone={detail.level === 1 ? 'neutral' : undefined} color={detail.level >= 2 ? 'sky' : undefined}>
                    {levelLabel}
                  </Badge>
                </div>
                <div className={styles.metaStrip}>
                  {detail.parentDept && (
                    <>
                      <span className={styles.metaText}>
                        {t.departmentDetailPage.parentDeptLabel}:
                      </span>
                      <EntityRelationValue
                        entityType="department"
                        entityId={detail.parentDept.key}
                        label={isZh ? detail.parentDept.nameZh : detail.parentDept.nameEn}
                        sourceContext={departmentDetailReturnRoute}
                        linkClassName={styles.metaLinkBtn}
                        plainClassName={styles.metaText}
                      />
                      <span className={styles.metaSep} aria-hidden="true">
                        ·
                      </span>
                    </>
                  )}
                  {parentOrgDisplay && (
                    <>
                      <span className={styles.metaText}>
                        {t.departmentDetailPage.parentOrgLabel}: {parentOrgDisplay}
                      </span>
                      <span className={styles.metaSep} aria-hidden="true">
                        ·
                      </span>
                    </>
                  )}
                  <span className={styles.metaText}>
                    {t.departmentDetailPage.costCenterCodeLabel}: {detail.costCenterCode || '—'}
                  </span>
                </div>
              </div>
            </div>
          </header>

          <section
            className={styles.metricsBand}
            data-testid="department-detail-kpis"
            aria-label={isZh ? '部门经营与费用指标' : 'Department financial KPIs'}
          >
            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>
                {t.departmentDetailPage.kpis.inflow}
              </span>
              <span
                className={styles.metricValue}
                data-tone={isL2RecordsWithheld ? 'muted' : undefined}
              >
                {isL2RecordsWithheld ? '—' : <Money value={detail.kpis.inflowCny} />}
              </span>
              {!isL2RecordsWithheld && (
                <span className={styles.metricSub}>
                  <Money value={detail.kpis.inflowCny} compact={false} />
                </span>
              )}
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>
                {t.departmentDetailPage.kpis.spend}
              </span>
              <span
                className={styles.metricValue}
                data-tone={isL2RecordsWithheld ? 'muted' : undefined}
              >
                {isL2RecordsWithheld ? '—' : <Money value={detail.kpis.spendCny} />}
              </span>
              {!isL2RecordsWithheld && (
                <span className={styles.metricSub}>
                  <Money value={detail.kpis.spendCny} compact={false} />
                </span>
              )}
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>
                {t.departmentDetailPage.kpis.netCashflow}
              </span>
              <span className={styles.metricValue} data-tone={netTone}>
                {isL2RecordsWithheld ? (
                  '—'
                ) : (
                  <Money value={detail.kpis.netCashflowCny} signed />
                )}
              </span>
              {!isL2RecordsWithheld && (
                <span className={styles.metricSub}>
                  <Money value={detail.kpis.netCashflowCny} compact={false} signed />
                </span>
              )}
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>
                {t.departmentDetailPage.kpis.periodExpense}
              </span>
              <span
                className={styles.metricValue}
                data-tone={isPeriodExpenseWithheld ? 'muted' : undefined}
              >
                {isPeriodExpenseWithheld ? (
                  '—'
                ) : (
                  <Money value={detail.kpis.periodExpenseCny} />
                )}
              </span>
              {!isPeriodExpenseWithheld && (
                <span className={styles.metricSub}>
                  <Money value={detail.kpis.periodExpenseCny} compact={false} />
                </span>
              )}
            </div>
          </section>

          <section
            className={styles.subViewSection}
            aria-label={isZh ? '部门明细视图' : 'Department details'}
          >
            <div className={styles.subViewTabsBar} data-testid="department-detail-tabs">
              <SegmentedControl
                label={isZh ? '部门子视图' : 'Department sub-view'}
                options={subViewTabs}
                value={activeTab}
                onValueChange={(next) => {
                  const nextTab = next as DepartmentDetailTab;
                  setTabState({
                    key: selectedDepartmentKey,
                    tab: nextTab,
                  });
                  setRouteQueryParams(
                    { tab: nextTab === 'trend' ? null : nextTab },
                    { route: 'department-detail' },
                  );
                }}
              />
            </div>

            {activeTab === 'trend' && (
              <div className={styles.tabPanel}>
                <section className={styles.section}>
                  <div className={styles.sectionHead}>
                    <h2 className={styles.sectionTitle}>
                      {t.departmentDetailPage.monthlyTrendTitle}
                    </h2>
                    <span className={styles.sectionMeta}>
                      {detail.monthlyTrend.length > 0
                        ? detail.monthlyTrend.length === 1
                          ? formatMonth(detail.monthlyTrend[0]!.month)
                          : `${formatMonth(detail.monthlyTrend[0]!.month)} – ${formatMonth(
                              detail.monthlyTrend[detail.monthlyTrend.length - 1]!.month,
                            )}`
                        : ''}
                    </span>
                  </div>

                  {!monthlyChart.hasData ? (
                    <div className={styles.tabEmpty}>
                      <EmptyState title={t.departmentDetailPage.noRecordsEmpty} />
                    </div>
                  ) : (
                    <div className={styles.chartBlock} data-bi-panel="true">
                      <LineChart
                        data={monthlyChart.data}
                        series={monthlyChart.series}
                        label={t.departmentDetailPage.monthlyTrendTitle}
                        categoryLabel={isZh ? '月份' : 'Month'}
                        height={216}
                        curve="smooth"
                        legend
                        formatTick={(v) => formatCompactCurrency(v)}
                        formatValue={(v) => formatCompactCurrency(v)}
                      />
                    </div>
                  )}
                </section>

                <section className={styles.section}>
                  <div className={styles.sectionHead}>
                    <h2 className={styles.sectionTitle}>
                      {t.departmentDetailPage.spendMixTitle}
                    </h2>
                    <span className={styles.sectionMeta}>
                      <Money value={spendMixTotal} compact={false} />
                    </span>
                  </div>

                  {detail.spendMix.length === 0 ? (
                    <div className={styles.tabEmpty}>
                      <EmptyState title={t.departmentDetailPage.noRecordsEmpty} />
                    </div>
                  ) : (
                    <div className={styles.costBlock} data-bi-panel="true">
                      {spendMixSplitSegments.length > 0 && (
                        <SplitBar
                          segments={spendMixSplitSegments}
                          totalLabel={t.departmentDetailPage.kpis.spend}
                          locale={isZh ? 'zh-CN' : 'en-US'}
                          format={{
                            style: 'currency',
                            currency: 'CNY',
                            maximumFractionDigits: 0,
                          }}
                          legend={false}
                          masked={privacyMask}
                        />
                      )}
                      <div className={styles.costRows}>
                        {detail.spendMix.map((item, idx) => (
                          <div key={item.categoryKey} className={styles.costRow}>
                            <span className={styles.costName}>
                              {getCategoryLabel(item.categoryKey)}
                            </span>
                            <div className={styles.costTrack} aria-hidden="true">
                              <div
                                className={styles.costFill}
                                data-idx={idx % 8}
                                style={{ width: `${Math.min(100, item.sharePct)}%` }}
                              />
                            </div>
                            <span className={styles.costAmount}>
                              <Money value={item.amountCny} compact={false} />
                            </span>
                            <span className={styles.costShare}>
                              {item.sharePct.toFixed(1)}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'projects' && (
              <div className={styles.tabPanel}>
                {projectRows.length === 0 ? (
                  <div className={styles.tabEmpty}>
                    <EmptyState title={t.departmentDetailPage.noProjectsEmpty} />
                  </div>
                ) : (
                  <SortableDataTable
                    rows={projectRows}
                    columns={projectColumns}
                    rowKey="contractNo"
                    caption={t.departmentDetailPage.projectsTitle}
                  />
                )}
              </div>
            )}

            {activeTab === 'members' && (
              <div className={styles.tabPanel}>
                {memberRows.length === 0 ? (
                  <div className={styles.tabEmpty}>
                    <EmptyState title={t.departmentDetailPage.noMembersEmpty} />
                  </div>
                ) : (
                  <SortableDataTable
                    rows={memberRows}
                    columns={memberColumns}
                    rowKey="key"
                    caption={t.departmentDetailPage.membersTitle}
                  />
                )}
              </div>
            )}

            {activeTab === 'ledger' && (
              <div className={styles.tabPanel}>
                {ledgerRows.length === 0 ? (
                  <div className={styles.tabEmpty}>
                    <EmptyState title={t.departmentDetailPage.noRecordsEmpty} />
                  </div>
                ) : (
                  <SortableDataTable
                    rows={ledgerRows}
                    columns={ledgerColumns}
                    rowKey="id"
                    caption={t.departmentDetailPage.recordsTitle}
                  />
                )}
              </div>
            )}
          </section>
        </div>

        <aside
          className={styles.aside}
          data-testid="department-detail-aside"
          aria-label={t.departmentDetailPage.costCenterAttrsTitle}
        >
          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>
              {t.departmentDetailPage.orgHierarchyTitle}
            </h2>

            {detail.parentDept && (
              <>
                <span className={styles.asideSubLabel}>
                  {t.departmentDetailPage.parentDeptLabel}
                </span>
                <ul className={styles.hierarchyList}>
                  <li>
                    <EntityRelationValue
                      entityType="department"
                      entityId={detail.parentDept.key}
                      label={isZh ? detail.parentDept.nameZh : detail.parentDept.nameEn}
                      sourceContext={departmentDetailReturnRoute}
                      variant="block"
                      className={styles.hierarchyBtn}
                    >
                      <span className={styles.hierarchyName}>
                        {isZh ? detail.parentDept.nameZh : detail.parentDept.nameEn}
                      </span>
                      <span className={styles.hierarchyMeta}>
                        {detail.parentDept.level === 1
                          ? t.departmentDetailPage.levelPrimary
                          : detail.parentDept.level === 2
                            ? t.departmentDetailPage.levelSub
                            : isZh
                              ? `${detail.parentDept.level}级部门`
                              : `Level ${detail.parentDept.level}`}
                      </span>
                    </EntityRelationValue>
                  </li>
                </ul>
              </>
            )}

            {(detail.level === 1 || detail.childDepts.length > 0) && (
              <>
                <span className={styles.asideSubLabel}>
                  {t.departmentDetailPage.childDeptsLabel}
                </span>
                {detail.childDepts.length === 0 ? (
                  <p className={styles.asideEmptyText}>
                    {t.departmentDetailPage.noChildDeptsEmpty}
                  </p>
                ) : (
                  <ScrollArea axis="vertical" className={styles.hierarchyScrollArea}>
                    <ul className={styles.hierarchyList}>
                      {detail.childDepts.map((child) => (
                        <li key={child.key}>
                          <EntityRelationValue
                            entityType="department"
                            entityId={child.key}
                            label={isZh ? child.nameZh : child.nameEn}
                            sourceContext={departmentDetailReturnRoute}
                            variant="block"
                            className={styles.hierarchyBtn}
                          >
                            <span className={styles.hierarchyName}>
                              {isZh ? child.nameZh : child.nameEn}
                            </span>
                            <span className={styles.hierarchyMeta}>
                              {isDeptRecordsWithheld ? '—' : <Money value={child.spendCny} />}
                              {' · '}
                              {child.memberCount}{' '}
                              {t.departmentDetailPage.kpis.memberCount}
                              {!isDeptRecordsWithheld && (
                                <>
                                  {' · '}
                                  {child.recordCount}{' '}
                                  {t.departmentDetailPage.kpis.txCount}
                                </>
                              )}
                            </span>
                          </EntityRelationValue>
                        </li>
                      ))}
                    </ul>
                  </ScrollArea>
                )}
              </>
            )}

            {detail.level >= 2 && detail.siblingDepts.length > 0 && (
              <>
                <span className={styles.asideSubLabel}>
                  {t.departmentDetailPage.siblingDeptsLabel}
                </span>
                <ScrollArea axis="vertical" className={styles.hierarchyScrollArea}>
                  <ul className={styles.hierarchyList}>
                    {detail.siblingDepts.map((sib) => (
                      <li key={sib.key}>
                        <EntityRelationValue
                          entityType="department"
                          entityId={sib.key}
                          label={isZh ? sib.nameZh : sib.nameEn}
                          sourceContext={departmentDetailReturnRoute}
                          variant="block"
                          className={styles.hierarchyBtn}
                        >
                          <span className={styles.hierarchyName}>
                            {isZh ? sib.nameZh : sib.nameEn}
                          </span>
                          <span className={styles.hierarchyMeta}>
                            {isDeptRecordsWithheld ? '—' : <Money value={sib.spendCny} />}
                            {' · '}
                            {sib.memberCount}{' '}
                            {t.departmentDetailPage.kpis.memberCount}
                          </span>
                        </EntityRelationValue>
                      </li>
                    ))}
                  </ul>
                </ScrollArea>
              </>
            )}
          </div>

          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>
              {t.departmentDetailPage.costCenterAttrsTitle}
            </h2>
            <dl className={styles.attrs}>
              <div className={styles.attr}>
                <dt>{t.departmentDetailPage.costCenterCodeLabel}</dt>
                <dd className={styles.numCell}>{detail.costCenterCode || '—'}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.departmentDetailPage.departmentLevelLabel}</dt>
                <dd>{levelLabel}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.departmentDetailPage.parentOrgLabel}</dt>
                <dd>{parentOrgDisplay || '—'}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.departmentDetailPage.kpis.projectCount}</dt>
                <dd className={styles.numCell}>{detail.kpis.projectCount}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.departmentDetailPage.kpis.memberCount}</dt>
                <dd className={styles.numCell}>{detail.kpis.memberCount}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.departmentDetailPage.kpis.txCount}</dt>
                <dd className={styles.numCell}>{detail.kpis.txCount}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.departmentDetailPage.kpis.inTransit}</dt>
                <dd className={styles.numCell}>
                  <Money value={detail.kpis.inTransitCny} />
                </dd>
              </div>
            </dl>
          </div>

          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>
              {t.departmentDetailPage.leadersTitle}
            </h2>
            {detail.leaders.length === 0 ? (
              <p className={styles.asideEmptyText}>
                {t.departmentDetailPage.noLeadersEmpty}
              </p>
            ) : (
              <ul className={styles.leaderList}>
                {detail.leaders.map((leader) => {
                  const dirUser = resolveDirectoryUser({
                    userId: leader.userId,
                    name: leader.displayName,
                  });
                  const roleLabel =
                    leader.role === 'account_manager'
                      ? t.departmentDetailPage.accountManagersLabel
                      : t.departmentDetailPage.deliveryPmsLabel;
                  return (
                    <li key={`${leader.role}:${leader.key}`}>
                      <EntityRelationValue
                        entityType="person"
                        entityId={leader.key}
                        label={leader.displayName}
                        sourceContext={departmentDetailReturnRoute}
                        variant="block"
                        className={styles.leaderBtn}
                      >
                        <Avatar
                          name={leader.displayName}
                          src={dirUser?.avatarUrl}
                          masked={privacyMask}
                          size="sm"
                        />
                        <span className={styles.leaderInfo}>
                          <span className={styles.leaderNameRow}>
                            <span
                              className={styles.leaderName}
                              data-pii={privacyMask ? 'person' : undefined}
                              title={privacyMask ? undefined : leader.displayName}
                            >
                              {maskName(leader.displayName)}
                            </span>
                            <Badge
                              size="sm"
                              pill
                              color={getRoleBadgeColor(leader.role)}
                              tone="neutral"
                            >
                              {roleLabel}
                            </Badge>
                          </span>
                          <span className={styles.leaderMeta}>
                            {leader.projectCount}{' '}
                            {t.departmentDetailPage.kpis.projectCount}
                            {' · '}
                            <Money value={leader.managedContractCny} />
                          </span>
                        </span>
                      </EntityRelationValue>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export default DepartmentDetailPage;
