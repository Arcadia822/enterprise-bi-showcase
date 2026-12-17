/**
 * Sample data and the pivot engine for the pivot builder.
 * The order log is generated from a fixed seed, so the server and the client render the same numbers.
 */
import { obfuscateMoney } from "../../../lib/privacy-obfuscation";

export type Agg = "sum" | "average" | "count" | "distinct" | "percent";
export type FieldKind = "dimension" | "measure";
export type FieldFormat = "currency" | "number" | "percent" | "text";
export type Lane = "filters" | "columns" | "rows" | "values";
export type PivotLocale = "zh" | "en";

export interface PivotField {
  id: string;
  label: string;
  kind: FieldKind;
  /** Allow dimension fields to also be placed into the Values lane as countable metrics (distinct/count/percent). */
  countable?: boolean;
  /** Display order of a dimension's values. Values missing here sort after, alphabetically. */
  values?: string[];
  /** How a measure's values read. Text measures (such as a customer id) only count. */
  format?: FieldFormat;
  /** Aggregations offered for a measure, first is the default. */
  aggs?: Agg[];
}

export type PivotRecord = Record<string, unknown>;

/** One field placed in a lane. The id is per placement, so a measure can appear twice with different aggregations. */
export interface PivotChip {
  id: string;
  field: string;
  agg?: Agg;
  heat?: boolean;
}

export type PivotLayout = Record<Lane, PivotChip[]>;
/** Filter exclusions: field id to the values hidden from the pivot. Only fields in the filters lane apply. */
export type PivotExclusions = Record<string, string[]>;

export const aggLabel: Record<Agg, string> = { sum: "Sum", average: "Average", count: "Count", distinct: "Distinct", percent: "% of total" };

export const aggLabelsByLocale: Record<PivotLocale, Record<Agg, string>> = {
  en: { sum: "Sum", average: "Average", count: "Count", distinct: "Distinct", percent: "% of total" },
  zh: { sum: "求和", average: "平均", count: "计数", distinct: "去重计数", percent: "占比" },
};

export function getAggLabel(agg: Agg, locale: PivotLocale = "en"): string {
  return aggLabelsByLocale[locale][agg];
}

/* Fields */

export const pivotFields: PivotField[] = [
  { id: "region", label: "Region", kind: "dimension", values: ["Americas", "EMEA", "APAC"] },
  { id: "country", label: "Country", kind: "dimension", values: ["United States", "Canada", "Mexico", "Brazil", "Germany", "United Kingdom", "France", "Netherlands", "Japan", "Australia", "Singapore"] },
  { id: "channel", label: "Channel", kind: "dimension", values: ["Online", "Retail", "Partner"] },
  { id: "category", label: "Category", kind: "dimension", values: ["Espresso machines", "Grinders", "Brewers", "Accessories"] },
  { id: "segment", label: "Segment", kind: "dimension", values: ["Enterprise", "Mid-market", "Small business"] },
  { id: "quarter", label: "Quarter", kind: "dimension", values: ["Q1 2025", "Q2 2025", "Q3 2025", "Q4 2025"] },
  { id: "revenue", label: "Revenue", kind: "measure", format: "currency", aggs: ["sum", "average", "count", "percent"] },
  { id: "units", label: "Units", kind: "measure", format: "number", aggs: ["sum", "average", "count", "percent"] },
  { id: "discount", label: "Discount", kind: "measure", format: "percent", aggs: ["average", "sum", "count"] },
  { id: "customer", label: "Customers", kind: "measure", format: "text", aggs: ["distinct", "count", "percent"] },
];

/* Orders: Ridgeline Coffee, a coffee equipment brand, over 2025 */

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rand: () => number, entries: [T, number][]): T {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [value, weight] of entries) { r -= weight; if (r <= 0) return value; }
  return entries[entries.length - 1][0];
}

const COUNTRIES: [string, string, number][] = [
  ["United States", "Americas", 34], ["Canada", "Americas", 7], ["Mexico", "Americas", 4], ["Brazil", "Americas", 5],
  ["Germany", "EMEA", 12], ["United Kingdom", "EMEA", 10], ["France", "EMEA", 6], ["Netherlands", "EMEA", 5],
  ["Japan", "APAC", 8], ["Australia", "APAC", 6], ["Singapore", "APAC", 3],
];
const CATEGORIES: { name: string; weight: number; price: [number, number]; units: [number, number] }[] = [
  { name: "Espresso machines", weight: 18, price: [1450, 3800], units: [1, 2] },
  { name: "Grinders", weight: 26, price: [240, 890], units: [1, 3] },
  { name: "Brewers", weight: 28, price: [95, 420], units: [1, 4] },
  { name: "Accessories", weight: 28, price: [18, 140], units: [2, 14] },
];

function buildOrders(): PivotRecord[] {
  const rand = mulberry32(2025);
  const customers = Array.from({ length: 340 }, (_, i) => {
    const [country, region] = pick(rand, COUNTRIES.map(([c, r, w]): [[string, string], number] => [[c, r], w]));
    const segment = pick(rand, [["Enterprise", 20], ["Mid-market", 35], ["Small business", 45]]);
    return { id: `RC-${String(1040 + i * 7)}`, country, region, segment };
  });
  const orders: PivotRecord[] = [];
  for (let i = 0; i < 1184; i++) {
    const customer = customers[Math.floor(rand() * customers.length)];
    const quarter = pick(rand, [["Q1 2025", 21], ["Q2 2025", 23], ["Q3 2025", 24], ["Q4 2025", 32]]);
    const channel = pick(rand, customer.segment === "Enterprise" ? [["Online", 20], ["Retail", 10], ["Partner", 70]] : [["Online", 52], ["Retail", 32], ["Partner", 16]]);
    const category = pick(rand, CATEGORIES.map(c => [c, c.weight] as [typeof c, number]));
    const scale = customer.segment === "Enterprise" ? 3 : customer.segment === "Mid-market" ? 1.6 : 1;
    const units = Math.max(1, Math.round((category.units[0] + rand() * (category.units[1] - category.units[0])) * scale));
    const price = category.price[0] + rand() * (category.price[1] - category.price[0]);
    const base = channel === "Partner" ? 8 + rand() * 10 : channel === "Retail" ? rand() * 4 : rand() * 8;
    const discount = Math.round((base + (customer.segment === "Enterprise" ? 4 : 0)) * 10) / 10;
    orders.push({
      region: customer.region, country: customer.country, channel, category: category.name, segment: customer.segment, quarter,
      revenue: Math.round(price * units * (1 - discount / 100)), units, discount, customer: customer.id,
    });
  }
  return orders;
}

export const pivotOrders: PivotRecord[] = buildOrders();

export const starterLayout: PivotLayout = {
  filters: [{ id: "f-channel", field: "channel" }],
  columns: [{ id: "c-quarter", field: "quarter" }],
  rows: [{ id: "r-region", field: "region" }, { id: "r-country", field: "country" }],
  values: [{ id: "v-revenue", field: "revenue", agg: "sum", heat: true }],
};

export const emptyLayout: PivotLayout = { filters: [], columns: [], rows: [], values: [] };

/* Engine */

export interface ValueSpec { id: string; field: PivotField; agg: Agg; heat: boolean; implicit: boolean }
export interface ColSpec { key: string; path: string[]; kind: "leaf" | "subtotal" | "total" }
export interface RowNode { key: string; path: string[]; depth: number; label: string; leaf: boolean; cells: number[]; children: RowNode[] }
export interface HeaderCell { key: string; label: string; span: number; kind: "group" | "leaf" | "subtotal" | "total" | "blank" }
export interface PivotResult {
  rowFields: PivotField[];
  colFields: PivotField[];
  values: ValueSpec[];
  cols: ColSpec[];
  /** Header rows above the body, one per column dimension. Each cell spans value columns. */
  headers: HeaderCell[][];
  /** True when the measure names need their own header row (more than one value). */
  measureRow: boolean;
  tree: RowNode[];
  total: number[];
  /** Min and max of the leaf cells per value index, for heat shading. */
  range: { min: number; max: number }[];
  recordCount: number;
  filteredCount: number;
}

const fieldMap = (fields: readonly PivotField[]) => new Map(fields.map(f => [f.id, f]));

function formatDimensionCell(raw: unknown): string {
  if (raw === null || raw === undefined) return "-";
  if (Array.isArray(raw)) {
    const parts = raw
      .map(item => (item === null || item === undefined ? "" : String(item).trim()))
      .filter(Boolean);
    return parts.length ? parts.join(", ") : "-";
  }
  if (typeof raw === "boolean") return raw ? "true" : "false";
  const text = String(raw).trim();
  return text === "" ? "-" : text;
}

function toFiniteOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "boolean") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function isCountableOnlyField(field: PivotField): boolean {
  return (
    field.format === "text" ||
    (field.kind === "dimension" && field.format !== "number" && field.format !== "currency" && field.format !== "percent") ||
    field.id === "__records" ||
    field.id === "__orders"
  );
}

export function getMeasureAggs(field: PivotField): Agg[] {
  if (isCountableOnlyField(field)) {
    const allowed = (field.aggs ?? []).filter(a => a !== "sum" && a !== "average");
    return allowed.length ? allowed : ["distinct", "count", "percent"];
  }
  return field.aggs?.length ? [...field.aggs] : ["sum"];
}

export function getDefaultMeasureAgg(field: PivotField): Agg {
  if (isCountableOnlyField(field)) {
    return field.aggs?.find(a => a === "distinct" || a === "count") ?? "distinct";
  }
  return field.aggs?.[0] ?? "sum";
}

function orderedValues(field: PivotField, records: readonly PivotRecord[], locale: PivotLocale = "en"): string[] {
  const seen = new Set<string>();
  for (const r of records) seen.add(formatDimensionCell(r[field.id]));
  const order = field.values ?? [];
  const known = order.filter(v => seen.has(v));
  const rest = [...seen].filter(v => !order.includes(v)).sort((a, b) => a.localeCompare(b, locale === "zh" ? "zh-CN" : "en"));
  return [...known, ...rest];
}

function aggregate(records: readonly PivotRecord[], spec: ValueSpec, denominator: number): number {
  if (!records.length) return spec.agg === "count" || spec.agg === "distinct" ? 0 : NaN;
  const id = spec.field.id;
  const countableOnly = isCountableOnlyField(spec.field);
  switch (spec.agg) {
    case "count": return records.length;
    case "distinct": {
      const distinct = new Set<string>();
      for (const r of records) {
        const val = formatDimensionCell(r[id]);
        if (val !== "-") distinct.add(val);
      }
      return distinct.size;
    }
    case "average": {
      let sum = 0;
      let validCount = 0;
      for (const r of records) {
        const n = toFiniteOrNull(r[id]);
        if (n !== null) {
          sum += n;
          validCount += 1;
        }
      }
      return validCount > 0 ? sum / validCount : NaN;
    }
    case "percent": {
      const part = countableOnly ? records.length : records.reduce((s, r) => s + (toFiniteOrNull(r[id]) ?? 0), 0);
      return denominator ? (part / denominator) * 100 : NaN;
    }
    default: return records.reduce((s, r) => s + (toFiniteOrNull(r[id]) ?? 0), 0);
  }
}

export function valueSpecs(layout: PivotLayout, fields: readonly PivotField[], locale: PivotLocale = "en", implicitCountLabel?: string): ValueSpec[] {
  const map = fieldMap(fields);
  const specs = layout.values.flatMap(chip => {
    const field = map.get(chip.field);
    if (!field) return [];
    const fallbackAgg = getDefaultMeasureAgg(field);
    const agg = chip.agg && (!isCountableOnlyField(field) || (chip.agg !== "sum" && chip.agg !== "average"))
      ? chip.agg
      : fallbackAgg;
    return [{ id: chip.id, field, agg, heat: !!chip.heat, implicit: false }];
  });
  if (specs.length) return specs;
  // Without a value the pivot still counts records, so rows and columns alone read as a crosstab.
  return [{ id: "implicit-count", field: { id: "__records", label: implicitCountLabel ?? (locale === "zh" ? "记录数" : "Records"), kind: "measure", format: "number", aggs: ["count"] }, agg: "count", heat: false, implicit: true }];
}

export function computePivot(records: readonly PivotRecord[], fields: readonly PivotField[], layout: PivotLayout, exclusions: PivotExclusions, locale: PivotLocale = "en", implicitCountLabel?: string): PivotResult {
  const map = fieldMap(fields);
  const rowFields = layout.rows.map(c => map.get(c.field)).filter((f): f is PivotField => !!f);
  const colFields = layout.columns.map(c => map.get(c.field)).filter((f): f is PivotField => !!f);
  const values = valueSpecs(layout, fields, locale, implicitCountLabel);
  const active = layout.filters.map(c => c.field).filter(id => exclusions[id]?.length);
  const filtered = active.length ? records.filter(r => active.every(id => !exclusions[id].includes(formatDimensionCell(r[id])))) : records;

  const denominators = values.map(v => isCountableOnlyField(v.field)
    ? filtered.length
    : filtered.reduce((s, r) => s + (toFiniteOrNull(r[v.field.id]) ?? 0), 0));

  // Columns: every combination of the column dimensions, a subtotal after each top group when nested, and a total.
  const cols: ColSpec[] = [];
  const walkCols = (recs: readonly PivotRecord[], depth: number, path: string[]) => {
    const field = colFields[depth];
    for (const value of orderedValues(field, recs, locale)) {
      const next = [...path, value];
      const subset = recs.filter(r => formatDimensionCell(r[field.id]) === value);
      if (depth === colFields.length - 1) cols.push({ key: next.join("\u0001"), path: next, kind: "leaf" });
      else {
        walkCols(subset, depth + 1, next);
        cols.push({ key: `${next.join("\u0001")}\u0002sub`, path: next, kind: "subtotal" });
      }
    }
  };
  if (colFields.length) walkCols(filtered, 0, []);
  cols.push({ key: "\u0002total", path: [], kind: "total" });

  const inCol = (r: PivotRecord, col: ColSpec) => col.path.every((v, i) => formatDimensionCell(r[colFields[i].id]) === v);
  const cellsFor = (recs: readonly PivotRecord[]) => cols.flatMap(col => {
    const subset = col.kind === "total" ? recs : recs.filter(r => inCol(r, col));
    return values.map((v, i) => aggregate(subset, v, denominators[i]));
  });

  const walkRows = (recs: readonly PivotRecord[], depth: number, path: string[]): RowNode[] => {
    const field = rowFields[depth];
    return orderedValues(field, recs, locale).map(value => {
      const next = [...path, value];
      const subset = recs.filter(r => formatDimensionCell(r[field.id]) === value);
      const leaf = depth === rowFields.length - 1;
      return { key: next.join("\u0001"), path: next, depth, label: value, leaf, cells: cellsFor(subset), children: leaf ? [] : walkRows(subset, depth + 1, next) };
    });
  };
  const tree = rowFields.length ? walkRows(filtered, 0, []) : [];
  const total = cellsFor(filtered);

  // Heat ranges come from the most detailed cells only, so subtotals never flatten the scale.
  const leafRows: number[][] = [];
  const collect = (nodes: RowNode[]) => nodes.forEach(n => (n.leaf ? leafRows.push(n.cells) : collect(n.children)));
  collect(tree);
  if (!leafRows.length) leafRows.push(total);
  const leafCols = cols.map((c, i) => [c, i] as const).filter(([c]) => c.kind === "leaf" || !colFields.length).map(([, i]) => i);
  const range = values.map((_, vi) => {
    let min = Infinity, max = -Infinity;
    for (const cells of leafRows) for (const ci of leafCols) {
      const v = cells[ci * values.length + vi];
      if (Number.isFinite(v)) { min = Math.min(min, v); max = Math.max(max, v); }
    }
    return { min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 0 };
  });

  // Header rows: one per column dimension. Leaf groups merge while they share a prefix.
  const headers: HeaderCell[][] = colFields.map((_, level) => {
    const row: HeaderCell[] = [];
    cols.forEach(col => {
      let kind: HeaderCell["kind"], label: string, mergeKey: string;
      // Totals label the bottom header row, next to the leaf labels they sum; the rows above stay blank.
      const bottom = level === colFields.length - 1;
      if (col.kind === "total") { kind = bottom ? "total" : "blank"; label = bottom ? (locale === "zh" ? "合计" : "Total") : ""; mergeKey = `t${col.key}`; }
      else if (col.kind === "subtotal") {
        const inside = level < col.path.length - 1;
        kind = bottom ? "subtotal" : inside ? "group" : "blank";
        label = bottom ? (locale === "zh" ? `${col.path[col.path.length - 1]} 小计` : `${col.path[col.path.length - 1]} total`) : inside ? col.path[level] : "";
        mergeKey = kind === "group" ? `g${col.path.slice(0, level + 1).join("\u0001")}` : `s${col.key}${level}`;
      } else {
        const last = level === colFields.length - 1;
        kind = last && values.length === 1 ? "leaf" : "group";
        label = col.path[level];
        mergeKey = last ? `l${col.key}` : `g${col.path.slice(0, level + 1).join("\u0001")}`;
      }
      const prev = row[row.length - 1];
      if (prev && prev.key === mergeKey && kind === "group") prev.span += values.length;
      else row.push({ key: mergeKey, label, span: values.length, kind });
    });
    return row;
  });

  return { rowFields, colFields, values, cols, headers, measureRow: values.length > 1, tree, total, range, recordCount: records.length, filteredCount: filtered.length };
}

/* Formatting */

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatCell(value: number, spec: ValueSpec, locale: PivotLocale = "en", masked = false): string {
  if (!Number.isFinite(value)) return "";
  if (spec.agg === "count" || spec.agg === "distinct") return whole.format(value);
  if (spec.agg === "percent") return `${one.format(value)}%`;
  switch (spec.field.format) {
    case "currency": {
      const symbol = locale === "zh" ? "¥" : "$";
      const raw = `${symbol}${whole.format(value)}`;
      return masked ? obfuscateMoney(raw, true) : raw;
    }
    case "percent": return `${one.format(value)}%`;
    default: {
      if (masked && spec.field.format === "number") {
        const symbol = locale === "zh" ? "¥" : "$";
        return obfuscateMoney(`${symbol}${whole.format(value)}`, true);
      }
      return spec.agg === "average" ? one.format(value) : whole.format(value);
    }
  }
}

export function valueLabel(spec: ValueSpec, locale: PivotLocale = "en", implicitCountLabel?: string): string {
  if (spec.implicit) return implicitCountLabel ?? (spec.field.label || (locale === "zh" ? "记录数" : "Records"));
  const aggText = getAggLabel(spec.agg, locale);
  return locale === "zh" ? `${spec.field.label}（${aggText}）` : `${spec.field.label} (${aggText.toLowerCase()})`;
}

/* CSV of the whole pivot, every level expanded, one column per row dimension. */

const csvCell = (value: string | number) => {
  const rawText = typeof value === "number" ? (Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "") : value;
  const text = rawText.replace(/[\u2060\u2061]/g, "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function pivotToCsv(result: PivotResult, locale: PivotLocale = "en", masked = false): string {
  const totalWord = locale === "zh" ? "合计" : "Total";
  const grandTotalWord = locale === "zh" ? "总计" : "Grand total";
  const { rowFields, values, cols, tree, total } = result;
  const formatCells = (cells: number[]) =>
    cells.map((v, idx) => {
      const spec = values[idx % values.length];
      if (
        masked &&
        spec &&
        (spec.field.format === "currency" || spec.field.format === "number") &&
        spec.agg !== "count" &&
        spec.agg !== "distinct" &&
        spec.agg !== "percent"
      ) {
        return formatCell(v, spec, locale, true);
      }
      return v;
    });
  const lead = rowFields.length ? rowFields.map(f => f.label) : [""];
  const header = [...lead, ...cols.flatMap(col => values.map(v => {
    const place = col.kind === "total"
      ? (result.colFields.length ? totalWord : "")
      : col.kind === "subtotal"
        ? (locale === "zh" ? `${col.path.join(" / ")} 小计` : `${col.path.join(" / ")} total`)
        : col.path.join(" / ");
    return [place, valueLabel(v, locale)].filter(Boolean).join(" / ");
  }))];
  const lines = [header.map(csvCell).join(",")];
  const walk = (nodes: RowNode[]) => nodes.forEach(node => {
    const labels = lead.map((_, i) => i < node.path.length ? node.path[i] : i === node.path.length ? totalWord : "");
    lines.push([...labels, ...formatCells(node.cells)].map(csvCell).join(","));
    walk(node.children);
  });
  walk(tree);
  lines.push([...lead.map((_, i) => (i === 0 ? grandTotalWord : "")), ...formatCells(total)].map(csvCell).join(","));
  return lines.join("\n");
}
