"use client";

import { memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { AnimatePresence, motion, useIsPresent, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { CheckCircle2, HelpCircle, RefreshCw, TriangleAlert, XCircle } from "lucide-react";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Badge } from "../../badge/badge";
import { Button } from "../../button/button";
import { motionTokens } from "../../lib/motion-tokens";
import { useTimezone } from "../../localized-timestamp/index.ts";
import { formatTimestampInTimezone } from "../../../lib/timezone.ts";
import {
  BAR_HEIGHT,
  DAYS,
  DIP,
  SERVICES,
  STATUS_LABELS,
  TODAY,
  daysFor,
  deriveOverallStatus,
  longDate,
  shortDate,
  uptimeOf,
  type AvailabilityStatus,
  type Day,
  type DayStatus,
  type Locale,
  type Service,
  type ServiceId,
} from "./uptime-data";
import styles from "./uptime-status.module.css";

export type {
  AvailabilityStatus,
  Day,
  DayStatus,
  Locale,
  Service,
  ServiceId,
} from "./uptime-data";

export interface UptimeStatusProps {
  locale?: Locale;
  brandTitleZh?: string;
  brandTitleEn?: string;
  services?: readonly Service[];
  scheduleLabelZh?: string;
  scheduleLabelEn?: string;
  lastCheckedAt?: string | null;
  baselineUpdatedAt?: string;
  liveStatus?: AvailabilityStatus;
  liveDetailZh?: string;
  liveDetailEn?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
}

const { spring, duration, ease } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];
const standardEase = [...ease.standard] as [number, number, number, number];
const follow = { visualDuration: spring.snappy.visualDuration, bounce: spring.snappy.bounce };
const TIP_W = 248;
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function Phrase({ children, reduce, ref }: { children: ReactNode; reduce: boolean; ref?: Ref<HTMLSpanElement> }) {
  const present = useIsPresent();
  return (
    <motion.span
      ref={ref}
      className={styles.swapText}
      aria-hidden={present ? undefined : true}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: "0.3em" }}
      animate={{ opacity: 1, y: "0em" }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0 } }
          : { opacity: 0, y: "-0.25em", transition: { duration: duration.fast, ease: standardEase } }
      }
      transition={reduce ? { duration: 0 } : { duration: duration.standard, ease: enterEase }}
    >
      {children}
    </motion.span>
  );
}

function Swap({ text, className }: { text: string; className?: string }) {
  const reduce = !!useReducedMotion();
  return (
    <span className={cx(styles.swap, className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <Phrase key={text} reduce={reduce}>
          {text}
        </Phrase>
      </AnimatePresence>
    </span>
  );
}

/** Availability bar shape mark matching the 90-day strip bars. */
function StatusMark({ status }: { status: AvailabilityStatus }) {
  const height = Math.round(14 * DIP[status]);
  return (
    <svg className={styles.mark} data-status={status} width="8" height="14" viewBox="0 0 8 14" aria-hidden="true">
      <rect x="0" y={14 - height} width="8" height={height} rx="1.5" />
    </svg>
  );
}

const GLYPH: Record<AvailabilityStatus, [number, number, number, number][]> = {
  operational: [
    [6.1, 10.3, 8.8, 13],
    [8.8, 13, 14, 7.4],
  ],
  degraded: [
    [10, 14.1, 10, 14.1],
    [10, 5.8, 10, 10.9],
  ],
  outage: [
    [7, 7, 13, 13],
    [13, 7, 7, 13],
  ],
  unknown: [
    [6.8, 10, 13.2, 10],
    [6.8, 10, 13.2, 10],
  ],
};

function StatusGlyph({ status }: { status: AvailabilityStatus }) {
  const reduce = useReducedMotion();
  const lines = GLYPH[status];
  return (
    <svg className={styles.glyph} viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="10" />
      {lines.map(([x1, y1, x2, y2], index) => (
        <motion.line
          key={index}
          initial={false}
          animate={{ x1, y1, x2, y2 }}
          transition={reduce ? { duration: 0 } : { ...spring.morph, delay: index * 0.04 }}
        />
      ))}
    </svg>
  );
}

function statusBadgeTone(status: AvailabilityStatus): "success" | "warning" | "danger" | "neutral" {
  switch (status) {
    case "operational":
      return "success";
    case "degraded":
      return "warning";
    case "outage":
      return "danger";
    case "unknown":
    default:
      return "neutral";
  }
}

function statusBadgeIcon(status: AvailabilityStatus): ReactNode {
  switch (status) {
    case "operational":
      return <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />;
    case "degraded":
      return <TriangleAlert size={12} strokeWidth={2} aria-hidden="true" />;
    case "outage":
      return <XCircle size={12} strokeWidth={2} aria-hidden="true" />;
    case "unknown":
    default:
      return <HelpCircle size={12} strokeWidth={2} aria-hidden="true" />;
  }
}

export function UptimeStatus({
  locale = "zh",
  brandTitleZh = "Platform 服务状态",
  brandTitleEn = "Platform Status",
  services = SERVICES,
  scheduleLabelZh,
  scheduleLabelEn,
  lastCheckedAt,
  baselineUpdatedAt = "2026-11-30T19:00:00+08:00",
  liveStatus,
  liveDetailZh,
  liveDetailEn,
  onRefresh,
  refreshing = false,
}: UptimeStatusProps) {
  const activeServices = services.length > 0 ? services : SERVICES;
  const overallStatus = deriveOverallStatus(activeServices, liveStatus);
  const titleId = useId();
  const zh = locale === "zh";
  const { timeZone } = useTimezone();

  const effectiveCheckedAt =
    lastCheckedAt === null ? null : (lastCheckedAt ?? baselineUpdatedAt);
  const formattedCheckedAt = effectiveCheckedAt
    ? formatTimestampInTimezone(effectiveCheckedAt, {
        locale,
        timeZone,
        variant: "short-datetime",
        includeOffset: true,
      })
    : null;
  const stripAnchorIso = effectiveCheckedAt ?? new Date().toISOString();

  const headline =
    overallStatus === "outage"
      ? zh
        ? "核心模块服务不可用"
        : "Major service outage"
      : overallStatus === "degraded"
        ? zh
          ? "部分模块服务降级"
          : "Partial service degradation"
        : overallStatus === "unknown"
          ? zh
            ? "模块可用性状态未知"
            : "Module availability unknown"
          : zh
            ? "全部核心模块运行正常"
            : "All systems operational";

  const customLiveDetail = zh ? liveDetailZh : liveDetailEn;
  const scheduleNote = zh ? scheduleLabelZh : scheduleLabelEn;

  const detail =
    customLiveDetail && customLiveDetail.trim().length > 0
      ? customLiveDetail
      : scheduleNote && scheduleNote.trim().length > 0
        ? formattedCheckedAt
          ? zh
            ? `${scheduleNote} · 最近检查 ${formattedCheckedAt}`
            : `${scheduleNote} · Last checked ${formattedCheckedAt}`
          : scheduleNote
        : formattedCheckedAt
          ? zh
            ? `最近检查于 ${formattedCheckedAt}`
            : `Last checked ${formattedCheckedAt}`
          : zh
            ? "等待实时可用性探测"
            : "Awaiting live availability probe";

  return (
    <section className={styles.root} data-bi-panel="true" aria-labelledby={titleId} data-testid="uptime-status-root">
      <header
        className={styles.status}
        data-state={overallStatus}
        data-live-status={overallStatus}
        data-testid="uptime-status-banner"
      >
        <StatusGlyph status={overallStatus} />
        <div className={styles.statusText}>
          <h2 id={titleId} className={styles.title}>
            <Swap text={headline} />
          </h2>
          <p className={styles.statusDetail}>
            <span>{zh ? brandTitleZh : brandTitleEn}</span>
            <span aria-hidden="true">·</span>
            <Swap text={detail} />
          </p>
        </div>
        <div className={styles.statusMetaActions}>
          <span className={styles.checkedStamp} data-testid="uptime-last-checked" data-timezone={timeZone}>
            {formattedCheckedAt
              ? zh
                ? `检查时间：${formattedCheckedAt}`
                : `Checked: ${formattedCheckedAt}`
              : zh
                ? "检查时间：—"
                : "Checked: —"}
          </span>
          {onRefresh && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={onRefresh}
              data-testid="uptime-refresh-btn"
              aria-label={zh ? "刷新实时可用性" : "Refresh availability"}
            >
              <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{zh ? "刷新" : "Refresh"}</span>
            </Button>
          )}
        </div>
      </header>
      <UptimePanel
        services={activeServices}
        locale={locale}
        timeZone={timeZone}
        anchorIso={stripAnchorIso}
        scheduleNote={scheduleNote}
      />
    </section>
  );
}

type Tip = { service: ServiceId; day: number; width: number };

function UptimePanel({
  services,
  locale,
  timeZone,
  anchorIso,
  scheduleNote,
}: {
  services: readonly Service[];
  locale: Locale;
  timeZone: string;
  anchorIso?: string;
  scheduleNote?: string;
}) {
  const zh = locale === "zh";
  const statusLabels = STATUS_LABELS[locale];
  const reduce = !!useReducedMotion();
  const headId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [live, setLive] = useState("");
  const tipX = useMotionValue(0);
  const tipY = useMotionValue(0);
  const springX = useSpring(tipX, follow);
  const springY = useSpring(tipY, follow);

  const rows = useMemo(
    () =>
      services.map((service) => {
        const days = daysFor(service);
        const currentStatus = service.status ?? days[TODAY]?.status ?? "unknown";
        return {
          service,
          days,
          status: currentStatus,
          uptime: uptimeOf(days, service.uptimePercent),
        };
      }),
    [services],
  );

  function inspect(row: (typeof rows)[number], day: number, strip: HTMLElement, center: number, keyboard: boolean) {
    const panel = panelRef.current;
    if (!panel) return;
    const outer = panel.getBoundingClientRect();
    const rect = strip.getBoundingClientRect();
    const width = Math.min(TIP_W, Math.max(180, outer.width - 16));
    const x = Math.round(clamp(rect.left - outer.left + center - width / 2, 8, Math.max(8, outer.width - width - 8)));
    const y = Math.round(rect.top - outer.top - 8);
    tipX.set(x);
    tipY.set(y);
    if (!tip) {
      springX.jump(x);
      springY.jump(y);
    }
    setTip({ service: row.service.id, day, width });
    if (keyboard) setLive(describe(row.days[day], day, locale, anchorIso, timeZone));
  }

  const active = tip ? rows.find((row) => row.service.id === tip.service) : undefined;
  const day = active && tip ? active.days[tip.day] : undefined;

  return (
    <section ref={panelRef} className={styles.panel} aria-labelledby={headId} data-testid="module-availability-panel">
      <div className={styles.panelHead}>
        <div>
          <h3 id={headId}>{zh ? "模块可用性" : "Module Availability"}</h3>
          <p>
            {scheduleNote && scheduleNote.trim().length > 0
              ? zh
                ? `近 90 日逐日可用性状态 · ${scheduleNote}`
                : `Last 90 days daily availability · ${scheduleNote}`
              : zh
                ? "近 90 日各模块逐日可用性状态"
                : "Daily module availability over the last 90 days"}
          </p>
        </div>
        <ul className={styles.legend} aria-label={zh ? "图例" : "Legend"}>
          {(["operational", "degraded", "outage", "unknown"] as const).map((status) => (
            <li key={status}>
              <StatusMark status={status} />
              {statusLabels[status]}
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.rows}>
        {rows.map((row) => (
          <ServiceRow
            key={row.service.id}
            {...row}
            locale={locale}
            anchorIso={anchorIso}
            hover={tip?.service === row.service.id ? tip.day : null}
            reduce={reduce}
            onInspect={(index, strip, center, keyboard) => inspect(row, index, strip, center, keyboard)}
            onLeave={() => setTip(null)}
          />
        ))}
      </div>
      <div className={styles.axis} aria-hidden="true">
        <span>{shortDate(0, locale, anchorIso, timeZone)}</span>
        <span>{zh ? "今天" : "Today"}</span>
      </div>
      <AnimatePresence>
        {tip && active && day && (
          <motion.div
            key="tip"
            className={styles.tip}
            aria-hidden="true"
            style={{ x: reduce ? tipX : springX, y: reduce ? tipY : springY, width: tip.width }}
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: duration.instant, ease: standardEase } }}
            transition={reduce ? { duration: 0 } : { duration: duration.fast, ease: enterEase }}
          >
            <div className={styles.tipHead}>
              <span>
                {zh ? active.service.nameZh : active.service.nameEn} · {longDate(tip.day, locale, anchorIso, timeZone)}
              </span>
            </div>
            <div className={styles.tipStatus}>
              <StatusMark status={day.status} />
              <span>{statusLabels[day.status]}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <p className={styles.srOnly} aria-live="polite">
        {live}
      </p>
    </section>
  );
}

function describe(day: Day, index: number, locale: Locale, anchorIso?: string, timeZone?: string) {
  const statusLabels = STATUS_LABELS[locale];
  if (locale === "zh") {
    return `${longDate(index, "zh", anchorIso, timeZone)}：${statusLabels[day.status]}`;
  }
  return `${longDate(index, "en", anchorIso, timeZone)}: ${statusLabels[day.status]}`;
}

function barLayout(width: number) {
  const gap = width < 420 ? 1 : 2;
  const pitch = (width + gap) / DAYS;
  return Array.from({ length: DAYS }, (_, index) => {
    const x = Math.round(index * pitch);
    return { x, w: Math.max(1, Math.round((index + 1) * pitch - gap) - x) };
  });
}

type Bar = { x: number; w: number };

const Bars = memo(function Bars({
  days,
  bars,
  radius,
  reduce,
}: {
  days: Day[];
  bars: Bar[];
  radius: number;
  reduce: boolean;
}) {
  return (
    <g className={styles.bars}>
      {days.map((day, index) => (
        <motion.rect
          key={index}
          className={styles.bar}
          data-status={day.status}
          x={bars[index].x}
          y={0}
          width={bars[index].w}
          rx={radius}
          initial={false}
          animate={{ height: Math.round(BAR_HEIGHT * DIP[day.status]) }}
          transition={reduce ? { duration: 0 } : spring.morph}
        />
      ))}
    </g>
  );
});

type RowProps = {
  service: Service;
  days: Day[];
  status: AvailabilityStatus;
  uptime: number | null;
  locale: Locale;
  anchorIso?: string;
  hover: number | null;
  reduce: boolean;
  onInspect: (day: number, strip: HTMLElement, center: number, keyboard: boolean) => void;
  onLeave: () => void;
};

function ServiceRow({
  service,
  days,
  status,
  uptime,
  locale,
  anchorIso,
  hover,
  reduce,
  onInspect,
  onLeave,
}: RowProps) {
  const zh = locale === "zh";
  const statusLabels = STATUS_LABELS[locale];
  const summaryId = useId();
  const [stripRef, width] = useWidth<HTMLDivElement>(640);
  const bars = useMemo(() => barLayout(width), [width]);
  const radius = width / DAYS > 4 ? 1.5 : 0.75;
  const serviceName = zh ? service.nameZh : service.nameEn;
  const serviceDetail = zh ? service.detailZh : service.detailEn;
  const uptimeText = uptime === null ? "—" : `${uptime.toFixed(2)}%`;
  const summary = zh
    ? `${serviceName} 当前状态 ${statusLabels[status]}，可用率 ${uptimeText}。可使用方向键逐日查看。`
    : `${serviceName} is ${statusLabels[status]}, ${uptimeText} availability. Use the arrow keys to inspect each day.`;

  function inspect(day: number, keyboard: boolean) {
    const strip = stripRef.current;
    if (!strip) return;
    const scale = strip.getBoundingClientRect().width / width;
    onInspect(day, strip, (bars[day].x + bars[day].w / 2) * scale, keyboard);
  }
  const dayAt = (clientX: number, strip: HTMLElement) => {
    const rect = strip.getBoundingClientRect();
    return clamp(Math.floor(((clientX - rect.left) / Math.max(1, rect.width)) * DAYS), 0, TODAY);
  };
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = hover ?? TODAY;
    const moves: Record<string, number> = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      PageUp: current - 7,
      PageDown: current + 7,
      Home: 0,
      End: TODAY,
    };
    if (event.key === "Escape") return onLeave();
    if (!(event.key in moves)) return;
    event.preventDefault();
    inspect(clamp(moves[event.key], 0, TODAY), true);
  }

  const lit = hover === null ? null : days[hover];
  return (
    <div className={styles.row} data-testid={`module-row-${service.id}`} data-status={status}>
      <div className={styles.rowHead}>
        <span className={styles.rowName}>
          <span>{serviceName}</span>
          {serviceDetail && <span className={styles.rowDetail}>{serviceDetail}</span>}
        </span>
        <Badge
          size="sm"
          tone={statusBadgeTone(status)}
          icon={statusBadgeIcon(status)}
          data-testid={`module-status-${service.id}`}
          data-status={status}
        >
          {statusLabels[status]}
        </Badge>
        <span className={styles.rowUptime}>
          <span className={styles.num}>
            {uptime === null ? "—" : <AnimatedCounter value={uptime} decimals={2} suffix="%" />}
          </span>
          <span className={styles.rowUptimeLabel}>{zh ? "可用率" : "uptime"}</span>
        </span>
      </div>
      <div
        ref={stripRef}
        className={styles.strip}
        tabIndex={0}
        role="group"
        aria-label={zh ? `${serviceName} 最近 90 天每日可用性` : `${serviceName}, daily availability for the last 90 days`}
        aria-describedby={summaryId}
        data-active={lit ? "" : undefined}
        onPointerMove={(event) => inspect(dayAt(event.clientX, event.currentTarget), false)}
        onPointerDown={(event) => inspect(dayAt(event.clientX, event.currentTarget), false)}
        onPointerLeave={onLeave}
        onBlur={onLeave}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) inspect(hover ?? TODAY, true);
        }}
      >
        <svg width="100%" height={BAR_HEIGHT} viewBox={`0 0 ${width} ${BAR_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <g transform={`matrix(1 0 0 -1 0 ${BAR_HEIGHT})`}>
            <Bars days={days} bars={bars} radius={radius} reduce={reduce} />
            {lit && hover !== null && (
              <rect
                className={styles.bar}
                data-status={lit.status}
                data-lit=""
                x={bars[hover].x}
                y={0}
                width={bars[hover].w}
                height={Math.round(BAR_HEIGHT * DIP[lit.status])}
                rx={radius}
              />
            )}
          </g>
        </svg>
        <span id={summaryId} className={styles.srOnly}>
          {summary}
        </span>
      </div>
    </div>
  );
}

export default UptimeStatus;
