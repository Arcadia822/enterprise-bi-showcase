import type { BitableDataSourceMode, PlatformStatusResponse } from '@local-bi/contracts';
import {
  DEFAULT_FALLBACK_TIMEZONE,
  formatTimestampInTimezone,
} from '@local-bi/ui-kit/timezone';
import type { Locale } from '../../data/types.ts';

export type FreshnessStatus = 'updated' | 'pending' | 'awaiting_sync' | 'unknown';

export interface DataFreshnessInfo {
  readonly status: FreshnessStatus;
  readonly asOfDate: string | null;
  readonly todayShanghaiIso: string;
  readonly reportTime: string;
  readonly hoursUntilUpdate: number | null;
  readonly isLessThanOneHour: boolean;
  readonly pillZh: string;
  readonly pillEn: string;
  readonly nextUpdateIso: string;
  readonly nextUpdateAtIso: string;
}

export interface BatchFailureInfo {
  readonly isFailed: boolean;
  readonly retainedFallbackActive: boolean;
  readonly status: string | null;
  readonly failedAt: string | null;
  readonly retainedVersion: string | null;
}

const SHANGHAI_OFFSET_MS = 8 * 3_600_000;
const ONE_HOUR_MS = 3_600_000;
const DEFAULT_REPORT_TIME = '19:00';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseValidIsoDate(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

function normalizeReportTime(raw?: string | null): {
  normalized: string;
  hour: number;
  minute: number;
} {
  if (typeof raw === 'string') {
    const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
    if (match) {
      const hour = Number(match[1]);
      const minute = Number(match[2]);
      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        return {
          normalized: `${pad2(hour)}:${pad2(minute)}`,
          hour,
          minute,
        };
      }
    }
  }
  return { normalized: DEFAULT_REPORT_TIME, hour: 19, minute: 0 };
}

export function computeDataFreshness(params: {
  asOfDate?: string | null;
  reportTime?: string | null;
  now?: Date;
  timeZone?: string;
}): DataFreshnessInfo {
  const now = params.now ?? new Date();
  const shanghaiDate = new Date(now.getTime() + SHANGHAI_OFFSET_MS);
  const year = shanghaiDate.getUTCFullYear();
  const month = shanghaiDate.getUTCMonth() + 1;
  const day = shanghaiDate.getUTCDate();

  const todayIso = `${year}-${pad2(month)}-${pad2(day)}`;

  const {
    normalized: normalizedReportTime,
    hour: targetHour,
    minute: targetMinute,
  } = normalizeReportTime(params.reportTime);

  const todayTargetUtcMs =
    Date.UTC(year, month - 1, day, targetHour, targetMinute, 0, 0) - SHANGHAI_OFFSET_MS;
  const tomorrowTargetUtcMs =
    Date.UTC(year, month - 1, day + 1, targetHour, targetMinute, 0, 0) - SHANGHAI_OFFSET_MS;
  const remainingMs = todayTargetUtcMs - now.getTime();
  const targetTimeZone = params.timeZone ?? DEFAULT_FALLBACK_TIMEZONE;

  const formatNextUpdate = (targetUtcMs: number) => {
    const nextUpdateAtIso = new Date(targetUtcMs).toISOString();
    const nextUpdateIso = formatTimestampInTimezone(nextUpdateAtIso, {
      timeZone: targetTimeZone,
      variant: 'datetime',
    });
    return { nextUpdateAtIso, nextUpdateIso };
  };

  const validAsOfDate = parseValidIsoDate(params.asOfDate);

  if (!validAsOfDate) {
    return {
      status: 'unknown',
      asOfDate: null,
      todayShanghaiIso: todayIso,
      reportTime: normalizedReportTime,
      hoursUntilUpdate: null,
      isLessThanOneHour: false,
      pillZh: '数据暂未更新',
      pillEn: 'Data not yet updated',
      ...formatNextUpdate(remainingMs > 0 ? todayTargetUtcMs : tomorrowTargetUtcMs),
    };
  }

  if (validAsOfDate >= todayIso) {
    return {
      status: 'updated',
      asOfDate: validAsOfDate,
      todayShanghaiIso: todayIso,
      reportTime: normalizedReportTime,
      hoursUntilUpdate: null,
      isLessThanOneHour: false,
      pillZh: '今日数据已更新',
      pillEn: "Today's data updated",
      ...formatNextUpdate(tomorrowTargetUtcMs),
    };
  }

  if (remainingMs >= ONE_HOUR_MS) {
    const hours = Math.ceil(remainingMs / ONE_HOUR_MS);
    return {
      status: 'pending',
      asOfDate: validAsOfDate,
      todayShanghaiIso: todayIso,
      reportTime: normalizedReportTime,
      hoursUntilUpdate: hours,
      isLessThanOneHour: false,
      pillZh: `今日数据预计 ${hours} 小时后更新`,
      pillEn: `Today's data expected in ${hours}h`,
      ...formatNextUpdate(todayTargetUtcMs),
    };
  }

  if (remainingMs > 0) {
    return {
      status: 'pending',
      asOfDate: validAsOfDate,
      todayShanghaiIso: todayIso,
      reportTime: normalizedReportTime,
      hoursUntilUpdate: 1,
      isLessThanOneHour: true,
      pillZh: '今日数据预计 < 1 小时后更新',
      pillEn: "Today's data expected in < 1h",
      ...formatNextUpdate(todayTargetUtcMs),
    };
  }

  return {
    status: 'awaiting_sync',
    asOfDate: validAsOfDate,
    todayShanghaiIso: todayIso,
    reportTime: normalizedReportTime,
    hoursUntilUpdate: 0,
    isLessThanOneHour: false,
    pillZh: '今日数据待同步',
    pillEn: "Today's data awaiting sync",
    ...formatNextUpdate(todayTargetUtcMs),
  };
}

function parseTimestampMs(raw?: string | null): number {
  if (!raw) return Number.NEGATIVE_INFINITY;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

export function evaluateBatchFailure(
  batchHealth?: PlatformStatusResponse['batchHealth'] | null,
): BatchFailureInfo {
  if (!batchHealth) {
    return {
      isFailed: false,
      retainedFallbackActive: false,
      status: null,
      failedAt: null,
      retainedVersion: null,
    };
  }

  const retainedFallbackActive = batchHealth.retainedFallbackActive === true;
  const status = batchHealth.status ?? null;
  const latestBatch = batchHealth.latestBatch ?? null;
  const latestSchedulerRun = batchHealth.latestSchedulerRun ?? null;

  const isSupersededHealthyOrRunning =
    !retainedFallbackActive && (status === 'healthy' || status === 'running');

  const latestBatchFailed =
    latestBatch !== null &&
    (latestBatch.status === 'FAILED' ||
      latestBatch.gatesPassed === false ||
      latestBatch.fallbackToRetained === true);

  const latestSchedulerFailed =
    latestSchedulerRun !== null &&
    (latestSchedulerRun.status === 'FAILED' ||
      latestSchedulerRun.status === 'BLOCKED' ||
      latestSchedulerRun.fallbackToRetained === true);

  const statusIndicatesFailure =
    retainedFallbackActive ||
    status === 'retained_fallback' ||
    status === 'degraded' ||
    (status as string) === 'failed';

  const isFailed =
    !isSupersededHealthyOrRunning &&
    (statusIndicatesFailure || latestBatchFailed || latestSchedulerFailed);

  let failedAt: string | null = null;
  if (isFailed) {
    const batchFailTs = latestBatchFailed
      ? (latestBatch.completedAt ?? latestBatch.startedAt ?? null)
      : null;
    const schedFailTs = latestSchedulerFailed
      ? (latestSchedulerRun.completedAt ?? latestSchedulerRun.startedAt ?? null)
      : null;
    if (batchFailTs && schedFailTs) {
      failedAt =
        parseTimestampMs(schedFailTs) >= parseTimestampMs(batchFailTs)
          ? schedFailTs
          : batchFailTs;
    } else {
      failedAt = schedFailTs ?? batchFailTs ?? null;
    }
  }

  const retainedVersion = isFailed
    ? (latestBatch?.retainedVersion ??
        (batchHealth as { activeVersion?: string | null }).activeVersion ??
        null)
    : null;

  return {
    isFailed,
    retainedFallbackActive,
    status,
    failedAt,
    retainedVersion,
  };
}

export function formatShanghaiTimestamp(isoTimestamp?: string | null): string | null {
  if (typeof isoTimestamp !== 'string') return null;
  const trimmed = isoTimestamp.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const shanghai = new Date(parsed.getTime() + SHANGHAI_OFFSET_MS);
  const year = shanghai.getUTCFullYear();
  const month = pad2(shanghai.getUTCMonth() + 1);
  const day = pad2(shanghai.getUTCDate());
  const hour = pad2(shanghai.getUTCHours());
  const minute = pad2(shanghai.getUTCMinutes());
  return `${year}-${month}-${day} ${hour}:${minute} (UTC+8)`;
}

export function formatSourceModeLabel(
  sourceMode?: BitableDataSourceMode | null,
  isDemoData?: boolean,
  locale: Locale = 'zh',
): string {
  const isZh = locale === 'zh';
  if (sourceMode === 'feishu-bitable') {
    return isZh ? '飞书多维表同步' : 'Feishu Bitable sync';
  }
  if (sourceMode === 'local-demo' || isDemoData === true) {
    return isZh ? '本地合成样本' : 'Local demo sample';
  }
  return isZh ? '湖仓生产快照' : 'Lakehouse snapshot';
}
