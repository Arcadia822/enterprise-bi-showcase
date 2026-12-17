import { useEffect, useMemo, useState } from 'react';
import { Building2 } from 'lucide-react';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge, type BadgeColor, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl, { type Segment } from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import {
  SortableDataTable,
  type DataColumn,
} from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import {
  ContractField,
  Money,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import {
  hasDataSourceRestriction,
  indexRawCollectionsByContract,
  isDataSourceDeniedForUser,
  resolveProjectAuthorizedCollections,
} from '../data/clients-table-selector.ts';
import { getClientDetail, getProjectStatusMeta } from '../data/selectors.ts';
import type { ClientTeamMember } from '../data/types.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import styles from './ClientDetailPage.module.css';

type ClientDetailTab = 'projects' | 'collections';
type ClientDetailData = NonNullable<ReturnType<typeof getClientDetail>>;

type ClientProjectRow = ClientDetailData['projects'][number] &
  Record<string, unknown> & {
    departmentLabel: string;
    displayCollectedCny: number | null;
    collectionPct: number | null;
    statusLabel: string;
    statusBadgeTone: string;
  };

type ClientCollectionRow = ClientDetailData['collectionRecords'][number] &
  Record<string, unknown> & {
    directionLabel: string;
    departmentLabel: string;
    summaryText: string;
  };

function getStatusBadgeProps(tone: string): { color?: BadgeColor; tone?: BadgeTone } {
  if (tone === 'sky' || tone === 'teal' || tone === 'violet' || tone === 'rose') {
    return { color: tone };
  }
  if (tone === 'green') return { tone: 'success' };
  if (tone === 'amber') return { tone: 'warning' };
  return { tone: 'neutral' };
}

function getTeamRoleBadgeColor(role: ClientTeamMember['role']): BadgeColor {
  return role === 'delivery_pm' ? 'sky' : 'teal';
}

export function ClientDetailPage() {
  const wb = useWorkbench();
  const {
    selectedClientKey,
    clientDetailReturnRoute,
    closeClientDetail,
    resolveDirectoryUser,
    dataset,
    getDepartmentLabel,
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

  const { locale, t, privacyMask, maskName, maskText, maskTooltip, formatDate } = useI18n();
  const isZh = locale === 'zh';

  const parseClientDetailTab = (search: string): ClientDetailTab => {
    const raw = new URLSearchParams(search).get('tab')?.trim().toLowerCase();
    if (raw === 'collections' || raw === 'projects') {
      return raw;
    }
    return 'projects';
  };

  const [tabState, setTabState] = useState<{ key: string | null; tab: ClientDetailTab }>(() => ({
    key: selectedClientKey,
    tab: parseClientDetailTab(locationSearch),
  }));
  const activeTab =
    tabState.key === selectedClientKey ? tabState.tab : parseClientDetailTab(locationSearch);

  useEffect(() => {
    const urlTab = parseClientDetailTab(locationSearch);
    setTabState((prev) =>
      prev.key === selectedClientKey && prev.tab === urlTab
        ? prev
        : { key: selectedClientKey, tab: urlTab },
    );
  }, [locationSearch, selectedClientKey]);

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isRecordsDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const recordsAllowedSet = useMemo(
    () => new Set(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );

  const collectionsDenied = isDataSourceDeniedForUser(effectivePermissions, 'collections');
  const collectionsRestricted = hasDataSourceRestriction(effectivePermissions, 'collections');
  const spendRestricted =
    hasDataSourceRestriction(effectivePermissions, 'expenses') ||
    hasDataSourceRestriction(effectivePermissions, 'labor_cost');

  const authorizedBundle = useMemo(() => {
    const base =
      dataset.records.length > 0 || dataset.projects.length > 0
        ? dataset
        : scopeDatasetByVariableScope(analytics.dataset, effectivePermissions, 'client-detail');
    const rawCollectionsByContract = indexRawCollectionsByContract(base.records);
    const projectCollStatusById = new Map<string, 'full' | 'partial' | 'denied'>();

    const filteredProjects = base.projects
      .filter((proj) => isProjectAllowedByDataSource(proj, effectivePermissions))
      .map((proj) => {
        const projColl = resolveProjectAuthorizedCollections(
          proj,
          rawCollectionsByContract,
          effectivePermissions,
        );
        projectCollStatusById.set(proj.id, projColl.status);
        const sanitizedActualSpend = spendRestricted ? 0 : proj.actualSpendCny;
        const sanitizedAdvanceGap =
          spendRestricted || projColl.status !== 'full'
            ? 0
            : Math.round((sanitizedActualSpend - projColl.collectedCny + Number.EPSILON) * 100) /
              100;
        return {
          ...proj,
          actualCollectionCny: projColl.collectedCny,
          inTransitCollectionCny: projColl.inTransitCny,
          actualSpendCny: sanitizedActualSpend,
          advanceGapCny: sanitizedAdvanceGap,
        };
      });

    if (isRecordsDenied) {
      return {
        dataset: { ...base, projects: filteredProjects, records: [] },
        projectCollStatusById,
      };
    }
    if (effectiveAuthzReady || effectivePermissions) {
      return {
        dataset: {
          ...base,
          projects: filteredProjects,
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
        },
        projectCollStatusById,
      };
    }
    return {
      dataset: { ...base, projects: filteredProjects },
      projectCollStatusById,
    };
  }, [
    allowPeriodExpenseDetail,
    analytics.dataset,
    dataset,
    detailScope,
    effectiveAuthzReady,
    effectivePermissions,
    isRecordsDenied,
    recordsAllowedSet,
    spendRestricted,
  ]);

  const detail = useMemo(() => {
    if (!selectedClientKey) return null;
    return getClientDetail(selectedClientKey, authorizedBundle.dataset);
  }, [authorizedBundle.dataset, selectedClientKey]);

  const { collectionsHidden, collectionsPartiallyHidden } = useMemo(() => {
    if (collectionsDenied) {
      return { collectionsHidden: true, collectionsPartiallyHidden: false };
    }
    if (!collectionsRestricted || !detail) {
      return { collectionsHidden: false, collectionsPartiallyHidden: false };
    }
    let anyAllowed = false;
    let allFull = true;
    for (const proj of detail.projects) {
      const st = authorizedBundle.projectCollStatusById.get(proj.id) ?? 'denied';
      if (st !== 'denied') anyAllowed = true;
      if (st !== 'full') allFull = false;
    }
    if (!anyAllowed) {
      return { collectionsHidden: true, collectionsPartiallyHidden: false };
    }
    return { collectionsHidden: false, collectionsPartiallyHidden: !allFull };
  }, [authorizedBundle.projectCollStatusById, collectionsDenied, collectionsRestricted, detail]);

  const projectRows = useMemo<ClientProjectRow[]>(() => {
    if (!detail) return [];
    return detail.projects.map((proj) => {
      const statusMeta = getProjectStatusMeta(proj.feishuStatusKey || proj.statusLabelZh);
      const collStatus = authorizedBundle.projectCollStatusById.get(proj.id) ?? 'full';
      const displayCollectedCny = collStatus === 'denied' ? null : proj.actualCollectionCny;
      const collectionPct =
        collStatus === 'full' && proj.contractAmountCny > 0
          ? Math.round((proj.actualCollectionCny / proj.contractAmountCny) * 1000) / 10
          : collStatus === 'full'
            ? 0
            : null;
      return {
        ...proj,
        departmentLabel: getDepartmentLabel(proj.departmentKey),
        displayCollectedCny,
        collectionPct,
        statusLabel: isZh ? statusMeta.labelZh : statusMeta.labelEn,
        statusBadgeTone: statusMeta.tone,
      };
    });
  }, [authorizedBundle.projectCollStatusById, detail, getDepartmentLabel, isZh]);

  const projectColumns = useMemo<DataColumn<ClientProjectRow>[]>(
    () => [
      {
        key: 'name',
        label: isZh ? '项目名称' : 'Project',
        sortable: true,
        render: (_, proj) => (
          <EntityRelationValue
            entityType="project"
            entityId={proj.contractNo}
            label={proj.name}
            plainClassName={styles.cellText}
          >
            <ProjectField name={proj.name} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'contractNo',
        label: t.drilldown.contractNo,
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
        key: 'departmentLabel',
        label: t.drilldown.columns.department,
        sortable: true,
        render: (_, proj) => (
          <EntityRelationValue
            entityType="department"
            entityId={proj.departmentKey}
            label={proj.departmentLabel}
            sourceContext={clientDetailReturnRoute}
          />
        ),
      },
      {
        key: 'salesOwner',
        label: isZh ? '客户经理' : 'Account Mgr',
        sortable: true,
        render: (_, proj) =>
          proj.salesOwner.trim() ? (
            <EntityRelationValue
              entityType="person"
              entityId={proj.salesOwner}
              label={proj.salesOwner}
              sourceContext={clientDetailReturnRoute}
            >
              <PersonField name={proj.salesOwner} userId={proj.salesOwnerUserId} showAvatar />
            </EntityRelationValue>
          ) : (
            <span className={styles.cellText}>—</span>
          ),
      },
      {
        key: 'pm',
        label: isZh ? '交付经理' : 'Delivery PM',
        sortable: true,
        render: (_, proj) =>
          proj.pm.trim() ? (
            <EntityRelationValue
              entityType="person"
              entityId={proj.pm}
              label={proj.pm}
              sourceContext={clientDetailReturnRoute}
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
        key: 'displayCollectedCny',
        label: t.projectsPage.collected,
        sortable: true,
        numeric: true,
        render: (val) =>
          val !== null && val !== undefined ? (
            <Money value={Number(val)} />
          ) : (
            <span className={styles.numCell} data-testid="client-detail-project-collection-masked">
              —
            </span>
          ),
      },
      {
        key: 'collectionPct',
        label: t.clientDetailPage.kpis.collectionRate,
        sortable: true,
        numeric: true,
        render: (val) =>
          val !== null && val !== undefined ? (
            <span className={styles.numCell}>{Number(val).toFixed(1)}%</span>
          ) : (
            <span className={styles.numCell} data-testid="client-detail-project-collection-masked">
              —
            </span>
          ),
      },
      {
        key: 'statusLabel',
        label: t.drilldown.columns.status,
        sortable: true,
        render: (_, proj) => (
          <Badge size="sm" pill dot {...getStatusBadgeProps(proj.statusBadgeTone)}>
            {proj.statusLabel}
          </Badge>
        ),
      },
    ],
    [
      clientDetailReturnRoute,
      isZh,
      t.clientDetailPage.kpis.collectionRate,
      t.drilldown.columns.department,
      t.drilldown.columns.status,
      t.drilldown.contractNo,
      t.projectsPage.collected,
      t.projectsPage.contractAmount,
    ],
  );

  const collectionRows = useMemo<ClientCollectionRow[]>(() => {
    if (!detail) return [];
    return detail.collectionRecords.map((rec) => ({
      ...rec,
      directionLabel:
        rec.direction === 'inflow'
          ? t.drilldown.statuses.received
          : t.drilldown.statuses.in_transit,
      departmentLabel: getDepartmentLabel(rec.departmentKey),
      summaryText: rec.notes || rec.riskLabel || rec.subCategory || '—',
    }));
  }, [
    detail,
    getDepartmentLabel,
    t.drilldown.statuses.in_transit,
    t.drilldown.statuses.received,
  ]);

  const collectionColumns = useMemo<DataColumn<ClientCollectionRow>[]>(
    () => [
      {
        key: 'date',
        label: t.drilldown.columns.date,
        sortable: true,
        render: (val) => <span className={styles.numCell}>{String(val)}</span>,
      },
      {
        key: 'directionLabel',
        label: t.drilldown.columns.status,
        sortable: true,
        render: (_, rec) => (
          <Badge
            size="sm"
            pill
            dot
            tone={rec.direction === 'inflow' ? 'success' : 'warning'}
          >
            {rec.directionLabel}
          </Badge>
        ),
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
        key: 'departmentLabel',
        label: t.drilldown.columns.department,
        sortable: true,
        render: (_, rec) => (
          <EntityRelationValue
            entityType="department"
            entityId={rec.departmentKey}
            label={rec.departmentLabel}
            sourceContext={clientDetailReturnRoute}
          />
        ),
      },
      {
        key: 'owner',
        label: t.drilldown.columns.owner,
        sortable: true,
        render: (_, rec) =>
          rec.owner.trim() ? (
            <EntityRelationValue
              entityType="person"
              entityId={rec.owner}
              label={rec.owner}
              sourceContext={clientDetailReturnRoute}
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
      {
        key: 'summaryText',
        label: isZh ? '风险 / 备注' : 'Risk / Notes',
        sortable: true,
        render: (_, rec) => {
          const isHighRisk = rec.riskKey === 'high';
          const isWatch = rec.riskKey === 'watch';
          const riskText = isWatch ? t.risks.watch : t.risks.high;
          return (
            <span className={styles.notesWrap}>
              {(isHighRisk || isWatch) && (
                <Badge size="sm" pill tone={isHighRisk ? 'danger' : 'warning'}>
                  {riskText}
                </Badge>
              )}
              <span className={styles.notesCell} title={maskTooltip(rec.summaryText)}>
                {maskText(rec.summaryText)}
              </span>
            </span>
          );
        },
      },
    ],
    [
      clientDetailReturnRoute,
      isZh,
      maskText,
      maskTooltip,
      t.drilldown.columns.amount,
      t.drilldown.columns.date,
      t.drilldown.columns.department,
      t.drilldown.columns.owner,
      t.drilldown.columns.project,
      t.drilldown.columns.status,
      t.risks.high,
      t.risks.watch,
    ],
  );

  const subViewTabs = useMemo<Segment[]>(
    () => [
      {
        value: 'projects',
        label: t.clientDetailPage.tabs.projects,
        accessory: <span className={styles.segCount}>{projectRows.length}</span>,
      },
      {
        value: 'collections',
        label: t.clientDetailPage.tabs.collections,
        accessory: <span className={styles.segCount}>{collectionRows.length}</span>,
      },
    ],
    [
      collectionRows.length,
      projectRows.length,
      t.clientDetailPage.tabs.collections,
      t.clientDetailPage.tabs.projects,
    ],
  );

  if (!detail) {
    return (
      <div className={styles.page} data-testid="client-detail-page">
        <div className={styles.notFoundWrap}>
          <EmptyState
            icon={<Building2 size={22} strokeWidth={1.75} />}
            title={t.clientDetailPage.notFoundTitle}
            action={
              <Button variant="primary" size="sm" onClick={closeClientDetail}>
                {t.clientDetailPage.notFoundAction}
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const regionLabel = isZh ? detail.regionZh : detail.regionEn;
  const cityLabel = isZh ? detail.cityZh : detail.cityEn;

  const arAndRateHidden = collectionsHidden || collectionsPartiallyHidden;
  const collectionRateTone: 'success' | 'warning' | 'danger' | undefined = arAndRateHidden
    ? undefined
    : detail.kpis.collectionRatePct >= 80
      ? 'success'
      : detail.kpis.collectionRatePct < 40 && detail.kpis.riskProjectCount > 0
        ? 'danger'
        : detail.kpis.collectionRatePct < 40 || detail.kpis.riskProjectCount > 0
          ? 'warning'
          : undefined;

  const teamMembers = [...detail.accountManagers, ...detail.deliveryPms];

  return (
    <div className={styles.page} data-testid="client-detail-page">
      <div className={styles.layout}>
        <div className={styles.mainCol}>
          <header className={styles.docHeader}>
            <div className={styles.docHeaderRow}>
              <span className={styles.headerIcon} aria-hidden="true">
                <Building2 size={20} strokeWidth={1.75} />
              </span>
              <div className={styles.docHeaderBody}>
                <h2 className={styles.clientTitle} title={maskTooltip(detail.clientName)}>
                  <ProjectField name={detail.clientName} />
                </h2>
                <div className={styles.metaStrip}>
                  {regionLabel && (
                    <Badge size="sm" pill tone="neutral">
                      {regionLabel}
                    </Badge>
                  )}
                  {cityLabel && (
                    <>
                      {regionLabel && (
                        <span className={styles.metaSep} aria-hidden="true">
                          ·
                        </span>
                      )}
                      <Badge size="sm" pill tone="neutral">
                        {cityLabel}
                      </Badge>
                    </>
                  )}
                  {(regionLabel || cityLabel) && (
                    <span className={styles.metaSep} aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span className={styles.metaText}>
                    {detail.kpis.projectCount} {isZh ? '个合作项目' : 'projects'}
                  </span>
                  {(detail.firstProjectDate || detail.latestActivityDate) && (
                    <>
                      <span className={styles.metaSep} aria-hidden="true">
                        ·
                      </span>
                      <span className={styles.metaText}>
                        {detail.firstProjectDate ? formatDate(detail.firstProjectDate) : '—'} –{' '}
                        {detail.latestActivityDate ? formatDate(detail.latestActivityDate) : '—'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </header>

          <section
            className={styles.metricsBand}
            data-testid="client-detail-kpis"
            aria-label={isZh ? '客户合作核心指标' : 'Client financial KPIs'}
          >
            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{t.clientDetailPage.kpis.contractTotal}</span>
              <span className={styles.metricValue}>
                <Money value={detail.kpis.contractTotalCny} />
              </span>
              <span className={styles.metricSub}>
                <Money value={detail.kpis.contractTotalCny} compact={false} />
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{t.clientDetailPage.kpis.collected}</span>
              <span className={styles.metricValue}>
                {collectionsHidden ? (
                  <span data-testid="client-detail-collection-masked">—</span>
                ) : (
                  <Money value={detail.kpis.collectedCny} />
                )}
              </span>
              <span className={styles.metricSub}>
                {collectionsHidden ? '—' : <Money value={detail.kpis.collectedCny} compact={false} />}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{t.clientDetailPage.kpis.ar}</span>
              <span className={styles.metricValue}>
                {arAndRateHidden ? (
                  <span data-testid="client-detail-collection-masked">—</span>
                ) : (
                  <Money value={detail.kpis.arCny} />
                )}
              </span>
              <span className={styles.metricSub}>
                {t.clientDetailPage.kpis.inTransit}{' '}
                {collectionsHidden ? '—' : <Money value={detail.kpis.inTransitCny} />}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{t.clientDetailPage.kpis.collectionRate}</span>
              <span className={styles.metricValue} data-tone={collectionRateTone}>
                {arAndRateHidden ? (
                  <span data-testid="client-detail-collection-masked">—</span>
                ) : (
                  `${detail.kpis.collectionRatePct.toFixed(1)}%`
                )}
              </span>
              <span className={styles.metricSub}>
                {detail.kpis.activeProjectCount} {isZh ? '在手' : 'active'} ·{' '}
                {detail.kpis.riskProjectCount} {isZh ? '风险' : 'at-risk'}
              </span>
            </div>
          </section>

          <section
            className={styles.subViewSection}
            aria-label={isZh ? '客户项目与回款视图' : 'Client projects and collections'}
          >
            <div className={styles.subViewTabsBar} data-testid="client-detail-tabs">
              <SegmentedControl
                label={isZh ? '客户子视图' : 'Client sub-view'}
                options={subViewTabs}
                value={activeTab}
                onValueChange={(next) => {
                  const nextTab = next as ClientDetailTab;
                  setTabState({ key: selectedClientKey, tab: nextTab });
                  setRouteQueryParams(
                    { tab: nextTab === 'projects' ? null : nextTab },
                    { route: 'client-detail' },
                  );
                }}
              />
            </div>

            {activeTab === 'projects' && (
              <div className={styles.tabPanel}>
                {projectRows.length === 0 ? (
                  <div className={styles.tabEmpty}>
                    <EmptyState title={t.clientDetailPage.noProjectsEmpty} />
                  </div>
                ) : (
                  <SortableDataTable
                    rows={projectRows}
                    columns={projectColumns}
                    rowKey={(row) => row.id || row.contractNo || row.name}
                    caption={t.clientDetailPage.projectsTitle}
                  />
                )}
              </div>
            )}

            {activeTab === 'collections' && (
              <div className={styles.tabPanel}>
                {collectionRows.length === 0 ? (
                  <div className={styles.tabEmpty}>
                    <EmptyState title={t.clientDetailPage.noCollectionsEmpty} />
                  </div>
                ) : (
                  <SortableDataTable
                    rows={collectionRows}
                    columns={collectionColumns}
                    rowKey="id"
                    caption={t.clientDetailPage.collectionsTitle}
                  />
                )}
              </div>
            )}
          </section>
        </div>

        <aside
          className={styles.aside}
          data-testid="client-detail-aside"
          aria-label={t.clientDetailPage.clientAttrsTitle}
        >
          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>{t.clientDetailPage.clientAttrsTitle}</h2>
            <dl className={styles.attrs}>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.regionLabel}</dt>
                <dd>{regionLabel ?? '—'}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.cityLabel}</dt>
                <dd>{cityLabel ?? '—'}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.departmentsLabel}</dt>
                <dd>
                  {detail.departments.length === 0 ? (
                    '—'
                  ) : (
                    <ul className={styles.deptChipList}>
                      {detail.departments.map((dept) => {
                        const deptName = isZh ? dept.nameZh : dept.nameEn;
                        return (
                          <li key={dept.key}>
                            <EntityRelationValue
                              entityType="department"
                              entityId={dept.key}
                              label={deptName}
                              sourceContext={clientDetailReturnRoute}
                              variant="block"
                              className={styles.deptRowBtn}
                            >
                              <span className={styles.deptRowName}>{deptName}</span>
                              <span className={styles.deptRowCount}>
                                {dept.projectCount}
                                {isZh ? '个' : ''}
                              </span>
                            </EntityRelationValue>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>{t.clientDetailPage.teamTitle}</h2>
            {teamMembers.length === 0 ? (
              <p className={styles.asideEmpty}>{t.clientDetailPage.noTeamEmpty}</p>
            ) : (
              <ScrollArea axis="vertical" className={styles.teamScrollArea}>
                <ul className={styles.teamList}>
                  {teamMembers.map((member) => {
                    const resolved = resolveDirectoryUser({
                      userId: member.userId,
                      name: member.displayName,
                    });
                    return (
                      <li key={`${member.role}:${member.key}`}>
                        <EntityRelationValue
                          entityType="person"
                          entityId={member.key}
                          label={member.displayName}
                          sourceContext={clientDetailReturnRoute}
                          variant="block"
                          className={styles.teamBtn}
                        >
                          <Avatar
                            name={member.displayName}
                            src={resolved?.avatarUrl}
                            masked={privacyMask}
                            size="sm"
                            className={styles.teamAvatar}
                          />
                          <span className={styles.teamInfo}>
                            <span className={styles.teamHeader}>
                              <span
                                className={styles.teamName}
                                data-pii={privacyMask ? 'person' : undefined}
                              >
                                {maskName(member.displayName)}
                              </span>
                              <Badge
                                size="sm"
                                pill
                                color={getTeamRoleBadgeColor(member.role)}
                                tone="neutral"
                              >
                                {t.personDetailPage.roleTags[member.role]}
                              </Badge>
                            </span>
                            <span className={styles.teamMeta}>
                              {member.projectCount} {isZh ? '个项目' : 'projects'} ·{' '}
                              <Money value={member.contractCny} />
                            </span>
                          </span>
                        </EntityRelationValue>
                      </li>
                    );
                  })}
                </ul>
              </ScrollArea>
            )}
          </div>

          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>{t.clientDetailPage.cooperationSummaryTitle}</h2>
            <dl className={styles.attrs}>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.kpis.projectCount}</dt>
                <dd className={styles.numCell}>{detail.kpis.projectCount}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.kpis.activeProjects}</dt>
                <dd className={styles.numCell}>{detail.kpis.activeProjectCount}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.kpis.riskProjects}</dt>
                <dd className={styles.numCell}>{detail.kpis.riskProjectCount}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.kpis.inTransit}</dt>
                <dd className={styles.numCell}>
                  {collectionsHidden ? (
                    <span data-testid="client-detail-collection-masked">—</span>
                  ) : (
                    <Money value={detail.kpis.inTransitCny} />
                  )}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.kpis.actualSpend}</dt>
                <dd className={styles.numCell}>
                  {spendRestricted ? (
                    <span data-testid="client-detail-spend-masked">—</span>
                  ) : (
                    <Money value={detail.kpis.actualSpendCny} />
                  )}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.kpis.advanceGap}</dt>
                <dd className={styles.numCell}>
                  {spendRestricted || arAndRateHidden ? (
                    <span data-testid="client-detail-spend-masked">—</span>
                  ) : (
                    <Money value={detail.kpis.advanceGapCny} signed />
                  )}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.firstProjectDateLabel}</dt>
                <dd className={styles.numCell}>
                  {detail.firstProjectDate ? formatDate(detail.firstProjectDate) : '—'}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.clientDetailPage.latestActivityDateLabel}</dt>
                <dd className={styles.numCell}>
                  {detail.latestActivityDate ? formatDate(detail.latestActivityDate) : '—'}
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default ClientDetailPage;
