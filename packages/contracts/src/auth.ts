import type { OrgChangeEvent, OrgSyncEventBatch, OrgUserAttributes } from './org-sync.ts';

export type Locale = 'zh' | 'en';

export type PlatformRole = 'platform_admin' | 'platform_user';

export type BuiltinAuthProviderId = 'mock' | 'feishu' | 'oidc' | 'local' | 'dev';

export type AuthProviderId = BuiltinAuthProviderId | (string & {});

export const AUTH_PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function isValidAuthProviderId(value: unknown): value is AuthProviderId {
  return typeof value === 'string' && AUTH_PROVIDER_ID_PATTERN.test(value);
}

export function normalizeAuthProviderId(value: unknown): AuthProviderId | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return AUTH_PROVIDER_ID_PATTERN.test(normalized) ? normalized : null;
}

export type ExternalIdentitiesMap = Readonly<Record<string, string>>;

function nonEmptyContractString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeExternalIdentities(
  raw: unknown,
): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(raw as Record<string, unknown>)) {
    const key = rawKey.trim().toLowerCase();
    const val = nonEmptyContractString(rawValue);
    if (!key || !val || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    if (/^[a-z0-9][a-z0-9._:-]{0,63}$/.test(key)) {
      out[key] = val;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function extractExternalIdentities(record: {
  readonly userId?: unknown;
  readonly externalProvider?: unknown;
  readonly externalSubjectId?: unknown;
  readonly externalIdentities?: unknown;
  readonly openId?: unknown;
  readonly open_id?: unknown;
  readonly unionId?: unknown;
  readonly union_id?: unknown;
  readonly attributes?: Readonly<Record<string, unknown>> | undefined;
}): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  const attrs =
    record.attributes && typeof record.attributes === 'object' && !Array.isArray(record.attributes)
      ? record.attributes
      : undefined;

  const mergeMap = (candidate: unknown) => {
    const normalized = normalizeExternalIdentities(candidate);
    if (!normalized) {
      return;
    }
    for (const [k, v] of Object.entries(normalized)) {
      if (!(k in out)) {
        out[k] = v;
      }
    }
  };

  mergeMap(record.externalIdentities);
  mergeMap(attrs?.externalIdentities);

  const extProvider = normalizeAuthProviderId(record.externalProvider);
  const extSubject = nonEmptyContractString(record.externalSubjectId);
  if (extProvider && extSubject && !(extProvider in out)) {
    out[extProvider] = extSubject;
  }

  const openId =
    nonEmptyContractString(record.openId) ??
    nonEmptyContractString(record.open_id) ??
    nonEmptyContractString(attrs?.openId) ??
    nonEmptyContractString(attrs?.open_id);
  const unionId =
    nonEmptyContractString(record.unionId) ??
    nonEmptyContractString(record.union_id) ??
    nonEmptyContractString(attrs?.unionId) ??
    nonEmptyContractString(attrs?.union_id);
  const feishuUserId = nonEmptyContractString(attrs?.feishuUserId);

  if (openId) {
    if (!('feishu' in out)) {
      out.feishu = openId;
    } else if (out.feishu !== openId && !('feishu_open_id' in out)) {
      out.feishu_open_id = openId;
    }
  }
  if (unionId) {
    if (!('feishu' in out)) {
      out.feishu = unionId;
    } else if (out.feishu !== unionId && !('feishu_union_id' in out)) {
      out.feishu_union_id = unionId;
    }
  }
  if (feishuUserId && !('feishu_user_id' in out)) {
    out.feishu_user_id = feishuUserId;
  }

  const rawUserId = nonEmptyContractString(record.userId);
  if (rawUserId && !rawUserId.includes('@')) {
    const colonIdx = rawUserId.indexOf(':');
    if (colonIdx > 0 && colonIdx < rawUserId.length - 1) {
      const prefix = normalizeAuthProviderId(rawUserId.slice(0, colonIdx));
      const subject = nonEmptyContractString(rawUserId.slice(colonIdx + 1));
      if (prefix && subject && !(prefix in out)) {
        out[prefix] = subject;
      }
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export type AuthClientType = 'WEB' | 'MCP';

export type JwtAudience = 'bi-web' | 'bi-mcp';

export type DeviceCodeStatus = 'PENDING' | 'APPROVED' | 'DENIED' | 'CONSUMED' | 'EXPIRED';

export interface AuthUserIdentity {
  readonly userId: string;
  readonly displayName: string;
  readonly email?: string;
  readonly avatarUrl?: string;
  readonly departmentId: string;
  readonly departmentName?: string;
  readonly ancestorDeptIds: readonly string[];
  readonly roles: readonly PlatformRole[];
  readonly activeSecurityEpoch: number;
  readonly permVersion: number;
  readonly isDemoData?: boolean;
  readonly isGuest?: boolean;
  readonly externalProvider?: AuthProviderId;
  readonly externalSubjectId?: string;
  readonly externalIdentities?: ExternalIdentitiesMap;
  readonly attributes?: OrgUserAttributes;
}

export interface OrgDepartmentNode {
  readonly deptId: string;
  readonly parentDeptId: string | null;
  readonly name: string;
  readonly ancestorDeptIds: readonly string[];
  readonly externalId?: string;
  readonly departmentId?: string;
  readonly isDeleted?: boolean;
}

export interface OrgUserNode {
  readonly userId: string;
  readonly displayName: string;
  readonly primaryDeptId: string;
  readonly status: 'active' | 'inactive';
  readonly externalProvider: AuthProviderId;
  readonly externalSubjectId: string;
  readonly externalIdentities?: ExternalIdentitiesMap;
  readonly attributes?: Record<string, unknown>;
}

export interface AuthorizeUrlParams {
  readonly state: string;
  readonly codeChallenge: string;
  readonly redirectUri: string;
  readonly nonce?: string;
  readonly personaId?: string;
  readonly prompt?: 'consent' | 'login' | 'select_account';
}

export type MockPersonaRoleTone = 'neutral' | 'info' | 'warning' | 'danger' | 'success' | 'accent';

export type LocalizedPersonaLabel = string | { readonly zh: string; readonly en: string };

export interface MockPersonaSummary {
  readonly personaId: string;
  readonly userId: string;
  readonly displayName: string;
  readonly avatarUrl?: string;
  readonly departmentId: string;
  readonly roles: readonly PlatformRole[];
  /** Optional domain-defined role identifier (e.g. 'inspector', 'approver'). */
  readonly role?: string;
  /** Optional human-readable role badge label displayed on pre-login persona selectors. */
  readonly roleLabel?: LocalizedPersonaLabel;
  /** Optional semantic tone for the pre-login persona role badge. */
  readonly roleTone?: MockPersonaRoleTone;
  readonly isDemoData: true;
  readonly allowDetailDrilldown?: boolean;
  readonly scopeSummary?: string;
}

export interface IdentityOrgProvider {
  readonly providerId: AuthProviderId;
  readonly displayName?: string;
  readonly redirectUri?: string;
  readonly supportsSso: boolean;
  readonly supportsOrgSync: boolean;
  readonly buildAuthorizeUrl?: (params: AuthorizeUrlParams) => string;
  readonly buildAuthorizeUrlAsync?: (params: AuthorizeUrlParams) => Promise<string>;
  readonly listDemoPersonas?: () => readonly MockPersonaSummary[];
  readonly exchangeAuthCode?: (
    code: string,
    redirectUri?: string,
    codeVerifier?: string,
  ) => Promise<AuthUserIdentity>;
  readonly syncDepartments?: () => Promise<readonly OrgDepartmentNode[]>;
  readonly syncUsers?: () => Promise<readonly OrgUserNode[]>;
  readonly pullOrgEvents?: (cursor?: string) => Promise<OrgSyncEventBatch>;
  readonly normalizeOrgEvent?: (rawEvent: unknown) => OrgChangeEvent;
  readonly verifyUserActive?: (externalSubjectId: string) => Promise<boolean>;
  readonly isConfiguredAdmin?: (identity: {
    readonly externalSubjectId?: string;
    readonly userId?: string;
    readonly email?: string;
  }) => boolean;
}

export interface AuthJwtClaims {
  readonly sub: string;
  readonly sid: string;
  readonly pv: number;
  readonly ep: number;
  readonly roles: readonly PlatformRole[];
  readonly synth: boolean;
  readonly iss: 'local-bi-auth';
  readonly aud: 'bi-web';
  readonly iat: number;
  readonly exp: number;
  readonly jti: string;
}

export interface McpJwtClaims {
  readonly sub: string;
  readonly sid: string;
  readonly pv: number;
  readonly ep: number;
  readonly roles: readonly PlatformRole[];
  readonly synth: boolean;
  readonly iss: 'local-bi-auth';
  readonly aud: 'bi-mcp';
  readonly scope: string;
  readonly client_id: string;
  readonly dcid: string;
  readonly iat: number;
  readonly exp: number;
  readonly jti: string;
}

export interface AuthSessionView {
  readonly sessionId: string;
  readonly providerId: AuthProviderId;
  readonly clientType?: AuthClientType;
  readonly deviceCodeId?: string | null;
  readonly isDemoData: boolean;
  readonly isGuest?: boolean;
  readonly securityEpoch: number;
  readonly permHash: string;
  readonly expiresAt: string;
}

export interface AuthProvidersResponse {
  readonly ok: true;
  readonly activeProvider: AuthProviderId;
  readonly providerDisplayName?: string;
  readonly supportsMockLogin: boolean;
  readonly guestEnabled?: boolean;
  readonly mockPersonas?: readonly MockPersonaSummary[];
  readonly feishuAppId?: string;
}

export type FeishuH5LoginFlow = 'requestAccess' | 'requestAuthCode';

export const FEISHU_H5_EXPLICIT_LOGOUT_STORAGE_KEY = 'bi:feishu_h5_explicit_logout';

export interface AuthFeishuH5LoginRequest {
  readonly code: string;
  readonly flow?: FeishuH5LoginFlow;
}

export interface AuthFeishuH5LoginResponse {
  readonly ok: true;
  readonly user: AuthUserIdentity;
  readonly session?: AuthSessionView;
  readonly accessToken?: string;
  readonly tokenType?: 'Bearer';
  readonly expiresIn?: number;
  readonly securityEpoch?: number;
  readonly permHash?: string;
  readonly policyRevision?: number;
}

export interface AuthSessionResponse {
  readonly ok: true;
  readonly user: AuthUserIdentity;
  readonly session: AuthSessionView;
  readonly policyRevision?: number;
}

export interface AuthRefreshResponse {
  readonly ok: true;
  readonly accessToken: string;
  readonly tokenType: 'Bearer';
  readonly expiresIn: number;
  readonly user: AuthUserIdentity;
  readonly securityEpoch: number;
  readonly permHash: string;
  readonly policyRevision?: number;
}

export interface AuthMockLoginResponse extends AuthRefreshResponse {
  readonly session: AuthSessionView;
  readonly returnTo: string;
}

export interface AuthLogoutResponse {
  readonly ok: true;
  readonly action: 'PURGE_LOCAL_CACHE';
}

export interface HeartbeatResponse {
  readonly ok: boolean;
  readonly status: 'active' | 'revoked' | 'epoch_mismatch';
  readonly dataVersion: string;
  readonly permHash: string;
  readonly securityEpoch: number;
  readonly policyRevision?: number;
  readonly action?: 'PURGE_LOCAL_CACHE';
}

export type Rfc8628ErrorCode =
  | 'authorization_pending'
  | 'slow_down'
  | 'expired_token'
  | 'access_denied'
  | 'invalid_grant'
  | 'invalid_client'
  | 'invalid_scope'
  | 'invalid_request';

export interface Rfc8628ErrorResponse {
  readonly error: Rfc8628ErrorCode;
  readonly error_description: string;
  readonly interval?: number;
}

export interface DeviceAuthorizationRequest {
  readonly client_id: string;
  readonly scope?: string;
}

export interface DeviceAuthorizationResponse {
  readonly device_code: string;
  readonly user_code: string;
  readonly verification_uri: string;
  readonly verification_uri_complete: string;
  readonly expires_in: number;
  readonly interval: number;
  readonly scope: string;
}

export interface DeviceVerifyLookupResponse {
  readonly ok: true;
  readonly userCode: string;
  readonly clientId: string;
  readonly scope: string;
  readonly status: DeviceCodeStatus;
  readonly expiresIn: number;
  readonly activeProvider: AuthProviderId;
}

export interface DeviceVerifyDecisionRequest {
  readonly user_code: string;
  readonly decision: 'approve' | 'deny';
}

export interface DeviceVerifyDecisionResponse {
  readonly ok: true;
  readonly userCode: string;
  readonly status: 'APPROVED' | 'DENIED';
  readonly clientId: string;
  readonly scope: string;
}

export interface DeviceTokenRequest {
  readonly grant_type: string;
  readonly device_code?: string;
  readonly refresh_token?: string;
  readonly client_id: string;
}

export interface DeviceTokenResponse {
  readonly access_token: string;
  readonly token_type: 'Bearer';
  readonly expires_in: number;
  readonly scope: string;
  readonly refresh_token: string;
  readonly session_id: string;
  readonly security_epoch: number;
}

export interface DeviceRevokeRequest {
  readonly session_id?: string;
  readonly token?: string;
  readonly client_id?: string;
}

export interface DeviceRevokeResponse {
  readonly ok: true;
  readonly revoked: boolean;
  readonly sessionId?: string;
}

export interface McpSessionSummary {
  readonly sessionId: string;
  readonly userId: string;
  readonly providerId: AuthProviderId;
  readonly deviceCodeId: string | null;
  readonly status: 'active' | 'revoked';
  readonly securityEpoch: number;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface DeviceSessionsResponse {
  readonly ok: true;
  readonly sessions: readonly McpSessionSummary[];
}

export type AccountSessionKind = 'browser' | 'mcp';

export interface AccountSessionItem {
  readonly sessionId: string;
  readonly kind: AccountSessionKind;
  readonly label: string;
  readonly isCurrent: boolean;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface AccountSessionsResponse {
  readonly ok: true;
  readonly sessions: readonly AccountSessionItem[];
}

export interface AccountSessionRevokeRequest {
  readonly sessionId: string;
}

export interface AccountSessionRevokeResponse {
  readonly ok: true;
  readonly revokedCurrent: boolean;
}

export interface DeviceCodeRecord {
  readonly deviceCodeId: string;
  readonly deviceCodeHash: string;
  readonly userCode: string;
  readonly clientId: string;
  readonly scope: string;
  readonly status: DeviceCodeStatus;
  readonly approvedUserId: string | null;
  readonly intervalSec: number;
  readonly lastPolledAtMs: number | null;
  readonly expiresAtMs: number;
  readonly createdAtMs: number;
}
