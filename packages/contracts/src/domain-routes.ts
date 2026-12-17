import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AuthSessionView, AuthUserIdentity } from './auth.ts';
import type { PermAuditChannel, PermAuditDecision } from './control-plane.ts';
import type { ErrorCode } from './errors.ts';
import type {
  DataSourceAction,
  EffectiveDataSourcePermission,
  EffectivePermissionsResponse,
} from './permissions.ts';

export type DomainRouteMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface DomainSqlQueryResult<Row = Record<string, unknown>> {
  readonly rows: readonly Row[];
  readonly rowCount: number;
}

/**
 * Controlled OLTP PostgreSQL business-table SQL executor injected into domain routes
 * and writable MCP tools. Backed by the least-privilege `app_domain_rw` role
 * (never `app_control_rw`) and guarded against platform auth/control-plane secret tables.
 */
export interface DomainSqlExecutor {
  query<Row = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<DomainSqlQueryResult<Row>>;
  withTransaction?<T>(fn: (tx: DomainSqlExecutor) => Promise<T>): Promise<T>;
}

export interface DomainAuditLogInput {
  readonly eventAction: string;
  readonly resourceKind?: string | null;
  readonly targetUserId?: string | null;
  readonly decision?: PermAuditDecision;
  readonly channel?: PermAuditChannel;
  readonly detail?: Readonly<Record<string, unknown>>;
}

export interface DataSourceActionCheckResult {
  readonly allowed: boolean;
  readonly dataSourceKey: string;
  readonly action: DataSourceAction;
  readonly reason?:
    | 'platform_admin'
    | 'action_permitted'
    | 'invalid_input'
    | 'permissions_unavailable'
    | 'data_source_not_found'
    | 'data_source_denied'
    | 'action_not_permitted';
  readonly permission?: EffectiveDataSourcePermission;
}

export type PlatformRequestAuthMethod = 'cookie' | 'bearer' | 'both';

export type PlatformCsrfCheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/**
 * First-class, domain-agnostic request context provided to controlled domain HTTP routes.
 */
export interface PlatformRequestContext {
  readonly domainId: string;
  readonly method: string;
  readonly path: string;
  readonly url: URL;
  readonly params: Readonly<Record<string, string>>;
  readonly user: AuthUserIdentity;
  readonly session: AuthSessionView;
  readonly authMethod: PlatformRequestAuthMethod;
  readonly isAdmin: boolean;
  readonly effectivePermissions: EffectivePermissionsResponse;
  readonly verifyCsrf: () => PlatformCsrfCheckResult;
  readonly auditLog: (entry: DomainAuditLogInput) => Promise<void>;
  readonly checkDataSourceAction: (
    dataSourceKey: string,
    action: DataSourceAction,
  ) => DataSourceActionCheckResult;
  readonly requireDataSourceAction: (
    dataSourceKey: string,
    action: DataSourceAction,
  ) => DataSourceActionCheckResult;
  readonly domainDb: DomainSqlExecutor | null;
  readonly requireDomainDb: () => DomainSqlExecutor;
  readonly readJsonBody: (maxBytes?: number) => Promise<Record<string, unknown>>;
  readonly sendJson: (
    statusCode: number,
    payload: unknown,
    extraHeaders?: Record<string, string>,
  ) => void;
  readonly sendError: (statusCode: number, code: ErrorCode, message: string) => void;
}

export interface DomainRouteOptions {
  readonly requiredDataSourceAction?: {
    readonly dataSourceKey: string;
    readonly action: DataSourceAction;
  };
  readonly requireAdmin?: boolean;
  readonly auditAction?: string;
  readonly resourceKind?: string;
}

export type DomainRouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  ctx: PlatformRequestContext,
) => Promise<void> | void;

export interface DomainRouteRegistrationContext {
  readonly domainId: string;
  readonly domainDbAvailable: boolean;
}

export interface DomainRouter {
  route(
    method: DomainRouteMethod,
    pattern: string,
    handler: DomainRouteHandler,
    options?: DomainRouteOptions,
  ): void;
  get(pattern: string, handler: DomainRouteHandler, options?: DomainRouteOptions): void;
  post(pattern: string, handler: DomainRouteHandler, options?: DomainRouteOptions): void;
  put(pattern: string, handler: DomainRouteHandler, options?: DomainRouteOptions): void;
  patch(pattern: string, handler: DomainRouteHandler, options?: DomainRouteOptions): void;
  delete(pattern: string, handler: DomainRouteHandler, options?: DomainRouteOptions): void;
}
