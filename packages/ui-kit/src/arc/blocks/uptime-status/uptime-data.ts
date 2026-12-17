import {
  DEFAULT_FALLBACK_TIMEZONE,
  resolveEffectiveTimezone,
} from '../../../lib/timezone.ts';

/** Availability-only data types and bar math for the module status block. */

export type Locale = 'zh' | 'en';
export type ServiceId = string;
export type AvailabilityStatus = 'operational' | 'degraded' | 'outage' | 'unknown';
export type DayStatus = AvailabilityStatus;

export type Service = {
  id: ServiceId;
  nameZh: string;
  nameEn: string;
  detailZh: string;
  detailEn: string;
  status?: AvailabilityStatus;
  /** Optional explicit daily availability statuses (oldest -> newest). */
  history?: readonly AvailabilityStatus[];
  /** Optional explicit availability percentage (0-100). */
  uptimePercent?: number;
  /** Optional per-module last checked ISO timestamp. */
  checkedAt?: string;
};

export type Day = {
  status: AvailabilityStatus;
};

export const DAYS = 90;
export const TODAY = DAYS - 1;

export const STATUS_LABELS: Record<Locale, Record<AvailabilityStatus, string>> = {
  zh: {
    operational: '运行正常',
    degraded: '部分降级',
    outage: '服务不可用',
    unknown: '状态未知',
  },
  en: {
    operational: 'Operational',
    degraded: 'Degraded',
    outage: 'Outage',
    unknown: 'Unknown',
  },
};

/** Bars dip on degraded/outage/unknown days so state reads from shape as well as color. */
export const BAR_HEIGHT = 34;
export const DIP: Record<AvailabilityStatus, number> = {
  operational: 1,
  degraded: 0.64,
  outage: 0.34,
  unknown: 0.48,
};

export const SERVICES: Service[] = [
  {
    id: 'app-web',
    nameZh: '应用控制台',
    nameEn: 'Application Console',
    detailZh: '前端路由、静态资源与交互面板',
    detailEn: 'Web Console & Static Assets',
    status: 'operational',
  },
  {
    id: 'sync-pipeline',
    nameZh: '数据同步管道',
    nameEn: 'Data Sync Pipeline',
    detailZh: '主数据与业务事件准实时增量同步',
    detailEn: 'Incremental Dataset & Event Sync Pipeline',
    status: 'operational',
  },
  {
    id: 'compute-engine',
    nameZh: '指标计算引擎',
    nameEn: 'Metrics Compute Engine',
    detailZh: '聚合指标汇总与规则分摊计算',
    detailEn: 'Aggregated Metrics & Rule Compute Engine',
    status: 'operational',
  },
  {
    id: 'ai-gateway',
    nameZh: '模型与 MCP 网关',
    nameEn: 'Model & MCP Gateway',
    detailZh: '统一工具协议与推理请求路由',
    detailEn: 'Unified Tool Protocol & Inference Routing',
    status: 'operational',
  },
  {
    id: 'sso-auth',
    nameZh: '企业 SSO 身份认证',
    nameEn: 'Enterprise SSO & Auth',
    detailZh: '单点登录、会话校验与组织权限验证',
    detailEn: 'Enterprise SSO & Org Scope Verification',
    status: 'operational',
  },
];

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** Default anchor day (Day 89 = 2026-11-30) when no live checkedAt timestamp is supplied. */
const DEFAULT_ANCHOR_UTC = Date.UTC(2026, 10, 30);

function resolveAnchorUtcMs(
  anchorIso?: string,
  timeZone: string = DEFAULT_FALLBACK_TIMEZONE,
): number {
  if (!anchorIso) return DEFAULT_ANCHOR_UTC;
  const parsed = Date.parse(anchorIso);
  if (!Number.isFinite(parsed)) return DEFAULT_ANCHOR_UTC;
  const resolvedTz = resolveEffectiveTimezone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(parsed));
    const year = Number(parts.find((p) => p.type === 'year')?.value);
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
      return Date.UTC(year, month - 1, day);
    }
  } catch {
    // Fallback to UTC date components if Intl timezone formatting fails
  }
  const d = new Date(parsed);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

const dateOf = (
  day: number,
  anchorIso?: string,
  timeZone: string = DEFAULT_FALLBACK_TIMEZONE,
) => {
  const anchor = resolveAnchorUtcMs(anchorIso, timeZone);
  const firstDay = anchor - TODAY * 86_400_000;
  return new Date(firstDay + day * 86_400_000);
};

export const shortDate = (
  day: number,
  locale: Locale = 'zh',
  anchorIso?: string,
  timeZone: string = DEFAULT_FALLBACK_TIMEZONE,
) => {
  const date = dateOf(day, anchorIso, timeZone);
  if (locale === 'zh') {
    return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日`;
  }
  return `${MONTHS_EN[date.getUTCMonth()]} ${date.getUTCDate()}`;
};

export const longDate = (
  day: number,
  locale: Locale = 'zh',
  anchorIso?: string,
  timeZone: string = DEFAULT_FALLBACK_TIMEZONE,
) => {
  const date = dateOf(day, anchorIso, timeZone);
  if (locale === 'zh') {
    return `${shortDate(day, 'zh', anchorIso, timeZone)} ${WEEKDAYS_ZH[date.getUTCDay()]}`;
  }
  return `${WEEKDAYS_EN[date.getUTCDay()]}, ${shortDate(day, 'en', anchorIso, timeZone)}`;
};

export function normalizeAvailabilityStatus(value: unknown): AvailabilityStatus {
  if (value === 'operational' || value === 'degraded' || value === 'outage' || value === 'unknown') {
    return value;
  }
  return 'unknown';
}

export function daysFor(service: Service): Day[] {
  const currentStatus = service.status ?? 'operational';
  if (Array.isArray(service.history) && service.history.length > 0) {
    const normalized = service.history.map(normalizeAvailabilityStatus);
    if (normalized.length >= DAYS) {
      return normalized.slice(normalized.length - DAYS).map((status) => ({ status }));
    }
    const padCount = DAYS - normalized.length;
    const padded: Day[] = Array.from({ length: padCount }, () => ({ status: 'unknown' }));
    for (const status of normalized) {
      padded.push({ status });
    }
    return padded;
  }

  const baseFill: AvailabilityStatus = currentStatus === 'unknown' ? 'unknown' : 'operational';
  const days: Day[] = Array.from({ length: DAYS }, () => ({ status: baseFill }));
  days[TODAY] = { status: currentStatus };
  return days;
}

const STATUS_WEIGHT: Record<Exclude<AvailabilityStatus, 'unknown'>, number> = {
  operational: 1,
  degraded: 0.5,
  outage: 0,
};

/** Availability percentage across known days (rounded to 2 decimals); returns null when all days are unknown. */
export function uptimeOf(days: readonly Day[], explicitPercent?: number): number | null {
  if (
    typeof explicitPercent === 'number' &&
    Number.isFinite(explicitPercent) &&
    explicitPercent >= 0 &&
    explicitPercent <= 100
  ) {
    return Math.round(explicitPercent * 100) / 100;
  }
  let knownCount = 0;
  let score = 0;
  for (const day of days) {
    if (day.status === 'unknown') continue;
    knownCount += 1;
    score += STATUS_WEIGHT[day.status];
  }
  if (knownCount === 0) return null;
  return Math.round((score / knownCount) * 10_000) / 100;
}

const SEVERITY_RANK: Record<AvailabilityStatus, number> = {
  unknown: 0,
  operational: 1,
  degraded: 2,
  outage: 3,
};

export function deriveOverallStatus(
  services: readonly Service[],
  override?: AvailabilityStatus,
): AvailabilityStatus {
  let derived: AvailabilityStatus = 'unknown';
  if (services.length > 0) {
    let hasDegraded = false;
    let hasOperational = false;
    for (const svc of services) {
      const status = svc.status ?? 'operational';
      if (status === 'outage') {
        derived = 'outage';
        break;
      }
      if (status === 'degraded') hasDegraded = true;
      if (status === 'operational') hasOperational = true;
    }
    if (derived !== 'outage') {
      if (hasDegraded) derived = 'degraded';
      else if (hasOperational) derived = 'operational';
    }
  }

  if (!override) {
    return derived;
  }
  const normalizedOverride = normalizeAvailabilityStatus(override);
  return SEVERITY_RANK[normalizedOverride] >= SEVERITY_RANK[derived]
    ? normalizedOverride
    : derived;
}
