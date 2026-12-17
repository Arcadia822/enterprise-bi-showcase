import type { EffectivePermissionsResponse } from '@local-bi/contracts';
import {
  NOVAPULSE_BITABLE_ENUMS,
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_PERIOD_EXPENSE_POOL,
  NOVAPULSE_RD_SOURCE_ORG,
  type NovaPulseProjectStateTone,
} from '../../contracts/domain-taxonomy.ts';
import {
  NOVAPULSE_PERMISSION_DEPARTMENTS,
  type NovaPulseDataSourceKey,
} from '../../contracts/permissions.ts';
import {
  isBudgetReviewAllowedByDataSource,
  isPageAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import {
  FEISHU_PROJECT_STATUS_BY_KEY,
  type BiDataset,
  type BudgetReviewItem,
  type CashflowRecord,
  type DepartmentKey,
  type ProjectItem,
} from './types.ts';

export type FunnelStageId =
  | 'budget_review'
  | 'valid_opportunity'
  | 'contract_signed'
  | 'active_delivery'
  | 'planned_collection'
  | 'actual_collection';

export type FunnelMetricMode = 'count' | 'amount';

export interface FunnelDrilldownItem {
  id: string;
  stageId: FunnelStageId;
  entityKind: 'budget_review' | 'project' | 'collection_contract';
  contractNo: string;
  title: string;
  client: string;
  departmentKey: DepartmentKey;
  departmentNameZh: string;
  departmentNameEn: string;
  salesSubDept: string;
  statusLabelZh: string;
  statusLabelEn: string;
  statusTone: NovaPulseProjectStateTone;
  amountCny: number;
  secondaryAmountCny: number | null;
  secondaryLabelZh: string | null;
  secondaryLabelEn: string | null;
  eventDate: string | null;
  owner: string;
  pm: string;
  recordCount: number;
  canOpenProjectDetail: boolean;
  canOpenDepartmentDetail: boolean;
}

export interface FunnelStageSnapshot {
  id: FunnelStageId;
  order: number;
  labelZh: string;
  labelEn: string;
  shortLabelZh: string;
  shortLabelEn: string;
  definitionZh: string;
  definitionEn: string;
  amountBasisZh: string;
  amountBasisEn: string;
  dataSourceKey: 'budget_reviews' | 'contracts' | 'collections';
  dataSourceDenied: boolean;
  count: number;
  amountCny: number;
  secondaryAmountCny: number | null;
  stepConversionCountPct: number | null;
  stepConversionAmountPct: number | null;
  overallConversionCountPct: number | null;
  overallConversionAmountPct: number | null;
  dropOffCount: number;
  dropOffAmountCny: number;
  items: FunnelDrilldownItem[];
}

export interface FunnelDepartmentComparisonRow {
  departmentKey: DepartmentKey;
  nameZh: string;
  nameEn: string;
  stages: Record<FunnelStageId, { count: number; amountCny: number }>;
  overallCountConversionPct: number | null;
  overallAmountConversionPct: number | null;
  signedToCollectedAmountPct: number | null;
}

export interface FunnelAnalysisSnapshot {
  startDate: string;
  endDate: string;
  departmentKey: DepartmentKey | 'all';
  stages: FunnelStageSnapshot[];
  departmentComparison: FunnelDepartmentComparisonRow[];
  summary: {
    topStageCount: number;
    topStageAmountCny: number;
    finalStageCount: number;
    finalStageAmountCny: number;
    overallCountConversionPct: number | null;
    overallAmountConversionPct: number | null;
    signedAmountCny: number;
    collectedAmountCny: number;
    collectionRealizationPct: number | null;
    bottleneckStageId: FunnelStageId | null;
    bottleneckStepRatePct: number | null;
  };
  dataSourceAccess: {
    budgetReviewsAllowed: boolean;
    contractsAllowed: boolean;
    collectionsAllowed: boolean;
  };
}

export interface BuildFunnelSnapshotInput {
  dataset: BiDataset;
  effectivePermissions?: EffectivePermissionsResponse | null;
  departmentKey?: DepartmentKey | 'all';
  startDate?: string;
  endDate?: string;
  allowedL1Keys?: readonly DepartmentKey[];
}

export const FUNNEL_STAGE_ORDER: readonly FunnelStageId[] = [
  'budget_review',
  'valid_opportunity',
  'contract_signed',
  'active_delivery',
  'planned_collection',
  'actual_collection',
];

interface StageMeta {
  readonly id: FunnelStageId;
  readonly order: number;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly shortLabelZh: string;
  readonly shortLabelEn: string;
  readonly definitionZh: string;
  readonly definitionEn: string;
  readonly amountBasisZh: string;
  readonly amountBasisEn: string;
  readonly dataSourceKey: 'budget_reviews' | 'contracts' | 'collections';
}

const STAGE_META_BY_ID: Record<FunnelStageId, StageMeta> = {
  budget_review: {
    id: 'budget_review',
    order: 1,
    labelZh: '预算评审立项',
    labelEn: 'Budget Review',
    shortLabelZh: '预算立项',
    shortLabelEn: 'Budget',
    definitionZh: '发起或完成立项预算评审的商机与项目记录',
    definitionEn: 'Opportunities and projects undergoing budget review',
    amountBasisZh: '优先取关联项目合同额，缺失时取核定预算',
    amountBasisEn: 'Contract amount when available, else approved budget',
    dataSourceKey: 'budget_reviews',
  },
  valid_opportunity: {
    id: 'valid_opportunity',
    order: 2,
    labelZh: '有效商机/在管项目',
    labelEn: 'Qualified Opportunities',
    shortLabelZh: '有效商机',
    shortLabelEn: 'Qualified',
    definitionZh: '剔除无效商机后处于跟进、签约或执行中的在管项目',
    definitionEn: 'Managed opportunities and projects excluding invalid ones',
    amountBasisZh: '项目合同金额汇总',
    amountBasisEn: 'Sum of project contract amounts',
    dataSourceKey: 'contracts',
  },
  contract_signed: {
    id: 'contract_signed',
    order: 3,
    labelZh: '合同签署/归档',
    labelEn: 'Contract Signed & Archived',
    shortLabelZh: '合同签约',
    shortLabelEn: 'Signed',
    definitionZh: '已完成归档、已签约或处于签署流程中的有效项目',
    definitionEn: 'Qualified projects archived, signed, or in signing',
    amountBasisZh: '已签约/归档项目合同总额',
    amountBasisEn: 'Contract total of signed or archived projects',
    dataSourceKey: 'contracts',
  },
  active_delivery: {
    id: 'active_delivery',
    order: 4,
    labelZh: '活跃交付执行',
    labelEn: 'Active Delivery & Service',
    shortLabelZh: '活跃交付',
    shortLabelEn: 'Delivery',
    definitionZh: '已签约且处于交付中、持续服务或已验收交付阶段的项目',
    definitionEn: 'Signed projects actively in delivery or ongoing service',
    amountBasisZh: '活跃交付与持续服务合同总额',
    amountBasisEn: 'Contract total in active delivery or ongoing service',
    dataSourceKey: 'contracts',
  },
  planned_collection: {
    id: 'planned_collection',
    order: 5,
    labelZh: '计划及在途回款',
    labelEn: 'Collection Pipeline',
    shortLabelZh: '回款计划',
    shortLabelEn: 'Pipeline',
    definitionZh: '非期间费用的实际回款与在途/计划回款按合同归集',
    definitionEn: 'Cleared and in-transit collection records grouped by contract',
    amountBasisZh: '已回款与在途回款金额合计',
    amountBasisEn: 'Combined cleared and in-transit collection amount',
    dataSourceKey: 'collections',
  },
  actual_collection: {
    id: 'actual_collection',
    order: 6,
    labelZh: '实际回款完成',
    labelEn: 'Actual Collection',
    shortLabelZh: '实际回款',
    shortLabelEn: 'Collected',
    definitionZh: '已实际到账确认的现金流回款记录按合同归集',
    definitionEn: 'Cleared actual cash inflow records grouped by contract',
    amountBasisZh: '实际到账回款总额',
    amountBasisEn: 'Total cleared actual collection amount',
    dataSourceKey: 'collections',
  },
};

const r1 = (n: number): number =>
  Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 10) / 10 : 0;

const r2 = (n: number): number =>
  Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;

function safePct(numerator: number, denominator: number): number | null {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    numerator < 0 ||
    denominator <= 0
  ) {
    return null;
  }
  return r1((numerator / denominator) * 100);
}

const DS_L1_ALIAS_TO_KEY = new Map<string, string>();
const DS_L2_ALIAS_TO_PARENT = new Map<string, string>();
for (const dept of NOVAPULSE_PERMISSION_DEPARTMENTS) {
  if (dept.level === 1) {
    DS_L1_ALIAS_TO_KEY.set(dept.key.toLowerCase(), dept.key);
    DS_L1_ALIAS_TO_KEY.set(dept.canonicalId.toLowerCase(), dept.key);
    DS_L1_ALIAS_TO_KEY.set(dept.label.zh.toLowerCase(), dept.key);
    DS_L1_ALIAS_TO_KEY.set(dept.label.en.toLowerCase(), dept.key);
    for (const alias of dept.aliases ?? []) {
      DS_L1_ALIAS_TO_KEY.set(alias.toLowerCase(), dept.key);
    }
  } else if (dept.level === 2 && dept.parentKey) {
    DS_L2_ALIAS_TO_PARENT.set(dept.key.toLowerCase(), dept.parentKey);
    DS_L2_ALIAS_TO_PARENT.set(dept.canonicalId.toLowerCase(), dept.parentKey);
    DS_L2_ALIAS_TO_PARENT.set(dept.label.zh.toLowerCase(), dept.parentKey);
    DS_L2_ALIAS_TO_PARENT.set(dept.label.en.toLowerCase(), dept.parentKey);
    for (const alias of dept.aliases ?? []) {
      DS_L2_ALIAS_TO_PARENT.set(alias.toLowerCase(), dept.parentKey);
    }
  }
}

function resolveAllowedL1SetFromDataSource(allowedValues: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const raw of allowedValues) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const sepIdx = trimmed.indexOf('::');
    if (sepIdx > 0) {
      const rawParent = trimmed.slice(0, sepIdx).trim();
      out.add(DS_L1_ALIAS_TO_KEY.get(rawParent.toLowerCase()) ?? rawParent);
      continue;
    }
    const lower = trimmed.toLowerCase();
    const l2Parent = DS_L2_ALIAS_TO_PARENT.get(lower);
    if (l2Parent) {
      out.add(l2Parent);
      continue;
    }
    out.add(DS_L1_ALIAS_TO_KEY.get(lower) ?? trimmed);
  }
  return out;
}

function isDataSourceDeniedForDepts(
  eff: EffectivePermissionsResponse | null | undefined,
  key: Extract<NovaPulseDataSourceKey, 'budget_reviews' | 'contracts' | 'collections'>,
  targetDepts: readonly DepartmentKey[],
): boolean {
  if (!eff || eff.isAdmin || eff.isGuest) return false;
  const perm = eff.dataSources?.[key];
  if (!perm) return false;
  if (!perm.allowed || perm.mode === 'denied') return true;
  if (perm.mode === 'all' || perm.allowedValues.includes('*')) return false;
  if (perm.allowedValues.length === 0) return true;
  const allowedL1Set = resolveAllowedL1SetFromDataSource(perm.allowedValues);
  if (targetDepts.length === 0) {
    return allowedL1Set.size === 0;
  }
  return !targetDepts.some((dept) => allowedL1Set.has(dept));
}

const INVALID_OPPORTUNITY_TOKENS = new Set<string>(['无效', 'invalid']);
for (const item of NOVAPULSE_BITABLE_ENUMS.opportunityStatuses) {
  if (item.key === 'invalid') {
    INVALID_OPPORTUNITY_TOKENS.add(item.key.toLowerCase());
    INVALID_OPPORTUNITY_TOKENS.add(item.code.toLowerCase());
    INVALID_OPPORTUNITY_TOKENS.add(item.labelZh.toLowerCase());
    INVALID_OPPORTUNITY_TOKENS.add(item.labelEn.toLowerCase());
    for (const alias of item.sourceAliases) {
      INVALID_OPPORTUNITY_TOKENS.add(alias.trim().toLowerCase());
    }
  }
}

function isInvalidOpportunityStatus(status: string | null | undefined): boolean {
  const trimmed = status?.trim() ?? '';
  if (!trimmed) return false;
  return INVALID_OPPORTUNITY_TOKENS.has(trimmed.toLowerCase());
}

const SIGNED_CONTRACT_TOKENS = new Set<string>([
  '已归档',
  '签署中',
  '已签约',
  'archived',
  'signing',
  'signed',
]);
for (const item of NOVAPULSE_BITABLE_ENUMS.contractStatuses) {
  if (item.key === 'archived' || item.key === 'signing') {
    SIGNED_CONTRACT_TOKENS.add(item.key.toLowerCase());
    SIGNED_CONTRACT_TOKENS.add(item.code.toLowerCase());
    SIGNED_CONTRACT_TOKENS.add(item.labelZh.toLowerCase());
    SIGNED_CONTRACT_TOKENS.add(item.labelEn.toLowerCase());
    for (const alias of item.sourceAliases) {
      SIGNED_CONTRACT_TOKENS.add(alias.trim().toLowerCase());
    }
  }
}

function isContractSignedOrArchived(project: ProjectItem): boolean {
  if (project.archiveDate && project.archiveDate.trim().length > 0) {
    return true;
  }
  const status = project.contractStatus?.trim().toLowerCase() ?? '';
  return Boolean(status && SIGNED_CONTRACT_TOKENS.has(status));
}

function isProjectActiveDelivery(project: ProjectItem): boolean {
  if (project.statusKey === 'in_progress' || project.statusKey === 'ongoing_service') {
    return true;
  }
  if (project.feishuStatusKey) {
    const meta = FEISHU_PROJECT_STATUS_BY_KEY[project.feishuStatusKey];
    if (meta && (meta.isActive || meta.isCompleted)) {
      return true;
    }
  }
  return false;
}

const BUDGET_STATUS_META = new Map<
  string,
  { labelZh: string; labelEn: string; tone: NovaPulseProjectStateTone }
>();
for (const item of NOVAPULSE_BITABLE_ENUMS.budgetReviewStatuses) {
  const tone: NovaPulseProjectStateTone =
    item.key === 'approved'
      ? 'green'
      : item.key === 'in_review'
        ? 'amber'
        : item.key === 'pending_submit'
          ? 'sky'
          : item.key === 'rejected'
            ? 'rose'
            : 'neutral';
  const entry = { labelZh: item.labelZh, labelEn: item.labelEn, tone };
  for (const tok of [item.key, item.code, item.labelZh, item.labelEn, ...item.sourceAliases]) {
    BUDGET_STATUS_META.set(tok.trim().toLowerCase(), entry);
  }
}

function resolveBudgetStatusDisplay(rawStatus: string | null | undefined): {
  labelZh: string;
  labelEn: string;
  tone: NovaPulseProjectStateTone;
} {
  const trimmed = rawStatus?.trim() ?? '';
  if (!trimmed) {
    return { labelZh: '待评审', labelEn: 'Pending', tone: 'neutral' };
  }
  const hit = BUDGET_STATUS_META.get(trimmed.toLowerCase());
  if (hit) return hit;
  return { labelZh: trimmed, labelEn: trimmed, tone: 'neutral' };
}

function normalizeIsoDay(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return '';
  return trimmed.length >= 10 ? trimmed.slice(0, 10) : trimmed;
}

function buildDepartmentLabelLookup(
  dataset: BiDataset,
): Map<string, { nameZh: string; nameEn: string }> {
  const map = new Map<string, { nameZh: string; nameEn: string }>();

  for (const bu of NOVAPULSE_BUSINESS_UNITS) {
    map.set(bu.key, { nameZh: bu.labelZh, nameEn: bu.labelEn });
  }
  map.set(NOVAPULSE_RD_SOURCE_ORG.key, {
    nameZh: NOVAPULSE_RD_SOURCE_ORG.labelZh,
    nameEn: NOVAPULSE_RD_SOURCE_ORG.labelEn,
  });
  map.set(NOVAPULSE_PERIOD_EXPENSE_POOL.key, {
    nameZh: NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
    nameEn: NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn,
  });

  for (const dept of dataset.meta.taxonomy?.departments ?? []) {
    if (dept.level === 2 || dept.kind === 'l2_department') continue;
    const key = dept.key?.trim();
    if (!key) continue;
    const existing = map.get(key);
    const nameZh = dept.labelZh?.trim() || dept.canonicalLabelZh?.trim() || existing?.nameZh || key;
    const nameEn = dept.labelEn?.trim() || existing?.nameEn || nameZh;
    map.set(key, { nameZh, nameEn });
  }

  for (const d of dataset.departments) {
    const key = d.departmentKey?.trim();
    if (!key) continue;
    const existing = map.get(key);
    const nameZh = d.nameZh?.trim() || existing?.nameZh || key;
    const nameEn = d.nameEn?.trim() || existing?.nameEn || nameZh;
    map.set(key, { nameZh, nameEn });
  }

  for (const p of dataset.projects) {
    const key = p.departmentKey?.trim();
    if (key && !map.has(key)) {
      const fallback = p.departmentName?.trim() || key;
      map.set(key, { nameZh: fallback, nameEn: fallback });
    }
  }
  for (const br of dataset.budgetReviews) {
    const key = br.departmentKey?.trim();
    if (key && !map.has(key)) {
      const fallback = br.departmentName?.trim() || key;
      map.set(key, { nameZh: fallback, nameEn: fallback });
    }
  }

  return map;
}

interface StageEvaluationResult {
  stages: FunnelStageSnapshot[];
  stageCountAmountById: Record<FunnelStageId, { count: number; amountCny: number }>;
}

function evaluateStages(params: {
  budgetReviews: readonly BudgetReviewItem[];
  projects: readonly ProjectItem[];
  records: readonly CashflowRecord[];
  gatedProjectByContract: ReadonlyMap<string, ProjectItem>;
  rawProjectContractSet: ReadonlySet<string>;
  effectivePermissions: EffectivePermissionsResponse | null | undefined;
  deptLabels: ReadonlyMap<string, { nameZh: string; nameEn: string }>;
  inRange: (d: string | null | undefined) => boolean;
  dataSourceAccess: {
    budgetReviewsAllowed: boolean;
    contractsAllowed: boolean;
    collectionsAllowed: boolean;
  };
  canOpenProjectDetailPage: boolean;
  canOpenDepartmentDetail: boolean;
}): StageEvaluationResult {
  const {
    budgetReviews,
    projects,
    records,
    gatedProjectByContract,
    rawProjectContractSet,
    effectivePermissions,
    deptLabels,
    inRange,
    dataSourceAccess,
    canOpenProjectDetailPage,
    canOpenDepartmentDetail,
  } = params;

  const getDeptNames = (
    deptKey: DepartmentKey,
    fallbackName?: string,
  ): { nameZh: string; nameEn: string } => {
    const hit = deptLabels.get(deptKey);
    if (hit) return hit;
    const fb = fallbackName?.trim() || String(deptKey);
    return { nameZh: fb, nameEn: fb };
  };

  const canOpenProject = (contractNo: string): boolean =>
    canOpenProjectDetailPage &&
    Boolean(contractNo) &&
    gatedProjectByContract.has(contractNo);

  const stage1Reviews = budgetReviews.filter((br) =>
    inRange(br.reviewedDate || br.initiatedDate),
  );
  const stage1Items: FunnelDrilldownItem[] = stage1Reviews.map((br) => {
    const contractNo = br.contractNo?.trim() ?? '';
    const linkedProj = contractNo ? gatedProjectByContract.get(contractNo) : undefined;
    let rawAmount = br.approvedBudgetCny;
    if (linkedProj) {
      rawAmount =
        linkedProj.contractAmountCny > 0
          ? linkedProj.contractAmountCny
          : br.contractAmountCny > 0
            ? br.contractAmountCny
            : br.approvedBudgetCny;
    } else if (
      (!contractNo || !rawProjectContractSet.has(contractNo)) &&
      isProjectAllowedByDataSource(
        { departmentKey: br.departmentKey, salesSubDept: '' },
        effectivePermissions,
      )
    ) {
      rawAmount = br.contractAmountCny > 0 ? br.contractAmountCny : br.approvedBudgetCny;
    }
    const amountCny = r2(Math.max(0, rawAmount || 0));
    const approvedBudgetCny = r2(Math.max(0, br.approvedBudgetCny || 0));
    const deptMeta = getDeptNames(br.departmentKey, br.departmentName);
    const statusDisplay = resolveBudgetStatusDisplay(br.status);
    return {
      id: `budget_review:${br.id}`,
      stageId: 'budget_review',
      entityKind: 'budget_review',
      contractNo,
      title: br.projectName || br.title || contractNo || br.id,
      client: linkedProj?.client ?? '',
      departmentKey: br.departmentKey,
      departmentNameZh: deptMeta.nameZh,
      departmentNameEn: deptMeta.nameEn,
      salesSubDept: linkedProj?.salesSubDept ?? '',
      statusLabelZh: statusDisplay.labelZh,
      statusLabelEn: statusDisplay.labelEn,
      statusTone: statusDisplay.tone,
      amountCny,
      secondaryAmountCny: approvedBudgetCny,
      secondaryLabelZh: '核定预算',
      secondaryLabelEn: 'Approved Budget',
      eventDate: normalizeIsoDay(br.reviewedDate || br.initiatedDate) || null,
      owner: br.initiator || br.reviewer || '',
      pm: linkedProj?.pm ?? '',
      recordCount: 1,
      canOpenProjectDetail: canOpenProject(contractNo),
      canOpenDepartmentDetail,
    };
  });

  const dateMatchedCollectionContracts = new Set<string>();
  for (const rec of records) {
    if (rec.isPeriodExpense) continue;
    if (rec.direction !== 'inflow' && rec.direction !== 'in_transit') continue;
    if (!inRange(rec.date)) continue;
    const cn = rec.contractNo?.trim();
    if (cn) dateMatchedCollectionContracts.add(cn);
  }
  const dateMatchedReviewContracts = new Set<string>();
  for (const br of stage1Reviews) {
    const cn = br.contractNo?.trim();
    if (cn) dateMatchedReviewContracts.add(cn);
  }

  const stage2Projects = projects.filter((p) => {
    if (isInvalidOpportunityStatus(p.opportunityStatus)) {
      return false;
    }
    const cn = p.contractNo?.trim() ?? '';
    return (
      inRange(p.kickoffDate) ||
      inRange(p.archiveDate) ||
      inRange(p.milestoneDate) ||
      inRange(p.acceptanceDate) ||
      (cn !== '' &&
        (dateMatchedCollectionContracts.has(cn) || dateMatchedReviewContracts.has(cn)))
    );
  });

  const buildProjectItem = (
    p: ProjectItem,
    stageId: FunnelStageId,
    index: number,
  ): FunnelDrilldownItem => {
    const contractNo = p.contractNo?.trim() ?? '';
    const deptMeta = getDeptNames(p.departmentKey, p.departmentName);
    const eventDate =
      normalizeIsoDay(p.archiveDate) ||
      normalizeIsoDay(p.kickoffDate) ||
      normalizeIsoDay(p.milestoneDate) ||
      normalizeIsoDay(p.acceptanceDate) ||
      null;
    return {
      id: `${stageId}:${p.id || p.projectId || index}`,
      stageId,
      entityKind: 'project',
      contractNo,
      title: p.name || contractNo || p.id,
      client: p.client || '',
      departmentKey: p.departmentKey,
      departmentNameZh: deptMeta.nameZh,
      departmentNameEn: deptMeta.nameEn,
      salesSubDept: p.salesSubDept || '',
      statusLabelZh: p.statusLabelZh || p.statusKey,
      statusLabelEn: p.statusLabelEn || p.statusKey,
      statusTone: p.statusTone || 'neutral',
      amountCny: r2(Math.max(0, p.contractAmountCny || 0)),
      secondaryAmountCny: null,
      secondaryLabelZh: null,
      secondaryLabelEn: null,
      eventDate,
      owner: p.salesOwner || '',
      pm: p.pm || '',
      recordCount: 1,
      canOpenProjectDetail: canOpenProject(contractNo),
      canOpenDepartmentDetail,
    };
  };

  const stage2Items = stage2Projects.map((p, index) => buildProjectItem(p, 'valid_opportunity', index));

  const stage3Projects = stage2Projects.filter(isContractSignedOrArchived);
  const stage3Items = stage3Projects.map((p, index) => buildProjectItem(p, 'contract_signed', index));

  const stage4Projects = stage3Projects.filter(isProjectActiveDelivery);
  const stage4Items = stage4Projects.map((p, index) => buildProjectItem(p, 'active_delivery', index));

  const buildCollectionStageItems = (
    stageId: 'planned_collection' | 'actual_collection',
    includeInTransit: boolean,
  ): FunnelDrilldownItem[] => {
    interface CollectionGroup {
      groupKey: string;
      contractNo: string;
      firstRecord: CashflowRecord;
      totalAmountCny: number;
      inflowAmountCny: number;
      inTransitAmountCny: number;
      latestDate: string;
      recordCount: number;
    }
    const groups = new Map<string, CollectionGroup>();
    for (const r of records) {
      if (r.isPeriodExpense) continue;
      const matchesDirection = includeInTransit
        ? r.direction === 'inflow' || r.direction === 'in_transit'
        : r.direction === 'inflow';
      if (!matchesDirection) continue;
      if (!inRange(r.date)) continue;

      const cn = r.contractNo?.trim() ?? '';
      const projName = r.projectName?.trim() ?? '';
      const groupKey = cn || projName || r.id;
      const day = normalizeIsoDay(r.date);
      const amt = Number.isFinite(r.amountCny) ? r.amountCny : 0;

      let group = groups.get(groupKey);
      if (!group) {
        group = {
          groupKey,
          contractNo: cn,
          firstRecord: r,
          totalAmountCny: 0,
          inflowAmountCny: 0,
          inTransitAmountCny: 0,
          latestDate: day,
          recordCount: 0,
        };
        groups.set(groupKey, group);
      }
      group.totalAmountCny = r2(group.totalAmountCny + amt);
      if (r.direction === 'inflow') {
        group.inflowAmountCny = r2(group.inflowAmountCny + amt);
      } else if (r.direction === 'in_transit') {
        group.inTransitAmountCny = r2(group.inTransitAmountCny + amt);
      }
      if (day && (!group.latestDate || day > group.latestDate)) {
        group.latestDate = day;
      }
      group.recordCount += 1;
    }

    const items: FunnelDrilldownItem[] = [];
    let groupIdx = 0;
    for (const g of groups.values()) {
      const idx = groupIdx;
      groupIdx += 1;
      const linkedProj = g.contractNo ? gatedProjectByContract.get(g.contractNo) : undefined;
      const deptKey = linkedProj?.departmentKey ?? g.firstRecord.departmentKey;
      const deptMeta = getDeptNames(deptKey, linkedProj?.departmentName);
      const salesSubDept =
        linkedProj?.salesSubDept ||
        g.firstRecord.ownerL2DeptName ||
        g.firstRecord.l2DeptName ||
        '';

      let statusLabelZh = '已回款';
      let statusLabelEn = 'Collected';
      let statusTone: NovaPulseProjectStateTone = 'green';
      if (stageId === 'planned_collection') {
        if (g.inflowAmountCny > 0 && g.inTransitAmountCny > 0) {
          statusLabelZh = '部分回款/在途';
          statusLabelEn = 'Partial + In-Transit';
          statusTone = 'sky';
        } else if (g.inflowAmountCny > 0) {
          statusLabelZh = '已回款';
          statusLabelEn = 'Collected';
          statusTone = 'green';
        } else {
          statusLabelZh = '在途/计划回款';
          statusLabelEn = 'In-Transit / Planned';
          statusTone = 'amber';
        }
      }

      items.push({
        id: `${stageId}:${g.firstRecord.id || idx}`,
        stageId,
        entityKind: 'collection_contract',
        contractNo: g.contractNo,
        title:
          linkedProj?.name ||
          g.firstRecord.projectName ||
          g.contractNo ||
          g.groupKey,
        client: linkedProj?.client || g.firstRecord.counterparty || '',
        departmentKey: deptKey,
        departmentNameZh: deptMeta.nameZh,
        departmentNameEn: deptMeta.nameEn,
        salesSubDept,
        statusLabelZh,
        statusLabelEn,
        statusTone,
        amountCny: r2(Math.max(0, g.totalAmountCny)),
        secondaryAmountCny:
          stageId === 'planned_collection' ? r2(Math.max(0, g.inTransitAmountCny)) : null,
        secondaryLabelZh: stageId === 'planned_collection' ? '其中在途回款' : null,
        secondaryLabelEn: stageId === 'planned_collection' ? 'In-Transit AR' : null,
        eventDate: g.latestDate || null,
        owner: linkedProj?.salesOwner || g.firstRecord.owner || '',
        pm: linkedProj?.pm || '',
        recordCount: g.recordCount,
        canOpenProjectDetail: canOpenProject(g.contractNo),
        canOpenDepartmentDetail,
      });
    }
    return items;
  };

  const stage5Items = buildCollectionStageItems('planned_collection', true);
  const stage6Items = buildCollectionStageItems('actual_collection', false);

  const itemsByStage: Record<FunnelStageId, FunnelDrilldownItem[]> = {
    budget_review: stage1Items,
    valid_opportunity: stage2Items,
    contract_signed: stage3Items,
    active_delivery: stage4Items,
    planned_collection: stage5Items,
    actual_collection: stage6Items,
  };

  const sortItems = (list: FunnelDrilldownItem[]): FunnelDrilldownItem[] =>
    [...list].sort(
      (a, b) =>
        b.amountCny - a.amountCny ||
        (b.eventDate ?? '').localeCompare(a.eventDate ?? '') ||
        a.title.localeCompare(b.title),
    );

  const rawMetrics = FUNNEL_STAGE_ORDER.map((stageId) => {
    const sorted = sortItems(itemsByStage[stageId]);
    const count = sorted.length;
    const amountCny = r2(sorted.reduce((sum, item) => sum + item.amountCny, 0));
    let secondaryAmountCny: number | null = null;
    if (stageId === 'budget_review' || stageId === 'planned_collection') {
      secondaryAmountCny = r2(
        sorted.reduce((sum, item) => sum + (item.secondaryAmountCny ?? 0), 0),
      );
    }
    return { stageId, items: sorted, count, amountCny, secondaryAmountCny };
  });

  const first = rawMetrics[0]!;
  const deniedByIndex = rawMetrics.map((curr) => {
    const meta = STAGE_META_BY_ID[curr.stageId];
    return meta.dataSourceKey === 'budget_reviews'
      ? !dataSourceAccess.budgetReviewsAllowed
      : meta.dataSourceKey === 'contracts'
        ? !dataSourceAccess.contractsAllowed
        : !dataSourceAccess.collectionsAllowed;
  });
  const firstDenied = deniedByIndex[0]!;

  const stages: FunnelStageSnapshot[] = rawMetrics.map((curr, index) => {
    const meta = STAGE_META_BY_ID[curr.stageId];
    const dataSourceDenied = deniedByIndex[index]!;

    if (index === 0) {
      return {
        ...meta,
        dataSourceDenied,
        count: curr.count,
        amountCny: curr.amountCny,
        secondaryAmountCny: curr.secondaryAmountCny,
        stepConversionCountPct: dataSourceDenied ? null : curr.count > 0 ? 100 : null,
        stepConversionAmountPct: dataSourceDenied ? null : curr.amountCny > 0 ? 100 : null,
        overallConversionCountPct: dataSourceDenied ? null : curr.count > 0 ? 100 : null,
        overallConversionAmountPct: dataSourceDenied ? null : curr.amountCny > 0 ? 100 : null,
        dropOffCount: 0,
        dropOffAmountCny: 0,
        items: curr.items,
      };
    }

    const prev = rawMetrics[index - 1]!;
    const prevDenied = deniedByIndex[index - 1]!;
    return {
      ...meta,
      dataSourceDenied,
      count: curr.count,
      amountCny: curr.amountCny,
      secondaryAmountCny: curr.secondaryAmountCny,
      stepConversionCountPct:
        dataSourceDenied || prevDenied ? null : safePct(curr.count, prev.count),
      stepConversionAmountPct:
        dataSourceDenied || prevDenied ? null : safePct(curr.amountCny, prev.amountCny),
      overallConversionCountPct:
        dataSourceDenied || firstDenied ? null : safePct(curr.count, first.count),
      overallConversionAmountPct:
        dataSourceDenied || firstDenied ? null : safePct(curr.amountCny, first.amountCny),
      dropOffCount: dataSourceDenied || prevDenied ? 0 : Math.max(0, prev.count - curr.count),
      dropOffAmountCny:
        dataSourceDenied || prevDenied ? 0 : Math.max(0, r2(prev.amountCny - curr.amountCny)),
      items: curr.items,
    };
  });

  const stageCountAmountById = Object.fromEntries(
    stages.map((s) => [s.id, { count: s.count, amountCny: s.amountCny }]),
  ) as Record<FunnelStageId, { count: number; amountCny: number }>;

  return { stages, stageCountAmountById };
}

export function buildFunnelSnapshot(
  input: BuildFunnelSnapshotInput,
): FunnelAnalysisSnapshot {
  const { dataset, effectivePermissions, allowedL1Keys } = input;
  const startDate = input.startDate?.trim() ?? '';
  const endDate = input.endDate?.trim() ?? '';
  const departmentKey: DepartmentKey | 'all' = input.departmentKey ?? 'all';
  const hasDateFilter = Boolean(startDate || endDate);

  const inRange = (d: string | null | undefined): boolean => {
    if (!hasDateFilter) return true;
    const day = normalizeIsoDay(d);
    if (!day) return false;
    if (startDate && day < startDate) return false;
    if (endDate && day > endDate) return false;
    return true;
  };

  const varScoped = scopeDatasetByVariableScope(dataset, effectivePermissions);

  const gatedBudgetReviews = varScoped.budgetReviews.filter((r) =>
    isBudgetReviewAllowedByDataSource(r, effectivePermissions),
  );
  const gatedProjects = varScoped.projects.filter((p) =>
    isProjectAllowedByDataSource(p, effectivePermissions),
  );
  const gatedRecords = varScoped.records.filter((r) =>
    isRecordAllowedByDataSource(r, effectivePermissions),
  );

  // Track all raw project contracts so filtered-out contracts never leak backfilled amounts into Stage 1.
  const rawProjectContractSet = new Set<string>();
  for (const p of dataset.projects) {
    const cn = p.contractNo?.trim();
    if (cn) rawProjectContractSet.add(cn);
  }

  // Only index gatedProjects so denied Tab 3 contracts never leak into Stage 1 or drilldown links.
  const gatedProjectByContract = new Map<string, ProjectItem>();
  for (const p of gatedProjects) {
    const cn = p.contractNo?.trim();
    if (cn && !gatedProjectByContract.has(cn)) {
      gatedProjectByContract.set(cn, p);
    }
  }

  const canOpenDepartmentDetail = isPageAllowed('department-detail', effectivePermissions);

  const deptLabels = buildDepartmentLabelLookup(varScoped);
  const allowedL1Set =
    allowedL1Keys && allowedL1Keys.length > 0 ? new Set<string>(allowedL1Keys) : null;

  const comparisonDeptKeysSet = new Set<DepartmentKey>();
  for (const d of varScoped.departments) {
    if (d.departmentKey && d.departmentKey !== 'rd_period_pool') {
      comparisonDeptKeysSet.add(d.departmentKey);
    }
  }
  for (const r of gatedBudgetReviews) {
    if (r.departmentKey) comparisonDeptKeysSet.add(r.departmentKey);
  }
  for (const p of gatedProjects) {
    if (p.departmentKey) comparisonDeptKeysSet.add(p.departmentKey);
  }
  for (const r of gatedRecords) {
    if (!r.isPeriodExpense && r.departmentKey && r.departmentKey !== 'rd_period_pool') {
      comparisonDeptKeysSet.add(r.departmentKey);
    }
  }

  const comparisonDeptKeys = Array.from(comparisonDeptKeysSet).filter(
    (k) => !allowedL1Set || allowedL1Set.has(k),
  );

  const mainTargetDepts: readonly DepartmentKey[] =
    departmentKey !== 'all' ? [departmentKey] : comparisonDeptKeys;

  const dataSourceAccess = {
    budgetReviewsAllowed: !isDataSourceDeniedForDepts(
      effectivePermissions,
      'budget_reviews',
      mainTargetDepts,
    ),
    contractsAllowed: !isDataSourceDeniedForDepts(
      effectivePermissions,
      'contracts',
      mainTargetDepts,
    ),
    collectionsAllowed: !isDataSourceDeniedForDepts(
      effectivePermissions,
      'collections',
      mainTargetDepts,
    ),
  };

  const canOpenProjectDetailPage =
    isPageAllowed('project-detail', effectivePermissions) &&
    dataSourceAccess.contractsAllowed;

  const matchesMainDept = (dept: DepartmentKey): boolean => {
    if (allowedL1Set && !allowedL1Set.has(dept)) return false;
    if (departmentKey !== 'all' && dept !== departmentKey) return false;
    return true;
  };

  const mainEvaluation = evaluateStages({
    budgetReviews: gatedBudgetReviews.filter((r) => matchesMainDept(r.departmentKey)),
    projects: gatedProjects.filter((p) => matchesMainDept(p.departmentKey)),
    records: gatedRecords.filter(
      (r) => r.departmentKey !== 'rd_period_pool' && matchesMainDept(r.departmentKey),
    ),
    gatedProjectByContract,
    rawProjectContractSet,
    effectivePermissions,
    deptLabels,
    inRange,
    dataSourceAccess,
    canOpenProjectDetailPage,
    canOpenDepartmentDetail,
  });

  const departmentComparison: FunnelDepartmentComparisonRow[] = comparisonDeptKeys
    .map((deptKey) => {
      const rowDataSourceAccess = {
        budgetReviewsAllowed: !isDataSourceDeniedForDepts(
          effectivePermissions,
          'budget_reviews',
          [deptKey],
        ),
        contractsAllowed: !isDataSourceDeniedForDepts(
          effectivePermissions,
          'contracts',
          [deptKey],
        ),
        collectionsAllowed: !isDataSourceDeniedForDepts(
          effectivePermissions,
          'collections',
          [deptKey],
        ),
      };
      const evalResult = evaluateStages({
        budgetReviews: gatedBudgetReviews.filter((r) => r.departmentKey === deptKey),
        projects: gatedProjects.filter((p) => p.departmentKey === deptKey),
        records: gatedRecords.filter(
          (r) => !r.isPeriodExpense && r.departmentKey === deptKey,
        ),
        gatedProjectByContract,
        rawProjectContractSet,
        effectivePermissions,
        deptLabels,
        inRange,
        dataSourceAccess: rowDataSourceAccess,
        canOpenProjectDetailPage:
          isPageAllowed('project-detail', effectivePermissions) &&
          rowDataSourceAccess.contractsAllowed,
        canOpenDepartmentDetail,
      });

      const stageMap = evalResult.stageCountAmountById;
      const top = stageMap.budget_review;
      const signed = stageMap.contract_signed;
      const finalStage = stageMap.actual_collection;
      const topDenied = !rowDataSourceAccess.budgetReviewsAllowed;
      const signedDenied = !rowDataSourceAccess.contractsAllowed;
      const finalDenied = !rowDataSourceAccess.collectionsAllowed;
      const meta = deptLabels.get(deptKey) ?? {
        nameZh: String(deptKey),
        nameEn: String(deptKey),
      };

      return {
        departmentKey: deptKey,
        nameZh: meta.nameZh,
        nameEn: meta.nameEn,
        stages: stageMap,
        overallCountConversionPct:
          topDenied || finalDenied ? null : safePct(finalStage.count, top.count),
        overallAmountConversionPct:
          topDenied || finalDenied ? null : safePct(finalStage.amountCny, top.amountCny),
        signedToCollectedAmountPct:
          signedDenied || finalDenied ? null : safePct(finalStage.amountCny, signed.amountCny),
      };
    })
    .sort(
      (a, b) =>
        b.stages.contract_signed.amountCny - a.stages.contract_signed.amountCny ||
        b.stages.budget_review.amountCny - a.stages.budget_review.amountCny ||
        b.stages.budget_review.count - a.stages.budget_review.count ||
        a.nameZh.localeCompare(b.nameZh),
    );

  const stages = mainEvaluation.stages;
  const topStage = stages[0]!;
  const signedStage = stages[2]!;
  const finalStage = stages[stages.length - 1]!;

  let bottleneckStage: FunnelStageSnapshot | null = null;
  for (let i = 1; i < stages.length; i += 1) {
    const candidate = stages[i]!;
    const prev = stages[i - 1]!;
    if (
      candidate.dataSourceDenied ||
      prev.dataSourceDenied ||
      candidate.stepConversionCountPct === null
    ) {
      continue;
    }
    if (
      !bottleneckStage ||
      candidate.stepConversionCountPct < bottleneckStage.stepConversionCountPct! ||
      (candidate.stepConversionCountPct === bottleneckStage.stepConversionCountPct! &&
        candidate.dropOffCount > bottleneckStage.dropOffCount)
    ) {
      bottleneckStage = candidate;
    }
  }

  return {
    startDate,
    endDate,
    departmentKey,
    stages,
    departmentComparison,
    summary: {
      topStageCount: topStage.count,
      topStageAmountCny: topStage.amountCny,
      finalStageCount: finalStage.count,
      finalStageAmountCny: finalStage.amountCny,
      overallCountConversionPct:
        topStage.dataSourceDenied || finalStage.dataSourceDenied
          ? null
          : safePct(finalStage.count, topStage.count),
      overallAmountConversionPct:
        topStage.dataSourceDenied || finalStage.dataSourceDenied
          ? null
          : safePct(finalStage.amountCny, topStage.amountCny),
      signedAmountCny: signedStage.amountCny,
      collectedAmountCny: finalStage.amountCny,
      collectionRealizationPct:
        signedStage.dataSourceDenied || finalStage.dataSourceDenied
          ? null
          : safePct(finalStage.amountCny, signedStage.amountCny),
      bottleneckStageId: bottleneckStage ? bottleneckStage.id : null,
      bottleneckStepRatePct: bottleneckStage ? bottleneckStage.stepConversionCountPct : null,
    },
    dataSourceAccess,
  };
}
