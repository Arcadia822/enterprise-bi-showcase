import { motionTokens } from "../../lib/motion-tokens";
import { DEFAULT_GLOBE_DATASET, type City, type RegionItem, type RevenueGlobeDataset, type Snapshot } from "./globe-data";
import { isLand } from "./globe-land";
import { DEG, clamp, dot, normalize, rubberBand, slerp, smoothstep, springStep, toVec, type Vec } from "./globe-math";

export type Focus = { kind: "city" | "region"; index: number } | null;
export type EngineEvents = {
  hover: (city: number | null) => void;
  focus: (focus: Focus) => void;
  anchor: (city: number | null, x: number, y: number, shown: boolean) => void;
};

type Dots = { x: Float32Array; y: Float32Array; z: Float32Array; land: Uint8Array; count: number; step: number };
type Move = { from: Vec; to: Vec; omega: number; p: number; v: number; zoomFrom: number; zoomTo: number };
type Drag = { id: number; x0: number; y0: number; lon0: number; lat0: number; moved: boolean; touch: boolean; samples: { x: number; y: number; t: number }[] };

const REST_LAT = 26 * DEG;
const LAT_LIMIT = 66 * DEG;
/** Radians per second. The idle camera drifts back and forth across a band of longitudes that keeps headquarters in view. */
const AUTO_SPEED = .07;
const DRIFT_CENTER = 104 * DEG;
const DRIFT_RANGE = 42 * DEG;
// motion: camera and zoom springs drive a physically simulated globe flight in the render loop, far longer than interface motion by design.
const CAMERA = { stiffness: 40, damping: 12.6 };
const ZOOM = { stiffness: 60, damping: 15.5 };
const NIGHT = .52;
const CITY_ZOOM = 1.3;
const REGION_ZOOM = 1.08;
/** Shade levels per dot kind (land, sea); each level is one canvas fill. */
const LEVELS = 8;
const easeEnter = cubicBezier(...motionTokens.ease.enter);

function cubicBezier(p1x: number, p1y: number, p2x: number, p2y: number): (t: number) => number {
  const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx;
  const cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0 || x >= 1) return x;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const err = sx(t) - x;
      const d = dx(t);
      if (Math.abs(err) < 1e-5 || Math.abs(d) < 1e-6) break;
      t = clamp(t - err / d, 0, 1);
    }
    return ((ay * t + by) * t + cy) * t;
  };
}

const dotCache = new Map<number, Dots>();
function buildDots(step: number): Dots {
  const cached = dotCache.get(step);
  if (cached) return cached;
  const xs: number[] = [], ys: number[] = [], zs: number[] = [], land: number[] = [];
  const grid = (spacing: number, keepLand: boolean) => {
    let row = 0;
    for (let lat = -90 + spacing / 2; lat < 90; lat += spacing, row++) {
      const count = Math.max(1, Math.round((360 * Math.cos(lat * DEG)) / spacing));
      for (let k = 0; k < count; k++) {
        const lon = -180 + ((k + (row % 2) * .5) * 360) / count;
        if (isLand(lon, lat) !== keepLand) continue;
        const v = toVec(lat, lon);
        xs.push(v[0]); ys.push(v[1]); zs.push(v[2]); land.push(keepLand ? 1 : 0);
      }
    }
  };
  grid(step, true);
  grid(step * 2.5, false);
  const dots = { x: Float32Array.from(xs), y: Float32Array.from(ys), z: Float32Array.from(zs), land: Uint8Array.from(land), count: xs.length, step };
  dotCache.set(step, dots);
  return dots;
}

/** Resolve any CSS color, including oklch, to an rgb() string the canvas understands everywhere. */
function readColors(host: HTMLElement) {
  const probe = document.createElement("span");
  probe.style.display = "none";
  host.appendChild(probe);
  const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const hostStyle = getComputedStyle(host);
  const fallbackFg = hostStyle.color || "CanvasText";
  const fallbackSurface = hostStyle.backgroundColor && hostStyle.backgroundColor !== "rgba(0, 0, 0, 0)" ? hostStyle.backgroundColor : "Canvas";
  const read = (token: string, fallback: string) => {
    probe.style.color = fallback;
    probe.style.color = `var(${token}, ${fallback})`;
    const value = getComputedStyle(probe).color;
    if (!pixel) return value;
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = fallback;
    pixel.fillStyle = value;
    pixel.fillRect(0, 0, 1, 1);
    const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  };
  const colors = {
    fg: read("--foreground", fallbackFg), muted: read("--text-muted", fallbackFg), secondary: read("--text-secondary", fallbackFg),
    accent: read("--accent", fallbackFg), surface: read("--surface", fallbackSurface), border: read("--border", fallbackFg),
  };
  probe.remove();
  return colors;
}

export class GlobeEngine {
  private ctx: CanvasRenderingContext2D | null;
  private colors = { fg: "", muted: "", secondary: "", accent: "", surface: "", border: "" };
  private font = "sans-serif";
  private dpr = 1; private w = 0; private h = 0; private baseR = 0;
  private dots: Dots | null = null;
  private px = new Float32Array(0); private py = new Float32Array(0); private bucket = new Int8Array(0); private order = new Int32Array(0);
  /** Per-frame bucket buffers, reused so the draw loop allocates nothing. */
  private counts = new Int32Array(LEVELS * 2); private offsets = new Int32Array(LEVELS * 2 + 1); private cursorAt = new Int32Array(LEVELS * 2);
  private cities: City[];
  private regions: RegionItem[];
  private hq: number;
  private n: number;
  private nowSeconds: number;
  private hqVec: Vec;
  private cityVecs: Vec[];
  private regionVecs: Vec[];
  private cityX: Float32Array; private cityY: Float32Array; private cityZ: Float32Array;
  private lon = 96 * DEG; private lat = REST_LAT; private zoom = .92;
  private vLon = -AUTO_SPEED * 6; private vLat = 0; private vZoom = 0; private drift = -1;
  private move: Move | null = null;
  private drag: Drag | null = null;
  private pointer = { x: 0, y: 0, inside: false };
  private hover: number | null = null;
  private peeked: number | null = null;
  private focus: Focus = null;
  private snapshot: Snapshot;
  private last = 0; private raf = 0;
  private onScreen = false; private pageVisible = true; private introStart = -1;
  private cursor = "";
  private observers: { disconnect(): void }[] = [];
  private cleanups: (() => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private host: HTMLElement,
    private reduced: boolean,
    private events: EngineEvents,
    private locale: "zh" | "en" = "zh",
    dataset: RevenueGlobeDataset = DEFAULT_GLOBE_DATASET,
  ) {
    this.ctx = canvas.getContext("2d");
    this.cities = dataset.cities;
    this.regions = dataset.regions;
    this.hq = dataset.hqIndex;
    this.n = this.cities.length;
    this.nowSeconds = dataset.nowSeconds;
    this.cityVecs = this.cities.map(city => toVec(city.lat, city.lon));
    this.hqVec = this.cityVecs[this.hq] ?? [0, 0, 1];
    this.regionVecs = this.regions.map((_, r) => normalize(this.cityVecs.reduce<Vec>((acc, v, i) => {
      const w = this.cities[i].region === r ? this.cities[i].weight : 0;
      return [acc[0] + v[0] * w, acc[1] + v[1] * w, acc[2] + v[2] * w];
    }, [0, 0, 0])));
    this.cityX = new Float32Array(this.n);
    this.cityY = new Float32Array(this.n);
    this.cityZ = new Float32Array(this.n);
    this.snapshot = dataset.snapshotAt(this.nowSeconds);
    if (reduced) { this.lon = 108 * DEG; this.zoom = 1; this.vLon = 0; }
    this.refreshColors();

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(host);
    const intersect = new IntersectionObserver(entries => {
      this.onScreen = entries.some(entry => entry.isIntersecting);
      if (this.onScreen && this.introStart < 0 && !reduced) this.introStart = performance.now() / 1000;
      this.schedule();
    });
    intersect.observe(host);
    const theme = new MutationObserver(() => this.refreshColors());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-palette", "data-accent", "data-theme-mode", "data-theme-preset", "data-contrast"] });
    this.observers.push(resize, intersect, theme);

    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => this.refreshColors();
    scheme.addEventListener("change", onScheme);
    const onVisibility = () => { this.pageVisible = document.visibilityState === "visible"; this.schedule(); };
    document.addEventListener("visibilitychange", onVisibility);
    const down = (event: PointerEvent) => this.pointerDown(event);
    const moveHandler = (event: PointerEvent) => this.pointerMove(event);
    const up = (event: PointerEvent) => this.pointerUp(event, false);
    const cancel = (event: PointerEvent) => this.pointerUp(event, true);
    const leave = () => { this.pointer.inside = false; this.schedule(); };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", moveHandler);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", cancel);
    canvas.addEventListener("pointerleave", leave);
    this.cleanups.push(
      () => scheme.removeEventListener("change", onScheme),
      () => document.removeEventListener("visibilitychange", onVisibility),
      () => { canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", moveHandler); canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", cancel); canvas.removeEventListener("pointerleave", leave); },
    );
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.observers.forEach(observer => observer.disconnect());
    this.cleanups.forEach(cleanup => cleanup());
  }

  // ---- Public controls -------------------------------------------------------------------------------------------

  select(next: Focus) {
    const same = next && this.focus && next.kind === this.focus.kind && next.index === this.focus.index;
    this.focus = same ? null : next;
    this.events.focus(this.focus);
    if (!this.focus) { this.move = null; this.schedule(); return; }
    const target = this.focus.kind === "city" ? this.cityVecs[this.focus.index] : this.regionVecs[this.focus.index];
    const lat = clamp(Math.asin(target[1]), -LAT_LIMIT, LAT_LIMIT);
    const lon = Math.atan2(target[0], target[2]);
    const to: Vec = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
    const zoomTo = this.focus.kind === "city" ? CITY_ZOOM : REGION_ZOOM;
    if (this.reduced) { this.lon = lon; this.lat = lat; this.zoom = zoomTo; this.move = null; this.schedule(); return; }
    const from = this.center();
    const omega = Math.acos(clamp(dot(from, to), -1, 1));
    const carried = this.move ? (this.move.v * this.move.omega) / Math.max(omega, .05) : 0;
    this.move = { from, to, omega, p: 0, v: clamp(carried, 0, 3), zoomFrom: this.zoom, zoomTo };
    this.vLon = 0; this.vLat = 0;
    this.schedule();
  }

  clearFocus() { if (this.focus) this.select(this.focus); }

  /** Highlight a city from outside the canvas, for example while its row in the panel has focus. */
  peek(city: number | null) { this.peeked = city; this.schedule(); }

  nudge(dx: number, dy: number) {
    this.move = null;
    if (this.reduced) { this.lon += dx * .18; this.lat = clamp(this.lat + dy * .14, -LAT_LIMIT, LAT_LIMIT); }
    else { this.vLon += dx * 1.1; this.vLat += dy * .8; }
    this.schedule();
  }

  // ---- Setup -----------------------------------------------------------------------------------------------------

  private refreshColors() {
    this.colors = readColors(this.host);
    this.font = getComputedStyle(this.host).fontFamily || "sans-serif";
    this.schedule();
  }

  private resize() {
    const rect = this.host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = rect.width; this.h = rect.height;
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    this.baseR = Math.min(rect.width, rect.height) * .41;
    // Keep land dots about 5.4px apart on screen whatever the globe's size.
    const step = Math.round(clamp(5.4 / (this.baseR * DEG), 1.2, 2.8) * 10) / 10;
    if (!this.dots || this.dots.step !== step) {
      this.dots = buildDots(step);
      this.px = new Float32Array(this.dots.count);
      this.py = new Float32Array(this.dots.count);
      this.bucket = new Int8Array(this.dots.count);
      this.order = new Int32Array(this.dots.count);
    }
    this.schedule(true);
  }

  private get running() { return this.onScreen && this.pageVisible; }

  /** Run the loop while on screen. With reduced motion, draw a single frame whenever something changes. */
  private schedule(force = false) {
    if (this.raf) return;
    if (!this.running && !force) return;
    this.raf = requestAnimationFrame(now => { this.raf = 0; this.frame(now); });
  }

  private center(): Vec { return [Math.cos(this.lat) * Math.sin(this.lon), Math.sin(this.lat), Math.cos(this.lat) * Math.cos(this.lon)]; }

  // ---- Pointer ---------------------------------------------------------------------------------------------------

  private local(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private pointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const { x, y } = this.local(event);
    this.canvas.setPointerCapture(event.pointerId);
    this.drag = { id: event.pointerId, x0: x, y0: y, lon0: this.lon, lat0: this.lat, moved: false, touch: event.pointerType !== "mouse", samples: [{ x, y, t: event.timeStamp }] };
  }

  private pointerMove(event: PointerEvent) {
    const { x, y } = this.local(event);
    this.pointer = { x, y, inside: event.pointerType === "mouse" };
    const drag = this.drag;
    if (drag && drag.id === event.pointerId) {
      const dx = x - drag.x0, dy = drag.touch ? 0 : y - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        drag.x0 = x; drag.y0 = drag.touch ? drag.y0 : y; drag.lon0 = this.lon; drag.lat0 = this.lat;
        this.move = null;
      }
      if (drag.moved) {
        const r = this.baseR * this.zoom;
        this.lon = drag.lon0 - (x - drag.x0) / r;
        const raw = drag.lat0 + (drag.touch ? 0 : (y - drag.y0) / r);
        const over = Math.abs(raw) - LAT_LIMIT;
        this.lat = over > 0 ? Math.sign(raw) * (LAT_LIMIT + rubberBand(over, .45)) : raw;
        this.vLon = 0; this.vLat = 0;
      }
      drag.samples.push({ x, y, t: event.timeStamp });
      while (drag.samples.length > 2 && event.timeStamp - drag.samples[0].t > 90) drag.samples.shift();
    }
    this.schedule();
  }

  private pointerUp(event: PointerEvent, cancelled: boolean) {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    this.drag = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    if (cancelled) return;
    if (!drag.moved) { this.click(this.local(event)); return; }
    if (this.reduced) return;
    const first = drag.samples[0], last = drag.samples[drag.samples.length - 1];
    const dt = Math.max(16, last.t - first.t) / 1000;
    const r = this.baseR * this.zoom;
    this.vLon = clamp(-(last.x - first.x) / dt / r, -7, 7);
    this.vLat = drag.touch ? 0 : clamp((last.y - first.y) / dt / r, -5, 5);
    this.schedule();
  }

  private hitCity(x: number, y: number, radius: number) {
    let best: number | null = null, bestDistance = radius;
    for (let i = 0; i < this.n; i++) {
      if (this.cityZ[i] <= .05) continue;
      const distance = Math.hypot(this.cityX[i] - x, this.cityY[i] - y);
      if (distance < bestDistance) { best = i; bestDistance = distance; }
    }
    return best;
  }

  private click({ x, y }: { x: number; y: number }) {
    const city = this.hitCity(x, y, 18);
    if (city !== null) { this.select({ kind: "city", index: city }); return; }
    const r = this.baseR * this.zoom;
    const vx = (x - this.w / 2) / r, vy = (this.h / 2 - y) / r;
    if (vx * vx + vy * vy >= 1) { this.clearFocus(); return; }
    // Unproject the click, then pick the region of the nearest customer city.
    const vz = Math.sqrt(1 - vx * vx - vy * vy);
    const sinLat = Math.sin(this.lat), cosLat = Math.cos(this.lat), sinLon = Math.sin(this.lon), cosLon = Math.cos(this.lon);
    const wy = vy * cosLat + vz * sinLat;
    const z1 = -vy * sinLat + vz * cosLat;
    const point: Vec = [vx * cosLon + z1 * sinLon, wy, -vx * sinLon + z1 * cosLon];
    let nearest = 0, best = -2;
    this.cityVecs.forEach((v, i) => { const d = dot(v, point); if (d > best) { best = d; nearest = i; } });
    this.select({ kind: "region", index: this.cities[nearest].region });
  }

  // ---- Camera & Frame Loop ---------------------------------------------------------------------------------------

  private updateCamera(dt: number, real: number) {
    if (this.drag?.moved) return;
    if (this.move) {
      const move = this.move;
      [move.p, move.v] = springStep(move.p, move.v, 1, CAMERA.stiffness, CAMERA.damping, dt);
      const p = clamp(move.p, 0, 1.02);
      const c = slerp(move.from, move.to, p, move.omega);
      this.lat = Math.asin(clamp(c[1], -1, 1));
      this.lon = Math.atan2(c[0], c[2]);
      // Pull back a little mid-flight on long moves, like a camera clearing the horizon.
      this.zoom = move.zoomFrom + (move.zoomTo - move.zoomFrom) * p - Math.sin(Math.PI * clamp(p, 0, 1)) * .16 * (move.omega / Math.PI);
      if (Math.abs(move.p - 1) < 5e-4 && Math.abs(move.v) < 5e-3) this.move = null;
      return;
    }
    const intro = this.introStart < 0 ? 0 : 1 - smoothstep(0, 1.6, real - this.introStart);
    const offset = Math.atan2(Math.sin(this.lon - DRIFT_CENTER), Math.cos(this.lon - DRIFT_CENTER));
    if (offset < -DRIFT_RANGE) this.drift = 1;
    else if (offset > DRIFT_RANGE) this.drift = -1;
    const target = this.reduced || this.focus ? 0 : AUTO_SPEED * this.drift * (1 + intro * 5);
    this.vLon += (target - this.vLon) * (1 - Math.exp(-dt / (intro > 0 ? .5 : 1.4)));
    this.lon += this.vLon * dt;
    const restLat = this.focus ? clamp(this.lat, -LAT_LIMIT, LAT_LIMIT) : REST_LAT;
    [this.lat, this.vLat] = springStep(this.lat, this.vLat, restLat, 9, 6, dt);
    const zoomTarget = this.focus ? (this.focus.kind === "city" ? CITY_ZOOM : REGION_ZOOM) : 1;
    [this.zoom, this.vZoom] = springStep(this.zoom, this.vZoom, zoomTarget, ZOOM.stiffness, ZOOM.damping, dt);
    if (this.reduced) { this.zoom = zoomTarget; this.vZoom = 0; this.vLat = 0; }
  }

  // ---- Frame -----------------------------------------------------------------------------------------------------

  private frame(now: number) {
    const real = now / 1000;
    const dt = this.last ? clamp((now - this.last) / 1000, 0, .05) : 1 / 60;
    this.last = now;
    this.updateCamera(dt, real);
    this.draw(real);
    this.updateHover();
    if (this.reduced) { this.last = 0; return; }
    if (this.running) this.schedule(); else this.last = 0;
  }

  private updateHover() {
    const next = this.pointer.inside && !this.drag?.moved ? this.hitCity(this.pointer.x, this.pointer.y, 14) : null;
    if (next !== this.hover) { this.hover = next; this.events.hover(next); }
    const cursor = this.drag?.moved ? "grabbing" : next !== null ? "pointer" : "grab";
    if (cursor !== this.cursor) { this.cursor = cursor; this.canvas.style.cursor = cursor; }
    const shown = this.hover ?? this.peeked ?? (this.focus?.kind === "city" ? this.focus.index : null);
    if (shown === null) this.events.anchor(null, 0, 0, false);
    else this.events.anchor(shown, this.cityX[shown], this.cityY[shown], this.cityZ[shown] > .08);
  }

  private draw(real: number) {
    const ctx = this.ctx;
    const dots = this.dots;
    if (!ctx || !dots || !this.w) return;
    const { fg, accent, surface, border, secondary } = this.colors;
    const w = this.w, h = this.h, cx = w / 2, cy = h / 2, r = this.baseR * this.zoom;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = 1;

    const sinLat = Math.sin(this.lat), cosLat = Math.cos(this.lat), sinLon = Math.sin(this.lon), cosLon = Math.cos(this.lon);
    const project = (x: number, y: number, z: number, out: number[]) => {
      const x1 = x * cosLon - z * sinLon;
      const z1 = x * sinLon + z * cosLon;
      out[0] = cx + r * x1;
      out[1] = cy - r * (y * cosLat - z1 * sinLat);
      out[2] = y * sinLat + z1 * cosLat;
      out[3] = x1 * x1 + (y * cosLat - z1 * sinLat) ** 2;
      return out;
    };
    const p: number[] = [0, 0, 0, 0];

    // The sphere: a faint disc and a hairline limb give the dots something to sit on.
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = fg;
    ctx.globalAlpha = .028;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Dots, depth-shaded toward the limb and dimmed on the night side. Bucketed so each shade is one fill.
    const sunLon = (12 - this.nowSeconds / 3600) * 15 * DEG;
    const sunX = Math.sin(sunLon), sunZ = Math.cos(sunLon);
    const intro = this.introStart < 0 ? (this.reduced ? 1 : 0) : easeEnter(clamp((real - this.introStart) / 1.5, 0, 1));
    const reveal = intro * (Math.PI / 2 + .5);
    const counts = this.counts;
    counts.fill(0);
    const { x: dx, y: dy, z: dz, land, count } = dots;
    for (let i = 0; i < count; i++) {
      const x1 = dx[i] * cosLon - dz[i] * sinLon;
      const z1 = dx[i] * sinLon + dz[i] * cosLon;
      const vz = dy[i] * sinLat + z1 * cosLat;
      if (vz <= 0) { this.bucket[i] = -1; continue; }
      let shade = .16 + .84 * Math.pow(vz, .65);
      const light = smoothstep(-.12, .16, dx[i] * sunX + dz[i] * sunZ);
      shade *= NIGHT + (1 - NIGHT) * light;
      if (intro < 1) shade *= smoothstep(reveal, reveal - .45, Math.acos(Math.min(1, vz)));
      if (shade < .02) { this.bucket[i] = -1; continue; }
      const b = Math.min(LEVELS - 1, Math.floor(shade * LEVELS)) + (land[i] ? 0 : LEVELS);
      this.bucket[i] = b;
      this.px[i] = cx + r * x1;
      this.py[i] = cy - r * (dy[i] * cosLat - z1 * sinLat);
      counts[b]++;
    }
    const offsets = this.offsets;
    for (let b = 0; b < LEVELS * 2; b++) offsets[b + 1] = offsets[b] + counts[b];
    const cursor = this.cursorAt;
    cursor.set(offsets.subarray(0, LEVELS * 2));
    for (let i = 0; i < count; i++) { const b = this.bucket[i]; if (b >= 0) this.order[cursor[b]++] = i; }
    const spacing = dots.step * DEG * r;
    const landR = clamp(spacing * .2, .75, 1.6);
    const seaR = clamp(spacing * .12, .5, .9);
    ctx.fillStyle = fg;
    for (let b = 0; b < LEVELS * 2; b++) {
      if (offsets[b] === offsets[b + 1]) continue;
      const isLandBucket = b < LEVELS;
      const shade = ((b % LEVELS) + .5) / LEVELS;
      ctx.globalAlpha = shade * (isLandBucket ? .6 : .22);
      ctx.beginPath();
      const radius = isLandBucket ? landR * (.7 + .3 * shade) : seaR;
      for (let k = offsets[b]; k < offsets[b + 1]; k++) {
        const i = this.order[k];
        if (isLandBucket) { ctx.moveTo(this.px[i] + radius, this.py[i]); ctx.arc(this.px[i], this.py[i], radius, 0, Math.PI * 2); }
        else ctx.rect(this.px[i] - radius, this.py[i] - radius, radius * 2, radius * 2);
      }
      ctx.fill();
    }

    // Cities, sized by revenue so far today.
    const focus = this.focus;
    const hq = this.hq;
    const n = this.n;
    const cities = this.cities;
    const inFocus = (city: number) => !focus || (focus.kind === "city" ? focus.index === city || city === hq : cities[city].region === focus.index || city === hq);
    let maxRevenue = 1;
    for (let i = 0; i < n; i++) maxRevenue = Math.max(maxRevenue, this.snapshot.cityRevenue[i]);
    for (let i = 0; i < n; i++) {
      const v = this.cityVecs[i];
      project(v[0], v[1], v[2], p);
      this.cityX[i] = p[0]; this.cityY[i] = p[1]; this.cityZ[i] = p[2];
      if (p[2] <= 0 || i === hq) continue;
      const size = 1.3 + 2.1 * Math.sqrt(Math.max(0, this.snapshot.cityRevenue[i]) / maxRevenue);
      ctx.globalAlpha = (.25 + .75 * p[2]) * (inFocus(i) ? .72 : .25) * Math.min(1, intro * 1.4);
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(p[0], p[1], size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Steady summary great-circle collection corridors from regional hubs into headquarters.
    const sample: number[] = [0, 0, 0, 0];
    /**
     * Depth of a projected point from 0 (hidden) to 4 (in front). Points behind the sphere are hidden inside its
     * silhouette and fade out with depth outside it, so arcs rise over the horizon instead of popping in.
     */
    const depth = (point: number[]) => point[2] >= 0 ? 4 : point[3] > 1 ? Math.round(smoothstep(-.4, 0, point[2]) * 4) : 0;
    const drawPath = (from: Vec, omega: number, lift: number, alpha: number) => {
      const steps = 48;
      const sinO = Math.sin(omega);
      if (Math.abs(sinO) < 1e-4) return;
      let prevX = 0, prevY = 0, prevLevel = 0, openLevel = 0;
      for (let k = 0; k <= steps; k++) {
        const s = k / steps;
        const wa = Math.sin((1 - s) * omega) / sinO, wb = Math.sin(s * omega) / sinO;
        const height = 1 + lift * Math.sin(Math.PI * s);
        project((from[0] * wa + this.hqVec[0] * wb) * height, (from[1] * wa + this.hqVec[1] * wb) * height, (from[2] * wa + this.hqVec[2] * wb) * height, sample);
        const level = depth(sample);
        const segment = k ? Math.min(level, prevLevel) : 0;
        if (segment !== openLevel) {
          if (openLevel) ctx.stroke();
          if (segment) { ctx.globalAlpha = (alpha * segment) / 4; ctx.beginPath(); ctx.moveTo(prevX, prevY); }
          openLevel = segment;
        }
        if (openLevel) ctx.lineTo(sample[0], sample[1]);
        prevX = sample[0]; prevY = sample[1]; prevLevel = level;
      }
      if (openLevel) ctx.stroke();
    };
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const arcReveal = Math.min(1, intro * 1.25);
    for (let i = 0; i < n; i++) {
      if (i === hq) continue;
      const rev = this.snapshot.cityRevenue[i];
      if (rev <= 0) continue;
      const from = this.cityVecs[i];
      const omega = Math.acos(clamp(dot(from, this.hqVec), -1, 1));
      const reach = omega / Math.PI;
      const lift = .04 + reach * .24;
      const ratio = Math.sqrt(rev / maxRevenue);
      const width = 1.1 + ratio * 1.8;
      const dim = inFocus(i) ? 1 : .2;
      // Ground track on sphere surface
      ctx.strokeStyle = fg;
      ctx.lineWidth = 1;
      drawPath(from, omega, 0, .08 * dim * arcReveal);
      // Elevated summary flow corridor
      ctx.strokeStyle = accent;
      ctx.lineWidth = width;
      drawPath(from, omega, lift, .72 * dim * arcReveal);
    }

    // Headquarters, where every arc lands.
    const hqZ = this.cityZ[hq];
    if (hqZ > 0) {
      const x = this.cityX[hq], y = this.cityY[hq];
      const alpha = (.35 + .65 * hqZ) * Math.min(1, intro * 1.4);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = surface;
      ctx.beginPath(); ctx.arc(x, y, 5.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(x, y, 3.6, 0, Math.PI * 2); ctx.fill();
      const hqLabel = this.locale === "zh" ? cities[hq].nameZh : cities[hq].name;
      this.label(hqLabel, x + 10, y + 4, alpha, secondary, surface, 400);
    }

    // Labels for the selection and the pointer.
    const labelled = new Set<number>();
    const placed: number[][] = [];
    if (focus?.kind === "city") labelled.add(focus.index);
    if (focus?.kind === "region") {
      const revenue = this.snapshot.cityRevenue;
      cities.map((_, i) => i).filter(i => cities[i].region === focus.index && i !== hq).sort((a, b) => revenue[b] - revenue[a]).slice(0, 3).forEach(i => labelled.add(i));
    }
    if (this.hover !== null) labelled.add(this.hover);
    if (this.peeked !== null) labelled.add(this.peeked);
    for (const i of labelled) {
      const z = this.cityZ[i];
      if (z <= .08 || i === hq) continue;
      const x = this.cityX[i], y = this.cityY[i];
      const strong = focus?.kind === "city" && focus.index === i;
      ctx.globalAlpha = .4 + .6 * z;
      ctx.strokeStyle = strong ? accent : fg;
      ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.arc(x, y, 7.5, 0, Math.PI * 2); ctx.stroke();
      if (this.hover === i || this.peeked === i || strong) continue;
      // Skip a label that would collide with one already placed; its ring still marks the city.
      const cityLabelText = this.locale === "zh" ? cities[i].nameZh : cities[i].name;
      const box = [x + 9, y - 9, x + 15 + cityLabelText.length * 8.2, y + 8];
      if (placed.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) continue;
      placed.push(box);
      this.label(cityLabelText, x + 11, y + 4, .4 + .6 * z, fg, surface, 500);
    }
    ctx.globalAlpha = 1;
  }

  private label(text: string, x: number, y: number, alpha: number, color: string, halo: string, weight: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.font = `${weight} 12px ${this.font}`;
    ctx.globalAlpha = alpha;
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = halo;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
}
