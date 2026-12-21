import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Globe2, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type {
  DomainPermissionPageMeta,
  DomainPermissionsCatalog,
  DomainPermissionVariableMeta,
  OrgDirectorySnapshot,
  PageAccessConfigV2,
  PageOrgDynamicMode,
  PageVariableModeV2,
  PageVariableRuleV2,
  VariableDynamicBinding,
} from '@local-bi/contracts';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Checkbox } from '@local-bi/ui-kit/arc/checkbox/checkbox.tsx';
import {
  MasterDetailItem,
  MasterDetailLayout,
} from '@local-bi/ui-kit/arc/master-detail-layout';
import { OrgTreePicker, type OrgTreeNode } from '@local-bi/ui-kit/arc/org-tree-picker';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { Select } from '@local-bi/ui-kit/arc/select/select.tsx';
import { Switch } from '@local-bi/ui-kit/arc/switch/switch.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import {
  EnumMultiSelectMenu,
  type EnumMultiSelectOption,
} from '../workbench/EnumMultiSelectMenu.tsx';
import type { UnifiedPermissionMember } from './policy-rules-utils.ts';
import {
  buildScopeOrgTreeNodes,
  buildSidebarPermissionTree,
  computeTriState,
  getConfigurableSidebarPages,
  getEffectivePageVariantMode,
  hasCustomScopedVariables,
  togglePageGroupInConfigs,
  togglePageInConfigs,
  type SidebarTreePageLeaf,
} from './rule-studio-utils.ts';
import styles from './RulePagesStudioTab.module.css';

export interface RulePagesStudioTabProps {
  readonly catalog: DomainPermissionsCatalog;
  readonly globalVariants?: Readonly<Record<string, PageVariableRuleV2>>;
  readonly pageConfigs: Readonly<Record<string, PageAccessConfigV2>>;
  readonly members: readonly UnifiedPermissionMember[];
  readonly orgSnapshot?: OrgDirectorySnapshot | null;
  readonly foldSameLabelParentChild?: boolean;
  readonly onChangeGlobalVariants?: (
    nextOrUpdater:
      | Record<string, PageVariableRuleV2>
      | ((prev: Record<string, PageVariableRuleV2>) => Record<string, PageVariableRuleV2>),
  ) => void;
  readonly onChange: (
    nextOrUpdater:
      | Record<string, PageAccessConfigV2>
      | ((prev: Record<string, PageAccessConfigV2>) => Record<string, PageAccessConfigV2>),
  ) => void;
}

const DEFAULT_VARIABLE_RULE: PageVariableRuleV2 = {
  mode: 'all',
  allowUnfilteredAll: true,
};

function cloneSingleVarRule(rule: PageVariableRuleV2 | undefined): PageVariableRuleV2 {
  if (!rule) return { ...DEFAULT_VARIABLE_RULE };
  return {
    mode: rule.mode,
    allowUnfilteredAll: rule.allowUnfilteredAll,
    ...(rule.orgTreeMode !== undefined ? { orgTreeMode: rule.orgTreeMode } : {}),
    ...(rule.dynamicBinding !== undefined ? { dynamicBinding: rule.dynamicBinding } : {}),
    ...(rule.manualValues !== undefined ? { manualValues: [...rule.manualValues] } : {}),
  };
}

interface VariableConfigBlockProps {
  readonly pageId: string;
  readonly varMeta: DomainPermissionVariableMeta;
  readonly rule: PageVariableRuleV2;
  readonly catalog: DomainPermissionsCatalog;
  readonly members: readonly UnifiedPermissionMember[];
  readonly orgSnapshot?: OrgDirectorySnapshot | null;
  readonly foldSameLabelParentChild?: boolean;
  readonly extraMetaBadge?: string;
  readonly onChange: (
    nextOrUpdater: PageVariableRuleV2 | ((prev: PageVariableRuleV2) => PageVariableRuleV2),
  ) => void;
}

function VariableConfigBlock({
  pageId,
  varMeta,
  rule,
  catalog,
  members,
  orgSnapshot,
  foldSameLabelParentChild,
  extraMetaBadge,
  onChange,
}: VariableConfigBlockProps) {
  const { locale, copy, privacyMask, maskName } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const tp = copy.ruleStudio.pages;
  const ts = copy.ruleStudio.scope;
  const ta = copy.allowlist;

  const orgDynamicModes: readonly PageOrgDynamicMode[] =
    varMeta.kind === 'org_hierarchy'
      ? (varMeta.supportedOrgModes ?? ['self_and_descendants', 'ancestors_self_and_descendants'])
          .filter(
            (m): m is PageOrgDynamicMode =>
              m === 'self_and_descendants' || m === 'ancestors_self_and_descendants',
          )
      : [];
  const effectiveOrgDynamicModes: readonly PageOrgDynamicMode[] =
    varMeta.kind === 'org_hierarchy'
      ? orgDynamicModes.length > 0
        ? orgDynamicModes
        : ['self_and_descendants', 'ancestors_self_and_descendants']
      : [];
  const dynamicBindings = (varMeta.supportedDynamicBindings ?? []).filter(
    (b) => b !== 'user.l1Dept' && b !== 'user.l2Dept',
  );
  const supportsDynamic =
    varMeta.kind === 'org_hierarchy'
      ? effectiveOrgDynamicModes.length > 0
      : dynamicBindings.length > 0;
  const activeOrgTreeMode: PageOrgDynamicMode =
    rule.orgTreeMode === 'ancestors_self_and_descendants' ||
    rule.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
    rule.dynamicBinding === 'user.l1Dept'
      ? 'ancestors_self_and_descendants'
      : 'self_and_descendants';

  const orgTreeNodes = useMemo<readonly OrgTreeNode[]>(() => {
    if (varMeta.kind !== 'org_hierarchy') return [];
    const effectiveCatalog: DomainPermissionsCatalog =
      varMeta.nodes && varMeta.nodes.length > 0
        ? { ...catalog, variables: [varMeta] }
        : catalog;
    return buildScopeOrgTreeNodes(effectiveCatalog, orgSnapshot ?? null, isZh, {
      foldSameLabelParentChild,
    }).map((node) => ({
      id: node.id,
      label: node.label,
      fullLabel: node.fullLabel,
      parentId: node.parentId ?? null,
      level: node.level,
      searchText: node.searchText,
    }));
  }, [varMeta, catalog, isZh, orgSnapshot, foldSameLabelParentChild]);

  const enumMenuOptions = useMemo<readonly EnumMultiSelectOption[]>(
    () =>
      varMeta.kind === 'enum'
        ? (varMeta.enumOptions ?? []).map((opt) => ({
            value: opt.value,
            label: isZh ? opt.label.zh : opt.label.en,
          }))
        : [],
    [varMeta, isZh],
  );

  const userMenuOptions = useMemo<readonly EnumMultiSelectOption[]>(
    () =>
      varMeta.kind === 'user'
        ? members.map((member) => ({
            value: member.userId,
            label: maskName(member.displayName),
            description: member.deptLabel || ta.unassignedOrg,
            avatar: {
              name: member.displayName,
              src: member.avatarUrl,
            },
            searchText: [
              member.displayName,
              member.email ?? '',
              member.deptLabel,
              member.userId,
            ].join(' '),
          }))
        : [],
    [varMeta.kind, members, maskName, ta.unassignedOrg],
  );

  const manualValues = rule.manualValues ?? [];
  const normalizedUserManualValues = useMemo(() => {
    if (varMeta.kind !== 'user') return manualValues;
    const selectedSet = new Set(manualValues);
    const resolved = new Set(manualValues);
    for (const member of members) {
      if (
        selectedSet.has(member.userId) ||
        member.candidateKeys.some((k) => selectedSet.has(k))
      ) {
        resolved.add(member.userId);
      }
    }
    return Array.from(resolved);
  }, [varMeta.kind, manualValues, members]);

  const modes: { value: PageVariableModeV2; label: string }[] = [
    { value: 'all', label: tp.modeAll },
    ...(supportsDynamic ? [{ value: 'dynamic' as const, label: tp.modeDynamic }] : []),
    { value: 'manual', label: tp.modeManual },
  ];

  const handleModeChange = (nextMode: PageVariableModeV2) => {
    if (nextMode === rule.mode) return;
    if (nextMode === 'all') {
      onChange({ mode: 'all', allowUnfilteredAll: true });
      return;
    }
    if (nextMode === 'dynamic') {
      if (varMeta.kind === 'org_hierarchy') {
        const nextOrgMode = effectiveOrgDynamicModes.includes(activeOrgTreeMode)
          ? activeOrgTreeMode
          : effectiveOrgDynamicModes[0] ?? 'self_and_descendants';
        onChange({
          mode: 'dynamic',
          allowUnfilteredAll: false,
          orgTreeMode: nextOrgMode,
          dynamicBinding:
            nextOrgMode === 'ancestors_self_and_descendants'
              ? 'user.orgAncestorsAndSubtree'
              : 'user.orgSubtree',
        });
        return;
      }
      onChange({
        mode: 'dynamic',
        allowUnfilteredAll: false,
        dynamicBinding: rule.dynamicBinding ?? dynamicBindings[0],
      });
      return;
    }
    onChange({
      mode: 'manual',
      allowUnfilteredAll: rule.mode === 'all' ? false : rule.allowUnfilteredAll,
      manualValues: rule.manualValues ? [...rule.manualValues] : [],
    });
  };

  const toggleManualValue = (val: string, checked: boolean) => {
    onChange((prev) => {
      const next = new Set(prev.manualValues ?? []);
      if (checked) next.add(val);
      else next.delete(val);
      return {
        ...prev,
        mode: 'manual',
        manualValues: Array.from(next),
      };
    });
  };

  const handleToggleManualUser = (userId: string, checked: boolean) => {
    if (checked) {
      toggleManualValue(userId, true);
      return;
    }
    const member = members.find(
      (item) => item.userId === userId || item.candidateKeys.includes(userId),
    );
    onChange((prev) => {
      const toRemove = new Set(
        member ? [member.userId, ...member.candidateKeys] : [userId],
      );
      return {
        ...prev,
        mode: 'manual',
        manualValues: (prev.manualValues ?? []).filter((v) => !toRemove.has(v)),
      };
    });
  };

  const varTitle = isZh ? varMeta.label.zh : varMeta.label.en;

  return (
    <section
      className={styles.varBlock}
      data-testid={`page-var-card-${pageId}-${varMeta.key}`}
    >
      <div className={styles.varHeader}>
        <div className={styles.varHeaderMeta}>
          <span className={styles.varTitle}>{varTitle}</span>
          <code
            className={styles.varKeyTag}
            data-testid={`page-var-key-${pageId}-${varMeta.key}`}
          >
            {varMeta.key}
          </code>
          {varMeta.kind === 'org_hierarchy' && (
            <Badge
              size="sm"
              tone="info"
              data-testid={`page-var-org-badge-${pageId}-${varMeta.key}`}
            >
              {tp.orgHierarchyBadge}
            </Badge>
          )}
          {extraMetaBadge && (
            <Badge size="sm" tone="neutral">
              {extraMetaBadge}
            </Badge>
          )}
        </div>

        <SegmentedControl
          label={varTitle}
          testId={`page-var-mode-${pageId}-${varMeta.key}`}
          value={rule.mode}
          onValueChange={(next) => handleModeChange(next as PageVariableModeV2)}
          options={modes.map((m) => ({
            value: m.value,
            label: m.label,
            testId: `page-var-mode-${pageId}-${varMeta.key}-${m.value}`,
          }))}
        />
      </div>

      {rule.mode === 'dynamic' && supportsDynamic && (
        <div
          className={styles.varBodyRow}
          data-testid={`page-var-dynamic-${pageId}-${varMeta.key}`}
        >
          {varMeta.kind === 'org_hierarchy' ? (
            <Select
              label={tp.dynamicBindingLabel}
              value={activeOrgTreeMode}
              onValueChange={(nextModeRaw) => {
                const nextOrgMode: PageOrgDynamicMode =
                  nextModeRaw === 'ancestors_self_and_descendants'
                    ? 'ancestors_self_and_descendants'
                    : 'self_and_descendants';
                onChange({
                  ...rule,
                  mode: 'dynamic',
                  allowUnfilteredAll: false,
                  orgTreeMode: nextOrgMode,
                  dynamicBinding:
                    nextOrgMode === 'ancestors_self_and_descendants'
                      ? 'user.orgAncestorsAndSubtree'
                      : 'user.orgSubtree',
                });
              }}
              options={effectiveOrgDynamicModes.map((m) => ({
                value: m,
                label: tp.dynamicOrgModes[m],
              }))}
            />
          ) : (
            <Select
              label={tp.dynamicBindingLabel}
              value={rule.dynamicBinding ?? dynamicBindings[0] ?? ''}
              onValueChange={(nextBinding) =>
                onChange({
                  ...rule,
                  mode: 'dynamic',
                  allowUnfilteredAll: false,
                  dynamicBinding: nextBinding as VariableDynamicBinding,
                })
              }
              options={dynamicBindings.map((b) => ({
                value: b,
                label: tp.dynamicBindings[b] ?? b,
              }))}
            />
          )}
        </div>
      )}

      {rule.mode === 'manual' && (
        <div
          className={styles.manualPickerBox}
          data-testid={`page-var-manual-${pageId}-${varMeta.key}`}
        >
          <span className={styles.manualPickerLabel}>
            {varMeta.kind === 'org_hierarchy'
              ? tp.manualOrgLabel
              : varMeta.kind === 'enum'
                ? tp.manualEnumLabel
                : tp.manualUserLabel}
          </span>

          {varMeta.kind === 'org_hierarchy' && (
            <OrgTreePicker
              nodes={orgTreeNodes}
              selectedIds={manualValues}
              onToggle={toggleManualValue}
              searchable
              searchThreshold={0}
              searchPlaceholder={ts.searchOrgsPlaceholder}
              emptyText={ts.noOrgsMatch}
              ariaLabel={tp.manualOrgLabel}
              optionTestIdPrefix={`page-var-manual-opt-${pageId}-${varMeta.key}`}
              expandTestIdPrefix={`page-var-org-expand-${pageId}-${varMeta.key}`}
              testId={`page-var-org-tree-${pageId}-${varMeta.key}`}
              scrollClassName={styles.manualListScroll}
            />
          )}

          {varMeta.kind === 'enum' && (
            <EnumMultiSelectMenu
              options={enumMenuOptions}
              selectedValues={manualValues}
              onToggle={toggleManualValue}
              ariaLabel={tp.manualEnumLabel}
              searchThreshold={8}
              optionTestIdPrefix={`page-var-manual-opt-${pageId}-${varMeta.key}`}
              overscroll="auto"
              scrollClassName={styles.manualListScroll}
            />
          )}

          {varMeta.kind === 'user' && (
            <EnumMultiSelectMenu
              options={userMenuOptions}
              selectedValues={normalizedUserManualValues}
              onToggle={handleToggleManualUser}
              ariaLabel={tp.manualUserLabel}
              masked={privacyMask}
              searchThreshold={0}
              searchPlaceholder={tp.manualUserSearchPlaceholder}
              emptyText={ts.noUsersMatch}
              optionTestIdPrefix={`page-var-manual-opt-${pageId}-${varMeta.key}`}
              overscroll="auto"
              scrollClassName={styles.manualListScroll}
            />
          )}
        </div>
      )}

      {rule.mode === 'manual' && (
        <div className={styles.allowUnfilteredRow}>
          <span className={styles.allowUnfilteredLabel}>{tp.allowUnfilteredAllLabel}</span>
          <Switch
            data-testid={`switch-allow-unfiltered-all-${pageId}-${varMeta.key}`}
            aria-label={tp.allowUnfilteredAllLabel}
            checked={Boolean(rule.allowUnfilteredAll)}
            onCheckedChange={(checked) =>
              onChange({
                ...rule,
                allowUnfilteredAll: checked,
              })
            }
          />
        </div>
      )}
    </section>
  );
}

export function RulePagesStudioTab({
  catalog,
  globalVariants = {},
  pageConfigs,
  members,
  orgSnapshot,
  foldSameLabelParentChild,
  onChangeGlobalVariants,
  onChange,
}: RulePagesStudioTabProps) {
  const { locale, copy } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const tp = copy.ruleStudio.pages;

  const sections = useMemo(
    () => buildSidebarPermissionTree(catalog, isZh),
    [catalog, isZh],
  );
  const configurablePages = useMemo(
    () => getConfigurableSidebarPages(catalog),
    [catalog],
  );
  const configurablePageIds = useMemo(
    () => configurablePages.map((p) => p.id),
    [configurablePages],
  );

  const leafById = useMemo(() => {
    const map = new Map<
      string,
      { readonly leaf: SidebarTreePageLeaf; readonly breadcrumb: string }
    >();
    for (const sec of sections) {
      for (const node of sec.nodes) {
        if (node.kind === 'parent') {
          for (const child of node.children) {
            map.set(child.id, {
              leaf: child,
              breadcrumb: `${node.label} / ${child.label}`,
            });
          }
        } else {
          map.set(node.id, {
            leaf: node,
            breadcrumb: sec.ungrouped ? node.label : `${sec.label} / ${node.label}`,
          });
        }
      }
    }
    return map;
  }, [sections]);

  const defaultFocusedPageId = useMemo(() => {
    const firstGranted = configurablePageIds.find((id) => Object.hasOwn(pageConfigs, id));
    return firstGranted ?? configurablePageIds[0] ?? '';
  }, [configurablePageIds, pageConfigs]);

  const [focusedPageId, setFocusedPageId] = useState<string>(defaultFocusedPageId);
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({
    'overview-group': true,
  });

  const grantedPageIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const id of configurablePageIds) {
      if (Object.hasOwn(pageConfigs, id)) {
        set.add(id);
      }
    }
    return set;
  }, [configurablePageIds, pageConfigs]);

  const variableByKey = useMemo(() => {
    const map = new Map<string, DomainPermissionVariableMeta>();
    for (const v of catalog.variables ?? []) {
      map.set(v.key, v);
    }
    return map;
  }, [catalog.variables]);

  const sharedVariables = useMemo(() => {
    const pageCountByVarKey = new Map<string, number>();
    for (const page of configurablePages) {
      if (page.supportsVariableFilter === false) continue;
      for (const key of page.variableKeys ?? []) {
        pageCountByVarKey.set(key, (pageCountByVarKey.get(key) ?? 0) + 1);
      }
    }
    const list: Array<{ readonly varMeta: DomainPermissionVariableMeta; readonly pageCount: number }> = [];
    for (const v of catalog.variables ?? []) {
      const count = pageCountByVarKey.get(v.key) ?? 0;
      if (count > 0) {
        list.push({ varMeta: v, pageCount: count });
      }
    }
    return list;
  }, [catalog.variables, configurablePages]);

  const focusedEntry = leafById.get(focusedPageId) ?? leafById.values().next().value;
  const focusedPage: DomainPermissionPageMeta | null = focusedEntry?.leaf.page ?? null;
  const focusedIsGranted = Boolean(focusedPage && grantedPageIdSet.has(focusedPage.id));
  const focusedPageConfig = focusedPage ? pageConfigs[focusedPage.id] : undefined;
  const focusedVariantMode = getEffectivePageVariantMode(focusedPageConfig);

  const focusedVariables: DomainPermissionVariableMeta[] = useMemo(() => {
    if (!focusedPage || focusedPage.supportsVariableFilter === false) return [];
    const keys = focusedPage.variableKeys ?? [];
    const list: DomainPermissionVariableMeta[] = [];
    for (const k of keys) {
      const meta = variableByKey.get(k);
      if (meta) list.push(meta);
    }
    return list;
  }, [focusedPage, variableByKey]);

  const handleToggleSinglePage = (pageId: string, nextChecked: boolean) => {
    setFocusedPageId(pageId);
    onChange((prev) => togglePageInConfigs(prev, pageId, nextChecked));
  };

  const handleToggleGroup = (
    groupPageIds: readonly string[],
    currentTriState: boolean | 'indeterminate',
  ) => {
    const grantAll = currentTriState !== true;
    onChange((prev) => togglePageGroupInConfigs(prev, groupPageIds, grantAll));
  };

  const handleUpdateGlobalVariant = (
    varKey: string,
    nextOrUpdater: PageVariableRuleV2 | ((prev: PageVariableRuleV2) => PageVariableRuleV2),
  ) => {
    if (!onChangeGlobalVariants) return;
    onChangeGlobalVariants((prevGlobal) => {
      const prevRule = prevGlobal[varKey] ?? DEFAULT_VARIABLE_RULE;
      const resolvedRule =
        typeof nextOrUpdater === 'function' ? nextOrUpdater(prevRule) : nextOrUpdater;
      return {
        ...prevGlobal,
        [varKey]: resolvedRule,
      };
    });
  };

  const handleSwitchPageToOverride = (page: DomainPermissionPageMeta) => {
    const declaredKeys = page.supportsVariableFilter === false ? [] : (page.variableKeys ?? []);
    onChange((prevPageConfigs) => {
      const prevCfg = prevPageConfigs[page.id] ?? {};
      const seededVars: Record<string, PageVariableRuleV2> = {};
      for (const k of declaredKeys) {
        seededVars[k] = cloneSingleVarRule(
          prevCfg.variables?.[k] ?? globalVariants[k] ?? DEFAULT_VARIABLE_RULE,
        );
      }
      return {
        ...prevPageConfigs,
        [page.id]: {
          variantMode: 'override',
          ...(Object.keys(seededVars).length > 0 ? { variables: seededVars } : {}),
        },
      };
    });
  };

  const handleResetPageToInherit = (pageId: string) => {
    onChange((prevPageConfigs) => ({
      ...prevPageConfigs,
      [pageId]: {
        variantMode: 'inherit',
      },
    }));
  };

  const handleUpdatePageVariable = (
    page: DomainPermissionPageMeta,
    varKey: string,
    nextOrUpdater: PageVariableRuleV2 | ((prev: PageVariableRuleV2) => PageVariableRuleV2),
  ) => {
    const declaredKeys = page.supportsVariableFilter === false ? [] : (page.variableKeys ?? []);
    onChange((prevPageConfigs) => {
      const prevCfg = prevPageConfigs[page.id] ?? {};
      const wasInherit = getEffectivePageVariantMode(prevCfg) === 'inherit';
      const baseVars: Record<string, PageVariableRuleV2> = {};
      if (wasInherit) {
        for (const k of declaredKeys) {
          baseVars[k] = cloneSingleVarRule(globalVariants[k] ?? DEFAULT_VARIABLE_RULE);
        }
      } else {
        for (const [k, v] of Object.entries(prevCfg.variables ?? {})) {
          if (v) baseVars[k] = cloneSingleVarRule(v);
        }
      }
      const prevRule = baseVars[varKey] ?? globalVariants[varKey] ?? DEFAULT_VARIABLE_RULE;
      const resolvedRule =
        typeof nextOrUpdater === 'function' ? nextOrUpdater(prevRule) : nextOrUpdater;
      return {
        ...prevPageConfigs,
        [page.id]: {
          variantMode: 'override',
          variables: {
            ...baseVars,
            [varKey]: resolvedRule,
          },
        },
      };
    });
  };

  const renderLeafRow = (leaf: SidebarTreePageLeaf, indented: boolean) => {
    const isFocused = focusedPage?.id === leaf.id;
    const isChecked = grantedPageIdSet.has(leaf.id);
    const leafSupportsVars =
      leaf.page.supportsVariableFilter !== false && (leaf.page.variableKeys?.length ?? 0) > 0;
    const leafVariantMode = getEffectivePageVariantMode(pageConfigs[leaf.id]);
    const isOverridden = isChecked && leafSupportsVars && leafVariantMode === 'override';
    const hasScopedVars = isChecked && hasCustomScopedVariables(pageConfigs[leaf.id]);

    return (
      <div
        key={leaf.id}
        className={indented ? styles.treeLeafIndented : styles.treeLeaf}
        data-active={isFocused ? 'true' : undefined}
        data-selected={isFocused ? 'true' : undefined}
        data-testid={`page-tree-item-${leaf.id}`}
      >
        <MasterDetailItem
          align="center"
          selected={isFocused}
          className={indented ? styles.treeLeafItemIndented : styles.treeLeafItem}
          data-testid={`page-focus-${leaf.id}`}
          onClick={() => setFocusedPageId(leaf.id)}
        >
          <span className={styles.treeLeafLabel}>{leaf.shortLabel}</span>
          <span className={styles.treeLeafMeta}>
            {isChecked && leafSupportsVars && (
              <Badge
                size="sm"
                tone={isOverridden ? 'info' : 'neutral'}
                data-testid={`page-tree-variant-mode-${leaf.id}`}
                data-variant-mode={leafVariantMode}
              >
                {isOverridden ? tp.variantOverrideBadge : tp.variantInheritBadge}
              </Badge>
            )}
            {hasScopedVars && (
              <span
                className={styles.scopedIndicator}
                title={tp.scopedBadge}
                data-testid={`page-scoped-indicator-${leaf.id}`}
              >
                <SlidersHorizontal size={12} strokeWidth={2} aria-hidden="true" />
              </span>
            )}
          </span>
        </MasterDetailItem>

        <div
          className={indented ? styles.treeCheckboxStopIndented : styles.treeCheckboxStop}
          onClick={(e) => e.stopPropagation()}
        >
          <Checkbox
            data-testid={`page-check-${leaf.id}`}
            aria-label={leaf.label}
            checked={isChecked}
            onCheckedChange={(checked) => {
              handleToggleSinglePage(leaf.id, checked === true);
            }}
          />
        </div>
      </div>
    );
  };

  return (
    <div className={styles.wrapper} data-testid="rule-pages-studio">
      {sharedVariables.length > 0 && onChangeGlobalVariants && (
        <section
          className={styles.globalVariantsSection}
          data-testid="rule-pages-global-variants-section"
        >
          <div className={styles.globalVariantsHeader}>
            <div className={styles.globalVariantsTitleRow}>
              <Globe2 size={14} strokeWidth={1.85} className={styles.globalVariantsIcon} aria-hidden="true" />
              <span className={styles.globalVariantsTitle}>{tp.globalVariantsHeading}</span>
            </div>
          </div>

          <div className={styles.globalVariantsList}>
            {sharedVariables.map(({ varMeta, pageCount }) => (
              <VariableConfigBlock
                key={`__global__-${varMeta.key}`}
                pageId="__global__"
                varMeta={varMeta}
                rule={globalVariants[varMeta.key] ?? DEFAULT_VARIABLE_RULE}
                catalog={catalog}
                members={members}
                orgSnapshot={orgSnapshot}
                foldSameLabelParentChild={foldSameLabelParentChild}
                extraMetaBadge={`${tp.globalVariantsAppliedPrefix} ${pageCount} ${tp.globalVariantsAppliedSuffix}`}
                onChange={(nextRule) => handleUpdateGlobalVariant(varMeta.key, nextRule)}
              />
            ))}
          </div>
        </section>
      )}

      <MasterDetailLayout
        variant="flush"
        listWidth="compact"
        className={styles.splitLayout}
        listPaneTestId="rule-pages-tree"
        detailTestId="rule-page-variables-panel"
        detailViewportClassName={styles.detailViewport}
        listHeader={
          <div className={styles.treeHeader}>
            <span className={styles.treeHeaderTitle}>{tp.treeTitle}</span>
            <div className={styles.treeHeaderActions}>
              <button
                type="button"
                className={styles.treeBulkLink}
                data-testid="pages-tree-select-all"
                onClick={() =>
                  onChange(togglePageGroupInConfigs(pageConfigs, configurablePageIds, true))
                }
              >
                {tp.selectAll}
              </button>
              <span className={styles.treeBulkSep} aria-hidden="true">
                /
              </span>
              <button
                type="button"
                className={styles.treeBulkLink}
                data-testid="pages-tree-clear-all"
                onClick={() =>
                  onChange(togglePageGroupInConfigs(pageConfigs, configurablePageIds, false))
                }
              >
                {tp.clearAll}
              </button>
            </div>
          </div>
        }
        list={
          <>
            {sections.map((section) => {
              const sectionTriState = computeTriState(
                section.configurablePageIds,
                grantedPageIdSet,
              );
              const sectionGrantedCount = section.configurablePageIds.filter((id) =>
                grantedPageIdSet.has(id),
              ).length;

              return (
                <div
                  key={section.id}
                  className={styles.treeSection}
                  data-testid={`page-tree-section-${section.id}`}
                >
                  {!section.ungrouped && (
                    <div className={styles.treeSectionHeader}>
                      <Checkbox
                        data-testid={section.groupTestId}
                        checked={sectionTriState}
                        label={section.label}
                        onCheckedChange={() =>
                          handleToggleGroup(section.configurablePageIds, sectionTriState)
                        }
                      />
                      <span className={styles.groupCount}>
                        {`${sectionGrantedCount}/${section.configurablePageIds.length}`}
                      </span>
                    </div>
                  )}

                  <div className={styles.treeSectionBody}>
                    {section.nodes.map((node) => {
                      if (node.kind === 'parent') {
                        const childIds = node.children.map((c) => c.id);
                        const parentTriState = computeTriState(childIds, grantedPageIdSet);
                        const childGrantedCount = childIds.filter((id) =>
                          grantedPageIdSet.has(id),
                        ).length;
                        const expanded = expandedParents[node.id] !== false;

                        return (
                          <div key={node.id} className={styles.parentBlock}>
                            <div className={styles.parentRow}>
                              <Checkbox
                                data-testid={node.groupTestId}
                                checked={parentTriState}
                                aria-label={node.label}
                                onCheckedChange={() =>
                                  handleToggleGroup(childIds, parentTriState)
                                }
                              />
                              <button
                                type="button"
                                className={styles.parentExpandBtn}
                                aria-expanded={expanded}
                                onClick={() =>
                                  setExpandedParents((prev) => ({
                                    ...prev,
                                    [node.id]: !expanded,
                                  }))
                                }
                              >
                                {expanded ? (
                                  <ChevronDown size={14} strokeWidth={1.85} aria-hidden="true" />
                                ) : (
                                  <ChevronRight size={14} strokeWidth={1.85} aria-hidden="true" />
                                )}
                                <span className={styles.parentLabel}>{node.label}</span>
                                <span className={styles.groupCount}>
                                  {`${childGrantedCount}/${childIds.length}`}
                                </span>
                              </button>
                            </div>

                            {expanded && (
                              <div className={styles.parentChildren}>
                                {node.children.map((child) => renderLeafRow(child, true))}
                              </div>
                            )}
                          </div>
                        );
                      }

                      return renderLeafRow(node, false);
                    })}
                  </div>
                </div>
              );
            })}
          </>
        }
        detail={
          focusedPage && focusedEntry ? (
            <>
              <header className={styles.rightHeader}>
                <div className={styles.rightHeaderTop}>
                  <span className={styles.breadcrumb}>{focusedEntry.breadcrumb}</span>
                  <Badge
                    size="sm"
                    tone={focusedIsGranted ? 'success' : 'neutral'}
                  >
                    {focusedIsGranted ? tp.grantedBadge : tp.notGrantedBadge}
                  </Badge>
                </div>

                <h4 className={styles.focusedTitle}>{focusedEntry.leaf.label}</h4>

                {focusedEntry.leaf.derivedDetailPages.length > 0 && (
                  <div className={styles.derivedBadgesRow}>
                    <span className={styles.derivedPrefix}>{tp.derivedBadgePrefix}:</span>
                    {focusedEntry.leaf.derivedDetailPages.map((detailPage) => (
                      <Badge key={detailPage.id} size="sm" tone="info">
                        {isZh ? detailPage.label.zh : detailPage.label.en}
                      </Badge>
                    ))}
                  </div>
                )}
              </header>

              {!focusedIsGranted ? (
                <div
                  className={styles.uncheckedPrompt}
                  data-testid={`page-unchecked-prompt-${focusedPage.id}`}
                >
                  <p className={styles.uncheckedTitle}>{tp.uncheckedPromptTitle}</p>
                  <Button
                    variant="primary"
                    size="sm"
                    data-testid={`enable-page-btn-${focusedPage.id}`}
                    onClick={() => handleToggleSinglePage(focusedPage.id, true)}
                  >
                    {tp.enablePageBtn}
                  </Button>
                </div>
              ) : focusedVariables.length === 0 ? (
                <div className={styles.noVarsTagRow}>
                  <Badge
                    size="sm"
                    tone="neutral"
                    data-testid="page-no-variables-tag"
                  >
                    {tp.noVariablesTag}
                  </Badge>
                </div>
              ) : (
                <div className={styles.varsSection}>
                  <div className={styles.varsSectionHeader}>
                    <div className={styles.varsSectionHeaderLeft}>
                      <span className={styles.varsSectionTitle}>{tp.variablesHeading}</span>
                      <Badge
                        size="sm"
                        tone={focusedVariantMode === 'override' ? 'info' : 'neutral'}
                        data-testid={`page-variant-mode-badge-${focusedPage.id}`}
                        data-variant-mode={focusedVariantMode}
                      >
                        {focusedVariantMode === 'override'
                          ? tp.variantOverrideBadge
                          : tp.variantInheritBadge}
                      </Badge>
                    </div>

                    {focusedVariantMode === 'inherit' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        data-testid={`page-override-btn-${focusedPage.id}`}
                        onClick={() => handleSwitchPageToOverride(focusedPage)}
                      >
                        <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
                        <span>{tp.switchToOverrideBtn}</span>
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        data-testid={`page-reset-inherit-btn-${focusedPage.id}`}
                        onClick={() => handleResetPageToInherit(focusedPage.id)}
                      >
                        <RotateCcw size={13} strokeWidth={1.85} aria-hidden="true" />
                        <span>{tp.resetToInheritBtn}</span>
                      </Button>
                    )}
                  </div>

                  <div
                    className={styles.varsList}
                    data-variant-mode={focusedVariantMode}
                  >
                    {focusedVariables.map((varMeta) => {
                      const effectiveRule =
                        focusedVariantMode === 'override'
                          ? (focusedPageConfig?.variables?.[varMeta.key] ?? DEFAULT_VARIABLE_RULE)
                          : (globalVariants[varMeta.key] ?? DEFAULT_VARIABLE_RULE);
                      return (
                        <VariableConfigBlock
                          key={`${focusedPage.id}-${varMeta.key}`}
                          pageId={focusedPage.id}
                          varMeta={varMeta}
                          rule={effectiveRule}
                          catalog={catalog}
                          members={members}
                          orgSnapshot={orgSnapshot}
                          foldSameLabelParentChild={foldSameLabelParentChild}
                          onChange={(nextRule) =>
                            handleUpdatePageVariable(focusedPage, varMeta.key, nextRule)
                          }
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : null
        }
      />
    </div>
  );
}

export default RulePagesStudioTab;
