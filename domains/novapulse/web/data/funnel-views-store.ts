import type { SavedViewRecord } from '@local-bi/contracts';
import type {
  FunnelConfig,
  FunnelMetricBasis,
  FunnelStageRule,
} from '@local-bi/ui-kit/arc/blocks';
import {
  resolvePivotViewUserKey,
  sanitizeFilterConditions,
  type StorageLike,
} from './pivot-views-store.ts';

export interface FunnelBuiltInView {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly descriptionZh?: string;
  readonly descriptionEn?: string;
  readonly tableId: string;
  readonly config: FunnelConfig;
  readonly isBuiltIn: true;
  readonly breakdownTestId?: string;
  readonly kpiTopLabelZh?: string;
  readonly kpiTopLabelEn?: string;
  readonly kpiFinalLabelZh?: string;
  readonly kpiFinalLabelEn?: string;
}

export interface FunnelCustomView {
  readonly id: string;
  readonly name: string;
  readonly tableId: string;
  readonly config: FunnelConfig;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly isBuiltIn: false;
}

export type FunnelView = FunnelBuiltInView | FunnelCustomView;

export const NOVAPULSE_LIFECYCLE_VIEW_ID = 'novapulse-lifecycle';
export const FUNNEL_VIEWS_STORAGE_PREFIX = 'novapulse-bi:funnel-views-v1';
export const FUNNEL_SAVED_VIEW_SCOPE_PREFIX = 'funnel';

export function getFunnelSavedViewScope(tableId: string): string {
  const normalized = tableId.trim();
  return normalized ? `${FUNNEL_SAVED_VIEW_SCOPE_PREFIX}:${normalized}` : FUNNEL_SAVED_VIEW_SCOPE_PREFIX;
}

export function isFunnelSavedViewScope(scope: string): boolean {
  return (
    scope === FUNNEL_SAVED_VIEW_SCOPE_PREFIX ||
    scope.startsWith(`${FUNNEL_SAVED_VIEW_SCOPE_PREFIX}:`)
  );
}

export function extractTableIdFromFunnelScope(scope: string): string | null {
  if (!scope.startsWith(`${FUNNEL_SAVED_VIEW_SCOPE_PREFIX}:`)) {
    return null;
  }
  const tableId = scope.slice(`${FUNNEL_SAVED_VIEW_SCOPE_PREFIX}:`.length).trim();
  return tableId.length > 0 ? tableId : null;
}

export const FUNNEL_BUILTIN_VIEWS: readonly FunnelBuiltInView[] = [
  {
    id: NOVAPULSE_LIFECYCLE_VIEW_ID,
    nameZh: '六阶经营闭环漏斗',
    nameEn: '6-Stage Business Lifecycle',
    descriptionZh: '追踪从预算评审立项、有效商机、合同签约、活跃交付到计划与实际回款的全链路转化效率',
    descriptionEn: 'Track end-to-end conversion from budget review, qualified pipeline, contract signing, and delivery through collections',
    tableId: 'novapulse_lifecycle',
    isBuiltIn: true,
    breakdownTestId: 'funnel-dept-comparison',
    config: {
      tableId: 'novapulse_lifecycle',
      stageField: 'stageId',
      entityKeyField: null,
      countMode: 'row_count',
      valueField: null,
      valueAgg: 'none',
      progressionMode: 'cumulative_from_previous',
      breakdownDimension: 'department',
      breakdownExcludeValues: ['产研期间费用归集', '研发期间费用池', 'R&D Period Expense Pool'],
      globalFilters: [],
      metricBasis: 'count',
      drilldownColumns: [
        'contractNo',
        'title',
        'client',
        'department',
        'statusLabel',
        'amountCny',
        'eventDate',
        'owner',
      ],
      stages: [
        {
          id: 'budget_review',
          label: '预算评审立项',
          labelZh: '预算评审立项',
          labelEn: 'Budget Review',
          shortLabelZh: '预算立项',
          shortLabelEn: 'Budget',
          tableId: 'novapulse_lifecycle',
          conditions: [{ field: 'stageId', operator: 'in', values: ['budget_review'] }],
          enabled: true,
        },
        {
          id: 'valid_opportunity',
          label: '有效商机/在管项目',
          labelZh: '有效商机/在管项目',
          labelEn: 'Qualified Opportunities',
          shortLabelZh: '有效商机',
          shortLabelEn: 'Qualified',
          tableId: 'novapulse_lifecycle',
          conditions: [{ field: 'stageId', operator: 'in', values: ['valid_opportunity'] }],
          enabled: true,
        },
        {
          id: 'contract_signed',
          label: '合同签署/归档',
          labelZh: '合同签署/归档',
          labelEn: 'Contract Signed & Archived',
          shortLabelZh: '合同签约',
          shortLabelEn: 'Signed',
          tableId: 'novapulse_lifecycle',
          conditions: [{ field: 'stageId', operator: 'in', values: ['contract_signed'] }],
          enabled: true,
        },
        {
          id: 'active_delivery',
          label: '活跃交付执行',
          labelZh: '活跃交付执行',
          labelEn: 'Active Delivery & Service',
          shortLabelZh: '活跃交付',
          shortLabelEn: 'Delivery',
          tableId: 'novapulse_lifecycle',
          conditions: [{ field: 'stageId', operator: 'in', values: ['active_delivery'] }],
          enabled: true,
        },
        {
          id: 'planned_collection',
          label: '计划及在途回款',
          labelZh: '计划及在途回款',
          labelEn: 'Collection Pipeline',
          shortLabelZh: '回款计划',
          shortLabelEn: 'Pipeline',
          tableId: 'novapulse_lifecycle',
          conditions: [{ field: 'stageId', operator: 'in', values: ['planned_collection'] }],
          enabled: true,
        },
        {
          id: 'actual_collection',
          label: '实际回款完成',
          labelZh: '实际回款完成',
          labelEn: 'Actual Collection',
          shortLabelZh: '实际回款',
          shortLabelEn: 'Collected',
          tableId: 'novapulse_lifecycle',
          conditions: [{ field: 'stageId', operator: 'in', values: ['actual_collection'] }],
          enabled: true,
        },
      ],
    },
  },
  {
    id: 'projects-stage-funnel',
    nameZh: '项目签约推进漏斗',
    nameEn: 'Project Contract Pipeline',
    descriptionZh: '基于项目台账按合同状态追踪未签约、签署中、已签约与已归档转化',
    descriptionEn: 'Track project conversion across contract status stages on the projects table',
    tableId: 'projects',
    isBuiltIn: true,
    config: {
      tableId: 'projects',
      stageField: 'contractStatus',
      entityKeyField: null,
      countMode: 'row_count',
      valueField: null,
      valueAgg: 'none',
      progressionMode: 'cumulative_from_previous',
      breakdownDimension: 'department',
      globalFilters: [],
      metricBasis: 'count',
      drilldownColumns: [
        'contractNo',
        'project',
        'client',
        'department',
        'projectStage',
        'contractStatus',
        'contractAmount',
        'kickoffDate',
        'salesOwner',
      ],
      stages: [
        {
          id: 'unsigned',
          label: '未签约',
          labelZh: '未签约',
          labelEn: 'Unsigned',
          shortLabelZh: '未签约',
          shortLabelEn: 'Unsigned',
          tableId: 'projects',
          conditions: [{ field: 'contractStatus', operator: 'in', values: ['未签约', 'Unsigned'] }],
          enabled: true,
        },
        {
          id: 'signing',
          label: '签署中',
          labelZh: '签署中',
          labelEn: 'Signing',
          shortLabelZh: '签署中',
          shortLabelEn: 'Signing',
          tableId: 'projects',
          conditions: [{ field: 'contractStatus', operator: 'in', values: ['签署中', 'Signing'] }],
          enabled: true,
        },
        {
          id: 'signed_archived',
          label: '已签约/归档',
          labelZh: '已签约/归档',
          labelEn: 'Signed / Archived',
          shortLabelZh: '已归档',
          shortLabelEn: 'Archived',
          tableId: 'projects',
          conditions: [
            {
              field: 'contractStatus',
              operator: 'in',
              values: ['已签约', '已归档', '收款已完结', 'Signed', 'Archived', 'Settled'],
            },
          ],
          enabled: true,
        },
      ],
    },
  },
  {
    id: 'budget-review-funnel',
    nameZh: '预算评审推进漏斗',
    nameEn: 'Budget Review Pipeline',
    descriptionZh: '按预算评审状态追踪待提交、评审中与已通过累积转化',
    descriptionEn: 'Track budget review progression across pending submit, in review, and approved stages',
    tableId: 'budget_reviews',
    isBuiltIn: true,
    config: {
      tableId: 'budget_reviews',
      stageField: 'reviewStatus',
      entityKeyField: null,
      countMode: 'row_count',
      valueField: null,
      valueAgg: 'none',
      progressionMode: 'cumulative_from_previous',
      breakdownDimension: 'department',
      globalFilters: [],
      metricBasis: 'count',
      drilldownColumns: [
        'contractNo',
        'project',
        'department',
        'reviewStatus',
        'approvedBudget',
        'reviewedDate',
        'reviewer',
      ],
      stages: [
        {
          id: 'pending_submit',
          label: '待提交',
          labelZh: '待提交',
          labelEn: 'Pending Submit',
          shortLabelZh: '待提交',
          shortLabelEn: 'Pending',
          tableId: 'budget_reviews',
          conditions: [
            { field: 'reviewStatus', operator: 'in', values: ['待提交', 'Pending Submit', '未评审', 'Unreviewed'] },
          ],
          enabled: true,
        },
        {
          id: 'in_review',
          label: '评审中',
          labelZh: '评审中',
          labelEn: 'In Review',
          shortLabelZh: '评审中',
          shortLabelEn: 'In Review',
          tableId: 'budget_reviews',
          conditions: [{ field: 'reviewStatus', operator: 'in', values: ['评审中', 'In Review'] }],
          enabled: true,
        },
        {
          id: 'approved',
          label: '已通过',
          labelZh: '已通过',
          labelEn: 'Approved',
          shortLabelZh: '已通过',
          shortLabelEn: 'Approved',
          tableId: 'budget_reviews',
          conditions: [{ field: 'reviewStatus', operator: 'in', values: ['已通过', 'Approved'] }],
          enabled: true,
        },
      ],
    },
  },
  {
    id: 'collections-funnel',
    nameZh: '回款在途转化漏斗',
    nameEn: 'Collections Conversion',
    descriptionZh: '按资金流向对比在途储备与实际回款到账转化',
    descriptionEn: 'Compare in-transit AR and cleared cash inflow conversion',
    tableId: 'collections',
    isBuiltIn: true,
    config: {
      tableId: 'collections',
      stageField: 'direction',
      entityKeyField: null,
      countMode: 'row_count',
      valueField: null,
      valueAgg: 'none',
      progressionMode: 'cumulative_from_previous',
      breakdownDimension: 'department',
      globalFilters: [],
      metricBasis: 'count',
      drilldownColumns: [
        'contractNo',
        'project',
        'counterparty',
        'department',
        'direction',
        'grossAmount',
        'date',
        'owner',
      ],
      stages: [
        {
          id: 'in_transit',
          label: '在途储备',
          labelZh: '在途储备',
          labelEn: 'In-Transit AR',
          shortLabelZh: '在途',
          shortLabelEn: 'In-Transit',
          tableId: 'collections',
          conditions: [{ field: 'direction', operator: 'in', values: ['在途储备', 'In-Transit AR'] }],
          enabled: true,
        },
        {
          id: 'actual_inflow',
          label: '实际回款到账',
          labelZh: '实际回款到账',
          labelEn: 'Cleared Inflow',
          shortLabelZh: '实际到账',
          shortLabelEn: 'Cleared',
          tableId: 'collections',
          conditions: [{ field: 'direction', operator: 'in', values: ['回款流入', 'Cash Inflow'] }],
          enabled: true,
        },
      ],
    },
  },
];

const BUILTIN_VIEW_ID_SET = new Set<string>(FUNNEL_BUILTIN_VIEWS.map((v) => v.id));

export function buildNovaPulseFunnelPresets(options?: {
  readonly includeLifecycle?: boolean;
}): readonly FunnelBuiltInView[] {
  if (options?.includeLifecycle === false) {
    return FUNNEL_BUILTIN_VIEWS.filter((v) => v.id !== NOVAPULSE_LIFECYCLE_VIEW_ID);
  }
  return FUNNEL_BUILTIN_VIEWS;
}

export const resolveFunnelViewUserKey = resolvePivotViewUserKey;

export function getFunnelViewsStorageKey(userKey: string): string {
  const normalizedUserKey = (typeof userKey === 'string' ? userKey.trim() : '') || 'anonymous';
  return `${FUNNEL_VIEWS_STORAGE_PREFIX}:${normalizedUserKey}`;
}

export function isBuiltInFunnelViewId(viewId: string): boolean {
  return BUILTIN_VIEW_ID_SET.has(viewId);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function cloneStageRule(stage: FunnelStageRule): FunnelStageRule {
  return {
    id: stage.id,
    label: stage.label,
    ...(stage.labelZh !== undefined ? { labelZh: stage.labelZh } : {}),
    ...(stage.labelEn !== undefined ? { labelEn: stage.labelEn } : {}),
    ...(stage.shortLabel !== undefined ? { shortLabel: stage.shortLabel } : {}),
    ...(stage.shortLabelZh !== undefined ? { shortLabelZh: stage.shortLabelZh } : {}),
    ...(stage.shortLabelEn !== undefined ? { shortLabelEn: stage.shortLabelEn } : {}),
    ...(stage.description !== undefined ? { description: stage.description } : {}),
    ...(stage.descriptionZh !== undefined ? { descriptionZh: stage.descriptionZh } : {}),
    ...(stage.descriptionEn !== undefined ? { descriptionEn: stage.descriptionEn } : {}),
    ...(stage.tableId !== undefined ? { tableId: stage.tableId } : {}),
    conditions: (sanitizeFilterConditions(stage.conditions) ?? []).map((c) => ({
      field: c.field,
      operator: c.operator,
      values: [...c.values],
    })),
    ...(stage.entityKeyField !== undefined ? { entityKeyField: stage.entityKeyField } : {}),
    ...(stage.valueField !== undefined ? { valueField: stage.valueField } : {}),
    ...(stage.secondaryValueField !== undefined
      ? { secondaryValueField: stage.secondaryValueField }
      : {}),
    ...(stage.tone !== undefined ? { tone: stage.tone } : {}),
    ...(stage.enabled !== undefined ? { enabled: stage.enabled } : {}),
  };
}

export function cloneFunnelConfig(config: FunnelConfig): FunnelConfig {
  return {
    tableId: config.tableId,
    ...(config.stageField !== undefined ? { stageField: config.stageField } : {}),
    entityKeyField: config.entityKeyField ?? null,
    countMode: config.countMode,
    valueField: config.valueField ?? null,
    ...(config.secondaryValueField !== undefined
      ? { secondaryValueField: config.secondaryValueField }
      : {}),
    valueAgg: config.valueAgg,
    progressionMode: config.progressionMode,
    stages: Array.isArray(config.stages) ? config.stages.map(cloneStageRule) : [],
    breakdownDimension: config.breakdownDimension ?? null,
    ...(config.breakdownExcludeValues !== undefined
      ? { breakdownExcludeValues: [...config.breakdownExcludeValues] }
      : {}),
    globalFilters: (sanitizeFilterConditions(config.globalFilters) ?? []).map((c) => ({
      field: c.field,
      operator: c.operator,
      values: [...c.values],
    })),
    metricBasis: config.metricBasis,
    ...(config.secondaryRatio !== undefined
      ? { secondaryRatio: config.secondaryRatio ? { ...config.secondaryRatio } : null }
      : {}),
    ...(config.drilldownColumns !== undefined
      ? { drilldownColumns: [...config.drilldownColumns] }
      : {}),
  };
}

export function serializeFunnelConfig(config: FunnelConfig): string {
  return JSON.stringify(cloneFunnelConfig(config));
}

function parseStageRule(raw: unknown): FunnelStageRule | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.label !== 'string' || !raw.label.trim()) return null;
  const conditions = raw.conditions !== undefined ? sanitizeFilterConditions(raw.conditions) : [];
  if (conditions === undefined) return null;

  return {
    id: raw.id.trim(),
    label: raw.label.trim(),
    ...(typeof raw.labelZh === 'string' ? { labelZh: raw.labelZh } : {}),
    ...(typeof raw.labelEn === 'string' ? { labelEn: raw.labelEn } : {}),
    ...(typeof raw.shortLabel === 'string' ? { shortLabel: raw.shortLabel } : {}),
    ...(typeof raw.shortLabelZh === 'string' ? { shortLabelZh: raw.shortLabelZh } : {}),
    ...(typeof raw.shortLabelEn === 'string' ? { shortLabelEn: raw.shortLabelEn } : {}),
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    ...(typeof raw.descriptionZh === 'string' ? { descriptionZh: raw.descriptionZh } : {}),
    ...(typeof raw.descriptionEn === 'string' ? { descriptionEn: raw.descriptionEn } : {}),
    ...(typeof raw.tableId === 'string' && raw.tableId.trim() ? { tableId: raw.tableId.trim() } : {}),
    conditions,
    ...(raw.entityKeyField === null || typeof raw.entityKeyField === 'string'
      ? { entityKeyField: raw.entityKeyField }
      : {}),
    ...(raw.valueField === null || typeof raw.valueField === 'string'
      ? { valueField: raw.valueField }
      : {}),
    ...(raw.secondaryValueField === null || typeof raw.secondaryValueField === 'string'
      ? { secondaryValueField: raw.secondaryValueField }
      : {}),
    ...(typeof raw.tone === 'string' ? { tone: raw.tone } : {}),
    ...(typeof raw.enabled === 'boolean' ? { enabled: raw.enabled } : {}),
  };
}

function parseFunnelConfig(raw: unknown): FunnelConfig | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.tableId !== 'string' || !raw.tableId.trim()) return null;
  if (raw.countMode !== 'distinct_entity' && raw.countMode !== 'row_count') return null;
  if (raw.valueAgg !== 'sum' && raw.valueAgg !== 'avg' && raw.valueAgg !== 'none') return null;
  if (raw.progressionMode !== 'independent' && raw.progressionMode !== 'cumulative_from_previous') {
    return null;
  }
  if (raw.metricBasis !== 'count' && raw.metricBasis !== 'value') return null;
  if (!Array.isArray(raw.stages) || raw.stages.length === 0) return null;

  const stages: FunnelStageRule[] = [];
  for (const rawStage of raw.stages) {
    const parsedStage = parseStageRule(rawStage);
    if (!parsedStage) return null;
    stages.push(parsedStage);
  }

  const globalFilters =
    raw.globalFilters !== undefined ? sanitizeFilterConditions(raw.globalFilters) : [];
  if (globalFilters === undefined) return null;

  const entityKeyField =
    raw.entityKeyField === null || typeof raw.entityKeyField === 'string'
      ? raw.entityKeyField
      : null;
  const valueField =
    raw.valueField === null || typeof raw.valueField === 'string' ? raw.valueField : null;
  const breakdownDimension =
    raw.breakdownDimension === null || typeof raw.breakdownDimension === 'string'
      ? raw.breakdownDimension
      : null;

  const secondaryRatio = isPlainObject(raw.secondaryRatio) &&
    typeof raw.secondaryRatio.fromStageId === 'string' &&
    typeof raw.secondaryRatio.toStageId === 'string' &&
    (raw.secondaryRatio.basis === 'count' || raw.secondaryRatio.basis === 'value')
    ? ({
        fromStageId: raw.secondaryRatio.fromStageId,
        toStageId: raw.secondaryRatio.toStageId,
        basis: raw.secondaryRatio.basis as FunnelMetricBasis,
        ...(typeof raw.secondaryRatio.labelZh === 'string'
          ? { labelZh: raw.secondaryRatio.labelZh }
          : {}),
        ...(typeof raw.secondaryRatio.labelEn === 'string'
          ? { labelEn: raw.secondaryRatio.labelEn }
          : {}),
      })
    : raw.secondaryRatio === null
      ? null
      : undefined;

  return {
    tableId: raw.tableId.trim(),
    ...(raw.stageField === null || typeof raw.stageField === 'string'
      ? { stageField: raw.stageField }
      : {}),
    entityKeyField,
    countMode: raw.countMode,
    valueField,
    ...(raw.secondaryValueField === null || typeof raw.secondaryValueField === 'string'
      ? { secondaryValueField: raw.secondaryValueField }
      : {}),
    valueAgg: raw.valueAgg,
    progressionMode: raw.progressionMode,
    stages,
    breakdownDimension,
    ...(Array.isArray(raw.breakdownExcludeValues)
      ? {
          breakdownExcludeValues: raw.breakdownExcludeValues.filter(
            (v): v is string => typeof v === 'string',
          ),
        }
      : {}),
    globalFilters,
    metricBasis: raw.metricBasis,
    ...(secondaryRatio !== undefined ? { secondaryRatio } : {}),
    ...(Array.isArray(raw.drilldownColumns)
      ? {
          drilldownColumns: raw.drilldownColumns.filter(
            (v): v is string => typeof v === 'string' && v.trim().length > 0,
          ),
        }
      : {}),
  };
}

function parseCustomView(
  raw: unknown,
  allowedTableIds?: ReadonlySet<string>,
): FunnelCustomView | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (isBuiltInFunnelViewId(raw.id)) return null;
  if (typeof raw.tableId !== 'string' || !raw.tableId.trim()) return null;
  if (allowedTableIds && !allowedTableIds.has(raw.tableId)) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (raw.isBuiltIn !== false) return null;

  const config = parseFunnelConfig(raw.config);
  if (!config) return null;

  const fallbackTs = new Date(0).toISOString();
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt : fallbackTs;
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : createdAt;

  return {
    id: raw.id,
    name: raw.name.trim(),
    tableId: raw.tableId.trim(),
    config,
    createdAt,
    updatedAt,
    isBuiltIn: false,
  };
}

function writeUserFunnelViews(
  userKey: string,
  views: readonly FunnelCustomView[],
  storage: StorageLike,
): boolean {
  try {
    storage.setItem(getFunnelViewsStorageKey(userKey), JSON.stringify(views));
    return true;
  } catch {
    return false;
  }
}

export function generateCustomFunnelViewId(existingIds: ReadonlySet<string>): string {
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
    const candidate = `fv_${ts}_${randomHex}`;
    if (!existingIds.has(candidate) && !isBuiltInFunnelViewId(candidate)) {
      return candidate;
    }
  }
  return `fv_${ts}_${Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')}`;
}

export function loadUserFunnelViews(
  userKey: string,
  storage?: StorageLike | null,
  allowedTableIds?: ReadonlySet<string>,
): FunnelCustomView[] {
  const resolved = resolveStorage(storage);
  if (!resolved) return [];

  let raw: string | null = null;
  try {
    raw = resolved.getItem(getFunnelViewsStorageKey(userKey));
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

  const result: FunnelCustomView[] = [];
  const seenIds = new Set<string>();
  for (const item of parsed) {
    const view = parseCustomView(item, allowedTableIds);
    if (!view || seenIds.has(view.id)) continue;
    seenIds.add(view.id);
    result.push(view);
  }
  return result;
}

export function createUserFunnelView(
  userKey: string,
  input: {
    readonly name: string;
    readonly tableId: string;
    readonly config: FunnelConfig;
  },
  storage?: StorageLike | null,
  allowedTableIds?: ReadonlySet<string>,
): FunnelCustomView | null {
  if (!input || typeof input.tableId !== 'string' || !input.tableId.trim()) return null;
  if (allowedTableIds && !allowedTableIds.has(input.tableId)) return null;
  if (typeof input.name !== 'string') return null;
  const trimmedName = input.name.trim();
  if (!trimmedName) return null;

  const validatedConfig = parseFunnelConfig(input.config);
  if (!validatedConfig) return null;

  const resolved = resolveStorage(storage);
  if (!resolved) return null;

  const existing = loadUserFunnelViews(userKey, resolved);
  const existingIds = new Set(existing.map((v) => v.id));
  const now = new Date().toISOString();

  const created: FunnelCustomView = {
    id: generateCustomFunnelViewId(existingIds),
    name: trimmedName,
    tableId: input.tableId.trim(),
    config: cloneFunnelConfig(validatedConfig),
    createdAt: now,
    updatedAt: now,
    isBuiltIn: false,
  };

  if (!writeUserFunnelViews(userKey, [...existing, created], resolved)) {
    return null;
  }
  return created;
}

export function updateUserFunnelView(
  userKey: string,
  viewId: string,
  patch: {
    readonly name?: string;
    readonly tableId?: string;
    readonly config?: FunnelConfig;
  },
  storage?: StorageLike | null,
  allowedTableIds?: ReadonlySet<string>,
): FunnelCustomView | null {
  if (typeof viewId !== 'string' || !viewId.trim() || isBuiltInFunnelViewId(viewId)) {
    return null;
  }
  if (!patch || typeof patch !== 'object') return null;

  let nextName: string | undefined;
  if (patch.name !== undefined) {
    if (typeof patch.name !== 'string' || !patch.name.trim()) return null;
    nextName = patch.name.trim();
  }

  let nextTableId: string | undefined;
  if (patch.tableId !== undefined) {
    if (typeof patch.tableId !== 'string' || !patch.tableId.trim()) return null;
    if (allowedTableIds && !allowedTableIds.has(patch.tableId)) return null;
    nextTableId = patch.tableId.trim();
  }

  let nextConfig: FunnelConfig | undefined;
  if (patch.config !== undefined) {
    const validatedConfig = parseFunnelConfig(patch.config);
    if (!validatedConfig) return null;
    nextConfig = cloneFunnelConfig(validatedConfig);
  }

  const resolved = resolveStorage(storage);
  if (!resolved) return null;

  const existing = loadUserFunnelViews(userKey, resolved);
  const index = existing.findIndex((view) => view.id === viewId);
  if (index === -1) return null;

  const current = existing[index]!;
  const updated: FunnelCustomView = {
    id: current.id,
    name: nextName ?? current.name,
    tableId: nextTableId ?? current.tableId,
    config: nextConfig ?? cloneFunnelConfig(current.config),
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
    isBuiltIn: false,
  };

  const nextViews = existing.map((view, idx) => (idx === index ? updated : view));
  if (!writeUserFunnelViews(userKey, nextViews, resolved)) {
    return null;
  }
  return updated;
}

export function deleteUserFunnelView(
  userKey: string,
  viewId: string,
  storage?: StorageLike | null,
): boolean {
  if (typeof viewId !== 'string' || !viewId.trim() || isBuiltInFunnelViewId(viewId)) {
    return false;
  }

  const resolved = resolveStorage(storage);
  if (!resolved) return false;

  const existing = loadUserFunnelViews(userKey, resolved);
  if (!existing.some((view) => view.id === viewId)) {
    return false;
  }

  const nextViews = existing.filter((view) => view.id !== viewId);
  return writeUserFunnelViews(userKey, nextViews, resolved);
}

export function clearUserFunnelViews(
  userKey: string,
  storage?: StorageLike | null,
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) return;
  try {
    resolved.removeItem(getFunnelViewsStorageKey(userKey));
  } catch {
  }
}

export function reorderFunnelCustomViewsInList(
  views: readonly FunnelCustomView[],
  tableId: string,
  orderedIds: readonly string[],
): FunnelCustomView[] {
  const inTable = views.filter((v) => v.tableId === tableId);
  if (inTable.length <= 1) {
    return [...views];
  }

  const byId = new Map(inTable.map((v) => [v.id, v]));
  const reorderedForTable: FunnelCustomView[] = [];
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

export function reorderUserFunnelViews(
  userKey: string,
  tableId: string,
  orderedIds: readonly string[],
  storage?: StorageLike | null,
  allowedTableIds?: ReadonlySet<string>,
): FunnelCustomView[] {
  const resolved = resolveStorage(storage);
  if (!resolved) return [];
  const existing = loadUserFunnelViews(userKey, resolved);
  const reordered = reorderFunnelCustomViewsInList(existing, tableId, orderedIds);
  writeUserFunnelViews(userKey, reordered, resolved);
  return allowedTableIds ? reordered.filter((v) => allowedTableIds.has(v.tableId)) : reordered;
}

export function funnelCustomViewToSavedViewPayload(view: FunnelCustomView): {
  readonly scope: string;
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
} {
  return {
    scope: getFunnelSavedViewScope(view.tableId),
    name: view.name,
    config: {
      tableId: view.tableId,
      funnelConfig: cloneFunnelConfig(view.config),
    },
  };
}

export function savedViewRecordToFunnelCustomView(
  record: SavedViewRecord,
  allowedTableIds?: ReadonlySet<string>,
): FunnelCustomView | null {
  if (!record || !isFunnelSavedViewScope(record.scope)) return null;
  if (typeof record.id !== 'string' || !record.id.trim() || isBuiltInFunnelViewId(record.id)) {
    return null;
  }
  if (typeof record.name !== 'string' || !record.name.trim()) return null;

  const rawPayload = record.config;
  const rawFunnelConfig =
    isPlainObject(rawPayload) && isPlainObject(rawPayload.funnelConfig)
      ? rawPayload.funnelConfig
      : rawPayload;
  const parsedConfig = parseFunnelConfig(rawFunnelConfig);
  if (!parsedConfig) return null;

  const scopeTableId = extractTableIdFromFunnelScope(record.scope);
  const payloadTableId =
    isPlainObject(rawPayload) && typeof rawPayload.tableId === 'string' && rawPayload.tableId.trim()
      ? rawPayload.tableId.trim()
      : null;
  const tableId = scopeTableId ?? payloadTableId ?? parsedConfig.tableId;
  if (!tableId || (allowedTableIds && !allowedTableIds.has(tableId))) {
    return null;
  }

  return {
    id: record.id,
    name: record.name.trim(),
    tableId,
    config: {
      ...parsedConfig,
      tableId,
    },
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    isBuiltIn: false,
  };
}
