import type { CerbosPrincipal } from './cerbos.ts';
import type { DataSourceActionCheckResult, DomainSqlExecutor } from './domain-routes.ts';
import type { DataSourceAction, EffectivePermissionsResponse } from './permissions.ts';

export type McpToolTier = 'starter' | 'domain';

export type McpStarterFieldType =
  | 'string'
  | 'number'
  | 'currency'
  | 'date'
  | 'boolean'
  | 'enum'
  | 'user'
  | 'org_hierarchy';

export interface McpStarterBilingualText {
  readonly zh: string;
  readonly en: string;
}

export interface McpStarterFieldEnumOption {
  readonly value: string;
  readonly label: McpStarterBilingualText;
}

export interface McpStarterFieldDescriptor {
  readonly key: string;
  readonly aliases?: readonly string[];
  readonly label: McpStarterBilingualText;
  readonly description?: McpStarterBilingualText;
  readonly type: McpStarterFieldType;
  readonly unit?: string;
  readonly filterable?: boolean;
  readonly sortable?: boolean;
  readonly groupable?: boolean;
  readonly aggregatable?: boolean;
  readonly enumOptions?: readonly McpStarterFieldEnumOption[];
  readonly supportedOperators?: readonly string[];
  readonly orgSubNodeField?: string;
  readonly orgSubNodeIgnoreValues?: readonly string[];
  readonly orgPathField?: string;
}

export interface SliceValueRemapSumColumn {
  readonly column: string;
  readonly castType?: 'DOUBLE' | 'BIGINT';
  readonly roundDecimals?: number;
}

export interface SliceValueRemap {
  readonly column: string;
  readonly matchValues: readonly string[];
  readonly replacement: string;
  readonly sumColumns?: readonly SliceValueRemapSumColumn[];
}

export interface McpStarterDataSourceDescriptor {
  readonly key: string;
  readonly permissionDataSourceKey?: string;
  readonly label: McpStarterBilingualText;
  readonly description: McpStarterBilingualText;
  readonly primaryEntityType: string;
  readonly sliceName: string;
  readonly fallbackSliceName?: string;
  readonly targetKind?: string;
  readonly cerbosAction?: string;
  readonly defaultSort?: { readonly field: string; readonly direction: 'asc' | 'desc' };
  readonly defaultColumns?: readonly string[];
  readonly dateField?: string;
  readonly orgField?: string;
  readonly fields: readonly McpStarterFieldDescriptor[];
  readonly rowPredicate?: (row: Record<string, unknown>) => boolean;
  readonly authorizeAccess?: (ctx: {
    readonly principal: CerbosPrincipal;
    readonly effectivePermissions: EffectivePermissionsResponse | null;
  }) => boolean;
  readonly filterAllowedFields?: (
    fields: readonly McpStarterFieldDescriptor[],
    ctx: {
      readonly principal: CerbosPrincipal;
      readonly effectivePermissions: EffectivePermissionsResponse | null;
    },
  ) => readonly McpStarterFieldDescriptor[];
  readonly filterRowsByPrincipal?: (
    rows: readonly Record<string, unknown>[],
    ctx: {
      readonly principal: CerbosPrincipal;
      readonly effectivePermissions: EffectivePermissionsResponse | null;
    },
  ) => readonly Record<string, unknown>[];
  readonly getParquetValueRemaps?: (ctx: {
    readonly principal: CerbosPrincipal;
    readonly effectivePermissions: EffectivePermissionsResponse | null;
  }) => readonly SliceValueRemap[];
}

export interface McpStarterMetricDescriptor {
  readonly key: string;
  readonly name: McpStarterBilingualText;
  readonly description: McpStarterBilingualText;
  readonly formula: string;
  readonly unit?: string;
  readonly dataSources: readonly string[];
  readonly dimensions?: readonly string[];
  readonly category?: string;
}

export interface McpStarterDashboardKpi {
  readonly key: string;
  readonly label: McpStarterBilingualText;
  readonly value: number | string | null;
  readonly formattedValue?: string;
  readonly unit?: string;
  readonly tone?: 'neutral' | 'positive' | 'warning' | 'danger';
  readonly delta?: number | null;
  readonly deltaPct?: number | null;
}

export interface McpStarterDashboardBreakdownItem {
  readonly key: string;
  readonly label: string;
  readonly metrics: Readonly<Record<string, number | string | null>>;
}

export interface McpStarterDashboardBreakdown {
  readonly key: string;
  readonly title: McpStarterBilingualText;
  readonly dimension: string;
  readonly items: readonly McpStarterDashboardBreakdownItem[];
}

export interface McpStarterDashboardSummaryResult {
  readonly pageId: string;
  readonly title: McpStarterBilingualText;
  readonly dataVersion: string;
  readonly publishedAt: string | null;
  readonly appliedFilters: Readonly<Record<string, unknown>>;
  readonly kpis: readonly McpStarterDashboardKpi[];
  readonly breakdowns: readonly McpStarterDashboardBreakdown[];
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface McpStarterDashboardComputeContext {
  readonly domainId: string;
  readonly dataVersion: string;
  readonly publishedAt: string | null;
  readonly principal: CerbosPrincipal;
  readonly effectivePermissions: EffectivePermissionsResponse | null;
  readonly readAuthorizedDataSourceRows: (dataSourceKey: string) => Promise<{
    readonly authorized: boolean;
    readonly rows: readonly Record<string, unknown>[];
  }>;
  readonly readAuthorizedSliceRows: (
    sliceName: string,
    options?: { readonly dataSourceKey?: string },
  ) => Promise<{
    readonly authorized: boolean;
    readonly rows: readonly Record<string, unknown>[];
  }>;
}

export interface McpStarterDashboardProvider {
  readonly pageId: string;
  readonly title: McpStarterBilingualText;
  readonly description?: McpStarterBilingualText;
  readonly requiredDataSources?: readonly string[];
  readonly computeSummary: (
    params: Readonly<Record<string, unknown>>,
    ctx: McpStarterDashboardComputeContext,
  ) => Promise<McpStarterDashboardSummaryResult> | McpStarterDashboardSummaryResult;
}

export interface McpStarterViewFilter {
  readonly field: string;
  readonly operator: string;
  readonly value?: unknown;
  readonly values?: readonly unknown[];
  readonly mode?: 'exact' | 'self_and_descendants';
}

export interface McpStarterViewSort {
  readonly field: string;
  readonly direction: 'asc' | 'desc';
}

export interface McpStarterViewSummaryMetric {
  readonly field?: string;
  readonly op: 'count' | 'sum' | 'avg' | 'min' | 'max' | 'count_distinct';
  readonly alias: string;
}

export interface McpStarterViewDefinition {
  readonly id: string;
  readonly name: McpStarterBilingualText;
  readonly description?: McpStarterBilingualText;
  readonly kind: 'preset' | 'saved';
  readonly pageId: string;
  readonly dataSource: string;
  readonly columns?: readonly string[];
  readonly filters?: readonly McpStarterViewFilter[];
  readonly sort?: readonly McpStarterViewSort[];
  readonly defaultLimit?: number;
  readonly summaryMetrics?: readonly McpStarterViewSummaryMetric[];
}

export interface McpStarterSavedViewsProvider {
  readonly listViews: (ctx: {
    readonly domainId: string;
    readonly principal: CerbosPrincipal;
  }) => Promise<readonly McpStarterViewDefinition[]> | readonly McpStarterViewDefinition[];
}

export interface McpStarterFunnelConfig {
  readonly id: string;
  readonly name: McpStarterBilingualText;
  readonly description?: McpStarterBilingualText;
  readonly pageId?: string;
  readonly dataSource: string;
  readonly stageField: string;
  readonly stages: readonly string[];
  readonly conversionMode?: 'cumulative' | 'independent';
  readonly valueField?: string;
  readonly valueAggregation?: 'count' | 'sum' | 'avg';
  readonly entityKeyField?: string;
  readonly defaultSegmentBy?: string;
}

export interface McpSliceQueryOptions {
  readonly limit?: number;
  readonly offset?: number;
}

export interface McpTargetKindFilterOptions {
  readonly action?: string;
  readonly isPublicDashboard?: boolean;
}

export interface McpToolExecutionContext {
  readonly domainId: string;
  readonly dataVersion: string;
  readonly principal: CerbosPrincipal;
  readonly whereSql: string;
  readonly whereParams: readonly (string | number | boolean)[];
  readonly maxRows: number;
  readonly grantedScopes?: readonly string[];
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
  readonly domainDb?: DomainSqlExecutor | null;
  readonly checkDataSourceAction?: (
    dataSourceKey: string,
    action: DataSourceAction,
  ) => DataSourceActionCheckResult;
  readonly readSliceRows: (
    sliceName: string,
    options?: McpSliceQueryOptions,
  ) => readonly Record<string, unknown>[] | Promise<readonly Record<string, unknown>[]>;
  readonly filterRowsForTargetKind?: (
    targetKind: string,
    rows: readonly Record<string, unknown>[],
    options?: McpTargetKindFilterOptions,
  ) => Promise<readonly Record<string, unknown>[]>;
}

export interface McpToolDescriptorView {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  readonly tier?: McpToolTier;
  readonly targetKind?: string;
  readonly sliceName?: string;
  readonly dataSourceKey?: string;
  readonly requiredAction?: DataSourceAction;
  readonly requiredScope?: 'mcp:read' | 'mcp:write';
  readonly inputSchema?: Readonly<Record<string, unknown>>;
  readonly authorized: boolean;
}

export interface McpToolsListResponse {
  readonly ok: true;
  readonly domainId: string;
  readonly dataVersion: string;
  readonly securityEpoch: number;
  readonly permHash: string;
  readonly tools: readonly McpToolDescriptorView[];
}

export interface McpToolCallRequest {
  readonly name: string;
  readonly arguments?: Readonly<Record<string, unknown>>;
}

export interface McpToolCallResult {
  readonly ok: true;
  readonly domainId: string;
  readonly tool: string;
  readonly readOnly: boolean;
  readonly tier?: McpToolTier;
  readonly dataVersion: string;
  readonly securityEpoch: number;
  readonly permHash: string;
  readonly whereSql?: string;
  readonly data: unknown;
}
