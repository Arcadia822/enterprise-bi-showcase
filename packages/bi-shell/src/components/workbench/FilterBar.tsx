import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import {
  BookmarkPlus,
  Check,
  ChevronRight,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Locale } from '@local-bi/contracts';
import {
  DATE_FILTER_OPERATORS,
  isComparisonFilterOperator,
  isOrgFilterOperator,
  NUMERIC_FILTER_OPERATORS,
  ORG_FILTER_OPERATORS,
  ORG_USER_MATCH_MODES,
  type ActiveFilterCondition,
  type ComparisonFilterOperator,
  type FilterFieldDef,
  type FilterOperator,
  type FilterOption,
  type OrgFilterOperator,
  type OrgUserMatchMode,
} from '@local-bi/ui-kit/filters';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Input } from '@local-bi/ui-kit/arc/input/input.tsx';
import { OrgTreePicker, type OrgTreeNode } from '@local-bi/ui-kit/arc/org-tree-picker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { SearchField } from '@local-bi/ui-kit/arc/search-field/search-field.tsx';
import { useOptionalAppShell } from '../../AppShellContext.tsx';
import {
  formatDisplayAmount,
  maskSensitiveName,
  maskSensitiveText,
} from '../../privacy.ts';
import {
  EnumCheckboxIndicator,
  EnumMultiSelectMenu,
  type EnumMultiSelectOption,
} from './EnumMultiSelectMenu.tsx';
import styles from './FilterBar.module.css';

export type {
  ActiveFilterCondition,
  FilterFieldDef,
  FilterOperator,
  FilterOption,
};

export interface FilterBarLabels {
  readonly filter: string;
  readonly include: string;
  readonly exclude: string;
  readonly clearAll: string;
  readonly selectedCount: string;
  readonly addFilter: string;
  readonly noMatches: string;
  readonly saveView: string;
  readonly viewNamePlaceholder: string;
  readonly defaultView: string;
  readonly save: string;
  readonly deleteView: string;
  readonly resetView: string;
  readonly createViewConfirm: string;
  readonly overwriteViewConfirm: string;
  readonly builtInNameLocked: string;
  readonly overwriteHint: string;
  readonly searchOptions: string;
  readonly searchPlaceholder: string;
}

export const DEFAULT_FILTER_BAR_LABELS_ZH: FilterBarLabels = {
  filter: '筛选',
  include: '包含',
  exclude: '排除',
  clearAll: '清除全部',
  selectedCount: '项',
  addFilter: '添加筛选',
  noMatches: '无匹配项',
  saveView: '保存视图',
  viewNamePlaceholder: '输入视图名称',
  defaultView: '默认视图',
  save: '保存',
  deleteView: '删除视图',
  resetView: '复位',
  createViewConfirm: '新建视图',
  overwriteViewConfirm: '覆盖视图',
  builtInNameLocked: '内置视图不可覆盖，请输入新名称',
  overwriteHint: '名称与已有自定义视图一致，确认后将覆盖更新',
  searchOptions: '搜索选项...',
  searchPlaceholder: '搜索关键词',
};

export const DEFAULT_FILTER_BAR_LABELS_EN: FilterBarLabels = {
  filter: 'Filter',
  include: 'is',
  exclude: 'is not',
  clearAll: 'Clear',
  selectedCount: 'selected',
  addFilter: 'Add filter',
  noMatches: 'No matches',
  saveView: 'Save view',
  viewNamePlaceholder: 'View name',
  defaultView: 'Default',
  save: 'Save',
  deleteView: 'Delete view',
  resetView: 'Reset',
  createViewConfirm: 'Create view',
  overwriteViewConfirm: 'Overwrite view',
  builtInNameLocked: 'Built-in view cannot be overwritten — enter a new name',
  overwriteHint: 'Matches an existing custom view and will overwrite it',
  searchOptions: 'Search options...',
  searchPlaceholder: 'Search records',
};

export function resolveFilterBarLabels(
  locale: Locale,
  overrides?: Partial<FilterBarLabels>,
): FilterBarLabels {
  const base = locale === 'zh' ? DEFAULT_FILTER_BAR_LABELS_ZH : DEFAULT_FILTER_BAR_LABELS_EN;
  return overrides ? { ...base, ...overrides } : base;
}

export type FilterBarMaskOptionLabelFn = (
  field: Pick<FilterFieldDef, 'id' | 'mask'> | undefined,
  opt: Pick<FilterOption, 'label' | 'avatar'> | undefined,
  fallback: string,
) => string;

export interface FilterBarSaveViewConfig {
  onSave?: (name: string) => void;
  canSave?: boolean;
  isDirty?: boolean;
  showSaveWhenClean?: boolean;
  onReset?: () => void;
  activeCustomViewName?: string;
  existingCustomNames?: string[];
  builtInNames?: string[];
  defaultName?: string;
}

export interface FilterBarProps {
  primary?: ReactNode;
  custom?: ReactNode;
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    ariaLabel?: string;
  };
  fields?: FilterFieldDef[];
  conditions?: ActiveFilterCondition[];
  onConditionsChange?: (next: ActiveFilterCondition[]) => void;
  saveView?: FilterBarSaveViewConfig;
  right?: ReactNode;
  className?: string;
  flush?: boolean;
  sticky?: boolean;
  locale?: Locale;
  labels?: Partial<FilterBarLabels>;
  privacyMask?: boolean;
  maskOptionLabel?: FilterBarMaskOptionLabelFn;
  formatMaskedNumber?: (value: number) => string;
}

function isOrgHierarchyField(field?: FilterFieldDef): boolean {
  return field?.kind === 'org_hierarchy';
}

function isNumericField(field?: FilterFieldDef): boolean {
  return field?.kind === 'number';
}

function isDateField(field?: FilterFieldDef): boolean {
  return field?.kind === 'date';
}

function getComparisonOperatorLabel(
  operator: ComparisonFilterOperator,
  kind: 'number' | 'date',
  isZh: boolean,
): string {
  if (kind === 'date') {
    switch (operator) {
      case 'eq':
        return isZh ? '等于' : 'On';
      case 'neq':
        return isZh ? '不等于' : 'Not on';
      case 'gt':
        return isZh ? '晚于' : 'After';
      case 'gte':
        return isZh ? '晚于或等于' : 'On or after';
      case 'lt':
        return isZh ? '早于' : 'Before';
      case 'lte':
        return isZh ? '早于或等于' : 'On or before';
      case 'between':
        return isZh ? '日期范围' : 'Between';
    }
  }
  switch (operator) {
    case 'eq':
      return '=';
    case 'neq':
      return '≠';
    case 'gt':
      return '>';
    case 'gte':
      return '≥';
    case 'lt':
      return '<';
    case 'lte':
      return '≤';
    case 'between':
      return isZh ? '介于' : 'Between';
  }
}

function ComparisonValueEditor({
  field,
  kind,
  operator,
  values,
  isZh,
  showOperatorSelect = false,
  onOperatorChange,
  onValuesChange,
}: {
  field: FilterFieldDef;
  kind: 'number' | 'date';
  operator: ComparisonFilterOperator;
  values: string[];
  isZh: boolean;
  showOperatorSelect?: boolean;
  onOperatorChange?: (nextOp: ComparisonFilterOperator) => void;
  onValuesChange: (nextValues: string[]) => void;
}) {
  const operators = kind === 'date' ? DATE_FILTER_OPERATORS : NUMERIC_FILTER_OPERATORS;
  const inputType = kind === 'date' ? 'date' : 'number';
  const firstVal = values[0] ?? '';
  const secondVal = values[1] ?? '';

  return (
    <div
      className={styles.comparisonEditor}
      data-filter-comparison-editor={field.id}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {showOperatorSelect && onOperatorChange ? (
        <div className={styles.comparisonOpRow}>
          {operators.map((op) => {
            const active = operator === op;
            return (
              <button
                key={op}
                type="button"
                className={styles.comparisonOpBtn}
                data-active={active ? 'true' : undefined}
                data-filter-comparison-op={op}
                onClick={() => onOperatorChange(op)}
              >
                {getComparisonOperatorLabel(op, kind, isZh)}
              </button>
            );
          })}
        </div>
      ) : null}

      {operator === 'between' ? (
        <div className={styles.comparisonRangeInputs} data-kind={kind}>
          <input
            type={inputType}
            className={styles.comparisonInput}
            data-filter-comparison-min={field.id}
            aria-label={isZh ? `${field.label} 最小值` : `${field.label} min`}
            placeholder={kind === 'number' ? (isZh ? '最小值' : 'Min') : undefined}
            value={firstVal}
            onChange={(e) => {
              const nextMin = e.target.value;
              onValuesChange(nextMin.trim() || secondVal.trim() ? [nextMin, secondVal] : []);
            }}
          />
          <span className={styles.comparisonRangeSep}>~</span>
          <input
            type={inputType}
            className={styles.comparisonInput}
            data-filter-comparison-max={field.id}
            aria-label={isZh ? `${field.label} 最大值` : `${field.label} max`}
            placeholder={kind === 'number' ? (isZh ? '最大值' : 'Max') : undefined}
            value={secondVal}
            onChange={(e) => {
              const nextMax = e.target.value;
              onValuesChange(firstVal.trim() || nextMax.trim() ? [firstVal, nextMax] : []);
            }}
          />
        </div>
      ) : (
        <input
          type={inputType}
          className={styles.comparisonInput}
          data-filter-comparison-input={field.id}
          aria-label={field.label}
          placeholder={kind === 'number' ? (isZh ? '输入数值' : 'Enter value') : undefined}
          value={firstVal}
          onChange={(e) => onValuesChange(e.target.value.trim() ? [e.target.value] : [])}
        />
      )}
    </div>
  );
}

function getOrgOperatorLabel(operator: OrgFilterOperator, isZh: boolean): string {
  switch (operator) {
    case 'org_matches_user':
      return isZh ? '匹配访问者组织' : 'Matches viewer org';
    case 'org_exact':
      return isZh ? '指定组织' : 'Specific org';
    case 'org_self_and_descendants':
      return isZh ? '指定组织及所有下级组织' : 'Specific org & sub-orgs';
  }
}

function getOrgUserMatchModeLabel(mode: OrgUserMatchMode, isZh: boolean): string {
  return mode === 'exact'
    ? isZh
      ? '精确匹配'
      : 'Exact match'
    : isZh
      ? '包含'
      : 'Includes sub-orgs';
}

function resolveOrgTreeNodesForField(
  field: FilterFieldDef,
  isZh: boolean,
): OrgTreeNode[] {
  const rawNodes = field.orgNodes ?? field.orgFieldGroup?.nodes;
  if (rawNodes && rawNodes.length > 0) {
    return rawNodes.map((n) => ({
      id: n.id,
      label: isZh
        ? (n.labelZh ?? n.label ?? n.labelEn ?? n.id)
        : (n.labelEn ?? n.label ?? n.labelZh ?? n.id),
      fullLabel: n.fullLabel,
      parentId: n.parentId ?? null,
      level: n.level,
      searchText: [n.searchText, n.label, n.labelZh, n.labelEn, ...(n.aliases ?? [])]
        .filter(Boolean)
        .join(' '),
      badge: n.badge,
      disabled: n.disabled,
    }));
  }
  return field.options.map((opt) => ({
    id: opt.value,
    label: opt.label,
    parentId: null,
  }));
}

function upsertCondition(
  conditions: ActiveFilterCondition[],
  nextCondition: ActiveFilterCondition,
): ActiveFilterCondition[] {
  const exists = conditions.some((c) => c.field === nextCondition.field);
  if (!exists) {
    return [...conditions, nextCondition];
  }
  return conditions.map((c) => (c.field === nextCondition.field ? nextCondition : c));
}

function toggleConditionValue(
  conditions: ActiveFilterCondition[],
  fieldId: string,
  val: string,
): ActiveFilterCondition[] {
  const existing = conditions.find((c) => c.field === fieldId);
  if (!existing) {
    return [...conditions, { field: fieldId, operator: 'in', values: [val] }];
  }
  const has = existing.values.includes(val);
  const nextValues = has
    ? existing.values.filter((v) => v !== val)
    : [...existing.values, val];
  if (nextValues.length === 0) {
    return conditions.filter((c) => c.field !== fieldId);
  }
  return conditions.map((c) =>
    c.field === fieldId ? { ...c, values: nextValues } : c,
  );
}

function MiniAvatar({
  name,
  src,
  masked,
  className,
}: {
  name: string;
  src?: string;
  masked?: boolean;
  className?: string;
}) {
  return (
    <Avatar
      name={name}
      src={src}
      masked={masked}
      size="sm"
      className={[styles.miniAvatar, className].filter(Boolean).join(' ')}
    />
  );
}

function CheckboxIndicator({ checked }: { checked: boolean }) {
  return <EnumCheckboxIndicator checked={checked} />;
}

function createDefaultMaskOptionLabel(privacyMask: boolean): FilterBarMaskOptionLabelFn {
  return (field, opt, fallback) => {
    const raw = opt?.label ?? fallback;
    if (!privacyMask) {
      return raw;
    }
    const maskKind = field?.mask as string | undefined;
    if (
      maskKind === 'name' ||
      maskKind === 'person' ||
      Boolean(opt?.avatar)
    ) {
      return maskSensitiveName(raw);
    }
    if (maskKind && maskKind !== 'none' && maskKind !== 'money') {
      return maskSensitiveText(raw);
    }
    return raw;
  };
}

function useFilterBarRuntime(props: {
  readonly locale?: Locale;
  readonly labels?: Partial<FilterBarLabels>;
  readonly privacyMask?: boolean;
  readonly maskOptionLabel?: FilterBarMaskOptionLabelFn;
  readonly formatMaskedNumber?: (value: number) => string;
}) {
  const appShell = useOptionalAppShell();
  const locale: Locale = props.locale ?? appShell?.runtime.locale ?? 'zh';
  const privacyMask = props.privacyMask ?? Boolean(appShell?.runtime.privacyMask);
  const labels = useMemo(
    () => resolveFilterBarLabels(locale, props.labels),
    [locale, props.labels],
  );
  const defaultMaskOptionLabel = useMemo(
    () => createDefaultMaskOptionLabel(privacyMask),
    [privacyMask],
  );
  const maskOptionLabel = props.maskOptionLabel ?? defaultMaskOptionLabel;
  const formatMaskedNumber = useCallback(
    (value: number) => {
      if (props.formatMaskedNumber) {
        return props.formatMaskedNumber(value);
      }
      return formatDisplayAmount(value, privacyMask, 0);
    },
    [privacyMask, props.formatMaskedNumber],
  );

  return {
    locale,
    isZh: locale === 'zh',
    labels,
    privacyMask,
    maskOptionLabel,
    formatMaskedNumber,
  };
}

function ValueChecklist({
  field,
  selectedValues,
  onToggle,
  labels,
  privacyMask,
  maskOptionLabel,
}: {
  field: FilterFieldDef;
  selectedValues: string[];
  onToggle: (value: string) => void;
  labels: FilterBarLabels;
  privacyMask: boolean;
  maskOptionLabel: FilterBarMaskOptionLabelFn;
}) {
  const enumOptions = useMemo<EnumMultiSelectOption[]>(
    () =>
      field.options.map((opt) => ({
        value: opt.value,
        label: maskOptionLabel(field, opt, opt.label),
        count: opt.count,
        icon: opt.icon,
        avatar: opt.avatar,
      })),
    [field, maskOptionLabel],
  );

  return (
    <EnumMultiSelectMenu
      options={enumOptions}
      selectedValues={selectedValues}
      onToggle={(val) => onToggle(val)}
      ariaLabel={field.label}
      masked={privacyMask}
      searchThreshold={10}
      searchPlaceholder={labels.searchOptions}
      searchInputName={`filter-checklist-search-${field.id}`}
      emptyText={labels.noMatches}
    />
  );
}

function AddFilterMenu({
  fields,
  conditions,
  onConditionsChange,
  trigger,
  isZh,
  labels,
  privacyMask,
  maskOptionLabel,
}: {
  fields: FilterFieldDef[];
  conditions: ActiveFilterCondition[];
  onConditionsChange: (next: ActiveFilterCondition[]) => void;
  trigger: ReactNode;
  isZh: boolean;
  labels: FilterBarLabels;
  privacyMask: boolean;
  maskOptionLabel: FilterBarMaskOptionLabelFn;
}) {
  const [draftCompOpByField, setDraftCompOpByField] = useState<
    Record<string, ComparisonFilterOperator>
  >({});
  const conditionByField = useMemo(
    () => new Map(conditions.map((c) => [c.field, c])),
    [conditions],
  );
  const conditionValuesByField = useMemo(
    () => new Map(conditions.map((c) => [c.field, new Set(c.values)])),
    [conditions],
  );

  return (
    <DropdownMenuPrimitive.Root modal={false}>
      <DropdownMenuPrimitive.Trigger asChild>
        {trigger}
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={10}
          className={styles.menuPopover}
        >
          <ScrollArea axis="vertical" overscroll="contain" className={styles.menuFieldScroll}>
            <div className={styles.menuList}>
              {fields.map((field) => {
                const existingCond = conditionByField.get(field.id);
                const selectedSet = conditionValuesByField.get(field.id);
                const selectedCount = selectedSet?.size ?? 0;
                const isOrgField = isOrgHierarchyField(field);
                const isCompField = isNumericField(field) || isDateField(field);
                const compKind: 'number' | 'date' = isDateField(field) ? 'date' : 'number';
                const activeCompOp: ComparisonFilterOperator =
                  existingCond && isComparisonFilterOperator(existingCond.operator)
                    ? existingCond.operator
                    : (draftCompOpByField[field.id] ?? 'gte');
                const hasActiveOrgCond = Boolean(
                  isOrgField &&
                    existingCond &&
                    (existingCond.values.length > 0 || isOrgFilterOperator(existingCond.operator)),
                );
                const hasActiveCompCond = Boolean(
                  isCompField && existingCond && existingCond.values.some((v) => v.trim().length > 0),
                );
                const orgTreeNodes = isOrgField
                  ? resolveOrgTreeNodesForField(field, isZh)
                  : [];
                const selectedOrgIds =
                  existingCond && existingCond.operator !== 'org_matches_user'
                    ? existingCond.values
                    : [];
                const isMatchesUserActive = existingCond?.operator === 'org_matches_user';
                return (
                  <DropdownMenuPrimitive.Sub key={field.id}>
                    <DropdownMenuPrimitive.SubTrigger
                      className={styles.menuItem}
                      data-active={
                        selectedCount > 0 || hasActiveOrgCond || hasActiveCompCond
                          ? 'true'
                          : undefined
                      }
                    >
                      <span className={styles.menuItemLeft}>
                        <span className={styles.menuItemLabel}>{field.label}</span>
                      </span>
                      <span className={styles.menuItemRight}>
                        {(selectedCount > 0 || hasActiveOrgCond || hasActiveCompCond) && (
                          <span className={styles.activeDot} aria-hidden="true" />
                        )}
                        <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
                      </span>
                    </DropdownMenuPrimitive.SubTrigger>
                    <DropdownMenuPrimitive.Portal>
                      <DropdownMenuPrimitive.SubContent
                        sideOffset={6}
                        alignOffset={-5}
                        collisionPadding={10}
                        className={
                          isOrgField ? styles.menuOrgSubPopover : styles.menuSubPopover
                        }
                      >
                        {isOrgField ? (
                          <div className={styles.orgMenuPanel} data-filter-org-menu={field.id}>
                            <DropdownMenuPrimitive.Item
                              className={styles.menuItem}
                              data-active={isMatchesUserActive ? 'true' : undefined}
                              data-filter-org-add-op="org_matches_user"
                              onSelect={() => {
                                const nextMode: OrgUserMatchMode =
                                  isMatchesUserActive && existingCond?.values[0] === 'exact'
                                    ? 'exact'
                                    : 'self_and_descendants';
                                onConditionsChange(
                                  upsertCondition(conditions, {
                                    field: field.id,
                                    operator: 'org_matches_user',
                                    values: [nextMode],
                                  }),
                                );
                              }}
                            >
                              <span className={styles.menuItemLabel}>
                                {getOrgOperatorLabel('org_matches_user', isZh)}
                              </span>
                              {isMatchesUserActive && (
                                <Check
                                  size={13}
                                  strokeWidth={2}
                                  className={styles.menuCheck}
                                  aria-hidden="true"
                                />
                              )}
                            </DropdownMenuPrimitive.Item>
                            <div className={styles.orgMenuDivider} role="separator" />
                            <OrgTreePicker
                              nodes={orgTreeNodes}
                              selectedIds={selectedOrgIds}
                              mode="multiple"
                              searchPlaceholder={labels.searchOptions}
                              emptyText={labels.noMatches}
                              ariaLabel={field.label}
                              testId={`filter-add-org-tree-${field.id}`}
                              optionTestIdPrefix={`filter-add-org-node-${field.id}`}
                              expandTestIdPrefix={`filter-add-org-expand-${field.id}`}
                              onSelectionChange={(nextIds) => {
                                if (nextIds.length === 0) {
                                  onConditionsChange(
                                    conditions.filter((c) => c.field !== field.id),
                                  );
                                  return;
                                }
                                const nextOp: FilterOperator =
                                  existingCond &&
                                  (existingCond.operator === 'org_exact' ||
                                    existingCond.operator === 'org_self_and_descendants')
                                    ? existingCond.operator
                                    : 'org_self_and_descendants';
                                onConditionsChange(
                                  upsertCondition(conditions, {
                                    field: field.id,
                                    operator: nextOp,
                                    values: nextIds,
                                  }),
                                );
                              }}
                            />
                          </div>
                        ) : isCompField ? (
                          <ComparisonValueEditor
                            field={field}
                            kind={compKind}
                            operator={activeCompOp}
                            values={
                              existingCond && isComparisonFilterOperator(existingCond.operator)
                                ? existingCond.values
                                : []
                            }
                            isZh={isZh}
                            showOperatorSelect
                            onOperatorChange={(nextOp) => {
                              setDraftCompOpByField((prev) => ({ ...prev, [field.id]: nextOp }));
                              const prevVals =
                                existingCond && isComparisonFilterOperator(existingCond.operator)
                                  ? existingCond.values
                                  : [];
                              const hasNonEmpty = prevVals.some((v) => v.trim().length > 0);
                              if (!hasNonEmpty) {
                                return;
                              }
                              const nextVals =
                                nextOp === 'between'
                                  ? [prevVals[0] ?? '', prevVals[1] ?? '']
                                  : prevVals[0]?.trim()
                                    ? [prevVals[0]]
                                    : [];
                              if (nextVals.length === 0) {
                                onConditionsChange(conditions.filter((c) => c.field !== field.id));
                                return;
                              }
                              onConditionsChange(
                                upsertCondition(conditions, {
                                  field: field.id,
                                  operator: nextOp,
                                  values: nextVals,
                                }),
                              );
                            }}
                            onValuesChange={(nextVals) => {
                              if (nextVals.every((v) => !v.trim())) {
                                onConditionsChange(
                                  conditions.filter((c) => c.field !== field.id),
                                );
                                return;
                              }
                              onConditionsChange(
                                upsertCondition(conditions, {
                                  field: field.id,
                                  operator: activeCompOp,
                                  values: nextVals,
                                }),
                              );
                            }}
                          />
                        ) : field.options.length === 0 ? (
                          <p className={styles.emptyText}>{labels.noMatches}</p>
                        ) : (
                          <ScrollArea axis="vertical" overscroll="contain" className={styles.menuScroll}>
                            <div className={styles.menuList}>
                              {field.options.map((opt) => {
                                const checked = Boolean(selectedSet?.has(opt.value));
                                const displayLabel = maskOptionLabel(field, opt, opt.label);
                                return (
                                  <DropdownMenuPrimitive.CheckboxItem
                                    key={opt.value}
                                    checked={checked}
                                    className={styles.menuItem}
                                    data-active={checked ? 'true' : undefined}
                                    onSelect={(event) => {
                                      event.preventDefault();
                                      onConditionsChange(
                                        toggleConditionValue(conditions, field.id, opt.value),
                                      );
                                    }}
                                  >
                                    <span className={styles.menuItemLeft}>
                                      <CheckboxIndicator checked={checked} />
                                      {opt.avatar && (
                                        <MiniAvatar
                                          name={opt.avatar.name}
                                          src={opt.avatar.src}
                                          masked={privacyMask}
                                        />
                                      )}
                                      {opt.icon}
                                      <span className={styles.menuItemLabel}>
                                        {displayLabel}
                                      </span>
                                    </span>
                                    {opt.count !== undefined && (
                                      <span className={styles.menuItemRight}>
                                        <span>{opt.count}</span>
                                      </span>
                                    )}
                                  </DropdownMenuPrimitive.CheckboxItem>
                                );
                              })}
                            </div>
                          </ScrollArea>
                        )}
                      </DropdownMenuPrimitive.SubContent>
                    </DropdownMenuPrimitive.Portal>
                  </DropdownMenuPrimitive.Sub>
                );
              })}
            </div>
          </ScrollArea>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

function ConditionChip({
  condition,
  fields,
  fieldMap,
  conditions,
  onConditionsChange,
  isZh,
  labels,
  privacyMask,
  maskOptionLabel,
  formatMaskedNumber,
  autoOpen = false,
  onAutoOpenConsumed,
}: {
  condition: ActiveFilterCondition;
  fields: FilterFieldDef[];
  fieldMap: Map<string, FilterFieldDef>;
  conditions: ActiveFilterCondition[];
  onConditionsChange: (next: ActiveFilterCondition[]) => void;
  isZh: boolean;
  labels: FilterBarLabels;
  privacyMask: boolean;
  maskOptionLabel: FilterBarMaskOptionLabelFn;
  formatMaskedNumber: (value: number) => string;
  autoOpen?: boolean;
  onAutoOpenConsumed?: () => void;
}) {
  const [operatorOpen, setOperatorOpen] = useState(false);
  const [valueOpen, setValueOpen] = useState(autoOpen);

  useEffect(() => {
    if (!autoOpen) return;
    setValueOpen(true);
    onAutoOpenConsumed?.();
  }, [autoOpen, onAutoOpenConsumed]);

  const fieldDef = fieldMap.get(condition.field);
  const fieldLabel = fieldDef?.label ?? condition.field;
  const isOrgField =
    isOrgHierarchyField(fieldDef) || isOrgFilterOperator(condition.operator);
  const isCompCapableField =
    !isOrgField && (isNumericField(fieldDef) || isDateField(fieldDef));
  const isLegacyEnumOnCompField =
    isCompCapableField &&
    (condition.operator === 'in' ||
      condition.operator === 'not' ||
      condition.operator === 'not_in');
  const isCompField =
    !isOrgField && isComparisonFilterOperator(condition.operator);
  const compKind: 'number' | 'date' = isDateField(fieldDef) ? 'date' : 'number';
  const compOperators = compKind === 'date' ? DATE_FILTER_OPERATORS : NUMERIC_FILTER_OPERATORS;
  const activeCompOp: ComparisonFilterOperator = isComparisonFilterOperator(condition.operator)
    ? condition.operator
    : 'gte';

  const orgTreeNodes = useMemo(
    () => (fieldDef && isOrgField ? resolveOrgTreeNodesForField(fieldDef, isZh) : []),
    [fieldDef, isOrgField, isZh],
  );

  const orgNodeLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of orgTreeNodes) {
      map.set(node.id, node.label);
      map.set(node.id.toLowerCase(), node.label);
    }
    const rawNodes = fieldDef?.orgNodes ?? fieldDef?.orgFieldGroup?.nodes ?? [];
    for (const raw of rawNodes) {
      const displayLabel = map.get(raw.id) ?? raw.label;
      for (const alias of raw.aliases ?? []) {
        const key = alias.trim().toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, displayLabel);
        }
      }
    }
    return map;
  }, [fieldDef?.orgFieldGroup?.nodes, fieldDef?.orgNodes, orgTreeNodes]);

  const operatorLabel = isOrgFilterOperator(condition.operator)
    ? getOrgOperatorLabel(condition.operator, isZh)
    : isComparisonFilterOperator(condition.operator)
      ? getComparisonOperatorLabel(condition.operator, compKind, isZh)
      : condition.operator === 'not' || condition.operator === 'not_in'
        ? labels.exclude
        : labels.include;

  const optionMap = useMemo(
    () => new Map((fieldDef?.options ?? []).map((o) => [o.value, o])),
    [fieldDef],
  );
  const selectedOptions = useMemo(() => {
    const out: FilterOption[] = [];
    for (const val of condition.values) {
      const opt = optionMap.get(val);
      if (opt) out.push(opt);
    }
    return out;
  }, [condition.values, optionMap]);
  const avatarOptions = useMemo(
    () => selectedOptions.filter((o) => Boolean(o.avatar)),
    [selectedOptions],
  );

  const summaryText = useMemo(() => {
    if (condition.operator === 'org_matches_user') {
      const mode: OrgUserMatchMode =
        condition.values[0] === 'exact' ? 'exact' : 'self_and_descendants';
      return getOrgUserMatchModeLabel(mode, isZh);
    }
    if (isOrgField) {
      if (condition.values.length === 0) {
        return isZh ? '选择组织' : 'Select org';
      }
      if (condition.values.length === 1) {
        const [first] = condition.values;
        return (
          orgNodeLabelById.get(first!) ??
          orgNodeLabelById.get(first!.trim().toLowerCase()) ??
          optionMap.get(first!)?.label ??
          first!
        );
      }
      return `${condition.values.length} ${labels.selectedCount}`;
    }
    if (isCompField) {
      const formatBound = (raw: string) => {
        if (privacyMask && fieldDef?.mask === 'money') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            return formatMaskedNumber(parsed);
          }
        }
        return raw;
      };
      if (condition.operator === 'between') {
        const minVal = condition.values[0]?.trim() ?? '';
        const maxVal = condition.values[1]?.trim() ?? '';
        if (minVal && maxVal) return `${formatBound(minVal)} ~ ${formatBound(maxVal)}`;
        if (minVal) return `≥ ${formatBound(minVal)}`;
        if (maxVal) return `≤ ${formatBound(maxVal)}`;
        return compKind === 'date'
          ? (isZh ? '选择日期范围' : 'Select dates')
          : (isZh ? '输入范围' : 'Enter range');
      }
      const single = condition.values[0]?.trim() ?? '';
      if (single) return formatBound(single);
      return compKind === 'date'
        ? (isZh ? '选择日期' : 'Select date')
        : (isZh ? '输入数值' : 'Enter value');
    }
    if (condition.values.length === 0) {
      return isZh ? '选择值' : 'Select values';
    }
    if (condition.values.length === 1) {
      const [first] = condition.values;
      const opt = optionMap.get(first!);
      return maskOptionLabel(
        fieldDef ?? { id: condition.field },
        opt,
        first!,
      );
    }
    return `${condition.values.length} ${labels.selectedCount}`;
  }, [
    compKind,
    condition.field,
    condition.operator,
    condition.values,
    fieldDef,
    formatMaskedNumber,
    isCompField,
    isOrgField,
    isZh,
    labels.selectedCount,
    maskOptionLabel,
    optionMap,
    orgNodeLabelById,
    privacyMask,
  ]);

  const pillSummary = `${fieldLabel} · ${operatorLabel} · ${summaryText}`;

  const handleOrgOperatorSelect = (nextOp: OrgFilterOperator) => {
    const nextConditions = conditions.map((c) => {
      if (c.field !== condition.field) return c;
      if (nextOp === 'org_matches_user') {
        const nextMode: OrgUserMatchMode =
          c.operator === 'org_matches_user' && c.values[0] === 'exact'
            ? 'exact'
            : 'self_and_descendants';
        return { ...c, operator: nextOp, values: [nextMode] };
      }
      const nextValues =
        c.operator === 'org_matches_user'
          ? c.values.filter((v) => orgNodeLabelById.has(v))
          : c.values;
      return { ...c, operator: nextOp, values: nextValues };
    });
    onConditionsChange(nextConditions);
    setOperatorOpen(false);
    if (nextOp !== 'org_matches_user' && condition.operator === 'org_matches_user') {
      setValueOpen(true);
    }
  };

  return (
    <div
      className={styles.chip}
      data-filter-condition={condition.field}
      data-filter-pill-summary={pillSummary}
      aria-label={pillSummary}
    >
      <AddFilterMenu
        fields={fields}
        conditions={conditions}
        onConditionsChange={onConditionsChange}
        isZh={isZh}
        labels={labels}
        privacyMask={privacyMask}
        maskOptionLabel={maskOptionLabel}
        trigger={
          <button
            type="button"
            className={styles.chipPart}
            data-filter-field={condition.field}
          >
            {fieldLabel}
          </button>
        }
      />

      <Popover
        open={operatorOpen}
        onOpenChange={(next) => {
          setOperatorOpen(next);
          if (next) setValueOpen(false);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`${styles.chipPart} ${styles.chipOperator}`}
            data-filter-operator={condition.operator}
          >
            {operatorLabel}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className={isOrgField ? styles.orgOperatorPopover : styles.menuPopover}
        >
          <div className={styles.menuList} role="menu">
            {isOrgField
              ? ORG_FILTER_OPERATORS.map((op) => {
                  const active = condition.operator === op;
                  return (
                    <button
                      key={op}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      className={styles.menuItem}
                      data-active={active ? 'true' : undefined}
                      data-filter-operator-option={op}
                      onClick={() => handleOrgOperatorSelect(op)}
                    >
                      <span className={styles.menuItemLabel}>
                        {getOrgOperatorLabel(op, isZh)}
                      </span>
                      {active && (
                        <Check
                          size={13}
                          strokeWidth={2}
                          className={styles.menuCheck}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })
              : isCompField || isLegacyEnumOnCompField
                ? [
                    ...(isLegacyEnumOnCompField
                      ? (['in', 'not'] as const).map((op) => {
                          const active =
                            op === 'not'
                              ? condition.operator === 'not' || condition.operator === 'not_in'
                              : condition.operator === 'in';
                          return (
                            <button
                              key={op}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              className={styles.menuItem}
                              data-active={active ? 'true' : undefined}
                              data-filter-operator-option={op}
                              onClick={() => {
                                onConditionsChange(
                                  conditions.map((c) =>
                                    c.field === condition.field ? { ...c, operator: op } : c,
                                  ),
                                );
                                setOperatorOpen(false);
                              }}
                            >
                              <span className={styles.menuItemLabel}>
                                {op === 'in' ? labels.include : labels.exclude}
                              </span>
                              {active && (
                                <Check
                                  size={13}
                                  strokeWidth={2}
                                  className={styles.menuCheck}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })
                      : []),
                    ...compOperators.map((op) => {
                      const active = isCompField && activeCompOp === op;
                      return (
                        <button
                          key={op}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className={styles.menuItem}
                          data-active={active ? 'true' : undefined}
                          data-filter-operator-option={op}
                          onClick={() => {
                            onConditionsChange(
                              conditions.map((c) => {
                                if (c.field !== condition.field) return c;
                                const nextVals =
                                  op === 'between'
                                    ? c.values[0]?.trim() || c.values[1]?.trim()
                                      ? [c.values[0] ?? '', c.values[1] ?? '']
                                      : []
                                    : c.values[0]?.trim()
                                      ? [c.values[0]]
                                      : [];
                                return { ...c, operator: op, values: nextVals };
                              }),
                            );
                            setOperatorOpen(false);
                          }}
                        >
                          <span className={styles.menuItemLabel}>
                            {getComparisonOperatorLabel(op, compKind, isZh)}
                          </span>
                          {active && (
                            <Check
                              size={13}
                              strokeWidth={2}
                              className={styles.menuCheck}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    }),
                  ]
                : (['in', 'not'] as const).map((op) => {
                    const active =
                      op === 'not'
                        ? condition.operator === 'not' || condition.operator === 'not_in'
                        : condition.operator === 'in';
                    return (
                      <button
                        key={op}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={styles.menuItem}
                        data-active={active ? 'true' : undefined}
                        data-filter-operator-option={op}
                        onClick={() => {
                          onConditionsChange(
                            conditions.map((c) =>
                              c.field === condition.field ? { ...c, operator: op } : c,
                            ),
                          );
                          setOperatorOpen(false);
                        }}
                      >
                        <span className={styles.menuItemLabel}>
                          {op === 'in' ? labels.include : labels.exclude}
                        </span>
                        {active && (
                          <Check
                            size={13}
                            strokeWidth={2}
                            className={styles.menuCheck}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
          </div>
        </PopoverContent>
      </Popover>

      <Popover
        open={valueOpen}
        onOpenChange={(next) => {
          setValueOpen(next);
          if (next) setOperatorOpen(false);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={styles.chipPart}
            data-filter-values=""
          >
            {!isOrgField && avatarOptions.length > 0 && (
              <span className={styles.chipAvatarStack} aria-hidden="true">
                {avatarOptions.slice(0, 3).map((opt) => (
                  <MiniAvatar
                    key={opt.value}
                    name={opt.avatar!.name}
                    src={opt.avatar!.src}
                    masked={privacyMask}
                    className={styles.chipAvatar}
                  />
                ))}
                {avatarOptions.length > 3 && (
                  <span
                    className={`${styles.miniAvatar} ${styles.chipAvatar} ${styles.chipAvatarMore}`}
                  >
                    <span className={styles.miniAvatarInitials}>
                      +{avatarOptions.length - 3}
                    </span>
                  </span>
                )}
              </span>
            )}
            <span className={styles.chipSummary}>{summaryText}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className={
            condition.operator === 'org_matches_user'
              ? styles.menuPopover
              : isOrgField
                ? styles.menuOrgSubPopover
                : styles.menuSubPopover
          }
        >
          {condition.operator === 'org_matches_user' ? (
            <div
              className={styles.menuList}
              role="menu"
              data-testid={`filter-org-user-mode-menu-${condition.field}`}
            >
              {ORG_USER_MATCH_MODES.map((mode) => {
                const active =
                  (condition.values[0] === 'exact' ? 'exact' : 'self_and_descendants') === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={styles.menuItem}
                    data-active={active ? 'true' : undefined}
                    data-filter-org-mode={mode}
                    onClick={() => {
                      onConditionsChange(
                        conditions.map((c) =>
                          c.field === condition.field
                            ? { ...c, operator: 'org_matches_user', values: [mode] }
                            : c,
                        ),
                      );
                      setValueOpen(false);
                    }}
                  >
                    <span className={styles.menuItemLabel}>
                      {getOrgUserMatchModeLabel(mode, isZh)}
                    </span>
                    {active && (
                      <Check
                        size={13}
                        strokeWidth={2}
                        className={styles.menuCheck}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ) : isOrgField ? (
            <OrgTreePicker
              nodes={orgTreeNodes}
              selectedIds={condition.values}
              mode="multiple"
              searchPlaceholder={labels.searchOptions}
              emptyText={labels.noMatches}
              ariaLabel={fieldLabel}
              testId={`filter-org-tree-picker-${condition.field}`}
              optionTestIdPrefix={`filter-org-node-${condition.field}`}
              expandTestIdPrefix={`filter-org-expand-${condition.field}`}
              onSelectionChange={(nextIds) =>
                onConditionsChange(
                  conditions.map((c) =>
                    c.field === condition.field ? { ...c, values: nextIds } : c,
                  ),
                )
              }
            />
          ) : isCompField && fieldDef ? (
            <ComparisonValueEditor
              field={fieldDef}
              kind={compKind}
              operator={activeCompOp}
              values={condition.values}
              isZh={isZh}
              onValuesChange={(nextValues) =>
                onConditionsChange(
                  conditions.map((c) =>
                    c.field === condition.field
                      ? { ...c, operator: activeCompOp, values: nextValues }
                      : c,
                  ),
                )
              }
            />
          ) : fieldDef ? (
            <ValueChecklist
              field={fieldDef}
              selectedValues={condition.values}
              labels={labels}
              privacyMask={privacyMask}
              maskOptionLabel={maskOptionLabel}
              onToggle={(val) =>
                onConditionsChange(
                  toggleConditionValue(conditions, condition.field, val),
                )
              }
            />
          ) : (
            <p className={styles.emptyText}>{labels.noMatches}</p>
          )}
        </PopoverContent>
      </Popover>

      <button
        type="button"
        className={`${styles.chipPart} ${styles.chipClear}`}
        aria-label={`${labels.filter} · ${fieldLabel}`}
        data-filter-clear=""
        onClick={() =>
          onConditionsChange(
            conditions.filter((c) => c.field !== condition.field),
          )
        }
      >
        <X size={12} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

export interface SaveViewControlsProps {
  saveView: FilterBarSaveViewConfig;
  locale?: Locale;
  labels?: Partial<FilterBarLabels>;
}

export function SaveViewControls({
  saveView,
  locale,
  labels: labelOverrides,
}: SaveViewControlsProps) {
  const { labels } = useFilterBarRuntime({ locale, labels: labelOverrides });
  const [open, setOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');

  const isDirty = saveView.isDirty ?? !saveView.onReset;
  const allowSave = saveView.canSave !== false && Boolean(saveView.onSave);
  const showReset = isDirty && Boolean(saveView.onReset);
  const showSave = allowSave && (isDirty || Boolean(saveView.showSaveWhenClean));
  if (!showReset && !showSave) return null;

  const trimmedRaw = nameInput.trim();
  const trimmed = trimmedRaw.toLowerCase();
  const isEmpty = !trimmed;
  const isBuiltInName =
    trimmed === '默认视图' ||
    trimmed === 'default' ||
    Boolean(
      saveView.builtInNames?.some((n) => n.trim().toLowerCase() === trimmed),
    );
  const isOverwriteCustom =
    !isBuiltInName &&
    Boolean(
      saveView.existingCustomNames?.some(
        (n) => n.trim().toLowerCase() === trimmed,
      ),
    );

  const confirmLabel =
    isBuiltInName || isOverwriteCustom
      ? labels.overwriteViewConfirm
      : labels.createViewConfirm;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isEmpty || isBuiltInName || !saveView.onSave) return;
    saveView.onSave(trimmedRaw);
    setNameInput('');
    setOpen(false);
  };

  return (
    <div className={styles.saveViewGroup}>
      {showReset && (
        <button
          type="button"
          className={styles.filterTrigger}
          data-testid="filterbar-reset-view-btn"
          onClick={saveView.onReset}
        >
          <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>{labels.resetView}</span>
        </button>
      )}
      {showSave && (
        <Popover
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next) {
              setNameInput(saveView.activeCustomViewName ?? '');
            } else {
              setNameInput('');
            }
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              className={`${styles.filterTrigger} ${styles.saveViewBtn}`}
              data-testid="filterbar-save-view-btn"
            >
              <BookmarkPlus size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{labels.save}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={6}
            className={styles.saveViewPopover}
          >
            <form className={styles.saveViewForm} onSubmit={handleSubmit}>
              <div className={styles.saveViewField}>
                <Input
                  label={labels.viewNamePlaceholder}
                  name="custom-view-title"
                  autoFocus
                  spellCheck={false}
                  className={styles.saveViewInput}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder={labels.viewNamePlaceholder}
                  error={isBuiltInName ? labels.builtInNameLocked : undefined}
                  description={isOverwriteCustom ? labels.overwriteHint : undefined}
                />
              </div>
              <div className={styles.saveViewActions}>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className={styles.saveViewSubmitBtn}
                  disabled={isEmpty || isBuiltInName}
                >
                  {confirmLabel}
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

export interface FilterConditionsBarProps {
  fields: FilterFieldDef[];
  conditions: ActiveFilterCondition[];
  onConditionsChange: (next: ActiveFilterCondition[]) => void;
  includeDraftConditions?: boolean;
  autoOpenField?: string | null;
  onAutoOpenConsumed?: () => void;
  emptyHint?: string;
  className?: string;
  locale?: Locale;
  labels?: Partial<FilterBarLabels>;
  privacyMask?: boolean;
  maskOptionLabel?: FilterBarMaskOptionLabelFn;
  formatMaskedNumber?: (value: number) => string;
}

export function FilterConditionsBar({
  fields,
  conditions,
  onConditionsChange,
  includeDraftConditions = false,
  autoOpenField = null,
  onAutoOpenConsumed,
  emptyHint,
  className,
  locale,
  labels: labelOverrides,
  privacyMask,
  maskOptionLabel,
  formatMaskedNumber,
}: FilterConditionsBarProps) {
  const rt = useFilterBarRuntime({
    locale,
    labels: labelOverrides,
    privacyMask,
    maskOptionLabel,
    formatMaskedNumber,
  });
  const fieldMap = useMemo(
    () => new Map(fields.map((f) => [f.id, f])),
    [fields],
  );
  const visibleConditions = includeDraftConditions
    ? conditions
    : conditions.filter(
        (c) =>
          c.values.some((v) => v.trim().length > 0) ||
          isOrgFilterOperator(c.operator),
      );

  return (
    <div
      className={[styles.inlineStrip, className].filter(Boolean).join(' ')}
      data-testid="pivot-filter-bar"
    >
      {fields.length > 0 && (
        <AddFilterMenu
          fields={fields}
          conditions={conditions}
          onConditionsChange={onConditionsChange}
          isZh={rt.isZh}
          labels={rt.labels}
          privacyMask={rt.privacyMask}
          maskOptionLabel={rt.maskOptionLabel}
          trigger={
            <button
              type="button"
              className={styles.filterTrigger}
              data-testid="pivot-add-filter-btn"
            >
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{rt.labels.filter}</span>
            </button>
          }
        />
      )}

      {visibleConditions.map((cond) => (
        <ConditionChip
          key={cond.field}
          condition={cond}
          fields={fields}
          fieldMap={fieldMap}
          conditions={conditions}
          onConditionsChange={onConditionsChange}
          isZh={rt.isZh}
          labels={rt.labels}
          privacyMask={rt.privacyMask}
          maskOptionLabel={rt.maskOptionLabel}
          formatMaskedNumber={rt.formatMaskedNumber}
          autoOpen={autoOpenField === cond.field}
          onAutoOpenConsumed={onAutoOpenConsumed}
        />
      ))}

      {visibleConditions.length > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={styles.clearAllBtn}
          data-testid="pivot-filter-clear-all"
          onClick={() => onConditionsChange([])}
        >
          {rt.labels.clearAll}
        </Button>
      ) : emptyHint ? (
        <span className={styles.inlineEmptyHint}>{emptyHint}</span>
      ) : null}
    </div>
  );
}

export function FilterBar({
  primary,
  custom,
  search,
  fields = [],
  conditions = [],
  onConditionsChange,
  saveView,
  right,
  className,
  flush = false,
  sticky = true,
  locale,
  labels: labelOverrides,
  privacyMask,
  maskOptionLabel,
  formatMaskedNumber,
}: FilterBarProps) {
  const rt = useFilterBarRuntime({
    locale,
    labels: labelOverrides,
    privacyMask,
    maskOptionLabel,
    formatMaskedNumber,
  });
  const fieldMap = useMemo(
    () => new Map(fields.map((f) => [f.id, f])),
    [fields],
  );
  const activeConditions = conditions.filter(
    (c) =>
      c.values.some((v) => v.trim().length > 0) ||
      isOrgFilterOperator(c.operator),
  );
  const showFilterMenu = fields.length > 0 && Boolean(onConditionsChange);
  const hasSaveControls = Boolean(
    saveView &&
      (saveView.isDirty ?? !saveView.onReset) &&
      (Boolean(saveView.onReset) ||
        (saveView.canSave !== false && Boolean(saveView.onSave))),
  );
  const hasRightContent =
    right !== undefined && right !== null && right !== false;
  const hasLeftBar = Boolean(showFilterMenu || search);
  const hasRightBar = Boolean(hasSaveControls || hasRightContent);
  const hasUniversalBar = hasLeftBar || hasRightBar;

  const hasPrimary =
    primary !== undefined && primary !== null && primary !== false;
  const hasCustom = custom !== undefined && custom !== null && custom !== false;
  const hasCustomRow = hasPrimary || hasCustom;

  return (
    <div
      className={[styles.root, !sticky && styles.nonSticky, className]
        .filter(Boolean)
        .join(' ')}
      data-flush={flush ? 'true' : undefined}
    >
      {hasUniversalBar && (
        <div className={styles.bar}>
          {hasLeftBar && (
            <div className={styles.left}>
              {showFilterMenu && onConditionsChange && (
                <AddFilterMenu
                  fields={fields}
                  conditions={conditions}
                  onConditionsChange={onConditionsChange}
                  isZh={rt.isZh}
                  labels={rt.labels}
                  privacyMask={rt.privacyMask}
                  maskOptionLabel={rt.maskOptionLabel}
                  trigger={
                    <button type="button" className={styles.filterTrigger}>
                      <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                      <span>{rt.labels.filter}</span>
                    </button>
                  }
                />
              )}

              {search && (
                <div className={styles.searchFieldWrap}>
                  <SearchField
                    label={
                      search.ariaLabel ??
                      search.placeholder ??
                      rt.labels.searchPlaceholder
                    }
                    name="filter-search"
                    spellCheck={false}
                    value={search.value}
                    onValueChange={search.onChange}
                    placeholder={search.placeholder ?? rt.labels.searchPlaceholder}
                    aria-label={
                      search.ariaLabel ??
                      search.placeholder ??
                      rt.labels.searchPlaceholder
                    }
                  />
                </div>
              )}
            </div>
          )}

          {hasRightBar && (
            <div className={styles.right}>
              {saveView && (
                <SaveViewControls
                  saveView={saveView}
                  locale={rt.locale}
                  labels={rt.labels}
                />
              )}
              {right}
            </div>
          )}
        </div>
      )}

      {hasCustomRow && (
        <div
          className={styles.customRow}
          data-filter-custom=""
          data-has-bar={hasUniversalBar ? 'true' : undefined}
        >
          {primary}
          {custom}
        </div>
      )}

      {activeConditions.length > 0 && onConditionsChange && (
        <div className={styles.chipsRow}>
          {activeConditions.map((cond) => (
            <ConditionChip
              key={cond.field}
              condition={cond}
              fields={fields}
              fieldMap={fieldMap}
              conditions={conditions}
              onConditionsChange={onConditionsChange}
              isZh={rt.isZh}
              labels={rt.labels}
              privacyMask={rt.privacyMask}
              maskOptionLabel={rt.maskOptionLabel}
              formatMaskedNumber={rt.formatMaskedNumber}
            />
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={styles.clearAllBtn}
            onClick={() => onConditionsChange([])}
          >
            {rt.labels.clearAll}
          </Button>
        </div>
      )}
    </div>
  );
}
