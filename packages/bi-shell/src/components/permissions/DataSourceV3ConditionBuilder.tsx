import { useMemo, useState } from 'react';
import { ChevronDown, Plus, Trash2, User, X } from 'lucide-react';
import {
  MAX_DATA_SOURCE_CONDITION_DEPTH,
  type DataSourceConditionGroupV3,
  type DataSourceConditionOperatorV3,
  type DataSourceConditionV3,
  type DomainPermissionDataSourceFieldMeta,
  type DomainPermissionDataSourceMeta,
  type DomainPermissionsCatalog,
  type OrgDirectorySnapshot,
  type OrgTreeMatchMode,
} from '@local-bi/contracts';
import { IconButton } from '@local-bi/ui-kit/arc/icon-button';
import { Input } from '@local-bi/ui-kit/arc/input/input.tsx';
import { OrgTreePicker, type OrgTreeNode } from '@local-bi/ui-kit/arc/org-tree-picker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { Select } from '@local-bi/ui-kit/arc/select/select.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import {
  EnumMultiSelectMenu,
  type EnumMultiSelectOption,
} from '../workbench/EnumMultiSelectMenu.tsx';
import {
  FALLBACK_DS_EXPRESSION_FIELDS,
  buildMemberLookup,
  expandLookupKeys,
  resolveOrgNodeDisplayLabel,
  type UnifiedPermissionMember,
} from './policy-rules-utils.ts';
import {
  buildScopeOrgTreeNodes,
  createDefaultV3Condition,
  createDefaultV3ConditionGroup,
  resolveAllowedV3OperatorsForField,
} from './rule-studio-utils.ts';
import styles from './DataSourceV3ConditionBuilder.module.css';

export interface DataSourceV3ConditionBuilderProps {
  readonly dsMeta: DomainPermissionDataSourceMeta;
  readonly catalog: DomainPermissionsCatalog;
  readonly value: DataSourceConditionGroupV3;
  readonly members?: readonly UnifiedPermissionMember[];
  readonly orgSnapshot?: OrgDirectorySnapshot | null;
  readonly foldSameLabelParentChild?: boolean;
  readonly onChange: (next: DataSourceConditionGroupV3) => void;
}

type ConditionOrgMatchMode = 'exact' | 'self_and_descendants';

const V3_CONDITION_ORG_MODES: readonly ConditionOrgMatchMode[] = [
  'exact',
  'self_and_descendants',
];

function getExplicitOrgTreeModeForOperator(
  operator: DataSourceConditionOperatorV3,
): OrgTreeMatchMode | undefined {
  switch (operator) {
    case 'org_exact':
      return 'exact';
    case 'org_self_and_descendants':
      return 'self_and_descendants';
    case 'org_self_and_ancestors':
      return 'self_and_ancestors';
    case 'org_ancestors_self_and_descendants':
      return 'ancestors_self_and_descendants';
    default:
      return undefined;
  }
}

function resolveAllowedOrgTreeModes(
  fieldMeta: DomainPermissionDataSourceFieldMeta | undefined,
): readonly ConditionOrgMatchMode[] {
  if (fieldMeta?.supportedOrgTreeModes && fieldMeta.supportedOrgTreeModes.length > 0) {
    const filtered = fieldMeta.supportedOrgTreeModes.filter(
      (m): m is ConditionOrgMatchMode => m === 'exact' || m === 'self_and_descendants',
    );
    if (filtered.length > 0) {
      return filtered;
    }
  }
  return V3_CONDITION_ORG_MODES;
}

function getLiteralValues(cond: DataSourceConditionV3): readonly string[] {
  return cond.valueSource?.kind === 'literal' ? cond.valueSource.values : [];
}

interface OrgConditionPickerProps {
  readonly dsKey: string;
  readonly condPath: string;
  readonly mode: 'single' | 'multiple';
  readonly values: readonly string[];
  readonly nodes: readonly OrgTreeNode[];
  readonly catalog: DomainPermissionsCatalog;
  readonly orgSnapshot: OrgDirectorySnapshot | null;
  readonly onChange: (nextIds: string[]) => void;
}

function OrgConditionPicker({
  dsKey,
  condPath,
  mode,
  values,
  nodes,
  catalog,
  orgSnapshot,
  onChange,
}: OrgConditionPickerProps) {
  const { locale, copy } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const eb = copy.dataSources.expressionBuilder;
  const ts = copy.ruleStudio.scope;
  const [open, setOpen] = useState(false);

  const labelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of nodes) {
      map.set(n.id, n.label);
    }
    return map;
  }, [nodes]);

  const resolveLabel = (id: string) =>
    labelById.get(id) ?? resolveOrgNodeDisplayLabel(id, catalog, orgSnapshot, isZh, false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.pickerTrigger}
          data-testid={`ds-cond-org-trigger-${dsKey}-${condPath}`}
          aria-expanded={open}
        >
          {values.length === 0 ? (
            <span className={styles.pickerPlaceholder}>{eb.selectNodePlaceholder}</span>
          ) : (
            <span className={styles.chipsWrap}>
              {values.slice(0, 2).map((id) => (
                <span key={id} className={styles.chip}>
                  <span className={styles.chipText}>{resolveLabel(id)}</span>
                  <span
                    role="button"
                    tabIndex={0}
                    className={styles.chipRemove}
                    aria-label={eb.removeConditionBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(values.filter((v) => v !== id));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange(values.filter((v) => v !== id));
                      }
                    }}
                  >
                    <X size={11} strokeWidth={2} aria-hidden="true" />
                  </span>
                </span>
              ))}
              {values.length > 2 && (
                <span className={styles.extraChip}>{`+${values.length - 2}`}</span>
              )}
            </span>
          )}
          <ChevronDown
            size={14}
            strokeWidth={1.75}
            className={styles.triggerChevron}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className={styles.popoverContent}>
        <OrgTreePicker
          nodes={nodes}
          selectedIds={values}
          mode={mode}
          searchable={true}
          searchThreshold={0}
          searchPlaceholder={ts.searchOrgsPlaceholder}
          emptyText={ts.noOrgsMatch}
          ariaLabel={eb.selectNodePlaceholder}
          optionTestIdPrefix={`ds-cond-org-opt-${dsKey}-${condPath}`}
          expandTestIdPrefix={`ds-cond-org-expand-${dsKey}-${condPath}`}
          onSelectionChange={(nextIds) => {
            onChange(nextIds);
            if (mode === 'single' && nextIds.length > 0) {
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

interface EnumConditionPickerProps {
  readonly dsKey: string;
  readonly condPath: string;
  readonly mode: 'single' | 'multiple';
  readonly values: readonly string[];
  readonly options: readonly EnumMultiSelectOption[];
  readonly placeholder: string;
  readonly searchPlaceholder: string;
  readonly emptyText: string;
  readonly masked?: boolean;
  readonly searchThreshold?: number;
  readonly resolveValueLabel?: (val: string) => string;
  readonly triggerTestId: string;
  readonly optionTestIdPrefix: string;
  readonly onChange: (nextValues: string[]) => void;
}

function EnumConditionPicker({
  mode,
  values,
  options,
  placeholder,
  searchPlaceholder,
  emptyText,
  masked = false,
  searchThreshold = 6,
  resolveValueLabel,
  triggerTestId,
  optionTestIdPrefix,
  onChange,
}: EnumConditionPickerProps) {
  const { copy } = usePermissionsI18n();
  const eb = copy.dataSources.expressionBuilder;
  const [open, setOpen] = useState(false);

  const labelByValue = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of options) {
      map.set(opt.value, opt.label);
    }
    return map;
  }, [options]);

  const handleToggle = (val: string, nextChecked: boolean) => {
    if (mode === 'single') {
      const nextValues = nextChecked ? [val] : [];
      onChange(nextValues);
      if (nextChecked) {
        setOpen(false);
      }
      return;
    }
    if (nextChecked) {
      onChange(values.includes(val) ? [...values] : [...values, val]);
    } else {
      onChange(values.filter((v) => v !== val));
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.pickerTrigger}
          data-testid={triggerTestId}
          aria-expanded={open}
        >
          {values.length === 0 ? (
            <span className={styles.pickerPlaceholder}>{placeholder}</span>
          ) : (
            <span className={styles.chipsWrap}>
              {values.slice(0, 2).map((val) => (
                <span key={val} className={styles.chip}>
                  <span className={styles.chipText}>
                    {resolveValueLabel ? resolveValueLabel(val) : (labelByValue.get(val) ?? val)}
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    className={styles.chipRemove}
                    aria-label={eb.removeConditionBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(values.filter((v) => v !== val));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange(values.filter((v) => v !== val));
                      }
                    }}
                  >
                    <X size={11} strokeWidth={2} aria-hidden="true" />
                  </span>
                </span>
              ))}
              {values.length > 2 && (
                <span className={styles.extraChip}>{`+${values.length - 2}`}</span>
              )}
            </span>
          )}
          <ChevronDown
            size={14}
            strokeWidth={1.75}
            className={styles.triggerChevron}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className={styles.popoverContent}>
        <EnumMultiSelectMenu
          options={options}
          selectedValues={values}
          masked={masked}
          searchThreshold={searchThreshold}
          searchPlaceholder={searchPlaceholder}
          emptyText={emptyText}
          ariaLabel={placeholder}
          optionTestIdPrefix={optionTestIdPrefix}
          onToggle={handleToggle}
        />
      </PopoverContent>
    </Popover>
  );
}

interface ConditionGroupNodeProps {
  readonly dsMeta: DomainPermissionDataSourceMeta;
  readonly catalog: DomainPermissionsCatalog;
  readonly fields: readonly DomainPermissionDataSourceFieldMeta[];
  readonly group: DataSourceConditionGroupV3;
  readonly groupPath: string;
  readonly depth: number;
  readonly orgTreeNodes: readonly OrgTreeNode[];
  readonly memberOptions: readonly EnumMultiSelectOption[];
  readonly memberLookup: ReadonlyMap<string, UnifiedPermissionMember>;
  readonly orgSnapshot: OrgDirectorySnapshot | null;
  readonly onChange: (next: DataSourceConditionGroupV3) => void;
  readonly onRemoveGroup?: () => void;
}

function ConditionGroupNode({
  dsMeta,
  catalog,
  fields,
  group,
  groupPath,
  depth,
  orgTreeNodes,
  memberOptions,
  memberLookup,
  orgSnapshot,
  onChange,
  onRemoveGroup,
}: ConditionGroupNodeProps) {
  const { locale, copy, privacyMask, maskName } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const td = copy.ruleStudio.dataSources;
  const ts = copy.ruleStudio.scope;
  const eb = copy.dataSources.expressionBuilder;

  const [rawListInputs, setRawListInputs] = useState<Record<number, string>>({});

  const dsKey = dsMeta.key;
  const isRoot = depth === 1;
  const canNestMore = depth < MAX_DATA_SOURCE_CONDITION_DEPTH;
  const conditions = group.conditions ?? [];
  const subGroups = group.groups ?? [];

  const updateCondition = (
    idx: number,
    updater: (prev: DataSourceConditionV3) => DataSourceConditionV3,
  ) => {
    onChange({
      ...group,
      conditions: conditions.map((c, i) => (i === idx ? updater(c) : c)),
    });
  };

  const handleAddCondition = () => {
    onChange({
      ...group,
      conditions: [...conditions, createDefaultV3Condition(dsMeta)],
    });
  };

  const handleAddNestedGroup = () => {
    if (!canNestMore) return;
    const childGroup: DataSourceConditionGroupV3 = {
      combinator: group.combinator === 'and' ? 'or' : 'and',
      conditions: [createDefaultV3Condition(dsMeta)],
      groups: [],
    };
    onChange({
      ...group,
      groups: [...subGroups, childGroup],
    });
  };

  const handleRemoveCondition = (idx: number) => {
    setRawListInputs((prev) => {
      const next: Record<number, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        const n = Number(k);
        if (n < idx) next[n] = v;
        else if (n > idx) next[n - 1] = v;
      }
      return next;
    });
    const nextConditions = conditions.filter((_, i) => i !== idx);
    if (nextConditions.length === 0 && subGroups.length === 0) {
      if (isRoot) {
        onChange({
          ...group,
          conditions: [createDefaultV3Condition(dsMeta)],
          groups: [],
        });
      } else {
        onRemoveGroup?.();
      }
      return;
    }
    onChange({
      ...group,
      conditions: nextConditions,
    });
  };

  const handleUpdateSubGroup = (gIdx: number, nextSub: DataSourceConditionGroupV3) => {
    onChange({
      ...group,
      groups: subGroups.map((sub, i) => (i === gIdx ? nextSub : sub)),
    });
  };

  const handleRemoveSubGroup = (gIdx: number) => {
    const nextSubGroups = subGroups.filter((_, i) => i !== gIdx);
    if (conditions.length === 0 && nextSubGroups.length === 0) {
      if (isRoot) {
        onChange({
          ...group,
          conditions: [createDefaultV3Condition(dsMeta)],
          groups: [],
        });
      } else {
        onRemoveGroup?.();
      }
      return;
    }
    onChange({
      ...group,
      groups: nextSubGroups,
    });
  };

  const fieldOptions = useMemo(
    () =>
      fields.map((f) => ({
        value: f.key,
        label: isZh ? f.label.zh : f.label.en,
      })),
    [fields, isZh],
  );

  return (
    <div
      className={isRoot ? styles.groupRoot : styles.groupNested}
      data-depth={depth}
      data-testid={`ds-cond-group-${dsKey}-${groupPath}`}
    >
      <div className={styles.groupBar}>
        <div className={styles.groupBarLeft}>
          {!isRoot && <span className={styles.nestedLabel}>{ts.groupPrefix}</span>}
          <SegmentedControl
            label={eb.combinatorLabel}
            testId={`ds-cond-combinator-${dsKey}-${groupPath}`}
            value={group.combinator}
            onValueChange={(next) =>
              onChange({ ...group, combinator: next as 'and' | 'or' })
            }
            options={[
              {
                value: 'and',
                label: td.combinatorAnd,
                testId: `ds-cond-combinator-${dsKey}-${groupPath}-and`,
              },
              {
                value: 'or',
                label: td.combinatorOr,
                testId: `ds-cond-combinator-${dsKey}-${groupPath}-or`,
              },
            ]}
          />
        </div>

        {!isRoot && onRemoveGroup && (
          <IconButton
            variant="ghost"
            size="sm"
            className={styles.removeBtn}
            aria-label={ts.removeGroupLabel}
            data-testid={`ds-group-remove-${dsKey}-${groupPath}`}
            onClick={onRemoveGroup}
          >
            <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
          </IconButton>
        )}
      </div>

      <div className={styles.itemsStack}>
        {conditions.map((cond, idx) => {
          const condPath = isRoot ? `${idx}` : `${groupPath}.${idx}`;
          const fieldMeta =
            fields.find(
              (f) => f.key === cond.field || Boolean(f.legacyKeys?.includes(cond.field)),
            ) ?? fields[0]!;
          const allowedOps = resolveAllowedV3OperatorsForField(fieldMeta);
          const effectiveOp: DataSourceConditionOperatorV3 = cond.operator;
          const operatorOptions = [
            ...(!allowedOps.includes(effectiveOp)
              ? [{ value: effectiveOp, label: eb.operators[effectiveOp] ?? effectiveOp }]
              : []),
            ...allowedOps.map((op) => ({
              value: op,
              label: eb.operators[op],
            })),
          ];
          const literalValues = getLiteralValues(cond);
          const canRemoveCond = !isRoot || conditions.length + subGroups.length > 1;
          const isListLiteralOp = effectiveOp === 'in' || effectiveOp === 'not_in';
          const isUnaryEmptyOp = effectiveOp === 'is_empty' || effectiveOp === 'is_not_empty';
          const isTextSubstringOp = effectiveOp === 'contains' || effectiveOp === 'not_contains';

          const allowedOrgModes = resolveAllowedOrgTreeModes(fieldMeta);
          const rawOrgMode: OrgTreeMatchMode =
            cond.orgTreeMode ??
            (cond.valueSource?.kind === 'current_user_org'
              ? cond.valueSource.orgTreeMode
              : allowedOrgModes[0]!);
          const isAllowedConditionOrgMode =
            (rawOrgMode === 'exact' || rawOrgMode === 'self_and_descendants') &&
            allowedOrgModes.includes(rawOrgMode);
          const activeOrgMode: OrgTreeMatchMode = rawOrgMode;
          const orgModeOptions = [
            ...(!isAllowedConditionOrgMode
              ? [{ value: rawOrgMode, label: td.orgTreeModes[rawOrgMode] }]
              : []),
            ...allowedOrgModes.map((m) => ({
              value: m,
              label: td.conditionOrgModes[m],
            })),
          ];

          const enumOptions: EnumMultiSelectOption[] = (fieldMeta.enumOptions ?? []).map((opt) => ({
            value: opt.value,
            label: isZh ? opt.label.zh : opt.label.en,
          }));

          return (
            <div
              key={`cond-${condPath}`}
              className={styles.conditionRow}
              data-testid={`ds-cond-row-${dsKey}-${condPath}`}
            >
              <div
                className={styles.selectCell}
                data-testid={`ds-cond-field-${dsKey}-${condPath}`}
              >
                <Select
                  label={eb.fieldLabel}
                  value={fieldMeta.key}
                  onValueChange={(nextFieldKey) => {
                    const nextMeta = fields.find((f) => f.key === nextFieldKey) ?? fields[0]!;
                    setRawListInputs((prev) => {
                      const copy = { ...prev };
                      delete copy[idx];
                      return copy;
                    });
                    updateCondition(idx, () => createDefaultV3Condition(dsMeta, nextMeta));
                  }}
                  options={fieldOptions}
                />
              </div>

              <div
                className={styles.selectCell}
                data-testid={`ds-cond-op-${dsKey}-${condPath}`}
              >
                <Select
                  label={eb.operatorLabel}
                  value={effectiveOp}
                  onValueChange={(nextOpRaw) => {
                    const nextOp = nextOpRaw as DataSourceConditionOperatorV3;
                    setRawListInputs((prev) => {
                      const copy = { ...prev };
                      delete copy[idx];
                      return copy;
                    });
                    updateCondition(idx, (prev) => {
                      if (nextOp === 'is_empty' || nextOp === 'is_not_empty') {
                        return {
                          field: fieldMeta.key,
                          operator: nextOp,
                        };
                      }
                      if (fieldMeta.type === 'user_id' && nextOp === 'is_current_user') {
                        return {
                          field: fieldMeta.key,
                          operator: 'is_current_user',
                          valueSource: { kind: 'current_user' },
                        };
                      }
                      if (fieldMeta.type === 'org_hierarchy' && nextOp === 'org_matches_user') {
                        const mode: ConditionOrgMatchMode =
                          prev.orgTreeMode === 'exact' || prev.orgTreeMode === 'self_and_descendants'
                            ? allowedOrgModes.includes(prev.orgTreeMode)
                              ? prev.orgTreeMode
                              : allowedOrgModes[0]!
                            : allowedOrgModes.includes('self_and_descendants')
                              ? 'self_and_descendants'
                              : allowedOrgModes[0]!;
                        return {
                          field: fieldMeta.key,
                          operator: 'org_matches_user',
                          orgTreeMode: mode,
                          valueSource: { kind: 'current_user_org', orgTreeMode: mode },
                        };
                      }
                      const prevVals = getLiteralValues(prev);
                      const isSingle =
                        nextOp === 'eq' ||
                        nextOp === 'neq' ||
                        nextOp === 'contains' ||
                        nextOp === 'not_contains' ||
                        nextOp === 'gt' ||
                        nextOp === 'gte' ||
                        nextOp === 'lt' ||
                        nextOp === 'lte';
                      let nextVals = isSingle ? prevVals.slice(0, 1) : [...prevVals];
                      if (fieldMeta.type === 'boolean' && nextVals.length === 0) {
                        nextVals = ['true'];
                      } else if (
                        fieldMeta.type === 'enum' &&
                        nextOp !== 'contains' &&
                        nextOp !== 'not_contains' &&
                        fieldMeta.enumOptions &&
                        fieldMeta.enumOptions.length > 0
                      ) {
                        const validEnumValues = new Set(fieldMeta.enumOptions.map((o) => o.value));
                        nextVals = nextVals.filter((v) => validEnumValues.has(v));
                        if (nextVals.length === 0 && (nextOp === 'eq' || nextOp === 'neq')) {
                          nextVals = [fieldMeta.enumOptions[0]!.value];
                        }
                      }
                      const explicitTreeMode = getExplicitOrgTreeModeForOperator(nextOp);
                      return {
                        field: fieldMeta.key,
                        operator: nextOp,
                        ...(explicitTreeMode ? { orgTreeMode: explicitTreeMode } : {}),
                        valueSource: {
                          kind: 'literal',
                          values: nextVals,
                          ...(explicitTreeMode ? { orgTreeMode: explicitTreeMode } : {}),
                        },
                      };
                    });
                  }}
                  options={operatorOptions}
                />
              </div>

              <div className={styles.valueCell}>
                {isUnaryEmptyOp ? (
                  <div
                    className={styles.unaryPill}
                    data-testid={`ds-cond-unary-${dsKey}-${condPath}`}
                  >
                    <span className={styles.unaryPillText}>{eb.noValueRequired}</span>
                  </div>
                ) : fieldMeta.type === 'user_id' && effectiveOp === 'is_current_user' ? (
                  <div
                    className={styles.visitorPill}
                    data-testid={`ds-cond-visitor-pill-${dsKey}-${condPath}`}
                  >
                    <span className={styles.visitorPillIcon} aria-hidden="true">
                      <User size={12} strokeWidth={2} />
                    </span>
                    <span className={styles.visitorPillText}>{td.currentVisitorPill}</span>
                  </div>
                ) : fieldMeta.type === 'user_id' ? (
                  (() => {
                    const isSingleUserOp =
                      effectiveOp === 'eq' ||
                      effectiveOp === 'neq' ||
                      effectiveOp === 'contains' ||
                      effectiveOp === 'not_contains';
                    const normalizedSelectedUsers = Array.from(
                      new Set(
                        literalValues.map((raw) => {
                          for (const key of expandLookupKeys(raw)) {
                            const matched = memberLookup.get(key);
                            if (matched) return matched.userId;
                          }
                          return raw;
                        }),
                      ),
                    );
                    const displayedSelectedUsers = isSingleUserOp
                      ? normalizedSelectedUsers.slice(0, 1)
                      : normalizedSelectedUsers;
                    const resolveUserLabel = (raw: string) => {
                      for (const key of expandLookupKeys(raw)) {
                        const matched = memberLookup.get(key);
                        if (matched) return maskName(matched.displayName);
                      }
                      return maskName(raw);
                    };
                    return (
                      <EnumConditionPicker
                        dsKey={dsKey}
                        condPath={condPath}
                        mode={isSingleUserOp ? 'single' : 'multiple'}
                        values={displayedSelectedUsers}
                        options={memberOptions}
                        placeholder={ts.selectUsersPlaceholder}
                        searchPlaceholder={ts.searchUsersPlaceholder}
                        emptyText={ts.noUsersMatch}
                        masked={privacyMask}
                        searchThreshold={0}
                        resolveValueLabel={resolveUserLabel}
                        triggerTestId={`ds-cond-user-trigger-${dsKey}-${condPath}`}
                        optionTestIdPrefix={`ds-cond-user-opt-${dsKey}-${condPath}`}
                        onChange={(nextValues) =>
                          updateCondition(idx, () => ({
                            field: fieldMeta.key,
                            operator: effectiveOp,
                            valueSource: {
                              kind: 'literal',
                              values: isSingleUserOp ? nextValues.slice(0, 1) : nextValues,
                            },
                          }))
                        }
                      />
                    );
                  })()
                ) : fieldMeta.type === 'org_hierarchy' && effectiveOp === 'org_matches_user' ? (
                  <div
                    className={styles.selectCell}
                    data-testid={`ds-cond-org-mode-${dsKey}-${condPath}`}
                  >
                    <Select
                      label={td.matchVisitorOrg}
                      value={activeOrgMode}
                      onValueChange={(nextModeRaw) => {
                        if (nextModeRaw !== 'exact' && nextModeRaw !== 'self_and_descendants') {
                          return;
                        }
                        const nextMode: ConditionOrgMatchMode = nextModeRaw;
                        updateCondition(idx, () => ({
                          field: fieldMeta.key,
                          operator: 'org_matches_user',
                          orgTreeMode: nextMode,
                          valueSource: {
                            kind: 'current_user_org',
                            orgTreeMode: nextMode,
                          },
                        }));
                      }}
                      options={orgModeOptions}
                    />
                  </div>
                ) : fieldMeta.type === 'org_hierarchy' ? (
                  <OrgConditionPicker
                    dsKey={dsKey}
                    condPath={condPath}
                    mode="multiple"
                    values={literalValues}
                    nodes={orgTreeNodes}
                    catalog={catalog}
                    orgSnapshot={orgSnapshot}
                    onChange={(nextIds) => {
                      const explicitTreeMode = getExplicitOrgTreeModeForOperator(effectiveOp);
                      updateCondition(idx, () => ({
                        field: fieldMeta.key,
                        operator: effectiveOp,
                        ...(explicitTreeMode ? { orgTreeMode: explicitTreeMode } : {}),
                        valueSource: {
                          kind: 'literal',
                          values: nextIds,
                          ...(explicitTreeMode ? { orgTreeMode: explicitTreeMode } : {}),
                        },
                      }));
                    }}
                  />
                ) : fieldMeta.type === 'enum' && enumOptions.length > 0 && !isTextSubstringOp ? (
                  <EnumConditionPicker
                    dsKey={dsKey}
                    condPath={condPath}
                    mode={effectiveOp === 'eq' || effectiveOp === 'neq' ? 'single' : 'multiple'}
                    values={literalValues}
                    options={enumOptions}
                    placeholder={eb.selectEnumPlaceholder}
                    searchPlaceholder={eb.selectEnumPlaceholder}
                    emptyText={eb.selectEnumPlaceholder}
                    searchThreshold={6}
                    triggerTestId={`ds-cond-enum-trigger-${dsKey}-${condPath}`}
                    optionTestIdPrefix={`ds-cond-enum-opt-${dsKey}-${condPath}`}
                    onChange={(nextValues) =>
                      updateCondition(idx, () => ({
                        field: fieldMeta.key,
                        operator: effectiveOp,
                        valueSource: { kind: 'literal', values: nextValues },
                      }))
                    }
                  />
                ) : fieldMeta.type === 'boolean' ? (
                  <div
                    className={styles.selectCell}
                    data-testid={`ds-cond-boolean-${dsKey}-${condPath}`}
                  >
                    <Select
                      label={eb.literalLabel}
                      value={
                        literalValues[0]?.trim().toLowerCase() === 'false' ||
                        literalValues[0]?.trim() === '0'
                          ? 'false'
                          : 'true'
                      }
                      onValueChange={(nextBool) =>
                        updateCondition(idx, () => ({
                          field: fieldMeta.key,
                          operator: effectiveOp,
                          valueSource: { kind: 'literal', values: [nextBool] },
                        }))
                      }
                      options={[
                        { value: 'true', label: eb.booleanTrue },
                        { value: 'false', label: eb.booleanFalse },
                      ]}
                    />
                  </div>
                ) : fieldMeta.type === 'number' && !isListLiteralOp ? (
                  <div className={styles.inputCell}>
                    <Input
                      type="number"
                      step="any"
                      label={eb.literalLabel}
                      placeholder={eb.numberPlaceholder}
                      data-testid={`ds-cond-number-${dsKey}-${condPath}`}
                      value={literalValues[0] ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateCondition(idx, () => ({
                          field: fieldMeta.key,
                          operator: effectiveOp,
                          valueSource: {
                            kind: 'literal',
                            values: raw.length > 0 ? [raw] : [],
                          },
                        }));
                      }}
                      onBlur={() => {
                        const current = literalValues[0] ?? '';
                        const trimmed = current.trim();
                        if (trimmed !== current || (trimmed === '' && literalValues.length > 0)) {
                          updateCondition(idx, () => ({
                            field: fieldMeta.key,
                            operator: effectiveOp,
                            valueSource: {
                              kind: 'literal',
                              values: trimmed ? [trimmed] : [],
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                ) : fieldMeta.type === 'date' && !isListLiteralOp ? (
                  <div className={styles.inputCell}>
                    <Input
                      type="date"
                      label={eb.literalLabel}
                      placeholder={eb.datePlaceholder}
                      data-testid={`ds-cond-date-${dsKey}-${condPath}`}
                      value={literalValues[0] ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateCondition(idx, () => ({
                          field: fieldMeta.key,
                          operator: effectiveOp,
                          valueSource: {
                            kind: 'literal',
                            values: raw.length > 0 ? [raw] : [],
                          },
                        }));
                      }}
                    />
                  </div>
                ) : (
                  <div className={styles.inputCell}>
                    <Input
                      label={eb.literalLabel}
                      placeholder={
                        isListLiteralOp ? eb.literalListPlaceholder : eb.literalPlaceholder
                      }
                      data-testid={`ds-cond-literal-${dsKey}-${condPath}`}
                      value={
                        isListLiteralOp
                          ? (rawListInputs[idx] ?? literalValues.join(', '))
                          : (literalValues[0] ?? '')
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (isListLiteralOp) {
                          setRawListInputs((prev) => ({ ...prev, [idx]: raw }));
                          const parsed = raw
                            .split(',')
                            .map((s) => s.trim())
                            .filter((s) => s.length > 0);
                          updateCondition(idx, () => ({
                            field: fieldMeta.key,
                            operator: effectiveOp,
                            valueSource: { kind: 'literal', values: parsed },
                          }));
                        } else {
                          updateCondition(idx, () => ({
                            field: fieldMeta.key,
                            operator: effectiveOp,
                            valueSource: {
                              kind: 'literal',
                              values: raw.length > 0 ? [raw] : [],
                            },
                          }));
                        }
                      }}
                      onBlur={() => {
                        if (isListLiteralOp) return;
                        const current = literalValues[0] ?? '';
                        const trimmed = current.trim();
                        if (trimmed !== current || (trimmed === '' && literalValues.length > 0)) {
                          updateCondition(idx, () => ({
                            field: fieldMeta.key,
                            operator: effectiveOp,
                            valueSource: {
                              kind: 'literal',
                              values: trimmed ? [trimmed] : [],
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                )}
              </div>

              <div className={styles.actionCell}>
                <IconButton
                  variant="ghost"
                  size="sm"
                  className={styles.removeBtn}
                  disabled={!canRemoveCond}
                  aria-label={eb.removeConditionBtn}
                  data-testid={`ds-cond-remove-${dsKey}-${condPath}`}
                  onClick={() => handleRemoveCondition(idx)}
                >
                  <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                </IconButton>
              </div>
            </div>
          );
        })}

        {subGroups.map((sub, gIdx) => {
          const nextGroupPath = isRoot ? `g${gIdx}` : `${groupPath}.g${gIdx}`;
          return (
            <ConditionGroupNode
              key={`grp-${nextGroupPath}`}
              dsMeta={dsMeta}
              catalog={catalog}
              fields={fields}
              group={sub}
              groupPath={nextGroupPath}
              depth={depth + 1}
              orgTreeNodes={orgTreeNodes}
              memberOptions={memberOptions}
              memberLookup={memberLookup}
              orgSnapshot={orgSnapshot}
              onChange={(nextSub) => handleUpdateSubGroup(gIdx, nextSub)}
              onRemoveGroup={() => handleRemoveSubGroup(gIdx)}
            />
          );
        })}
      </div>

      <div className={styles.footerActions}>
        <button
          type="button"
          className={styles.inlineActionBtn}
          data-testid={`ds-cond-add-${dsKey}-${groupPath}`}
          onClick={handleAddCondition}
        >
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
          <span>{td.addConditionBtn}</span>
        </button>

        {canNestMore && (
          <button
            type="button"
            className={styles.inlineActionBtn}
            data-testid={`ds-group-add-${dsKey}-${groupPath}`}
            onClick={handleAddNestedGroup}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span>{td.addConditionGroupBtn}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function DataSourceV3ConditionBuilder({
  dsMeta,
  catalog,
  value,
  members = [],
  orgSnapshot = null,
  foldSameLabelParentChild,
  onChange,
}: DataSourceV3ConditionBuilderProps) {
  const { locale, copy, maskName } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const td = copy.ruleStudio.dataSources;

  const fields =
    dsMeta.fields && dsMeta.fields.length > 0 ? dsMeta.fields : FALLBACK_DS_EXPRESSION_FIELDS;

  const effectiveGroup: DataSourceConditionGroupV3 =
    value && ((value.conditions?.length ?? 0) > 0 || (value.groups?.length ?? 0) > 0)
      ? value
      : createDefaultV3ConditionGroup(dsMeta);

  const orgTreeNodes = useMemo<readonly OrgTreeNode[]>(
    () =>
      buildScopeOrgTreeNodes(catalog, orgSnapshot, isZh, {
        foldSameLabelParentChild,
      }),
    [catalog, orgSnapshot, isZh, foldSameLabelParentChild],
  );

  const memberOptions = useMemo<readonly EnumMultiSelectOption[]>(
    () =>
      members.map((m) => ({
        value: m.userId,
        label: maskName(m.displayName),
        description: m.deptLabel || undefined,
        searchText: [m.displayName, m.email ?? '', m.deptLabel, m.userId, ...m.candidateKeys]
          .filter(Boolean)
          .join(' '),
        avatar: { name: m.displayName, src: m.avatarUrl },
      })),
    [members, maskName],
  );

  const memberLookup = useMemo(() => buildMemberLookup(members), [members]);

  return (
    <div className={styles.rootCard} data-testid={`ds-cond-builder-${dsMeta.key}`}>
      <div className={styles.cardTitle}>{td.filterCardTitle}</div>
      <ConditionGroupNode
        dsMeta={dsMeta}
        catalog={catalog}
        fields={fields}
        group={effectiveGroup}
        groupPath="root"
        depth={1}
        orgTreeNodes={orgTreeNodes}
        memberOptions={memberOptions}
        memberLookup={memberLookup}
        orgSnapshot={orgSnapshot}
        onChange={onChange}
      />
    </div>
  );
}

export default DataSourceV3ConditionBuilder;
