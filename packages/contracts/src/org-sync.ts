import type {
  AuthProviderId,
  ExternalIdentitiesMap,
  OrgDepartmentNode,
  OrgUserNode,
  PlatformRole,
} from './auth.ts';

export type OrgSyncEventType =
  | 'department.created'
  | 'department.updated'
  | 'department.deleted'
  | 'user.created'
  | 'user.updated'
  | 'user.deleted';

export interface OrgUserAttributes extends Record<string, unknown> {
  readonly deptIds?: readonly string[];
  readonly ancestorDeptIds?: readonly string[];
  readonly permVersion?: number;
  readonly roles?: readonly PlatformRole[];
  readonly isDemoData?: boolean;
  readonly email?: string;
  readonly mobile?: string;
  readonly jobTitle?: string;
  readonly avatarUrl?: string;
  readonly externalIdentities?: ExternalIdentitiesMap;
  /** @deprecated Prefer `externalIdentities.feishu` / `externalIdentities.feishu_open_id`. */
  readonly openId?: string;
  /** @deprecated Prefer `externalIdentities.feishu` / `externalIdentities.feishu_union_id`. */
  readonly unionId?: string;
  /** @deprecated Prefer `externalIdentities.feishu` / `externalIdentities.feishu_open_id`. */
  readonly open_id?: string;
  /** @deprecated Prefer `externalIdentities.feishu` / `externalIdentities.feishu_union_id`. */
  readonly union_id?: string;
  /** @deprecated Prefer `externalIdentities.feishu_user_id`. */
  readonly feishuUserId?: string;
}

export interface OrgDepartmentDelta {
  readonly deptId: string;
  readonly externalId: string;
  readonly departmentId?: string;
  readonly parentDeptId: string | null;
  readonly parentExternalId?: string | null;
  readonly name: string;
  readonly isDeleted?: boolean;
  readonly leaderExternalIds?: readonly string[];
}

export interface OrgUserDelta {
  readonly userId?: string;
  readonly externalSubjectId: string;
  readonly displayName: string;
  readonly primaryDeptId: string;
  readonly primaryDeptExternalId?: string;
  readonly deptIds: readonly string[];
  readonly status: 'active' | 'inactive';
  readonly roles?: readonly PlatformRole[];
  readonly externalIdentities?: ExternalIdentitiesMap;
  readonly attributes?: OrgUserAttributes;
}

export interface OrgChangeEvent {
  readonly eventId: string;
  readonly eventType: OrgSyncEventType;
  readonly eventTs: number;
  readonly providerId: AuthProviderId | string;
  readonly cursor?: string;
  readonly version?: number;
  readonly isDemoData: boolean;
  readonly department?: OrgDepartmentDelta;
  readonly user?: OrgUserDelta;
}

export interface OrgSyncCursor {
  readonly providerId: string;
  readonly cursor: string | null;
  readonly watermarkTs: number;
  readonly updatedAt: string;
}

export interface OrgSyncEventBatch {
  readonly events: readonly OrgChangeEvent[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export type OrgSyncEventReason =
  | 'applied'
  | 'duplicate_event'
  | 'stale_event'
  | 'cycle_rejected'
  | 'invalid_event';

export interface OrgSyncEventReceipt {
  readonly eventId: string;
  readonly eventType: OrgSyncEventType;
  readonly applied: boolean;
  readonly reason: OrgSyncEventReason;
  readonly entityId: string;
  readonly affectedUserIds: readonly string[];
  readonly revokedSessions: number;
  readonly syncedSessions: number;
}

export interface OrgCircuitBreakerStatus {
  readonly tripped: boolean;
  readonly thresholdRatio: number;
  readonly minBaseline: number;
  readonly baselineActiveCount: number;
  readonly pendingDeactivationCount: number;
  readonly observedRatio: number;
  readonly overridden: boolean;
}

export interface OrgReconciliationReport {
  readonly ok: boolean;
  readonly providerId: string;
  readonly dryRun: boolean;
  readonly applied: boolean;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly departmentsCreated: number;
  readonly departmentsUpdated: number;
  readonly departmentsDeleted: number;
  readonly usersCreated: number;
  readonly usersUpdated: number;
  readonly usersDeactivated: number;
  readonly sessionsRevoked: number;
  readonly sessionsSynced: number;
  readonly orphanedDeptIds: readonly string[];
  readonly orphanedUserIds: readonly string[];
  readonly circuitBreaker: OrgCircuitBreakerStatus;
  readonly cursor: OrgSyncCursor;
}

export interface OrgDirectoryDepartmentRecord extends OrgDepartmentNode {
  readonly externalProvider: string;
  readonly isDeleted: boolean;
  readonly lastEventTs: number;
  readonly lastEventId: string;
  readonly unresolvedParent: boolean;
}

export interface OrgDirectoryUserRecord extends OrgUserNode {
  readonly ancestorDeptIds: readonly string[];
  readonly deptIds: readonly string[];
  readonly roles: readonly PlatformRole[];
  readonly permVersion: number;
  readonly isDemoData: boolean;
  readonly lastEventTs: number;
  readonly lastEventId: string;
}

export interface OrgDirectorySnapshot {
  readonly schemaVersion: 1;
  readonly providerId: string;
  readonly generatedAt: string;
  readonly cursor: OrgSyncCursor | null;
  readonly departments: readonly OrgDirectoryDepartmentRecord[];
  readonly users: readonly OrgDirectoryUserRecord[];
  readonly dedupEventIds: readonly string[];
}

export interface OrgDirectoryResponse {
  readonly ok: true;
  readonly snapshot: OrgDirectorySnapshot;
}

export interface OrgReconcileRequest {
  readonly dryRun?: boolean;
  readonly forceCircuitOverride?: boolean;
  readonly maxDeactivationRatio?: number;
  readonly minBaseline?: number;
}

export interface OrgReconcileResponse {
  readonly ok: true;
  readonly report: OrgReconciliationReport;
}

export interface OrgSyncEventsRequest {
  readonly events: readonly unknown[];
  readonly rawProviderEvents?: boolean;
}

export interface OrgSyncEventsResponse {
  readonly ok: true;
  readonly receipts: readonly OrgSyncEventReceipt[];
  readonly departmentCount: number;
  readonly activeUserCount: number;
  readonly inactiveUserCount: number;
}

export interface DirectoryUserItem {
  readonly userId: string;
  readonly externalIdentities?: ExternalIdentitiesMap;
  /** @deprecated Prefer `externalIdentities`. */
  readonly open_id?: string;
  /** @deprecated Prefer `externalIdentities`. */
  readonly union_id?: string;
  readonly name: string;
  readonly email?: string;
  readonly jobTitle?: string;
  readonly avatarUrl?: string;
  readonly primaryDeptId: string;
  readonly deptIds?: readonly string[];
  readonly l1DeptId?: string;
  readonly l1DeptName?: string;
  readonly l2DeptId?: string;
  readonly l2DeptName?: string;
  readonly departmentPath: readonly string[];
  readonly isDemoData: boolean;
}

export interface DirectoryUsersResponse {
  readonly ok: true;
  readonly providerId: string;
  readonly generatedAt: string;
  readonly users: readonly DirectoryUserItem[];
  readonly total?: number;
  readonly hasMore?: boolean;
}
