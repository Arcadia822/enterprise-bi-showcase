"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, Ref } from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from "motion/react";
import type { MotionValue, Transition } from "motion/react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { ArcImage } from "../lib/arc-provider.tsx";
import { motionTokens } from "../lib/motion-tokens.ts";
import styles from "./lightbox-gallery.module.css";

export interface LightboxImage {
  /** Optional stable identifier when multiple images share a URL or data URI. */
  readonly id?: string;
  readonly src: string;
  /** Intrinsic width in px (optional; auto-detected from naturalWidth on load, defaults to 1600). */
  readonly width?: number;
  /** Intrinsic height in px (optional; auto-detected from naturalHeight on load, defaults to 1200). */
  readonly height?: number;
  readonly alt: string;
  /** First caption line, such as a place or a title. */
  readonly title?: string;
  /** Second caption line, such as a date, watermark metadata, or credit. */
  readonly caption?: string;
}

export interface LightboxViewerLabels {
  readonly close: string;
  readonly zoomIn: string;
  readonly zoomOut: string;
  readonly previous: string;
  readonly next: string;
  readonly allPhotos: string;
  readonly counter: (current: number, total: number) => string;
  readonly openPhoto: (name: string, index: number, total: number) => string;
  readonly showPhoto: (name: string) => string;
}

const DEFAULT_LABELS_EN: LightboxViewerLabels = {
  close: "Close viewer",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  previous: "Previous photo",
  next: "Next photo",
  allPhotos: "All photos",
  counter: (current, total) => `${current} of ${total}`,
  openPhoto: (name, index, total) => `Open ${name}, photo ${index} of ${total}`,
  showPhoto: (name) => `Show ${name}`,
};

const DEFAULT_LABELS_ZH: LightboxViewerLabels = {
  close: "关闭预览",
  zoomIn: "放大",
  zoomOut: "缩小",
  previous: "上一张",
  next: "下一张",
  allPhotos: "全部照片",
  counter: (current, total) => `${current} / ${total}`,
  openPhoto: (name, index, total) => `打开 ${name}，第 ${index} / ${total} 张`,
  showPhoto: (name) => `切换到 ${name}`,
};

function resolveLightboxLabels(
  locale: "zh" | "en",
  overrides?: Partial<LightboxViewerLabels>,
): LightboxViewerLabels {
  const base = locale === "zh" ? DEFAULT_LABELS_ZH : DEFAULT_LABELS_EN;
  return overrides ? { ...base, ...overrides } : base;
}

/**
 * A masonry grid of photos that open in a fullscreen viewer. The tapped photo zooms out of its own grid slot,
 * and flies back to that slot when the viewer closes, whichever photo is showing by then.
 * In the viewer: drag or flick down to dismiss, swipe (or two-finger swipe on a trackpad) and arrow keys move between photos,
 * and pinch, Ctrl + scroll, double click, or + and - zoom around the pointer.
 */
export interface LightboxGalleryProps {
  readonly images: readonly LightboxImage[];
  /** Columns are added while each stays at least this wide, in px. Defaults to 150; there are always at least two (or 1 if only 1 image). */
  readonly minColumnWidth?: number;
  /** Gap between photos in px. Defaults to 8. */
  readonly gap?: number;
  /** Accessible name of the gallery and its viewer. Defaults to "Photo gallery" / "照片画廊". */
  readonly label?: string;
  /** Locale for built-in viewer aria-labels and counter copy. Defaults to "en". */
  readonly locale?: "zh" | "en";
  readonly labels?: Partial<LightboxViewerLabels>;
  readonly className?: string;
  readonly testId?: string;
}

/**
 * Standalone controlled fullscreen viewer built on the exact same engine as LightboxGallery.
 * Useful when a page renders custom photo cards (e.g. before/after evidence cards with metadata)
 * and wants clicking any photo to open the standard theme-aware Lightbox viewer.
 */
export interface LightboxViewerProps {
  readonly open: boolean;
  readonly images: readonly LightboxImage[];
  /** Active image index (0-based). */
  readonly index: number;
  readonly onIndexChange?: (index: number) => void;
  readonly onClose: () => void;
  /** Optional origin rect for shared-element open animation. */
  readonly originRect?: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } | null;
  /** Optional lookup to fly back to the corresponding thumbnail on close. */
  readonly getThumb?: (index: number) => HTMLElement | null;
  readonly label?: string;
  readonly locale?: "zh" | "en";
  readonly labels?: Partial<LightboxViewerLabels>;
  readonly testId?: string;
}

const { spring, duration, ease } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];
const standardEase = [...ease.standard] as [number, number, number, number];

const physical = ({ visualDuration, bounce }: { visualDuration: number; bounce: number }): Transition => {
  const root = (2 * Math.PI) / (visualDuration * 1.2);
  return { type: "spring", stiffness: root * root, damping: 2 * (1 - bounce) * root, mass: 1 };
};

const openSpring = physical({ visualDuration: 0.44, bounce: 0 });
const closeSpring = physical({ visualDuration: 0.4, bounce: 0 });
const slideSpring = physical(spring.smooth);
const settle = physical(spring.snappy);

const RADIUS = 12;
const MAX_ZOOM = 4;
const PINCH_CLOSE = 0.86;
const WHEEL_PAGE = 70;
const THUMB_SIZES = "(min-width: 900px) 260px, (min-width: 600px) 34vw, 50vw";
const DEFAULT_WIDTH = 1600;
const DEFAULT_HEIGHT = 1200;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const project = (velocity: number, rate = 0.995) => ((velocity / 1000) * rate) / (1 - rate);
const rubber = (overshoot: number, dimension: number, constant = 0.55) =>
  (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
const wheelPx = (delta: number, mode: number, page: number) =>
  mode === 1 ? delta * 16 : mode === 2 ? delta * page : delta;

type Viewport = { w: number; h: number };
type Rect = { left: number; top: number; width: number; height: number };
type ImageDim = { width: number; height: number };

function resolveDimensions(image: LightboxImage, measured?: ImageDim): ImageDim {
  if (measured && measured.width > 0 && measured.height > 0) {
    return measured;
  }
  const w = typeof image.width === "number" && image.width > 0 ? image.width : DEFAULT_WIDTH;
  const h = typeof image.height === "number" && image.height > 0 ? image.height : DEFAULT_HEIGHT;
  return { width: w, height: h };
}

function chromeOf(vp: Viewport) {
  const compact = vp.w < 640;
  const top = compact ? 56 : 64;
  const bottom = compact ? 128 : 140;
  const pad = compact ? 12 : 72;
  return { top, bottom, pad, stage: Math.max(120, vp.h - top - bottom) };
}

function fit(dims: ImageDim, vp: Viewport): Rect {
  const c = chromeOf(vp);
  const k = Math.min((vp.w - c.pad * 2) / dims.width, (c.stage - 16) / dims.height);
  const width = dims.width * k;
  const height = dims.height * k;
  return { width, height, left: (vp.w - width) / 2, top: c.top + (c.stage - height) / 2 };
}

function panBounds(frame: Rect, zoom: number, vp: Viewport) {
  const hw = (frame.width * zoom) / 2;
  const hh = (frame.height * zoom) / 2;
  const cx = frame.left + frame.width / 2;
  const cy = frame.top + frame.height / 2;
  const x = [vp.w - cx - hw, hw - cx];
  const y = [vp.h - cy - hh, hh - cy];
  return {
    minX: x[0] > x[1] ? 0 : x[0],
    maxX: x[0] > x[1] ? 0 : x[1],
    minY: y[0] > y[1] ? 0 : y[0],
    maxY: y[0] > y[1] ? 0 : y[1],
  };
}

type Sample = { x: number; y: number; t: number };
function velocityOf(history: Sample[]) {
  const last = history[history.length - 1];
  if (!last || performance.now() - last.t > 60) return { x: 0, y: 0 };
  let first = last;
  for (let i = history.length - 1; i >= 0 && last.t - history[i]!.t <= 80; i--) {
    first = history[i]!;
  }
  const dt = (last.t - first.t) / 1000;
  return dt > 0 ? { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt } : { x: 0, y: 0 };
}

function distribute(images: readonly LightboxImage[], count: number) {
  const colCount = Math.max(1, Math.min(count, Math.max(1, images.length)));
  const columns = Array.from({ length: colCount }, () => ({ height: 0, items: [] as number[] }));
  images.forEach((image, index) => {
    const dims = resolveDimensions(image);
    const column = columns.reduce(
      (best, next) => (next.height < best.height - 0.01 ? next : best),
      columns[0]!,
    );
    column.items.push(index);
    column.height += dims.height / dims.width;
  });
  return columns.map((column) => column.items);
}

function imageStableKey(image: LightboxImage, index: number): string {
  return image.id ?? `${image.src}::${index}`;
}

export function LightboxGallery({
  images,
  minColumnWidth = 150,
  gap = 8,
  label,
  locale = "en",
  labels: labelOverrides,
  className,
  testId,
}: LightboxGalleryProps) {
  const resolvedLabel = label ?? (locale === "zh" ? "照片画廊" : "Photo gallery");
  const resolvedLabels = useMemo(
    () => resolveLightboxLabels(locale, labelOverrides),
    [locale, labelOverrides],
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const thumbs = useRef<(HTMLButtonElement | null)[]>([]);
  const [count, setCount] = useState(3);
  const [viewer, setViewer] = useState<{ start: number; from: Rect | null } | null>(null);
  const [shown, setShown] = useState(0);

  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const width = entry.contentRect.width;
      setCount(Math.max(2, Math.floor((width + gap) / (minColumnWidth + gap))));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [gap, minColumnWidth]);

  const columns = useMemo(() => distribute(images, count), [images, count]);

  const openAt = (index: number) => {
    const rect = thumbs.current[index]?.getBoundingClientRect();
    setShown(index);
    setViewer({
      start: index,
      from: rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
    });
  };

  const getThumb = useCallback((index: number) => thumbs.current[index] ?? null, []);
  const onClosed = useCallback((index: number) => {
    setViewer(null);
    thumbs.current[index]?.focus({ preventScroll: true });
  }, []);

  // Clear viewer state if images array empties so repopulating images never spontaneously reopens the modal.
  useEffect(() => {
    if (viewer && images.length === 0) {
      setViewer(null);
    }
  }, [images.length, viewer]);

  return (
    <div
      ref={rootRef}
      className={className ? `${styles.root} ${className}` : styles.root}
      role="region"
      aria-label={resolvedLabel}
      data-testid={testId}
    >
      <div className={styles.grid} style={{ gap }}>
        {columns.map((column, c) => (
          <div key={c} className={styles.column} style={{ gap }}>
            {column.map((index) => {
              const image = images[index]!;
              const dims = resolveDimensions(image);
              return (
                <button
                  key={imageStableKey(image, index)}
                  ref={(node) => {
                    thumbs.current[index] = node;
                  }}
                  type="button"
                  className={styles.thumb}
                  data-hidden={viewer && shown === index ? "" : undefined}
                  data-testid={testId ? `${testId}-thumb-${index}` : undefined}
                  style={{ aspectRatio: `${dims.width} / ${dims.height}` }}
                  aria-label={resolvedLabels.openPhoto(
                    image.title ?? image.alt,
                    index + 1,
                    images.length,
                  )}
                  onClick={() => openAt(index)}
                >
                  <ArcImage
                    src={image.src}
                    alt=""
                    width={dims.width}
                    height={dims.height}
                    sizes={THUMB_SIZES}
                    draggable={false}
                    className={styles.thumbImage}
                  />
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {viewer && images.length > 0 ? (
        <Viewer
          images={images}
          start={clamp(viewer.start, 0, images.length - 1)}
          from={viewer.from}
          label={resolvedLabel}
          labels={resolvedLabels}
          getThumb={getThumb}
          onIndexChange={setShown}
          onClosed={onClosed}
          testId={testId ? `${testId}-viewer` : "lightbox-viewer"}
        />
      ) : null}
    </div>
  );
}

export function LightboxViewer({
  open,
  images,
  index,
  onIndexChange,
  onClose,
  originRect = null,
  getThumb,
  label,
  locale = "en",
  labels: labelOverrides,
  testId = "lightbox-viewer",
}: LightboxViewerProps) {
  const resolvedLabel = label ?? (locale === "zh" ? "照片预览" : "Photo viewer");
  const resolvedLabels = useMemo(
    () => resolveLightboxLabels(locale, labelOverrides),
    [locale, labelOverrides],
  );
  const noopThumb = useCallback(() => null, []);

  if (!open || images.length === 0) {
    return null;
  }

  const safeStart = clamp(index, 0, images.length - 1);

  return (
    <Viewer
      images={images}
      start={safeStart}
      controlledIndex={safeStart}
      fullyControlled={Boolean(onIndexChange)}
      from={originRect ? { ...originRect } : null}
      label={resolvedLabel}
      labels={resolvedLabels}
      getThumb={getThumb ?? noopThumb}
      onIndexChange={onIndexChange}
      onClosed={onClose}
      testId={testId}
    />
  );
}

type Gesture =
  | { mode: "idle" }
  | {
      mode: "pending" | "swipe" | "dismiss" | "pan";
      id: number;
      x: number;
      y: number;
      baseStrip: number;
      basePanX: number;
      basePanY: number;
      grabX: number;
      grabY: number;
      onImage: boolean;
      history: Sample[];
    }
  | {
      mode: "pinch";
      distance: number;
      zoom: number;
      midX: number;
      midY: number;
      panX: number;
      panY: number;
    };

type ViewerProps = {
  images: readonly LightboxImage[];
  start: number;
  controlledIndex?: number;
  fullyControlled?: boolean;
  from: Rect | null;
  label: string;
  labels: LightboxViewerLabels;
  getThumb: (index: number) => HTMLElement | null;
  onIndexChange?: (index: number) => void;
  onClosed: (index: number) => void;
  testId?: string;
};

function Viewer({
  images,
  start,
  controlledIndex,
  fullyControlled = false,
  from,
  label,
  labels,
  getThumb,
  onIndexChange,
  onClosed,
  testId,
}: ViewerProps) {
  const reduced = !!useReducedMotion();
  const titleId = useId();
  const [vp, setVp] = useState<Viewport>(() =>
    typeof window === "undefined"
      ? { w: 1280, h: 800 }
      : { w: window.innerWidth, h: window.innerHeight },
  );
  const [index, setIndexState] = useState(start);
  const effectiveRawIndex =
    fullyControlled && controlledIndex !== undefined ? controlledIndex : index;
  const safeIndex = clamp(effectiveRawIndex, 0, Math.max(0, images.length - 1));
  const [measuredDims, setMeasuredDims] = useState<Record<number, ImageDim>>({});
  const [zoomed, setZoomed] = useState(false);
  const [closing, setClosing] = useState(false);
  const indexRef = useRef(safeIndex);
  indexRef.current = safeIndex;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const prevControlledRef = useRef<number | undefined>(controlledIndex);
  const vpRef = useRef(vp);
  const closingRef = useRef(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const imageRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture>({ mode: "idle" });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef<Sample | null>(null);

  const stripX = useMotionValue(-start * vp.w);
  const heroX = useMotionValue(0);
  const heroY = useMotionValue(0);
  const heroS = useMotionValue(1);
  const heroO = useMotionValue(1);
  const zoomS = useMotionValue(1);
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const veil = useMotionValue(0);
  const chrome = useTransform(veil, [0.6, 1], [0, 1]);
  const radius = useTransform(() => `${RADIUS / Math.max(0.05, heroS.get() * zoomS.get())}px`);
  useMotionValueEvent(zoomS, "change", (z) => setZoomed(z > 1.01));

  const dimsOf = useCallback(
    (i: number) => {
      const clampedIdx = clamp(i, 0, Math.max(0, images.length - 1));
      const item = images[clampedIdx];
      if (!item) return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
      return resolveDimensions(item, measuredDims[clampedIdx]);
    },
    [images, measuredDims],
  );
  const frameOf = useCallback((i: number) => fit(dimsOf(i), vpRef.current), [dimsOf]);

  const handleMeasured = useCallback((i: number, width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    setMeasuredDims((prev) => {
      const existing = prev[i];
      if (existing && existing.width === width && existing.height === height) return prev;
      return { ...prev, [i]: { width, height } };
    });
  }, []);

  useLayoutEffect(() => {
    const frame = fit(dimsOf(start), vpRef.current);
    if (reduced || !from) {
      heroO.jump(0);
      animate(heroO, 1, { duration: duration.standard, ease: enterEase });
    } else {
      heroX.jump(from.left - frame.left);
      heroY.jump(from.top - frame.top);
      heroS.jump(from.width / frame.width);
      animate(heroX, 0, openSpring);
      animate(heroY, 0, openSpring);
      animate(heroS, 1, openSpring);
    }
    animate(veil, 1, { duration: reduced ? duration.standard : 0.34, ease: enterEase });
    // Capture prior trigger focus synchronously BEFORE moving focus into the lightbox close button.
    if (typeof document !== "undefined") {
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && !overlayRef.current?.contains(active)) {
        previousFocusRef.current = active;
      }
    }
    closeRef.current?.focus({ preventScroll: true });
    // Mount only: the open flight runs once from the rect the grid measured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const root = document.documentElement;
    const gutter = window.innerWidth - root.clientWidth;
    const previous = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
    root.style.overflow = "hidden";
    if (gutter > 0) root.style.paddingRight = `${gutter}px`;
    const onResize = () => {
      const next = { w: window.innerWidth, h: window.innerHeight };
      vpRef.current = next;
      stripX.jump(-indexRef.current * next.w);
      zoomS.jump(1);
      panX.jump(0);
      panY.jump(0);
      setVp(next);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      root.style.overflow = previous.overflow;
      root.style.paddingRight = previous.paddingRight;
    };
  }, [stripX, zoomS, panX, panY]);

  const stopZoom = useCallback(() => {
    zoomS.stop();
    panX.stop();
    panY.stop();
  }, [zoomS, panX, panY]);

  const coast = useCallback(
    (velocity: { x: number; y: number }) => {
      const bounds = panBounds(frameOf(indexRef.current), zoomS.get(), vpRef.current);
      if (reduced) {
        animate(panX, clamp(panX.get(), bounds.minX, bounds.maxX), {
          duration: duration.fast,
          ease: standardEase,
        });
        animate(panY, clamp(panY.get(), bounds.minY, bounds.maxY), {
          duration: duration.fast,
          ease: standardEase,
        });
        return;
      }
      const glide = {
        type: "inertia",
        power: 0.7,
        timeConstant: 300,
        bounceStiffness: 320,
        bounceDamping: 36,
        restDelta: 0.5,
      } as const;
      animate(panX, panX.get(), { ...glide, velocity: velocity.x, min: bounds.minX, max: bounds.maxX });
      animate(panY, panY.get(), { ...glide, velocity: velocity.y, min: bounds.minY, max: bounds.maxY });
    },
    [frameOf, panX, panY, reduced, zoomS],
  );

  const resetZoom = useCallback(
    (smooth: boolean) => {
      if (!smooth || reduced) {
        zoomS.jump(1);
        panX.jump(0);
        panY.jump(0);
        return;
      }
      animate(zoomS, 1, settle);
      animate(panX, 0, settle);
      animate(panY, 0, settle);
    },
    [reduced, zoomS, panX, panY],
  );

  const goTo = useCallback(
    (target: number, velocity = 0) => {
      if (closingRef.current || images.length === 0) return;
      const w = vpRef.current.w;
      const previous = indexRef.current;
      const next = clamp(target, 0, images.length - 1);
      if (fullyControlled) {
        if (next !== previous) {
          onIndexChangeRef.current?.(next);
        }
        // Snap strip back to current controlled index if parent rejects or clamps the change.
        if (reduced) stripX.jump(-indexRef.current * w);
        else animate(stripX, -indexRef.current * w, { ...slideSpring, velocity });
        return;
      }
      if (next !== previous) {
        resetZoom(false);
        if (Math.abs(next - previous) > 1) {
          stripX.jump(-(next - Math.sign(next - previous)) * w + (stripX.get() + previous * w));
        }
        indexRef.current = next;
        setIndexState(next);
        onIndexChangeRef.current?.(next);
      }
      if (reduced) stripX.jump(-next * w);
      else animate(stripX, -next * w, { ...slideSpring, velocity });
    },
    [fullyControlled, images.length, reduced, resetZoom, stripX],
  );

  // Clamp internal state and strip position if the images array shrinks while open
  useEffect(() => {
    if (images.length === 0) return;
    if (!fullyControlled && index >= images.length) {
      const clamped = images.length - 1;
      indexRef.current = clamped;
      setIndexState(clamped);
      stripX.jump(-clamped * vpRef.current.w);
      onIndexChangeRef.current?.(clamped);
    } else if (fullyControlled && controlledIndex !== undefined && controlledIndex >= images.length) {
      const clamped = images.length - 1;
      stripX.jump(-clamped * vpRef.current.w);
      onIndexChangeRef.current?.(clamped);
    }
  }, [controlledIndex, fullyControlled, images.length, index, stripX]);

  // Sync external controlledIndex updates (both fully controlled and read-only index prop)
  useEffect(() => {
    if (controlledIndex === undefined) {
      prevControlledRef.current = undefined;
      return;
    }
    if (prevControlledRef.current === controlledIndex) return;
    const prev = prevControlledRef.current ?? indexRef.current;
    prevControlledRef.current = controlledIndex;
    const safe = clamp(controlledIndex, 0, Math.max(0, images.length - 1));
    if (fullyControlled) {
      resetZoom(false);
      const w = vpRef.current.w;
      if (Math.abs(safe - prev) > 1) {
        stripX.jump(-(safe - Math.sign(safe - prev)) * w + (stripX.get() + prev * w));
      }
      if (reduced) stripX.jump(-safe * w);
      else animate(stripX, -safe * w, slideSpring);
    } else if (safe !== indexRef.current) {
      goTo(safe);
    }
  }, [controlledIndex, fullyControlled, goTo, images.length, reduced, resetZoom, stripX]);

  const close = useCallback(
    (release?: { x: number; y: number }) => {
      if (closingRef.current) return;
      const velocity = release ?? { x: heroX.getVelocity(), y: heroY.getVelocity() };
      closingRef.current = true;
      setClosing(true);
      const i = indexRef.current;
      const current = vpRef.current;
      const frame = fit(dimsOf(i), current);
      const thumb = getThumb(i);
      thumb?.scrollIntoView({ block: "nearest", inline: "nearest" });
      const slot = thumb?.getBoundingClientRect();
      const visible =
        !!slot &&
        slot.width > 0 &&
        slot.bottom > 0 &&
        slot.top < current.h &&
        slot.right > 0 &&
        slot.left < current.w;
      const finish = () => {
        onClosedRef.current(i);
        if (!thumb) {
          const restore = previousFocusRef.current;
          previousFocusRef.current = null;
          if (restore && restore.isConnected) {
            restore.focus({ preventScroll: true });
          }
        }
      };
      animate(veil, 0, { duration: reduced ? duration.standard : 0.3, ease: standardEase });
      if (reduced || !visible || !slot) {
        resetZoom(false);
        stripX.jump(-i * current.w);
        animate(heroO, 0, { duration: duration.exit, ease: standardEase }).then(finish);
        return;
      }
      resetZoom(true);
      animate(stripX, -i * current.w, closeSpring);
      animate(heroX, slot.left - frame.left, { ...closeSpring, velocity: velocity.x });
      animate(heroY, slot.top - frame.top, { ...closeSpring, velocity: velocity.y });
      animate(heroS, slot.width / frame.width, {
        ...closeSpring,
        velocity: heroS.getVelocity(),
      }).then(finish);
    },
    [dimsOf, getThumb, heroO, heroS, heroX, heroY, onClosed, reduced, resetZoom, stripX, veil],
  );

  const zoomAround = useCallback(
    (px: number, py: number, target: number, smooth: boolean) => {
      const frame = frameOf(indexRef.current);
      const z0 = zoomS.get();
      const cx = frame.left + frame.width / 2;
      const cy = frame.top + frame.height / 2;
      const z = clamp(target, 1, MAX_ZOOM);
      const bounds = panBounds(frame, z, vpRef.current);
      const nx = clamp(px - cx - (px - cx - panX.get()) * (z / z0), bounds.minX, bounds.maxX);
      const ny = clamp(py - cy - (py - cy - panY.get()) * (z / z0), bounds.minY, bounds.maxY);
      if (smooth && !reduced) {
        animate(zoomS, z, settle);
        animate(panX, nx, settle);
        animate(panY, ny, settle);
      } else {
        zoomS.jump(z);
        panX.jump(nx);
        panY.jump(ny);
      }
    },
    [frameOf, panX, panY, reduced, zoomS],
  );

  const toggleZoom = useCallback(
    (px?: number, py?: number) => {
      const frame = frameOf(indexRef.current);
      if (zoomS.get() > 1.01) {
        resetZoom(true);
        return;
      }
      const curVp = vpRef.current;
      const fill = Math.max(curVp.w / frame.width, curVp.h / frame.height);
      zoomAround(
        px ?? frame.left + frame.width / 2,
        py ?? frame.top + frame.height / 2,
        clamp(fill, 2, MAX_ZOOM),
        true,
      );
    },
    [frameOf, resetZoom, zoomAround, zoomS],
  );

  // Global capture-phase keyboard handler: respects stacked top-most modals, editable fields,
  // browser modifier shortcuts (Cmd/Ctrl/Alt), and keeps Tab focus trapped inside the lightbox.
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (closingRef.current || e.metaKey || e.ctrlKey || e.altKey) return;
      const overlay = overlayRef.current;
      if (!overlay) return;

      // Yield immediately if this lightbox is hidden/inert (e.g., Radix Dialog mounted above it sets aria-hidden="true" on siblings).
      if (
        overlay.getAttribute("aria-hidden") === "true" ||
        overlay.hasAttribute("inert") ||
        Boolean(overlay.closest('[aria-hidden="true"], [inert]'))
      ) {
        return;
      }

      // Yield to any non-hidden modal or Radix open dialog stacked after this Lightbox in DOM order (e.g., AppSettingsModal via Cmd+,).
      const modalDialogs = Array.from(
        document.querySelectorAll(
          '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
        ),
      );
      const hasStackedModalAbove = modalDialogs.some((el) => {
        if (el === overlay || overlay.contains(el)) return false;
        if (
          el.getAttribute("aria-hidden") === "true" ||
          el.hasAttribute("inert") ||
          Boolean(el.closest('[aria-hidden="true"], [inert]'))
        ) {
          return false;
        }
        return Boolean(overlay.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      if (hasStackedModalAbove) {
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        typeof target.closest === "function" &&
        target.closest("input, textarea, select, [contenteditable]")
      ) {
        return;
      }

      if (e.key === "Tab") {
        const focusable = [
          ...overlay.querySelectorAll<HTMLElement>("button:not([disabled])"),
        ];
        if (!focusable.length) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (!active || !overlay.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus({ preventScroll: true });
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        goTo(indexRef.current + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        goTo(indexRef.current - 1);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        e.stopPropagation();
        const f = frameOf(indexRef.current);
        zoomAround(f.left + f.width / 2, f.top + f.height / 2, zoomS.get() * 1.5, true);
      } else if (e.key === "-") {
        e.preventDefault();
        e.stopPropagation();
        const f = frameOf(indexRef.current);
        zoomAround(f.left + f.width / 2, f.top + f.height / 2, zoomS.get() / 1.5, true);
      } else if (e.key === "0") {
        e.preventDefault();
        e.stopPropagation();
        resetZoom(true);
      }
    };
    window.addEventListener("keydown", onWindowKeyDown, true);
    return () => window.removeEventListener("keydown", onWindowKeyDown, true);
  }, [close, frameOf, goTo, resetZoom, zoomAround, zoomS]);

  useEffect(() => {
    const node = overlayRef.current;
    if (!node) return;
    const paging = { travel: 0, locked: false, timer: 0 };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (closingRef.current) return;
      const current = vpRef.current;
      const dx = wheelPx(e.deltaX, e.deltaMode, current.w);
      const dy = wheelPx(e.deltaY, e.deltaMode, current.h);
      if (e.ctrlKey) {
        stopZoom();
        zoomAround(e.clientX, e.clientY, zoomS.get() * Math.exp(-clamp(dy, -50, 50) * 0.012), false);
        return;
      }
      if (zoomS.get() <= 1.01) {
        window.clearTimeout(paging.timer);
        paging.timer = window.setTimeout(() => {
          paging.travel = 0;
          paging.locked = false;
        }, 160);
        if (paging.locked || Math.abs(dx) <= Math.abs(dy)) return;
        paging.travel += dx;
        if (Math.abs(paging.travel) < WHEEL_PAGE) return;
        paging.locked = true;
        goTo(indexRef.current + Math.sign(paging.travel));
        return;
      }
      stopZoom();
      const bounds = panBounds(frameOf(indexRef.current), zoomS.get(), current);
      panX.jump(clamp(panX.get() - dx, bounds.minX, bounds.maxX));
      panY.jump(clamp(panY.get() - dy, bounds.minY, bounds.maxY));
    };
    type SafariGestureEvent = Event & { scale: number; clientX: number; clientY: number };
    let base = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      stopZoom();
      base = zoomS.get();
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      if (closingRef.current) return;
      const g = e as SafariGestureEvent;
      zoomAround(g.clientX, g.clientY, base * g.scale, false);
    };
    const onGestureEnd = (e: Event) => e.preventDefault();
    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("gesturestart", onGestureStart);
    node.addEventListener("gesturechange", onGestureChange);
    node.addEventListener("gestureend", onGestureEnd);
    return () => {
      window.clearTimeout(paging.timer);
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", onGestureStart);
      node.removeEventListener("gesturechange", onGestureChange);
      node.removeEventListener("gestureend", onGestureEnd);
    };
  }, [frameOf, goTo, panX, panY, stopZoom, zoomAround, zoomS]);

  const isOnImage = (x: number, y: number) => {
    const r = imageRef.current?.getBoundingClientRect();
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (closingRef.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      animate(stripX, -indexRef.current * vpRef.current.w, settle);
      animate(heroX, 0, settle);
      animate(heroY, 0, settle);
      animate(heroS, 1, settle);
      animate(veil, 1, { duration: duration.fast });
      stopZoom();
      gesture.current = {
        mode: "pinch",
        distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        zoom: zoomS.get(),
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
        panX: panX.get(),
        panY: panY.get(),
      };
      return;
    }
    if (pointers.current.size > 2) return;
    stripX.stop();
    panX.stop();
    panY.stop();
    if (zoomS.get() > 1.01) zoomS.stop();
    const frame = frameOf(indexRef.current);
    gesture.current = {
      mode: "pending",
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      baseStrip: stripX.get(),
      basePanX: panX.get(),
      basePanY: panY.get(),
      grabX: clamp((e.clientX - frame.left) / frame.width, 0, 1),
      grabY: clamp((e.clientY - frame.top) / frame.height, 0, 1),
      onImage: isOnImage(e.clientX, e.clientY),
      history: [{ x: e.clientX, y: e.clientY, t: performance.now() }],
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const current = vpRef.current;
    if (g.mode === "pinch") {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const raw = (g.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / g.distance;
      const z =
        raw < 1
          ? 1 - rubber(1 - raw, 1, 0.4)
          : raw > MAX_ZOOM
            ? MAX_ZOOM + rubber(raw - MAX_ZOOM, MAX_ZOOM, 0.4)
            : raw;
      const frame = frameOf(indexRef.current);
      const cx = frame.left + frame.width / 2;
      const cy = frame.top + frame.height / 2;
      zoomS.set(z);
      veil.set(z < 1 ? clamp(1 - (1 - z) * 4, 0.25, 1) : 1);
      panX.set(g.midX - cx - (g.midX - cx - g.panX) * (z / g.zoom) + (midX - g.midX));
      panY.set(g.midY - cy - (g.midY - cy - g.panY) * (z / g.zoom) + (midY - g.midY));
      return;
    }
    if (g.mode === "idle" || e.pointerId !== g.id) return;
    g.history.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    if (g.history.length > 12) g.history.shift();
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.mode === "pending") {
      if (Math.hypot(dx, dy) < 6) return;
      g.mode = zoomS.get() > 1.01 ? "pan" : Math.abs(dx) > Math.abs(dy) ? "swipe" : "dismiss";
      if (g.mode === "pan") overlayRef.current?.setAttribute("data-panning", "");
    }
    if (g.mode === "swipe") {
      const min = -(images.length - 1) * current.w;
      const raw = g.baseStrip + dx;
      stripX.set(
        raw > 0 ? rubber(raw, current.w) : raw < min ? min + rubber(raw - min, current.w) : raw,
      );
    } else if (g.mode === "dismiss") {
      const down = Math.max(0, dy);
      const progress = clamp(down / (current.h * 0.6), 0, 1);
      const s = 1 - progress * 0.4;
      const frame = frameOf(indexRef.current);
      heroS.set(s);
      heroX.set(dx + (1 - s) * frame.width * g.grabX);
      heroY.set((dy < 0 ? -rubber(-dy, current.h, 0.35) : dy) + (1 - s) * frame.height * g.grabY);
      veil.set(1 - progress * 0.85);
    } else if (g.mode === "pan") {
      const bounds = panBounds(frameOf(indexRef.current), zoomS.get(), current);
      const band = (value: number, lo: number, hi: number, size: number) =>
        value < lo ? lo - rubber(lo - value, size) : value > hi ? hi + rubber(value - hi, size) : value;
      panX.set(band(g.basePanX + dx, bounds.minX, bounds.maxX, current.w));
      panY.set(band(g.basePanY + dy, bounds.minY, bounds.maxY, current.h));
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) overlayRef.current?.removeAttribute("data-panning");
    const g = gesture.current;
    const current = vpRef.current;
    if (g.mode === "pinch") {
      const z = zoomS.get();
      if (z < PINCH_CLOSE && e.type !== "pointercancel") {
        pointers.current.clear();
        gesture.current = { mode: "idle" };
        close();
        return;
      }
      if (z < 1) animate(veil, 1, { duration: duration.fast, ease: enterEase });
      const frame = frameOf(indexRef.current);
      const remaining = [...pointers.current.entries()][0];
      if (remaining && z > 1.01) {
        const [id, point] = remaining;
        gesture.current = {
          mode: "pan",
          id,
          x: point.x,
          y: point.y,
          baseStrip: stripX.get(),
          basePanX: panX.get(),
          basePanY: panY.get(),
          grabX: 0.5,
          grabY: 0.5,
          onImage: true,
          history: [{ ...point, t: performance.now() }],
        };
      } else {
        gesture.current = { mode: "idle" };
      }
      if (remaining && z > 1.01 && z <= MAX_ZOOM) return;
      if (z <= 1.02) {
        resetZoom(true);
        return;
      }
      const target = clamp(z, 1, MAX_ZOOM);
      const bounds = panBounds(frame, target, current);
      animate(zoomS, target, settle);
      animate(panX, clamp(panX.get(), bounds.minX, bounds.maxX), settle);
      animate(panY, clamp(panY.get(), bounds.minY, bounds.maxY), settle);
      return;
    }
    if (g.mode === "idle" || e.pointerId !== g.id) return;
    gesture.current = { mode: "idle" };
    const v = velocityOf(g.history);
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.mode === "pending") {
      if (e.type === "pointercancel") return;
      if (!g.onImage) {
        close();
        return;
      }
      if (e.pointerType === "mouse") return;
      const now = performance.now();
      const tap = lastTap.current;
      if (tap && now - tap.t < 300 && Math.hypot(tap.x - e.clientX, tap.y - e.clientY) < 30) {
        lastTap.current = null;
        toggleZoom(e.clientX, e.clientY);
      } else {
        lastTap.current = { x: e.clientX, y: e.clientY, t: now };
      }
      return;
    }
    if (g.mode === "swipe") {
      const travelled = dx + project(v.x);
      const flick = Math.abs(v.x) > 450 && Math.sign(v.x) === Math.sign(dx) ? -Math.sign(v.x) : 0;
      const step = travelled < -current.w * 0.3 ? 1 : travelled > current.w * 0.3 ? -1 : flick;
      goTo(indexRef.current + step, v.x);
      return;
    }
    if (g.mode === "dismiss") {
      if (dy > 0 && (v.y > 500 || (dy > 110 && v.y > -150))) {
        close(v);
        return;
      }
      const back = reduced ? { duration: duration.fast, ease: standardEase } : null;
      animate(heroX, 0, back ?? { ...settle, velocity: v.x });
      animate(heroY, 0, back ?? { ...settle, velocity: v.y });
      animate(heroS, 1, back ?? settle);
      animate(veil, 1, { duration: duration.standard, ease: enterEase });
      return;
    }
    if (g.mode === "pan") coast(v);
  };

  useEffect(() => {
    const strip = stripRef.current;
    const node = strip?.querySelector<HTMLElement>(`[data-index="${safeIndex}"]`);
    if (!strip || !node) return;
    const dims = dimsOf(safeIndex);
    const width = clamp((48 * dims.width) / dims.height, 36, 72);
    strip.scrollTo({
      left: node.offsetLeft + width / 2 - strip.clientWidth / 2,
      behavior: reduced ? "auto" : "smooth",
    });
  }, [dimsOf, safeIndex, reduced]);

  if (typeof document === "undefined" || images.length === 0) {
    return null;
  }

  const c = chromeOf(vp);
  const image = images[safeIndex]!;
  const range = [safeIndex - 1, safeIndex, safeIndex + 1].filter((i) => i >= 0 && i < images.length);

  return createPortal(
    <div
      ref={overlayRef}
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-closing={closing || undefined}
      data-zoomed={zoomed || undefined}
      data-testid={testId}
    >
      <motion.div className={styles.veil} style={{ opacity: veil }} aria-hidden="true" />
      <div
        className={styles.stage}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
        onDoubleClick={(e) => {
          if (!closingRef.current && isOnImage(e.clientX, e.clientY)) {
            toggleZoom(e.clientX, e.clientY);
          }
        }}
      >
        <motion.div className={styles.strip} style={{ x: stripX }}>
          {range.map((i) => {
            const item = images[i]!;
            const dims = dimsOf(i);
            const frame = fit(dims, vp);
            const active = i === safeIndex;
            return (
              <div
                key={imageStableKey(item, i)}
                className={styles.slide}
                style={{ left: i * vp.w, width: vp.w, height: vp.h }}
                aria-hidden={active ? undefined : true}
              >
                <Frame
                  image={item}
                  dims={dims}
                  frame={frame}
                  active={active}
                  imageRef={active ? imageRef : undefined}
                  hero={active ? { x: heroX, y: heroY, scale: heroS, opacity: heroO } : null}
                  zoom={active ? { scale: zoomS, x: panX, y: panY, radius } : null}
                  onMeasure={(w, h) => handleMeasured(i, w, h)}
                />
              </div>
            );
          })}
        </motion.div>
      </div>

      <motion.div className={styles.topBar} style={{ opacity: chrome, height: c.top }}>
        <p className={styles.counter} aria-live="polite" data-testid="lightbox-counter">
          {labels.counter(safeIndex + 1, images.length)}
        </p>
        <h2 id={titleId} className={styles.srOnly}>
          {label}: {image.title ?? image.alt}
        </h2>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => toggleZoom()}
            aria-label={zoomed ? labels.zoomOut : labels.zoomIn}
            aria-pressed={zoomed}
            data-testid="lightbox-zoom-btn"
          >
            {zoomed ? (
              <ZoomOut size={20} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <ZoomIn size={20} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
          <button
            ref={closeRef}
            type="button"
            className={styles.iconButton}
            onClick={() => close()}
            aria-label={labels.close}
            data-testid="lightbox-close-btn"
          >
            <X size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </motion.div>

      <motion.div className={styles.sideNav} style={{ opacity: chrome }}>
        <button
          type="button"
          className={styles.navButton}
          data-side="prev"
          data-testid="lightbox-prev-btn"
          onClick={() => goTo(safeIndex - 1)}
          disabled={safeIndex === 0}
          aria-label={labels.previous}
        >
          <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.navButton}
          data-side="next"
          data-testid="lightbox-next-btn"
          onClick={() => goTo(safeIndex + 1)}
          disabled={safeIndex === images.length - 1}
          aria-label={labels.next}
        >
          <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </motion.div>

      <motion.div className={styles.bottom} style={{ opacity: chrome, height: c.bottom }}>
        <div className={styles.captions}>
          <AnimatePresence initial={false}>
            <motion.div
              key={safeIndex}
              className={styles.caption}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: duration.fast } }}
              transition={
                reduced
                  ? { duration: duration.fast }
                  : { duration: duration.standard, ease: enterEase, delay: 0.04 }
              }
            >
              {image.title ? <p className={styles.captionTitle}>{image.title}</p> : null}
              {image.caption ? <p className={styles.captionText}>{image.caption}</p> : null}
            </motion.div>
          </AnimatePresence>
        </div>
        {images.length > 1 ? (
          <div ref={stripRef} className={styles.thumbStrip} role="group" aria-label={labels.allPhotos}>
            {images.map((item, i) => {
              const dims = dimsOf(i);
              const width = clamp((48 * dims.width) / dims.height, 36, 72);
              return (
                <button
                  key={imageStableKey(item, i)}
                  type="button"
                  data-index={i}
                  className={styles.stripThumb}
                  data-active={i === safeIndex || undefined}
                  style={{ width: i === safeIndex ? width : 36 }}
                  onClick={() => goTo(i)}
                  aria-label={labels.showPhoto(item.title ?? item.alt)}
                  aria-current={i === safeIndex ? "true" : undefined}
                >
                  <ArcImage
                    src={item.src}
                    alt=""
                    width={dims.width}
                    height={dims.height}
                    sizes="80px"
                    draggable={false}
                  />
                </button>
              );
            })}
          </div>
        ) : null}
      </motion.div>
    </div>,
    document.body,
  );
}

type HeroValues = {
  x: MotionValue<number>;
  y: MotionValue<number>;
  scale: MotionValue<number>;
  opacity: MotionValue<number>;
};
type ZoomValues = {
  scale: MotionValue<number>;
  x: MotionValue<number>;
  y: MotionValue<number>;
  radius: MotionValue<string>;
};

function Frame({
  image,
  dims,
  frame,
  active,
  hero,
  zoom,
  imageRef,
  onMeasure,
}: {
  image: LightboxImage;
  dims: ImageDim;
  frame: Rect;
  active: boolean;
  hero: HeroValues | null;
  zoom: ZoomValues | null;
  imageRef?: Ref<HTMLDivElement>;
  onMeasure: (w: number, h: number) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <motion.div
      className={styles.frame}
      style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height, ...(hero ?? {}) }}
    >
      <motion.div
        ref={imageRef}
        className={styles.zoom}
        style={
          zoom
            ? { scale: zoom.scale, x: zoom.x, y: zoom.y, borderRadius: zoom.radius }
            : { borderRadius: RADIUS }
        }
      >
        <ArcImage
          src={image.src}
          alt=""
          width={dims.width}
          height={dims.height}
          sizes={THUMB_SIZES}
          draggable={false}
          className={styles.layer}
        />
        <ArcImage
          src={image.src}
          alt={active ? image.alt : ""}
          width={dims.width}
          height={dims.height}
          sizes="100vw"
          draggable={false}
          className={styles.layer}
          data-loaded={loaded || undefined}
          onLoad={(e) => {
            setLoaded(true);
            const el = e.currentTarget;
            if (el.naturalWidth > 0 && el.naturalHeight > 0) {
              onMeasure(el.naturalWidth, el.naturalHeight);
            }
          }}
          loading={active ? "eager" : "lazy"}
        />
      </motion.div>
    </motion.div>
  );
}

export default LightboxGallery;
