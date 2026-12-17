import type { CerbosPrincipal } from './cerbos.ts';
import type { EffectivePermissionsResponse } from './permissions.ts';

export type ReportRoutineFrequency = 'hourly' | 'daily' | 'weekdays' | 'weekly';

export interface ReportRoutineSchedule {
  readonly frequency: ReportRoutineFrequency;
  readonly time: string;
  readonly day?: number;
  readonly timezone?: string;
}

export interface ReportRoutineRecord {
  readonly id: string;
  readonly domainId: string;
  readonly ownerUserId: string;
  readonly name: string;
  readonly instruction: string;
  readonly schedule: ReportRoutineSchedule;
  readonly sources: readonly string[];
  readonly destination: string;
  readonly model: string;
  readonly enabled: boolean;
  readonly nextRunAt: string | null;
  readonly lastRunAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpsertReportRoutineInput {
  readonly id: string;
  readonly domainId: string;
  readonly ownerUserId: string;
  readonly name: string;
  readonly instruction: string;
  readonly schedule: ReportRoutineSchedule;
  readonly sources: readonly string[];
  readonly destination: string;
  readonly model: string;
  readonly enabled: boolean;
  readonly nextRunAt: string | null;
  readonly lastRunAt?: string | null;
}

export type ReportRunStatus = 'success' | 'failed' | 'skipped';
export type ReportRunAiMode = 'llm' | 'structured_fallback';
export type ReportRunTrigger = 'manual' | 'schedule';

export interface ReportBilingualText {
  readonly zh: string;
  readonly en: string;
}

export interface ReportSnapshotMetric {
  readonly key: string;
  readonly label: ReportBilingualText;
  readonly value: number | string | null;
  readonly formattedValue: string;
  readonly unit?: string;
  readonly tone?: 'neutral' | 'positive' | 'warning' | 'danger';
  readonly detail?: string;
}

export interface ReportSnapshotColumn {
  readonly key: string;
  readonly label: ReportBilingualText;
  readonly align?: 'left' | 'right';
}

export interface ReportSnapshotSection {
  readonly key: string;
  readonly title: ReportBilingualText;
  readonly columns: readonly ReportSnapshotColumn[];
  readonly rows: readonly Readonly<Record<string, string | number | null>>[];
}

export interface ReportDataSnapshot {
  readonly domainId: string;
  readonly dataVersion: string;
  readonly publishedAt: string | null;
  readonly capturedAt: string;
  readonly scopeSummary: ReportBilingualText;
  readonly sourcesQueried: readonly string[];
  readonly rowCounts: Readonly<Record<string, number>>;
  readonly metrics: readonly ReportSnapshotMetric[];
  readonly sections: readonly ReportSnapshotSection[];
  readonly notes?: readonly string[];
}

export interface ReportFallbackNotice {
  readonly zh: string;
  readonly en: string;
  readonly envVars: readonly string[];
}

export interface ReportRunAnalysis {
  readonly title: string;
  readonly summary: string;
  readonly markdown: string;
  readonly highlights: readonly string[];
  readonly provider: string | null;
  readonly model: string | null;
  readonly aiMode: ReportRunAiMode;
  readonly fallbackNotice?: ReportFallbackNotice;
}

export type ReportDeliveryStatus = 'delivered' | 'skipped' | 'failed';

export interface ReportDeliveryTarget {
  readonly channel: string;
  readonly url?: string;
  readonly recipient?: string;
  readonly secret?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ReportDeliveryResult {
  readonly channel: string;
  readonly status: ReportDeliveryStatus;
  readonly deliveredAt: string;
  readonly statusCode?: number;
  readonly messageId?: string | null;
  readonly endpointSanitized?: string | null;
  readonly error?: string | null;
  readonly details?: Readonly<Record<string, unknown>>;
}

export interface ReportDeliveryPayload {
  readonly runId: string;
  readonly routine: ReportRoutineRecord;
  readonly trigger: ReportRunTrigger;
  readonly status: ReportRunStatus;
  readonly dataVersion: string;
  readonly publishedAt: string | null;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly summary: string;
  readonly snapshot: ReportDataSnapshot | null;
  readonly analysis: ReportRunAnalysis | null;
}

export interface ReportDeliveryContext {
  readonly domainId: string;
  readonly idempotencyKey: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetchImpl?: typeof fetch;
  readonly resolveHostname?: (hostname: string) => Promise<readonly string[]>;
  readonly nowMs?: () => number;
  readonly timeoutMs?: number;
  readonly allowPrivateNetworkUrls?: boolean;
  readonly dryRun?: boolean;
}

export interface ReportDeliveryValidationResult {
  readonly valid: boolean;
  readonly reason?: string;
}

export interface ReportDeliveryAdapter {
  readonly id: string;
  readonly displayName?: string;
  readonly validateTarget: (
    target: ReportDeliveryTarget,
    ctx?: Pick<ReportDeliveryContext, 'env' | 'allowPrivateNetworkUrls'>,
  ) => ReportDeliveryValidationResult;
  readonly deliver: (
    payload: ReportDeliveryPayload,
    target: ReportDeliveryTarget,
    ctx: ReportDeliveryContext,
  ) => Promise<ReportDeliveryResult>;
}

export interface ReportRunRecord {
  readonly runId: string;
  readonly routineId: string;
  readonly domainId: string;
  readonly ownerUserId: string;
  readonly trigger: ReportRunTrigger;
  readonly status: ReportRunStatus;
  readonly summary: string;
  readonly snapshot: ReportDataSnapshot | null;
  readonly analysis: ReportRunAnalysis | null;
  readonly delivery?: ReportDeliveryResult | null;
  readonly aiMode: ReportRunAiMode;
  readonly model: string | null;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly durationMs: number;
  readonly error: string | null;
}

export type ReportScheduleLeaseStatus = 'acquired' | 'completed' | 'failed';

export interface ReportScheduleLeaseRecord {
  readonly leaseKey: string;
  readonly domainId: string;
  readonly routineId: string;
  readonly scheduledSlot: string;
  readonly ownerId: string;
  readonly fenceToken: number;
  readonly status: ReportScheduleLeaseStatus;
  readonly acquiredAt: string;
  readonly expiresAt: string;
  readonly completedAt: string | null;
  readonly runId: string | null;
  readonly lastError: string | null;
  readonly updatedAt: string;
}

export interface ReportLeaseFenceGuard {
  readonly leaseKey: string;
  readonly ownerId: string;
  readonly fenceToken: number;
}

export interface AcquireReportLeaseInput {
  readonly leaseKey: string;
  readonly domainId: string;
  readonly routineId: string;
  readonly scheduledSlot: string;
  readonly ownerId: string;
  readonly leaseTtlMs: number;
  readonly nowIso?: string;
}

export interface AcquireReportLeaseResult {
  readonly acquired: boolean;
  readonly lease: ReportScheduleLeaseRecord | null;
}

export interface CompleteReportLeaseInput {
  readonly leaseKey: string;
  readonly ownerId: string;
  readonly fenceToken?: number;
  readonly status: 'completed' | 'failed';
  readonly completedAt?: string;
  readonly runId?: string | null;
  readonly error?: string | null;
}

export type ReportTickItemStatus =
  | 'succeeded'
  | 'failed'
  | 'skipped_already_leased'
  | 'skipped_unauthorized'
  | 'deleted';

export interface ReportTickItemResult {
  readonly routineId: string;
  readonly scheduledSlot: string;
  readonly leaseKey: string;
  readonly status: ReportTickItemStatus;
  readonly runId?: string | null;
  readonly deliveryStatus?: ReportDeliveryStatus | null;
  readonly error?: string | null;
}

export interface ReportTickSummary {
  readonly ok: true;
  readonly domainId: string;
  readonly ownerId: string;
  readonly tickedAt: string;
  readonly evaluated: number;
  readonly acquired: number;
  readonly skippedAlreadyLeased: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly results: readonly ReportTickItemResult[];
}

export interface ReportSnapshotComputeContext {
  readonly domainId: string;
  readonly dataVersion: string;
  readonly publishedAt: string | null;
  readonly ownerUserId: string;
  readonly principal: CerbosPrincipal;
  readonly effectivePermissions: EffectivePermissionsResponse | null;
  readonly routine: ReportRoutineRecord;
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

export interface DomainReportSnapshotProvider {
  readonly computeSnapshot: (
    ctx: ReportSnapshotComputeContext,
  ) => Promise<ReportDataSnapshot> | ReportDataSnapshot;
}

export interface ReportDeliveryChannelDescriptor {
  readonly id: string;
  readonly displayName?: string;
}

export interface ReportDeliveryChannelsResponse {
  readonly ok: true;
  readonly channels: readonly ReportDeliveryChannelDescriptor[];
}

export interface ReportRoutinesListResponse {
  readonly ok: true;
  readonly routines: readonly ReportRoutineRecord[];
  readonly deliveryChannels?: readonly ReportDeliveryChannelDescriptor[];
}

export interface ReportRoutineMutateResponse {
  readonly ok: true;
  readonly routine: ReportRoutineRecord;
}

export interface ReportRoutineDeleteResponse {
  readonly ok: true;
  readonly id: string;
}

export interface ReportRoutineRunResponse {
  readonly ok: true;
  readonly routine: ReportRoutineRecord;
  readonly run: ReportRunRecord;
}

export interface ReportRunsListResponse {
  readonly ok: true;
  readonly runs: readonly ReportRunRecord[];
}

export interface ReportRunDetailResponse {
  readonly ok: true;
  readonly run: ReportRunRecord;
}
