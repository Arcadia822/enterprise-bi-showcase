"use client";

import {
  Fragment,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ArrowDown, ArrowUp, ChevronDown, Table2 } from "lucide-react";
import { EmptyState } from "../empty-state/empty-state.tsx";
import { EntityRelationValue } from "../entity-relation/entity-relation-value";
import {
  FilterToolbar,
  type FilterChip,
  type FilterToolbarProps,
} from "../filter-toolbar/filter-toolbar.tsx";
import {
  SavedViewTabs,
  type SavedViewTabsProps,
} from "../saved-view-tabs/saved-view-tabs.tsx";
import { ScrollArea } from "../scroll-area/scroll-area.tsx";
import {
  SortableDataTable,
  sortTableRows,
  type DataColumn,
  type SortState,
  type SortableDataTableProps,
} from "../sortable-data-table/sortable-data-table.tsx";
import { extractRowEntityRelation } from "../../lib/table-schema";
import styles from "./data-table-page-layout.module.css";

export type DataTableDensity = "compact" | "standard" | "comfortable";

export interface DataTableColumn<T> extends DataColumn<T> {
  /** Column default visibility when visibleColumns is uncontrolled (defaults to true). */
  readonly defaultVisible?: boolean;
  /** Pin this column as primary/non-hideable in DisplayMenu and sticky-first-column layout. */
  readonly pinned?: boolean;
  /** Minimum pixel width when interactively resizing columns (default 84). */
  readonly minWidth?: number;
  /** Maximum pixel width when interactively resizing columns (default 640). */
  readonly maxWidth?: number;
  /** Optional alignment override (numeric columns default to 'end'). */
  readonly align?: "start" | "end";
}

export interface DataTableSummaryItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly subValue?: ReactNode;
}

export interface DataTableRowGroup<T> {
  readonly key: string;
  readonly label: ReactNode;
  readonly rows: readonly T[];
  readonly meta?: ReactNode;
}

export interface DataTableCustomBodyContext<T> {
  readonly rows: readonly T[];
  readonly groups: readonly DataTableRowGroup<T>[];
  readonly visibleColumns: readonly DataTableColumn<T>[];
  readonly density: DataTableDensity;
  readonly showGridlines: boolean;
}

export interface DataTablePageLayoutProps<T extends Record<string, unknown>> {
  /** Optional single-line toolbar title (omit when AppShell header already displays the page title). */
  readonly title?: ReactNode;
  /** Optional SavedViewTabs configuration or custom view tabs row rendered at the top of the Helper Header. */
  readonly savedViews?: SavedViewTabsProps | ReactNode;
  /** Optional full Helper Header filter bar slot (used by @local-bi/app-shell/layouts to inject FilterBar + DisplayMenu). */
  readonly filterBar?: ReactNode;
  /** Optional Ghost NavTabs placed on the left of the legacy toolbar when filterBar is omitted. */
  readonly tabs?: ReactNode;
  /** Optional search control rendered cleanly in the legacy toolbar when filterBar is omitted. */
  readonly search?: ReactNode;
  /** Optional right-aligned toolbar action buttons when filterBar is omitted. */
  readonly actions?: ReactNode;
  /** Active FilterToolbar chips (legacy fallback when filterBar is omitted). */
  readonly filters?: FilterChip[];
  readonly onRemoveFilter?: (id: string) => void;
  readonly onClearAllFilters?: () => void;
  readonly addFilter?: FilterToolbarProps["addFilter"];
  readonly filterToolbarLabel?: string;
  readonly filterToolbarExtra?: ReactNode;
  /** Optional status/error banners above the table. */
  readonly banners?: ReactNode;
  /** Rows rendered in the table. */
  readonly rows: T[];
  /** Column definitions (cells are strictly single-line). */
  readonly columns: DataTableColumn<T>[];
  readonly rowKey: keyof T | ((row: T) => string);
  readonly caption?: string;
  readonly emptyMessage?: string;
  /** Optional custom EmptyState node rendered when rows.length === 0 in Bitable mode. */
  readonly emptyState?: ReactNode;
  readonly sort?: SortState | null;
  readonly defaultSort?: SortState | null;
  readonly externalSort?: boolean;
  readonly onSortChange?: (sort: SortState) => void;
  readonly selectable?: boolean;
  readonly selectedKeys?: string[];
  readonly defaultSelectedKeys?: string[];
  readonly onSelectionChange?: (keys: string[]) => void;
  readonly itemName?: { one: string; other: string };
  readonly onRowClick?: SortableDataTableProps<T>["onRowClick"];
  readonly onBeforeEntityNavigate?: () => void;
  readonly tableTestId?: string;
  readonly getRowTestId?: (row: T, index: number) => string;
  /** Enable full-bleed Bitable table layout (sticky header, sticky primary column, resize, density, gridlines, grouping). */
  readonly bitable?: boolean;
  /** Fill parent height edge-to-edge without outer card border (for fullBleed shell routes). */
  readonly fullBleed?: boolean;
  /** Row height density in Bitable mode. */
  readonly density?: DataTableDensity;
  /** Draw vertical column hairlines in Bitable mode. */
  readonly showGridlines?: boolean;
  /** Explicit column display order (column keys). */
  readonly columnOrder?: readonly string[];
  /** Column visibility map keyed by column key (omitted keys default to column.defaultVisible ?? true). */
  readonly visibleColumns?: Readonly<Record<string, boolean>>;
  /** Interactive column resize widths in px. */
  readonly columnWidths?: Readonly<Record<string, number>>;
  readonly onColumnWidthsChange?: (next: Record<string, number>) => void;
  /** Allow drag/keyboard column resizing in Bitable mode (default true). */
  readonly resizableColumns?: boolean;
  /** Pin the first visible data column horizontally on scroll in Bitable mode (default true). */
  readonly stickyFirstColumn?: boolean;
  /** Active grouping field key ('none' or empty disables grouping). */
  readonly groupBy?: string;
  /** Optional custom group key extractor for rows (defaults to String(row[groupBy] ?? '')). */
  readonly getGroupKey?: (row: T, groupBy: string) => string;
  /** Optional formatter for group header label. */
  readonly formatGroupLabel?: (groupKey: string, rows: readonly T[], groupBy: string) => ReactNode;
  /** Optional extra summary metadata rendered on each group header row. */
  readonly renderGroupMeta?: (groupKey: string, rows: readonly T[], groupBy: string) => ReactNode;
  /** Show bottom summary bar in Bitable mode (when summaryItems or rowCountLabel is provided). */
  readonly showSummaryBar?: boolean;
  /** Declarative domain-agnostic summary metrics displayed in the bottom summary bar (static or derived from active rows). */
  readonly summaryItems?:
    | readonly DataTableSummaryItem[]
    | ((rows: readonly T[]) => readonly DataTableSummaryItem[]);
  /** Optional custom row count label in the bottom summary bar (static or derived from active rows). */
  readonly rowCountLabel?: ReactNode | ((rows: readonly T[]) => ReactNode);
  /** Increment to reset uncontrolled interactive column widths back to column defaults. */
  readonly resetWidthsKey?: number;
  /** Optional locale for built-in table accessibility labels ('zh' | 'en', default 'en'). */
  readonly locale?: "zh" | "en";
  /** Forward privacy-mask redaction flag to declarative EntityRelationValue cells. */
  readonly privacyMask?: boolean;
  /** Optional custom body renderer (e.g. for alternate Kanban/Timeline/Calendar view modes). */
  readonly renderBody?: (ctx: DataTableCustomBodyContext<T>) => ReactNode;
  /** Optional footer slot (e.g. pagination or batch actions). */
  readonly footer?: ReactNode;
  readonly className?: string;
  readonly testId?: string;
}

function isSavedViewTabsConfig(value: unknown): value is SavedViewTabsProps {
  return (
    typeof value === "object" &&
    value !== null &&
    !isValidElement(value) &&
    "builtInViews" in value &&
    "customViews" in value &&
    "onSelectBuiltIn" in value
  );
}

function getRowId<T extends Record<string, unknown>>(
  row: T,
  rowKey: keyof T | ((row: T) => string),
  index: number,
): string {
  if (typeof rowKey === "function") return rowKey(row);
  const raw = row[rowKey];
  return raw == null ? String(index) : String(raw);
}

function parseNumericWidth(width: number | string | undefined, isFirst: boolean): number {
  if (typeof width === "number" && Number.isFinite(width) && width > 0) {
    return Math.round(width);
  }
  if (typeof width === "string") {
    const parsed = Number.parseFloat(width);
    if (Number.isFinite(parsed) && width.trim().endsWith("px") && parsed > 0) {
      return Math.round(parsed);
    }
  }
  return isFirst ? 220 : 148;
}

export function DataTablePageLayout<T extends Record<string, unknown>>({
  title,
  savedViews,
  filterBar,
  tabs,
  search,
  actions,
  filters,
  onRemoveFilter,
  onClearAllFilters,
  addFilter,
  filterToolbarLabel,
  filterToolbarExtra,
  banners,
  rows,
  columns,
  rowKey,
  caption,
  emptyMessage,
  emptyState,
  sort: controlledSort,
  defaultSort = null,
  externalSort = false,
  onSortChange,
  selectable = false,
  selectedKeys: controlledSelectedKeys,
  defaultSelectedKeys = [],
  onSelectionChange,
  itemName,
  onRowClick,
  onBeforeEntityNavigate,
  tableTestId,
  getRowTestId,
  bitable,
  fullBleed,
  density = "standard",
  showGridlines = false,
  columnOrder,
  visibleColumns,
  columnWidths: controlledColumnWidths,
  onColumnWidthsChange,
  resizableColumns = true,
  stickyFirstColumn = true,
  groupBy,
  getGroupKey,
  formatGroupLabel,
  renderGroupMeta,
  showSummaryBar = false,
  summaryItems,
  rowCountLabel,
  resetWidthsKey,
  locale = "en",
  privacyMask = false,
  renderBody,
  footer,
  className,
  testId,
}: DataTablePageLayoutProps<T>) {
  const isZh = locale === "zh";
  const useBitable =
    bitable ??
    Boolean(
      savedViews ||
        filterBar ||
        fullBleed ||
        columnOrder ||
        visibleColumns ||
        (groupBy && groupBy !== "none") ||
        showGridlines ||
        density !== "standard" ||
        showSummaryBar ||
        renderBody,
    );
  const isFullBleed = fullBleed ?? Boolean(savedViews || filterBar);

  const [internalSort, setInternalSort] = useState<SortState | null>(defaultSort);
  const activeSort = controlledSort !== undefined ? controlledSort : internalSort;

  const [internalSelected, setInternalSelected] = useState<string[]>(defaultSelectedKeys);
  const activeSelected =
    controlledSelectedKeys !== undefined ? controlledSelectedKeys : internalSelected;
  const selectedSet = useMemo(() => new Set(activeSelected), [activeSelected]);

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [internalWidths, setInternalWidths] = useState<Record<string, number>>({});
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const lastResetWidthsKeyRef = useRef(resetWidthsKey);

  useEffect(() => {
    if (resetWidthsKey !== lastResetWidthsKeyRef.current) {
      lastResetWidthsKeyRef.current = resetWidthsKey;
      setInternalWidths({});
    }
  }, [resetWidthsKey]);

  useEffect(
    () => () => {
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    },
    [],
  );

  const orderedVisibleColumns = useMemo(() => {
    const byKey = new Map<string, DataTableColumn<T>>();
    for (const col of columns) {
      byKey.set(col.key, col);
    }
    const ordered: DataTableColumn<T>[] = [];
    if (columnOrder && columnOrder.length > 0) {
      for (const key of columnOrder) {
        const found = byKey.get(key);
        if (found) {
          ordered.push(found);
          byKey.delete(key);
        }
      }
    }
    for (const col of byKey.values()) {
      ordered.push(col);
    }
    const visible = ordered.filter((col) => {
      if (col.pinned) return true;
      if (visibleColumns && col.key in visibleColumns) {
        return visibleColumns[col.key] !== false;
      }
      return col.defaultVisible !== false;
    });
    return visible.length > 0 ? visible : ordered.slice(0, 1);
  }, [columnOrder, columns, visibleColumns]);

  const effectiveWidths = useMemo(() => {
    const map: Record<string, number> = {};
    orderedVisibleColumns.forEach((col, idx) => {
      const external = controlledColumnWidths?.[col.key];
      const internal = internalWidths[col.key];
      const fallback = parseNumericWidth(col.width, idx === 0);
      map[col.key] = external ?? internal ?? fallback;
    });
    return map;
  }, [controlledColumnWidths, internalWidths, orderedVisibleColumns]);

  const totalTableWidth = useMemo(() => {
    let sum = selectable ? 44 : 0;
    for (const col of orderedVisibleColumns) {
      sum += effectiveWidths[col.key] ?? 148;
    }
    return sum;
  }, [effectiveWidths, orderedVisibleColumns, selectable]);

  const sortedRows = useMemo(
    () => (externalSort ? rows : sortTableRows(rows, columns, activeSort)),
    [activeSort, columns, externalSort, rows],
  );

  const activeGroupField = groupBy && groupBy !== "none" ? groupBy : null;

  const groupedRows = useMemo<DataTableRowGroup<T>[]>(() => {
    if (!activeGroupField) {
      return [{ key: "__all__", label: "", rows: sortedRows }];
    }
    const buckets = new Map<string, T[]>();
    for (const row of sortedRows) {
      const rawKey = getGroupKey
        ? getGroupKey(row, activeGroupField)
        : String(row[activeGroupField] ?? "—");
      const key = rawKey.trim() || "—";
      const list = buckets.get(key);
      if (list) list.push(row);
      else buckets.set(key, [row]);
    }
    return Array.from(buckets.entries()).map(([key, bucketRows]) => ({
      key,
      label: formatGroupLabel ? formatGroupLabel(key, bucketRows, activeGroupField) : key,
      rows: bucketRows,
      meta: renderGroupMeta ? renderGroupMeta(key, bucketRows, activeGroupField) : undefined,
    }));
  }, [activeGroupField, formatGroupLabel, getGroupKey, renderGroupMeta, sortedRows]);

  const handleSortToggle = (col: DataTableColumn<T>) => {
    if (col.sortable === false) return;
    const nextDir =
      activeSort?.key === col.key
        ? activeSort.direction === "asc"
          ? "desc"
          : "asc"
        : col.defaultSortDirection ?? "asc";
    const next: SortState = { key: col.key, direction: nextDir };
    if (controlledSort === undefined) {
      setInternalSort(next);
    }
    onSortChange?.(next);
  };

  const updateSelection = (nextKeys: string[]) => {
    if (controlledSelectedKeys === undefined) {
      setInternalSelected(nextKeys);
    }
    onSelectionChange?.(nextKeys);
  };

  const toggleAllRows = () => {
    const allIds = sortedRows.map((row, idx) => getRowId(row, rowKey, idx));
    const allSelected = allIds.length > 0 && allIds.every((id) => selectedSet.has(id));
    updateSelection(allSelected ? [] : allIds);
  };

  const toggleSingleRow = (id: string) => {
    const next = selectedSet.has(id)
      ? activeSelected.filter((entry) => entry !== id)
      : [...activeSelected, id];
    updateSelection(next);
  };

  const updateColumnWidth = (col: DataTableColumn<T>, nextWidth: number) => {
    const min = col.minWidth ?? 84;
    const max = col.maxWidth ?? 640;
    const clamped = Math.round(Math.min(max, Math.max(min, nextWidth)));
    const next = { ...effectiveWidths, [col.key]: clamped };
    if (controlledColumnWidths === undefined) {
      setInternalWidths((prev) => ({ ...prev, [col.key]: clamped }));
    }
    onColumnWidthsChange?.(next);
  };

  const startResize = (col: DataTableColumn<T>, event: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizableColumns || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = effectiveWidths[col.key] ?? parseNumericWidth(col.width, false);
    const onMove = (moveEvent: PointerEvent) => {
      updateColumnWidth(col, startWidth + (moveEvent.clientX - startX));
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      resizeCleanupRef.current = null;
    };
    resizeCleanupRef.current?.();
    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const handleResizeKeyDown = (col: DataTableColumn<T>, event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!resizableColumns) return;
    const step = event.shiftKey ? 32 : 12;
    const current = effectiveWidths[col.key] ?? parseNumericWidth(col.width, false);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      updateColumnWidth(col, current + step);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      updateColumnWidth(col, current - step);
    }
  };

  const showLegacyToolbar = !filterBar && Boolean(title || tabs || search || actions);
  const showLegacyFilters =
    !filterBar && Boolean((filters && filters.length > 0) || addFilter || filterToolbarExtra);
  const hasHelperHeader = Boolean(savedViews || filterBar);

  const allRowIds = useMemo(
    () => sortedRows.map((row, idx) => getRowId(row, rowKey, idx)),
    [rowKey, sortedRows],
  );
  const allRowsSelected = allRowIds.length > 0 && allRowIds.every((id) => selectedSet.has(id));
  const someRowsSelected = allRowIds.some((id) => selectedSet.has(id));
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someRowsSelected && !allRowsSelected;
    }
  }, [allRowsSelected, someRowsSelected]);

  const flatRowIndexByRow = useMemo(() => {
    const map = new Map<T, number>();
    sortedRows.forEach((row, idx) => {
      if (!map.has(row)) {
        map.set(row, idx);
      }
    });
    return map;
  }, [sortedRows]);

  const renderBitableCell = (row: T, col: DataTableColumn<T>, isFirstDataCol: boolean) => {
    const rawValue = row[col.key];
    const alignEnd = col.align === "end" || col.numeric === true;
    let cellContent: ReactNode;
    if (col.render) {
      cellContent = col.render(rawValue, row);
    } else if (col.entityRelation) {
      const extracted = extractRowEntityRelation(row, {
        id: col.key,
        entityRelation: col.entityRelation,
      });
      const displayText =
        extracted?.displayValue === null || extracted?.displayValue === undefined
          ? ""
          : String(extracted.displayValue);
      cellContent = extracted ? (
        <EntityRelationValue
          entityType={extracted.entityType}
          entityId={extracted.entityId}
          relation={extracted.relation}
          row={row}
          label={displayText}
          fallback="—"
          masked={privacyMask}
          sourceContext={col.entitySourceContext}
          onBeforeNavigate={onBeforeEntityNavigate}
        />
      ) : rawValue == null ? (
        "—"
      ) : (
        String(rawValue)
      );
    } else {
      cellContent = rawValue == null ? "—" : String(rawValue);
    }
    const stickyClass =
      stickyFirstColumn && isFirstDataCol
        ? selectable
          ? styles.stickyColAfterSelect
          : styles.stickyCol
        : undefined;
    return (
      <td
        key={col.key}
        className={stickyClass}
        data-sticky-col={stickyFirstColumn && isFirstDataCol ? "primary" : undefined}
        data-align={alignEnd ? "end" : undefined}
        data-col-key={col.key}
      >
        {cellContent}
      </td>
    );
  };

  const resolvedRowCountLabel =
    typeof rowCountLabel === "function" ? rowCountLabel(sortedRows) : rowCountLabel;
  const resolvedSummaryItems =
    typeof summaryItems === "function" ? summaryItems(sortedRows) : summaryItems;

  const defaultSummaryCount =
    resolvedRowCountLabel ??
    (itemName
      ? `${sortedRows.length} ${sortedRows.length === 1 ? itemName.one : itemName.other}`
      : isZh
        ? `${sortedRows.length} 条记录`
        : `${sortedRows.length} records`);

  const handleRowActivate = (
    row: T,
    event: ReactMouseEvent<HTMLTableRowElement> | ReactKeyboardEvent<HTMLTableRowElement>,
  ) => {
    if (!onRowClick) return;
    if ("button" in event && typeof window !== "undefined" && window.getSelection()?.toString()) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest(
        "button, a, input, select, textarea, label, [role='button'], [role='checkbox'], [data-select-cell='true']",
      )
    ) {
      return;
    }
    onRowClick(row, event);
  };

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-layout="data-table"
      data-bitable={useBitable ? "true" : undefined}
      data-full-bleed={isFullBleed ? "true" : undefined}
      data-single-line-cells="true"
      data-testid={testId}
    >
      {hasHelperHeader ? (
        <div className={styles.helperHeader} data-testid="data-table-helper-header">
          {savedViews ? (
            <div className={styles.viewsRow} data-testid="data-table-views-row">
              {isSavedViewTabsConfig(savedViews) ? (
                <SavedViewTabs {...savedViews} />
              ) : (
                savedViews
              )}
            </div>
          ) : null}
          {filterBar ? (
            <div className={styles.filterBarWrap} data-testid="data-table-filter-bar-wrap">
              {filterBar}
            </div>
          ) : null}
        </div>
      ) : null}

      {showLegacyToolbar ? (
        <div className={styles.toolbar} data-testid="data-table-toolbar">
          <div className={styles.toolbarLeft}>
            {title ? <h2 className={styles.toolbarTitle}>{title}</h2> : null}
            {tabs}
          </div>
          {search || actions ? (
            <div className={styles.toolbarRight}>
              {search ? <div className={styles.searchSlot}>{search}</div> : null}
              {actions}
            </div>
          ) : null}
        </div>
      ) : null}

      {showLegacyFilters ? (
        <div className={styles.filterRow} data-testid="data-table-filter-row">
          <FilterToolbar
            filters={filters ?? []}
            onRemove={onRemoveFilter ?? (() => {})}
            onClearAll={onClearAllFilters}
            addFilter={addFilter}
            label={filterToolbarLabel}
          >
            {filterToolbarExtra}
          </FilterToolbar>
        </div>
      ) : null}

      {banners ? <div className={styles.banners}>{banners}</div> : null}

      {renderBody ? (
        renderBody({
          rows: sortedRows,
          groups: groupedRows,
          visibleColumns: orderedVisibleColumns,
          density,
          showGridlines,
        })
      ) : useBitable ? (
        <div className={styles.bitableFrame} data-testid="data-table-bitable-frame">
          {sortedRows.length === 0 ? (
            <div className={styles.emptyWrap} data-testid="data-table-empty">
              {emptyState ?? (
                <EmptyState
                  icon={<Table2 size={20} strokeWidth={1.75} aria-hidden="true" />}
                  title={emptyMessage ?? (isZh ? "暂无匹配记录" : "No matching records")}
                />
              )}
            </div>
          ) : (
            <ScrollArea
              axis="both"
              className={styles.bitableScrollWrap}
              viewportClassName={styles.bitableScrollViewport}
            >
              <table
                className={styles.bitableTable}
                style={{ width: `${totalTableWidth}px`, minWidth: "100%" }}
                data-density={density}
                data-gridlines={showGridlines ? "true" : undefined}
                data-testid={tableTestId}
              >
                {caption ? <caption>{caption}</caption> : null}
                <colgroup>
                  {selectable ? <col style={{ width: "44px" }} /> : null}
                  {orderedVisibleColumns.map((col) => (
                    <col key={col.key} style={{ width: `${effectiveWidths[col.key]}px` }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {selectable ? (
                      <th
                        className={[
                          styles.selectCol,
                          stickyFirstColumn ? styles.stickySelectCol : undefined,
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        data-sticky-col={stickyFirstColumn ? "select" : undefined}
                        data-select-cell="true"
                      >
                        <label className={styles.selectHit}>
                          <input
                            ref={selectAllRef}
                            type="checkbox"
                            className={styles.selectCheckbox}
                            checked={allRowsSelected}
                            aria-label={isZh ? "全选" : "Select all rows"}
                            onChange={toggleAllRows}
                          />
                        </label>
                      </th>
                    ) : null}
                    {orderedVisibleColumns.map((col, idx) => {
                      const isFirstDataCol = idx === 0;
                      const alignEnd = col.align === "end" || col.numeric === true;
                      const isSorted = activeSort?.key === col.key;
                      const sortable = col.sortable !== false;
                      const ariaSort = isSorted
                        ? activeSort?.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined;
                      const stickyClass =
                        stickyFirstColumn && isFirstDataCol
                          ? selectable
                            ? styles.stickyColAfterSelect
                            : styles.stickyCol
                          : undefined;
                      return (
                        <th
                          key={col.key}
                          scope="col"
                          aria-sort={ariaSort}
                          className={stickyClass}
                          data-sticky-col={stickyFirstColumn && isFirstDataCol ? "primary" : undefined}
                          data-align={alignEnd ? "end" : undefined}
                          data-col-key={col.key}
                        >
                          {sortable ? (
                            <button
                              type="button"
                              className={styles.sortBtn}
                              data-active={isSorted ? "true" : undefined}
                              onClick={() => handleSortToggle(col)}
                            >
                              <span className={styles.sortLabel}>{col.label}</span>
                              {isSorted ? (
                                activeSort?.direction === "asc" ? (
                                  <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
                                ) : (
                                  <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
                                )
                              ) : (
                                <ArrowUp
                                  size={12}
                                  strokeWidth={1.75}
                                  className={styles.sortGhost}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          ) : (
                            <span className={styles.sortLabel}>{col.label}</span>
                          )}
                          {resizableColumns ? (
                            <div
                              role="separator"
                              aria-orientation="vertical"
                              aria-label={
                                isZh ? `调整 ${col.label} 列宽` : `Resize ${col.label}`
                              }
                              aria-valuenow={effectiveWidths[col.key]}
                              aria-valuemin={col.minWidth ?? 84}
                              aria-valuemax={col.maxWidth ?? 640}
                              tabIndex={0}
                              className={styles.colResizeHandle}
                              onPointerDown={(e) => startResize(col, e)}
                              onKeyDown={(e) => handleResizeKeyDown(col, e)}
                              onDoubleClick={() =>
                                updateColumnWidth(col, parseNumericWidth(col.width, idx === 0))
                              }
                            />
                          ) : null}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {groupedRows.map((group) => {
                    const isCollapsed = Boolean(activeGroupField && collapsedGroups[group.key]);
                    const totalColSpan = orderedVisibleColumns.length + (selectable ? 1 : 0);
                    return (
                      <Fragment key={group.key}>
                        {activeGroupField ? (
                          <tr className={styles.groupRow} data-group-key={group.key}>
                            <td colSpan={totalColSpan}>
                              <button
                                type="button"
                                className={styles.groupToggleBtn}
                                aria-expanded={!isCollapsed}
                                onClick={() =>
                                  setCollapsedGroups((prev) => ({
                                    ...prev,
                                    [group.key]: !prev[group.key],
                                  }))
                                }
                              >
                                <ChevronDown
                                  size={13}
                                  strokeWidth={2}
                                  className={styles.groupChevron}
                                  data-collapsed={isCollapsed ? "true" : undefined}
                                  aria-hidden="true"
                                />
                                <span className={styles.groupHeaderLabel}>{group.label}</span>
                                <span className={styles.groupHeaderCount}>{group.rows.length}</span>
                                {group.meta ? (
                                  <span className={styles.groupHeaderMeta}>{group.meta}</span>
                                ) : null}
                              </button>
                            </td>
                          </tr>
                        ) : null}
                        {!isCollapsed
                          ? group.rows.map((row, rowIdx) => {
                              const flatIdx = flatRowIndexByRow.get(row) ?? rowIdx;
                              const id = getRowId(row, rowKey, flatIdx);
                              const isSelected = selectedSet.has(id);
                              return (
                                <tr
                                  key={id}
                                  className={styles.bitableRow}
                                  data-clickable={onRowClick ? "true" : undefined}
                                  data-selected={isSelected ? "true" : undefined}
                                  data-testid={getRowTestId ? getRowTestId(row, flatIdx) : undefined}
                                  tabIndex={onRowClick ? 0 : undefined}
                                  onClick={onRowClick ? (e) => handleRowActivate(row, e) : undefined}
                                  onKeyDown={
                                    onRowClick
                                      ? (e) => {
                                          if (e.target !== e.currentTarget) return;
                                          if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            handleRowActivate(row, e);
                                          }
                                        }
                                      : undefined
                                  }
                                >
                                  {selectable ? (
                                    <td
                                      className={[
                                        styles.selectCol,
                                        stickyFirstColumn ? styles.stickySelectCol : undefined,
                                      ]
                                        .filter(Boolean)
                                        .join(" ")}
                                      data-sticky-col={stickyFirstColumn ? "select" : undefined}
                                      data-select-cell="true"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <label className={styles.selectHit}>
                                        <input
                                          type="checkbox"
                                          className={styles.selectCheckbox}
                                          checked={isSelected}
                                          aria-label={isZh ? `选择第 ${id} 行` : `Select row ${id}`}
                                          onChange={() => toggleSingleRow(id)}
                                        />
                                      </label>
                                    </td>
                                  ) : null}
                                  {orderedVisibleColumns.map((col, colIdx) =>
                                    renderBitableCell(row, col, colIdx === 0),
                                  )}
                                </tr>
                              );
                            })
                          : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </ScrollArea>
          )}

          {showSummaryBar ? (
            <div className={styles.summaryBar} data-testid="data-table-summary-bar">
              <span className={styles.summaryCount}>{defaultSummaryCount}</span>
              {resolvedSummaryItems && resolvedSummaryItems.length > 0 ? (
                <div className={styles.summaryMetrics}>
                  {resolvedSummaryItems.map((item) => (
                    <span
                      key={item.id}
                      className={styles.summaryItem}
                      data-summary-metric={item.id}
                    >
                      <span className={styles.summaryLabel}>{item.label}</span>
                      <span className={styles.summaryValue}>{item.value}</span>
                      {item.subValue ? (
                        <span className={styles.summarySub}>{item.subValue}</span>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className={styles.tableContainer}>
          <SortableDataTable
            rows={rows}
            columns={columns}
            rowKey={rowKey}
            caption={caption}
            emptyMessage={emptyMessage}
            sort={activeSort}
            defaultSort={defaultSort}
            externalSort={externalSort}
            onSortChange={(next) => {
              if (controlledSort === undefined) {
                setInternalSort(next);
              }
              onSortChange?.(next);
            }}
            selectable={selectable}
            selectedKeys={controlledSelectedKeys}
            defaultSelectedKeys={defaultSelectedKeys}
            onSelectionChange={onSelectionChange}
            itemName={itemName}
            onRowClick={onRowClick}
            onBeforeEntityNavigate={onBeforeEntityNavigate}
            privacyMask={privacyMask}
            tableTestId={tableTestId}
            getRowTestId={getRowTestId}
          />
        </div>
      )}

      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </div>
  );
}

export default DataTablePageLayout;
