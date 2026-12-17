import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowUp,
  ArrowUpDown,
  ArrowUpNarrowWide,
  CalendarDays,
  Check,
  ChevronDown,
  Columns3,
  GanttChart,
  GripVertical,
  Kanban,
  Layers,
  LayoutGrid,
  List,
  RotateCcw,
  Table2,
} from 'lucide-react';
import type { Locale } from '@local-bi/contracts';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { Switch } from '@local-bi/ui-kit/arc/switch/switch.tsx';
import { useOptionalAppShell } from '../../AppShellContext.tsx';
import styles from './DisplayMenu.module.css';

export type TableDensity = 'compact' | 'standard' | 'comfortable';

export interface DisplayMenuLabels {
  readonly trigger: string;
  readonly layout: string;
  readonly fields: string;
  readonly showAllFields: string;
  readonly viewSettings: string;
  readonly density: string;
  readonly densityCompact: string;
  readonly densityStandard: string;
  readonly densityComfortable: string;
  readonly gridlines: string;
  readonly groupBy: string;
  readonly groupNone: string;
  readonly sortBy: string;
  readonly sortAsc: string;
  readonly sortDesc: string;
  readonly columns: string;
  readonly reset: string;
  readonly showAllStatuses: string;
  readonly timelineRange: string;
  readonly tableSettingsTitle: string;
  readonly listSettingsTitle: string;
  readonly kanbanSettingsTitle: string;
  readonly timelineSettingsTitle: string;
  readonly calendarSettingsTitle: string;
  readonly summaryBar: string;
  readonly summaryMetrics: string;
  readonly kanbanGroupField: string;
  readonly kanbanWipLimit: string;
  readonly kanbanWipUnlimited: string;
  readonly kanbanSummaryFields: string;
  readonly timelineFirstColumnField: string;
  readonly timelineStartField: string;
  readonly timelineEndField: string;
  readonly timelineNoEndDate: string;
  readonly timelineScale: string;
  readonly timelineScaleWeek: string;
  readonly timelineScaleMonth: string;
  readonly timelineScaleQuarter: string;
  readonly timelineGroupField: string;
  readonly calendarDateField: string;
  readonly calendarDisplay: string;
  readonly calendarMonth: string;
  readonly calendarAgenda: string;
  readonly calendarWeekStartsOn: string;
  readonly weekMonday: string;
  readonly weekSunday: string;
}

export const DEFAULT_DISPLAY_MENU_LABELS_ZH: DisplayMenuLabels = {
  trigger: '显示',
  layout: '布局',
  fields: '字段',
  showAllFields: '全部显示',
  viewSettings: '视图设置',
  density: '行高',
  densityCompact: '紧凑',
  densityStandard: '标准',
  densityComfortable: '舒适',
  gridlines: '网格线',
  groupBy: '分组',
  groupNone: '不分组',
  sortBy: '排序',
  sortAsc: '升序',
  sortDesc: '降序',
  columns: '显示列',
  reset: '重置显示',
  showAllStatuses: '显示全部状态',
  timelineRange: '时间范围',
  tableSettingsTitle: '表格设置',
  listSettingsTitle: '列表设置',
  kanbanSettingsTitle: '看板设置',
  timelineSettingsTitle: '甘特图设置',
  calendarSettingsTitle: '日历设置',
  summaryBar: '汇总栏',
  summaryMetrics: '汇总指标',
  kanbanGroupField: '分栏字段',
  kanbanWipLimit: 'WIP 上限',
  kanbanWipUnlimited: '不限',
  kanbanSummaryFields: '卡片摘要字段',
  timelineFirstColumnField: '第一列字段',
  timelineStartField: '开始日期',
  timelineEndField: '结束日期',
  timelineNoEndDate: '无结束日期',
  timelineScale: '时间刻度',
  timelineScaleWeek: '周',
  timelineScaleMonth: '月',
  timelineScaleQuarter: '季',
  timelineGroupField: '泳道分组',
  calendarDateField: '日期依据',
  calendarDisplay: '显示模式',
  calendarMonth: '月历',
  calendarAgenda: '日程',
  calendarWeekStartsOn: '每周起始',
  weekMonday: '周一',
  weekSunday: '周日',
};

export const DEFAULT_DISPLAY_MENU_LABELS_EN: DisplayMenuLabels = {
  trigger: 'Display',
  layout: 'Layout',
  fields: 'Fields',
  showAllFields: 'Show all',
  viewSettings: 'View',
  density: 'Row height',
  densityCompact: 'Compact',
  densityStandard: 'Standard',
  densityComfortable: 'Comfortable',
  gridlines: 'Gridlines',
  groupBy: 'Group by',
  groupNone: 'No grouping',
  sortBy: 'Sort by',
  sortAsc: 'Ascending',
  sortDesc: 'Descending',
  columns: 'Columns',
  reset: 'Reset display',
  showAllStatuses: 'Show all statuses',
  timelineRange: 'Timeline range',
  tableSettingsTitle: 'Table settings',
  listSettingsTitle: 'List settings',
  kanbanSettingsTitle: 'Kanban settings',
  timelineSettingsTitle: 'Gantt settings',
  calendarSettingsTitle: 'Calendar settings',
  summaryBar: 'Summary bar',
  summaryMetrics: 'Summary metrics',
  kanbanGroupField: 'Lane field',
  kanbanWipLimit: 'WIP limit',
  kanbanWipUnlimited: 'Unlimited',
  kanbanSummaryFields: 'Card summary fields',
  timelineFirstColumnField: 'First column',
  timelineStartField: 'Start date',
  timelineEndField: 'End date',
  timelineNoEndDate: 'No end date',
  timelineScale: 'Time scale',
  timelineScaleWeek: 'Week',
  timelineScaleMonth: 'Month',
  timelineScaleQuarter: 'Quarter',
  timelineGroupField: 'Swimlane group',
  calendarDateField: 'Date field',
  calendarDisplay: 'Display mode',
  calendarMonth: 'Month',
  calendarAgenda: 'Agenda',
  calendarWeekStartsOn: 'Week starts',
  weekMonday: 'Mon',
  weekSunday: 'Sun',
};

export function resolveDisplayMenuLabels(
  locale: Locale,
  overrides?: Partial<DisplayMenuLabels>,
): DisplayMenuLabels {
  const base = locale === 'zh' ? DEFAULT_DISPLAY_MENU_LABELS_ZH : DEFAULT_DISPLAY_MENU_LABELS_EN;
  return overrides ? { ...base, ...overrides } : base;
}

export interface DisplayColumnItem {
  id: string;
  label: string;
  primary?: boolean;
  pinned?: boolean;
}

export interface DisplaySelectOption {
  value: string;
  label: string;
}

export interface DisplayToggleOption {
  id: string;
  label: string;
}

export type DisplayViewType =
  | 'table'
  | 'list'
  | 'kanban'
  | 'timeline'
  | 'calendar';

export interface DisplayViewTypeSettingsConfig {
  activeViewType: DisplayViewType;
  isModified?: boolean;
  table?: {
    showSummaryBar: boolean;
    onShowSummaryBarChange: (visible: boolean) => void;
    summaryMetrics: DisplayToggleOption[];
    selectedSummaryMetricIds: string[];
    onToggleSummaryMetric: (metricId: string, visible: boolean) => void;
  };
  kanban?: {
    fieldOptions: DisplaySelectOption[];
    fieldId: string;
    onFieldIdChange: (next: string) => void;
    showAllStatuses: boolean;
    onShowAllStatusesChange: (next: boolean) => void;
    wipLimit: number | null;
    wipLimitOptions?: number[];
    onWipLimitChange: (next: number | null) => void;
    summaryFields: DisplayToggleOption[];
    summaryFieldIds: string[];
    onToggleSummaryField: (fieldId: string, visible: boolean) => void;
  };
  timeline?: {
    firstColumnOptions: DisplaySelectOption[];
    firstColumnFieldId: string;
    onFirstColumnFieldIdChange: (next: string) => void;
    startFieldOptions: DisplaySelectOption[];
    startFieldId: string;
    onStartFieldIdChange: (next: string) => void;
    endFieldOptions: DisplaySelectOption[];
    endFieldId: string;
    onEndFieldIdChange: (next: string) => void;
    zoomOptions: DisplaySelectOption[];
    zoom: string;
    onZoomChange: (next: string) => void;
    scaleOptions: DisplaySelectOption[];
    scale: string;
    onScaleChange: (next: string) => void;
    groupOptions: DisplaySelectOption[];
    groupFieldId: string;
    onGroupFieldIdChange: (next: string) => void;
  };
  calendar?: {
    dateFieldOptions: DisplaySelectOption[];
    dateFieldId: string;
    onDateFieldIdChange: (next: string) => void;
    displayMode: 'month' | 'agenda';
    onDisplayModeChange: (next: 'month' | 'agenda') => void;
    weekStartsOn: 'monday' | 'sunday';
    onWeekStartsOnChange: (next: 'monday' | 'sunday') => void;
  };
}

export interface DisplayMenuProps {
  layouts?: Array<{ value: string; label: string }>;
  layout?: string;
  onLayoutChange?: (next: string) => void;
  groupOptions?: Array<{ value: string; label: string }>;
  groupBy?: string;
  onGroupByChange?: (next: string) => void;
  sortOptions?: Array<{ value: string; label: string }>;
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  onSortByChange?: (next: string) => void;
  onSortDirectionChange?: (dir: 'asc' | 'desc') => void;
  columns?: DisplayColumnItem[];
  columnOrder?: string[];
  visibleColumns?: Record<string, boolean>;
  onColumnOrderChange?: (nextOrder: string[]) => void;
  onColumnVisibilityChange?: (colId: string, visible: boolean) => void;
  density?: TableDensity;
  onDensityChange?: (density: TableDensity) => void;
  showGridlines?: boolean;
  onShowGridlinesChange?: (visible: boolean) => void;
  viewTypeSettings?: DisplayViewTypeSettingsConfig;
  extraRows?: ReactNode;
  onReset?: () => void;
  locale?: Locale;
  labels?: Partial<DisplayMenuLabels>;
}

function reorderIds(
  order: string[],
  colId: string,
  targetIndex: number,
  pinnedIds: string[],
): string[] {
  const without = order.filter((id) => id !== colId);
  const clamped = Math.max(
    pinnedIds.length,
    Math.min(without.length, targetIndex),
  );
  const next = [...without];
  next.splice(clamped, 0, colId);
  return next;
}

function getLayoutIcon(value: string) {
  switch (value) {
    case 'table':
      return Table2;
    case 'kanban':
      return Kanban;
    case 'timeline':
      return GanttChart;
    case 'calendar':
      return CalendarDays;
    case 'list':
      return List;
    default:
      return LayoutGrid;
  }
}

function InlineSettingSelect({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string;
  value: string;
  options: readonly DisplaySelectOption[];
  onChange: (next: string) => void;
  testId?: string;
}) {
  return (
    <div className={styles.sectionRow}>
      <span className={styles.rowLabel}>{label}</span>
      <span className={styles.selectWrap}>
        <select
          className={styles.compactSelect}
          value={value}
          aria-label={label}
          data-testid={testId}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={12}
          strokeWidth={1.75}
          className={styles.selectChevron}
          aria-hidden="true"
        />
      </span>
    </div>
  );
}

export function DisplayMenu({
  layouts,
  layout,
  onLayoutChange,
  groupOptions,
  groupBy,
  onGroupByChange,
  sortOptions,
  sortBy,
  sortDirection = 'desc',
  onSortByChange,
  onSortDirectionChange,
  columns,
  columnOrder,
  visibleColumns,
  onColumnOrderChange,
  onColumnVisibilityChange,
  density = 'standard',
  onDensityChange,
  showGridlines = false,
  onShowGridlinesChange,
  viewTypeSettings,
  extraRows,
  onReset,
  locale: localeProp,
  labels: labelOverrides,
}: DisplayMenuProps) {
  const appShell = useOptionalAppShell();
  const locale: Locale = localeProp ?? appShell?.runtime.locale ?? 'zh';
  const labels = useMemo(
    () => resolveDisplayMenuLabels(locale, labelOverrides),
    [locale, labelOverrides],
  );
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);

  const columnById = useMemo(
    () => new Map((columns ?? []).map((c) => [c.id, c])),
    [columns],
  );

  const orderedColumnIds = useMemo(() => {
    if (!columns || columns.length === 0) return [];
    const base =
      columnOrder && columnOrder.length > 0
        ? columnOrder
        : columns.map((c) => c.id);
    const filtered: string[] = [];
    const seen = new Set<string>();
    for (const id of base) {
      if (columnById.has(id) && !seen.has(id)) {
        filtered.push(id);
        seen.add(id);
      }
    }
    for (const col of columns) {
      if (!seen.has(col.id)) {
        filtered.push(col.id);
        seen.add(col.id);
      }
    }
    return filtered;
  }, [columnById, columnOrder, columns]);

  const pinnedIds = useMemo(
    () => (columns ?? []).filter((c) => c.pinned).map((c) => c.id),
    [columns],
  );

  const moveColumn = (colId: string, targetColId: string) => {
    if (!onColumnOrderChange) return;
    if (pinnedIds.includes(colId) || pinnedIds.includes(targetColId)) return;
    const targetIndex = orderedColumnIds.indexOf(targetColId);
    if (targetIndex === -1) return;
    onColumnOrderChange(
      reorderIds(orderedColumnIds, colId, targetIndex, pinnedIds),
    );
  };

  const moveColumnDelta = (colId: string, delta: number) => {
    if (!onColumnOrderChange || pinnedIds.includes(colId)) return;
    const fromIndex = orderedColumnIds.indexOf(colId);
    if (fromIndex === -1) return;
    const toIndex = fromIndex + delta;
    if (toIndex < pinnedIds.length || toIndex >= orderedColumnIds.length) return;
    onColumnOrderChange(
      reorderIds(orderedColumnIds, colId, toIndex, pinnedIds),
    );
  };

  const handleShowAllColumns = () => {
    if (!onColumnVisibilityChange || !columns) return;
    for (const col of columns) {
      if (!col.primary && visibleColumns?.[col.id] === false) {
        onColumnVisibilityChange(col.id, true);
      }
    }
  };

  const hasColumns = Boolean(columns && columns.length > 0);
  const hasGroup = Boolean(
    groupOptions && groupOptions.length > 0 && onGroupByChange,
  );
  const hasSort = Boolean(
    sortOptions && sortOptions.length > 0 && onSortByChange,
  );
  const hasLayouts = Boolean(layouts && layouts.length > 1 && onLayoutChange);
  const hasViewSettings = Boolean(
    hasLayouts ||
      onDensityChange ||
      onShowGridlinesChange ||
      viewTypeSettings ||
      extraRows ||
      onReset,
  );

  const visibleCount = useMemo(
    () =>
      orderedColumnIds.filter(
        (id) =>
          Boolean(columnById.get(id)?.primary) ||
          (visibleColumns?.[id] ?? true),
      ).length,
    [columnById, orderedColumnIds, visibleColumns],
  );
  const totalCount = orderedColumnIds.length;
  const hasHiddenColumns = visibleCount < totalCount;

  const activeGroupBy = groupBy ?? groupOptions?.[0]?.value ?? 'none';
  const activeGroupOption = groupOptions?.find((o) => o.value === activeGroupBy);
  const isGrouped = activeGroupBy !== 'none' && Boolean(activeGroupOption);

  const activeSortBy = sortBy ?? sortOptions?.[0]?.value ?? '';
  const activeSortOption = sortOptions?.find((o) => o.value === activeSortBy);

  const densityOptions = useMemo(
    () => [
      { value: 'compact', label: labels.densityCompact },
      { value: 'standard', label: labels.densityStandard },
      { value: 'comfortable', label: labels.densityComfortable },
    ],
    [labels.densityComfortable, labels.densityCompact, labels.densityStandard],
  );

  const sortDirOptions = useMemo(
    () => [
      { value: 'asc', label: labels.sortAsc },
      { value: 'desc', label: labels.sortDesc },
    ],
    [labels.sortAsc, labels.sortDesc],
  );

  if (!hasColumns && !hasGroup && !hasSort && !hasViewSettings) {
    return null;
  }

  return (
    <div className={styles.menuBar} role="group" aria-label={labels.trigger}>
      {hasColumns && columns && (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={styles.trigger}>
              <Columns3 size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{labels.fields}</span>
              <span className={styles.countBadge}>
                {visibleCount}/{totalCount}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" sideOffset={6} className={styles.popover}>
            <div className={styles.popoverHeader}>
              <span className={styles.rowLabel}>{labels.fields}</span>
              {onColumnVisibilityChange && hasHiddenColumns && (
                <button
                  type="button"
                  className={styles.headerActionBtn}
                  onClick={handleShowAllColumns}
                >
                  {labels.showAllFields}
                </button>
              )}
            </div>
            <ScrollArea axis="vertical" className={styles.columnsScroll}>
              <ul
                role="group"
                aria-label={labels.fields}
                className={styles.columnsList}
              >
                {orderedColumnIds.map((colId, idx) => {
                  const col = columnById.get(colId);
                  if (!col) return null;
                  const visible = visibleColumns?.[colId] ?? true;
                  const isPinned = Boolean(col.pinned);
                  const isPrimary = Boolean(col.primary);
                  const canReorder = Boolean(onColumnOrderChange) && !isPinned;
                  const canMoveUp = canReorder && idx > pinnedIds.length;
                  const canMoveDown = canReorder && idx < orderedColumnIds.length - 1;
                  const isDragging = dragging === colId;
                  const isDropTarget = dropTarget === colId;

                  return (
                    <li
                      key={colId}
                      className={styles.columnItem}
                      data-primary={isPrimary ? 'true' : undefined}
                      data-dragging={isDragging ? 'true' : undefined}
                      onDragOver={(e) => {
                        if (!canReorder || dragging === null || dragging === colId) {
                          return;
                        }
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDropTarget(colId);
                      }}
                      onDragLeave={(e) => {
                        if (
                          !e.currentTarget.contains(
                            e.relatedTarget as Node | null,
                          )
                        ) {
                          setDropTarget(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (canReorder && dragging !== null && dragging !== colId) {
                          moveColumn(dragging, colId);
                        }
                        setDragging(null);
                        setDropTarget(null);
                      }}
                      onClick={(e) => {
                        if ((e.target as Element).closest('button')) return;
                        if (!isPrimary && onColumnVisibilityChange) {
                          onColumnVisibilityChange(colId, !visible);
                        }
                      }}
                    >
                      {isDropTarget && !isDragging && (
                        <span
                          className={styles.dropIndicator}
                          aria-hidden="true"
                        />
                      )}
                      {onColumnOrderChange && (
                        <button
                          type="button"
                          className={styles.gripBtn}
                          draggable={canReorder}
                          disabled={!canReorder}
                          aria-label={col.label}
                          onDragStart={(e) => {
                            if (!canReorder) return;
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', colId);
                            e.dataTransfer.setDragImage(new Image(), 0, 0);
                            setDragging(colId);
                          }}
                          onDragEnd={() => {
                            setDragging(null);
                            setDropTarget(null);
                          }}
                          onKeyDown={(e) => {
                            if (!canReorder) return;
                            if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              moveColumnDelta(colId, -1);
                            } else if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              moveColumnDelta(colId, 1);
                            }
                          }}
                        >
                          <GripVertical
                            size={13}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                      <span className={styles.columnLabel}>{col.label}</span>
                      {canReorder && (
                        <span className={styles.reorderGroup}>
                          <button
                            type="button"
                            className={styles.reorderBtn}
                            disabled={!canMoveUp}
                            aria-label={`${col.label} · ↑`}
                            onClick={() => moveColumnDelta(colId, -1)}
                          >
                            <ArrowUp size={12} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className={styles.reorderBtn}
                            disabled={!canMoveDown}
                            aria-label={`${col.label} · ↓`}
                            onClick={() => moveColumnDelta(colId, 1)}
                          >
                            <ArrowDown size={12} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </span>
                      )}
                      <Switch
                        className={styles.rowSwitch}
                        checked={isPrimary ? true : visible}
                        disabled={isPrimary || !onColumnVisibilityChange}
                        onCheckedChange={(next) =>
                          !isPrimary && onColumnVisibilityChange?.(colId, next)
                        }
                        aria-label={col.label}
                      />
                    </li>
                  );
                })}
              </ul>
            </ScrollArea>
            {onReset && (
              <>
                <div className={styles.divider} role="separator" />
                <button
                  type="button"
                  className={styles.resetBtn}
                  onClick={onReset}
                >
                  <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{labels.reset}</span>
                </button>
              </>
            )}
          </PopoverContent>
        </Popover>
      )}

      {hasGroup && groupOptions && onGroupByChange && (
        <Popover open={groupOpen} onOpenChange={setGroupOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={styles.trigger}
              data-active={isGrouped ? 'true' : undefined}
            >
              <Layers size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{labels.groupBy}</span>
              {isGrouped && activeGroupOption && (
                <span className={styles.activeDot} aria-hidden="true" />
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={6}
            className={styles.compactPopover}
          >
            <div
              className={styles.optionList}
              role="menu"
              aria-label={labels.groupBy}
            >
              {groupOptions.map((opt) => {
                const active = opt.value === activeGroupBy;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={styles.optionItem}
                    data-active={active ? 'true' : undefined}
                    onClick={() => {
                      onGroupByChange(opt.value);
                      setGroupOpen(false);
                    }}
                  >
                    <span className={styles.optionLabel}>{opt.label}</span>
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
          </PopoverContent>
        </Popover>
      )}

      {hasSort && sortOptions && onSortByChange && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={styles.trigger}
              data-active={activeSortOption ? 'true' : undefined}
            >
              <ArrowUpDown size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{labels.sortBy}</span>
              {onSortDirectionChange &&
                (sortDirection === 'asc' ? (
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
            className={styles.compactPopover}
          >
            {onSortDirectionChange && (
              <>
                <div className={styles.sectionRow}>
                  <SegmentedControl
                    fullWidth
                    label={labels.sortBy}
                    value={sortDirection}
                    onValueChange={(next) =>
                      onSortDirectionChange(next as 'asc' | 'desc')
                    }
                    options={sortDirOptions}
                  />
                </div>
                <div className={styles.divider} role="separator" />
              </>
            )}
            <div
              className={styles.optionList}
              role="menu"
              aria-label={labels.sortBy}
            >
              {sortOptions.map((opt) => {
                const active = opt.value === activeSortBy;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={styles.optionItem}
                    data-active={active ? 'true' : undefined}
                    onClick={() => onSortByChange(opt.value)}
                  >
                    <span className={styles.optionLabel}>{opt.label}</span>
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
          </PopoverContent>
        </Popover>
      )}

      {hasViewSettings && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={styles.trigger}
              data-testid="view-settings-trigger"
              data-view-type={viewTypeSettings?.activeViewType ?? layout}
              data-active={viewTypeSettings?.isModified ? 'true' : undefined}
            >
              <LayoutGrid size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{labels.viewSettings}</span>
              {viewTypeSettings?.isModified && (
                <span className={styles.activeDot} aria-hidden="true" />
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={6}
            className={styles.viewPopover}
          >
            {hasLayouts && layouts && onLayoutChange && (
              <div className={styles.viewSection}>
                <span className={styles.rowLabel}>{labels.layout}</span>
                <div
                  className={styles.layoutGrid}
                  role="group"
                  aria-label={labels.layout}
                >
                  {layouts.map((item) => {
                    const active = item.value === (layout ?? layouts[0]!.value);
                    const Icon = getLayoutIcon(item.value);
                    return (
                      <button
                        key={item.value}
                        type="button"
                        className={styles.layoutTile}
                        aria-pressed={active}
                        data-active={active ? 'true' : undefined}
                        onClick={() => onLayoutChange(item.value)}
                      >
                        <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                        <span className={styles.layoutTileLabel}>
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {hasLayouts &&
              (onDensityChange ||
                onShowGridlinesChange ||
                viewTypeSettings ||
                extraRows ||
                onReset) && <div className={styles.divider} role="separator" />}

            {viewTypeSettings ? (
              <div
                className={styles.viewTypeSection}
                data-testid="view-settings-section"
                data-view-type={viewTypeSettings.activeViewType}
              >
                <span className={styles.sectionTitle}>
                  {viewTypeSettings.activeViewType === 'table'
                    ? labels.tableSettingsTitle
                    : viewTypeSettings.activeViewType === 'list'
                      ? labels.listSettingsTitle
                      : viewTypeSettings.activeViewType === 'kanban'
                        ? labels.kanbanSettingsTitle
                        : viewTypeSettings.activeViewType === 'timeline'
                          ? labels.timelineSettingsTitle
                          : labels.calendarSettingsTitle}
                </span>

                {(viewTypeSettings.activeViewType === 'table' ||
                  viewTypeSettings.activeViewType === 'list') && (
                  <>
                    {onDensityChange && (
                      <div className={styles.viewSection}>
                        <span className={styles.rowLabel}>{labels.density}</span>
                        <SegmentedControl
                          fullWidth
                          label={labels.density}
                          value={density}
                          onValueChange={(next) =>
                            onDensityChange(next as TableDensity)
                          }
                          options={densityOptions}
                        />
                      </div>
                    )}

                    {onShowGridlinesChange && (
                      <div className={styles.sectionRow}>
                        <span className={styles.rowLabel}>{labels.gridlines}</span>
                        <Switch
                          className={styles.rowSwitch}
                          checked={showGridlines}
                          onCheckedChange={onShowGridlinesChange}
                          aria-label={labels.gridlines}
                          data-testid="gridlines-switch"
                        />
                      </div>
                    )}

                    {viewTypeSettings.table && (
                      <>
                        <div className={styles.sectionRow}>
                          <span className={styles.rowLabel}>{labels.summaryBar}</span>
                          <Switch
                            className={styles.rowSwitch}
                            checked={viewTypeSettings.table.showSummaryBar}
                            onCheckedChange={
                              viewTypeSettings.table.onShowSummaryBarChange
                            }
                            aria-label={labels.summaryBar}
                            data-testid="summary-bar-switch"
                          />
                        </div>

                        {viewTypeSettings.table.showSummaryBar &&
                          viewTypeSettings.table.summaryMetrics.length > 0 && (
                            <div className={styles.checklistBlock}>
                              <span className={styles.subLabel}>
                                {labels.summaryMetrics}
                              </span>
                              <ScrollArea
                                axis="vertical"
                                className={styles.settingsListScroll}
                              >
                                <ul
                                  className={styles.settingsChecklist}
                                  role="group"
                                  aria-label={labels.summaryMetrics}
                                >
                                  {viewTypeSettings.table.summaryMetrics.map(
                                    (metric) => {
                                      const checked =
                                        viewTypeSettings.table!.selectedSummaryMetricIds.includes(
                                          metric.id,
                                        );
                                      return (
                                        <li
                                          key={metric.id}
                                          className={styles.settingsChecklistItem}
                                          onClick={(e) => {
                                            if ((e.target as Element).closest('button')) return;
                                            viewTypeSettings.table!.onToggleSummaryMetric(
                                              metric.id,
                                              !checked,
                                            );
                                          }}
                                        >
                                          <span className={styles.columnLabel}>
                                            {metric.label}
                                          </span>
                                          <Switch
                                            className={styles.rowSwitch}
                                            checked={checked}
                                            aria-label={metric.label}
                                            data-testid={`summary-metric-switch-${metric.id}`}
                                            onCheckedChange={(next) =>
                                              viewTypeSettings.table!.onToggleSummaryMetric(
                                                metric.id,
                                                next,
                                              )
                                            }
                                          />
                                        </li>
                                      );
                                    },
                                  )}
                                </ul>
                              </ScrollArea>
                            </div>
                          )}
                      </>
                    )}
                  </>
                )}

                {viewTypeSettings.activeViewType === 'kanban' &&
                  viewTypeSettings.kanban && (
                    <>
                      <InlineSettingSelect
                        label={labels.kanbanGroupField}
                        value={viewTypeSettings.kanban.fieldId}
                        options={viewTypeSettings.kanban.fieldOptions}
                        onChange={viewTypeSettings.kanban.onFieldIdChange}
                        testId="kanban-field-select"
                      />

                      <div className={styles.sectionRow}>
                        <span className={styles.rowLabel}>
                          {labels.showAllStatuses}
                        </span>
                        <Switch
                          className={styles.rowSwitch}
                          checked={viewTypeSettings.kanban.showAllStatuses}
                          onCheckedChange={
                            viewTypeSettings.kanban.onShowAllStatusesChange
                          }
                          aria-label={labels.showAllStatuses}
                          data-testid="kanban-show-all-switch"
                        />
                      </div>

                      <InlineSettingSelect
                        label={labels.kanbanWipLimit}
                        value={
                          viewTypeSettings.kanban.wipLimit === null
                            ? '__none__'
                            : String(viewTypeSettings.kanban.wipLimit)
                        }
                        options={[
                          {
                            value: '__none__',
                            label: labels.kanbanWipUnlimited,
                          },
                          ...Array.from(
                            new Set([
                              ...(viewTypeSettings.kanban.wipLimitOptions ?? [
                                3, 5, 8, 12,
                              ]),
                              ...(viewTypeSettings.kanban.wipLimit !== null
                                ? [viewTypeSettings.kanban.wipLimit]
                                : []),
                            ]),
                          )
                            .sort((a, b) => a - b)
                            .map((n) => ({
                              value: String(n),
                              label: String(n),
                            })),
                        ]}
                        onChange={(val) =>
                          viewTypeSettings.kanban!.onWipLimitChange(
                            val === '__none__' ? null : Number(val),
                          )
                        }
                        testId="kanban-wip-select"
                      />

                      {viewTypeSettings.kanban.summaryFields.length > 0 && (
                        <>
                          <div className={styles.divider} role="separator" />
                          <div className={styles.checklistBlock}>
                            <span className={styles.subLabel}>
                              {labels.kanbanSummaryFields}
                            </span>
                            <ScrollArea
                              axis="vertical"
                              className={styles.settingsListScroll}
                            >
                              <ul
                                className={styles.settingsChecklist}
                                role="group"
                                aria-label={labels.kanbanSummaryFields}
                              >
                                {viewTypeSettings.kanban.summaryFields.map(
                                  (field) => {
                                    const checked =
                                      viewTypeSettings.kanban!.summaryFieldIds.includes(
                                        field.id,
                                      );
                                    return (
                                      <li
                                        key={field.id}
                                        className={styles.settingsChecklistItem}
                                        onClick={(e) => {
                                          if ((e.target as Element).closest('button')) return;
                                          viewTypeSettings.kanban!.onToggleSummaryField(
                                            field.id,
                                            !checked,
                                          );
                                        }}
                                      >
                                        <span className={styles.columnLabel}>
                                          {field.label}
                                        </span>
                                        <Switch
                                          className={styles.rowSwitch}
                                          checked={checked}
                                          aria-label={field.label}
                                          data-testid={`kanban-summary-switch-${field.id}`}
                                          onCheckedChange={(next) =>
                                            viewTypeSettings.kanban!.onToggleSummaryField(
                                              field.id,
                                              next,
                                            )
                                          }
                                        />
                                      </li>
                                    );
                                  },
                                )}
                              </ul>
                            </ScrollArea>
                          </div>
                        </>
                      )}
                    </>
                  )}

                {viewTypeSettings.activeViewType === 'timeline' &&
                  viewTypeSettings.timeline && (
                    <>
                      <InlineSettingSelect
                        label={labels.timelineFirstColumnField}
                        value={viewTypeSettings.timeline.firstColumnFieldId}
                        options={viewTypeSettings.timeline.firstColumnOptions}
                        onChange={
                          viewTypeSettings.timeline.onFirstColumnFieldIdChange
                        }
                        testId="timeline-first-col-select"
                      />

                      <InlineSettingSelect
                        label={labels.timelineStartField}
                        value={viewTypeSettings.timeline.startFieldId}
                        options={viewTypeSettings.timeline.startFieldOptions}
                        onChange={
                          viewTypeSettings.timeline.onStartFieldIdChange
                        }
                        testId="timeline-start-field-select"
                      />

                      <InlineSettingSelect
                        label={labels.timelineEndField}
                        value={viewTypeSettings.timeline.endFieldId}
                        options={viewTypeSettings.timeline.endFieldOptions}
                        onChange={viewTypeSettings.timeline.onEndFieldIdChange}
                        testId="timeline-end-field-select"
                      />

                      <div className={styles.viewSection}>
                        <span className={styles.rowLabel}>
                          {labels.timelineRange}
                        </span>
                        <SegmentedControl
                          fullWidth
                          label={labels.timelineRange}
                          value={viewTypeSettings.timeline.zoom}
                          onValueChange={viewTypeSettings.timeline.onZoomChange}
                          options={viewTypeSettings.timeline.zoomOptions}
                        />
                      </div>

                      <div className={styles.viewSection}>
                        <span className={styles.rowLabel}>
                          {labels.timelineScale}
                        </span>
                        <SegmentedControl
                          fullWidth
                          label={labels.timelineScale}
                          value={viewTypeSettings.timeline.scale}
                          onValueChange={
                            viewTypeSettings.timeline.onScaleChange
                          }
                          options={viewTypeSettings.timeline.scaleOptions}
                        />
                      </div>

                      <InlineSettingSelect
                        label={labels.timelineGroupField}
                        value={viewTypeSettings.timeline.groupFieldId}
                        options={viewTypeSettings.timeline.groupOptions}
                        onChange={
                          viewTypeSettings.timeline.onGroupFieldIdChange
                        }
                        testId="timeline-group-select"
                      />
                    </>
                  )}

                {viewTypeSettings.activeViewType === 'calendar' &&
                  viewTypeSettings.calendar && (
                    <>
                      <InlineSettingSelect
                        label={labels.calendarDateField}
                        value={viewTypeSettings.calendar.dateFieldId}
                        options={viewTypeSettings.calendar.dateFieldOptions}
                        onChange={
                          viewTypeSettings.calendar.onDateFieldIdChange
                        }
                        testId="calendar-date-field-select"
                      />

                      <div className={styles.viewSection}>
                        <span className={styles.rowLabel}>
                          {labels.calendarDisplay}
                        </span>
                        <SegmentedControl
                          fullWidth
                          label={labels.calendarDisplay}
                          value={viewTypeSettings.calendar.displayMode}
                          onValueChange={(next) =>
                            viewTypeSettings.calendar!.onDisplayModeChange(
                              next as 'month' | 'agenda',
                            )
                          }
                          options={[
                            {
                              value: 'month',
                              label: labels.calendarMonth,
                            },
                            {
                              value: 'agenda',
                              label: labels.calendarAgenda,
                            },
                          ]}
                        />
                      </div>

                      <div className={styles.viewSection}>
                        <span className={styles.rowLabel}>
                          {labels.calendarWeekStartsOn}
                        </span>
                        <SegmentedControl
                          fullWidth
                          label={labels.calendarWeekStartsOn}
                          value={viewTypeSettings.calendar.weekStartsOn}
                          onValueChange={(next) =>
                            viewTypeSettings.calendar!.onWeekStartsOnChange(
                              next as 'monday' | 'sunday',
                            )
                          }
                          options={[
                            {
                              value: 'monday',
                              label: labels.weekMonday,
                            },
                            {
                              value: 'sunday',
                              label: labels.weekSunday,
                            },
                          ]}
                        />
                      </div>
                    </>
                  )}
              </div>
            ) : (
              <>
                {onDensityChange && (
                  <div className={styles.viewSection}>
                    <span className={styles.rowLabel}>{labels.density}</span>
                    <SegmentedControl
                      fullWidth
                      label={labels.density}
                      value={density}
                      onValueChange={(next) =>
                        onDensityChange(next as TableDensity)
                      }
                      options={densityOptions}
                    />
                  </div>
                )}

                {onShowGridlinesChange && (
                  <div className={styles.sectionRow}>
                    <span className={styles.rowLabel}>{labels.gridlines}</span>
                    <Switch
                      className={styles.rowSwitch}
                      checked={showGridlines}
                      onCheckedChange={onShowGridlinesChange}
                      aria-label={labels.gridlines}
                    />
                  </div>
                )}
              </>
            )}

            {extraRows}

            {onReset && (
              <>
                {(onDensityChange ||
                  onShowGridlinesChange ||
                  viewTypeSettings ||
                  extraRows) && (
                  <div className={styles.divider} role="separator" />
                )}
                <button
                  type="button"
                  className={styles.resetBtn}
                  onClick={onReset}
                >
                  <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{labels.reset}</span>
                </button>
              </>
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
