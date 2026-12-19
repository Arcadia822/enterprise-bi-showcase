import type {
  EffectivePermissionsResponse,
  Locale,
  McpToolDescriptorView,
} from '@local-bi/contracts';
import { NOVAPULSE_DATA_SOURCE_KEYS } from '../../contracts/permissions.ts';
import type {
  BiDataset,
  DepartmentKey,
  DirectoryUserItem,
  RoleId,
} from '../data/types.ts';
import { buildOfficeMapHubs } from '../data/office-map-data.ts';
import { buildPeopleTableRows } from '../data/people-table-selector.ts';
import {
  getDailyReportSnapshot,
  getGlobalOverviewSnapshot,
  getMonthOverviewSnapshot,
  getMonthsForTimeRange,
  getTopRiskProjects,
} from '../data/selectors.ts';
import {
  isBudgetReviewAllowedByDataSource,
  isPageAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';

export interface OpenAiToolDefinition {
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Readonly<Record<string, unknown>>;
  };
}

export interface ShowcaseMcpToolSpec {
  readonly name: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly description: string;
  readonly dataSourceKey?: string;
  readonly requiredAction?: 'view';
  readonly parameters: Readonly<Record<string, unknown>>;
}

export const SHOWCASE_MCP_TOOLS: readonly ShowcaseMcpToolSpec[] = [
  {
    name: 'bi_get_active_permissions',
    labelZh: '查询当前 V3 有效权限',
    labelEn: 'Inspect Active V3 Permissions',
    description:
      'Inspect the active user persona, allowed pages, org variable scope, and per-data-source V3 RLS policies.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'bi_list_data_sources',
    labelZh: '列出授权数据源目录',
    labelEn: 'List Authorized Data Sources',
    description:
      'List all NovaPulse BI data sources and whether each is allowed, org-scoped, or denied for the active persona.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'bi_get_dashboard_summary',
    labelZh: '获取经营驾驶舱汇总',
    labelEn: 'Get Dashboard Summary',
    description:
      'Retrieve operating cashflow KPIs and department breakdown for today, month, or year strictly under V3 permissions.',
    parameters: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          enum: ['today', 'month', 'year'],
          description: 'Time horizon: today, month, or year.',
        },
        department: {
          type: 'string',
          description: 'Optional L1 department key (e.g. east_delivery) or "all".',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'bi_query_projects',
    labelZh: '检索项目与合同台账',
    labelEn: 'Query Projects & Contracts',
    description:
      'Query authorized projects and contracts with optional department, region, stage, riskOnly, search, and limit filters.',
    dataSourceKey: 'contracts',
    requiredAction: 'view',
    parameters: {
      type: 'object',
      properties: {
        department: { type: 'string' },
        region: { type: 'string' },
        stage: { type: 'string' },
        riskOnly: { type: 'boolean' },
        search: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'bi_query_collections',
    labelZh: '检索回款与在途应收',
    labelEn: 'Query Collections & AR',
    description:
      'Query authorized actual collections and in-transit receivables with optional department, region, direction, month, and limit.',
    dataSourceKey: 'collections',
    requiredAction: 'view',
    parameters: {
      type: 'object',
      properties: {
        department: { type: 'string' },
        region: { type: 'string' },
        direction: { type: 'string', enum: ['inflow', 'in_transit', 'all'] },
        month: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'bi_query_expenses',
    labelZh: '检索支出与成本明细',
    labelEn: 'Query Operating Expenses',
    description:
      'Query authorized operating expense rows strictly constrained by expenses, labor_cost, and period_expenses V3 policies.',
    dataSourceKey: 'expenses',
    requiredAction: 'view',
    parameters: {
      type: 'object',
      properties: {
        department: { type: 'string' },
        category: { type: 'string' },
        includePeriodExpense: { type: 'boolean' },
        month: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'bi_query_people_cost',
    labelZh: '检索人员与用工成本',
    labelEn: 'Query People & Labor Cost',
    description:
      'Query employee roster, single primary roles, and people cost metrics. Strictly redacts or denies labor_cost when restricted by V3 policy.',
    dataSourceKey: 'labor_cost',
    requiredAction: 'view',
    parameters: {
      type: 'object',
      properties: {
        department: { type: 'string' },
        search: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'bi_query_budget_reviews',
    labelZh: '检索预算评审台账',
    labelEn: 'Query Budget Reviews',
    description:
      'Query authorized project budget review records filtered by department, status, or limit.',
    dataSourceKey: 'budget_reviews',
    requiredAction: 'view',
    parameters: {
      type: 'object',
      properties: {
        department: { type: 'string' },
        status: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'bi_query_global_offices',
    labelZh: '检索全球项目区域收支',
    labelEn: 'Query Global Project Regions',
    description:
      'Aggregate global project region, country, and city revenue, spend, active projects, and transaction counts across APAC, North America, Europe, Middle East, and LATAM.',
    parameters: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', 'month', 'year'] },
        region: {
          type: 'string',
          enum: ['all', 'apac', 'north_america', 'europe', 'middle_east', 'latam'],
        },
      },
      additionalProperties: false,
    },
  },
];

export function getOpenAiToolDefinitions(): OpenAiToolDefinition[] {
  return SHOWCASE_MCP_TOOLS.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

function isDataSourceAllowed(
  eff: EffectivePermissionsResponse,
  dsKey: string,
): boolean {
  if (eff.isAdmin) return true;
  const ds = eff.dataSources?.[dsKey];
  return Boolean(ds && ds.allowed && ds.mode !== 'denied');
}

export function listAuthorizedMcpTools(
  eff: EffectivePermissionsResponse,
): McpToolDescriptorView[] {
  const hasAnyOverviewPage =
    eff.isAdmin ||
    isPageAllowed('overview-today', eff) ||
    isPageAllowed('overview-month', eff) ||
    isPageAllowed('overview', eff);
  const hasOfficeData =
    eff.isAdmin ||
    isDataSourceAllowed(eff, 'collections') ||
    isDataSourceAllowed(eff, 'contracts');

  return SHOWCASE_MCP_TOOLS.map((spec) => {
    let authorized = spec.dataSourceKey ? isDataSourceAllowed(eff, spec.dataSourceKey) : true;
    if (spec.name === 'bi_query_global_offices') {
      authorized = hasAnyOverviewPage && hasOfficeData;
    } else if (spec.name === 'bi_get_dashboard_summary') {
      authorized = hasAnyOverviewPage;
    }
    return {
      name: spec.name,
      description: spec.description,
      readOnly: true,
      tier: 'domain',
      ...(spec.dataSourceKey ? { dataSourceKey: spec.dataSourceKey } : {}),
      requiredAction: 'view',
      requiredScope: 'mcp:read',
      inputSchema: spec.parameters,
      authorized,
    };
  });
}

export interface ShowcaseMcpExecutionContext {
  readonly dataset: BiDataset;
  readonly effectivePermissions: EffectivePermissionsResponse;
  readonly role: RoleId;
  readonly locale: Locale;
  readonly allowPeriodExpenseDetail?: boolean;
  readonly directoryUsers?: readonly DirectoryUserItem[];
  readonly getDepartmentLabel: (key: DepartmentKey | 'all') => string;
}

export interface ShowcaseMcpToolResult {
  readonly ok: boolean;
  readonly tool: string;
  readonly authorized: boolean;
  readonly deniedReason?: string;
  readonly scopeNote: string;
  readonly rowCount: number;
  readonly data: unknown;
}

function clampLimit(raw: unknown, defaultLimit = 20, maxLimit = 50): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return defaultLimit;
  return Math.min(Math.floor(n), maxLimit);
}

function buildScopeNote(eff: EffectivePermissionsResponse, locale: Locale): string {
  if (eff.isAdmin) {
    return locale === 'zh' ? '超级管理员 · 全集团全量数据' : 'SuperAdmin · Full Group Scope';
  }
  const varScope = parseVariableScope(eff);
  const depts = Array.from(varScope.allowedL1Set);
  if (varScope.isWildcard) {
    return locale === 'zh' ? '全集团范围（受数据源 V3 策略约束）' : 'Group scope (V3 data-source restricted)';
  }
  return locale === 'zh'
    ? `组织隔离范围：${depts.join(', ') || '无授权部门'}`
    : `Org-scoped to: ${depts.join(', ') || 'none'}`;
}

export function executeShowcaseMcpTool(
  toolName: string,
  rawArgs: Readonly<Record<string, unknown>> | undefined,
  ctx: ShowcaseMcpExecutionContext,
): ShowcaseMcpToolResult {
  const args = rawArgs ?? {};
  const { effectivePermissions: eff, locale, role, getDepartmentLabel } = ctx;
  const scopeNote = buildScopeNote(eff, locale);
  const varScope = parseVariableScope(eff);

  const scopedBase = eff.isAdmin
    ? ctx.dataset
    : scopeDatasetByVariableScope(ctx.dataset, eff);

  const authorizedProjects = scopedBase.projects.filter((p) =>
    isProjectAllowedByDataSource(p, eff),
  );
  const authorizedRecords = scopedBase.records.filter(
    (r) =>
      isRecordAllowedByDataSource(r, eff) &&
      (!r.isPeriodExpense || Boolean(ctx.allowPeriodExpenseDetail || isDataSourceAllowed(eff, 'period_expenses'))),
  );
  const authorizedBudgetReviews = scopedBase.budgetReviews.filter((br) =>
    isBudgetReviewAllowedByDataSource(br, eff),
  );
  const authorizedDataset: BiDataset = {
    ...scopedBase,
    projects: authorizedProjects,
    records: authorizedRecords,
    budgetReviews: authorizedBudgetReviews,
  };

  const resolveRequestedDept = (rawDept: unknown): DepartmentKey | 'all' => {
    const req = typeof rawDept === 'string' ? rawDept.trim() : '';
    if (!req || req === 'all') {
      if (!eff.isAdmin && !varScope.isWildcard && varScope.allowedL1Set.size === 1) {
        return Array.from(varScope.allowedL1Set)[0]!;
      }
      return 'all';
    }
    if (!eff.isAdmin && !varScope.isWildcard && !varScope.allowedL1Set.has(req)) {
      return Array.from(varScope.allowedL1Set)[0] ?? req;
    }
    return req;
  };

  switch (toolName) {
    case 'bi_get_active_permissions': {
      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: 1,
        data: {
          userId: eff.userId,
          isAdmin: eff.isAdmin,
          allowedPages: eff.allowedPages,
          variableScope: {
            mode: eff.variables.mode,
            allowUnfilteredAll: eff.variables.allowUnfilteredAll,
            allowedValues: eff.variables.allowedValues,
          },
          dataSources: Object.fromEntries(
            NOVAPULSE_DATA_SOURCE_KEYS.map((key) => {
              const policy = eff.dataSources[key];
              return [
                key,
                {
                  allowed: eff.isAdmin ? true : Boolean(policy?.allowed && policy.mode !== 'denied'),
                  mode: eff.isAdmin ? 'all' : (policy?.mode ?? 'denied'),
                  allowedValues: eff.isAdmin ? ['*'] : (policy?.allowedValues ?? []),
                },
              ];
            }),
          ),
        },
      };
    }

    case 'bi_list_data_sources': {
      const items = NOVAPULSE_DATA_SOURCE_KEYS.map((key) => {
        const policy = eff.dataSources[key];
        const allowed = eff.isAdmin ? true : Boolean(policy?.allowed && policy.mode !== 'denied');
        return {
          key,
          allowed,
          mode: eff.isAdmin ? 'all' : (policy?.mode ?? 'denied'),
          allowedValues: eff.isAdmin ? ['*'] : (policy?.allowedValues ?? []),
        };
      });
      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: items.length,
        data: { dataSources: items },
      };
    }

    case 'bi_get_dashboard_summary': {
      const period =
        args.period === 'today' || args.period === 'month' || args.period === 'year'
          ? args.period
          : 'year';
      const targetPage =
        period === 'today'
          ? 'overview-today'
          : period === 'month'
            ? 'overview-month'
            : 'overview';
      if (!isPageAllowed(targetPage, eff)) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: `PAGE_DENIED:${targetPage}`,
          scopeNote,
          rowCount: 0,
          data: {
            error:
              locale === 'zh'
                ? `当前身份无权访问「${targetPage}」视图`
                : `Current persona is not authorized to access page "${targetPage}"`,
          },
        };
      }

      const dept = resolveRequestedDept(args.department);
      const expensesAllowed = isDataSourceAllowed(eff, 'expenses');
      const laborAllowed = isDataSourceAllowed(eff, 'labor_cost');

      if (period === 'today') {
        const day = authorizedDataset.meta.latestBusinessDay;
        const snap = getDailyReportSnapshot(day, dept, role, authorizedDataset);
        return {
          ok: true,
          tool: toolName,
          authorized: true,
          scopeNote,
          rowCount: snap.txCount,
          data: {
            period: 'today',
            date: snap.date,
            department: getDepartmentLabel(dept),
            inflowCny: snap.inflowCny,
            outflowCny: expensesAllowed ? snap.outflowCny : null,
            netCashflowCny: expensesAllowed ? snap.netCashflowCny : null,
            txCount: snap.txCount,
            expensesRedacted: !expensesAllowed,
            laborCostRedacted: !laborAllowed,
          },
        };
      }

      if (period === 'month') {
        const snap = getMonthOverviewSnapshot({
          departmentKey: dept,
          role,
          includePeriodExpense: false,
          locale,
          dataset: authorizedDataset,
        });
        return {
          ok: true,
          tool: toolName,
          authorized: true,
          scopeNote,
          rowCount: snap.byDepartment.length,
          data: {
            period: 'month',
            month: snap.month,
            department: getDepartmentLabel(dept),
            inflowCny: snap.inflowCny,
            outflowCny: expensesAllowed ? snap.outflowCny : null,
            netCashflowCny: expensesAllowed ? snap.netCashflowCny : null,
            inTransitCny: snap.inTransitCny,
            departments: snap.byDepartment.map((d) => ({
              key: d.departmentKey,
              name: locale === 'zh' ? d.nameZh : d.nameEn,
              collectionCny: d.mtdCollectionCny,
              spendCny: expensesAllowed ? d.mtdSpendCny : null,
              netCashflowCny: expensesAllowed ? d.mtdNetCashflowCny : null,
            })),
            expensesRedacted: !expensesAllowed,
            laborCostRedacted: !laborAllowed,
          },
        };
      }

      const snap = getGlobalOverviewSnapshot({
        departmentKey: dept,
        role,
        includePeriodExpense: false,
        locale,
        dataset: authorizedDataset,
      });
      const topRisk = getTopRiskProjects(3, authorizedDataset);
      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: snap.byDepartment.length,
        data: {
          period: 'year',
          latestBusinessDay: authorizedDataset.meta.latestBusinessDay,
          currentMonth: authorizedDataset.meta.currentMonth,
          department: getDepartmentLabel(dept),
          ytdCollectionCny: snap.ytdCollectionCny,
          ytdSpendCny: expensesAllowed ? snap.ytdSpendCny : null,
          ytdNetCashflowCny: expensesAllowed ? snap.ytdNetCashflowCny : null,
          ytdInTransitCny: snap.ytdInTransitCny,
          departments: snap.byDepartment.map((d) => ({
            key: d.departmentKey,
            name: locale === 'zh' ? d.nameZh : d.nameEn,
            collectionCny: d.collectionCny,
            spendCny: expensesAllowed ? d.totalSpendCny : null,
            netCashflowCny: expensesAllowed ? d.netCashflowCny : null,
          })),
          topRiskProjects: topRisk.map((p) => ({
            contractNo: p.contractNo,
            name: p.name,
            city: p.city,
            advanceGapCny: p.advanceGapCny,
          })),
          expensesRedacted: !expensesAllowed,
          laborCostRedacted: !laborAllowed,
        },
      };
    }

    case 'bi_query_projects': {
      if (!isDataSourceAllowed(eff, 'contracts')) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:contracts',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy denies access to contracts/projects data source' },
        };
      }
      const deptFilter = typeof args.department === 'string' ? args.department.trim().toLowerCase() : '';
      const regionFilter = typeof args.region === 'string' ? args.region.trim().toLowerCase() : '';
      const stageFilter = typeof args.stage === 'string' ? args.stage.trim().toLowerCase() : '';
      const searchFilter = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
      const riskOnly = Boolean(args.riskOnly);
      const limit = clampLimit(args.limit, 15, 50);

      let rows = authorizedProjects;
      if (deptFilter && deptFilter !== 'all') {
        rows = rows.filter(
          (p) =>
            p.departmentKey.toLowerCase() === deptFilter ||
            p.departmentName.toLowerCase().includes(deptFilter),
        );
      }
      if (regionFilter && regionFilter !== 'all') {
        rows = rows.filter(
          (p) =>
            (p.regionKey ?? '').toLowerCase().includes(regionFilter) ||
            (p.region ?? '').toLowerCase().includes(regionFilter) ||
            (p.city ?? '').toLowerCase().includes(regionFilter),
        );
      }
      if (stageFilter) {
        rows = rows.filter(
          (p) =>
            p.statusKey.toLowerCase().includes(stageFilter) ||
            p.statusLabelZh.toLowerCase().includes(stageFilter) ||
            p.statusLabelEn.toLowerCase().includes(stageFilter),
        );
      }
      if (riskOnly) {
        rows = rows.filter(
          (p) =>
            p.isAtRisk ||
            p.advanceGapCny > 100000 ||
            (p.budgetBurnPct !== null && p.budgetBurnPct > 100),
        );
      }
      if (searchFilter) {
        rows = rows.filter((p) =>
          `${p.projectId} ${p.contractNo} ${p.name} ${p.client} ${p.city ?? ''} ${p.pm} ${p.salesOwner}`
            .toLowerCase()
            .includes(searchFilter),
        );
      }

      const sorted = [...rows].sort((a, b) => b.advanceGapCny - a.advanceGapCny || b.contractAmountCny - a.contractAmountCny);
      const sliced = sorted.slice(0, limit).map((p) => ({
        projectId: p.projectId,
        contractNo: p.contractNo,
        name: p.name,
        client: p.client,
        departmentKey: p.departmentKey,
        department: p.departmentName,
        city: p.city,
        region: p.region,
        stage: locale === 'zh' ? p.statusLabelZh : p.statusLabelEn,
        contractAmountCny: p.contractAmountCny,
        actualCollectionCny: p.actualCollectionCny,
        actualSpendCny: isDataSourceAllowed(eff, 'expenses') ? p.actualSpendCny : null,
        advanceGapCny: isDataSourceAllowed(eff, 'expenses') ? p.advanceGapCny : null,
      }));
      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: sorted.length,
        data: {
          totalMatched: sorted.length,
          returned: sliced.length,
          projects: sliced,
        },
      };
    }

    case 'bi_query_collections': {
      if (!isDataSourceAllowed(eff, 'collections')) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:collections',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy denies access to collections data source' },
        };
      }
      const deptFilter = typeof args.department === 'string' ? args.department.trim().toLowerCase() : '';
      const regionFilter = typeof args.region === 'string' ? args.region.trim().toLowerCase() : '';
      const dirFilter =
        args.direction === 'inflow' || args.direction === 'in_transit' ? args.direction : 'all';
      const monthFilter = typeof args.month === 'string' ? args.month.trim() : '';
      const limit = clampLimit(args.limit, 20, 50);

      let rows = authorizedRecords.filter(
        (r) => r.direction === 'inflow' || r.direction === 'in_transit',
      );
      if (dirFilter !== 'all') {
        rows = rows.filter((r) => r.direction === dirFilter);
      }
      if (deptFilter && deptFilter !== 'all') {
        rows = rows.filter(
          (r) =>
            r.departmentKey.toLowerCase() === deptFilter ||
            (r.attributionDept ?? '').toLowerCase().includes(deptFilter),
        );
      }
      if (regionFilter && regionFilter !== 'all') {
        rows = rows.filter(
          (r) =>
            (r.regionKey ?? '').toLowerCase().includes(regionFilter) ||
            (r.city ?? '').toLowerCase().includes(regionFilter),
        );
      }
      if (monthFilter) {
        rows = rows.filter((r) => r.month === monthFilter);
      }

      const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.amountCny - a.amountCny);
      const totalAmountCny = Math.round(sorted.reduce((s, r) => s + r.amountCny, 0) * 100) / 100;
      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: sorted.length,
        data: {
          totalMatched: sorted.length,
          totalAmountCny,
          rows: sorted.slice(0, limit).map((r) => ({
            id: r.id,
            date: r.date,
            direction: r.direction,
            projectName: r.projectName,
            contractNo: r.contractNo,
            department: getDepartmentLabel(r.departmentKey),
            city: r.city,
            amountCny: r.amountCny,
            riskKey: r.riskKey ?? 'none',
          })),
        },
      };
    }

    case 'bi_query_expenses': {
      if (!isDataSourceAllowed(eff, 'expenses')) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:expenses',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy denies access to expenses data source' },
        };
      }
      const laborAllowed = isDataSourceAllowed(eff, 'labor_cost');
      const periodAllowed = isDataSourceAllowed(eff, 'period_expenses');
      const catFilter = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
      if (catFilter && (catFilter === 'labor' || catFilter.includes('用工')) && !laborAllowed) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:labor_cost',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy denies access to labor_cost records' },
        };
      }
      const includePeriod = Boolean(args.includePeriodExpense);
      if (includePeriod && !periodAllowed) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:period_expenses',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy denies access to period_expenses records' },
        };
      }

      const deptFilter = typeof args.department === 'string' ? args.department.trim().toLowerCase() : '';
      const monthFilter = typeof args.month === 'string' ? args.month.trim() : '';
      const limit = clampLimit(args.limit, 20, 50);

      let rows = authorizedRecords.filter((r) => {
        if (r.direction !== 'outflow') return false;
        if (!includePeriod && r.isPeriodExpense) return false;
        if (!laborAllowed && (r.categoryKey === 'labor' || r.categoryKey === 'severance' || r.outflowBucket === 'exp_labor')) {
          return false;
        }
        return true;
      });
      if (deptFilter && deptFilter !== 'all') {
        rows = rows.filter(
          (r) =>
            r.departmentKey.toLowerCase() === deptFilter ||
            (r.attributionDept ?? '').toLowerCase().includes(deptFilter),
        );
      }
      if (catFilter) {
        rows = rows.filter(
          (r) =>
            r.categoryKey.toLowerCase().includes(catFilter) ||
            r.subCategory.toLowerCase().includes(catFilter),
        );
      }
      if (monthFilter) {
        rows = rows.filter((r) => r.month === monthFilter);
      }

      const sorted = [...rows].sort((a, b) => b.amountCny - a.amountCny);
      const totalAmountCny = Math.round(sorted.reduce((s, r) => s + r.amountCny, 0) * 100) / 100;
      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: sorted.length,
        data: {
          totalMatched: sorted.length,
          totalAmountCny,
          laborCostExcluded: !laborAllowed,
          periodExpenseExcluded: !periodAllowed,
          rows: sorted.slice(0, limit).map((r) => ({
            id: r.id,
            date: r.date,
            categoryKey: r.categoryKey,
            subCategory: r.subCategory,
            department: getDepartmentLabel(r.departmentKey),
            city: r.city,
            amountCny: r.amountCny,
            isPeriodExpense: r.isPeriodExpense,
          })),
        },
      };
    }

    case 'bi_query_people_cost': {
      const laborAllowed = isDataSourceAllowed(eff, 'labor_cost');
      const contractsAllowed = isDataSourceAllowed(eff, 'contracts');
      if (!laborAllowed && !contractsAllowed) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:labor_cost',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy denies access to people cost and labor_cost data' },
        };
      }
      if (!laborAllowed && !isPageAllowed('people-cost', eff) && !isPageAllowed('people-table', eff)) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:labor_cost',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy hides labor_cost and people-cost analytics for this persona' },
        };
      }

      const deptFilter = typeof args.department === 'string' ? args.department.trim().toLowerCase() : '';
      const searchFilter = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
      const limit = clampLimit(args.limit, 20, 50);

      let peopleRows = buildPeopleTableRows(
        authorizedDataset,
        eff,
        getDepartmentLabel,
        ctx.directoryUsers,
      );
      if (deptFilter && deptFilter !== 'all') {
        peopleRows = peopleRows.filter(
          (r) =>
            r.departmentKey.toLowerCase() === deptFilter ||
            r.departmentNameZh.toLowerCase().includes(deptFilter) ||
            r.departmentNameEn.toLowerCase().includes(deptFilter),
        );
      }
      if (searchFilter) {
        peopleRows = peopleRows.filter((r) =>
          `${r.displayName} ${r.departmentNameZh} ${r.primaryRole}`.toLowerCase().includes(searchFilter),
        );
      }

      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: peopleRows.length,
        data: {
          totalMatched: peopleRows.length,
          laborCostRedacted: !laborAllowed,
          people: peopleRows.slice(0, limit).map((p) => ({
            name: p.displayName,
            department: locale === 'zh' ? p.departmentNameZh : p.departmentNameEn,
            primaryRole: p.primaryRole,
            laborCostCny: p.laborCostHidden ? null : p.laborCostCny,
            totalCostCny: p.totalCostCny,
            ownedProjectCount: p.ownedProjectCount,
            associatedContractCny: p.associatedContractCny,
          })),
        },
      };
    }

    case 'bi_query_budget_reviews': {
      if (!isDataSourceAllowed(eff, 'budget_reviews')) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:budget_reviews',
          scopeNote,
          rowCount: 0,
          data: { error: 'V3 policy denies access to budget_reviews data source' },
        };
      }
      const deptFilter = typeof args.department === 'string' ? args.department.trim().toLowerCase() : '';
      const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';
      const limit = clampLimit(args.limit, 20, 50);

      let rows = authorizedBudgetReviews;
      if (deptFilter && deptFilter !== 'all') {
        rows = rows.filter(
          (br) =>
            br.departmentKey.toLowerCase() === deptFilter ||
            br.departmentName.toLowerCase().includes(deptFilter),
        );
      }
      if (statusFilter) {
        rows = rows.filter((br) => br.status.toLowerCase().includes(statusFilter));
      }

      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: rows.length,
        data: {
          totalMatched: rows.length,
          reviews: rows.slice(0, limit).map((br) => ({
            contractNo: br.contractNo,
            projectName: br.projectName,
            department: br.departmentName,
            status: br.status,
            approvedBudgetCny: br.approvedBudgetCny,
            reviewedDate: br.reviewedDate,
            reviewer: br.reviewer,
          })),
        },
      };
    }

    case 'bi_query_global_offices': {
      const period =
        args.period === 'today' || args.period === 'month' || args.period === 'year'
          ? args.period
          : 'year';
      const targetPage =
        period === 'today'
          ? 'overview-today'
          : period === 'month'
            ? 'overview-month'
            : 'overview';
      if (!eff.isAdmin && !isPageAllowed(targetPage, eff)) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: `PAGE_DENIED:${targetPage}`,
          scopeNote,
          rowCount: 0,
          data: {
            error:
              locale === 'zh'
                ? `当前身份无权访问「${targetPage}」全球项目区域数据`
                : `Current persona is not authorized to access global project region data for "${targetPage}"`,
          },
        };
      }
      const collectionsAllowed = isDataSourceAllowed(eff, 'collections');
      const contractsAllowed = isDataSourceAllowed(eff, 'contracts');
      if (!eff.isAdmin && !collectionsAllowed && !contractsAllowed) {
        return {
          ok: false,
          tool: toolName,
          authorized: false,
          deniedReason: 'DATA_SOURCE_DENIED:collections,contracts',
          scopeNote,
          rowCount: 0,
          data: {
            error:
              locale === 'zh'
                ? '当前身份无权访问回款或合同数据源，无法读取全球项目区域收支指标'
                : 'Current persona is denied both collections and contracts data sources',
          },
        };
      }

      const regionFilter = typeof args.region === 'string' ? args.region.trim().toLowerCase() : 'all';
      const allowedDepts = eff.isAdmin || varScope.isWildcard
        ? undefined
        : Array.from(varScope.allowedL1Set);

      let hubs = buildOfficeMapHubs(authorizedDataset, {
        mode: period,
        months: period === 'year' ? getMonthsForTimeRange('ytd', authorizedDataset) : undefined,
        allowedDepts,
        effectivePermissions: eff,
        directoryUsers: ctx.directoryUsers,
      });
      if (regionFilter && regionFilter !== 'all') {
        hubs = hubs.filter((h) => h.macroRegion === regionFilter);
      }

      const expensesAllowed = isDataSourceAllowed(eff, 'expenses');
      return {
        ok: true,
        tool: toolName,
        authorized: true,
        scopeNote,
        rowCount: hubs.length,
        data: {
          period,
          hubCount: hubs.length,
          hubs: hubs.map((h) => ({
            city: locale === 'zh' ? h.cityZh : h.cityEn,
            country: locale === 'zh' ? h.countryZh : h.countryEn,
            region: h.macroRegion,
            isHq: Boolean(h.isHq),
            collectionCny: collectionsAllowed ? h.collectionCny : null,
            spendCny: expensesAllowed ? h.spendCny : null,
            projectCount: contractsAllowed ? h.projectCount : 0,
            txCount: h.txCount,
            headcount: h.headcount,
          })),
        },
      };
    }

    default:
      return {
        ok: false,
        tool: toolName,
        authorized: false,
        deniedReason: 'UNKNOWN_TOOL',
        scopeNote,
        rowCount: 0,
        data: { error: `Unknown MCP tool: ${toolName}` },
      };
  }
}
