"use client";

import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react";
import { motionTokens } from "../motion-tokens";
import styles from "./funnel-chart.module.css";

export type FunnelLocale = "zh" | "zh-CN" | "en";

export interface FunnelSegment {
  key: string;
  label: string;
  piiKind?: string;
}

export interface FunnelStage {
  key: string;
  label: string;
  /** Authoritative stage aggregate when segments are omitted or non-additive (e.g. avg / sparse). */
  value?: number;
  values?: Record<string, number | undefined>;
  statusBadge?: ReactNode;
  disabled?: boolean;
  piiKind?: string;
}

export interface FunnelChartLabels {
  start?: string;
  ofStart?: string;
  total?: string;
  keptFrom?: (prevLabel: string, rateText: string) => string;
  entryStep?: string;
  tooltipGroup?: string;
  tooltipValue?: string;
  tooltipStepRate?: string;
  tooltipOverallRate?: string;
  bySegment?: string;
  all?: string;
  empty?: string;
  ariaRoleDescription?: string;
  ariaInstructions?: string;
  srStep?: string;
  srShownTotal?: string;
  srKeptFromPrev?: string;
  srOfFirstStep?: string;
  srOfPreviousStep?: string;
  srOfFirst?: string;
  srReachLastStep?: string;
}

export interface FunnelChartProps {
  stages: FunnelStage[];
  segments?: FunnelSegment[];
  label: string;
  unit?: string;
  /** "total" draws one band, "split" stacks every segment with a gap, and a segment key isolates that segment and rescales to it. */
  view?: string;
  flow?: boolean;
  orientation?: "auto" | "horizontal" | "vertical";
  height?: number;
  formatValue?: (value: number) => string;
  activeIndex?: number | null;
  onActiveChange?: (index: number | null) => void;
  onStageClick?: (stageIndex: number, stageKey: string, segmentKey?: string | null) => void;
  emptyLabel?: string;
  locale?: FunnelLocale;
  labels?: FunnelChartLabels;
  valuePiiKind?: string;
  testId?: string;
  ref?: Ref<HTMLElement>;
  className?: string;
}

type Dot = {
  s: number;
  u: number;
  drop: number;
  speed: number;
  fall: number;
  fallSpeed: number;
  age: number;
};
type Geometry = { length: number; cross: number; vertical: boolean };

const { spring } = motionTokens;
const physical = (
  { visualDuration, bounce }: { visualDuration: number; bounce: number },
  restDelta = 0.0005,
) => {
  const root = (2 * Math.PI) / (visualDuration * 1.2);
  return {
    type: "spring" as const,
    stiffness: root * root,
    damping: 2 * (1 - bounce) * root,
    restDelta,
    restSpeed: restDelta * 2,
  };
};
const settle = physical({ visualDuration: 0.55, bounce: 0.08 });
const follow = { stiffness: 480, damping: 42, restDelta: 0.01 };
const PAD = 8;
const GAP = 2;
const STEP = 3;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const compactEn = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const compactZh = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const fullEn = new Intl.NumberFormat("en-US");
const fullZh = new Intl.NumberFormat("zh-CN");

const percent = (value: number) =>
  `${Math.abs(value) >= 10 || value === 0 ? Math.round(value) : value.toFixed(1)}%`;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const subscribeReducedMotion = (onChange: () => void) => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  if (typeof mql?.addEventListener === "function") {
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }
  return () => {};
};
function getReducedMotionSnapshot() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia(REDUCED_MOTION_QUERY)?.matches);
}
function useReducedMotionSafe() {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );
}

function thicknessAt(values: number[], s: number, length: number) {
  const n = values.length;
  if (!n) return 0;
  const col = length / n;
  const at = s / col - 0.5;
  if (at <= 0) return values[0] ?? 0;
  if (at >= n - 1) return values[n - 1] ?? 0;
  const k = Math.floor(at);
  const t = at - k;
  const flat = 0.26;
  const eased =
    t <= flat ? 0 : t >= 1 - flat ? 1 : smooth((t - flat) / (1 - flat * 2));
  const leftVal = values[k] ?? 0;
  const rightVal = values[k + 1] ?? 0;
  return leftVal + (rightVal - leftVal) * eased;
}

function Rolling({
  value,
  format,
  reduced,
}: {
  value: number;
  format: (value: number) => string;
  reduced: boolean;
}) {
  const shown = useMotionValue(value);
  const formatRef = useRef(format);
  formatRef.current = format;
  const text = useTransform(shown, (current) => formatRef.current(current));

  useEffect(() => {
    text.set(formatRef.current(shown.get()));
  }, [format, shown, text]);

  useEffect(() => {
    if (reduced) {
      shown.jump(value);
      text.set(formatRef.current(value));
      return;
    }
    const controls = animate(shown, value, spring.smooth);
    return () => controls.stop();
  }, [reduced, shown, text, value]);

  return <motion.span>{text}</motion.span>;
}

export function FunnelChart({
  stages,
  segments,
  label,
  unit = "",
  view = "total",
  flow = true,
  orientation = "auto",
  height = 200,
  formatValue,
  activeIndex,
  onActiveChange,
  onStageClick,
  emptyLabel,
  locale = "en",
  labels,
  valuePiiKind,
  testId = "funnel-chart",
  ref,
  className,
}: FunnelChartProps) {
  const reduced = useReducedMotionSafe();
  const clipId = `${useId().replace(/:/g, "")}-focus`;
  const figure = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const layerPaths = useRef(new Map<string, SVGPathElement>());
  const glowPaths = useRef(new Map<string, SVGPathElement>());
  useImperativeHandle(ref, () => figure.current as HTMLElement);
  const inView = useInView(figure, { once: true, amount: 0.3 });
  const visibleNow = useInView(figure, { amount: 0 });

  const zh = locale === "zh" || locale === "zh-CN";
  const resolvedLabels = useMemo(
    () => ({
      start: labels?.start ?? (zh ? "起点" : "Start"),
      ofStart: labels?.ofStart ?? (zh ? "占起点" : "of start"),
      total: labels?.total ?? (zh ? "合计" : "Total"),
      tooltipGroup: labels?.tooltipGroup ?? (zh ? "分组" : "Group"),
      tooltipValue: labels?.tooltipValue ?? (zh ? "数值" : "Value"),
      tooltipStepRate: labels?.tooltipStepRate ?? (zh ? "较上步" : "Step"),
      tooltipOverallRate: labels?.tooltipOverallRate ?? (zh ? "总转化" : "Overall"),
      bySegment: labels?.bySegment ?? (zh ? "按分组" : "by segment"),
      all: labels?.all ?? (zh ? "全部" : "all"),
      empty: emptyLabel ?? labels?.empty ?? (zh ? "暂无数据" : "No data"),
      ariaRoleDescription: labels?.ariaRoleDescription ?? (zh ? "漏斗图" : "funnel chart"),
      ariaInstructions:
        labels?.ariaInstructions ??
        (zh
          ? "使用方向键切换阶段，按回车键查看明细"
          : "Use arrow keys to move between steps, Enter to inspect."),
      srStep: labels?.srStep ?? (zh ? "阶段" : "Step"),
      srShownTotal: labels?.srShownTotal ?? (zh ? "当前总计" : "Shown total"),
      srKeptFromPrev: labels?.srKeptFromPrev ?? (zh ? "较上步留存" : "Kept from previous"),
      srOfFirstStep: labels?.srOfFirstStep ?? (zh ? "占首步比例" : "Of first step"),
      srOfPreviousStep: labels?.srOfPreviousStep ?? (zh ? "占上一步" : "of the previous step"),
      srOfFirst: labels?.srOfFirst ?? (zh ? "占首步" : "of the first"),
      srReachLastStep: labels?.srReachLastStep ?? (zh ? "到达最后阶段" : "reach the last step"),
    }),
    [emptyLabel, labels, zh],
  );

  const parts = useMemo<FunnelSegment[]>(
    () => (segments?.length ? segments : [{ key: "value", label }]),
    [segments, label],
  );
  const n = stages.length;
  const last = n - 1;
  const countOf = useCallback(
    (stage: FunnelStage, key: string) => {
      const raw = (segments?.length ? stage.values?.[key] : stage.value) ?? 0;
      return Number.isFinite(raw) ? Math.max(0, raw) : 0;
    },
    [segments],
  );
  const isolated =
    view !== "total" && view !== "split" && parts.some((part) => part.key === view)
      ? view
      : null;
  const split = view === "split" && parts.length > 1;
  const shownParts = isolated ? parts.filter((part) => part.key === isolated) : parts;
  const totals = stages.map((stage) => {
    if (!isolated && stage.value !== undefined && Number.isFinite(stage.value)) {
      return Math.max(0, stage.value);
    }
    return shownParts.reduce((sum, part) => sum + countOf(stage, part.key), 0);
  });
  const maxTotal = totals.reduce((acc, v) => (v > acc ? v : acc), 0);
  const empty = n === 0 || maxTotal <= 0;

  // Target thickness per segment per stage, normalized to the authoritative stage total so non-additive metrics (e.g. avg) and sparse breakdowns preserve exact band proportions.
  const signature = `${view}|${totals.join(",")}|${parts.map((part) => part.key).join(",")}|${stages
    .map((stage) => parts.map((part) => countOf(stage, part.key)).join(","))
    .join(";")}`;
  const targets = useMemo(() => {
    const peak = Math.max(1e-9, ...totals);
    const partsSums = stages.map((stage) =>
      shownParts.reduce((sum, part) => sum + countOf(stage, part.key), 0),
    );
    return new Map(
      parts.map((part) => [
        part.key,
        stages.map((stage, k) => {
          if (!shownParts.includes(part)) return 0;
          const stageTotal = totals[k] ?? 0;
          if (stageTotal <= 0) return 0;
          const pSum = partsSums[k] ?? 0;
          if (pSum > 0) {
            return (stageTotal / peak) * (countOf(stage, part.key) / pSum);
          }
          return !split && part === shownParts[0] ? stageTotal / peak : 0;
        }),
      ]),
    );
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps

  const [box, setBox] = useState({ width: 0 });
  const vertical =
    orientation === "vertical" ||
    (orientation === "auto" && box.width > 0 && box.width < 420);
  const rowSize = 84;
  const geometry = useRef<Geometry>({ length: 0, cross: 0, vertical: false });
  const shapes = useRef(new Map<string, number[]>());
  const splitAmount = useRef(split ? 1 : 0);
  const grow = useMotionValue(0);

  // One writer for every band: morphs, the first reveal, and resizes all repaint through here.
  const paint = useCallback(() => {
    const { length, cross, vertical: down } = geometry.current;
    if (!length || !n) return;
    const available = cross - PAD * 2;
    const mid = cross / 2;
    const g = grow.get();
    const layers = parts.map(
      (part) => shapes.current.get(part.key) ?? new Array<number>(n).fill(0),
    );
    const weight = layers.map((layer) =>
      Math.min(1, layer.reduce((sum, value) => sum + value, 0) * 40),
    );
    const count = Math.ceil(length / STEP) + 1;
    const edges: { top: number[]; bottom: number[] }[] = parts.map(() => ({
      top: new Array(count),
      bottom: new Array(count),
    }));
    for (let j = 0; j < count; j++) {
      const s = Math.min(length, j * STEP);
      const widths = layers.map((layer) => thicknessAt(layer, s, length) * available * g);
      const gaps = widths
        .slice(1)
        .map((_, i) => GAP * splitAmount.current * Math.min(weight[i] ?? 0, weight[i + 1] ?? 0));
      const whole =
        widths.reduce((sum, value) => sum + value, 0) +
        gaps.reduce((sum, value) => sum + value, 0);
      let at = mid - whole / 2;
      widths.forEach((width, i) => {
        edges[i]!.top[j] = at;
        at += width;
        edges[i]!.bottom[j] = at;
        at += gaps[i] ?? 0;
      });
    }
    const point = (s: number, c: number) =>
      down ? `${c.toFixed(1)},${s.toFixed(1)}` : `${s.toFixed(1)},${c.toFixed(1)}`;
    parts.forEach((part, i) => {
      let d = "";
      for (let j = 0; j < count; j++) {
        d += `${j ? "L" : "M"}${point(Math.min(length, j * STEP), edges[i]!.top[j]!)}`;
      }
      for (let j = count - 1; j >= 0; j--) {
        d += `L${point(Math.min(length, j * STEP), edges[i]!.bottom[j]!)}`;
      }
      d += "Z";
      layerPaths.current.get(part.key)?.setAttribute("d", d);
      glowPaths.current.get(part.key)?.setAttribute("d", d);
    });
  }, [grow, n, parts]);

  useLayoutEffect(() => {
    const node = area.current;
    if (!node) return;
    const read = () => {
      const nextWidth = Number(node.clientWidth) || 0;
      setBox((prev) => (prev.width === nextWidth ? prev : { width: nextWidth }));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const plotLength = vertical ? n * rowSize : box.width;
  const plotCross = vertical ? Math.min(220, Math.max(120, box.width * 0.44)) : height;
  useLayoutEffect(() => {
    geometry.current = { length: plotLength, cross: plotCross, vertical };
    paint();
  }, [paint, plotCross, plotLength, vertical]);

  useEffect(() => {
    for (const key of shapes.current.keys()) {
      if (!targets.has(key)) shapes.current.delete(key);
    }
    const moves: { key: string; from: number[]; to: number[] }[] = [];
    for (const [key, to] of targets) {
      const from = shapes.current.get(key);
      if (!from || from.length !== to.length || reduced) {
        shapes.current.set(key, to);
        continue;
      }
      moves.push({ key, from, to });
    }
    const fromSplit = splitAmount.current;
    const toSplit = split ? 1 : 0;
    if (reduced) splitAmount.current = toSplit;
    if (!moves.length && (reduced || fromSplit === toSplit)) {
      paint();
      return;
    }
    const controls = animate(0, 1, {
      ...settle,
      onUpdate: (t) => {
        for (const move of moves) {
          shapes.current.set(
            move.key,
            move.from.map((value, k) => value + ((move.to[k] ?? 0) - value) * t),
          );
        }
        splitAmount.current = fromSplit + (toSplit - fromSplit) * clamp(t, 0, 1);
        paint();
      },
    });
    return () => controls.stop();
  }, [paint, reduced, split, targets]);

  useEffect(() => {
    if (empty) return;
    if (reduced) {
      grow.jump(1);
      paint();
      return;
    }
    if (!inView || grow.get() >= 1) return;
    const controls = animate(grow, 1, {
      ...physical({ visualDuration: 0.8, bounce: 0 }),
      onUpdate: paint,
    });
    return () => controls.stop();
  }, [empty, grow, inView, paint, reduced]);

  const [ownActive, setOwnActive] = useState<number | null>(null);
  const active = activeIndex !== undefined ? activeIndex : ownActive;
  const current = active !== null && active >= 0 && active < n ? active : null;
  const setActive = (index: number | null) => {
    if (activeIndex === undefined) setOwnActive(index);
    if (index !== current) onActiveChange?.(index);
  };
  const slide = useMotionValue(0);
  const slideSpring = useSpring(slide, follow);
  const column = n ? plotLength / n : 0;
  const lastActive = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (current === null) {
      lastActive.current = null;
      return;
    }
    slide.set(current * column);
    if (lastActive.current === null || reduced) slideSpring.jump(current * column);
    lastActive.current = current;
  });

  const header = useRef<HTMLDivElement>(null);
  const plotTop = () => (vertical ? 0 : (header.current?.offsetHeight ?? 0));
  const tipX = useMotionValue(0);
  const tipY = useMotionValue(0);
  const tipSpringX = useSpring(tipX, follow);
  const tipSpringY = useSpring(tipY, follow);
  const wasShown = useRef(false);
  useLayoutEffect(() => {
    const bubble = tip.current;
    const host = area.current;
    if (current === null || !bubble || !host || !column) {
      wasShown.current = false;
      return;
    }
    const hostWidth = Number(host.clientWidth) || 0;
    const hostHeight = Number(host.clientHeight) || 0;
    const tw = Number(bubble.offsetWidth) || 0;
    const th = Number(bubble.offsetHeight) || 0;
    const center = (current + 0.5) * column;
    const thick =
      thicknessAt(
        totals.map((total) => total / Math.max(1e-9, ...totals)),
        center,
        plotLength,
      ) *
      (plotCross - PAD * 2);
    let left: number;
    let top: number;
    if (vertical) {
      // Beside the band and just past the step's own row, so its heading stays readable.
      left = plotCross / 2 + thick / 2 + 12;
      if (left + tw > hostWidth) left = hostWidth - tw;
      top = current < last ? (current + 1) * column - 6 : current * column - th + 6;
    } else {
      left = center + column / 2 - 6;
      if (left + tw > hostWidth) left = center - column / 2 - tw + 6;
      top = plotTop() + plotCross / 2 - th / 2;
    }
    tipX.set(clamp(left, 0, Math.max(0, hostWidth - tw)));
    tipY.set(clamp(top, 0, Math.max(0, hostHeight - th)));
    if (!wasShown.current || reduced) {
      tipSpringX.jump(tipX.get());
      tipSpringY.jump(tipY.get());
    }
    wasShown.current = true;
  });

  const flowing = flow && !reduced && !empty && visibleNow && inView;
  const live = useRef({ totals, parts, shapes });
  useLayoutEffect(() => {
    live.current = { totals, parts, shapes };
  });
  useEffect(() => {
    const node = canvas.current;
    if (
      !flowing ||
      !node ||
      typeof node.getContext !== "function" ||
      typeof window === "undefined" ||
      typeof requestAnimationFrame === "undefined"
    ) {
      const context =
        node && typeof node.getContext === "function" ? node.getContext("2d") : null;
      if (context && node) {
        context.setTransform?.(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, node.width, node.height);
      }
      return;
    }
    const context = node.getContext("2d");
    if (!context) return;
    const dots: Dot[] = [];
    let frame = 0;
    let previous = typeof performance !== "undefined" ? performance.now() : Date.now();
    let spawn = 0;
    let ink = "";
    let tick = 0;
    const run = (now: number) => {
      frame = requestAnimationFrame(run);
      const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
      previous = now;
      const { length, cross, vertical: down } = geometry.current;
      if (!length || (typeof document !== "undefined" && document.hidden)) return;
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round((down ? cross : length) * ratio);
      const h = Math.round((down ? length : cross) * ratio);
      if (node.width !== w || node.height !== h) {
        node.width = w;
        node.height = h;
      }
      if (tick++ % 30 === 0) ink = getComputedStyle(node).color;
      const available = cross - PAD * 2;
      const mid = cross / 2;
      const { totals: counts, parts: layers, shapes: store } = live.current;
      if (!counts.length) return;
      const whole = (s: number) =>
        layers.reduce(
          (sum, part) => sum + thicknessAt(store.current.get(part.key) ?? [], s, length),
          0,
        ) *
        available *
        grow.get();
      // Arrivals scale with the first stage; each dot decides up front at which step it leaves.
      spawn += dt * 26 * clamp(whole(0) / Math.max(1, available), 0.15, 1);
      while (spawn >= 1) {
        spawn -= 1;
        let drop = 0;
        while (
          drop < counts.length - 1 &&
          Math.random() < (counts[drop + 1] ?? 0) / Math.max(1e-9, counts[drop] ?? 0)
        ) {
          drop++;
        }
        dots.push({
          s: -4,
          u: 0.1 + Math.random() * 0.8,
          drop,
          speed: length / (5.2 + Math.random() * 1.6),
          fall: 0,
          fallSpeed: 0,
          age: 0,
        });
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, w, h);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.fillStyle = ink;
      const col = length / counts.length;
      for (let i = dots.length - 1; i >= 0; i--) {
        const dot = dots[i]!;
        dot.age += dt;
        const leaveAt = dot.drop < counts.length - 1 ? (dot.drop + 1) * col : Infinity;
        if (dot.s >= leaveAt) {
          dot.fallSpeed += 260 * dt;
          dot.fall += dot.fallSpeed * dt;
          dot.speed *= 1 - 1.8 * dt;
        }
        dot.s += dot.speed * dt;
        const thick = whole(clamp(dot.s, 0, length));
        const c = mid + (dot.u - 0.5) * thick + dot.fall;
        const fade =
          dot.fall > 0
            ? 1 - clamp(dot.fall / 46, 0, 1)
            : dot.s > length - 16
              ? clamp((length - dot.s) / 16, 0, 1)
              : clamp(dot.age * 4, 0, 1);
        if (fade <= 0 || dot.s > length + 4) {
          dots.splice(i, 1);
          continue;
        }
        context.globalAlpha = fade * (dot.fall > 0 ? 0.45 : 0.7);
        const x = down ? c : dot.s;
        const y = down ? dot.s : c;
        context.beginPath();
        context.arc(x, y, 1.6, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [flowing, grow]);

  const activateStage = useCallback(
    (index: number | null) => {
      if (index === null || index < 0 || index >= n || !onStageClick) return;
      const target = stages[index];
      if (!target || target.disabled) return;
      onStageClick(index, target.key, isolated);
    },
    [isolated, n, onStageClick, stages],
  );

  const stageAt = (clientX: number, clientY: number) => {
    const rect = area.current?.getBoundingClientRect();
    if (!rect || empty || !column || !Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return null;
    }
    const along = vertical ? clientY - rect.top : clientX - rect.left;
    return clamp(Math.floor(along / column), 0, last);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || event.buttons) {
      setActive(stageAt(event.clientX, event.clientY));
    }
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    setActive(stageAt(event.clientX, event.clientY));
  };
  const onAreaClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!onStageClick || empty) return;
    const idx = stageAt(event.clientX, event.clientY) ?? current;
    if (idx !== null) {
      setActive(idx);
      activateStage(idx);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (empty) return;
    if (event.key === "Escape" && current !== null) {
      event.preventDefault();
      setActive(null);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      if (onStageClick) {
        event.preventDefault();
        const targetIndex = current ?? (n > 0 ? 0 : null);
        if (targetIndex !== null) {
          if (current === null) setActive(targetIndex);
          activateStage(targetIndex);
        }
      }
      return;
    }
    const from = current ?? -1;
    const moves: Record<string, number> = {
      ArrowRight: from + 1,
      ArrowDown: from + 1,
      ArrowLeft: from < 0 ? 0 : from - 1,
      ArrowUp: from < 0 ? 0 : from - 1,
      Home: 0,
      End: last,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    setActive(clamp(moves[event.key]!, 0, last));
  };

  const compactFmt = zh ? compactZh : compactEn;
  const fullFmt = zh ? fullZh : fullEn;
  const format = useCallback(
    (value: number) =>
      formatValue ? formatValue(value) : compactFmt.format(Math.round(value)),
    [formatValue, compactFmt],
  );
  const withUnit = useCallback(
    (value: number) =>
      `${formatValue ? formatValue(value) : fullFmt.format(Math.round(value))}${unit ? ` ${unit}` : ""}`,
    [formatValue, fullFmt, unit],
  );
  const rateFrom = (k: number): number | null => {
    if (k === 0) return (totals[0] ?? 0) > 0 ? 100 : null;
    const prev = totals[k - 1] ?? 0;
    return prev > 0 ? ((totals[k] ?? 0) / prev) * 100 : null;
  };
  const overall = (k: number): number | null => {
    const first = totals[0] ?? 0;
    return first > 0 ? ((totals[k] ?? 0) / first) * 100 : null;
  };
  const formatRate = (rate: number | null) => (rate === null ? "—" : percent(rate));
  const formatOverallLabel = useCallback(
    (value: number) =>
      zh
        ? `${resolvedLabels.ofStart} ${percent(value)}`
        : `${percent(value)} ${resolvedLabels.ofStart}`,
    [resolvedLabels.ofStart, zh],
  );

  const stage = current !== null ? stages[current] ?? null : null;
  const currentRate = current !== null ? rateFrom(current) : null;
  const currentOverall = current !== null ? overall(current) : null;
  const announce =
    stage && current !== null
      ? zh
        ? `${stage.label}，${withUnit(totals[current] ?? 0)}，${resolvedLabels.srOfPreviousStep} ${formatRate(currentRate)}，${resolvedLabels.srOfFirst} ${formatRate(currentOverall)}`
        : `${stage.label}, ${withUnit(totals[current] ?? 0)}, ${formatRate(currentRate)} ${resolvedLabels.srOfPreviousStep}, ${formatRate(currentOverall)} ${resolvedLabels.srOfFirst}`
      : "";
  const viewName = isolated
    ? (parts.find((part) => part.key === isolated)?.label ?? resolvedLabels.all)
    : split
      ? resolvedLabels.bySegment
      : resolvedLabels.all;
  const summary = empty
    ? `${label}. ${resolvedLabels.empty}.`
    : zh
      ? `${label}，${viewName}。${stages.map((item, k) => `${item.label} ${withUnit(totals[k] ?? 0)}`).join("，")}。${formatRate(overall(last))} ${resolvedLabels.srReachLastStep}。`
      : `${label}, ${viewName}. ${stages.map((item, k) => `${item.label} ${withUnit(totals[k] ?? 0)}`).join(", ")}. ${formatRate(overall(last))} ${resolvedLabels.srReachLastStep}.`;
  const colorIndex = (key: string) => parts.findIndex((part) => part.key === key);
  const along = vertical
    ? { y: reduced ? slide : slideSpring }
    : { x: reduced ? slide : slideSpring };
  const svgWidth = vertical ? plotCross : plotLength;
  const svgHeight = vertical ? plotLength : plotCross;
  const highlight = vertical
    ? { x: 0, y: 0, width: plotCross, height: column }
    : { x: 0, y: 0, width: column, height: plotCross };
  const isInteractive = Boolean(onStageClick) && !empty;

  const isolatedPart = isolated ? parts.find((part) => part.key === isolated) : null;
  const computeRatio = (numerator: number, denominator: number | null): number | null =>
    denominator !== null && denominator > 0 ? (numerator / denominator) * 100 : null;

  const tooltipRows: Array<{
    key: string;
    label: string;
    colorIndex: number;
    piiKind?: string;
    valueText: string;
    stepRateText: string;
    overallRateText: string;
  }> = split
    ? parts.map((part) => {
        const idx = colorIndex(part.key);
        if (!stage || current === null) {
          return {
            key: part.key,
            label: part.label,
            colorIndex: idx,
            piiKind: part.piiKind,
            valueText: "",
            stepRateText: "",
            overallRateText: "",
          };
        }
        const curVal = countOf(stage, part.key);
        const prevStage = current > 0 ? stages[current - 1] : undefined;
        const firstStage = stages[0];
        const prevVal = prevStage ? countOf(prevStage, part.key) : null;
        const firstVal = firstStage ? countOf(firstStage, part.key) : 0;
        const stepRate = current === 0 ? null : computeRatio(curVal, prevVal);
        const overallRate = computeRatio(curVal, firstVal);
        return {
          key: part.key,
          label: part.label,
          colorIndex: idx,
          piiKind: part.piiKind,
          valueText: format(curVal),
          stepRateText: formatRate(stepRate),
          overallRateText: formatRate(overallRate),
        };
      })
    : [
        (() => {
          const rowKey = isolatedPart ? isolatedPart.key : "__total";
          const rowColorIndex = isolatedPart ? Math.max(0, colorIndex(isolatedPart.key)) : 0;
          const rowLabel = isolatedPart ? isolatedPart.label : resolvedLabels.total;
          if (!stage || current === null) {
            return {
              key: rowKey,
              label: rowLabel,
              colorIndex: rowColorIndex,
              piiKind: isolatedPart?.piiKind,
              valueText: "",
              stepRateText: "",
              overallRateText: "",
            };
          }
          const curVal = totals[current] ?? 0;
          const prevVal = current > 0 ? (totals[current - 1] ?? 0) : null;
          const firstVal = totals[0] ?? 0;
          const stepRate = current === 0 ? null : computeRatio(curVal, prevVal);
          const overallRate = computeRatio(curVal, firstVal);
          return {
            key: rowKey,
            label: rowLabel,
            colorIndex: rowColorIndex,
            piiKind: isolatedPart?.piiKind,
            valueText: format(curVal),
            stepRateText: formatRate(stepRate),
            overallRateText: formatRate(overallRate),
          };
        })(),
      ];

  return (
    <figure
      ref={figure}
      className={[styles.figure, className].filter(Boolean).join(" ")}
      aria-label={label}
      data-testid={testId}
      data-funnel-chart=""
      data-vertical={vertical || undefined}
    >
      <div
        ref={area}
        className={styles.area}
        data-testid={`${testId}-area`}
        data-active={current !== null || undefined}
        data-view={isolated ? "one" : split ? "split" : "total"}
        data-interactive={isInteractive ? "true" : undefined}
        role="group"
        tabIndex={empty ? -1 : 0}
        aria-roledescription={resolvedLabels.ariaRoleDescription}
        aria-label={`${label}. ${resolvedLabels.ariaInstructions}`}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={(event) => {
          if (event.pointerType !== "mouse") setActive(null);
        }}
        onPointerCancel={() => setActive(null)}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setActive(null);
        }}
        onClick={onAreaClick}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        onFocus={(event) => {
          if (
            event.currentTarget.matches?.(":focus-visible") &&
            !empty &&
            current === null
          ) {
            setActive(0);
          }
        }}
        style={vertical ? { height: plotLength } : undefined}
      >
        <motion.div
          className={styles.column}
          style={{ ...along, ...(vertical ? { height: column } : { width: column }) }}
          aria-hidden="true"
        />

        {!vertical && (
          <div
            ref={header}
            className={styles.header}
            style={{ gridTemplateColumns: `repeat(${Math.max(1, n)}, minmax(0, 1fr))` }}
            aria-hidden="true"
          >
            {stages.map((item, k) => {
              const overallRate = overall(k);
              const isStageClickable = Boolean(onStageClick) && !item.disabled;
              return (
                <div
                  key={item.key}
                  className={styles.stage}
                  data-testid={`funnel-stage-${item.key}`}
                  data-stage-key={item.key}
                  data-stage-index={k}
                  data-on={current === k || undefined}
                  data-clickable={isStageClickable ? "true" : "false"}
                  data-disabled={item.disabled ? "true" : undefined}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!item.disabled) {
                      setActive(k);
                      activateStage(k);
                    }
                  }}
                >
                  <span className={styles.stageLabelRow}>
                    <span
                      className={styles.stageLabel}
                      data-pii={item.piiKind || undefined}
                    >
                      {item.label}
                    </span>
                    {item.statusBadge ? (
                      <span className={styles.statusBadge}>{item.statusBadge}</span>
                    ) : null}
                  </span>
                  <span
                    className={styles.stageValue}
                    data-testid={`funnel-stage-value-${item.key}`}
                    data-pii={valuePiiKind || undefined}
                  >
                    <Rolling value={totals[k] ?? 0} format={format} reduced={reduced} />
                  </span>
                  <span
                    className={styles.stageRate}
                    data-testid={`funnel-stage-rate-${item.key}`}
                  >
                    {k === 0 ? (
                      overallRate === null ? "—" : resolvedLabels.start
                    ) : overallRate === null ? (
                      "—"
                    ) : (
                      <Rolling
                        value={overallRate}
                        format={formatOverallLabel}
                        reduced={reduced}
                      />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className={styles.plotRow}>
          <div className={styles.plot} style={{ width: svgWidth, height: svgHeight }}>
            <svg
              className={styles.svg}
              width={svgWidth}
              height={svgHeight}
              aria-hidden="true"
              focusable="false"
            >
              <defs>
                <clipPath id={clipId}>
                  <motion.rect {...highlight} style={along} />
                </clipPath>
              </defs>
              {parts.map((part) => {
                const idx = colorIndex(part.key);
                return (
                  <path
                    key={part.key}
                    ref={(node) => {
                      if (node) layerPaths.current.set(part.key, node);
                      else layerPaths.current.delete(part.key);
                    }}
                    className={styles.layer}
                    data-testid={`${testId}-layer-${idx}`}
                    data-index={idx}
                    data-shown={!isolated || isolated === part.key || undefined}
                  />
                );
              })}
              <g className={styles.glow} clipPath={`url(#${clipId})`}>
                {parts.map((part) => {
                  const idx = colorIndex(part.key);
                  return (
                    <path
                      key={part.key}
                      ref={(node) => {
                        if (node) glowPaths.current.set(part.key, node);
                        else glowPaths.current.delete(part.key);
                      }}
                      className={styles.glowLayer}
                      data-index={idx}
                    />
                  );
                })}
              </g>
            </svg>
            <canvas
              ref={canvas}
              className={styles.canvas}
              style={{ width: svgWidth, height: svgHeight }}
              aria-hidden="true"
            />
          </div>

          {vertical && (
            <div className={styles.side} aria-hidden="true">
              {stages.map((item, k) => {
                const overallRate = overall(k);
                const isStageClickable = Boolean(onStageClick) && !item.disabled;
                return (
                  <div
                    key={item.key}
                    className={styles.row}
                    data-testid={`funnel-stage-${item.key}`}
                    data-stage-key={item.key}
                    data-stage-index={k}
                    data-on={current === k || undefined}
                    data-clickable={isStageClickable ? "true" : "false"}
                    data-disabled={item.disabled ? "true" : undefined}
                    style={{ top: k * rowSize, height: rowSize }}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (!item.disabled) {
                        setActive(k);
                        activateStage(k);
                      }
                    }}
                  >
                    <span className={styles.stageLabelRow}>
                      <span
                        className={styles.stageLabel}
                        data-pii={item.piiKind || undefined}
                      >
                        {item.label}
                      </span>
                      {item.statusBadge ? (
                        <span className={styles.statusBadge}>{item.statusBadge}</span>
                      ) : null}
                    </span>
                    <span
                      className={styles.stageValue}
                      data-testid={`funnel-stage-value-${item.key}`}
                      data-pii={valuePiiKind || undefined}
                    >
                      <Rolling value={totals[k] ?? 0} format={format} reduced={reduced} />
                    </span>
                    <span
                      className={styles.stageRate}
                      data-testid={`funnel-stage-rate-${item.key}`}
                    >
                      {k === 0 ? (
                        overallRate === null ? "—" : resolvedLabels.start
                      ) : overallRate === null ? (
                        "—"
                      ) : (
                        <Rolling
                          value={overallRate}
                          format={formatOverallLabel}
                          reduced={reduced}
                        />
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          className={styles.drops}
          aria-hidden="true"
          style={vertical ? { left: plotCross + 20 } : undefined}
        >
          {stages.slice(1).map((item, k) => {
            const share = ((k + 1) / n) * 100;
            const stepRate = rateFrom(k + 1);
            const dropRate = stepRate === null ? null : Math.max(0, 100 - stepRate);
            return (
              <span
                key={item.key}
                className={styles.drop}
                style={vertical ? { top: `${share}%` } : { left: `${share}%` }}
              >
                <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                  <path
                    d="M4 1v6M1.5 4.5 4 7l2.5-2.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {dropRate === null ? (
                  "—"
                ) : (
                  <Rolling value={dropRate} format={percent} reduced={reduced} />
                )}
              </span>
            );
          })}
        </div>

        <motion.div
          ref={tip}
          className={styles.tooltip}
          data-testid={`${testId}-tooltip`}
          style={{ x: reduced ? tipX : tipSpringX, y: reduced ? tipY : tipSpringY }}
          aria-hidden="true"
        >
          <p
            className={styles.tipTitle}
            data-testid={`${testId}-tooltip-title`}
            data-pii={stage && current !== null && stage.piiKind ? stage.piiKind : undefined}
          >
            {stage?.label ?? ""}
          </p>
          <div className={styles.tipTable} data-testid={`${testId}-tooltip-table`}>
            <div className={styles.tipHeaderRow} data-testid={`${testId}-tooltip-header`}>
              <span className={styles.tipHeaderGroup}>{resolvedLabels.tooltipGroup}</span>
              <span className={styles.tipHeaderNum}>{resolvedLabels.tooltipValue}</span>
              <span className={styles.tipHeaderNum}>{resolvedLabels.tooltipStepRate}</span>
              <span className={styles.tipHeaderNum}>{resolvedLabels.tooltipOverallRate}</span>
            </div>
            <div className={styles.tipDivider} />
            {tooltipRows.map((row, rowIndex) => (
              <div
                key={row.key}
                className={styles.tipRow}
                data-testid={`${testId}-tooltip-row-${rowIndex}`}
                data-index={row.colorIndex}
              >
                <span className={styles.tipGroupCell}>
                  <span className={styles.tipKey} data-index={row.colorIndex} />
                  <span
                    className={styles.tipName}
                    data-pii={stage && current !== null && row.piiKind ? row.piiKind : undefined}
                  >
                    {row.label}
                  </span>
                </span>
                <span
                  className={styles.tipValue}
                  data-testid={`${testId}-tooltip-value-${rowIndex}`}
                  data-pii={valuePiiKind && stage && current !== null ? valuePiiKind : undefined}
                >
                  {row.valueText}
                </span>
                <span
                  className={styles.tipStepRate}
                  data-testid={`${testId}-tooltip-step-rate-${rowIndex}`}
                >
                  {row.stepRateText}
                </span>
                <span
                  className={styles.tipOverallRate}
                  data-testid={`${testId}-tooltip-overall-rate-${rowIndex}`}
                >
                  {row.overallRateText}
                </span>
              </div>
            ))}
          </div>
        </motion.div>

        {empty && <p className={styles.message}>{resolvedLabels.empty}</p>}
      </div>

      <p className={styles.srOnly} aria-live="polite" aria-atomic="true">
        {announce}
      </p>
      <p className={styles.srOnly}>{summary}</p>
      {!empty && (
        <div className={styles.srOnly}>
          <table>
            <caption>{label}</caption>
            <thead>
              <tr>
                <th scope="col">{resolvedLabels.srStep}</th>
                {segments?.length
                  ? parts.map((part) => (
                      <th key={part.key} scope="col">
                        {part.label}
                      </th>
                    ))
                  : null}
                <th scope="col">{resolvedLabels.srShownTotal}</th>
                <th scope="col">{resolvedLabels.srKeptFromPrev}</th>
                <th scope="col">{resolvedLabels.srOfFirstStep}</th>
              </tr>
            </thead>
            <tbody>
              {stages.map((item, k) => (
                <tr key={item.key}>
                  <th scope="row">{item.label}</th>
                  {segments?.length
                    ? parts.map((part) => (
                        <td key={part.key}>{withUnit(countOf(item, part.key))}</td>
                      ))
                    : null}
                  <td>{withUnit(totals[k] ?? 0)}</td>
                  <td>{formatRate(rateFrom(k))}</td>
                  <td>{formatRate(overall(k))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}

export default FunnelChart;
