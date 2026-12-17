import type { SavedViewRecord } from '@local-bi/contracts';
import type {
  Agg,
  Lane,
  PivotChip,
  PivotExclusions,
  PivotLayout,
} from '@local-bi/ui-kit/arc/blocks';
import {
  isComparisonFilterOperator,
  isOrgFilterOperator,
  type ActiveFilterCondition,
  type FilterOperator,
} from '@local-bi/ui-kit/filters';

export type PivotTableId =
  | 'budget_reviews'
  | 'projects'
  | 'collections'
  | 'expenses'
  | 'account_managers'
  | 'dept_monthly_summary';

export type PivotTableIdLike = PivotTableId | (string & {});

export interface PivotTableMeta {
  readonly id: PivotTableId;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly titleZh: string;
  readonly titleEn: string;
}

export const PIVOT_TABLE_ORDER: readonly PivotTableId[] = [
  'budget_reviews',
  'projects',
  'collections',
  'expenses',
  'account_managers',
  'dept_monthly_summary',
];

export const PIVOT_TABLES: readonly PivotTableMeta[] = [
  {
    id: 'budget_reviews',
    labelZh: '预算评审',
    labelEn: 'Budget Reviews',
    titleZh: '预算评审透视',
    titleEn: 'Budget Reviews Pivot',
  },
  {
    id: 'projects',
    labelZh: '项目台账',
    labelEn: 'Projects',
    titleZh: '项目台账透视',
    titleEn: 'Projects Pivot',
  },
  {
    id: 'collections',
    labelZh: '回款流水',
    labelEn: 'Collections',
    titleZh: '回款流水透视',
    titleEn: 'Collections Pivot',
  },
  {
    id: 'expenses',
    labelZh: '支出占用流水',
    labelEn: 'Expenses',
    titleZh: '支出占用流水透视',
    titleEn: 'Expenses Pivot',
  },
  {
    id: 'account_managers',
    labelZh: '客户经理效能',
    labelEn: 'Account Managers',
    titleZh: '客户经理效能透视',
    titleEn: 'Account Managers Pivot',
  },
  {
    id: 'dept_monthly_summary',
    labelZh: '部门月度汇总核对',
    labelEn: 'Dept Monthly Summary',
    titleZh: '部门月度汇总核对透视',
    titleEn: 'Dept Monthly Summary Pivot',
  },
];

export const EMPTY_PIVOT_LAYOUT: PivotLayout = {
  filters: [],
  columns: [],
  rows: [],
  values: [],
};

export interface PivotExclusionContext {
  readonly inflowLabel: string;
  readonly outflowLabel: string;
  readonly inTransitLabel: string;
}

export interface PivotBuiltInView {
  readonly id: string;
  readonly tableId: PivotTableId;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly builtIn: true;
  readonly layout: PivotLayout;
  readonly conditions?: readonly ActiveFilterCondition[];
  readonly getExclusions?: (ctx: PivotExclusionContext) => PivotExclusions;
}

export interface PivotCustomView {
  readonly id: string;
  readonly tableId: PivotTableIdLike;
  readonly name: string;
  readonly builtIn: false;
  readonly layout: PivotLayout;
  readonly exclusions?: PivotExclusions;
  readonly conditions?: ActiveFilterCondition[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type PivotView = PivotBuiltInView | PivotCustomView;

export const PIVOT_BUILTIN_VIEWS: readonly PivotBuiltInView[] = [
  {
    id: 'br-dept-status',
    tableId: 'budget_reviews',
    labelZh: '部门 × 评审状态汇总',
    labelEn: 'Dept × Review Status',
    builtIn: true,
    layout: {
      filters: [],
      columns: [{ id: 'c-br-status', field: 'reviewStatus' }],
      rows: [{ id: 'r-br-dept', field: 'department' }],
      values: [
        { id: 'v-br-budget', field: 'approvedBudget', agg: 'sum', heat: true },
        { id: 'v-br-cnt', field: 'reviewId', agg: 'count' },
      ],
    },
  },
  {
    id: 'br-reviewer-month',
    tableId: 'budget_reviews',
    labelZh: '评审人 × 月度核定预算',
    labelEn: 'Reviewer × Monthly Budget',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-br-status', field: 'reviewStatus' }],
      columns: [{ id: 'c-br-month', field: 'month' }],
      rows: [{ id: 'r-br-reviewer', field: 'reviewer' }],
      values: [
        { id: 'v-br-budget2', field: 'approvedBudget', agg: 'sum', heat: true },
        { id: 'v-br-cnt2', field: 'reviewId', agg: 'count' },
      ],
    },
  },

  {
    id: 'project-collection-margin',
    tableId: 'projects',
    labelZh: '项目回款与垫资敞口',
    labelEn: 'Project Collections & Exposure',
    builtIn: true,
    layout: {
      filters: [
        { id: 'f-dept', field: 'department' },
        { id: 'f-budget-review', field: 'budgetReviewStatus' },
      ],
      columns: [{ id: 'c-contract-status', field: 'contractStatus' }],
      rows: [
        { id: 'r-stage', field: 'projectStage' },
        { id: 'r-project', field: 'project' },
      ],
      values: [
        { id: 'v-contract', field: 'contractAmount', agg: 'sum' },
        { id: 'v-collected', field: 'actualCollection', agg: 'sum' },
        { id: 'v-spend', field: 'actualSpend', agg: 'sum' },
        { id: 'v-gap', field: 'advanceGap', agg: 'sum', heat: true },
      ],
    },
  },
  {
    id: 'pm-delivery-burn',
    tableId: 'projects',
    labelZh: '交付经理与预算消耗',
    labelEn: 'PM Delivery & Budget Burn',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-sales-owner', field: 'salesOwner' }],
      columns: [{ id: 'c-stage', field: 'projectStage' }],
      rows: [{ id: 'r-pm', field: 'pm' }],
      values: [
        { id: 'v-count', field: 'contractNo', agg: 'distinct' },
        { id: 'v-budget', field: 'budget', agg: 'sum' },
        { id: 'v-spend', field: 'actualSpend', agg: 'sum', heat: true },
        { id: 'v-burn', field: 'budgetBurnPct', agg: 'average' },
      ],
    },
  },

  {
    id: 'coll-dept-month',
    tableId: 'collections',
    labelZh: '部门 × 月度回款矩阵',
    labelEn: 'Dept × Monthly Collections',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-coll-status', field: 'status' }],
      columns: [{ id: 'c-coll-dept', field: 'department' }],
      rows: [
        { id: 'r-coll-q', field: 'quarter' },
        { id: 'r-coll-m', field: 'month' },
      ],
      values: [
        { id: 'v-coll-actual', field: 'actualCollectionAmount', agg: 'sum', heat: true },
        { id: 'v-coll-transit', field: 'inTransitAmount', agg: 'sum' },
        { id: 'v-coll-cnt', field: 'recordId', agg: 'count' },
      ],
    },
  },
  {
    id: 'coll-in-transit-risk',
    tableId: 'collections',
    labelZh: '在途回款风险分布',
    labelEn: 'In-Transit Risk Matrix',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-coll-dir', field: 'direction' }],
      columns: [{ id: 'c-coll-risk', field: 'risk' }],
      rows: [
        { id: 'r-coll-dept2', field: 'department' },
        { id: 'r-coll-proj', field: 'project' },
      ],
      values: [
        { id: 'v-coll-transit2', field: 'inTransitAmount', agg: 'sum', heat: true },
        { id: 'v-coll-cnt2', field: 'recordId', agg: 'count' },
      ],
    },
    getExclusions: ({ inflowLabel }) => ({ direction: [inflowLabel] }),
  },

  {
    id: 'exp-dept-category',
    tableId: 'expenses',
    labelZh: '部门 × 费用分类支出',
    labelEn: 'Dept × Cost Category Spend',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-exp-q', field: 'quarter' }],
      columns: [{ id: 'c-exp-dept', field: 'department' }],
      rows: [{ id: 'r-exp-cat', field: 'category' }],
      values: [
        { id: 'v-exp-out', field: 'outflowAmount', agg: 'sum', heat: true },
        { id: 'v-exp-cnt', field: 'recordId', agg: 'count' },
      ],
    },
  },
  {
    id: 'exp-dept-month',
    tableId: 'expenses',
    labelZh: '部门 × 月度支出趋势',
    labelEn: 'Dept × Monthly Spend',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-exp-period', field: 'periodType' }],
      columns: [{ id: 'c-exp-dept2', field: 'department' }],
      rows: [
        { id: 'r-exp-q2', field: 'quarter' },
        { id: 'r-exp-m2', field: 'month' },
      ],
      values: [
        { id: 'v-exp-out2', field: 'outflowAmount', agg: 'sum', heat: true },
        { id: 'v-exp-cnt2', field: 'recordId', agg: 'count' },
      ],
    },
  },

  {
    id: 'am-dept-contribution',
    tableId: 'account_managers',
    labelZh: '客户经理签约与净贡献',
    labelEn: 'AM Contracts & Net Contribution',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-am-month', field: 'month' }],
      columns: [{ id: 'c-am-dept', field: 'department' }],
      rows: [{ id: 'r-am-name', field: 'accountManager' }],
      values: [
        { id: 'v-am-signed', field: 'signedContract', agg: 'sum' },
        { id: 'v-am-coll', field: 'actualCollection', agg: 'sum' },
        { id: 'v-am-out', field: 'outflow', agg: 'sum' },
        { id: 'v-am-net', field: 'netContribution', agg: 'sum', heat: true },
      ],
    },
  },
  {
    id: 'am-month-trend',
    tableId: 'account_managers',
    labelZh: '月度客户经理回款趋势',
    labelEn: 'Monthly AM Collections Trend',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-am-dept', field: 'department' }],
      columns: [{ id: 'c-am-month', field: 'month' }],
      rows: [{ id: 'r-am-name2', field: 'accountManager' }],
      values: [
        { id: 'v-am-coll2', field: 'actualCollection', agg: 'sum', heat: true },
        { id: 'v-am-proj', field: 'projectCount', agg: 'average' },
      ],
    },
  },

  {
    id: 'summary-dept-month',
    tableId: 'dept_monthly_summary',
    labelZh: '部门 × 月度净现金流',
    labelEn: 'Dept × Month Net Cashflow',
    builtIn: true,
    layout: {
      filters: [{ id: 'f-sum-dir', field: 'direction' }],
      columns: [{ id: 'c-sum-dept', field: 'department' }],
      rows: [
        { id: 'r-sum-quarter', field: 'quarter' },
        { id: 'r-sum-month', field: 'month' },
      ],
      values: [
        { id: 'v-sum-inflow', field: 'inflowAmount', agg: 'sum' },
        { id: 'v-sum-outflow', field: 'outflowAmount', agg: 'sum' },
        { id: 'v-sum-net', field: 'netAmount', agg: 'sum', heat: true },
      ],
    },
  },
  {
    id: 'summary-dept-category',
    tableId: 'dept_monthly_summary',
    labelZh: '部门 × 支出结构汇总',
    labelEn: 'Dept × Spend Structure',
    builtIn: true,
    layout: {
      filters: [
        { id: 'f-sum-dir2', field: 'direction' },
        { id: 'f-sum-q2', field: 'quarter' },
      ],
      columns: [{ id: 'c-sum-dept2', field: 'department' }],
      rows: [{ id: 'r-sum-cat2', field: 'category' }],
      values: [{ id: 'v-sum-out2', field: 'outflowAmount', agg: 'sum', heat: true }],
    },
    getExclusions: ({ inflowLabel, inTransitLabel }) => ({
      direction: [inflowLabel, inTransitLabel],
    }),
  },
];

export const PIVOT_VIEWS_STORAGE_PREFIX = 'novapulse-bi:pivot-views-v1';
export const PIVOT_SAVED_VIEW_SCOPE_PREFIX = 'pivot';

export function getPivotSavedViewScope(tableId: string): string {
  const normalized = tableId.trim();
  return normalized
    ? `${PIVOT_SAVED_VIEW_SCOPE_PREFIX}:${normalized}`
    : PIVOT_SAVED_VIEW_SCOPE_PREFIX;
}

export function isPivotSavedViewScope(scope: string): boolean {
  return (
    scope === PIVOT_SAVED_VIEW_SCOPE_PREFIX ||
    scope.startsWith(`${PIVOT_SAVED_VIEW_SCOPE_PREFIX}:`)
  );
}

export function extractTableIdFromPivotScope(scope: string): string | null {
  if (!scope.startsWith(`${PIVOT_SAVED_VIEW_SCOPE_PREFIX}:`)) {
    return null;
  }
  const tableId = scope.slice(`${PIVOT_SAVED_VIEW_SCOPE_PREFIX}:`.length).trim();
  return tableId.length > 0 ? tableId : null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PIVOT_TABLE_ID_SET = new Set<string>(PIVOT_TABLE_ORDER);
const BUILTIN_VIEW_ID_SET = new Set<string>(PIVOT_BUILTIN_VIEWS.map((v) => v.id));
const VALID_AGGS = new Set<string>(['sum', 'average', 'count', 'distinct', 'percent']);
const PIVOT_LANES: readonly Lane[] = ['filters', 'columns', 'rows', 'values'];

export function isPivotTableId(value: unknown): value is PivotTableId {
  return typeof value === 'string' && PIVOT_TABLE_ID_SET.has(value);
}

function isAllowedTableId(
  value: unknown,
  allowedTableIds: ReadonlySet<string> = PIVOT_TABLE_ID_SET,
): value is string {
  return typeof value === 'string' && value.trim().length > 0 && allowedTableIds.has(value);
}

function isNonEmptyTableId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function getBuiltInViewsForTable(tableId: PivotTableIdLike): readonly PivotBuiltInView[] {
  return PIVOT_BUILTIN_VIEWS.filter((view) => view.tableId === tableId);
}

export function isBuiltInPivotViewId(viewId: string): boolean {
  return BUILTIN_VIEW_ID_SET.has(viewId);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidAgg(value: unknown): value is Agg {
  return typeof value === 'string' && VALID_AGGS.has(value);
}

function parsePivotChip(value: unknown): PivotChip | null {
  if (!isPlainObject(value)) return null;
  if (typeof value.id !== 'string' || !value.id.trim()) return null;
  if (typeof value.field !== 'string' || !value.field.trim()) return null;
  if (value.agg !== undefined && !isValidAgg(value.agg)) return null;
  if (value.heat !== undefined && typeof value.heat !== 'boolean') return null;

  const chip: PivotChip = {
    id: value.id,
    field: value.field,
  };
  if (value.agg !== undefined) chip.agg = value.agg;
  if (value.heat !== undefined) chip.heat = value.heat;
  return chip;
}

function parsePivotLayout(value: unknown): PivotLayout | null {
  if (!isPlainObject(value)) return null;

  const parsed: Record<Lane, PivotChip[]> = {
    filters: [],
    columns: [],
    rows: [],
    values: [],
  };

  for (const lane of PIVOT_LANES) {
    const rawLane = value[lane];
    if (!Array.isArray(rawLane)) return null;
    const chips: PivotChip[] = [];
    for (const rawChip of rawLane) {
      const chip = parsePivotChip(rawChip);
      if (!chip) return null;
      chips.push(chip);
    }
    parsed[lane] = chips;
  }

  return parsed;
}

function clonePivotChip(chip: PivotChip): PivotChip {
  const cloned: PivotChip = {
    id: chip.id,
    field: chip.field,
  };
  if (chip.agg !== undefined) cloned.agg = chip.agg;
  if (chip.heat !== undefined) cloned.heat = chip.heat;
  return cloned;
}

export function clonePivotLayout(layout: PivotLayout): PivotLayout {
  return {
    filters: Array.isArray(layout?.filters) ? layout.filters.map(clonePivotChip) : [],
    columns: Array.isArray(layout?.columns) ? layout.columns.map(clonePivotChip) : [],
    rows: Array.isArray(layout?.rows) ? layout.rows.map(clonePivotChip) : [],
    values: Array.isArray(layout?.values) ? layout.values.map(clonePivotChip) : [],
  };
}

function clonePivotExclusions(exclusions?: PivotExclusions): PivotExclusions | undefined {
  if (!isPlainObject(exclusions)) return undefined;
  const cloned: PivotExclusions = {};
  for (const [field, values] of Object.entries(exclusions)) {
    if (Array.isArray(values)) {
      cloned[field] = values.filter((item): item is string => typeof item === 'string');
    }
  }
  return cloned;
}

export function sanitizeFilterConditions(value: unknown): ActiveFilterCondition[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const sanitized: ActiveFilterCondition[] = [];
  for (const item of value) {
    if (!isPlainObject(item)) continue;
    if (typeof item.field !== 'string' || !item.field.trim()) continue;
    const op = item.operator;
    const isComp = typeof op === 'string' && isComparisonFilterOperator(op);
    if (
      op !== 'in' &&
      op !== 'not' &&
      op !== 'not_in' &&
      !(typeof op === 'string' && isOrgFilterOperator(op)) &&
      !isComp
    ) {
      continue;
    }
    if (!Array.isArray(item.values)) continue;

    if (isComp) {
      if (op === 'between') {
        const minVal = typeof item.values[0] === 'string' ? item.values[0].trim() : '';
        const maxVal = typeof item.values[1] === 'string' ? item.values[1].trim() : '';
        if (!minVal && !maxVal) continue;
        sanitized.push({
          field: item.field.trim(),
          operator: op,
          values: [minVal, maxVal],
        });
      } else {
        const firstVal = typeof item.values[0] === 'string' ? item.values[0].trim() : '';
        if (!firstVal) continue;
        sanitized.push({
          field: item.field.trim(),
          operator: op,
          values: [firstVal],
        });
      }
      continue;
    }

    const dedupedValues = Array.from(
      new Set(
        item.values
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    );
    if (dedupedValues.length === 0) continue;
    sanitized.push({
      field: item.field.trim(),
      operator: op as FilterOperator,
      values: dedupedValues,
    });
  }
  return sanitized;
}

export function cloneFilterConditions(
  conditions?: readonly ActiveFilterCondition[],
): ActiveFilterCondition[] {
  const sanitized = sanitizeFilterConditions(conditions);
  return sanitized ? sanitized.map((c) => ({ ...c, values: [...c.values] })) : [];
}

export function exclusionsToFilterConditions(
  exclusions?: PivotExclusions,
): ActiveFilterCondition[] {
  if (!isPlainObject(exclusions)) return [];
  const out: ActiveFilterCondition[] = [];
  for (const [field, rawVals] of Object.entries(exclusions)) {
    const trimmedField = field.trim();
    if (!trimmedField || !Array.isArray(rawVals)) continue;
    const deduped = Array.from(
      new Set(
        rawVals
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    );
    if (deduped.length === 0) continue;
    out.push({
      field: trimmedField,
      operator: 'not',
      values: deduped,
    });
  }
  return out;
}

export function mergePivotFilterConditions(
  primary?: readonly ActiveFilterCondition[],
  fallback?: readonly ActiveFilterCondition[],
): ActiveFilterCondition[] {
  const merged = cloneFilterConditions(primary);
  const seen = new Set(merged.map((c) => c.field));
  for (const cond of cloneFilterConditions(fallback)) {
    if (!seen.has(cond.field)) {
      seen.add(cond.field);
      merged.push(cond);
    }
  }
  return merged;
}

export function serializePivotConditions(
  conditions?: readonly ActiveFilterCondition[],
): string {
  const sanitized = sanitizeFilterConditions(conditions) ?? [];
  return JSON.stringify(
    sanitized.map((c) => ({
      field: c.field,
      operator: c.operator,
      values: isComparisonFilterOperator(c.operator) ? [...c.values] : [...c.values].sort(),
    })),
  );
}

export function isPivotLayoutEmpty(layout: PivotLayout): boolean {
  return (
    (layout?.filters?.length ?? 0) === 0 &&
    (layout?.columns?.length ?? 0) === 0 &&
    (layout?.rows?.length ?? 0) === 0 &&
    (layout?.values?.length ?? 0) === 0
  );
}

export function serializePivotLayout(layout: PivotLayout): string {
  return JSON.stringify({
    filters: (layout?.filters ?? []).map((c) => c.field),
    columns: (layout?.columns ?? []).map((c) => c.field),
    rows: (layout?.rows ?? []).map((c) => c.field),
    values: (layout?.values ?? []).map((c) => `${c.field}:${c.agg ?? 'sum'}:${c.heat ? '1' : '0'}`),
  });
}

export function resolvePivotViewUserKey(
  authUser?: { readonly userId?: string | null } | null,
  currentUser?: {
    readonly id?: string | null;
    readonly username?: string | null;
    readonly email?: string | null;
  } | null,
): string {
  return (
    authUser?.userId?.trim() ||
    currentUser?.id?.trim() ||
    currentUser?.username?.trim() ||
    currentUser?.email?.trim() ||
    'anonymous'
  );
}

export function getPivotViewsStorageKey(userKey: string): string {
  const normalizedUserKey = (typeof userKey === 'string' ? userKey.trim() : '') || 'anonymous';
  return `${PIVOT_VIEWS_STORAGE_PREFIX}:${normalizedUserKey}`;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function parseCustomView(
  value: unknown,
  allowedTableIds: ReadonlySet<string> | null = PIVOT_TABLE_ID_SET,
): PivotCustomView | null {
  if (!isPlainObject(value)) return null;
  if (typeof value.id !== 'string' || !value.id.trim()) return null;
  if (isBuiltInPivotViewId(value.id)) return null;
  if (!isNonEmptyTableId(value.tableId)) return null;
  if (allowedTableIds !== null && !isAllowedTableId(value.tableId, allowedTableIds)) return null;
  if (typeof value.name !== 'string' || !value.name.trim()) return null;
  if (value.builtIn !== false) return null;

  const layout = parsePivotLayout(value.layout);
  if (!layout) return null;

  const exclusions =
    value.exclusions !== undefined ? clonePivotExclusions(value.exclusions as PivotExclusions) : undefined;
  const conditions = sanitizeFilterConditions(value.conditions);
  const fallbackTs = new Date(0).toISOString();
  const createdAt =
    typeof value.createdAt === 'string' && value.createdAt.trim() ? value.createdAt : fallbackTs;
  const updatedAt =
    typeof value.updatedAt === 'string' && value.updatedAt.trim() ? value.updatedAt : createdAt;

  return {
    id: value.id,
    tableId: value.tableId,
    name: value.name.trim(),
    builtIn: false,
    layout,
    ...(exclusions !== undefined ? { exclusions } : {}),
    ...(conditions !== undefined && conditions.length > 0 ? { conditions } : {}),
    createdAt,
    updatedAt,
  };
}

function writeUserPivotViews(
  userKey: string,
  views: readonly PivotCustomView[],
  storage: StorageLike,
): boolean {
  try {
    storage.setItem(getPivotViewsStorageKey(userKey), JSON.stringify(views));
    return true;
  } catch {
    return false;
  }
}

export function generateCustomPivotViewId(existingIds: ReadonlySet<string>): string {
  const ts = Date.now();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let randomHex: string;
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      randomHex = buf[0]!.toString(16).padStart(8, '0');
    } else {
      randomHex = Math.floor(Math.random() * 0x100000000)
        .toString(16)
        .padStart(8, '0');
    }
    const candidate = `pv_${ts}_${randomHex}`;
    if (!existingIds.has(candidate) && !isBuiltInPivotViewId(candidate)) {
      return candidate;
    }
  }
  return `pv_${ts}_${Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')}`;
}

function readUserPivotViewsWithScope(
  userKey: string,
  resolved: StorageLike,
  allowedTableIds: ReadonlySet<string> | null,
): PivotCustomView[] {
  let raw: string | null = null;
  try {
    raw = resolved.getItem(getPivotViewsStorageKey(userKey));
  } catch {
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const result: PivotCustomView[] = [];
  const seenIds = new Set<string>();
  for (const item of parsed) {
    const view = parseCustomView(item, allowedTableIds);
    if (!view || seenIds.has(view.id)) continue;
    seenIds.add(view.id);
    result.push(view);
  }
  return result;
}

export function loadAllUserPivotViews(
  userKey: string,
  storage?: StorageLike | null,
): PivotCustomView[] {
  const resolved = resolveStorage(storage);
  if (!resolved) return [];
  return readUserPivotViewsWithScope(userKey, resolved, null);
}

export function loadUserPivotViews(
  userKey: string,
  storage?: StorageLike | null,
  allowedTableIds: ReadonlySet<string> = PIVOT_TABLE_ID_SET,
): PivotCustomView[] {
  const resolved = resolveStorage(storage);
  if (!resolved) return [];
  return readUserPivotViewsWithScope(userKey, resolved, allowedTableIds);
}

export function loadUserPivotViewsForTable(
  userKey: string,
  tableId: PivotTableIdLike,
  storage?: StorageLike | null,
  allowedTableIds: ReadonlySet<string> = PIVOT_TABLE_ID_SET,
): PivotCustomView[] {
  if (!isAllowedTableId(tableId, allowedTableIds)) return [];
  return loadUserPivotViews(userKey, storage, allowedTableIds).filter(
    (view) => view.tableId === tableId,
  );
}

export function createUserPivotView(
  userKey: string,
  input: {
    readonly tableId: PivotTableIdLike;
    readonly name: string;
    readonly layout: PivotLayout;
    readonly exclusions?: PivotExclusions;
    readonly conditions?: readonly ActiveFilterCondition[];
  },
  storage?: StorageLike | null,
  allowedTableIds: ReadonlySet<string> = PIVOT_TABLE_ID_SET,
): PivotCustomView | null {
  if (!input || !isAllowedTableId(input.tableId, allowedTableIds)) return null;
  if (typeof input.name !== 'string') return null;
  const trimmedName = input.name.trim();
  if (!trimmedName) return null;

  const validatedLayout = parsePivotLayout(input.layout);
  if (!validatedLayout) return null;

  const resolved = resolveStorage(storage);
  if (!resolved) return null;

  const existing = readUserPivotViewsWithScope(userKey, resolved, null);
  const existingIds = new Set(existing.map((v) => v.id));
  const now = new Date().toISOString();
  const clonedExclusions =
    input.exclusions !== undefined ? clonePivotExclusions(input.exclusions) : undefined;
  const clonedConditions =
    input.conditions !== undefined ? sanitizeFilterConditions(input.conditions) : undefined;

  const created: PivotCustomView = {
    id: generateCustomPivotViewId(existingIds),
    tableId: input.tableId,
    name: trimmedName,
    builtIn: false,
    layout: clonePivotLayout(validatedLayout),
    ...(clonedExclusions !== undefined ? { exclusions: clonedExclusions } : {}),
    ...(clonedConditions !== undefined && clonedConditions.length > 0
      ? { conditions: clonedConditions }
      : {}),
    createdAt: now,
    updatedAt: now,
  };

  if (!writeUserPivotViews(userKey, [...existing, created], resolved)) {
    return null;
  }
  return created;
}

export function updateUserPivotView(
  userKey: string,
  viewId: string,
  patch: {
    readonly name?: string;
    readonly layout?: PivotLayout;
    readonly exclusions?: PivotExclusions;
    readonly conditions?: readonly ActiveFilterCondition[];
  },
  storage?: StorageLike | null,
  allowedTableIds: ReadonlySet<string> = PIVOT_TABLE_ID_SET,
): PivotCustomView | null {
  if (typeof viewId !== 'string' || !viewId.trim() || isBuiltInPivotViewId(viewId)) {
    return null;
  }
  if (!patch || typeof patch !== 'object') return null;

  let nextName: string | undefined;
  if (patch.name !== undefined) {
    if (typeof patch.name !== 'string' || !patch.name.trim()) return null;
    nextName = patch.name.trim();
  }

  let nextLayout: PivotLayout | undefined;
  if (patch.layout !== undefined) {
    const validatedLayout = parsePivotLayout(patch.layout);
    if (!validatedLayout) return null;
    nextLayout = clonePivotLayout(validatedLayout);
  }

  const resolved = resolveStorage(storage);
  if (!resolved) return null;

  const existing = readUserPivotViewsWithScope(userKey, resolved, null);
  const index = existing.findIndex((view) => view.id === viewId);
  if (index === -1) return null;

  const current = existing[index]!;
  if (!isAllowedTableId(current.tableId, allowedTableIds)) return null;
  const nextExclusions =
    patch.exclusions !== undefined
      ? clonePivotExclusions(patch.exclusions)
      : current.exclusions !== undefined
        ? clonePivotExclusions(current.exclusions)
        : undefined;
  const nextConditions =
    patch.conditions !== undefined
      ? sanitizeFilterConditions(patch.conditions)
      : current.conditions !== undefined
        ? sanitizeFilterConditions(current.conditions)
        : undefined;

  const updated: PivotCustomView = {
    id: current.id,
    tableId: current.tableId,
    name: nextName ?? current.name,
    builtIn: false,
    layout: nextLayout ?? clonePivotLayout(current.layout),
    ...(nextExclusions !== undefined ? { exclusions: nextExclusions } : {}),
    ...(nextConditions !== undefined && nextConditions.length > 0
      ? { conditions: nextConditions }
      : {}),
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
  };

  const nextViews = existing.map((view, idx) => (idx === index ? updated : view));
  if (!writeUserPivotViews(userKey, nextViews, resolved)) {
    return null;
  }
  return updated;
}

export function deleteUserPivotView(
  userKey: string,
  viewId: string,
  storage?: StorageLike | null,
  allowedTableIds: ReadonlySet<string> = PIVOT_TABLE_ID_SET,
): boolean {
  if (typeof viewId !== 'string' || !viewId.trim() || isBuiltInPivotViewId(viewId)) {
    return false;
  }

  const resolved = resolveStorage(storage);
  if (!resolved) return false;

  const existing = readUserPivotViewsWithScope(userKey, resolved, null);
  const target = existing.find((view) => view.id === viewId);
  if (!target || !isAllowedTableId(target.tableId, allowedTableIds)) {
    return false;
  }

  const nextViews = existing.filter((view) => view.id !== viewId);
  return writeUserPivotViews(userKey, nextViews, resolved);
}

export function clearUserPivotViews(
  userKey: string,
  storage?: StorageLike | null,
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) return;
  try {
    resolved.removeItem(getPivotViewsStorageKey(userKey));
  } catch {
  }
}

export function reorderPivotCustomViewsInList(
  views: readonly PivotCustomView[],
  tableId: string,
  orderedIds: readonly string[],
): PivotCustomView[] {
  const inTable = views.filter((v) => v.tableId === tableId);
  if (inTable.length <= 1) {
    return [...views];
  }

  const byId = new Map(inTable.map((v) => [v.id, v]));
  const reorderedForTable: PivotCustomView[] = [];
  const seen = new Set<string>();
  for (const id of orderedIds) {
    const match = byId.get(id);
    if (match && !seen.has(id)) {
      seen.add(id);
      reorderedForTable.push(match);
    }
  }
  for (const view of inTable) {
    if (!seen.has(view.id)) {
      reorderedForTable.push(view);
    }
  }

  let tableCursor = 0;
  return views.map((view) => {
    if (view.tableId !== tableId) {
      return view;
    }
    const replacement = reorderedForTable[tableCursor];
    tableCursor += 1;
    return replacement ?? view;
  });
}

export function reorderUserPivotViews(
  userKey: string,
  tableId: string,
  orderedIds: readonly string[],
  storage?: StorageLike | null,
  allowedTableIds?: ReadonlySet<string>,
): PivotCustomView[] {
  const resolved = resolveStorage(storage);
  if (!resolved) return [];
  const existing = readUserPivotViewsWithScope(userKey, resolved, null);
  const reordered = reorderPivotCustomViewsInList(existing, tableId, orderedIds);
  writeUserPivotViews(userKey, reordered, resolved);
  return allowedTableIds ? reordered.filter((v) => allowedTableIds.has(v.tableId)) : reordered;
}

export function pivotCustomViewToSavedViewPayload(view: PivotCustomView): {
  readonly scope: string;
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
} {
  const clonedLayout = clonePivotLayout(view.layout);
  const sanitizedConditions = sanitizeFilterConditions(view.conditions);
  const clonedExclusions =
    view.exclusions !== undefined ? clonePivotExclusions(view.exclusions) : undefined;
  return {
    scope: getPivotSavedViewScope(view.tableId),
    name: view.name,
    config: {
      tableId: view.tableId,
      layout: clonedLayout,
      ...(clonedExclusions && Object.keys(clonedExclusions).length > 0
        ? { exclusions: clonedExclusions }
        : {}),
      ...(sanitizedConditions && sanitizedConditions.length > 0
        ? { conditions: sanitizedConditions }
        : {}),
    },
  };
}

export function savedViewRecordToPivotCustomView(
  record: SavedViewRecord,
  allowedTableIds?: ReadonlySet<string>,
): PivotCustomView | null {
  if (!record || !isPivotSavedViewScope(record.scope)) return null;
  if (typeof record.id !== 'string' || !record.id.trim() || isBuiltInPivotViewId(record.id)) {
    return null;
  }
  if (typeof record.name !== 'string' || !record.name.trim()) return null;

  const rawPayload = record.config;
  if (!isPlainObject(rawPayload)) return null;

  const parsedLayout = parsePivotLayout(rawPayload.layout);
  if (!parsedLayout) return null;

  const scopeTableId = extractTableIdFromPivotScope(record.scope);
  const payloadTableId =
    typeof rawPayload.tableId === 'string' && rawPayload.tableId.trim()
      ? rawPayload.tableId.trim()
      : null;
  const tableId = scopeTableId ?? payloadTableId;
  if (!tableId || (allowedTableIds && !allowedTableIds.has(tableId))) {
    return null;
  }

  const exclusions =
    rawPayload.exclusions !== undefined
      ? clonePivotExclusions(rawPayload.exclusions as PivotExclusions)
      : undefined;
  const conditions = sanitizeFilterConditions(rawPayload.conditions);

  return {
    id: record.id,
    tableId,
    name: record.name.trim(),
    builtIn: false,
    layout: parsedLayout,
    ...(exclusions && Object.keys(exclusions).length > 0 ? { exclusions } : {}),
    ...(conditions && conditions.length > 0 ? { conditions } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
