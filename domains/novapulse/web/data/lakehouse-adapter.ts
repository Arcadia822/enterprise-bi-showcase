import type {
  BitableDataSourceMode,
  DatasetTaxonomyManifest,
  TaxonomyDepartmentItem,
} from '@local-bi/contracts';
import {
  NOVAPULSE_CASHFLOW_ITEM_BY_CODE,
  NOVAPULSE_PROJECT_STATE_BY_KEY,
  isSameDepartmentAsL1,
  resolveCashflowItem,
  resolveDepartment,
  resolveProjectStage,
  type NovaPulseCashflowItemCode,
  type NovaPulseProjectStateTone,
} from '../../contracts/domain-taxonomy.ts';
import type {
  AccountManagerMetric,
  AccountManagerMonthlyMetric,
  BiDataset,
  BudgetReviewItem,
  CalendarNodeEvent,
  CashflowDirection,
  CashflowRecord,
  CollectionRiskKey,
  DailyCashflowSummaryRow,
  DataOrigin,
  DepartmentKey,
  DepartmentMonthlyMetric,
  DepartmentSummary,
  FeishuProjectStatusKey,
  ProjectItem,
  ProjectStatusKey,
  RecordDepartmentKey,
  SpendCategoryKey,
} from './types.ts';

export interface LakehouseOrgHierarchyFields {
  readonly org_unit_id?: string | null;
  readonly org_unit_name?: string | null;
  readonly org_path?: string | null;
  readonly org_path_ids?: string | readonly string[] | null;
  readonly org_node_ids?: string | readonly string[] | null;
}

export interface LakehouseMonthlyCubeRow extends LakehouseOrgHierarchyFields {
  readonly biz_month: string;
  readonly attribution_dept: string;
  readonly attribution_dept_key?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly coll_actual: number;
  readonly exp_labor: number;
  readonly exp_reimb: number;
  readonly exp_proc: number;
  readonly exp_outsource: number;
  readonly exp_tax_amort: number;
  readonly total_outflow: number;
  readonly net_cashflow: number;
  readonly is_demo_data?: boolean;
}

export interface LakehouseDeptMonthlySummaryRow extends LakehouseOrgHierarchyFields {
  readonly source_id?: string | null;
  readonly biz_month: string;
  readonly attribution_dept: string;
  readonly attribution_dept_key?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly coll_actual: number;
  readonly coll_planned_year?: number | null;
  readonly exp_labor: number;
  readonly exp_reimb: number;
  readonly exp_proc: number;
  readonly exp_outsource: number;
  readonly exp_tax_amort: number;
  readonly total_outflow: number;
  readonly net_cashflow: number;
  readonly is_demo_data?: boolean;
}

export interface LakehouseDailyCashflowSummaryRow extends LakehouseOrgHierarchyFields {
  readonly biz_date?: string | null;
  readonly biz_month?: string | null;
  readonly dept_key?: string | null;
  readonly attribution_dept?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly l3_dept_id?: string | null;
  readonly l3_dept_name?: string | null;
  readonly direction?: string | null;
  readonly category_key?: string | null;
  readonly is_period_expense?: boolean;
  readonly amount_cny?: number | null;
  readonly record_count?: number | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseProjectRow extends LakehouseOrgHierarchyFields {
  readonly source_id?: string | null;
  readonly project_id?: string | null;
  readonly contract_no?: string | null;
  readonly project_name?: string | null;
  readonly client_name?: string | null;
  readonly dept_name?: string | null;
  readonly dept_key?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly l3_dept_id?: string | null;
  readonly l3_dept_name?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly city?: string | null;
  readonly pm_user_id?: string | null;
  readonly pm_user_name?: string | null;
  readonly account_manager_id?: string | null;
  readonly account_manager_name?: string | null;
  readonly stage?: string | null;
  readonly stage_code?: string | null;
  readonly stage_key?: string | null;
  readonly bucket_key?: string | null;
  readonly stage_group?: string | null;
  readonly stage_label_zh?: string | null;
  readonly stage_label_en?: string | null;
  readonly is_active?: boolean;
  readonly is_completed?: boolean;
  readonly is_at_risk?: boolean;
  readonly opportunity_status?: string | null;
  readonly contract_status?: string | null;
  readonly is_early_entry?: boolean;
  readonly tags?: string | readonly string[] | null;
  readonly contract_amount?: number | null;
  readonly approved_budget?: number | null;
  readonly budget_review_status?: string | null;
  readonly entry_date?: string | null;
  readonly contract_archived_date?: string | null;
  readonly latest_milestone_date?: string | null;
  readonly current_milestone?: string | null;
  readonly acceptance_date?: string | null;
  readonly parent_project_id?: string | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseProjectBoardRow extends LakehouseOrgHierarchyFields {
  readonly project_id?: string | null;
  readonly contract_no?: string | null;
  readonly project_name?: string | null;
  readonly dept_name?: string | null;
  readonly dept_key?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly city?: string | null;
  readonly stage?: string | null;
  readonly stage_code?: string | null;
  readonly stage_key?: string | null;
  readonly stage_group?: string | null;
  readonly stage_label_zh?: string | null;
  readonly stage_label_en?: string | null;
  readonly is_active?: boolean;
  readonly is_completed?: boolean;
  readonly is_at_risk?: boolean;
  readonly contract_amount?: number | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseBudgetReviewRow extends LakehouseOrgHierarchyFields {
  readonly source_id?: string | null;
  readonly project_id?: string | null;
  readonly contract_no?: string | null;
  readonly project_name?: string | null;
  readonly dept_name?: string | null;
  readonly dept_key?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly city?: string | null;
  readonly budget_review_status?: string | null;
  readonly approved_budget?: number | null;
  readonly reviewed_date?: string | null;
  readonly reviewer_id?: string | null;
  readonly reviewer_name?: string | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseCollectionRow extends LakehouseOrgHierarchyFields {
  readonly source_id?: string | null;
  readonly voucher_no?: string | null;
  readonly contract_no?: string | null;
  readonly project_name?: string | null;
  readonly client_name?: string | null;
  readonly dept_name?: string | null;
  readonly attribution_dept?: string | null;
  readonly dept_key?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly owner_l2_dept_id?: string | null;
  readonly owner_l2_dept_name?: string | null;
  readonly l3_dept_id?: string | null;
  readonly l3_dept_name?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly city?: string | null;
  readonly collection_status?: string | null;
  readonly status_kind?: string | null;
  readonly cashflow_item?: string | null;
  readonly cashflow_item_code?: string | null;
  readonly direction?: string | null;
  readonly included_in_net_cashflow?: boolean;
  readonly is_period_expense?: boolean;
  readonly amount?: number | null;
  readonly biz_date?: string | null;
  readonly biz_month?: string | null;
  readonly expected_collection_date?: string | null;
  readonly risk_level?: string | null;
  readonly user_id?: string | null;
  readonly account_manager_id?: string | null;
  readonly account_manager_name?: string | null;
  readonly note?: string | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseExpenseRow extends LakehouseOrgHierarchyFields {
  readonly source_id?: string | null;
  readonly voucher_no?: string | null;
  readonly expense_category?: string | null;
  readonly cashflow_item?: string | null;
  readonly cashflow_item_code?: string | null;
  readonly outflow_bucket?: string | null;
  readonly operating_classification?: string | null;
  readonly included_in_net_cashflow?: boolean;
  readonly raw_dept?: string | null;
  readonly raw_dept_key?: string | null;
  readonly attribution_dept?: string | null;
  readonly attribution_dept_key?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly raw_l1_dept_id?: string | null;
  readonly raw_l1_dept_name?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly owner_l2_dept_id?: string | null;
  readonly owner_l2_dept_name?: string | null;
  readonly l3_dept_id?: string | null;
  readonly l3_dept_name?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly city?: string | null;
  readonly dept_region?: string | null;
  readonly user_id?: string | null;
  readonly operator_user_id?: string | null;
  readonly operator_user_name?: string | null;
  readonly contract_no?: string | null;
  readonly opportunity_status?: string | null;
  readonly is_early_entry?: boolean;
  readonly approval_status?: string | null;
  readonly approval_kind?: string | null;
  readonly contract_archived_date?: string | null;
  readonly biz_date?: string | null;
  readonly biz_month?: string | null;
  readonly is_period_expense?: boolean;
  readonly period_rule?: string | null;
  readonly amount?: number | null;
  readonly signed_amount?: number | null;
  readonly remark?: string | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseAccountManagerRow extends LakehouseOrgHierarchyFields {
  readonly source_id?: string | null;
  readonly biz_month: string;
  readonly account_manager_id?: string | null;
  readonly account_manager_name?: string | null;
  readonly dept_name?: string | null;
  readonly dept_key?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly owner_l2_dept_id?: string | null;
  readonly owner_l2_dept_name?: string | null;
  readonly l3_dept_id?: string | null;
  readonly l3_dept_name?: string | null;
  readonly project_count?: number | null;
  readonly signed_contract_amount?: number | null;
  readonly actual_collection_amount?: number | null;
  readonly outflow_amount?: number | null;
  readonly net_contribution_amount?: number | null;
  readonly high_risk_projects?: number | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseCalendarMilestoneRow extends LakehouseOrgHierarchyFields {
  readonly event_date?: string | null;
  readonly project_id?: string | null;
  readonly dept_name?: string | null;
  readonly dept_key?: string | null;
  readonly milestone?: string | null;
  readonly from_status?: string | null;
  readonly to_status?: string | null;
  readonly from_status_en?: string | null;
  readonly to_status_en?: string | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseLedgerRow extends LakehouseOrgHierarchyFields {
  readonly source_id?: string | null;
  readonly direction?: string | null;
  readonly cashflow_item?: string | null;
  readonly cashflow_item_code?: string | null;
  readonly operating_classification?: string | null;
  readonly outflow_bucket?: string | null;
  readonly biz_date?: string | null;
  readonly biz_month?: string | null;
  readonly raw_dept?: string | null;
  readonly attribution_dept?: string | null;
  readonly l1_dept_id?: string | null;
  readonly l1_dept_name?: string | null;
  readonly raw_l1_dept_id?: string | null;
  readonly raw_l1_dept_name?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly owner_l2_dept_id?: string | null;
  readonly owner_l2_dept_name?: string | null;
  readonly l3_dept_id?: string | null;
  readonly l3_dept_name?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly city?: string | null;
  readonly is_period_expense?: boolean;
  readonly period_rule?: string | null;
  readonly amount?: number | null;
  readonly signed_amount?: number | null;
  readonly contract_no?: string | null;
  readonly is_demo_data?: boolean;
}

export interface LakehouseHydrationInput {
  readonly dataVersion?: string | null;
  readonly isDemoData?: boolean;
  readonly publishedAt?: string | null;
  readonly sourceMode?: BitableDataSourceMode | null;
  readonly taxonomy?: DatasetTaxonomyManifest | null;
  readonly monthlyCube?: readonly LakehouseMonthlyCubeRow[];
  readonly deptMonthlySummary?: readonly LakehouseDeptMonthlySummaryRow[];
  readonly dailyCashflowSummary?: readonly LakehouseDailyCashflowSummaryRow[];
  readonly hasDailyCashflowSummarySlice?: boolean;
  readonly projects?: readonly LakehouseProjectRow[];
  readonly projectBoard?: readonly LakehouseProjectBoardRow[];
  readonly budgetReviews?: readonly LakehouseBudgetReviewRow[];
  readonly collections?: readonly LakehouseCollectionRow[];
  readonly expenses?: readonly LakehouseExpenseRow[];
  readonly accountManagers?: readonly LakehouseAccountManagerRow[];
  readonly calendarMilestones?: readonly LakehouseCalendarMilestoneRow[];
  readonly latestDayDetail?: readonly LakehouseLedgerRow[];
  readonly currentMonthDaily?: readonly LakehouseLedgerRow[];
}

export const EMPTY_BI_DATASET: BiDataset = {
  meta: {
    isDemoData: false,
    dataVersion: null,
    publishedAt: null,
    sourceMode: null,
    availableMonths: [],
    availableDates: [],
    taxonomy: null,
    snapshotDate: '',
    currentMonth: '',
    priorMonth: '',
    latestBusinessDay: '',
    cadence: {
      pullTime: '19:00',
      switchTime: '19:00',
      reportTime: '19:00',
      fallbackWindowMinutes: 30,
    },
    reconciliation: {
      channelYtdCollectionCny: 0,
      channelYtdCollectionSummaryCny: 0,
      channelYtdSpendCny: 0,
      channelYtdNetCashflowCny: 0,
      channelYtdInTransitCny: 0,
      channelPeriodExpenseCount: 0,
      channelPeriodExpenseCny: 0,
      channelExcludedYixinCny: 0,
      realRecordCount: 0,
      simulatedRecordCount: 0,
      projectCount: 0,
      budgetReviewCount: 0,
      accountManagerCount: 0,
    },
  },
  departments: [],
  records: [],
  dailyCashflowSummary: [],
  projects: [],
  budgetReviews: [],
  accountManagers: [],
  calendarEvents: [],
};

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
}

function optNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function optBool(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

function optStr(v: unknown): string | null {
  const s = str(v);
  return s.length > 0 ? s : null;
}

function parseOrgIdArray(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) {
    const cleaned = raw.map((x) => str(x)).filter(Boolean);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  const s = str(raw);
  if (!s) return undefined;
  if (s.startsWith('[')) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((x) => str(x)).filter(Boolean);
        return cleaned.length > 0 ? cleaned : undefined;
      }
    } catch {}
  }
  const split = s
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean);
  return split.length > 0 ? split : undefined;
}

function foldSubOrgLevels(
  l1Key: string,
  l1Name: string | null | undefined,
  rawL2Id: string | null,
  rawL2Name: string | null,
  rawL3Id: string | null,
  rawL3Name: string | null,
): {
  l2Id: string | null;
  l2Name: string | null;
  l3Id: string | null;
  l3Name: string | null;
} {
  const l1Lower = (l1Name ?? '').trim().toLowerCase();
  const matchesL1 = (val: string | null): boolean => {
    if (!val) return false;
    const trimmed = val.trim();
    if (!trimmed) return false;
    if (l1Lower && trimmed.toLowerCase() === l1Lower) return true;
    return isSameDepartmentAsL1(trimmed, l1Key);
  };

  let l2Id = rawL2Id;
  let l2Name = rawL2Name;
  let l3Id = rawL3Id;
  let l3Name = rawL3Name;

  if (matchesL1(l2Name) || (!l2Name && matchesL1(l2Id))) {
    l2Id = null;
    l2Name = null;
  }
  if (matchesL1(l3Name) || (!l3Name && matchesL1(l3Id))) {
    l3Id = null;
    l3Name = null;
  }
  if (l2Name && l3Name && l2Name.trim().toLowerCase() === l3Name.trim().toLowerCase()) {
    l3Id = null;
    l3Name = null;
  }
  if (!l2Name && l3Name) {
    l2Id = l3Id;
    l2Name = l3Name;
    l3Id = null;
    l3Name = null;
  }

  return { l2Id, l2Name, l3Id, l3Name };
}

function foldOrgPathString(
  rawPath: string | null,
  l1Key?: string | null,
  l1Name?: string | null,
): string | null {
  if (!rawPath) return null;
  const parts = rawPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const deduped: string[] = [];
  const l1Lower = (l1Name ?? parts[0] ?? '').trim().toLowerCase();
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i]!;
    if (deduped.length > 0 && deduped[deduped.length - 1]!.toLowerCase() === seg.toLowerCase()) {
      continue;
    }
    if (
      deduped.length === 1 &&
      ((l1Key && isSameDepartmentAsL1(seg, l1Key)) || (l1Lower && seg.toLowerCase() === l1Lower))
    ) {
      continue;
    }
    deduped.push(seg);
  }
  return deduped.length > 0 ? deduped.join(' / ') : null;
}

function extractNormalizedOrgFields(
  row: LakehouseOrgHierarchyFields,
  fallback: {
    unitId?: string | null;
    unitName?: string | null;
    l1Key?: string | null;
    l1Name?: string | null;
    l2Name?: string | null;
    l3Name?: string | null;
    nodeIds?: readonly (string | null | undefined)[];
  },
): {
  orgUnitId?: string | null;
  orgUnitName?: string | null;
  orgPath?: string | null;
  orgPathIds?: readonly string[];
  orgNodeIds?: readonly string[];
} {
  const orgUnitId = optStr(row.org_unit_id) ?? fallback.unitId ?? null;
  const orgUnitName = optStr(row.org_unit_name) ?? fallback.unitName ?? null;
  const fallbackSegments: string[] = [];
  for (const seg of [fallback.l1Name, fallback.l2Name, fallback.l3Name]) {
    const trimmed = seg?.trim();
    if (!trimmed) continue;
    if (
      fallbackSegments.length === 1 &&
      fallback.l1Key &&
      isSameDepartmentAsL1(trimmed, fallback.l1Key)
    ) {
      continue;
    }
    if (
      fallbackSegments.length > 0 &&
      fallbackSegments[fallbackSegments.length - 1]!.toLowerCase() === trimmed.toLowerCase()
    ) {
      continue;
    }
    fallbackSegments.push(trimmed);
  }
  const fallbackPath =
    fallbackSegments.length > 0 ? fallbackSegments.join(' / ') : (fallback.unitName ?? null);
  const orgPath = foldOrgPathString(optStr(row.org_path), fallback.l1Key, fallback.l1Name) ?? fallbackPath;
  const orgPathIds = parseOrgIdArray(row.org_path_ids);
  const parsedNodeIds = parseOrgIdArray(row.org_node_ids);
  const fallbackNodeIds = (fallback.nodeIds ?? [])
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter(Boolean);
  const orgNodeIds =
    parsedNodeIds && parsedNodeIds.length > 0
      ? parsedNodeIds
      : fallbackNodeIds.length > 0
        ? Array.from(new Set(fallbackNodeIds))
        : undefined;
  return {
    ...(orgUnitId ? { orgUnitId } : {}),
    ...(orgUnitName ? { orgUnitName } : {}),
    ...(orgPath ? { orgPath } : {}),
    ...(orgPathIds ? { orgPathIds } : {}),
    ...(orgNodeIds ? { orgNodeIds } : {}),
  };
}

function slugDeptKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'unknown';
}

function createEmptyByCategory(): Record<SpendCategoryKey, number> {
  return {
    actual_collection: 0,
    planned_collection: 0,
    labor: 0,
    direct_pay: 0,
    employee_reimb: 0,
    reimb_overseas: 0,
    project_procurement: 0,
    non_project_procurement: 0,
    outsource_cn_q1: 0,
    outsource_cn_q2plus: 0,
    outsource_ibg: 0,
    outsource_rd_pool: 0,
    output_vat: 0,
    rd_manhour: 0,
    office_amort: 0,
    corp_advance_other: 0,
    corp_reserved: 0,
    severance: 0,
    procurement_03: 0,
    channel_outsource: 0,
  };
}

interface DeptRegistryEntry {
  key: DepartmentKey;
  labelZh: string;
  labelEn: string;
  parentOrgZh: string;
  parentOrgEn: string;
  kind: string;
}

function buildDeptResolver(taxonomy: DatasetTaxonomyManifest | null | undefined) {
  const aliasToEntry = new Map<string, DeptRegistryEntry>();
  const orderedEntries = new Map<string, DeptRegistryEntry>();

  const registerItem = (item: TaxonomyDepartmentItem) => {
    if (
      (typeof item.level === 'number' && item.level >= 2) ||
      item.kind === 'l2_department' ||
      item.kind === 'l3_department'
    ) {
      return;
    }
    const entry: DeptRegistryEntry = {
      key: item.key,
      labelZh: item.labelZh || item.canonicalLabelZh || item.key,
      labelEn: item.labelEn || item.labelZh || item.key,
      parentOrgZh: item.parentOrgZh ?? '',
      parentOrgEn: item.parentOrgEn ?? '',
      kind: item.kind,
    };
    if (!orderedEntries.has(entry.key)) {
      orderedEntries.set(entry.key, entry);
    }
    const tokens = [
      item.key,
      item.code,
      item.canonicalId,
      item.labelZh,
      item.labelEn,
      item.canonicalLabelZh,
      ...(item.aliases ?? []),
    ];
    for (const tok of tokens) {
      if (!tok) continue;
      const trimmed = tok.trim();
      if (!trimmed) continue;
      aliasToEntry.set(trimmed, entry);
      aliasToEntry.set(trimmed.toLowerCase(), entry);
    }
  };

  for (const dept of taxonomy?.departments ?? []) {
    registerItem(dept);
  }

  const resolveKeyAndMeta = (
    rawKey: unknown,
    rawLabel: unknown,
    isPeriodPoolHint = false,
  ): { key: RecordDepartmentKey; labelZh: string; labelEn: string } => {
    if (isPeriodPoolHint) {
      return {
        key: 'rd_period_pool',
        labelZh: str(rawLabel) || '产研期间费用归集',
        labelEn: 'R&D Period Expense Pool',
      };
    }

    const kStr = str(rawKey);
    const lStr = str(rawLabel);

    for (const candidate of [kStr, lStr]) {
      if (!candidate) continue;
      const hit = aliasToEntry.get(candidate) ?? aliasToEntry.get(candidate.toLowerCase());
      if (hit) {
        if (hit.kind === 'period_expense_pool') {
          return { key: 'rd_period_pool', labelZh: hit.labelZh, labelEn: hit.labelEn };
        }
        return { key: hit.key, labelZh: hit.labelZh, labelEn: hit.labelEn };
      }
    }

    for (const candidate of [kStr, lStr]) {
      if (!candidate) continue;
      try {
        const resolved = resolveDepartment(candidate);
        if (resolved.kind === 'period_expense_pool') {
          return {
            key: 'rd_period_pool',
            labelZh: resolved.spec.labelZh,
            labelEn: resolved.spec.labelEn,
          };
        }
        if (resolved.kind === 'business_unit') {
          const entry: DeptRegistryEntry = {
            key: resolved.spec.key,
            labelZh: lStr || resolved.spec.labelZh,
            labelEn: resolved.spec.labelEn,
            parentOrgZh: resolved.spec.parentOrgZh,
            parentOrgEn: resolved.spec.parentOrgEn,
            kind: 'business_unit',
          };
          if (!orderedEntries.has(entry.key)) {
            orderedEntries.set(entry.key, entry);
          }
          return { key: entry.key, labelZh: entry.labelZh, labelEn: entry.labelEn };
        }
      } catch {}
    }

    const dynamicKey = kStr || slugDeptKey(lStr);
    if (dynamicKey === 'rd_period_pool') {
      return {
        key: 'rd_period_pool',
        labelZh: lStr || '产研期间费用归集',
        labelEn: 'R&D Period Expense Pool',
      };
    }
    const label = lStr || dynamicKey;
    if (dynamicKey && dynamicKey !== 'unknown' && !orderedEntries.has(dynamicKey)) {
      const entry: DeptRegistryEntry = {
        key: dynamicKey,
        labelZh: label,
        labelEn: label,
        parentOrgZh: '',
        parentOrgEn: '',
        kind: 'business_unit',
      };
      orderedEntries.set(dynamicKey, entry);
      aliasToEntry.set(dynamicKey, entry);
      aliasToEntry.set(dynamicKey.toLowerCase(), entry);
      if (lStr) {
        aliasToEntry.set(lStr, entry);
        aliasToEntry.set(lStr.toLowerCase(), entry);
      }
    }
    return { key: dynamicKey, labelZh: label, labelEn: label };
  };

  return { orderedEntries, resolveKeyAndMeta };
}

function resolveCategory(
  codeRaw: unknown,
  itemRaw: unknown,
  direction: CashflowDirection,
): SpendCategoryKey {
  const code = str(codeRaw) as NovaPulseCashflowItemCode;
  if (code && code in NOVAPULSE_CASHFLOW_ITEM_BY_CODE) {
    return NOVAPULSE_CASHFLOW_ITEM_BY_CODE[code].webCategoryKey;
  }
  const item = str(itemRaw);
  if (item) {
    try {
      return resolveCashflowItem(item).webCategoryKey;
    } catch {}
  }
  if (direction === 'inflow') return 'actual_collection';
  if (direction === 'in_transit') return 'planned_collection';
  return 'corp_advance_other';
}

function mapRiskLevel(riskRaw: unknown): CollectionRiskKey {
  const s = str(riskRaw);
  const low = s.toLowerCase();
  if (!s || s === '无风险' || low === 'low' || low === 'no_risk' || low === 'none') {
    return 'none';
  }
  if (s === '关注' || low === 'medium' || low === 'watch') {
    return 'watch';
  }
  if (s === '高风险' || s === '无法达成' || low === 'high' || low === 'high_risk' || low === 'unachievable') {
    return 'high';
  }
  return 'none';
}

function mapPeriodRule(ruleRaw: unknown): 'opportunity' | 'contract' | 'both' | string | null {
  const s = str(ruleRaw);
  if (!s || s === 'NONE') return null;
  if (s === 'RULE_OPPORTUNITY') return 'opportunity';
  if (s === 'RULE_CONTRACT') return 'contract';
  return s;
}

function parseProjectTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => str(x)).filter(Boolean);
  }
  const s = str(raw);
  if (!s) return [];
  return s
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function mapStageMeta(row: {
  stage?: unknown;
  stage_key?: unknown;
  bucket_key?: unknown;
  stage_label_zh?: unknown;
  stage_label_en?: unknown;
}): {
  bucketKey: ProjectStatusKey;
  feishuKey?: FeishuProjectStatusKey;
  labelZh: string;
  labelEn: string;
  tone: NovaPulseProjectStateTone;
} {
  const stageKey = str(row.stage_key) as FeishuProjectStatusKey;
  if (stageKey && stageKey in NOVAPULSE_PROJECT_STATE_BY_KEY) {
    const spec = NOVAPULSE_PROJECT_STATE_BY_KEY[stageKey];
    const canonical = spec.isBitableCanonical
      ? spec
      : NOVAPULSE_PROJECT_STATE_BY_KEY[spec.bucketKey];
    return {
      bucketKey: (str(row.bucket_key) as ProjectStatusKey) || spec.bucketKey,
      feishuKey: canonical.key,
      labelZh: canonical.labelZh,
      labelEn: canonical.labelEn,
      tone: canonical.tone,
    };
  }
  const stageStr = str(row.stage) || str(row.stage_label_zh);
  if (stageStr) {
    try {
      const spec = resolveProjectStage(stageStr);
      const canonical = spec.isBitableCanonical
        ? spec
        : NOVAPULSE_PROJECT_STATE_BY_KEY[spec.bucketKey];
      return {
        bucketKey: (str(row.bucket_key) as ProjectStatusKey) || spec.bucketKey,
        feishuKey: canonical.key,
        labelZh: canonical.labelZh,
        labelEn: canonical.labelEn,
        tone: canonical.tone,
      };
    } catch {}
  }
  const rawBucket = str(row.bucket_key);
  const bucketKey: ProjectStatusKey =
    rawBucket === 'not_started' ||
    rawBucket === 'in_progress' ||
    rawBucket === 'ongoing_service' ||
    rawBucket === 'on_hold' ||
    rawBucket === 'terminated'
      ? rawBucket
      : 'in_progress';
  const label = stageStr || bucketKey;
  return {
    bucketKey,
    labelZh: str(row.stage_label_zh) || label,
    labelEn: str(row.stage_label_en) || label,
    tone: 'neutral',
  };
}

export function buildDatasetFromLakehouse(input: LakehouseHydrationInput): BiDataset {
  const taxonomy = input.taxonomy ?? null;
  const isDemoData = Boolean(input.isDemoData ?? taxonomy?.isDemoData ?? false);
  const defaultOrigin: DataOrigin = isDemoData ? 'simulated' : 'real';
  const { orderedEntries, resolveKeyAndMeta } = buildDeptResolver(taxonomy);

  const records: CashflowRecord[] = [];
  const rawCollections = input.collections ?? [];
  const rawExpenses = input.expenses ?? [];
  const hasRichLedger = rawCollections.length > 0 || rawExpenses.length > 0;

  for (let idx = 0; idx < rawCollections.length; idx += 1) {
    const row = rawCollections[idx]!;
    const statusKind = str(row.status_kind);
    const isCollected = statusKind === 'active' || str(row.collection_status) === '已回款' || str(row.collection_status) === '实际回款';
    const direction: CashflowDirection = isCollected ? 'inflow' : 'in_transit';
    const date = str(row.biz_date) || str(row.expected_collection_date) || '';
    const month = str(row.biz_month) || (date.length >= 7 ? date.slice(0, 7) : '');
    const deptInfo = resolveKeyAndMeta(
      row.dept_key ?? row.l1_dept_id,
      row.attribution_dept || row.dept_name || row.l1_dept_name,
      false,
    );
    const categoryKey = resolveCategory(row.cashflow_item_code, row.cashflow_item, direction);
    const riskKey = mapRiskLevel(row.risk_level);
    const rowOrigin: DataOrigin = row.is_demo_data === true ? 'simulated' : row.is_demo_data === false ? 'real' : defaultOrigin;
    const l1DisplayName = optStr(row.l1_dept_name) ?? (str(row.attribution_dept) || deptInfo.labelZh);
    const foldedOrg = foldSubOrgLevels(
      deptInfo.key,
      l1DisplayName,
      optStr(row.owner_l2_dept_id) ?? optStr(row.l2_dept_id),
      optStr(row.owner_l2_dept_name) ?? optStr(row.l2_dept_name),
      optStr(row.l3_dept_id),
      optStr(row.l3_dept_name),
    );
    const { l2Id, l2Name, l3Id, l3Name } = foldedOrg;

    records.push({
      id: str(row.source_id) || str(row.voucher_no) || `coll_${idx}`,
      docNo: optStr(row.voucher_no),
      sourceTable: 'collections',
      date,
      month,
      direction,
      categoryKey,
      cashflowItemCode: optStr(row.cashflow_item_code) ?? undefined,
      subCategory: str(row.cashflow_item) || str(row.collection_status) || '实际回款',
      departmentKey: deptInfo.key,
      attributionDept: str(row.attribution_dept) || str(row.l1_dept_name) || deptInfo.labelZh,
      rawDept: str(row.dept_name) || str(row.l1_dept_name) || deptInfo.labelZh,
      l1DeptId: optStr(row.l1_dept_id),
      l1DeptName: l1DisplayName,
      l2DeptId: l2Id,
      l2DeptName: l2Name,
      ownerL2DeptId: l2Id,
      ownerL2DeptName: l2Name,
      l3DeptId: l3Id,
      l3DeptName: l3Name,
      ...extractNormalizedOrgFields(row, {
        unitId: l3Id ?? l2Id ?? optStr(row.l1_dept_id) ?? deptInfo.key,
        unitName: l3Name ?? l2Name ?? l1DisplayName,
        l1Key: deptInfo.key,
        l1Name: l1DisplayName,
        l2Name,
        l3Name,
        nodeIds: [deptInfo.key, optStr(row.l1_dept_id), l2Id, l3Id],
      }),
      userId: optStr(row.user_id) ?? optStr(row.account_manager_id),
      accountManagerId: optStr(row.account_manager_id),
      accountManagerName: optStr(row.account_manager_name),
      region: optStr(row.region),
      regionKey: optStr(row.region_key),
      city: optStr(row.city),
      costCenter: deptInfo.labelZh,
      contractNo: optStr(row.contract_no),
      projectName: str(row.project_name),
      counterparty: str(row.client_name),
      owner: str(row.account_manager_name) || str(row.account_manager_id),
      amountCny: r2(num(row.amount)),
      rawAmount: optNum(row.amount),
      isPeriodExpense: false,
      periodExpenseRule: null,
      statusKey: str(row.collection_status) || (isCollected ? 'received' : 'in_transit'),
      rawCollectionStatus: optStr(row.collection_status),
      rawCashflowItem: optStr(row.cashflow_item),
      rawCashflowItemCode: optStr(row.cashflow_item_code),
      includedInNetCashflow: row.included_in_net_cashflow ?? isCollected,
      rawIncludedInNetCashflow: optBool(row.included_in_net_cashflow),
      expectedCollectionDate: optStr(row.expected_collection_date),
      riskKey,
      riskLabel: optStr(row.risk_level),
      commitFlag: riskKey === 'high' ? 'Risk' : 'Commit',
      notes: optStr(row.note) ?? undefined,
      dataOrigin: rowOrigin,
    });
  }

  for (let idx = 0; idx < rawExpenses.length; idx += 1) {
    const row = rawExpenses[idx]!;
    const approvalKind = str(row.approval_kind);
    if (approvalKind && approvalKind !== 'active') {
      continue;
    }
    if (row.included_in_net_cashflow === false) {
      continue;
    }
    const date = str(row.biz_date);
    const month = str(row.biz_month) || (date.length >= 7 ? date.slice(0, 7) : '');
    const isPeriod = Boolean(row.is_period_expense);
    const deptInfo = resolveKeyAndMeta(
      row.attribution_dept_key ?? row.l1_dept_id,
      row.attribution_dept || row.l1_dept_name || row.raw_dept || row.raw_l1_dept_name,
      isPeriod || str(row.attribution_dept_key) === 'rd_period_pool',
    );
    const categoryKey = resolveCategory(row.cashflow_item_code, row.cashflow_item, 'outflow');
    const rowOrigin: DataOrigin = row.is_demo_data === true ? 'simulated' : row.is_demo_data === false ? 'real' : defaultOrigin;
    const l1DisplayName = optStr(row.l1_dept_name) ?? (str(row.attribution_dept) || deptInfo.labelZh);
    const foldedOrg = foldSubOrgLevels(
      deptInfo.key,
      l1DisplayName,
      optStr(row.owner_l2_dept_id) ?? optStr(row.l2_dept_id),
      optStr(row.owner_l2_dept_name) ?? optStr(row.l2_dept_name),
      optStr(row.l3_dept_id),
      optStr(row.l3_dept_name),
    );
    const { l2Id, l2Name, l3Id, l3Name } = foldedOrg;

    records.push({
      id: str(row.source_id) || str(row.voucher_no) || `exp_${idx}`,
      docNo: optStr(row.voucher_no),
      sourceTable: 'expenses',
      date,
      month,
      direction: 'outflow',
      categoryKey,
      cashflowItemCode: optStr(row.cashflow_item_code) ?? undefined,
      expenseCategory: optStr(row.expense_category) ?? undefined,
      outflowBucket: optStr(row.outflow_bucket),
      subCategory: str(row.cashflow_item) || str(row.expense_category) || categoryKey,
      departmentKey: deptInfo.key,
      attributionDept: str(row.attribution_dept) || str(row.l1_dept_name) || deptInfo.labelZh,
      rawDept: str(row.raw_dept) || str(row.raw_l1_dept_name) || deptInfo.labelZh,
      deptRegion: optStr(row.dept_region),
      l1DeptId: optStr(row.l1_dept_id),
      l1DeptName: l1DisplayName,
      rawL1DeptId: optStr(row.raw_l1_dept_id),
      rawL1DeptName: optStr(row.raw_l1_dept_name) ?? optStr(row.raw_dept),
      l2DeptId: l2Id,
      l2DeptName: l2Name,
      ownerL2DeptId: l2Id,
      ownerL2DeptName: l2Name,
      l3DeptId: l3Id,
      l3DeptName: l3Name,
      ...extractNormalizedOrgFields(row, {
        unitId: l3Id ?? l2Id ?? optStr(row.l1_dept_id) ?? deptInfo.key,
        unitName: l3Name ?? l2Name ?? l1DisplayName,
        l1Key: deptInfo.key,
        l1Name: l1DisplayName,
        l2Name,
        l3Name,
        nodeIds: [deptInfo.key, optStr(row.l1_dept_id), l2Id, l3Id],
      }),
      userId: optStr(row.operator_user_id) ?? optStr(row.user_id),
      operatorUserId: optStr(row.operator_user_id),
      operatorUserName: optStr(row.operator_user_name),
      region: optStr(row.region),
      regionKey: optStr(row.region_key),
      city: optStr(row.city),
      costCenter: str(row.raw_dept) || str(row.raw_l1_dept_name) || deptInfo.labelZh,
      contractNo: optStr(row.contract_no),
      projectName: '',
      counterparty: '',
      owner: str(row.operator_user_name) || str(row.operator_user_id) || str(row.user_id),
      amountCny: r2(num(row.amount)),
      rawAmount: optNum(row.amount),
      isPeriodExpense: isPeriod,
      periodExpenseRule: mapPeriodRule(row.period_rule),
      periodRuleRaw: optStr(row.period_rule),
      statusKey: str(row.approval_status) || 'approved',
      rawApprovalStatus: optStr(row.approval_status),
      rawCashflowItem: optStr(row.cashflow_item),
      rawCashflowItemCode: optStr(row.cashflow_item_code),
      opportunityStatus: optStr(row.opportunity_status),
      isEarlyEntry: Boolean(row.is_early_entry),
      rawIsEarlyEntry: optBool(row.is_early_entry),
      includedInNetCashflow: row.included_in_net_cashflow ?? true,
      rawIncludedInNetCashflow: optBool(row.included_in_net_cashflow),
      contractArchivedDate: optStr(row.contract_archived_date),
      notes: optStr(row.remark) ?? undefined,
      dataOrigin: rowOrigin,
    });
  }

  if (!hasRichLedger) {
    const ledgerFallback =
      (input.currentMonthDaily && input.currentMonthDaily.length > 0
        ? input.currentMonthDaily
        : input.latestDayDetail) ?? [];
    for (let idx = 0; idx < ledgerFallback.length; idx += 1) {
      const row = ledgerFallback[idx]!;
      const rawDir = str(row.direction).toUpperCase();
      const direction: CashflowDirection = rawDir === 'INFLOW' ? 'inflow' : 'outflow';
      const isPeriod = Boolean(row.is_period_expense);
      const deptInfo = resolveKeyAndMeta(row.l1_dept_id, row.attribution_dept || row.l1_dept_name || row.raw_dept, isPeriod);
      const date = str(row.biz_date);
      const month = str(row.biz_month) || (date.length >= 7 ? date.slice(0, 7) : '');
      const categoryKey = resolveCategory(row.cashflow_item_code, row.cashflow_item, direction);
      const rowOrigin: DataOrigin = row.is_demo_data === true ? 'simulated' : row.is_demo_data === false ? 'real' : defaultOrigin;
      const l1DisplayName = optStr(row.l1_dept_name) ?? (str(row.attribution_dept) || deptInfo.labelZh);
      const foldedOrg = foldSubOrgLevels(
        deptInfo.key,
        l1DisplayName,
        optStr(row.owner_l2_dept_id) ?? optStr(row.l2_dept_id),
        optStr(row.owner_l2_dept_name) ?? optStr(row.l2_dept_name),
        optStr(row.l3_dept_id),
        optStr(row.l3_dept_name),
      );
      const { l2Id, l2Name, l3Id, l3Name } = foldedOrg;

      records.push({
        id: str(row.source_id) || `dwd_${idx}`,
        sourceTable: 'dwd_active_rows',
        date,
        month,
        direction,
        categoryKey,
        cashflowItemCode: optStr(row.cashflow_item_code) ?? undefined,
        subCategory: str(row.cashflow_item) || categoryKey,
        departmentKey: deptInfo.key,
        attributionDept: str(row.attribution_dept) || str(row.l1_dept_name) || deptInfo.labelZh,
        rawDept: str(row.raw_dept) || str(row.raw_l1_dept_name) || deptInfo.labelZh,
        l1DeptId: optStr(row.l1_dept_id),
        l1DeptName: l1DisplayName,
        rawL1DeptId: optStr(row.raw_l1_dept_id),
        rawL1DeptName: optStr(row.raw_l1_dept_name) ?? optStr(row.raw_dept),
        l2DeptId: l2Id,
        l2DeptName: l2Name,
        ownerL2DeptId: l2Id,
        ownerL2DeptName: l2Name,
        l3DeptId: l3Id,
        l3DeptName: l3Name,
        ...extractNormalizedOrgFields(row, {
          unitId: l3Id ?? l2Id ?? optStr(row.l1_dept_id) ?? deptInfo.key,
          unitName: l3Name ?? l2Name ?? l1DisplayName,
          l1Key: deptInfo.key,
          l1Name: l1DisplayName,
          l2Name,
          l3Name,
          nodeIds: [deptInfo.key, optStr(row.l1_dept_id), l2Id, l3Id],
        }),
        region: optStr(row.region),
        regionKey: optStr(row.region_key),
        city: optStr(row.city),
        costCenter: str(row.raw_dept) || str(row.raw_l1_dept_name) || deptInfo.labelZh,
        contractNo: optStr(row.contract_no),
        projectName: '',
        counterparty: '',
        owner: '',
        amountCny: r2(num(row.amount)),
        rawAmount: optNum(row.amount),
        isPeriodExpense: isPeriod,
        periodExpenseRule: mapPeriodRule(row.period_rule),
        periodRuleRaw: optStr(row.period_rule),
        rawCashflowItem: optStr(row.cashflow_item),
        rawCashflowItemCode: optStr(row.cashflow_item_code),
        outflowBucket: optStr(row.outflow_bucket),
        statusKey: direction === 'inflow' ? 'received' : 'approved',
        dataOrigin: rowOrigin,
      });
    }
  }

  const budgetReviews: BudgetReviewItem[] = [];
  const budgetByContract = new Map<string, BudgetReviewItem>();

  for (let idx = 0; idx < (input.budgetReviews ?? []).length; idx += 1) {
    const row = input.budgetReviews![idx]!;
    const deptInfo = resolveKeyAndMeta(row.dept_key, row.dept_name, false);
    const deptKey = deptInfo.key === 'rd_period_pool' ? 'unknown' : deptInfo.key;
    const contractNo = str(row.contract_no);
    const projectName = str(row.project_name);
    const reviewedDate = optStr(row.reviewed_date);
    const approvedBudgetCny = r2(num(row.approved_budget));
    const rowOrigin: DataOrigin = row.is_demo_data === true ? 'simulated' : row.is_demo_data === false ? 'real' : defaultOrigin;

    const item: BudgetReviewItem = {
      id: str(row.source_id) || `br_${idx}`,
      projectId: optStr(row.project_id),
      contractNo,
      title: projectName || contractNo,
      projectName,
      departmentKey: deptKey,
      departmentName: str(row.dept_name) || deptInfo.labelZh,
      ...extractNormalizedOrgFields(row, {
        unitId: deptKey,
        unitName: str(row.dept_name) || deptInfo.labelZh,
        l1Name: str(row.dept_name) || deptInfo.labelZh,
        nodeIds: [deptKey],
      }),
      region: optStr(row.region),
      regionKey: optStr(row.region_key),
      city: optStr(row.city),
      status: str(row.budget_review_status),
      rawStatus: optStr(row.budget_review_status),
      approvedBudgetCny,
      rawApprovedBudget: optNum(row.approved_budget),
      reviewedDate,
      reviewer: str(row.reviewer_name) || str(row.reviewer_id),
      reviewerId: optStr(row.reviewer_id),
      approvalNode: str(row.budget_review_status),
      initiator: '',
      initiatedDate: reviewedDate ?? '',
      location: optStr(row.region) ?? '',
      currency: 'CNY',
      contractAmountCny: 0,
      netContractExTax: 0,
      estimatedGrossProfit: 0,
      estimatedLaborCost: 0,
      estimatedOutsourceCost: 0,
      estimatedManDays: 0,
      projectStatusZh: '',
      dataOrigin: rowOrigin,
    };
    budgetReviews.push(item);
    if (contractNo && !budgetByContract.has(contractNo)) {
      budgetByContract.set(contractNo, item);
    }
  }

  const projectNameByContract = new Map<string, string>();
  const projectGeoByContract = new Map<
    string,
    { region: string | null; regionKey: string | null; city: string | null }
  >();
  for (const row of input.projects ?? []) {
    const cno = str(row.contract_no);
    const pname = str(row.project_name);
    if (cno && pname) projectNameByContract.set(cno, pname);
    if (cno && (row.region || row.region_key || row.city)) {
      projectGeoByContract.set(cno, {
        region: optStr(row.region),
        regionKey: optStr(row.region_key),
        city: optStr(row.city),
      });
    }
  }
  for (const row of input.projectBoard ?? []) {
    const cno = str(row.contract_no);
    const pname = str(row.project_name);
    if (cno && pname && !projectNameByContract.has(cno)) {
      projectNameByContract.set(cno, pname);
    }
    if (cno && !projectGeoByContract.has(cno) && (row.region || row.region_key || row.city)) {
      projectGeoByContract.set(cno, {
        region: optStr(row.region),
        regionKey: optStr(row.region_key),
        city: optStr(row.city),
      });
    }
  }
  for (const rec of records) {
    if (!rec.projectName && rec.contractNo) {
      const pname = projectNameByContract.get(rec.contractNo);
      if (pname) rec.projectName = pname;
    }
    if (rec.contractNo) {
      const geo = projectGeoByContract.get(rec.contractNo);
      if (geo) {
        if (!rec.region && geo.region) rec.region = geo.region;
        if (!rec.regionKey && geo.regionKey) rec.regionKey = geo.regionKey;
        if (!rec.city && geo.city) rec.city = geo.city;
      }
    }
  }

  const recordsByContract = new Map<string, CashflowRecord[]>();
  for (const rec of records) {
    if (!rec.contractNo) continue;
    const list = recordsByContract.get(rec.contractNo);
    if (list) list.push(rec);
    else recordsByContract.set(rec.contractNo, [rec]);
  }

  const projects: ProjectItem[] = [];
  const rawProjectRows: readonly (LakehouseProjectRow | LakehouseProjectBoardRow)[] =
    input.projects && input.projects.length > 0
      ? input.projects
      : (input.projectBoard ?? []);

  for (let idx = 0; idx < rawProjectRows.length; idx += 1) {
    const row = rawProjectRows[idx] as LakehouseProjectRow;
    const deptInfo = resolveKeyAndMeta(row.dept_key, row.dept_name, false);
    const deptKey = deptInfo.key === 'rd_period_pool' ? 'unknown' : deptInfo.key;
    const stageMeta = mapStageMeta(row);
    const contractNo = str(row.contract_no) || str(row.project_id) || `proj_${idx}`;
    const projectId = str(row.project_id) || contractNo;
    const matchedBudget = budgetByContract.get(contractNo);
    const contractAmountCny = r2(num(row.contract_amount));
    const budgetCny = r2(
      row.approved_budget != null
        ? num(row.approved_budget)
        : (matchedBudget?.approvedBudgetCny ?? 0),
    );
    const contractRecs = (recordsByContract.get(contractNo) ?? []).filter((r) => !r.isPeriodExpense);

    let actualCollectionCny = 0;
    let inTransitCollectionCny = 0;
    let actualSpendCny = 0;
    let procurement = 0;
    let outsource = 0;
    let rdManhour = 0;
    let outputVat = 0;
    let reimbursement = 0;
    let officeAmort = 0;
    let labor = 0;
    let other = 0;
    let minDate = '';
    let maxDate = '';

    for (const r of contractRecs) {
      if (r.date) {
        if (!minDate || r.date < minDate) minDate = r.date;
        if (!maxDate || r.date > maxDate) maxDate = r.date;
      }
      if (r.direction === 'inflow') {
        actualCollectionCny = r2(actualCollectionCny + r.amountCny);
      } else if (r.direction === 'in_transit') {
        inTransitCollectionCny = r2(inTransitCollectionCny + r.amountCny);
      } else if (r.direction === 'outflow') {
        actualSpendCny = r2(actualSpendCny + r.amountCny);
        let bucket: string | null = null;
        try {
          bucket = resolveCashflowItem(r.categoryKey).outflowBucket;
        } catch {
          bucket = null;
        }
        if (bucket === 'exp_proc') procurement = r2(procurement + r.amountCny);
        else if (r.categoryKey === 'rd_manhour') rdManhour = r2(rdManhour + r.amountCny);
        else if (bucket === 'exp_outsource') outsource = r2(outsource + r.amountCny);
        else if (r.categoryKey === 'output_vat') outputVat = r2(outputVat + r.amountCny);
        else if (r.categoryKey === 'office_amort') officeAmort = r2(officeAmort + r.amountCny);
        else if (
          bucket === 'exp_labor' ||
          r.categoryKey === 'labor' ||
          r.categoryKey === 'severance'
        ) {
          labor = r2(labor + r.amountCny);
        } else if (r.categoryKey === 'corp_advance_other') {
          other = r2(other + r.amountCny);
        } else if (bucket === 'exp_reimb') {
          reimbursement = r2(reimbursement + r.amountCny);
        } else {
          other = r2(other + r.amountCny);
        }
      }
    }

    const advanceGapCny = r2(actualSpendCny - actualCollectionCny);
    const budgetBurnPct = budgetCny > 0 ? r2((actualSpendCny / budgetCny) * 100) : null;
    const kickoffDate = optStr(row.entry_date);
    const archiveDate = optStr(row.contract_archived_date);
    const acceptanceDate = optStr(row.acceptance_date);
    const milestoneDate = optStr(row.latest_milestone_date);
    const candidateDates = [kickoffDate, archiveDate, milestoneDate, acceptanceDate, minDate, maxDate].filter(
      (d): d is string => Boolean(d),
    );
    candidateDates.sort();
    const ganttStart = kickoffDate ?? archiveDate ?? candidateDates[0] ?? '';
    const ganttEnd = acceptanceDate ?? milestoneDate ?? candidateDates[candidateDates.length - 1] ?? ganttStart;
    const isEstimatedDate = !kickoffDate || !acceptanceDate;
    const rowOrigin: DataOrigin = row.is_demo_data === true ? 'simulated' : row.is_demo_data === false ? 'real' : defaultOrigin;

    if (matchedBudget) {
      matchedBudget.contractAmountCny = contractAmountCny;
      matchedBudget.projectStatusZh = stageMeta.labelZh;
    }

    const projL1DisplayName = optStr(row.l1_dept_name) ?? (str(row.dept_name) || deptInfo.labelZh);
    const projFoldedOrg = foldSubOrgLevels(
      deptKey,
      projL1DisplayName,
      optStr(row.l2_dept_id),
      optStr(row.l2_dept_name),
      optStr(row.l3_dept_id),
      optStr(row.l3_dept_name),
    );
    const projOrgFields = extractNormalizedOrgFields(row, {
      unitId: projFoldedOrg.l3Id ?? projFoldedOrg.l2Id ?? optStr(row.l1_dept_id) ?? deptKey,
      unitName: projFoldedOrg.l3Name ?? projFoldedOrg.l2Name ?? projL1DisplayName,
      l1Key: deptKey,
      l1Name: projL1DisplayName,
      l2Name: projFoldedOrg.l2Name,
      l3Name: projFoldedOrg.l3Name,
      nodeIds: [deptKey, optStr(row.l1_dept_id), projFoldedOrg.l2Id, projFoldedOrg.l3Id],
    });
    const projSubPathSegs = (projOrgFields.orgPath ?? '')
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(1);
    const projSalesSubDept =
      projSubPathSegs.length > 0
        ? projSubPathSegs.join(' / ')
        : projFoldedOrg.l2Name && projFoldedOrg.l3Name
          ? `${projFoldedOrg.l2Name} / ${projFoldedOrg.l3Name}`
          : (projFoldedOrg.l2Name ?? (str(row.dept_name) || str(row.l1_dept_name) || deptInfo.labelZh));

    projects.push({
      id: str(row.source_id) || projectId,
      projectId,
      contractNo,
      name: str(row.project_name) || contractNo,
      client: str(row.client_name),
      departmentKey: deptKey,
      departmentName: str(row.dept_name) || str(row.l1_dept_name) || deptInfo.labelZh,
      l1DeptId: optStr(row.l1_dept_id),
      l1DeptName: projL1DisplayName,
      l2DeptId: projFoldedOrg.l2Id,
      l2DeptName: projFoldedOrg.l2Name,
      l3DeptId: projFoldedOrg.l3Id,
      l3DeptName: projFoldedOrg.l3Name,
      ...projOrgFields,
      salesSubDept: projSalesSubDept,
      region: optStr(row.region),
      regionKey: optStr(row.region_key),
      city: optStr(row.city),
      statusKey: stageMeta.bucketKey,
      feishuStatusKey: stageMeta.feishuKey,
      rawStage: optStr(row.stage),
      rawStageKey: optStr(row.stage_key),
      statusLabelZh: stageMeta.labelZh,
      statusLabelEn: stageMeta.labelEn,
      statusTone: stageMeta.tone,
      opportunityStatus: optStr(row.opportunity_status),
      contractStatus: str(row.contract_status),
      isEarlyEntry: Boolean(row.is_early_entry),
      rawIsEarlyEntry: optBool(row.is_early_entry),
      isActive: optBool(row.is_active),
      isCompleted: optBool(row.is_completed),
      isAtRisk: optBool(row.is_at_risk),
      tags: parseProjectTags(row.tags),
      rawTags: optStr(row.tags),
      productType: '',
      pm: str(row.pm_user_name) || str(row.pm_user_id),
      pmUserId: optStr(row.pm_user_id),
      salesOwner: str(row.account_manager_name) || str(row.account_manager_id),
      salesOwnerUserId: optStr(row.account_manager_id),
      contractAmountCny,
      rawContractAmount: optNum(row.contract_amount),
      budgetCny,
      approvedBudgetCny: row.approved_budget != null ? r2(num(row.approved_budget)) : null,
      rawApprovedBudget: optNum(row.approved_budget),
      budgetReviewStatus: optStr(row.budget_review_status) ?? matchedBudget?.status ?? null,
      rawBudgetReviewStatus: optStr(row.budget_review_status),
      actualCollectionCny,
      inTransitCollectionCny,
      actualSpendCny,
      spendBreakdown: {
        procurement,
        outsource,
        rdManhour,
        outputVat,
        reimbursement,
        officeAmort,
        taxAndAmort: r2(outputVat + officeAmort),
        labor,
        other,
      },
      advanceGapCny,
      budgetBurnPct,
      archiveDate,
      kickoffDate,
      acceptanceDate,
      milestoneName: optStr(row.current_milestone),
      milestoneDate,
      parentProjectId: optStr(row.parent_project_id),
      ganttStart,
      ganttEnd,
      isEstimatedDate,
      dataOrigin: rowOrigin,
    });
  }

  const amMap = new Map<
    string,
    {
      id: string;
      userId: string | null;
      name: string;
      departmentKey: DepartmentKey;
      departmentName: string;
      l1DeptId: string | null;
      l1DeptName: string | null;
      l2DeptId: string | null;
      l2DeptName: string | null;
      l3DeptId: string | null;
      l3DeptName: string | null;
      orgUnitId?: string | null;
      orgUnitName?: string | null;
      orgPath?: string | null;
      orgPathIds?: readonly string[];
      orgNodeIds?: readonly string[];
      rows: AccountManagerMonthlyMetric[];
      dataOrigin: DataOrigin;
    }
  >();

  for (let idx = 0; idx < (input.accountManagers ?? []).length; idx += 1) {
    const row = input.accountManagers![idx]!;
    const deptInfo = resolveKeyAndMeta(row.dept_key ?? row.l1_dept_id, row.dept_name || row.l1_dept_name, false);
    const deptKey = deptInfo.key === 'rd_period_pool' ? 'unknown' : deptInfo.key;
    const explicitAmUserId = optStr(row.account_manager_id);
    const amId = explicitAmUserId || str(row.account_manager_name) || `am_${idx}`;
    const amName = str(row.account_manager_name) || amId;
    const groupKey = `${deptKey}::${amId}`;
    const rowOrigin: DataOrigin = row.is_demo_data === true ? 'simulated' : row.is_demo_data === false ? 'real' : defaultOrigin;
    const amL1DisplayName = optStr(row.l1_dept_name) ?? (str(row.dept_name) || deptInfo.labelZh);
    const amFoldedOrg = foldSubOrgLevels(
      deptKey,
      amL1DisplayName,
      optStr(row.owner_l2_dept_id) ?? optStr(row.l2_dept_id),
      optStr(row.owner_l2_dept_name) ?? optStr(row.l2_dept_name),
      optStr(row.l3_dept_id),
      optStr(row.l3_dept_name),
    );
    const { l2Id, l2Name, l3Id, l3Name } = amFoldedOrg;

    const amOrgFields = extractNormalizedOrgFields(row, {
      unitId: l3Id ?? l2Id ?? optStr(row.l1_dept_id) ?? deptKey,
      unitName: l3Name ?? l2Name ?? amL1DisplayName,
      l1Key: deptKey,
      l1Name: amL1DisplayName,
      l2Name,
      l3Name,
      nodeIds: [deptKey, optStr(row.l1_dept_id), l2Id, l3Id],
    });
    const existing = amMap.get(groupKey) ?? {
      id: amId,
      userId: explicitAmUserId,
      name: amName,
      departmentKey: deptKey,
      departmentName: str(row.dept_name) || str(row.l1_dept_name) || deptInfo.labelZh,
      l1DeptId: optStr(row.l1_dept_id),
      l1DeptName: amL1DisplayName,
      l2DeptId: l2Id,
      l2DeptName: l2Name,
      l3DeptId: l3Id,
      l3DeptName: l3Name,
      ...amOrgFields,
      rows: [],
      dataOrigin: rowOrigin,
    };
    if (!existing.userId && explicitAmUserId) existing.userId = explicitAmUserId;

    const actualColl = r2(num(row.actual_collection_amount));
    const outflow = r2(num(row.outflow_amount));
    const netContrib =
      row.net_contribution_amount != null
        ? r2(num(row.net_contribution_amount))
        : r2(actualColl - outflow);

    existing.rows.push({
      month: str(row.biz_month),
      projectCount: Math.max(0, Math.round(num(row.project_count))),
      signedContractCny: r2(num(row.signed_contract_amount)),
      actualCollectionCny: actualColl,
      outflowCny: outflow,
      netContributionCny: netContrib,
      highRiskProjects: Math.max(0, Math.round(num(row.high_risk_projects))),
    });
    amMap.set(groupKey, existing);
  }

  const accountManagers: AccountManagerMetric[] = Array.from(amMap.values()).map((entry) => {
    const monthlyMetrics = [...entry.rows].sort((a, b) => a.month.localeCompare(b.month));
    const latest = monthlyMetrics[monthlyMetrics.length - 1];
    const actualCollectionCny = r2(monthlyMetrics.reduce((s, m) => s + m.actualCollectionCny, 0));
    const outflowCny = r2(monthlyMetrics.reduce((s, m) => s + m.outflowCny, 0));
    const netContributionCny = r2(monthlyMetrics.reduce((s, m) => s + m.netContributionCny, 0));
    const projectCount = latest?.projectCount ?? 0;
    const signedContractCny = latest?.signedContractCny ?? 0;
    const highRiskProjects = latest?.highRiskProjects ?? 0;

    return {
      id: entry.id,
      userId: entry.userId,
      name: entry.name,
      departmentKey: entry.departmentKey,
      departmentName: entry.departmentName,
      l1DeptId: entry.l1DeptId,
      l1DeptName: entry.l1DeptName,
      l2DeptId: entry.l2DeptId,
      l2DeptName: entry.l2DeptName,
      l3DeptId: entry.l3DeptId,
      l3DeptName: entry.l3DeptName,
      ...(entry.orgUnitId ? { orgUnitId: entry.orgUnitId } : {}),
      ...(entry.orgUnitName ? { orgUnitName: entry.orgUnitName } : {}),
      ...(entry.orgPath ? { orgPath: entry.orgPath } : {}),
      ...(entry.orgPathIds ? { orgPathIds: entry.orgPathIds } : {}),
      ...(entry.orgNodeIds ? { orgNodeIds: entry.orgNodeIds } : {}),
      bizMonths: monthlyMetrics.map((m) => m.month),
      latestMonth: latest?.month ?? '',
      projectCount,
      signedContractCny,
      actualCollectionCny,
      outflowCny,
      netContributionCny,
      highRiskProjects,
      monthlyMetrics,
      roleTitle: '客户经理',
      city: '',
      subDepartment: (() => {
        const subSegs = (entry.orgPath ?? '')
          .split('/')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(1);
        if (subSegs.length > 0) {
          return subSegs.join(' / ');
        }
        return entry.l2DeptName && entry.l3DeptName
          ? `${entry.l2DeptName} / ${entry.l3DeptName}`
          : entry.l2DeptName || entry.departmentName;
      })(),
      tenureYears: 0,
      status: 'active',
      annualRevenueTargetCny: signedContractCny,
      clientCount: projectCount,
      invoicedArCny: actualCollectionCny,
      bidPrepAmountCny: 0,
      bidPendingSignAmountCny: 0,
      monthlyTravelDays: Array.from({ length: 12 }, () => 0),
      ytdTravelDays: 0,
      dataOrigin: entry.dataOrigin,
    };
  });

  const dailyCashflowSummary: DailyCashflowSummaryRow[] = [];
  for (let idx = 0; idx < (input.dailyCashflowSummary ?? []).length; idx += 1) {
    const row = input.dailyCashflowSummary![idx]!;
    const rawDir = str(row.direction).toLowerCase();
    const direction: CashflowDirection =
      rawDir === 'inflow'
        ? 'inflow'
        : rawDir === 'in_transit'
          ? 'in_transit'
          : 'outflow';
    const isPeriod = Boolean(row.is_period_expense);
    const deptInfo = resolveKeyAndMeta(
      row.dept_key ?? row.l1_dept_id,
      row.attribution_dept || row.l1_dept_name,
      isPeriod || str(row.dept_key) === 'rd_period_pool',
    );
    const bizDate = str(row.biz_date);
    const bizMonth = str(row.biz_month) || (bizDate.length >= 7 ? bizDate.slice(0, 7) : '');
    const categoryKey = resolveCategory(undefined, row.category_key, direction);
    const rowOrigin: DataOrigin =
      row.is_demo_data === true
        ? 'simulated'
        : row.is_demo_data === false
          ? 'real'
          : defaultOrigin;
    const dailyL1DisplayName =
      optStr(row.l1_dept_name) ?? (str(row.attribution_dept) || deptInfo.labelZh);
    const dailyFoldedOrg = foldSubOrgLevels(
      deptInfo.key,
      dailyL1DisplayName,
      optStr(row.l2_dept_id),
      optStr(row.l2_dept_name),
      optStr(row.l3_dept_id),
      optStr(row.l3_dept_name),
    );
    const { l2Id, l2Name, l3Id, l3Name } = dailyFoldedOrg;

    dailyCashflowSummary.push({
      bizDate,
      bizMonth,
      departmentKey: deptInfo.key,
      attributionDept: str(row.attribution_dept) || str(row.l1_dept_name) || deptInfo.labelZh,
      l1DeptId: optStr(row.l1_dept_id),
      l1DeptName: dailyL1DisplayName,
      l2DeptId: l2Id,
      l2DeptName: l2Name,
      l3DeptId: l3Id,
      l3DeptName: l3Name,
      ...extractNormalizedOrgFields(row, {
        unitId: l3Id ?? l2Id ?? optStr(row.l1_dept_id) ?? deptInfo.key,
        unitName: l3Name ?? l2Name ?? dailyL1DisplayName,
        l1Key: deptInfo.key,
        l1Name: dailyL1DisplayName,
        l2Name,
        l3Name,
        nodeIds: [deptInfo.key, optStr(row.l1_dept_id), l2Id, l3Id],
      }),
      direction,
      categoryKey,
      isPeriodExpense: isPeriod,
      amountCny: r2(num(row.amount_cny)),
      recordCount: Math.max(0, Math.round(num(row.record_count))),
      dataOrigin: rowOrigin,
    });
  }

  const monthsSet = new Set<string>(taxonomy?.temporal?.availableMonths ?? []);
  const datesSet = new Set<string>(taxonomy?.temporal?.availableDates ?? []);

  for (const row of input.monthlyCube ?? []) {
    if (str(row.biz_month)) monthsSet.add(str(row.biz_month));
  }
  for (const row of input.deptMonthlySummary ?? []) {
    if (str(row.biz_month)) monthsSet.add(str(row.biz_month));
  }
  for (const row of dailyCashflowSummary) {
    if (row.bizMonth) monthsSet.add(row.bizMonth);
    if (row.bizDate) datesSet.add(row.bizDate);
  }
  for (const rec of records) {
    if (rec.month) monthsSet.add(rec.month);
    if (rec.date) datesSet.add(rec.date);
  }
  for (const am of accountManagers) {
    for (const m of am.bizMonths) {
      if (m) monthsSet.add(m);
    }
  }
  for (const ms of input.calendarMilestones ?? []) {
    const dt = str(ms.event_date);
    if (dt) {
      datesSet.add(dt);
      if (dt.length >= 7) monthsSet.add(dt.slice(0, 7));
    }
  }

  const availableMonths = Array.from(monthsSet).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const availableDates = Array.from(datesSet).filter(Boolean).sort((a, b) => a.localeCompare(b));

  const currentMonth =
    taxonomy?.temporal?.latestMonth ??
    availableMonths[availableMonths.length - 1] ??
    '';
  const priorMonthIdx = availableMonths.indexOf(currentMonth) - 1;
  const priorMonth =
    priorMonthIdx >= 0
      ? availableMonths[priorMonthIdx]!
      : availableMonths.length >= 2
        ? availableMonths[availableMonths.length - 2]!
        : '';
  const latestBusinessDay =
    taxonomy?.temporal?.latestBizDate ??
    availableDates[availableDates.length - 1] ??
    '';
  const snapshotDate = latestBusinessDay || (currentMonth ? `${currentMonth}-01` : '');

  const cubeByDeptMonth = new Map<string, LakehouseMonthlyCubeRow>();
  const summaryByDeptMonth = new Map<string, LakehouseDeptMonthlySummaryRow>();
  const periodPoolCubeByMonth = new Map<string, number>();

  for (const row of input.monthlyCube ?? []) {
    const deptInfo = resolveKeyAndMeta(row.attribution_dept_key, row.attribution_dept, false);
    const m = str(row.biz_month);
    if (!m) continue;
    if (deptInfo.key === 'rd_period_pool') {
      periodPoolCubeByMonth.set(m, r2((periodPoolCubeByMonth.get(m) ?? 0) + num(row.total_outflow)));
      continue;
    }
    cubeByDeptMonth.set(`${deptInfo.key}::${m}`, row);
  }

  for (const row of input.deptMonthlySummary ?? []) {
    const deptInfo = resolveKeyAndMeta(row.attribution_dept_key, row.attribution_dept, false);
    const m = str(row.biz_month);
    if (!m || deptInfo.key === 'rd_period_pool') continue;
    summaryByDeptMonth.set(`${deptInfo.key}::${m}`, row);
  }

  const recAggByDeptMonth = new Map<
    string,
    {
      inflow: number;
      outflow: number;
      inTransit: number;
      periodExp: number;
      periodCount: number;
      txCount: number;
      byCategory: Record<SpendCategoryKey, number>;
    }
  >();
  const todayAggByDept = new Map<
    string,
    { inflow: number; outflow: number; count: number }
  >();

  let rdPoolPeriodExpenseTotal = 0;
  let rdPoolPeriodExpenseCount = 0;

  const hasDailyCashflowSummarySlice =
    input.hasDailyCashflowSummarySlice === true || dailyCashflowSummary.length > 0;

  if (hasDailyCashflowSummarySlice) {
    for (const row of dailyCashflowSummary) {
      if (row.isPeriodExpense) {
        if (row.departmentKey === 'rd_period_pool') {
          rdPoolPeriodExpenseTotal = r2(rdPoolPeriodExpenseTotal + row.amountCny);
          rdPoolPeriodExpenseCount += row.recordCount;
        } else {
          const k = `${row.departmentKey}::${row.bizMonth}`;
          const slot = recAggByDeptMonth.get(k) ?? {
            inflow: 0,
            outflow: 0,
            inTransit: 0,
            periodExp: 0,
            periodCount: 0,
            txCount: 0,
            byCategory: createEmptyByCategory(),
          };
          slot.periodExp = r2(slot.periodExp + row.amountCny);
          slot.periodCount += row.recordCount;
          recAggByDeptMonth.set(k, slot);
        }
        continue;
      }

      if (row.departmentKey === 'rd_period_pool') continue;

      const k = `${row.departmentKey}::${row.bizMonth}`;
      const slot = recAggByDeptMonth.get(k) ?? {
        inflow: 0,
        outflow: 0,
        inTransit: 0,
        periodExp: 0,
        periodCount: 0,
        txCount: 0,
        byCategory: createEmptyByCategory(),
      };
      slot.txCount += row.recordCount;
      if (row.direction === 'inflow') {
        slot.inflow = r2(slot.inflow + row.amountCny);
        slot.byCategory[row.categoryKey] = r2((slot.byCategory[row.categoryKey] ?? 0) + row.amountCny);
      } else if (row.direction === 'outflow') {
        slot.outflow = r2(slot.outflow + row.amountCny);
        slot.byCategory[row.categoryKey] = r2((slot.byCategory[row.categoryKey] ?? 0) + row.amountCny);
      } else if (row.direction === 'in_transit') {
        slot.inTransit = r2(slot.inTransit + row.amountCny);
        slot.byCategory[row.categoryKey] = r2((slot.byCategory[row.categoryKey] ?? 0) + row.amountCny);
      }
      recAggByDeptMonth.set(k, slot);

      if (latestBusinessDay && row.bizDate === latestBusinessDay && row.direction !== 'in_transit') {
        const tSlot = todayAggByDept.get(row.departmentKey) ?? { inflow: 0, outflow: 0, count: 0 };
        if (row.direction === 'inflow') tSlot.inflow = r2(tSlot.inflow + row.amountCny);
        else if (row.direction === 'outflow') tSlot.outflow = r2(tSlot.outflow + row.amountCny);
        tSlot.count += row.recordCount;
        todayAggByDept.set(row.departmentKey, tSlot);
      }
    }
  } else {
    for (const rec of records) {
      if (rec.isPeriodExpense) {
        if (rec.departmentKey === 'rd_period_pool') {
          rdPoolPeriodExpenseTotal = r2(rdPoolPeriodExpenseTotal + rec.amountCny);
          rdPoolPeriodExpenseCount += 1;
        } else {
          const k = `${rec.departmentKey}::${rec.month}`;
          const slot = recAggByDeptMonth.get(k) ?? {
            inflow: 0,
            outflow: 0,
            inTransit: 0,
            periodExp: 0,
            periodCount: 0,
            txCount: 0,
            byCategory: createEmptyByCategory(),
          };
          slot.periodExp = r2(slot.periodExp + rec.amountCny);
          slot.periodCount += 1;
          recAggByDeptMonth.set(k, slot);
        }
        continue;
      }

      if (rec.departmentKey === 'rd_period_pool') continue;

      const k = `${rec.departmentKey}::${rec.month}`;
      const slot = recAggByDeptMonth.get(k) ?? {
        inflow: 0,
        outflow: 0,
        inTransit: 0,
        periodExp: 0,
        periodCount: 0,
        txCount: 0,
        byCategory: createEmptyByCategory(),
      };
      slot.txCount += 1;
      if (rec.direction === 'inflow') {
        slot.inflow = r2(slot.inflow + rec.amountCny);
        slot.byCategory[rec.categoryKey] = r2((slot.byCategory[rec.categoryKey] ?? 0) + rec.amountCny);
      } else if (rec.direction === 'outflow') {
        slot.outflow = r2(slot.outflow + rec.amountCny);
        slot.byCategory[rec.categoryKey] = r2((slot.byCategory[rec.categoryKey] ?? 0) + rec.amountCny);
      } else if (rec.direction === 'in_transit') {
        slot.inTransit = r2(slot.inTransit + rec.amountCny);
        slot.byCategory[rec.categoryKey] = r2((slot.byCategory[rec.categoryKey] ?? 0) + rec.amountCny);
      }
      recAggByDeptMonth.set(k, slot);

      if (latestBusinessDay && rec.date === latestBusinessDay && rec.direction !== 'in_transit') {
        const tSlot = todayAggByDept.get(rec.departmentKey) ?? { inflow: 0, outflow: 0, count: 0 };
        if (rec.direction === 'inflow') tSlot.inflow = r2(tSlot.inflow + rec.amountCny);
        else if (rec.direction === 'outflow') tSlot.outflow = r2(tSlot.outflow + rec.amountCny);
        tSlot.count += 1;
        todayAggByDept.set(rec.departmentKey, tSlot);
      }
    }
  }

  const businessUnitEntries = Array.from(orderedEntries.values()).filter(
    (entry) => entry.kind !== 'rd_source_org' && entry.kind !== 'period_expense_pool',
  );

  const departments: DepartmentSummary[] = businessUnitEntries.map((entry) => {
    let ytdCollectionCny = 0;
    let ytdInTransitCny = 0;
    let ytdSpendCny = 0;
    let ytdPeriodExpenseExcludedCny = 0;
    let ytdPeriodExpenseCount = 0;
    let txCount = 0;
    let currentMonthCollectionCny = 0;
    let currentMonthSpendCny = 0;
    let currentMonthNetCashflowCny = 0;
    let currentMonthPlannedCollectionCny = 0;

    const monthly: DepartmentMonthlyMetric[] = availableMonths.map((ym) => {
      const key = `${entry.key}::${ym}`;
      const cube = cubeByDeptMonth.get(key);
      const summary = summaryByDeptMonth.get(key);
      const recAgg = recAggByDeptMonth.get(key);

      const sourceSlice = cube ?? summary;
      const collectionCny = r2(
        sourceSlice ? num(sourceSlice.coll_actual) : (recAgg?.inflow ?? 0),
      );
      const spendCny = r2(
        sourceSlice ? num(sourceSlice.total_outflow) : (recAgg?.outflow ?? 0),
      );
      const netCashflowCny = r2(
        sourceSlice?.net_cashflow != null ? num(sourceSlice.net_cashflow) : collectionCny - spendCny,
      );
      const plannedYear = r2(num(summary?.coll_planned_year));
      const inTransitCny = recAgg && recAgg.inTransit > 0 ? recAgg.inTransit : plannedYear;
      const periodExp = recAgg?.periodExp ?? 0;

      const byCategory = createEmptyByCategory();
      const sourceHasExpLabor =
        !sourceSlice || Object.prototype.hasOwnProperty.call(sourceSlice, 'exp_labor');
      const canUseRecAgg = Boolean(
        recAgg &&
          recAgg.txCount > 0 &&
          (!sourceSlice ||
            (Math.abs(recAgg.outflow - spendCny) <= 0.05 &&
              Math.abs(recAgg.inflow - collectionCny) <= 0.05)),
      );
      if (canUseRecAgg) {
        Object.assign(byCategory, recAgg!.byCategory);
        if (!sourceHasExpLabor) {
          const redactedLabor = r2((byCategory.labor ?? 0) + (byCategory.severance ?? 0));
          if (redactedLabor > 0) {
            byCategory.labor = 0;
            byCategory.severance = 0;
            byCategory.corp_advance_other = r2((byCategory.corp_advance_other ?? 0) + redactedLabor);
          }
        }
      } else if (sourceSlice) {
        byCategory.actual_collection = collectionCny;
        byCategory.planned_collection = plannedYear;
        byCategory.labor = sourceHasExpLabor ? r2(num(sourceSlice.exp_labor)) : 0;
        byCategory.employee_reimb = r2(num(sourceSlice.exp_reimb));
        byCategory.project_procurement = r2(num(sourceSlice.exp_proc));
        byCategory.outsource_cn_q2plus = r2(num(sourceSlice.exp_outsource));
        byCategory.output_vat = r2(num(sourceSlice.exp_tax_amort));
      }

      ytdCollectionCny = r2(ytdCollectionCny + collectionCny);
      ytdSpendCny = r2(ytdSpendCny + spendCny);
      ytdInTransitCny = r2(ytdInTransitCny + inTransitCny);
      ytdPeriodExpenseExcludedCny = r2(ytdPeriodExpenseExcludedCny + periodExp);
      ytdPeriodExpenseCount += recAgg?.periodCount ?? 0;
      txCount += recAgg?.txCount ?? 0;

      if (ym === currentMonth) {
        currentMonthCollectionCny = collectionCny;
        currentMonthSpendCny = spendCny;
        currentMonthNetCashflowCny = netCashflowCny;
        currentMonthPlannedCollectionCny = plannedYear;
      }

      return {
        month: ym,
        collectionCny,
        inTransitCny,
        spendCny,
        netCashflowCny,
        periodExpenseExcludedCny: periodExp,
        forecastLaborDailyCny: 0,
        byCategory,
      };
    });

    const todaySlot = todayAggByDept.get(entry.key) ?? { inflow: 0, outflow: 0, count: 0 };

    return {
      departmentKey: entry.key,
      nameZh: entry.labelZh,
      nameEn: entry.labelEn,
      parentOrgZh: entry.parentOrgZh,
      parentOrgEn: entry.parentOrgEn,
      dataOrigin: defaultOrigin,
      ytdCollectionCny,
      ytdInTransitCny,
      ytdSpendCny,
      ytdNetCashflowCny: r2(ytdCollectionCny - ytdSpendCny),
      ytdPeriodExpenseExcludedCny,
      ytdPeriodExpenseCount,
      currentMonthCollectionCny,
      currentMonthSpendCny,
      currentMonthNetCashflowCny,
      currentMonthPlannedCollectionCny,
      novCollectionCny: currentMonthCollectionCny,
      novSpendCny: currentMonthSpendCny,
      novNetCashflowCny: currentMonthNetCashflowCny,
      novDailyLaborForecastCny: 0,
      todayCollectionCny: todaySlot.inflow,
      todaySpendCny: todaySlot.outflow,
      todayNetCashflowCny: r2(todaySlot.inflow - todaySlot.outflow),
      todayTxCount: todaySlot.count,
      txCount,
      monthly,
    };
  });

  const calendarEvents: CalendarNodeEvent[] = [];
  const projectById = new Map<string, ProjectItem>();
  for (const p of projects) {
    projectById.set(p.projectId, p);
  }

  for (const rec of records) {
    if (!rec.date || rec.isPeriodExpense) continue;
    const deptKey = rec.departmentKey === 'rd_period_pool' ? 'all' : rec.departmentKey;
    if (rec.direction === 'inflow') {
      calendarEvents.push({
        id: `ev_coll_${rec.id}`,
        date: rec.date,
        month: rec.month || rec.date.slice(0, 7),
        type: 'collection_actual',
        titleZh: `${rec.projectName || rec.counterparty || '回款到账'}`,
        titleEn: `${rec.projectName || rec.counterparty || 'Receipt Cleared'}`,
        subtitleZh: rec.subCategory,
        subtitleEn: rec.subCategory,
        departmentKey: deptKey,
        contractNo: rec.contractNo,
        amountCny: rec.amountCny,
        riskKey: rec.riskKey,
        commitFlag: rec.commitFlag,
        drilldownFilters: {
          date: rec.date,
          direction: 'inflow',
          ...(rec.contractNo ? { contractNo: rec.contractNo } : {}),
        },
        dataOrigin: rec.dataOrigin,
      });
    } else if (rec.direction === 'in_transit') {
      calendarEvents.push({
        id: `ev_ar_${rec.id}`,
        date: rec.date,
        month: rec.month || rec.date.slice(0, 7),
        type: 'collection_due',
        titleZh: `${rec.projectName || rec.counterparty || '在途回款'}`,
        titleEn: `${rec.projectName || rec.counterparty || 'Planned AR'}`,
        subtitleZh: rec.riskLabel ?? rec.statusKey,
        subtitleEn: rec.riskLabel ?? rec.statusKey,
        departmentKey: deptKey,
        contractNo: rec.contractNo,
        amountCny: rec.amountCny,
        riskKey: rec.riskKey,
        commitFlag: rec.commitFlag,
        drilldownFilters: {
          direction: 'in_transit',
          ...(rec.contractNo ? { contractNo: rec.contractNo } : {}),
        },
        dataOrigin: rec.dataOrigin,
      });
    } else if (rec.direction === 'outflow' && rec.amountCny >= 50000) {
      calendarEvents.push({
        id: `ev_exp_${rec.id}`,
        date: rec.date,
        month: rec.month || rec.date.slice(0, 7),
        type: 'spend_major',
        titleZh: `${rec.subCategory}${rec.projectName ? ` · ${rec.projectName}` : ''}`,
        titleEn: `${rec.subCategory}${rec.projectName ? ` · ${rec.projectName}` : ''}`,
        subtitleZh: rec.attributionDept,
        subtitleEn: rec.attributionDept,
        departmentKey: deptKey,
        contractNo: rec.contractNo,
        amountCny: rec.amountCny,
        drilldownFilters: {
          date: rec.date,
          direction: 'outflow',
          ...(rec.contractNo ? { contractNo: rec.contractNo } : {}),
        },
        dataOrigin: rec.dataOrigin,
      });
    }
  }

  for (let idx = 0; idx < (input.calendarMilestones ?? []).length; idx += 1) {
    const ms = input.calendarMilestones![idx]!;
    const dt = str(ms.event_date);
    if (!dt) continue;
    const deptInfo = resolveKeyAndMeta(ms.dept_key, ms.dept_name, false);
    const proj = str(ms.project_id) ? projectById.get(str(ms.project_id)) : undefined;
    const msName = str(ms.milestone) || '里程碑节点';
    const fromZh = optStr(ms.from_status);
    const toZh = optStr(ms.to_status);
    const fromEn = optStr(ms.from_status_en);
    const toEn = optStr(ms.to_status_en);
    calendarEvents.push({
      id: `ev_ms_${idx}_${proj?.contractNo ?? str(ms.project_id)}`,
      date: dt,
      month: dt.slice(0, 7),
      type: 'project_milestone',
      titleZh: proj ? `${proj.name} · ${msName}` : msName,
      titleEn: proj ? `${proj.name} · ${msName}` : msName,
      subtitleZh: fromZh && toZh ? `${fromZh} → ${toZh}` : msName,
      subtitleEn: fromEn && toEn ? `${fromEn} → ${toEn}` : msName,
      previousStatusZh: fromZh,
      nextStatusZh: toZh,
      previousStatusEn: fromEn,
      nextStatusEn: toEn,
      departmentKey: deptInfo.key === 'rd_period_pool' ? 'all' : deptInfo.key,
      contractNo: proj?.contractNo ?? null,
      amountCny: proj?.contractAmountCny ?? null,
      dataOrigin: ms.is_demo_data ? 'simulated' : defaultOrigin,
    });
  }

  for (const br of budgetReviews) {
    if (!br.reviewedDate) continue;
    calendarEvents.push({
      id: `ev_br_${br.id}`,
      date: br.reviewedDate,
      month: br.reviewedDate.slice(0, 7),
      type: 'budget_review',
      titleZh: `${br.projectName || br.contractNo} (${br.status})`,
      titleEn: `${br.projectName || br.contractNo} (${br.status})`,
      subtitleZh: br.reviewer,
      subtitleEn: br.reviewer,
      departmentKey: br.departmentKey,
      contractNo: br.contractNo,
      amountCny: br.approvedBudgetCny,
      dataOrigin: br.dataOrigin,
    });
  }

  const totalPeriodPoolFromCube = r2(
    Array.from(periodPoolCubeByMonth.values()).reduce((s, v) => s + v, 0),
  );
  const totalPeriodExp =
    rdPoolPeriodExpenseTotal > 0 ? rdPoolPeriodExpenseTotal : totalPeriodPoolFromCube;
  const realCount = records.filter((r) => r.dataOrigin === 'real').length;
  const simCount = records.filter((r) => r.dataOrigin === 'simulated').length;

  return {
    meta: {
      isDemoData,
      dataVersion: input.dataVersion ?? taxonomy?.dataVersion ?? null,
      publishedAt: input.publishedAt ?? taxonomy?.generatedAt ?? null,
      sourceMode: input.sourceMode ?? taxonomy?.sourceMode ?? null,
      availableMonths,
      availableDates,
      taxonomy,
      snapshotDate,
      currentMonth,
      priorMonth,
      latestBusinessDay,
      hasDailyCashflowSummarySlice,
      cadence: {
        pullTime: '19:00',
        switchTime: '19:00',
        reportTime: '19:00',
        fallbackWindowMinutes: 30,
      },
      reconciliation: {
        channelYtdCollectionCny: r2(departments.reduce((s, d) => s + d.ytdCollectionCny, 0)),
        channelYtdCollectionSummaryCny: r2(departments.reduce((s, d) => s + d.ytdCollectionCny, 0)),
        channelYtdSpendCny: r2(departments.reduce((s, d) => s + d.ytdSpendCny, 0)),
        channelYtdNetCashflowCny: r2(departments.reduce((s, d) => s + d.ytdNetCashflowCny, 0)),
        channelYtdInTransitCny: r2(departments.reduce((s, d) => s + d.ytdInTransitCny, 0)),
        channelPeriodExpenseCount: rdPoolPeriodExpenseCount,
        channelPeriodExpenseCny: totalPeriodExp,
        channelExcludedYixinCny: 0,
        realRecordCount: realCount,
        simulatedRecordCount: simCount,
        projectCount: projects.length,
        budgetReviewCount: budgetReviews.length,
        accountManagerCount: accountManagers.length,
      },
    },
    departments,
    records,
    dailyCashflowSummary,
    projects,
    budgetReviews,
    accountManagers,
    calendarEvents,
  };
}
