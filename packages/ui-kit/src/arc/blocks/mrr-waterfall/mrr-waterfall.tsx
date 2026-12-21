"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { AnimatePresence, animate, motion, motionValue, useInView, useIsPresent, useReducedMotion, useTransform, type MotionValue } from "motion/react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import SegmentedControl from "../../segmented-control/segmented-control";
import { motionTokens } from "../../lib/motion-tokens";
import { obfuscateMoney, obfuscateNumber } from "../../../lib/privacy-obfuscation";
import { PERIODS, PERIOD_OPTIONS, domainOf, type Column, type ColumnId, type Entry, type Period, type PeriodId, type Tone, type Unit } from "./mrr-data";
import styles from "./mrr-waterfall.module.css";

export type { Column, ColumnId, Entry, Period, PeriodId, Tone, Unit } from "./mrr-data";

export interface WaterfallStep {
  id: string;
  name: string;
  axis: string;
  short?: string;
  tone: Tone;
  amount: number;
  count?: number;
  meta?: string;
  entries?: Entry[];
}

export interface WaterfallStat {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}

export interface WaterfallData {
  title?: string;
  subtitle?: string;
  headlineLabel?: string;
  headlineValue?: number;
  deltaValue?: number;
  deltaPct?: number;
  deltaLabel?: string;
  currency?: string;
  unitLabel?: string;
  pctLabel?: string;
  stats?: WaterfallStat[];
  steps: WaterfallStep[];
  selectHint?: string;
  keepHint?: string;
}

export interface WaterfallLabels {
  periodLabel?: string;
  unitGroupLabel?: string;
  srStep?: string;
  srAmount?: string;
  srCount?: string;
}

export interface MrrWaterfallProps {
  /** Shorthand custom waterfall columns (overrides built-in MRR demo data). */
  steps?: WaterfallStep[];
  /** Full custom waterfall dataset with header, headline KPI, stats, and steps. */
  data?: WaterfallData;
  /** Optional title override. */
  title?: string;
  /** Optional subtitle override. */
  subtitle?: string;
  /** Alias for subtitle; passing "" hides the description line cleanly. */
  description?: string;
  /** Currency symbol for custom data (e.g. "¥" or "$"). Defaults to data.currency or "$". */
  currency?: string;
  /** Optional custom formatter for headline/panel/row currency values. */
  formatValue?: (value: number) => string;
  /** Optional custom compact formatter for axis ticks & bar labels. */
  formatCompact?: (value: number) => string;
  /** Mask currency numbers for privacy mode while preserving chart proportions and percentages. */
  masked?: boolean;
  /** Optional UI / accessibility labels for localized builds. */
  labels?: WaterfallLabels;
  headerExtra?: ReactNode;
  /** Called when a waterfall column bar is clicked or activated via keyboard. */
  onColumnClick?: (id: string) => void;
  /** Called when an item row in the side detail panel is clicked. */
  onEntryClick?: (columnId: string, entryKey: string) => void;
  className?: string;
}

type Fig = { value: number; decimals?: number; prefix?: string; suffix?: string; key: string };
type Geo = { bars: string[]; breaks: string[]; links: string[]; labelY: number[]; labelOpacity: number[]; labelValue: number[]; base: number; zeroY: number };

interface ResolvedColumn {
  id: string;
  name: string;
  axis: string;
  short: string;
  tone: Tone;
  amount: number;
  count: number;
  meta: string;
  entries: Entry[];
}

const { spring, duration, ease, stagger } = motionTokens;
const HOVER_INTENT_MS = 120;
const enterEase = [...ease.enter] as [number, number, number, number];
const standardEase = [...ease.standard] as [number, number, number, number];

const GUTTER = 78, PAD_TOP = 30, PAD_BOTTOM = 34, MAX_COLS = 12, DEFAULT_WIDTH = 700;
const START: PeriodId = "q3";
const META: Record<ColumnId, string> = { start: "paying accounts on", new: "new accounts", expansion: "accounts expanded", reactivation: "accounts came back", contraction: "accounts downgraded", churn: "accounts cancelled", end: "paying accounts on" };
const EMPTY = "M0 0";

const whole = new Intl.NumberFormat("en-US");
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const signOf = (tone: Tone, amount?: number) => {
  if (tone === "gain") return "+";
  if (tone === "loss") return "−";
  if (amount !== undefined && amount < 0) return "−";
  return "";
};
const heightFor = (width: number) => Math.round(clamp(width * .44, 232, 300));
const metaOf = (column: Column, period: Period) => column.id === "start" ? `${META.start} ${period.from}` : column.id === "end" ? `${META.end} ${period.to}` : META[column.id];

function formatCurrencyWhole(value: number, currency: string) {
  return `${value < 0 ? "−" : ""}${currency}${whole.format(Math.round(Math.abs(value)))}`;
}

function defaultCompactMoney(value: number, currency: string, compact: boolean) {
  const abs = Math.abs(value);
  const curr = compact ? "" : currency;
  if (currency === "¥") {
    if (abs >= 100_000_000) return `${curr}${(abs / 100_000_000).toFixed(2)}亿`;
    if (abs >= 10_000) return `${curr}${(abs / 10_000).toFixed(1)}万`;
    return `${curr}${Math.round(abs)}`;
  }
  if (abs >= 1_000_000) return `${curr}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1000) return `${curr}${(abs / 1000).toFixed(1)}k`;
  return `${curr}${Math.round(abs)}`;
}

function niceStep(lo: number, hi: number) {
  const span = Math.max(1, hi - lo);
  const base = 10 ** Math.floor(Math.log10(span / 6));
  for (const factor of [1, 2, 2.5, 5, 10, 20]) {
    const step = base * factor;
    if (Math.ceil(hi / step) - Math.floor(lo / step) <= 7) return step;
  }
  return base * 50;
}

function customDomainOf(levels: number[], base: number, unit: Unit) {
  const safeBase = Math.max(1, Math.abs(base));
  const scale = unit === "pct" ? 100 / safeBase : 1;
  const scaled = levels.map(v => v * scale);
  const rawMin = Math.min(0, ...scaled);
  const rawMax = Math.max(0, ...scaled);
  const span = Math.max(1, rawMax - rawMin);
  const padLo = rawMin < 0 ? rawMin - span * 0.14 : 0;
  const padHi = rawMax + span * 0.12;
  const step = niceStep(padLo, padHi);
  const lo = Math.floor(padLo / step) * step;
  const hi = Math.ceil(padHi / step) * step;
  const ticks: number[] = [];
  for (let i = 0; i <= Math.round((hi - lo) / step); i++) {
    ticks.push(+(lo + i * step).toFixed(4));
  }
  return { lo: lo / scale, hi: hi / scale, ticks };
}

/** Every bar shares one band grid; the plot starts after the axis gutter. */
function bandsFor(width: number, cols: number) {
  const count = Math.max(1, cols);
  const band = (width - GUTTER) / count;
  const bar = Math.round(clamp(band * .56, 12, 56));
  return { band, bar, left: (index: number) => Math.round(GUTTER + band * index + (band - bar) / 2) };
}

function rectPath(x: number, y: number, w: number, h: number, top: number, bottom: number) {
  if (h < .5) return EMPTY;
  const rt = Math.min(top, h / 2, w / 2), rb = Math.min(bottom, h / 2, w / 2);
  return `M${x} ${y + rt}a${rt} ${rt} 0 0 1 ${rt} ${-rt}h${w - rt * 2}a${rt} ${rt} 0 0 1 ${rt} ${rt}v${h - rt - rb}a${rb} ${rb} 0 0 1 ${-rb} ${rb}h${-(w - rb * 2)}a${rb} ${rb} 0 0 1 ${-rb} ${-rb}z`;
}

function geometry(values: number[], cols: number, tones: Tone[]): Geo {
  const levels = values.slice(0, MAX_COLS);
  const grow = values.slice(MAX_COLS, MAX_COLS * 2);
  const draw = values.slice(MAX_COLS * 2, MAX_COLS * 3);
  const [lo, hi, width, height, base] = values.slice(MAX_COLS * 3);
  const { bar, left } = bandsFor(width, cols);
  const floor = height - PAD_BOTTOM;
  const y = (value: number) => PAD_TOP + (hi - value) / Math.max(1e-6, hi - lo) * (floor - PAD_TOP);
  const zeroAnchor = lo <= 0 && hi >= 0 ? 0 : lo;
  const zeroY = Math.round(y(zeroAnchor)) - 0.5;
  const truncated = lo > 0;
  const geo: Geo = { bars: [], breaks: [], links: [], labelY: [], labelOpacity: [], labelValue: [], base, zeroY };

  for (let index = 0; index < cols; index++) {
    const isTotal = index === 0 || index === cols - 1 || tones[index] === "total";
    const from = isTotal ? zeroAnchor : levels[index - 1] ?? zeroAnchor;
    const to = levels[index] ?? from;
    const reached = from + (grow[index] ?? 1) * (to - from);
    const top = Math.round(y(Math.max(from, reached)));
    const bottom = isTotal && truncated ? floor : Math.round(y(Math.min(from, reached)));
    const x = left(index);
    geo.bars.push(rectPath(x, top, bar, Math.max(0, bottom - top), isTotal ? 3 : 2, isTotal && truncated ? 0 : 2));
    geo.breaks.push(isTotal && truncated && bottom - top > 26 ? `M${x} ${floor - 9}L${x + bar} ${floor - 14}V${floor - 11}L${x} ${floor - 6}z` : EMPTY);
    geo.labelY.push(to < from ? bottom + 6 : top - 6);
    geo.labelOpacity.push(clamp((grow[index] ?? 1) * 1.6 - .1, 0, 1));
    geo.labelValue.push(isTotal ? reached : Math.abs(reached - from));
  }
  for (let index = 0; index < Math.max(0, cols - 1); index++) {
    const x1 = left(index) + bar, x2 = left(index + 1);
    const level = Math.round(y(levels[index] ?? 0)) - .5;
    geo.links.push((draw[index] ?? 0) > .001 ? `M${x1} ${level}H${x1 + (x2 - x1) * clamp(draw[index] ?? 0, 0, 1)}` : EMPTY);
  }
  return geo;
}

function barFormat(tone: Tone, unit: Unit, compact: boolean, currency: string, formatCompact?: (value: number) => string, masked = false) {
  return {
    key: `${unit}:${tone}:${compact}:${currency}:${masked}`,
    text: (amount: number, base: number) => {
      const sign = signOf(tone, amount);
      if (unit === "pct") return `${sign}${(Math.abs(amount) / Math.max(1e-6, Math.abs(base)) * 100).toFixed(1)}${compact ? "" : "%"}`;
      const shownAmount = masked ? obfuscateNumber(Math.abs(amount), 0) : Math.abs(amount);
      if (formatCompact) {
        const str = `${sign}${formatCompact(shownAmount)}`;
        return masked ? obfuscateMoney(str, false) : str;
      }
      const str = `${sign}${defaultCompactMoney(shownAmount, currency, compact)}`;
      return masked ? obfuscateMoney(str, false) : str;
    },
  };
}
type BarFormat = ReturnType<typeof barFormat>;

function amountFig(amount: number, tone: Tone, unit: Unit, start: number, currency: string): Fig {
  const sign = signOf(tone, amount);
  const abs = Math.abs(amount);
  const safeBase = Math.max(1, Math.abs(start));
  if (unit === "pct") {
    return { value: abs / safeBase * 100, decimals: 1, prefix: sign, suffix: "%", key: `pct${sign}` };
  }
  if (currency === "¥") {
    if (abs >= 100_000_000) {
      return { value: abs / 100_000_000, decimals: 2, prefix: `${sign}${currency}`, suffix: "亿", key: `cur${currency}${sign}yi` };
    }
    if (abs >= 10_000) {
      return { value: abs / 10_000, decimals: 1, prefix: `${sign}${currency}`, suffix: "万", key: `cur${currency}${sign}wan` };
    }
  }
  return { value: abs, prefix: `${sign}${currency}`, key: `cur${currency}${sign}` };
}

function amountText(amount: number, tone: Tone, unit: Unit, start: number, currency: string, formatValue?: (value: number) => string) {
  const sign = signOf(tone, amount);
  const safeBase = Math.max(1, Math.abs(start));
  if (unit === "pct") return `${sign}${(Math.abs(amount) / safeBase * 100).toFixed(1)}%`;
  if (formatValue) return `${sign}${formatValue(Math.abs(amount))}`;
  return currency === "¥" && Math.abs(amount) >= 10_000
    ? `${sign}${defaultCompactMoney(Math.abs(amount), currency, false)}`
    : `${sign}${formatCurrencyWhole(Math.abs(amount), currency)}`;
}

function Phase({ children, reduce, ref }: { children: ReactNode; reduce: boolean; ref?: Ref<HTMLSpanElement> }) {
  const present = useIsPresent();
  return <motion.span ref={ref} className={styles.phase} aria-hidden={present ? undefined : true}
    initial={reduce ? { opacity: 0 } : { opacity: 0, y: "0.4em" }} animate={{ opacity: 1, y: "0em" }}
    exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: "-0.35em", transition: { duration: duration.instant, ease: standardEase } }}
    transition={reduce ? { duration: 0 } : { duration: duration.standard, ease: enterEase }}>{children}</motion.span>;
}

function Rise({ text, className }: { text: string; className?: string }) {
  const reduce = !!useReducedMotion();
  return <span className={cx(styles.swap, className)}><AnimatePresence mode="popLayout" initial={false}><Phase key={text} reduce={reduce}>{text}</Phase></AnimatePresence></span>;
}

function Figure({ fig, className, maskedText, pii }: { fig: Fig; className?: string; maskedText?: string; pii?: boolean }) {
  const reduce = !!useReducedMotion();
  return <span className={cx(styles.swap, className)} data-pii={pii ? "money" : undefined}>
    <AnimatePresence mode="popLayout" initial={false}>
      {maskedText !== undefined
        ? <Phase key={`mask:${maskedText}`} reduce={reduce}><span className={styles.num}>{maskedText}</span></Phase>
        : <Phase key={fig.key} reduce={reduce}><span className={styles.num}><AnimatedCounter value={fig.value} decimals={fig.decimals} prefix={fig.prefix} suffix={fig.suffix} /></span></Phase>}
    </AnimatePresence>
  </span>;
}

function Tick({ value, unit, lo, hi, base, height, width, currency, formatCompact, masked }: { value: number; unit: Unit; lo: MotionValue<number>; hi: MotionValue<number>; base: MotionValue<number>; height: MotionValue<number>; width: number; currency: string; formatCompact?: (value: number) => string; masked?: boolean }) {
  const reduce = !!useReducedMotion();
  const y = useTransform([lo, hi, base, height], ([l, h, b, size]: number[]) => {
    const scaled = unit === "pct" ? value * Math.max(1, Math.abs(b)) / 100 : value;
    return Math.round(PAD_TOP + (h - scaled) / Math.max(1e-6, h - l) * (size - PAD_BOTTOM - PAD_TOP)) - .5;
  });
  const inside = useTransform([y, height], ([at, size]: number[]) => clamp(1 - Math.max(PAD_TOP - 14 - at, at - (size - PAD_BOTTOM) - 1, 0) / 10, 0, 1));
  const sign = value < 0 ? "−" : "";
  const shownAbs = masked && unit !== "pct" ? obfuscateNumber(Math.abs(value), 0) : Math.abs(value);
  const rawLabel = unit === "pct"
    ? `${sign}${Math.abs(value)}%`
    : formatCompact
      ? `${sign}${formatCompact(shownAbs)}`
      : `${sign}${defaultCompactMoney(shownAbs, currency, false)}`;
  const label = masked && unit !== "pct" ? obfuscateMoney(rawLabel, false) : rawLabel;
  return <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : duration.fast } }} transition={{ duration: reduce ? 0 : duration.standard, ease: enterEase, delay: reduce ? 0 : .06 }}>
    <motion.g style={{ y, opacity: inside }}>
      <line className={styles.grid} x1={GUTTER} x2={width} y1={0} y2={0} />
      <text className={styles.tick} data-pii={masked && unit !== "pct" ? "money" : undefined} x={GUTTER - 8} y={0} dy=".32em" textAnchor="end">{label}</text>
    </motion.g>
  </motion.g>;
}

function Bar({ index, geo, tone, dim }: { index: number; geo: MotionValue<Geo>; tone: Tone; dim: boolean }) {
  const d = useTransform(geo, g => g.bars[index] ?? EMPTY);
  return <motion.path className={styles.bar} data-tone={tone} data-dim={dim || undefined} d={d} />;
}

function Break({ index, geo, active }: { index: number; geo: MotionValue<Geo>; active: boolean }) {
  const d = useTransform(geo, g => g.breaks[index] ?? EMPTY);
  return <motion.path className={styles.break} data-active={active || undefined} d={d} />;
}

function Link({ index, geo }: { index: number; geo: MotionValue<Geo> }) {
  const d = useTransform(geo, g => g.links[index] ?? EMPTY);
  return <motion.path className={styles.link} d={d} />;
}

function LabelText({ index, geo, format, reduce }: { index: number; geo: MotionValue<Geo>; format: BarFormat; reduce: boolean }) {
  const present = useIsPresent();
  const text = useTransform(geo, g => format.text(g.labelValue[index] ?? 0, g.base));
  return <motion.span className={styles.labelText} aria-hidden={present ? undefined : true}
    initial={reduce ? { opacity: 0 } : { opacity: 0, y: "0.4em" }} animate={{ opacity: 1, y: "0em" }}
    exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: "-0.35em", transition: { duration: duration.fast, ease: standardEase } }}
    transition={reduce ? { duration: 0 } : { duration: duration.standard, ease: enterEase }}>{text}</motion.span>;
}

function Label({ index, geo, x, format, below, dim, pii }: { index: number; geo: MotionValue<Geo>; x: number; format: BarFormat; below: boolean; dim: boolean; pii?: boolean }) {
  const reduce = !!useReducedMotion();
  const y = useTransform(geo, g => g.labelY[index] ?? 0);
  const opacity = useTransform(geo, g => g.labelOpacity[index] ?? 0);
  return <motion.div className={styles.label} data-pii={pii ? "money" : undefined} style={{ x, y, opacity }}>
    <div className={styles.labelInner} data-below={below || undefined} data-dim={dim || undefined}>
      <AnimatePresence initial={false}><LabelText key={format.key} index={index} geo={geo} format={format} reduce={reduce} /></AnimatePresence>
    </div>
  </motion.div>;
}

function Row({ entry, column, unit, start, currency, masked, index, onClick, ref }: { entry: Entry; column: ResolvedColumn; unit: Unit; start: number; currency: string; masked?: boolean; index: number; onClick?: () => void; ref?: Ref<HTMLLIElement> }) {
  const reduce = !!useReducedMotion();
  const present = useIsPresent();
  const share = Math.abs(column.amount) ? Math.min(100, Math.abs(entry.amount) / Math.abs(column.amount) * 100) : 0;
  const rowFig = masked && unit !== "pct"
    ? amountFig(obfuscateNumber(entry.amount, 0), column.tone, unit, start, currency)
    : amountFig(entry.amount, column.tone, unit, start, currency);
  return <motion.li ref={ref} layout="position" className={styles.row} aria-hidden={present ? undefined : true}
    style={onClick ? { cursor: "pointer" } : undefined}
    onClick={onClick}
    initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, transition: { duration: reduce ? 0 : duration.instant } }}
    transition={reduce ? { duration: 0 } : { layout: spring.smooth, default: { duration: duration.standard, ease: enterEase, delay: index * stagger.item } }}>
    <span className={styles.rowName} data-rest={entry.key === "rest" || undefined}>{entry.name}</span>
    <Figure className={styles.rowAmount} fig={rowFig} pii={Boolean(masked && unit !== "pct")} />
    <Rise className={styles.rowDetail} text={entry.detail} />
    <span className={styles.share} aria-hidden="true">
      <motion.span className={styles.shareFill} data-tone={column.tone} initial={{ width: "0%" }} animate={{ width: `${share}%` }} transition={reduce ? { duration: 0 } : { ...spring.morph, delay: index * stagger.item }} />
    </span>
  </motion.li>;
}

export function MrrWaterfall({
  steps: stepsProp,
  data: dataProp,
  title: titleProp,
  subtitle: subtitleProp,
  description: descriptionProp,
  currency: currencyProp,
  formatValue,
  formatCompact,
  masked = false,
  labels,
  headerExtra,
  onColumnClick,
  onEntryClick,
  className,
}: MrrWaterfallProps = {}) {
  const reduce = !!useReducedMotion();
  const uid = useId();
  const titleId = `${uid}-title`, panelId = `${uid}-panel`;
  const [periodId, setPeriodId] = useState<PeriodId>(START);
  const [unit, setUnit] = useState<Unit>("usd");
  const [selected, setSelected] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [announcement, setAnnouncement] = useState("");
  const chartRef = useRef<HTMLDivElement>(null);
  const hitRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const inView = useInView(chartRef, { once: true, amount: .35 });

  const customSteps = dataProp?.steps ?? stepsProp;
  const isCustom = Boolean(customSteps && customSteps.length > 0);
  const currency = currencyProp ?? dataProp?.currency ?? "$";

  const period = PERIODS[periodId];

  const resolved = useMemo(() => {
    if (!isCustom || !customSteps) {
      const cols: ResolvedColumn[] = period.columns.map(col => ({
        id: col.id,
        name: col.name,
        axis: col.axis,
        short: col.short,
        tone: col.tone,
        amount: col.amount,
        count: col.count,
        meta: metaOf(col, period),
        entries: col.entries,
      }));
      const endLevel = period.levels[period.levels.length - 1] ?? period.end;
      return {
        columns: cols,
        levels: [...period.levels, endLevel],
        start: period.start,
        end: period.end,
        domain: domainOf(period, unit),
        title: titleProp ?? "MRR movement",
        subtitle: subtitleProp ?? `All plans · ${period.range}`,
        headlineLabel: `Ending MRR on ${period.to}`,
        headlineValue: period.end,
        deltaValue: period.stats.netNew,
        deltaPct: period.stats.growth,
        deltaLabel: `since ${period.from}`,
        stats: [
          { label: "Net revenue retention", value: period.stats.nrr, decimals: 1, suffix: "%" },
          { label: "Quick ratio", value: period.stats.quick, decimals: 2 },
          { label: "Logo churn", value: period.columns[5].count / period.columns[0].count * 100, decimals: 1, suffix: "%" },
        ] as WaterfallStat[],
        unitOptions: [{ value: "usd", label: "USD" }, { value: "pct", label: "% of start" }],
        selectHint: "Select a bar or use the arrow keys to see its accounts",
        keepHint: "Click the bar to keep this list",
      };
    }

    const clampedSteps = customSteps.slice(0, MAX_COLS);
    const cols: ResolvedColumn[] = clampedSteps.map(step => ({
      id: step.id,
      name: step.name,
      axis: step.axis,
      short: step.short ?? step.axis,
      tone: step.tone,
      amount: step.amount,
      count: step.count ?? (step.entries?.length ?? 0),
      meta: step.meta ?? "",
      entries: step.entries ?? [],
    }));
    const levels: number[] = [];
    cols.forEach((col, i) => {
      if (i === 0) {
        levels.push(col.amount);
      } else if (i === cols.length - 1 || col.tone === "total") {
        levels.push(col.amount);
      } else if (col.tone === "loss") {
        levels.push(levels[i - 1] - Math.abs(col.amount));
      } else {
        levels.push(levels[i - 1] + Math.abs(col.amount));
      }
    });
    const startVal = cols[0]?.amount || 1;
    const endVal = cols[cols.length - 1]?.amount ?? levels[levels.length - 1] ?? 0;
    const dom = customDomainOf(levels, startVal, unit);

    return {
      columns: cols,
      levels,
      start: startVal,
      end: endVal,
      domain: dom,
      title: titleProp ?? dataProp?.title ?? "Value bridge",
      subtitle: descriptionProp !== undefined ? descriptionProp : (subtitleProp !== undefined ? subtitleProp : (dataProp?.subtitle ?? "")),
      headlineLabel: dataProp?.headlineLabel ?? cols[cols.length - 1]?.name ?? "",
      headlineValue: dataProp?.headlineValue ?? endVal,
      deltaValue: dataProp?.deltaValue,
      deltaPct: dataProp?.deltaPct,
      deltaLabel: dataProp?.deltaLabel ?? "",
      stats: dataProp?.stats ?? [],
      unitOptions: [
        { value: "usd", label: dataProp?.unitLabel ?? currency },
        { value: "pct", label: dataProp?.pctLabel ?? "%" },
      ],
      selectHint: dataProp?.selectHint ?? "Click any bar to open underlying records",
      keepHint: dataProp?.keepHint ?? "Click the bar to inspect records",
    };
  }, [currency, customSteps, dataProp, descriptionProp, isCustom, period, subtitleProp, titleProp, unit]);

  const cols = resolved.columns.length;
  const tones = useMemo(() => resolved.columns.map(c => c.tone), [resolved.columns]);
  const safeSelected = clamp(selected, 0, Math.max(0, cols - 1));
  const safePreview = preview !== null ? clamp(preview, 0, Math.max(0, cols - 1)) : null;
  const height = heightFor(width);

  const [mv] = useState(() => ({
    levels: Array.from({ length: MAX_COLS }, (_, i) => motionValue(resolved.levels[i] ?? 0)),
    grow: Array.from({ length: MAX_COLS }, () => motionValue(0)),
    draw: Array.from({ length: MAX_COLS }, () => motionValue(0)),
    lo: motionValue(resolved.domain.lo),
    hi: motionValue(resolved.domain.hi),
    base: motionValue(resolved.start),
    width: motionValue(DEFAULT_WIDTH),
    height: motionValue(heightFor(DEFAULT_WIDTH)),
  }));

  const metaRef = useRef({ cols, tones });
  metaRef.current = { cols, tones };

  const geo = useTransform(
    [...mv.levels, ...mv.grow, ...mv.draw, mv.lo, mv.hi, mv.width, mv.height, mv.base],
    (values: number[]) => geometry(values, metaRef.current.cols, metaRef.current.tones),
  );

  useLayoutEffect(() => {
    const node = chartRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { mv.width.set(width); mv.height.set(height); }, [mv, width, height]);

  useEffect(() => {
    if (!inView) return;
    if (reduce) { mv.grow.forEach(value => value.jump(1)); mv.draw.forEach(value => value.jump(1)); return; }
    const runs = [
      ...mv.grow.slice(0, cols).map((value, index) => animate(value, 1, { ...spring.smooth, delay: index * .06 })),
      ...mv.draw.slice(0, Math.max(0, cols - 1)).map((value, index) => animate(value, 1, { ...spring.smooth, delay: index * .06 + .2 })),
    ];
    return () => runs.forEach(run => run.stop());
  }, [inView, reduce, mv, cols]);

  useEffect(() => {
    const to = (value: MotionValue<number>, target: number) => {
      if (reduce) value.jump(target);
      else if (value.get() !== target || value.isAnimating()) animate(value, target, spring.morph);
    };
    for (let i = 0; i < MAX_COLS; i++) {
      to(mv.levels[i], resolved.levels[i] ?? 0);
    }
    to(mv.lo, resolved.domain.lo);
    to(mv.hi, resolved.domain.hi);
    to(mv.base, resolved.start);
  }, [resolved.levels, resolved.domain.lo, resolved.domain.hi, resolved.start, reduce, mv]);

  const { band, bar, left } = bandsFor(width, cols);
  const compact = band < 64;
  const tight = band < 48;
  const floor = height - PAD_BOTTOM;
  const active = hover ?? (keyboard ? safeSelected : null);
  const shown = resolved.columns[safePreview ?? safeSelected] ?? resolved.columns[0];
  const summary = `${resolved.title}. ${resolved.columns.map(column => `${column.name} ${amountText(column.amount, column.tone, "usd", resolved.start, currency, formatValue)}`).join(", ")}.`;

  useEffect(() => {
    if (hover === preview) return;
    const timer = window.setTimeout(() => setPreview(hover), HOVER_INTENT_MS);
    return () => window.clearTimeout(timer);
  }, [hover, preview]);

  const choose = (index: number, triggerClick = false) => {
    setSelected(index);
    setPreview(null);
    const column = resolved.columns[index];
    if (!column) return;
    setAnnouncement(`${column.name}, ${amountText(column.amount, column.tone, unit, resolved.start, currency, formatValue)}`);
    if (triggerClick) onColumnClick?.(column.id);
  };
  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(safeSelected, true);
      return;
    }
    const moves: Record<string, number> = { ArrowRight: safeSelected + 1, ArrowDown: safeSelected + 1, ArrowLeft: safeSelected - 1, ArrowUp: safeSelected - 1, Home: 0, End: cols - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + cols) % cols;
    choose(next, false);
    hitRefs.current[next]?.focus();
  };
  const onFocus = (event: FocusEvent<HTMLDivElement>) => setKeyboard(event.target.matches(":focus-visible"));
  const changePeriod = (value: string) => {
    const next = PERIODS[value as PeriodId];
    setPeriodId(next.id);
    setAnnouncement(`${next.long}: ${formatCurrencyWhole(next.start, currency)} to ${formatCurrencyWhole(next.end, currency)}`);
  };
  const changeUnit = (value: string) => {
    setUnit(value as Unit);
    setAnnouncement(value === "pct" ? "Showing values as a percent" : `Showing values in ${currency}`);
  };

  const headlineFig = amountFig(masked ? obfuscateNumber(resolved.headlineValue, 0) : resolved.headlineValue, resolved.headlineValue < 0 ? "loss" : "total", "usd", resolved.start, currency);
  const deltaFig = resolved.deltaValue !== undefined
    ? amountFig(masked ? obfuscateNumber(resolved.deltaValue, 0) : resolved.deltaValue, resolved.deltaValue < 0 ? "loss" : "gain", "usd", resolved.start, currency)
    : null;

  return <section className={cx(styles.root, className)} data-bi-panel="true" aria-labelledby={titleId}>
    <header className={styles.header}>
      <div className={styles.heading}>
        <h2 id={titleId}>{resolved.title}</h2>
        {resolved.subtitle ? <p><Rise text={resolved.subtitle} /></p> : null}
      </div>
      <div className={styles.controls}>
        {!isCustom && <SegmentedControl label={labels?.periodLabel ?? "Period"} options={PERIOD_OPTIONS} value={periodId} onValueChange={changePeriod} />}
        <SegmentedControl label={labels?.unitGroupLabel ?? "Show values as"} options={resolved.unitOptions} value={unit} onValueChange={changeUnit} />
        {headerExtra}
      </div>
    </header>

    <div className={styles.summary}>
      <div className={styles.headline}>
        <p className={styles.kpiLabel}><Rise text={resolved.headlineLabel} /></p>
        <p className={styles.kpiValue}>
          <span className={styles.num} data-pii={masked ? "money" : undefined}>
            {formatValue
              ? (masked ? obfuscateMoney(formatValue(obfuscateNumber(resolved.headlineValue, 0)), false) : formatValue(resolved.headlineValue))
              : <AnimatedCounter value={headlineFig.value} decimals={headlineFig.decimals} prefix={headlineFig.prefix} suffix={headlineFig.suffix} animateOnView />}
          </span>
        </p>
        {deltaFig && resolved.deltaValue !== undefined && (
          <p className={styles.delta}>
            {resolved.deltaValue < 0
              ? <ArrowDownRight size={16} strokeWidth={1.75} aria-hidden="true" className={styles.deltaIcon} />
              : <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden="true" className={styles.deltaIcon} />}
            <Figure
              className={styles.deltaValue}
              fig={deltaFig}
              pii={masked}
            />
            {resolved.deltaPct !== undefined && (
              <Figure className={styles.deltaValue} fig={{ value: Math.abs(resolved.deltaPct), decimals: 1, prefix: resolved.deltaPct < 0 ? "−" : "+", suffix: "%", key: `growth${resolved.deltaPct < 0 ? "n" : "p"}` }} />
            )}
            {resolved.deltaLabel ? <Rise text={resolved.deltaLabel} /> : null}
          </p>
        )}
      </div>
      {resolved.stats.length > 0 && (
        <dl className={styles.stats}>
          {resolved.stats.map(stat => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd><Figure fig={{ value: stat.value, decimals: stat.decimals, prefix: stat.prefix, suffix: stat.suffix, key: stat.label }} /></dd>
            </div>
          ))}
        </dl>
      )}
    </div>

    <div className={styles.body}>
      <div ref={chartRef} className={styles.chart} style={{ height }}>
        <svg className={styles.svg} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary}>
          {active !== null && <rect className={styles.band} x={GUTTER + band * active + 3} y={2} width={Math.max(0, band - 6)} height={height - 4} rx={12} />}
          <g>
            <AnimatePresence initial={false}>
              {resolved.domain.ticks.map(value => <Tick key={`${unit}:${value}`} value={value} unit={unit} lo={mv.lo} hi={mv.hi} base={mv.base} height={mv.height} width={width} currency={currency} formatCompact={formatCompact} masked={masked} />)}
            </AnimatePresence>
          </g>
          <line className={styles.baseline} x1={GUTTER} x2={width} y1={floor - .5} y2={floor - .5} />
          {resolved.columns.slice(0, -1).map((column, index) => <Link key={column.id} index={index} geo={geo} />)}
          {resolved.columns.map((column, index) => <Bar key={column.id} index={index} geo={geo} tone={column.tone} dim={active !== null && active !== index} />)}
          <Break index={0} geo={geo} active={active === 0} />
          {cols > 1 && <Break index={cols - 1} geo={geo} active={active === cols - 1} />}
          <motion.rect className={styles.marker} x={0} y={floor + 2} width={bar} height={2} rx={1} initial={false} animate={{ x: left(safeSelected) }} transition={reduce ? { duration: 0 } : spring.snappy} />
          {resolved.columns.map((column, index) => <text key={column.id} className={styles.axis} data-tight={tight || undefined} data-current={index === (hover ?? safeSelected) || undefined} x={left(index) + bar / 2} y={height - 10} textAnchor="middle">{compact ? column.short : column.axis}</text>)}
        </svg>

        <div className={styles.labels} data-tight={tight || undefined} aria-hidden="true">
          {resolved.columns.map((column, index) => <Label key={column.id} index={index} geo={geo} x={left(index) + bar / 2} format={barFormat(column.tone, unit, compact, currency, formatCompact, masked)} below={column.tone === "loss" || (column.tone === "total" && column.amount < 0)} dim={active !== null && active !== index} pii={masked && unit !== "pct"} />)}
        </div>

        <div className={styles.hits} role="radiogroup" aria-label={resolved.title} aria-controls={panelId} onPointerLeave={() => setHover(null)} onFocus={onFocus} onBlur={() => setKeyboard(false)}>
          {resolved.columns.map((column, index) => <button key={column.id} ref={node => { hitRefs.current[index] = node; }} type="button" role="radio" aria-checked={safeSelected === index} tabIndex={safeSelected === index ? 0 : -1}
            aria-label={`${column.name}, ${amountText(column.amount, column.tone, unit, resolved.start, currency, formatValue)}`}
            className={styles.hit} style={{ left: GUTTER + band * index, width: band, height, cursor: onColumnClick ? "pointer" : undefined }}
            onPointerEnter={event => { if (event.pointerType === "mouse") setHover(index); }} onClick={() => choose(index, true)} onKeyDown={onKey} />)}
        </div>
      </div>

      {shown && (
        <section id={panelId} className={styles.panel} aria-label={shown.name}>
          <div className={styles.panelHead}>
            <h3><span className={styles.swatch} data-tone={shown.tone} aria-hidden="true" /><Rise text={shown.name} /></h3>
            <Figure
              className={styles.panelTotal}
              fig={amountFig(masked && unit !== "pct" ? obfuscateNumber(shown.amount, 0) : shown.amount, shown.tone, unit, resolved.start, currency)}
              pii={Boolean(masked && unit !== "pct")}
            />
          </div>
          {(shown.count > 0 || shown.meta) && (
            <p className={styles.panelMeta}>
              {shown.count > 0 && <><span className={styles.num}><AnimatedCounter value={shown.count} /></span>{" "}</>}
              <Rise text={shown.meta} />
            </p>
          )}
          <ul className={styles.rows}>
            <AnimatePresence mode="popLayout" initial={false}>
              {shown.entries.map((entry, index) => (
                <Row
                  key={`${shown.id}:${entry.key}`}
                  entry={entry}
                  column={shown}
                  unit={unit}
                  start={resolved.start}
                  currency={currency}
                  masked={masked}
                  index={index}
                  onClick={onEntryClick ? () => onEntryClick(shown.id, entry.key) : onColumnClick ? () => onColumnClick(shown.id) : undefined}
                />
              ))}
            </AnimatePresence>
          </ul>
          {(safePreview === null || safePreview === safeSelected ? resolved.selectHint : resolved.keepHint) ? (
            <p className={styles.hint}><Rise text={safePreview === null || safePreview === safeSelected ? resolved.selectHint : resolved.keepHint} /></p>
          ) : null}
        </section>
      )}
    </div>

    <div className={styles.srOnly}><table>
      <caption>{resolved.title}</caption>
      <thead><tr><th scope="col">{labels?.srStep ?? "Step"}</th><th scope="col">{labels?.srAmount ?? "Amount"}</th><th scope="col">{labels?.srCount ?? "Count"}</th></tr></thead>
      <tbody>{resolved.columns.map(column => <tr key={column.id}><th scope="row">{column.name}</th><td>{amountText(column.amount, column.tone, "usd", resolved.start, currency, formatValue)}</td><td>{whole.format(column.count)}</td></tr>)}</tbody>
    </table></div>
    <p className={styles.srOnly} aria-live="polite">{announcement}</p>
  </section>;
}

export default MrrWaterfall;
