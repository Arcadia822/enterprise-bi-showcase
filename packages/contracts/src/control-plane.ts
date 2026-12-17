import type { BitableDataSourceMode } from './bitable.ts';
import type { DeclarativeCerbosPolicy } from './cerbos.ts';

export type ControlPlaneDriver = 'memory' | 'file' | 'postgres';
export type CerbosMode = 'local' | 'http';
export type ObjectStorageDriver = 'local' | 'memory' | 's3' | 'oss' | 'tos';
export type ReleasePointerAction = 'PROMOTE' | 'ROLLBACK' | 'BOOTSTRAP';

export interface SecurityEpochState {
  readonly globalEpoch: number;
  readonly mcpEnabled: boolean;
  readonly killSwitchActive: boolean;
  readonly policyRevision: number;
  readonly triggeredBy: string | null;
  readonly reason: string | null;
  readonly updatedAt: string;
}

export type PermAuditChannel =
  | 'WEB'
  | 'MCP'
  | 'AI_SIDEBAR'
  | 'REPORT_JOB'
  | 'ADMIN_API'
  | 'ORG_SYNC';

export type PermAuditDecision = 'ALLOW' | 'DENY' | 'PURGE';

export interface NewPermAuditLogEntry {
  readonly actorUserId: string | null;
  readonly targetUserId?: string | null;
  readonly eventAction: string;
  readonly channel: PermAuditChannel;
  readonly resourceKind?: string | null;
  readonly permHash?: string | null;
  readonly decision: PermAuditDecision;
  readonly detail?: Readonly<Record<string, unknown>>;
  readonly occurredAt?: string;
}

export interface PermAuditLogRecord {
  readonly auditId: number;
  readonly occurredAt: string;
  readonly actorUserId: string | null;
  readonly targetUserId: string | null;
  readonly eventAction: string;
  readonly channel: PermAuditChannel;
  readonly resourceKind: string | null;
  readonly permHash: string | null;
  readonly decision: PermAuditDecision;
  readonly detail: Readonly<Record<string, unknown>>;
}

export interface StoredCerbosPolicyRecord {
  readonly id: string;
  readonly domainId: string | null;
  readonly kind: 'resource';
  readonly resource: string;
  readonly version: string;
  readonly scope: string;
  readonly description: string;
  readonly disabled: boolean;
  readonly policy: DeclarativeCerbosPolicy;
  readonly updatedAt: string;
}

export interface ControlReleasePointerRecord {
  readonly domainId: string;
  readonly activeVersion: string;
  readonly previousVersion: string | null;
  readonly manifestPath: string;
  readonly switchedBy: string;
  readonly switchedAt: string;
  readonly manifestSha256?: string | null;
  readonly storageBackend?: ObjectStorageDriver;
  readonly storageBucket?: string | null;
  readonly storagePrefix?: string;
  readonly isDemoData?: boolean;
  readonly sourceMode?: BitableDataSourceMode;
  readonly pointerRevision?: number;
  readonly batchId?: string | null;
}

export interface LakeReleaseVersionRecord {
  readonly domainId: string;
  readonly dataVersion: string;
  readonly manifestPath: string;
  readonly manifestSha256: string;
  readonly artifactCount: number;
  readonly totalByteSize: number;
  readonly storageBackend: ObjectStorageDriver;
  readonly storageBucket: string | null;
  readonly storagePrefix: string;
  readonly isDemoData: boolean;
  readonly sourceMode: BitableDataSourceMode;
  readonly manifestJson: Readonly<Record<string, unknown>>;
  readonly publishedBy: string;
  readonly publishedAt: string;
  readonly verifiedAt: string;
}

export interface ReleasePointerHistoryRecord {
  readonly historyId: number;
  readonly domainId: string;
  readonly action: ReleasePointerAction;
  readonly fromVersion: string | null;
  readonly toVersion: string;
  readonly manifestPath: string;
  readonly manifestSha256: string | null;
  readonly pointerRevision: number;
  readonly switchedBy: string;
  readonly reason: string;
  readonly switchedAt: string;
}

export interface PromoteReleasePointerInput {
  readonly domainId: string;
  readonly targetVersion: string;
  readonly manifestPath: string;
  readonly manifestSha256?: string | null;
  readonly storageBackend?: ObjectStorageDriver;
  readonly storageBucket?: string | null;
  readonly storagePrefix?: string;
  readonly isDemoData?: boolean;
  readonly sourceMode?: BitableDataSourceMode;
  readonly switchedBy: string;
  readonly batchId?: string | null;
  readonly reason?: string;
  readonly expectedRevision?: number;
}

export interface RollbackReleasePointerInput {
  readonly domainId: string;
  readonly targetVersion?: string;
  readonly manifestSha256?: string | null;
  readonly switchedBy: string;
  readonly reason?: string;
  readonly expectedRevision?: number;
  readonly requireRegisteredVersion?: boolean;
}

export interface AdminReleasePointerStatusResponse {
  readonly ok: true;
  readonly domainId: string;
  readonly storageBackend: ObjectStorageDriver;
  readonly pointer: ControlReleasePointerRecord | null;
  readonly activeManifest: Readonly<Record<string, unknown>> | null;
  readonly versions: readonly LakeReleaseVersionRecord[];
  readonly history: readonly ReleasePointerHistoryRecord[];
  readonly latestBatchAudit?: EtlBatchAuditRecord | null;
}

export type BatchGateStage = 'pre_transform' | 'post_transform';
export type BatchGateSeverity = 'blocking' | 'warning';
export type BatchAlertSeverity = 'info' | 'warning' | 'critical';

export interface BatchGateOutcomeView {
  readonly gateName: string;
  readonly stage: BatchGateStage;
  readonly severity: BatchGateSeverity;
  readonly passed: boolean;
  readonly detail: string;
  readonly metrics: Readonly<Record<string, unknown>>;
  readonly issues?: readonly Readonly<Record<string, unknown>>[];
}

export interface BatchAuditAlertSummary {
  readonly total: number;
  readonly bySeverity: Readonly<Record<string, number>>;
  readonly events?: readonly Readonly<Record<string, unknown>>[];
}

export interface BatchAuditStructuredSummary {
  readonly schemaVersion?: number;
  readonly dataVersion?: string;
  readonly sourceMode?: BitableDataSourceMode;
  readonly isDemoData?: boolean;
  readonly dryRun?: boolean;
  readonly gatesPassed?: boolean;
  readonly blockedStage?: string | null;
  readonly retainedVersion?: string | null;
  readonly fallbackToRetained?: boolean;
  readonly pointerAction?: string;
  readonly gates?: readonly BatchGateOutcomeView[];
  readonly alertSummary?: BatchAuditAlertSummary;
}

export interface AdminBatchAuditsResponse {
  readonly ok: true;
  readonly domainId: string;
  readonly activeVersion: string | null;
  readonly retainedFallbackActive: boolean;
  readonly latest: EtlBatchAuditRecord | null;
  readonly audits: readonly EtlBatchAuditRecord[];
}

export interface EtlFieldBindingRecord {
  readonly domainId: string;
  readonly sourceAppToken: string;
  readonly sourceTableId: string;
  readonly fieldId: string;
  readonly fieldKey: string;
  readonly canonicalColumn: string;
  readonly fieldType: number;
  readonly etlContract: 'CRITICAL' | 'OPTIONAL';
  readonly displayName: string;
  readonly updatedAt: string;
}

export interface EtlBatchAuditRecord {
  readonly batchId: string;
  readonly domainId: string;
  readonly status: 'RUNNING' | 'PASSED' | 'FAILED' | 'ROLLED_BACK';
  readonly gateSummary: Readonly<Record<string, unknown>>;
  readonly rowCounts: Readonly<Record<string, number>>;
  readonly startedAt: string;
  readonly completedAt: string | null;
}

export interface DailyReportArchiveRecord {
  readonly reportId?: number;
  readonly domainId: string;
  readonly reportDate: string;
  readonly deptId: string;
  readonly reportType: 'DAILY' | 'MTD';
  readonly dataCutoffDate: string;
  readonly isFallbackYesterday: boolean;
  readonly metrics: Readonly<Record<string, unknown>>;
  readonly renderedZh: string;
  readonly renderedEn: string;
  readonly createdAt: string;
}

export interface KillSwitchRequest {
  readonly action: 'trigger' | 'clear';
  readonly reason: string;
  readonly confirm: boolean;
  readonly disableMcp?: boolean;
  readonly enableMcp?: boolean;
}

export interface KillSwitchResponse {
  readonly ok: true;
  readonly securityEpoch: number;
  readonly killSwitchActive: boolean;
  readonly mcpEnabled: boolean;
  readonly policyRevision: number;
  readonly revokedSessions: number;
}

export interface BumpSecurityEpochRequest {
  readonly reason: string;
  readonly confirm: boolean;
}

export interface AdminSecurityEpochResponse {
  readonly ok: true;
  readonly securityEpoch: number;
  readonly globalEpoch: number;
  readonly killSwitchActive: boolean;
  readonly mcpEnabled: boolean;
  readonly policyRevision: number;
  readonly triggeredBy: string | null;
  readonly reason: string | null;
  readonly updatedAt: string;
}

export interface SecurityEpochBumpResponse {
  readonly ok: true;
  readonly securityEpoch: number;
  readonly globalEpoch: number;
  readonly killSwitchActive: boolean;
  readonly mcpEnabled: boolean;
  readonly policyRevision: number;
  readonly revokedSessions: number;
  readonly expiredDeviceCodes: number;
}

export interface AdminPoliciesResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly policies: readonly StoredCerbosPolicyRecord[];
}

export interface AdminPolicyUpsertResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly count: number;
}

export interface AdminAuditLogsResponse {
  readonly ok: true;
  readonly entries: readonly PermAuditLogRecord[];
}

export interface DailyScheduleWindowSpec {
  readonly windowId: string;
  readonly timezone: string;
  readonly batchStartHhmm: string;
  readonly reportDispatchHhmm: string;
}

export type SchedulerLedgerStatus = 'RUNNING' | 'SUCCEEDED' | 'BLOCKED' | 'FAILED';

export interface SchedulerLedgerRecord {
  readonly idempotencyKey: string;
  readonly domainId: string;
  readonly bizDate: string;
  readonly windowId: string;
  readonly runId: string;
  readonly batchId: string | null;
  readonly dataVersion: string | null;
  readonly activeVersionAfter: string | null;
  readonly status: SchedulerLedgerStatus;
  readonly reportsDispatched: boolean;
  readonly reportTargetsSent: readonly string[];
  readonly reportTargetsFailed: readonly string[];
  readonly fallbackToRetained: boolean;
  readonly blockedStage: string | null;
  readonly error: string | null;
  readonly startedAt: string;
  readonly completedAt: string | null;
}

export type ReportScope = 'executive' | 'department';

export interface DailyReportFileEntry {
  readonly domainId: string;
  readonly reportDate: string;
  readonly targetKey: string;
  readonly reportScope: ReportScope;
  readonly reportType: 'DAILY' | 'MTD';
  readonly dataVersion: string;
  readonly dataCutoffDate: string;
  readonly isFallbackYesterday: boolean;
  readonly isDemoData: boolean;
  readonly title: string;
  readonly summary: Readonly<Record<string, unknown>>;
  readonly renderedZh: string;
  readonly renderedEn: string;
  readonly createdAt: string;
}

export interface AdminSchedulerStatusResponse {
  readonly ok: true;
  readonly domainId: string;
  readonly window: DailyScheduleWindowSpec;
  readonly activeVersion: string | null;
  readonly latestRun: SchedulerLedgerRecord | null;
  readonly runs: readonly SchedulerLedgerRecord[];
  readonly availableReportDates: readonly string[];
  readonly selectedReportDate: string | null;
  readonly reports: readonly DailyReportFileEntry[];
}

export const DEFAULT_SAVED_VIEW_DOMAIN_ID = 'default' as const;

export interface UserRoleAssignmentRecord {
  readonly domainId: string;
  readonly userId: string;
  readonly roleId: string;
  readonly orderIndex?: number;
  readonly assignedBy: string | null;
  readonly assignedAt: string;
}

export type LoginAllowlistEntryType = 'user_id' | 'email' | 'dept_id';

export interface LoginAllowlistEntryRecord {
  readonly domainId: string;
  readonly entryType: LoginAllowlistEntryType;
  readonly entryValue: string;
  readonly createdBy: string | null;
  readonly createdAt: string;
}

export interface SavedViewRecord {
  readonly id: string;
  readonly domainId?: string;
  readonly userId: string;
  readonly scope: string;
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly orderIndex: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpsertSavedViewInput {
  readonly id: string;
  readonly domainId?: string;
  readonly userId: string;
  readonly scope: string;
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly orderIndex?: number;
}

export interface SavedViewsListResponse {
  readonly ok: true;
  readonly views: readonly SavedViewRecord[];
}

export interface SavedViewUpsertResponse {
  readonly ok: true;
  readonly view: SavedViewRecord;
}

export interface SavedViewDeleteResponse {
  readonly ok: true;
  readonly id: string;
}

export interface SavedViewReorderRequest {
  readonly scope: string;
  readonly orderedIds: readonly string[];
}

export interface SavedViewReorderResponse {
  readonly ok: true;
  readonly scope: string;
  readonly views: readonly SavedViewRecord[];
}
