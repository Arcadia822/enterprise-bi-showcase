import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Star,
} from 'lucide-react';
import {
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  pruneFilterConditionsByPermissions,
  useWorkbench,
  type FavoriteQuickFilter,
  type FavoriteViewMode,
} from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import {
  enforceRequiredDeptConditions,
  getAllowedL1KeysFromScope,
  isBudgetReviewAllowedByDataSource,
  isL2SubDeptAllowed,
  isProjectAllowedByDataSource,
  parseVariableScope,
} from '../lib/permissions-scope.ts';
import { ContractField, PersonField, ProjectField } from '../components/workbench/SensitiveValue.tsx';
import {
  formatTaxonomyEnumLabel,
  resolveBudgetReviewStatus,
  resolveContractStatus,
  resolveOpportunityStatus,
  resolveProjectTag,
} from '../../contracts/domain-taxonomy.ts';
import {
  getAllowedDepartments,
  getProjectStatusMeta,
  getProjectsWithInlineMilestones,
  makeL2DepartmentKey,
} from '../data/selectors.ts';
import { navigateViaEntityRelation } from '../lib/entity-relations.ts';
import { buildNovaPulseOrgHierarchyNodes } from '../data/table-registry.ts';
import {
  ACTIVE_BITABLE_PROJECT_STATUSES,
  type DepartmentKey,
  type FeishuProjectStatusKey,
  type FeishuProjectStatusMeta,
  type ProjectInlineMilestone,
  type ProjectWithInlineMilestones,
} from '../data/types.ts';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  EntityRelationValue,
  useEntityRelationResolver,
} from '@local-bi/ui-kit/arc/entity-relation';
import { Popover, PopoverContent, PopoverTrigger } from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl, { type Segment } from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { Tooltip } from '@local-bi/ui-kit/arc/tooltip/tooltip.tsx';
import {
  evaluateFilterCondition,
  isOrgFilterOperator,
  resolveViewerOrgNodeIds,
  type FilterEvaluationContext,
} from '@local-bi/ui-kit/filters';
import type { OrgFieldGroupMeta } from '@local-bi/ui-kit/table-schema';
import {
  DisplayMenu,
  type DisplayColumnItem,
  type TableDensity,
} from '../components/workbench/DisplayMenu.tsx';
import {
  FilterBar,
  type ActiveFilterCondition,
  type FilterFieldDef,
} from '../components/workbench/FilterBar.tsx';
import {
  DEFAULT_PROJECT_VIEW_SETTINGS,
  buildCalendarCells,
  buildCalendarEventsByDate,
  buildProjectBuckets,
  buildTimelineDomain,
  getCalendarWeekdays,
  normalizeCalendarDateFieldId,
  normalizeCalendarDisplay,
  normalizeCalendarWeekStartsOn,
  normalizeKanbanFieldId,
  normalizeKanbanSummaryFieldIds,
  normalizeKanbanWipLimit,
  normalizeSummaryMetricIds,
  normalizeTimelineEndFieldId,
  normalizeTimelineFirstColumnFieldId,
  normalizeTimelineGroupFieldId,
  normalizeTimelineScale,
  normalizeTimelineStartFieldId,
  normalizeTimelineZoom,
  opaqueDomKey,
  resolveProjectTimelineSpan,
  stringArraysEqual,
  type CalendarDateFieldId,
  type CalendarDisplayMode,
  type CalendarWeekStartsOn,
  type KanbanGroupFieldId,
  type KanbanSummaryFieldId,
  type ProjectGroupBucket,
  type ProjectSummaryMetricId,
  type TimelineEndFieldId,
  type TimelineFirstColumnFieldId,
  type TimelineGroupFieldId,
  type TimelineScale,
  type TimelineStartFieldId,
  type TimelineZoom,
} from './projects-view-settings.ts';
import styles from './ProjectsPage.module.css';

const SUPPORTED_PROJECT_FILTER_FIELDS = new Set([
  'tags',
  'department',
  'stage',
  'status',
  'opportunityStatus',
  'contractStatus',
  'budgetReviewStatus',
  'isEarlyEntry',
  'pm',
  'salesOwner',
]);

type SortKey = 'name' | 'department' | 'stage' | 'contract' | 'budget' | 'collected' | 'spend' | 'advanceGap';
type ProjectGroupBy =
  | 'none'
  | 'stage'
  | 'department'
  | 'opportunityStatus'
  | 'contractStatus'
  | 'budgetReviewStatus'
  | 'pm';

type ProjectColId =
  | 'name'
  | 'contractNo'
  | 'client'
  | 'department'
  | 'stage'
  | 'opportunityStatus'
  | 'contractStatus'
  | 'budgetReviewStatus'
  | 'pm'
  | 'sales'
  | 'tags'
  | 'contract'
  | 'budget'
  | 'collected'
  | 'spend'
  | 'advanceGap'
  | 'milestone';

const DEFAULT_COLUMN_ORDER: ProjectColId[] = [
  'name',
  'contractNo',
  'client',
  'department',
  'stage',
  'opportunityStatus',
  'contractStatus',
  'budgetReviewStatus',
  'pm',
  'sales',
  'tags',
  'contract',
  'budget',
  'collected',
  'spend',
  'advanceGap',
  'milestone',
];

const DEFAULT_VISIBLE_COLUMNS: Record<ProjectColId, boolean> = {
  name: true,
  contractNo: true,
  client: true,
  department: true,
  stage: true,
  opportunityStatus: false,
  contractStatus: false,
  budgetReviewStatus: true,
  pm: true,
  sales: false,
  tags: false,
  contract: true,
  budget: true,
  collected: true,
  spend: true,
  advanceGap: true,
  milestone: true,
};

const PROJECTS_COL_WIDTHS_KEY = 'novapulse_bi:projects-col-widths-v2';

const DEFAULT_PROJECT_COL_WIDTHS: Record<ProjectColId, number> = {
  name: 300,
  contractNo: 124,
  client: 164,
  department: 128,
  stage: 124,
  opportunityStatus: 112,
  contractStatus: 116,
  budgetReviewStatus: 116,
  pm: 108,
  sales: 108,
  tags: 148,
  contract: 124,
  budget: 124,
  collected: 124,
  spend: 124,
  advanceGap: 124,
  milestone: 156,
};

function loadStoredColWidths<K extends string>(
  storageKey: string,
  defaults: Record<K, number>,
): Record<K, number> {
  if (typeof window === 'undefined') return { ...defaults };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...defaults };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next = { ...defaults };
    for (const key of Object.keys(defaults) as K[]) {
      const val = parsed[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 80 && val <= 720) {
        next[key] = Math.round(val);
      }
    }
    return next;
  } catch {
    return { ...defaults };
  }
}

function saveStoredColWidths<K extends string>(
  storageKey: string,
  widths: Record<K, number>,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(widths));
  } catch {}
}

function colWidthsEqual<K extends string>(
  a: Record<K, number>,
  b: Record<K, number>,
  keys: readonly K[],
): boolean {
  for (const k of keys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function shiftMonthStr(ym: string, delta: -1 | 1): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function normalizeColumnOrder(order?: string[]): ProjectColId[] {
  if (!order?.length) return DEFAULT_COLUMN_ORDER;
  const validSet = new Set<ProjectColId>(DEFAULT_COLUMN_ORDER);
  const restored = order.filter((id): id is ProjectColId => validSet.has(id as ProjectColId));
  for (const col of DEFAULT_COLUMN_ORDER) {
    if (!restored.includes(col)) restored.push(col);
  }
  return restored;
}

function normalizeConditions(conds: ActiveFilterCondition[] = []): string {
  return JSON.stringify(
    [...conds]
      .filter((c) => c.values.length > 0 || isOrgFilterOperator(c.operator))
      .map((c) => ({
        field: c.field,
        operator: c.operator,
        values: [...c.values].sort(),
      }))
      .sort((a, b) => a.field.localeCompare(b.field) || a.operator.localeCompare(b.operator)),
  );
}

function normalizeGroupBy(raw?: string): ProjectGroupBy {
  if (raw === 'status') return 'stage';
  const valid: readonly ProjectGroupBy[] = [
    'none',
    'stage',
    'department',
    'opportunityStatus',
    'contractStatus',
    'budgetReviewStatus',
    'pm',
  ];
  return valid.includes(raw as ProjectGroupBy) ? (raw as ProjectGroupBy) : 'none';
}

function normalizeSortKey(raw?: string): SortKey {
  if (raw === 'status') return 'stage';
  if (raw === 'org') return 'department';
  const valid: readonly SortKey[] = [
    'name',
    'department',
    'stage',
    'contract',
    'budget',
    'collected',
    'spend',
    'advanceGap',
  ];
  return valid.includes(raw as SortKey) ? (raw as SortKey) : 'contract';
}

function shortName(raw: string, locale: 'zh' | 'en'): string {
  const m = raw.match(/^([^（(]+)[（(]([^）)]+)[）)]$/);
  if (!m) return raw;
  return locale === 'zh' ? m[2].trim() : m[1].trim();
}

function resolveProjectPhaseKey(
  p: ProjectWithInlineMilestones,
  phaseMetas: readonly FeishuProjectStatusMeta[],
): string {
  if (p.feishuStatusKey && phaseMetas.some((m) => m.key === p.feishuStatusKey)) {
    return p.feishuStatusKey;
  }
  const byLabel = phaseMetas.find(
    (m) => m.labelZh === p.statusLabelZh.trim() || m.labelEn === p.statusLabelEn.trim(),
  );
  if (byLabel) return byLabel.key;
  const byBucket = phaseMetas.find((m) => m.key === p.statusKey);
  if (byBucket) return byBucket.key;
  const resolved = getProjectStatusMeta(p.feishuStatusKey || p.statusLabelZh || p.statusKey);
  const byResolvedBucket = phaseMetas.find((m) => m.key === resolved.bucketKey);
  if (byResolvedBucket) return byResolvedBucket.key;
  return p.statusKey || p.feishuStatusKey || p.statusLabelZh.trim();
}

function StatusGlyph({
  meta,
  size = 14,
}: {
  meta: FeishuProjectStatusMeta;
  size?: number;
}) {
  const bucket = meta.bucketKey;
  const isCompleted =
    meta.isCompleted ||
    bucket === 'ongoing_service';
  const isDashed = bucket === 'not_started' || bucket === 'on_hold';
  const isHalf = bucket === 'in_progress';
  const isCross = bucket === 'terminated';

  return (
    <svg
      className={styles.statusGlyph}
      data-tone={meta.tone}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
    >
      {isCompleted ? (
        <>
          <circle cx="8" cy="8" r="6.5" fill="currentColor" />
          <path
            d="M5.2 8.2l1.9 1.9 3.7-4"
            fill="none"
            stroke="var(--background)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : isCross ? (
        <>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <circle
            cx="8"
            cy="8"
            r="6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray={isDashed ? '2.2 2.1' : undefined}
          />
          {isHalf && <path d="M8 4.6a3.4 3.4 0 0 1 0 6.8z" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}

function milestoneShape(kind: ProjectInlineMilestone['kind']): 'square' | 'circle' | 'diamond' {
  if (kind === 'kickoff') return 'square';
  if (kind === 'collection_actual' || kind === 'collection_planned') return 'circle';
  return 'diamond';
}

function milestoneStatusLabel(
  status: ProjectInlineMilestone['status'],
  t: ReturnType<typeof useI18n>['t'],
): string {
  switch (status) {
    case 'done':
      return t.projectsPage.milestoneStatusDone;
    case 'risk':
      return t.projectsPage.milestoneStatusRisk;
    case 'overdue':
      return t.projectsPage.milestoneStatusOverdue;
    case 'planned':
    default:
      return t.projectsPage.milestoneStatusPlanned;
  }
}

function MilestoneRing({
  done,
  total,
  hasRisk,
  hasOverdue,
}: {
  done: number;
  total: number;
  hasRisk: boolean;
  hasOverdue: boolean;
}) {
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const dash = ratio * circumference;
  const tone =
    total > 0 && done === total
      ? 'done'
      : hasOverdue
        ? 'overdue'
        : hasRisk
          ? 'risk'
          : 'accent';

  return (
    <svg
      className={styles.milestoneRing}
      data-tone={tone}
      viewBox="0 0 20 20"
      width={18}
      height={18}
      aria-hidden="true"
    >
      <circle
        cx="10"
        cy="10"
        r={radius}
        fill="none"
        stroke="var(--border)"
        strokeWidth="2.2"
      />
      {dash > 0 && (
        <circle
          cx="10"
          cy="10"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          transform="rotate(-90 10 10)"
        />
      )}
    </svg>
  );
}

function resolveProjectL2SubDept(
  p: Pick<ProjectWithInlineMilestones, 'orgPath' | 'salesSubDept' | 'departmentName'>,
  deptBaseLabel: string,
): string | null {
  const sub = p.salesSubDept?.trim() ?? '';
  if (sub && sub !== '未标注' && sub !== deptBaseLabel) {
    return sub;
  }
  const path = p.orgPath?.trim() ?? '';
  if (path.includes('/')) {
    const parts = path
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    const tail = parts[parts.length - 1] ?? '';
    if (parts.length >= 2 && tail && tail !== '未标注' && tail !== deptBaseLabel) {
      return tail;
    }
  }
  return null;
}

interface KanbanLaneProps {
  bucket: ProjectGroupBucket;
  wipLimit: number | null;
  summaryFieldIds: readonly KanbanSummaryFieldId[];
  isZh: boolean;
  locale: 'zh' | 'en';
  getDepartmentLabel: (key: DepartmentKey | 'all') => string;
  canViewBudgetReview: (p: ProjectWithInlineMilestones) => boolean;
  formatCompactCurrency: (v: number, opts?: { signed?: boolean }) => string;
  openProjectDetail: (contractNo: string) => void;
}

function KanbanLane({
  bucket,
  wipLimit,
  summaryFieldIds,
  isZh,
  locale,
  getDepartmentLabel,
  canViewBudgetReview,
  formatCompactCurrency,
}: KanbanLaneProps) {
  const { maskTooltip, privacyMask } = useI18n();
  const relationResolver = useEntityRelationResolver();
  const { items, contractSum: totalContractCny, statusMeta, label, isPerson } = bucket;
  const wipExceeded = wipLimit !== null && items.length > wipLimit;
  const hasSummaryFields = summaryFieldIds.length > 0;
  const laneDomKey = privacyMask && isPerson ? opaqueDomKey('pm', bucket.key) : bucket.key;

  const renderSummaryFieldRow = (
    p: ProjectWithInlineMilestones,
    fieldId: KanbanSummaryFieldId,
  ) => {
    switch (fieldId) {
      case 'contractNo':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '合同号' : 'Contract'}</span>
            <span className={styles.kanbanSummaryVal}>
              <EntityRelationValue
                entityType="project"
                entityId={p.contractNo}
                label={p.contractNo}
                as="link"
                sourceContext="projects"
              >
                <ContractField code={p.contractNo} />
              </EntityRelationValue>
            </span>
          </div>
        );
      case 'client':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '客户' : 'Client'}</span>
            <span className={styles.kanbanSummaryVal}>
              {p.client ? (
                <EntityRelationValue
                  entityType="client"
                  entityId={p.client}
                  label={p.client}
                  as="link"
                  sourceContext="projects"
                >
                  <ProjectField name={p.client} />
                </EntityRelationValue>
              ) : (
                '—'
              )}
            </span>
          </div>
        );
      case 'department': {
        const deptBase = p.departmentName || getDepartmentLabel(p.departmentKey);
        const l2Name = resolveProjectL2SubDept(p, deptBase);
        const deptLabel = p.orgPath || (l2Name ? `${deptBase} / ${l2Name}` : deptBase);
        const deptEntityId = l2Name
          ? makeL2DepartmentKey(l2Name, p.departmentKey)
          : p.departmentKey;
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '组织' : 'Org'}</span>
            <span className={styles.kanbanSummaryVal}>
              <EntityRelationValue
                entityType="department"
                entityId={deptEntityId}
                label={deptLabel}
                as="link"
                sourceContext="projects"
              />
            </span>
          </div>
        );
      }
      case 'stage':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '阶段' : 'Stage'}</span>
            <span className={styles.kanbanSummaryVal}>
              {isZh ? p.statusMeta.labelZh : p.statusMeta.labelEn}
            </span>
          </div>
        );
      case 'pm':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '交付经理' : 'PM'}</span>
            <span className={styles.kanbanSummaryVal}>
              {p.pm ? (
                <EntityRelationValue
                  entityType="person"
                  entityId={p.pm}
                  label={p.pm}
                  as="link"
                  sourceContext="projects"
                >
                  <PersonField
                    name={p.pm}
                    userId={p.pmUserId}
                    displayText={shortName(p.pm, locale)}
                  />
                </EntityRelationValue>
              ) : (
                '—'
              )}
            </span>
          </div>
        );
      case 'budgetReviewStatus':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '预算评审' : 'Budget'}</span>
            <span className={styles.kanbanSummaryVal}>
              {canViewBudgetReview(p) && p.budgetReviewStatus
                ? formatTaxonomyEnumLabel('budget_review_status', p.budgetReviewStatus, locale)
                : '—'}
            </span>
          </div>
        );
      case 'advanceGap':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '垫资敞口' : 'Adv. Gap'}</span>
            <span
              className={styles.kanbanSummaryVal}
              data-tone={p.advanceGapCny > 0 ? 'danger' : p.advanceGapCny < 0 ? 'success' : undefined}
            >
              {formatCompactCurrency(p.advanceGapCny, { signed: true })}
            </span>
          </div>
        );
      case 'milestone':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '里程碑' : 'Milestone'}</span>
            <span className={styles.kanbanSummaryVal}>
              {p.milestoneName ||
                (p.milestones.length > 0 ? `${p.completedNodeCount}/${p.milestones.length}` : '—')}
            </span>
          </div>
        );
      case 'tags':
        return (
          <div key={fieldId} className={styles.kanbanSummaryRow} data-summary-field={fieldId}>
            <span className={styles.kanbanSummaryLabel}>{isZh ? '标签' : 'Tags'}</span>
            <span className={styles.kanbanSummaryVal}>
              {p.tags.length > 0
                ? p.tags
                    .slice(0, 2)
                    .map((tag) => formatTaxonomyEnumLabel('project_tag', tag, locale))
                    .join(' · ')
                : '—'}
            </span>
          </div>
        );
    }
  };

  return (
    <section
      className={styles.lane}
      aria-label={privacyMask && isPerson ? maskTooltip(label) : label}
      data-lane-key={laneDomKey}
      data-wip-exceeded={wipExceeded ? 'true' : undefined}
    >
      <header className={styles.laneHead}>
        <h2 className={styles.laneTitle}>
          {statusMeta && <StatusGlyph meta={statusMeta} size={14} />}
          <span
            className={styles.laneName}
            data-pii={privacyMask && isPerson ? 'person' : undefined}
          >
            {label}
          </span>
          <span
            className={styles.laneCount}
            data-wip-exceeded={wipExceeded ? 'true' : undefined}
          >
            {wipLimit !== null ? `${items.length}/${wipLimit}` : items.length}
          </span>
        </h2>
        {totalContractCny > 0 && (
          <span className={styles.laneTotal}>
            {formatCompactCurrency(totalContractCny)}
          </span>
        )}
      </header>

      <ScrollArea
        axis="vertical"
        className={styles.laneBodyWrap}
        viewportClassName={styles.laneCell}
      >
        {items.length === 0 ? (
          <div className={styles.laneEmpty}>{isZh ? '暂无项目' : 'Empty'}</div>
        ) : (
          items.map((p) => {
            const collPct =
              p.contractAmountCny > 0
                ? Math.min(
                    100,
                    Math.round((p.actualCollectionCny / p.contractAmountCny) * 100),
                  )
                : 0;
            const collTone =
              collPct >= 100
                ? 'success'
                : p.advanceGapCny > 0 && collPct < 30
                  ? 'danger'
                  : undefined;

            return (
              <article
                key={p.contractNo}
                className={styles.kanbanCard}
                data-has-summary={hasSummaryFields ? 'true' : undefined}
                onClick={(e) => {
                  navigateViaEntityRelation(
                    relationResolver,
                    {
                      entityType: 'project',
                      entityId: p.contractNo,
                      displayLabel: p.name,
                      sourceContext: 'projects',
                    },
                    e,
                  );
                }}
              >
                <div className={styles.kanbanLine1}>
                  <h3 className={styles.kanbanTitle}>
                    <EntityRelationValue
                      entityType="project"
                      entityId={p.contractNo}
                      label={p.name}
                      as="link"
                      sourceContext="projects"
                      className={styles.kanbanTitleLink}
                    >
                      <ProjectField name={p.name} />
                    </EntityRelationValue>
                  </h3>
                </div>

                <p className={styles.kanbanMetaLine}>
                  {p.salesOwner ? (
                    <EntityRelationValue
                      entityType="person"
                      entityId={p.salesOwner}
                      label={shortName(p.salesOwner, locale)}
                      as="link"
                      sourceContext="projects"
                    >
                      <PersonField
                        name={p.salesOwner}
                        userId={p.salesOwnerUserId}
                        displayText={shortName(p.salesOwner, locale)}
                        showAvatar
                      />
                    </EntityRelationValue>
                  ) : (
                    '—'
                  )}
                </p>

                <div className={styles.kanbanAmounts}>
                  <span className={styles.kanbanContract}>
                    {isZh ? '合同' : 'Contract'} {formatCompactCurrency(p.contractAmountCny)}
                  </span>
                  <span className={styles.kanbanCollectedPct} data-tone={collTone}>
                    {isZh ? '回款' : 'Coll.'} {collPct}%
                  </span>
                </div>

                {hasSummaryFields && (
                  <div
                    className={styles.kanbanSummaryList}
                    data-testid="kanban-card-summary"
                  >
                    {summaryFieldIds.map((fieldId) => renderSummaryFieldRow(p, fieldId))}
                  </div>
                )}
              </article>
            );
          })
        )}
      </ScrollArea>
    </section>
  );
}

export function ProjectsPage() {
  const {
    dataset,
    authUser,
    departmentOptions,
    projectPhaseOptions,
    getDepartmentLabel,
    role,
    openProjectDetail,
    projectsViewMode,
    setProjectsViewMode,
    projectsQuickFilter,
    setProjectsQuickFilter,
    toggleFavoriteProject,
    isProjectFavorited,
    savedViews,
    savedViewApplySeq,
    savedViewApplyFromUrl,
    activeSavedViewId,
    saveCustomView,
    resolveDirectoryUser,
    effectivePermissions,
    datasetReady,
    locationSearch,
    setRouteQueryParams,
  } = useWorkbench();
  const { locale, t, maskName, maskTooltip, privacyMask, formatCompactCurrency, formatCurrency } = useI18n();
  const relationResolver = useEntityRelationResolver();
  const isZh = locale === 'zh';

  const snapshotDate = useMemo(
    () =>
      dataset.meta.snapshotDate ||
      dataset.meta.latestBusinessDay ||
      dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
      '',
    [dataset.meta.availableDates, dataset.meta.latestBusinessDay, dataset.meta.snapshotDate],
  );

  const latestBusinessMonth = useMemo(
    () =>
      dataset.meta.currentMonth ||
      dataset.meta.availableMonths[dataset.meta.availableMonths.length - 1] ||
      '',
    [dataset.meta.availableMonths, dataset.meta.currentMonth],
  );

  const variableScope = useMemo(
    () => parseVariableScope(effectivePermissions, 'projects'),
    [effectivePermissions],
  );
  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'projects'),
    [departmentOptions, effectivePermissions],
  );

  const allowedDepts = useMemo(() => {
    const base = getAllowedDepartments(role, dataset);
    if (!variableScope.isWildcard && allowedL1Keys.length > 0) {
      const allowedSet = new Set(allowedL1Keys);
      return base.filter((k) => allowedSet.has(k));
    }
    return base;
  }, [allowedL1Keys, dataset, role, variableScope.isWildcard]);

  const allProjects = useMemo(
    () => {
      const allowedSet = new Set(allowedDepts);
      return getProjectsWithInlineMilestones({
        departmentKey: 'all',
        role,
        locale,
        dataset,
      }).filter((p) => {
        if (!variableScope.isWildcard && allowedSet.size > 0 && !allowedSet.has(p.departmentKey)) {
          return false;
        }
        if (
          variableScope.hasL2Restrictions &&
          !isL2SubDeptAllowed(p.salesSubDept, p.departmentKey, effectivePermissions, {
            allowL1AttributedFallback: true,
            pageId: 'projects',
          })
        ) {
          return false;
        }
        return true;
      });
    },
    [allowedDepts, dataset, effectivePermissions, locale, role, variableScope.hasL2Restrictions, variableScope.isWildcard],
  );

  const authorizedProjects = useMemo(
    () => allProjects.filter((p) => isProjectAllowedByDataSource(p, effectivePermissions)),
    [allProjects, effectivePermissions],
  );

  const phaseMetas = useMemo<FeishuProjectStatusMeta[]>(() => {
    const canonicalByKey = new Map(ACTIVE_BITABLE_PROJECT_STATUSES.map((s) => [s.key, s]));
    const byKey = new Map<string, FeishuProjectStatusMeta>();
    for (const opt of projectPhaseOptions) {
      const base = getProjectStatusMeta(opt.key || opt.labelZh);
      const canonical = canonicalByKey.get(base.bucketKey);
      if (canonical && !byKey.has(canonical.key)) {
        byKey.set(canonical.key, canonical);
      }
    }
    for (const canonical of ACTIVE_BITABLE_PROJECT_STATUSES) {
      if (!byKey.has(canonical.key)) {
        byKey.set(canonical.key, canonical);
      }
    }
    return ACTIVE_BITABLE_PROJECT_STATUSES.map((s) => byKey.get(s.key)!);
  }, [projectPhaseOptions]);

  const focusYear = useMemo(() => {
    if (snapshotDate && /^\d{4}/.test(snapshotDate)) {
      return Number(snapshotDate.slice(0, 4));
    }
    if (latestBusinessMonth && /^\d{4}/.test(latestBusinessMonth)) {
      return Number(latestBusinessMonth.slice(0, 4));
    }
    let maxY = 0;
    for (const p of dataset.projects) {
      for (const d of [p.ganttEnd, p.ganttStart, p.acceptanceDate, p.milestoneDate]) {
        if (d && /^\d{4}/.test(d)) {
          const y = Number(d.slice(0, 4));
          if (y > maxY) maxY = y;
        }
      }
    }
    return maxY > 0 ? maxY : new Date().getUTCFullYear();
  }, [dataset.projects, latestBusinessMonth, snapshotDate]);

  const viewMode = projectsViewMode;
  const setViewMode = setProjectsViewMode;
  const quickFilter = projectsQuickFilter;
  const setQuickFilter = setProjectsQuickFilter;

  const visibleProjectPersonSet = useMemo(() => {
    const names = new Set<string>();
    for (const p of authorizedProjects) {
      if (p.pm?.trim()) names.add(p.pm.trim());
      if (p.salesOwner?.trim()) names.add(p.salesOwner.trim());
    }
    return names;
  }, [authorizedProjects]);

  const parseProjectsQuery = (searchStr: string) => {
    const params = new URLSearchParams(searchStr);
    const q = params.get('q') ?? '';
    const group = normalizeGroupBy(params.get('group') ?? undefined);
    const sortKey = normalizeSortKey(params.get('sort') ?? undefined);
    const sortDir: 1 | -1 = params.get('dir') === '1' ? 1 : -1;
    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    const prunedConds = pruneFilterConditionsByPermissions(rawConds, {
      route: 'projects',
      effectivePermissions,
      allowedL1Keys,
      supportedFields: SUPPORTED_PROJECT_FILTER_FIELDS,
      visiblePersonKeys: datasetReady ? visibleProjectPersonSet : undefined,
      enforceRequiredDept: true,
    }).conditions;
    return {
      search: q,
      groupBy: group,
      sort: { key: sortKey, dir: sortDir },
      conditions: prunedConds,
    };
  };

  const buildProjectsQuerySig = (st: {
    search: string;
    groupBy: ProjectGroupBy;
    sort: { key: SortKey; dir: 1 | -1 };
    conditions: ActiveFilterCondition[];
  }) =>
    JSON.stringify([
      st.search,
      st.groupBy === 'none' ? '' : st.groupBy,
      st.sort.key === 'contract' ? '' : st.sort.key,
      st.sort.dir === -1 ? '' : String(st.sort.dir),
      encodeFilterConditionsParam(st.conditions) ?? '',
    ]);

  const initialProjQuery = parseProjectsQuery(locationSearch);

  const [search, setSearch] = useState(initialProjQuery.search);
  const [conditions, setConditions] = useState<ActiveFilterCondition[]>(
    initialProjQuery.conditions,
  );
  const [groupBy, setGroupBy] = useState<ProjectGroupBy>(initialProjQuery.groupBy);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(initialProjQuery.sort);
  const lastUrlSigRef = useRef<string>(buildProjectsQuerySig(initialProjQuery));

  useEffect(() => {
    const parsed = parseProjectsQuery(locationSearch);
    const sig = buildProjectsQuerySig(parsed);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setSearch(parsed.search);
    setGroupBy(parsed.groupBy);
    setSort(parsed.sort);
    setConditions(parsed.conditions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedL1Keys, datasetReady, effectivePermissions, locationSearch, visibleProjectPersonSet]);

  useEffect(() => {
    const currentSt = { search, groupBy, sort, conditions };
    const sig = buildProjectsQuerySig(currentSt);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    const defaultEnforced = encodeFilterConditionsParam(
      enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'projects'),
    );
    const encodedFilters = encodeFilterConditionsParam(conditions);
    setRouteQueryParams(
      {
        q: search.trim() ? search : null,
        group: groupBy === 'none' ? null : groupBy,
        sort: sort.key === 'contract' ? null : sort.key,
        dir: sort.dir === -1 ? null : String(sort.dir),
        filters: encodedFilters === defaultEnforced ? null : encodedFilters,
      },
      { route: 'projects' },
    );
  }, [allowedL1Keys, conditions, effectivePermissions, groupBy, search, setRouteQueryParams, sort]);
  const [columnOrder, setColumnOrder] = useState<ProjectColId[]>(DEFAULT_COLUMN_ORDER);
  const [visibleColumns, setVisibleColumns] = useState<Record<ProjectColId, boolean>>(
    DEFAULT_VISIBLE_COLUMNS,
  );
  const [columnWidths, setColumnWidths] = useState<Record<ProjectColId, number>>(() =>
    loadStoredColWidths(PROJECTS_COL_WIDTHS_KEY, DEFAULT_PROJECT_COL_WIDTHS),
  );
  const [density, setDensity] = useState<TableDensity>('compact');
  const [showGridlines, setShowGridlines] = useState(false);
  const [showSummaryBar, setShowSummaryBar] = useState(
    DEFAULT_PROJECT_VIEW_SETTINGS.showSummaryBar,
  );
  const [summaryMetricIds, setSummaryMetricIds] = useState<ProjectSummaryMetricId[]>(
    () => [...DEFAULT_PROJECT_VIEW_SETTINGS.summaryMetricIds],
  );
  const [kanbanFieldId, setKanbanFieldId] = useState<KanbanGroupFieldId>(
    DEFAULT_PROJECT_VIEW_SETTINGS.kanbanFieldId,
  );
  const [showAllStatuses, setShowAllStatuses] = useState(
    DEFAULT_PROJECT_VIEW_SETTINGS.showAllStatuses,
  );
  const [kanbanWipLimit, setKanbanWipLimit] = useState<number | null>(
    DEFAULT_PROJECT_VIEW_SETTINGS.kanbanWipLimit,
  );
  const [kanbanSummaryFieldIds, setKanbanSummaryFieldIds] = useState<KanbanSummaryFieldId[]>(
    () => [...DEFAULT_PROJECT_VIEW_SETTINGS.kanbanSummaryFieldIds],
  );
  const [timelineFirstColumnFieldId, setTimelineFirstColumnFieldId] =
    useState<TimelineFirstColumnFieldId>(
      DEFAULT_PROJECT_VIEW_SETTINGS.timelineFirstColumnFieldId,
    );
  const [timelineStartFieldId, setTimelineStartFieldId] = useState<TimelineStartFieldId>(
    DEFAULT_PROJECT_VIEW_SETTINGS.timelineStartFieldId,
  );
  const [timelineEndFieldId, setTimelineEndFieldId] = useState<TimelineEndFieldId>(
    DEFAULT_PROJECT_VIEW_SETTINGS.timelineEndFieldId,
  );
  const [timelineScale, setTimelineScale] = useState<TimelineScale>(
    DEFAULT_PROJECT_VIEW_SETTINGS.timelineScale,
  );
  const [timelineZoom, setTimelineZoom] = useState<TimelineZoom>(
    DEFAULT_PROJECT_VIEW_SETTINGS.timelineZoom,
  );
  const [timelineGroupFieldId, setTimelineGroupFieldId] = useState<TimelineGroupFieldId>(
    DEFAULT_PROJECT_VIEW_SETTINGS.timelineGroupFieldId,
  );
  const [calendarDateFieldId, setCalendarDateFieldId] = useState<CalendarDateFieldId>(
    DEFAULT_PROJECT_VIEW_SETTINGS.calendarDateFieldId,
  );
  const [calendarDisplay, setCalendarDisplay] = useState<CalendarDisplayMode>(
    DEFAULT_PROJECT_VIEW_SETTINGS.calendarDisplay,
  );
  const [calendarWeekStartsOn, setCalendarWeekStartsOn] = useState<CalendarWeekStartsOn>(
    DEFAULT_PROJECT_VIEW_SETTINGS.calendarWeekStartsOn,
  );
  const [calendarMonth, setCalendarMonth] = useState<string>(latestBusinessMonth);

  useEffect(() => {
    if (latestBusinessMonth && !calendarMonth) {
      setCalendarMonth(latestBusinessMonth);
    }
  }, [calendarMonth, latestBusinessMonth]);

  const activeSavedId = activeSavedViewId('projects');
  const routeViews = useMemo(
    () => savedViews.filter((v) => v.route === 'projects'),
    [savedViews],
  );
  const activeView = useMemo(
    () => (activeSavedId ? routeViews.find((v) => v.id === activeSavedId) ?? null : null),
    [activeSavedId, routeViews],
  );

  const viewBaseline = useMemo(
    () => ({
      viewMode: (activeView?.viewMode ?? 'table') as FavoriteViewMode,
      quickFilter: (activeView?.quickFilter ?? 'all') as FavoriteQuickFilter,
      search: activeView?.search ?? '',
      conditions: enforceRequiredDeptConditions(
        activeView?.conditions ?? ([] as ActiveFilterCondition[]),
        allowedL1Keys,
        effectivePermissions,
        'projects',
      ),
      groupBy: normalizeGroupBy(activeView?.groupBy),
      sortKey: normalizeSortKey(activeView?.sortKey),
      sortDir: (activeView?.sortDir ?? -1) as 1 | -1,
      columnOrder: normalizeColumnOrder(activeView?.columnOrder),
      visibleColumns: activeView?.visibleColumns
        ? { ...DEFAULT_VISIBLE_COLUMNS, ...activeView.visibleColumns, name: true }
        : DEFAULT_VISIBLE_COLUMNS,
      columnWidths: activeView?.columnWidths
        ? { ...DEFAULT_PROJECT_COL_WIDTHS, ...(activeView.columnWidths as Partial<Record<ProjectColId, number>>) }
        : DEFAULT_PROJECT_COL_WIDTHS,
      density: (activeView?.density ?? 'compact') as TableDensity,
      showGridlines: Boolean(activeView?.showGridlines),
      showSummaryBar:
        typeof activeView?.showSummaryBar === 'boolean'
          ? activeView.showSummaryBar
          : DEFAULT_PROJECT_VIEW_SETTINGS.showSummaryBar,
      summaryMetricIds: normalizeSummaryMetricIds(activeView?.summaryMetricIds),
      kanbanFieldId: normalizeKanbanFieldId(activeView?.kanbanFieldId),
      showAllStatuses:
        typeof activeView?.showAllStatuses === 'boolean'
          ? activeView.showAllStatuses
          : DEFAULT_PROJECT_VIEW_SETTINGS.showAllStatuses,
      kanbanWipLimit: normalizeKanbanWipLimit(activeView?.kanbanWipLimit),
      kanbanSummaryFieldIds: normalizeKanbanSummaryFieldIds(activeView?.kanbanSummaryFieldIds),
      timelineFirstColumnFieldId: normalizeTimelineFirstColumnFieldId(
        activeView?.timelineFirstColumnFieldId,
      ),
      timelineStartFieldId: normalizeTimelineStartFieldId(activeView?.timelineStartFieldId),
      timelineEndFieldId: normalizeTimelineEndFieldId(activeView?.timelineEndFieldId),
      timelineScale: normalizeTimelineScale(activeView?.timelineScale),
      timelineZoom: normalizeTimelineZoom(activeView?.timelineZoom),
      timelineGroupFieldId: normalizeTimelineGroupFieldId(activeView?.timelineGroupFieldId),
      calendarDateFieldId: normalizeCalendarDateFieldId(activeView?.calendarDateFieldId),
      calendarDisplay: normalizeCalendarDisplay(activeView?.calendarDisplay),
      calendarWeekStartsOn: normalizeCalendarWeekStartsOn(activeView?.calendarWeekStartsOn),
    }),
    [activeView, allowedL1Keys, effectivePermissions],
  );

  useEffect(() => {
    setConditions((prev) => {
      const next = enforceRequiredDeptConditions(
        prev,
        allowedL1Keys,
        effectivePermissions,
        'projects',
      );
      return normalizeConditions(prev) === normalizeConditions(next) ? prev : next;
    });
  }, [allowedL1Keys, effectivePermissions]);

  const lastSavedViewApplySeqRef = useRef(savedViewApplySeq);
  const lastAppliedSavedIdRef = useRef<string | null>(null);

  useEffect(() => {
    const seqChanged = savedViewApplySeq !== lastSavedViewApplySeqRef.current;
    const idChanged = activeSavedId !== lastAppliedSavedIdRef.current;
    if (!seqChanged && !idChanged) return;
    if (!activeSavedId) {
      lastSavedViewApplySeqRef.current = savedViewApplySeq;
      lastAppliedSavedIdRef.current = null;
      if (seqChanged && !savedViewApplyFromUrl) {
        setViewMode('table');
        setQuickFilter('all');
        setSearch('');
        setConditions(
          enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'projects'),
        );
        setGroupBy('none');
        setSort({ key: 'contract', dir: -1 });
      }
      setColumnOrder(DEFAULT_COLUMN_ORDER);
      setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
      setColumnWidths(DEFAULT_PROJECT_COL_WIDTHS);
      saveStoredColWidths(PROJECTS_COL_WIDTHS_KEY, DEFAULT_PROJECT_COL_WIDTHS);
      setDensity('compact');
      setShowGridlines(false);
      setShowSummaryBar(DEFAULT_PROJECT_VIEW_SETTINGS.showSummaryBar);
      setSummaryMetricIds([...DEFAULT_PROJECT_VIEW_SETTINGS.summaryMetricIds]);
      setKanbanFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.kanbanFieldId);
      setShowAllStatuses(DEFAULT_PROJECT_VIEW_SETTINGS.showAllStatuses);
      setKanbanWipLimit(DEFAULT_PROJECT_VIEW_SETTINGS.kanbanWipLimit);
      setKanbanSummaryFieldIds([...DEFAULT_PROJECT_VIEW_SETTINGS.kanbanSummaryFieldIds]);
      setTimelineFirstColumnFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineFirstColumnFieldId);
      setTimelineStartFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineStartFieldId);
      setTimelineEndFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineEndFieldId);
      setTimelineScale(DEFAULT_PROJECT_VIEW_SETTINGS.timelineScale);
      setTimelineZoom(DEFAULT_PROJECT_VIEW_SETTINGS.timelineZoom);
      setTimelineGroupFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineGroupFieldId);
      setCalendarDateFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.calendarDateFieldId);
      setCalendarDisplay(DEFAULT_PROJECT_VIEW_SETTINGS.calendarDisplay);
      setCalendarWeekStartsOn(DEFAULT_PROJECT_VIEW_SETTINGS.calendarWeekStartsOn);
      return;
    }
    const view = savedViews.find((v) => v.id === activeSavedId);
    if (!view) return;
    lastSavedViewApplySeqRef.current = savedViewApplySeq;
    lastAppliedSavedIdRef.current = activeSavedId;
    const params = !seqChanged || savedViewApplyFromUrl ? new URLSearchParams(locationSearch) : null;
    if (!params?.has('mode')) {
      setViewMode(view.viewMode ?? 'table');
    }
    if (!params?.has('qf')) {
      setQuickFilter(view.quickFilter ?? 'all');
    }
    if (!params?.has('q')) {
      setSearch(view.search ?? '');
    }
    if (!params?.has('filters')) {
      setConditions(
        enforceRequiredDeptConditions(
          view.conditions ?? [],
          allowedL1Keys,
          effectivePermissions,
          'projects',
        ),
      );
    }
    if (!params?.has('group')) {
      setGroupBy(normalizeGroupBy(view.groupBy));
    }
    if (!params?.has('sort') && !params?.has('dir')) {
      setSort({
        key: normalizeSortKey(view.sortKey),
        dir: view.sortDir ?? -1,
      });
    }
    setColumnOrder(normalizeColumnOrder(view.columnOrder));
    setVisibleColumns(
      view.visibleColumns
        ? { ...DEFAULT_VISIBLE_COLUMNS, ...view.visibleColumns, name: true }
        : DEFAULT_VISIBLE_COLUMNS,
    );
    const nextWidths = view.columnWidths
      ? { ...DEFAULT_PROJECT_COL_WIDTHS, ...(view.columnWidths as Partial<Record<ProjectColId, number>>) }
      : DEFAULT_PROJECT_COL_WIDTHS;
    setColumnWidths(nextWidths);
    setDensity(view.density ?? 'compact');
    setShowGridlines(Boolean(view.showGridlines));
    setShowSummaryBar(
      typeof view.showSummaryBar === 'boolean'
        ? view.showSummaryBar
        : DEFAULT_PROJECT_VIEW_SETTINGS.showSummaryBar,
    );
    setSummaryMetricIds(normalizeSummaryMetricIds(view.summaryMetricIds));
    setKanbanFieldId(normalizeKanbanFieldId(view.kanbanFieldId));
    setShowAllStatuses(
      typeof view.showAllStatuses === 'boolean'
        ? view.showAllStatuses
        : DEFAULT_PROJECT_VIEW_SETTINGS.showAllStatuses,
    );
    setKanbanWipLimit(normalizeKanbanWipLimit(view.kanbanWipLimit));
    setKanbanSummaryFieldIds(normalizeKanbanSummaryFieldIds(view.kanbanSummaryFieldIds));
    setTimelineFirstColumnFieldId(
      normalizeTimelineFirstColumnFieldId(view.timelineFirstColumnFieldId),
    );
    setTimelineStartFieldId(normalizeTimelineStartFieldId(view.timelineStartFieldId));
    setTimelineEndFieldId(normalizeTimelineEndFieldId(view.timelineEndFieldId));
    setTimelineScale(normalizeTimelineScale(view.timelineScale));
    setTimelineZoom(normalizeTimelineZoom(view.timelineZoom));
    setTimelineGroupFieldId(normalizeTimelineGroupFieldId(view.timelineGroupFieldId));
    setCalendarDateFieldId(normalizeCalendarDateFieldId(view.calendarDateFieldId));
    setCalendarDisplay(normalizeCalendarDisplay(view.calendarDisplay));
    setCalendarWeekStartsOn(normalizeCalendarWeekStartsOn(view.calendarWeekStartsOn));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedViewApplySeq, activeSavedId, savedViews]);

  const isDirty = useMemo(() => {
    if (viewMode !== viewBaseline.viewMode) return true;
    if (quickFilter !== viewBaseline.quickFilter) return true;
    if (search !== viewBaseline.search) return true;
    if (groupBy !== viewBaseline.groupBy) return true;
    if (sort.key !== viewBaseline.sortKey || sort.dir !== viewBaseline.sortDir) return true;
    if (density !== viewBaseline.density) return true;
    if (showGridlines !== viewBaseline.showGridlines) return true;
    if (showSummaryBar !== viewBaseline.showSummaryBar) return true;
    if (!stringArraysEqual(summaryMetricIds, viewBaseline.summaryMetricIds)) return true;
    if (kanbanFieldId !== viewBaseline.kanbanFieldId) return true;
    if (showAllStatuses !== viewBaseline.showAllStatuses) return true;
    if (kanbanWipLimit !== viewBaseline.kanbanWipLimit) return true;
    if (!stringArraysEqual(kanbanSummaryFieldIds, viewBaseline.kanbanSummaryFieldIds)) return true;
    if (timelineFirstColumnFieldId !== viewBaseline.timelineFirstColumnFieldId) return true;
    if (timelineStartFieldId !== viewBaseline.timelineStartFieldId) return true;
    if (timelineEndFieldId !== viewBaseline.timelineEndFieldId) return true;
    if (timelineScale !== viewBaseline.timelineScale) return true;
    if (timelineZoom !== viewBaseline.timelineZoom) return true;
    if (timelineGroupFieldId !== viewBaseline.timelineGroupFieldId) return true;
    if (calendarDateFieldId !== viewBaseline.calendarDateFieldId) return true;
    if (calendarDisplay !== viewBaseline.calendarDisplay) return true;
    if (calendarWeekStartsOn !== viewBaseline.calendarWeekStartsOn) return true;
    if (!colWidthsEqual(columnWidths, viewBaseline.columnWidths, DEFAULT_COLUMN_ORDER)) {
      return true;
    }
    if (
      columnOrder.length !== viewBaseline.columnOrder.length ||
      columnOrder.some((id, idx) => id !== viewBaseline.columnOrder[idx])
    ) {
      return true;
    }
    for (const col of DEFAULT_COLUMN_ORDER) {
      if (Boolean(visibleColumns[col]) !== Boolean(viewBaseline.visibleColumns[col])) {
        return true;
      }
    }
    return normalizeConditions(conditions) !== normalizeConditions(viewBaseline.conditions);
  }, [
    calendarDateFieldId,
    calendarDisplay,
    calendarWeekStartsOn,
    columnOrder,
    columnWidths,
    conditions,
    density,
    groupBy,
    kanbanFieldId,
    kanbanSummaryFieldIds,
    kanbanWipLimit,
    quickFilter,
    search,
    showAllStatuses,
    showGridlines,
    showSummaryBar,
    sort.dir,
    sort.key,
    summaryMetricIds,
    timelineEndFieldId,
    timelineFirstColumnFieldId,
    timelineGroupFieldId,
    timelineScale,
    timelineStartFieldId,
    timelineZoom,
    viewBaseline,
    viewMode,
    visibleColumns,
  ]);

  const handleResetView = () => {
    setViewMode(viewBaseline.viewMode);
    setQuickFilter(viewBaseline.quickFilter);
    setSearch(viewBaseline.search);
    setConditions(
      enforceRequiredDeptConditions(
        viewBaseline.conditions,
        allowedL1Keys,
        effectivePermissions,
        'projects',
      ),
    );
    setGroupBy(viewBaseline.groupBy);
    setSort({ key: viewBaseline.sortKey, dir: viewBaseline.sortDir });
    setColumnOrder(viewBaseline.columnOrder);
    setVisibleColumns(viewBaseline.visibleColumns);
    setColumnWidths(viewBaseline.columnWidths);
    saveStoredColWidths(PROJECTS_COL_WIDTHS_KEY, viewBaseline.columnWidths);
    setDensity(viewBaseline.density);
    setShowGridlines(viewBaseline.showGridlines);
    setShowSummaryBar(viewBaseline.showSummaryBar);
    setSummaryMetricIds([...viewBaseline.summaryMetricIds]);
    setKanbanFieldId(viewBaseline.kanbanFieldId);
    setShowAllStatuses(viewBaseline.showAllStatuses);
    setKanbanWipLimit(viewBaseline.kanbanWipLimit);
    setKanbanSummaryFieldIds([...viewBaseline.kanbanSummaryFieldIds]);
    setTimelineFirstColumnFieldId(viewBaseline.timelineFirstColumnFieldId);
    setTimelineStartFieldId(viewBaseline.timelineStartFieldId);
    setTimelineEndFieldId(viewBaseline.timelineEndFieldId);
    setTimelineScale(viewBaseline.timelineScale);
    setTimelineZoom(viewBaseline.timelineZoom);
    setTimelineGroupFieldId(viewBaseline.timelineGroupFieldId);
    setCalendarDateFieldId(viewBaseline.calendarDateFieldId);
    setCalendarDisplay(viewBaseline.calendarDisplay);
    setCalendarWeekStartsOn(viewBaseline.calendarWeekStartsOn);
  };

  const builtInNames = useMemo(
    () => [
      '默认视图',
      'Default',
      ...routeViews
        .filter((v) => v.builtIn)
        .flatMap((v) => [v.name, v.nameEn].filter((n): n is string => Boolean(n))),
    ],
    [routeViews],
  );

  const existingCustomNames = useMemo(
    () => routeViews.filter((v) => !v.builtIn).map((v) => v.name),
    [routeViews],
  );

  const activeCustomViewName = activeView && !activeView.builtIn ? activeView.name : undefined;

  const quickCounts = useMemo(() => {
    let active = 0;
    let risk = 0;
    for (const p of allProjects) {
      if (p.statusKey === 'in_progress') active += 1;
      if (p.riskNodeCount > 0 || p.advanceGapCny > 0) risk += 1;
    }
    return { all: allProjects.length, active, risk };
  }, [allProjects]);

  const orgTreeNodes = useMemo(
    () =>
      buildNovaPulseOrgHierarchyNodes(
        dataset,
        isZh ? 'zh' : 'en',
        getDepartmentLabel,
        allowedDepts.length > 0 ? allowedDepts : undefined,
      ),
    [allowedDepts, dataset, getDepartmentLabel, isZh],
  );

  const orgFieldGroup = useMemo<OrgFieldGroupMeta>(
    () => ({
      nodeIdField: 'departmentKey',
      labelField: 'departmentName',
      subNodeField: 'salesSubDept',
      backingFields: ['departmentKey', 'salesSubDept'],
      nodes: orgTreeNodes,
    }),
    [orgTreeNodes],
  );

  const viewerOrgNodeIds = useMemo(() => {
    const rawDeptId = authUser?.departmentId?.trim() ?? '';
    const isRealDeptId =
      Boolean(rawDeptId) && rawDeptId !== 'dept_root' && rawDeptId !== 'dept_external';
    return resolveViewerOrgNodeIds(
      {
        nodeId: isRealDeptId ? rawDeptId : undefined,
        label: authUser?.departmentName,
        ancestorIds: authUser?.ancestorDeptIds,
      },
      orgTreeNodes,
    );
  }, [authUser?.ancestorDeptIds, authUser?.departmentId, authUser?.departmentName, orgTreeNodes]);

  const filterEvalContext = useMemo<FilterEvaluationContext>(
    () => ({
      viewerOrgNodeIds,
      orgNodes: orgTreeNodes,
      orgFieldGroupsByField: {
        department: orgFieldGroup,
      },
    }),
    [orgFieldGroup, orgTreeNodes, viewerOrgNodeIds],
  );

  const stageCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of allProjects) {
      const k = resolveProjectPhaseKey(p, phaseMetas);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [allProjects, phaseMetas]);

  const opportunityStatusOptions = useMemo(() => {
    const counts = new Map<string, number>();
    const unassigned = isZh ? '未标注' : 'Unspecified';
    const normalize = (raw: string): string => {
      try {
        return resolveOpportunityStatus(raw).labelZh;
      } catch {
        return raw;
      }
    };
    for (const item of dataset.meta.taxonomy?.enums?.opportunityStatuses ?? []) {
      const val = normalize(item.labelZh || item.code);
      if (val) counts.set(val, 0);
    }
    for (const p of allProjects) {
      const raw = p.opportunityStatus?.trim();
      const val = raw ? normalize(raw) : unassigned;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({
        value,
        label: value === unassigned ? unassigned : formatTaxonomyEnumLabel('opportunity_status', value, locale),
        count,
      }));
  }, [allProjects, dataset.meta.taxonomy?.enums?.opportunityStatuses, isZh, locale]);

  const contractStatusOptions = useMemo(() => {
    const counts = new Map<string, number>();
    const unassigned = isZh ? '未标注' : 'Unspecified';
    const normalize = (raw: string): string => {
      try {
        return resolveContractStatus(raw).labelZh;
      } catch {
        return raw;
      }
    };
    for (const item of dataset.meta.taxonomy?.enums?.contractStatuses ?? []) {
      const val = normalize(item.labelZh || item.code);
      if (val) counts.set(val, 0);
    }
    for (const p of allProjects) {
      const raw = p.contractStatus.trim();
      const val = raw ? normalize(raw) : unassigned;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({
        value,
        label: value === unassigned ? unassigned : formatTaxonomyEnumLabel('contract_status', value, locale),
        count,
      }));
  }, [allProjects, dataset.meta.taxonomy?.enums?.contractStatuses, isZh, locale]);

  const budgetReviewStatusOptions = useMemo(() => {
    const counts = new Map<string, number>();
    const unassigned = isZh ? '未标注' : 'Unspecified';
    const normalize = (raw: string): string => {
      try {
        return resolveBudgetReviewStatus(raw).labelZh;
      } catch {
        return raw;
      }
    };
    for (const item of dataset.meta.taxonomy?.enums?.budgetReviewStatuses ?? []) {
      const val = normalize(item.labelZh || item.code);
      if (val) counts.set(val, 0);
    }
    for (const p of allProjects) {
      if (!isBudgetReviewAllowedByDataSource(p, effectivePermissions)) continue;
      const raw = p.budgetReviewStatus?.trim();
      const val = raw ? normalize(raw) : unassigned;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({
        value,
        label: value === unassigned ? unassigned : formatTaxonomyEnumLabel('budget_review_status', value, locale),
        count,
      }));
  }, [allProjects, dataset.meta.taxonomy?.enums?.budgetReviewStatuses, effectivePermissions, isZh, locale]);

  const earlyEntryOptions = useMemo(() => {
    let yes = 0;
    let no = 0;
    for (const p of allProjects) {
      if (p.isEarlyEntry) yes += 1;
      else no += 1;
    }
    return [
      { value: 'yes', label: isZh ? '是' : 'Yes', count: yes },
      { value: 'no', label: isZh ? '否' : 'No', count: no },
    ];
  }, [allProjects, isZh]);

  const tagOptions = useMemo(() => {
    const counts = new Map<string, number>();
    const normalize = (raw: string): string => {
      try {
        return resolveProjectTag(raw).labelZh;
      } catch {
        return raw;
      }
    };
    for (const item of dataset.meta.taxonomy?.enums?.projectTags ?? []) {
      const val = normalize(item.labelZh || item.code);
      if (val) counts.set(val, 0);
    }
    for (const p of allProjects) {
      for (const tag of p.tags) {
        const val = normalize(tag);
        counts.set(val, (counts.get(val) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({
        value,
        label: formatTaxonomyEnumLabel('project_tag', value, locale),
        count,
      }));
  }, [allProjects, dataset.meta.taxonomy?.enums?.projectTags, locale]);

  const pmOptions = useMemo(() => {
    const map = new Map<string, { count: number; userId: string | null }>();
    const unassigned = isZh ? '未指定' : 'Unassigned';
    for (const p of allProjects) {
      const val = p.pm.trim() || unassigned;
      const prev = map.get(val);
      if (prev) {
        prev.count += 1;
        if (!prev.userId && p.pmUserId) prev.userId = p.pmUserId;
      } else {
        map.set(val, { count: 1, userId: p.pmUserId ?? null });
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([pm, info]) => {
        const label = shortName(pm, locale);
        const resolved = pm !== unassigned ? resolveDirectoryUser({ userId: info.userId, name: pm }) : undefined;
        return {
          value: pm,
          label,
          count: info.count,
          avatar: { name: pm, src: resolved?.avatarUrl },
        };
      });
  }, [allProjects, isZh, locale, resolveDirectoryUser]);

  const salesOwnerOptions = useMemo(() => {
    const map = new Map<string, { count: number; userId: string | null }>();
    const unassigned = isZh ? '未指定' : 'Unassigned';
    for (const p of allProjects) {
      const val = p.salesOwner.trim() || unassigned;
      const prev = map.get(val);
      if (prev) {
        prev.count += 1;
        if (!prev.userId && p.salesOwnerUserId) prev.userId = p.salesOwnerUserId;
      } else {
        map.set(val, { count: 1, userId: p.salesOwnerUserId ?? null });
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([owner, info]) => {
        const label = shortName(owner, locale);
        const resolved = owner !== unassigned ? resolveDirectoryUser({ userId: info.userId, name: owner }) : undefined;
        return {
          value: owner,
          label,
          count: info.count,
          avatar: { name: owner, src: resolved?.avatarUrl },
        };
      });
  }, [allProjects, isZh, locale, resolveDirectoryUser]);

  const filterFields: FilterFieldDef[] = useMemo(
    () => [
      {
        id: 'department',
        label: isZh ? '组织' : 'Organization',
        kind: 'org_hierarchy',
        orgFieldGroup,
        orgNodes: orgTreeNodes,
        options: orgTreeNodes.map((n) => ({
          value: n.id,
          label: n.fullLabel ?? n.label,
        })),
      },
      {
        id: 'stage',
        label: isZh ? '项目阶段' : 'Project Stage',
        options: phaseMetas.map((meta) => ({
          value: meta.key,
          label: isZh ? meta.labelZh : meta.labelEn,
          count: stageCounts.get(meta.key) ?? 0,
          icon: <StatusGlyph meta={meta} size={13} />,
        })),
      },
      {
        id: 'opportunityStatus',
        label: isZh ? '商机状态' : 'Opportunity Status',
        options: opportunityStatusOptions,
      },
      {
        id: 'contractStatus',
        label: isZh ? '合同状态' : 'Contract Status',
        options: contractStatusOptions,
      },
      {
        id: 'budgetReviewStatus',
        label: isZh ? '预算评审状态' : 'Budget Review',
        options: budgetReviewStatusOptions,
      },
      {
        id: 'isEarlyEntry',
        label: isZh ? '提前入场' : 'Early Entry',
        options: earlyEntryOptions,
      },
      {
        id: 'tags',
        label: isZh ? '标签' : 'Tags',
        options: tagOptions,
      },
      {
        id: 'pm',
        label: isZh ? '交付经理' : 'Delivery PM',
        options: pmOptions,
      },
      {
        id: 'salesOwner',
        label: isZh ? '客户经理' : 'Account Manager',
        options: salesOwnerOptions,
      },
    ],
    [
      budgetReviewStatusOptions,
      contractStatusOptions,
      earlyEntryOptions,
      isZh,
      opportunityStatusOptions,
      orgFieldGroup,
      orgTreeNodes,
      phaseMetas,
      pmOptions,
      salesOwnerOptions,
      stageCounts,
      tagOptions,
    ],
  );

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    const unassignedStatus = isZh ? '未标注' : 'Unspecified';
    const unassignedPerson = isZh ? '未指定' : 'Unassigned';
    const supportedConditions = conditions.filter((c) =>
      SUPPORTED_PROJECT_FILTER_FIELDS.has(c.field),
    );

    const getProjectFilterValue = (p: (typeof allProjects)[number], fieldId: string): unknown => {
      switch (fieldId) {
        case 'tags':
          return p.tags.map((tag: string) => {
            try {
              return resolveProjectTag(tag).labelZh;
            } catch {
              return tag;
            }
          });
        case 'department':
          return Array.from(
            new Set(
              [
                p.departmentKey,
                p.orgUnitId ?? '',
                ...(p.orgNodeIds ?? []),
                p.salesSubDept?.trim() ?? '',
              ].filter(Boolean),
            ),
          );
        case 'stage':
        case 'status':
          return resolveProjectPhaseKey(p, phaseMetas);
        case 'opportunityStatus': {
          const raw = p.opportunityStatus?.trim();
          if (!raw) return unassignedStatus;
          try {
            return resolveOpportunityStatus(raw).labelZh;
          } catch {
            return raw;
          }
        }
        case 'contractStatus': {
          const raw = p.contractStatus.trim();
          if (!raw) return unassignedStatus;
          try {
            return resolveContractStatus(raw).labelZh;
          } catch {
            return raw;
          }
        }
        case 'budgetReviewStatus': {
          const raw = isBudgetReviewAllowedByDataSource(p, effectivePermissions)
            ? p.budgetReviewStatus?.trim()
            : null;
          if (!raw) return unassignedStatus;
          try {
            return resolveBudgetReviewStatus(raw).labelZh;
          } catch {
            return raw;
          }
        }
        case 'isEarlyEntry':
          return p.isEarlyEntry ? 'yes' : 'no';
        case 'pm':
          return p.pm.trim() || unassignedPerson;
        case 'salesOwner':
          return p.salesOwner.trim() || unassignedPerson;
        default:
          return undefined;
      }
    };

    const list = authorizedProjects
      .filter((p) => {
      if (quickFilter === 'active' && p.statusKey !== 'in_progress') return false;
      if (quickFilter === 'risk' && p.riskNodeCount === 0 && p.advanceGapCny <= 0) return false;
      for (const cond of supportedConditions) {
        if (cond.field === 'department' && isOrgFilterOperator(cond.operator)) {
          const baseDeptLabel = p.departmentName || getDepartmentLabel(p.departmentKey);
          const subTrim = p.salesSubDept?.trim() ?? '';
          const hasDistinctSub = Boolean(
            subTrim &&
              subTrim !== '未标注' &&
              subTrim.toLowerCase() !== baseDeptLabel.toLowerCase() &&
              subTrim.toLowerCase() !== p.departmentKey.toLowerCase(),
          );
          const projectOrgToken = hasDistinctSub
            ? `l2:${p.departmentKey}:${subTrim}`
            : p.departmentKey;
          if (!evaluateFilterCondition(p, cond, () => projectOrgToken, filterEvalContext)) {
            return false;
          }
          continue;
        }
        if (!evaluateFilterCondition(p, cond, getProjectFilterValue, filterEvalContext)) {
          return false;
        }
      }

      if (q) {
        const hay = [
          p.projectId,
          p.contractNo,
          p.name,
          p.client,
          p.orgPath ?? '',
          p.departmentName,
          p.salesSubDept ?? '',
          p.pm,
          p.salesOwner,
          p.statusLabelZh,
          p.statusLabelEn,
          p.opportunityStatus ?? '',
          p.contractStatus,
          p.budgetReviewStatus ?? '',
          p.milestoneName ?? '',
          ...p.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const stageOrder = new Map(phaseMetas.map((s, idx) => [s.key, idx]));
    return [...list].sort((a, b) => {
      let av: string | number = 0;
      let bv: string | number = 0;
      switch (sort.key) {
        case 'name':
          av = a.name.toLowerCase();
          bv = b.name.toLowerCase();
          break;
        case 'department':
          av = (a.orgPath || a.departmentName || getDepartmentLabel(a.departmentKey)).toLowerCase();
          bv = (b.orgPath || b.departmentName || getDepartmentLabel(b.departmentKey)).toLowerCase();
          break;
        case 'stage':
          av = stageOrder.get(resolveProjectPhaseKey(a, phaseMetas) as FeishuProjectStatusKey) ?? 99;
          bv = stageOrder.get(resolveProjectPhaseKey(b, phaseMetas) as FeishuProjectStatusKey) ?? 99;
          break;
        case 'budget':
          av = a.budgetCny;
          bv = b.budgetCny;
          break;
        case 'collected':
          av = a.actualCollectionCny;
          bv = b.actualCollectionCny;
          break;
        case 'spend':
          av = a.actualSpendCny;
          bv = b.actualSpendCny;
          break;
        case 'advanceGap':
          av = a.advanceGapCny;
          bv = b.advanceGapCny;
          break;
        case 'contract':
        default:
          av = a.contractAmountCny;
          bv = b.contractAmountCny;
          break;
      }
      return (av < bv ? -1 : av > bv ? 1 : 0) * sort.dir;
    });
  }, [authorizedProjects, conditions, effectivePermissions, filterEvalContext, getDepartmentLabel, isZh, phaseMetas, quickFilter, search, sort]);

  const tableGroups = useMemo(() => {
    if (groupBy === 'none') {
      return [
        {
          key: '__all__',
          label: '',
          statusMeta: undefined as FeishuProjectStatusMeta | undefined,
          items: filteredProjects,
          contractSum: 0,
        },
      ];
    }

    const stageIdx = new Map(phaseMetas.map((s, i) => [s.key, i]));
    const buckets = new Map<
      string,
      {
        key: string;
        label: string;
        statusMeta?: FeishuProjectStatusMeta;
        items: ProjectWithInlineMilestones[];
        contractSum: number;
        order: number;
      }
    >();

    const unassignedStatus = isZh ? '未标注' : 'Unspecified';
    const unassignedPerson = isZh ? '未指定' : 'Unassigned';

    for (const p of filteredProjects) {
      let key = '';
      let label = '';
      let statusMeta: FeishuProjectStatusMeta | undefined;
      let order = 0;

      if (groupBy === 'stage') {
        const phaseKey = resolveProjectPhaseKey(p, phaseMetas);
        const meta = phaseMetas.find((m) => m.key === phaseKey) ?? p.statusMeta;
        key = phaseKey;
        label = isZh ? meta.labelZh : meta.labelEn;
        statusMeta = meta;
        order = stageIdx.get(meta.key) ?? 99;
      } else if (groupBy === 'department') {
        key = p.departmentKey;
        label = p.departmentName || getDepartmentLabel(p.departmentKey);
      } else if (groupBy === 'opportunityStatus') {
        const raw = p.opportunityStatus?.trim();
        if (!raw) {
          key = unassignedStatus;
          label = unassignedStatus;
        } else {
          try {
            const resolved = resolveOpportunityStatus(raw);
            key = resolved.labelZh;
            label = isZh ? resolved.labelZh : resolved.labelEn;
          } catch {
            key = raw;
            label = formatTaxonomyEnumLabel('opportunity_status', raw, locale);
          }
        }
      } else if (groupBy === 'contractStatus') {
        const raw = p.contractStatus.trim();
        if (!raw) {
          key = unassignedStatus;
          label = unassignedStatus;
        } else {
          try {
            const resolved = resolveContractStatus(raw);
            key = resolved.labelZh;
            label = isZh ? resolved.labelZh : resolved.labelEn;
          } catch {
            key = raw;
            label = formatTaxonomyEnumLabel('contract_status', raw, locale);
          }
        }
      } else if (groupBy === 'budgetReviewStatus') {
        const raw = isBudgetReviewAllowedByDataSource(p, effectivePermissions)
          ? p.budgetReviewStatus?.trim()
          : null;
        if (!raw) {
          key = unassignedStatus;
          label = unassignedStatus;
        } else {
          try {
            const resolved = resolveBudgetReviewStatus(raw);
            key = resolved.labelZh;
            label = isZh ? resolved.labelZh : resolved.labelEn;
          } catch {
            key = raw;
            label = formatTaxonomyEnumLabel('budget_review_status', raw, locale);
          }
        }
      } else {
        key = p.pm.trim() || unassignedPerson;
        label = p.pm.trim() ? maskName(shortName(p.pm, locale)) : unassignedPerson;
      }

      const existing = buckets.get(key);
      if (existing) {
        existing.items.push(p);
        existing.contractSum += p.contractAmountCny;
      } else {
        buckets.set(key, {
          key,
          label,
          statusMeta,
          items: [p],
          contractSum: p.contractAmountCny,
          order,
        });
      }
    }

    return Array.from(buckets.values()).sort((a, b) => {
      if (groupBy === 'stage') return a.order - b.order;
      return b.contractSum - a.contractSum || a.label.localeCompare(b.label);
    });
  }, [
    effectivePermissions,
    filteredProjects,
    getDepartmentLabel,
    groupBy,
    isZh,
    locale,
    maskName,
    phaseMetas,
  ]);

  const toggleSort = (key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 1 ? -1 : 1 }
        : { key, dir: key === 'name' || key === 'stage' ? 1 : -1 },
    );
  };

  const clearFilters = () => {
    setQuickFilter('all');
    setConditions(
      enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'projects'),
    );
    setSearch('');
  };

  const resetDisplay = () => {
    setViewMode('table');
    setGroupBy('none');
    setSort({ key: 'contract', dir: -1 });
    setColumnOrder(DEFAULT_COLUMN_ORDER);
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    setColumnWidths(DEFAULT_PROJECT_COL_WIDTHS);
    saveStoredColWidths(PROJECTS_COL_WIDTHS_KEY, DEFAULT_PROJECT_COL_WIDTHS);
    setDensity('compact');
    setShowGridlines(false);
    setShowSummaryBar(DEFAULT_PROJECT_VIEW_SETTINGS.showSummaryBar);
    setSummaryMetricIds([...DEFAULT_PROJECT_VIEW_SETTINGS.summaryMetricIds]);
    setKanbanFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.kanbanFieldId);
    setShowAllStatuses(DEFAULT_PROJECT_VIEW_SETTINGS.showAllStatuses);
    setKanbanWipLimit(DEFAULT_PROJECT_VIEW_SETTINGS.kanbanWipLimit);
    setKanbanSummaryFieldIds([...DEFAULT_PROJECT_VIEW_SETTINGS.kanbanSummaryFieldIds]);
    setTimelineFirstColumnFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineFirstColumnFieldId);
    setTimelineStartFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineStartFieldId);
    setTimelineEndFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineEndFieldId);
    setTimelineScale(DEFAULT_PROJECT_VIEW_SETTINGS.timelineScale);
    setTimelineZoom(DEFAULT_PROJECT_VIEW_SETTINGS.timelineZoom);
    setTimelineGroupFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.timelineGroupFieldId);
    setCalendarDateFieldId(DEFAULT_PROJECT_VIEW_SETTINGS.calendarDateFieldId);
    setCalendarDisplay(DEFAULT_PROJECT_VIEW_SETTINGS.calendarDisplay);
    setCalendarWeekStartsOn(DEFAULT_PROJECT_VIEW_SETTINGS.calendarWeekStartsOn);
  };

  const kanbanLanes = useMemo(
    () =>
      buildProjectBuckets({
        projects: filteredProjects,
        allProjects: authorizedProjects,
        fieldId: kanbanFieldId,
        includeEmpty: showAllStatuses,
        phaseMetas,
        resolvePhaseKey: (p) => resolveProjectPhaseKey(p, phaseMetas),
        allowedDepts,
        getDepartmentLabel,
        taxonomyEnums: dataset.meta.taxonomy?.enums,
        effectivePermissions,
        locale,
        maskName,
      }),
    [
      authorizedProjects,
      allowedDepts,
      dataset.meta.taxonomy?.enums,
      effectivePermissions,
      filteredProjects,
      getDepartmentLabel,
      kanbanFieldId,
      locale,
      maskName,
      phaseMetas,
      showAllStatuses,
    ],
  );

  const timelineDomain = useMemo(
    () =>
      buildTimelineDomain({
        projects: filteredProjects,
        focusYear,
        snapshotDate,
        timelineZoom,
        timelineScale,
        startFieldId: timelineStartFieldId,
        endFieldId: timelineEndFieldId,
        isZh,
      }),
    [
      filteredProjects,
      focusYear,
      isZh,
      snapshotDate,
      timelineEndFieldId,
      timelineScale,
      timelineStartFieldId,
      timelineZoom,
    ],
  );

  const timelineGroups = useMemo<ProjectGroupBucket[]>(() => {
    if (timelineGroupFieldId === 'none') {
      return [
        {
          key: '__all__',
          label: '',
          items: filteredProjects,
          contractSum: 0,
          order: 0,
        },
      ];
    }
    return buildProjectBuckets({
      projects: filteredProjects,
      allProjects: authorizedProjects,
      fieldId: timelineGroupFieldId,
      includeEmpty: false,
      phaseMetas,
      resolvePhaseKey: (p) => resolveProjectPhaseKey(p, phaseMetas),
      allowedDepts,
      getDepartmentLabel,
      taxonomyEnums: dataset.meta.taxonomy?.enums,
      effectivePermissions,
      locale,
      maskName,
    });
  }, [
    authorizedProjects,
    allowedDepts,
    dataset.meta.taxonomy?.enums,
    effectivePermissions,
    filteredProjects,
    getDepartmentLabel,
    locale,
    maskName,
    phaseMetas,
    timelineGroupFieldId,
  ]);

  const tableTotals = useMemo(() => {
    let contract = 0;
    let budget = 0;
    let collected = 0;
    let spend = 0;
    let advanceGap = 0;
    for (const p of filteredProjects) {
      contract += p.contractAmountCny;
      budget += p.budgetCny;
      collected += p.actualCollectionCny;
      spend += p.actualSpendCny;
      advanceGap += p.advanceGapCny;
    }
    const collPct = contract > 0 ? Math.round((collected / contract) * 100) : 0;
    return { contract, budget, collected, spend, advanceGap, collPct };
  }, [filteredProjects]);

  const timelineTrackWidth = timelineDomain.trackWidth;

  const quickSegments: Segment[] = useMemo(
    () => [
      {
        value: 'all',
        label: isZh ? '全部' : 'All',
        accessory: <span className={styles.segCount}>{quickCounts.all}</span>,
      },
      {
        value: 'active',
        label: isZh ? '交付中' : 'Active',
        accessory: <span className={styles.segCount}>{quickCounts.active}</span>,
      },
      {
        value: 'risk',
        label: isZh ? '垫资/风险' : 'At Risk',
        accessory: <span className={styles.segCount}>{quickCounts.risk}</span>,
      },
    ],
    [isZh, quickCounts.active, quickCounts.all, quickCounts.risk],
  );

  const displayColumns: DisplayColumnItem[] = useMemo(
    () => [
      { id: 'name', label: isZh ? '项目名称' : 'Project', primary: true, pinned: true },
      { id: 'contractNo', label: isZh ? '合同编号' : 'Contract No' },
      { id: 'client', label: isZh ? '客户名称' : 'Client' },
      { id: 'department', label: isZh ? '组织' : 'Organization' },
      { id: 'stage', label: isZh ? '项目阶段' : 'Stage' },
      { id: 'opportunityStatus', label: isZh ? '商机状态' : 'Opportunity Status' },
      { id: 'contractStatus', label: isZh ? '合同状态' : 'Contract Status' },
      { id: 'budgetReviewStatus', label: isZh ? '预算评审状态' : 'Budget Review' },
      { id: 'pm', label: isZh ? '交付经理' : 'Delivery PM' },
      { id: 'sales', label: isZh ? '客户经理' : 'Account Manager' },
      { id: 'tags', label: isZh ? '标签' : 'Tags' },
      { id: 'contract', label: isZh ? '合同金额' : 'Contract Amount' },
      { id: 'budget', label: isZh ? '核定预算' : 'Approved Budget' },
      { id: 'collected', label: isZh ? '已回款' : 'Collected' },
      { id: 'spend', label: isZh ? '已支出' : 'Actual Spend' },
      { id: 'advanceGap', label: isZh ? '垫资敞口' : 'Advance Gap' },
      { id: 'milestone', label: isZh ? '当前里程碑' : 'Current Milestone' },
    ],
    [isZh],
  );

  const visibleOrderedColumns = useMemo(() => {
    const rest = columnOrder.filter((id) => id !== 'name' && visibleColumns[id]);
    return ['name' as ProjectColId, ...rest];
  }, [columnOrder, visibleColumns]);

  const totalTableWidth = useMemo(
    () => visibleOrderedColumns.reduce((sum, id) => sum + columnWidths[id], 0),
    [columnWidths, visibleOrderedColumns],
  );

  const calendarCells = useMemo(
    () => buildCalendarCells(calendarMonth, calendarWeekStartsOn),
    [calendarMonth, calendarWeekStartsOn],
  );

  const calendarWeekdays = useMemo(
    () => getCalendarWeekdays(isZh, calendarWeekStartsOn),
    [calendarWeekStartsOn, isZh],
  );

  const calendarEventsByDate = useMemo(
    () =>
      buildCalendarEventsByDate({
        projects: filteredProjects,
        dateFieldId: calendarDateFieldId,
        isZh,
      }),
    [calendarDateFieldId, filteredProjects, isZh],
  );

  const calendarMonthAgendaGroups = useMemo(() => {
    if (!calendarMonth || !/^\d{4}-\d{2}$/.test(calendarMonth)) return [];
    const prefix = `${calendarMonth}-`;
    return Array.from(calendarEventsByDate.entries())
      .filter(([date]) => date.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, events]) => ({ date, events }));
  }, [calendarEventsByDate, calendarMonth]);

  const calendarMonthEventCount = useMemo(
    () => calendarMonthAgendaGroups.reduce((sum, g) => sum + g.events.length, 0),
    [calendarMonthAgendaGroups],
  );

  const nearestEventMonth = useMemo(() => {
    const months = new Set<string>();
    for (const date of calendarEventsByDate.keys()) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) months.add(date.slice(0, 7));
    }
    const sorted = Array.from(months).sort();
    return sorted[sorted.length - 1] ?? null;
  }, [calendarEventsByDate]);

  const calendarMonthLabel = useMemo(() => {
    if (!calendarMonth || !/^\d{4}-\d{2}$/.test(calendarMonth)) return '—';
    const [y, m] = calendarMonth.split('-');
    if (isZh) return `${y}年${Number(m)}月`;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
    return dt.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }, [calendarMonth, isZh]);

  const colResizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      colResizeCleanupRef.current?.();
      colResizeCleanupRef.current = null;
    },
    [],
  );

  const startColResize = (
    colId: ProjectColId,
    e: ReactPointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    colResizeCleanupRef.current?.();
    const startX = e.clientX;
    const startWidth = columnWidths[colId];
    const minW = colId === 'name' ? 220 : 88;
    const maxW = colId === 'name' ? 560 : 420;
    const initialWidths = columnWidths;
    let latestWidths = initialWidths;

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.round(
        Math.min(maxW, Math.max(minW, startWidth + (ev.clientX - startX))),
      );
      latestWidths = { ...initialWidths, [colId]: nextW };
      setColumnWidths(latestWidths);
    };

    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (colResizeCleanupRef.current === detach) {
        colResizeCleanupRef.current = null;
      }
    };

    const onUp = () => {
      detach();
      saveStoredColWidths(PROJECTS_COL_WIDTHS_KEY, latestWidths);
    };

    colResizeCleanupRef.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetColWidth = (
    colId: ProjectColId,
    e: ReactMouseEvent<HTMLDivElement>,
  ) => {
    e.stopPropagation();
    const next = { ...columnWidths, [colId]: DEFAULT_PROJECT_COL_WIDTHS[colId] };
    setColumnWidths(next);
    saveStoredColWidths(PROJECTS_COL_WIDTHS_KEY, next);
  };

  const sortIcon = (key: SortKey) => {
    if (sort.key !== key) {
      return <ArrowDown size={12} strokeWidth={2} className={styles.sortGhost} aria-hidden="true" />;
    }
    return sort.dir === 1 ? (
      <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
    ) : (
      <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
    );
  };

  const handleResizeKeyDown = (
    colId: ProjectColId,
    e: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    const minW = colId === 'name' ? 220 : 88;
    const maxW = colId === 'name' ? 560 : 420;
    const step = e.shiftKey ? 32 : 16;
    let nextW: number | null = null;
    if (e.key === 'ArrowRight') {
      nextW = Math.min(maxW, columnWidths[colId] + step);
    } else if (e.key === 'ArrowLeft') {
      nextW = Math.max(minW, columnWidths[colId] - step);
    } else if (e.key === 'Home') {
      nextW = DEFAULT_PROJECT_COL_WIDTHS[colId];
    }
    if (nextW === null) return;
    e.preventDefault();
    e.stopPropagation();
    const next = { ...columnWidths, [colId]: nextW };
    setColumnWidths(next);
    saveStoredColWidths(PROJECTS_COL_WIDTHS_KEY, next);
  };

  const renderResizeHandle = (colId: ProjectColId) => {
    const minW = colId === 'name' ? 220 : 88;
    const maxW = colId === 'name' ? 560 : 420;
    return (
      <div
        className={styles.colResizeHandle}
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuenow={columnWidths[colId]}
        aria-valuemin={minW}
        aria-valuemax={maxW}
        aria-label={isZh ? '调整列宽（左右方向键调整，Home 重置）' : 'Resize column (Left/Right arrows, Home to reset)'}
        onPointerDown={(e) => startColResize(colId, e)}
        onDoubleClick={(e) => resetColWidth(colId, e)}
        onKeyDown={(e) => handleResizeKeyDown(colId, e)}
        onClick={(e) => e.stopPropagation()}
      />
    );
  };

  const renderSortableHeader = (
    colId: ProjectColId,
    sortKey: SortKey,
    label: string,
    opts?: { sticky?: boolean; alignEnd?: boolean },
  ) => (
    <th
      key={colId}
      scope="col"
      className={opts?.sticky ? styles.stickyCol : undefined}
      data-align={opts?.alignEnd ? 'end' : undefined}
      aria-sort={
        sort.key === sortKey ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined
      }
    >
      <button
        type="button"
        className={styles.sortBtn}
        data-active={sort.key === sortKey ? 'true' : undefined}
        onClick={() => toggleSort(sortKey)}
      >
        <span>{label}</span>
        {sortIcon(sortKey)}
      </button>
      {renderResizeHandle(colId)}
    </th>
  );

  const renderColumnHeader = (colId: ProjectColId) => {
    switch (colId) {
      case 'name':
        return renderSortableHeader(colId, 'name', isZh ? '项目名称' : 'Project', { sticky: true });
      case 'stage':
        return renderSortableHeader(colId, 'stage', isZh ? '项目阶段' : 'Stage');
      case 'contract':
        return renderSortableHeader(colId, 'contract', isZh ? '合同金额' : 'Contract Amount', { alignEnd: true });
      case 'budget':
        return renderSortableHeader(colId, 'budget', isZh ? '核定预算' : 'Approved Budget', { alignEnd: true });
      case 'collected':
        return renderSortableHeader(colId, 'collected', isZh ? '已回款' : 'Collected', { alignEnd: true });
      case 'spend':
        return renderSortableHeader(colId, 'spend', isZh ? '已支出' : 'Actual Spend', { alignEnd: true });
      case 'advanceGap':
        return renderSortableHeader(colId, 'advanceGap', isZh ? '垫资敞口' : 'Advance Gap', { alignEnd: true });
      case 'department':
        return renderSortableHeader(colId, 'department', isZh ? '组织' : 'Organization');
      default: {
        const labels: Record<
          Exclude<ProjectColId, 'name' | 'department' | 'stage' | 'contract' | 'budget' | 'collected' | 'spend' | 'advanceGap'>,
          string
        > = {
          contractNo: isZh ? '合同编号' : 'Contract No',
          client: isZh ? '客户名称' : 'Client',
          opportunityStatus: isZh ? '商机状态' : 'Opportunity',
          contractStatus: isZh ? '合同状态' : 'Contract Status',
          budgetReviewStatus: isZh ? '预算评审状态' : 'Budget Review',
          pm: isZh ? '交付经理' : 'Delivery PM',
          sales: isZh ? '客户经理' : 'Account Manager',
          tags: isZh ? '标签' : 'Tags',
          milestone: isZh ? '当前里程碑' : 'Current Milestone',
        };
        return (
          <th key={colId} scope="col">
            {labels[colId]}
            {renderResizeHandle(colId)}
          </th>
        );
      }
    }
  };

  const renderColumnCell = (p: ProjectWithInlineMilestones, colId: ProjectColId) => {
    const hasOverdueMilestone = p.milestones.some((m) => m.status === 'overdue');
    const hasRiskMilestone = p.milestones.some((m) => m.status === 'risk');
    const gapTone =
      p.advanceGapCny > 0 ? 'danger' : p.advanceGapCny < 0 ? 'success' : undefined;
    const deptBaseLabel = p.departmentName || getDepartmentLabel(p.departmentKey);
    const deptLabel = p.orgPath
      ? p.orgPath
      : p.salesSubDept && p.salesSubDept.trim() !== '未标注' && p.salesSubDept.trim() !== deptBaseLabel
        ? `${deptBaseLabel} / ${p.salesSubDept.trim()}`
        : deptBaseLabel;

    switch (colId) {
      case 'name': {
        const favorited = isProjectFavorited(p.contractNo);
        return (
          <td key={colId} className={styles.stickyCol}>
            <div className={styles.nameCellInner}>
              <div className={styles.nameTextStack}>
                <EntityRelationValue
                  entityType="project"
                  entityId={p.contractNo}
                  label={p.name}
                  as="link"
                  className={styles.projectLink}
                >
                  <ProjectField name={p.name} />
                </EntityRelationValue>
                {p.projectId && (
                  <span className={styles.projectIdSub}>
                    <ContractField code={p.projectId} />
                  </span>
                )}
              </div>
              <button
                type="button"
                className={styles.rowStarBtn}
                data-favorited={favorited ? 'true' : undefined}
                aria-pressed={favorited}
                aria-label={
                  favorited
                    ? `${t.favorites.removeProject}: ${maskTooltip(p.name)}`
                    : `${t.favorites.addProject}: ${maskTooltip(p.name)}`
                }
                title={favorited ? t.favorites.removeProject : t.favorites.addProject}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavoriteProject({
                    contractNo: p.contractNo,
                    name: p.name,
                  });
                }}
              >
                <Star
                  size={13}
                  strokeWidth={1.75}
                  fill={favorited ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>
            </div>
          </td>
        );
      }
      case 'contractNo':
        return (
          <td key={colId} className={styles.monoCell}>
            <EntityRelationValue
              entityType="project"
              entityId={p.contractNo}
              label={p.contractNo}
              sourceContext="projects"
            >
              <ContractField code={p.contractNo} />
            </EntityRelationValue>
          </td>
        );
      case 'client':
        return (
          <td key={colId}>
            {p.client ? (
              <EntityRelationValue
                entityType="client"
                entityId={p.client}
                label={p.client}
                sourceContext="clients"
                className={styles.clientCell}
              >
                <ProjectField name={p.client} />
              </EntityRelationValue>
            ) : (
              '—'
            )}
          </td>
        );
      case 'department': {
        const l2Name = resolveProjectL2SubDept(p, deptBaseLabel);
        return (
          <td key={colId} className={styles.singleTextCell}>
            {l2Name ? (
              <>
                <EntityRelationValue
                  entityType="department"
                  entityId={p.departmentKey}
                  label={deptBaseLabel}
                  sourceContext="projects"
                />
                {' / '}
                <EntityRelationValue
                  entityType="department"
                  entityId={makeL2DepartmentKey(l2Name, p.departmentKey)}
                  label={l2Name}
                  sourceContext="projects"
                />
              </>
            ) : (
              <EntityRelationValue
                entityType="department"
                entityId={p.departmentKey}
                label={deptLabel}
                sourceContext="projects"
              />
            )}
          </td>
        );
      }
      case 'stage':
        return (
          <td key={colId}>
            <span className={styles.statusPill} data-tone={p.statusMeta.tone}>
              <StatusGlyph meta={p.statusMeta} size={12} />
              <span>{isZh ? p.statusMeta.labelZh : p.statusMeta.labelEn}</span>
            </span>
          </td>
        );
      case 'opportunityStatus':
        return (
          <td key={colId} className={styles.singleTextCell}>
            {p.opportunityStatus
              ? formatTaxonomyEnumLabel('opportunity_status', p.opportunityStatus, locale)
              : '—'}
          </td>
        );
      case 'contractStatus':
        return (
          <td key={colId} className={styles.singleTextCell}>
            {p.contractStatus
              ? formatTaxonomyEnumLabel('contract_status', p.contractStatus, locale)
              : '—'}
          </td>
        );
      case 'budgetReviewStatus':
        return (
          <td key={colId} className={styles.singleTextCell}>
            {isBudgetReviewAllowedByDataSource(p, effectivePermissions) && p.budgetReviewStatus
              ? formatTaxonomyEnumLabel('budget_review_status', p.budgetReviewStatus, locale)
              : '—'}
          </td>
        );
      case 'pm':
        return (
          <td key={colId} className={styles.singleTextCell}>
            {p.pm ? (
              <EntityRelationValue
                entityType="person"
                entityId={p.pm}
                label={p.pm}
                sourceContext="projects"
              >
                <PersonField
                  name={p.pm}
                  userId={p.pmUserId}
                  displayText={shortName(p.pm, locale)}
                  showAvatar
                />
              </EntityRelationValue>
            ) : (
              '—'
            )}
          </td>
        );
      case 'sales':
        return (
          <td key={colId} className={styles.singleTextCell}>
            {p.salesOwner ? (
              <EntityRelationValue
                entityType="person"
                entityId={p.salesOwner}
                label={p.salesOwner}
                sourceContext="projects"
              >
                <PersonField
                  name={p.salesOwner}
                  userId={p.salesOwnerUserId}
                  displayText={shortName(p.salesOwner, locale)}
                  showAvatar
                />
              </EntityRelationValue>
            ) : (
              '—'
            )}
          </td>
        );
      case 'tags':
        return (
          <td key={colId}>
            {p.tags.length > 0 || p.isEarlyEntry ? (
              <div className={styles.tagsCell}>
                {p.isEarlyEntry && (
                  <span className={styles.earlyEntryChip}>
                    {isZh ? '提前入场' : 'Early'}
                  </span>
                )}
                {p.tags.slice(0, 2).map((tag) => (
                  <span key={tag} className={styles.tagChip}>
                    {formatTaxonomyEnumLabel('project_tag', tag, locale)}
                  </span>
                ))}
                {p.tags.length > 2 && (
                  <span className={styles.tagMore}>+{p.tags.length - 2}</span>
                )}
              </div>
            ) : (
              <span className={styles.mutedDash}>—</span>
            )}
          </td>
        );
      case 'contract':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {formatCompactCurrency(p.contractAmountCny)}
          </td>
        );
      case 'budget':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {p.budgetCny > 0 ? formatCompactCurrency(p.budgetCny) : '—'}
          </td>
        );
      case 'collected':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {formatCompactCurrency(p.actualCollectionCny)}
          </td>
        );
      case 'spend':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {formatCompactCurrency(p.actualSpendCny)}
          </td>
        );
      case 'advanceGap':
        return (
          <td
            key={colId}
            data-align="end"
            className={styles.pctCell}
            data-tone={gapTone}
          >
            {formatCompactCurrency(p.advanceGapCny, { signed: true })}
          </td>
        );
      case 'milestone': {
        const milestoneSummary =
          p.milestoneName ||
          (p.milestones.length > 0
            ? `${p.completedNodeCount}/${p.milestones.length}`
            : '—');
        return (
          <td key={colId}>
            {p.milestones.length === 0 ? (
              <span className={styles.milestoneEmpty}>{milestoneSummary}</span>
            ) : (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={styles.milestoneTrigger}
                    title={milestoneSummary}
                    aria-label={`${isZh ? '查看里程碑' : 'Milestones'}: ${milestoneSummary}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MilestoneRing
                      done={p.completedNodeCount}
                      total={p.milestones.length}
                      hasRisk={hasRiskMilestone}
                      hasOverdue={hasOverdueMilestone}
                    />
                    <span className={styles.milestoneCount}>{milestoneSummary}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" onClick={(e) => e.stopPropagation()}>
                  <div className={styles.milestonePopover}>
                    <div className={styles.milestonePopHead}>
                      <span className={styles.milestonePopTitle}>
                        {isZh ? '项目节点与里程碑' : 'Project Milestones'}
                      </span>
                      <span className={styles.milestonePopMeta}>
                        {p.completedNodeCount}/{p.milestones.length}
                      </span>
                    </div>
                    <ScrollArea axis="vertical" overscroll="contain" className={styles.milestonePopScroll}>
                      <div className={styles.milestonePopList}>
                        {p.milestones.map((m) => (
                          <div
                            key={m.id}
                            className={styles.milestonePopRow}
                            title={maskTooltip(`${m.date} · ${m.label} (${milestoneStatusLabel(m.status, t)})${m.amountCny !== undefined ? ` · ${formatCurrency(m.amountCny)}` : ''}`)}
                          >
                            <span
                              className={styles.nodeDot}
                              data-status={m.status}
                              aria-hidden="true"
                            />
                            <span className={styles.milestonePopDate}>{m.date}</span>
                            <span className={styles.milestonePopName}>{m.label}</span>
                            {m.amountCny !== undefined && (
                              <span className={styles.milestonePopAmt}>
                                {formatCompactCurrency(m.amountCny)}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </div>
                </PopoverContent>
              </Popover>
            )}
          </td>
        );
      }
    }
  };

  const summaryMetricOptions = useMemo(
    () => [
      { id: 'contract', label: isZh ? '合同金额' : 'Contract' },
      { id: 'budget', label: isZh ? '核定预算' : 'Budget' },
      { id: 'collected', label: isZh ? '已回款' : 'Collected' },
      { id: 'spend', label: isZh ? '已支出' : 'Spend' },
      { id: 'advanceGap', label: isZh ? '垫资敞口' : 'Advance Gap' },
    ],
    [isZh],
  );

  const projectGroupOptions = useMemo(
    () => [
      { value: 'none', label: t.displayMenu.groupNone },
      { value: 'stage', label: isZh ? '项目阶段' : 'Project Stage' },
      { value: 'department', label: isZh ? '组织' : 'Organization' },
      { value: 'opportunityStatus', label: isZh ? '商机状态' : 'Opportunity Status' },
      { value: 'contractStatus', label: isZh ? '合同状态' : 'Contract Status' },
      { value: 'budgetReviewStatus', label: isZh ? '预算评审状态' : 'Budget Review' },
      { value: 'pm', label: isZh ? '交付经理' : 'Delivery PM' },
    ],
    [isZh, t.displayMenu.groupNone],
  );

  const kanbanFieldOptions = useMemo(
    () => [
      { value: 'stage', label: isZh ? '项目阶段' : 'Project Stage' },
      { value: 'department', label: isZh ? '组织' : 'Organization' },
      { value: 'opportunityStatus', label: isZh ? '商机状态' : 'Opportunity Status' },
      { value: 'contractStatus', label: isZh ? '合同状态' : 'Contract Status' },
      { value: 'budgetReviewStatus', label: isZh ? '预算评审状态' : 'Budget Review' },
      { value: 'pm', label: isZh ? '交付经理' : 'Delivery PM' },
    ],
    [isZh],
  );

  const kanbanSummaryFieldOptions = useMemo(
    () => [
      { id: 'contractNo', label: isZh ? '合同编号' : 'Contract No' },
      { id: 'client', label: isZh ? '客户名称' : 'Client' },
      { id: 'department', label: isZh ? '组织' : 'Organization' },
      { id: 'stage', label: isZh ? '项目阶段' : 'Project Stage' },
      { id: 'pm', label: isZh ? '交付经理' : 'Delivery PM' },
      { id: 'budgetReviewStatus', label: isZh ? '预算评审状态' : 'Budget Review' },
      { id: 'advanceGap', label: isZh ? '垫资敞口' : 'Advance Gap' },
      { id: 'milestone', label: isZh ? '当前里程碑' : 'Current Milestone' },
      { id: 'tags', label: isZh ? '标签' : 'Tags' },
    ],
    [isZh],
  );

  const timelineFirstColumnOptions = useMemo(
    () => [
      { value: 'name', label: isZh ? '项目名称' : 'Project Name' },
      { value: 'contractNo', label: isZh ? '合同编号' : 'Contract No' },
      { value: 'client', label: isZh ? '客户名称' : 'Client' },
      { value: 'department', label: isZh ? '组织' : 'Organization' },
      { value: 'pm', label: isZh ? '交付经理' : 'Delivery PM' },
    ],
    [isZh],
  );

  const timelineStartFieldOptions = useMemo(
    () => [
      { value: 'ganttStart', label: isZh ? '计划开始（默认）' : 'Planned Start' },
      { value: 'kickoffDate', label: isZh ? '启动日期' : 'Kickoff Date' },
      { value: 'archiveDate', label: isZh ? '归档日期' : 'Archive Date' },
      { value: 'milestoneDate', label: isZh ? '里程碑日期' : 'Milestone Date' },
    ],
    [isZh],
  );

  const timelineEndFieldOptions = useMemo(
    () => [
      { value: 'ganttEnd', label: isZh ? '计划结束（默认）' : 'Planned End' },
      { value: 'acceptanceDate', label: isZh ? '验收日期' : 'Acceptance Date' },
      { value: 'milestoneDate', label: isZh ? '里程碑日期' : 'Milestone Date' },
      { value: 'none', label: t.displayMenu.timelineNoEndDate },
    ],
    [isZh, t.displayMenu.timelineNoEndDate],
  );

  const calendarDateFieldOptions = useMemo(
    () => [
      { value: 'milestones', label: isZh ? '项目里程碑（默认）' : 'Milestones' },
      { value: 'kickoffDate', label: isZh ? '启动日期' : 'Kickoff Date' },
      { value: 'acceptanceDate', label: isZh ? '验收日期' : 'Acceptance Date' },
      { value: 'ganttStart', label: isZh ? '计划开始' : 'Planned Start' },
      { value: 'ganttEnd', label: isZh ? '计划结束' : 'Planned End' },
      { value: 'archiveDate', label: isZh ? '归档日期' : 'Archive Date' },
    ],
    [isZh],
  );

  const isActiveViewSettingsModified = useMemo(() => {
    if (viewMode === 'table' || viewMode === 'list') {
      return (
        density !== 'compact' ||
        showGridlines !== false ||
        showSummaryBar !== DEFAULT_PROJECT_VIEW_SETTINGS.showSummaryBar ||
        !stringArraysEqual(summaryMetricIds, DEFAULT_PROJECT_VIEW_SETTINGS.summaryMetricIds)
      );
    }
    if (viewMode === 'kanban') {
      return (
        kanbanFieldId !== DEFAULT_PROJECT_VIEW_SETTINGS.kanbanFieldId ||
        showAllStatuses !== DEFAULT_PROJECT_VIEW_SETTINGS.showAllStatuses ||
        kanbanWipLimit !== DEFAULT_PROJECT_VIEW_SETTINGS.kanbanWipLimit ||
        kanbanSummaryFieldIds.length > 0
      );
    }
    if (viewMode === 'timeline') {
      return (
        timelineFirstColumnFieldId !== DEFAULT_PROJECT_VIEW_SETTINGS.timelineFirstColumnFieldId ||
        timelineStartFieldId !== DEFAULT_PROJECT_VIEW_SETTINGS.timelineStartFieldId ||
        timelineEndFieldId !== DEFAULT_PROJECT_VIEW_SETTINGS.timelineEndFieldId ||
        timelineScale !== DEFAULT_PROJECT_VIEW_SETTINGS.timelineScale ||
        timelineZoom !== DEFAULT_PROJECT_VIEW_SETTINGS.timelineZoom ||
        timelineGroupFieldId !== DEFAULT_PROJECT_VIEW_SETTINGS.timelineGroupFieldId
      );
    }
    return (
      calendarDateFieldId !== DEFAULT_PROJECT_VIEW_SETTINGS.calendarDateFieldId ||
      calendarDisplay !== DEFAULT_PROJECT_VIEW_SETTINGS.calendarDisplay ||
      calendarWeekStartsOn !== DEFAULT_PROJECT_VIEW_SETTINGS.calendarWeekStartsOn
    );
  }, [
    calendarDateFieldId,
    calendarDisplay,
    calendarWeekStartsOn,
    density,
    kanbanFieldId,
    kanbanSummaryFieldIds.length,
    kanbanWipLimit,
    showAllStatuses,
    showGridlines,
    showSummaryBar,
    summaryMetricIds,
    timelineEndFieldId,
    timelineFirstColumnFieldId,
    timelineGroupFieldId,
    timelineScale,
    timelineStartFieldId,
    timelineZoom,
    viewMode,
  ]);

  const activeCalendarDateFieldLabel =
    calendarDateFieldOptions.find((o) => o.value === calendarDateFieldId)?.label ??
    calendarDateFieldOptions[0]!.label;

  const timelineFirstColumnHeaderLabel = useMemo(() => {
    switch (timelineFirstColumnFieldId) {
      case 'contractNo':
        return isZh ? '合同编号（每行 1 项目）' : 'Contract No (1 row / project)';
      case 'client':
        return isZh ? '客户名称（每行 1 项目）' : 'Client (1 row / project)';
      case 'department':
        return isZh ? '组织（每行 1 项目）' : 'Organization (1 row / project)';
      case 'pm':
        return isZh ? '交付经理（每行 1 项目）' : 'Delivery PM (1 row / project)';
      case 'name':
      default:
        return isZh ? '项目 / 合同（每行 1 项目）' : 'Project (1 row / project)';
    }
  }, [isZh, timelineFirstColumnFieldId]);

  const renderTimelineFirstColumnCell = (p: ProjectWithInlineMilestones) => {
    const deptBaseLabel = p.departmentName || getDepartmentLabel(p.departmentKey);
    const l2Sub = resolveProjectL2SubDept(p, deptBaseLabel);
    const deptLabel = p.orgPath || (l2Sub ? `${deptBaseLabel} / ${l2Sub}` : deptBaseLabel);
    const deptEntityId = l2Sub ? makeL2DepartmentKey(l2Sub, p.departmentKey) : p.departmentKey;

    let primaryRelation: ReactNode;
    switch (timelineFirstColumnFieldId) {
      case 'contractNo':
        primaryRelation = (
          <EntityRelationValue
            entityType="project"
            entityId={p.contractNo}
            label={p.contractNo}
            as="link"
            sourceContext="projects"
            className={styles.timelineProjectName}
          >
            <ContractField code={p.contractNo} />
          </EntityRelationValue>
        );
        break;
      case 'client':
        primaryRelation = p.client ? (
          <EntityRelationValue
            entityType="client"
            entityId={p.client}
            label={p.client}
            as="link"
            sourceContext="projects"
            className={styles.timelineProjectName}
          >
            <ProjectField name={p.client} />
          </EntityRelationValue>
        ) : (
          <span className={styles.timelineProjectName}>—</span>
        );
        break;
      case 'department':
        primaryRelation = (
          <EntityRelationValue
            entityType="department"
            entityId={deptEntityId}
            label={deptLabel}
            as="link"
            sourceContext="projects"
            className={styles.timelineProjectName}
          />
        );
        break;
      case 'pm':
        primaryRelation = p.pm ? (
          <EntityRelationValue
            entityType="person"
            entityId={p.pm}
            label={shortName(p.pm, locale)}
            as="link"
            sourceContext="projects"
            className={styles.timelineProjectName}
          >
            <PersonField
              name={p.pm}
              userId={p.pmUserId}
              displayText={shortName(p.pm, locale)}
            />
          </EntityRelationValue>
        ) : (
          <span className={styles.timelineProjectName}>—</span>
        );
        break;
      case 'name':
      default:
        primaryRelation = (
          <EntityRelationValue
            entityType="project"
            entityId={p.contractNo}
            label={p.name}
            as="link"
            sourceContext="projects"
            className={styles.timelineProjectName}
          >
            <ProjectField name={p.name} />
          </EntityRelationValue>
        );
        break;
    }

    return (
      <div className={styles.timelineProjectInfo}>
        {primaryRelation}
        <span className={styles.timelineProjectMeta}>
          {timelineFirstColumnFieldId === 'name' ? (
            <>
              <ContractField code={p.contractNo} /> · {isZh ? p.statusMeta.labelZh : p.statusMeta.labelEn}
            </>
          ) : (
            <>
              <ProjectField name={p.name} /> · {isZh ? p.statusMeta.labelZh : p.statusMeta.labelEn}
            </>
          )}
        </span>
      </div>
    );
  };

  const renderSummaryFooterBar = () => {
    if (!showSummaryBar) return null;
    const selected = new Set(summaryMetricIds);
    return (
      <div className={styles.tableFooterBar} data-testid="projects-summary-bar">
        <span className={styles.tableFooterCount}>
          {filteredProjects.length} {isZh ? '个项目' : 'projects'}
        </span>
        {summaryMetricIds.length > 0 && (
          <div className={styles.tableFooterMetrics}>
            {selected.has('contract') && (
              <span className={styles.tableFooterItem} data-summary-metric="contract">
                <span className={styles.tableFooterLabel}>{isZh ? '合同金额' : 'Contract'}</span>
                <span className={styles.tableFooterVal}>
                  {formatCompactCurrency(tableTotals.contract)}
                </span>
              </span>
            )}
            {selected.has('budget') && (
              <span className={styles.tableFooterItem} data-summary-metric="budget">
                <span className={styles.tableFooterLabel}>{isZh ? '核定预算' : 'Budget'}</span>
                <span className={styles.tableFooterVal}>
                  {formatCompactCurrency(tableTotals.budget)}
                </span>
              </span>
            )}
            {selected.has('collected') && (
              <span className={styles.tableFooterItem} data-summary-metric="collected">
                <span className={styles.tableFooterLabel}>{isZh ? '已回款' : 'Collected'}</span>
                <span className={styles.tableFooterVal}>
                  {formatCompactCurrency(tableTotals.collected)}
                </span>
                <span className={styles.tableFooterSub}>({tableTotals.collPct}%)</span>
              </span>
            )}
            {selected.has('spend') && (
              <span className={styles.tableFooterItem} data-summary-metric="spend">
                <span className={styles.tableFooterLabel}>{isZh ? '已支出' : 'Spend'}</span>
                <span className={styles.tableFooterVal}>
                  {formatCompactCurrency(tableTotals.spend)}
                </span>
              </span>
            )}
            {selected.has('advanceGap') && (
              <span className={styles.tableFooterItem} data-summary-metric="advanceGap">
                <span className={styles.tableFooterLabel}>{isZh ? '垫资敞口' : 'Advance Gap'}</span>
                <span className={styles.tableFooterVal}>
                  {formatCompactCurrency(tableTotals.advanceGap, { signed: true })}
                </span>
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  const displayMenuNode = (
    <DisplayMenu
      layouts={[
        { value: 'table', label: t.projectsPage.tableView },
        { value: 'kanban', label: t.projectsPage.kanbanView },
        { value: 'timeline', label: t.projectsPage.timelineView },
        { value: 'calendar', label: t.projectsPage.calendarView },
        { value: 'list', label: t.projectsPage.listView },
      ]}
      layout={viewMode}
      onLayoutChange={(next) => setViewMode(next as FavoriteViewMode)}
      groupOptions={projectGroupOptions}
      groupBy={groupBy}
      onGroupByChange={(next) => setGroupBy(next as ProjectGroupBy)}
      sortOptions={[
        { value: 'contract', label: isZh ? '合同金额' : 'Contract Amount' },
        { value: 'budget', label: isZh ? '核定预算' : 'Approved Budget' },
        { value: 'collected', label: isZh ? '已回款' : 'Collected' },
        { value: 'spend', label: isZh ? '已支出' : 'Actual Spend' },
        { value: 'advanceGap', label: isZh ? '垫资敞口' : 'Advance Gap' },
        { value: 'name', label: isZh ? '项目名称' : 'Project' },
        { value: 'department', label: isZh ? '组织' : 'Organization' },
        { value: 'stage', label: isZh ? '项目阶段' : 'Stage' },
      ]}
      sortBy={sort.key}
      sortDirection={sort.dir === 1 ? 'asc' : 'desc'}
      onSortByChange={(next) =>
        setSort((prev) => ({ ...prev, key: next as SortKey }))
      }
      onSortDirectionChange={(dir) =>
        setSort((prev) => ({ ...prev, dir: dir === 'asc' ? 1 : -1 }))
      }
      columns={displayColumns}
      columnOrder={columnOrder}
      visibleColumns={visibleColumns}
      onColumnOrderChange={(nextOrder) =>
        setColumnOrder(nextOrder as ProjectColId[])
      }
      onColumnVisibilityChange={(colId, visible) =>
        setVisibleColumns((prev) => ({
          ...prev,
          [colId as ProjectColId]: colId === 'name' ? true : visible,
        }))
      }
      density={density}
      onDensityChange={setDensity}
      showGridlines={showGridlines}
      onShowGridlinesChange={setShowGridlines}
      viewTypeSettings={{
        activeViewType: viewMode,
        isModified: isActiveViewSettingsModified,
        table: {
          showSummaryBar,
          onShowSummaryBarChange: setShowSummaryBar,
          summaryMetrics: summaryMetricOptions,
          selectedSummaryMetricIds: summaryMetricIds,
          onToggleSummaryMetric: (metricId, checked) =>
            setSummaryMetricIds((prev) =>
              normalizeSummaryMetricIds(
                checked
                  ? [...prev, metricId]
                  : prev.filter((id) => id !== metricId),
              ),
            ),
        },
        kanban: {
          fieldOptions: kanbanFieldOptions,
          fieldId: kanbanFieldId,
          onFieldIdChange: (next) => setKanbanFieldId(normalizeKanbanFieldId(next)),
          showAllStatuses,
          onShowAllStatusesChange: setShowAllStatuses,
          wipLimit: kanbanWipLimit,
          onWipLimitChange: (next) => setKanbanWipLimit(normalizeKanbanWipLimit(next)),
          summaryFields: kanbanSummaryFieldOptions,
          summaryFieldIds: kanbanSummaryFieldIds,
          onToggleSummaryField: (fieldId, checked) =>
            setKanbanSummaryFieldIds((prev) =>
              normalizeKanbanSummaryFieldIds(
                checked
                  ? [...prev, fieldId]
                  : prev.filter((id) => id !== fieldId),
              ),
            ),
        },
        timeline: {
          firstColumnOptions: timelineFirstColumnOptions,
          firstColumnFieldId: timelineFirstColumnFieldId,
          onFirstColumnFieldIdChange: (next) =>
            setTimelineFirstColumnFieldId(normalizeTimelineFirstColumnFieldId(next)),
          startFieldOptions: timelineStartFieldOptions,
          startFieldId: timelineStartFieldId,
          onStartFieldIdChange: (next) =>
            setTimelineStartFieldId(normalizeTimelineStartFieldId(next)),
          endFieldOptions: timelineEndFieldOptions,
          endFieldId: timelineEndFieldId,
          onEndFieldIdChange: (next) =>
            setTimelineEndFieldId(normalizeTimelineEndFieldId(next)),
          zoomOptions: [
            { value: 'focus', label: String(focusYear) },
            { value: 'full', label: isZh ? '全周期' : 'Full' },
          ],
          zoom: timelineZoom,
          onZoomChange: (next) => setTimelineZoom(normalizeTimelineZoom(next)),
          scaleOptions: [
            { value: 'week', label: t.displayMenu.timelineScaleWeek },
            { value: 'month', label: t.displayMenu.timelineScaleMonth },
            { value: 'quarter', label: t.displayMenu.timelineScaleQuarter },
          ],
          scale: timelineScale,
          onScaleChange: (next) => setTimelineScale(normalizeTimelineScale(next)),
          groupOptions: projectGroupOptions,
          groupFieldId: timelineGroupFieldId,
          onGroupFieldIdChange: (next) =>
            setTimelineGroupFieldId(normalizeTimelineGroupFieldId(next)),
        },
        calendar: {
          dateFieldOptions: calendarDateFieldOptions,
          dateFieldId: calendarDateFieldId,
          onDateFieldIdChange: (next) =>
            setCalendarDateFieldId(normalizeCalendarDateFieldId(next)),
          displayMode: calendarDisplay,
          onDisplayModeChange: setCalendarDisplay,
          weekStartsOn: calendarWeekStartsOn,
          onWeekStartsOnChange: setCalendarWeekStartsOn,
        },
      }}
      onReset={resetDisplay}
    />
  );

  return (
    <div className={styles.page}>
      <FilterBar
        flush
        primary={
          <SegmentedControl
            label={isZh ? '快捷视图' : 'Quick filters'}
            options={quickSegments}
            value={quickFilter}
            onValueChange={(next) => setQuickFilter(next as FavoriteQuickFilter)}
          />
        }
        search={{
          value: search,
          onChange: setSearch,
          placeholder: isZh ? '搜索合同、项目、客户' : 'Search contract, project',
          ariaLabel: isZh ? '搜索项目' : 'Search projects',
        }}
        fields={filterFields}
        conditions={conditions}
        onConditionsChange={(next) =>
          setConditions(
            enforceRequiredDeptConditions(next, allowedL1Keys, effectivePermissions, 'projects'),
          )
        }
        saveView={{
          isDirty,
          onReset: handleResetView,
          onSave: (name) =>
            saveCustomView({
              route: 'projects',
              name,
              viewMode,
              quickFilter,
              search,
              conditions,
              groupBy,
              sortKey: sort.key,
              sortDir: sort.dir,
              visibleColumns,
              columnOrder,
              columnWidths,
              density,
              showGridlines,
              showSummaryBar,
              summaryMetricIds,
              kanbanFieldId,
              showAllStatuses,
              kanbanWipLimit,
              kanbanSummaryFieldIds,
              timelineFirstColumnFieldId,
              timelineStartFieldId,
              timelineEndFieldId,
              timelineScale,
              timelineZoom: timelineZoom === 'full' ? 'full' : 'focus2026',
              timelineGroupFieldId,
              calendarDateFieldId,
              calendarDisplay,
              calendarWeekStartsOn,
            }),
          activeCustomViewName,
          existingCustomNames,
          builtInNames,
          defaultName: isZh ? '自定义项目视图' : 'Custom Projects View',
        }}
        right={displayMenuNode}
      />

      {filteredProjects.length === 0 ? (
        <div className={styles.emptyWrap}>
          <EmptyState
            icon={<FolderKanban size={20} strokeWidth={1.75} />}
            title={isZh ? '无匹配项目' : 'No projects match'}
            action={
              (quickFilter !== 'all' || conditions.length > 0 || search.trim() !== '') ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  {isZh ? '清除筛选' : 'Clear filters'}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : null}

      {filteredProjects.length > 0 && viewMode === 'table' && (
        <div className={styles.tableFrame}>
          <ScrollArea
            axis="both"
            className={styles.tableScrollWrap}
            viewportClassName={styles.tableScroll}
          >
            <table
              className={styles.table}
              style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}
              data-density={density}
              data-gridlines={showGridlines ? 'true' : undefined}
            >
              <colgroup>
                {visibleOrderedColumns.map((colId) => (
                  <col key={colId} style={{ width: `${columnWidths[colId]}px` }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {visibleOrderedColumns.map((colId) => renderColumnHeader(colId))}
                </tr>
              </thead>
              <tbody>
                {tableGroups.map((group) => (
                  <Fragment key={group.key}>
                    {groupBy !== 'none' && (
                      <tr className={styles.groupRow}>
                        <td colSpan={visibleOrderedColumns.length}>
                          <div className={styles.groupHeaderInner}>
                            {group.statusMeta && (
                              <StatusGlyph meta={group.statusMeta} size={13} />
                            )}
                            <span className={styles.groupHeaderLabel} data-pii={privacyMask && groupBy === 'pm' ? 'person' : undefined}>{group.label}</span>
                            <span className={styles.groupHeaderCount}>
                              {group.items.length}
                            </span>
                            <span className={styles.groupHeaderSum}>
                              {formatCompactCurrency(group.contractSum)}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                    {group.items.map((p) => (
                      <tr
                        key={p.contractNo}
                        className={styles.tableRow}
                        onClick={(e) => {
                          navigateViaEntityRelation(
                            relationResolver,
                            {
                              entityType: 'project',
                              entityId: p.contractNo,
                              displayLabel: p.name,
                              sourceContext: 'projects',
                            },
                            e,
                          );
                        }}
                      >
                        {visibleOrderedColumns.map((colId) => renderColumnCell(p, colId))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </ScrollArea>

          {renderSummaryFooterBar()}
        </div>
      )}

      {filteredProjects.length > 0 && viewMode === 'kanban' && (
        <ScrollArea
          axis="horizontal"
          className={styles.boardWrap}
          viewportClassName={styles.boardScroll}
        >
          <div className={styles.boardGrid} data-kanban-field={kanbanFieldId}>
            {kanbanLanes.map((bucket) => (
              <KanbanLane
                key={bucket.key}
                bucket={bucket}
                wipLimit={kanbanWipLimit}
                summaryFieldIds={kanbanSummaryFieldIds}
                isZh={isZh}
                locale={locale}
                getDepartmentLabel={getDepartmentLabel}
                canViewBudgetReview={(p) =>
                  isBudgetReviewAllowedByDataSource(p, effectivePermissions)
                }
                formatCompactCurrency={formatCompactCurrency}
                openProjectDetail={openProjectDetail}
              />
            ))}
          </div>
        </ScrollArea>
      )}

      {filteredProjects.length > 0 && viewMode === 'timeline' && (
        <div
          className={styles.timelinePanel}
          data-timeline-scale={timelineScale}
          data-timeline-zoom={timelineZoom}
          data-timeline-first-col={timelineFirstColumnFieldId}
          data-timeline-group={timelineGroupFieldId}
        >
          <div className={styles.timelineLegendBar}>
            <div className={styles.legendItems}>
              <span className={styles.legendItem}>
                <span className={styles.markerShape} data-shape="square" data-status="done" />
                <span>{t.projectsPage.milestoneKickoff}</span>
              </span>
              <span className={styles.legendItem}>
                <span className={styles.markerShape} data-shape="circle" data-status="done" />
                <span>{t.projectsPage.milestoneCollected}</span>
              </span>
              <span className={styles.legendItem}>
                <span className={styles.markerShape} data-shape="circle" data-status="planned" />
                <span>{t.projectsPage.milestonePlannedAr}</span>
              </span>
              <span className={styles.legendItem}>
                <span className={styles.markerShape} data-shape="circle" data-status="overdue" />
                <span>{t.projectsPage.milestoneStatusRisk}</span>
              </span>
              <span className={styles.legendItem}>
                <span className={styles.markerShape} data-shape="diamond" data-status="done" />
                <span>
                  {t.projectsPage.milestoneDelivery} / {t.projectsPage.milestoneAcceptance}
                </span>
              </span>
              {snapshotDate && (
                <span className={styles.legendItem}>
                  <span className={styles.legendToday} aria-hidden="true" />
                  <span>
                    {isZh ? `基准日 (${snapshotDate.slice(5)})` : `As of ${snapshotDate.slice(5)}`}
                  </span>
                </span>
              )}
            </div>
          </div>

          <ScrollArea
            axis="both"
            className={styles.timelineScrollWrap}
            viewportClassName={styles.timelineScroll}
          >
            <div
              className={styles.timelineGrid}
              style={{ '--timeline-track-w': `${timelineTrackWidth}px` } as CSSProperties}
            >
              <div className={styles.timelineHeadRow}>
                <div
                  className={styles.timelineLeftHead}
                  data-first-col-field={timelineFirstColumnFieldId}
                >
                  {timelineFirstColumnHeaderLabel}
                </div>
                <div className={styles.timelineAxis}>
                  {timelineDomain.ticks.map((tick) => (
                    <div
                      key={tick.key}
                      className={styles.axisTick}
                      style={{ left: `${tick.pct}%` }}
                    >
                      {tick.label}
                    </div>
                  ))}
                </div>
              </div>

              {timelineGroups.map((group) => (
                <Fragment key={group.key}>
                  {timelineGroupFieldId !== 'none' && (
                    <div
                      className={styles.timelineGroupRow}
                      data-timeline-group-key={
                        privacyMask && group.isPerson
                          ? opaqueDomKey('pm', group.key)
                          : group.key
                      }
                    >
                      <div className={styles.timelineGroupLeft}>
                        <div className={styles.groupHeaderInner}>
                          {group.statusMeta && (
                            <StatusGlyph meta={group.statusMeta} size={13} />
                          )}
                          <span
                            className={styles.groupHeaderLabel}
                            data-pii={privacyMask && group.isPerson ? 'person' : undefined}
                          >
                            {group.label}
                          </span>
                          <span className={styles.groupHeaderCount}>{group.items.length}</span>
                          <span className={styles.groupHeaderSum}>
                            {formatCompactCurrency(group.contractSum)}
                          </span>
                        </div>
                      </div>
                      <div className={styles.timelineGroupTrack} aria-hidden="true" />
                    </div>
                  )}
                  {group.items.map((p) => {
                    const spanDates = resolveProjectTimelineSpan(
                      p,
                      timelineStartFieldId,
                      timelineEndFieldId,
                    );
                    const hasDates = Boolean(spanDates.start);
                    const startPct = spanDates.start ? timelineDomain.toPct(spanDates.start) : 0;
                    const endPct = spanDates.end ? timelineDomain.toPct(spanDates.end) : startPct;
                    const barLeft = Math.min(startPct, endPct);
                    const barWidth = spanDates.isPoint
                      ? 1.2
                      : Math.max(1.5, endPct - startPct);
                    const collPct =
                      p.contractAmountCny > 0
                        ? Math.min(100, Math.round((p.actualCollectionCny / p.contractAmountCny) * 100))
                        : 0;

                    return (
                      <div
                        key={p.contractNo}
                        className={styles.timelineRow}
                        onClick={(e) => {
                          navigateViaEntityRelation(
                            relationResolver,
                            {
                              entityType: 'project',
                              entityId: p.contractNo,
                              displayLabel: p.name,
                              sourceContext: 'projects',
                            },
                            e,
                          );
                        }}
                      >
                        <div className={styles.timelineLeftCell}>
                          {renderTimelineFirstColumnCell(p)}
                          <span className={styles.nodeSummary}>
                            {p.completedNodeCount}/{p.milestones.length}
                          </span>
                        </div>

                        <div className={styles.timelineTrackCell}>
                          {timelineDomain.ticks.map((tick) => (
                            <span
                              key={tick.key}
                              className={styles.gridLine}
                              style={{ left: `${tick.pct}%` }}
                              aria-hidden="true"
                            />
                          ))}
                          {timelineDomain.todayPct > 0 && timelineDomain.todayPct < 100 && (
                            <span
                              className={styles.todayLine}
                              style={{ left: `${timelineDomain.todayPct}%` }}
                              aria-hidden="true"
                            />
                          )}

                          {hasDates && (
                            <div
                              className={styles.durationBar}
                              data-tone={p.statusMeta.tone}
                              data-estimated={p.isEstimatedDate ? 'true' : undefined}
                              data-point={spanDates.isPoint ? 'true' : undefined}
                              style={{ left: `${barLeft}%`, width: `${barWidth}%` }}
                              aria-hidden="true"
                            >
                              <div className={styles.durationFill} style={{ width: `${collPct}%` }} />
                            </div>
                          )}

                          {p.milestones.map((m) => {
                            if (!m.date) return null;
                            const pct = timelineDomain.toPct(m.date);
                            return (
                              <Tooltip
                                key={m.id}
                                content={
                                  <div>
                                    <div>
                                      {m.label} ({milestoneStatusLabel(m.status, t)})
                                    </div>
                                    <div>
                                      {m.date}
                                      {m.amountCny !== undefined
                                        ? ` · ${formatCurrency(m.amountCny)}`
                                        : ''}
                                    </div>
                                  </div>
                                }
                              >
                                <button
                                  type="button"
                                  className={styles.markerHit}
                                  style={{ left: `${pct}%` }}
                                  aria-label={`${m.label} ${m.date}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigateViaEntityRelation(relationResolver, {
                                      entityType: 'project',
                                      entityId: p.contractNo,
                                      displayLabel: p.name,
                                      sourceContext: 'projects',
                                    });
                                  }}
                                >
                                  <span
                                    className={styles.markerShape}
                                    data-shape={milestoneShape(m.kind)}
                                    data-status={m.status}
                                  />
                                </button>
                              </Tooltip>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </ScrollArea>
        </div>
      )}

      {filteredProjects.length > 0 && viewMode === 'calendar' && (
        <div
          className={styles.calPanel}
          data-calendar-display={calendarDisplay}
          data-calendar-week-start={calendarWeekStartsOn}
          data-calendar-date-field={calendarDateFieldId}
        >
          <div className={styles.calToolbar} data-testid="calendar-body-toolbar">
            <div className={styles.calMonthNav}>
              <button
                type="button"
                className={styles.calMonthBtn}
                aria-label={isZh ? '上一月' : 'Previous month'}
                onClick={() => setCalendarMonth((prev) => shiftMonthStr(prev, -1))}
              >
                <ChevronLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <span className={styles.calMonthTitle} data-testid="calendar-month-title">
                {calendarMonthLabel}
              </span>
              <button
                type="button"
                className={styles.calMonthBtn}
                aria-label={isZh ? '下一月' : 'Next month'}
                onClick={() => setCalendarMonth((prev) => shiftMonthStr(prev, 1))}
              >
                <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
              {latestBusinessMonth && calendarMonth !== latestBusinessMonth && (
                <button
                  type="button"
                  className={styles.calJumpBtn}
                  onClick={() => setCalendarMonth(latestBusinessMonth)}
                >
                  {snapshotDate ? snapshotDate.slice(5) : latestBusinessMonth}
                </button>
              )}
            </div>
            <div className={styles.calToolbarMeta}>
              <span className={styles.calToolbarBadge}>
                {activeCalendarDateFieldLabel}
              </span>
              <span className={styles.calToolbarCount}>
                {calendarMonthEventCount} {isZh ? '项节点' : 'items'}
              </span>
            </div>
          </div>

          {calendarDisplay === 'month' ? (
            <ScrollArea axis="both" className={styles.calScroll}>
              <div className={styles.calGridHeader} data-testid="calendar-weekday-header">
                {calendarWeekdays.map((dayLabel) => (
                  <div key={dayLabel} className={styles.calWeekday}>
                    {dayLabel}
                  </div>
                ))}
              </div>
              <div className={styles.calGrid}>
                {calendarCells.map((cell) => {
                  const dayEvents = calendarEventsByDate.get(cell.iso) ?? [];
                  const isToday =
                    Boolean(snapshotDate && cell.iso === snapshotDate) ||
                    Boolean(dataset.meta.latestBusinessDay && cell.iso === dataset.meta.latestBusinessDay);
                  return (
                    <div
                      key={cell.iso}
                      className={styles.calDayCell}
                      data-date={cell.iso}
                      data-outside={!cell.isCurrentMonth ? 'true' : undefined}
                      data-today={isToday ? 'true' : undefined}
                    >
                      <div className={styles.calDayHead}>
                        <span className={styles.calDayNum}>{cell.dayNum}</span>
                        {dayEvents.length > 0 && (
                          <span className={styles.calDayBadge}>{dayEvents.length}</span>
                        )}
                      </div>
                      {dayEvents.length > 0 && (
                        <div className={styles.calChips}>
                          {dayEvents.slice(0, 3).map(({ id, project: p, date, label, status, amountCny }) => (
                            <EntityRelationValue
                              key={id}
                              entityType="project"
                              entityId={p.contractNo}
                              label={p.name}
                              as="link"
                              sourceContext="projects"
                              variant="unstyled"
                              className={styles.calChip}
                              dataAttributes={{ tone: status }}
                              title={`${date} · ${p.name} · ${label}${
                                amountCny !== undefined
                                  ? ` (${formatCompactCurrency(amountCny)})`
                                  : ''
                              }`}
                            >
                              <span
                                className={styles.nodeDot}
                                data-status={status}
                                aria-hidden="true"
                              />
                              <span className={styles.calChipText}>
                                <ProjectField name={p.name} /> · {label}
                              </span>
                            </EntityRelationValue>
                          ))}
                          {dayEvents.length > 3 && (
                            <span className={styles.calMore}>
                              +{dayEvents.length - 3} {isZh ? '项' : 'more'}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          ) : (
            <ScrollArea axis="vertical" className={styles.calScroll}>
              <div className={styles.calAgendaRoot} data-testid="calendar-agenda-view">
                {calendarMonthAgendaGroups.length === 0 ? (
                  <div className={styles.calAgendaEmpty}>
                    <span>
                      {isZh
                        ? `${calendarMonthLabel}暂无匹配日程节点`
                        : `No scheduled items in ${calendarMonthLabel}`}
                    </span>
                    {nearestEventMonth && nearestEventMonth !== calendarMonth && (
                      <button
                        type="button"
                        className={styles.calJumpBtn}
                        onClick={() => setCalendarMonth(nearestEventMonth)}
                      >
                        {isZh ? `跳转到 ${nearestEventMonth}` : `Jump to ${nearestEventMonth}`}
                      </button>
                    )}
                  </div>
                ) : (
                  calendarMonthAgendaGroups.map(({ date, events }) => {
                    const isToday =
                      Boolean(snapshotDate && date === snapshotDate) ||
                      Boolean(dataset.meta.latestBusinessDay && date === dataset.meta.latestBusinessDay);
                    return (
                      <section
                        key={date}
                        className={styles.calAgendaGroup}
                        data-date={date}
                        data-today={isToday ? 'true' : undefined}
                      >
                        <header className={styles.calAgendaDateHead}>
                          <span className={styles.calAgendaDate}>{date}</span>
                          <span className={styles.calAgendaDateCount}>
                            {events.length} {isZh ? '项' : 'items'}
                          </span>
                        </header>
                        <div className={styles.calAgendaItems}>
                          {events.map(({ id, project: p, label, status, amountCny }) => (
                            <EntityRelationValue
                              key={id}
                              entityType="project"
                              entityId={p.contractNo}
                              label={p.name}
                              as="link"
                              sourceContext="projects"
                              variant="unstyled"
                              className={styles.calAgendaItem}
                            >
                              <span
                                className={styles.nodeDot}
                                data-status={status}
                                aria-hidden="true"
                              />
                              <span className={styles.calAgendaProject}>
                                <ProjectField name={p.name} />
                              </span>
                              <span className={styles.calAgendaLabel}>{label}</span>
                              {amountCny !== undefined && (
                                <span className={styles.calAgendaAmt}>
                                  {formatCompactCurrency(amountCny)}
                                </span>
                              )}
                            </EntityRelationValue>
                          ))}
                        </div>
                      </section>
                    );
                  })
                )}
              </div>
            </ScrollArea>
          )}
        </div>
      )}

      {filteredProjects.length > 0 && viewMode === 'list' && (
        <div className={styles.listFrame}>
          <ScrollArea axis="vertical" className={styles.listScroll}>
            <div
              className={styles.listRoot}
              data-density={density}
              data-gridlines={showGridlines ? 'true' : undefined}
            >
              {tableGroups.map((group) => (
                <Fragment key={group.key}>
                  {groupBy !== 'none' && (
                    <div className={styles.listGroupHeader}>
                      <div className={styles.groupHeaderInner}>
                        {group.statusMeta && (
                          <StatusGlyph meta={group.statusMeta} size={13} />
                        )}
                        <span className={styles.groupHeaderLabel} data-pii={privacyMask && groupBy === 'pm' ? 'person' : undefined}>{group.label}</span>
                        <span className={styles.groupHeaderCount}>{group.items.length}</span>
                        <span className={styles.groupHeaderSum}>
                          {formatCompactCurrency(group.contractSum)}
                        </span>
                      </div>
                    </div>
                  )}
                  {group.items.map((p) => {
                    const favorited = isProjectFavorited(p.contractNo);
                    const hasOverdue = p.milestones.some((m) => m.status === 'overdue');
                    const hasRisk = p.milestones.some((m) => m.status === 'risk');
                    const deptBaseLabel = p.departmentName || getDepartmentLabel(p.departmentKey);
                    const l2Name = resolveProjectL2SubDept(p, deptBaseLabel);
                    const deptLabel = p.orgPath || (l2Name ? `${deptBaseLabel} / ${l2Name}` : deptBaseLabel);
                    const deptEntityId = l2Name
                      ? makeL2DepartmentKey(l2Name, p.departmentKey)
                      : p.departmentKey;
                    return (
                      <div
                        key={p.contractNo}
                        className={styles.listRow}
                        onClick={(e) => {
                          navigateViaEntityRelation(
                            relationResolver,
                            {
                              entityType: 'project',
                              entityId: p.contractNo,
                              displayLabel: p.name,
                              sourceContext: 'projects',
                            },
                            e,
                          );
                        }}
                      >
                        <div className={styles.listLeft}>
                          <StatusGlyph meta={p.statusMeta} size={14} />
                          <EntityRelationValue
                            entityType="project"
                            entityId={p.contractNo}
                            label={p.name}
                            as="link"
                            sourceContext="projects"
                            className={styles.projectLink}
                          >
                            <ProjectField name={p.name} />
                          </EntityRelationValue>
                          <button
                            type="button"
                            className={styles.rowStarBtn}
                            data-favorited={favorited ? 'true' : undefined}
                            aria-pressed={favorited}
                            aria-label={
                              favorited
                                ? `${t.favorites.removeProject}: ${maskTooltip(p.name)}`
                                : `${t.favorites.addProject}: ${maskTooltip(p.name)}`
                            }
                            title={
                              favorited ? t.favorites.removeProject : t.favorites.addProject
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavoriteProject({
                                contractNo: p.contractNo,
                                name: p.name,
                              });
                            }}
                          >
                            <Star
                              size={13}
                              strokeWidth={1.75}
                              fill={favorited ? 'currentColor' : 'none'}
                              aria-hidden="true"
                            />
                          </button>
                          {visibleColumns.contractNo && (
                            <EntityRelationValue
                              entityType="project"
                              entityId={p.contractNo}
                              label={p.contractNo}
                              sourceContext="projects"
                              className={styles.listSubMeta}
                            >
                              <ContractField code={p.contractNo} />
                            </EntityRelationValue>
                          )}
                          {visibleColumns.client && p.client && (
                            <EntityRelationValue
                              entityType="client"
                              entityId={p.client}
                              label={p.client}
                              sourceContext="clients"
                              className={styles.listClient}
                            >
                              <ProjectField name={p.client} />
                            </EntityRelationValue>
                          )}
                        </div>

                        <div className={styles.listRight}>
                          {visibleColumns.department && (
                            <EntityRelationValue
                              entityType="department"
                              entityId={deptEntityId}
                              label={deptLabel}
                              sourceContext="projects"
                              className={styles.listMetaChip}
                            />
                          )}
                          {visibleColumns.pm && p.pm && (
                            <EntityRelationValue
                              entityType="person"
                              entityId={p.pm}
                              label={p.pm}
                              sourceContext="projects"
                              className={styles.listMetaChip}
                            >
                              <PersonField
                                name={p.pm}
                                userId={p.pmUserId}
                                displayText={shortName(p.pm, locale)}
                                showAvatar
                              />
                            </EntityRelationValue>
                          )}
                          {visibleColumns.contract && (
                            <span className={styles.listMetric}>
                              <span className={styles.listMetricLabel}>
                                {isZh ? '合同额' : 'Contract'}
                              </span>
                              <span className={styles.listMetricVal}>
                                {formatCompactCurrency(p.contractAmountCny)}
                              </span>
                            </span>
                          )}
                          {visibleColumns.collected && (
                            <span className={styles.listMetric}>
                              <span className={styles.listMetricLabel}>
                                {isZh ? '已回款' : 'Collected'}
                              </span>
                              <span className={styles.listMetricVal}>
                                {formatCompactCurrency(p.actualCollectionCny)}
                              </span>
                            </span>
                          )}
                          {visibleColumns.spend && (
                            <span className={styles.listMetric}>
                              <span className={styles.listMetricLabel}>
                                {isZh ? '已支出' : 'Spend'}
                              </span>
                              <span className={styles.listMetricVal}>
                                {formatCompactCurrency(p.actualSpendCny)}
                              </span>
                            </span>
                          )}
                          {visibleColumns.milestone && p.milestones.length > 0 && (
                            <Popover>
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  className={styles.milestoneTrigger}
                                  aria-label={`${isZh ? '查看里程碑' : 'Milestones'}: ${p.completedNodeCount}/${p.milestones.length}`}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <MilestoneRing
                                    done={p.completedNodeCount}
                                    total={p.milestones.length}
                                    hasRisk={hasRisk}
                                    hasOverdue={hasOverdue}
                                  />
                                  <span className={styles.milestoneCount}>
                                    {p.milestoneName || `${p.completedNodeCount}/${p.milestones.length}`}
                                  </span>
                                </button>
                              </PopoverTrigger>
                              <PopoverContent align="end" onClick={(e) => e.stopPropagation()}>
                                <div className={styles.milestonePopover}>
                                  <div className={styles.milestonePopHead}>
                                    <span className={styles.milestonePopTitle}>
                                      {isZh ? '项目节点与里程碑' : 'Project Milestones'}
                                    </span>
                                    <span className={styles.milestonePopMeta}>
                                      {p.completedNodeCount}/{p.milestones.length}
                                    </span>
                                  </div>
                                  <ScrollArea axis="vertical" overscroll="contain" className={styles.milestonePopScroll}>
                                    <div className={styles.milestonePopList}>
                                      {p.milestones.map((m) => (
                                        <div
                                          key={m.id}
                                          className={styles.milestonePopRow}
                                          title={`${m.date} · ${m.label} (${milestoneStatusLabel(m.status, t)})`}
                                        >
                                          <span
                                            className={styles.nodeDot}
                                            data-status={m.status}
                                            aria-hidden="true"
                                          />
                                          <span className={styles.milestonePopDate}>{m.date}</span>
                                          <span className={styles.milestonePopName}>{m.label}</span>
                                          {m.amountCny !== undefined && (
                                            <span className={styles.milestonePopAmt}>
                                              {formatCompactCurrency(m.amountCny)}
                                            </span>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </ScrollArea>
                                </div>
                              </PopoverContent>
                            </Popover>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </ScrollArea>
          {renderSummaryFooterBar()}
        </div>
      )}
    </div>
  );
}
