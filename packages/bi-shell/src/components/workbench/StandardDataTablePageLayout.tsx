import { isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Locale } from '@local-bi/contracts';
import {
  evaluateFilterConditions,
  type ActiveFilterCondition,
  type FieldValueExtractor,
  type FilterEvaluationContext,
  type FilterFieldDef,
} from '@local-bi/ui-kit/filters';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Dialog, DialogContent } from '@local-bi/ui-kit/arc/dialog/dialog.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  DataTablePageLayout as UiKitDataTablePageLayout,
  type DataTableColumn,
  type DataTableDensity,
  type DataTablePageLayoutProps as UiKitDataTablePageLayoutProps,
} from '@local-bi/ui-kit/arc/page-layouts';
import { SavedViewTabs, type SavedViewTabsProps } from '@local-bi/ui-kit/arc/saved-view-tabs';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import type { SortState } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { Search, SlidersHorizontal, Table2, X } from 'lucide-react';
import {
  useAppShellHeader,
  useOptionalAppShell,
  type AppShellHeaderConfig,
} from '../../AppShellContext.tsx';
import {
  DisplayMenu,
  type DisplayColumnItem,
  type DisplayMenuLabels,
  type DisplaySelectOption,
  type DisplayViewTypeSettingsConfig,
  type TableDensity,
} from './DisplayMenu.tsx';
import {
  FilterBar,
  type FilterBarLabels,
  type FilterBarSaveViewConfig,
} from './FilterBar.tsx';
import mobileStyles from './StandardDataTablePageLayout.module.css';

export interface DataTableSearchConfig<T extends Record<string, unknown>> {
  /** Controlled search string (omit for uncontrolled local search). */
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onChange?: (value: string) => void;
  readonly placeholder?: string;
  readonly ariaLabel?: string;
  /** Optional custom predicate for client-side search filtering when externalFilter !== true. */
  readonly matchRow?: (row: T, normalizedQuery: string) => boolean;
}

export interface DataTableDisplayConfig {
  /** Optional layout switcher options (e.g. table, kanban, timeline, calendar, list). */
  readonly layouts?: readonly DisplaySelectOption[];
  readonly layout?: string;
  readonly onLayoutChange?: (next: string) => void;
  /** Grouping options shown in DisplayMenu (omit to hide grouping). */
  readonly groupOptions?: readonly DisplaySelectOption[];
  /** Explicit sort options in DisplayMenu (auto-derived from sortable columns when omitted). */
  readonly sortOptions?: readonly DisplaySelectOption[];
  /** Optional explicit DisplayMenu column metadata (auto-derived from columns when omitted). */
  readonly columns?: readonly DisplayColumnItem[];
  readonly showGridlinesControl?: boolean;
  readonly showDensityControl?: boolean;
  readonly showSummaryBarControl?: boolean;
  readonly viewTypeSettings?: DisplayViewTypeSettingsConfig;
  readonly labels?: Partial<DisplayMenuLabels>;
  readonly onReset?: () => void;
}

export interface MobileCardRenderContext {
  readonly index: number;
  readonly rowId: string;
  readonly selected: boolean;
  readonly onToggleSelect?: () => void;
}

function useIsMobileViewport(breakpointPx: number): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(`(max-width: ${breakpointPx - 1}px)`).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia(`(max-width: ${breakpointPx - 1}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, [breakpointPx]);

  return isMobile;
}

function resolveRowId<T extends Record<string, unknown>>(
  row: T,
  rowKey: keyof T | ((row: T) => string),
  index: number,
): string {
  if (typeof rowKey === 'function') return rowKey(row);
  const raw = row[rowKey];
  return raw == null ? String(index) : String(raw);
}

export interface StandardDataTablePageLayoutProps<T extends Record<string, unknown>>
  extends Omit<
    UiKitDataTablePageLayoutProps<T>,
    'filterBar' | 'search' | 'density' | 'showGridlines' | 'groupBy' | 'columnOrder' | 'visibleColumns'
  > {
  /** Left-side primary slot in FilterBar (e.g. SegmentedControl or Ghost NavTabs). */
  readonly primary?: ReactNode;
  /** Optional extra row inside FilterBar (FilterBar.custom). */
  readonly filterBarCustom?: ReactNode;
  /** Search configuration integrated into FilterBar (or legacy ReactNode for backwards compatibility). */
  readonly search?: DataTableSearchConfig<T> | ReactNode;
  /** Advanced FilterBar field definitions (enum, number, date, org_hierarchy). */
  readonly filterFields?: FilterFieldDef[];
  /** Controlled FilterBar conditions. */
  readonly conditions?: ActiveFilterCondition[];
  /** Initial FilterBar conditions when uncontrolled. */
  readonly defaultConditions?: ActiveFilterCondition[];
  readonly onConditionsChange?: (next: ActiveFilterCondition[]) => void;
  /** Optional field extractor & org context for client-side FilterBar condition evaluation. */
  readonly getFilterValue?: FieldValueExtractor<T>;
  readonly filterContext?: FilterEvaluationContext;
  /** Set true when caller already applies search & conditions server-side or externally. Default false. */
  readonly externalFilter?: boolean;
  /** Save / Reset custom view configuration integrated into FilterBar. */
  readonly saveView?: FilterBarSaveViewConfig;
  readonly filterBarLabels?: Partial<FilterBarLabels>;
  /**
   * DisplayMenu configuration (pass `false` to hide DisplayMenu).
   * Enabled automatically when using the Showcase Helper Header (`savedViews`, `filterFields`, `displayMenu`, `primary`, or `bitable`).
   */
  readonly displayMenu?: DataTableDisplayConfig | false;
  /** Controlled or uncontrolled row density (syncs with DisplayMenu). */
  readonly density?: DataTableDensity;
  readonly defaultDensity?: DataTableDensity;
  readonly onDensityChange?: (next: DataTableDensity) => void;
  /** Controlled or uncontrolled vertical gridlines toggle (syncs with DisplayMenu). */
  readonly showGridlines?: boolean;
  readonly defaultShowGridlines?: boolean;
  readonly onShowGridlinesChange?: (next: boolean) => void;
  /** Controlled or uncontrolled groupBy key (syncs with DisplayMenu). */
  readonly groupBy?: string;
  readonly defaultGroupBy?: string;
  readonly onGroupByChange?: (next: string) => void;
  /** Controlled or uncontrolled column order (syncs with DisplayMenu drag-and-drop). */
  readonly columnOrder?: readonly string[];
  readonly defaultColumnOrder?: readonly string[];
  readonly onColumnOrderChange?: (next: string[]) => void;
  /** Controlled or uncontrolled column visibility map (syncs with DisplayMenu toggles). */
  readonly visibleColumns?: Readonly<Record<string, boolean>>;
  readonly defaultVisibleColumns?: Readonly<Record<string, boolean>>;
  readonly onVisibleColumnsChange?: (next: Record<string, boolean>) => void;
  /** Controlled or uncontrolled summary footer bar toggle (syncs with DisplayMenu). */
  readonly defaultShowSummaryBar?: boolean;
  readonly onShowSummaryBarChange?: (next: boolean) => void;
  /** Locale override (inferred automatically from AppShellContext when omitted). */
  readonly locale?: Locale;
  /** Privacy mask override (inferred automatically from AppShellContext when omitted). */
  readonly privacyMask?: boolean;
  /**
   * Optional mobile (<640px) card renderer. When provided on narrow viewports, automatically renders
   * a clean vertical card stream instead of the horizontal Bitable table and collapses multi-layer
   * toolbars into a compact single-row search + filter drawer trigger.
   */
  readonly mobileCardRenderer?: (row: T, ctx: MobileCardRenderContext) => ReactNode;
  /** Viewport width threshold in px below which `mobileCardRenderer` activates (default 640). */
  readonly mobileBreakpoint?: number;
  /** Gap between cards in mobile card stream (default 'md'). */
  readonly mobileCardGap?: 'sm' | 'md';
  /** Optional heading for the mobile filter/views drawer dialog. */
  readonly mobileFiltersTitle?: string;
  /** Optional override for forcing mobile card stream mode (useful for deterministic SSR/tests). */
  readonly forceMobileMode?: boolean;
}

function isSavedViewTabsConfig(value: unknown): value is SavedViewTabsProps {
  return (
    typeof value === 'object' &&
    value !== null &&
    !isValidElement(value) &&
    'builtInViews' in value &&
    'customViews' in value &&
    'onSelectBuiltIn' in value
  );
}

function isSearchConfig<T extends Record<string, unknown>>(
  value: unknown,
): value is DataTableSearchConfig<T> {
  if (typeof value !== 'object' || value === null || isValidElement(value)) {
    return false;
  }
  return (
    'placeholder' in value ||
    'value' in value ||
    'onChange' in value ||
    'defaultValue' in value ||
    'matchRow' in value ||
    'ariaLabel' in value
  );
}

function defaultSearchMatch<T extends Record<string, unknown>>(
  row: T,
  normalizedQuery: string,
  columns: readonly DataTableColumn<T>[],
): boolean {
  for (const col of columns) {
    const val = row[col.key];
    if (val == null) continue;
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      if (String(val).toLowerCase().includes(normalizedQuery)) {
        return true;
      }
    } else if (Array.isArray(val)) {
      if (val.some((entry) => String(entry).toLowerCase().includes(normalizedQuery))) {
        return true;
      }
    }
  }
  return false;
}

function buildDefaultVisibility<T extends Record<string, unknown>>(
  columns: readonly DataTableColumn<T>[],
  overrides?: Readonly<Record<string, boolean>>,
): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  columns.forEach((col, idx) => {
    if (overrides && col.key in overrides) {
      map[col.key] = col.pinned ? true : overrides[col.key] !== false;
    } else {
      map[col.key] = col.pinned || idx === 0 ? true : col.defaultVisible !== false;
    }
  });
  return map;
}

/**
 * Showcase-grade Standard Data Table Page Layout:
 * Unified Helper Header (SavedViewTabs + FilterBar + DisplayMenu + right actions)
 * paired with a full-bleed single-line Bitable table supporting sorting, grouping,
 * column visibility & drag-reordering, column resize, row density, gridlines, and summary bar.
 */
export function StandardDataTablePageLayout<T extends Record<string, unknown>>({
  title,
  savedViews,
  primary,
  filterBarCustom,
  tabs,
  search,
  actions,
  filterFields,
  conditions: controlledConditions,
  defaultConditions = [],
  onConditionsChange,
  getFilterValue,
  filterContext,
  externalFilter = false,
  saveView,
  filterBarLabels,
  displayMenu,
  rows,
  columns,
  rowKey,
  sort: controlledSort,
  defaultSort = null,
  externalSort = false,
  onSortChange,
  density: controlledDensity,
  defaultDensity = 'standard',
  onDensityChange,
  showGridlines: controlledGridlines,
  defaultShowGridlines = false,
  onShowGridlinesChange,
  groupBy: controlledGroupBy,
  defaultGroupBy = 'none',
  onGroupByChange,
  columnOrder: controlledColumnOrder,
  defaultColumnOrder,
  onColumnOrderChange,
  visibleColumns: controlledVisibleColumns,
  defaultVisibleColumns,
  onVisibleColumnsChange,
  showSummaryBar: controlledShowSummaryBar,
  defaultShowSummaryBar = false,
  onShowSummaryBarChange,
  bitable,
  fullBleed,
  locale: localeProp,
  privacyMask: privacyMaskProp,
  mobileCardRenderer,
  mobileBreakpoint = 640,
  mobileCardGap = 'md',
  mobileFiltersTitle,
  forceMobileMode,
  emptyMessage,
  emptyState,
  filters,
  onRemoveFilter,
  onClearAllFilters,
  addFilter,
  filterToolbarLabel,
  filterToolbarExtra,
  ...rest
}: StandardDataTablePageLayoutProps<T>) {
  const appShell = useOptionalAppShell();
  const locale: Locale = localeProp ?? appShell?.runtime.locale ?? 'zh';
  const privacyMask = privacyMaskProp ?? Boolean(appShell?.runtime.privacyMask);
  const isZh = locale === 'zh';

  const detectedMobile = useIsMobileViewport(mobileBreakpoint);
  const isMobileCardMode = Boolean(
    mobileCardRenderer && (forceMobileMode !== undefined ? forceMobileMode : detectedMobile),
  );
  const [mobileFilterSheetOpen, setMobileFilterSheetOpen] = useState(false);

  const searchCfg = isSearchConfig<T>(search) ? search : null;
  const legacySearchNode = !searchCfg ? (search as ReactNode) : undefined;

  const activeRouteDescriptor = appShell?.shell?.routes?.find(
    (entry) => entry.id === appShell.routeId,
  );
  const routeIsFullBleedTable = Boolean(
    activeRouteDescriptor?.layout === 'table' || activeRouteDescriptor?.fullBleed,
  );

  const useHelperHeader = Boolean(
    savedViews ||
      primary ||
      filterBarCustom ||
      searchCfg ||
      filterFields ||
      saveView ||
      (displayMenu !== undefined && displayMenu !== false) ||
      bitable === true,
  );
  const hasBitableFeatures = Boolean(
    useHelperHeader ||
      fullBleed === true ||
      controlledColumnOrder !== undefined ||
      defaultColumnOrder !== undefined ||
      controlledVisibleColumns !== undefined ||
      defaultVisibleColumns !== undefined ||
      (controlledGroupBy && controlledGroupBy !== 'none') ||
      defaultGroupBy !== 'none' ||
      controlledGridlines === true ||
      defaultShowGridlines === true ||
      (controlledDensity && controlledDensity !== 'standard') ||
      defaultDensity !== 'standard' ||
      controlledShowSummaryBar === true ||
      defaultShowSummaryBar === true ||
      rest.renderBody,
  );
  const effectiveBitable = bitable ?? (hasBitableFeatures || routeIsFullBleedTable);
  const effectiveFullBleed =
    fullBleed ?? (effectiveBitable && (useHelperHeader || routeIsFullBleedTable || fullBleed !== false));

  const shellHeaderConfig = useMemo<AppShellHeaderConfig | null>(
    () => (effectiveFullBleed && effectiveBitable ? { fullBleed: true, priority: 0 } : null),
    [effectiveBitable, effectiveFullBleed],
  );
  useAppShellHeader(shellHeaderConfig);

  const [resetWidthsKey, setResetWidthsKey] = useState(0);

  const [internalSearch, setInternalSearch] = useState(searchCfg?.defaultValue ?? '');
  const searchValue = searchCfg?.value !== undefined ? searchCfg.value : internalSearch;
  const handleSearchChange = (next: string) => {
    if (searchCfg?.value === undefined) {
      setInternalSearch(next);
    }
    searchCfg?.onChange?.(next);
  };

  const [internalConditions, setInternalConditions] =
    useState<ActiveFilterCondition[]>(defaultConditions);
  const activeConditions =
    controlledConditions !== undefined ? controlledConditions : internalConditions;
  const handleConditionsChange = (next: ActiveFilterCondition[]) => {
    if (controlledConditions === undefined) {
      setInternalConditions(next);
    }
    onConditionsChange?.(next);
  };

  const [internalSort, setInternalSort] = useState<SortState | null>(defaultSort);
  const activeSort = controlledSort !== undefined ? controlledSort : internalSort;
  const handleSortChange = (next: SortState) => {
    if (controlledSort === undefined) {
      setInternalSort(next);
    }
    onSortChange?.(next);
  };

  const [internalDensity, setInternalDensity] = useState<TableDensity>(defaultDensity);
  const activeDensity = controlledDensity !== undefined ? controlledDensity : internalDensity;
  const handleDensityChange = (next: TableDensity) => {
    if (controlledDensity === undefined) {
      setInternalDensity(next);
    }
    onDensityChange?.(next);
  };

  const [internalGridlines, setInternalGridlines] = useState<boolean>(defaultShowGridlines);
  const activeGridlines =
    controlledGridlines !== undefined ? controlledGridlines : internalGridlines;
  const handleGridlinesChange = (next: boolean) => {
    if (controlledGridlines === undefined) {
      setInternalGridlines(next);
    }
    onShowGridlinesChange?.(next);
  };

  const [internalGroupBy, setInternalGroupBy] = useState<string>(defaultGroupBy);
  const activeGroupBy = controlledGroupBy !== undefined ? controlledGroupBy : internalGroupBy;
  const handleGroupByChange = (next: string) => {
    if (controlledGroupBy === undefined) {
      setInternalGroupBy(next);
    }
    onGroupByChange?.(next);
  };

  const baseOrder = useMemo(
    () => (defaultColumnOrder ? [...defaultColumnOrder] : columns.map((col) => col.key)),
    [columns, defaultColumnOrder],
  );
  const [internalColumnOrder, setInternalColumnOrder] = useState<string[]>(baseOrder);
  const activeColumnOrder = useMemo(() => {
    const source = controlledColumnOrder ?? internalColumnOrder;
    const validKeys = new Set(columns.map((c) => c.key));
    const filtered = source.filter((key) => validKeys.has(key));
    for (const col of columns) {
      if (!filtered.includes(col.key)) filtered.push(col.key);
    }
    return filtered;
  }, [columns, controlledColumnOrder, internalColumnOrder]);
  const handleColumnOrderChange = (next: string[]) => {
    if (controlledColumnOrder === undefined) {
      setInternalColumnOrder(next);
    }
    onColumnOrderChange?.(next);
  };

  const baseVisibility = useMemo(
    () => buildDefaultVisibility(columns, defaultVisibleColumns),
    [columns, defaultVisibleColumns],
  );
  const [internalVisibleColumns, setInternalVisibleColumns] =
    useState<Record<string, boolean>>(baseVisibility);
  const activeVisibleColumns = useMemo(() => {
    const merged: Record<string, boolean> = { ...baseVisibility };
    const source = controlledVisibleColumns ?? internalVisibleColumns;
    for (const col of columns) {
      if (col.key in source) {
        merged[col.key] = col.pinned ? true : source[col.key] !== false;
      }
    }
    return merged;
  }, [baseVisibility, columns, controlledVisibleColumns, internalVisibleColumns]);
  const latestVisibleColumnsRef = useRef<Record<string, boolean>>(activeVisibleColumns);
  latestVisibleColumnsRef.current = activeVisibleColumns;

  const handleColumnVisibilityChange = (colId: string, visible: boolean) => {
    const targetCol = columns.find((col) => col.key === colId);
    const nextValue = targetCol?.pinned ? true : visible;
    const next: Record<string, boolean> = {
      ...latestVisibleColumnsRef.current,
      [colId]: nextValue,
    };
    latestVisibleColumnsRef.current = next;
    if (controlledVisibleColumns === undefined) {
      setInternalVisibleColumns((prev) => ({
        ...baseVisibility,
        ...prev,
        [colId]: nextValue,
      }));
    }
    onVisibleColumnsChange?.(next);
  };

  const [internalShowSummaryBar, setInternalShowSummaryBar] = useState<boolean>(
    defaultShowSummaryBar,
  );
  const activeShowSummaryBar =
    controlledShowSummaryBar !== undefined ? controlledShowSummaryBar : internalShowSummaryBar;
  const handleShowSummaryBarChange = (next: boolean) => {
    if (controlledShowSummaryBar === undefined) {
      setInternalShowSummaryBar(next);
    }
    onShowSummaryBarChange?.(next);
  };

  const filteredRows = useMemo(() => {
    if (externalFilter) return rows;
    const normalizedQuery = searchValue.trim().toLowerCase();
    const hasConditions = activeConditions.length > 0;
    if (!normalizedQuery && !hasConditions) return rows;
    return rows.filter((row) => {
      if (normalizedQuery) {
        const matched = searchCfg?.matchRow
          ? searchCfg.matchRow(row, normalizedQuery)
          : defaultSearchMatch(row, normalizedQuery, columns);
        if (!matched) return false;
      }
      if (hasConditions) {
        if (!evaluateFilterConditions(row, activeConditions, getFilterValue, filterContext)) {
          return false;
        }
      }
      return true;
    });
  }, [
    activeConditions,
    columns,
    externalFilter,
    filterContext,
    getFilterValue,
    rows,
    searchCfg,
    searchValue,
  ]);

  const displayCfg = displayMenu === false ? null : displayMenu ?? {};

  const derivedDisplayColumns = useMemo<DisplayColumnItem[]>(() => {
    if (displayCfg?.columns) return [...displayCfg.columns];
    return columns.map((col, idx) => ({
      id: col.key,
      label: col.label,
      primary: idx === 0 || col.pinned === true,
      pinned: col.pinned === true || idx === 0,
    }));
  }, [columns, displayCfg?.columns]);

  const derivedSortOptions = useMemo<DisplaySelectOption[]>(() => {
    if (displayCfg?.sortOptions) return [...displayCfg.sortOptions];
    return columns
      .filter((col) => col.sortable !== false)
      .map((col) => ({ value: col.key, label: col.label }));
  }, [columns, displayCfg?.sortOptions]);

  const handleResetDisplay = () => {
    if (controlledDensity === undefined) setInternalDensity(defaultDensity);
    onDensityChange?.(defaultDensity);
    if (controlledGridlines === undefined) setInternalGridlines(defaultShowGridlines);
    onShowGridlinesChange?.(defaultShowGridlines);
    if (controlledGroupBy === undefined) setInternalGroupBy(defaultGroupBy);
    onGroupByChange?.(defaultGroupBy);
    if (controlledColumnOrder === undefined) setInternalColumnOrder(baseOrder);
    onColumnOrderChange?.(baseOrder);
    latestVisibleColumnsRef.current = baseVisibility;
    if (controlledVisibleColumns === undefined) setInternalVisibleColumns(baseVisibility);
    onVisibleColumnsChange?.(baseVisibility);
    if (controlledShowSummaryBar === undefined) setInternalShowSummaryBar(defaultShowSummaryBar);
    onShowSummaryBarChange?.(defaultShowSummaryBar);
    if (controlledSort === undefined) setInternalSort(defaultSort);
    if (defaultSort) {
      onSortChange?.(defaultSort);
    }
    setResetWidthsKey((k) => k + 1);
    rest.onColumnWidthsChange?.({});
    displayCfg?.onReset?.();
  };

  const displayMenuNode =
    useHelperHeader && displayMenu !== false ? (
      <DisplayMenu
        locale={locale}
        labels={displayCfg?.labels}
        layouts={displayCfg?.layouts ? [...displayCfg.layouts] : undefined}
        layout={displayCfg?.layout}
        onLayoutChange={displayCfg?.onLayoutChange}
        groupOptions={displayCfg?.groupOptions ? [...displayCfg.groupOptions] : undefined}
        groupBy={displayCfg?.groupOptions?.length ? activeGroupBy : undefined}
        onGroupByChange={displayCfg?.groupOptions?.length ? handleGroupByChange : undefined}
        sortOptions={derivedSortOptions.length > 0 ? derivedSortOptions : undefined}
        sortBy={activeSort?.key}
        sortDirection={activeSort?.direction ?? 'asc'}
        onSortByChange={(nextKey) =>
          handleSortChange({
            key: nextKey,
            direction: activeSort?.direction ?? 'asc',
          })
        }
        onSortDirectionChange={(nextDir) =>
          handleSortChange({
            key: activeSort?.key ?? derivedSortOptions[0]?.value ?? columns[0]?.key ?? '',
            direction: nextDir,
          })
        }
        columns={derivedDisplayColumns}
        columnOrder={activeColumnOrder}
        visibleColumns={activeVisibleColumns}
        onColumnOrderChange={handleColumnOrderChange}
        onColumnVisibilityChange={handleColumnVisibilityChange}
        density={displayCfg?.showDensityControl === false ? undefined : activeDensity}
        onDensityChange={displayCfg?.showDensityControl === false ? undefined : handleDensityChange}
        showGridlines={displayCfg?.showGridlinesControl === false ? undefined : activeGridlines}
        onShowGridlinesChange={
          displayCfg?.showGridlinesControl === false ? undefined : handleGridlinesChange
        }
        viewTypeSettings={
          displayCfg?.viewTypeSettings ??
          (displayCfg?.showSummaryBarControl
            ? {
                activeViewType: 'table',
                table: {
                  showSummaryBar: activeShowSummaryBar,
                  onShowSummaryBarChange: handleShowSummaryBarChange,
                  summaryMetrics: [],
                  selectedSummaryMetricIds: [],
                  onToggleSummaryMetric: () => {},
                },
              }
            : undefined)
        }
        onReset={handleResetDisplay}
      />
    ) : null;

  const helperPrimaryNode =
    primary || tabs || title ? (
      <>
        {title ? (
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 'var(--text-base)',
              fontWeight: 500,
              color: 'var(--foreground)',
              whiteSpace: 'nowrap',
            }}
          >
            {title}
          </span>
        ) : null}
        {primary ?? tabs}
      </>
    ) : undefined;

  const helperRightNode =
    legacySearchNode || displayMenuNode || actions ? (
      <>
        {legacySearchNode}
        {displayMenuNode}
        {actions}
      </>
    ) : undefined;

  const filterBarNode = useHelperHeader ? (
    <FilterBar
      flush
      sticky={false}
      locale={locale}
      labels={filterBarLabels}
      privacyMask={privacyMask}
      primary={helperPrimaryNode}
      custom={filterBarCustom}
      search={
        searchCfg
          ? {
              value: searchValue,
              onChange: handleSearchChange,
              placeholder:
                searchCfg.placeholder ?? (isZh ? '搜索记录...' : 'Search records...'),
              ariaLabel: searchCfg.ariaLabel ?? (isZh ? '搜索记录' : 'Search records'),
            }
          : undefined
      }
      fields={filterFields}
      conditions={filterFields ? activeConditions : undefined}
      onConditionsChange={filterFields ? handleConditionsChange : undefined}
      saveView={saveView}
      right={helperRightNode}
    />
  ) : undefined;

  const hasActiveFilters = searchValue.trim().length > 0 || activeConditions.length > 0;
  const resolvedEmptyState =
    emptyState ??
    (useHelperHeader ? (
      <EmptyState
        icon={<Table2 size={20} strokeWidth={1.75} aria-hidden="true" />}
        title={emptyMessage ?? (isZh ? '无匹配记录' : 'No matching records')}
        action={
          hasActiveFilters && !externalFilter ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                handleSearchChange('');
                handleConditionsChange([]);
              }}
            >
              {isZh ? '清除筛选' : 'Clear filters'}
            </Button>
          ) : undefined
        }
      />
    ) : undefined);

  const resolvedSavedViews = useMemo(() => {
    if (!savedViews || !isSavedViewTabsConfig(savedViews)) {
      return savedViews;
    }
    return {
      ...savedViews,
      deleteLabel:
        savedViews.deleteLabel ??
        ((name: string) => (isZh ? `删除 ${name}` : `Delete ${name}`)),
      dragHandleLabel:
        savedViews.dragHandleLabel ??
        ((name: string) => (isZh ? `拖动调整 ${name} 顺序` : `Drag to reorder ${name}`)),
    };
  }, [isZh, savedViews]);

  const [internalSelectedKeys, setInternalSelectedKeys] = useState<string[]>(
    () => rest.defaultSelectedKeys ?? [],
  );
  const effectiveSelectedKeys =
    rest.selectedKeys !== undefined ? rest.selectedKeys : internalSelectedKeys;
  const selectedKeySet = useMemo(() => new Set(effectiveSelectedKeys), [effectiveSelectedKeys]);
  const handleMobileSelectionChange = (nextKeys: string[]) => {
    if (rest.selectedKeys === undefined) {
      setInternalSelectedKeys(nextKeys);
    }
    rest.onSelectionChange?.(nextKeys);
  };

  const hasDrawerTools = Boolean(
    savedViews ||
      (filterFields && filterFields.length > 0) ||
      primary ||
      tabs ||
      filterBarCustom ||
      displayMenuNode ||
      actions,
  );

  const activeMobileFilterCount = activeConditions.length;

  const mobileCompactToolbar = isMobileCardMode ? (
    <>
      <div
        className={mobileStyles.mobileToolbar}
        data-testid="data-table-mobile-toolbar"
      >
        {searchCfg ? (
          <div className={mobileStyles.mobileSearchWrap}>
            <Search
              size={15}
              strokeWidth={1.75}
              className={mobileStyles.mobileSearchIcon}
              aria-hidden="true"
            />
            <input
              type="search"
              className={mobileStyles.mobileSearchInput}
              value={searchValue}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder={
                searchCfg.placeholder ?? (isZh ? '搜索记录...' : 'Search records...')
              }
              aria-label={searchCfg.ariaLabel ?? (isZh ? '搜索记录' : 'Search records')}
              data-testid="data-table-mobile-search"
            />
            {searchValue ? (
              <button
                type="button"
                className={mobileStyles.mobileSearchClear}
                aria-label={isZh ? '清除搜索' : 'Clear search'}
                onClick={() => handleSearchChange('')}
              >
                <X size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : (
          <div style={{ flex: 1, minWidth: 0 }}>{title ?? null}</div>
        )}

        {hasDrawerTools ? (
          <button
            type="button"
            className={mobileStyles.mobileFilterBtn}
            data-active={activeMobileFilterCount > 0 ? 'true' : undefined}
            data-testid="data-table-mobile-filter-trigger"
            aria-label={mobileFiltersTitle ?? (isZh ? '筛选与视图' : 'Filters & views')}
            onClick={() => setMobileFilterSheetOpen(true)}
          >
            <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>{isZh ? '筛选' : 'Filter'}</span>
            {activeMobileFilterCount > 0 ? (
              <span
                className={mobileStyles.mobileFilterBadge}
                data-testid="data-table-mobile-filter-count"
              >
                {activeMobileFilterCount}
              </span>
            ) : null}
          </button>
        ) : null}
      </div>

      {hasDrawerTools ? (
        <Dialog open={mobileFilterSheetOpen} onOpenChange={setMobileFilterSheetOpen}>
          <DialogContent
            title={mobileFiltersTitle ?? (isZh ? '筛选与视图' : 'Filters & Views')}
            size="md"
            closeLabel={isZh ? '关闭' : 'Close'}
            data-testid="data-table-mobile-filter-sheet"
            footer={
              <>
                {hasActiveFilters && !externalFilter ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      handleSearchChange('');
                      handleConditionsChange([]);
                    }}
                  >
                    {isZh ? '重置筛选' : 'Reset'}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setMobileFilterSheetOpen(false)}
                >
                  {isZh ? '完成' : 'Done'}
                </Button>
              </>
            }
          >
            <div className={mobileStyles.mobileSheetBody}>
              {resolvedSavedViews ? (
                <div className={mobileStyles.mobileSheetSection}>
                  <h4 className={mobileStyles.mobileSheetHeading}>
                    {isZh ? '视图' : 'Views'}
                  </h4>
                  {isSavedViewTabsConfig(resolvedSavedViews) ? (
                    <SavedViewTabs {...resolvedSavedViews} />
                  ) : (
                    resolvedSavedViews
                  )}
                </div>
              ) : null}
              {filterBarNode ? (
                <div className={mobileStyles.mobileSheetSection}>
                  <h4 className={mobileStyles.mobileSheetHeading}>
                    {isZh ? '筛选条件' : 'Filters'}
                  </h4>
                  {filterBarNode}
                </div>
              ) : null}
              {!filterBarNode && (actions || displayMenuNode) ? (
                <div className={mobileStyles.mobileSheetActions}>
                  {displayMenuNode}
                  {actions}
                </div>
              ) : null}
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  ) : undefined;

  const mobileRenderBody =
    isMobileCardMode && mobileCardRenderer
      ? (ctx: { readonly rows: readonly T[] }) => {
          if (ctx.rows.length === 0) {
            return (
              <div className={mobileStyles.mobileEmptyWrap} data-testid="data-table-empty">
                {resolvedEmptyState ?? (
                  <EmptyState
                    icon={<Table2 size={20} strokeWidth={1.75} aria-hidden="true" />}
                    title={emptyMessage ?? (isZh ? '无匹配记录' : 'No matching records')}
                  />
                )}
              </div>
            );
          }
          return (
            <ScrollArea axis="vertical" className={mobileStyles.mobileCardScroll}>
              <div
                className={mobileStyles.mobileCardStream}
                data-gap={mobileCardGap}
                data-testid="data-table-mobile-card-list"
              >
                {ctx.rows.map((row, index) => {
                  const id = resolveRowId(row, rowKey, index);
                  const selected = selectedKeySet.has(id);
                  const onToggleSelect = rest.selectable
                    ? () => {
                        const next = selected
                          ? effectiveSelectedKeys.filter((entry) => entry !== id)
                          : [...effectiveSelectedKeys, id];
                        handleMobileSelectionChange(next);
                      }
                    : undefined;
                  return (
                    <div
                      key={id}
                      className={mobileStyles.mobileCardItem}
                      data-testid={rest.getRowTestId ? rest.getRowTestId(row, index) : undefined}
                    >
                      {mobileCardRenderer(row, {
                        index,
                        rowId: id,
                        selected,
                        onToggleSelect,
                      })}
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          );
        }
      : rest.renderBody;

  return (
    <UiKitDataTablePageLayout
      {...rest}
      title={useHelperHeader || isMobileCardMode ? undefined : title}
      savedViews={isMobileCardMode ? undefined : resolvedSavedViews}
      filterBar={isMobileCardMode ? mobileCompactToolbar : filterBarNode}
      tabs={useHelperHeader || isMobileCardMode ? undefined : tabs}
      search={useHelperHeader || isMobileCardMode ? undefined : legacySearchNode}
      actions={useHelperHeader || isMobileCardMode ? undefined : actions}
      filters={useHelperHeader || isMobileCardMode ? undefined : filters}
      onRemoveFilter={useHelperHeader || isMobileCardMode ? undefined : onRemoveFilter}
      onClearAllFilters={useHelperHeader || isMobileCardMode ? undefined : onClearAllFilters}
      addFilter={useHelperHeader || isMobileCardMode ? undefined : addFilter}
      filterToolbarLabel={useHelperHeader || isMobileCardMode ? undefined : filterToolbarLabel}
      filterToolbarExtra={useHelperHeader || isMobileCardMode ? undefined : filterToolbarExtra}
      rows={filteredRows}
      columns={columns}
      rowKey={rowKey}
      sort={activeSort}
      externalSort={externalSort}
      onSortChange={handleSortChange}
      bitable={effectiveBitable}
      fullBleed={effectiveFullBleed}
      density={activeDensity}
      showGridlines={activeGridlines}
      columnOrder={activeColumnOrder}
      visibleColumns={activeVisibleColumns}
      groupBy={activeGroupBy}
      showSummaryBar={isMobileCardMode ? false : activeShowSummaryBar}
      resetWidthsKey={resetWidthsKey}
      locale={locale}
      privacyMask={privacyMask}
      emptyMessage={emptyMessage}
      emptyState={resolvedEmptyState}
      renderBody={mobileRenderBody}
    />
  );
}

export default StandardDataTablePageLayout;
