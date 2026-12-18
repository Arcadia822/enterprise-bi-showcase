import {
  AnalyticsEngineError,
  compileAnalyticsQuery,
  compileSearchDslToDuckDbWhere,
  intersectCompiledDuckDbWhere,
  type CompiledAnalyticsQuery,
} from '@local-bi/analytics-core';
import type { ColumnWhitelist, CompiledDuckDbWhere } from '@local-bi/contracts';

export const NOVAPULSE_ANALYTICS_VIEWS = {
  monthlyCube: 'monthly_cube',
  deptMonthlySummary: 'dept_monthly_summary',
  dailyCashflowSummary: 'daily_cashflow_summary',
  projects: 'projects',
  budgetReviews: 'budget_reviews',
  collections: 'collections',
  expenses: 'expenses',
  accountManagers: 'account_managers',
  currentMonthDaily: 'current_month_daily',
  projectBoard: 'project_board',
  calendarMilestones: 'calendar_milestones',
  latestDayDetail: 'latest_day_detail',
  entityDrilldown: 'entity_drilldown',
} as const;

export type NovaPulseAnalyticsViewName =
  (typeof NOVAPULSE_ANALYTICS_VIEWS)[keyof typeof NOVAPULSE_ANALYTICS_VIEWS];

export type NovaPulseDrilldownViewName =
  | typeof NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail
  | typeof NOVAPULSE_ANALYTICS_VIEWS.entityDrilldown
  | typeof NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily
  | typeof NOVAPULSE_ANALYTICS_VIEWS.collections
  | typeof NOVAPULSE_ANALYTICS_VIEWS.expenses;

export type NovaPulsePivotGroupByColumn = 'attribution_dept' | 'biz_month';

export const NOVAPULSE_ALLOWED_VIEWS: readonly NovaPulseAnalyticsViewName[] = [
  NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
  NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary,
  NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
  NOVAPULSE_ANALYTICS_VIEWS.projects,
  NOVAPULSE_ANALYTICS_VIEWS.budgetReviews,
  NOVAPULSE_ANALYTICS_VIEWS.collections,
  NOVAPULSE_ANALYTICS_VIEWS.expenses,
  NOVAPULSE_ANALYTICS_VIEWS.accountManagers,
  NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily,
  NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
  NOVAPULSE_ANALYTICS_VIEWS.calendarMilestones,
  NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail,
  NOVAPULSE_ANALYTICS_VIEWS.entityDrilldown,
];

const ORG_HIERARCHY_COLUMNS: ColumnWhitelist[string] = {
  org_unit_id: { col: 'org_unit_id', duckdbType: 'VARCHAR' },
  org_unit_name: { col: 'org_unit_name', duckdbType: 'VARCHAR' },
  org_path: { col: 'org_path', duckdbType: 'VARCHAR' },
  org_path_ids: { col: 'org_path_ids', duckdbType: 'VARCHAR' },
  org_node_ids: { col: 'org_node_ids', duckdbType: 'VARCHAR' },
};

const LEDGER_ROW_SCHEMA: ColumnWhitelist[string] = {
  source_id: { col: 'source_id', duckdbType: 'VARCHAR' },
  direction: { col: 'direction', duckdbType: 'VARCHAR' },
  cashflow_item: { col: 'cashflow_item', duckdbType: 'VARCHAR' },
  cashflow_item_code: { col: 'cashflow_item_code', duckdbType: 'VARCHAR' },
  operating_classification: { col: 'operating_classification', duckdbType: 'VARCHAR' },
  outflow_bucket: { col: 'outflow_bucket', duckdbType: 'VARCHAR' },
  biz_date: { col: 'biz_date', duckdbType: 'VARCHAR' },
  biz_month: { col: 'biz_month', duckdbType: 'VARCHAR' },
  raw_dept: { col: 'raw_dept', duckdbType: 'VARCHAR' },
  attribution_dept: { col: 'attribution_dept', duckdbType: 'VARCHAR' },
  l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
  l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
  raw_l1_dept_id: { col: 'raw_l1_dept_id', duckdbType: 'VARCHAR' },
  raw_l1_dept_name: { col: 'raw_l1_dept_name', duckdbType: 'VARCHAR' },
  l2_dept_id: { col: 'l2_dept_id', duckdbType: 'VARCHAR' },
  l2_dept_name: { col: 'l2_dept_name', duckdbType: 'VARCHAR' },
  owner_l2_dept_id: { col: 'owner_l2_dept_id', duckdbType: 'VARCHAR' },
  owner_l2_dept_name: { col: 'owner_l2_dept_name', duckdbType: 'VARCHAR' },
  l3_dept_id: { col: 'l3_dept_id', duckdbType: 'VARCHAR' },
  l3_dept_name: { col: 'l3_dept_name', duckdbType: 'VARCHAR' },
  ...ORG_HIERARCHY_COLUMNS,
  region: { col: 'region', duckdbType: 'VARCHAR' },
  region_key: { col: 'region_key', duckdbType: 'VARCHAR' },
  city: { col: 'city', duckdbType: 'VARCHAR' },
  user_id: { col: 'user_id', duckdbType: 'VARCHAR' },
  is_period_expense: { col: 'is_period_expense', duckdbType: 'BOOLEAN' },
  period_rule: { col: 'period_rule', duckdbType: 'VARCHAR' },
  amount: { col: 'amount', duckdbType: 'DOUBLE' },
  signed_amount: { col: 'signed_amount', duckdbType: 'DOUBLE' },
  contract_no: { col: 'contract_no', duckdbType: 'VARCHAR' },
  is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
  _search_doc: { col: '_search_doc', duckdbType: 'VARCHAR' },
};

export const NOVAPULSE_VIEW_SCHEMAS: ColumnWhitelist = {
  [NOVAPULSE_ANALYTICS_VIEWS.monthlyCube]: {
    biz_month: { col: 'biz_month', duckdbType: 'VARCHAR' },
    attribution_dept: { col: 'attribution_dept', duckdbType: 'VARCHAR' },
    attribution_dept_key: { col: 'attribution_dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    coll_actual: { col: 'coll_actual', duckdbType: 'DOUBLE' },
    exp_labor: { col: 'exp_labor', duckdbType: 'DOUBLE' },
    exp_reimb: { col: 'exp_reimb', duckdbType: 'DOUBLE' },
    exp_proc: { col: 'exp_proc', duckdbType: 'DOUBLE' },
    exp_outsource: { col: 'exp_outsource', duckdbType: 'DOUBLE' },
    exp_tax_amort: { col: 'exp_tax_amort', duckdbType: 'DOUBLE' },
    total_outflow: { col: 'total_outflow', duckdbType: 'DOUBLE' },
    net_cashflow: { col: 'net_cashflow', duckdbType: 'DOUBLE' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary]: {
    source_id: { col: 'source_id', duckdbType: 'VARCHAR' },
    biz_month: { col: 'biz_month', duckdbType: 'VARCHAR' },
    attribution_dept: { col: 'attribution_dept', duckdbType: 'VARCHAR' },
    attribution_dept_key: { col: 'attribution_dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    coll_actual: { col: 'coll_actual', duckdbType: 'DOUBLE' },
    coll_planned_year: { col: 'coll_planned_year', duckdbType: 'DOUBLE' },
    exp_labor: { col: 'exp_labor', duckdbType: 'DOUBLE' },
    exp_reimb: { col: 'exp_reimb', duckdbType: 'DOUBLE' },
    exp_proc: { col: 'exp_proc', duckdbType: 'DOUBLE' },
    exp_outsource: { col: 'exp_outsource', duckdbType: 'DOUBLE' },
    exp_tax_amort: { col: 'exp_tax_amort', duckdbType: 'DOUBLE' },
    total_outflow: { col: 'total_outflow', duckdbType: 'DOUBLE' },
    net_cashflow: { col: 'net_cashflow', duckdbType: 'DOUBLE' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary]: {
    biz_date: { col: 'biz_date', duckdbType: 'VARCHAR' },
    biz_month: { col: 'biz_month', duckdbType: 'VARCHAR' },
    dept_key: { col: 'dept_key', duckdbType: 'VARCHAR' },
    attribution_dept: { col: 'attribution_dept', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    l2_dept_id: { col: 'l2_dept_id', duckdbType: 'VARCHAR' },
    l2_dept_name: { col: 'l2_dept_name', duckdbType: 'VARCHAR' },
    l3_dept_id: { col: 'l3_dept_id', duckdbType: 'VARCHAR' },
    l3_dept_name: { col: 'l3_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    direction: { col: 'direction', duckdbType: 'VARCHAR' },
    category_key: { col: 'category_key', duckdbType: 'VARCHAR' },
    is_period_expense: { col: 'is_period_expense', duckdbType: 'BOOLEAN' },
    amount_cny: { col: 'amount_cny', duckdbType: 'DOUBLE' },
    record_count: { col: 'record_count', duckdbType: 'DOUBLE' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.projects]: {
    source_id: { col: 'source_id', duckdbType: 'VARCHAR' },
    project_id: { col: 'project_id', duckdbType: 'VARCHAR' },
    contract_no: { col: 'contract_no', duckdbType: 'VARCHAR' },
    project_name: { col: 'project_name', duckdbType: 'VARCHAR' },
    client_name: { col: 'client_name', duckdbType: 'VARCHAR' },
    dept_name: { col: 'dept_name', duckdbType: 'VARCHAR' },
    dept_key: { col: 'dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    l2_dept_id: { col: 'l2_dept_id', duckdbType: 'VARCHAR' },
    l2_dept_name: { col: 'l2_dept_name', duckdbType: 'VARCHAR' },
    l3_dept_id: { col: 'l3_dept_id', duckdbType: 'VARCHAR' },
    l3_dept_name: { col: 'l3_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    region: { col: 'region', duckdbType: 'VARCHAR' },
    region_key: { col: 'region_key', duckdbType: 'VARCHAR' },
    city: { col: 'city', duckdbType: 'VARCHAR' },
    pm_user_id: { col: 'pm_user_id', duckdbType: 'VARCHAR' },
    pm_user_name: { col: 'pm_user_name', duckdbType: 'VARCHAR' },
    account_manager_id: { col: 'account_manager_id', duckdbType: 'VARCHAR' },
    account_manager_name: { col: 'account_manager_name', duckdbType: 'VARCHAR' },
    stage: { col: 'stage', duckdbType: 'VARCHAR' },
    stage_code: { col: 'stage_code', duckdbType: 'VARCHAR' },
    stage_key: { col: 'stage_key', duckdbType: 'VARCHAR' },
    bucket_key: { col: 'bucket_key', duckdbType: 'VARCHAR' },
    stage_group: { col: 'stage_group', duckdbType: 'VARCHAR' },
    stage_label_zh: { col: 'stage_label_zh', duckdbType: 'VARCHAR' },
    stage_label_en: { col: 'stage_label_en', duckdbType: 'VARCHAR' },
    is_active: { col: 'is_active', duckdbType: 'BOOLEAN' },
    is_completed: { col: 'is_completed', duckdbType: 'BOOLEAN' },
    is_at_risk: { col: 'is_at_risk', duckdbType: 'BOOLEAN' },
    opportunity_status: { col: 'opportunity_status', duckdbType: 'VARCHAR' },
    contract_status: { col: 'contract_status', duckdbType: 'VARCHAR' },
    is_early_entry: { col: 'is_early_entry', duckdbType: 'BOOLEAN' },
    tags: { col: 'tags', duckdbType: 'VARCHAR' },
    contract_amount: { col: 'contract_amount', duckdbType: 'DOUBLE' },
    approved_budget: { col: 'approved_budget', duckdbType: 'DOUBLE' },
    budget_review_status: { col: 'budget_review_status', duckdbType: 'VARCHAR' },
    entry_date: { col: 'entry_date', duckdbType: 'VARCHAR' },
    contract_archived_date: { col: 'contract_archived_date', duckdbType: 'VARCHAR' },
    latest_milestone_date: { col: 'latest_milestone_date', duckdbType: 'VARCHAR' },
    current_milestone: { col: 'current_milestone', duckdbType: 'VARCHAR' },
    acceptance_date: { col: 'acceptance_date', duckdbType: 'VARCHAR' },
    parent_project_id: { col: 'parent_project_id', duckdbType: 'VARCHAR' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
    _search_doc: { col: '_search_doc', duckdbType: 'VARCHAR' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.budgetReviews]: {
    source_id: { col: 'source_id', duckdbType: 'VARCHAR' },
    project_id: { col: 'project_id', duckdbType: 'VARCHAR' },
    contract_no: { col: 'contract_no', duckdbType: 'VARCHAR' },
    project_name: { col: 'project_name', duckdbType: 'VARCHAR' },
    dept_name: { col: 'dept_name', duckdbType: 'VARCHAR' },
    dept_key: { col: 'dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    region: { col: 'region', duckdbType: 'VARCHAR' },
    region_key: { col: 'region_key', duckdbType: 'VARCHAR' },
    city: { col: 'city', duckdbType: 'VARCHAR' },
    budget_review_status: { col: 'budget_review_status', duckdbType: 'VARCHAR' },
    approved_budget: { col: 'approved_budget', duckdbType: 'DOUBLE' },
    reviewed_date: { col: 'reviewed_date', duckdbType: 'VARCHAR' },
    reviewer_id: { col: 'reviewer_id', duckdbType: 'VARCHAR' },
    reviewer_name: { col: 'reviewer_name', duckdbType: 'VARCHAR' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
    _search_doc: { col: '_search_doc', duckdbType: 'VARCHAR' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.collections]: {
    source_id: { col: 'source_id', duckdbType: 'VARCHAR' },
    voucher_no: { col: 'voucher_no', duckdbType: 'VARCHAR' },
    contract_no: { col: 'contract_no', duckdbType: 'VARCHAR' },
    project_name: { col: 'project_name', duckdbType: 'VARCHAR' },
    client_name: { col: 'client_name', duckdbType: 'VARCHAR' },
    dept_name: { col: 'dept_name', duckdbType: 'VARCHAR' },
    attribution_dept: { col: 'attribution_dept', duckdbType: 'VARCHAR' },
    dept_key: { col: 'dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    l2_dept_id: { col: 'l2_dept_id', duckdbType: 'VARCHAR' },
    l2_dept_name: { col: 'l2_dept_name', duckdbType: 'VARCHAR' },
    owner_l2_dept_id: { col: 'owner_l2_dept_id', duckdbType: 'VARCHAR' },
    owner_l2_dept_name: { col: 'owner_l2_dept_name', duckdbType: 'VARCHAR' },
    l3_dept_id: { col: 'l3_dept_id', duckdbType: 'VARCHAR' },
    l3_dept_name: { col: 'l3_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    region: { col: 'region', duckdbType: 'VARCHAR' },
    region_key: { col: 'region_key', duckdbType: 'VARCHAR' },
    city: { col: 'city', duckdbType: 'VARCHAR' },
    collection_status: { col: 'collection_status', duckdbType: 'VARCHAR' },
    status_kind: { col: 'status_kind', duckdbType: 'VARCHAR' },
    cashflow_item: { col: 'cashflow_item', duckdbType: 'VARCHAR' },
    cashflow_item_code: { col: 'cashflow_item_code', duckdbType: 'VARCHAR' },
    direction: { col: 'direction', duckdbType: 'VARCHAR' },
    included_in_net_cashflow: { col: 'included_in_net_cashflow', duckdbType: 'BOOLEAN' },
    is_period_expense: { col: 'is_period_expense', duckdbType: 'BOOLEAN' },
    amount: { col: 'amount', duckdbType: 'DOUBLE' },
    biz_date: { col: 'biz_date', duckdbType: 'VARCHAR' },
    biz_month: { col: 'biz_month', duckdbType: 'VARCHAR' },
    expected_collection_date: { col: 'expected_collection_date', duckdbType: 'VARCHAR' },
    risk_level: { col: 'risk_level', duckdbType: 'VARCHAR' },
    user_id: { col: 'user_id', duckdbType: 'VARCHAR' },
    account_manager_id: { col: 'account_manager_id', duckdbType: 'VARCHAR' },
    account_manager_name: { col: 'account_manager_name', duckdbType: 'VARCHAR' },
    note: { col: 'note', duckdbType: 'VARCHAR' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
    _search_doc: { col: '_search_doc', duckdbType: 'VARCHAR' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.expenses]: {
    source_id: { col: 'source_id', duckdbType: 'VARCHAR' },
    voucher_no: { col: 'voucher_no', duckdbType: 'VARCHAR' },
    expense_category: { col: 'expense_category', duckdbType: 'VARCHAR' },
    cashflow_item: { col: 'cashflow_item', duckdbType: 'VARCHAR' },
    cashflow_item_code: { col: 'cashflow_item_code', duckdbType: 'VARCHAR' },
    outflow_bucket: { col: 'outflow_bucket', duckdbType: 'VARCHAR' },
    operating_classification: { col: 'operating_classification', duckdbType: 'VARCHAR' },
    included_in_net_cashflow: { col: 'included_in_net_cashflow', duckdbType: 'BOOLEAN' },
    raw_dept: { col: 'raw_dept', duckdbType: 'VARCHAR' },
    raw_dept_key: { col: 'raw_dept_key', duckdbType: 'VARCHAR' },
    attribution_dept: { col: 'attribution_dept', duckdbType: 'VARCHAR' },
    attribution_dept_key: { col: 'attribution_dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    raw_l1_dept_id: { col: 'raw_l1_dept_id', duckdbType: 'VARCHAR' },
    raw_l1_dept_name: { col: 'raw_l1_dept_name', duckdbType: 'VARCHAR' },
    l2_dept_id: { col: 'l2_dept_id', duckdbType: 'VARCHAR' },
    l2_dept_name: { col: 'l2_dept_name', duckdbType: 'VARCHAR' },
    owner_l2_dept_id: { col: 'owner_l2_dept_id', duckdbType: 'VARCHAR' },
    owner_l2_dept_name: { col: 'owner_l2_dept_name', duckdbType: 'VARCHAR' },
    l3_dept_id: { col: 'l3_dept_id', duckdbType: 'VARCHAR' },
    l3_dept_name: { col: 'l3_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    region: { col: 'region', duckdbType: 'VARCHAR' },
    region_key: { col: 'region_key', duckdbType: 'VARCHAR' },
    city: { col: 'city', duckdbType: 'VARCHAR' },
    dept_region: { col: 'dept_region', duckdbType: 'VARCHAR' },
    user_id: { col: 'user_id', duckdbType: 'VARCHAR' },
    operator_user_id: { col: 'operator_user_id', duckdbType: 'VARCHAR' },
    operator_user_name: { col: 'operator_user_name', duckdbType: 'VARCHAR' },
    contract_no: { col: 'contract_no', duckdbType: 'VARCHAR' },
    opportunity_status: { col: 'opportunity_status', duckdbType: 'VARCHAR' },
    is_early_entry: { col: 'is_early_entry', duckdbType: 'BOOLEAN' },
    approval_status: { col: 'approval_status', duckdbType: 'VARCHAR' },
    approval_kind: { col: 'approval_kind', duckdbType: 'VARCHAR' },
    contract_archived_date: { col: 'contract_archived_date', duckdbType: 'VARCHAR' },
    biz_date: { col: 'biz_date', duckdbType: 'VARCHAR' },
    biz_month: { col: 'biz_month', duckdbType: 'VARCHAR' },
    is_period_expense: { col: 'is_period_expense', duckdbType: 'BOOLEAN' },
    period_rule: { col: 'period_rule', duckdbType: 'VARCHAR' },
    amount: { col: 'amount', duckdbType: 'DOUBLE' },
    signed_amount: { col: 'signed_amount', duckdbType: 'DOUBLE' },
    remark: { col: 'remark', duckdbType: 'VARCHAR' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
    _search_doc: { col: '_search_doc', duckdbType: 'VARCHAR' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.accountManagers]: {
    source_id: { col: 'source_id', duckdbType: 'VARCHAR' },
    biz_month: { col: 'biz_month', duckdbType: 'VARCHAR' },
    account_manager_id: { col: 'account_manager_id', duckdbType: 'VARCHAR' },
    account_manager_name: { col: 'account_manager_name', duckdbType: 'VARCHAR' },
    dept_name: { col: 'dept_name', duckdbType: 'VARCHAR' },
    dept_key: { col: 'dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    l2_dept_id: { col: 'l2_dept_id', duckdbType: 'VARCHAR' },
    l2_dept_name: { col: 'l2_dept_name', duckdbType: 'VARCHAR' },
    owner_l2_dept_id: { col: 'owner_l2_dept_id', duckdbType: 'VARCHAR' },
    owner_l2_dept_name: { col: 'owner_l2_dept_name', duckdbType: 'VARCHAR' },
    l3_dept_id: { col: 'l3_dept_id', duckdbType: 'VARCHAR' },
    l3_dept_name: { col: 'l3_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    project_count: { col: 'project_count', duckdbType: 'DOUBLE' },
    signed_contract_amount: { col: 'signed_contract_amount', duckdbType: 'DOUBLE' },
    actual_collection_amount: { col: 'actual_collection_amount', duckdbType: 'DOUBLE' },
    outflow_amount: { col: 'outflow_amount', duckdbType: 'DOUBLE' },
    net_contribution_amount: { col: 'net_contribution_amount', duckdbType: 'DOUBLE' },
    high_risk_projects: { col: 'high_risk_projects', duckdbType: 'DOUBLE' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
    _search_doc: { col: '_search_doc', duckdbType: 'VARCHAR' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily]: LEDGER_ROW_SCHEMA,
  [NOVAPULSE_ANALYTICS_VIEWS.projectBoard]: {
    project_id: { col: 'project_id', duckdbType: 'VARCHAR' },
    contract_no: { col: 'contract_no', duckdbType: 'VARCHAR' },
    project_name: { col: 'project_name', duckdbType: 'VARCHAR' },
    dept_name: { col: 'dept_name', duckdbType: 'VARCHAR' },
    dept_key: { col: 'dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    region: { col: 'region', duckdbType: 'VARCHAR' },
    region_key: { col: 'region_key', duckdbType: 'VARCHAR' },
    city: { col: 'city', duckdbType: 'VARCHAR' },
    stage: { col: 'stage', duckdbType: 'VARCHAR' },
    stage_code: { col: 'stage_code', duckdbType: 'VARCHAR' },
    stage_key: { col: 'stage_key', duckdbType: 'VARCHAR' },
    stage_group: { col: 'stage_group', duckdbType: 'VARCHAR' },
    stage_label_zh: { col: 'stage_label_zh', duckdbType: 'VARCHAR' },
    stage_label_en: { col: 'stage_label_en', duckdbType: 'VARCHAR' },
    is_active: { col: 'is_active', duckdbType: 'BOOLEAN' },
    is_completed: { col: 'is_completed', duckdbType: 'BOOLEAN' },
    is_at_risk: { col: 'is_at_risk', duckdbType: 'BOOLEAN' },
    contract_amount: { col: 'contract_amount', duckdbType: 'DOUBLE' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.calendarMilestones]: {
    event_date: { col: 'event_date', duckdbType: 'VARCHAR' },
    project_id: { col: 'project_id', duckdbType: 'VARCHAR' },
    dept_name: { col: 'dept_name', duckdbType: 'VARCHAR' },
    dept_key: { col: 'dept_key', duckdbType: 'VARCHAR' },
    l1_dept_id: { col: 'l1_dept_id', duckdbType: 'VARCHAR' },
    l1_dept_name: { col: 'l1_dept_name', duckdbType: 'VARCHAR' },
    ...ORG_HIERARCHY_COLUMNS,
    milestone: { col: 'milestone', duckdbType: 'VARCHAR' },
    from_status: { col: 'from_status', duckdbType: 'VARCHAR' },
    to_status: { col: 'to_status', duckdbType: 'VARCHAR' },
    from_status_en: { col: 'from_status_en', duckdbType: 'VARCHAR' },
    to_status_en: { col: 'to_status_en', duckdbType: 'VARCHAR' },
    is_demo_data: { col: 'is_demo_data', duckdbType: 'BOOLEAN' },
  },
  [NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail]: LEDGER_ROW_SCHEMA,
  [NOVAPULSE_ANALYTICS_VIEWS.entityDrilldown]: LEDGER_ROW_SCHEMA,
};

export const NOVAPULSE_SEARCH_ALIASES: Record<string, string> = {
  部门: 'attribution_dept',
  dept: 'attribution_dept',
  合同: 'contract_no',
  contract: 'contract_no',
  科目: 'cashflow_item',
  item: 'cashflow_item',
  category: 'cashflow_item',
  方向: 'direction',
  direction: 'direction',
  日期: 'biz_date',
  date: 'biz_date',
  月份: 'biz_month',
  month: 'biz_month',
  金额: 'amount',
  amount: 'amount',
  单据: 'source_id',
  id: 'source_id',
  期间费用: 'is_period_expense',
  period: 'is_period_expense',
};

const DRILLDOWN_PROJECTION_COLUMNS = [
  'source_id',
  'direction',
  'cashflow_item',
  'outflow_bucket',
  'biz_date',
  'biz_month',
  'raw_dept',
  'attribution_dept',
  'is_period_expense',
  'period_rule',
  'amount',
  'signed_amount',
  'contract_no',
  'is_demo_data',
] as const;

const DRILLDOWN_OPTIONAL_PROJECTION_COLUMNS = [
  'l1_dept_id',
  'l2_dept_id',
  'l2_dept_name',
  'owner_l2_dept_id',
  'owner_l2_dept_name',
  'l3_dept_id',
  'l3_dept_name',
  'org_unit_id',
  'org_unit_name',
  'org_path',
  'org_path_ids',
  'org_node_ids',
  'region',
  'region_key',
  'user_id',
  'account_manager_id',
  'account_manager_name',
  'operator_user_id',
  'operator_user_name',
] as const;

const DRILLDOWN_VIEWS = new Set<string>([
  NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail,
  NOVAPULSE_ANALYTICS_VIEWS.entityDrilldown,
  NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily,
  NOVAPULSE_ANALYTICS_VIEWS.collections,
  NOVAPULSE_ANALYTICS_VIEWS.expenses,
]);

const VALID_DIRECTIONS = new Set<string>(['INFLOW', 'OUTFLOW']);
const VALID_PIVOT_GROUP_COLS = new Set<string>(['attribution_dept', 'biz_month']);
const UNSAFE_FILTER_CHARS = /[\u0000-\u001f\u007f;'\"\\]|--|\/\*|\*\//;

function assertSafeDeptFilter(dept: unknown): string {
  if (typeof dept !== 'string') {
    throw new AnalyticsEngineError('INVALID_QUERY', 'Department filter must be a string');
  }
  const trimmed = dept.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || UNSAFE_FILTER_CHARS.test(trimmed)) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      `Invalid or unsafe department filter "${String(dept)}"`,
    );
  }
  return trimmed;
}

function assertSafeContractFilter(contractNo: unknown): string {
  if (typeof contractNo !== 'string') {
    throw new AnalyticsEngineError('INVALID_QUERY', 'Contract filter must be a string');
  }
  const trimmed = contractNo.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || UNSAFE_FILTER_CHARS.test(trimmed)) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      `Invalid or unsafe contract filter "${String(contractNo)}"`,
    );
  }
  return trimmed;
}

function assertValidDirection(direction: unknown): 'INFLOW' | 'OUTFLOW' {
  if (typeof direction !== 'string' || !VALID_DIRECTIONS.has(direction)) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      `Invalid direction filter "${String(direction)}": expected INFLOW or OUTFLOW`,
    );
  }
  return direction as 'INFLOW' | 'OUTFLOW';
}

function assertValidDrilldownView(viewName: unknown): NovaPulseDrilldownViewName {
  if (typeof viewName !== 'string' || !DRILLDOWN_VIEWS.has(viewName)) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      `Unsupported drilldown view "${String(viewName)}"`,
    );
  }
  return viewName as NovaPulseDrilldownViewName;
}

function assertValidPivotGroupBy(groupBy: unknown): NovaPulsePivotGroupByColumn[] {
  if (!Array.isArray(groupBy) || groupBy.length === 0) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      'Pivot query requires at least one groupBy column',
    );
  }
  const deduped: NovaPulsePivotGroupByColumn[] = [];
  for (const col of groupBy) {
    if (typeof col !== 'string' || !VALID_PIVOT_GROUP_COLS.has(col)) {
      throw new AnalyticsEngineError(
        'INVALID_QUERY',
        `Unsupported pivot groupBy column "${String(col)}"`,
      );
    }
    if (!deduped.includes(col as NovaPulsePivotGroupByColumn)) {
      deduped.push(col as NovaPulsePivotGroupByColumn);
    }
  }
  return deduped;
}

function combineWhereClauses(
  clauses: readonly (CompiledDuckDbWhere | undefined)[],
): CompiledDuckDbWhere | undefined {
  let combined: CompiledDuckDbWhere | undefined;
  for (const clause of clauses) {
    if (!clause) continue;
    combined = combined ? intersectCompiledDuckDbWhere(combined, clause) : clause;
  }
  return combined;
}

export function buildNovaPulseTableScanQuery(
  viewName: NovaPulseAnalyticsViewName,
  cerbosWhere?: CompiledDuckDbWhere,
  options?: {
    readonly availableColumns?: readonly string[];
    readonly limit?: number;
  },
): CompiledAnalyticsQuery {
  const schema = NOVAPULSE_VIEW_SCHEMAS[viewName];
  if (!schema) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Unknown view "${String(viewName)}"`);
  }
  const allCols = Object.keys(schema);
  const availSet = options?.availableColumns ? new Set(options.availableColumns) : null;
  const select = availSet ? allCols.filter((c) => availSet.has(c)) : allCols;
  const safeSelect = select.length > 0 ? select : allCols;

  return compileAnalyticsQuery(
    {
      viewName,
      targetKind: viewName,
      select: safeSelect,
      where: cerbosWhere,
      limit: options?.limit ?? 50000,
    },
    NOVAPULSE_VIEW_SCHEMAS,
    NOVAPULSE_ALLOWED_VIEWS,
  );
}

export function buildNovaPulseOverviewSummaryQuery(options?: {
  readonly dept?: string;
  readonly cerbosWhere?: CompiledDuckDbWhere;
}): CompiledAnalyticsQuery {
  const deptWhere: CompiledDuckDbWhere | undefined =
    options?.dept !== undefined && options.dept !== 'all'
      ? {
          allowed: true,
          sql: 'attribution_dept = $1',
          params: [assertSafeDeptFilter(options.dept)],
        }
      : undefined;

  return compileAnalyticsQuery(
    {
      viewName: NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      targetKind: NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      aggregations: [
        { fn: 'SUM', column: 'coll_actual', alias: 'total_inflow' },
        { fn: 'SUM', column: 'total_outflow', alias: 'total_outflow' },
        { fn: 'SUM', column: 'net_cashflow', alias: 'net_cashflow' },
        { fn: 'COUNT', column: '*', alias: 'row_count' },
      ],
      where: combineWhereClauses([options?.cerbosWhere, deptWhere]),
    },
    NOVAPULSE_VIEW_SCHEMAS,
    NOVAPULSE_ALLOWED_VIEWS,
  );
}

export function buildNovaPulseDeptBreakdownQuery(options?: {
  readonly cerbosWhere?: CompiledDuckDbWhere;
}): CompiledAnalyticsQuery {
  return compileAnalyticsQuery(
    {
      viewName: NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      targetKind: NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      select: ['attribution_dept'],
      aggregations: [
        { fn: 'SUM', column: 'coll_actual', alias: 'total_inflow' },
        { fn: 'SUM', column: 'total_outflow', alias: 'total_outflow' },
        { fn: 'SUM', column: 'net_cashflow', alias: 'net_cashflow' },
        { fn: 'COUNT', column: '*', alias: 'month_count' },
      ],
      where: options?.cerbosWhere,
      groupBy: ['attribution_dept'],
      orderBy: [{ column: 'total_outflow', direction: 'DESC' }],
    },
    NOVAPULSE_VIEW_SCHEMAS,
    NOVAPULSE_ALLOWED_VIEWS,
  );
}

export function buildNovaPulseProjectBoardSummaryQuery(options?: {
  readonly cerbosWhere?: CompiledDuckDbWhere;
}): CompiledAnalyticsQuery {
  return compileAnalyticsQuery(
    {
      viewName: NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
      targetKind: NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
      select: ['dept_name', 'stage'],
      aggregations: [
        { fn: 'COUNT', column: '*', alias: 'project_count' },
        { fn: 'SUM', column: 'contract_amount', alias: 'total_contract_amount' },
      ],
      where: options?.cerbosWhere,
      groupBy: ['dept_name', 'stage'],
      orderBy: [{ column: 'total_contract_amount', direction: 'DESC' }],
    },
    NOVAPULSE_VIEW_SCHEMAS,
    NOVAPULSE_ALLOWED_VIEWS,
  );
}

export interface BuildNovaPulseDrilldownQueryOptions {
  readonly searchRaw: string;
  readonly direction?: 'INFLOW' | 'OUTFLOW';
  readonly dept?: string;
  readonly contractNo?: string;
  readonly includePeriodExpense?: boolean;
  readonly cerbosWhere?: CompiledDuckDbWhere;
  readonly limit?: number;
  readonly viewName?: NovaPulseDrilldownViewName;
  readonly availableColumns?: readonly string[];
  readonly serverColumnPruned?: boolean;
}

const PRUNABLE_WHERE_COLUMN_NAMES = new Set<string>([
  ...Object.values(NOVAPULSE_VIEW_SCHEMAS).flatMap((schema) => Object.keys(schema)),
  'is_demo_data',
  'direction',
  'cashflow_item',
  'is_period_expense',
  'l1_dept_id',
  'l2_dept_id',
  'l2_dept_name',
  'owner_l2_dept_id',
  'owner_l2_dept_name',
  'org_unit_id',
  'org_path',
  'region',
  'region_key',
  'user_id',
  'contract_no',
  'dept_name',
  'attribution_dept',
  'account_manager_id',
  'pm_user_id',
  'reviewer_id',
  'operator_user_id',
  'contract_status',
  'stage',
]);

/**
 * When a slice was server-side column-pruned via `fieldPermissions`, the server has already
 * enforced Cerbos / V3 row-level security before stripping non-whitelisted columns.
 * Replace `where` with `1 = 1` whenever `where.sql` references a known column identifier
 * that is absent from `viewColumns`, avoiding browser DuckDB-WASM Binder Errors.
 */
export function stripWhereIfColumnsPruned(
  where: CompiledDuckDbWhere | undefined,
  viewColumns: readonly string[],
  options?: { readonly serverColumnPruned?: boolean },
): CompiledDuckDbWhere | undefined {
  if (!where || !where.allowed || viewColumns.length === 0) {
    return where;
  }
  const trimmed = where.sql.trim();
  if (!trimmed || trimmed === '1 = 1' || trimmed === '1 = 0') {
    return where;
  }
  const availLower = new Set(viewColumns.map((c) => c.toLowerCase()));
  const inferredPruned = options?.serverColumnPruned === true || !availLower.has('is_demo_data');
  if (!inferredPruned) {
    return where;
  }
  const unquotedSql = trimmed.replace(/'(?:''|[^'])*'/g, ' ');
  const identRe = /\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
  let match: RegExpExecArray | null;
  while ((match = identRe.exec(unquotedSql)) !== null) {
    const ident = match[1]!.toLowerCase();
    if (PRUNABLE_WHERE_COLUMN_NAMES.has(ident) && !availLower.has(ident)) {
      return { allowed: true, sql: '1 = 1', params: [] };
    }
  }
  return where;
}

export function buildNovaPulseDrilldownQuery(
  options: BuildNovaPulseDrilldownQueryOptions,
): CompiledAnalyticsQuery {
  const viewName = assertValidDrilldownView(
    options.viewName ?? NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail,
  );

  const searchWhere = compileSearchDslToDuckDbWhere(options.searchRaw ?? '', {
    targetKind: viewName,
    columnWhitelists: NOVAPULSE_VIEW_SCHEMAS,
    fieldAliases: NOVAPULSE_SEARCH_ALIASES,
    searchDocColumn: '_search_doc',
  });

  const schemaCols = NOVAPULSE_VIEW_SCHEMAS[viewName] ?? {};
  const availSet = options.availableColumns ? new Set(options.availableColumns) : null;
  const hasDirectionCol = 'direction' in schemaCols && (!availSet || availSet.has('direction'));

  let directionWhere: CompiledDuckDbWhere | undefined;
  if (options.direction !== undefined) {
    const validDir = assertValidDirection(options.direction);
    if (hasDirectionCol) {
      directionWhere = {
        allowed: true,
        sql: 'direction = $1',
        params: [validDir],
      };
    } else if (viewName === NOVAPULSE_ANALYTICS_VIEWS.expenses) {
      if (validDir === 'INFLOW') {
        directionWhere = {
          allowed: false,
          sql: '1 = 0',
          params: [],
        };
      }
    } else if (viewName === NOVAPULSE_ANALYTICS_VIEWS.collections) {
      if (validDir === 'OUTFLOW') {
        directionWhere = {
          allowed: false,
          sql: '1 = 0',
          params: [],
        };
      }
    } else if (!availSet || 'direction' in schemaCols === false) {
      directionWhere = {
        allowed: false,
        sql: '1 = 0',
        params: [],
      };
    }
  }

  const deptWhere: CompiledDuckDbWhere | undefined =
    options.dept !== undefined &&
    options.dept !== 'all' &&
    (!availSet || availSet.has('attribution_dept'))
      ? {
          allowed: true,
          sql: 'attribution_dept = $1',
          params: [assertSafeDeptFilter(options.dept)],
        }
      : undefined;

  const contractWhere: CompiledDuckDbWhere | undefined =
    options.contractNo !== undefined &&
    options.contractNo !== '' &&
    (!availSet || availSet.has('contract_no'))
      ? {
          allowed: true,
          sql: 'contract_no = $1',
          params: [assertSafeContractFilter(options.contractNo)],
        }
      : undefined;

  const periodWhere: CompiledDuckDbWhere | undefined =
    options.includePeriodExpense === false && (!availSet || availSet.has('is_period_expense'))
      ? {
          allowed: true,
          sql: 'is_period_expense = $1',
          params: [false],
        }
      : undefined;

  const baseProjection = DRILLDOWN_PROJECTION_COLUMNS.filter(
    (col) => col in schemaCols && (!availSet || availSet.has(col)),
  );
  const optionalProjection = availSet
    ? DRILLDOWN_OPTIONAL_PROJECTION_COLUMNS.filter(
        (col) => col in schemaCols && availSet.has(col),
      )
    : [];
  const fallbackProjection = availSet
    ? options.availableColumns!.filter((col) => col in schemaCols)
    : [];
  const projection =
    baseProjection.length + optionalProjection.length > 0
      ? [...baseProjection, ...optionalProjection]
      : fallbackProjection;

  const effectiveCerbosWhere = options.availableColumns
    ? stripWhereIfColumnsPruned(options.cerbosWhere, options.availableColumns, {
        serverColumnPruned: options.serverColumnPruned,
      })
    : options.cerbosWhere;
  const effectiveSearchWhere = options.availableColumns
    ? stripWhereIfColumnsPruned(searchWhere, options.availableColumns, {
        serverColumnPruned: options.serverColumnPruned,
      })
    : searchWhere;

  const orderBy: Array<{ readonly column: string; readonly direction: 'ASC' | 'DESC' }> = [];
  if (!availSet || availSet.has('biz_date')) {
    orderBy.push({ column: 'biz_date', direction: 'DESC' });
  }
  if (!availSet || availSet.has('amount')) {
    orderBy.push({ column: 'amount', direction: 'DESC' });
  }

  return compileAnalyticsQuery(
    {
      viewName,
      targetKind: viewName,
      select: projection.length > 0 ? projection : [...DRILLDOWN_PROJECTION_COLUMNS],
      where: combineWhereClauses([
        effectiveCerbosWhere,
        effectiveSearchWhere,
        directionWhere,
        deptWhere,
        contractWhere,
        periodWhere,
      ]),
      ...(orderBy.length > 0 ? { orderBy } : {}),
      limit: options.limit ?? 200,
    },
    NOVAPULSE_VIEW_SCHEMAS,
    NOVAPULSE_ALLOWED_VIEWS,
  );
}

export interface BuildNovaPulsePivotQueryOptions {
  readonly groupBy: readonly NovaPulsePivotGroupByColumn[];
  readonly dept?: string;
  readonly cerbosWhere?: CompiledDuckDbWhere;
}

export function buildNovaPulsePivotQuery(
  options: BuildNovaPulsePivotQueryOptions,
): CompiledAnalyticsQuery {
  const groupByCols = assertValidPivotGroupBy(options.groupBy);

  const deptWhere: CompiledDuckDbWhere | undefined =
    options.dept !== undefined && options.dept !== 'all'
      ? {
          allowed: true,
          sql: 'attribution_dept = $1',
          params: [assertSafeDeptFilter(options.dept)],
        }
      : undefined;

  return compileAnalyticsQuery(
    {
      viewName: NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      targetKind: NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      select: [...groupByCols],
      aggregations: [
        { fn: 'SUM', column: 'coll_actual', alias: 'total_inflow' },
        { fn: 'SUM', column: 'exp_labor', alias: 'exp_labor' },
        { fn: 'SUM', column: 'exp_reimb', alias: 'exp_reimb' },
        { fn: 'SUM', column: 'exp_proc', alias: 'exp_proc' },
        { fn: 'SUM', column: 'exp_outsource', alias: 'exp_outsource' },
        { fn: 'SUM', column: 'exp_tax_amort', alias: 'exp_tax_amort' },
        { fn: 'SUM', column: 'total_outflow', alias: 'total_outflow' },
        { fn: 'SUM', column: 'net_cashflow', alias: 'net_cashflow' },
        { fn: 'COUNT', column: '*', alias: 'row_count' },
      ],
      where: combineWhereClauses([options.cerbosWhere, deptWhere]),
      groupBy: groupByCols,
      orderBy: groupByCols.map((col) => ({
        column: col,
        direction: col === 'biz_month' ? 'DESC' : 'ASC',
      })),
    },
    NOVAPULSE_VIEW_SCHEMAS,
    NOVAPULSE_ALLOWED_VIEWS,
  );
}

export function wrapMissingUserIdColumnIfNeeded(
  query: CompiledAnalyticsQuery,
  viewName: NovaPulseAnalyticsViewName,
  viewColumns: readonly string[],
): CompiledAnalyticsQuery {
  if (!query.allowed) {
    return query;
  }
  const targetFrom = `FROM "${viewName}"`;
  if (!query.sql.includes(targetFrom)) {
    return query;
  }

  const missingSelects: string[] = [];
  if (!viewColumns.includes('user_id') && /\buser_id\b/.test(query.sql)) {
    missingSelects.push('CAST(NULL AS VARCHAR) AS user_id');
  }
  if (!viewColumns.includes('project_id') && /\bproject_id\b/.test(query.sql)) {
    missingSelects.push('CAST(NULL AS VARCHAR) AS project_id');
  }
  if (!viewColumns.includes('attribution_dept') && /\battribution_dept\b/.test(query.sql)) {
    missingSelects.push(
      viewColumns.includes('dept_name')
        ? '"dept_name" AS attribution_dept'
        : 'CAST(NULL AS VARCHAR) AS attribution_dept',
    );
  }
  if (!viewColumns.includes('dept_name') && /\bdept_name\b/.test(query.sql)) {
    missingSelects.push(
      viewColumns.includes('attribution_dept')
        ? '"attribution_dept" AS dept_name'
        : 'CAST(NULL AS VARCHAR) AS dept_name',
    );
  }
  if (!viewColumns.includes('contract_amount') && /\bcontract_amount\b/.test(query.sql)) {
    missingSelects.push('CAST(0 AS DOUBLE) AS contract_amount');
  }
  if (!viewColumns.includes('exp_labor') && /\bexp_labor\b/.test(query.sql)) {
    missingSelects.push('CAST(0 AS DOUBLE) AS exp_labor');
  }
  if (!viewColumns.includes('l2_dept_id') && /\bl2_dept_id\b/.test(query.sql)) {
    missingSelects.push('CAST(NULL AS VARCHAR) AS l2_dept_id');
  }
  if (!viewColumns.includes('l2_dept_name') && /\bl2_dept_name\b/.test(query.sql)) {
    missingSelects.push('CAST(NULL AS VARCHAR) AS l2_dept_name');
  }
  if (!viewColumns.includes('stage') && /\bstage\b/.test(query.sql)) {
    missingSelects.push('CAST(NULL AS VARCHAR) AS stage');
  }

  if (missingSelects.length === 0) {
    return query;
  }

  return {
    ...query,
    sql: query.sql.replace(
      targetFrom,
      `FROM (SELECT *, ${missingSelects.join(', ')} FROM "${viewName}") AS "${viewName}"`,
    ),
  };
}
