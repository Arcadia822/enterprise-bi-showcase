import type { ReactNode } from 'react';
import type {
  BitableDataSourceMode,
  DatasetTaxonomyManifest,
  DirectoryUserItem,
  DirectoryUsersResponse,
} from '@local-bi/contracts';
import {
  ACTIVE_BITABLE_PROJECT_STATES,
  NOVAPULSE_PROJECT_STATES,
  type NovaPulseBusinessUnitKey,
  type NovaPulseCashflowItemCode,
  type NovaPulseProjectBucketKey,
  type NovaPulseProjectStageGroup,
  type NovaPulseProjectStateKey,
  type NovaPulseProjectStateTone,
  type NovaPulseRegionKey,
  type NovaPulseWebCategoryKey,
} from '../../contracts/domain-taxonomy.ts';

import type {
  DateRangePresetId,
  DateRangeValue,
} from '@local-bi/ui-kit/arc/date-range-picker/utils';

export type { DateRangePresetId, DateRangeValue };

export interface DatasetDateBounds {
  minDate: string;
  maxDate: string;
  referenceDate: string;
}

export type Locale = 'zh' | 'en';

export type RoleId = 'ops_admin' | 'dept_head' | 'executive';

export type RouteId =
  | 'overview'
  | 'overview-month'
  | 'overview-today'
  | 'activities'
  | 'departments'
  | 'projects'
  | 'clients'
  | 'dept-table'
  | 'people-table'
  | 'pivot'
  | 'funnel'
  | 'people-cost'
  | 'manager-efficiency'
  | 'project-detail'
  | 'person-detail'
  | 'department-detail'
  | 'client-detail'
  | 'permissions'
  | 'login'
  | 'status'
  | 'device';

export type TimeRangeId = 'today' | 'mtd' | 'q4' | 'ytd';

export type DepartmentKey = NovaPulseBusinessUnitKey | (string & {});

export type RecordDepartmentKey = DepartmentKey | 'rd_period_pool';

export type CashflowDirection = 'inflow' | 'outflow' | 'in_transit';

export type DataOrigin = 'real' | 'simulated';

export type SpendCategoryKey = NovaPulseWebCategoryKey;

export type ProjectStatusKey = NovaPulseProjectBucketKey;

export type FeishuProjectStatusKey = NovaPulseProjectStateKey;

export interface FeishuProjectStatusMeta {
  key: FeishuProjectStatusKey;
  code: string;
  labelZh: string;
  labelEn: string;
  bucketKey: ProjectStatusKey;
  stageGroup: NovaPulseProjectStageGroup;
  isActive: boolean;
  isCompleted: boolean;
  isAtRisk: boolean;
  feishuHue: string;
  feishuLightness: string;
  tone: NovaPulseProjectStateTone;
  descriptionZh: string;
  descriptionEn: string;
  csvProjectCount: number;
}

export const FEISHU_PROJECT_STATUSES: readonly FeishuProjectStatusMeta[] =
  NOVAPULSE_PROJECT_STATES.map((state) => ({
    key: state.key,
    code: state.code,
    labelZh: state.labelZh,
    labelEn: state.labelEn,
    bucketKey: state.bucketKey,
    stageGroup: state.stageGroup,
    isActive: state.isActive,
    isCompleted: state.isCompleted,
    isAtRisk: state.isAtRisk,
    feishuHue: state.feishuHue,
    feishuLightness: state.feishuLightness,
    tone: state.tone,
    descriptionZh: state.descriptionZh,
    descriptionEn: state.descriptionEn,
    csvProjectCount: state.csvProjectCount,
  }));

export const ACTIVE_BITABLE_PROJECT_STATUSES: readonly FeishuProjectStatusMeta[] =
  ACTIVE_BITABLE_PROJECT_STATES.map((state) => ({
    key: state.key,
    code: state.code,
    labelZh: state.labelZh,
    labelEn: state.labelEn,
    bucketKey: state.bucketKey,
    stageGroup: state.stageGroup,
    isActive: state.isActive,
    isCompleted: state.isCompleted,
    isAtRisk: state.isAtRisk,
    feishuHue: state.feishuHue,
    feishuLightness: state.feishuLightness,
    tone: state.tone,
    descriptionZh: state.descriptionZh,
    descriptionEn: state.descriptionEn,
    csvProjectCount: state.csvProjectCount,
  }));

export const FEISHU_PROJECT_STATUS_BY_ZH: Record<string, FeishuProjectStatusMeta> =
  Object.fromEntries(FEISHU_PROJECT_STATUSES.map((s) => [s.labelZh, s]));

export const FEISHU_PROJECT_STATUS_BY_KEY: Record<FeishuProjectStatusKey, FeishuProjectStatusMeta> =
  Object.fromEntries(
    FEISHU_PROJECT_STATUSES.map((s) => [s.key, s]),
  ) as Record<FeishuProjectStatusKey, FeishuProjectStatusMeta>;

export type CollectionRiskKey = 'none' | 'watch' | 'high';

export type CalendarEventType =
  | 'collection_actual'
  | 'collection_due'
  | 'spend_major'
  | 'project_milestone'
  | 'budget_review'
  | 'pipeline_sla';

export type { DirectoryUserItem, DirectoryUsersResponse };

export interface CashflowRecord {
  id: string;
  docNo?: string | null;
  sourceTable: string;
  date: string;
  month: string;
  direction: CashflowDirection;
  categoryKey: SpendCategoryKey;
  cashflowItemCode?: NovaPulseCashflowItemCode | string;
  expenseCategory?: string;
  outflowBucket?: string | null;
  subCategory: string;
  departmentKey: RecordDepartmentKey;
  attributionDept?: string;
  rawDept?: string;
  deptRegion?: string | null;
  l1DeptId?: string | null;
  l1DeptName?: string | null;
  rawL1DeptId?: string | null;
  rawL1DeptName?: string | null;
  l2DeptId?: string | null;
  l2DeptName?: string | null;
  ownerL2DeptId?: string | null;
  ownerL2DeptName?: string | null;
  l3DeptId?: string | null;
  l3DeptName?: string | null;
  orgUnitId?: string | null;
  orgUnitName?: string | null;
  orgPath?: string | null;
  orgPathIds?: readonly string[];
  orgNodeIds?: readonly string[];
  userId?: string | null;
  accountManagerId?: string | null;
  accountManagerName?: string | null;
  operatorUserId?: string | null;
  operatorUserName?: string | null;
  region?: string | null;
  regionKey?: string | null;
  city?: string | null;
  costCenter: string;
  contractNo: string | null;
  projectName: string;
  counterparty: string;
  owner: string;
  amountCny: number;
  rawAmount?: number | null;
  isPeriodExpense: boolean;
  periodExpenseRule?: 'opportunity' | 'contract' | 'both' | string | null;
  periodRuleRaw?: string | null;
  statusKey: string;
  rawCollectionStatus?: string | null;
  rawApprovalStatus?: string | null;
  rawCashflowItem?: string | null;
  rawCashflowItemCode?: string | null;
  opportunityStatus?: string | null;
  isEarlyEntry?: boolean;
  rawIsEarlyEntry?: boolean | null;
  includedInNetCashflow?: boolean;
  rawIncludedInNetCashflow?: boolean | null;
  contractArchivedDate?: string | null;
  expectedCollectionDate?: string | null;
  riskKey?: CollectionRiskKey;
  riskLabel?: string | null;
  commitFlag?: 'Commit' | 'Risk';
  notes?: string;
  dataOrigin: DataOrigin;
}

export interface ProjectItem {
  id: string;
  projectId: string;
  contractNo: string;
  name: string;
  client: string;
  departmentKey: DepartmentKey;
  departmentName: string;
  l1DeptId?: string | null;
  l1DeptName?: string | null;
  l2DeptId?: string | null;
  l2DeptName?: string | null;
  l3DeptId?: string | null;
  l3DeptName?: string | null;
  orgUnitId?: string | null;
  orgUnitName?: string | null;
  orgPath?: string | null;
  orgPathIds?: readonly string[];
  orgNodeIds?: readonly string[];
  salesSubDept: string;
  region?: string | null;
  regionKey?: string | null;
  city?: string | null;
  statusKey: ProjectStatusKey;
  feishuStatusKey?: FeishuProjectStatusKey;
  rawStage?: string | null;
  rawStageKey?: string | null;
  statusLabelZh: string;
  statusLabelEn: string;
  statusTone: NovaPulseProjectStateTone;
  opportunityStatus: string | null;
  contractStatus: string;
  isEarlyEntry: boolean;
  rawIsEarlyEntry?: boolean | null;
  isActive?: boolean | null;
  isCompleted?: boolean | null;
  isAtRisk?: boolean | null;
  tags: string[];
  rawTags?: string | null;
  productType: string;
  pm: string;
  pmUserId?: string | null;
  salesOwner: string;
  salesOwnerUserId?: string | null;
  contractAmountCny: number;
  rawContractAmount?: number | null;
  budgetCny: number;
  approvedBudgetCny?: number | null;
  rawApprovedBudget?: number | null;
  budgetReviewStatus: string | null;
  rawBudgetReviewStatus?: string | null;
  actualCollectionCny: number;
  inTransitCollectionCny: number;
  actualSpendCny: number;
  spendBreakdown: {
    procurement: number;
    outsource: number;
    rdManhour: number;
    outputVat: number;
    reimbursement: number;
    officeAmort?: number;
    taxAndAmort?: number;
    labor?: number;
    other?: number;
  };
  advanceGapCny: number;
  budgetBurnPct: number | null;
  archiveDate: string | null;
  kickoffDate: string | null;
  acceptanceDate: string | null;
  milestoneName: string | null;
  milestoneDate: string | null;
  parentProjectId: string | null;
  ganttStart: string;
  ganttEnd: string;
  isEstimatedDate: boolean;
  dataOrigin: DataOrigin;
}

export type ProjectRegionKey = NovaPulseRegionKey | (string & {});

export interface ProjectRegionMeta {
  regionKey: ProjectRegionKey;
  regionZh: string;
  regionEn: string;
  cityZh: string;
  cityEn: string;
  lat: number;
  lon: number;
}

export interface BudgetReviewItem {
  id: string;
  projectId?: string | null;
  contractNo: string;
  title: string;
  projectName: string;
  departmentKey: DepartmentKey;
  departmentName: string;
  orgUnitId?: string | null;
  orgUnitName?: string | null;
  orgPath?: string | null;
  orgPathIds?: readonly string[];
  orgNodeIds?: readonly string[];
  region?: string | null;
  regionKey?: string | null;
  city?: string | null;
  status: string;
  rawStatus?: string | null;
  approvedBudgetCny: number;
  rawApprovedBudget?: number | null;
  reviewedDate: string | null;
  reviewer: string;
  reviewerId?: string | null;
  approvalNode: string;
  initiator: string;
  initiatedDate: string;
  location: string;
  currency: string;
  contractAmountCny: number;
  netContractExTax: number;
  estimatedGrossProfit: number;
  estimatedLaborCost: number;
  estimatedOutsourceCost: number;
  estimatedManDays: number;
  projectStatusZh: string;
  dataOrigin: DataOrigin;
}

export interface AccountManagerMonthlyMetric {
  month: string;
  projectCount: number;
  signedContractCny: number;
  actualCollectionCny: number;
  outflowCny: number;
  netContributionCny: number;
  highRiskProjects: number;
}

export interface AccountManagerMetric {
  id: string;
  userId?: string | null;
  name: string;
  departmentKey: DepartmentKey;
  departmentName: string;
  l1DeptId?: string | null;
  l1DeptName?: string | null;
  l2DeptId?: string | null;
  l2DeptName?: string | null;
  l3DeptId?: string | null;
  l3DeptName?: string | null;
  orgUnitId?: string | null;
  orgUnitName?: string | null;
  orgPath?: string | null;
  orgPathIds?: readonly string[];
  orgNodeIds?: readonly string[];
  bizMonths: string[];
  latestMonth: string;
  projectCount: number;
  signedContractCny: number;
  actualCollectionCny: number;
  outflowCny: number;
  netContributionCny: number;
  highRiskProjects: number;
  monthlyMetrics: AccountManagerMonthlyMetric[];
  roleTitle: string;
  city: string;
  subDepartment: string;
  tenureYears: number;
  status: string;
  annualRevenueTargetCny: number;
  clientCount: number;
  invoicedArCny: number;
  bidPrepAmountCny: number;
  bidPendingSignAmountCny: number;
  monthlyTravelDays: number[];
  ytdTravelDays: number;
  dataOrigin: DataOrigin;
}

export interface CalendarNodeEvent {
  id: string;
  date: string;
  month: string;
  type: CalendarEventType;
  titleZh: string;
  titleEn: string;
  subtitleZh?: string;
  subtitleEn?: string;
  previousStatusZh?: string | null;
  nextStatusZh?: string | null;
  previousStatusEn?: string | null;
  nextStatusEn?: string | null;
  departmentKey: DepartmentKey | 'all';
  contractNo?: string | null;
  amountCny?: number | null;
  riskKey?: CollectionRiskKey;
  commitFlag?: 'Commit' | 'Risk';
  drilldownFilters?: DrilldownQuery['filters'];
  dataOrigin: DataOrigin;
}

export interface DepartmentMonthlyMetric {
  month: string;
  collectionCny: number;
  inTransitCny: number;
  spendCny: number;
  netCashflowCny: number;
  periodExpenseExcludedCny: number;
  forecastLaborDailyCny: number;
  byCategory: Record<SpendCategoryKey, number>;
}

export interface DepartmentSummary {
  departmentKey: DepartmentKey;
  nameZh: string;
  nameEn: string;
  parentOrgZh: string;
  parentOrgEn: string;
  dataOrigin: DataOrigin;
  ytdCollectionCny: number;
  ytdInTransitCny: number;
  ytdSpendCny: number;
  ytdNetCashflowCny: number;
  ytdPeriodExpenseExcludedCny: number;
  ytdPeriodExpenseCount: number;
  currentMonthCollectionCny: number;
  currentMonthSpendCny: number;
  currentMonthNetCashflowCny: number;
  currentMonthPlannedCollectionCny: number;
  novCollectionCny: number;
  novSpendCny: number;
  novNetCashflowCny: number;
  novDailyLaborForecastCny: number;
  todayCollectionCny: number;
  todaySpendCny: number;
  todayNetCashflowCny: number;
  todayTxCount: number;
  txCount: number;
  monthly: DepartmentMonthlyMetric[];
}

export interface DrilldownFilterState {
  departmentKey?: DepartmentKey | 'all';
  month?: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  direction?: CashflowDirection | 'all';
  categoryKey?: SpendCategoryKey | 'all';
  subCategory?: string;
  contractNo?: string;
  owner?: string;
  subDept?: string;
  includePeriodExpense?: boolean;
  riskKey?: CollectionRiskKey | 'all';
  search?: string;
}

export interface DrilldownQuery {
  titleZh: string;
  titleEn: string;
  subtitleZh?: string;
  subtitleEn?: string;
  /** Optional specialized header rendered in the unified DrilldownModal customHeader slot. */
  customHeader?: ReactNode;
  filters: DrilldownFilterState;
  defaultSort?: {
    field: 'date' | 'amountCny' | 'categoryKey' | 'projectName' | 'departmentKey';
    dir: 'asc' | 'desc';
  };
}

export interface DatasetMetadata {
  isDemoData?: boolean;
  dataVersion?: string | null;
  publishedAt?: string | null;
  sourceMode?: BitableDataSourceMode | null;
  availableMonths: string[];
  availableDates: string[];
  taxonomy: DatasetTaxonomyManifest | null;
  snapshotDate: string;
  currentMonth: string;
  priorMonth: string;
  latestBusinessDay: string;
  hasDailyCashflowSummarySlice?: boolean;
  cadence: {
    pullTime: string;
    switchTime: string;
    reportTime: string;
    fallbackWindowMinutes: number;
  };
  reconciliation: {
    channelYtdCollectionCny: number;
    channelYtdCollectionSummaryCny: number;
    channelYtdSpendCny: number;
    channelYtdNetCashflowCny: number;
    channelYtdInTransitCny: number;
    channelPeriodExpenseCount: number;
    channelPeriodExpenseCny: number;
    channelExcludedYixinCny: number;
    realRecordCount: number;
    simulatedRecordCount: number;
    projectCount: number;
    budgetReviewCount: number;
    accountManagerCount: number;
  };
}

export interface DailyCashflowSummaryRow {
  bizDate: string;
  bizMonth: string;
  departmentKey: RecordDepartmentKey;
  attributionDept: string;
  l1DeptId?: string | null;
  l1DeptName?: string | null;
  l2DeptId?: string | null;
  l2DeptName?: string | null;
  l3DeptId?: string | null;
  l3DeptName?: string | null;
  orgUnitId?: string | null;
  orgUnitName?: string | null;
  orgPath?: string | null;
  orgPathIds?: readonly string[];
  orgNodeIds?: readonly string[];
  direction: CashflowDirection;
  categoryKey: SpendCategoryKey;
  isPeriodExpense: boolean;
  amountCny: number;
  recordCount: number;
  dataOrigin: DataOrigin;
}

export interface BiDataset {
  meta: DatasetMetadata;
  departments: DepartmentSummary[];
  records: CashflowRecord[];
  dailyCashflowSummary?: DailyCashflowSummaryRow[];
  projects: ProjectItem[];
  budgetReviews: BudgetReviewItem[];
  accountManagers: AccountManagerMetric[];
  calendarEvents: CalendarNodeEvent[];
}

export type PeopleCostCategoryKey = 'labor' | 'rd_manhour' | 'direct_pay' | 'employee_reimb';

export interface PeopleCostSummaryKpis {
  totalPeopleCostCny: number;
  laborCostCny: number;
  baseLaborCostCny: number;
  severanceCostCny: number;
  rdManhourCostCny: number;
  directTravelCostCny: number;
  employeeReimbCostCny: number;
  periodExpenseExcludedCny: number;
  uniquePersonCount: number;
  recordCount: number;
}

export interface PeopleCostPersonDepartmentBreakdown {
  departmentKey: DepartmentKey;
  laborCny: number;
  rdManhourCny: number;
  directTravelCny: number;
  employeeReimbCny: number;
  totalCny: number;
}

export interface PeopleCostPersonBreakdown {
  person: string;
  userId?: string | null;
  departmentKey: DepartmentKey;
  departmentKeys?: DepartmentKey[];
  departmentBreakdowns?: PeopleCostPersonDepartmentBreakdown[];
  l2DeptId?: string | null;
  l2DeptName?: string | null;
  costCenter: string;
  laborCny: number;
  rdManhourCny: number;
  directTravelCny: number;
  employeeReimbCny: number;
  totalCny: number;
  txCount: number;
  projectCount: number;
  topProjectName: string | null;
  dataOrigin: DataOrigin;
}

export interface PeopleCostL2DepartmentBreakdown {
  l2DeptKey: string;
  l2DeptId: string;
  l2DeptName: string;
  departmentKey: DepartmentKey;
  laborCny: number;
  rdManhourCny: number;
  directTravelCny: number;
  employeeReimbCny: number;
  totalCny: number;
  sharePct: number;
  personCount: number;
}

export interface PeopleCostDepartmentBreakdown {
  departmentKey: DepartmentKey;
  nameZh: string;
  nameEn: string;
  dataOrigin: DataOrigin;
  laborCny: number;
  rdManhourCny: number;
  directTravelCny: number;
  employeeReimbCny: number;
  totalCny: number;
  sharePct: number;
}

export interface PeopleCostCategoryBreakdown {
  categoryKey: PeopleCostCategoryKey;
  labelZh: string;
  labelEn: string;
  amountCny: number;
  sharePct: number;
  txCount: number;
}

export interface PeopleCostMonthlyPoint {
  month: string;
  labelZh: string;
  labelEn: string;
  laborCny: number;
  rdManhourCny: number;
  directTravelCny: number;
  employeeReimbCny: number;
  totalCny: number;
}

export interface PeopleCostProjectAllocation {
  contractNo: string | null;
  projectName: string;
  departmentKey: DepartmentKey;
  rdManhourCny: number;
  directTravelCny: number;
  employeeReimbCny: number;
  totalCny: number;
  personCount: number;
  txCount: number;
}

export interface PeopleCostAnalysisSnapshot {
  kpis: PeopleCostSummaryKpis;
  byPerson: PeopleCostPersonBreakdown[];
  byDepartment: PeopleCostDepartmentBreakdown[];
  byL2Department?: PeopleCostL2DepartmentBreakdown[];
  byCategory: PeopleCostCategoryBreakdown[];
  byMonth: PeopleCostMonthlyPoint[];
  byProject: PeopleCostProjectAllocation[];
}

export interface AccountManagerEfficiencyRow extends AccountManagerMetric {
  departmentKeys?: DepartmentKey[];
  bidPipelineTotalCny: number;
  targetCoveragePct: number | null;
  arPerClientCny: number;
  arPerTravelDayCny: number | null;
  avgMonthlyTravelDays: number;
  peakTravelMonth: number;
  peakTravelDays: number;
}

export interface ProjectManagerEfficiencyRow {
  pm: string;
  pmUserId?: string | null;
  departmentKey: DepartmentKey;
  departmentKeys?: DepartmentKey[];
  projectCount: number;
  activeProjectCount: number;
  onHoldOrTerminatedCount: number;
  totalContractCny: number;
  totalBudgetCny: number;
  totalCollectedCny: number;
  totalSpendCny: number;
  netAdvanceGapCny: number;
  collectionRatePct: number;
  avgBudgetBurnPct: number | null;
  pendingReviewCount: number;
}

export interface ManagerEfficiencySnapshot {
  accountManagers: AccountManagerEfficiencyRow[];
  projectManagers: ProjectManagerEfficiencyRow[];
  amTotals: {
    headcount: number;
    totalTargetCny: number;
    totalClients: number;
    totalInvoicedArCny: number;
    totalBidPipelineCny: number;
    totalTravelDays: number;
    avgTravelDaysPerAm: number;
  };
  pmTotals: {
    pmCount: number;
    projectCount: number;
    totalContractCny: number;
    totalCollectedCny: number;
    totalSpendCny: number;
    avgCollectionRatePct: number;
    totalPendingReviews: number;
  };
}

export interface ChartDatumPoint {
  key: string;
  label: string;
  axisLabel?: string;
  value: number;
}

export interface DepartmentCostBucketRow {
  departmentKey: DepartmentKey;
  nameZh: string;
  nameEn: string;
  dataOrigin: DataOrigin;
  laborCny: number;
  directProjectCostCny: number;
  reimbursementCny: number;
  totalSpendCny: number;
  collectionCny: number;
  netCashflowCny: number;
}

export interface DepartmentMonthlySpendTrend {
  departmentKey: DepartmentKey;
  nameZh: string;
  nameEn: string;
  dataOrigin: DataOrigin;
  totalSpendCny: number;
  points: Array<{
    month: string;
    labelZh: string;
    labelEn: string;
    spendCny: number;
    laborCny: number;
    directProjectCostCny: number;
    reimbursementCny: number;
  }>;
  barData: ChartDatumPoint[];
}

export interface DepartmentCostChartsSnapshot {
  categoryBarData: ChartDatumPoint[];
  categoryDonutData: ChartDatumPoint[];
  costBucketBarData: ChartDatumPoint[];
  costBucketDonutData: ChartDatumPoint[];
  byDepartment: DepartmentCostBucketRow[];
  monthlySpendTrendByDept: DepartmentMonthlySpendTrend[];
  totalSpendCny: number;
}

export interface ProjectFinancialTimelinePoint {
  month: string;
  labelZh: string;
  labelEn: string;
  collectionCny: number;
  spendCny: number;
  inTransitCny: number;
  netCashflowCny: number;
  cumulativeCollectionCny: number;
  cumulativeSpendCny: number;
  cumulativeNetCny: number;
}

export interface ProjectTransactionSummaryRow {
  categoryKey: SpendCategoryKey;
  direction: CashflowDirection;
  txCount: number;
  totalAmountCny: number;
  sharePct: number;
}

export interface ProjectDetailSnapshot {
  project: ProjectItem;
  statusMeta: FeishuProjectStatusMeta;
  department: DepartmentSummary | null;
  headerMetrics: {
    contractAmountCny: number;
    budgetCny: number;
    actualCollectionCny: number;
    inTransitCollectionCny: number;
    actualSpendCny: number;
    advanceGapCny: number;
    collectionProgressPct: number;
    budgetBurnPct: number | null;
    periodExpenseExcludedCny: number;
    transactionCount: number;
    latestDayTransactionCount: number;
  };
  financialTimeline: ProjectFinancialTimelinePoint[];
  milestoneEvents: CalendarNodeEvent[];
  linkedBudgetReviews: BudgetReviewItem[];
  linkedAccountManager: AccountManagerMetric | null;
  pmCohortProjects: ProjectItem[];
  transactionsSummary: ProjectTransactionSummaryRow[];
  recentTransactions: CashflowRecord[];
  latestDayTransactions: CashflowRecord[];
}

export interface GlobalOverviewSnapshot {
  departmentKey: DepartmentKey | 'all';
  ytdCollectionCny: number;
  ytdSpendCny: number;
  ytdNetCashflowCny: number;
  ytdInTransitCny: number;
  periodExpenseExcludedCny: number;
  txCount: number;
  monthlySeries: Array<{
    month: string;
    labelZh: string;
    labelEn: string;
    collectionCny: number;
    spendCny: number;
    netCashflowCny: number;
    cumulativeNetCny: number;
    inTransitCny: number;
    periodExpenseExcludedCny: number;
    byCategory: Record<SpendCategoryKey, number>;
  }>;
  cumulativeCurve: Array<{
    month: string;
    labelZh: string;
    labelEn: string;
    cumulativeCollectionCny: number;
    cumulativeSpendCny: number;
    cumulativeNetCny: number;
  }>;
  byDepartment: DepartmentCostBucketRow[];
  spendMix: Array<{
    categoryKey: SpendCategoryKey;
    amountCny: number;
    sharePct: number;
    txCount: number;
  }>;
  categoryBarData: ChartDatumPoint[];
  categoryDonutData: ChartDatumPoint[];
  cashflowBridge: Array<{
    id: string;
    categoryKey?: SpendCategoryKey;
    kind: 'start' | 'positive' | 'negative' | 'total';
    labelZh: string;
    labelEn: string;
    amountCny: number;
    runningTotalCny: number;
  }>;
  topRiskProjects: ProjectItem[];
}

export interface MonthOverviewSnapshot {
  month: string;
  priorMonth: string;
  asOfDate: string;
  departmentKey: DepartmentKey | 'all';
  inflowCny: number;
  outflowCny: number;
  netCashflowCny: number;
  inTransitCny: number;
  periodExpenseExcludedCny: number;
  priorInflowCny: number;
  priorOutflowCny: number;
  priorNetCashflowCny: number;
  inflowDeltaCny: number;
  inflowDeltaPct: number | null;
  outflowDeltaCny: number;
  outflowDeltaPct: number | null;
  netDeltaCny: number;
  dailyLaborForecastCny: number;
  txCount: number;
  dailySeries: Array<{
    date: string;
    labelZh: string;
    labelEn: string;
    inflowCny: number;
    outflowCny: number;
    netCashflowCny: number;
    txCount: number;
    isLatestDay: boolean;
  }>;
  spendMix: Array<{
    categoryKey: SpendCategoryKey;
    amountCny: number;
    sharePct: number;
    txCount: number;
  }>;
  categoryBarData: ChartDatumPoint[];
  categoryDonutData: ChartDatumPoint[];
  byDepartment: Array<{
    departmentKey: DepartmentKey;
    nameZh: string;
    nameEn: string;
    dataOrigin: DataOrigin;
    mtdCollectionCny: number;
    mtdSpendCny: number;
    mtdNetCashflowCny: number;
    inTransitCny: number;
    dailyLaborForecastCny: number;
  }>;
  topReceipts: CashflowRecord[];
  inTransitWatchlist: CashflowRecord[];
}

export interface TodayOverviewSnapshot {
  date: string;
  departmentKey: DepartmentKey | 'all';
  inflowCny: number;
  outflowCny: number;
  netCashflowCny: number;
  inTransitCny: number;
  txCount: number;
  inflowTxCount: number;
  outflowTxCount: number;
  periodExpenseExcludedCny: number;
  avg30DayInflowCny: number;
  avg30DayOutflowCny: number;
  avg30DayNetCny: number;
  inflowVsAvgPct: number | null;
  outflowVsAvgPct: number | null;
  spendByCategory: Array<{
    categoryKey: SpendCategoryKey;
    amountCny: number;
    sharePct: number;
    txCount: number;
  }>;
  categoryBarData: ChartDatumPoint[];
  categoryDonutData: ChartDatumPoint[];
  byDepartment: Array<{
    departmentKey: DepartmentKey;
    nameZh: string;
    nameEn: string;
    dataOrigin: DataOrigin;
    inflowCny: number;
    outflowCny: number;
    netCashflowCny: number;
    txCount: number;
  }>;
  records: CashflowRecord[];
  inflowRecords: CashflowRecord[];
  outflowRecords: CashflowRecord[];
}

export interface ProjectInlineMilestone {
  id: string;
  kind: 'kickoff' | 'collection_actual' | 'collection_planned' | 'milestone' | 'acceptance';
  label: string;
  labelZh: string;
  labelEn: string;
  date: string;
  amountCny?: number;
  status: 'done' | 'planned' | 'risk' | 'overdue';
  contractNo: string;
  riskKey?: CollectionRiskKey;
  commitFlag?: 'Commit' | 'Risk';
}

export interface ProjectWithInlineMilestones extends ProjectItem {
  statusMeta: FeishuProjectStatusMeta;
  milestones: ProjectInlineMilestone[];
  completedNodeCount: number;
  plannedNodeCount: number;
  riskNodeCount: number;
}

export type PersonRoleTag = 'delivery_pm' | 'account_manager' | 'rd_staff' | 'staff';

export interface PersonMonthlyCostPoint {
  month: string;
  labelZh: string;
  labelEn: string;
  labor: number;
  rdManhour: number;
  travel: number;
  reimb: number;
  total: number;
}

export interface PersonAllocatedProject {
  contractNo: string;
  name: string;
  statusKey: ProjectStatusKey;
  feishuStatusKey: FeishuProjectStatusKey;
  statusLabelZh: string;
  statusLabelEn: string;
  departmentKey: DepartmentKey;
  contractAmountCny: number;
  actualCollectionCny: number;
  personCostCny: number;
  roleInProject: 'pm' | 'sales' | 'contributor';
}

export interface PersonLedgerRow {
  id: string;
  date: string;
  month: string;
  departmentKey: DepartmentKey;
  categoryKey: SpendCategoryKey;
  subCategory: string;
  contractNo: string | null;
  projectName: string;
  counterparty: string;
  amountCny: number;
  isPeriodExpense: boolean;
  statusKey: string;
  notes: string;
}

export interface PersonPeerSummary {
  key: string;
  displayName: string;
  userId?: string | null;
  l2DeptName?: string | null;
  totalCostCny: number;
  roles: PersonRoleTag[];
}

export interface PersonDetailSnapshot {
  key: string;
  displayName: string;
  userId?: string | null;
  departmentKey: DepartmentKey;
  l2DeptId?: string | null;
  l2DeptName?: string | null;
  costCenter: string;
  roles: PersonRoleTag[];
  activeProjectCount: number;
  totalCostCny: number;
  laborCostCny: number;
  rdManhourCostCny: number;
  travelCostCny: number;
  reimbCostCny: number;
  managedContractCny: number;
  managedCollectedCny: number;
  collectionRatePct: number;
  riskProjectCount: number;
  avgBudgetBurnPct: number | null;
  accountManagerMetrics: AccountManagerEfficiencyRow | null;
  monthlyCostSeries: PersonMonthlyCostPoint[];
  allocatedProjects: PersonAllocatedProject[];
  recentRecords: PersonLedgerRow[];
  peerPeople: PersonPeerSummary[];
}

export type DepartmentDetailLevel = number;

export interface DepartmentHierarchyNode {
  key: string;
  id: string;
  nameZh: string;
  nameEn: string;
  level: DepartmentDetailLevel;
  recordCount: number;
  spendCny: number;
  memberCount: number;
}

export interface DepartmentMemberSummary {
  key: string;
  displayName: string;
  userId?: string | null;
  departmentKey: DepartmentKey;
  l2DeptName?: string | null;
  roles: PersonRoleTag[];
  projectCount: number;
  totalCostCny: number;
}

export interface DepartmentLeaderSummary {
  key: string;
  displayName: string;
  userId?: string | null;
  role: 'account_manager' | 'delivery_pm';
  projectCount: number;
  managedContractCny: number;
}

export interface DepartmentDetailMonthlyPoint {
  month: string;
  labelZh: string;
  labelEn: string;
  inflowCny: number;
  spendCny: number;
  netCashflowCny: number;
  periodExpenseCny: number;
  byCategory: Record<SpendCategoryKey, number>;
}

export interface DepartmentDetailSnapshot {
  key: string;
  level: DepartmentDetailLevel;
  departmentKey: DepartmentKey;
  l2DeptId?: string | null;
  l2DeptName?: string | null;
  l3DeptId?: string | null;
  l3DeptName?: string | null;
  orgPathKeys?: readonly string[];
  orgPathLabelsZh?: readonly string[];
  orgPathLabelsEn?: readonly string[];
  nameZh: string;
  nameEn: string;
  parentOrgZh: string;
  parentOrgEn: string;
  costCenterCode: string;
  dataOrigin: DataOrigin;
  parentDept: { key: string; nameZh: string; nameEn: string; level: DepartmentDetailLevel } | null;
  childDepts: DepartmentHierarchyNode[];
  siblingDepts: DepartmentHierarchyNode[];
  kpis: {
    inflowCny: number;
    spendCny: number;
    netCashflowCny: number;
    periodExpenseCny: number;
    inTransitCny: number;
    projectCount: number;
    memberCount: number;
    txCount: number;
  };
  monthlyTrend: DepartmentDetailMonthlyPoint[];
  spendMix: Array<{
    categoryKey: SpendCategoryKey;
    amountCny: number;
    sharePct: number;
    txCount: number;
  }>;
  projects: ProjectItem[];
  members: DepartmentMemberSummary[];
  leaders: DepartmentLeaderSummary[];
  recentRecords: CashflowRecord[];
}

export interface ClientTeamMember {
  key: string;
  displayName: string;
  userId?: string | null;
  role: 'account_manager' | 'delivery_pm';
  projectCount: number;
  contractCny: number;
  collectedCny: number;
}

export interface ClientDetailSnapshot {
  clientKey: string;
  clientName: string;
  regionKey: ProjectRegionKey | null;
  regionZh: string | null;
  regionEn: string | null;
  cityZh: string | null;
  cityEn: string | null;
  kpis: {
    contractTotalCny: number;
    collectedCny: number;
    arCny: number;
    collectionRatePct: number;
    inTransitCny: number;
    actualSpendCny: number;
    advanceGapCny: number;
    projectCount: number;
    activeProjectCount: number;
    riskProjectCount: number;
  };
  projects: ProjectItem[];
  collectionRecords: CashflowRecord[];
  accountManagers: ClientTeamMember[];
  deliveryPms: ClientTeamMember[];
  departments: Array<{
    key: DepartmentKey;
    nameZh: string;
    nameEn: string;
    projectCount: number;
    contractCny: number;
  }>;
  firstProjectDate: string | null;
  latestActivityDate: string | null;
}
