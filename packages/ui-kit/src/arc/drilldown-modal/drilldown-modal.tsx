"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowDownWideNarrow,
  ArrowUpDown,
  ArrowUpNarrowWide,
  Check,
  Columns3,
  Download,
} from "lucide-react";
import { Button } from "../button/button";
import { Dialog, DialogContent, type DialogSize } from "../dialog/dialog";
import { EmptyState } from "../empty-state/empty-state";
import {
  EntityRelationProvider,
  useEntityRelationResolver,
} from "../entity-relation/entity-relation-context";
import { Popover, PopoverContent, PopoverTrigger } from "../popover/popover";
import { ScrollArea } from "../scroll-area/scroll-area";
import { SearchField } from "../search-field/search-field";
import {
  SortableDataTable,
  sortTableRows,
  type DataColumn,
  type SortDirection,
  type SortState,
} from "../sortable-data-table/sortable-data-table";
import { Switch } from "../switch/switch";
import styles from "./drilldown-modal.module.css";

export interface DrilldownColumn<T extends Record<string, unknown>> extends DataColumn<T> {
  /** Primary columns remain visible and cannot be hidden in the Display Columns menu. */
  readonly primary?: boolean;
  /** Whether the column is visible by default when the modal opens (defaults to true). */
  readonly defaultVisible?: boolean;
  /** Whether Quick Search inspects this column (defaults to true). */
  readonly searchable?: boolean;
  /** Optional custom extractor returning searchable text for Quick Search (e.g. masked/formatted label). */
  readonly getSearchValue?: (row: T) => string;
}

export interface DrilldownModalLabels {
  readonly close?: string;
  readonly searchLabel?: string;
  readonly searchPlaceholder?: string;
  readonly sortButton?: string;
  readonly sortDirectionLabel?: string;
  readonly sortAscending?: string;
  readonly sortDescending?: string;
  readonly columnsButton?: string;
  readonly columnsMenuTitle?: string;
  readonly showAllColumns?: string;
  readonly exportCsv?: string;
  readonly clearSearch?: string;
  readonly loadingTitle?: string;
  readonly loadingDescription?: string;
  readonly errorTitle?: string;
  readonly emptyTitle?: string;
  readonly emptyDescription?: string;
  readonly emptySearchDescription?: string;
  readonly paginationSummary?: (shown: number, total: number) => string;
  readonly loadMore?: (batchSize: number) => string;
  readonly showAll?: string;
}

export interface DrilldownExportPayload<T extends Record<string, unknown>> {
  readonly rows: readonly T[];
  readonly visibleColumns: readonly DrilldownColumn<T>[];
}

export interface DrilldownEmptyStateConfig {
  readonly icon?: ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
}

export interface DrilldownModalProps<T extends Record<string, unknown>> {
  /** Controlled open state. */
  readonly open: boolean;
  /** Called when the modal requests to close (Escape, overlay click, close button, or entity-relation navigation). */
  readonly onOpenChange: (open: boolean) => void;
  /** Modal dialog title. */
  readonly title: string;
  /** Optional description rendered below the dialog title. */
  readonly description?: string;
  /** Dialog width preset (defaults to "full"). */
  readonly size?: DialogSize;
  /** Optional specialized header slot rendered above the toolbar (e.g. page KPI/summary strip or stage badges). */
  readonly customHeader?: ReactNode;
  /** Complete row dataset for the drilldown view. */
  readonly rows: readonly T[];
  /** Column definitions supporting declarative `entityRelation` bindings and custom renderers. */
  readonly columns: readonly DrilldownColumn<T>[];
  /** Stable unique row key field or extractor. */
  readonly rowKey: keyof T | ((row: T) => string);
  /** Optional initial sort applied when the modal opens or `resetKey` changes. */
  readonly defaultSort?: SortState | null;
  /** Controlled sort override (optional). */
  readonly sort?: SortState | null;
  /** Called whenever the active sort changes via column header click or toolbar Sort picker. */
  readonly onSortChange?: (sort: SortState | null) => void;
  /** Controlled Quick Search query value (optional). */
  readonly searchQuery?: string;
  /** Called whenever Quick Search changes. */
  readonly onSearchQueryChange?: (value: string) => void;
  /** Initial Quick Search query when uncontrolled. */
  readonly defaultSearchQuery?: string;
  /** Optional custom row-level search matcher; defaults to multi-token match across visible searchable columns. */
  readonly rowMatchesSearch?: (
    row: T,
    query: string,
    visibleColumns: readonly DrilldownColumn<T>[],
  ) => boolean;
  /** When true, skips client-side search filtering (use when host already filters `rows`). */
  readonly disableClientSearch?: boolean;
  /** Optional key that resets transient UI state (sort, column visibility, pagination, uncontrolled search) when changed. */
  readonly resetKey?: string | number | null;
  /** Number of rows shown per pagination batch (defaults to 80; set <= 0 to disable pagination). */
  readonly pageSize?: number;
  /** Loading state indicator. */
  readonly loading?: boolean;
  /** Error message to render in EmptyState. */
  readonly error?: string | null;
  /** Optional custom EmptyState override (e.g. access-denied state). */
  readonly emptyState?: DrilldownEmptyStateConfig;
  /** Disables toolbar controls & export (e.g. when access is denied). */
  readonly disabled?: boolean;
  /** Optional export handler; when provided, renders a compact Export action button. */
  readonly onExport?: (payload: DrilldownExportPayload<T>) => void;
  /** Optional callback executed right before any nested EntityRelationValue navigates; defaults to closing the modal. */
  readonly onBeforeEntityNavigate?: () => void;
  /** Optional row click handler forwarded to SortableDataTable. */
  readonly onRowClick?: (row: T) => void;
  /** Singular/plural noun for SortableDataTable accessibility count. */
  readonly itemName?: { one: string; other: string };
  /** Localized UI labels (domain-agnostic defaults). */
  readonly labels?: DrilldownModalLabels;
  /** Optional CSS class applied to DialogContent. */
  readonly className?: string;
  /** Optional `data-testid` applied to DialogContent (defaults to "drilldown-modal"). */
  readonly modalTestId?: string;
  /** Optional `data-testid` applied to the Quick Search input (defaults to "drilldown-quick-search"). */
  readonly searchTestId?: string;
  /** Optional `data-testid` applied to the underlying `<table>` (defaults to "drilldown-table"). */
  readonly tableTestId?: string;
  /** Optional `data-testid` generator applied to each rendered body `<tr>`. */
  readonly getRowTestId?: (row: T, index: number) => string;
}

const DEFAULT_PAGE_SIZE = 80;

const DEFAULT_LABELS: Required<DrilldownModalLabels> = {
  close: "Close dialog",
  searchLabel: "Quick search",
  searchPlaceholder: "Search records...",
  sortButton: "Sort",
  sortDirectionLabel: "Sort direction",
  sortAscending: "Ascending",
  sortDescending: "Descending",
  columnsButton: "Columns",
  columnsMenuTitle: "Display columns",
  showAllColumns: "Show all",
  exportCsv: "Export CSV",
  clearSearch: "Clear search",
  loadingTitle: "Loading records...",
  loadingDescription: "",
  errorTitle: "Unable to load records",
  emptyTitle: "No matching records",
  emptyDescription: "No underlying records are available for this view.",
  emptySearchDescription: "No records match the current search query.",
  paginationSummary: (shown, total) => `Showing ${shown} of ${total} records`,
  loadMore: (batch) => `Load ${batch} more`,
  showAll: "Show all",
};

function buildInitialColumnVisibility<T extends Record<string, unknown>>(
  columns: readonly DrilldownColumn<T>[],
): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  let visibleCount = 0;
  for (const col of columns) {
    const visible = col.primary ? true : col.defaultVisible !== false;
    next[col.key] = visible;
    if (visible) visibleCount += 1;
  }
  if (visibleCount === 0 && columns.length > 0) {
    next[columns[0]!.key] = true;
  }
  return next;
}

function defaultRowMatchesSearch<T extends Record<string, unknown>>(
  row: T,
  query: string,
  searchableColumns: readonly DrilldownColumn<T>[],
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  if (searchableColumns.length === 0) return false;
  const haystack = searchableColumns
    .map((col) => {
      if (col.getSearchValue) return col.getSearchValue(row);
      const raw = row[col.key];
      if (raw === null || raw === undefined) return "";
      if (Array.isArray(raw)) return raw.map((v) => String(v ?? "")).join(" ");
      return String(raw);
    })
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function DrilldownModal<T extends Record<string, unknown>>({
  open,
  onOpenChange,
  title,
  description,
  size = "full",
  customHeader,
  rows,
  columns,
  rowKey,
  defaultSort = null,
  sort: sortProp,
  onSortChange,
  searchQuery: searchQueryProp,
  onSearchQueryChange,
  defaultSearchQuery = "",
  rowMatchesSearch,
  disableClientSearch = false,
  resetKey,
  pageSize = DEFAULT_PAGE_SIZE,
  loading = false,
  error = null,
  emptyState,
  disabled = false,
  onExport,
  onBeforeEntityNavigate,
  onRowClick,
  itemName = { one: "record", other: "records" },
  labels: labelsProp,
  className,
  modalTestId = "drilldown-modal",
  searchTestId = "drilldown-quick-search",
  tableTestId = "drilldown-table",
  getRowTestId,
}: DrilldownModalProps<T>) {
  const ambientResolver = useEntityRelationResolver();
  const labels = useMemo<Required<DrilldownModalLabels>>(
    () => ({ ...DEFAULT_LABELS, ...labelsProp }),
    [labelsProp],
  );

  const effectivePageSize = pageSize > 0 ? pageSize : Number.POSITIVE_INFINITY;
  const [internalSearch, setInternalSearch] = useState<string>(defaultSearchQuery);
  const [internalSort, setInternalSort] = useState<SortState | null>(defaultSort ?? null);
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>(() =>
    buildInitialColumnVisibility(columns),
  );
  const [visibleLimit, setVisibleLimit] = useState<number>(effectivePageSize);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);

  // Synchronously reset transient UI state on modal open or resetKey change to avoid a stale-state frame.
  const [prevSyncState, setPrevSyncState] = useState<{
    open: boolean;
    resetKey: string | number | null | undefined;
  }>({ open, resetKey });

  if (prevSyncState.open !== open || prevSyncState.resetKey !== resetKey) {
    const justOpened = open && !prevSyncState.open;
    const resetChanged = open && prevSyncState.resetKey !== resetKey;
    setPrevSyncState({ open, resetKey });
    if (!open) {
      setSortMenuOpen(false);
      setColumnsMenuOpen(false);
    } else if (justOpened || resetChanged) {
      if (searchQueryProp === undefined) {
        setInternalSearch(defaultSearchQuery);
      }
      if (sortProp === undefined) {
        setInternalSort(defaultSort ?? null);
      }
      setColumnVisibility(buildInitialColumnVisibility(columns));
      setVisibleLimit(effectivePageSize);
      setSortMenuOpen(false);
      setColumnsMenuOpen(false);
    }
  }

  const searchValue = searchQueryProp !== undefined ? searchQueryProp : internalSearch;
  const rawActiveSort = sortProp !== undefined ? sortProp : internalSort;

  const sortableColumns = useMemo(
    () => columns.filter((col) => col.sortable !== false),
    [columns],
  );

  const activeSortColumn = useMemo(
    () => (rawActiveSort ? sortableColumns.find((c) => c.key === rawActiveSort.key) ?? null : null),
    [rawActiveSort, sortableColumns],
  );
  const activeSort: SortState | null = activeSortColumn ? rawActiveSort : null;

  // Keep columnVisibility and uncontrolled internalSort in sync when column schema changes dynamically.
  const columnKeySignature = useMemo(
    () => columns.map((c) => `${c.key}:${c.sortable === false ? 0 : 1}`).join("\u0000"),
    [columns],
  );
  useEffect(() => {
    setColumnVisibility((prev) => {
      const next: Record<string, boolean> = {};
      let visibleCount = 0;
      let changed = Object.keys(prev).length !== columns.length;
      for (const col of columns) {
        const existing = prev[col.key];
        const visible = col.primary
          ? true
          : existing !== undefined
            ? existing
            : col.defaultVisible !== false;
        next[col.key] = visible;
        if (visible) visibleCount += 1;
        if (existing !== visible) changed = true;
      }
      if (visibleCount === 0 && columns.length > 0) {
        next[columns[0]!.key] = true;
        changed = true;
      }
      return changed ? next : prev;
    });
    if (sortProp === undefined) {
      setInternalSort((prev) => {
        if (!prev) return prev;
        const stillSortable = columns.some(
          (col) => col.key === prev.key && col.sortable !== false,
        );
        return stillSortable ? prev : null;
      });
    }
  }, [columnKeySignature, columns, sortProp]);

  useEffect(() => {
    setVisibleLimit(effectivePageSize);
  }, [effectivePageSize, searchValue]);

  const handleSearchChange = useCallback(
    (next: string) => {
      if (searchQueryProp === undefined) {
        setInternalSearch(next);
      }
      onSearchQueryChange?.(next);
      setVisibleLimit(effectivePageSize);
    },
    [effectivePageSize, onSearchQueryChange, searchQueryProp],
  );

  const commitSort = useCallback(
    (next: SortState | null) => {
      if (sortProp === undefined) {
        setInternalSort(next);
      }
      onSortChange?.(next);
    },
    [onSortChange, sortProp],
  );

  const visibleColumns = useMemo<DrilldownColumn<T>[]>(() => {
    const picked = columns.filter((col) =>
      col.primary ? true : (columnVisibility[col.key] ?? col.defaultVisible !== false),
    );
    if (picked.length > 0) return picked;
    return columns.length > 0 ? [columns[0]!] : [];
  }, [columnVisibility, columns]);

  const searchableColumns = useMemo(
    () => visibleColumns.filter((col) => col.searchable !== false),
    [visibleColumns],
  );

  const filteredRows = useMemo<readonly T[]>(() => {
    if (disabled) return [];
    if (disableClientSearch || !searchValue.trim()) return rows;
    if (rowMatchesSearch) {
      return rows.filter((row) => rowMatchesSearch(row, searchValue, visibleColumns));
    }
    return rows.filter((row) => defaultRowMatchesSearch(row, searchValue, searchableColumns));
  }, [
    disableClientSearch,
    disabled,
    rowMatchesSearch,
    rows,
    searchValue,
    searchableColumns,
    visibleColumns,
  ]);

  const sortedRows = useMemo<T[]>(
    () => sortTableRows(filteredRows, columns, activeSort),
    [activeSort, columns, filteredRows],
  );

  const pagedRows = useMemo<T[]>(() => {
    if (!Number.isFinite(visibleLimit) || sortedRows.length <= visibleLimit) {
      return sortedRows;
    }
    return sortedRows.slice(0, visibleLimit);
  }, [sortedRows, visibleLimit]);

  const handleToggleColumn = useCallback(
    (colKey: string, nextVisible: boolean) => {
      setColumnVisibility((prev) => {
        const col = columns.find((c) => c.key === colKey);
        if (!col || col.primary) return prev;
        if (!nextVisible) {
          const currentVisibleCount = columns.filter((c) =>
            c.primary ? true : (prev[c.key] ?? c.defaultVisible !== false),
          ).length;
          if (currentVisibleCount <= 1) return prev;
        }
        return { ...prev, [colKey]: nextVisible };
      });
    },
    [columns],
  );

  const handleShowAllColumns = useCallback(() => {
    const next: Record<string, boolean> = {};
    for (const col of columns) {
      next[col.key] = true;
    }
    setColumnVisibility(next);
  }, [columns]);

  const handleSortFieldSelect = useCallback(
    (fieldKey: string) => {
      const col = sortableColumns.find((c) => c.key === fieldKey);
      if (!col) return;
      const direction: SortDirection =
        activeSort?.key === fieldKey
          ? activeSort.direction
          : (activeSort?.direction ?? col.defaultSortDirection ?? "asc");
      commitSort({ key: fieldKey, direction });
    },
    [activeSort, commitSort, sortableColumns],
  );

  const handleSortDirectionChange = useCallback(
    (direction: SortDirection) => {
      const key = activeSort?.key ?? sortableColumns[0]?.key;
      if (!key) return;
      commitSort({ key, direction });
    },
    [activeSort, commitSort, sortableColumns],
  );

  const handleBeforeEntityNavigate = useCallback(() => {
    if (onBeforeEntityNavigate) {
      onBeforeEntityNavigate();
      return;
    }
    onOpenChange(false);
  }, [onBeforeEntityNavigate, onOpenChange]);

  const visibleCount = visibleColumns.length;
  const totalCount = columns.length;
  const hasHiddenColumns = visibleCount < totalCount;
  const hasActiveSearch = searchValue.trim().length > 0;
  const hasPagination =
    Number.isFinite(visibleLimit) && sortedRows.length > visibleLimit;
  const modalClasses = [styles.modal, className].filter(Boolean).join(" ");

  const sortDirectionOptions = useMemo<readonly { value: SortDirection; label: string }[]>(
    () => [
      { value: "asc", label: labels.sortAscending },
      { value: "desc", label: labels.sortDescending },
    ],
    [labels.sortAscending, labels.sortDescending],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        description={description}
        size={size}
        closeLabel={labels.close}
        className={modalClasses}
        data-testid={modalTestId}
      >
        <EntityRelationProvider
          resolver={ambientResolver}
          onBeforeNavigate={handleBeforeEntityNavigate}
        >
          <div className={styles.layout}>
            {customHeader ? (
              <div className={styles.customHeader} data-testid="drilldown-custom-header">
                {customHeader}
              </div>
            ) : null}

            <div className={styles.toolbar} data-testid="drilldown-toolbar">
              <div className={styles.searchWrap}>
                <SearchField
                  label={labels.searchLabel}
                  placeholder={labels.searchPlaceholder}
                  aria-label={labels.searchPlaceholder}
                  name="drilldown-quick-search"
                  data-testid={searchTestId}
                  spellCheck={false}
                  value={searchValue}
                  disabled={disabled}
                  onValueChange={handleSearchChange}
                />
              </div>

              <div className={styles.toolbarActions}>
                {sortableColumns.length > 0 && (
                  <Popover
                    open={sortMenuOpen}
                    onOpenChange={(next) => {
                      setSortMenuOpen(next);
                      if (next) setColumnsMenuOpen(false);
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={styles.toolTrigger}
                        disabled={disabled}
                        data-testid="drilldown-sort-trigger"
                        data-active={activeSortColumn ? "true" : undefined}
                        aria-label={labels.sortButton}
                      >
                        <ArrowUpDown size={14} strokeWidth={1.75} aria-hidden="true" />
                        <span>{labels.sortButton}</span>
                        {activeSortColumn &&
                          (activeSort?.direction === "asc" ? (
                            <ArrowUpNarrowWide
                              size={13}
                              strokeWidth={1.75}
                              className={styles.triggerDirIcon}
                              aria-hidden="true"
                            />
                          ) : (
                            <ArrowDownWideNarrow
                              size={13}
                              strokeWidth={1.75}
                              className={styles.triggerDirIcon}
                              aria-hidden="true"
                            />
                          ))}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      sideOffset={6}
                      className={styles.sortPopover}
                      data-testid="drilldown-sort-popover"
                    >
                      <div className={styles.popoverSectionRow}>
                        <div
                          className={styles.sortDirGroup}
                          role="radiogroup"
                          aria-label={labels.sortDirectionLabel}
                        >
                          {sortDirectionOptions.map((opt) => {
                            const selected = activeSort?.direction === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                className={styles.sortDirBtn}
                                data-active={selected ? "true" : undefined}
                                data-testid={`drilldown-sort-dir-${opt.value}`}
                                onClick={() => handleSortDirectionChange(opt.value)}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className={styles.popoverDivider} role="separator" />
                      <ScrollArea axis="vertical" overscroll="contain" className={styles.popoverScroll}>
                        <div
                          className={styles.optionList}
                          role="menu"
                          aria-label={labels.sortButton}
                        >
                          {sortableColumns.map((col) => {
                            const active = activeSort?.key === col.key;
                            return (
                              <button
                                key={col.key}
                                type="button"
                                role="menuitemradio"
                                aria-checked={active}
                                className={styles.optionItem}
                                data-active={active ? "true" : undefined}
                                data-testid={`drilldown-sort-option-${col.key}`}
                                onClick={() => handleSortFieldSelect(col.key)}
                              >
                                <span className={styles.optionLabel}>{col.label}</span>
                                {active && (
                                  <Check
                                    size={13}
                                    strokeWidth={2}
                                    className={styles.optionCheck}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </ScrollArea>
                    </PopoverContent>
                  </Popover>
                )}

                {columns.length > 0 && (
                  <Popover
                    open={columnsMenuOpen}
                    onOpenChange={(next) => {
                      setColumnsMenuOpen(next);
                      if (next) setSortMenuOpen(false);
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={styles.toolTrigger}
                        disabled={disabled}
                        data-testid="drilldown-columns-trigger"
                        data-active={hasHiddenColumns ? "true" : undefined}
                        aria-label={labels.columnsButton}
                      >
                        <Columns3 size={14} strokeWidth={1.75} aria-hidden="true" />
                        <span>{labels.columnsButton}</span>
                        <span className={styles.countBadge}>
                          {visibleCount}/{totalCount}
                        </span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      sideOffset={6}
                      className={styles.columnsPopover}
                      data-testid="drilldown-columns-popover"
                    >
                      <div className={styles.popoverHeader}>
                        <span className={styles.popoverTitle}>{labels.columnsMenuTitle}</span>
                        {hasHiddenColumns && (
                          <button
                            type="button"
                            className={styles.headerActionBtn}
                            data-testid="drilldown-columns-show-all"
                            onClick={handleShowAllColumns}
                          >
                            {labels.showAllColumns}
                          </button>
                        )}
                      </div>
                      <ScrollArea axis="vertical" overscroll="contain" className={styles.popoverScroll}>
                        <ul
                          role="group"
                          aria-label={labels.columnsMenuTitle}
                          className={styles.columnsList}
                        >
                          {columns.map((col) => {
                            const visible = col.primary
                              ? true
                              : (columnVisibility[col.key] ?? col.defaultVisible !== false);
                            const locked =
                              Boolean(col.primary) || (visible && visibleCount <= 1);
                            return (
                              <li
                                key={col.key}
                                className={styles.columnItem}
                                data-primary={col.primary ? "true" : undefined}
                                onClick={(event) => {
                                  if ((event.target as Element).closest("button")) return;
                                  if (!locked) {
                                    handleToggleColumn(col.key, !visible);
                                  }
                                }}
                              >
                                <span className={styles.columnLabel}>{col.label}</span>
                                <Switch
                                  className={styles.rowSwitch}
                                  checked={visible}
                                  disabled={locked}
                                  data-testid={`drilldown-column-toggle-${col.key}`}
                                  aria-label={col.label}
                                  onCheckedChange={(next) =>
                                    handleToggleColumn(col.key, next)
                                  }
                                />
                              </li>
                            );
                          })}
                        </ul>
                      </ScrollArea>
                    </PopoverContent>
                  </Popover>
                )}

                {onExport && (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="drilldown-export-btn"
                    disabled={disabled || sortedRows.length === 0}
                    onClick={() =>
                      onExport({
                        rows: sortedRows,
                        visibleColumns,
                      })
                    }
                  >
                    <Download size={14} strokeWidth={1.75} aria-hidden="true" />
                    {labels.exportCsv}
                  </Button>
                )}
              </div>
            </div>

            <div className={styles.tableCard}>
              {disabled && emptyState ? (
                <EmptyState
                  icon={emptyState.icon}
                  title={emptyState.title}
                  description={emptyState.description}
                  action={emptyState.action}
                />
              ) : loading ? (
                <EmptyState
                  title={labels.loadingTitle}
                  description={labels.loadingDescription}
                />
              ) : error ? (
                <EmptyState title={labels.errorTitle} description={error} />
              ) : sortedRows.length === 0 ? (
                emptyState ? (
                  <EmptyState
                    icon={emptyState.icon}
                    title={emptyState.title}
                    description={emptyState.description}
                    action={emptyState.action}
                  />
                ) : (
                  <EmptyState
                    title={labels.emptyTitle}
                    description={
                      hasActiveSearch
                        ? labels.emptySearchDescription
                        : labels.emptyDescription
                    }
                    action={
                      hasActiveSearch ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleSearchChange("")}
                        >
                          {labels.clearSearch}
                        </Button>
                      ) : undefined
                    }
                  />
                )
              ) : (
                <>
                  <ScrollArea
                    axis="both"
                    overscroll="contain"
                    className={styles.tableScrollArea}
                    viewportClassName={styles.tableScroll}
                  >
                    <SortableDataTable<T>
                      rows={pagedRows}
                      columns={visibleColumns}
                      rowKey={rowKey}
                      caption={title}
                      sort={activeSort}
                      externalSort
                      onSortChange={(next) => commitSort(next)}
                      onRowClick={onRowClick}
                      itemName={itemName}
                      tableTestId={tableTestId}
                      getRowTestId={getRowTestId}
                    />
                  </ScrollArea>

                  {hasPagination && (
                    <div
                      className={styles.paginationBar}
                      data-testid="drilldown-pagination"
                    >
                      <span>
                        {labels.paginationSummary(pagedRows.length, sortedRows.length)}
                      </span>
                      <div className={styles.paginationActions}>
                        <Button
                          variant="ghost"
                          size="sm"
                          data-testid="drilldown-load-more"
                          onClick={() =>
                            setVisibleLimit((prev) => prev + effectivePageSize)
                          }
                        >
                          {labels.loadMore(effectivePageSize)}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid="drilldown-show-all"
                          onClick={() => setVisibleLimit(sortedRows.length)}
                        >
                          {labels.showAll}
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </EntityRelationProvider>
      </DialogContent>
    </Dialog>
  );
}

export default DrilldownModal;
