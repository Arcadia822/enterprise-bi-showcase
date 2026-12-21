import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  GitBranch,
  History,
  Layers,
  Moon,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sun,
  TriangleAlert,
} from 'lucide-react';
import {
  hasBatchObservabilityFacet,
  resolveBrandName,
  type BatchObservabilityFacet,
  type BiDomainPlugin,
  type DomainObservabilitySpec,
  type Locale,
  type ModuleAvailabilityStatus,
  type PlatformStatusResponse,
  type RollbackDrillReceipt,
  type RollbackDrillResponse,
  type SanitizedBatchAuditSummary,
} from '@local-bi/contracts';
import type { Service } from '@local-bi/ui-kit/arc/blocks/uptime-status/uptime-data.ts';
import { UptimeStatus } from '@local-bi/ui-kit/arc/blocks/uptime-status/uptime-status.tsx';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Select } from '@local-bi/ui-kit/arc/select';
import { LocalizedTimestamp, useTimezone } from '@local-bi/ui-kit/arc/localized-timestamp';
import { ScreenShellMark } from '@local-bi/ui-kit/arc/screen-shell/screen-shell.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import type { ColorScheme } from '@local-bi/ui-kit/theme/factory-themes';
import {
  DEFAULT_FALLBACK_TIMEZONE,
  formatDailyWallClockInTimezone,
  formatTimestampInTimezone,
} from '@local-bi/ui-kit/timezone';
import styles from './StatusPage.module.css';

type AuditFilter = 'all' | 'passed' | 'failed';

export const DEFAULT_PLATFORM_OBSERVABILITY_SPEC: DomainObservabilitySpec = {
  schemaVersion: 1,
  services: [
    {
      id: 'platform-api',
      nameZh: '平台 API 与服务网关',
      nameEn: 'Platform API & Gateway',
      detailZh: '核心业务接口与健康检查就绪状态',
      detailEn: 'Core application API and readiness endpoints',
      signalSource: 'api',
    },
    {
      id: 'platform-auth',
      nameZh: '身份认证与控制面',
      nameEn: 'Identity & Control Plane',
      detailZh: '单点登录、会话校验、权限与安全纪元状态',
      detailEn: 'SSO, session verification, RBAC & security epoch control plane',
      signalSource: 'auth',
    },
  ],
};

const URL_USERINFO_RE = /(https?|postgres(?:ql)?|redis):\/\/[^\s/@]+@/gi;
const WEBHOOK_URL_RE = /https?:\/\/[^\s"'<>]*(?:webhook|hook|bot)[^\s"'<>]*/gi;
const BEARER_TOKEN_RE = /Bearer\s+[A-Za-z0-9._-]+/gi;
const SECRET_KV_RE =
  /(^|[^A-Za-z0-9])([A-Za-z0-9_-]*(?:secret|token|password|passwd|api[_-]?key|signing[_-]?key|access[_-]?key|webhook(?:_url)?|credential|authorization|cookie|sig))(["']?\s*[:=]\s*["']?)([^\s"'&<>,}]+)/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function sanitizeDisplaySnippet(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(URL_USERINFO_RE, '$1://[redacted]@')
    .replace(WEBHOOK_URL_RE, '[redacted-webhook]')
    .replace(BEARER_TOKEN_RE, 'Bearer [redacted]')
    .replace(SECRET_KV_RE, '$1$2$3[redacted]')
    .replace(EMAIL_RE, '[redacted-email]')
    .trim();
}

export function formatHhmm(
  isoTimestamp: string | null | undefined,
  timeZone: string = DEFAULT_FALLBACK_TIMEZONE,
): string {
  return formatTimestampInTimezone(isoTimestamp, {
    timeZone,
    variant: 'time',
    fallback: '19:00',
  });
}

function formatBatchWindowDisplay(
  batchStartHhmm: string,
  reportDispatchHhmm: string,
  sourceTimeZone: string,
  targetTimeZone: string,
): { text: string; offsetLabel: string } {
  const resolvedSource = sourceTimeZone || DEFAULT_FALLBACK_TIMEZONE;
  const start = formatDailyWallClockInTimezone(batchStartHhmm, resolvedSource, targetTimeZone);
  if (!reportDispatchHhmm || batchStartHhmm === reportDispatchHhmm) {
    return {
      text: `${start.hhmm} (${start.offsetLabel})`,
      offsetLabel: start.offsetLabel,
    };
  }
  const end = formatDailyWallClockInTimezone(reportDispatchHhmm, resolvedSource, targetTimeZone);
  return {
    text: `${start.hhmm}–${end.hhmm} (${start.offsetLabel})`,
    offsetLabel: start.offsetLabel,
  };
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(seconds: number | undefined, zh: boolean): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  if (seconds < 60) {
    return zh ? `${Math.round(seconds)} 秒` : `${Math.round(seconds)}s`;
  }
  const mins = Math.floor(seconds / 60);
  if (mins < 60) {
    return zh ? `${mins} 分钟` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return zh ? `${hours} 小时 ${remMins} 分` : `${hours}h ${remMins}m`;
}

export function resolveStatusApiUrl(path: string, apiBaseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const trimmedBase = apiBaseUrl?.trim().replace(/\/+$/, '') ?? '';
  return trimmedBase ? `${trimmedBase}${normalizedPath}` : normalizedPath;
}

export function mapPlatformStatusToServices(
  status: PlatformStatusResponse | null,
  fallbackSpec: DomainObservabilitySpec = DEFAULT_PLATFORM_OBSERVABILITY_SPEC,
  timeZone: string = DEFAULT_FALLBACK_TIMEZONE,
): Service[] {
  if (status?.modules && status.modules.length > 0) {
    return status.modules.map((mod) => ({
      id: mod.id,
      nameZh: mod.nameZh,
      nameEn: mod.nameEn,
      detailZh: sanitizeDisplaySnippet(mod.detailZh),
      detailEn: sanitizeDisplaySnippet(mod.detailEn),
      status: mod.status,
      ...(mod.history ? { history: mod.history } : {}),
      ...(mod.uptimePercent !== undefined ? { uptimePercent: mod.uptimePercent } : {}),
      ...(mod.checkedAt ? { checkedAt: mod.checkedAt } : {}),
    }));
  }

  const spec = status?.domainObservability ?? fallbackSpec;
  const specs = spec.services.length > 0 ? spec.services : fallbackSpec.services;

  return specs.map((item) => {
    let detailZh = item.detailZh;
    let detailEn = item.detailEn;
    let moduleStatus: ModuleAvailabilityStatus = status ? 'operational' : 'unknown';

    if (status) {
      switch (item.signalSource) {
        case 'api':
          moduleStatus = status.overallStatus;
          detailZh = `${item.detailZh} · ${
            status.overallStatus === 'operational'
              ? '运行正常'
              : status.overallStatus === 'degraded'
                ? '部分降级'
                : '服务不可用'
          }`;
          detailEn = `${item.detailEn} · ${status.overallStatus}`;
          break;
        case 'batch': {
          const w = status.batchHealth.window;
          const windowText = formatBatchWindowDisplay(
            w.batchStartHhmm,
            w.reportDispatchHhmm,
            w.timezone || DEFAULT_FALLBACK_TIMEZONE,
            timeZone,
          ).text;
          if (status.batchHealth.status === 'uninitialized') {
            moduleStatus = 'unknown';
          } else if (
            status.batchHealth.status === 'retained_fallback' ||
            status.batchHealth.status === 'degraded'
          ) {
            moduleStatus = 'degraded';
          } else {
            moduleStatus = 'operational';
          }
          detailZh = `${item.detailZh} · 批次 ${status.batchHealth.status}（${windowText}）`;
          detailEn = `${item.detailEn} · Batch ${status.batchHealth.status} (${windowText})`;
          break;
        }
        case 'release':
          if (!status.releasePointer.releaseExists) {
            moduleStatus = 'outage';
          } else if (status.batchHealth.retainedFallbackActive) {
            moduleStatus = 'degraded';
          } else {
            moduleStatus = 'operational';
          }
          detailZh = `${item.detailZh} · 当前版本 ${status.releasePointer.activeVersion ?? '未发布'}`;
          detailEn = `${item.detailEn} · Active ${status.releasePointer.activeVersion ?? 'uninitialized'}`;
          break;
        case 'warmup': {
          const receipt = status.warmupTelemetry.latestReceipt;
          if (receipt && !receipt.dryRun && (!receipt.ok || receipt.totalFailed > 0)) {
            moduleStatus = 'degraded';
          } else if (status.warmupTelemetry.dcdnEnabled && !receipt) {
            moduleStatus = 'unknown';
          } else {
            moduleStatus = 'operational';
          }
          if (receipt) {
            detailZh = `${item.detailZh} · 预热 ${receipt.totalSucceeded}/${receipt.totalPlanned}`;
            detailEn = `${item.detailEn} · Warmup ${receipt.totalSucceeded}/${receipt.totalPlanned}`;
          }
          break;
        }
        case 'auth':
          if (status.controlPlaneHealth) {
            moduleStatus = status.controlPlaneHealth.killSwitchActive ? 'outage' : 'operational';
            detailZh = `${item.detailZh} · Epoch #${status.controlPlaneHealth.securityEpoch}${status.controlPlaneHealth.killSwitchActive ? '（止损已触发）' : ''}`;
            detailEn = `${item.detailEn} · Epoch #${status.controlPlaneHealth.securityEpoch}${status.controlPlaneHealth.killSwitchActive ? ' (Kill-Switch Active)' : ''}`;
          }
          break;
      }
    }

    return {
      id: item.id,
      nameZh: item.nameZh,
      nameEn: item.nameEn,
      detailZh,
      detailEn,
      status: moduleStatus,
      ...(status ? { checkedAt: status.checkedAt ?? status.generatedAt } : {}),
    };
  });
}

function batchBadgeTone(status: SanitizedBatchAuditSummary['status']): 'success' | 'danger' | 'warning' | 'info' {
  switch (status) {
    case 'PASSED':
      return 'success';
    case 'FAILED':
      return 'danger';
    case 'ROLLED_BACK':
      return 'warning';
    case 'RUNNING':
    default:
      return 'info';
  }
}

export interface AppStatusPageProps {
  readonly plugin: BiDomainPlugin;
  readonly locale: Locale;
  readonly onToggleLocale: () => void;
  readonly resolvedScheme?: ColorScheme;
  readonly onSetTheme?: (scheme: ColorScheme) => void;
  readonly isAuthenticated: boolean;
  readonly onBack: () => void;
  readonly apiBaseUrl?: string;
  readonly fetchProtected?: typeof fetch;
  readonly fetchImpl?: typeof fetch;
  readonly initialStatus?: PlatformStatusResponse | null;
  readonly observabilitySpec?: DomainObservabilitySpec;
  readonly batchObservability?: BatchObservabilityFacet;
  readonly brandLogo?: ReactNode;
  readonly builtWithLabel?: string;
  readonly skipInitialFetch?: boolean;
  /** Enable AI/MCP status lines. Set false for zero-residue no-AI deployments. Default true. */
  readonly aiEnabled?: boolean;
  readonly renderAuditFilterBar?: (control: ReactNode) => ReactNode;
}

export function AppStatusPage({
  plugin,
  locale,
  onToggleLocale,
  resolvedScheme = 'light',
  onSetTheme,
  isAuthenticated,
  onBack,
  apiBaseUrl,
  fetchProtected,
  fetchImpl,
  initialStatus = null,
  observabilitySpec,
  batchObservability,
  brandLogo,
  builtWithLabel,
  skipInitialFetch = false,
  aiEnabled = true,
  renderAuditFilterBar,
}: AppStatusPageProps) {
  const { timeZone } = useTimezone();
  const zh = locale === 'zh';

  const [liveStatus, setLiveStatus] = useState<PlatformStatusResponse | null>(initialStatus);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');

  const [selectedRollbackTarget, setSelectedRollbackTarget] = useState<string>('');
  const [confirmExecuteOpen, setConfirmExecuteOpen] = useState(false);
  const [drillPending, setDrillPending] = useState(false);
  const [drillResult, setDrillResult] = useState<RollbackDrillReceipt | null>(null);
  const [drillError, setDrillError] = useState<string | null>(null);

  const loadStatus = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const url = resolveStatusApiUrl('/api/status', apiBaseUrl);
        const fetcher =
          isAuthenticated && fetchProtected
            ? fetchProtected
            : fetchImpl ?? globalThis.fetch;
        if (typeof fetcher !== 'function') {
          throw new Error('Fetch unavailable');
        }
        const res = await fetcher(url, {
          credentials: 'include',
          signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = (await res.json()) as PlatformStatusResponse;
        if (!payload || payload.ok !== true) {
          throw new Error('Invalid status payload');
        }
        if (!signal?.aborted) {
          setLiveStatus(payload);
          setFetchError(null);
        }
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        setFetchError(
          sanitizeDisplaySnippet(err instanceof Error ? err.message : 'Status API unreachable'),
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [apiBaseUrl, fetchImpl, fetchProtected, isAuthenticated],
  );

  useEffect(() => {
    if (skipInitialFetch && refreshSeq === 0) {
      return;
    }
    const controller = new AbortController();
    void loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus, refreshSeq, skipInitialFetch]);

  const handleRefresh = useCallback(() => {
    setDrillResult(null);
    setDrillError(null);
    setRefreshSeq((n) => n + 1);
  }, []);

  const fallbackSpec = observabilitySpec ?? plugin.observability ?? DEFAULT_PLATFORM_OBSERVABILITY_SPEC;
  const spec = liveStatus?.domainObservability ?? fallbackSpec;
  const resolvedBatchFacet =
    batchObservability ??
    plugin.batchObservability ??
    spec.batch ??
    spec.alertThresholds;
  const hasBatchFacet = hasBatchObservabilityFacet({
    observability: spec,
    batchObservability: resolvedBatchFacet,
  });

  const brandName = resolveBrandName(plugin.brand.name, locale);
  const brandMarkSeed = resolveBrandName(plugin.brand.name, plugin.brand.defaultLocale);

  const services = useMemo(
    () => mapPlatformStatusToServices(liveStatus, fallbackSpec, timeZone),
    [fallbackSpec, liveStatus, timeZone],
  );

  const windowSourceTz = liveStatus?.batchHealth.window.timezone || DEFAULT_FALLBACK_TIMEZONE;
  const batchStartHhmm = liveStatus?.batchHealth.window.batchStartHhmm ?? '19:00';
  const reportDispatchHhmm = liveStatus?.batchHealth.window.reportDispatchHhmm ?? '19:00';
  const formattedWindow = useMemo(
    () =>
      formatBatchWindowDisplay(
        batchStartHhmm,
        reportDispatchHhmm,
        windowSourceTz,
        timeZone,
      ),
    [batchStartHhmm, reportDispatchHhmm, timeZone, windowSourceTz],
  );

  const liveDetailZh = useMemo(() => {
    if (liveStatus) {
      if (!hasBatchFacet) {
        const stateTag = liveStatus.controlPlaneHealth.killSwitchActive
          ? '安全止损已触发'
          : liveStatus.overallStatus === 'operational'
            ? '运行正常'
            : '服务降级';
        return `实时遥测 · Epoch #${liveStatus.controlPlaneHealth.securityEpoch} · ${stateTag}`;
      }
      const ver = liveStatus.releasePointer.activeVersion ?? '未发布';
      const stateTag = liveStatus.controlPlaneHealth.killSwitchActive
        ? '安全止损已触发'
        : liveStatus.batchHealth.retainedFallbackActive
          ? '保留昨日快照降级运行'
          : `批次 ${liveStatus.batchHealth.status}`;
      return `实时遥测 · 版本 ${ver} · ${stateTag}`;
    }
    if (fetchError) {
      return `离线回退视图 · 展示 ${brandName} SPI 基线规格`;
    }
    return undefined;
  }, [brandName, fetchError, hasBatchFacet, liveStatus]);

  const liveDetailEn = useMemo(() => {
    if (liveStatus) {
      if (!hasBatchFacet) {
        const stateTag = liveStatus.controlPlaneHealth.killSwitchActive
          ? 'Kill-Switch Active'
          : liveStatus.overallStatus === 'operational'
            ? 'Operational'
            : 'Degraded';
        return `Live telemetry · Epoch #${liveStatus.controlPlaneHealth.securityEpoch} · ${stateTag}`;
      }
      const ver = liveStatus.releasePointer.activeVersion ?? 'uninitialized';
      const stateTag = liveStatus.controlPlaneHealth.killSwitchActive
        ? 'Kill-Switch Active'
        : liveStatus.batchHealth.retainedFallbackActive
          ? 'Retained-Yesterday Fallback'
          : `Batch ${liveStatus.batchHealth.status}`;
      return `Live telemetry · Version ${ver} · ${stateTag}`;
    }
    if (fetchError) {
      return `Offline fallback view · Showing ${brandName} SPI baseline`;
    }
    return undefined;
  }, [brandName, fetchError, hasBatchFacet, liveStatus]);

  const recentBatches = useMemo(() => {
    const batches = liveStatus?.batchHealth.recentBatches ?? [];
    if (auditFilter === 'passed') {
      return batches.filter((b) => b.status === 'PASSED' && b.gatesPassed);
    }
    if (auditFilter === 'failed') {
      return batches.filter((b) => b.status === 'FAILED' || !b.gatesPassed);
    }
    return batches;
  }, [auditFilter, liveStatus?.batchHealth.recentBatches]);

  const candidateRollbackVersions = useMemo(() => {
    if (!liveStatus) return [];
    const active = liveStatus.releasePointer.activeVersion;
    const versions = liveStatus.releasePointer.availableVersions
      .map((v) => v.dataVersion)
      .filter((v) => v !== active);
    const prev = liveStatus.releasePointer.previousVersion;
    if (prev && prev !== active && !versions.includes(prev)) {
      return [prev, ...versions];
    }
    return versions;
  }, [liveStatus]);

  const effectiveRollbackTarget =
    selectedRollbackTarget && candidateRollbackVersions.includes(selectedRollbackTarget)
      ? selectedRollbackTarget
      : (liveStatus?.releasePointer.previousVersion &&
          liveStatus.releasePointer.previousVersion !== liveStatus.releasePointer.activeVersion
          ? liveStatus.releasePointer.previousVersion
          : candidateRollbackVersions[0] ?? '');

  const canShowRollbackControls =
    hasBatchFacet &&
    liveStatus?.diagnostics.canTriggerRollback === true &&
    Boolean(effectiveRollbackTarget);

  const runRollbackDrill = useCallback(
    async (dryRun: boolean) => {
      if (!effectiveRollbackTarget || drillPending) return;
      if (!isAuthenticated || !fetchProtected) {
        setDrillError(
          zh
            ? '需要已认证会话才可执行指针回滚操作。'
            : 'An authenticated session is required to trigger rollback actions.',
        );
        return;
      }
      setDrillPending(true);
      setDrillError(null);
      try {
        const url = resolveStatusApiUrl('/api/control/release-pointer/rollback-drill', apiBaseUrl);
        const res = await fetchProtected(url, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            targetVersion: effectiveRollbackTarget,
            dryRun,
            reason: dryRun ? 'status-page-dry-run-drill' : 'status-page-pointer-rollback',
          }),
        });
        const payload = (await res.json().catch(() => null)) as
          | RollbackDrillResponse
          | { error?: string; message?: string }
          | null;
        if (!res.ok || !payload || !('ok' in payload) || payload.ok !== true) {
          const msg =
            (payload && 'message' in payload && typeof payload.message === 'string' && payload.message) ||
            (payload && 'error' in payload && typeof payload.error === 'string' && payload.error) ||
            `HTTP ${res.status}`;
          throw new Error(msg);
        }
        setDrillResult(payload.drill);
        setConfirmExecuteOpen(false);
        await loadStatus();
      } catch (err) {
        setDrillError(
          sanitizeDisplaySnippet(err instanceof Error ? err.message : 'Rollback drill failed'),
        );
      } finally {
        setDrillPending(false);
      }
    },
    [apiBaseUrl, drillPending, effectiveRollbackTarget, fetchProtected, isAuthenticated, loadStatus, zh],
  );

  const nextTheme: ColorScheme = resolvedScheme === 'dark' ? 'light' : 'dark';
  const backLabel = isAuthenticated
    ? zh
      ? '返回工作台'
      : 'Back to workbench'
    : zh
      ? '返回登录'
      : 'Back to sign in';

  const latestWarmup = liveStatus?.warmupTelemetry.latestReceipt ?? null;
  const serverLatestDrill = liveStatus?.releasePointer.latestRollbackDrill ?? null;
  const latestDrill = useMemo(() => {
    if (drillResult && serverLatestDrill) {
      const localTs = Date.parse(drillResult.executedAt);
      const serverTs = Date.parse(serverLatestDrill.executedAt);
      if (!Number.isNaN(serverTs) && (Number.isNaN(localTs) || serverTs >= localTs)) {
        return serverLatestDrill;
      }
      return drillResult;
    }
    return drillResult ?? serverLatestDrill;
  }, [drillResult, serverLatestDrill]);

  const isDemoData = Boolean(
    liveStatus?.releasePointer.isDemoData ?? liveStatus?.diagnostics.demoDataOnly,
  );
  const showWarningBanner = Boolean(
    liveStatus &&
      (liveStatus.controlPlaneHealth.killSwitchActive ||
        (hasBatchFacet && liveStatus.batchHealth.retainedFallbackActive)),
  );
  const footerLabel =
    builtWithLabel ??
    plugin.shell?.builtWithLabel?.[locale] ??
    (zh ? `${brandName} · 服务状态` : `${brandName} · Status`);

  return (
    <ScrollArea
      axis="vertical"
      className={styles.page}
      viewportClassName={styles.pageViewport}
    >
      <div className={styles.inner}>
        <header className={styles.topBar}>
          <div className={styles.brandCluster}>
            {brandLogo ?? <ScreenShellMark name={brandMarkSeed} size={24} />}
            <span className={styles.brandName}>{brandName}</span>
            <span className={styles.brandSep} aria-hidden="true">/</span>
            <span className={styles.pageTag}>Status</span>
          </div>

          <div className={styles.actions}>
            <Button type="button" variant="ghost" size="sm" onClick={onBack}>
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{backLabel}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={zh ? 'Switch to English' : '切换至简体中文'}
              onClick={onToggleLocale}
            >
              {zh ? 'EN' : '中文'}
            </Button>
            {onSetTheme && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={styles.utilBtnIcon}
                aria-label={
                  nextTheme === 'dark'
                    ? zh
                      ? '切换至深色模式'
                      : 'Switch to dark mode'
                    : zh
                      ? '切换至浅色模式'
                      : 'Switch to light mode'
                }
                onClick={() => onSetTheme(nextTheme)}
              >
                {resolvedScheme === 'dark' ? (
                  <Sun size={15} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Moon size={15} strokeWidth={1.75} aria-hidden="true" />
                )}
              </Button>
            )}
          </div>
        </header>

        <main className={styles.main}>
          <UptimeStatus
            locale={locale}
            brandTitleZh={`${brandName} 服务状态`}
            brandTitleEn={`${brandName} Status`}
            services={services}
            scheduleLabelZh={
              hasBatchFacet ? `${formattedWindow.text} 例行同步批次` : '实时服务健康探针'
            }
            scheduleLabelEn={
              hasBatchFacet
                ? `scheduled ${formattedWindow.text} reconciliation batches`
                : 'continuous platform health probes'
            }
            lastCheckedAt={liveStatus ? (liveStatus.checkedAt ?? liveStatus.generatedAt) : null}
            liveStatus={liveStatus?.overallStatus}
            liveDetailZh={liveDetailZh}
            liveDetailEn={liveDetailEn}
            onRefresh={handleRefresh}
            refreshing={loading}
          />

          <section
            className={styles.obsPanel}
            data-testid="status-live-overview"
            data-batch-facet={hasBatchFacet ? 'true' : 'false'}
          >
            <div className={styles.panelHeader}>
              <div className={styles.panelTitleWrap}>
                <h3 className={styles.panelTitle}>
                  {hasBatchFacet
                    ? zh
                      ? '实时批次与控制面总览'
                      : 'Live Batch & Control-Plane Overview'
                    : zh
                      ? '平台健康与控制面就绪状态'
                      : 'Platform Health & Control-Plane Readiness'}
                </h3>
                <p className={styles.panelSub}>
                  {hasBatchFacet
                    ? zh
                      ? `湖仓发布指针、每日 ${formattedWindow.text} 数据就绪与分发窗口、securityEpoch 止损状态与 DCDN 三层预热遥测`
                      : `Lake release pointer, daily ${formattedWindow.text} ready schedule, securityEpoch kill-switch & DCDN 3-tier warmup`
                    : zh
                      ? '核心 API 服务健康度、身份认证提供商、权限策略修订与安全止损开关状态'
                      : 'Core API health, identity provider readiness, policy revision, and kill-switch status'}
                </p>
              </div>
              <div className={styles.panelHeaderRight}>
                {isDemoData && (
                  <Badge size="sm" tone="info">
                    {zh ? '合成数据 · is_demo_data = true' : 'Demo · is_demo_data = true'}
                  </Badge>
                )}
                {liveStatus && (
                  <Badge size="sm" tone="neutral">
                    {zh
                      ? `脱敏视角：${liveStatus.diagnostics.viewerRole}`
                      : `Viewer: ${liveStatus.diagnostics.viewerRole}`}
                  </Badge>
                )}
              </div>
            </div>

            {fetchError && !liveStatus && (
              <div className={styles.offlineBanner} role="status">
                <span>
                  {zh
                    ? `实时状态接口暂不可达（${sanitizeDisplaySnippet(fetchError)}），当前展示 ${brandName} SPI 基线规格与离线演示数据。`
                    : `Live status API unreachable (${sanitizeDisplaySnippet(fetchError)}); showing ${brandName} SPI baseline and offline fallback.`}
                </span>
                <Button type="button" variant="secondary" size="sm" onClick={handleRefresh}>
                  {zh ? '重试连接' : 'Retry'}
                </Button>
              </div>
            )}

            {showWarningBanner && liveStatus && (
              <div
                className={styles.warningBanner}
                data-testid="status-warning-banner"
                data-severity={liveStatus.controlPlaneHealth.killSwitchActive ? 'danger' : 'warning'}
                role="alert"
              >
                <TriangleAlert size={15} strokeWidth={2} aria-hidden="true" />
                <span>
                  {liveStatus.controlPlaneHealth.killSwitchActive
                    ? zh
                      ? `紧急止损开关已激活（securityEpoch #${liveStatus.controlPlaneHealth.securityEpoch}）：边缘切片签名与非管理员访问已冻结。`
                      : `Emergency kill-switch active (securityEpoch #${liveStatus.controlPlaneHealth.securityEpoch}): edge slice signing and non-admin access are halted.`
                    : zh
                      ? `今日质量闸门阻断，系统已自动回退保留昨日版本（${liveStatus.releasePointer.activeVersion ?? 'retained'}）。`
                      : `Today’s quality gates blocked promotion; system retained yesterday’s verified snapshot (${liveStatus.releasePointer.activeVersion ?? 'retained'}).`}
                </span>
              </div>
            )}

            {hasBatchFacet ? (
              <div className={styles.overviewGrid}>
                <div className={styles.statCard}>
                  <div className={styles.statHead}>
                    <span className={styles.statLabel}>
                      {zh ? '当前发布版本 (data_version)' : 'Active Version (data_version)'}
                    </span>
                    <GitBranch size={14} strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className={`${styles.statValue} ${styles.mono}`}>
                    {liveStatus?.releasePointer.activeVersion ?? (zh ? '未初始化' : 'uninitialized')}
                  </div>
                  <div className={styles.statMeta}>
                    <span>
                      {zh ? '上一版本：' : 'Previous: '}
                      <span className={styles.mono}>
                        {liveStatus?.releasePointer.previousVersion ?? '—'}
                      </span>
                    </span>
                    <span>
                      {zh ? '指针修订：' : 'Pointer rev: '}
                      <span className={styles.mono}>
                        {liveStatus?.releasePointer.pointerRevision !== null &&
                        liveStatus?.releasePointer.pointerRevision !== undefined
                          ? `#${liveStatus.releasePointer.pointerRevision}`
                          : '—'}
                      </span>
                    </span>
                  </div>
                </div>

                <div className={styles.statCard}>
                  <div className={styles.statHead}>
                    <span className={styles.statLabel}>
                      {zh ? '每日数据就绪时间' : 'Daily Ready Schedule'}
                    </span>
                    <Badge
                      size="sm"
                      tone={
                        liveStatus?.batchHealth.status === 'healthy'
                          ? 'success'
                          : liveStatus?.batchHealth.status === 'retained_fallback' ||
                              liveStatus?.batchHealth.status === 'degraded'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {liveStatus?.batchHealth.status ?? (zh ? '离线基线' : 'offline')}
                    </Badge>
                  </div>
                  <div className={styles.statValue}>{formattedWindow.text}</div>
                  <div className={styles.statMeta}>
                    <span>{timeZone}</span>
                    <span>
                      {zh ? '保留昨日降级：' : 'Retained fallback: '}
                      {liveStatus?.batchHealth.retainedFallbackActive
                        ? zh
                          ? '是（已触发）'
                          : 'Active'
                        : zh
                          ? '否'
                          : 'No'}
                    </span>
                  </div>
                </div>

                <div className={styles.statCard}>
                  <div className={styles.statHead}>
                    <span className={styles.statLabel}>
                      {zh ? 'securityEpoch 与止损开关' : 'securityEpoch & Kill-Switch'}
                    </span>
                    {liveStatus?.controlPlaneHealth.killSwitchActive ? (
                      <ShieldAlert size={14} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </div>
                  <div className={styles.statValue}>
                    {liveStatus
                      ? `Epoch #${liveStatus.controlPlaneHealth.securityEpoch}`
                      : 'Epoch —'}
                  </div>
                  <div className={styles.statMeta}>
                    <span>
                      {zh ? '止损开关：' : 'Kill-switch: '}
                      {liveStatus?.controlPlaneHealth.killSwitchActive
                        ? zh
                          ? '已激活'
                          : 'ACTIVE'
                        : zh
                          ? '未触发（正常）'
                          : 'Inactive'}
                    </span>
                    {aiEnabled ? (
                      <span>
                        MCP:{' '}
                        {liveStatus
                          ? liveStatus.controlPlaneHealth.mcpEnabled
                            ? zh
                              ? '已启用'
                              : 'Enabled'
                            : zh
                              ? '已冻结'
                              : 'Disabled'
                          : '—'}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className={styles.statCard}>
                  <div className={styles.statHead}>
                    <span className={styles.statLabel}>
                      {zh ? 'DCDN 三层边缘预热' : 'DCDN 3-Tier Warmup'}
                    </span>
                    <Layers size={14} strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className={styles.statValue}>
                    {latestWarmup
                      ? `${latestWarmup.totalSucceeded}/${latestWarmup.totalPlanned}`
                      : liveStatus?.warmupTelemetry.dcdnEnabled
                        ? zh
                          ? '待预热'
                          : 'Pending'
                        : zh
                          ? '未启用'
                          : 'Disabled'}
                  </div>
                  <div className={styles.statMeta}>
                    <span>
                      {zh ? '区域：' : 'Regions: '}
                      {latestWarmup && latestWarmup.edgeRegions.length > 0
                        ? latestWarmup.edgeRegions.join(', ')
                        : '—'}
                    </span>
                    <span>
                      {zh ? '预热耗时：' : 'Duration: '}
                      {latestWarmup ? `${latestWarmup.durationMs} ms` : '—'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className={styles.overviewGridCompact} data-testid="status-platform-readiness-grid">
                <div className={styles.statCard}>
                  <div className={styles.statHead}>
                    <span className={styles.statLabel}>
                      {zh ? '平台服务健康度' : 'Platform Health'}
                    </span>
                    <Activity size={14} strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className={styles.statValue}>
                    {liveStatus
                      ? liveStatus.overallStatus === 'operational'
                        ? zh
                          ? '运行正常'
                          : 'Operational'
                        : liveStatus.overallStatus
                      : zh
                        ? '离线基线'
                        : 'Offline baseline'}
                  </div>
                  <div className={styles.statMeta}>
                    <span>
                      {zh ? '域标识：' : 'Domain: '}
                      <span className={styles.mono}>{liveStatus?.domainId ?? plugin.domainId}</span>
                    </span>
                    <span>
                      {zh ? '运行时长：' : 'Uptime: '}
                      {formatUptime(liveStatus?.diagnostics.uptimeSeconds, zh)}
                    </span>
                  </div>
                </div>

                <div className={styles.statCard}>
                  <div className={styles.statHead}>
                    <span className={styles.statLabel}>
                      {zh ? '认证与权限控制面' : 'Auth & Control Plane'}
                    </span>
                    {liveStatus?.controlPlaneHealth.killSwitchActive ? (
                      <ShieldAlert size={14} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </div>
                  <div className={styles.statValue}>
                    {liveStatus
                      ? `Epoch #${liveStatus.controlPlaneHealth.securityEpoch}`
                      : 'Epoch —'}
                  </div>
                  <div className={styles.statMeta}>
                    <span>
                      {zh ? '认证方式：' : 'Auth provider: '}
                      <span className={styles.mono}>
                        {liveStatus?.controlPlaneHealth.authProvider ?? '—'}
                      </span>
                    </span>
                    <span>
                      {zh ? '止损开关：' : 'Kill-switch: '}
                      {liveStatus?.controlPlaneHealth.killSwitchActive
                        ? zh
                          ? '已激活'
                          : 'ACTIVE'
                        : zh
                          ? '未触发（正常）'
                          : 'Inactive'}
                    </span>
                  </div>
                </div>

                <div className={styles.statCard}>
                  <div className={styles.statHead}>
                    <span className={styles.statLabel}>
                      {aiEnabled
                        ? zh
                          ? '控制面存储与 MCP'
                          : 'Control-Plane Driver & MCP'
                        : zh
                          ? '控制面存储'
                          : 'Control-Plane Driver'}
                    </span>
                    <Server size={14} strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className={`${styles.statValue} ${styles.mono}`}>
                    {liveStatus?.controlPlaneHealth.controlPlaneDriver ?? '—'}
                  </div>
                  <div className={styles.statMeta}>
                    <span>
                      {zh ? '策略修订：' : 'Policy rev: '}
                      <span className={styles.mono}>
                        {liveStatus ? `#${liveStatus.controlPlaneHealth.policyRevision}` : '—'}
                      </span>
                    </span>
                    {aiEnabled ? (
                      <span>
                        MCP:{' '}
                        {liveStatus
                          ? liveStatus.controlPlaneHealth.mcpEnabled
                            ? zh
                              ? '已启用'
                              : 'Enabled'
                            : zh
                              ? '已冻结'
                              : 'Disabled'
                          : '—'}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            )}
          </section>

          {hasBatchFacet && (
            <section className={styles.obsPanel} data-testid="status-quality-gates">
              <div className={styles.panelHeader}>
                <div className={styles.panelTitleWrap}>
                  <h3 className={styles.panelTitle}>
                    {zh ? '质量闸门审计追踪（Gate 1–5）' : 'Quality-Gate Audit Trail (Gate 1–5)'}
                  </h3>
                  <p className={styles.panelSub}>
                    {zh
                      ? '逐批展示前/后置质量闸门校验明细与行数统计'
                      : 'Recent batch runs with Gate 1–5 pre/post-transform check outcomes and row counts'}
                  </p>
                </div>
                {(() => {
                  const auditControl = (
                    <SegmentedControl
                      label={zh ? '批次状态筛选' : 'Filter batch runs by status'}
                      value={auditFilter}
                      onValueChange={(next) => setAuditFilter(next as AuditFilter)}
                      options={[
                        { value: 'all', label: zh ? '全部' : 'All', testId: 'audit-filter-all' },
                        { value: 'passed', label: zh ? '通过' : 'Passed', testId: 'audit-filter-passed' },
                        { value: 'failed', label: zh ? '失败' : 'Failed', testId: 'audit-filter-failed' },
                      ]}
                    />
                  );
                  if (renderAuditFilterBar) {
                    return renderAuditFilterBar(auditControl);
                  }
                  return (
                    <div className={styles.auditFilterBar} data-filter-custom="">
                      {auditControl}
                    </div>
                  );
                })()}
              </div>

              {recentBatches.length === 0 ? (
                <div className={styles.emptyState}>
                  {zh
                    ? '暂无符合当前筛选条件的批次审计记录。'
                    : 'No batch audit records match the current filter.'}
                </div>
              ) : (
                <div className={styles.batchList}>
                  {recentBatches.map((batch) => {
                    const rowEntries = Object.entries(batch.rowCounts);
                    return (
                      <article key={batch.batchId} className={styles.batchCard}>
                        <div className={styles.batchTop}>
                          <div className={styles.batchIdentity}>
                            <span className={styles.mono}>{batch.batchId}</span>
                            {batch.dataVersion && (
                              <Badge size="sm" tone="neutral">
                                {batch.dataVersion}
                              </Badge>
                            )}
                            <Badge size="sm" tone={batchBadgeTone(batch.status)}>
                              {batch.status}
                            </Badge>
                            {batch.fallbackToRetained && (
                              <Badge size="sm" tone="warning">
                                {zh ? '保留昨日版本' : 'Retained Fallback'}
                              </Badge>
                            )}
                            {batch.isDemoData && (
                              <Badge size="sm" tone="info">
                                {zh ? '合成数据' : 'Demo'}
                              </Badge>
                            )}
                          </div>
                          <span className={styles.batchTime}>
                            <LocalizedTimestamp
                              value={batch.completedAt ?? batch.startedAt}
                              locale={locale}
                              variant="short-datetime-seconds"
                              includeOffset
                            />
                          </span>
                        </div>

                        {rowEntries.length > 0 && (
                          <div className={styles.rowCounts}>
                            {rowEntries.map(([key, val]) => (
                              <span key={key}>
                                {key}: <strong>{val}</strong>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className={styles.gatesRow}>
                          {batch.gates.map((gate) => {
                            const safeDetail = sanitizeDisplaySnippet(gate.detail);
                            return (
                              <div
                                key={`${batch.batchId}-${gate.gateName}`}
                                className={styles.gatePill}
                                title={safeDetail}
                              >
                                <Badge
                                  size="sm"
                                  tone={
                                    gate.passed
                                      ? 'success'
                                      : gate.severity === 'blocking'
                                        ? 'danger'
                                        : 'warning'
                                  }
                                >
                                  {gate.gateName}
                                </Badge>
                                <span>
                                  {gate.passed
                                    ? zh
                                      ? '通过'
                                      : 'PASS'
                                    : zh
                                      ? '阻断'
                                      : 'FAIL'}
                                </span>
                                {safeDetail && (
                                  <span className={styles.gateDetail}>{safeDetail}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {hasBatchFacet && (
            <section className={styles.obsPanel} data-testid="status-release-versions">
              <div className={styles.panelHeader}>
                <div className={styles.panelTitleWrap}>
                  <h3 className={styles.panelTitle}>
                    {zh
                      ? '不可变版本历史与 <= 1s 指针回滚演练'
                      : 'Immutable Version History & <= 1s Rollback Drill'}
                  </h3>
                  <p className={styles.panelSub}>
                    {zh
                      ? '所有快照按 lake/v=<data_version>/ 不可变存储；回滚仅切换控制面指针，不修改历史切片'
                      : 'Snapshots live under immutable lake/v=<data_version>/; rollbacks atomically flip the release pointer'}
                  </p>
                </div>
                <div className={styles.panelHeaderRight}>
                  {resolvedBatchFacet?.rollbackSlaMs !== undefined && (
                    <Badge size="sm" tone="neutral">
                      {zh
                        ? `回滚 SLA <= ${resolvedBatchFacet.rollbackSlaMs}ms`
                        : `Rollback SLA <= ${resolvedBatchFacet.rollbackSlaMs}ms`}
                    </Badge>
                  )}
                </div>
              </div>

              {latestDrill && (
                <div className={styles.drillStrip} data-testid="rollback-drill-result">
                  <div className={styles.drillInfo}>
                    <History size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {latestDrill.dryRun
                        ? zh
                          ? '最近演练（Dry-run）'
                          : 'Latest Drill (Dry-run)'
                        : zh
                          ? '最近回滚执行'
                          : 'Latest Rollback'}
                      :
                    </span>
                    <span className={styles.mono}>
                      {latestDrill.fromVersion} → {latestDrill.toVersion}
                    </span>
                    <Badge
                      size="sm"
                      tone={latestDrill.withinSla ? 'success' : 'warning'}
                      icon={
                        latestDrill.withinSla ? (
                          <CheckCircle2 size={12} strokeWidth={2} />
                        ) : (
                          <AlertTriangle size={12} strokeWidth={2} />
                        )
                      }
                    >
                      {latestDrill.withinSla
                        ? `${latestDrill.elapsedMs} ms (<= ${latestDrill.slaMs}ms)`
                        : zh
                          ? `${latestDrill.elapsedMs} ms (超出 SLA ${latestDrill.slaMs}ms)`
                          : `${latestDrill.elapsedMs} ms (> ${latestDrill.slaMs}ms SLA)`}
                    </Badge>
                    <Badge
                      size="sm"
                      tone={latestDrill.immutableArtifactsIntact ? 'success' : 'danger'}
                    >
                      {latestDrill.immutableArtifactsIntact
                        ? zh
                          ? '不可变快照完好'
                          : 'Artifacts Intact'
                        : zh
                          ? '快照异常'
                          : 'Artifact Mismatch'}
                    </Badge>
                  </div>
                  <span className={styles.listMeta}>
                    <LocalizedTimestamp
                      value={latestDrill.executedAt}
                      locale={locale}
                      variant="short-datetime-seconds"
                      includeOffset
                    />
                  </span>
                </div>
              )}

              {canShowRollbackControls && (
                <div className={styles.adminBar} data-testid="rollback-admin-controls">
                  <div className={styles.adminControls}>
                    <label htmlFor="rollback-target-select" className={styles.statLabel}>
                      {zh ? '目标回滚版本：' : 'Target version:'}
                    </label>
                    <Select
                      id="rollback-target-select"
                      size="sm"
                      className={styles.versionSelect}
                      aria-label={zh ? '目标回滚版本' : 'Target version'}
                      value={effectiveRollbackTarget}
                      onValueChange={(next) => {
                        setSelectedRollbackTarget(next);
                        setConfirmExecuteOpen(false);
                      }}
                      disabled={drillPending}
                      options={candidateRollbackVersions.map((ver) => ({
                        value: ver,
                        label: ver,
                      }))}
                    />
                  </div>
                  <div className={styles.adminControls}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={drillPending}
                      data-testid="rollback-dry-run-btn"
                      onClick={() => void runRollbackDrill(true)}
                    >
                      <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                      <span>{zh ? '预演 <=1s 回滚' : 'Dry-run rollback'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      disabled={drillPending}
                      data-testid="rollback-execute-btn"
                      onClick={() => setConfirmExecuteOpen((open) => !open)}
                    >
                      <span>{zh ? '执行指针回滚' : 'Execute rollback'}</span>
                    </Button>
                  </div>
                </div>
              )}

              {canShowRollbackControls && confirmExecuteOpen && (
                <div className={styles.confirmBox} data-testid="rollback-confirm-bar" role="alert">
                  <span>
                    {zh
                      ? `确认将线上版本指针从 ${liveStatus?.releasePointer.activeVersion} 原子回滚至 ${effectiveRollbackTarget}？历史不可变快照不会被删除。`
                      : `Confirm atomic pointer rollback from ${liveStatus?.releasePointer.activeVersion} to ${effectiveRollbackTarget}? Immutable snapshots remain untouched.`}
                  </span>
                  <div className={styles.adminControls}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={drillPending}
                      onClick={() => setConfirmExecuteOpen(false)}
                    >
                      {zh ? '取消' : 'Cancel'}
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      loading={drillPending}
                      data-testid="rollback-confirm-btn"
                      onClick={() => void runRollbackDrill(false)}
                    >
                      {zh ? '确认执行回滚' : 'Confirm rollback'}
                    </Button>
                  </div>
                </div>
              )}

              {drillError && (
                <div className={styles.warningBanner} data-severity="danger" role="alert">
                  <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
                  <span>{sanitizeDisplaySnippet(drillError)}</span>
                </div>
              )}

              <div className={styles.splitGrid}>
                <div className={styles.subSection}>
                  <h4 className={styles.subTitle}>
                    {zh ? '不可变快照清单' : 'Immutable Release Snapshots'}
                  </h4>
                  {(liveStatus?.releasePointer.availableVersions.length ?? 0) === 0 ? (
                    <div className={styles.emptyState}>
                      {zh
                        ? '暂无已发布的不可变版本快照。'
                        : 'No immutable release snapshots registered.'}
                    </div>
                  ) : (
                    <ul className={styles.itemList}>
                      {liveStatus!.releasePointer.availableVersions.map((ver) => (
                        <li key={ver.dataVersion} className={styles.listCard}>
                          <div className={styles.listCardRow}>
                            <span className={styles.mono}>{`lake/v=${ver.dataVersion}/`}</span>
                            <div className={styles.adminControls}>
                              {ver.isActive && (
                                <Badge size="sm" tone="success">
                                  {zh ? '当前生效' : 'Active'}
                                </Badge>
                              )}
                              {ver.isDemoData && (
                                <Badge size="sm" tone="info">
                                  {zh ? '合成' : 'Demo'}
                                </Badge>
                              )}
                            </div>
                          </div>
                          <div className={styles.listCardRow}>
                            <span className={styles.listMeta}>
                              {`${ver.artifactCount} ${zh ? '个文件' : 'artifacts'} · ${formatBytes(ver.totalByteSize)} · ${ver.sourceMode}`}
                            </span>
                            <span className={styles.listMeta}>
                              <LocalizedTimestamp
                                value={ver.publishedAt}
                                locale={locale}
                                variant="short-datetime-seconds"
                                includeOffset
                              />
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className={styles.subSection}>
                  <h4 className={styles.subTitle}>
                    {zh ? '指针切换历史' : 'Pointer Switch History'}
                  </h4>
                  {(liveStatus?.releasePointer.recentHistory.length ?? 0) === 0 ? (
                    <div className={styles.emptyState}>
                      {zh ? '暂无指针切换历史。' : 'No pointer switch history recorded.'}
                    </div>
                  ) : (
                    <ul className={styles.itemList}>
                      {liveStatus!.releasePointer.recentHistory.map((entry) => (
                        <li key={entry.historyId} className={styles.listCard}>
                          <div className={styles.listCardRow}>
                            <div className={styles.adminControls}>
                              <Badge
                                size="sm"
                                tone={entry.action === 'ROLLBACK' ? 'warning' : 'success'}
                              >
                                {entry.action}
                              </Badge>
                              <span className={styles.mono}>
                                {`${entry.fromVersion ?? '∅'} → ${entry.toVersion}`}
                              </span>
                            </div>
                            <span className={styles.listMeta}>
                              {`#${entry.pointerRevision} · ${entry.actorScope}`}
                            </span>
                          </div>
                          <div className={styles.listCardRow}>
                            <span className={styles.listMeta}>
                              {sanitizeDisplaySnippet(entry.reason) || '—'}
                            </span>
                            <span className={styles.listMeta}>
                              <LocalizedTimestamp
                                value={entry.switchedAt}
                                locale={locale}
                                variant="short-datetime-seconds"
                                includeOffset
                              />
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )}

          {(hasBatchFacet || (spec.metricExplanations && spec.metricExplanations.length > 0)) && (
            <section className={styles.obsPanel} data-testid="status-domain-thresholds">
              <div className={styles.panelHeader}>
                <div className={styles.panelTitleWrap}>
                  <h3 className={styles.panelTitle}>
                    {zh
                      ? `${brandName} 业务观测指标说明与告警阈值`
                      : `${brandName} Metric Explanations & Alert Thresholds`}
                  </h3>
                  <p className={styles.panelSub}>
                    {zh
                      ? '通过 DomainObservabilitySpec SPI 注入的领域运行契约与 SLA 阈值'
                      : 'Domain operational rules and SLA thresholds injected via DomainObservabilitySpec SPI'}
                  </p>
                </div>
              </div>

              {resolvedBatchFacet && (
                <div className={styles.thresholdPills}>
                  {resolvedBatchFacet.batchWindow !== undefined && (
                    <Badge size="sm" tone="neutral">
                      {zh
                        ? `调度窗口：${resolvedBatchFacet.batchWindow}`
                        : `Batch Window: ${resolvedBatchFacet.batchWindow}`}
                    </Badge>
                  )}
                  {resolvedBatchFacet.rollbackSlaMs !== undefined && (
                    <Badge size="sm" tone="neutral">
                      {zh
                        ? `回滚 SLA：<= ${resolvedBatchFacet.rollbackSlaMs}ms`
                        : `Rollback SLA: <= ${resolvedBatchFacet.rollbackSlaMs}ms`}
                    </Badge>
                  )}
                  {resolvedBatchFacet.gate4MinMappingRate !== undefined && (
                    <Badge size="sm" tone="neutral">
                      {zh
                        ? `Gate 4 组织映射 >= ${Math.round(resolvedBatchFacet.gate4MinMappingRate * 100)}%`
                        : `Gate 4 Org Mapping >= ${Math.round(resolvedBatchFacet.gate4MinMappingRate * 100)}%`}
                    </Badge>
                  )}
                  {resolvedBatchFacet.gate5MaxTolerance !== undefined && (
                    <Badge size="sm" tone="neutral">
                      {zh
                        ? `Gate 5 核对容差 <= ${resolvedBatchFacet.gate5MaxTolerance}`
                        : `Gate 5 Tolerance <= ${resolvedBatchFacet.gate5MaxTolerance}`}
                    </Badge>
                  )}
                  {resolvedBatchFacet.killSwitchSlaMinutes !== undefined && (
                    <Badge size="sm" tone="neutral">
                      {zh
                        ? `止损响应 <= ${resolvedBatchFacet.killSwitchSlaMinutes} 分钟`
                        : `Kill-Switch <= ${resolvedBatchFacet.killSwitchSlaMinutes} min`}
                    </Badge>
                  )}
                  {(resolvedBatchFacet.qualityGateThresholds ?? []).map((th) => (
                    <Badge key={th.id} size="sm" tone="neutral">
                      {`${zh ? th.labelZh : th.labelEn} ${th.comparator} ${th.value}${th.unit ?? ''}`}
                    </Badge>
                  ))}
                </div>
              )}

              {(spec.metricExplanations ?? []).length > 0 && (
                <div className={styles.explanationGrid}>
                  {(spec.metricExplanations ?? []).map((item) => (
                    <article key={item.id} className={styles.explanationCard}>
                      <div className={styles.explanationHead}>
                        <h4 className={styles.explanationTitle}>
                          {zh ? item.titleZh : item.titleEn}
                        </h4>
                        <Badge size="sm" tone="info">
                          {zh ? item.thresholdLabelZh : item.thresholdLabelEn}
                        </Badge>
                      </div>
                      <p className={styles.explanationDesc}>
                        {zh ? item.descriptionZh : item.descriptionEn}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>

        <footer className={styles.footer}>
          <span>{footerLabel}</span>
        </footer>
      </div>
    </ScrollArea>
  );
}

export { AppStatusPage as StatusPage };
export default AppStatusPage;
