import type { PlatformRole } from './auth.ts';
import type { DataSourceActionCheckResult } from './domain-routes.ts';
import type {
  DataSourceAction,
  EffectiveDataSourcePermission,
  EffectivePermissionsResponse,
} from './permissions.ts';

/**
 * Resolved Policy Decision Point (PDP) mode for platform authorization:
 * - `'v3'` (DEFAULT): Built-in unified platform V3 permissions engine (zero external Cerbos dependency).
 * - `'http'`: Optional external Cerbos HTTP PDP adapter (enabled ONLY when `CERBOS_MODE=http`).
 */
export type AuthorizationPdpMode = 'v3' | 'http';

/**
 * Raw/normalized values accepted by `CERBOS_MODE`.
 * Unset / `'v3'` / `'disabled'` / legacy `'local'` all resolve to `pdpMode = 'v3'`.
 * Only `'http'` activates the optional external Cerbos HTTP PDP adapter.
 */
export type CerbosAdapterMode = 'v3' | 'disabled' | 'local' | 'http';

export type AuthorizationPdpProvider = 'v3_engine' | 'cerbos_http' | 'cerbos_local';

export type CerbosPlanKind =
  | 'KIND_ALWAYS_ALLOWED'
  | 'KIND_ALWAYS_DENIED'
  | 'KIND_CONDITIONAL'
  | 'ALWAYS_ALLOWED'
  | 'ALWAYS_DENIED'
  | 'CONDITIONAL';

export interface CerbosOperand {
  readonly expression?: {
    readonly operator: string;
    readonly operands: readonly CerbosOperand[];
  };
  readonly variable?: string;
  readonly value?: unknown;
}

export interface CerbosPlanInput {
  readonly kind: CerbosPlanKind;
  readonly condition?: CerbosOperand;
}

export interface CompiledDuckDbWhere {
  readonly allowed: boolean;
  readonly sql: string;
  readonly params: readonly unknown[];
}

export interface CerbosPrincipalAttr extends Record<string, unknown> {
  readonly status: 'active' | 'inactive';
  readonly env: 'dev' | 'ops-staging' | 'production';
  readonly is_demo_data: boolean;
  readonly primary_dept_id: string;
  readonly dept_ids: readonly string[];
  readonly ancestor_dept_ids: readonly string[];
  readonly allowed_dept_ids: readonly string[];
  readonly allowed_agg_dept_ids: readonly string[];
  readonly allowed_menus: readonly string[];
  readonly delegated_user_ids: readonly string[];
  readonly allowed_project_ids: readonly string[];
  readonly allow_detail_drilldown: boolean;
  readonly perm_version: number;
  readonly security_epoch: number;
  readonly custom: Readonly<Record<string, unknown>>;
}

export interface CerbosPrincipal {
  readonly id: string;
  readonly roles: readonly PlatformRole[];
  readonly attr: CerbosPrincipalAttr;
}

export interface CerbosResourceInput {
  readonly kind: string;
  readonly id?: string;
  readonly attr?: Readonly<Record<string, unknown>>;
}

export interface CerbosCheckRequest {
  readonly principal: CerbosPrincipal;
  readonly resource: CerbosResourceInput;
  readonly actions: readonly string[];
}

export type CerbosEffect = 'EFFECT_ALLOW' | 'EFFECT_DENY';

export interface CerbosCheckResponse {
  readonly resourceKind: string;
  readonly resourceId?: string;
  readonly actions: Readonly<Record<string, CerbosEffect>>;
}

export interface CerbosPlanRequest {
  readonly principal: CerbosPrincipal;
  readonly resource: {
    readonly kind: string;
    readonly attr?: Readonly<Record<string, unknown>>;
  };
  readonly action: string;
}

export type DeclarativeCondition =
  | { readonly kind: 'always' }
  | { readonly kind: 'never' }
  | { readonly kind: 'all'; readonly of: readonly DeclarativeCondition[] }
  | { readonly kind: 'any'; readonly of: readonly DeclarativeCondition[] }
  | { readonly kind: 'not'; readonly of: DeclarativeCondition }
  | {
      readonly kind: 'principal_attr_eq';
      readonly attr: string;
      readonly value: string | number | boolean;
    }
  | {
      readonly kind: 'principal_custom_eq';
      readonly key: string;
      readonly value: string | number | boolean;
    }
  | {
      readonly kind: 'principal_custom_includes';
      readonly key: string;
      readonly value: string;
    }
  | {
      readonly kind: 'resource_attr_eq';
      readonly attr: string;
      readonly value: string | number | boolean;
    }
  | {
      readonly kind: 'resource_attr_ne';
      readonly attr: string;
      readonly value: string | number | boolean;
    }
  | {
      readonly kind: 'resource_attr_is_not_null';
      readonly attr: string;
    }
  | {
      readonly kind: 'resource_attr_eq_principal_attr';
      readonly resourceAttr: string;
      readonly principalAttr: string;
    }
  | {
      readonly kind: 'resource_attr_in_principal_list';
      readonly resourceAttr: string;
      readonly principalAttr: string;
    }
  | {
      readonly kind: 'resource_attr_in_principal_custom_list';
      readonly resourceAttr: string;
      readonly customKey: string;
    }
  | {
      readonly kind: 'resource_attr_eq_principal_id';
      readonly resourceAttr: string;
    };

export interface DeclarativePolicyRule {
  readonly id?: string;
  readonly actions: readonly string[];
  readonly effect: CerbosEffect;
  readonly roles: readonly PlatformRole[];
  readonly condition?: DeclarativeCondition;
}

export interface DeclarativeCerbosPolicy {
  readonly id: string;
  readonly kind: 'resource';
  readonly resource: string;
  readonly version: string;
  readonly scope?: string;
  readonly description?: string;
  readonly disabled?: boolean;
  readonly layer: 'layer1_summary' | 'layer2_row';
  readonly rules: readonly DeclarativePolicyRule[];
}

export interface DomainCerbosPolicyBundle {
  readonly domainId: string;
  readonly defaultMenus: readonly string[];
  readonly policies: readonly DeclarativeCerbosPolicy[];
}

export type DetailDrilldownScope = 'all' | 'scoped' | 'denied';

export interface UiPermissionsSummary {
  readonly allowedMenus: readonly string[];
  readonly canDrilldownFromBoard: boolean;
  readonly allowedAggDeptIds: readonly string[];
  readonly detailDrilldownScope?: DetailDrilldownScope;
  readonly allowedDetailDeptIds?: readonly string[];
}

export interface SliceAuthzSummary {
  readonly name: string;
  readonly wave: 1 | 2;
  readonly layer: 'layer1_summary' | 'layer2_row';
  readonly targetKind: string;
  readonly allowed: boolean;
  readonly compiledWhere: CompiledDuckDbWhere;
}

export interface TwoLayerAuthzSnapshot {
  readonly principalId: string;
  readonly roles: readonly PlatformRole[];
  readonly permHash: string;
  readonly layer1: UiPermissionsSummary;
  readonly layer2: Readonly<Record<string, CompiledDuckDbWhere>>;
  readonly slices: readonly SliceAuthzSummary[];
  readonly canDrilldown: boolean;
  readonly detailScope: DetailDrilldownScope;
}

export interface AuthPermissionsResponse {
  readonly ok: true;
  readonly principalId: string;
  readonly roles: readonly PlatformRole[];
  readonly permHash: string;
  readonly permVersion: number;
  readonly securityEpoch: number;
  readonly policyRevision: number;
  readonly layer1: UiPermissionsSummary;
  readonly layer2: Readonly<Record<string, CompiledDuckDbWhere>>;
  readonly slices: readonly SliceAuthzSummary[];
}

export interface DrilldownRequest {
  readonly targetKind?: string;
  readonly isPublicDashboard?: boolean;
  readonly menuCode?: string;
  readonly plan?: CerbosPlanInput;
  readonly sliceName?: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly includeRows?: boolean;
}

export interface DrilldownResponse {
  readonly ok: true;
  readonly domainId: string;
  readonly targetKind: string;
  readonly layer: 'layer2_row';
  readonly allowed: boolean;
  readonly whereSql: string;
  readonly params: readonly unknown[];
  readonly permHash?: string;
  readonly rows: readonly unknown[];
  readonly totalCount?: number;
  readonly truncated?: boolean;
  readonly scopeMode?: DetailDrilldownScope;
  readonly reason?: 'policy_denied' | 'public_drilldown_blocked';
}

export interface AuthorizationPdpHealthStatus {
  readonly ok: boolean;
  readonly mode: AuthorizationPdpMode | 'local';
  readonly provider: AuthorizationPdpProvider;
  readonly detail?: string;
}

export interface AuthorizationPageAccessInput {
  readonly principal: CerbosPrincipal;
  readonly pageId: string;
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
}

export interface AuthorizationDataSourceActionInput {
  readonly principal?: CerbosPrincipal;
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
  readonly dataSourceKey: string;
  readonly action: DataSourceAction;
  readonly isAdmin?: boolean;
  readonly resourceId?: string;
  readonly resourceAttr?: Readonly<Record<string, unknown>>;
}

export interface AuthorizationPdpDecision {
  readonly allowed: boolean;
  readonly mode: AuthorizationPdpMode | 'local';
  readonly provider: AuthorizationPdpProvider;
  readonly reason?: string;
  readonly permission?: EffectiveDataSourcePermission;
}

/**
 * Domain-agnostic Policy Decision Point (PDP) contract unifying:
 * 1. Default built-in platform V3 permissions engine (`pdpMode: 'v3'`)
 * 2. Optional external Cerbos HTTP PDP adapter (`pdpMode: 'http'`, enabled ONLY when `CERBOS_MODE=http`)
 * 3. Backward-compatible injected custom/local evaluators in tests (`mode: 'local'`)
 */
export interface PlatformPolicyDecisionPoint {
  readonly mode: AuthorizationPdpMode | 'local';
  readonly provider: AuthorizationPdpProvider;
  checkResources(req: CerbosCheckRequest): Promise<CerbosCheckResponse>;
  planResources(req: CerbosPlanRequest): Promise<CerbosPlanInput>;
  checkPageAccess(input: AuthorizationPageAccessInput): Promise<AuthorizationPdpDecision>;
  checkDataSourceAction(
    input: AuthorizationDataSourceActionInput,
  ): Promise<DataSourceActionCheckResult>;
  upsertPolicies(policies: readonly DeclarativeCerbosPolicy[]): Promise<void>;
  healthCheck(): Promise<AuthorizationPdpHealthStatus>;
}

export type AuthorizationPdp = PlatformPolicyDecisionPoint;
