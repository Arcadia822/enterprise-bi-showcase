import type { DomainAgentGuideExtension } from './agent-guide.ts';
import type {
  AuthProviderId,
  AuthProvidersResponse,
  AuthSessionView,
  AuthUserIdentity,
  Locale,
  OrgDepartmentNode,
  OrgUserNode,
} from './auth.ts';
import type { CerbosPrincipal, CompiledDuckDbWhere, DomainCerbosPolicyBundle } from './cerbos.ts';
import type { DomainRouteRegistrationContext, DomainRouter } from './domain-routes.ts';
import type {
  McpStarterDashboardProvider,
  McpStarterDataSourceDescriptor,
  McpStarterFunnelConfig,
  McpStarterMetricDescriptor,
  McpStarterSavedViewsProvider,
  McpToolExecutionContext,
  McpToolTier,
} from './mcp.ts';
import type { BatchObservabilityFacet, DomainObservabilitySpec } from './observability.ts';
import type {
  DataSourceAction,
  DomainPermissionsCatalog,
  EffectiveDataSourcePermission,
  EffectivePermissionsResponse,
} from './permissions.ts';
import type { DomainReportSnapshotProvider } from './reports.ts';

export type BiShellAuthPhase = 'checking' | 'unauthenticated' | 'authenticated';

export interface BiShellNotice {
  readonly kind: 'purged' | 'expired' | 'signed_out' | 'auth_error';
  readonly tone: 'info' | 'warning' | 'danger';
  readonly text: string;
  readonly code?: string;
}

export interface BiShellStorage {
  readonly get: (key: string) => string | null;
  readonly set: (key: string, value: string) => void;
  readonly remove: (key: string) => void;
}

export interface BiShellLoginOptions {
  readonly provider?: AuthProviderId;
  readonly personaId?: string;
  readonly returnTo?: string;
  readonly prompt?: 'consent' | 'login' | 'select_account';
}

export interface BiShellGuestLoginResult {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
}

export interface BiShellRuntimeContext {
  readonly plugin: BiDomainPlugin;
  readonly authEnabled: boolean;
  readonly authPhase: BiShellAuthPhase;
  readonly user: AuthUserIdentity | null;
  readonly session: AuthSessionView | null;
  readonly providers: AuthProvidersResponse | null;
  readonly guestEnabled?: boolean;
  readonly isGuest?: boolean;
  readonly loadingProviders: boolean;
  readonly providersError: string | null;
  readonly notice: BiShellNotice | null;
  readonly signingOut: boolean;
  readonly locale: Locale;
  readonly setLocale: (next: Locale) => void;
  readonly toggleLocale: () => void;
  readonly privacyMask?: boolean;
  readonly setPrivacyMask?: (masked: boolean) => void;
  readonly togglePrivacyMask?: () => void;
  readonly retryProviders: () => void;
  readonly loginWithProvider: (options?: BiShellLoginOptions) => void;
  readonly loginAsGuest?: (returnTo?: string) => Promise<BiShellGuestLoginResult>;
  readonly logout: () => Promise<void>;
  readonly getAccessToken: () => string | null;
  readonly getSessionAbortSignal?: () => AbortSignal | null;
  readonly fetchProtected?: typeof fetch;
  readonly fetchImpl?: typeof fetch;
  readonly registerCachePurgeHook?: (hook: () => Promise<void> | void) => () => void;
  readonly syncPolicyRevision?: (permHash: string, policyRevision: number) => void;
  readonly apiBaseUrl?: string;
  readonly storage: BiShellStorage;
}

export type DomainNavIcon =
  | ((props: {
      size?: number | string;
      strokeWidth?: number | string;
      className?: string;
    }) => unknown)
  | (new (props: {
      size?: number | string;
      strokeWidth?: number | string;
      className?: string;
    }) => unknown)
  | { readonly $$typeof: symbol };

export interface DomainNavItem {
  readonly id: string;
  readonly menuCode: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly order: number;
  /** Optional custom icon component rendered in AppShell sidebar (defaults to LayoutGrid when omitted). */
  readonly icon?: DomainNavIcon;
}

export interface DomainMetricSample {
  readonly id: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly value: string;
  readonly tone?: 'neutral' | 'positive' | 'warning';
}

export type LocalizedBrandName = string | { readonly zh: string; readonly en: string };

export function resolveBrandName(name: LocalizedBrandName, locale: Locale): string {
  if (typeof name === 'string') {
    return name;
  }
  const preferred = locale === 'zh' ? name.zh : name.en;
  const fallback = locale === 'zh' ? name.en : name.zh;
  return preferred.trim() || fallback.trim();
}

export interface DomainBrandConfig {
  readonly name: LocalizedBrandName;
  readonly shortName: string;
  readonly defaultLocale: Locale;
  readonly disclaimer?: { readonly zh: string; readonly en: string };
}

export interface DomainRouteContext {
  readonly locale: Locale;
  readonly routeId: string;
}

export interface DomainShellRouteRenderContext {
  readonly runtime: BiShellRuntimeContext;
  readonly routeId: string;
  readonly pathname: string;
  readonly search: string;
  readonly navigate: (routeOrPath: string) => void;
}

export interface DomainShellMobileBottomNavContext extends DomainShellRouteRenderContext {
  /** Allowed page IDs enforced by effective permissions (`null` when unrestricted). */
  readonly allowedPages: readonly string[] | null;
  /** Ordered navigation items already filtered by `allowedPages`. */
  readonly navItems: readonly DomainNavItem[];
  readonly effectivePermissions: EffectivePermissionsResponse | null;
  readonly isAdmin: boolean;
}

export type DomainShellRouteLayout = 'default' | 'inbox' | 'table' | 'detail';

export interface DomainShellRouteDescriptor {
  readonly id: string;
  readonly path?: string;
  readonly fullBleed?: boolean;
  /** Optional page layout archetype hint for shell chrome (e.g. 'inbox' shows header divider and full-bleed split pane). */
  readonly layout?: DomainShellRouteLayout;
  /** Explicit override for the AppShell main header bottom divider (defaults to true only for 'inbox' layout). */
  readonly headerDivider?: boolean;
  readonly render: (ctx: DomainShellRouteRenderContext) => unknown;
}

export type ShellNotificationTone = 'info' | 'warning' | 'danger' | 'success';

export interface ShellNotificationItem {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly timestamp?: string;
  readonly read?: boolean;
  readonly tone?: ShellNotificationTone;
  readonly category?: string;
  readonly href?: string;
  readonly route?: string;
}

export interface DomainShellNotificationsConfig {
  readonly items: readonly ShellNotificationItem[];
  readonly unreadCount?: number;
  readonly loading?: boolean;
  readonly emptyLabel?: { readonly zh: string; readonly en: string };
  readonly onSelectNotification?: (item: ShellNotificationItem) => void;
  readonly onMarkAllRead?: () => void | Promise<void>;
  readonly onViewAll?: () => void;
  readonly viewAllLabel?: { readonly zh: string; readonly en: string };
}

export interface DomainShellRoleLandingContext {
  readonly runtime: BiShellRuntimeContext;
  readonly permissions: EffectivePermissionsResponse | null;
  readonly allowedPages: readonly string[] | null;
}

export interface DomainShellFeatures {
  /** Opt-in top-right privacy mask ("打码") toggle and ⌘⇧M shortcut. Default false (only BI domains opt in). */
  readonly privacyMask?: boolean;
  /** Built-in standard /permissions route and sidebar footer entry. Default true. */
  readonly permissions?: boolean;
  /**
   * Enable built-in AI & Agent/MCP access surfaces (sidebar Agent banner, AgentAccessDialog,
   * AI assistant session group in SettingsModal, and AI synthesis badges).
   * Default true for backward compatibility; set false for zero-residue no-AI applications.
   */
  readonly aiEnabled?: boolean;
}

export interface DomainShellConfig {
  /** Optional feature flags controlling built-in AppShell capabilities. */
  readonly features?: DomainShellFeatures;
  /**
   * Shorthand alias for `features.aiEnabled` (takes effect when `features.aiEnabled` is omitted).
   * Default true; set false for zero-residue no-AI applications.
   */
  readonly aiEnabled?: boolean;
  /** Optional custom brand mark rendered in sidebar, Login, Device, and Status pages. */
  readonly renderBrandLogo?: (props: { readonly size?: number }) => unknown;
  /** Optional domain-level providers wrapping the shell & routes. */
  readonly renderProviders?: (props: {
    readonly runtime: BiShellRuntimeContext;
    readonly children: unknown;
  }) => unknown;
  /** Optional declarative route descriptors rendered inside the shell workspace. */
  readonly routes?: readonly DomainShellRouteDescriptor[];
  /** Optional dynamic route renderer (e.g. detail routes or custom transitions). */
  readonly renderRoute?: (ctx: DomainShellRouteRenderContext) => unknown;
  /** Optional custom workspace shell frame slot (defaults to @local-bi/app-shell ScreenShell frame). */
  readonly renderWorkspaceShell?: (props: {
    readonly runtime: BiShellRuntimeContext;
    readonly children: unknown;
  }) => unknown;
  /** Optional custom platform page slots when a domain binds domain-scoped context/i18n. */
  readonly renderLoginPage?: (props: { readonly runtime: BiShellRuntimeContext }) => unknown;
  readonly renderDeviceVerifyPage?: (props: { readonly runtime: BiShellRuntimeContext }) => unknown;
  readonly renderStatusPage?: (props: { readonly runtime: BiShellRuntimeContext }) => unknown;
  /** Optional global overlays mounted alongside the authenticated workspace (e.g. drilldown modal). */
  readonly renderOverlays?: (props: { readonly runtime: BiShellRuntimeContext }) => unknown;
  /** Optional mobile (<640px) bottom navigation slot rendered inside ScreenShell (gated on permissions). */
  readonly renderMobileBottomNav?: (ctx: DomainShellMobileBottomNavContext) => unknown;
  /**
   * Optional role-aware landing route resolver SPI invoked when landing on `/` or redirecting
   * from an unauthorized route. Falls back to `effectivePermissions.defaultLandingRoute`.
   */
  readonly resolveRoleLandingRoute?: (ctx: DomainShellRoleLandingContext) => string | null | undefined;
  /**
   * Optional lightweight in-app Notification / Todo Inbox Bell SPI rendered in AppShell header.
   * Renders nothing when omitted or null.
   */
  readonly notifications?: DomainShellNotificationsConfig | null;
  /**
   * Optional hook-friendly resolver called inside AppShell frame to derive live inbox notifications.
   * Renders nothing when returning null/undefined.
   */
  readonly useNotifications?: (
    runtime: BiShellRuntimeContext,
  ) => DomainShellNotificationsConfig | null | undefined;
  /** Optional external documentation link shown in the default sidebar footer menu. */
  readonly docsUrl?: string;
  /** Optional standalone external StatusPage URL (http:// or https://); when unset, falls back to in-app /status view. */
  readonly statusPageUrl?: string;
  /** Enable guest sign-in CTA on LoginPage when auth providers report guestEnabled=true. Default false. */
  readonly allowGuestLogin?: boolean;
  /** Whether MCP write scope (--allow-write / mcp:write) notes are shown in AgentAccessDialog. Default true. */
  readonly supportsMcpWrite?: boolean;
  /** Optional footer attribution label displayed on LoginPage / StatusPage. */
  readonly builtWithLabel?: { readonly zh: string; readonly en: string };
  /** When true, authenticated /device visits without ?user_code= redirect to workspace settings instead of showing manual code input. */
  readonly redirectEmptyDeviceToSettings?: boolean;
  /** When false, AppShellProvider skips syncing document theme/timezone attributes so a domain provider can own them without conflict. */
  readonly manageAppearance?: boolean;
}

/**
 * Lightweight required core plugin contract for any application hosted in the shell
 * (OLTP apps, operational consoles, or BI analytics workbenches).
 */
export interface CoreAppDomainPlugin {
  readonly domainId: string;
  readonly storagePrefix: string;
  readonly brand: DomainBrandConfig;
  readonly navigation: {
    readonly defaultRoute: string;
    readonly items: readonly DomainNavItem[];
  };
  readonly getPageTitle: (ctx: DomainRouteContext) => string;
  /** Declarative @local-bi/app-shell mounting configuration (preferred over legacy renderApp). */
  readonly shell?: DomainShellConfig;
  /** @deprecated Prefer declarative `shell` slots; kept only for legacy tests/plugins. */
  readonly renderApp?: (runtime: BiShellRuntimeContext) => unknown;
  /** Optional BI search alias mapping facet. */
  readonly search?: {
    readonly fieldAliases: Record<string, string>;
  };
  /** Optional domain enum label formatter facet. */
  readonly i18n?: {
    readonly formatEnumLabel: (group: string, code: string, locale: Locale) => string;
  };
  /** Optional starter summary metrics displayed when renderApp is omitted. */
  readonly sampleSummary?: readonly DomainMetricSample[];
  /** Optional domain observability metadata. */
  readonly observability?: DomainObservabilitySpec;
  /** Optional batch/ETL observability threshold facet. */
  readonly batchObservability?: BatchObservabilityFacet;
}

/** Backward-compatible alias for BI domains implementing CoreAppDomainPlugin. */
export type BiDomainPlugin = CoreAppDomainPlugin;

export interface SliceDescriptor {
  readonly name: string;
  readonly lakeArtifact: string;
  readonly wave: 1 | 2;
  readonly layer?: 'layer1_summary' | 'layer2_row';
  readonly cerbosResource: string;
  readonly cerbosAction: string;
  readonly targetKind: string;
  readonly orderBy: readonly string[];
  readonly maxRowsHardLimit?: number;
  readonly warmupTier?: 1 | 2 | 3;
  readonly warmupPriority?: number;
  readonly edgeCacheable?: boolean;
  readonly optionalInLegacyManifest?: boolean;
}

export type ColumnWhitelist = Record<
  string,
  Record<string, { readonly col: string; readonly duckdbType: 'VARCHAR' | 'BOOLEAN' | 'DATE' | 'DOUBLE' }>
>;

export interface DomainMcpToolDef {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  readonly tier?: McpToolTier;
  readonly targetKind?: string;
  readonly cerbosAction?: string;
  readonly sliceName?: string;
  /** Required for writable tools (readOnly: false): V3 dataSourceKey checked before execution. */
  readonly dataSourceKey?: string;
  /** Required for writable tools (readOnly: false): V3 DataSourceAction (e.g. 'create' | 'update' | 'delete' | 'write'). */
  readonly requiredAction?: DataSourceAction;
  /** Optional MCP tool annotation overrides for writable tools. */
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly inputSchema?: Readonly<Record<string, unknown>>;
  readonly execute?: (
    args: Readonly<Record<string, unknown>>,
    ctx: McpToolExecutionContext,
  ) => Promise<unknown> | unknown;
}

export interface DomainDirectoryFixtures {
  readonly departments: readonly OrgDepartmentNode[];
  readonly users: readonly OrgUserNode[];
}

export interface DataSourcePermissionsRowFilterInput {
  readonly targetKind: string;
  readonly sliceName?: string;
  readonly activeDataSourceKey?: string;
  readonly principal: CerbosPrincipal;
  readonly dataSourcePermissions: Readonly<Record<string, EffectiveDataSourcePermission>>;
  readonly rows: readonly Record<string, unknown>[];
}

export interface DataSourcePermissionsWhereCompileInput {
  readonly targetKind: string;
  readonly sliceName?: string;
  readonly activeDataSourceKey?: string;
  readonly principal: CerbosPrincipal;
  readonly dataSourcePermissions: Readonly<Record<string, EffectiveDataSourcePermission>>;
  readonly availableColumns?: readonly string[];
}

export interface DrilldownConfigSpec {
  readonly lakeGlob: string;
  readonly searchDocColumn: '_search_doc';
  readonly defaultOrderBy: string;
}

/**
 * Optional lakehouse / Parquet slice query capability facet for BI & analytics domains.
 * Non-BI OLTP apps omit this facet and do not need to declare Parquet slices or _search_doc.
 */
export interface LakehouseSlicesFacet {
  readonly slices?: readonly SliceDescriptor[];
  readonly columnWhitelists?: ColumnWhitelist;
  readonly drilldownConfig?: DrilldownConfigSpec;
}

/**
 * Lightweight core API domain extension contract shared by all apps (BI and non-BI).
 */
export interface CoreApiDomainExtension {
  readonly domainId: string;
  readonly mcpTools?: readonly DomainMcpToolDef[];
  readonly mcpServerInfo?: {
    readonly name: string;
    readonly version?: string;
  };
  readonly cerbos?: DomainCerbosPolicyBundle;
  readonly enrichPrincipal?: (principal: CerbosPrincipal) => CerbosPrincipal;
  readonly filterRowsByDataSourcePermissions?: (
    input: DataSourcePermissionsRowFilterInput,
  ) => readonly Record<string, unknown>[];
  readonly compileDataSourcePermissionsWhere?: (
    input: DataSourcePermissionsWhereCompileInput,
  ) => CompiledDuckDbWhere | null;
  readonly observability?: DomainObservabilitySpec;
  readonly batchObservability?: BatchObservabilityFacet;
  readonly directoryFixtures?: DomainDirectoryFixtures;
  readonly permissionsCatalog?: DomainPermissionsCatalog;
  readonly dataSourceCatalog?: readonly McpStarterDataSourceDescriptor[];
  readonly metricCatalog?: readonly McpStarterMetricDescriptor[];
  readonly dashboardProviders?: readonly McpStarterDashboardProvider[];
  readonly savedViewsProvider?: McpStarterSavedViewsProvider;
  readonly funnelConfigs?: readonly McpStarterFunnelConfig[];
  readonly agentGuide?: DomainAgentGuideExtension;
  readonly reportSnapshotProvider?: DomainReportSnapshotProvider;
  /** Optional controlled business HTTP route registration mounted under the domain route namespace. */
  readonly registerRoutes?: (router: DomainRouter, ctx: DomainRouteRegistrationContext) => void;
}

export interface ApiDomainExtension extends CoreApiDomainExtension, LakehouseSlicesFacet {}

export function hasLakehouseSlicesFacet(
  ext: ApiDomainExtension,
): ext is ApiDomainExtension & {
  readonly slices: readonly SliceDescriptor[];
  readonly columnWhitelists: ColumnWhitelist;
} {
  return (
    Array.isArray(ext.slices) &&
    ext.slices.length > 0 &&
    ext.columnWhitelists !== undefined &&
    Object.keys(ext.columnWhitelists).length > 0
  );
}

export function hasBatchObservabilityFacet(spec: {
  readonly observability?: DomainObservabilitySpec;
  readonly batchObservability?: BatchObservabilityFacet;
}): boolean {
  return (
    spec.batchObservability !== undefined ||
    spec.observability?.batch !== undefined ||
    spec.observability?.alertThresholds !== undefined
  );
}
