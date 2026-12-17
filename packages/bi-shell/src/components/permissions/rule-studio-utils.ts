import {
  DEFAULT_FALLBACK_ROLE_ID,
  MAX_DATA_SOURCE_CONDITION_DEPTH,
  isDataSourcePolicyV3,
  parseBooleanToken,
  parseFiniteNumberToken,
  parseIsoDateDayToken,
  type DataSourceConditionGroupV3,
  type DataSourceConditionOperatorV3,
  type DataSourceConditionV3,
  type DataSourceConditionValueSourceV3,
  type DataSourceExpressionGroup,
  type DataSourceLegacyRule,
  type DataSourcePolicyV3,
  type DataSourceRelatedToMeTargetV3,
  type DataSourceRule,
  type DomainPermissionDataSourceFieldMeta,
  type DomainPermissionDataSourceMeta,
  type DomainPermissionPageMeta,
  type DomainPermissionsCatalog,
  type DomainPermissionVariableMeta,
  type OrgDirectorySnapshot,
  type OrgTreeMatchMode,
  type PageAccessConfigV2,
  type PageOrgDynamicMode,
  type PageVariableRuleV2,
  type PageVariantMode,
  type PermissionRoleDefinition,
  type PermissionRuleV2,
  type PermissionRuleV2Input,
  type RuleScopeCombinator,
  type RuleScopeCondition,
  type RuleScopeGroup,
  type UserRoleAssignmentsMap,
  type VariableDynamicBinding,
} from '@local-bi/contracts';
import {
  buildDeptMap,
  getActiveOrgDepartments,
  getDeptAncestors,
} from './org-tree-utils.ts';
import {
  FALLBACK_DS_EXPRESSION_FIELDS,
  buildOrgHierarchyTreeNodes,
  convertDataSourceRuleToPolicyV3,
  createDefaultExpressionGroup,
  expandLookupKeys,
  isDataSourceRuleEnabled,
  isSuperAdminRoleDefinition,
  isUnaryOrgOperator,
  resolveMemberEffectiveRoleIds,
  resolveOrgNodeDisplayLabel,
  type UnifiedPermissionMember,
} from './policy-rules-utils.ts';

export const MAX_SCOPE_GROUP_DEPTH = 3;
export { MAX_DATA_SOURCE_CONDITION_DEPTH };

export interface RuleStudioDraft {
  readonly id?: string;
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly scope: RuleScopeGroup;
  readonly globalVariants: Record<string, PageVariableRuleV2>;
  readonly pageConfigs: Record<string, PageAccessConfigV2>;
  readonly dataSourcePolicies: Record<string, DataSourceRule>;
}

export type RuleStudioTabId = 'scope' | 'pages' | 'dataSources';

export type RuleValidationErrorCode =
  | 'name_required'
  | 'scope_required'
  | 'manual_var_required'
  | 'ds_manual_required'
  | 'ds_expression_invalid';

export type RuleValidationResult =
  | { readonly valid: true }
  | {
      readonly valid: false;
      readonly tab: RuleStudioTabId;
      readonly code: RuleValidationErrorCode;
      readonly pageId?: string;
      readonly varKey?: string;
      readonly dsKey?: string;
    };

export interface SidebarTreePageLeaf {
  readonly kind: 'page';
  readonly page: DomainPermissionPageMeta;
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly alwaysIncluded: boolean;
  readonly derivedDetailPages: readonly DomainPermissionPageMeta[];
}

export interface SidebarTreeParentNode {
  readonly kind: 'parent';
  readonly id: string;
  readonly groupTestId: string;
  readonly label: string;
  readonly children: readonly SidebarTreePageLeaf[];
}

export type SidebarTreeNode = SidebarTreeParentNode | SidebarTreePageLeaf;

export interface SidebarTreeSection {
  readonly id: string;
  readonly groupTestId: string;
  readonly label: string;
  readonly ungrouped: boolean;
  readonly nodes: readonly SidebarTreeNode[];
  readonly configurablePageIds: readonly string[];
}

export type TriStateChecked = boolean | 'indeterminate';

export interface ScopeBadgeChip {
  readonly key: string;
  readonly kind: 'condition' | 'combinator' | 'paren';
  readonly text: string;
  readonly operator?: 'in' | 'not_in';
}

export interface RulePermissionsSummary {
  readonly grantedPagesCount: number;
  readonly totalConfigurablePagesCount: number;
  readonly scopedVarPagesCount: number;
  readonly allowedDataSourcesCount: number;
  readonly totalDataSourcesCount: number;
  readonly isAllPages: boolean;
}

export interface ScopeOrgTreeNode {
  readonly id: string;
  readonly label: string;
  readonly fullLabel: string;
  readonly parentId?: string;
  readonly level: number;
  readonly searchText: string;
}

function normalizeParentGroupTestId(parentId: string): string {
  const stripped = parentId.endsWith('-group')
    ? parentId.slice(0, -'-group'.length)
    : parentId;
  return `page-tree-group-${stripped}`;
}

function isExcludedBasePage(
  page: DomainPermissionPageMeta,
  catalog: DomainPermissionsCatalog,
): boolean {
  return (
    Boolean(page.alwaysIncluded) ||
    (Boolean(catalog.defaultLandingRoute) && page.id === catalog.defaultLandingRoute)
  );
}

export function isDetailDerivedPage(page: DomainPermissionPageMeta): boolean {
  return Boolean(page.derivedFromPages && page.derivedFromPages.length > 0);
}

export function getConfigurableSidebarPages(
  catalog: DomainPermissionsCatalog,
): DomainPermissionPageMeta[] {
  return catalog.pages.filter(
    (page) => !isExcludedBasePage(page, catalog) && !isDetailDerivedPage(page),
  );
}

export function buildSidebarPermissionTree(
  catalog: DomainPermissionsCatalog,
  isZh: boolean,
): SidebarTreeSection[] {
  const visiblePages = catalog.pages.filter(
    (page) => !isExcludedBasePage(page, catalog) && !isDetailDerivedPage(page),
  );
  const detailByParent = new Map<string, DomainPermissionPageMeta[]>();
  for (const page of catalog.pages) {
    for (const parentId of page.derivedFromPages ?? []) {
      const list = detailByParent.get(parentId) ?? [];
      list.push(page);
      detailByParent.set(parentId, list);
    }
  }

  const makeLeaf = (page: DomainPermissionPageMeta): SidebarTreePageLeaf => ({
    kind: 'page',
    page,
    id: page.id,
    label: isZh ? page.label.zh : page.label.en,
    shortLabel: page.shortLabel
      ? isZh
        ? page.shortLabel.zh
        : page.shortLabel.en
      : isZh
        ? page.label.zh
        : page.label.en,
    alwaysIncluded: Boolean(page.alwaysIncluded),
    derivedDetailPages: detailByParent.get(page.id) ?? [],
  });

  const sidebarGroups = catalog.sidebarGroups ?? [];
  const sidebarParents = catalog.sidebarParents ?? [];

  if (sidebarGroups.length === 0) {
    const leaves = visiblePages.map(makeLeaf);
    return [
      {
        id: 'pages',
        groupTestId: 'page-tree-group-pages',
        label: isZh ? '页面' : 'Pages',
        ungrouped: false,
        nodes: leaves,
        configurablePageIds: leaves.filter((l) => !l.alwaysIncluded).map((l) => l.id),
      },
    ];
  }

  const parentsById = new Map(sidebarParents.map((p) => [p.id, p]));
  const sections: SidebarTreeSection[] = [];

  for (const grp of sidebarGroups) {
    const grpPages = visiblePages.filter((page) => page.sidebarGroup === grp.id);
    const nodes: SidebarTreeNode[] = [];
    const emittedParentIds = new Set<string>();

    for (const page of grpPages) {
      if (page.parentNodeId && parentsById.has(page.parentNodeId)) {
        if (emittedParentIds.has(page.parentNodeId)) continue;
        emittedParentIds.add(page.parentNodeId);
        const parentMeta = parentsById.get(page.parentNodeId)!;
        const children = grpPages
          .filter((p) => p.parentNodeId === parentMeta.id)
          .map(makeLeaf);
        nodes.push({
          kind: 'parent',
          id: parentMeta.id,
          groupTestId: normalizeParentGroupTestId(parentMeta.id),
          label: isZh ? parentMeta.label.zh : parentMeta.label.en,
          children,
        });
      } else {
        nodes.push(makeLeaf(page));
      }
    }

    const configurablePageIds = grpPages
      .filter((p) => !isExcludedBasePage(p, catalog))
      .map((p) => p.id);

    if (nodes.length === 0) continue;

    sections.push({
      id: grp.id,
      groupTestId: `page-tree-group-${grp.id}`,
      label: isZh ? grp.label.zh : grp.label.en,
      ungrouped: Boolean(grp.ungrouped),
      nodes,
      configurablePageIds,
    });
  }

  return sections;
}

export function computeTriState(
  configurablePageIds: readonly string[],
  grantedPageIds: ReadonlySet<string>,
): TriStateChecked {
  if (configurablePageIds.length === 0) return false;
  let count = 0;
  for (const id of configurablePageIds) {
    if (grantedPageIds.has(id)) {
      count += 1;
    }
  }
  if (count === 0) return false;
  if (count === configurablePageIds.length) return true;
  return 'indeterminate';
}

export function togglePageInConfigs(
  pageConfigs: Readonly<Record<string, PageAccessConfigV2>>,
  pageId: string,
  granted: boolean,
): Record<string, PageAccessConfigV2> {
  const next: Record<string, PageAccessConfigV2> = { ...pageConfigs };
  if (granted) {
    if (!Object.hasOwn(next, pageId)) {
      next[pageId] = {};
    }
  } else {
    delete next[pageId];
  }
  return next;
}

export function togglePageGroupInConfigs(
  pageConfigs: Readonly<Record<string, PageAccessConfigV2>>,
  pageIds: readonly string[],
  grantAll: boolean,
): Record<string, PageAccessConfigV2> {
  const next: Record<string, PageAccessConfigV2> = { ...pageConfigs };
  for (const pageId of pageIds) {
    if (grantAll) {
      if (!Object.hasOwn(next, pageId)) {
        next[pageId] = {};
      }
    } else {
      delete next[pageId];
    }
  }
  return next;
}

export function getEffectivePageVariantMode(
  config: PageAccessConfigV2 | undefined,
): PageVariantMode {
  if (config?.variantMode === 'override') return 'override';
  if (config?.variantMode === 'inherit') return 'inherit';
  if (config?.variables && Object.keys(config.variables).length > 0) return 'override';
  return 'inherit';
}

export function hasCustomScopedVariables(config: PageAccessConfigV2 | undefined): boolean {
  if (getEffectivePageVariantMode(config) === 'inherit') return false;
  if (!config?.variables) return false;
  return Object.values(config.variables).some(
    (v) => v.mode !== 'all' || v.allowUnfilteredAll === false,
  );
}

function isZeroVariablePageMeta(pageMeta?: DomainPermissionPageMeta): boolean {
  if (!pageMeta) return false;
  if (pageMeta.supportsVariableFilter === false) return true;
  if (
    pageMeta.variableKeys !== undefined &&
    pageMeta.variableKeys.length === 0 &&
    (!pageMeta.headerBindings || pageMeta.headerBindings.length === 0)
  ) {
    return true;
  }
  return false;
}

function getExplicitDeclaredVariableKeys(
  pageMeta?: DomainPermissionPageMeta,
): readonly string[] | undefined {
  if (!pageMeta) return undefined;
  const keys = new Set<string>();
  for (const k of pageMeta.variableKeys ?? []) {
    if (k) keys.add(k);
  }
  for (const hb of pageMeta.headerBindings ?? []) {
    if (hb.variableKey) keys.add(hb.variableKey);
  }
  return keys.size > 0 ? Array.from(keys) : undefined;
}

export function hasEffectiveScopedVariablesForPage(
  config: PageAccessConfigV2 | undefined,
  globalVariants: Readonly<Record<string, PageVariableRuleV2>> | undefined,
  pageMeta?: DomainPermissionPageMeta,
): boolean {
  if (isZeroVariablePageMeta(pageMeta)) return false;
  const explicitKeys = getExplicitDeclaredVariableKeys(pageMeta);
  const mode = getEffectivePageVariantMode(config);
  if (mode === 'override') {
    if (!config?.variables) return false;
    return Object.entries(config.variables).some(
      ([key, v]) =>
        (!explicitKeys || explicitKeys.includes(key)) &&
        (v.mode !== 'all' || v.allowUnfilteredAll === false),
    );
  }
  if (!globalVariants) return false;
  const declaredKeys = explicitKeys ?? Object.keys(globalVariants);
  return declaredKeys.some((key) => {
    const v = globalVariants[key];
    return Boolean(v && (v.mode !== 'all' || v.allowUnfilteredAll === false));
  });
}

export function cloneScopeGroup(group: RuleScopeGroup): RuleScopeGroup {
  return {
    combinator: group.combinator === 'or' ? 'or' : 'and',
    conditions: (group.conditions ?? []).map((cond) => ({
      dimension: cond.dimension,
      operator: cond.operator === 'not_in' ? 'not_in' : 'in',
      values: [...(cond.values ?? [])],
    })),
    groups: (group.groups ?? []).map((child) => cloneScopeGroup(child)),
  };
}

function resolveDynamicOrgTreeModeFromRule(
  rule: Pick<PageVariableRuleV2, 'orgTreeMode' | 'dynamicBinding'>,
): PageOrgDynamicMode {
  if (
    rule.orgTreeMode === 'ancestors_self_and_descendants' ||
    rule.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
    rule.dynamicBinding === 'user.l1Dept'
  ) {
    return 'ancestors_self_and_descendants';
  }
  return 'self_and_descendants';
}

function clonePageVariableRule(
  rule: PageVariableRuleV2,
  varMeta?: DomainPermissionVariableMeta,
): PageVariableRuleV2 {
  if (rule.mode === 'dynamic' && varMeta?.kind === 'org_hierarchy') {
    const orgTreeMode = resolveDynamicOrgTreeModeFromRule(rule);
    return {
      mode: 'dynamic',
      allowUnfilteredAll: false,
      orgTreeMode,
      dynamicBinding:
        orgTreeMode === 'ancestors_self_and_descendants'
          ? 'user.orgAncestorsAndSubtree'
          : 'user.orgSubtree',
    };
  }
  return {
    mode: rule.mode,
    allowUnfilteredAll: rule.allowUnfilteredAll,
    ...(rule.orgTreeMode !== undefined ? { orgTreeMode: rule.orgTreeMode } : {}),
    ...(rule.dynamicBinding !== undefined ? { dynamicBinding: rule.dynamicBinding } : {}),
    ...(rule.manualValues !== undefined ? { manualValues: [...rule.manualValues] } : {}),
  };
}

function clonePageAccessConfig(
  cfg: PageAccessConfigV2 | undefined,
  variableByKey?: ReadonlyMap<string, DomainPermissionVariableMeta>,
): PageAccessConfigV2 {
  const effectiveMode = getEffectivePageVariantMode(cfg);
  if (effectiveMode === 'inherit') {
    return cfg?.variantMode === 'inherit' ? { variantMode: 'inherit' } : {};
  }
  const nextVars: Record<string, PageVariableRuleV2> = {};
  for (const [k, v] of Object.entries(cfg?.variables ?? {})) {
    if (v) {
      nextVars[k] = clonePageVariableRule(v, variableByKey?.get(k));
    }
  }
  return {
    variantMode: 'override',
    ...(Object.keys(nextVars).length > 0 ? { variables: nextVars } : {}),
  };
}

const ALL_ORG_TREE_MATCH_MODES: readonly OrgTreeMatchMode[] = [
  'exact',
  'self_and_descendants',
  'self_and_ancestors',
  'ancestors_self_and_descendants',
];

const VALID_V3_CONDITION_OPERATOR_SET = new Set<string>([
  'eq',
  'neq',
  'in',
  'not_in',
  'contains',
  'not_contains',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_empty',
  'is_not_empty',
  'is_current_user',
  'org_matches_user',
  'org_exact',
  'org_self_and_descendants',
  'org_self_and_ancestors',
  'org_ancestors_self_and_descendants',
]);

const SCALAR_COMPARISON_V3_OPERATORS = new Set<string>(['gt', 'gte', 'lt', 'lte']);

function getImpliedOrgTreeModeForOperator(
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

function getDefaultV3OperatorsForFieldType(
  type: DomainPermissionDataSourceFieldMeta['type'],
): readonly DataSourceConditionOperatorV3[] {
  switch (type) {
    case 'user_id':
      return ['is_current_user', 'eq', 'neq', 'in', 'not_in'];
    case 'org_hierarchy':
      return ['org_matches_user', 'org_exact', 'org_self_and_descendants'];
    case 'enum':
      return ['in', 'not_in', 'eq', 'neq', 'contains', 'not_contains', 'is_empty', 'is_not_empty'];
    case 'number':
      return ['eq', 'neq', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'];
    case 'date':
      return ['eq', 'neq', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'];
    case 'boolean':
      return ['eq', 'neq', 'is_empty', 'is_not_empty'];
    case 'string':
    default:
      return [
        'eq',
        'neq',
        'in',
        'not_in',
        'contains',
        'not_contains',
        'gt',
        'gte',
        'lt',
        'lte',
        'is_empty',
        'is_not_empty',
      ];
  }
}

export function resolveAllowedOrgTreeModesForField(
  fieldMeta?: DomainPermissionDataSourceFieldMeta,
): readonly OrgTreeMatchMode[] {
  const declared = (fieldMeta?.supportedOrgTreeModes ?? []).filter(
    (m): m is OrgTreeMatchMode => ALL_ORG_TREE_MATCH_MODES.includes(m),
  );
  return declared.length > 0 ? declared : ALL_ORG_TREE_MATCH_MODES;
}

export function resolveAllowedV3OperatorsForField(
  fieldMeta: DomainPermissionDataSourceFieldMeta,
): readonly DataSourceConditionOperatorV3[] {
  const allowedByType = getDefaultV3OperatorsForFieldType(fieldMeta.type);
  const allowedByTypeSet = new Set<string>(allowedByType);
  const declared = (fieldMeta.operators ?? []).filter(
    (op): op is DataSourceConditionOperatorV3 =>
      VALID_V3_CONDITION_OPERATOR_SET.has(op) && allowedByTypeSet.has(op),
  );
  const candidates = declared.length > 0 ? declared : allowedByType;
  if (fieldMeta.type === 'org_hierarchy' && fieldMeta.supportedOrgTreeModes?.length) {
    const allowedModes = resolveAllowedOrgTreeModesForField(fieldMeta);
    const modeFiltered = candidates.filter((op) => {
      const implied = getImpliedOrgTreeModeForOperator(op);
      return implied === undefined || allowedModes.includes(implied);
    });
    if (modeFiltered.length > 0) {
      return modeFiltered;
    }
  }
  return candidates;
}

export function createDefaultV3Condition(
  dsMeta: DomainPermissionDataSourceMeta,
  explicitField?: DomainPermissionDataSourceFieldMeta,
): DataSourceConditionV3 {
  const fields =
    dsMeta.fields && dsMeta.fields.length > 0 ? dsMeta.fields : FALLBACK_DS_EXPRESSION_FIELDS;
  const fieldMeta = explicitField ?? fields[0]!;
  const allowedOps = resolveAllowedV3OperatorsForField(fieldMeta);
  const allowedModes = resolveAllowedOrgTreeModesForField(fieldMeta);
  const preferredOrgMode: OrgTreeMatchMode = allowedModes.includes('self_and_descendants')
    ? 'self_and_descendants'
    : allowedModes[0]!;

  let operator: DataSourceConditionOperatorV3;
  switch (fieldMeta.type) {
    case 'user_id':
      operator = allowedOps.includes('is_current_user') ? 'is_current_user' : allowedOps[0]!;
      break;
    case 'org_hierarchy':
      operator = allowedOps.includes('org_matches_user') ? 'org_matches_user' : allowedOps[0]!;
      break;
    case 'enum':
      operator = allowedOps.includes('in') ? 'in' : allowedOps[0]!;
      break;
    case 'boolean':
    case 'string':
    default:
      operator = allowedOps.includes('eq') ? 'eq' : allowedOps[0]!;
      break;
  }

  if (operator === 'is_current_user') {
    return {
      field: fieldMeta.key,
      operator: 'is_current_user',
      valueSource: { kind: 'current_user' },
    };
  }

  if (operator === 'org_matches_user') {
    return {
      field: fieldMeta.key,
      operator: 'org_matches_user',
      orgTreeMode: preferredOrgMode,
      valueSource: {
        kind: 'current_user_org',
        orgTreeMode: preferredOrgMode,
      },
    };
  }

  const impliedOrgMode = getImpliedOrgTreeModeForOperator(operator);
  if (impliedOrgMode !== undefined) {
    return {
      field: fieldMeta.key,
      operator,
      orgTreeMode: impliedOrgMode,
      valueSource: {
        kind: 'literal',
        values: [],
        orgTreeMode: impliedOrgMode,
      },
    };
  }

  if (operator === 'is_empty' || operator === 'is_not_empty') {
    return {
      field: fieldMeta.key,
      operator,
    };
  }

  if (fieldMeta.type === 'enum') {
    return {
      field: fieldMeta.key,
      operator,
      valueSource: {
        kind: 'literal',
        values: fieldMeta.enumOptions?.[0] ? [fieldMeta.enumOptions[0].value] : [],
      },
    };
  }

  if (fieldMeta.type === 'boolean') {
    return {
      field: fieldMeta.key,
      operator,
      valueSource: {
        kind: 'literal',
        values: ['true'],
      },
    };
  }

  return {
    field: fieldMeta.key,
    operator,
    valueSource: {
      kind: 'literal',
      values: [],
    },
  };
}

export function createDefaultV3ConditionGroup(
  dsMeta: DomainPermissionDataSourceMeta,
): DataSourceConditionGroupV3 {
  return {
    combinator: 'and',
    conditions: [createDefaultV3Condition(dsMeta)],
    groups: [],
  };
}

export function createDefaultRelatedToMeTargets(
  dsMeta: DomainPermissionDataSourceMeta,
): DataSourceRelatedToMeTargetV3[] {
  const fields =
    dsMeta.fields && dsMeta.fields.length > 0 ? dsMeta.fields : FALLBACK_DS_EXPRESSION_FIELDS;
  const orgField = fields.find((f) => f.type === 'org_hierarchy');
  if (orgField) {
    const allowedModes = resolveAllowedOrgTreeModesForField(orgField);
    const orgTreeMode: OrgTreeMatchMode = allowedModes.includes('self_and_descendants')
      ? 'self_and_descendants'
      : allowedModes[0]!;
    return [
      {
        kind: 'org_field',
        field: orgField.key,
        orgTreeMode,
      },
    ];
  }
  const userField = fields.find((f) => f.type === 'user_id');
  if (userField) {
    return [
      {
        kind: 'user_field',
        field: userField.key,
      },
    ];
  }
  return [];
}

function normalizeConditionValueSourceV3(
  valueSource: DataSourceConditionValueSourceV3,
): DataSourceConditionValueSourceV3 {
  switch (valueSource.kind) {
    case 'current_user':
      return { kind: 'current_user' };
    case 'current_user_org':
      return {
        kind: 'current_user_org',
        orgTreeMode: valueSource.orgTreeMode,
      };
    case 'user_attribute':
      return {
        kind: 'user_attribute',
        attribute: valueSource.attribute,
        ...(valueSource.orgTreeMode !== undefined ? { orgTreeMode: valueSource.orgTreeMode } : {}),
      };
    case 'literal':
    default:
      return {
        kind: 'literal',
        values: Array.from(
          new Set(
            (valueSource.values ?? []).map((v) => v.trim()).filter((v) => v.length > 0),
          ),
        ),
        ...(valueSource.orgTreeMode !== undefined ? { orgTreeMode: valueSource.orgTreeMode } : {}),
      };
  }
}

export function normalizeDataSourceConditionGroupV3(
  group: DataSourceConditionGroupV3,
): DataSourceConditionGroupV3 {
  const conditions: DataSourceConditionV3[] = (group.conditions ?? []).map((cond) => {
    if (cond.operator === 'is_empty' || cond.operator === 'is_not_empty') {
      return {
        field: cond.field,
        operator: cond.operator,
      };
    }
    return {
      field: cond.field,
      operator: cond.operator,
      ...(cond.orgTreeMode !== undefined ? { orgTreeMode: cond.orgTreeMode } : {}),
      ...(cond.valueSource
        ? { valueSource: normalizeConditionValueSourceV3(cond.valueSource) }
        : {}),
    };
  });
  const groups = (group.groups ?? []).map((sub) => normalizeDataSourceConditionGroupV3(sub));
  return {
    combinator: group.combinator === 'or' ? 'or' : 'and',
    conditions,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

export function createEmptyRuleDraft(catalog: DomainPermissionsCatalog): RuleStudioDraft {
  const dataSourcePolicies: Record<string, DataSourcePolicyV3> = {};
  for (const ds of catalog.dataSources) {
    dataSourcePolicies[ds.key] = {
      enabled: false,
      actions: [],
      recordScope: { kind: 'all' },
    };
  }
  return {
    name: '',
    description: '',
    enabled: true,
    scope: {
      combinator: 'and',
      conditions: [{ dimension: 'role', operator: 'in', values: [] }],
      groups: [],
    },
    globalVariants: {},
    pageConfigs: {},
    dataSourcePolicies,
  };
}

export function cloneRuleToDraft(
  rule: PermissionRuleV2,
  catalog: DomainPermissionsCatalog,
): RuleStudioDraft {
  const configurablePages = getConfigurableSidebarPages(catalog);
  const configurableIdSet = new Set(configurablePages.map((p) => p.id));
  const variableByKey = new Map<string, DomainPermissionVariableMeta>(
    (catalog.variables ?? []).map((v) => [v.key, v]),
  );

  const globalVariants: Record<string, PageVariableRuleV2> = {};
  for (const [varKey, varRule] of Object.entries(rule.globalVariants ?? {})) {
    if (varRule && (variableByKey.size === 0 || variableByKey.has(varKey))) {
      globalVariants[varKey] = clonePageVariableRule(varRule, variableByKey.get(varKey));
    }
  }

  const pageConfigs: Record<string, PageAccessConfigV2> = {};
  const hasWildcard = Object.hasOwn(rule.pageConfigs ?? {}, '*');
  if (hasWildcard) {
    const wildcardCfg = rule.pageConfigs['*'];
    for (const page of configurablePages) {
      const specific = rule.pageConfigs[page.id];
      pageConfigs[page.id] = clonePageAccessConfig(specific ?? wildcardCfg, variableByKey);
    }
  } else {
    for (const [pageId, cfg] of Object.entries(rule.pageConfigs ?? {})) {
      if (configurableIdSet.has(pageId)) {
        pageConfigs[pageId] = clonePageAccessConfig(cfg, variableByKey);
      }
    }
  }

  const dataSourcePolicies: Record<string, DataSourcePolicyV3> = {};
  for (const ds of catalog.dataSources) {
    const existing = rule.dataSourcePolicies?.[ds.key];
    dataSourcePolicies[ds.key] = convertDataSourceRuleToPolicyV3(existing, ds, catalog);
  }

  return {
    id: rule.id,
    name: rule.name,
    description: '',
    enabled: rule.enabled,
    scope: cloneScopeGroup(rule.scope),
    globalVariants,
    pageConfigs,
    dataSourcePolicies,
  };
}

function normalizeScopeGroupForSave(group: RuleScopeGroup): RuleScopeGroup {
  const conditions: RuleScopeCondition[] = (group.conditions ?? []).map((cond) => ({
    dimension: cond.dimension,
    operator: cond.operator === 'not_in' ? 'not_in' : 'in',
    values: Array.from(
      new Set((cond.values ?? []).map((v) => v.trim()).filter((v) => v.length > 0)),
    ),
  }));
  const groups = (group.groups ?? []).map((child) => normalizeScopeGroupForSave(child));
  return {
    combinator: group.combinator === 'or' ? 'or' : 'and',
    conditions,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

function normalizeExpressionGroupForSave(
  group: DataSourceExpressionGroup,
): DataSourceExpressionGroup {
  return {
    combinator: group.combinator === 'any' ? 'any' : 'all',
    conditions: group.conditions.map((cond) => ({
      field: cond.field,
      operator: cond.operator,
      ...(cond.valueSource
        ? {
            valueSource:
              cond.valueSource.kind === 'literal'
                ? {
                    kind: 'literal' as const,
                    values: cond.valueSource.values
                      .map((v) => v.trim())
                      .filter((v) => v.length > 0),
                  }
                : { kind: 'user_attribute' as const, attribute: cond.valueSource.attribute },
          }
        : {}),
    })),
  };
}

function normalizePageVariableRuleForSave(
  varRule: PageVariableRuleV2,
  varMeta?: DomainPermissionVariableMeta,
): PageVariableRuleV2 {
  if (varRule.mode === 'all') {
    return {
      mode: 'all',
      allowUnfilteredAll: true,
    };
  }
  if (varRule.mode === 'dynamic') {
    if (varMeta?.kind === 'org_hierarchy') {
      const orgTreeMode = resolveDynamicOrgTreeModeFromRule(varRule);
      return {
        mode: 'dynamic',
        allowUnfilteredAll: false,
        orgTreeMode,
        dynamicBinding:
          orgTreeMode === 'ancestors_self_and_descendants'
            ? 'user.orgAncestorsAndSubtree'
            : 'user.orgSubtree',
      };
    }
    return {
      mode: 'dynamic',
      allowUnfilteredAll: Boolean(varRule.allowUnfilteredAll),
      ...(varRule.dynamicBinding ? { dynamicBinding: varRule.dynamicBinding } : {}),
    };
  }
  const cleanedValues = Array.from(
    new Set((varRule.manualValues ?? []).map((v) => v.trim()).filter((v) => v.length > 0)),
  );
  return {
    mode: 'manual',
    allowUnfilteredAll: Boolean(varRule.allowUnfilteredAll),
    manualValues: cleanedValues,
  };
}

export function buildRuleInputFromDraft(
  draft: RuleStudioDraft,
  catalog: DomainPermissionsCatalog,
): PermissionRuleV2Input {
  const configurablePages = getConfigurableSidebarPages(catalog);
  const configurableById = new Map<string, DomainPermissionPageMeta>(
    configurablePages.map((p) => [p.id, p]),
  );
  const variableByKey = new Map<string, DomainPermissionVariableMeta>(
    (catalog.variables ?? []).map((v) => [v.key, v]),
  );

  const normalizedGlobalVariants: Record<string, PageVariableRuleV2> = {};
  for (const [varKey, varRule] of Object.entries(draft.globalVariants ?? {})) {
    if (!varRule) continue;
    const varMeta = variableByKey.get(varKey);
    if (variableByKey.size > 0 && !varMeta) continue;
    normalizedGlobalVariants[varKey] = normalizePageVariableRuleForSave(varRule, varMeta);
  }

  const pageConfigs: Record<string, PageAccessConfigV2> = {};

  for (const [pageId, cfg] of Object.entries(draft.pageConfigs)) {
    const pageMeta = configurableById.get(pageId);
    if (!pageMeta) continue;
    if (pageMeta.supportsVariableFilter === false) {
      pageConfigs[pageId] = {};
      continue;
    }
    const effectiveMode = getEffectivePageVariantMode(cfg);
    if (effectiveMode === 'inherit') {
      pageConfigs[pageId] =
        Object.keys(normalizedGlobalVariants).length > 0 || cfg.variantMode === 'inherit'
          ? { variantMode: 'inherit' }
          : {};
      continue;
    }
    const allowedVarKeys = new Set<string>(pageMeta.variableKeys ?? []);
    const normalizedVars: Record<string, PageVariableRuleV2> = {};
    for (const [varKey, varRule] of Object.entries(cfg.variables ?? {})) {
      if (!varRule) continue;
      if (allowedVarKeys.size > 0 && !allowedVarKeys.has(varKey)) continue;
      normalizedVars[varKey] = normalizePageVariableRuleForSave(varRule, variableByKey.get(varKey));
    }
    const hasNormalizedVars = Object.keys(normalizedVars).length > 0;
    const hasGlobalVariants = Object.keys(normalizedGlobalVariants).length > 0;
    pageConfigs[pageId] = {
      ...(hasGlobalVariants || !hasNormalizedVars ? { variantMode: 'override' as const } : {}),
      ...(hasNormalizedVars ? { variables: normalizedVars } : {}),
    };
  }

  const dataSourcePolicies: Record<string, DataSourcePolicyV3> = {};
  for (const ds of catalog.dataSources) {
    const rawRule = draft.dataSourcePolicies[ds.key];
    let converted: DataSourcePolicyV3;
    if (isDataSourcePolicyV3(rawRule)) {
      converted = convertDataSourceRuleToPolicyV3(rawRule, ds, catalog);
    } else {
      const legacyRule: DataSourceLegacyRule = rawRule ?? { mode: 'denied' };
      const normalizedLegacy: DataSourceLegacyRule =
        legacyRule.mode === 'expression'
          ? {
              mode: 'expression',
              expression: normalizeExpressionGroupForSave(
                legacyRule.expression ?? createDefaultExpressionGroup(ds, catalog),
              ),
            }
          : legacyRule;
      converted = convertDataSourceRuleToPolicyV3(normalizedLegacy, ds, catalog);
    }

    let normalizedPolicy: DataSourcePolicyV3 =
      converted.recordScope.kind === 'conditions'
        ? {
            ...converted,
            recordScope: {
              kind: 'conditions',
              conditionGroup: normalizeDataSourceConditionGroupV3(
                converted.recordScope.conditionGroup,
              ),
            },
          }
        : converted;

    if (!normalizedPolicy.enabled) {
      const scope = normalizedPolicy.recordScope;
      const scopeIsValid =
        scope.kind === 'all' ||
        (scope.kind === 'related_to_me'
          ? scope.targets.length > 0 && scope.targets.every((t) => Boolean(t.field?.trim()))
          : validateConditionGroupV3Recursive(scope.conditionGroup, 1, ds));
      if (!scopeIsValid) {
        normalizedPolicy = {
          ...normalizedPolicy,
          recordScope: { kind: 'all' },
        };
      }
    }

    dataSourcePolicies[ds.key] = normalizedPolicy;
  }

  const trimmedDescription = draft.description.trim();

  return {
    ...(draft.id ? { id: draft.id } : {}),
    name: draft.name.trim(),
    ...(trimmedDescription ? { description: trimmedDescription } : {}),
    enabled: draft.enabled,
    scope: normalizeScopeGroupForSave(draft.scope),
    ...(Object.keys(normalizedGlobalVariants).length > 0
      ? { globalVariants: normalizedGlobalVariants }
      : {}),
    pageConfigs,
    dataSourcePolicies,
  };
}

function validateScopeGroupRecursive(group: RuleScopeGroup, depth: number): boolean {
  if (depth > MAX_SCOPE_GROUP_DEPTH) return false;
  const conditions = group.conditions ?? [];
  const subGroups = group.groups ?? [];
  if (conditions.length === 0 && subGroups.length === 0) {
    return false;
  }
  for (const cond of conditions) {
    const nonEmpty = (cond.values ?? []).some((v) => v.trim().length > 0);
    if (!nonEmpty) return false;
  }
  for (const sub of subGroups) {
    if (!validateScopeGroupRecursive(sub, depth + 1)) {
      return false;
    }
  }
  return true;
}

function validateConditionGroupV3Recursive(
  group: DataSourceConditionGroupV3,
  depth: number,
  dsMeta?: DomainPermissionDataSourceMeta,
): boolean {
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH) return false;
  const conditions = group.conditions ?? [];
  const subGroups = group.groups ?? [];
  if (conditions.length === 0 && subGroups.length === 0) {
    return false;
  }
  const dsFields = dsMeta?.fields ?? [];
  for (const cond of conditions) {
    if (!cond.field?.trim()) return false;
    const fieldMeta =
      dsFields.length > 0
        ? dsFields.find(
            (f) => f.key === cond.field || Boolean(f.legacyKeys?.includes(cond.field)),
          )
        : undefined;
    if (dsFields.length > 0) {
      if (!fieldMeta) return false;
      const allowedOps = resolveAllowedV3OperatorsForField(fieldMeta);
      if (!allowedOps.includes(cond.operator)) {
        return false;
      }
    }
    if (
      cond.operator === 'is_empty' ||
      cond.operator === 'is_not_empty' ||
      cond.operator === 'is_current_user' ||
      cond.operator === 'org_matches_user' ||
      cond.valueSource?.kind === 'current_user' ||
      cond.valueSource?.kind === 'current_user_org'
    ) {
      continue;
    }
    if (!cond.valueSource) {
      return false;
    }
    if (cond.valueSource.kind === 'literal') {
      const trimmedValues = (cond.valueSource.values ?? [])
        .map((v) => v.trim())
        .filter((v) => v.length > 0);
      if (trimmedValues.length === 0) return false;
      if (SCALAR_COMPARISON_V3_OPERATORS.has(cond.operator) && trimmedValues.length !== 1) {
        return false;
      }
      if (fieldMeta?.type === 'number') {
        if (!trimmedValues.every((v) => parseFiniteNumberToken(v) !== null)) {
          return false;
        }
      } else if (fieldMeta?.type === 'date') {
        if (!trimmedValues.every((v) => parseIsoDateDayToken(v) !== null)) {
          return false;
        }
      } else if (fieldMeta?.type === 'boolean') {
        if (!trimmedValues.every((v) => parseBooleanToken(v) !== null)) {
          return false;
        }
      }
    } else if (cond.valueSource.kind === 'user_attribute') {
      if (!cond.valueSource.attribute?.trim()) return false;
    }
  }
  for (const sub of subGroups) {
    if (!validateConditionGroupV3Recursive(sub, depth + 1, dsMeta)) {
      return false;
    }
  }
  return true;
}

export function validateRuleDraft(
  draft: RuleStudioDraft,
  catalog: DomainPermissionsCatalog,
): RuleValidationResult {
  if (!draft.name.trim()) {
    return { valid: false, tab: 'scope', code: 'name_required' };
  }

  if (!validateScopeGroupRecursive(draft.scope, 1)) {
    return { valid: false, tab: 'scope', code: 'scope_required' };
  }

  for (const [varKey, varRule] of Object.entries(draft.globalVariants ?? {})) {
    if (!varRule) continue;
    if (varRule.mode === 'manual') {
      const hasValues = (varRule.manualValues ?? []).some((v) => v.trim().length > 0);
      if (!hasValues) {
        return {
          valid: false,
          tab: 'pages',
          code: 'manual_var_required',
          varKey,
        };
      }
    }
    if (varRule.mode === 'dynamic' && !varRule.dynamicBinding && !varRule.orgTreeMode) {
      return {
        valid: false,
        tab: 'pages',
        code: 'manual_var_required',
        varKey,
      };
    }
  }

  for (const [pageId, cfg] of Object.entries(draft.pageConfigs)) {
    if (getEffectivePageVariantMode(cfg) === 'inherit') continue;
    for (const [varKey, varRule] of Object.entries(cfg.variables ?? {})) {
      if (!varRule) continue;
      if (varRule.mode === 'manual') {
        const hasValues = (varRule.manualValues ?? []).some((v) => v.trim().length > 0);
        if (!hasValues) {
          return {
            valid: false,
            tab: 'pages',
            code: 'manual_var_required',
            pageId,
            varKey,
          };
        }
      }
      if (varRule.mode === 'dynamic' && !varRule.dynamicBinding && !varRule.orgTreeMode) {
        return {
          valid: false,
          tab: 'pages',
          code: 'manual_var_required',
          pageId,
          varKey,
        };
      }
    }
  }

  for (const ds of catalog.dataSources) {
    const rawDsRule = draft.dataSourcePolicies[ds.key];
    if (!rawDsRule) continue;
    if (isDataSourcePolicyV3(rawDsRule)) {
      if (!rawDsRule.enabled) continue;
      if (rawDsRule.recordScope.kind === 'related_to_me') {
        if (
          rawDsRule.recordScope.targets.length === 0 ||
          rawDsRule.recordScope.targets.some((t) => !t.field?.trim())
        ) {
          return {
            valid: false,
            tab: 'dataSources',
            code: 'ds_expression_invalid',
            dsKey: ds.key,
          };
        }
      } else if (rawDsRule.recordScope.kind === 'conditions') {
        if (!validateConditionGroupV3Recursive(rawDsRule.recordScope.conditionGroup, 1, ds)) {
          return {
            valid: false,
            tab: 'dataSources',
            code: 'ds_expression_invalid',
            dsKey: ds.key,
          };
        }
      }
      continue;
    }
    const dsRule = rawDsRule;
    if (dsRule.mode === 'manual') {
      const hasNodes = (dsRule.manualValues ?? []).some((v) => v.trim().length > 0);
      if (!hasNodes) {
        return { valid: false, tab: 'dataSources', code: 'ds_manual_required', dsKey: ds.key };
      }
    } else if (dsRule.mode === 'expression') {
      const expr = dsRule.expression;
      if (!expr || expr.conditions.length === 0) {
        return { valid: false, tab: 'dataSources', code: 'ds_expression_invalid', dsKey: ds.key };
      }
      for (const cond of expr.conditions) {
        if (isUnaryOrgOperator(cond.operator)) continue;
        if (!cond.valueSource) {
          return {
            valid: false,
            tab: 'dataSources',
            code: 'ds_expression_invalid',
            dsKey: ds.key,
          };
        }
        if (
          cond.valueSource.kind === 'literal' &&
          !cond.valueSource.values.some((v) => v.trim().length > 0)
        ) {
          return {
            valid: false,
            tab: 'dataSources',
            code: 'ds_expression_invalid',
            dsKey: ds.key,
          };
        }
      }
    }
  }

  return { valid: true };
}

export function countScopeConditions(group: RuleScopeGroup): number {
  let total = group.conditions?.length ?? 0;
  for (const sub of group.groups ?? []) {
    total += countScopeConditions(sub);
  }
  return total;
}

export interface BuildScopeOrgTreeOptions {
  readonly foldSameLabelParentChild?: boolean;
}

export function buildScopeOrgTreeNodes(
  catalog: DomainPermissionsCatalog,
  orgSnapshot: OrgDirectorySnapshot | null,
  isZh: boolean,
  options?: BuildScopeOrgTreeOptions,
): ScopeOrgTreeNode[] {
  const foldSameLabelParentChild = options?.foldSameLabelParentChild ?? true;
  const catalogNodes = buildOrgHierarchyTreeNodes(catalog, isZh);
  const tokenToCatalogKey = new Map<string, string>();
  const registerToken = (token: string | undefined, key: string) => {
    const norm = token?.trim().toLowerCase();
    if (norm && !tokenToCatalogKey.has(norm)) {
      tokenToCatalogKey.set(norm, key);
    }
  };

  const nodes: ScopeOrgTreeNode[] = catalogNodes.map((n) => {
    registerToken(n.key, n.key);
    registerToken(n.canonicalId, n.key);
    registerToken(n.label, n.key);
    registerToken(n.fullLabel, n.key);
    for (const a of n.aliases) {
      registerToken(a, n.key);
    }
    const searchTokens = Array.from(
      new Set([n.key, n.canonicalId, n.label, n.fullLabel, ...n.aliases].filter(Boolean)),
    );
    return {
      id: n.key,
      label: n.label,
      fullLabel: n.fullLabel,
      ...(n.parentKey ? { parentId: n.parentKey } : {}),
      level: n.level,
      searchText: searchTokens.join(' ').toLowerCase(),
    };
  });

  const activeDepts = getActiveOrgDepartments(orgSnapshot?.departments ?? []);
  const deptById = buildDeptMap(activeDepts);
  const resolveMappedCatalogKey = (deptId: string | null | undefined): string | undefined => {
    if (!deptId) return undefined;
    const dept = deptById.get(deptId);
    const candidates = dept
      ? [dept.deptId, dept.externalId, dept.name]
      : [deptId];
    for (const c of candidates) {
      const norm = c?.trim().toLowerCase();
      if (norm && tokenToCatalogKey.has(norm)) {
        return tokenToCatalogKey.get(norm);
      }
    }
    return undefined;
  };

  for (const dept of activeDepts) {
    const tokens = [dept.deptId, dept.externalId, dept.name]
      .map((s) => s?.trim().toLowerCase() ?? '')
      .filter(Boolean);
    if (tokens.some((t) => tokenToCatalogKey.has(t))) {
      continue;
    }
    const ancestors = getDeptAncestors(dept.deptId, deptById);
    const fullLabel =
      ancestors.length > 0
        ? [...ancestors.map((a) => a.name), dept.name].join(' - ')
        : dept.name;
    const mappedParentKey = resolveMappedCatalogKey(dept.parentDeptId);
    const parentId =
      mappedParentKey ??
      (dept.parentDeptId && deptById.has(dept.parentDeptId) ? dept.parentDeptId : undefined);
    const searchTokens = Array.from(
      new Set([dept.deptId, dept.externalId ?? '', dept.name, fullLabel].filter(Boolean)),
    );
    nodes.push({
      id: dept.deptId,
      label: dept.name,
      fullLabel,
      ...(parentId ? { parentId } : {}),
      level: ancestors.length + 1,
      searchText: searchTokens.join(' ').toLowerCase(),
    });
  }

  if (!foldSameLabelParentChild) {
    return nodes;
  }

  const nodeById = new Map<string, ScopeOrgTreeNode>(nodes.map((n) => [n.id, n]));
  const foldedParentById = new Map<string, string>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const parent = nodeById.get(node.parentId);
    if (
      parent &&
      node.label.trim().length > 0 &&
      node.label.trim().toLowerCase() === parent.label.trim().toLowerCase()
    ) {
      foldedParentById.set(node.id, parent.id);
    }
  }
  if (foldedParentById.size === 0) {
    return nodes;
  }

  const resolveUnfoldedParent = (rawParentId: string | undefined): string | undefined => {
    let cur = rawParentId;
    const seen = new Set<string>();
    while (cur && foldedParentById.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = foldedParentById.get(cur);
    }
    return cur;
  };

  const survivingNodes = nodes
    .filter((node) => !foldedParentById.has(node.id))
    .map((node) => {
      const nextParent = resolveUnfoldedParent(node.parentId);
      if (nextParent === node.parentId) {
        return node;
      }
      const { parentId: _prevParent, ...rest } = node;
      return {
        ...rest,
        ...(nextParent ? { parentId: nextParent } : {}),
      };
    });

  const survivingById = new Map<string, ScopeOrgTreeNode>();
  for (const node of survivingNodes) {
    survivingById.set(node.id, node);
  }

  const levelCache = new Map<string, number>();
  const getPostFoldLevel = (id: string, visiting = new Set<string>()): number => {
    const cached = levelCache.get(id);
    if (cached !== undefined) return cached;
    const node = survivingById.get(id);
    if (!node) return 1;
    if (!node.parentId || !survivingById.has(node.parentId) || visiting.has(id)) {
      levelCache.set(id, 1);
      return 1;
    }
    visiting.add(id);
    const computed = 1 + getPostFoldLevel(node.parentId, visiting);
    visiting.delete(id);
    levelCache.set(id, computed);
    return computed;
  };

  const collapseAdjacentPathSegments = (rawPath: string): string => {
    const parts = rawPath.split(' / ').map((seg) => seg.trim()).filter(Boolean);
    if (parts.length <= 1) return rawPath;
    const deduped: string[] = [];
    for (const part of parts) {
      const prev = deduped[deduped.length - 1];
      if (!prev || prev.toLowerCase() !== part.toLowerCase()) {
        deduped.push(part);
      }
    }
    return deduped.join(' / ');
  };

  const hasFoldedAncestor = (rawParentId: string | undefined): boolean => {
    let cur = rawParentId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (foldedParentById.has(cur)) return true;
      cur = nodeById.get(cur)?.parentId;
    }
    return false;
  };

  return survivingNodes.map((node) => {
    const nextLevel = getPostFoldLevel(node.id);
    const originalNode = nodeById.get(node.id);
    const foldedAbove = hasFoldedAncestor(originalNode?.parentId);
    const nextFullLabel =
      foldedAbove && node.fullLabel
        ? collapseAdjacentPathSegments(node.fullLabel)
        : node.fullLabel;
    if (nextLevel === node.level && nextFullLabel === node.fullLabel) {
      return node;
    }
    return {
      ...node,
      level: nextLevel,
      ...(nextFullLabel !== undefined ? { fullLabel: nextFullLabel } : {}),
    };
  });
}

function buildOrgTokenResolver(
  catalog: DomainPermissionsCatalog,
  orgSnapshot: OrgDirectorySnapshot | null,
) {
  const activeDepts = getActiveOrgDepartments(orgSnapshot?.departments ?? []);
  const deptById = buildDeptMap(activeDepts);
  const catalogNodes = buildOrgHierarchyTreeNodes(catalog, true);

  const parentByKey = new Map<string, string>();
  const keysByToken = new Map<string, Set<string>>();

  const registerToken = (token: string | undefined, canonicalKey: string) => {
    const norm = token?.trim().toLowerCase();
    if (!norm) return;
    const set = keysByToken.get(norm) ?? new Set<string>();
    set.add(canonicalKey);
    keysByToken.set(norm, set);
  };

  for (const node of catalogNodes) {
    if (node.parentKey) {
      parentByKey.set(node.key, node.parentKey);
    }
    registerToken(node.key, node.key);
    registerToken(node.canonicalId, node.key);
    registerToken(node.label, node.key);
    registerToken(node.fullLabel, node.key);
    for (const a of node.aliases) {
      registerToken(a, node.key);
    }
  }

  const expandOrgTokens = (rawTokens: readonly string[]): Set<string> => {
    const result = new Set<string>();
    const addKeyAndAncestors = (key: string) => {
      let curr: string | undefined = key;
      const visited = new Set<string>();
      while (curr && !visited.has(curr)) {
        visited.add(curr);
        result.add(curr.toLowerCase());
        curr = parentByKey.get(curr);
      }
    };

    for (const raw of rawTokens) {
      const trimmed = raw?.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      result.add(lower);

      const mappedKeys = keysByToken.get(lower);
      if (mappedKeys) {
        for (const k of mappedKeys) addKeyAndAncestors(k);
      }

      const orgDept = deptById.get(trimmed);
      if (orgDept) {
        result.add(orgDept.deptId.toLowerCase());
        if (orgDept.externalId) result.add(orgDept.externalId.toLowerCase());
        if (orgDept.name) {
          result.add(orgDept.name.toLowerCase());
          const byName = keysByToken.get(orgDept.name.toLowerCase());
          if (byName) {
            for (const k of byName) addKeyAndAncestors(k);
          }
        }
        for (const anc of getDeptAncestors(orgDept.deptId, deptById)) {
          result.add(anc.deptId.toLowerCase());
          if (anc.externalId) result.add(anc.externalId.toLowerCase());
          if (anc.name) {
            result.add(anc.name.toLowerCase());
            const ancMapped = keysByToken.get(anc.name.toLowerCase());
            if (ancMapped) {
              for (const k of ancMapped) addKeyAndAncestors(k);
            }
          }
        }
      }
    }
    return result;
  };

  // Same-node alias resolver for condition targets: NEVER walks upward to L1 ancestors,
  // so targeting an L2 org_unit (e.g. 'china::east') never widens to match the entire L1 tree.
  const resolveTargetOrgTokens = (rawTokens: readonly string[]): Set<string> => {
    const result = new Set<string>();
    for (const raw of rawTokens) {
      const trimmed = raw?.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      result.add(lower);

      const mappedKeys = keysByToken.get(lower);
      if (mappedKeys) {
        for (const k of mappedKeys) result.add(k.toLowerCase());
      }

      const orgDept = deptById.get(trimmed);
      if (orgDept) {
        result.add(orgDept.deptId.toLowerCase());
        if (orgDept.externalId) result.add(orgDept.externalId.toLowerCase());
        if (orgDept.name) {
          result.add(orgDept.name.toLowerCase());
          const byName = keysByToken.get(orgDept.name.toLowerCase());
          if (byName) {
            for (const k of byName) result.add(k.toLowerCase());
          }
        }
      }
    }
    return result;
  };

  return { expandOrgTokens, resolveTargetOrgTokens };
}

export interface ScopeMatchPreviewContext {
  readonly roles: readonly PermissionRoleDefinition[];
  readonly userRoleAssignments: UserRoleAssignmentsMap;
  readonly catalog: DomainPermissionsCatalog;
  readonly orgSnapshot: OrgDirectorySnapshot | null;
}

export function countMatchedAuthorizedMembers(
  scope: RuleScopeGroup,
  authorizedNonSuperAdminMembers: readonly UnifiedPermissionMember[],
  ctx: ScopeMatchPreviewContext,
): number {
  const { expandOrgTokens, resolveTargetOrgTokens } = buildOrgTokenResolver(
    ctx.catalog,
    ctx.orgSnapshot,
  );

  const matchesCondition = (
    member: UnifiedPermissionMember,
    cond: RuleScopeCondition,
  ): boolean => {
    const cleanedValues = (cond.values ?? []).map((v) => v.trim()).filter(Boolean);
    if (cleanedValues.length === 0) return false;

    let hit = false;
    if (cond.dimension === 'role') {
      const effectiveRoles = resolveMemberEffectiveRoleIds(
        member,
        ctx.userRoleAssignments,
        ctx.roles,
      );
      const targetSet = new Set(cleanedValues);
      hit = effectiveRoles.some((r) => targetSet.has(r));
    } else if (cond.dimension === 'user') {
      const memberKeys = new Set<string>();
      for (const raw of [member.userId, ...member.candidateKeys]) {
        for (const exp of expandLookupKeys(raw)) {
          memberKeys.add(exp.toLowerCase());
        }
      }
      if (member.email?.trim()) {
        memberKeys.add(member.email.trim().toLowerCase());
      }
      hit = cleanedValues.some((val) =>
        expandLookupKeys(val).some((exp) => memberKeys.has(exp.toLowerCase())),
      );
    } else if (cond.dimension === 'org_unit') {
      const memberOrgRaw: string[] = [];
      if (member.deptId) memberOrgRaw.push(member.deptId);
      for (const d of member.deptIds ?? []) memberOrgRaw.push(d);
      for (const a of member.ancestorDeptIds ?? []) memberOrgRaw.push(a);
      if (member.deptLabel) {
        memberOrgRaw.push(member.deptLabel);
        for (const seg of member.deptLabel.split('/').map((s) => s.trim())) {
          if (seg) memberOrgRaw.push(seg);
        }
      }
      const memberTokens = expandOrgTokens(memberOrgRaw);
      const targetTokens = resolveTargetOrgTokens(cleanedValues);
      hit = Array.from(targetTokens).some((t) => memberTokens.has(t));
    }

    return cond.operator === 'not_in' ? !hit : hit;
  };

  const evaluateGroup = (
    member: UnifiedPermissionMember,
    group: RuleScopeGroup,
    depth: number,
  ): boolean => {
    if (depth > MAX_SCOPE_GROUP_DEPTH) return false;
    const conditions = group.conditions ?? [];
    const subGroups = group.groups ?? [];
    if (conditions.length === 0 && subGroups.length === 0) return false;

    const results: boolean[] = [
      ...conditions.map((c) => matchesCondition(member, c)),
      ...subGroups.map((g) => evaluateGroup(member, g, depth + 1)),
    ];
    return group.combinator === 'or'
      ? results.some(Boolean)
      : results.every(Boolean);
  };

  let count = 0;
  for (const member of authorizedNonSuperAdminMembers) {
    if (evaluateGroup(member, scope, 1)) {
      count += 1;
    }
  }
  return count;
}

export function formatScopeBadgeItems(
  scope: RuleScopeGroup,
  ctx: {
    readonly roles: readonly PermissionRoleDefinition[];
    readonly members: readonly UnifiedPermissionMember[];
    readonly catalog: DomainPermissionsCatalog;
    readonly orgSnapshot: OrgDirectorySnapshot | null;
    readonly isZh: boolean;
    readonly maskName: (name: string) => string;
  },
): ScopeBadgeChip[] {
  const roleNameById = new Map<string, string>();
  roleNameById.set(DEFAULT_FALLBACK_ROLE_ID, ctx.isZh ? '成员' : 'Member');
  for (const role of ctx.roles) {
    if (isSuperAdminRoleDefinition(role)) continue;
    const isBuiltin = Boolean(role.isBuiltin || role.id === DEFAULT_FALLBACK_ROLE_ID);
    roleNameById.set(role.id, isBuiltin ? (ctx.isZh ? '成员' : 'Member') : role.name);
  }

  const memberNameByKey = new Map<string, string>();
  for (const m of ctx.members) {
    const masked = ctx.maskName(m.displayName);
    for (const k of [m.userId, ...m.candidateKeys]) {
      for (const exp of expandLookupKeys(k)) {
        memberNameByKey.set(exp.toLowerCase(), masked);
      }
    }
    if (m.email) {
      memberNameByKey.set(m.email.toLowerCase(), masked);
    }
  }

  const formatCondition = (cond: RuleScopeCondition): string => {
    const dimLabel =
      cond.dimension === 'role'
        ? ctx.isZh
          ? '角色'
          : 'Role'
        : cond.dimension === 'user'
          ? ctx.isZh
            ? '用户'
            : 'User'
          : ctx.isZh
            ? '组织'
            : 'Org';
    const opSymbol = cond.operator === 'not_in' ? '∉' : '∈';

    const valueLabels = cond.values.slice(0, 2).map((val) => {
      if (cond.dimension === 'role') {
        return roleNameById.get(val) ?? val;
      }
      if (cond.dimension === 'user') {
        return memberNameByKey.get(val.toLowerCase()) ?? ctx.maskName(val);
      }
      return resolveOrgNodeDisplayLabel(val, ctx.catalog, ctx.orgSnapshot, ctx.isZh, false);
    });
    const extra = cond.values.length > 2 ? ` +${cond.values.length - 2}` : '';
    const joined = valueLabels.length > 0 ? `${valueLabels.join('、')}${extra}` : '∅';
    return `${dimLabel} ${opSymbol} ${joined}`;
  };

  const out: ScopeBadgeChip[] = [];
  let seq = 0;

  const walk = (group: RuleScopeGroup, isNested: boolean) => {
    const items: Array<{ kind: 'cond'; cond: RuleScopeCondition } | { kind: 'group'; group: RuleScopeGroup }> = [
      ...(group.conditions ?? []).map((cond) => ({ kind: 'cond' as const, cond })),
      ...(group.groups ?? []).map((sub) => ({ kind: 'group' as const, group: sub })),
    ];
    if (items.length === 0) return;

    if (isNested && items.length > 1) {
      out.push({ key: `p-open-${seq++}`, kind: 'paren', text: '(' });
    }
    items.forEach((item, idx) => {
      if (idx > 0) {
        out.push({
          key: `comb-${seq++}`,
          kind: 'combinator',
          text: group.combinator === 'or' ? 'OR' : 'AND',
        });
      }
      if (item.kind === 'cond') {
        out.push({
          key: `cond-${seq++}`,
          kind: 'condition',
          text: formatCondition(item.cond),
          operator: item.cond.operator,
        });
      } else {
        walk(item.group, true);
      }
    });
    if (isNested && items.length > 1) {
      out.push({ key: `p-close-${seq++}`, kind: 'paren', text: ')' });
    }
  };

  walk(scope, false);
  return out;
}

export function summarizeRulePermissions(
  rule: PermissionRuleV2,
  catalog: DomainPermissionsCatalog,
): RulePermissionsSummary {
  const configurablePages = getConfigurableSidebarPages(catalog);
  const configurableIds = new Set(configurablePages.map((p) => p.id));
  const hasWildcard = Object.hasOwn(rule.pageConfigs ?? {}, '*');

  let grantedPagesCount = 0;
  let scopedVarPagesCount = 0;

  const configurableById = new Map(configurablePages.map((p) => [p.id, p]));
  if (hasWildcard) {
    grantedPagesCount = configurablePages.length;
    const wildcardConfig = rule.pageConfigs['*'];
    for (const page of configurablePages) {
      const specific = rule.pageConfigs[page.id];
      if (hasEffectiveScopedVariablesForPage(specific ?? wildcardConfig, rule.globalVariants, page)) {
        scopedVarPagesCount += 1;
      }
    }
  } else {
    for (const [pageId, cfg] of Object.entries(rule.pageConfigs ?? {})) {
      if (!configurableIds.has(pageId)) continue;
      grantedPagesCount += 1;
      if (hasEffectiveScopedVariablesForPage(cfg, rule.globalVariants, configurableById.get(pageId))) {
        scopedVarPagesCount += 1;
      }
    }
  }

  let allowedDataSourcesCount = 0;
  for (const ds of catalog.dataSources) {
    const dsRule = rule.dataSourcePolicies?.[ds.key];
    if (isDataSourceRuleEnabled(dsRule)) {
      allowedDataSourcesCount += 1;
    }
  }

  return {
    grantedPagesCount,
    totalConfigurablePagesCount: configurablePages.length,
    scopedVarPagesCount,
    allowedDataSourcesCount,
    totalDataSourcesCount: catalog.dataSources.length,
    isAllPages: hasWildcard || grantedPagesCount === configurablePages.length,
  };
}

export function getSortedScopeRoles(
  roles: readonly PermissionRoleDefinition[],
  isZh: boolean,
): Array<{ readonly id: string; readonly name: string; readonly isBuiltin: boolean }> {
  const filtered = roles.filter((r) => !isSuperAdminRoleDefinition(r));
  const hasBuiltin = filtered.some(
    (r) => r.isBuiltin || r.id === DEFAULT_FALLBACK_ROLE_ID,
  );
  const mapped = filtered.map((r) => {
    const isBuiltin = Boolean(r.isBuiltin || r.id === DEFAULT_FALLBACK_ROLE_ID);
    return {
      id: r.id,
      name: isBuiltin ? (isZh ? '成员' : 'Member') : r.name,
      isBuiltin,
    };
  });
  if (!hasBuiltin) {
    mapped.unshift({
      id: DEFAULT_FALLBACK_ROLE_ID,
      name: isZh ? '成员' : 'Member',
      isBuiltin: true,
    });
  }
  return mapped.sort((a, b) => {
    if (a.isBuiltin !== b.isBuiltin) return a.isBuiltin ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function formatDynamicBindingDisplay(
  binding: VariableDynamicBinding | undefined,
  labels: Readonly<Record<VariableDynamicBinding, string>>,
): string {
  if (!binding) return '';
  return labels[binding] ?? binding;
}

export function resolveVariableValueDisplay(
  varMeta: DomainPermissionVariableMeta | undefined,
  rawVal: string,
  catalog: DomainPermissionsCatalog,
  orgSnapshot: OrgDirectorySnapshot | null,
  members: readonly UnifiedPermissionMember[],
  isZh: boolean,
  maskName: (name: string) => string,
): string {
  const trimmed = rawVal.trim();
  if (!trimmed) return '';
  if (trimmed === '*') {
    return isZh ? '不限' : 'All';
  }
  if (!varMeta || varMeta.kind === 'org_hierarchy') {
    return resolveOrgNodeDisplayLabel(trimmed, catalog, orgSnapshot, isZh, true);
  }
  if (varMeta.kind === 'enum') {
    const opt = varMeta.enumOptions?.find((o) => o.value === trimmed);
    return opt ? (isZh ? opt.label.zh : opt.label.en) : trimmed;
  }
  if (varMeta.kind === 'user') {
    const lower = trimmed.toLowerCase();
    for (const m of members) {
      const keys = [m.userId, ...m.candidateKeys, m.email ?? ''].filter(Boolean);
      const matched = keys.some((k) =>
        expandLookupKeys(k).some((exp) => exp.toLowerCase() === lower),
      );
      if (matched) {
        return maskName(m.displayName);
      }
    }
    return maskName(trimmed);
  }
  return trimmed;
}
