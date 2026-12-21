"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, LayoutGroup, animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import {
  ArrowLeftRight, Boxes, CalendarDays, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleDollarSign, Download,
  Globe, GripVertical, MapPin, Package, Percent, Store, Table2, Users, X, Building2, Hash,
} from "lucide-react";
import { Button } from "../../button/button";
import { EmptyState } from "../../empty-state/empty-state";
import { motionTokens } from "../../lib/motion-tokens";
import { ScrollArea } from "../../scroll-area/scroll-area";
import { ScrollThumb } from "../../scroll-area/scroll-thumb";
import {
  computePivot, emptyLayout, formatCell, getAggLabel, getDefaultMeasureAgg, getMeasureAggs, pivotFields, pivotOrders, pivotToCsv, starterLayout, valueLabel,
  type Agg, type FieldKind, type Lane, type PivotChip, type PivotExclusions, type PivotField, type PivotLayout, type PivotLocale, type PivotRecord, type PivotResult, type RowNode, type ValueSpec,
} from "./pivot-builder-data";
import styles from "./pivot-builder.module.css";

export type { Agg, Lane, PivotChip, PivotExclusions, PivotField, PivotLayout, PivotLocale, PivotRecord } from "./pivot-builder-data";

export interface PivotFilterLaneRenderState {
  readonly isDragOver: boolean;
  readonly canAcceptDrag: boolean;
}

export interface PivotBuilderProps {
  /** Flat records to aggregate. Defaults to sample records when omitted. */
  records?: readonly PivotRecord[];
  /** Dimensions and measures offered in the field list. */
  fields?: readonly PivotField[];
  /** Controlled layout. When omitted, PivotBuilder manages layout internally from defaultLayout. */
  layout?: PivotLayout;
  /** Layout the pivot opens with. Pass `{ filters: [], columns: [], rows: [], values: [] }` to start empty. */
  defaultLayout?: PivotLayout;
  /** Controlled filter exclusions keyed by field id. */
  exclusions?: PivotExclusions;
  /** Values hidden by the filters lane, keyed by field id. */
  defaultExclusions?: PivotExclusions;
  /** Starter layout applied when the blank-canvas starter CTA is clicked. */
  starterLayout?: PivotLayout;
  /** Custom handler invoked when the blank-canvas starter CTA is clicked. */
  onStarterLayout?: () => void;
  /** Override label for the implicit record-count column when no explicit value is placed. */
  implicitCountLabel?: string;
  title?: string;
  description?: string;
  /** Name of the exported file. */
  fileName?: string;
  /** UI language for PivotBuilder labels, menus, empty states, and totals. */
  locale?: PivotLocale;
  /** Mask currency values for privacy mode. */
  masked?: boolean;
  /** Called after every committed change to the lanes, aggregations, or heat shading. */
  onLayoutChange?: (layout: PivotLayout) => void;
  /** Called whenever filter exclusions change. */
  onExclusionsChange?: (next: PivotExclusions) => void;
  /** Custom filter zone renderer inside the filters lane while preserving field drag-and-drop. */
  renderFilterLane?: (state: PivotFilterLaneRenderState) => ReactNode;
  /** Controls which fields can be dragged or placed into the unified filters lane. */
  acceptsFilterField?: (field: PivotField) => boolean;
  /** Invoked when a field is dragged or placed into the unified filters lane. */
  onFilterFieldDrop?: (field: PivotField) => void;
  /** Unfiltered total record count when filtering is performed externally. */
  totalRecordCount?: number;
  /** Indicates external filter conditions are currently active. */
  hasActiveFilters?: boolean;
  /** Invoked when clearing all filters from the empty state or Clear action. */
  onClearFilters?: () => void;
  /** Field IDs with active external filters, used for sidebar indicators. */
  activeFilterFieldIds?: ReadonlySet<string>;
  /** Lock the builder workspace to its parent container height with independent left/right ScrollArea panes. */
  viewportLocked?: boolean;
  className?: string;
}

const { spring, duration, ease } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];
const exitEase = [...ease.exit] as [number, number, number, number];
const standardEase = [...ease.standard] as [number, number, number, number];
const settle = spring.smooth;

const LANE_DEFS: { id: Lane; accepts: FieldKind }[] = [
  { id: "filters", accepts: "dimension" },
  { id: "columns", accepts: "dimension" },
  { id: "rows", accepts: "dimension" },
  { id: "values", accepts: "measure" },
];

function getPivotCopy(locale: PivotLocale, implicitCountLabel?: string) {
  const isZh = locale === "zh";
  const lanesMeta: Record<Lane, { label: string; hint: string; short: string }> = isZh
    ? {
        filters: { label: "筛选", hint: "拖入维度字段进行筛选", short: "筛选" },
        columns: { label: "列维度", hint: "拖入维度字段", short: "列" },
        rows: { label: "行维度", hint: "拖入维度字段", short: "行" },
        values: { label: "指标值", hint: "拖入指标字段", short: "指标" },
      }
    : {
        filters: { label: "Filters", hint: "Drop a dimension to filter", short: "Filters" },
        columns: { label: "Columns", hint: "Drop a dimension", short: "Columns" },
        rows: { label: "Rows", hint: "Drop a dimension", short: "Rows" },
        values: { label: "Values", hint: "Drop a measure", short: "Values" },
      };

  return {
    isZh,
    lanesMeta,
    fieldsHeading: isZh ? "字段列表" : "Fields",
    dimensions: isZh ? "维度" : "Dimensions",
    measures: isZh ? "指标" : "Measures",
    tip: isZh ? "将字段拖入上方区域，或按 Enter 键快速放置。" : "Drag a field into a well, or press Enter on it to place it.",
    swap: isZh ? "行列互换" : "Swap",
    swapAria: isZh ? "互换行列" : "Swap rows and columns",
    clear: isZh ? "清空" : "Clear",
    exportCsv: isZh ? "导出 CSV" : "Export CSV",
    exported: isZh ? "已导出" : "Exported",
    summarizeBy: isZh ? "汇总方式" : "Summarize by",
    heatShading: isZh ? "热力着色" : "Heat shading",
    showField: (fieldLabel: string) => (isZh ? `筛选 ${fieldLabel}` : `Show ${fieldLabel.toLowerCase()}`),
    showAll: isZh ? "全部显示" : "Show all",
    moveLeft: isZh ? "左移" : "Move left",
    moveRight: isZh ? "右移" : "Move right",
    moveToLane: (lane: Lane) => (isZh ? `移至${lanesMeta[lane].label}` : `Move to ${lanesMeta[lane].label.toLowerCase()}`),
    remove: isZh ? "移除" : "Remove",
    addToValuesAs: isZh ? "添加为指标" : "Add to values as",
    addToFilters: isZh ? "添加到筛选" : "Add to filters",
    removeFromValues: isZh ? "从指标移除" : "Remove from values",
    moveTo: isZh ? "移至" : "Move to",
    addTo: isZh ? "添加到" : "Add to",
    removeFromPivot: isZh ? "从透视表移除" : "Remove from pivot",
    optionsLabel: (fieldLabel: string) => (isZh ? `${fieldLabel}选项` : `${fieldLabel} options`),
    placeFieldTitle: (fieldLabel: string) => (isZh ? `放置 ${fieldLabel}` : `Place ${fieldLabel}`),
    fieldAria: (fieldLabel: string, status: string) =>
      isZh ? `${fieldLabel}${status ? `（${status}）` : ""}。放置字段` : `${fieldLabel}${status ? `, in ${status.toLowerCase()}` : ""}. Place field`,
    chipAria: (fieldLabel: string, meta: string | null, heat: boolean) =>
      isZh
        ? `${fieldLabel}${meta ? `，${meta}` : ""}${heat ? "，已开启热力着色" : ""}。选项`
        : `${fieldLabel}${meta ? `, ${meta}` : ""}${heat ? ", heat shading" : ""}. Options`,
    all: isZh ? "全部" : "All",
    ofTotal: (shown: number, total: number) => (isZh ? `${shown} / ${total}` : `${shown} of ${total}`),
    valuesCount: (uses: number) =>
      isZh ? (uses > 1 ? `指标 ×${uses}` : "指标") : uses > 1 ? `Values ×${uses}` : "Values",
    pivotTableAria: isZh ? "数据透视表" : "Pivot table",
    pivotScrollAria: isZh ? "数据透视表（可滚动）" : "Pivot table, scrollable",
    resultAria: isZh ? "透视结果" : "Result",
    expandAllRows: isZh ? "展开全部行" : "Expand all rows",
    collapseAllRows: isZh ? "折叠全部行" : "Collapse all rows",
    orders: implicitCountLabel ?? (isZh ? "记录数" : "Records"),
    noOrders: isZh ? "无记录" : "No records",
    grandTotal: isZh ? "总计" : "Grand total",
    total: isZh ? "合计" : "Total",
    emptyTitle: isZh ? "拖入字段以构建透视表" : "Place a field to build the pivot",
    emptyDesc: isZh
      ? "将维度拖入行或列，将指标拖入值区域，系统将自动计算小计与总计。"
      : "Drag a dimension into Rows or Columns and a measure into Values. Subtotals and a grand total appear as you go.",
    useStarter: isZh ? "使用默认布局" : "Use starter layout",
    noMatchTitle: isZh ? "当前筛选条件下无匹配记录" : "No records match these filters",
    noMatchDesc: isZh
      ? "当前筛选条件隐藏了全部成员，请至少保留一项。"
      : "Every value of a filter is hidden. Show at least one to bring the numbers back.",
    showAllValues: isZh ? "显示全部值" : "Show all values",
    recordCount: (filtered: number, total: number) =>
      isZh
        ? filtered === total
          ? `${total.toLocaleString("zh-CN")} 条记录`
          : `已筛选 ${filtered.toLocaleString("zh-CN")} / ${total.toLocaleString("zh-CN")} 条记录`
        : filtered === total
          ? `${total.toLocaleString("en-US")} records`
          : `${filtered.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} records`,
    low: isZh ? "低" : "Low",
    high: isZh ? "高" : "High",
    swapped: isZh ? "已互换行列" : "Rows and columns swapped",
    cleared: isZh ? "已清空透视表" : "Pivot cleared",
    starterPlaced: isZh ? "已恢复默认布局" : "Starter layout placed",
    addedTo: (f: string, l: Lane) => (isZh ? `已将 ${f} 添加到${lanesMeta[l].label}` : `${f} added to ${lanesMeta[l].label.toLowerCase()}`),
    movedTo: (f: string, l: Lane) => (isZh ? `已将 ${f} 移至${lanesMeta[l].label}` : `${f} moved to ${lanesMeta[l].label.toLowerCase()}`),
    shiftedTo: (f: string, pos: number, l: Lane) =>
      isZh ? `已将 ${f} 移至${lanesMeta[l].label}第 ${pos} 位` : `${f} moved to position ${pos} in ${lanesMeta[l].label.toLowerCase()}`,
    removed: (f: string) => (isZh ? `已移除 ${f}` : `${f} removed`),
    exportedFile: (file: string) => (isZh ? `已导出 ${file}` : `Exported ${file}`),
    aggChanged: (f: string, agg: Agg) =>
      isZh ? `${f} 已切换为${getAggLabel(agg, "zh")}` : `${f} shows ${getAggLabel(agg, "en").toLowerCase()}`,
    heatChanged: (f: string, on: boolean) =>
      isZh ? `${f} 热力着色已${on ? "开启" : "关闭"}` : `Heat shading ${on ? "on" : "off"} for ${f}`,
  };
}

const ICONS: Record<string, typeof Globe> = {
  region: Globe, country: MapPin, channel: Store, category: Package, segment: Building2, quarter: CalendarDays,
  revenue: CircleDollarSign, units: Boxes, discount: Percent, customer: Users,
};
function FieldIcon({ id, kind, size = 16 }: { id: string; kind: FieldKind; size?: number }) {
  const Icon = ICONS[id] ?? (kind === "measure" ? Hash : Table2);
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

/* Layout helpers */

const laneOf = (layout: PivotLayout, id: string): Lane | null => LANE_DEFS.find(l => layout[l.id].some(c => c.id === id))?.id ?? null;
const laneOfField = (layout: PivotLayout, field: string): Lane | null => (["filters", "columns", "rows"] as Lane[]).find(l => layout[l].some(c => c.field === field)) ?? null;
function without(layout: PivotLayout, id: string): PivotLayout {
  const lane = laneOf(layout, id);
  return lane ? { ...layout, [lane]: layout[lane].filter(c => c.id !== id) } : layout;
}
function insert(layout: PivotLayout, lane: Lane, index: number, chip: PivotChip): PivotLayout {
  const list = [...layout[lane]];
  list.splice(Math.max(0, Math.min(index, list.length)), 0, chip);
  return { ...layout, [lane]: list };
}
function patch(layout: PivotLayout, id: string, change: Partial<PivotChip>): PivotLayout {
  const lane = laneOf(layout, id);
  return lane ? { ...layout, [lane]: layout[lane].map(c => (c.id === id ? { ...c, ...change } : c)) } : layout;
}

type DragInfo = { chip: PivotChip; kind: FieldKind; from: Lane | null; startedFromSidebar: boolean; target: Lane | null; index: number; remove: boolean; invalid: boolean; settling: boolean };
type Press = { pointerId: number; sx: number; sy: number; ox: number; oy: number; el: HTMLElement; chip: PivotChip; kind: FieldKind; from: Lane | null; startedFromSidebar: boolean; menuId: string; started: boolean; cleanup: () => void };

function preview(layout: PivotLayout, drag: DragInfo, unifiedFilterMode: boolean): PivotLayout {
  if (unifiedFilterMode && drag.target === "filters") {
    if (drag.startedFromSidebar) return layout;
    return drag.from ? without(layout, drag.chip.id) : layout;
  }
  if (drag.target) return insert(without(layout, drag.chip.id), drag.target, drag.index, drag.chip);
  if (drag.remove) return without(layout, drag.chip.id);
  return layout;
}

/** Where a pointer lands in a wrapping row of chips, measured from layout offsets so gliding neighbours never feed back into the index. */
function insertIndex(lane: HTMLElement, px: number, py: number, dragId: string): number {
  const list = lane.querySelector<HTMLElement>("[data-chips]");
  if (!list) return 0;
  const items = [...list.querySelectorAll<HTMLElement>("[data-chip]")].filter(n => n.dataset.chip !== dragId);
  if (!items.length) return 0;
  const base = list.getBoundingClientRect();
  const boxes = items.map(n => ({ left: base.left + n.offsetLeft, top: base.top + n.offsetTop, w: n.offsetWidth, h: n.offsetHeight }));
  let line = boxes[0].top, best = Infinity;
  for (const b of boxes) { const d = Math.abs(py - (b.top + b.h / 2)); if (d < best) { best = d; line = b.top; } }
  return boxes.filter(b => b.top < line - 2).length + boxes.filter(b => Math.abs(b.top - line) <= 2 && px > b.left + b.w / 2).length;
}

/* Table */

function Value({ value, spec, heat, shaded, reduce, locale, masked, noOrdersLabel }: { value: number; spec: ValueSpec; heat: number | null; shaded: boolean; reduce: boolean; locale: PivotLocale; masked?: boolean; noOrdersLabel: string }) {
  const text = formatCell(value, spec, locale, masked);
  const [first] = useState(text);
  const isMoneyMeasure =
    masked &&
    spec.agg !== "count" &&
    spec.agg !== "distinct" &&
    spec.agg !== "percent" &&
    (spec.field.format === "currency" || spec.field.format === "number");
  return <>
    <span className={styles.heat} style={{ opacity: heat === null || !shaded ? 0 : .08 + heat * .92 }} aria-hidden="true" />
    <motion.span key={text} className={styles.value} data-pii={isMoneyMeasure ? "money" : undefined} initial={reduce || text === first ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: duration.standard, ease: enterEase }}>
      {text || <span className={styles.srOnly}>{noOrdersLabel}</span>}
    </motion.span>
  </>;
}

function Cells({ cells, result, row, reduce, heatRow, locale, masked, noOrdersLabel }: { cells: number[]; result: PivotResult; row: string; reduce: boolean; heatRow: boolean; locale: PivotLocale; masked?: boolean; noOrdersLabel: string }) {
  const { cols, values, range, colFields } = result;
  return <>{cols.map((col, ci) => values.map((spec, vi) => {
    const value = cells[ci * values.length + vi];
    const leafCol = col.kind === "leaf" || !colFields.length;
    const r = range[vi];
    // Only the most detailed cells carry heat; subtotals and totals stay plain so the scale reads.
    const shaded = spec.heat && heatRow && leafCol && Number.isFinite(value);
    const heat = !spec.heat ? null : !shaded ? 0 : r.max > r.min ? (value - r.min) / (r.max - r.min) : 1;
    return <div key={`${row}-${col.key}-${spec.id}`} role="cell" className={styles.cell} data-total={col.kind !== "leaf" && colFields.length ? "" : undefined} data-first-total={col.kind === "total" && vi === 0 && colFields.length ? "" : undefined}>
      <Value value={value} spec={spec} heat={heat} shaded={!!shaded} reduce={reduce} locale={locale} masked={masked} noOrdersLabel={noOrdersLabel} />
    </div>;
  }))}</>;
}

function PivotTable({ result, collapsed, onToggle, onToggleAll, reduce, locale, masked, copy }: { result: PivotResult; collapsed: string[]; onToggle: (node: RowNode) => void; onToggleAll: () => void; reduce: boolean; locale: PivotLocale; masked?: boolean; copy: ReturnType<typeof getPivotCopy> }) {
  const { rowFields, colFields, values, cols, headers, measureRow, tree, total } = result;
  const closed = new Set(collapsed);
  const visible: RowNode[] = [];
  const walk = (nodes: RowNode[]) => nodes.forEach(n => { visible.push(n); if (!n.leaf && !closed.has(n.key)) walk(n.children); });
  walk(tree);
  const n = cols.length * values.length;
  const grid = { gridTemplateColumns: `minmax(var(--first), 1.3fr) repeat(${n}, minmax(var(--col), 1fr))` } as CSSProperties;
  const structure = [rowFields.map(f => f.id).join(","), cols.map(c => c.key).join(","), values.map(v => v.id).join(",")].join("|");
  const nested = rowFields.length > 1;
  const anyClosed = tree.some(node => closed.has(node.key));
  const rowLabel = rowFields.map(f => f.label).join(" / ");
  const showMeasureRow = measureRow || !colFields.length;
  const headerRows = headers.length + (showMeasureRow ? 1 : 0);
  const rowTransition = reduce ? { duration: 0 } : spring.smooth;

  const corner = (index: number) => {
    const last = index === headerRows - 1;
    if (last) return <div role="columnheader" className={styles.corner}>
      {nested && <button type="button" className={styles.expandAll} onClick={onToggleAll} aria-label={anyClosed ? copy.expandAllRows : copy.collapseAllRows}>
        {anyClosed ? <ChevronsUpDown size={15} strokeWidth={1.75} aria-hidden="true" /> : <ChevronsDownUp size={15} strokeWidth={1.75} aria-hidden="true" />}
      </button>}
      <span className={styles.cornerLabel}>{rowLabel}</span>
    </div>;
    return <div role="columnheader" className={styles.corner} data-quiet="">{index === 0 && values.length === 1 ? <span className={styles.cornerLabel}>{valueLabel(values[0], locale)}</span> : null}</div>;
  };

  return <AnimatePresence mode="popLayout" initial={false}>
    <motion.div key={structure} role="table" aria-label={copy.pivotTableAria} aria-colcount={n + 1} className={styles.table} style={{ "--n": n } as CSSProperties}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: reduce ? 0 : duration.fast, ease: standardEase } }} transition={{ duration: reduce ? duration.instant : duration.standard, ease: enterEase }}>
      <div role="rowgroup" className={styles.head}>
        {headers.map((row, level) => <div key={level} role="row" className={styles.row} style={grid}>
          {corner(level)}
          {row.map(cell => <div key={cell.key} role="columnheader" aria-colspan={cell.span} className={styles.colHead} data-kind={cell.kind} style={{ gridColumn: `span ${cell.span}` }}>
            <span className={styles.colLabel} title={cell.label || undefined}>{cell.label}</span>
          </div>)}
        </div>)}
        {showMeasureRow && <div role="row" className={styles.row} style={grid}>
          {corner(headerRows - 1)}
          {cols.map(col => values.map(spec => <div key={`${col.key}-${spec.id}`} role="columnheader" className={styles.colHead} data-kind={col.kind !== "leaf" && colFields.length ? "subtotal" : "leaf"}>
            <span className={styles.measure}>
              <span className={styles.colLabel}>{spec.implicit ? copy.orders : spec.field.label}</span>
              {!spec.implicit && <span className={styles.agg}>{getAggLabel(spec.agg, locale)}</span>}
            </span>
          </div>))}
        </div>}
      </div>
      <div role="rowgroup" className={styles.bodyRows}>
        <AnimatePresence mode="popLayout" initial={false}>
          {visible.map(node => {
            const open = !closed.has(node.key);
            return <motion.div key={node.key} role="row" layout="position" className={styles.row} data-group={node.leaf ? undefined : ""} data-depth={node.depth} style={grid}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: reduce ? 0 : duration.exit, ease: exitEase } }} transition={rowTransition}>
              <div role="rowheader" className={styles.rowHead} style={{ "--depth": node.depth } as CSSProperties}>
                {node.leaf ? <span className={styles.rowLabel} title={node.label}>{node.label}</span>
                  : <button type="button" className={styles.disclose} aria-expanded={open} onClick={() => onToggle(node)}>
                    <ChevronRight className={styles.chevron} data-open={open ? "" : undefined} size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span className={styles.rowLabel} title={node.label}>{node.label}</span>
                  </button>}
              </div>
              <Cells cells={node.cells} result={result} row={node.key} reduce={reduce} heatRow={node.leaf} locale={locale} masked={masked} noOrdersLabel={copy.noOrders} />
            </motion.div>;
          })}
        </AnimatePresence>
      </div>
      <div role="rowgroup" className={styles.foot}>
        <div role="row" className={styles.row} style={grid} data-grand="">
          <div role="rowheader" className={styles.rowHead}><span className={styles.rowLabel}>{rowFields.length ? copy.grandTotal : copy.total}</span></div>
          <Cells cells={total} result={result} row="grand" reduce={reduce} heatRow={!rowFields.length} locale={locale} masked={masked} noOrdersLabel={copy.noOrders} />
        </div>
      </div>
    </motion.div>
  </AnimatePresence>;
}

/** The result window eases to the height of whatever it shows, so a swap, a collapse, or the empty state never resizes the card in one frame. */
function useWindowHeight(reduce: boolean) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sizerRef = useRef<HTMLDivElement>(null);
  const height = useMotionValue<number | "auto">("auto");
  const measured = useRef(false);
  useEffect(() => {
    const scroll = scrollRef.current, sizer = sizerRef.current;
    if (!scroll || !sizer) return;
    const fit = () => {
      const cap = parseFloat(getComputedStyle(scroll).maxHeight) || Infinity;
      // A horizontal scrollbar takes room of its own; leave space for it so the window never scrolls vertically by a few pixels.
      const bar = scroll.offsetHeight - scroll.clientHeight;
      const target = Math.min(sizer.offsetHeight + bar, cap);
      const current = height.get();
      if (current === target) return;
      if (!measured.current || reduce || current === "auto") height.jump(target);
      else animate(height, target, spring.smooth);
      measured.current = true;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(sizer);
    fit();
    return () => observer.disconnect();
  }, [height, reduce]);
  return { scrollRef, sizerRef, height };
}

/* Menus */

function MenuContent({
  children,
  label,
  onCloseAutoFocus,
}: {
  children: ReactNode;
  label: string;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Menu.Portal>
      <Menu.Content
        className={styles.menu}
        sideOffset={6}
        align="start"
        collisionPadding={12}
        loop
        aria-label={label}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <ScrollArea axis="vertical" overscroll="contain" className={styles.menuScroll} viewportClassName={styles.menuViewport}>
          {children}
        </ScrollArea>
      </Menu.Content>
    </Menu.Portal>
  );
}
const Item = ({ children, onSelect, disabled, danger }: { children: ReactNode; onSelect: () => void; disabled?: boolean; danger?: boolean }) =>
  <Menu.Item className={styles.item} data-tone={danger ? "danger" : undefined} disabled={disabled} onSelect={onSelect}>{children}</Menu.Item>;

/* Block */

export function PivotBuilder({
  records = pivotOrders,
  fields = pivotFields,
  layout: controlledLayout,
  defaultLayout = starterLayout,
  exclusions: controlledExclusions,
  defaultExclusions = {},
  starterLayout: customStarterLayout,
  onStarterLayout,
  implicitCountLabel,
  title = "Sales pivot",
  description = "Ridgeline Coffee orders, January to December 2025",
  fileName = "ridgeline-sales-pivot.csv",
  locale = "en",
  masked = false,
  onLayoutChange,
  onExclusionsChange,
  renderFilterLane,
  acceptsFilterField,
  onFilterFieldDrop,
  totalRecordCount,
  hasActiveFilters = false,
  onClearFilters,
  activeFilterFieldIds,
  viewportLocked = false,
  className,
}: PivotBuilderProps) {
  const unifiedFilterMode = Boolean(renderFilterLane || onFilterFieldDrop);
  const copy = useMemo(() => getPivotCopy(locale, implicitCountLabel), [locale, implicitCountLabel]);
  const reduce = useReducedMotion() ?? false;
  const uid = useId().replace(/:/g, "");
  const [uncontrolledLayout, setUncontrolledLayout] = useState<PivotLayout>(defaultLayout);
  const [uncontrolledExclusions, setUncontrolledExclusions] = useState<PivotExclusions>(defaultExclusions);
  const layout = controlledLayout ?? uncontrolledLayout;
  const exclusions = controlledExclusions ?? uncontrolledExclusions;
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [drag, setDragState] = useState<DragInfo | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [exported, setExported] = useState(false);
  const [swaps, setSwaps] = useState(0);

  const dragRef = useRef<DragInfo | null>(null);
  const press = useRef<Press | null>(null);
  const seq = useRef(0);
  const lanesRef = useRef<Partial<Record<Lane, HTMLDivElement | null>>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const suppressMenuCloseFocusRef = useRef(false);
  const exportTimer = useRef(0);
  const x = useMotionValue(0), y = useMotionValue(0), ghostOpacity = useMotionValue(1), ghostScale = useMotionValue(1);
  const { scrollRef, sizerRef, height: windowHeight } = useWindowHeight(reduce);

  const byId = useMemo(() => new Map(fields.map(f => [f.id, f])), [fields]);
  const canAcceptFilterField = (field?: PivotField): boolean => {
    if (!field) return false;
    if (acceptsFilterField) return acceptsFilterField(field);
    return unifiedFilterMode ? true : field.kind === "dimension";
  };
  const setDrag = (next: DragInfo | null) => { dragRef.current = next; setDragState(next); };

  useEffect(() => () => { window.clearTimeout(exportTimer.current); press.current?.cleanup(); }, []);

  // The table follows the drag: hovering a lane previews the pivot, releasing keeps it.
  const shown = useMemo(() => (drag ? preview(layout, drag, unifiedFilterMode) : layout), [layout, drag, unifiedFilterMode]);
  const active = useMemo(() => Object.fromEntries(shown.filters.map(c => [c.field, exclusions[c.field] ?? []])), [shown.filters, exclusions]);
  const result = useMemo(() => computePivot(records, fields, shown, active, locale, implicitCountLabel), [records, fields, shown, active, locale, implicitCountLabel]);
  const empty = !shown.rows.length && !shown.columns.length && !shown.values.length;
  const noMatch = !empty && result.filteredCount === 0;
  const effectiveRecordCount = totalRecordCount ?? result.recordCount;

  function commit(next: PivotLayout, message?: string) {
    if (controlledLayout === undefined) setUncontrolledLayout(next);
    onLayoutChange?.(next);
    if (message) setAnnouncement(message);
  }
  function commitExclusions(updater: PivotExclusions | ((prev: PivotExclusions) => PivotExclusions)) {
    const next = typeof updater === "function" ? updater(exclusions) : updater;
    if (controlledExclusions === undefined) setUncontrolledExclusions(next);
    onExclusionsChange?.(next);
  }
  const label = (chip: PivotChip) => byId.get(chip.field)?.label ?? chip.field;
  const newChip = (field: PivotField, targetKind: FieldKind = field.kind, agg?: Agg): PivotChip => {
    seq.current += 1;
    return targetKind === "measure"
      ? { id: `v-${field.id}-${seq.current}`, field: field.id, agg: agg ?? getDefaultMeasureAgg(field) }
      : { id: `d-${field.id}-${seq.current}`, field: field.id };
  };

  /* Actions shared by menus, keys, and drops */

  function handleMenuCloseAutoFocus(event: Event) {
    if (suppressMenuCloseFocusRef.current) {
      suppressMenuCloseFocusRef.current = false;
      event.preventDefault();
    }
  }

  function place(field: PivotField, lane: Lane, agg?: Agg) {
    if (lane === "filters" && unifiedFilterMode) {
      suppressMenuCloseFocusRef.current = true;
      onFilterFieldDrop?.(field);
      setAnnouncement(copy.addedTo(field.label, "filters"));
      return;
    }
    if (lane === "values") {
      const chip = newChip(field, "measure", agg);
      commit(insert(layout, lane, layout[lane].length, chip), copy.addedTo(field.label, lane));
      return;
    }
    const existing = field.kind === "dimension" ? layout[laneOfField(layout, field.id) ?? "rows"].find(c => c.field === field.id) : undefined;
    const chip = existing ?? newChip(field, "dimension", agg);
    const base = existing ? without(layout, existing.id) : layout;
    commit(insert(base, lane, base[lane].length, chip), copy.addedTo(field.label, lane));
  }
  function moveTo(chip: PivotChip, lane: Lane) {
    if (lane === "filters" && unifiedFilterMode) {
      const field = byId.get(chip.field);
      if (field && !canAcceptFilterField(field)) return;
      suppressMenuCloseFocusRef.current = true;
      commit(without(layout, chip.id), copy.movedTo(label(chip), "filters"));
      if (field) onFilterFieldDrop?.(field);
      return;
    }
    const base = without(layout, chip.id);
    commit(insert(base, lane, base[lane].length, chip), copy.movedTo(label(chip), lane));
  }
  function shift(chip: PivotChip, delta: number) {
    const lane = laneOf(layout, chip.id);
    if (!lane) return;
    const list = layout[lane], from = list.findIndex(c => c.id === chip.id), to = from + delta;
    if (to < 0 || to >= list.length) return;
    commit(insert(without(layout, chip.id), lane, to, chip), copy.shiftedTo(label(chip), to + 1, lane));
  }
  function remove(chip: PivotChip) {
    if (laneOf(layout, chip.id) === "filters") commitExclusions(e => { const next = { ...e }; delete next[chip.field]; return next; });
    commit(without(layout, chip.id), copy.removed(label(chip)));
  }
  function toggleValue(fieldId: string, value: string) {
    commitExclusions(e => {
      const current = e[fieldId] ?? [];
      return { ...e, [fieldId]: current.includes(value) ? current.filter(v => v !== value) : [...current, value] };
    });
  }
  function swap() {
    setSwaps(s => s + 1);
    setCollapsed([]);
    commit({ ...layout, rows: layout.columns, columns: layout.rows }, copy.swapped);
  }
  function clear() {
    setCollapsed([]);
    commitExclusions({});
    onClearFilters?.();
    commit(emptyLayout, copy.cleared);
  }
  function starter() {
    commitExclusions({});
    if (onStarterLayout) {
      onStarterLayout();
      setAnnouncement(copy.starterPlaced);
      return;
    }
    const resetTarget =
      customStarterLayout
        ? customStarterLayout
        : defaultLayout.rows.length || defaultLayout.columns.length || defaultLayout.values.length || defaultLayout.filters.length
          ? defaultLayout
          : starterLayout;
    commit(resetTarget, copy.starterPlaced);
  }
  function exportCsv() {
    const blob = new Blob([pivotToCsv(result, locale, masked)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExported(true);
    setAnnouncement(copy.exportedFile(fileName));
    window.clearTimeout(exportTimer.current);
    exportTimer.current = window.setTimeout(() => setExported(false), 1800);
  }
  function toggleRow(node: RowNode) {
    setCollapsed(c => (c.includes(node.key) ? c.filter(k => k !== node.key) : [...c, node.key]));
  }
  function toggleAll() {
    setCollapsed(c => (result.tree.some(n => c.includes(n.key)) ? [] : result.tree.filter(n => !n.leaf).map(n => n.key)));
  }

  /* Pointer drag: the ghost follows motion values, React only hears about lane and index changes. */

  function hitTest(px: number, py: number, d: DragInfo): Pick<DragInfo, "target" | "index" | "remove" | "invalid"> {
    const dragField = byId.get(d.chip.field);
    for (const lane of LANE_DEFS) {
      const el = lanesRef.current[lane.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (px >= r.left - 6 && px <= r.right + 6 && py >= r.top - 6 && py <= r.bottom + 6) {
        if (lane.id === "filters" && unifiedFilterMode) {
          if (!canAcceptFilterField(dragField)) {
            return { target: null, index: -1, remove: false, invalid: true };
          }
          return { target: "filters", index: 0, remove: false, invalid: false };
        }
        const accepts = lane.accepts === d.kind || (d.from === null && lane.id === "values" && !!dragField?.countable);
        if (!accepts) return { target: null, index: -1, remove: false, invalid: true };
        return { target: lane.id, index: insertIndex(el, px, py, d.chip.id), remove: false, invalid: false };
      }
    }
    return { target: null, index: -1, remove: d.from !== null, invalid: false };
  }

  function fly(rect: DOMRect | undefined, done: () => void) {
    if (!rect || reduce) { done(); return; }
    Promise.all([animate(x, rect.left, settle), animate(y, rect.top, settle), animate(ghostScale, 1, settle)]).then(done);
  }

  function finish(cancelled: boolean) {
    const d = dragRef.current;
    if (!d) return;
    const p = press.current;
    const placeholder = () => rootRef.current?.querySelector<HTMLElement>("[data-placeholder]")?.getBoundingClientRect();
    if (!cancelled && d.target === "filters" && unifiedFilterMode) {
      const dragField = byId.get(d.chip.field);
      if (!d.startedFromSidebar && d.from) {
        commit(without(layout, d.chip.id));
      }
      if (dragField) {
        onFilterFieldDrop?.(dragField);
        setAnnouncement(copy.addedTo(dragField.label, "filters"));
      }
      setDrag(null);
    } else if (!cancelled && d.target) {
      const dragField = byId.get(d.chip.field);
      const committedDrag =
        d.target === "values" && !d.chip.agg && dragField
          ? {
              ...d,
              chip: {
                ...d.chip,
                id: d.chip.id.startsWith("d-") ? `v-${d.chip.field}-${++seq.current}` : d.chip.id,
                agg: getDefaultMeasureAgg(dragField),
              },
            }
          : d;
      const next = preview(layout, committedDrag, unifiedFilterMode);
      const moved = d.from !== d.target || layout[d.target].findIndex(c => c.id === d.chip.id) !== d.index;
      setDrag({ ...committedDrag, settling: true });
      fly(placeholder(), () => {
        if (moved) {
          const msg = d.from ? copy.movedTo(label(committedDrag.chip), d.target!) : copy.addedTo(label(committedDrag.chip), d.target!);
          commit(next, msg);
        }
        setDrag(null);
      });
    } else if (!cancelled && d.remove) {
      setDrag({ ...d, settling: true });
      const done = () => {
        if (d.from === "filters") commitExclusions(e => { const next = { ...e }; delete next[d.chip.field]; return next; });
        commit(without(layout, d.chip.id), copy.removed(label(d.chip)));
        setDrag(null);
      };
      if (reduce) done();
      else Promise.all([animate(ghostOpacity, 0, { duration: duration.exit, ease: exitEase }), animate(ghostScale, .92, { duration: duration.exit, ease: exitEase })]).then(done);
    } else {
      // Nothing changes: the chip flies home, to its own slot or back to the field list.
      const home = d.from ? { ...d, target: d.from, index: layout[d.from].findIndex(c => c.id === d.chip.id), remove: false, invalid: false, settling: true } : { ...d, remove: false, invalid: false, settling: true };
      setDrag(home);
      requestAnimationFrame(() => fly(d.from ? placeholder() : p?.el.getBoundingClientRect(), () => setDrag(null)));
    }
  }

  function onPress(event: ReactPointerEvent<HTMLElement>, source: { chip: PivotChip; kind: FieldKind; from: Lane | null; startedFromSidebar: boolean; menuId: string }) {
    if (event.button !== 0 || dragRef.current || press.current) return;
    // Radix opens on pointerdown; holding that back lets the same press start a drag. A press without movement opens the menu.
    event.preventDefault();
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.pointerId) return;
      if (!p.started) {
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 5) return;
        p.started = true;
        setMenu(null);
        x.jump(e.clientX - p.ox); y.jump(e.clientY - p.oy); ghostOpacity.jump(1); ghostScale.jump(1);
        if (!reduce) animate(ghostScale, 1.03, spring.snappy);
        const index = p.from ? layout[p.from].findIndex(c => c.id === p.chip.id) : -1;
        setDrag({ chip: p.chip, kind: p.kind, from: p.from, startedFromSidebar: p.startedFromSidebar, target: p.from, index, remove: false, invalid: false, settling: false });
      }
      x.set(e.clientX - p.ox); y.set(e.clientY - p.oy);
      const d = dragRef.current;
      if (!d || d.settling) return;
      const hit = hitTest(e.clientX, e.clientY, d);
      if (hit.target !== d.target || hit.index !== d.index || hit.remove !== d.remove || hit.invalid !== d.invalid) setDrag({ ...d, ...hit });
    };
    const end = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.pointerId) return;
      p.cleanup();
      press.current = null;
      if (!p.started) { if (e.type === "pointerup") setMenu(p.menuId); return; }
      finish(e.type === "pointercancel");
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    // A chip is grabbed where it was pressed; a wide field row hands over a chip held near its start.
    const ox = source.from && el.dataset.chip ? event.clientX - rect.left : 18;
    const oy = source.from && el.dataset.chip ? event.clientY - rect.top : 16;
    press.current = { pointerId: event.pointerId, sx: event.clientX, sy: event.clientY, ox, oy, el, ...source, started: false, cleanup };
  }

  function chipKeys(event: ReactKeyboardEvent, chip: PivotChip) {
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); remove(chip); }
    else if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) { event.preventDefault(); shift(chip, event.key === "ArrowLeft" ? -1 : 1); }
  }

  /* Render pieces */

  const chipTransition = reduce ? { duration: 0 } : spring.smooth;

  function filterSummary(field: PivotField) {
    const all = field.values ?? [];
    const hidden = exclusions[field.id] ?? [];
    const shownValues = all.filter(v => !hidden.includes(v));
    if (!hidden.length) return copy.all;
    if (shownValues.length === 1) return shownValues[0];
    return copy.ofTotal(shownValues.length, all.length);
  }

  function chipMenu(chip: PivotChip, lane: Lane, index: number, count: number) {
    const field = byId.get(chip.field);
    if (!field) return null;
    const measureAggs = getMeasureAggs(field);
    const agg = chip.agg ?? getDefaultMeasureAgg(field);
    const hidden = exclusions[field.id] ?? [];
    const sections: ReactNode[] = [];
    if (lane === "values") sections.push(<Fragment key="agg">
      <Menu.Label className={styles.menuLabel}>{copy.summarizeBy}</Menu.Label>
      <Menu.RadioGroup value={agg} onValueChange={v => commit(patch(layout, chip.id, { agg: v as Agg }), copy.aggChanged(field.label, v as Agg))}>
        {measureAggs.map(a => <Menu.RadioItem key={a} value={a} className={styles.item}>
          <span className={styles.check}><Menu.ItemIndicator><Check size={15} strokeWidth={1.75} /></Menu.ItemIndicator></span>{getAggLabel(a, locale)}
        </Menu.RadioItem>)}
      </Menu.RadioGroup>
    </Fragment>, <Fragment key="heat">
      <Menu.CheckboxItem className={styles.item} checked={!!chip.heat} onCheckedChange={on => commit(patch(layout, chip.id, { heat: on }), copy.heatChanged(field.label, !!on))}>
        <span className={styles.check}><Menu.ItemIndicator><Check size={15} strokeWidth={1.75} /></Menu.ItemIndicator></span>{copy.heatShading}
      </Menu.CheckboxItem>
    </Fragment>);
    if (lane === "filters") sections.push(<Fragment key="filter">
      <Menu.Label className={styles.menuLabel}>{copy.showField(field.label)}</Menu.Label>
      {(field.values ?? []).map(v => {
        const on = !hidden.includes(v);
        const last = on && (field.values ?? []).filter(x => !hidden.includes(x)).length === 1;
        return <Menu.CheckboxItem key={v} className={styles.item} checked={on} disabled={last} onSelect={e => e.preventDefault()} onCheckedChange={() => toggleValue(field.id, v)}>
          <span className={styles.check}><Menu.ItemIndicator><Check size={15} strokeWidth={1.75} /></Menu.ItemIndicator></span>{v}
        </Menu.CheckboxItem>;
      })}
      <Item onSelect={() => commitExclusions(e => ({ ...e, [field.id]: [] }))} disabled={!hidden.length}><span className={styles.check} />{copy.showAll}</Item>
    </Fragment>);
    if (count > 1) sections.push(<Fragment key="order">
      <Item onSelect={() => shift(chip, -1)} disabled={index === 0}><span className={styles.check} />{copy.moveLeft}</Item>
      <Item onSelect={() => shift(chip, 1)} disabled={index === count - 1}><span className={styles.check} />{copy.moveRight}</Item>
    </Fragment>);
    if (lane !== "values") sections.push(<Fragment key="move">
      {(["rows", "columns", "filters"] as Lane[]).filter(l => l !== lane).map(l => (
        <Item
          key={l}
          disabled={l === "filters" && unifiedFilterMode && !canAcceptFilterField(field)}
          onSelect={() => moveTo(chip, l)}
        >
          <span className={styles.check} />{copy.moveToLane(l)}
        </Item>
      ))}
    </Fragment>);
    sections.push(<Item key="remove" onSelect={() => remove(chip)} danger><span className={styles.check}><X size={15} strokeWidth={1.75} aria-hidden="true" /></span>{copy.remove}</Item>);
    return <MenuContent label={copy.optionsLabel(field.label)} onCloseAutoFocus={handleMenuCloseAutoFocus}>
      {sections.map((section, i) => <Fragment key={i}>{i > 0 && <Menu.Separator className={styles.separator} />}{section}</Fragment>)}
    </MenuContent>;
  }

  function renderChip(chip: PivotChip, lane: Lane, index: number, count: number) {
    const field = byId.get(chip.field);
    if (!field) return null;
    const placeholder = drag?.chip.id === chip.id;
    const agg = chip.agg ?? getDefaultMeasureAgg(field);
    const meta = lane === "values" ? getAggLabel(agg, locale) : lane === "filters" ? filterSummary(field) : null;
    const chipKind: FieldKind = lane === "values" ? "measure" : "dimension";
    return <Menu.Root key={chip.id} open={menu === chip.id} onOpenChange={o => setMenu(o ? chip.id : null)}>
      <Menu.Trigger asChild>
        <motion.button type="button" layoutId={`${uid}-${chip.id}`} layout="position" transition={chipTransition}
          className={styles.chip} data-chip={chip.id} data-placeholder={placeholder ? "" : undefined} data-lane={lane}
          aria-label={copy.chipAria(field.label, meta, !!chip.heat)}
          aria-keyshortcuts="Delete Alt+ArrowLeft Alt+ArrowRight"
          onPointerDown={e => onPress(e, { chip, kind: chipKind, from: lane, startedFromSidebar: false, menuId: chip.id })}
          onKeyDown={e => chipKeys(e, chip)}>
          <span className={styles.chipInner}>
            <GripVertical className={styles.grip} size={14} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.chipLabel}>{field.label}</span>
            {meta && <span className={styles.chipMeta}>{meta}</span>}
            {chip.heat && <span className={styles.heatMark} aria-hidden="true" />}
            <ChevronDown className={styles.chipChevron} size={14} strokeWidth={1.75} aria-hidden="true" />
          </span>
        </motion.button>
      </Menu.Trigger>
      {chipMenu(chip, lane, index, count)}
    </Menu.Root>;
  }

  function renderField(field: PivotField, sectionKind: FieldKind) {
    const lane = sectionKind === "dimension" ? laneOfField(layout, field.id) : null;
    const uses = sectionKind === "measure" ? layout.values.filter(c => c.field === field.id).length : 0;
    const isFiltered = Boolean(unifiedFilterMode && activeFilterFieldIds?.has(field.id));
    const placed = lane !== null || uses > 0 || isFiltered;
    const existing = lane ? layout[lane].find(c => c.field === field.id) : undefined;
    const menuId = `field-${sectionKind === "measure" ? "m" : "d"}-${field.id}`;
    const baseStatus = lane ? copy.lanesMeta[lane].short : uses ? copy.valuesCount(uses) : "";
    const status = isFiltered
      ? baseStatus
        ? `${baseStatus} · ${copy.lanesMeta.filters.short}`
        : copy.lanesMeta.filters.short
      : baseStatus;
    const measureAggs = sectionKind === "measure" ? getMeasureAggs(field) : [];
    const allowFilterForField = unifiedFilterMode && canAcceptFilterField(field);
    return <li key={field.id}>
      <Menu.Root open={menu === menuId} onOpenChange={o => setMenu(o ? menuId : null)}>
        <Menu.Trigger asChild>
          <button type="button" className={styles.field} data-field-id={field.id} data-placed={placed ? "" : undefined}
            aria-label={copy.fieldAria(field.label, status)}
            onPointerDown={e => {
              if (drag) return;
              const chip = existing ?? newChip(field, sectionKind);
              onPress(e, { chip, kind: sectionKind, from: lane, startedFromSidebar: true, menuId });
            }}>
            <span className={styles.fieldIcon}><FieldIcon id={field.id} kind={sectionKind} /></span>
            <span className={styles.fieldLabel}>{field.label}</span>
            <span className={styles.fieldStatus}>{status}</span>
          </button>
        </Menu.Trigger>
        <MenuContent label={copy.placeFieldTitle(field.label)} onCloseAutoFocus={handleMenuCloseAutoFocus}>
          {sectionKind === "measure"
            ? <>
              <Menu.Label className={styles.menuLabel}>{copy.addToValuesAs}</Menu.Label>
              {measureAggs.map(a => <Item key={a} onSelect={() => place(field, "values", a)}><span className={styles.check} />{getAggLabel(a, locale)}</Item>)}
              {allowFilterForField && <>
                <Menu.Separator className={styles.separator} />
                <Item onSelect={() => place(field, "filters")}>
                  <span className={styles.check}>{isFiltered && <Check size={15} strokeWidth={1.75} aria-hidden="true" />}</span>{copy.addToFilters}
                </Item>
              </>}
              {uses > 0 && <>
                <Menu.Separator className={styles.separator} />
                <Item danger onSelect={() => commit({ ...layout, values: layout.values.filter(c => c.field !== field.id) }, copy.removed(field.label))}>
                  <span className={styles.check}><X size={15} strokeWidth={1.75} aria-hidden="true" /></span>{copy.removeFromValues}
                </Item>
              </>}
            </>
            : <>
              <Menu.Label className={styles.menuLabel}>{lane ? copy.moveTo : copy.addTo}</Menu.Label>
              {(["rows", "columns", "filters"] as Lane[]).map(l => {
                const isFilterOption = l === "filters";
                const disabled = isFilterOption
                  ? unifiedFilterMode
                    ? !canAcceptFilterField(field)
                    : l === lane
                  : l === lane;
                const checked = isFilterOption
                  ? unifiedFilterMode
                    ? isFiltered
                    : l === lane
                  : l === lane;
                return <Item key={l} disabled={disabled} onSelect={() => place(field, l)}>
                  <span className={styles.check}>{checked && <Check size={15} strokeWidth={1.75} aria-hidden="true" />}</span>{copy.lanesMeta[l].label}
                </Item>;
              })}
              {existing && <>
                <Menu.Separator className={styles.separator} />
                <Item danger onSelect={() => remove(existing)}><span className={styles.check}><X size={15} strokeWidth={1.75} aria-hidden="true" /></span>{copy.removeFromPivot}</Item>
              </>}
            </>}
        </MenuContent>
      </Menu.Root>
    </li>;
  }

  const dims = fields.filter(f => f.kind === "dimension");
  const measures = fields.filter(f => f.kind === "measure" || !!f.countable);
  const heatValues = result.values.filter(v => v.heat);
  const ghostField = drag ? byId.get(drag.chip.field) : undefined;

  return <div ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} data-dragging={drag ? "" : undefined} data-viewport-locked={viewportLocked ? "true" : undefined}>
    <header className={styles.header}>
      <div className={styles.heading}>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      <div className={styles.actions}>
        <Button variant="ghost" size="sm" className={styles.action} onClick={swap} disabled={!layout.rows.length && !layout.columns.length} aria-label={copy.swapAria}>
          <motion.span className={styles.swapIcon} animate={{ rotate: swaps * 180 }} transition={reduce ? { duration: 0 } : spring.smooth}><ArrowLeftRight size={16} strokeWidth={1.75} aria-hidden="true" /></motion.span>
          <span>{copy.swap}</span>
        </Button>
        <Button variant="ghost" size="sm" className={styles.action} onClick={clear} disabled={empty && !hasActiveFilters}>{copy.clear}</Button>
        <Button variant="secondary" size="sm" className={styles.action} onClick={exportCsv} disabled={empty || noMatch}>
          {exported ? <><Check size={16} strokeWidth={1.75} aria-hidden="true" />{copy.exported}</> : <><Download size={16} strokeWidth={1.75} aria-hidden="true" />{copy.exportCsv}</>}
        </Button>
      </div>
    </header>

    <div className={styles.workspace} data-testid="pivot-workspace">
      <aside className={styles.fieldsPane} aria-label={copy.fieldsHeading} data-testid="pivot-fields-pane">
        <ScrollArea
          axis="vertical"
          className={styles.fieldsScroll}
          data-testid="pivot-fields-scroll"
        >
          <div className={styles.fields}>
            <div className={styles.fieldGroup}>
              <h3 className={styles.groupTitle}>{copy.dimensions}</h3>
              <ul className={styles.fieldList}>{dims.map(f => renderField(f, "dimension"))}</ul>
            </div>
            <div className={styles.fieldGroup}>
              <h3 className={styles.groupTitle}>{copy.measures}</h3>
              <ul className={styles.fieldList}>{measures.map(f => renderField(f, "measure"))}</ul>
            </div>
            <p className={styles.tip}>{copy.tip}</p>
          </div>
        </ScrollArea>
      </aside>

      <div className={styles.mainPane} data-testid="pivot-main-pane">
        <ScrollArea
          axis="vertical"
          className={styles.mainScroll}
          data-testid="pivot-main-scroll"
        >
          <div className={styles.main}>
            <LayoutGroup id={`pivot-${uid}`}>
              <div className={styles.lanes} data-unified-filter={unifiedFilterMode ? "true" : undefined}>
                {LANE_DEFS.map(lane => {
                  const meta = copy.lanesMeta[lane.id];
                  const chips = shown[lane.id];
                  const dragField = drag ? byId.get(drag.chip.field) : undefined;
                  const isUnifiedFilterLane = lane.id === "filters" && Boolean(renderFilterLane);
                  const accepts = drag
                    ? lane.id === "filters" && unifiedFilterMode
                      ? canAcceptFilterField(dragField)
                      : (drag.kind === lane.accepts || (drag.from === null && lane.id === "values" && !!dragField?.countable))
                    : false;
                  const isOver = Boolean(drag?.target === lane.id && !drag.settling);
                  return <div key={lane.id} ref={el => { lanesRef.current[lane.id] = el; }} className={styles.lane} role="group" aria-label={meta.label}
                    data-lane-id={lane.id}
                    data-accepts={drag && accepts ? "" : undefined} data-refuses={drag && !accepts ? "" : undefined} data-over={isOver ? "" : undefined}>
                    <span className={styles.laneLabel}>{meta.label}</span>
                    <div className={styles.chips} data-chips="">
                      {isUnifiedFilterLane
                        ? renderFilterLane!({ isDragOver: isOver, canAcceptDrag: Boolean(drag && accepts) })
                        : <>
                            {chips.map((chip, i) => renderChip(chip, lane.id, i, chips.length))}
                            {!chips.length && <span className={styles.laneHint}>{meta.hint}</span>}
                          </>}
                    </div>
                  </div>;
                })}
              </div>
            </LayoutGroup>

            <section className={styles.tableCard} data-bi-panel="true" aria-label={copy.resultAria}>
              <div className={styles.scrollWrap}>
                <motion.div ref={scrollRef} className={styles.scroll} style={{ height: windowHeight }} tabIndex={0} role="region" aria-label={copy.pivotScrollAria} data-empty={empty || noMatch ? "" : undefined}>
                  <div ref={sizerRef} className={styles.sizer}>
                  {empty || noMatch
                    ? <div className={styles.emptyWrap}>
                      <EmptyState
                        icon={<Table2 size={24} strokeWidth={1.75} />}
                        title={empty ? copy.emptyTitle : copy.noMatchTitle}
                        description={empty ? copy.emptyDesc : copy.noMatchDesc}
                        action={empty
                          ? <Button variant="secondary" size="sm" className={styles.action} onClick={starter}>{copy.useStarter}</Button>
                          : <Button variant="secondary" size="sm" className={styles.action} data-testid="pivot-clear-filters-btn" onClick={() => { commitExclusions({}); onClearFilters?.(); }}>{copy.showAllValues}</Button>}
                      />
                    </div>
                    : <PivotTable result={result} collapsed={collapsed} onToggle={toggleRow} onToggleAll={toggleAll} reduce={reduce} locale={locale} masked={masked} copy={copy} />}
                  </div>
                </motion.div>
                <ScrollThumb scroller={scrollRef} axis="both" />
              </div>
              <footer className={styles.status}>
                <span className={styles.count}>
                  {copy.recordCount(result.filteredCount, effectiveRecordCount)}
                </span>
                {heatValues.length > 0 && !empty && !noMatch && <span className={styles.legend}>
                  <span>{heatValues.map(v => v.field.label).join(", ")}</span>
                  <span className={styles.legendScale} aria-hidden="true"><span>{copy.low}</span><span className={styles.ramp}>{[0, 1, 2, 3, 4].map(i => <span key={i} style={{ opacity: .08 + (i / 4) * .92 }} />)}</span><span>{copy.high}</span></span>
                </span>}
              </footer>
            </section>
          </div>
        </ScrollArea>
      </div>
    </div>

    <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>

    {drag && ghostField && typeof document !== "undefined" && createPortal(
      <motion.div className={styles.ghost} data-remove={drag.remove && !drag.settling ? "" : undefined} data-invalid={drag.invalid ? "" : undefined} style={{ x, y, scale: ghostScale, opacity: ghostOpacity }} aria-hidden="true">
        <span className={styles.chipInner}>
          {drag.remove ? <X className={styles.grip} size={14} strokeWidth={1.75} /> : <GripVertical className={styles.grip} size={14} strokeWidth={1.75} />}
          <span className={styles.chipLabel}>{ghostField.label}</span>
          {(drag.kind === "measure" || drag.target === "values") && <span className={styles.chipMeta}>{getAggLabel(drag.chip.agg ?? getDefaultMeasureAgg(ghostField), locale)}</span>}
          {drag.from === "filters" && <span className={styles.chipMeta}>{filterSummary(ghostField)}</span>}
          {drag.chip.heat && <span className={styles.heatMark} />}
          <ChevronDown className={styles.chipChevron} size={14} strokeWidth={1.75} />
        </span>
      </motion.div>,
      document.body,
    )}
  </div>;
}

export default PivotBuilder;
