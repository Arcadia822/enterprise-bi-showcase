import type { AuthProviderId } from './auth.ts';
import type { BitableDataSourceMode } from './bitable.ts';
import type {
  BatchGateSeverity,
  BatchGateStage,
  ControlPlaneDriver,
  DailyScheduleWindowSpec,
  EtlBatchAuditRecord,
  ObjectStorageDriver,
  ReleasePointerAction,
  SchedulerLedgerStatus,
} from './control-plane.ts';
import type { DcdnSlicePathStyle } from './dcdn.ts';

export type PlatformOverallStatus = 'operational' | 'degraded' | 'outage';

export type ModuleAvailabilityStatus = 'operational' | 'degraded' | 'outage' | 'unknown';

export type BatchHealthStatus =
  | 'healthy'
  | 'retained_fallback'
  | 'degraded'
  | 'running'
  | 'uninitialized';

export type StatusViewerRole = 'anonymous' | 'authenticated' | 'platform_admin';

export type PlatformStatusSignalSource = 'api' | 'batch' | 'release' | 'warmup' | 'auth';

export interface PlatformStatusServiceSpec {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly detailZh: string;
  readonly detailEn: string;
  readonly signalSource: PlatformStatusSignalSource;
  /** @deprecated Legacy latency calibration fields; omitted from availability-only status responses and UI. */
  readonly slaTargetMs?: number;
  /** @deprecated Legacy latency calibration fields; omitted from availability-only status responses and UI. */
  readonly baseLatencyMs?: number;
  /** @deprecated Legacy latency calibration fields; omitted from availability-only status responses and UI. */
  readonly spread?: number;
}

export interface ModuleAvailabilityEntry {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly detailZh: string;
  readonly detailEn: string;
  readonly status: ModuleAvailabilityStatus;
  readonly signalSource?: PlatformStatusSignalSource;
  readonly checkedAt: string;
  readonly uptimePercent?: number;
  readonly history?: readonly ModuleAvailabilityStatus[];
}

export type StatusTargetProbeKind = 'platform_status' | 'http_health';

export interface StatusPageTargetSpec {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly detailZh?: string;
  readonly detailEn?: string;
  readonly url: string;
  readonly kind?: StatusTargetProbeKind;
}

export interface StatusPageRuntimeConfig {
  readonly schemaVersion?: 1;
  readonly brandName?: string;
  readonly titleZh?: string;
  readonly titleEn?: string;
  readonly subtitleZh?: string;
  readonly subtitleEn?: string;
  readonly refreshIntervalMs?: number;
  readonly defaultLocale?: 'zh' | 'en';
  readonly targets: readonly StatusPageTargetSpec[];
}

export interface DomainMetricExplanationSpec {
  readonly id: string;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly descriptionZh: string;
  readonly descriptionEn: string;
  readonly thresholdLabelZh: string;
  readonly thresholdLabelEn: string;
}

export interface BatchQualityGateThresholdSpec {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly metric: string;
  readonly comparator: '<=' | '>=' | '<' | '>' | '==';
  readonly value: number;
  readonly unit?: string;
}

/**
 * Optional capability facet for scheduled ETL / lakehouse domains declaring
 * batch windows, rollback SLAs, and quality gate alert thresholds.
 */
export interface BatchObservabilityFacet {
  readonly rollbackSlaMs?: number;
  readonly batchWindow?: string;
  readonly killSwitchSlaMinutes?: number;
  readonly qualityGateThresholds?: readonly BatchQualityGateThresholdSpec[];
  /** Optional legacy BI batch gate thresholds; omitted by non-BI / non-batch domains. */
  readonly gate3MaxDropRatio?: number;
  readonly gate3MaxSpikeMultiplier?: number;
  readonly gate4MinMappingRate?: number;
  readonly gate5MaxTolerance?: number;
}

export interface DomainAlertThresholdsSpec extends BatchObservabilityFacet {}

export interface DomainObservabilitySpec {
  readonly schemaVersion: 1;
  readonly services: readonly PlatformStatusServiceSpec[];
  readonly metricExplanations?: readonly DomainMetricExplanationSpec[];
  readonly alertThresholds?: DomainAlertThresholdsSpec;
  readonly batch?: BatchObservabilityFacet;
}

export interface SanitizedBatchGateOutcome {
  readonly gateName: string;
  readonly stage: BatchGateStage;
  readonly severity: BatchGateSeverity;
  readonly passed: boolean;
  readonly detail: string;
  readonly metrics: Readonly<Record<string, number | string | boolean | null>>;
}

export interface SanitizedBatchAuditSummary {
  readonly batchId: string;
  readonly status: EtlBatchAuditRecord['status'];
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly dataVersion: string | null;
  readonly isDemoData: boolean;
  readonly sourceMode: BitableDataSourceMode | null;
  readonly dryRun: boolean;
  readonly gatesPassed: boolean;
  readonly blockedStage: string | null;
  readonly retainedVersion: string | null;
  readonly fallbackToRetained: boolean;
  readonly rowCounts: Readonly<Record<string, number>>;
  readonly gates: readonly SanitizedBatchGateOutcome[];
}

export interface SanitizedSchedulerRunSummary {
  readonly runId: string;
  readonly bizDate: string;
  readonly windowId: string;
  readonly status: SchedulerLedgerStatus;
  readonly dataVersion: string | null;
  readonly activeVersionAfter: string | null;
  readonly reportsDispatched: boolean;
  readonly fallbackToRetained: boolean;
  readonly blockedStage: string | null;
  readonly startedAt: string;
  readonly completedAt: string | null;
}

export interface SanitizedReleaseVersionSummary {
  readonly dataVersion: string;
  readonly publishedAt: string;
  readonly verifiedAt: string;
  readonly artifactCount: number;
  readonly totalByteSize: number;
  readonly storageBackend: ObjectStorageDriver;
  readonly isDemoData: boolean;
  readonly sourceMode: BitableDataSourceMode;
  readonly manifestSha256: string;
  readonly isActive: boolean;
}

export interface SanitizedPointerHistoryEntry {
  readonly historyId: number;
  readonly action: ReleasePointerAction;
  readonly fromVersion: string | null;
  readonly toVersion: string;
  readonly pointerRevision: number;
  readonly actorScope: 'system' | 'admin';
  readonly reason: string;
  readonly switchedAt: string;
}

export interface WarmupTierTelemetrySummary {
  readonly tier: 1 | 2 | 3;
  readonly planned: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly skipped: number;
  readonly durationMs: number;
}

export interface WarmupReceiptSummary {
  readonly dataVersion: string;
  readonly ok: boolean;
  readonly dryRun: boolean;
  readonly skippedDuplicate: boolean;
  readonly edgeRegions: readonly string[];
  readonly totalPlanned: number;
  readonly totalSucceeded: number;
  readonly totalFailed: number;
  readonly totalSkipped: number;
  readonly durationMs: number;
  readonly completedAt: string | null;
  readonly tierSummaries: readonly WarmupTierTelemetrySummary[];
}

export interface RollbackDrillReceipt {
  readonly drillId: string;
  readonly domainId: string;
  readonly ok: boolean;
  readonly dryRun: boolean;
  readonly mutated: boolean;
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly activeVersionAfter: string;
  readonly previousVersionAfter: string | null;
  readonly pointerRevisionAfter: number | null;
  readonly elapsedMs: number;
  readonly slaMs: number;
  readonly withinSla: boolean;
  readonly immutableArtifactsIntact: boolean;
  readonly fromManifestSha256: string | null;
  readonly toManifestSha256: string | null;
  readonly verifiedArtifacts: number;
  readonly reason: string;
  readonly executedAt: string;
  readonly actorScope: 'system' | 'admin';
}

export interface RollbackDrillRequest {
  readonly targetVersion?: string;
  readonly dryRun?: boolean;
  readonly reason?: string;
  readonly verifyBytes?: boolean;
  readonly slaMs?: number;
}

export interface RollbackDrillResponse {
  readonly ok: true;
  readonly drill: RollbackDrillReceipt;
}

export interface PlatformStatusResponse {
  readonly ok: true;
  readonly schemaVersion: 1;
  readonly domainId: string;
  readonly generatedAt: string;
  readonly checkedAt?: string;
  readonly overallStatus: PlatformOverallStatus;
  readonly modules?: readonly ModuleAvailabilityEntry[];
  readonly batchHealth: {
    readonly window: DailyScheduleWindowSpec;
    readonly status: BatchHealthStatus;
    readonly retainedFallbackActive: boolean;
    readonly latestBatch: SanitizedBatchAuditSummary | null;
    readonly latestSchedulerRun: SanitizedSchedulerRunSummary | null;
    readonly recentBatches: readonly SanitizedBatchAuditSummary[];
  };
  readonly releasePointer: {
    readonly releaseExists: boolean;
    readonly storageBackend: ObjectStorageDriver;
    readonly activeVersion: string | null;
    readonly previousVersion: string | null;
    readonly pointerRevision: number | null;
    readonly switchedAt: string | null;
    readonly isDemoData: boolean | null;
    readonly sourceMode: BitableDataSourceMode | null;
    readonly manifestSha256: string | null;
    readonly artifactCount: number;
    readonly availableVersions: readonly SanitizedReleaseVersionSummary[];
    readonly recentHistory: readonly SanitizedPointerHistoryEntry[];
    readonly latestRollbackDrill: RollbackDrillReceipt | null;
  };
  readonly warmupTelemetry: {
    readonly dcdnEnabled: boolean;
    readonly edgeSlicePathStyle: DcdnSlicePathStyle;
    readonly enforceActiveVersion: boolean;
    readonly latestReceipt: WarmupReceiptSummary | null;
    readonly edgeSignatureMetrics: {
      readonly totalRequests: number;
      readonly allowedRequests: number;
      readonly deniedRequests: number;
    };
  };
  readonly controlPlaneHealth: {
    readonly status: 'ok' | 'kill_switch_active';
    readonly securityEpoch: number;
    readonly policyRevision: number;
    readonly killSwitchActive: boolean;
    readonly mcpEnabled: boolean;
    readonly updatedAt: string;
    readonly authProvider: AuthProviderId;
    readonly controlPlaneDriver: ControlPlaneDriver;
  };
  readonly diagnostics: {
    readonly uptimeSeconds: number;
    readonly demoDataOnly: boolean;
    readonly redactedSecrets: true;
    readonly viewerRole: StatusViewerRole;
    readonly canTriggerRollback: boolean;
  };
  readonly domainObservability?: DomainObservabilitySpec;
}

export interface PlatformStatusAuditsResponse {
  readonly ok: true;
  readonly domainId: string;
  readonly activeVersion: string | null;
  readonly retainedFallbackActive: boolean;
  readonly totalReturned: number;
  readonly audits: readonly SanitizedBatchAuditSummary[];
}
