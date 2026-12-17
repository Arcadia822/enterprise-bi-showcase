import type { TableColumnSchema, TableDataset } from "../../../lib/table-schema";
import {
  buildFilterEvaluationContextFromSchema,
  filterRowsByConditions,
  normalizeFilterCellValues,
  type ActiveFilterCondition,
  type FilterEvaluationContext,
} from "../../../lib/filter-evaluator";

export type FunnelCountMode = "distinct_entity" | "row_count";
export type FunnelValueAgg = "sum" | "avg" | "none";
export type FunnelProgressionMode = "independent" | "cumulative_from_previous";
export type FunnelMetricBasis = "count" | "value";

export interface FunnelStageRule {
  readonly id: string;
  readonly label: string;
  readonly labelZh?: string;
  readonly labelEn?: string;
  readonly shortLabel?: string;
  readonly shortLabelZh?: string;
  readonly shortLabelEn?: string;
  readonly description?: string;
  readonly descriptionZh?: string;
  readonly descriptionEn?: string;
  readonly tableId?: string;
  readonly conditions: readonly ActiveFilterCondition[];
  readonly entityKeyField?: string | null;
  readonly valueField?: string | null;
  readonly secondaryValueField?: string | null;
  readonly tone?: string;
  readonly enabled?: boolean;
}

export interface FunnelSecondaryRatioSpec {
  readonly fromStageId: string;
  readonly toStageId: string;
  readonly basis: FunnelMetricBasis;
  readonly labelZh?: string;
  readonly labelEn?: string;
}

export interface FunnelConfig {
  readonly tableId: string;
  readonly stageField?: string | null;
  readonly entityKeyField: string | null;
  readonly countMode: FunnelCountMode;
  readonly valueField: string | null;
  readonly secondaryValueField?: string | null;
  readonly valueAgg: FunnelValueAgg;
  readonly progressionMode: FunnelProgressionMode;
  readonly stages: readonly FunnelStageRule[];
  readonly breakdownDimension: string | null;
  readonly breakdownExcludeValues?: readonly string[];
  readonly globalFilters: readonly ActiveFilterCondition[];
  readonly metricBasis: FunnelMetricBasis;
  readonly secondaryRatio?: FunnelSecondaryRatioSpec | null;
  readonly drilldownColumns?: readonly string[];
}

export interface FunnelStageResult {
  readonly stage: FunnelStageRule;
  readonly stageId: string;
  readonly label: string;
  readonly tableId: string;
  readonly count: number;
  readonly value: number;
  readonly secondaryValue: number;
  readonly stepConversionCountPct: number | null;
  readonly stepConversionValuePct: number | null;
  readonly overallConversionCountPct: number | null;
  readonly overallConversionValuePct: number | null;
  readonly dropOffCount: number;
  readonly dropOffValue: number;
  readonly rows: readonly Record<string, unknown>[];
  readonly entityKeys: readonly string[];
  readonly accessDenied: boolean;
}

export interface FunnelBreakdownStageCell {
  readonly stageId: string;
  readonly count: number;
  readonly value: number;
  readonly secondaryValue: number;
  readonly rows?: readonly Record<string, unknown>[];
  readonly accessDenied: boolean;
}

export interface FunnelBreakdownRow {
  readonly value: string;
  readonly label: string;
  readonly rawKey?: string;
  readonly stages: readonly FunnelBreakdownStageCell[];
  readonly overallCountRatePct: number | null;
  readonly overallValueRatePct: number | null;
  readonly secondaryRatioPct: number | null;
}

export interface FunnelEvaluationResult {
  readonly stages: readonly FunnelStageResult[];
  readonly topStage: FunnelStageResult | null;
  readonly finalStage: FunnelStageResult | null;
  readonly overallCountRatePct: number | null;
  readonly overallValueRatePct: number | null;
  readonly bottleneckStage: FunnelStageResult | null;
  readonly secondaryRatioPct: number | null;
  readonly breakdown: readonly FunnelBreakdownRow[];
}

export interface EvaluateFunnelOptions {
  readonly stageAccessDeniedById?: Readonly<Record<string, boolean>>;
  readonly locale?: string;
  readonly filterContext?: FilterEvaluationContext;
  readonly viewerOrgNodeIds?: readonly string[];
}

interface StageUnitEntry {
  readonly row: Record<string, unknown>;
  readonly entityKey: string | null;
  readonly primaryValue: number;
  readonly secondaryValue: number;
}

interface InternalStageEval {
  readonly stage: FunnelStageRule;
  readonly label: string;
  readonly tableId: string;
  readonly accessDenied: boolean;
  readonly matchedRows: readonly Record<string, unknown>[];
  readonly entityKeyField: string | null;
  readonly valueField: string | null;
  readonly secondaryValueField: string | null;
  readonly entries: readonly StageUnitEntry[];
  readonly count: number;
  readonly value: number;
  readonly secondaryValue: number;
  readonly entityKeys: readonly string[];
  readonly entityKeySet: ReadonlySet<string>;
}

function toFiniteNumber(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function readEntityKey(row: Record<string, unknown>, field: string | null): string | null {
  if (!field) return null;
  const raw = row[field];
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  return text ? text : null;
}

function resolveStageLabel(stage: FunnelStageRule, locale?: string): string {
  if (locale?.toLowerCase().startsWith("zh")) {
    return stage.labelZh || stage.label || stage.labelEn || stage.id;
  }
  if (locale) {
    return stage.labelEn || stage.label || stage.labelZh || stage.id;
  }
  return stage.label || stage.labelEn || stage.labelZh || stage.id;
}

function aggregateMetric(values: readonly number[], agg: FunnelValueAgg): number {
  if (agg === "none" || !values.length) return 0;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return agg === "avg" ? sum / values.length : sum;
}

function computeSecondaryRatio(
  getCell: (stageId: string) => { count: number; value: number; accessDenied: boolean } | undefined,
  spec: FunnelSecondaryRatioSpec | null | undefined,
): number | null {
  if (!spec) return null;
  const from = getCell(spec.fromStageId);
  const to = getCell(spec.toStageId);
  if (!from || !to || from.accessDenied || to.accessDenied) return null;
  const denom = spec.basis === "value" ? from.value : from.count;
  const num = spec.basis === "value" ? to.value : to.count;
  return denom > 0 ? (num / denom) * 100 : null;
}

function buildStageUnitEntries(params: {
  readonly rows: readonly Record<string, unknown>[];
  readonly countMode: FunnelCountMode;
  readonly valueAgg: FunnelValueAgg;
  readonly entityKeyField: string | null;
  readonly valueField: string | null;
  readonly secondaryValueField: string | null;
}): {
  readonly entries: StageUnitEntry[];
  readonly entityKeySet: Set<string>;
} {
  const { rows, countMode, valueAgg, entityKeyField, valueField, secondaryValueField } = params;
  const entries: StageUnitEntry[] = [];
  const entityKeySet = new Set<string>();

  if (countMode === "distinct_entity" && entityKeyField) {
    const groups = new Map<string, { rows: Record<string, unknown>[]; nonEmptyKey: string | null }>();
    for (let idx = 0; idx < rows.length; idx += 1) {
      const row = rows[idx]!;
      const entityKey = readEntityKey(row, entityKeyField);
      const bucketKey = entityKey !== null ? `k:${entityKey}` : `r:${idx}`;
      if (entityKey !== null) entityKeySet.add(entityKey);
      const existing = groups.get(bucketKey);
      if (existing) {
        existing.rows.push(row);
      } else {
        groups.set(bucketKey, { rows: [row], nonEmptyKey: entityKey });
      }
    }

    for (const group of groups.values()) {
      const primaryVals =
        valueAgg !== "none" && valueField
          ? group.rows.map((r) => toFiniteNumber(r[valueField]))
          : [];
      const secondaryVals =
        valueAgg !== "none" && secondaryValueField
          ? group.rows.map((r) => toFiniteNumber(r[secondaryValueField]))
          : [];
      const primaryValue = aggregateMetric(primaryVals, valueAgg);
      const secondaryValue = aggregateMetric(secondaryVals, valueAgg);

      let entryRow = group.rows[0]!;
      if (group.rows.length > 1) {
        const cloned: Record<string, unknown> = { ...entryRow };
        if (valueField && valueAgg !== "none") {
          cloned[valueField] = primaryValue;
        }
        if (secondaryValueField && valueAgg !== "none") {
          cloned[secondaryValueField] = secondaryValue;
        }
        entryRow = cloned;
      }

      entries.push({
        row: entryRow,
        entityKey: group.nonEmptyKey,
        primaryValue,
        secondaryValue,
      });
    }
  } else {
    for (const row of rows) {
      const entityKey = readEntityKey(row, entityKeyField);
      if (entityKey !== null) entityKeySet.add(entityKey);
      entries.push({
        row,
        entityKey,
        primaryValue: valueAgg !== "none" && valueField ? toFiniteNumber(row[valueField]) : 0,
        secondaryValue:
          valueAgg !== "none" && secondaryValueField ? toFiniteNumber(row[secondaryValueField]) : 0,
      });
    }
  }

  return { entries, entityKeySet };
}

export function evaluateFunnel(
  tablesById: Readonly<Record<string, TableDataset>>,
  config: FunnelConfig,
  options?: EvaluateFunnelOptions,
): FunnelEvaluationResult {
  const tableCount = Object.keys(tablesById).length;
  const activeStages = config.stages.filter((stage) => stage.enabled !== false);

  interface RawStagePrep {
    readonly stage: FunnelStageRule;
    readonly label: string;
    readonly tableId: string;
    readonly accessDenied: boolean;
    readonly rawMatchedRows: readonly Record<string, unknown>[];
    readonly entityKeyField: string | null;
    readonly valueField: string | null;
    readonly secondaryValueField: string | null;
  }

  const rawPreps: RawStagePrep[] = activeStages.map((stage) => {
    const tableId = stage.tableId || config.tableId;
    const dataset = tablesById[tableId];
    const accessDenied = Boolean(options?.stageAccessDeniedById?.[stage.id] ?? dataset?.accessDenied);
    const label = resolveStageLabel(stage, options?.locale);

    if (accessDenied || !dataset) {
      return {
        stage,
        label,
        tableId,
        accessDenied: true,
        rawMatchedRows: [],
        entityKeyField: null,
        valueField: null,
        secondaryValueField: null,
      };
    }

    const schemaIds = new Set(dataset.schema.map((col) => col.id));
    const applicableGlobalFilters =
      tableCount <= 1
        ? config.globalFilters
        : config.globalFilters.filter((cond) => schemaIds.has(cond.field));

    const schemaFilterContext = buildFilterEvaluationContextFromSchema(dataset.schema, {
      viewerOrgNodeIds:
        options?.viewerOrgNodeIds ??
        options?.filterContext?.org?.viewerOrgNodeIds ??
        options?.filterContext?.viewerOrgNodeIds,
      orgNodes:
        options?.filterContext?.org?.orgNodes ?? options?.filterContext?.orgNodes,
    });
    const mergedOrgFieldGroups = {
      ...(schemaFilterContext.orgFieldGroupsByField ?? {}),
      ...(options?.filterContext?.orgFieldGroupsByField ?? {}),
      ...(options?.filterContext?.org?.orgFieldGroupsByField ?? {}),
    };
    const stageFilterContext: FilterEvaluationContext = {
      ...schemaFilterContext,
      ...(Object.keys(mergedOrgFieldGroups).length > 0
        ? { orgFieldGroupsByField: mergedOrgFieldGroups }
        : {}),
    };

    const globalFiltered = filterRowsByConditions(
      dataset.rows,
      applicableGlobalFilters,
      undefined,
      stageFilterContext,
    );
    const rawMatchedRows = filterRowsByConditions(
      globalFiltered,
      stage.conditions,
      undefined,
      stageFilterContext,
    );

    const entityKeyField =
      config.countMode === "row_count"
        ? null
        : stage.entityKeyField !== undefined
          ? stage.entityKeyField
          : (config.entityKeyField ?? dataset.defaultEntityKey ?? null);
    const valueField =
      stage.valueField !== undefined
        ? stage.valueField
        : (config.valueField ?? dataset.defaultValueField ?? null);
    const secondaryValueField =
      stage.secondaryValueField !== undefined
        ? stage.secondaryValueField
        : (config.secondaryValueField ?? null);

    return {
      stage,
      label,
      tableId,
      accessDenied: false,
      rawMatchedRows,
      entityKeyField,
      valueField,
      secondaryValueField,
    };
  });

  const internalStages: InternalStageEval[] = [];

  for (let i = 0; i < rawPreps.length; i += 1) {
    const prep = rawPreps[i]!;
    if (prep.accessDenied) {
      internalStages.push({
        stage: prep.stage,
        label: prep.label,
        tableId: prep.tableId,
        accessDenied: true,
        matchedRows: [],
        entityKeyField: null,
        valueField: null,
        secondaryValueField: null,
        entries: [],
        count: 0,
        value: 0,
        secondaryValue: 0,
        entityKeys: [],
        entityKeySet: new Set(),
      });
      continue;
    }

    let matchedRows: readonly Record<string, unknown>[] = prep.rawMatchedRows;

    if (config.progressionMode === "cumulative_from_previous") {
      if (config.countMode === "distinct_entity" && prep.entityKeyField) {
        if (i > 0) {
          const prev = internalStages[i - 1]!;
          const prevSet = prev.entityKeySet;
          matchedRows = matchedRows.filter((row) => {
            const key = readEntityKey(row, prep.entityKeyField);
            return key !== null && prevSet.has(key);
          });
        }
      } else {
        // Row-based single-stage-field cumulative mode: a record currently at stage j >= i
        // has passed through stage i, so stage i aggregates the deduplicated union of stages i..n-1.
        const seen = new Set<Record<string, unknown>>();
        const cumulative: Record<string, unknown>[] = [];
        for (let j = i; j < rawPreps.length; j += 1) {
          const later = rawPreps[j]!;
          if (later.accessDenied || later.tableId !== prep.tableId) continue;
          for (const row of later.rawMatchedRows) {
            if (!seen.has(row)) {
              seen.add(row);
              cumulative.push(row);
            }
          }
        }
        matchedRows = cumulative;
      }
    }

    const { entries, entityKeySet } = buildStageUnitEntries({
      rows: matchedRows,
      countMode: config.countMode,
      valueAgg: config.valueAgg,
      entityKeyField: prep.entityKeyField,
      valueField: prep.valueField,
      secondaryValueField: prep.secondaryValueField,
    });

    const count = entries.length;
    const value = aggregateMetric(
      entries.map((e) => e.primaryValue),
      config.valueAgg,
    );
    const secondaryValue = aggregateMetric(
      entries.map((e) => e.secondaryValue),
      config.valueAgg,
    );

    internalStages.push({
      stage: prep.stage,
      label: prep.label,
      tableId: prep.tableId,
      accessDenied: false,
      matchedRows,
      entityKeyField: prep.entityKeyField,
      valueField: prep.valueField,
      secondaryValueField: prep.secondaryValueField,
      entries,
      count,
      value,
      secondaryValue,
      entityKeys: [...entityKeySet],
      entityKeySet,
    });
  }

  const topInternal = internalStages[0] ?? null;
  const stages: FunnelStageResult[] = internalStages.map((curr, idx) => {
    if (curr.accessDenied) {
      return {
        stage: curr.stage,
        stageId: curr.stage.id,
        label: curr.label,
        tableId: curr.tableId,
        count: 0,
        value: 0,
        secondaryValue: 0,
        stepConversionCountPct: null,
        stepConversionValuePct: null,
        overallConversionCountPct: null,
        overallConversionValuePct: null,
        dropOffCount: 0,
        dropOffValue: 0,
        rows: [],
        entityKeys: [],
        accessDenied: true,
      };
    }

    const prev = idx > 0 ? internalStages[idx - 1]! : null;
    const stepConversionCountPct =
      idx === 0
        ? curr.count > 0
          ? 100
          : null
        : prev && !prev.accessDenied && prev.count > 0
          ? (curr.count / prev.count) * 100
          : null;
    const stepConversionValuePct =
      idx === 0
        ? curr.value > 0
          ? 100
          : null
        : prev && !prev.accessDenied && prev.value > 0
          ? (curr.value / prev.value) * 100
          : null;
    const overallConversionCountPct =
      idx === 0
        ? curr.count > 0
          ? 100
          : null
        : topInternal && !topInternal.accessDenied && topInternal.count > 0
          ? (curr.count / topInternal.count) * 100
          : null;
    const overallConversionValuePct =
      idx === 0
        ? curr.value > 0
          ? 100
          : null
        : topInternal && !topInternal.accessDenied && topInternal.value > 0
          ? (curr.value / topInternal.value) * 100
          : null;
    const dropOffCount =
      idx > 0 && prev && !prev.accessDenied ? Math.max(0, prev.count - curr.count) : 0;
    const dropOffValue =
      idx > 0 && prev && !prev.accessDenied ? Math.max(0, prev.value - curr.value) : 0;

    return {
      stage: curr.stage,
      stageId: curr.stage.id,
      label: curr.label,
      tableId: curr.tableId,
      count: curr.count,
      value: curr.value,
      secondaryValue: curr.secondaryValue,
      stepConversionCountPct,
      stepConversionValuePct,
      overallConversionCountPct,
      overallConversionValuePct,
      dropOffCount,
      dropOffValue,
      rows: curr.entries.map((e) => e.row),
      entityKeys: curr.entityKeys,
      accessDenied: false,
    };
  });

  const topStage = stages[0] ?? null;
  const finalStage = stages.length ? stages[stages.length - 1]! : null;
  const overallCountRatePct =
    topStage && finalStage && !topStage.accessDenied && !finalStage.accessDenied && topStage.count > 0
      ? (finalStage.count / topStage.count) * 100
      : null;
  const overallValueRatePct =
    topStage && finalStage && !topStage.accessDenied && !finalStage.accessDenied && topStage.value > 0
      ? (finalStage.value / topStage.value) * 100
      : null;

  let bottleneckStage: FunnelStageResult | null = null;
  let lowestStepRate = Infinity;
  for (let i = 1; i < stages.length; i += 1) {
    const candidate = stages[i]!;
    if (candidate.accessDenied) continue;
    const rate =
      config.metricBasis === "value"
        ? candidate.stepConversionValuePct
        : candidate.stepConversionCountPct;
    if (rate !== null && Number.isFinite(rate) && rate < lowestStepRate) {
      lowestStepRate = rate;
      bottleneckStage = candidate;
    }
  }

  const stageById = new Map(stages.map((s) => [s.stageId, s]));
  const secondaryRatioPct = computeSecondaryRatio(
    (id) => stageById.get(id),
    config.secondaryRatio,
  );

  const breakdown: FunnelBreakdownRow[] = [];
  const breakdownDim = config.breakdownDimension;
  if (breakdownDim) {
    const excludeSet = new Set(config.breakdownExcludeValues ?? []);
    const distinctValues = new Set<string>();
    const rawKeyByValue = new Map<string, string>();
    const rawKeyField = `${breakdownDim}Key`;

    for (const internal of internalStages) {
      if (internal.accessDenied) continue;
      for (const row of internal.matchedRows) {
        const tokens = normalizeFilterCellValues(row[breakdownDim]);
        for (const token of tokens) {
          if (excludeSet.has(token)) continue;
          distinctValues.add(token);
          if (!rawKeyByValue.has(token)) {
            const rawKey = row[rawKeyField];
            if (typeof rawKey === "string" && rawKey.trim()) {
              rawKeyByValue.set(token, rawKey.trim());
            }
          }
        }
      }
    }

    const primaryTable = tablesById[config.tableId];
    const breakdownCol: TableColumnSchema | undefined = primaryTable?.schema.find(
      (col) => col.id === breakdownDim,
    );
    const compareLocale = options?.locale?.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
    const order = breakdownCol?.valueOrder ?? [];
    const orderSet = new Set(order);
    const known = order.filter((v) => distinctValues.has(v));
    const rest = [...distinctValues]
      .filter((v) => !orderSet.has(v))
      .sort((a, b) => a.localeCompare(b, compareLocale));
    const orderedBreakdownValues = [...known, ...rest];

    for (const dimVal of orderedBreakdownValues) {
      const rowStageCells: FunnelBreakdownStageCell[] = internalStages.map((internal) => {
        if (internal.accessDenied) {
          return {
            stageId: internal.stage.id,
            count: 0,
            value: 0,
            secondaryValue: 0,
            rows: [],
            accessDenied: true,
          };
        }
        const bucketedRows = internal.matchedRows.filter((row) =>
          normalizeFilterCellValues(row[breakdownDim]).includes(dimVal),
        );
        const { entries: matching } = buildStageUnitEntries({
          rows: bucketedRows,
          countMode: config.countMode,
          valueAgg: config.valueAgg,
          entityKeyField: internal.entityKeyField,
          valueField: internal.valueField,
          secondaryValueField: internal.secondaryValueField,
        });
        return {
          stageId: internal.stage.id,
          count: matching.length,
          value: aggregateMetric(
            matching.map((m) => m.primaryValue),
            config.valueAgg,
          ),
          secondaryValue: aggregateMetric(
            matching.map((m) => m.secondaryValue),
            config.valueAgg,
          ),
          rows: matching.map((m) => m.row),
          accessDenied: false,
        };
      });

      const firstCell = rowStageCells[0] ?? null;
      const lastCell = rowStageCells.length ? rowStageCells[rowStageCells.length - 1]! : null;
      const rowCountRate =
        firstCell && lastCell && !firstCell.accessDenied && !lastCell.accessDenied && firstCell.count > 0
          ? (lastCell.count / firstCell.count) * 100
          : null;
      const rowValueRate =
        firstCell && lastCell && !firstCell.accessDenied && !lastCell.accessDenied && firstCell.value > 0
          ? (lastCell.value / firstCell.value) * 100
          : null;
      const cellByStageId = new Map(rowStageCells.map((c) => [c.stageId, c]));
      const rowSecondaryRatio = computeSecondaryRatio(
        (id) => cellByStageId.get(id),
        config.secondaryRatio,
      );
      const label = breakdownCol?.formatValue
        ? breakdownCol.formatValue(dimVal, options?.locale)
        : dimVal;
      const rawKey = rawKeyByValue.get(dimVal);

      breakdown.push({
        value: dimVal,
        label,
        ...(rawKey !== undefined ? { rawKey } : {}),
        stages: rowStageCells,
        overallCountRatePct: rowCountRate,
        overallValueRatePct: rowValueRate,
        secondaryRatioPct: rowSecondaryRatio,
      });
    }
  }

  return {
    stages,
    topStage,
    finalStage,
    overallCountRatePct,
    overallValueRatePct,
    bottleneckStage,
    secondaryRatioPct,
    breakdown,
  };
}

export interface BuildStagesOptions {
  maxStages?: number;
  locale?: string;
}

export function buildStagesFromDimension(
  table: TableDataset,
  dimensionId: string,
  options?: BuildStagesOptions,
): FunnelStageRule[] {
  const maxStages = options?.maxStages ?? 12;
  const locale = options?.locale;
  const compareLocale = locale?.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
  const col = table.schema.find((c) => c.id === dimensionId);

  const distinct = new Set<string>();
  for (const row of table.rows) {
    for (const token of normalizeFilterCellValues(row[dimensionId])) {
      distinct.add(token);
    }
  }
  if (!distinct.size && col?.values) {
    for (const v of col.values) distinct.add(v);
  }

  const order = col?.valueOrder ?? [];
  const orderSet = new Set(order);
  const known = order.filter((v) => distinct.has(v));
  const rest = [...distinct]
    .filter((v) => !orderSet.has(v))
    .sort((a, b) => a.localeCompare(b, compareLocale));
  const values = [...known, ...rest].slice(0, maxStages);

  return values.map((val, idx) => ({
    id: `stage-${dimensionId}-${idx}`,
    label: col?.formatValue ? col.formatValue(val, locale) : val,
    tableId: table.id,
    conditions: [{ field: dimensionId, operator: "in", values: [val] }],
    enabled: true,
  }));
}

export function deriveDefaultFunnelConfig(
  table: TableDataset,
  locale?: string,
): FunnelConfig {
  const defaultEntityColId =
    table.defaultEntityKey ??
    table.schema.find((col) => col.isEntityKey)?.id ??
    null;

  const distinctCounts = new Map<string, number>();
  for (const col of table.schema) {
    if (!col.isDimension || col.isDateField) continue;
    const seen = new Set<string>();
    for (const row of table.rows) {
      for (const token of normalizeFilterCellValues(row[col.id])) {
        seen.add(token);
      }
    }
    distinctCounts.set(col.id, seen.size || (col.values?.length ?? 0));
  }

  const isStageCandidate = (col: TableColumnSchema, allowEntityKey: boolean): boolean => {
    if (!col.isDimension || col.isDateField) return false;
    if (!allowEntityKey && col.id === defaultEntityColId) return false;
    const count = distinctCounts.get(col.id) ?? 0;
    return count >= 2 && count <= 12;
  };

  const stageCol =
    table.schema.find((col) => isStageCandidate(col, false) && !col.sensitive && Boolean(col.valueOrder?.length)) ??
    table.schema.find((col) => isStageCandidate(col, false) && !col.sensitive) ??
    table.schema.find((col) => isStageCandidate(col, false)) ??
    table.schema.find((col) => isStageCandidate(col, true));

  const stages: FunnelStageRule[] = stageCol
    ? buildStagesFromDimension(table, stageCol.id, { maxStages: 12, locale })
    : [
        {
          id: "all-records",
          label: locale?.toLowerCase().startsWith("zh") ? "全部记录" : "All Records",
          labelZh: "全部记录",
          labelEn: "All Records",
          tableId: table.id,
          conditions: [],
          enabled: true,
        },
      ];

  return {
    tableId: table.id,
    stageField: stageCol?.id ?? null,
    entityKeyField: null,
    countMode: "row_count",
    valueField: null,
    valueAgg: "none",
    progressionMode: "cumulative_from_previous",
    stages,
    breakdownDimension: null,
    globalFilters: [],
    metricBasis: "count",
  };
}
