import type {
  DatasetTaxonomyManifest,
  EffectivePermissionsResponse,
} from '@local-bi/contracts';
import {
  buildDatasetFromLakehouse,
  type LakehouseAccountManagerRow,
  type LakehouseBudgetReviewRow,
  type LakehouseCalendarMilestoneRow,
  type LakehouseCollectionRow,
  type LakehouseDailyCashflowSummaryRow,
  type LakehouseDeptMonthlySummaryRow,
  type LakehouseExpenseRow,
  type LakehouseMonthlyCubeRow,
  type LakehouseProjectBoardRow,
  type LakehouseProjectRow,
} from '../data/lakehouse-adapter.ts';
import type { BiDataset } from '../data/types.ts';
import {
  isLakehouseExpensesRawRowAllowedByDataSource,
  isLakehouseRawRowAllowedByDataSource,
  parseVariableScope,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import {
  SHOWCASE_ANCHOR_DATE,
  computeShowcaseDeltaDays,
  computeShowcaseDeltaMonths,
  shiftIsoTimestamp,
  shiftLakehouseRows,
} from './date-shift.ts';

export interface ColumnarBootstrapTable {
  readonly cols: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
}

export interface ShowcaseBootstrapBundle {
  readonly schemaVersion: number;
  readonly format?: 'columnar';
  readonly domainId: string;
  readonly dataVersion: string;
  readonly anchorDate?: string;
  readonly publishedAt: string;
  readonly isDemoData: boolean;
  readonly tables: {
    readonly monthlyCube: ColumnarBootstrapTable;
    readonly deptMonthlySummary: ColumnarBootstrapTable;
    readonly dailyCashflowSummary: ColumnarBootstrapTable;
    readonly projects: ColumnarBootstrapTable;
    readonly projectBoard: ColumnarBootstrapTable;
    readonly budgetReviews: ColumnarBootstrapTable;
    readonly collections: ColumnarBootstrapTable;
    readonly expenses: ColumnarBootstrapTable;
    readonly accountManagers: ColumnarBootstrapTable;
    readonly calendarMilestones: ColumnarBootstrapTable;
  };
}

export interface UnpackedShowcaseBootstrap {
  readonly dataVersion: string;
  readonly anchorDate: string;
  readonly publishedAt: string;
  readonly isDemoData: boolean;
  readonly monthlyCube: readonly LakehouseMonthlyCubeRow[];
  readonly deptMonthlySummary: readonly LakehouseDeptMonthlySummaryRow[];
  readonly dailyCashflowSummary: readonly LakehouseDailyCashflowSummaryRow[];
  readonly projects: readonly LakehouseProjectRow[];
  readonly projectBoard: readonly LakehouseProjectBoardRow[];
  readonly budgetReviews: readonly LakehouseBudgetReviewRow[];
  readonly collections: readonly LakehouseCollectionRow[];
  readonly expenses: readonly LakehouseExpenseRow[];
  readonly accountManagers: readonly LakehouseAccountManagerRow[];
  readonly calendarMilestones: readonly LakehouseCalendarMilestoneRow[];
}

export function unpackColumnarTable<T extends object>(
  table: ColumnarBootstrapTable | readonly T[] | undefined,
): T[] {
  if (!table) return [];
  if (Array.isArray(table)) return table as T[];
  const { cols, rows } = table as ColumnarBootstrapTable;
  if (!Array.isArray(cols) || !Array.isArray(rows)) return [];
  const out: T[] = new Array(rows.length);
  for (let i = 0; i < rows.length; i += 1) {
    const values = rows[i]!;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < cols.length; c += 1) {
      const val = values[c];
      if (val !== undefined) {
        obj[cols[c]!] = val;
      }
    }
    out[i] = obj as T;
  }
  return out;
}

export function unpackShowcaseBootstrap(bundle: ShowcaseBootstrapBundle): UnpackedShowcaseBootstrap {
  const t = bundle.tables;
  return {
    dataVersion: bundle.dataVersion,
    anchorDate: bundle.anchorDate || SHOWCASE_ANCHOR_DATE,
    publishedAt: bundle.publishedAt,
    isDemoData: Boolean(bundle.isDemoData),
    monthlyCube: unpackColumnarTable<LakehouseMonthlyCubeRow>(t.monthlyCube),
    deptMonthlySummary: unpackColumnarTable<LakehouseDeptMonthlySummaryRow>(t.deptMonthlySummary),
    dailyCashflowSummary: unpackColumnarTable<LakehouseDailyCashflowSummaryRow>(t.dailyCashflowSummary),
    projects: unpackColumnarTable<LakehouseProjectRow>(t.projects),
    projectBoard: unpackColumnarTable<LakehouseProjectBoardRow>(t.projectBoard),
    budgetReviews: unpackColumnarTable<LakehouseBudgetReviewRow>(t.budgetReviews),
    collections: unpackColumnarTable<LakehouseCollectionRow>(t.collections),
    expenses: unpackColumnarTable<LakehouseExpenseRow>(t.expenses),
    accountManagers: unpackColumnarTable<LakehouseAccountManagerRow>(t.accountManagers),
    calendarMilestones: unpackColumnarTable<LakehouseCalendarMilestoneRow>(t.calendarMilestones),
  };
}

let cachedBootstrapPromise: Promise<UnpackedShowcaseBootstrap | null> | null = null;
let cachedBootstrapData: UnpackedShowcaseBootstrap | null = null;

export function resetShowcaseBootstrapCache(): void {
  cachedBootstrapPromise = null;
  cachedBootstrapData = null;
}

export function getCachedShowcaseBootstrap(): UnpackedShowcaseBootstrap | null {
  return cachedBootstrapData;
}

export async function loadShowcaseBootstrap(
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  signal?: AbortSignal,
): Promise<UnpackedShowcaseBootstrap | null> {
  if (cachedBootstrapData) {
    return cachedBootstrapData;
  }
  if (!cachedBootstrapPromise) {
    cachedBootstrapPromise = (async () => {
      try {
        const res = await fetchImpl('/showcase-data/bootstrap.json', { signal });
        if (!res.ok) return null;
        const json = (await res.json()) as ShowcaseBootstrapBundle;
        if (!json || typeof json !== 'object' || !json.tables) return null;
        const unpacked = unpackShowcaseBootstrap(json);
        cachedBootstrapData = unpacked;
        return unpacked;
      } catch {
        return null;
      }
    })().then((result) => {
      if (!result) {
        cachedBootstrapPromise = null;
      }
      return result;
    });
  }
  return cachedBootstrapPromise;
}

function redactCubeRowForPermissions<
  T extends LakehouseMonthlyCubeRow | LakehouseDeptMonthlySummaryRow,
>(
  row: T,
  eff: EffectivePermissionsResponse,
): T {
  if (eff.isAdmin) return row;
  const laborAllowed = eff.dataSources.labor_cost?.allowed !== false && eff.dataSources.labor_cost?.mode !== 'denied';
  const expensesAllowed = eff.dataSources.expenses?.allowed !== false && eff.dataSources.expenses?.mode !== 'denied';
  const collectionsAllowed = eff.dataSources.collections?.allowed !== false && eff.dataSources.collections?.mode !== 'denied';

  if (laborAllowed && expensesAllowed && collectionsAllowed) {
    return row;
  }

  const next: Record<string, unknown> = { ...row };
  if (!collectionsAllowed) {
    next.coll_actual = 0;
    if ('coll_planned_year' in next) {
      next.coll_planned_year = 0;
    }
  }
  if (!expensesAllowed) {
    next.exp_labor = 0;
    next.exp_reimb = 0;
    next.exp_proc = 0;
    next.exp_outsource = 0;
    next.exp_tax_amort = 0;
    next.total_outflow = 0;
  } else if (!laborAllowed) {
    const prevLabor = Number(row.exp_labor ?? 0);
    delete next.exp_labor;
    next.total_outflow = Math.max(0, Math.round((Number(row.total_outflow ?? 0) - prevLabor) * 100) / 100);
  }
  next.net_cashflow = Math.round((Number(next.coll_actual ?? 0) - Number(next.total_outflow ?? 0)) * 100) / 100;
  return next as T;
}

export function buildAuthorizedBootstrapDataset(options: {
  readonly bootstrap: UnpackedShowcaseBootstrap;
  readonly effectivePermissions: EffectivePermissionsResponse;
  readonly taxonomy: DatasetTaxonomyManifest | null;
  readonly now?: Date;
}): {
  readonly dataset: BiDataset;
  readonly deltaDays: number;
  readonly deltaMonths: number;
} {
  const { bootstrap, effectivePermissions: eff, taxonomy, now = new Date() } = options;
  const anchorDate = bootstrap.anchorDate || SHOWCASE_ANCHOR_DATE;
  const deltaDays = computeShowcaseDeltaDays(anchorDate, now);
  const deltaMonths = computeShowcaseDeltaMonths(anchorDate, now);

  const varScope = parseVariableScope(eff);
  const isDeptAllowedByVar = (deptKey: string | null | undefined): boolean => {
    if (eff.isAdmin || varScope.isWildcard) return true;
    const trimmed = (deptKey ?? '').trim();
    if (!trimmed) return false;
    return varScope.allowedL1Set.has(trimmed);
  };

  const allowCollections = eff.isAdmin || (eff.dataSources.collections?.allowed && eff.dataSources.collections?.mode !== 'denied');
  const allowExpenses = eff.isAdmin || (eff.dataSources.expenses?.allowed && eff.dataSources.expenses?.mode !== 'denied');
  const allowLabor = eff.isAdmin || (eff.dataSources.labor_cost?.allowed && eff.dataSources.labor_cost?.mode !== 'denied');
  const allowPeriod = eff.isAdmin || (eff.dataSources.period_expenses?.allowed && eff.dataSources.period_expenses?.mode !== 'denied');
  const allowContracts = eff.isAdmin || (eff.dataSources.contracts?.allowed && eff.dataSources.contracts?.mode !== 'denied');
  const allowBudgetReviews = eff.isAdmin || (eff.dataSources.budget_reviews?.allowed && eff.dataSources.budget_reviews?.mode !== 'denied');

  const monthlyCube = shiftLakehouseRows(
    bootstrap.monthlyCube
      .filter((r) => isDeptAllowedByVar(r.attribution_dept_key))
      .map((r) => redactCubeRowForPermissions(r, eff)),
    deltaDays,
    deltaMonths,
    anchorDate,
  );

  const deptMonthlySummary = shiftLakehouseRows(
    bootstrap.deptMonthlySummary
      .filter((r) => isDeptAllowedByVar(r.attribution_dept_key))
      .map((r) => redactCubeRowForPermissions(r, eff)),
    deltaDays,
    deltaMonths,
    anchorDate,
  );

  const dailyCashflowSummary = shiftLakehouseRows(
    bootstrap.dailyCashflowSummary.filter((r) => {
      if (!isDeptAllowedByVar(r.dept_key)) return false;
      const dir = String(r.direction ?? '').toUpperCase();
      if (dir === 'INFLOW') return Boolean(allowCollections);
      if (r.is_period_expense && !allowPeriod) return false;
      if (r.category_key === 'labor' && !allowLabor) return false;
      return Boolean(allowExpenses);
    }),
    deltaDays,
    deltaMonths,
    anchorDate,
  );

  const toRawRecord = (row: object): Record<string, unknown> => row as Record<string, unknown>;

  const projects = allowContracts
    ? shiftLakehouseRows(
        bootstrap.projects.filter((r) =>
          eff.isAdmin || isLakehouseRawRowAllowedByDataSource(toRawRecord(r), 'contracts', eff),
        ),
        deltaDays,
        deltaMonths,
        anchorDate,
      )
    : [];

  const projectBoard = allowContracts
    ? shiftLakehouseRows(
        bootstrap.projectBoard.filter((r) =>
          eff.isAdmin || isLakehouseRawRowAllowedByDataSource(toRawRecord(r), 'contracts', eff),
        ),
        deltaDays,
        deltaMonths,
        anchorDate,
      )
    : [];

  const budgetReviews = allowBudgetReviews
    ? shiftLakehouseRows(
        bootstrap.budgetReviews.filter((r) =>
          eff.isAdmin || isLakehouseRawRowAllowedByDataSource(toRawRecord(r), 'budget_reviews', eff),
        ),
        deltaDays,
        deltaMonths,
        anchorDate,
      )
    : [];

  const collections = allowCollections
    ? shiftLakehouseRows(
        bootstrap.collections.filter((r) =>
          eff.isAdmin || isLakehouseRawRowAllowedByDataSource(toRawRecord(r), 'collections', eff),
        ),
        deltaDays,
        deltaMonths,
        anchorDate,
      )
    : [];

  const expenses = allowExpenses
    ? shiftLakehouseRows(
        bootstrap.expenses.filter((r) =>
          eff.isAdmin || isLakehouseExpensesRawRowAllowedByDataSource(toRawRecord(r), eff),
        ),
        deltaDays,
        deltaMonths,
        anchorDate,
      )
    : [];

  const accountManagers = allowContracts
    ? shiftLakehouseRows(
        bootstrap.accountManagers.filter((r) => isDeptAllowedByVar(r.dept_key)),
        deltaDays,
        deltaMonths,
        anchorDate,
      )
    : [];

  const calendarMilestones = allowContracts
    ? shiftLakehouseRows(
        bootstrap.calendarMilestones.filter((r) =>
          eff.isAdmin || isLakehouseRawRowAllowedByDataSource(toRawRecord(r), 'contracts', eff),
        ),
        deltaDays,
        deltaMonths,
        anchorDate,
      )
    : [];

  const shiftedPublishedAt = shiftIsoTimestamp(bootstrap.publishedAt, deltaDays);

  const rawDataset = buildDatasetFromLakehouse({
    dataVersion: bootstrap.dataVersion,
    isDemoData: bootstrap.isDemoData,
    publishedAt: shiftedPublishedAt,
    sourceMode: taxonomy?.sourceMode ?? 'local-demo',
    taxonomy,
    monthlyCube,
    deptMonthlySummary,
    hasDailyCashflowSummarySlice: true,
    dailyCashflowSummary,
    projects,
    projectBoard,
    budgetReviews,
    collections,
    expenses,
    accountManagers,
    calendarMilestones,
  });

  const scopedDataset = eff.isAdmin
    ? rawDataset
    : scopeDatasetByVariableScope(rawDataset, eff);

  return {
    dataset: scopedDataset,
    deltaDays,
    deltaMonths,
  };
}
