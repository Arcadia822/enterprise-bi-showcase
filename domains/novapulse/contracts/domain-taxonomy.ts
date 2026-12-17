import type { Locale } from '@local-bi/contracts';
import rawTaxonomy from './domain-taxonomy.json';

export type NovaPulseBusinessUnitKey =
  | 'east_delivery'
  | 'south_solutions'
  | 'north_gov'
  | 'southwest_ind'
  | 'product_rd'
  | 'finance_ops';

export type NovaPulseL2DepartmentKey =
  | 'east_finance_team'
  | 'east_mfg_team'
  | 'south_energy_team'
  | 'south_retail_team'
  | 'north_digital_gov'
  | 'north_soe_team'
  | 'sw_smart_mfg'
  | 'sw_healthcare'
  | 'rd_platform_core'
  | 'rd_data_intel'
  | 'fin_fpna_team'
  | 'fin_compliance';

export type NovaPulseRegionKey =
  | 'mainland'
  | 'southeast_asia'
  | 'middle_east_africa'
  | 'hk_macau_tw'
  | 'north_america'
  | 'latin_america'
  | 'europe'
  | 'oceania'
  | 'japan_korea';

export type NovaPulseDepartmentKind = 'business_unit' | 'rd_source_org' | 'period_expense_pool';

export type NovaPulseOutflowBucketCode =
  | 'exp_labor'
  | 'exp_reimb'
  | 'exp_proc'
  | 'exp_outsource'
  | 'exp_tax_amort';

export type NovaPulseCashflowDirection = 'INFLOW' | 'OUTFLOW';

export type NovaPulseOperatingClassification = 'operating' | 'operating_plan' | 'non_operating';

export type NovaPulseCostGroup = 'inflow' | 'inflow_plan' | 'labor' | 'reimbursement' | 'direct_project';

export type NovaPulseCashflowItemCode =
  | 'COLL_ACTUAL'
  | 'COLL_PLANNED_YEAR'
  | 'EXP_LABOR_COST'
  | 'EXP_MEITUAN_DIRECT'
  | 'EXP_REIMB_DOMESTIC'
  | 'EXP_REIMB_OVERSEAS'
  | 'EXP_PROJ_PROC'
  | 'EXP_NON_PROJ_PROC'
  | 'EXP_OUTSOURCE_CN_Q1'
  | 'EXP_OUTSOURCE_CN_Q2PLUS'
  | 'EXP_OUTSOURCE_IBG'
  | 'EXP_OUTSOURCE_RD_POOL'
  | 'EXP_OUTPUT_VAT'
  | 'EXP_RD_WORKHOUR'
  | 'EXP_OFFICE_AMORT'
  | 'EXP_CORP_ADVANCE_OTHER'
  | 'EXP_CORP_RESERVED';

export type NovaPulseCanonicalWebCategoryKey =
  | 'actual_collection'
  | 'planned_collection'
  | 'labor'
  | 'direct_pay'
  | 'employee_reimb'
  | 'reimb_overseas'
  | 'project_procurement'
  | 'non_project_procurement'
  | 'outsource_cn_q1'
  | 'outsource_cn_q2plus'
  | 'outsource_ibg'
  | 'outsource_rd_pool'
  | 'output_vat'
  | 'rd_manhour'
  | 'office_amort'
  | 'corp_advance_other'
  | 'corp_reserved';

export type NovaPulseLegacyWebCategoryKey =
  | 'severance'
  | 'procurement_03'
  | 'channel_outsource';

export type NovaPulseWebCategoryKey =
  | NovaPulseCanonicalWebCategoryKey
  | NovaPulseLegacyWebCategoryKey;

export type NovaPulsePeriodExpenseRule = 'RULE_OPPORTUNITY' | 'RULE_CONTRACT' | 'NONE';

export type NovaPulseProjectBucketKey =
  | 'not_started'
  | 'in_progress'
  | 'ongoing_service'
  | 'on_hold'
  | 'terminated';

export type NovaPulseProjectStageGroup =
  | 'pre_delivery'
  | 'active_delivery'
  | 'service_maintenance'
  | 'completed'
  | 'at_risk_hold'
  | 'closed_terminated';

export type NovaPulseProjectStateKey =
  | 'no_contract_delivery'
  | 'in_progress'
  | 'initial_acceptance'
  | 'saas_active'
  | 'pending_final_acceptance'
  | 'ongoing_service'
  | 'not_started'
  | 'maintenance_contract'
  | 'completed'
  | 'on_hold'
  | 'no_contract_on_hold'
  | 'on_hold_abandoned'
  | 'terminated'
  | 'not_started_on_hold';

export type NovaPulseProjectStateTone =
  | 'sky'
  | 'green'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'teal'
  | 'neutral';

export interface NovaPulseBusinessUnitSpec {
  readonly key: NovaPulseBusinessUnitKey;
  readonly canonicalId: string;
  readonly sandboxDeptId: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly sandboxLabelZh: string;
  readonly sandboxLabelEn: string;
  readonly parentOrgZh: string;
  readonly parentOrgEn: string;
  readonly sourceAliases: readonly string[];
}

export interface NovaPulseRdSourceOrgSpec {
  readonly key: 'rd_source_org';
  readonly canonicalId: string;
  readonly sandboxDeptId: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly sandboxLabelZh: string;
  readonly sandboxLabelEn: string;
  readonly sourceAliases: readonly string[];
  readonly eligibleRdRegionAliases: readonly string[];
}

export interface NovaPulsePeriodExpensePoolSpec {
  readonly key: 'rd_period_pool';
  readonly canonicalId: string;
  readonly sandboxDeptId: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly sourceAliases: readonly string[];
}

export interface L2DepartmentSpec {
  readonly key: NovaPulseL2DepartmentKey;
  readonly canonicalId: string;
  readonly l1Key: NovaPulseBusinessUnitKey | 'rd_source_org';
  readonly l1DeptId: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly sourceAliases: readonly string[];
}

export type NovaPulseL2DepartmentSpec = L2DepartmentSpec;

export interface L3DepartmentSpec {
  readonly key: string;
  readonly canonicalId: string;
  readonly l1Key: NovaPulseBusinessUnitKey | 'rd_source_org';
  readonly l1DeptId: string;
  readonly l2Key: NovaPulseL2DepartmentKey | (string & {});
  readonly l2DeptId: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly sourceAliases: readonly string[];
}

export type NovaPulseL3DepartmentSpec = L3DepartmentSpec;

export interface RegionSpec {
  readonly key: NovaPulseRegionKey;
  readonly code: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly sourceAliases: readonly string[];
}

export type NovaPulseRegionSpec = RegionSpec;

export interface CitySpec {
  readonly key: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly regionKey: NovaPulseRegionKey;
  readonly countryZh: string;
  readonly countryEn: string;
  readonly lat: number;
  readonly lon: number;
  readonly tzOffsetHours: number;
  readonly isHq?: boolean;
  readonly sourceAliases: readonly string[];
}

export type NovaPulseCitySpec = CitySpec;

export interface NovaPulseOutflowBucketSpec {
  readonly code: NovaPulseOutflowBucketCode;
  readonly summaryColumnZh: string;
  readonly labelZh: string;
  readonly labelEn: string;
}

export interface NovaPulseCashflowItemSpec {
  readonly code: NovaPulseCashflowItemCode;
  readonly webCategoryKey: NovaPulseCanonicalWebCategoryKey;
  readonly direction: NovaPulseCashflowDirection;
  readonly sign: 1 | -1;
  readonly operatingClassification: NovaPulseOperatingClassification;
  readonly includedInNetCashflow: boolean;
  readonly outflowBucket: NovaPulseOutflowBucketCode | null;
  readonly costGroup: NovaPulseCostGroup;
  readonly subjectToRdCapitalization: boolean;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly shortLabelZh: string;
  readonly shortLabelEn: string;
  readonly majorCategories: readonly string[];
  readonly sourceAliases: readonly string[];
}

export interface NovaPulseOfficeOverheadAllocationSpec {
  readonly cashflowItemCode: 'EXP_OFFICE_AMORT';
  readonly webCategoryKey: 'office_amort';
  readonly outflowBucket: 'exp_tax_amort';
  readonly operatingClassification: 'operating';
  readonly includedInNetCashflow: true;
  readonly projectAllocationRequired: false;
  readonly subjectToRdCapitalization: false;
  readonly allocationBasis: string;
  readonly eligibleTargetBusinessUnits: readonly NovaPulseBusinessUnitKey[];
  readonly scopeDescriptionZh: string;
  readonly scopeDescriptionEn: string;
}

export interface NovaPulseRdPeriodExpensePolicySpec {
  readonly eligibleRdRegionAliases: readonly string[];
  readonly opportunityTriggerStatuses: readonly string[];
  readonly contractCompletedStatuses: readonly string[];
  readonly attributionPoolKey: 'rd_period_pool';
  readonly attributionPoolLabelZh: string;
  readonly attributionPoolLabelEn: string;
  readonly rules: readonly NovaPulsePeriodExpenseRule[];
  readonly ruleSummaryZh: string;
  readonly ruleSummaryEn: string;
}

export interface NovaPulseBitableEnumItemSpec {
  readonly key: string;
  readonly code: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly group: string;
  readonly sourceAliases: readonly string[];
}

export interface NovaPulseBitableEnumsSpec {
  readonly budgetReviewStatuses: readonly NovaPulseBitableEnumItemSpec[];
  readonly opportunityStatuses: readonly NovaPulseBitableEnumItemSpec[];
  readonly contractStatuses: readonly NovaPulseBitableEnumItemSpec[];
  readonly projectTags: readonly NovaPulseBitableEnumItemSpec[];
  readonly collectionStatuses: readonly NovaPulseBitableEnumItemSpec[];
  readonly riskLevels: readonly NovaPulseBitableEnumItemSpec[];
  readonly expenseCategories: readonly NovaPulseBitableEnumItemSpec[];
  readonly expenseApprovalStatuses: readonly NovaPulseBitableEnumItemSpec[];
  readonly deptRegions: readonly NovaPulseBitableEnumItemSpec[];
}

export interface NovaPulseProjectStateSpec {
  readonly key: NovaPulseProjectStateKey;
  readonly code: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly bucketKey: NovaPulseProjectBucketKey;
  readonly stageGroup: NovaPulseProjectStageGroup;
  readonly isActive: boolean;
  readonly isCompleted: boolean;
  readonly isAtRisk: boolean;
  readonly isBitableCanonical: boolean;
  readonly feishuHue: string;
  readonly feishuLightness: string;
  readonly tone: NovaPulseProjectStateTone;
  readonly descriptionZh: string;
  readonly descriptionEn: string;
  readonly csvProjectCount: number;
  readonly sourceAliases: readonly string[];
}

export interface NovaPulseDomainTaxonomySpec {
  readonly schemaVersion: string;
  readonly domainId: 'novapulse';
  readonly status: 'calibrated';
  readonly departments: {
    readonly businessUnits: readonly NovaPulseBusinessUnitSpec[];
    readonly rdSourceOrg: NovaPulseRdSourceOrgSpec;
    readonly periodExpensePool: NovaPulsePeriodExpensePoolSpec;
    readonly l2Departments: readonly L2DepartmentSpec[];
    readonly l3Departments?: readonly L3DepartmentSpec[];
  };
  readonly regions: readonly RegionSpec[];
  readonly cities: readonly CitySpec[];
  readonly outflowBuckets: readonly NovaPulseOutflowBucketSpec[];
  readonly cashflowItems: readonly NovaPulseCashflowItemSpec[];
  readonly legacyWebCategoryAliases: Readonly<Record<NovaPulseLegacyWebCategoryKey, NovaPulseCashflowItemCode>>;
  readonly officeOverheadAllocation: NovaPulseOfficeOverheadAllocationSpec;
  readonly rdPeriodExpensePolicy: NovaPulseRdPeriodExpensePolicySpec;
  readonly documentStatuses: {
    readonly collection: {
      readonly active: readonly string[];
      readonly excluded: readonly string[];
    };
    readonly expenseApproval: {
      readonly active: readonly string[];
      readonly excluded: readonly string[];
    };
  };
  readonly bitableEnums: NovaPulseBitableEnumsSpec;
  readonly projectStates: readonly NovaPulseProjectStateSpec[];
}

export class NovaPulseTaxonomyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NovaPulseTaxonomyError';
  }
}

export const NOVAPULSE_DOMAIN_TAXONOMY: NovaPulseDomainTaxonomySpec =
  rawTaxonomy as unknown as NovaPulseDomainTaxonomySpec;

export const NOVAPULSE_BUSINESS_UNITS: readonly NovaPulseBusinessUnitSpec[] =
  NOVAPULSE_DOMAIN_TAXONOMY.departments.businessUnits;

export const NOVAPULSE_RD_SOURCE_ORG: NovaPulseRdSourceOrgSpec =
  NOVAPULSE_DOMAIN_TAXONOMY.departments.rdSourceOrg;

export const NOVAPULSE_PERIOD_EXPENSE_POOL: NovaPulsePeriodExpensePoolSpec =
  NOVAPULSE_DOMAIN_TAXONOMY.departments.periodExpensePool;

export const NOVAPULSE_L2_DEPARTMENTS: readonly L2DepartmentSpec[] =
  NOVAPULSE_DOMAIN_TAXONOMY.departments.l2Departments;

export const NOVAPULSE_L3_DEPARTMENTS: readonly L3DepartmentSpec[] =
  NOVAPULSE_DOMAIN_TAXONOMY.departments.l3Departments ?? [];

export const NOVAPULSE_REGIONS: readonly RegionSpec[] = NOVAPULSE_DOMAIN_TAXONOMY.regions;

export const NOVAPULSE_CITIES: readonly CitySpec[] = NOVAPULSE_DOMAIN_TAXONOMY.cities;

export const NOVAPULSE_OUTFLOW_BUCKETS: readonly NovaPulseOutflowBucketSpec[] =
  NOVAPULSE_DOMAIN_TAXONOMY.outflowBuckets;

export const NOVAPULSE_CASHFLOW_ITEMS: readonly NovaPulseCashflowItemSpec[] =
  NOVAPULSE_DOMAIN_TAXONOMY.cashflowItems;

export const NOVAPULSE_OFFICE_OVERHEAD_ALLOCATION: NovaPulseOfficeOverheadAllocationSpec =
  NOVAPULSE_DOMAIN_TAXONOMY.officeOverheadAllocation;

export const NOVAPULSE_RD_PERIOD_EXPENSE_POLICY: NovaPulseRdPeriodExpensePolicySpec =
  NOVAPULSE_DOMAIN_TAXONOMY.rdPeriodExpensePolicy;

export const NOVAPULSE_BITABLE_ENUMS: NovaPulseBitableEnumsSpec =
  NOVAPULSE_DOMAIN_TAXONOMY.bitableEnums;

export const NOVAPULSE_BUDGET_REVIEW_STATUSES: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.budgetReviewStatuses;

export const NOVAPULSE_OPPORTUNITY_STATUSES: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.opportunityStatuses;

export const NOVAPULSE_CONTRACT_STATUSES: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.contractStatuses;

export const NOVAPULSE_PROJECT_TAGS: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.projectTags;

export const NOVAPULSE_COLLECTION_STATUSES: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.collectionStatuses;

export const NOVAPULSE_RISK_LEVELS: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.riskLevels;

export const NOVAPULSE_EXPENSE_CATEGORIES: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.expenseCategories;

export const NOVAPULSE_EXPENSE_APPROVAL_STATUSES: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.expenseApprovalStatuses;

export const NOVAPULSE_DEPT_REGIONS: readonly NovaPulseBitableEnumItemSpec[] =
  NOVAPULSE_BITABLE_ENUMS.deptRegions;

export const NOVAPULSE_PROJECT_STATES: readonly NovaPulseProjectStateSpec[] =
  NOVAPULSE_DOMAIN_TAXONOMY.projectStates;

export const ACTIVE_BITABLE_PROJECT_STATE_KEYS = [
  'not_started',
  'in_progress',
  'ongoing_service',
  'on_hold',
  'terminated',
] as const;

export type ActiveBitableProjectStateKey = (typeof ACTIVE_BITABLE_PROJECT_STATE_KEYS)[number];

export const ACTIVE_BITABLE_PROJECT_STATES: readonly NovaPulseProjectStateSpec[] =
  ACTIVE_BITABLE_PROJECT_STATE_KEYS.map((key) => {
    const found = NOVAPULSE_PROJECT_STATES.find((s) => s.key === key && s.isBitableCanonical);
    if (!found) {
      throw new NovaPulseTaxonomyError(`Missing canonical Bitable project state: "${key}"`);
    }
    return found;
  });

function registerUniqueAlias<T>(
  map: Map<string, T>,
  alias: string,
  value: T,
  idOf: (v: T) => string,
  groupName: string,
): void {
  const existing = map.get(alias);
  if (existing !== undefined && idOf(existing) !== idOf(value)) {
    throw new NovaPulseTaxonomyError(
      `Duplicate ${groupName} alias "${alias}": maps to both "${idOf(existing)}" and "${idOf(value)}"`,
    );
  }
  map.set(alias, value);
}

const BUSINESS_UNIT_BY_ALIAS = new Map<string, NovaPulseBusinessUnitSpec>();
for (const bu of NOVAPULSE_BUSINESS_UNITS) {
  for (const alias of [
    bu.key,
    bu.canonicalId,
    bu.sandboxDeptId,
    bu.labelZh,
    bu.labelEn,
    bu.sandboxLabelZh,
    bu.sandboxLabelEn,
    ...bu.sourceAliases,
  ]) {
    registerUniqueAlias(BUSINESS_UNIT_BY_ALIAS, alias, bu, (v) => v.key, 'business unit');
  }
}

const RD_SOURCE_ORG_ALIASES = new Set<string>([
  NOVAPULSE_RD_SOURCE_ORG.key,
  NOVAPULSE_RD_SOURCE_ORG.canonicalId,
  NOVAPULSE_RD_SOURCE_ORG.sandboxDeptId,
  NOVAPULSE_RD_SOURCE_ORG.labelZh,
  NOVAPULSE_RD_SOURCE_ORG.labelEn,
  NOVAPULSE_RD_SOURCE_ORG.sandboxLabelZh,
  NOVAPULSE_RD_SOURCE_ORG.sandboxLabelEn,
  ...NOVAPULSE_RD_SOURCE_ORG.sourceAliases,
]);

const PERIOD_POOL_ALIASES = new Set<string>([
  NOVAPULSE_PERIOD_EXPENSE_POOL.key,
  NOVAPULSE_PERIOD_EXPENSE_POOL.canonicalId,
  NOVAPULSE_PERIOD_EXPENSE_POOL.sandboxDeptId,
  NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
  NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn,
  ...NOVAPULSE_PERIOD_EXPENSE_POOL.sourceAliases,
]);

for (const alias of RD_SOURCE_ORG_ALIASES) {
  if (BUSINESS_UNIT_BY_ALIAS.has(alias) || PERIOD_POOL_ALIASES.has(alias)) {
    throw new NovaPulseTaxonomyError(`Duplicate department alias across org kinds: "${alias}"`);
  }
}
for (const alias of PERIOD_POOL_ALIASES) {
  if (BUSINESS_UNIT_BY_ALIAS.has(alias)) {
    throw new NovaPulseTaxonomyError(`Duplicate department alias across org kinds: "${alias}"`);
  }
}

const L2_DEPARTMENT_BY_ALIAS = new Map<string, L2DepartmentSpec>();
for (const l2 of NOVAPULSE_L2_DEPARTMENTS) {
  for (const alias of [l2.key, l2.canonicalId, l2.labelZh, l2.labelEn, ...l2.sourceAliases]) {
    registerUniqueAlias(L2_DEPARTMENT_BY_ALIAS, alias, l2, (v) => v.key, 'L2 department');
  }
}

const L3_DEPARTMENT_BY_ALIAS = new Map<string, L3DepartmentSpec>();
for (const l3 of NOVAPULSE_L3_DEPARTMENTS) {
  for (const alias of [l3.key, l3.canonicalId, l3.labelZh, l3.labelEn, ...l3.sourceAliases]) {
    registerUniqueAlias(L3_DEPARTMENT_BY_ALIAS, alias, l3, (v) => v.key, 'L3 department');
  }
}

const REGION_BY_ALIAS = new Map<string, RegionSpec>();
for (const reg of NOVAPULSE_REGIONS) {
  for (const alias of [reg.key, reg.code, reg.labelZh, reg.labelEn, ...reg.sourceAliases]) {
    registerUniqueAlias(REGION_BY_ALIAS, alias, reg, (v) => v.key, 'region');
  }
}

const CITY_BY_ALIAS = new Map<string, CitySpec>();
for (const city of NOVAPULSE_CITIES) {
  for (const alias of [city.key, city.labelZh, city.labelEn, ...city.sourceAliases]) {
    registerUniqueAlias(CITY_BY_ALIAS, alias, city, (v) => v.key, 'city');
  }
}

const CASHFLOW_ITEM_BY_CODE = new Map<NovaPulseCashflowItemCode, NovaPulseCashflowItemSpec>();
const CASHFLOW_ITEM_BY_ALIAS = new Map<string, NovaPulseCashflowItemSpec>();
const MAJOR_CATEGORY_TO_BUCKETS = new Map<string, Set<NovaPulseOutflowBucketCode>>();
for (const item of NOVAPULSE_CASHFLOW_ITEMS) {
  CASHFLOW_ITEM_BY_CODE.set(item.code, item);
  for (const alias of [
    item.code,
    item.webCategoryKey,
    item.labelZh,
    item.labelEn,
    ...item.sourceAliases,
  ]) {
    registerUniqueAlias(CASHFLOW_ITEM_BY_ALIAS, alias, item, (v) => v.code, 'cashflow item');
  }
  if (item.outflowBucket !== null) {
    for (const major of item.majorCategories) {
      let bucketSet = MAJOR_CATEGORY_TO_BUCKETS.get(major);
      if (!bucketSet) {
        bucketSet = new Set<NovaPulseOutflowBucketCode>();
        MAJOR_CATEGORY_TO_BUCKETS.set(major, bucketSet);
      }
      bucketSet.add(item.outflowBucket);
    }
  }
}

const PROJECT_STATE_BY_KEY = new Map<NovaPulseProjectStateKey, NovaPulseProjectStateSpec>();
const PROJECT_STATE_BY_ALIAS = new Map<string, NovaPulseProjectStateSpec>();
for (const state of NOVAPULSE_PROJECT_STATES) {
  PROJECT_STATE_BY_KEY.set(state.key, state);
  for (const alias of [
    state.key,
    state.code,
    state.labelZh,
    state.labelEn,
    ...state.sourceAliases,
  ]) {
    registerUniqueAlias(PROJECT_STATE_BY_ALIAS, alias, state, (v) => v.key, 'project state');
  }
}

const ELIGIBLE_RD_REGION_SET = new Set<string>(
  NOVAPULSE_RD_PERIOD_EXPENSE_POLICY.eligibleRdRegionAliases,
);
const OPPORTUNITY_TRIGGER_SET = new Set<string>(
  NOVAPULSE_RD_PERIOD_EXPENSE_POLICY.opportunityTriggerStatuses,
);
const CONTRACT_COMPLETED_SET = new Set<string>(
  NOVAPULSE_RD_PERIOD_EXPENSE_POLICY.contractCompletedStatuses,
);

export const NOVAPULSE_CASHFLOW_ITEM_BY_CODE: Readonly<
  Record<NovaPulseCashflowItemCode, NovaPulseCashflowItemSpec>
> = Object.fromEntries(
  NOVAPULSE_CASHFLOW_ITEMS.map((item) => [item.code, item]),
) as Record<NovaPulseCashflowItemCode, NovaPulseCashflowItemSpec>;

export const NOVAPULSE_PROJECT_STATE_BY_KEY: Readonly<
  Record<NovaPulseProjectStateKey, NovaPulseProjectStateSpec>
> = Object.fromEntries(
  NOVAPULSE_PROJECT_STATES.map((state) => [state.key, state]),
) as Record<NovaPulseProjectStateKey, NovaPulseProjectStateSpec>;

function buildEnumAliasMap(
  items: readonly NovaPulseBitableEnumItemSpec[],
  groupName: string,
): Map<string, NovaPulseBitableEnumItemSpec> {
  const map = new Map<string, NovaPulseBitableEnumItemSpec>();
  for (const item of items) {
    for (const alias of [item.key, item.code, item.labelZh, item.labelEn, ...item.sourceAliases]) {
      registerUniqueAlias(map, alias, item, (v) => v.key, groupName);
    }
  }
  return map;
}

const BUDGET_REVIEW_STATUS_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_BUDGET_REVIEW_STATUSES,
  'budget review status',
);
const OPPORTUNITY_STATUS_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_OPPORTUNITY_STATUSES,
  'opportunity status',
);
const CONTRACT_STATUS_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_CONTRACT_STATUSES,
  'contract status',
);
const PROJECT_TAG_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_PROJECT_TAGS,
  'project tag',
);
const COLLECTION_STATUS_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_COLLECTION_STATUSES,
  'collection status',
);
const RISK_LEVEL_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_RISK_LEVELS,
  'risk level',
);
const EXPENSE_CATEGORY_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_EXPENSE_CATEGORIES,
  'expense category',
);
const EXPENSE_APPROVAL_STATUS_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_EXPENSE_APPROVAL_STATUSES,
  'expense approval status',
);
const DEPT_REGION_BY_ALIAS = buildEnumAliasMap(
  NOVAPULSE_DEPT_REGIONS,
  'dept region',
);

export type ResolvedNovaPulseDepartment =
  | { readonly kind: 'business_unit'; readonly spec: NovaPulseBusinessUnitSpec }
  | { readonly kind: 'rd_source_org'; readonly spec: NovaPulseRdSourceOrgSpec }
  | { readonly kind: 'period_expense_pool'; readonly spec: NovaPulsePeriodExpensePoolSpec };

function requireNonEmptyToken(raw: unknown, fieldName: string): string {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new NovaPulseTaxonomyError(`Invalid or empty ${fieldName}: ${String(raw)}`);
  }
  return raw.trim();
}

export function resolveDepartment(raw: string): ResolvedNovaPulseDepartment {
  const token = requireNonEmptyToken(raw, 'department');
  const bu = BUSINESS_UNIT_BY_ALIAS.get(token);
  if (bu) {
    return { kind: 'business_unit', spec: bu };
  }
  if (PERIOD_POOL_ALIASES.has(token)) {
    return { kind: 'period_expense_pool', spec: NOVAPULSE_PERIOD_EXPENSE_POOL };
  }
  if (RD_SOURCE_ORG_ALIASES.has(token)) {
    return { kind: 'rd_source_org', spec: NOVAPULSE_RD_SOURCE_ORG };
  }
  throw new NovaPulseTaxonomyError(`Unknown NovaPulse department: "${token}"`);
}

export function resolveBusinessUnit(raw: string): NovaPulseBusinessUnitSpec {
  const token = requireNonEmptyToken(raw, 'business unit');
  const bu = BUSINESS_UNIT_BY_ALIAS.get(token);
  if (!bu) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse business unit: "${token}"`);
  }
  return bu;
}

export function resolveAttributionDepartment(
  raw: string,
): Extract<ResolvedNovaPulseDepartment, { kind: 'business_unit' | 'period_expense_pool' }> {
  const resolved = resolveDepartment(raw);
  if (resolved.kind === 'rd_source_org') {
    throw new NovaPulseTaxonomyError(
      `R&D source org "${raw}" cannot be used as an attribution department without period-expense routing`,
    );
  }
  return resolved;
}

export function resolveL2Department(raw: string): L2DepartmentSpec {
  const token = requireNonEmptyToken(raw, 'L2 department');
  const l2 = L2_DEPARTMENT_BY_ALIAS.get(token);
  if (!l2) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse L2 department: "${token}"`);
  }
  return l2;
}

export function resolveL3Department(raw: string): L3DepartmentSpec {
  const token = requireNonEmptyToken(raw, 'L3 department');
  const l3 = L3_DEPARTMENT_BY_ALIAS.get(token);
  if (!l3) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse L3 department: "${token}"`);
  }
  return l3;
}

export function isSameDepartmentAsL1(rawCandidate: string | null | undefined, l1Token: string | null | undefined): boolean {
  const cand = (rawCandidate ?? '').trim();
  const l1 = (l1Token ?? '').trim();
  if (!cand || !l1) return false;
  if (cand.toLowerCase() === l1.toLowerCase()) return true;
  try {
    const resolvedCand = resolveDepartment(cand);
    const resolvedL1 = resolveDepartment(l1);
    return (
      resolvedCand.spec.key === resolvedL1.spec.key ||
      resolvedCand.spec.canonicalId === resolvedL1.spec.canonicalId
    );
  } catch {
    return false;
  }
}

export function resolveRegion(raw: string): RegionSpec {
  const token = requireNonEmptyToken(raw, 'region');
  const region = REGION_BY_ALIAS.get(token);
  if (!region) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse region: "${token}"`);
  }
  return region;
}

export function resolveCity(raw: string): CitySpec {
  const token = requireNonEmptyToken(raw, 'city');
  const city = CITY_BY_ALIAS.get(token);
  if (!city) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse city: "${token}"`);
  }
  return city;
}

export interface ResolveCashflowItemOptions {
  readonly majorCategory?: string | null;
  readonly expectedDirection?: NovaPulseCashflowDirection;
}

export function resolveCashflowItem(
  raw: string,
  options?: ResolveCashflowItemOptions,
): NovaPulseCashflowItemSpec {
  const token = requireNonEmptyToken(raw, 'cashflow item');
  const item = CASHFLOW_ITEM_BY_ALIAS.get(token);
  if (!item) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse cashflow item: "${token}"`);
  }
  if (options?.expectedDirection !== undefined && item.direction !== options.expectedDirection) {
    throw new NovaPulseTaxonomyError(
      `Cashflow item "${item.code}" has direction "${item.direction}", expected "${options.expectedDirection}"`,
    );
  }
  if (options?.majorCategory !== undefined && options.majorCategory !== null) {
    const major = options.majorCategory.trim();
    if (major.length > 0) {
      if (item.majorCategories.length > 0 && !item.majorCategories.includes(major)) {
        throw new NovaPulseTaxonomyError(
          `Cashflow item "${item.code}" ("${token}") is incompatible with major category "${major}"; expected one of [${item.majorCategories.join(', ')}]`,
        );
      }
      const allowedBuckets = MAJOR_CATEGORY_TO_BUCKETS.get(major);
      if (!allowedBuckets) {
        throw new NovaPulseTaxonomyError(`Unknown NovaPulse expense major category: "${major}"`);
      }
      if (item.outflowBucket === null || !allowedBuckets.has(item.outflowBucket)) {
        throw new NovaPulseTaxonomyError(
          `Outflow bucket mismatch between item "${item.code}" ("${String(item.outflowBucket)}") and major category "${major}"`,
        );
      }
    }
  }
  return item;
}

export function resolveProjectStage(raw: string): NovaPulseProjectStateSpec {
  const token = requireNonEmptyToken(raw, 'project stage');
  const state = PROJECT_STATE_BY_ALIAS.get(token);
  if (!state) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse project stage: "${token}"`);
  }
  return state;
}

function resolveBitableEnumItem(
  raw: string,
  map: Map<string, NovaPulseBitableEnumItemSpec>,
  label: string,
): NovaPulseBitableEnumItemSpec {
  const token = requireNonEmptyToken(raw, label);
  const spec = map.get(token);
  if (!spec) {
    throw new NovaPulseTaxonomyError(`Unknown NovaPulse ${label}: "${token}"`);
  }
  return spec;
}

export function resolveBudgetReviewStatus(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, BUDGET_REVIEW_STATUS_BY_ALIAS, 'budget review status');
}

export function resolveOpportunityStatus(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, OPPORTUNITY_STATUS_BY_ALIAS, 'opportunity status');
}

export function resolveContractStatus(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, CONTRACT_STATUS_BY_ALIAS, 'contract status');
}

export function resolveProjectTag(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, PROJECT_TAG_BY_ALIAS, 'project tag');
}

export function resolveCollectionStatus(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, COLLECTION_STATUS_BY_ALIAS, 'collection status');
}

export function resolveRiskLevel(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, RISK_LEVEL_BY_ALIAS, 'risk level');
}

export function resolveExpenseCategory(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, EXPENSE_CATEGORY_BY_ALIAS, 'expense category');
}

export function resolveApprovalStatus(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, EXPENSE_APPROVAL_STATUS_BY_ALIAS, 'expense approval status');
}

export function resolveDeptRegion(raw: string): NovaPulseBitableEnumItemSpec {
  return resolveBitableEnumItem(raw, DEPT_REGION_BY_ALIAS, 'dept region');
}

export interface EvaluatePeriodExpenseInput {
  readonly deptRegion: string;
  readonly opportunityStatus: string | null | undefined;
  readonly contractArchivedIso: string | null | undefined;
  readonly approvedIso: string;
  readonly isEarlyEntry: boolean;
  readonly rawDeptName: string;
}

export interface EvaluatePeriodExpenseResult {
  readonly isPeriodExpense: boolean;
  readonly ruleCode: NovaPulsePeriodExpenseRule;
  readonly attributionDept: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertIsoDate(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    throw new NovaPulseTaxonomyError(`Invalid ISO date for ${label}: "${raw}"`);
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new NovaPulseTaxonomyError(`Invalid calendar ISO date for ${label}: "${raw}"`);
  }
  return trimmed;
}

export function evaluatePeriodExpense(
  input: EvaluatePeriodExpenseInput,
): EvaluatePeriodExpenseResult {
  const region = (input.deptRegion ?? '').trim();
  const opp = input.opportunityStatus?.trim() ?? '';
  const approvedIso = assertIsoDate(input.approvedIso, 'approvedIso');
  const archivedIso = input.contractArchivedIso?.trim()
    ? assertIsoDate(input.contractArchivedIso, 'contractArchivedIso')
    : null;
  const rawDept = requireNonEmptyToken(input.rawDeptName, 'rawDeptName');

  if (ELIGIBLE_RD_REGION_SET.has(region)) {
    if (OPPORTUNITY_TRIGGER_SET.has(opp)) {
      return {
        isPeriodExpense: true,
        ruleCode: 'RULE_OPPORTUNITY',
        attributionDept: NOVAPULSE_RD_PERIOD_EXPENSE_POLICY.attributionPoolLabelZh,
      };
    }
    if (CONTRACT_COMPLETED_SET.has(opp) && archivedIso !== null) {
      if (approvedIso < archivedIso && !input.isEarlyEntry) {
        return {
          isPeriodExpense: true,
          ruleCode: 'RULE_CONTRACT',
          attributionDept: NOVAPULSE_RD_PERIOD_EXPENSE_POLICY.attributionPoolLabelZh,
        };
      }
    }
  }

  resolveBusinessUnit(rawDept);
  return {
    isPeriodExpense: false,
    ruleCode: 'NONE',
    attributionDept: rawDept,
  };
}

export function formatTaxonomyEnumLabel(
  group: string,
  code: string,
  locale: Locale,
): string {
  const normalizedGroup = group.trim().toLowerCase();
  try {
    if (
      normalizedGroup === 'department' ||
      normalizedGroup === 'departments' ||
      normalizedGroup === 'attribution_dept'
    ) {
      const resolved = resolveDepartment(code);
      return locale === 'en' ? resolved.spec.labelEn : resolved.spec.labelZh;
    }
    if (
      normalizedGroup === 'cashflow_item' ||
      normalizedGroup === 'cashflow_items' ||
      normalizedGroup === 'category'
    ) {
      const item = resolveCashflowItem(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (
      normalizedGroup === 'project_stage' ||
      normalizedGroup === 'project_status' ||
      normalizedGroup === 'stage'
    ) {
      const state = resolveProjectStage(code);
      return locale === 'en' ? state.labelEn : state.labelZh;
    }
    if (
      normalizedGroup === 'l2_department' ||
      normalizedGroup === 'l2_departments' ||
      normalizedGroup === 'sub_dept'
    ) {
      const l2 = resolveL2Department(code);
      return locale === 'en' ? l2.labelEn : l2.labelZh;
    }
    if (normalizedGroup === 'region' || normalizedGroup === 'regions') {
      const reg = resolveRegion(code);
      return locale === 'en' ? reg.labelEn : reg.labelZh;
    }
    if (normalizedGroup === 'city' || normalizedGroup === 'cities') {
      const city = resolveCity(code);
      return locale === 'en' ? city.labelEn : city.labelZh;
    }
    if (
      normalizedGroup === 'budget_review_status' ||
      normalizedGroup === 'budget_review_statuses'
    ) {
      const item = resolveBudgetReviewStatus(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (
      normalizedGroup === 'opportunity_status' ||
      normalizedGroup === 'opportunity_statuses'
    ) {
      const item = resolveOpportunityStatus(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (
      normalizedGroup === 'contract_status' ||
      normalizedGroup === 'contract_statuses'
    ) {
      const item = resolveContractStatus(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (
      normalizedGroup === 'project_tag' ||
      normalizedGroup === 'project_tags' ||
      normalizedGroup === 'tag' ||
      normalizedGroup === 'tags'
    ) {
      const item = resolveProjectTag(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (
      normalizedGroup === 'collection_status' ||
      normalizedGroup === 'collection_statuses'
    ) {
      const item = resolveCollectionStatus(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (normalizedGroup === 'risk_level' || normalizedGroup === 'risk_levels') {
      const item = resolveRiskLevel(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (
      normalizedGroup === 'expense_category' ||
      normalizedGroup === 'expense_categories'
    ) {
      const item = resolveExpenseCategory(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (
      normalizedGroup === 'approval_status' ||
      normalizedGroup === 'expense_approval_status' ||
      normalizedGroup === 'expense_approval_statuses'
    ) {
      const item = resolveApprovalStatus(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
    if (normalizedGroup === 'dept_region' || normalizedGroup === 'dept_regions') {
      const item = resolveDeptRegion(code);
      return locale === 'en' ? item.labelEn : item.labelZh;
    }
  } catch {
    return code;
  }
  return code;
}
