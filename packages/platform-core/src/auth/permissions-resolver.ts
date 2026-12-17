import { browserRandomUUID, sha256Hex } from './browser-hash.ts';
import {
  extractExternalIdentities,
  normalizeAuthProviderId,
} from '@local-bi/contracts';
import type {
  AuthUserIdentity,
  DataSourceAction,
  DataSourceConditionGroupV3,
  DataSourceConditionOperatorV3,
  DataSourceConditionV3,
  DataSourceConditionValueSourceV3,
  DataSourceExpressionCondition,
  DataSourceExpressionGroup,
  DataSourceExpressionOperator,
  DataSourceFieldPermissionV3,
  DataSourceFieldType,
  DataSourceLegacyRule,
  DataSourcePoliciesConfig,
  DataSourcePolicySet,
  DataSourcePolicyV3,
  DataSourceRecordScopeKindV3,
  DataSourceRecordScopeV3,
  DataSourceRelatedToMeCombinatorV3,
  DataSourceRelatedToMeTargetV3,
  DataSourceRule,
  DataSourceRuleMode,
  DataSourceUserAttributeKey,
  DataSourceViewPermissionV3,
  DomainPermissionDataSourceFieldMeta,
  DomainPermissionDataSourceMeta,
  DomainPermissionPageMeta,
  DomainPermissionsCatalog,
  DomainPermissionVariableKind,
  DomainPermissionVariableMeta,
  EffectiveDataSourcePermission,
  EffectivePageVariablePermission,
  EffectivePermissionsResponse,
  HiddenPageReason,
  LoginAllowlistConfig,
  MatchedPermissionRuleSummary,
  OrgDepartmentNode,
  OrgHierarchyBindingMode,
  OrgTreeMatchMode,
  OrgUserNode,
  PageAccessConfigV2,
  PageOrgDynamicMode,
  PagePoliciesConfig,
  PagePolicyRule,
  PageVariableModeV2,
  PageVariableRuleV2,
  PageVariableSourceMode,
  PageVariablesRule,
  PageVariantMode,
  PermissionRoleDefinition,
  PermissionRuleAttribution,
  PermissionRuleSourceKind,
  PermissionRuleSourceOrigin,
  PermissionRuleV2,
  PermissionsPolicyConfig,
  ResolvedDataSourceExpressionClause,
  RuleScopeCombinator,
  RuleScopeCondition,
  RuleScopeDimension,
  RuleScopeGroup,
  RuleScopeOperator,
  SimulatedEffectiveDataSourcePermission,
  SimulatedEffectivePageVariablePermission,
  SimulatedEffectivePermissions,
  UserRoleAssignmentsMap,
  VariableDynamicBinding,
  VariableScopeMode,
} from '@local-bi/contracts';
import {
  DEFAULT_DATA_SOURCE_ACTIONS,
  DEFAULT_FALLBACK_ROLE_ID,
  isDataSourceLegacyRule,
  isDataSourcePolicyV3,
  MAX_DATA_SOURCE_CONDITION_DEPTH,
  ORG_TREE_MATCH_MODES,
  PAGE_ORG_DYNAMIC_MODES,
  parseBooleanToken,
  parseFiniteNumberToken,
  parseIsoDateDayToken,
  PLATFORM_ADMIN_ROLE_ID,
} from '@local-bi/contracts';
import type { OrgDirectoryStore } from '../org-sync/directory-store.ts';
import {
  buildArbitraryOrgTree,
  buildUnifiedOrgNodeIndex,
  buildUserOrgGraph,
  clauseCanPotentiallyMatch,
  createRuntimeOrgTreeMatcher,
  dedupNonEmptyStrings,
  estimateDataSourceConditionGroupDnfClauses,
  extractAllowedValuesFromExpressionClauses,
  getDeptTokensForNode,
  getLeafToRootAncestry,
  isDemoRootDeptId,
  MAX_DATA_SOURCE_DNF_CLAUSES,
  mergeResolvedExpressionClauses,
  resolveArbitraryDepthOrgNodes,
  resolveCurrentUserIdentityTokens,
  resolveDataSourceExpressionGroup,
  resolveDataSourcePolicyV3Clauses,
  resolveDefaultOrgFieldKey,
  resolveNodeKeysByOrgTreeMode,
  resolveOrgValuesByMode,
  unionOrgNodeValues,
  type ArbitraryOrgTree,
  type OrgDeptGraph,
  type OrgNodeUnionEntry,
  type PermissionsOrgLookup,
  type UnifiedOrgNodeIndex,
} from './data-source-expression.ts';

export {
  buildArbitraryOrgTree,
  buildUnifiedOrgNodeIndex,
  buildUserOrgGraph,
  createRuntimeOrgTreeMatcher,
  resolveArbitraryDepthOrgNodes,
  resolveCurrentUserIdentityTokens,
  resolveOrgValuesByMode,
  unionOrgNodeValues,
  type ArbitraryOrgTree,
  type PermissionsOrgLookup,
} from './data-source-expression.ts';

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string; readonly code?: string };

export const BUILTIN_DEFAULT_ROLE: PermissionRoleDefinition = {
  id: DEFAULT_FALLBACK_ROLE_ID,
  name: '成员',
  isBuiltin: true,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

export const BUILTIN_ADMIN_ROLE: PermissionRoleDefinition = {
  id: PLATFORM_ADMIN_ROLE_ID,
  name: '管理员',
  isBuiltin: true,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

const LEGACY_BUILTIN_DEFAULT_ROLE_NAMES = new Set([
  '默认兜底角色',
  'default fallback role',
]);

const LEGACY_BUILTIN_DEFAULT_ROLE_DESCRIPTIONS = new Set([
  '未分配任何自定义角色时的兜底权限角色',
]);

const RESERVED_BUILTIN_DEFAULT_ROLE_NAMES = new Set([
  BUILTIN_DEFAULT_ROLE.name.toLowerCase(),
  'member',
  ...LEGACY_BUILTIN_DEFAULT_ROLE_NAMES,
]);

const VALID_VARIABLE_MODES = new Set<VariableScopeMode>(['all', 'org_bound', 'manual']);
const VALID_ORG_BINDING_MODES = new Set<OrgHierarchyBindingMode>([
  'l1',
  'l2',
  'self_and_descendants',
  'ancestors_self_and_descendants',
]);
const VALID_PAGE_ORG_DYNAMIC_MODES = new Set<PageOrgDynamicMode>(PAGE_ORG_DYNAMIC_MODES);
const VALID_ORG_TREE_MATCH_MODES = new Set<OrgTreeMatchMode>(ORG_TREE_MATCH_MODES);
const ACTION_IDENT_RE = /^[a-z][a-z0-9_:-]{0,63}$/;
const VALID_DS_MODES = new Set<DataSourceRuleMode>([
  'all',
  'org_bound',
  'manual',
  'expression',
  'denied',
]);
const VALID_EXPRESSION_OPERATORS = new Set<DataSourceExpressionOperator>([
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
  'org_subtree_of',
  'equals_user_l1',
  'equals_user_l2',
]);
const VALID_V3_CONDITION_OPERATORS = new Set<DataSourceConditionOperatorV3>([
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
const DEFAULT_V3_OPERATORS_BY_FIELD_TYPE: Readonly<
  Record<DataSourceFieldType, ReadonlySet<DataSourceConditionOperatorV3>>
> = {
  org_hierarchy: new Set<DataSourceConditionOperatorV3>([
    'org_matches_user',
    'org_exact',
    'org_self_and_descendants',
    'org_self_and_ancestors',
    'org_ancestors_self_and_descendants',
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'not_contains',
    'is_empty',
    'is_not_empty',
  ]),
  user_id: new Set<DataSourceConditionOperatorV3>([
    'is_current_user',
    'eq',
    'neq',
    'in',
    'not_in',
    'is_empty',
    'is_not_empty',
  ]),
  enum: new Set<DataSourceConditionOperatorV3>([
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'not_contains',
    'is_empty',
    'is_not_empty',
  ]),
  string: new Set<DataSourceConditionOperatorV3>([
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
  ]),
  number: new Set<DataSourceConditionOperatorV3>([
    'eq',
    'neq',
    'in',
    'not_in',
    'gt',
    'gte',
    'lt',
    'lte',
    'is_empty',
    'is_not_empty',
  ]),
  date: new Set<DataSourceConditionOperatorV3>([
    'eq',
    'neq',
    'in',
    'not_in',
    'gt',
    'gte',
    'lt',
    'lte',
    'is_empty',
    'is_not_empty',
  ]),
  boolean: new Set<DataSourceConditionOperatorV3>([
    'eq',
    'neq',
    'is_empty',
    'is_not_empty',
  ]),
};
const SCALAR_COMPARISON_OPERATORS = new Set<string>(['gt', 'gte', 'lt', 'lte']);
const UNARY_EMPTY_OPERATORS = new Set<string>(['is_empty', 'is_not_empty']);
const VALID_USER_ATTRIBUTE_KEYS = new Set<DataSourceUserAttributeKey>([
  'user.userId',
  'user.openId',
  'user.email',
  'user.name',
  'user.l1Dept',
  'user.l2Dept',
  'user.orgSubtree',
]);
const VALID_V3_USER_ATTRIBUTE_KEYS = new Set<DataSourceUserAttributeKey>([
  'user.userId',
  'user.openId',
  'user.email',
  'user.name',
  'user.orgSubtree',
]);
export const MAX_RULE_SCOPE_DEPTH = 3;
const VALID_RULE_SCOPE_DIMENSIONS = new Set<RuleScopeDimension>(['role', 'user', 'org_unit']);
const VALID_RULE_SCOPE_OPERATORS = new Set<RuleScopeOperator>(['in', 'not_in']);
const VALID_RULE_SCOPE_COMBINATORS = new Set<RuleScopeCombinator>(['and', 'or']);
const VALID_PAGE_VARIABLE_MODES_V2 = new Set<PageVariableModeV2>(['all', 'dynamic', 'manual']);
const VALID_VARIABLE_DYNAMIC_BINDINGS = new Set<VariableDynamicBinding>([
  'user.l1Dept',
  'user.l2Dept',
  'user.orgSubtree',
  'user.orgAncestorsAndSubtree',
  'user.self',
  'user.email',
  'user.region',
]);
const VALID_V3_NON_ORG_DYNAMIC_BINDINGS = new Set<VariableDynamicBinding>([
  'user.self',
  'user.email',
  'user.region',
]);
const VALID_SOURCE_ORIGIN_KINDS = new Set<PermissionRuleSourceOrigin['kind']>([
  'role_rule',
  'user_override',
  'dept_rule',
  'default_policy',
]);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ROLE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const RULE_ID_RE = /^[a-zA-Z0-9_.:-]{1,64}$/;
const RESERVED_SUPER_ADMIN_ROLE_IDS = new Set([
  'platform_admin',
  'super_admin',
  'superadmin',
  '__super_admin__',
  '__admin__',
  'role_super_admin',
  'role_superadmin',
]);
const RESERVED_SUPER_ADMIN_ROLE_NAMES = new Set([
  '管理员',
  'admin',
  '超级管理员',
  '系统超级管理员',
  'super admin',
  'superadmin',
  'super_admin',
  'platform admin',
  'platform_admin',
]);

export function isReservedSuperAdminRoleIdOrName(id?: string, name?: string): boolean {
  const normId = typeof id === 'string' ? id.trim().toLowerCase() : '';
  if (normId && RESERVED_SUPER_ADMIN_ROLE_IDS.has(normId)) {
    return true;
  }
  const normName =
    typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  if (normName && RESERVED_SUPER_ADMIN_ROLE_NAMES.has(normName)) {
    return true;
  }
  return false;
}
const ORG_UNIT_PREFIX_RE = /^(?:feishu:)?(?:dept[_:-]|od[_-])/i;
const FORBIDDEN_ORG_PAYLOAD_FIELDS = [
  'deptIds',
  'departmentIds',
  'allowedDeptIds',
  'orgUnitIds',
  'departments',
  'deptRules',
  'deptId',
  'departmentId',
  'orgUnitId',
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isPlainObjectValue(value: unknown): boolean {
  return isPlainObject(value);
}

function normalizeStringArrayField(
  raw: unknown,
  fieldPath: string,
): ValidationResult<string[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, message: `${fieldPath} must be an array of strings` };
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (typeof item !== 'string') {
      return { ok: false, message: `${fieldPath}[${i}] must be a string` };
    }
    const trimmed = item.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return { ok: true, value: out };
}

function cloneUnknown<T>(value: T): T {
  return structuredClone(value);
}

function clonePagePolicyRule(rule: PagePolicyRule): PagePolicyRule {
  return {
    allowedPages: [...rule.allowedPages],
    variables: {
      mode: rule.variables.mode,
      allowUnfilteredAll: rule.variables.allowUnfilteredAll,
      manualValues: [...rule.variables.manualValues],
      ...(rule.variables.orgBindingMode !== undefined
        ? { orgBindingMode: rule.variables.orgBindingMode }
        : {}),
    },
  };
}

function cloneDataSourceExpression(group: DataSourceExpressionGroup): DataSourceExpressionGroup {
  return {
    combinator: group.combinator,
    conditions: group.conditions.map((cond) => ({
      field: cond.field,
      operator: cond.operator,
      ...(cond.valueSource !== undefined
        ? {
            valueSource:
              cond.valueSource.kind === 'literal'
                ? { kind: 'literal' as const, values: [...cond.valueSource.values] }
                : { kind: 'user_attribute' as const, attribute: cond.valueSource.attribute },
          }
        : {}),
    })),
  };
}

function cloneDataSourceConditionValueSourceV3(
  vs: DataSourceConditionValueSourceV3,
): DataSourceConditionValueSourceV3 {
  switch (vs.kind) {
    case 'current_user':
      return { kind: 'current_user' };
    case 'current_user_org':
      return { kind: 'current_user_org', orgTreeMode: vs.orgTreeMode };
    case 'literal':
      return {
        kind: 'literal',
        values: dedupNonEmptyStrings(vs.values),
        ...(vs.orgTreeMode !== undefined ? { orgTreeMode: vs.orgTreeMode } : {}),
      };
    case 'user_attribute':
      return {
        kind: 'user_attribute',
        attribute: vs.attribute,
        ...(vs.orgTreeMode !== undefined ? { orgTreeMode: vs.orgTreeMode } : {}),
      };
  }
}

function cloneDataSourceConditionV3(cond: DataSourceConditionV3): DataSourceConditionV3 {
  return {
    field: cond.field.trim(),
    operator: cond.operator,
    ...(cond.orgTreeMode !== undefined ? { orgTreeMode: cond.orgTreeMode } : {}),
    ...(cond.valueSource !== undefined
      ? { valueSource: cloneDataSourceConditionValueSourceV3(cond.valueSource) }
      : {}),
  };
}

function cloneDataSourceConditionGroupV3(
  group: DataSourceConditionGroupV3,
  depth = 1,
): DataSourceConditionGroupV3 {
  const combinator: 'and' | 'or' = group?.combinator === 'or' ? 'or' : 'and';
  const conditions = Array.isArray(group?.conditions)
    ? group.conditions.map(cloneDataSourceConditionV3)
    : [];
  const groups =
    depth < MAX_DATA_SOURCE_CONDITION_DEPTH && Array.isArray(group?.groups)
      ? group.groups.map((sub) => cloneDataSourceConditionGroupV3(sub, depth + 1))
      : [];
  return {
    combinator,
    conditions,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

function cloneDataSourceRecordScopeV3(scope: DataSourceRecordScopeV3 | undefined): DataSourceRecordScopeV3 {
  if (!scope || typeof scope !== 'object') {
    return { kind: 'all' };
  }
  if (scope.kind === 'all') {
    return { kind: 'all' };
  }
  if (scope.kind === 'related_to_me') {
    const targets: DataSourceRelatedToMeTargetV3[] = Array.isArray(scope.targets)
      ? scope.targets.map((t): DataSourceRelatedToMeTargetV3 =>
          t.kind === 'user_field'
            ? { kind: 'user_field', field: t.field.trim() }
            : { kind: 'org_field', field: t.field.trim(), orgTreeMode: t.orgTreeMode },
        )
      : [];
    const combinator: DataSourceRelatedToMeCombinatorV3 | undefined =
      scope.combinator === 'and' || scope.combinator === 'or' ? scope.combinator : undefined;
    return {
      kind: 'related_to_me',
      ...(combinator !== undefined ? { combinator } : {}),
      targets,
    };
  }
  return {
    kind: 'conditions',
    conditionGroup: cloneDataSourceConditionGroupV3(scope.conditionGroup, 1),
  };
}

function cloneDataSourceFieldPermissionV3(
  perm: DataSourceFieldPermissionV3,
): DataSourceFieldPermissionV3 {
  return {
    mode: perm.mode === 'custom' ? 'custom' : 'all',
    ...(perm.readableFields !== undefined
      ? { readableFields: dedupNonEmptyStrings(perm.readableFields) }
      : {}),
    ...(perm.editableFields !== undefined
      ? { editableFields: dedupNonEmptyStrings(perm.editableFields) }
      : {}),
  };
}

function cloneDataSourceViewPermissionV3(
  perm: DataSourceViewPermissionV3,
): DataSourceViewPermissionV3 {
  return {
    mode: perm.mode === 'custom' ? 'custom' : 'all',
    ...(perm.allowedViewIds !== undefined
      ? { allowedViewIds: dedupNonEmptyStrings(perm.allowedViewIds) }
      : {}),
    ...(perm.canManageViews !== undefined ? { canManageViews: Boolean(perm.canManageViews) } : {}),
  };
}

function cloneDataSourcePolicyV3(policy: DataSourcePolicyV3): DataSourcePolicyV3 {
  const actionRecordScopes: Record<string, DataSourceRecordScopeV3> = {};
  if (policy.actionRecordScopes && isPlainObject(policy.actionRecordScopes)) {
    for (const [actionKey, scopeVal] of Object.entries(policy.actionRecordScopes)) {
      const trimmed = actionKey.trim();
      if (!trimmed || FORBIDDEN_KEYS.has(actionKey) || FORBIDDEN_KEYS.has(trimmed) || !scopeVal) {
        continue;
      }
      actionRecordScopes[trimmed] = cloneDataSourceRecordScopeV3(scopeVal);
    }
  }
  return {
    enabled: Boolean(policy.enabled),
    actions: policy.enabled ? dedupNonEmptyStrings(policy.actions ?? []) : [],
    recordScope: cloneDataSourceRecordScopeV3(policy.recordScope),
    ...(Object.keys(actionRecordScopes).length > 0 ? { actionRecordScopes } : {}),
    ...(policy.fieldPermissions !== undefined
      ? { fieldPermissions: cloneDataSourceFieldPermissionV3(policy.fieldPermissions) }
      : {}),
    ...(policy.viewPermissions !== undefined
      ? { viewPermissions: cloneDataSourceViewPermissionV3(policy.viewPermissions) }
      : {}),
  };
}

function cloneDataSourceRule(rule: DataSourceRule): DataSourceRule {
  if (isDataSourcePolicyV3(rule)) {
    return cloneDataSourcePolicyV3(rule);
  }
  return {
    mode: rule.mode,
    ...(rule.manualValues !== undefined ? { manualValues: [...rule.manualValues] } : {}),
    ...(rule.orgBindingMode !== undefined ? { orgBindingMode: rule.orgBindingMode } : {}),
    ...(rule.expression !== undefined
      ? { expression: cloneDataSourceExpression(rule.expression) }
      : {}),
  };
}

function cloneDataSourcePolicySet(
  set: Partial<DataSourcePolicySet> | undefined,
): DataSourcePolicySet {
  const out: Record<string, DataSourceRule> = {};
  if (!set) {
    return out;
  }
  for (const [dsKey, rule] of Object.entries(set)) {
    if (FORBIDDEN_KEYS.has(dsKey) || rule === undefined) {
      continue;
    }
    out[dsKey] = cloneDataSourceRule(rule);
  }
  return out;
}

export function normalizeLoginAllowlistConfig(
  allowlist: LoginAllowlistConfig,
): LoginAllowlistConfig {
  return {
    mode: 'allowlist',
    allowedUserIds: Array.isArray(allowlist.allowedUserIds) ? [...allowlist.allowedUserIds] : [],
    allowedEmails: Array.isArray(allowlist.allowedEmails) ? [...allowlist.allowedEmails] : [],
    allowedDeptIds: Array.isArray(allowlist.allowedDeptIds) ? [...allowlist.allowedDeptIds] : [],
  };
}

function normalizeRolesList(
  rawRoles: readonly PermissionRoleDefinition[] | undefined,
): PermissionRoleDefinition[] {
  const out: PermissionRoleDefinition[] = [];
  const seen = new Set<string>();
  let builtinRole: PermissionRoleDefinition | null = null;
  let builtinAdminRole: PermissionRoleDefinition | null = null;

  for (const role of rawRoles ?? []) {
    if (!role || typeof role.id !== 'string') {
      continue;
    }
    const id = role.id.trim();
    if (!id || FORBIDDEN_KEYS.has(id) || seen.has(id)) {
      continue;
    }
    seen.add(id);
    if (id === DEFAULT_FALLBACK_ROLE_ID) {
      const rawName = typeof role.name === 'string' ? role.name.trim() : '';
      const normalizedName =
        !rawName || LEGACY_BUILTIN_DEFAULT_ROLE_NAMES.has(rawName.toLowerCase())
          ? BUILTIN_DEFAULT_ROLE.name
          : rawName;
      const rawDesc = typeof role.description === 'string' ? role.description.trim() : '';
      const normalizedDesc =
        rawDesc.length > 0 && !LEGACY_BUILTIN_DEFAULT_ROLE_DESCRIPTIONS.has(rawDesc)
          ? rawDesc
          : undefined;
      builtinRole = {
        id: DEFAULT_FALLBACK_ROLE_ID,
        name: normalizedName,
        ...(normalizedDesc !== undefined ? { description: normalizedDesc } : {}),
        isBuiltin: true,
        createdAt: role.createdAt || BUILTIN_DEFAULT_ROLE.createdAt,
        updatedAt: role.updatedAt || BUILTIN_DEFAULT_ROLE.updatedAt,
      };
    } else if (id === PLATFORM_ADMIN_ROLE_ID) {
      builtinAdminRole = {
        id: PLATFORM_ADMIN_ROLE_ID,
        name: BUILTIN_ADMIN_ROLE.name,
        isBuiltin: true,
        createdAt: role.createdAt || BUILTIN_ADMIN_ROLE.createdAt,
        updatedAt: role.updatedAt || BUILTIN_ADMIN_ROLE.updatedAt,
      };
    } else if (!isReservedSuperAdminRoleIdOrName(id, typeof role.name === 'string' ? role.name : undefined)) {
      const trimmedDesc = typeof role.description === 'string' ? role.description.trim() : '';
      out.push({
        id,
        name: role.name.trim(),
        ...(trimmedDesc.length > 0 ? { description: trimmedDesc } : {}),
        ...(role.isBuiltin === true ? { isBuiltin: true } : {}),
        createdAt: role.createdAt,
        updatedAt: role.updatedAt,
      });
    }
  }

  return [
    builtinRole ?? { ...BUILTIN_DEFAULT_ROLE },
    builtinAdminRole ?? { ...BUILTIN_ADMIN_ROLE },
    ...out,
  ];
}

function normalizeUserRoleAssignments(
  raw: UserRoleAssignmentsMap | undefined,
): UserRoleAssignmentsMap {
  const out: Record<string, readonly string[]> = {};
  if (!raw || !isPlainObject(raw)) {
    return out;
  }
  for (const [userId, roleIds] of Object.entries(raw)) {
    const trimmedUserId = userId.trim();
    if (!trimmedUserId || FORBIDDEN_KEYS.has(trimmedUserId) || !Array.isArray(roleIds)) {
      continue;
    }
    const cleaned = dedupNonEmptyStrings(roleIds).filter(
      (id) =>
        !FORBIDDEN_KEYS.has(id) &&
        (id === PLATFORM_ADMIN_ROLE_ID || !isReservedSuperAdminRoleIdOrName(id)),
    );
    out[trimmedUserId] = cleaned;
  }
  return out;
}

function clonePageVariableRuleV2(rule: PageVariableRuleV2): PageVariableRuleV2 {
  const mode: PageVariableModeV2 = VALID_PAGE_VARIABLE_MODES_V2.has(rule.mode)
    ? rule.mode
    : 'manual';
  const allowUnfilteredAll = mode === 'all' ? true : Boolean(rule.allowUnfilteredAll);
  return {
    mode,
    allowUnfilteredAll,
    ...(rule.orgTreeMode !== undefined && VALID_PAGE_ORG_DYNAMIC_MODES.has(rule.orgTreeMode)
      ? { orgTreeMode: rule.orgTreeMode }
      : {}),
    ...(rule.dynamicBinding !== undefined &&
    VALID_VARIABLE_DYNAMIC_BINDINGS.has(rule.dynamicBinding)
      ? { dynamicBinding: rule.dynamicBinding }
      : {}),
    ...(rule.manualValues !== undefined
      ? { manualValues: dedupNonEmptyStrings(rule.manualValues) }
      : {}),
  };
}

function clonePageAccessConfigV2(cfg: PageAccessConfigV2 | undefined): PageAccessConfigV2 {
  if (!cfg || !isPlainObjectValue(cfg)) {
    return {};
  }
  const variantMode: PageVariantMode | undefined =
    cfg.variantMode === 'inherit' || cfg.variantMode === 'override'
      ? cfg.variantMode
      : undefined;
  const variables: Record<string, PageVariableRuleV2> = {};
  if (cfg.variables && isPlainObjectValue(cfg.variables)) {
    for (const [varKey, varRule] of Object.entries(cfg.variables)) {
      const trimmedKey = varKey.trim();
      if (!trimmedKey || FORBIDDEN_KEYS.has(varKey) || FORBIDDEN_KEYS.has(trimmedKey) || !isPlainObjectValue(varRule)) {
        continue;
      }
      variables[trimmedKey] = clonePageVariableRuleV2(varRule);
    }
  }
  return {
    ...(variantMode !== undefined ? { variantMode } : {}),
    ...(Object.keys(variables).length > 0 ? { variables } : {}),
  };
}

function cloneRuleScopeCondition(cond: RuleScopeCondition): RuleScopeCondition | null {
  if (
    !isPlainObject(cond) ||
    !VALID_RULE_SCOPE_DIMENSIONS.has(cond.dimension) ||
    !VALID_RULE_SCOPE_OPERATORS.has(cond.operator) ||
    !Array.isArray(cond.values)
  ) {
    return null;
  }
  return {
    dimension: cond.dimension,
    operator: cond.operator,
    values: dedupNonEmptyStrings(cond.values),
  };
}

function cloneRuleScopeGroup(group: RuleScopeGroup, depth = 1): RuleScopeGroup {
  const combinator: RuleScopeCombinator = VALID_RULE_SCOPE_COMBINATORS.has(group?.combinator)
    ? group.combinator
    : 'and';
  const conditions: RuleScopeCondition[] = [];
  if (Array.isArray(group?.conditions)) {
    for (const cond of group.conditions) {
      const cloned = cloneRuleScopeCondition(cond);
      if (cloned) {
        conditions.push(cloned);
      }
    }
  }
  const groups: RuleScopeGroup[] = [];
  if (depth < MAX_RULE_SCOPE_DEPTH && Array.isArray(group?.groups)) {
    for (const sub of group.groups) {
      if (isPlainObjectValue(sub)) {
        groups.push(cloneRuleScopeGroup(sub, depth + 1));
      }
    }
  }
  return {
    combinator,
    conditions,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

function cloneSourceOrigin(
  origin: PermissionRuleSourceOrigin | undefined,
): PermissionRuleSourceOrigin | undefined {
  if (!origin || !isPlainObject(origin) || !VALID_SOURCE_ORIGIN_KINDS.has(origin.kind)) {
    return undefined;
  }
  return {
    kind: origin.kind,
    ...(typeof origin.key === 'string' && origin.key.trim().length > 0
      ? { key: origin.key.trim() }
      : {}),
    ...(typeof origin.label === 'string' && origin.label.trim().length > 0
      ? { label: origin.label.trim() }
      : {}),
    ...(typeof origin.catalogNormalized === 'boolean'
      ? { catalogNormalized: origin.catalogNormalized }
      : {}),
  };
}

function clonePermissionRuleV2(rule: PermissionRuleV2): PermissionRuleV2 | null {
  if (!isPlainObject(rule) || typeof rule.id !== 'string') {
    return null;
  }
  const id = rule.id.trim();
  if (!id || FORBIDDEN_KEYS.has(id)) {
    return null;
  }
  const globalVariants: Record<string, PageVariableRuleV2> = {};
  if (isPlainObject(rule.globalVariants)) {
    for (const [varKey, varRule] of Object.entries(rule.globalVariants)) {
      const trimmedKey = varKey.trim();
      if (
        !trimmedKey ||
        FORBIDDEN_KEYS.has(varKey) ||
        FORBIDDEN_KEYS.has(trimmedKey) ||
        !isPlainObjectValue(varRule)
      ) {
        continue;
      }
      globalVariants[trimmedKey] = clonePageVariableRuleV2(varRule as PageVariableRuleV2);
    }
  }
  const pageConfigs: Record<string, PageAccessConfigV2> = {};
  if (isPlainObject(rule.pageConfigs)) {
    for (const [pageId, pageCfg] of Object.entries(rule.pageConfigs)) {
      const trimmedPage = pageId.trim();
      if (!trimmedPage || FORBIDDEN_KEYS.has(pageId) || FORBIDDEN_KEYS.has(trimmedPage)) {
        continue;
      }
      pageConfigs[trimmedPage] = clonePageAccessConfigV2(pageCfg as PageAccessConfigV2);
    }
  }
  const dataSourcePolicies = cloneDataSourcePolicySet(
    isPlainObject(rule.dataSourcePolicies)
      ? (rule.dataSourcePolicies as Partial<DataSourcePolicySet>)
      : undefined,
  );
  const sourceOrigin = cloneSourceOrigin(rule.sourceOrigin);
  const trimmedDesc = typeof rule.description === 'string' ? rule.description.trim() : '';
  return {
    id,
    name: typeof rule.name === 'string' ? rule.name.trim() : id,
    ...(trimmedDesc.length > 0 ? { description: trimmedDesc } : {}),
    enabled: rule.enabled !== false,
    scope: cloneRuleScopeGroup(rule.scope),
    ...(Object.keys(globalVariants).length > 0 ? { globalVariants } : {}),
    pageConfigs,
    dataSourcePolicies,
    createdAt: typeof rule.createdAt === 'string' ? rule.createdAt : new Date(0).toISOString(),
    updatedAt: typeof rule.updatedAt === 'string' ? rule.updatedAt : new Date(0).toISOString(),
    ...(sourceOrigin !== undefined ? { sourceOrigin } : {}),
  };
}

function normalizePermissionRulesList(
  rawRules: readonly PermissionRuleV2[] | undefined,
): PermissionRuleV2[] {
  if (!Array.isArray(rawRules)) {
    return [];
  }
  const out: PermissionRuleV2[] = [];
  const seen = new Set<string>();
  for (const raw of rawRules) {
    const cloned = clonePermissionRuleV2(raw);
    if (!cloned || seen.has(cloned.id)) {
      continue;
    }
    seen.add(cloned.id);
    out.push(cloned);
  }
  return out;
}

function getPrimaryOrgHierarchyVariableKey(catalog?: DomainPermissionsCatalog): string {
  const orgVar = catalog?.variables?.find((v) => v.kind === 'org_hierarchy');
  return orgVar?.key ?? 'org_dept';
}

function orgBindingModeToDynamicBinding(mode?: OrgHierarchyBindingMode): VariableDynamicBinding {
  if (mode === 'l1' || mode === 'ancestors_self_and_descendants') {
    return 'user.orgAncestorsAndSubtree';
  }
  return 'user.orgSubtree';
}

function pageOrgDynamicModeToDynamicBinding(mode: PageOrgDynamicMode): VariableDynamicBinding {
  return mode === 'ancestors_self_and_descendants'
    ? 'user.orgAncestorsAndSubtree'
    : 'user.orgSubtree';
}

function resolvePageOrgDynamicMode(
  orgTreeMode?: PageOrgDynamicMode | OrgHierarchyBindingMode,
  dynamicBinding?: VariableDynamicBinding,
): PageOrgDynamicMode {
  if (
    orgTreeMode === 'ancestors_self_and_descendants' ||
    orgTreeMode === 'l1' ||
    dynamicBinding === 'user.orgAncestorsAndSubtree' ||
    dynamicBinding === 'user.l1Dept'
  ) {
    return 'ancestors_self_and_descendants';
  }
  return 'self_and_descendants';
}

function dynamicBindingToOrgBindingMode(
  binding?: VariableDynamicBinding,
): OrgHierarchyBindingMode | undefined {
  if (binding === 'user.l1Dept') {
    return 'l1';
  }
  if (binding === 'user.l2Dept') {
    return 'l2';
  }
  if (binding === 'user.orgSubtree') {
    return 'self_and_descendants';
  }
  if (binding === 'user.orgAncestorsAndSubtree') {
    return 'ancestors_self_and_descendants';
  }
  return undefined;
}

function doesPageDeclareVariable(
  meta: DomainPermissionPageMeta | undefined,
  varKey: string,
): boolean {
  if (!meta) return true;
  if (isZeroVariablePage(meta)) return false;
  const hasExplicitRegistry =
    (meta.variableKeys !== undefined && meta.variableKeys.length > 0) ||
    (meta.headerBindings !== undefined && meta.headerBindings.length > 0);
  if (!hasExplicitRegistry) return true;
  if (meta.variableKeys?.includes(varKey)) return true;
  if (meta.headerBindings?.some((hb) => hb.variableKey === varKey)) return true;
  return false;
}

function isZeroVariablePage(pageMeta?: DomainPermissionPageMeta): boolean {
  if (!pageMeta) {
    return false;
  }
  if (pageMeta.supportsVariableFilter === false) {
    return true;
  }
  if (
    Array.isArray(pageMeta.variableKeys) &&
    pageMeta.variableKeys.length === 0 &&
    (!pageMeta.headerBindings || pageMeta.headerBindings.length === 0)
  ) {
    return true;
  }
  return false;
}

function resolveDefaultDataSourceActions(
  dsMeta?: DomainPermissionDataSourceMeta,
  catalog?: DomainPermissionsCatalog,
): readonly DataSourceAction[] {
  if (catalog?.defaultDataSourceActions && catalog.defaultDataSourceActions.length > 0) {
    return dedupNonEmptyStrings(catalog.defaultDataSourceActions);
  }
  if (dsMeta?.supportedActions && dsMeta.supportedActions.length > 0) {
    if (dsMeta.supportedActions.includes('read')) {
      return ['read'];
    }
    return [dsMeta.supportedActions[0]!];
  }
  return [...DEFAULT_DATA_SOURCE_ACTIONS];
}

function resolveSupportedDataSourceActions(
  dsMeta?: DomainPermissionDataSourceMeta,
  catalog?: DomainPermissionsCatalog,
): readonly DataSourceAction[] | undefined {
  if (dsMeta?.supportedActions && dsMeta.supportedActions.length > 0) {
    return dedupNonEmptyStrings(dsMeta.supportedActions);
  }
  if (catalog?.capabilities?.supportedActions && catalog.capabilities.supportedActions.length > 0) {
    return dedupNonEmptyStrings(catalog.capabilities.supportedActions);
  }
  if (catalog?.defaultDataSourceActions && catalog.defaultDataSourceActions.length > 0) {
    return dedupNonEmptyStrings(catalog.defaultDataSourceActions);
  }
  return undefined;
}

function isOrgHierarchyVariableRule(
  varKey: string,
  varRule: PageVariableRuleV2,
  varMeta?: DomainPermissionVariableMeta,
): boolean {
  if (varMeta) {
    return varMeta.kind === 'org_hierarchy';
  }
  return (
    varKey === 'org_dept' ||
    varRule.orgTreeMode !== undefined ||
    varRule.dynamicBinding === 'user.orgSubtree' ||
    varRule.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
    varRule.dynamicBinding === 'user.l1Dept' ||
    varRule.dynamicBinding === 'user.l2Dept'
  );
}

function migratePageVariableRuleToV3(
  varKey: string,
  varRule: PageVariableRuleV2,
  varMeta?: DomainPermissionVariableMeta,
): PageVariableRuleV2 {
  const mode: PageVariableModeV2 = VALID_PAGE_VARIABLE_MODES_V2.has(varRule.mode)
    ? varRule.mode
    : 'manual';
  if (mode === 'all') {
    return {
      mode: 'all',
      allowUnfilteredAll: true,
    };
  }
  if (mode === 'dynamic') {
    if (isOrgHierarchyVariableRule(varKey, varRule, varMeta)) {
      const orgTreeMode = resolvePageOrgDynamicMode(varRule.orgTreeMode, varRule.dynamicBinding);
      return {
        mode: 'dynamic',
        allowUnfilteredAll: false,
        orgTreeMode,
        dynamicBinding: pageOrgDynamicModeToDynamicBinding(orgTreeMode),
      };
    }
    return {
      mode: 'dynamic',
      allowUnfilteredAll: Boolean(varRule.allowUnfilteredAll),
      ...(varRule.dynamicBinding !== undefined &&
      VALID_VARIABLE_DYNAMIC_BINDINGS.has(varRule.dynamicBinding)
        ? { dynamicBinding: varRule.dynamicBinding }
        : {}),
    };
  }
  return {
    mode: 'manual',
    allowUnfilteredAll: Boolean(varRule.allowUnfilteredAll),
    manualValues: dedupNonEmptyStrings(varRule.manualValues ?? []),
  };
}

function buildDataSourceFieldMap(
  dsMeta?: DomainPermissionDataSourceMeta,
): Map<string, NonNullable<DomainPermissionDataSourceMeta['fields']>[number]> {
  const map = new Map<string, NonNullable<DomainPermissionDataSourceMeta['fields']>[number]>();
  for (const f of dsMeta?.fields ?? []) {
    map.set(f.key, f);
    for (const legacyKey of f.legacyKeys ?? []) {
      const trimmed = legacyKey.trim();
      if (trimmed && !map.has(trimmed)) {
        map.set(trimmed, f);
      }
    }
  }
  return map;
}

function migrateLegacyExpressionConditionToV3(
  cond: DataSourceExpressionCondition,
  dsMeta?: DomainPermissionDataSourceMeta,
): DataSourceConditionV3 {
  const fieldKey = cond.field.trim();
  const declaredFields = dsMeta?.fields ?? [];
  const fieldMeta = declaredFields.find(
    (f) => f.key === fieldKey || Boolean(f.legacyKeys?.includes(fieldKey)),
  );
  const isOrgField =
    fieldMeta !== undefined
      ? fieldMeta.type === 'org_hierarchy'
      : declaredFields.length === 0 &&
        (fieldKey === 'dept' ||
          fieldKey === 'l2_dept' ||
          fieldKey === 'dept_key' ||
          fieldKey === 'department');

  if (cond.operator === 'equals_user_l1') {
    return {
      field: fieldKey,
      operator: 'org_matches_user',
      orgTreeMode: 'ancestors_self_and_descendants',
      valueSource: { kind: 'current_user_org', orgTreeMode: 'ancestors_self_and_descendants' },
    };
  }
  if (cond.operator === 'equals_user_l2') {
    return {
      field: fieldKey,
      operator: 'org_matches_user',
      orgTreeMode: 'self_and_descendants',
      valueSource: { kind: 'current_user_org', orgTreeMode: 'self_and_descendants' },
    };
  }

  const vs = cond.valueSource;
  if (cond.operator === 'org_subtree_of') {
    if (vs?.kind === 'user_attribute') {
      if (vs.attribute === 'user.l1Dept') {
        return {
          field: fieldKey,
          operator: 'org_matches_user',
          orgTreeMode: 'ancestors_self_and_descendants',
          valueSource: { kind: 'current_user_org', orgTreeMode: 'ancestors_self_and_descendants' },
        };
      }
      if (vs.attribute === 'user.l2Dept' || vs.attribute === 'user.orgSubtree') {
        return {
          field: fieldKey,
          operator: 'org_matches_user',
          orgTreeMode: 'self_and_descendants',
          valueSource: { kind: 'current_user_org', orgTreeMode: 'self_and_descendants' },
        };
      }
      return {
        field: fieldKey,
        operator: 'org_self_and_descendants',
        orgTreeMode: 'self_and_descendants',
        valueSource: {
          kind: 'user_attribute',
          attribute: vs.attribute,
          orgTreeMode: 'self_and_descendants',
        },
      };
    }
    return {
      field: fieldKey,
      operator: 'org_self_and_descendants',
      orgTreeMode: 'self_and_descendants',
      valueSource: {
        kind: 'literal',
        values: dedupNonEmptyStrings(vs?.kind === 'literal' ? vs.values : []),
        orgTreeMode: 'self_and_descendants',
      },
    };
  }

  const isLegacyOrgSubtreeOp =
    isOrgField &&
    (cond.operator === 'eq' ||
      cond.operator === 'in' ||
      cond.operator === 'neq' ||
      cond.operator === 'not_in');

  if (vs?.kind === 'user_attribute') {
    if (vs.attribute === 'user.l1Dept') {
      if (cond.operator === 'eq' || cond.operator === 'in') {
        return {
          field: fieldKey,
          operator: 'org_matches_user',
          orgTreeMode: 'ancestors_self_and_descendants',
          valueSource: { kind: 'current_user_org', orgTreeMode: 'ancestors_self_and_descendants' },
        };
      }
      return {
        field: fieldKey,
        operator: cond.operator,
        orgTreeMode: 'ancestors_self_and_descendants',
        valueSource: { kind: 'current_user_org', orgTreeMode: 'ancestors_self_and_descendants' },
      };
    }
    if (vs.attribute === 'user.l2Dept' || vs.attribute === 'user.orgSubtree') {
      if (cond.operator === 'eq' || cond.operator === 'in') {
        return {
          field: fieldKey,
          operator: 'org_matches_user',
          orgTreeMode: 'self_and_descendants',
          valueSource: { kind: 'current_user_org', orgTreeMode: 'self_and_descendants' },
        };
      }
      return {
        field: fieldKey,
        operator: cond.operator,
        orgTreeMode: 'self_and_descendants',
        valueSource: { kind: 'current_user_org', orgTreeMode: 'self_and_descendants' },
      };
    }
    return {
      field: fieldKey,
      operator: cond.operator,
      ...(isLegacyOrgSubtreeOp ? { orgTreeMode: 'self_and_descendants' as const } : {}),
      valueSource: {
        kind: 'user_attribute',
        attribute: vs.attribute,
        ...(isLegacyOrgSubtreeOp ? { orgTreeMode: 'self_and_descendants' as const } : {}),
      },
    };
  }

  if (isOrgField && (cond.operator === 'eq' || cond.operator === 'in') && vs?.kind === 'literal') {
    return {
      field: fieldKey,
      operator: 'org_self_and_descendants',
      orgTreeMode: 'self_and_descendants',
      valueSource: {
        kind: 'literal',
        values: dedupNonEmptyStrings(vs.values),
        orgTreeMode: 'self_and_descendants',
      },
    };
  }

  return {
    field: fieldKey,
    operator: cond.operator,
    ...(isLegacyOrgSubtreeOp ? { orgTreeMode: 'self_and_descendants' as const } : {}),
    ...(vs?.kind === 'literal'
      ? {
          valueSource: {
            kind: 'literal' as const,
            values: dedupNonEmptyStrings(vs.values),
            ...(isLegacyOrgSubtreeOp ? { orgTreeMode: 'self_and_descendants' as const } : {}),
          },
        }
      : {}),
  };
}

function mapOrgTreeModeToV3Operator(mode: OrgTreeMatchMode): DataSourceConditionOperatorV3 {
  switch (mode) {
    case 'exact':
      return 'org_exact';
    case 'self_and_ancestors':
      return 'org_self_and_ancestors';
    case 'ancestors_self_and_descendants':
      return 'org_ancestors_self_and_descendants';
    case 'self_and_descendants':
    default:
      return 'org_self_and_descendants';
  }
}

function canonicalizeV3ConditionGroupForMigration(
  group: DataSourceConditionGroupV3,
  fieldMap: ReadonlyMap<string, DomainPermissionDataSourceFieldMeta>,
): DataSourceConditionGroupV3 {
  const canonicalizeCondition = (cond: DataSourceConditionV3): DataSourceConditionV3 => {
    const fieldMeta = fieldMap.get(cond.field);
    if (
      fieldMeta?.type === 'org_hierarchy' &&
      (cond.operator === 'eq' || cond.operator === 'in')
    ) {
      const allowedOps = fieldMeta.operators ?? [];
      const canUseOp = (op: DataSourceConditionOperatorV3): boolean =>
        allowedOps.length === 0 || allowedOps.includes(op);

      if (cond.valueSource?.kind === 'current_user_org' && canUseOp('org_matches_user')) {
        const mode: OrgTreeMatchMode =
          cond.valueSource.orgTreeMode ?? cond.orgTreeMode ?? 'self_and_descendants';
        return {
          field: cond.field,
          operator: 'org_matches_user',
          orgTreeMode: mode,
          valueSource: { kind: 'current_user_org', orgTreeMode: mode },
        };
      }
      if (cond.valueSource?.kind === 'literal') {
        const effectiveMode: OrgTreeMatchMode =
          cond.orgTreeMode ??
          cond.valueSource.orgTreeMode ??
          (cond.operator === 'eq' ? 'self_and_descendants' : 'exact');
        const mappedOp = mapOrgTreeModeToV3Operator(effectiveMode);
        if (canUseOp(mappedOp)) {
          return {
            field: cond.field,
            operator: mappedOp,
            orgTreeMode: effectiveMode,
            valueSource: {
              kind: 'literal',
              values: dedupNonEmptyStrings(cond.valueSource.values),
              orgTreeMode: effectiveMode,
            },
          };
        }
      }
    }
    return cond;
  };

  const conditions = (group.conditions ?? []).map(canonicalizeCondition);
  const groups = (group.groups ?? []).map((sub) =>
    canonicalizeV3ConditionGroupForMigration(sub, fieldMap),
  );
  return {
    combinator: group.combinator === 'or' ? 'or' : 'and',
    conditions,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

export function migrateDataSourceRuleToV3(
  rule: DataSourceRule,
  dsMeta?: DomainPermissionDataSourceMeta,
  catalog?: DomainPermissionsCatalog,
): DataSourcePolicyV3 {
  const defaultActions = resolveDefaultDataSourceActions(dsMeta, catalog);
  if (isDataSourcePolicyV3(rule)) {
    const cloned = cloneDataSourcePolicyV3(rule);
    const fieldMap = buildDataSourceFieldMap(dsMeta);
    const recordScope: DataSourceRecordScopeV3 =
      cloned.recordScope.kind === 'conditions'
        ? {
            kind: 'conditions',
            conditionGroup: canonicalizeV3ConditionGroupForMigration(
              cloned.recordScope.conditionGroup,
              fieldMap,
            ),
          }
        : cloned.recordScope;
    if (!cloned.enabled) {
      return {
        ...cloned,
        recordScope,
        enabled: false,
        actions: [],
      };
    }
    return {
      ...cloned,
      recordScope,
      enabled: true,
      actions: cloned.actions.length > 0 ? cloned.actions : [...defaultActions],
    };
  }

  const defaultOrgField = resolveDefaultOrgFieldKey(dsMeta);
  switch (rule.mode) {
    case 'denied':
      return {
        enabled: false,
        actions: [],
        recordScope: { kind: 'all' },
      };
    case 'all':
      return {
        enabled: true,
        actions: [...defaultActions],
        recordScope: { kind: 'all' },
      };
    case 'org_bound': {
      const orgTreeMode: OrgTreeMatchMode =
        rule.orgBindingMode === 'l1' || rule.orgBindingMode === 'ancestors_self_and_descendants'
          ? 'ancestors_self_and_descendants'
          : 'self_and_descendants';
      return {
        enabled: true,
        actions: [...defaultActions],
        recordScope: {
          kind: 'related_to_me',
          targets: [
            {
              kind: 'org_field',
              field: defaultOrgField,
              orgTreeMode,
            },
          ],
        },
      };
    }
    case 'manual': {
      const vals = dedupNonEmptyStrings(rule.manualValues ?? []);
      if (vals.includes('*')) {
        return {
          enabled: true,
          actions: [...defaultActions],
          recordScope: { kind: 'all' },
        };
      }
      if (vals.length === 0) {
        return {
          enabled: false,
          actions: [],
          recordScope: { kind: 'all' },
        };
      }
      return {
        enabled: true,
        actions: [...defaultActions],
        recordScope: {
          kind: 'conditions',
          conditionGroup: {
            combinator: 'and',
            conditions: [
              {
                field: defaultOrgField,
                operator: 'org_self_and_descendants',
                orgTreeMode: 'self_and_descendants',
                valueSource: {
                  kind: 'literal',
                  values: vals,
                  orgTreeMode: 'self_and_descendants',
                },
              },
            ],
          },
        },
      };
    }
    case 'expression': {
      const expr = rule.expression;
      if (!expr || !Array.isArray(expr.conditions) || expr.conditions.length === 0) {
        return {
          enabled: false,
          actions: [],
          recordScope: { kind: 'all' },
        };
      }
      return {
        enabled: true,
        actions: [...defaultActions],
        recordScope: {
          kind: 'conditions',
          conditionGroup: {
            combinator: expr.combinator === 'any' ? 'or' : 'and',
            conditions: expr.conditions.map((c) => migrateLegacyExpressionConditionToV3(c, dsMeta)),
          },
        },
      };
    }
  }
}

function isSimpleDefaultOrgBoundPolicyV3(
  policy: DataSourcePolicyV3,
  defaultOrgField: string,
): boolean {
  if (!policy.enabled || policy.recordScope.kind !== 'related_to_me') {
    return false;
  }
  const targets = policy.recordScope.targets;
  return (
    targets.length === 1 &&
    targets[0]?.kind === 'org_field' &&
    targets[0].field === defaultOrgField &&
    targets[0].orgTreeMode === 'self_and_descendants'
  );
}

function isSimpleDefaultManualPolicyV3(
  policy: DataSourcePolicyV3,
  defaultOrgField: string,
): boolean {
  if (!policy.enabled || policy.recordScope.kind !== 'conditions') {
    return false;
  }
  const group = policy.recordScope.conditionGroup;
  if (group.combinator !== 'and' || (group.groups && group.groups.length > 0)) {
    return false;
  }
  if (group.conditions.length !== 1) {
    return false;
  }
  const cond = group.conditions[0]!;
  return (
    cond.field === defaultOrgField &&
    cond.operator === 'org_self_and_descendants' &&
    cond.valueSource?.kind === 'literal'
  );
}

export function isExpressionLikeDataSourceRule(
  rule: DataSourceRule | undefined,
  dsMeta?: DomainPermissionDataSourceMeta,
  catalog?: DomainPermissionsCatalog,
): boolean {
  if (!rule) {
    return false;
  }
  if (isDataSourceLegacyRule(rule)) {
    return rule.mode === 'expression';
  }
  if (!rule.enabled || rule.recordScope.kind === 'all') {
    return false;
  }
  const defaultOrgField = resolveDefaultOrgFieldKey(dsMeta);
  const policy = migrateDataSourceRuleToV3(rule, dsMeta, catalog);
  return (
    !isSimpleDefaultOrgBoundPolicyV3(policy, defaultOrgField) &&
    !isSimpleDefaultManualPolicyV3(policy, defaultOrgField)
  );
}

function migratePageConfigsToV3(
  rawPageConfigs: Readonly<Record<string, PageAccessConfigV2>> | undefined,
  catalog?: DomainPermissionsCatalog,
): Record<string, PageAccessConfigV2> {
  const out: Record<string, PageAccessConfigV2> = {};
  if (!rawPageConfigs || !isPlainObject(rawPageConfigs)) {
    return out;
  }
  const pageMetaById = new Map((catalog?.pages ?? []).map((p) => [p.id, p]));
  const varMetaByKey = new Map((catalog?.variables ?? []).map((v) => [v.key, v]));

  for (const [pageId, pageCfg] of Object.entries(rawPageConfigs)) {
    const trimmedPage = pageId.trim();
    if (!trimmedPage || FORBIDDEN_KEYS.has(pageId) || FORBIDDEN_KEYS.has(trimmedPage)) {
      continue;
    }
    if (pageMetaById.size > 0 && trimmedPage !== '*' && !pageMetaById.has(trimmedPage)) {
      continue;
    }

    const pageMeta = pageMetaById.get(trimmedPage);
    if (isZeroVariablePage(pageMeta)) {
      out[trimmedPage] = {};
      continue;
    }

    if (!pageCfg || !isPlainObjectValue(pageCfg)) {
      out[trimmedPage] = {};
      continue;
    }

    const variantMode: PageVariantMode | undefined =
      pageCfg.variantMode === 'inherit' || pageCfg.variantMode === 'override'
        ? pageCfg.variantMode
        : undefined;

    if (variantMode === 'inherit') {
      out[trimmedPage] = { variantMode: 'inherit' };
      continue;
    }

    if (!pageCfg.variables || !isPlainObjectValue(pageCfg.variables)) {
      out[trimmedPage] = variantMode !== undefined ? { variantMode } : {};
      continue;
    }

    const allowedPageVarKeys =
      pageMeta?.variableKeys !== undefined
        ? new Set<string>([
            ...pageMeta.variableKeys,
            ...(pageMeta.headerBindings ?? []).map((b) => b.variableKey),
          ])
        : null;

    const migratedVars: Record<string, PageVariableRuleV2> = {};
    for (const [varKey, varRule] of Object.entries(pageCfg.variables)) {
      const trimmedVarKey = varKey.trim();
      if (
        !trimmedVarKey ||
        FORBIDDEN_KEYS.has(varKey) ||
        FORBIDDEN_KEYS.has(trimmedVarKey) ||
        !isPlainObjectValue(varRule)
      ) {
        continue;
      }
      if (allowedPageVarKeys !== null && !allowedPageVarKeys.has(trimmedVarKey)) {
        continue;
      }
      migratedVars[trimmedVarKey] = migratePageVariableRuleToV3(
        trimmedVarKey,
        varRule,
        varMetaByKey.get(trimmedVarKey),
      );
    }

    out[trimmedPage] = {
      ...(variantMode !== undefined ? { variantMode } : {}),
      ...(Object.keys(migratedVars).length > 0 ? { variables: migratedVars } : {}),
    };
  }

  return out;
}

function migrateGlobalVariantsToV3(
  rawGlobalVariants: Readonly<Record<string, PageVariableRuleV2>> | undefined,
  catalog?: DomainPermissionsCatalog,
): Record<string, PageVariableRuleV2> | undefined {
  if (!rawGlobalVariants || !isPlainObject(rawGlobalVariants)) {
    return undefined;
  }
  const varMetaByKey = new Map((catalog?.variables ?? []).map((v) => [v.key, v]));
  const out: Record<string, PageVariableRuleV2> = {};
  for (const [varKey, varRule] of Object.entries(rawGlobalVariants)) {
    const trimmedVarKey = varKey.trim();
    if (
      !trimmedVarKey ||
      FORBIDDEN_KEYS.has(varKey) ||
      FORBIDDEN_KEYS.has(trimmedVarKey) ||
      !isPlainObjectValue(varRule)
    ) {
      continue;
    }
    if (varMetaByKey.size > 0 && !varMetaByKey.has(trimmedVarKey)) {
      continue;
    }
    out[trimmedVarKey] = migratePageVariableRuleToV3(
      trimmedVarKey,
      varRule,
      varMetaByKey.get(trimmedVarKey),
    );
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function migratePermissionRuleToV3(
  rule: PermissionRuleV2,
  catalog?: DomainPermissionsCatalog,
): PermissionRuleV2 | null {
  const cloned = clonePermissionRuleV2(rule);
  if (!cloned) {
    return null;
  }
  const dsMetaByKey = new Map((catalog?.dataSources ?? []).map((ds) => [ds.key, ds]));
  const globalVariants = migrateGlobalVariantsToV3(cloned.globalVariants, catalog);
  const pageConfigs = migratePageConfigsToV3(cloned.pageConfigs, catalog);
  const dataSourcePolicies: Record<string, DataSourcePolicyV3> = {};
  for (const [dsKey, dsRule] of Object.entries(cloned.dataSourcePolicies)) {
    if (!dsRule || FORBIDDEN_KEYS.has(dsKey)) {
      continue;
    }
    dataSourcePolicies[dsKey] = migrateDataSourceRuleToV3(
      dsRule,
      dsMetaByKey.get(dsKey),
      catalog,
    );
  }
  const { globalVariants: _prevGlobalVariants, ...clonedBase } = cloned;
  return {
    ...clonedBase,
    ...(globalVariants !== undefined ? { globalVariants } : {}),
    pageConfigs,
    dataSourcePolicies,
  };
}

function isZeroDefaultVariableRule(vars: PageVariablesRule): boolean {
  return (
    vars.mode === 'manual' &&
    vars.allowUnfilteredAll === false &&
    dedupNonEmptyStrings(vars.manualValues).length === 0
  );
}

function isZeroDefaultPagePolicy(
  rule: PagePolicyRule,
  catalog?: DomainPermissionsCatalog,
): boolean {
  const alwaysIncludedSet = new Set(getAlwaysIncludedPages(catalog));
  if (catalog?.defaultLandingRoute) {
    alwaysIncludedSet.add(catalog.defaultLandingRoute);
  }
  const rawPages = dedupNonEmptyStrings(rule.allowedPages);
  const hasConfigurablePage = rawPages.some((p) => !alwaysIncludedSet.has(p));
  return !hasConfigurablePage && isZeroDefaultVariableRule(rule.variables);
}

function isZeroDefaultDataSourceRules(rules: DataSourcePolicySet): boolean {
  return Object.values(rules).every(
    (r) => !r || (isDataSourcePolicyV3(r) ? !r.enabled : r.mode === 'denied'),
  );
}

function hasNonEmptyDataSourceMap(
  record: Readonly<Record<string, Partial<DataSourcePolicySet>>> | undefined,
): boolean {
  if (!record) {
    return false;
  }
  for (const set of Object.values(record)) {
    if (set && Object.keys(set).length > 0) {
      return true;
    }
  }
  return false;
}

function hasNonZeroLegacyPolicies(
  config: Pick<PermissionsPolicyConfig, 'pagePolicies' | 'dataSourcePolicies'>,
  catalog?: DomainPermissionsCatalog,
): boolean {
  if (
    Object.keys(config.pagePolicies.roleRules ?? {}).length > 0 ||
    hasNonEmptyDataSourceMap(config.dataSourcePolicies.roleRules) ||
    Object.keys(config.pagePolicies.deptRules ?? {}).length > 0 ||
    Object.keys(config.pagePolicies.userOverrides ?? {}).length > 0 ||
    hasNonEmptyDataSourceMap(config.dataSourcePolicies.deptRules) ||
    hasNonEmptyDataSourceMap(config.dataSourcePolicies.userOverrides)
  ) {
    return true;
  }
  if (!isZeroDefaultPagePolicy(config.pagePolicies.defaultPolicy, catalog)) {
    return true;
  }
  if (!isZeroDefaultDataSourceRules(config.dataSourcePolicies.defaultRules)) {
    return true;
  }
  return false;
}

function convertLegacyPageVariablesToV2(vars: PageVariablesRule): PageVariableRuleV2 {
  if (vars.mode === 'all') {
    return {
      mode: 'all',
      allowUnfilteredAll: true,
    };
  }
  if (vars.mode === 'org_bound') {
    const orgTreeMode = resolvePageOrgDynamicMode(vars.orgBindingMode);
    return {
      mode: 'dynamic',
      allowUnfilteredAll: false,
      orgTreeMode,
      dynamicBinding: pageOrgDynamicModeToDynamicBinding(orgTreeMode),
    };
  }
  return {
    mode: 'manual',
    allowUnfilteredAll: vars.allowUnfilteredAll,
    manualValues: dedupNonEmptyStrings(vars.manualValues),
  };
}

function convertLegacyPagePolicyRuleToPageConfigs(
  rule: PagePolicyRule,
  orgVarKey: string,
  alwaysIncluded: readonly string[],
): Record<string, PageAccessConfigV2> {
  const rawPages = dedupNonEmptyStrings(rule.allowedPages);
  const v2Var = convertLegacyPageVariablesToV2(rule.variables);
  if (rawPages.includes('*')) {
    return {
      '*': { variables: { [orgVarKey]: v2Var } },
    };
  }
  const out: Record<string, PageAccessConfigV2> = {};
  if (rawPages.length > 0) {
    for (const pageId of rawPages) {
      out[pageId] = { variables: { [orgVarKey]: clonePageVariableRuleV2(v2Var) } };
    }
    return out;
  }
  if (!isZeroDefaultVariableRule(rule.variables) && alwaysIncluded.length > 0) {
    out[alwaysIncluded[0]!] = { variables: { [orgVarKey]: v2Var } };
  }
  return out;
}

function encodeMigratedIdPart(raw: string): string {
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (safe === raw && safe.length > 0 && safe.length <= 36) {
    return safe;
  }
  const hash = sha256Hex(raw).slice(0, 10);
  const prefix = safe.replace(/^_+|_+$/g, '').slice(0, 18);
  return prefix ? `${prefix}_${hash}` : `h_${hash}`;
}

function findDescendantDeptRuleKeys(
  parentDeptKey: string,
  allDeptKeys: readonly string[],
  nodeIndex: UnifiedOrgNodeIndex,
): string[] {
  const parentLower = parentDeptKey.toLowerCase();
  const parentNodes = new Set<string>();
  const directParent = nodeIndex.byKey.get(parentDeptKey);
  if (directParent) {
    parentNodes.add(directParent.key);
  }
  for (const node of nodeIndex.byToken.get(parentLower) ?? []) {
    parentNodes.add(node.key);
  }

  const descendants: string[] = [];
  for (const candidateKey of allDeptKeys) {
    if (candidateKey === parentDeptKey) {
      continue;
    }
    const candLower = candidateKey.toLowerCase();
    if (candLower.startsWith(`${parentLower}::`)) {
      descendants.push(candidateKey);
      continue;
    }
    if (parentNodes.size === 0) {
      continue;
    }
    const candNodes = [
      ...(nodeIndex.byKey.get(candidateKey) ? [nodeIndex.byKey.get(candidateKey)!] : []),
      ...(nodeIndex.byToken.get(candLower) ?? []),
    ];
    let isDesc = false;
    for (const startNode of candNodes) {
      if (parentNodes.has(startNode.key)) {
        continue;
      }
      let curr = startNode.parentKey;
      const visited = new Set<string>([startNode.key]);
      while (curr && !visited.has(curr)) {
        visited.add(curr);
        if (parentNodes.has(curr)) {
          isDesc = true;
          break;
        }
        curr = nodeIndex.byKey.get(curr)?.parentKey;
      }
      if (isDesc) {
        break;
      }
    }
    if (isDesc) {
      descendants.push(candidateKey);
    }
  }
  return descendants;
}

function normalizeLegacyBaseFields(config: PermissionsPolicyConfig): Omit<
  PermissionsPolicyConfig,
  'schemaVersion' | 'rules'
> {
  const cloned = cloneUnknown(config);
  const rawPagePolicies = cloned.pagePolicies;
  const rawPageRoleRules = isPlainObject(rawPagePolicies.roleRules) ? rawPagePolicies.roleRules : {};
  const promotedDefaultPageRule =
    Object.hasOwn(rawPageRoleRules, DEFAULT_FALLBACK_ROLE_ID) &&
    rawPageRoleRules[DEFAULT_FALLBACK_ROLE_ID] !== undefined
      ? (rawPageRoleRules[DEFAULT_FALLBACK_ROLE_ID] as PagePolicyRule)
      : undefined;

  const pageRoleRules: Record<string, PagePolicyRule> = {};
  for (const [roleId, rule] of Object.entries(rawPageRoleRules)) {
    const trimmed = roleId.trim();
    if (
      !trimmed ||
      FORBIDDEN_KEYS.has(trimmed) ||
      trimmed === DEFAULT_FALLBACK_ROLE_ID ||
      isReservedSuperAdminRoleIdOrName(trimmed) ||
      !rule
    ) {
      continue;
    }
    pageRoleRules[trimmed] = clonePagePolicyRule(rule as PagePolicyRule);
  }

  const pageDeptRules: Record<string, PagePolicyRule> = {};
  for (const [k, rule] of Object.entries(rawPagePolicies.deptRules ?? {})) {
    if (!FORBIDDEN_KEYS.has(k) && k.trim().length > 0 && rule) {
      pageDeptRules[k.trim()] = clonePagePolicyRule(rule);
    }
  }

  const pageUserOverrides: Record<string, PagePolicyRule> = {};
  for (const [k, rule] of Object.entries(rawPagePolicies.userOverrides ?? {})) {
    if (!FORBIDDEN_KEYS.has(k) && k.trim().length > 0 && rule) {
      pageUserOverrides[k.trim()] = clonePagePolicyRule(rule);
    }
  }

  const effectiveDefaultPagePolicy = rawPagePolicies.defaultPolicy
    ? clonePagePolicyRule(rawPagePolicies.defaultPolicy)
    : promotedDefaultPageRule
      ? clonePagePolicyRule(promotedDefaultPageRule)
      : {
          allowedPages: [],
          variables: { mode: 'manual' as const, allowUnfilteredAll: false, manualValues: [] },
        };

  const rawDsPolicies = cloned.dataSourcePolicies;
  const rawDsRoleRules = isPlainObject(rawDsPolicies.roleRules) ? rawDsPolicies.roleRules : {};
  const promotedDefaultDsRules =
    Object.hasOwn(rawDsRoleRules, DEFAULT_FALLBACK_ROLE_ID) &&
    rawDsRoleRules[DEFAULT_FALLBACK_ROLE_ID] !== undefined
      ? (rawDsRoleRules[DEFAULT_FALLBACK_ROLE_ID] as Partial<DataSourcePolicySet>)
      : undefined;

  const dsRoleRules: Record<string, Partial<DataSourcePolicySet>> = {};
  for (const [roleId, ruleSet] of Object.entries(rawDsRoleRules)) {
    const trimmed = roleId.trim();
    if (
      !trimmed ||
      FORBIDDEN_KEYS.has(trimmed) ||
      trimmed === DEFAULT_FALLBACK_ROLE_ID ||
      isReservedSuperAdminRoleIdOrName(trimmed) ||
      !ruleSet
    ) {
      continue;
    }
    dsRoleRules[trimmed] = cloneDataSourcePolicySet(ruleSet as Partial<DataSourcePolicySet>);
  }

  const dsDeptRules: Record<string, Partial<DataSourcePolicySet>> = {};
  for (const [k, ruleSet] of Object.entries(rawDsPolicies.deptRules ?? {})) {
    if (!FORBIDDEN_KEYS.has(k) && k.trim().length > 0 && ruleSet) {
      dsDeptRules[k.trim()] = cloneDataSourcePolicySet(ruleSet);
    }
  }

  const dsUserOverrides: Record<string, Partial<DataSourcePolicySet>> = {};
  for (const [k, ruleSet] of Object.entries(rawDsPolicies.userOverrides ?? {})) {
    if (!FORBIDDEN_KEYS.has(k) && k.trim().length > 0 && ruleSet) {
      dsUserOverrides[k.trim()] = cloneDataSourcePolicySet(ruleSet);
    }
  }

  const rawDefaultDsRules = cloneDataSourcePolicySet(rawDsPolicies.defaultRules);
  const effectiveDefaultDsRules =
    Object.keys(rawDefaultDsRules).length > 0 || !promotedDefaultDsRules
      ? rawDefaultDsRules
      : cloneDataSourcePolicySet(promotedDefaultDsRules);

  return {
    updatedAt: cloned.updatedAt,
    updatedBy: cloned.updatedBy,
    revision: cloned.revision,
    roles: normalizeRolesList(cloned.roles),
    userRoleAssignments: normalizeUserRoleAssignments(cloned.userRoleAssignments),
    loginAllowlist: normalizeLoginAllowlistConfig(cloned.loginAllowlist),
    pagePolicies: {
      defaultPolicy: effectiveDefaultPagePolicy,
      roleRules: pageRoleRules,
      deptRules: pageDeptRules,
      userOverrides: pageUserOverrides,
    },
    dataSourcePolicies: {
      defaultRules: effectiveDefaultDsRules,
      roleRules: dsRoleRules,
      deptRules: dsDeptRules,
      userOverrides: dsUserOverrides,
    },
  };
}

function buildMigratedRulesFromLegacy(
  base: Omit<PermissionsPolicyConfig, 'schemaVersion' | 'rules'>,
  catalog?: DomainPermissionsCatalog,
): PermissionRuleV2[] {
  const rules: PermissionRuleV2[] = [];
  const catalogNormalized = catalog !== undefined;
  const migratedTs = base.updatedAt || new Date(0).toISOString();
  const orgVarKey = getPrimaryOrgHierarchyVariableKey(catalog);
  const alwaysIncluded = getAlwaysIncludedPages(catalog);
  const nodeIndex = buildUnifiedOrgNodeIndex(catalog);
  const roleNameById = new Map((base.roles ?? []).map((r) => [r.id, r.name]));

  const pageRoleRules = base.pagePolicies.roleRules ?? {};
  const dsRoleRules = base.dataSourcePolicies.roleRules ?? {};
  const roleKeysWithRules = new Set<string>([
    ...Object.keys(pageRoleRules),
    ...Object.keys(dsRoleRules),
  ]);
  const allRoleIds = dedupNonEmptyStrings([
    ...(base.roles ?? []).map((r) => r.id).filter((id) => roleKeysWithRules.has(id)),
    ...Object.keys(pageRoleRules),
    ...Object.keys(dsRoleRules),
  ]);
  for (const roleId of allRoleIds) {
    const pRule = Object.hasOwn(pageRoleRules, roleId) ? pageRoleRules[roleId] : undefined;
    const dsSet = Object.hasOwn(dsRoleRules, roleId) ? dsRoleRules[roleId] : undefined;
    const clonedDs = dsSet ? cloneDataSourcePolicySet(dsSet) : {};
    if (!pRule && Object.keys(clonedDs).length === 0) {
      continue;
    }
    const roleName = roleNameById.get(roleId) ?? roleId;
    rules.push({
      id: `migrated_role_${encodeMigratedIdPart(roleId)}`,
      name: roleName,
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [{ dimension: 'role', operator: 'in', values: [roleId] }],
      },
      pageConfigs: pRule
        ? convertLegacyPagePolicyRuleToPageConfigs(pRule, orgVarKey, alwaysIncluded)
        : {},
      dataSourcePolicies: clonedDs,
      createdAt: migratedTs,
      updatedAt: migratedTs,
      sourceOrigin: {
        kind: 'role_rule',
        key: roleId,
        label: roleName,
        catalogNormalized,
      },
    });
  }

  const pageUserOverrides = base.pagePolicies.userOverrides ?? {};
  const pageDeptRules = base.pagePolicies.deptRules ?? {};
  const pageUserKeys = Object.keys(pageUserOverrides);
  const pageDeptKeys = Object.keys(pageDeptRules);
  const hasPageOverrides = pageUserKeys.length > 0 || pageDeptKeys.length > 0;

  const dsUserOverrides = base.dataSourcePolicies.userOverrides ?? {};
  const dsDeptRules = base.dataSourcePolicies.deptRules ?? {};
  const dsDefaultRules = base.dataSourcePolicies.defaultRules ?? {};

  const overrideDsKeySet = new Set<string>();
  for (const set of Object.values(dsUserOverrides)) {
    for (const dsKey of Object.keys(set ?? {})) {
      overrideDsKeySet.add(dsKey);
    }
  }
  for (const set of Object.values(dsDeptRules)) {
    for (const dsKey of Object.keys(set ?? {})) {
      overrideDsKeySet.add(dsKey);
    }
  }
  const overrideDsKeys = Array.from(overrideDsKeySet);
  const defaultOnlyDsKeys = Object.keys(dsDefaultRules).filter((k) => !overrideDsKeySet.has(k));
  const hasDsOverrides = overrideDsKeys.length > 0;

  const hasNonZeroDefaultPages = !isZeroDefaultPagePolicy(base.pagePolicies.defaultPolicy, catalog);
  const hasNonZeroDefaultDs = !isZeroDefaultDataSourceRules(dsDefaultRules);

  if (!hasPageOverrides && !hasDsOverrides) {
    if (hasNonZeroDefaultPages || hasNonZeroDefaultDs) {
      rules.push({
        id: 'migrated_default',
        name: BUILTIN_DEFAULT_ROLE.name,
        enabled: true,
        scope: {
          combinator: 'and',
          conditions: [{ dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] }],
        },
        pageConfigs: hasNonZeroDefaultPages
          ? convertLegacyPagePolicyRuleToPageConfigs(
              base.pagePolicies.defaultPolicy,
              orgVarKey,
              alwaysIncluded,
            )
          : {},
        dataSourcePolicies: cloneDataSourcePolicySet(dsDefaultRules),
        createdAt: migratedTs,
        updatedAt: migratedTs,
        sourceOrigin: {
          kind: 'default_policy',
          key: DEFAULT_FALLBACK_ROLE_ID,
          label: BUILTIN_DEFAULT_ROLE.name,
          catalogNormalized,
        },
      });
    }
    return rules;
  }

  for (const [userKey, pRule] of Object.entries(pageUserOverrides)) {
    rules.push({
      id: `migrated_page_user_${encodeMigratedIdPart(userKey)}`,
      name: `${BUILTIN_DEFAULT_ROLE.name} - ${userKey}`,
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [
          { dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] },
          { dimension: 'user', operator: 'in', values: [userKey] },
        ],
      },
      pageConfigs: convertLegacyPagePolicyRuleToPageConfigs(pRule, orgVarKey, alwaysIncluded),
      dataSourcePolicies: {},
      createdAt: migratedTs,
      updatedAt: migratedTs,
      sourceOrigin: {
        kind: 'user_override',
        key: userKey,
        catalogNormalized,
      },
    });
  }

  for (const [deptKey, pRule] of Object.entries(pageDeptRules)) {
    const descendants = findDescendantDeptRuleKeys(deptKey, pageDeptKeys, nodeIndex);
    const conditions: RuleScopeCondition[] = [
      { dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] },
      { dimension: 'org_unit', operator: 'in', values: [deptKey] },
    ];
    if (pageUserKeys.length > 0) {
      conditions.push({ dimension: 'user', operator: 'not_in', values: [...pageUserKeys] });
    }
    if (descendants.length > 0) {
      conditions.push({ dimension: 'org_unit', operator: 'not_in', values: descendants });
    }
    rules.push({
      id: `migrated_page_dept_${encodeMigratedIdPart(deptKey)}`,
      name: `${BUILTIN_DEFAULT_ROLE.name} - ${deptKey}`,
      enabled: true,
      scope: { combinator: 'and', conditions },
      pageConfigs: convertLegacyPagePolicyRuleToPageConfigs(pRule, orgVarKey, alwaysIncluded),
      dataSourcePolicies: {},
      createdAt: migratedTs,
      updatedAt: migratedTs,
      sourceOrigin: {
        kind: 'dept_rule',
        key: deptKey,
        catalogNormalized,
      },
    });
  }

  if (hasNonZeroDefaultPages) {
    const conditions: RuleScopeCondition[] = [
      { dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] },
    ];
    if (pageUserKeys.length > 0) {
      conditions.push({ dimension: 'user', operator: 'not_in', values: [...pageUserKeys] });
    }
    if (pageDeptKeys.length > 0) {
      conditions.push({ dimension: 'org_unit', operator: 'not_in', values: [...pageDeptKeys] });
    }
    rules.push({
      id: 'migrated_page_default',
      name: BUILTIN_DEFAULT_ROLE.name,
      enabled: true,
      scope: { combinator: 'and', conditions },
      pageConfigs: convertLegacyPagePolicyRuleToPageConfigs(
        base.pagePolicies.defaultPolicy,
        orgVarKey,
        alwaysIncluded,
      ),
      dataSourcePolicies: {},
      createdAt: migratedTs,
      updatedAt: migratedTs,
      sourceOrigin: {
        kind: 'default_policy',
        key: DEFAULT_FALLBACK_ROLE_ID,
        label: BUILTIN_DEFAULT_ROLE.name,
        catalogNormalized,
      },
    });
  }

  if (defaultOnlyDsKeys.length > 0 && (hasNonZeroDefaultDs || hasDsOverrides)) {
    const defaultOnlySet: Record<string, DataSourceRule> = {};
    for (const dsKey of defaultOnlyDsKeys) {
      const rule = dsDefaultRules[dsKey];
      if (rule) {
        defaultOnlySet[dsKey] = cloneDataSourceRule(rule);
      }
    }
    if (Object.keys(defaultOnlySet).length > 0) {
      rules.push({
        id: 'migrated_ds_default',
        name: `${BUILTIN_DEFAULT_ROLE.name} (Data)`,
        enabled: true,
        scope: {
          combinator: 'and',
          conditions: [{ dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] }],
        },
        pageConfigs: {},
        dataSourcePolicies: defaultOnlySet,
        createdAt: migratedTs,
        updatedAt: migratedTs,
        sourceOrigin: {
          kind: 'default_policy',
          key: DEFAULT_FALLBACK_ROLE_ID,
          label: BUILTIN_DEFAULT_ROLE.name,
          catalogNormalized,
        },
      });
    }
  }

  for (const [userKey, ruleSet] of Object.entries(dsUserOverrides)) {
    const clonedSet = cloneDataSourcePolicySet(ruleSet);
    if (Object.keys(clonedSet).length === 0) {
      continue;
    }
    rules.push({
      id: `migrated_ds_user_${encodeMigratedIdPart(userKey)}`,
      name: `${BUILTIN_DEFAULT_ROLE.name} - ${userKey} (Data)`,
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [
          { dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] },
          { dimension: 'user', operator: 'in', values: [userKey] },
        ],
      },
      pageConfigs: {},
      dataSourcePolicies: clonedSet,
      createdAt: migratedTs,
      updatedAt: migratedTs,
      sourceOrigin: {
        kind: 'user_override',
        key: userKey,
        catalogNormalized,
      },
    });
  }

  for (const dsKey of overrideDsKeys) {
    const uKeysForDs = Object.entries(dsUserOverrides)
      .filter(([, set]) => set && Object.hasOwn(set, dsKey) && set[dsKey] !== undefined)
      .map(([k]) => k);
    const dKeysForDs = Object.entries(dsDeptRules)
      .filter(([, set]) => set && Object.hasOwn(set, dsKey) && set[dsKey] !== undefined)
      .map(([k]) => k);

    for (const deptKey of dKeysForDs) {
      const dsRule = dsDeptRules[deptKey]?.[dsKey];
      if (!dsRule) {
        continue;
      }
      const descendants = findDescendantDeptRuleKeys(deptKey, dKeysForDs, nodeIndex);
      const conditions: RuleScopeCondition[] = [
        { dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] },
        { dimension: 'org_unit', operator: 'in', values: [deptKey] },
      ];
      if (uKeysForDs.length > 0) {
        conditions.push({ dimension: 'user', operator: 'not_in', values: uKeysForDs });
      }
      if (descendants.length > 0) {
        conditions.push({ dimension: 'org_unit', operator: 'not_in', values: descendants });
      }
      rules.push({
        id: `migrated_ds_dept_${encodeMigratedIdPart(`${deptKey}__${dsKey}`)}`,
        name: `${BUILTIN_DEFAULT_ROLE.name} - ${deptKey} (${dsKey})`,
        enabled: true,
        scope: { combinator: 'and', conditions },
        pageConfigs: {},
        dataSourcePolicies: { [dsKey]: cloneDataSourceRule(dsRule) },
        createdAt: migratedTs,
        updatedAt: migratedTs,
        sourceOrigin: {
          kind: 'dept_rule',
          key: deptKey,
          catalogNormalized,
        },
      });
    }

    if (Object.hasOwn(dsDefaultRules, dsKey) && dsDefaultRules[dsKey] !== undefined) {
      const conditions: RuleScopeCondition[] = [
        { dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] },
      ];
      if (uKeysForDs.length > 0) {
        conditions.push({ dimension: 'user', operator: 'not_in', values: uKeysForDs });
      }
      if (dKeysForDs.length > 0) {
        conditions.push({ dimension: 'org_unit', operator: 'not_in', values: dKeysForDs });
      }
      rules.push({
        id: `migrated_ds_default_${encodeMigratedIdPart(dsKey)}`,
        name: `${BUILTIN_DEFAULT_ROLE.name} (${dsKey})`,
        enabled: true,
        scope: { combinator: 'and', conditions },
        pageConfigs: {},
        dataSourcePolicies: { [dsKey]: cloneDataSourceRule(dsDefaultRules[dsKey]!) },
        createdAt: migratedTs,
        updatedAt: migratedTs,
        sourceOrigin: {
          kind: 'default_policy',
          key: DEFAULT_FALLBACK_ROLE_ID,
          label: BUILTIN_DEFAULT_ROLE.name,
          catalogNormalized,
        },
      });
    }
  }

  return rules;
}

export function migratePermissionsConfigV1ToV2(
  config: PermissionsPolicyConfig,
  catalog?: DomainPermissionsCatalog,
): PermissionsPolicyConfig {
  const base = normalizeLegacyBaseFields(config);
  if (config.schemaVersion === 2 && Array.isArray(config.rules)) {
    return {
      schemaVersion: 2,
      ...base,
      rules: normalizePermissionRulesList(config.rules),
    };
  }
  const rules = buildMigratedRulesFromLegacy(base, catalog);
  return {
    schemaVersion: 2,
    ...base,
    rules,
  };
}

export function migratePermissionsConfigToV3(
  config: PermissionsPolicyConfig,
  catalog?: DomainPermissionsCatalog,
): PermissionsPolicyConfig {
  const base = normalizeLegacyBaseFields(config);
  let rawRules: PermissionRuleV2[];

  if (Array.isArray(config.rules)) {
    const normalizedRules = normalizePermissionRulesList(config.rules);
    if (
      catalog &&
      normalizedRules.some(
        (r) => r.sourceOrigin !== undefined && r.sourceOrigin.catalogNormalized !== true,
      )
    ) {
      rawRules = resyncLegacyPoliciesIntoRules(
        { schemaVersion: 3, ...base },
        normalizedRules,
        catalog,
      );
    } else {
      rawRules = normalizedRules;
    }
  } else {
    rawRules = buildMigratedRulesFromLegacy(base, catalog);
  }

  const migratedRules: PermissionRuleV2[] = [];
  const seenIds = new Set<string>();
  for (const rawRule of rawRules) {
    const migrated = migratePermissionRuleToV3(rawRule, catalog);
    if (migrated && !seenIds.has(migrated.id)) {
      seenIds.add(migrated.id);
      migratedRules.push(migrated);
    }
  }

  return {
    schemaVersion: 3,
    ...base,
    rules: migratedRules,
  };
}

export function normalizePermissionsPolicyConfig(
  config: PermissionsPolicyConfig,
  catalog?: DomainPermissionsCatalog,
): PermissionsPolicyConfig {
  return migratePermissionsConfigToV3(config, catalog);
}

export function createZeroLegacyPagePolicies(): PagePoliciesConfig {
  return {
    defaultPolicy: {
      allowedPages: [],
      variables: {
        mode: 'manual',
        allowUnfilteredAll: false,
        manualValues: [],
      },
    },
    roleRules: {},
    deptRules: {},
    userOverrides: {},
  };
}

export function createZeroLegacyDataSourcePolicies(
  catalog?: DomainPermissionsCatalog,
): DataSourcePoliciesConfig {
  const defaultRules: Record<string, DataSourceRule> = {};
  for (const ds of catalog?.dataSources ?? []) {
    defaultRules[ds.key] = { mode: 'denied' };
  }
  return {
    defaultRules,
    roleRules: {},
    deptRules: {},
    userOverrides: {},
  };
}

export function resyncLegacyPoliciesIntoRules(
  config: PermissionsPolicyConfig,
  existingRules: readonly PermissionRuleV2[] | undefined,
  catalog?: DomainPermissionsCatalog,
): PermissionRuleV2[] {
  const nativeRules = normalizePermissionRulesList(existingRules)
    .filter((r) => !r.sourceOrigin)
    .map((r) => migratePermissionRuleToV3(r, catalog))
    .filter((r): r is PermissionRuleV2 => r !== null);
  const migratedRaw = buildMigratedRulesFromLegacy(normalizeLegacyBaseFields(config), catalog);
  const migrated = migratedRaw
    .map((r) => migratePermissionRuleToV3(r, catalog))
    .filter((r): r is PermissionRuleV2 => r !== null);

  // Native V2/V3 rules take strict precedence so promoting a migrated_* rule via V2/V3 API can never
  // be silently overwritten by a subsequent legacy /pages or /data-sources compat mutation.
  const usedIds = new Set<string>(nativeRules.map((r) => r.id));
  const disambiguatedMigrated: PermissionRuleV2[] = [];
  for (const rule of migrated) {
    let nextId = rule.id;
    if (usedIds.has(nextId)) {
      let suffix = 1;
      while (usedIds.has(`${rule.id}_legacy_${suffix}`)) {
        suffix += 1;
      }
      nextId = `${rule.id}_legacy_${suffix}`;
    }
    usedIds.add(nextId);
    disambiguatedMigrated.push(nextId === rule.id ? rule : { ...rule, id: nextId });
  }
  return [...disambiguatedMigrated, ...nativeRules];
}

export function removeLegacyPoliciesForMigratedRule(
  config: PermissionsPolicyConfig,
  removedRule: PermissionRuleV2,
  remainingRulesCount: number,
  catalog?: DomainPermissionsCatalog,
): Pick<PermissionsPolicyConfig, 'pagePolicies' | 'dataSourcePolicies'> {
  if (remainingRulesCount === 0) {
    return {
      pagePolicies: createZeroLegacyPagePolicies(),
      dataSourcePolicies: createZeroLegacyDataSourcePolicies(catalog),
    };
  }
  const origin = removedRule.sourceOrigin;
  if (!origin) {
    return {
      pagePolicies: config.pagePolicies,
      dataSourcePolicies: config.dataSourcePolicies,
    };
  }
  const nextPagePolicies: PagePoliciesConfig = {
    defaultPolicy: clonePagePolicyRule(config.pagePolicies.defaultPolicy),
    roleRules: { ...(config.pagePolicies.roleRules ?? {}) },
    deptRules: { ...(config.pagePolicies.deptRules ?? {}) },
    userOverrides: { ...(config.pagePolicies.userOverrides ?? {}) },
  };
  const nextDsPolicies: DataSourcePoliciesConfig = {
    defaultRules: cloneDataSourcePolicySet(config.dataSourcePolicies.defaultRules),
    roleRules: { ...(config.dataSourcePolicies.roleRules ?? {}) },
    deptRules: { ...(config.dataSourcePolicies.deptRules ?? {}) },
    userOverrides: { ...(config.dataSourcePolicies.userOverrides ?? {}) },
  };
  const hadPages = Object.keys(removedRule.pageConfigs).length > 0;
  const isPageMigratedRule =
    hadPages || removedRule.id === 'migrated_default' || removedRule.id.startsWith('migrated_page_');
  const dsKeys = Object.keys(removedRule.dataSourcePolicies);

  if (origin.kind === 'role_rule' && origin.key) {
    delete (nextPagePolicies.roleRules as Record<string, PagePolicyRule>)[origin.key];
    delete (nextDsPolicies.roleRules as Record<string, Partial<DataSourcePolicySet>>)[origin.key];
  } else if (origin.kind === 'user_override' && origin.key) {
    if (isPageMigratedRule) {
      delete (nextPagePolicies.userOverrides as Record<string, PagePolicyRule>)[origin.key];
    }
    if (dsKeys.length > 0 && nextDsPolicies.userOverrides?.[origin.key]) {
      const updatedSet = { ...nextDsPolicies.userOverrides[origin.key] };
      for (const k of dsKeys) {
        delete updatedSet[k];
      }
      if (Object.keys(updatedSet).length === 0) {
        delete (nextDsPolicies.userOverrides as Record<string, Partial<DataSourcePolicySet>>)[
          origin.key
        ];
      } else {
        (nextDsPolicies.userOverrides as Record<string, Partial<DataSourcePolicySet>>)[origin.key] =
          updatedSet;
      }
    }
  } else if (origin.kind === 'dept_rule' && origin.key) {
    if (isPageMigratedRule) {
      delete (nextPagePolicies.deptRules as Record<string, PagePolicyRule>)[origin.key];
    }
    if (dsKeys.length > 0 && nextDsPolicies.deptRules?.[origin.key]) {
      const updatedSet = { ...nextDsPolicies.deptRules[origin.key] };
      for (const k of dsKeys) {
        delete updatedSet[k];
      }
      if (Object.keys(updatedSet).length === 0) {
        delete (nextDsPolicies.deptRules as Record<string, Partial<DataSourcePolicySet>>)[origin.key];
      } else {
        (nextDsPolicies.deptRules as Record<string, Partial<DataSourcePolicySet>>)[origin.key] =
          updatedSet;
      }
    }
  } else if (origin.kind === 'default_policy') {
    if (isPageMigratedRule) {
      (nextPagePolicies as { defaultPolicy: PagePolicyRule }).defaultPolicy = {
        allowedPages: [],
        variables: { mode: 'manual', allowUnfilteredAll: false, manualValues: [] },
      };
    }
    if (dsKeys.length > 0) {
      const updatedDefaults = { ...nextDsPolicies.defaultRules };
      for (const k of dsKeys) {
        updatedDefaults[k] = { mode: 'denied' };
      }
      (nextDsPolicies as { defaultRules: DataSourcePolicySet }).defaultRules = updatedDefaults;
    }
  }

  return {
    pagePolicies: nextPagePolicies,
    dataSourcePolicies: nextDsPolicies,
  };
}

type PrunedScopeResult =
  | { readonly status: 'keep'; readonly group: RuleScopeGroup }
  | { readonly status: 'always_false' }
  | { readonly status: 'always_true' };

function pruneRoleFromScopeGroup(group: RuleScopeGroup, deletedRoleId: string): PrunedScopeResult {
  const keptConditions: RuleScopeCondition[] = [];
  const keptGroups: RuleScopeGroup[] = [];
  let sawAlwaysTrue = false;
  let sawAlwaysFalse = false;

  for (const cond of group.conditions ?? []) {
    if (cond.dimension !== 'role') {
      keptConditions.push({ ...cond, values: [...cond.values] });
      continue;
    }
    const remaining = cond.values.filter((v) => v !== deletedRoleId);
    if (remaining.length > 0) {
      keptConditions.push({ ...cond, values: remaining });
    } else if (cond.operator === 'in') {
      sawAlwaysFalse = true;
    } else {
      sawAlwaysTrue = true;
    }
  }

  for (const sub of group.groups ?? []) {
    const subRes = pruneRoleFromScopeGroup(sub, deletedRoleId);
    if (subRes.status === 'keep') {
      keptGroups.push(subRes.group);
    } else if (subRes.status === 'always_false') {
      sawAlwaysFalse = true;
    } else {
      sawAlwaysTrue = true;
    }
  }

  if (group.combinator === 'and') {
    if (sawAlwaysFalse) {
      return { status: 'always_false' };
    }
    if (keptConditions.length === 0 && keptGroups.length === 0) {
      return sawAlwaysTrue ? { status: 'always_true' } : { status: 'always_false' };
    }
    return {
      status: 'keep',
      group: {
        combinator: 'and',
        conditions: keptConditions,
        ...(keptGroups.length > 0 ? { groups: keptGroups } : {}),
      },
    };
  }

  if (sawAlwaysTrue) {
    return { status: 'always_true' };
  }
  if (keptConditions.length === 0 && keptGroups.length === 0) {
    return { status: 'always_false' };
  }
  return {
    status: 'keep',
    group: {
      combinator: 'or',
      conditions: keptConditions,
      ...(keptGroups.length > 0 ? { groups: keptGroups } : {}),
    },
  };
}

export function cleanupDeletedRoleFromRules(
  rules: readonly PermissionRuleV2[] | undefined,
  deletedRoleId: string,
): PermissionRuleV2[] {
  const out: PermissionRuleV2[] = [];
  for (const rule of rules ?? []) {
    if (rule.sourceOrigin?.kind === 'role_rule' && rule.sourceOrigin.key === deletedRoleId) {
      continue;
    }
    const pruned = pruneRoleFromScopeGroup(rule.scope, deletedRoleId);
    if (pruned.status !== 'keep') {
      continue;
    }
    out.push({
      ...rule,
      scope: pruned.group,
    });
  }
  return out;
}

export function createDefaultPermissionsConfig(
  catalog?: DomainPermissionsCatalog,
): PermissionsPolicyConfig {
  if (catalog?.defaultPolicy) {
    return normalizePermissionsPolicyConfig(cloneUnknown(catalog.defaultPolicy), catalog);
  }
  return normalizePermissionsPolicyConfig(
    {
      schemaVersion: 3,
      updatedAt: new Date(0).toISOString(),
      updatedBy: null,
      revision: 1,
      roles: [{ ...BUILTIN_DEFAULT_ROLE }, { ...BUILTIN_ADMIN_ROLE }],
      userRoleAssignments: {},
      loginAllowlist: {
        mode: 'allowlist',
        allowedUserIds: [],
        allowedEmails: [],
        allowedDeptIds: [],
      },
      rules: [],
      pagePolicies: createZeroLegacyPagePolicies(),
      dataSourcePolicies: createZeroLegacyDataSourcePolicies(catalog),
    },
    catalog,
  );
}

function resolveUserDeptRuleKeys(
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
  catalog?: DomainPermissionsCatalog,
): string[] {
  const nodeIndex = buildUnifiedOrgNodeIndex(catalog);
  const orderedKeys: string[] = [];
  const seen = new Set<string>();
  const pushAll = (vals: readonly string[]) => {
    for (const v of vals) {
      if (!seen.has(v)) {
        seen.add(v);
        orderedKeys.push(v);
      }
    }
  };

  const fallbackAncestors = dedupNonEmptyStrings([
    ...(graph.orgUser?.ancestorDeptIds ?? []),
    ...identity.ancestorDeptIds,
  ]);

  if (graph.primaryDeptId && !graph.deletedDeptIds?.has(graph.primaryDeptId)) {
    const primaryChain = getLeafToRootAncestry(graph.primaryDeptId, graph, fallbackAncestors);
    for (const deptId of primaryChain) {
      if (graph.deletedDeptIds?.has(deptId)) {
        continue;
      }
      pushAll(getDeptTokensForNode(deptId, graph, identity.departmentName, nodeIndex));
    }

    if (identity.departmentName) {
      const parts = identity.departmentName
        .split('/')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        const part = parts[i]!;
        const metas = nodeIndex.byToken.get(part.toLowerCase()) ?? [];
        for (const meta of metas) {
          pushAll([meta.key, meta.canonicalId]);
        }
        pushAll([part]);
      }
    }
  }

  for (const secDeptId of graph.secondaryDeptIds) {
    if (graph.deletedDeptIds?.has(secDeptId)) {
      continue;
    }
    const secChain = getLeafToRootAncestry(secDeptId, graph, []);
    for (const deptId of secChain) {
      if (graph.deletedDeptIds?.has(deptId)) {
        continue;
      }
      pushAll(getDeptTokensForNode(deptId, graph, undefined, nodeIndex));
    }
  }

  return orderedKeys;
}

export interface IsUserAllowedToLoginInput {
  readonly identity: AuthUserIdentity;
  readonly allowlist: LoginAllowlistConfig;
  readonly orgStore?: PermissionsOrgLookup;
  readonly catalog?: DomainPermissionsCatalog;
  readonly isConfiguredAdmin?: boolean;
  readonly isAssignedAdmin?: boolean;
  readonly isGuest?: boolean;
}

export function isUserAllowedToLogin(input: IsUserAllowedToLoginInput): boolean {
  const { identity, allowlist, orgStore, catalog, isConfiguredAdmin, isAssignedAdmin, isGuest } =
    input;
  if (isGuest || identity.isGuest === true) {
    return true;
  }
  if (
    identity.roles.includes('platform_admin') ||
    isConfiguredAdmin === true ||
    isAssignedAdmin === true
  ) {
    return true;
  }

  const graph = buildUserOrgGraph(identity, orgStore);
  const orgAttrs = graph.orgUser?.attributes ?? {};

  const allowedUserSet = new Set(dedupNonEmptyStrings(allowlist.allowedUserIds));
  if (allowedUserSet.size > 0) {
    const extIds = extractExternalIdentities({
      userId: identity.userId,
      externalProvider: identity.externalProvider ?? graph.orgUser?.externalProvider,
      externalSubjectId: identity.externalSubjectId ?? graph.orgUser?.externalSubjectId,
      externalIdentities: {
        ...(graph.orgUser?.externalIdentities ?? {}),
        ...(identity.externalIdentities ?? {}),
      },
      attributes: orgAttrs,
    });
    const extCandidates: string[] = [];
    if (extIds) {
      for (const [k, v] of Object.entries(extIds)) {
        extCandidates.push(v);
        extCandidates.push(`${k}:${v}`);
      }
    }
    const userCandidates = [
      identity.userId,
      identity.externalSubjectId,
      graph.orgUser?.userId,
      graph.orgUser?.externalSubjectId,
      typeof orgAttrs.open_id === 'string' ? orgAttrs.open_id : undefined,
      typeof orgAttrs.openId === 'string' ? orgAttrs.openId : undefined,
      typeof orgAttrs.union_id === 'string' ? orgAttrs.union_id : undefined,
      typeof orgAttrs.unionId === 'string' ? orgAttrs.unionId : undefined,
      ...extCandidates,
    ];
    for (const candidate of userCandidates) {
      const trimmed = candidate?.trim();
      if (!trimmed) {
        continue;
      }
      if (allowedUserSet.has(trimmed)) {
        return true;
      }
      for (const alias of buildUserIdAliases(
        trimmed,
        identity.externalProvider ?? graph.orgUser?.externalProvider,
      )) {
        if (allowedUserSet.has(alias)) {
          return true;
        }
      }
    }
  }

  const allowedEmailSet = new Set(
    dedupNonEmptyStrings(allowlist.allowedEmails).map((e) => e.toLowerCase()),
  );
  if (allowedEmailSet.size > 0) {
    const emailCandidates = [
      identity.email,
      typeof orgAttrs.email === 'string' ? orgAttrs.email : undefined,
    ];
    for (const candidate of emailCandidates) {
      const normalized = candidate?.trim().toLowerCase();
      if (normalized && allowedEmailSet.has(normalized)) {
        return true;
      }
    }
  }

  const allowedDeptSet = new Set(dedupNonEmptyStrings(allowlist.allowedDeptIds));
  if (allowedDeptSet.size > 0) {
    const userDeptTokens = resolveUserDeptRuleKeys(identity, graph, catalog);
    for (const tok of userDeptTokens) {
      if (allowedDeptSet.has(tok)) {
        return true;
      }
    }
  }

  return false;
}

function getAlwaysIncludedPages(catalog?: DomainPermissionsCatalog): string[] {
  const out: string[] = [];
  for (const page of catalog?.pages ?? []) {
    if (page.alwaysIncluded) {
      out.push(page.id);
    }
  }
  return out;
}

function resolveDeptRuleLabel(
  deptKey: string,
  graph: OrgDeptGraph,
  nodeIndex: UnifiedOrgNodeIndex,
): string {
  const byKeyMeta = nodeIndex.byKey.get(deptKey);
  if (byKeyMeta) {
    return byKeyMeta.label.zh || byKeyMeta.label.en || byKeyMeta.key;
  }
  const byTokenMetas = nodeIndex.byToken.get(deptKey.toLowerCase());
  if (byTokenMetas && byTokenMetas.length > 0) {
    const first = byTokenMetas[0]!;
    return first.label.zh || first.label.en || first.key;
  }
  const directDept = graph.deptMap.get(deptKey);
  if (directDept?.name) {
    return directDept.name;
  }
  for (const dept of graph.deptMap.values()) {
    if (dept.externalId === deptKey || dept.name === deptKey) {
      return dept.name;
    }
  }
  return deptKey;
}

function getUserOverrideCandidateKeys(
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
): string[] {
  const orgAttrs = graph.orgUser?.attributes ?? {};
  const extIds = extractExternalIdentities({
    userId: identity.userId,
    externalProvider: identity.externalProvider ?? graph.orgUser?.externalProvider,
    externalSubjectId: identity.externalSubjectId ?? graph.orgUser?.externalSubjectId,
    externalIdentities: {
      ...(graph.orgUser?.externalIdentities ?? {}),
      ...(identity.externalIdentities ?? {}),
    },
    attributes: orgAttrs,
  });
  const extCandidates: string[] = [];
  if (extIds) {
    for (const [k, v] of Object.entries(extIds)) {
      extCandidates.push(v);
      extCandidates.push(`${k}:${v}`);
    }
  }
  const rawValues: Array<string | undefined> = [
    identity.userId,
    identity.externalSubjectId,
    graph.orgUser?.userId,
    graph.orgUser?.externalSubjectId,
    typeof orgAttrs.open_id === 'string' ? orgAttrs.open_id : undefined,
    typeof orgAttrs.openId === 'string' ? orgAttrs.openId : undefined,
    typeof orgAttrs.union_id === 'string' ? orgAttrs.union_id : undefined,
    typeof orgAttrs.unionId === 'string' ? orgAttrs.unionId : undefined,
    ...extCandidates,
  ];
  const rawEmails: Array<string | undefined> = [
    identity.email,
    typeof orgAttrs.email === 'string' ? orgAttrs.email : undefined,
  ];
  const candidates: string[] = [];
  const seen = new Set<string>();
  const push = (key: string | undefined) => {
    const trimmed = key?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      candidates.push(trimmed);
    }
  };

  for (const raw of rawValues) {
    push(raw);
  }
  const providerHint = identity.externalProvider ?? graph.orgUser?.externalProvider;
  for (const raw of rawValues) {
    const trimmed = raw?.trim();
    if (!trimmed || trimmed.includes('@')) {
      continue;
    }
    for (const alias of buildUserIdAliases(trimmed, providerHint)) {
      push(alias);
    }
  }
  for (const rawEmail of rawEmails) {
    const email = rawEmail?.trim();
    if (email) {
      push(email);
      push(email.toLowerCase());
    }
  }
  return candidates;
}

export function buildUserIdAliases(rawUserId: string, providerId?: string): string[] {
  const trimmed = rawUserId.trim();
  if (!trimmed) {
    return [];
  }
  const aliases: string[] = [];
  const seenLower = new Set<string>();
  const push = (value: string | undefined) => {
    const t = value?.trim();
    const lower = t?.toLowerCase();
    if (t && lower && !seenLower.has(lower)) {
      seenLower.add(lower);
      aliases.push(t);
    }
  };
  push(trimmed);
  if (!trimmed.includes('@')) {
    const colonIdx = trimmed.indexOf(':');
    const prefix =
      colonIdx > 0 && colonIdx < trimmed.length - 1
        ? normalizeAuthProviderId(trimmed.slice(0, colonIdx))
        : null;
    if (prefix) {
      push(trimmed.slice(colonIdx + 1));
    } else {
      const normalizedProvider = normalizeAuthProviderId(providerId);
      if (normalizedProvider) {
        push(`${normalizedProvider}:${trimmed}`);
      } else {
        // Preserve legacy unprefixed -> feishu:<id> alias only when no provider context is supplied.
        push(`feishu:${trimmed}`);
      }
    }
  }
  return aliases;
}

function collectOrgUserIdentityTokens(
  user: OrgUserNode & { readonly openId?: unknown; readonly unionId?: unknown },
): string[] {
  const attrs = user.attributes ?? {};
  const extIds = extractExternalIdentities({
    userId: user.userId,
    externalProvider: user.externalProvider,
    externalSubjectId: user.externalSubjectId,
    externalIdentities: user.externalIdentities,
    openId: user.openId,
    unionId: user.unionId,
    attributes: attrs,
  });
  const extTokens: string[] = [];
  if (extIds) {
    for (const [k, v] of Object.entries(extIds)) {
      extTokens.push(v);
      extTokens.push(`${k}:${v}`);
    }
  }
  const rawValues: Array<string | undefined> = [
    user.userId,
    user.externalSubjectId,
    typeof user.openId === 'string' ? user.openId : undefined,
    typeof user.unionId === 'string' ? user.unionId : undefined,
    typeof attrs.open_id === 'string' ? attrs.open_id : undefined,
    typeof attrs.openId === 'string' ? attrs.openId : undefined,
    typeof attrs.union_id === 'string' ? attrs.union_id : undefined,
    typeof attrs.unionId === 'string' ? attrs.unionId : undefined,
    typeof attrs.email === 'string' ? attrs.email : undefined,
    ...extTokens,
  ];
  const aliases: string[] = [];
  const seenLower = new Set<string>();
  for (const raw of rawValues) {
    if (!raw) continue;
    for (const alias of buildUserIdAliases(raw, user.externalProvider)) {
      const lower = alias.toLowerCase();
      if (!seenLower.has(lower)) {
        seenLower.add(lower);
        aliases.push(alias);
      }
    }
  }
  return aliases;
}

export function resolveUserAliasEquivalenceGroup(
  rawUserId: string,
  orgStore?: OrgDirectoryStore,
  extraUsers?: readonly OrgUserNode[],
  providerId?: string,
): { readonly canonicalUserId: string; readonly aliases: readonly string[] } {
  const trimmedInput = rawUserId.trim();
  const inputColonIdx = trimmedInput.indexOf(':');
  const explicitInputProvider =
    !trimmedInput.includes('@') && inputColonIdx > 0 && inputColonIdx < trimmedInput.length - 1
      ? normalizeAuthProviderId(trimmedInput.slice(0, inputColonIdx))
      : null;
  const inputProvider = explicitInputProvider ?? normalizeAuthProviderId(providerId);
  const inputAliases = buildUserIdAliases(rawUserId, inputProvider ?? undefined);
  const inputLower = new Set(inputAliases.map((a) => a.toLowerCase()));
  const orgStoreUsers: readonly OrgUserNode[] =
    orgStore?.listUsers?.() ??
    (orgStore as { getSnapshot?: () => { readonly users?: readonly OrgUserNode[] } } | undefined)
      ?.getSnapshot?.()
      ?.users ??
    [];
  const candidateUsers = [...orgStoreUsers, ...(extraUsers ?? [])];

  let canonicalUserId: string | null = null;
  const mergedAliases: string[] = [];
  const seenLower = new Set<string>();
  const addAlias = (alias: string) => {
    const trimmed = alias.trim();
    const lower = trimmed.toLowerCase();
    if (trimmed && !seenLower.has(lower)) {
      seenLower.add(lower);
      mergedAliases.push(trimmed);
    }
  };

  for (const user of candidateUsers) {
    const tokens = collectOrgUserIdentityTokens(user);
    const userProvider = normalizeAuthProviderId(user.externalProvider);
    const sameOrUnknownProvider =
      !inputProvider || !userProvider || userProvider === inputProvider;
    let isMatch = false;
    if (sameOrUnknownProvider) {
      isMatch = tokens.some((tok) => inputLower.has(tok.toLowerCase()));
    } else {
      const extIds = extractExternalIdentities({
        userId: user.userId,
        externalProvider: user.externalProvider,
        externalSubjectId: user.externalSubjectId,
        externalIdentities: user.externalIdentities,
        attributes: user.attributes,
      });
      const crossLinkedSubject = inputProvider ? extIds?.[inputProvider] : undefined;
      if (
        inputLower.has(user.userId.trim().toLowerCase()) ||
        (crossLinkedSubject &&
          (inputLower.has(crossLinkedSubject.toLowerCase()) ||
            inputLower.has(`${inputProvider}:${crossLinkedSubject}`.toLowerCase()))) ||
        (trimmedInput.includes('@') &&
          tokens.some((tok) => tok.includes('@') && inputLower.has(tok.toLowerCase())))
      ) {
        isMatch = true;
      }
    }
    if (isMatch) {
      if (canonicalUserId === null) {
        canonicalUserId = user.userId.trim();
      }
      for (const tok of tokens) {
        addAlias(tok);
      }
    }
  }

  for (const alias of inputAliases) {
    addAlias(alias);
  }

  return {
    canonicalUserId: canonicalUserId ?? rawUserId.trim(),
    aliases: mergedAliases,
  };
}

function combinePageOrgDynamicModes(
  entries: readonly PageVariableRuleV2[],
): PageOrgDynamicMode {
  for (const entry of entries) {
    if (
      resolvePageOrgDynamicMode(entry.orgTreeMode, entry.dynamicBinding) ===
      'ancestors_self_and_descendants'
    ) {
      return 'ancestors_self_and_descendants';
    }
  }
  return 'self_and_descendants';
}

export interface MatchesRuleScopeContext {
  readonly identity: AuthUserIdentity;
  readonly config?: Pick<PermissionsPolicyConfig, 'roles' | 'userRoleAssignments'>;
  readonly graph?: OrgDeptGraph;
  readonly orgStore?: PermissionsOrgLookup;
  readonly catalog?: DomainPermissionsCatalog;
  readonly effectiveRoleIds?: readonly string[];
  readonly exactUserTokens?: ReadonlySet<string>;
  readonly emailTokensLower?: ReadonlySet<string>;
  readonly orgUnitTokensLower?: ReadonlySet<string>;
  readonly nodeIndex?: UnifiedOrgNodeIndex;
}

interface PreparedScopeMatcherContext {
  readonly effectiveRoleSet: ReadonlySet<string>;
  readonly exactUserTokens: ReadonlySet<string>;
  readonly emailTokensLower: ReadonlySet<string>;
  readonly orgUnitTokensLower: ReadonlySet<string>;
  readonly nodeIndex: UnifiedOrgNodeIndex;
}

export function hasAssignedPlatformAdminRole(input: {
  readonly identity: AuthUserIdentity;
  readonly config?: Pick<PermissionsPolicyConfig, 'roles' | 'userRoleAssignments'> | null;
  readonly orgStore?: PermissionsOrgLookup;
  readonly graph?: OrgDeptGraph;
}): boolean {
  const assignments = input.config?.userRoleAssignments;
  if (!assignments || !isPlainObject(assignments)) {
    return false;
  }
  const graph = input.graph ?? buildUserOrgGraph(input.identity, input.orgStore);
  const candidateKeys = getUserOverrideCandidateKeys(input.identity, graph);
  if (candidateKeys.length === 0) {
    return false;
  }
  const candidateLower = new Set(candidateKeys.map((k) => k.toLowerCase()));
  for (const [key, entry] of Object.entries(assignments)) {
    if (!Array.isArray(entry)) {
      continue;
    }
    if (!candidateLower.has(key.trim().toLowerCase())) {
      continue;
    }
    if (entry.includes(PLATFORM_ADMIN_ROLE_ID)) {
      return true;
    }
  }
  return false;
}

function computeAssignedRoles(
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
  config?: Pick<PermissionsPolicyConfig, 'roles' | 'userRoleAssignments'>,
): {
  readonly hasExplicitAssignment: boolean;
  readonly assignedRoleDefs: readonly PermissionRoleDefinition[];
  readonly effectiveRoleIds: readonly string[];
  readonly candidateKeys: readonly string[];
} {
  const rawRoles = config?.roles ?? [];
  const existingBuiltin = rawRoles.find((r) => r.id === DEFAULT_FALLBACK_ROLE_ID);
  const builtinRole: PermissionRoleDefinition = existingBuiltin
    ? {
        ...BUILTIN_DEFAULT_ROLE,
        ...existingBuiltin,
        id: DEFAULT_FALLBACK_ROLE_ID,
        name:
          existingBuiltin.name && existingBuiltin.name.trim().length > 0
            ? existingBuiltin.name.trim()
            : BUILTIN_DEFAULT_ROLE.name,
        isBuiltin: true,
      }
    : { ...BUILTIN_DEFAULT_ROLE };
  const builtinAdminRole: PermissionRoleDefinition = { ...BUILTIN_ADMIN_ROLE };
  const customRoles = rawRoles.filter(
    (r) =>
      !r.isBuiltin &&
      r.id !== DEFAULT_FALLBACK_ROLE_ID &&
      r.id !== PLATFORM_ADMIN_ROLE_ID &&
      !isReservedSuperAdminRoleIdOrName(r.id, r.name),
  );
  const assignableRoles: readonly PermissionRoleDefinition[] = [
    builtinRole,
    builtinAdminRole,
    ...customRoles,
  ];
  const roleById = new Map(assignableRoles.map((r) => [r.id, r]));

  const candidateKeys = getUserOverrideCandidateKeys(identity, graph);
  const assignments = config?.userRoleAssignments ?? {};
  const candidateLower = new Set(candidateKeys.map((k) => k.toLowerCase()));
  let hasExplicitAssignment = false;
  const matchedRoleIds = new Set<string>();

  for (const [assignmentKey, entry] of Object.entries(assignments)) {
    if (!candidateLower.has(assignmentKey.trim().toLowerCase())) {
      continue;
    }
    if (Array.isArray(entry)) {
      hasExplicitAssignment = true;
      for (const roleId of entry) {
        if (roleById.has(roleId)) {
          matchedRoleIds.add(roleId);
        }
      }
    }
  }

  if (!hasExplicitAssignment) {
    return {
      hasExplicitAssignment: false,
      assignedRoleDefs: [],
      effectiveRoleIds: [DEFAULT_FALLBACK_ROLE_ID],
      candidateKeys,
    };
  }

  const assignedRoleDefs = assignableRoles.filter((r) => matchedRoleIds.has(r.id));
  const effectiveRoleIds = assignedRoleDefs.map((r) => r.id);
  return {
    hasExplicitAssignment: true,
    assignedRoleDefs,
    effectiveRoleIds,
    candidateKeys,
  };
}

function buildOrgUnitTokensLower(
  deptRuleKeys: readonly string[],
  nodeIndex: UnifiedOrgNodeIndex,
): Set<string> {
  const tokensLower = new Set<string>();
  const addNodeAndAncestors = (startNode: {
    readonly key: string;
    readonly canonicalId: string;
    readonly label: { readonly zh: string; readonly en: string };
    readonly fullLabel?: { readonly zh: string; readonly en: string };
    readonly parentKey?: string;
    readonly aliases: readonly string[];
  }) => {
    let curr: typeof startNode | undefined = startNode;
    const visited = new Set<string>();
    while (curr && !visited.has(curr.key)) {
      visited.add(curr.key);
      const rawTokens = [
        curr.key,
        curr.canonicalId,
        curr.label.zh,
        curr.label.en,
        curr.fullLabel?.zh,
        curr.fullLabel?.en,
        ...curr.aliases,
      ];
      for (const raw of rawTokens) {
        const lower = raw?.trim().toLowerCase();
        if (lower) {
          tokensLower.add(lower);
        }
      }
      curr = curr.parentKey ? nodeIndex.byKey.get(curr.parentKey) : undefined;
    }
  };

  for (const tok of deptRuleKeys) {
    const lower = tok.trim().toLowerCase();
    if (!lower) {
      continue;
    }
    tokensLower.add(lower);
    const direct = nodeIndex.byKey.get(tok);
    if (direct) {
      addNodeAndAncestors(direct);
    }
    for (const meta of nodeIndex.byToken.get(lower) ?? []) {
      addNodeAndAncestors(meta);
    }
  }
  return tokensLower;
}

function prepareScopeMatcherContext(ctx: MatchesRuleScopeContext): PreparedScopeMatcherContext {
  const graph = ctx.graph ?? buildUserOrgGraph(ctx.identity, ctx.orgStore);
  const nodeIndex = ctx.nodeIndex ?? buildUnifiedOrgNodeIndex(ctx.catalog);

  let effectiveRoleIds = ctx.effectiveRoleIds;
  let candidateKeys: readonly string[] | undefined;
  if (effectiveRoleIds === undefined) {
    const computed = computeAssignedRoles(ctx.identity, graph, ctx.config);
    candidateKeys = computed.candidateKeys;
    effectiveRoleIds = computed.effectiveRoleIds;
  }

  let exactUserTokens = ctx.exactUserTokens;
  if (!exactUserTokens) {
    exactUserTokens = new Set(candidateKeys ?? getUserOverrideCandidateKeys(ctx.identity, graph));
  }

  let emailTokensLower = ctx.emailTokensLower;
  if (!emailTokensLower) {
    const orgAttrs = (graph.orgUser?.attributes ?? {}) as Record<string, unknown>;
    const emails = new Set<string>();
    for (const raw of [
      ctx.identity.email,
      typeof orgAttrs.email === 'string' ? orgAttrs.email : undefined,
    ]) {
      const lower = raw?.trim().toLowerCase();
      if (lower) {
        emails.add(lower);
      }
    }
    emailTokensLower = emails;
  }

  let orgUnitTokensLower = ctx.orgUnitTokensLower;
  if (!orgUnitTokensLower) {
    const deptRuleKeys = resolveUserDeptRuleKeys(ctx.identity, graph, ctx.catalog);
    orgUnitTokensLower = buildOrgUnitTokensLower(deptRuleKeys, nodeIndex);
  }

  return {
    effectiveRoleSet: new Set(effectiveRoleIds),
    exactUserTokens,
    emailTokensLower,
    orgUnitTokensLower,
    nodeIndex,
  };
}

function evalScopeCondition(
  cond: RuleScopeCondition,
  prepared: PreparedScopeMatcherContext,
): boolean {
  if (!cond || !Array.isArray(cond.values)) {
    return false;
  }
  const values = dedupNonEmptyStrings(cond.values);
  if (values.length === 0) {
    return false;
  }
  if (cond.operator !== 'in' && cond.operator !== 'not_in') {
    return false;
  }

  let matched = false;
  if (cond.dimension === 'role') {
    matched = values.some((val) => prepared.effectiveRoleSet.has(val));
  } else if (cond.dimension === 'user') {
    matched = values.some((val) => {
      if (prepared.exactUserTokens.has(val)) {
        return true;
      }
      const variant = val.startsWith('feishu:')
        ? val.slice('feishu:'.length)
        : `feishu:${val}`;
      if (prepared.exactUserTokens.has(variant)) {
        return true;
      }
      return prepared.emailTokensLower.has(val.toLowerCase());
    });
  } else if (cond.dimension === 'org_unit') {
    matched = values.some((val) => {
      const lower = val.toLowerCase();
      if (prepared.orgUnitTokensLower.has(lower)) {
        return true;
      }
      const metas = prepared.nodeIndex.byToken.get(lower);
      if (metas && metas.length > 0) {
        return metas.some(
          (m) =>
            prepared.orgUnitTokensLower.has(m.key.toLowerCase()) ||
            prepared.orgUnitTokensLower.has(m.canonicalId.toLowerCase()),
        );
      }
      return false;
    });
  } else {
    return false;
  }

  return cond.operator === 'in' ? matched : !matched;
}

function evalScopeGroup(
  group: RuleScopeGroup,
  depth: number,
  prepared: PreparedScopeMatcherContext,
): boolean {
  if (!group || depth > MAX_RULE_SCOPE_DEPTH) {
    return false;
  }
  const conditions = Array.isArray(group.conditions) ? group.conditions : [];
  const subGroups = Array.isArray(group.groups) ? group.groups : [];
  if (conditions.length === 0 && subGroups.length === 0) {
    return false;
  }
  if (group.combinator === 'and') {
    for (const cond of conditions) {
      if (!evalScopeCondition(cond, prepared)) {
        return false;
      }
    }
    for (const sub of subGroups) {
      if (!evalScopeGroup(sub, depth + 1, prepared)) {
        return false;
      }
    }
    return true;
  }
  if (group.combinator === 'or') {
    for (const cond of conditions) {
      if (evalScopeCondition(cond, prepared)) {
        return true;
      }
    }
    for (const sub of subGroups) {
      if (evalScopeGroup(sub, depth + 1, prepared)) {
        return true;
      }
    }
    return false;
  }
  return false;
}

export function matchesRuleScope(scope: RuleScopeGroup, ctx: MatchesRuleScopeContext): boolean {
  const prepared = prepareScopeMatcherContext(ctx);
  return evalScopeGroup(scope, 1, prepared);
}

function resolveVariableDynamicBinding(
  binding: VariableDynamicBinding | undefined,
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
  catalog?: DomainPermissionsCatalog,
  tree?: ArbitraryOrgTree,
  explicitOrgTreeMode?: PageOrgDynamicMode,
): string[] {
  if (explicitOrgTreeMode !== undefined) {
    return resolveOrgValuesByMode(identity, graph, catalog, explicitOrgTreeMode, tree);
  }
  if (!binding) {
    return [];
  }
  const orgAttrs = (graph.orgUser?.attributes ?? {}) as Record<string, unknown>;
  switch (binding) {
    case 'user.l1Dept':
      return resolveOrgValuesByMode(
        identity,
        graph,
        catalog,
        'ancestors_self_and_descendants',
        tree,
      );
    case 'user.l2Dept':
      return resolveOrgValuesByMode(identity, graph, catalog, 'self_and_descendants', tree);
    case 'user.orgSubtree':
      return resolveOrgValuesByMode(identity, graph, catalog, 'self_and_descendants', tree);
    case 'user.orgAncestorsAndSubtree':
      return resolveOrgValuesByMode(
        identity,
        graph,
        catalog,
        'ancestors_self_and_descendants',
        tree,
      );
    case 'user.self': {
      const openIdAttr =
        typeof orgAttrs.open_id === 'string'
          ? orgAttrs.open_id
          : typeof orgAttrs.openId === 'string'
            ? orgAttrs.openId
            : undefined;
      return dedupNonEmptyStrings([
        identity.userId,
        graph.orgUser?.userId,
        identity.externalSubjectId,
        graph.orgUser?.externalSubjectId,
        openIdAttr,
        identity.displayName,
        graph.orgUser?.displayName,
      ]);
    }
    case 'user.email': {
      const attrEmail = typeof orgAttrs.email === 'string' ? orgAttrs.email : undefined;
      return dedupNonEmptyStrings([
        identity.email?.trim().toLowerCase(),
        attrEmail?.trim().toLowerCase(),
      ]);
    }
    case 'user.region': {
      const rawRegions: Array<string | undefined> = [];
      for (const field of ['region', 'regionKey', 'region_key'] as const) {
        const val = orgAttrs[field];
        if (typeof val === 'string') {
          rawRegions.push(val);
        } else if (Array.isArray(val)) {
          for (const item of val) {
            if (typeof item === 'string') {
              rawRegions.push(item);
            }
          }
        }
      }
      const regionVar = catalog?.variables?.find(
        (v) =>
          v.key === 'region' ||
          (v.kind === 'enum' && v.supportedDynamicBindings?.includes('user.region')),
      );
      if (regionVar?.enumOptions && regionVar.enumOptions.length > 0) {
        const aliasToVal = new Map<string, string>();
        for (const opt of regionVar.enumOptions) {
          aliasToVal.set(opt.value.trim().toLowerCase(), opt.value);
          aliasToVal.set(opt.label.zh.trim().toLowerCase(), opt.value);
          aliasToVal.set(opt.label.en.trim().toLowerCase(), opt.value);
        }
        return dedupNonEmptyStrings(
          rawRegions.map((r) => {
            const trimmed = r?.trim();
            if (!trimmed) {
              return undefined;
            }
            return aliasToVal.get(trimmed.toLowerCase()) ?? trimmed;
          }),
        );
      }
      return dedupNonEmptyStrings(rawRegions);
    }
  }
}

function makeSingleRuleAttribution(
  rule: PermissionRuleV2,
  displayName: string,
  graph: OrgDeptGraph,
  nodeIndex: UnifiedOrgNodeIndex,
): PermissionRuleAttribution {
  const origin = rule.sourceOrigin;
  if (!origin) {
    return {
      kind: 'policy_rule',
      matchedKey: rule.id,
      matchedLabel: rule.name,
      rules: [{ ruleId: rule.id, ruleName: rule.name }],
    };
  }
  switch (origin.kind) {
    case 'role_rule': {
      const roleId = origin.key ?? rule.id;
      const roleName = origin.label ?? rule.name;
      return {
        kind: 'role_rule',
        matchedKey: roleId,
        matchedLabel: roleName,
        roles: [{ roleId, roleName }],
        rules: [{ ruleId: rule.id, ruleName: rule.name }],
      };
    }
    case 'user_override':
      return {
        kind: 'user_override',
        matchedKey: origin.key ?? rule.id,
        matchedLabel: displayName,
      };
    case 'dept_rule': {
      const deptKey = origin.key ?? rule.id;
      return {
        kind: 'dept_rule',
        matchedKey: deptKey,
        matchedLabel: resolveDeptRuleLabel(deptKey, graph, nodeIndex),
      };
    }
    case 'default_policy':
      return { kind: 'default_policy' };
  }
}

function attributionUniqueKey(attr: PermissionRuleAttribution): string {
  return `${attr.kind}:${attr.matchedKey ?? ''}:${attr.matchedLabel ?? ''}`;
}

function appendUniqueAttribution(
  list: PermissionRuleAttribution[],
  attr: PermissionRuleAttribution,
): void {
  const key = attributionUniqueKey(attr);
  if (!list.some((existing) => attributionUniqueKey(existing) === key)) {
    list.push(attr);
  }
}

function deduplicateRules(rules: readonly PermissionRuleV2[]): PermissionRuleV2[] {
  const seen = new Set<string>();
  const out: PermissionRuleV2[] = [];
  for (const r of rules) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      out.push(r);
    }
  }
  return out;
}

function summarizeRuleAttributions(
  rules: readonly PermissionRuleV2[],
  displayName: string,
  graph: OrgDeptGraph,
  nodeIndex: UnifiedOrgNodeIndex,
  includeEmptyRoles = false,
): PermissionRuleAttribution {
  const unique = deduplicateRules(rules);
  if (unique.length === 0) {
    return includeEmptyRoles
      ? { kind: 'implicit_default', roles: [] }
      : { kind: 'implicit_default' };
  }
  if (unique.length === 1) {
    return makeSingleRuleAttribution(unique[0]!, displayName, graph, nodeIndex);
  }
  const ruleSummaries: MatchedPermissionRuleSummary[] = unique.map((r) => ({
    ruleId: r.id,
    ruleName: r.name,
  }));
  const allMigratedRoles = unique.every((r) => r.sourceOrigin?.kind === 'role_rule');
  if (allMigratedRoles) {
    return {
      kind: 'role_union',
      roles: unique.map((r) => ({
        roleId: r.sourceOrigin?.key ?? r.id,
        roleName: r.sourceOrigin?.label ?? r.name,
      })),
      rules: ruleSummaries,
    };
  }
  const migratedRoles = unique
    .filter((r) => r.sourceOrigin?.kind === 'role_rule')
    .map((r) => ({
      roleId: r.sourceOrigin?.key ?? r.id,
      roleName: r.sourceOrigin?.label ?? r.name,
    }));
  return {
    kind: 'policy_rule_union',
    rules: ruleSummaries,
    ...(migratedRoles.length > 0 ? { roles: migratedRoles } : {}),
  };
}

function isLegacyOverrideOrigin(origin: PermissionRuleSourceOrigin | undefined): boolean {
  return (
    origin !== undefined &&
    (origin.kind === 'user_override' ||
      origin.kind === 'dept_rule' ||
      origin.kind === 'default_policy')
  );
}

function isPureSingleLegacyNonRbac(rules: readonly PermissionRuleV2[]): boolean {
  return rules.length === 1 && isLegacyOverrideOrigin(rules[0]!.sourceOrigin);
}

function filterLegacyPrecedenceWinners(
  rules: readonly PermissionRuleV2[],
  candidateUserKeys: readonly string[],
  deptRuleKeys: readonly string[],
): PermissionRuleV2[] {
  const legacyOverrides: PermissionRuleV2[] = [];
  const otherRules: PermissionRuleV2[] = [];
  for (const rule of rules) {
    if (isLegacyOverrideOrigin(rule.sourceOrigin)) {
      legacyOverrides.push(rule);
    } else {
      otherRules.push(rule);
    }
  }
  if (legacyOverrides.length <= 1) {
    return [...rules];
  }

  let winner: PermissionRuleV2 | undefined;
  const userOverrides = legacyOverrides.filter((r) => r.sourceOrigin?.kind === 'user_override');
  if (userOverrides.length > 0) {
    let bestIdx = Number.POSITIVE_INFINITY;
    for (const r of userOverrides) {
      const idx = r.sourceOrigin?.key ? candidateUserKeys.indexOf(r.sourceOrigin.key) : -1;
      const rank = idx >= 0 ? idx : Number.POSITIVE_INFINITY - 1;
      if (rank < bestIdx) {
        bestIdx = rank;
        winner = r;
      }
    }
  } else {
    const deptRules = legacyOverrides.filter((r) => r.sourceOrigin?.kind === 'dept_rule');
    if (deptRules.length > 0) {
      let bestIdx = Number.POSITIVE_INFINITY;
      for (const r of deptRules) {
        const idx = r.sourceOrigin?.key ? deptRuleKeys.indexOf(r.sourceOrigin.key) : -1;
        const rank = idx >= 0 ? idx : Number.POSITIVE_INFINITY - 1;
        if (rank < bestIdx) {
          bestIdx = rank;
          winner = r;
        }
      }
    } else {
      winner = legacyOverrides[0];
    }
  }

  return winner ? [...otherRules, winner] : otherRules;
}

interface VariableRuleEntry {
  readonly rule: PermissionRuleV2;
  readonly varRule: PageVariableRuleV2;
  readonly variantSource?: 'global_inherit' | 'page_override';
}

function mergeVariantSources(
  entries: readonly VariableRuleEntry[],
): PageVariableSourceMode | undefined {
  let hasGlobal = false;
  let hasOverride = false;
  for (const e of entries) {
    if (e.variantSource === 'global_inherit') hasGlobal = true;
    else if (e.variantSource === 'page_override') hasOverride = true;
  }
  if (hasGlobal && hasOverride) return 'mixed';
  if (hasGlobal) return 'global_inherit';
  if (hasOverride) return 'page_override';
  return undefined;
}

function resolveEffectivePageVariantMode(pageConfig: PageAccessConfigV2): PageVariantMode {
  if (pageConfig.variantMode === 'override') {
    return 'override';
  }
  if (pageConfig.variantMode === 'inherit') {
    return 'inherit';
  }
  if (pageConfig.variables && Object.keys(pageConfig.variables).length > 0) {
    return 'override';
  }
  return 'inherit';
}

function resolveUnionedVariablePermission(input: {
  readonly entries: readonly VariableRuleEntry[];
  readonly varKind: DomainPermissionVariableKind;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree?: ArbitraryOrgTree;
  readonly displayName: string;
  readonly nodeIndex: UnifiedOrgNodeIndex;
  readonly includeEmptyRoles: boolean;
}): SimulatedEffectivePageVariablePermission {
  const {
    entries,
    varKind,
    identity,
    graph,
    catalog,
    tree,
    displayName,
    nodeIndex,
    includeEmptyRoles,
  } = input;

  const allowUnfilteredAll = entries.some((e) => {
    if (e.varRule.mode === 'all') {
      return true;
    }
    if (varKind === 'org_hierarchy' && e.varRule.mode === 'dynamic') {
      return false;
    }
    return Boolean(e.varRule.allowUnfilteredAll);
  });

  const allEntries = entries.filter((e) => e.varRule.mode === 'all');
  if (allEntries.length > 0) {
    const allRules = deduplicateRules(allEntries.map((e) => e.rule));
    const attr = summarizeRuleAttributions(
      allRules,
      displayName,
      graph,
      nodeIndex,
      includeEmptyRoles,
    );
    const starAttrs = allRules.map((r) =>
      makeSingleRuleAttribution(r, displayName, graph, nodeIndex),
    );
    const mergedSource = mergeVariantSources(allEntries);
    return {
      mode: 'all',
      allowUnfilteredAll: true,
      allowedValues: ['*'],
      ...(mergedSource !== undefined ? { variantSource: mergedSource } : {}),
      attribution: attr,
      valueAttributions: { '*': starAttrs },
    };
  }

  const allDynamic = entries.every((e) => e.varRule.mode === 'dynamic');
  const dynamicOrgEntries =
    varKind === 'org_hierarchy' ? entries.filter((e) => e.varRule.mode === 'dynamic') : [];
  const anyDynamicOrg = dynamicOrgEntries.length > 0;
  const combinedDynamicOrgMode: PageOrgDynamicMode | undefined = anyDynamicOrg
    ? combinePageOrgDynamicModes(dynamicOrgEntries.map((e) => e.varRule))
    : undefined;
  const anyAncestorsAndSubtree = combinedDynamicOrgMode === 'ancestors_self_and_descendants';

  let mode: PageVariableModeV2 =
    allDynamic || anyAncestorsAndSubtree ? 'dynamic' : 'manual';
  let dynamicBinding: VariableDynamicBinding | undefined;
  let orgBindingMode: OrgHierarchyBindingMode | undefined;
  let orgTreeMode: PageOrgDynamicMode | undefined;

  if (anyAncestorsAndSubtree) {
    // Emit mode:'dynamic' + orgTreeMode:'ancestors_self_and_descendants' with omitted legacy
    // orgBindingMode/dynamicBinding even when mixed with manual rules so legacy V2 client parsers
    // accept the payload AND deterministically distinguish ancestor-only L1s from explicit L1 grants.
    orgTreeMode = 'ancestors_self_and_descendants';
  } else if (allDynamic) {
    if (varKind === 'org_hierarchy') {
      orgTreeMode = combinedDynamicOrgMode ?? 'self_and_descendants';
      if (orgTreeMode === 'self_and_descendants') {
        orgBindingMode = 'self_and_descendants';
        dynamicBinding = 'user.orgSubtree';
      }
    } else {
      const candidateBinding = entries[0]?.varRule.dynamicBinding;
      if (candidateBinding !== 'user.orgAncestorsAndSubtree') {
        dynamicBinding = candidateBinding;
      }
    }
  }

  const allRules = deduplicateRules(entries.map((e) => e.rule));
  const attribution = summarizeRuleAttributions(
    allRules,
    displayName,
    graph,
    nodeIndex,
    includeEmptyRoles,
  );

  if (varKind === 'org_hierarchy') {
    const resolvedTree =
      tree ??
      (anyDynamicOrg ? buildArbitraryOrgTree({ graph, catalog }) : undefined);

    const expandManualValuesWhenDynamicPresent = (rawManual: readonly string[]): string[] => {
      const cleaned = dedupNonEmptyStrings(rawManual);
      if (!anyDynamicOrg || !resolvedTree) {
        return cleaned;
      }
      const out: string[] = [];
      for (const raw of cleaned) {
        if (raw === '*') {
          out.push('*');
          continue;
        }
        if (resolvedTree.byKey.has(raw)) {
          out.push(
            ...resolveNodeKeysByOrgTreeMode(resolvedTree, [raw], 'self_and_descendants')
              .matchedKeys,
          );
          continue;
        }
        const mappedOrg = resolvedTree.orgDeptIdToKey.get(raw);
        if (mappedOrg && resolvedTree.byKey.has(mappedOrg)) {
          out.push(
            ...resolveNodeKeysByOrgTreeMode(resolvedTree, [mappedOrg], 'self_and_descendants')
              .matchedKeys,
          );
          continue;
        }
        const tokenHits = resolvedTree.byToken.get(raw.toLowerCase()) ?? [];
        if (tokenHits.length > 0) {
          out.push(
            ...resolveNodeKeysByOrgTreeMode(
              resolvedTree,
              tokenHits.map((h) => h.key),
              'self_and_descendants',
            ).matchedKeys,
          );
          continue;
        }
        out.push(raw);
      }
      return dedupNonEmptyStrings(out);
    };

    const unionEntries: OrgNodeUnionEntry[] = entries.map(({ rule, varRule }) => {
      const ruleAttr = makeSingleRuleAttribution(rule, displayName, graph, nodeIndex);
      const values =
        varRule.mode === 'dynamic'
          ? resolveVariableDynamicBinding(
              varRule.dynamicBinding,
              identity,
              graph,
              catalog,
              resolvedTree,
              resolvePageOrgDynamicMode(varRule.orgTreeMode, varRule.dynamicBinding),
            )
          : expandManualValuesWhenDynamicPresent(varRule.manualValues ?? []);
      return {
        values,
        roleId: ruleAttr.matchedKey ?? rule.id,
        roleName: ruleAttr.matchedLabel ?? rule.name,
        attribution: ruleAttr,
      };
    });
    const unioned = unionOrgNodeValues(unionEntries, catalog, {
      collapseDescendants: !anyDynamicOrg,
      ...(resolvedTree !== undefined ? { tree: resolvedTree } : {}),
    });
    const mergedSource = mergeVariantSources(entries);
    if (unioned.values.includes('*')) {
      mode = 'all';
      return {
        mode: 'all',
        allowUnfilteredAll: true,
        allowedValues: ['*'],
        ...(mergedSource !== undefined ? { variantSource: mergedSource } : {}),
        attribution,
        valueAttributions: unioned.valueAttributions,
      };
    }
    return {
      mode,
      allowUnfilteredAll,
      allowedValues: unioned.values,
      ...(dynamicBinding !== undefined ? { dynamicBinding } : {}),
      ...(orgBindingMode !== undefined ? { orgBindingMode } : {}),
      ...(orgTreeMode !== undefined ? { orgTreeMode } : {}),
      ...(mergedSource !== undefined ? { variantSource: mergedSource } : {}),
      attribution,
      valueAttributions: unioned.valueAttributions,
    };
  }

  const orderedValues: string[] = [];
  const seenValues = new Set<string>();
  const valueAttributions: Record<string, PermissionRuleAttribution[]> = {};
  const wildcardEntries: VariableRuleEntry[] = [];

  for (const entry of entries) {
    const { rule, varRule } = entry;
    const values =
      varRule.mode === 'dynamic'
        ? resolveVariableDynamicBinding(varRule.dynamicBinding, identity, graph, catalog, tree)
        : dedupNonEmptyStrings(varRule.manualValues ?? []);
    if (values.includes('*')) {
      wildcardEntries.push(entry);
      continue;
    }
    const ruleAttr = makeSingleRuleAttribution(rule, displayName, graph, nodeIndex);
    for (const val of values) {
      if (!seenValues.has(val)) {
        seenValues.add(val);
        orderedValues.push(val);
      }
      const list = valueAttributions[val] ?? [];
      appendUniqueAttribution(list, ruleAttr);
      valueAttributions[val] = list;
    }
  }

  if (wildcardEntries.length > 0) {
    const starRules = deduplicateRules(wildcardEntries.map((e) => e.rule));
    const mergedStarSource = mergeVariantSources(wildcardEntries);
    return {
      mode: 'all',
      allowUnfilteredAll: true,
      allowedValues: ['*'],
      ...(mergedStarSource !== undefined ? { variantSource: mergedStarSource } : {}),
      attribution: summarizeRuleAttributions(
        starRules,
        displayName,
        graph,
        nodeIndex,
        includeEmptyRoles,
      ),
      valueAttributions: {
        '*': starRules.map((r) => makeSingleRuleAttribution(r, displayName, graph, nodeIndex)),
      },
    };
  }

  const mergedSource = mergeVariantSources(entries);
  return {
    mode,
    allowUnfilteredAll,
    allowedValues: orderedValues,
    ...(dynamicBinding !== undefined ? { dynamicBinding } : {}),
    ...(mergedSource !== undefined ? { variantSource: mergedSource } : {}),
    attribution,
    valueAttributions,
  };
}

export interface ResolveEffectivePermissionsWithAttributionInput {
  readonly identity: AuthUserIdentity;
  readonly config: PermissionsPolicyConfig;
  readonly catalog?: DomainPermissionsCatalog;
  readonly orgStore?: PermissionsOrgLookup;
  readonly isAdmin: boolean;
  readonly isGuest: boolean;
  readonly policyRevision: number;
  readonly isConfiguredAdmin?: boolean;
}

export interface ResolveEffectivePermissionsInput
  extends ResolveEffectivePermissionsWithAttributionInput {
  readonly permHash: string;
}

export function resolveEffectivePermissionsWithAttribution(
  input: ResolveEffectivePermissionsWithAttributionInput,
): SimulatedEffectivePermissions {
  const {
    identity,
    config,
    catalog,
    orgStore,
    isAdmin,
    isGuest,
    policyRevision,
    isConfiguredAdmin,
  } = input;

  const graph = buildUserOrgGraph(identity, orgStore);
  const isAssignedAdmin =
    !isGuest && hasAssignedPlatformAdminRole({ identity, config, orgStore, graph });

  const loginAllowed = isUserAllowedToLogin({
    identity,
    allowlist: config.loginAllowlist,
    orgStore,
    catalog,
    isConfiguredAdmin,
    isAssignedAdmin,
    isGuest,
  });

  const displayName = identity.displayName || graph.orgUser?.displayName || identity.userId;
  const departmentId = graph.primaryDeptId || identity.departmentId;
  const deptFromStore = departmentId ? graph.deptMap.get(departmentId)?.name?.trim() : undefined;
  const departmentName =
    (departmentId === identity.departmentId ? identity.departmentName?.trim() : undefined) ||
    deptFromStore ||
    identity.departmentName?.trim() ||
    undefined;

  const effectiveAdmin =
    !isGuest && (isAdmin || isConfiguredAdmin === true || isAssignedAdmin);
  if (effectiveAdmin || isGuest) {
    const bypassKind: PermissionRuleSourceKind = effectiveAdmin ? 'admin_bypass' : 'guest_bypass';
    const bypassAttribution: PermissionRuleAttribution = { kind: bypassKind };
    const assignedRolesForAdmin =
      isAssignedAdmin
        ? computeAssignedRoles(identity, graph, config).assignedRoleDefs.map((r) => ({
            roleId: r.id,
            roleName: r.name,
          }))
        : [];
    const dataSources: Record<string, SimulatedEffectiveDataSourcePermission> = {};
    for (const ds of catalog?.dataSources ?? []) {
      const supportedActions =
        resolveSupportedDataSourceActions(ds, catalog) ?? resolveDefaultDataSourceActions(ds, catalog);
      dataSources[ds.key] = {
        allowed: true,
        mode: 'all',
        allowedValues: ['*'],
        enabled: true,
        actions: [...supportedActions],
        recordScopeKind: 'all',
        attribution: bypassAttribution,
      };
    }
    const wildcardPageVars: Record<string, SimulatedEffectivePageVariablePermission> = {};
    for (const v of catalog?.variables ?? []) {
      wildcardPageVars[v.key] = {
        mode: 'all',
        allowUnfilteredAll: true,
        allowedValues: ['*'],
        attribution: bypassAttribution,
      };
    }
    return {
      userId: identity.userId,
      displayName,
      departmentId,
      ...(departmentName !== undefined ? { departmentName } : {}),
      isAdmin: effectiveAdmin,
      ...(effectiveAdmin && isConfiguredAdmin === true ? { isEnvAdmin: true } : {}),
      isGuest,
      loginAllowed,
      policyRevision,
      assignedRoles: assignedRolesForAdmin,
      matchedRules: [],
      usedDefaultFallback: false,
      allowedPages: ['*'],
      ...(catalog?.defaultLandingRoute !== undefined
        ? { defaultLandingRoute: catalog.defaultLandingRoute }
        : {}),
      hiddenPages: [],
      pagesAttribution: bypassAttribution,
      pageAttributions: { '*': [bypassAttribution] },
      variables: {
        mode: 'all',
        allowUnfilteredAll: true,
        allowedValues: ['*'],
        attribution: bypassAttribution,
      },
      ...(Object.keys(wildcardPageVars).length > 0
        ? { pageVariables: { '*': wildcardPageVars } }
        : { pageVariables: {} }),
      dataSources,
    };
  }

  const effectiveRules: readonly PermissionRuleV2[] =
    config.rules === undefined ||
    (config.rules.length === 0 && hasNonZeroLegacyPolicies(config, catalog))
      ? (migratePermissionsConfigToV3(
          { ...config, schemaVersion: 1, rules: undefined },
          catalog,
        ).rules ?? [])
      : (migratePermissionsConfigToV3(config, catalog).rules ?? []);

  const nodeIndex = buildUnifiedOrgNodeIndex(catalog);
  const orgTree = buildArbitraryOrgTree({ graph, catalog });
  const {
    hasExplicitAssignment,
    assignedRoleDefs,
    effectiveRoleIds,
    candidateKeys,
  } = computeAssignedRoles(identity, graph, config);
  const assignedRolesSummary = assignedRoleDefs.map((r) => ({
    roleId: r.id,
    roleName: r.name,
  }));

  const deptRuleKeys = resolveUserDeptRuleKeys(identity, graph, catalog);
  const orgUnitTokensLower = buildOrgUnitTokensLower(deptRuleKeys, nodeIndex);
  const resolvedUserOrgAncestors = resolveArbitraryDepthOrgNodes({
    identity,
    graph,
    catalog,
    tree: orgTree,
    mode: 'self_and_ancestors',
  });
  for (const nodeKey of resolvedUserOrgAncestors.matchedKeys) {
    const treeNode = orgTree.byKey.get(nodeKey);
    if (!treeNode) {
      continue;
    }
    for (const tok of treeNode.tokens) {
      const lower = tok.trim().toLowerCase();
      if (lower) {
        orgUnitTokensLower.add(lower);
      }
    }
  }
  const exactUserTokens = new Set(candidateKeys);
  const orgAttrs = (graph.orgUser?.attributes ?? {}) as Record<string, unknown>;
  const emailTokensLower = new Set<string>();
  for (const rawEmail of [
    identity.email,
    typeof orgAttrs.email === 'string' ? orgAttrs.email : undefined,
  ]) {
    const lower = rawEmail?.trim().toLowerCase();
    if (lower) {
      emailTokensLower.add(lower);
    }
  }

  const scopeCtx: MatchesRuleScopeContext = {
    identity,
    config,
    graph,
    orgStore,
    catalog,
    effectiveRoleIds,
    exactUserTokens,
    emailTokensLower,
    orgUnitTokensLower,
    nodeIndex,
  };

  const matchedRules = effectiveRules.filter(
    (rule) => rule.enabled !== false && matchesRuleScope(rule.scope, scopeCtx),
  );
  const matchedRuleSummaries: MatchedPermissionRuleSummary[] = matchedRules.map((r) => ({
    ruleId: r.id,
    ruleName: r.name,
  }));

  const alwaysIncluded = getAlwaysIncludedPages(catalog);
  const pageMetaById = new Map((catalog?.pages ?? []).map((p) => [p.id, p]));
  const varMetaByKey = new Map((catalog?.variables ?? []).map((v) => [v.key, v]));
  const primaryOrgVarKey = getPrimaryOrgHierarchyVariableKey(catalog);
  const includeEmptyRoles = assignedRolesSummary.length > 0;

  const rawPageRules = matchedRules.filter((r) => Object.keys(r.pageConfigs).length > 0);
  const pageContributors = filterLegacyPrecedenceWinners(
    rawPageRules,
    candidateKeys,
    deptRuleKeys,
  );
  const isSingleLegacyPage = isPureSingleLegacyNonRbac(pageContributors);

  const pageVariables: Record<string, Record<string, SimulatedEffectivePageVariablePermission>> = {};
  const pageAttributions: Record<string, PermissionRuleAttribution[]> = {};
  const hiddenPageMap = new Map<string, HiddenPageReason>();

  const resolvePageVarsAndCheckVisibility = (
    targetPageId: string,
    parentOverrideIds?: readonly string[],
  ): { readonly hidden: boolean; readonly emptyVariableKeys: readonly string[] } => {
    const pageMeta = pageMetaById.get(targetPageId);
    if (isZeroVariablePage(pageMeta)) {
      return { hidden: false, emptyVariableKeys: [] };
    }

    const contributingPageEntries: Array<{
      readonly rule: PermissionRuleV2;
      readonly pageConfig: PageAccessConfigV2;
      readonly fallbackWildcardConfig?: PageAccessConfigV2;
      readonly fromWildcardOnly: boolean;
      readonly sourcePageMeta?: DomainPermissionPageMeta;
    }> = [];

    for (const rule of pageContributors) {
      if (targetPageId === '*') {
        if (Object.hasOwn(rule.pageConfigs, '*')) {
          contributingPageEntries.push({
            rule,
            pageConfig: rule.pageConfigs['*']!,
            fromWildcardOnly: true,
          });
        }
        continue;
      }
      const wildcardCfg = Object.hasOwn(rule.pageConfigs, '*')
        ? rule.pageConfigs['*']
        : undefined;
      if (Object.hasOwn(rule.pageConfigs, targetPageId)) {
        contributingPageEntries.push({
          rule,
          pageConfig: rule.pageConfigs[targetPageId]!,
          ...(wildcardCfg !== undefined ? { fallbackWildcardConfig: wildcardCfg } : {}),
          fromWildcardOnly: false,
          sourcePageMeta: pageMeta,
        });
        continue;
      }
      const parentsToCheck = parentOverrideIds ?? pageMeta?.derivedFromPages ?? [];
      if (parentsToCheck.length > 0) {
        for (const parentId of parentsToCheck) {
          const parentMeta = pageMetaById.get(parentId);
          if (Object.hasOwn(rule.pageConfigs, parentId)) {
            contributingPageEntries.push({
              rule,
              pageConfig: rule.pageConfigs[parentId]!,
              ...(wildcardCfg !== undefined ? { fallbackWildcardConfig: wildcardCfg } : {}),
              fromWildcardOnly: false,
              sourcePageMeta: parentMeta,
            });
          } else if (wildcardCfg !== undefined) {
            contributingPageEntries.push({
              rule,
              pageConfig: wildcardCfg,
              fromWildcardOnly: true,
              sourcePageMeta: parentMeta,
            });
          }
        }
        continue;
      }
      if (wildcardCfg !== undefined) {
        contributingPageEntries.push({
          rule,
          pageConfig: wildcardCfg,
          fromWildcardOnly: true,
          sourcePageMeta: pageMeta,
        });
      }
    }

    if (contributingPageEntries.length === 0) {
      return { hidden: false, emptyVariableKeys: [] };
    }

    const headerBindingByVarKey = new Map(
      (pageMeta?.headerBindings ?? []).map((b) => [b.variableKey, b]),
    );
    const varKeysForPage: string[] = [];
    const seenVarKeys = new Set<string>();
    const addVarKey = (k: string) => {
      if (k && !seenVarKeys.has(k)) {
        seenVarKeys.add(k);
        varKeysForPage.push(k);
      }
    };

    const hasExplicitPageVarRegistry =
      (pageMeta?.variableKeys !== undefined && pageMeta.variableKeys.length > 0) ||
      (pageMeta?.headerBindings !== undefined && pageMeta.headerBindings.length > 0);
    const isDerivedWithoutOwnRegistry =
      !hasExplicitPageVarRegistry &&
      Boolean(pageMeta?.derivedFromPages && pageMeta.derivedFromPages.length > 0);
    let derivedHasUnrestrictedParent = false;

    if (hasExplicitPageVarRegistry) {
      for (const k of pageMeta?.variableKeys ?? []) {
        addVarKey(k);
      }
      for (const hb of pageMeta?.headerBindings ?? []) {
        addVarKey(hb.variableKey);
      }
    } else if (isDerivedWithoutOwnRegistry) {
      let addedFromParent = false;
      const parents = parentOverrideIds ?? pageMeta!.derivedFromPages!;
      for (const parentId of parents) {
        const parentMeta = pageMetaById.get(parentId);
        if (isZeroVariablePage(parentMeta)) {
          continue;
        }
        const parentHasExplicitRegistry =
          (parentMeta?.variableKeys !== undefined && parentMeta.variableKeys.length > 0) ||
          (parentMeta?.headerBindings !== undefined && parentMeta.headerBindings.length > 0);
        if (parentHasExplicitRegistry) {
          for (const k of parentMeta?.variableKeys ?? []) {
            addVarKey(k);
            addedFromParent = true;
          }
          for (const hb of parentMeta?.headerBindings ?? []) {
            addVarKey(hb.variableKey);
            addedFromParent = true;
          }
        } else {
          derivedHasUnrestrictedParent = true;
        }
      }
      if (!addedFromParent && derivedHasUnrestrictedParent) {
        for (const v of catalog?.variables ?? []) {
          addVarKey(v.key);
        }
      }
    } else if (targetPageId === '*' || !pageMeta || pageMeta.supportsVariableFilter !== false) {
      for (const v of catalog?.variables ?? []) {
        addVarKey(v.key);
      }
    }

    const allowImplicitDynamicVarKeys =
      !hasExplicitPageVarRegistry &&
      (!isDerivedWithoutOwnRegistry || derivedHasUnrestrictedParent);

    for (const entry of contributingPageEntries) {
      const effectiveMode = resolveEffectivePageVariantMode(entry.pageConfig);
      if (effectiveMode === 'override' && (!entry.fromWildcardOnly || !hasExplicitPageVarRegistry)) {
        for (const k of Object.keys(entry.pageConfig.variables ?? {})) {
          if (doesPageDeclareVariable(entry.sourcePageMeta, k)) {
            addVarKey(k);
          }
        }
      }
      if (allowImplicitDynamicVarKeys) {
        for (const k of Object.keys(entry.fallbackWildcardConfig?.variables ?? {})) {
          if (doesPageDeclareVariable(entry.sourcePageMeta, k)) {
            addVarKey(k);
          }
        }
        if (effectiveMode === 'inherit') {
          for (const k of Object.keys(entry.rule.globalVariants ?? {})) {
            if (doesPageDeclareVariable(entry.sourcePageMeta, k)) {
              addVarKey(k);
            }
          }
        }
      }
    }

    if (varKeysForPage.length === 0) {
      return { hidden: false, emptyVariableKeys: [] };
    }

    const resolvedForPage: Record<string, SimulatedEffectivePageVariablePermission> = {};
    for (const varKey of varKeysForPage) {
      const varMeta = varMetaByKey.get(varKey);
      const varKind: DomainPermissionVariableKind =
        varMeta?.kind ?? (varKey === 'org_dept' ? 'org_hierarchy' : 'enum');
      const varEntries: VariableRuleEntry[] = contributingPageEntries.map((entry) => {
        if (entry.sourcePageMeta && !doesPageDeclareVariable(entry.sourcePageMeta, varKey)) {
          return {
            rule: entry.rule,
            varRule: { mode: 'all', allowUnfilteredAll: true },
          };
        }
        const effectiveMode = resolveEffectivePageVariantMode(entry.pageConfig);
        if (effectiveMode === 'override') {
          if (entry.pageConfig.variables && Object.hasOwn(entry.pageConfig.variables, varKey)) {
            return {
              rule: entry.rule,
              varRule: entry.pageConfig.variables[varKey]!,
              variantSource: 'page_override',
            };
          }
          if (
            entry.pageConfig.variantMode === undefined &&
            entry.fallbackWildcardConfig?.variables &&
            Object.hasOwn(entry.fallbackWildcardConfig.variables, varKey)
          ) {
            return {
              rule: entry.rule,
              varRule: entry.fallbackWildcardConfig.variables[varKey]!,
            };
          }
          return {
            rule: entry.rule,
            varRule: { mode: 'all', allowUnfilteredAll: true },
            ...(entry.pageConfig.variantMode === 'override'
              ? { variantSource: 'page_override' as const }
              : {}),
          };
        }

        const ruleGlobalVariants = entry.rule.globalVariants;
        if (ruleGlobalVariants && Object.hasOwn(ruleGlobalVariants, varKey)) {
          return {
            rule: entry.rule,
            varRule: ruleGlobalVariants[varKey]!,
            variantSource: 'global_inherit',
          };
        }
        if (
          entry.fallbackWildcardConfig?.variables &&
          Object.hasOwn(entry.fallbackWildcardConfig.variables, varKey)
        ) {
          return {
            rule: entry.rule,
            varRule: entry.fallbackWildcardConfig.variables[varKey]!,
          };
        }
        const hasGlobalContext =
          entry.pageConfig.variantMode === 'inherit' ||
          Boolean(ruleGlobalVariants && Object.keys(ruleGlobalVariants).length > 0);
        return {
          rule: entry.rule,
          varRule: { mode: 'all', allowUnfilteredAll: true },
          ...(hasGlobalContext ? { variantSource: 'global_inherit' as const } : {}),
        };
      });
      resolvedForPage[varKey] = resolveUnionedVariablePermission({
        entries: varEntries,
        varKind,
        identity,
        graph,
        catalog,
        tree: orgTree,
        displayName,
        nodeIndex,
        includeEmptyRoles,
      });
    }
    pageVariables[targetPageId] = resolvedForPage;

    if (pageMeta?.alwaysIncluded) {
      return { hidden: false, emptyVariableKeys: [] };
    }

    const emptyVariableKeys: string[] = [];
    for (const varKey of varKeysForPage) {
      const binding = headerBindingByVarKey.get(varKey);
      if (binding?.requiredForVisibility === false) {
        continue;
      }
      const vp = resolvedForPage[varKey];
      if (vp && vp.mode !== 'all' && vp.allowedValues.length === 0) {
        emptyVariableKeys.push(varKey);
      }
    }

    if (emptyVariableKeys.length > 0) {
      hiddenPageMap.set(targetPageId, {
        pageId: targetPageId,
        reason: 'empty_variable_values',
        emptyVariableKeys,
      });
      return { hidden: true, emptyVariableKeys };
    }
    return { hidden: false, emptyVariableKeys: [] };
  };

  let allowedPages: string[];
  let pagesAttribution: PermissionRuleAttribution;

  if (pageContributors.length === 0) {
    allowedPages = dedupNonEmptyStrings(alwaysIncluded);
    pagesAttribution = includeEmptyRoles
      ? { kind: 'implicit_default', roles: [] }
      : { kind: 'implicit_default' };
    for (const p of allowedPages) {
      pageAttributions[p] = [pagesAttribution];
    }
  } else {
    const starContributors = pageContributors.filter((r) => Object.hasOwn(r.pageConfigs, '*'));
    if (starContributors.length > 0) {
      const starAttrs = starContributors.map((r) =>
        makeSingleRuleAttribution(r, displayName, graph, nodeIndex),
      );
      pagesAttribution = summarizeRuleAttributions(
        starContributors,
        displayName,
        graph,
        nodeIndex,
        includeEmptyRoles,
      );

      const concreteCandidatePages: string[] = [];
      const seenCandidates = new Set<string>();
      const pushCandidate = (pid: string) => {
        if (pid && pid !== '*' && !seenCandidates.has(pid)) {
          seenCandidates.add(pid);
          concreteCandidatePages.push(pid);
        }
      };

      for (const pageMeta of catalog?.pages ?? []) {
        if (
          !pageMeta.alwaysIncluded &&
          (!pageMeta.derivedFromPages || pageMeta.derivedFromPages.length === 0)
        ) {
          pushCandidate(pageMeta.id);
        }
      }
      for (const rule of pageContributors) {
        for (const pid of Object.keys(rule.pageConfigs)) {
          if (pid !== '*') {
            const meta = pageMetaById.get(pid);
            if (!meta?.derivedFromPages || meta.derivedFromPages.length === 0) {
              pushCandidate(pid);
            }
          }
        }
      }

      if (concreteCandidatePages.length === 0) {
        const starCheck = resolvePageVarsAndCheckVisibility('*');
        if (starCheck.hidden) {
          allowedPages = dedupNonEmptyStrings(alwaysIncluded);
          for (const p of allowedPages) {
            pageAttributions[p] = [{ kind: 'implicit_default' }];
          }
        } else {
          allowedPages = ['*'];
          pageAttributions['*'] = starAttrs;
        }
      } else {
        resolvePageVarsAndCheckVisibility('*');
        hiddenPageMap.delete('*');

        const survivingConcrete: string[] = [];
        for (const pid of concreteCandidatePages) {
          const check = resolvePageVarsAndCheckVisibility(pid);
          if (!check.hidden) {
            survivingConcrete.push(pid);
            pageAttributions[pid] = [...starAttrs];
            for (const rule of pageContributors) {
              if (Object.hasOwn(rule.pageConfigs, pid)) {
                appendUniqueAttribution(
                  pageAttributions[pid]!,
                  makeSingleRuleAttribution(rule, displayName, graph, nodeIndex),
                );
              }
            }
          }
        }

        const survivingSet = new Set(survivingConcrete);
        const derivedPages = (catalog?.pages ?? []).filter(
          (p) => p.derivedFromPages && p.derivedFromPages.length > 0,
        );
        for (const derivedMeta of derivedPages) {
          const survivingParents = derivedMeta.derivedFromPages!.filter((pid) =>
            survivingSet.has(pid),
          );
          if (survivingParents.length === 0) {
            continue;
          }
          const derivedCheck = resolvePageVarsAndCheckVisibility(derivedMeta.id, survivingParents);
          if (!derivedCheck.hidden) {
            survivingSet.add(derivedMeta.id);
            survivingConcrete.push(derivedMeta.id);
            const derivedAttrs: PermissionRuleAttribution[] = [];
            for (const pid of survivingParents) {
              for (const parentAttr of pageAttributions[pid] ?? starAttrs) {
                appendUniqueAttribution(derivedAttrs, parentAttr);
              }
            }
            pageAttributions[derivedMeta.id] = derivedAttrs;
          }
        }

        if (hiddenPageMap.size === 0) {
          allowedPages = ['*'];
          pageAttributions['*'] = starAttrs;
        } else {
          for (const pageId of alwaysIncluded) {
            if (!survivingSet.has(pageId)) {
              survivingSet.add(pageId);
              survivingConcrete.push(pageId);
              pageAttributions[pageId] = [{ kind: 'implicit_default' }];
            }
          }
          allowedPages = survivingConcrete;
        }
      }
    } else {
      const explicitPages: string[] = [];
      const seenExplicit = new Set<string>();
      for (const rule of pageContributors) {
        const ruleAttr = makeSingleRuleAttribution(rule, displayName, graph, nodeIndex);
        for (const pageId of Object.keys(rule.pageConfigs)) {
          if (!seenExplicit.has(pageId)) {
            seenExplicit.add(pageId);
            explicitPages.push(pageId);
          }
          const existing = pageAttributions[pageId] ?? [];
          appendUniqueAttribution(existing, ruleAttr);
          pageAttributions[pageId] = existing;
        }
      }

      const survivingPages: string[] = [];
      const survivingSet = new Set<string>();
      for (const pageId of explicitPages) {
        const check = resolvePageVarsAndCheckVisibility(pageId);
        if (!check.hidden) {
          survivingSet.add(pageId);
          survivingPages.push(pageId);
        } else {
          delete pageAttributions[pageId];
        }
      }

      for (const pageMeta of catalog?.pages ?? []) {
        if (
          !survivingSet.has(pageMeta.id) &&
          !hiddenPageMap.has(pageMeta.id) &&
          pageMeta.derivedFromPages &&
          pageMeta.derivedFromPages.length > 0
        ) {
          const matchedParents = pageMeta.derivedFromPages.filter((pid) => survivingSet.has(pid));
          if (matchedParents.length > 0) {
            const derivedCheck = resolvePageVarsAndCheckVisibility(pageMeta.id, matchedParents);
            if (!derivedCheck.hidden) {
              survivingSet.add(pageMeta.id);
              survivingPages.push(pageMeta.id);
              const derivedAttrs: PermissionRuleAttribution[] = [];
              for (const pid of matchedParents) {
                for (const parentAttr of pageAttributions[pid] ?? []) {
                  appendUniqueAttribution(derivedAttrs, parentAttr);
                }
              }
              pageAttributions[pageMeta.id] = derivedAttrs;
            }
          }
        }
      }

      for (const pageId of alwaysIncluded) {
        if (!survivingSet.has(pageId)) {
          survivingSet.add(pageId);
          survivingPages.push(pageId);
          pageAttributions[pageId] = [{ kind: 'implicit_default' }];
        }
      }

      allowedPages = survivingPages;
      pagesAttribution = summarizeRuleAttributions(
        pageContributors,
        displayName,
        graph,
        nodeIndex,
        includeEmptyRoles,
      );
    }
  }

  const hiddenPages: HiddenPageReason[] = Array.from(hiddenPageMap.values());

  let topVarMode: VariableScopeMode = 'manual';
  let topAllowUnfilteredAll = false;
  let topResolvedVarValues: string[] = [];
  let topVarOrgBindingMode: OrgHierarchyBindingMode | undefined;
  let topVarOrgTreeMode: PageOrgDynamicMode | undefined;
  let topVarAttribution: PermissionRuleAttribution = includeEmptyRoles
    ? { kind: 'implicit_default', roles: [] }
    : { kind: 'implicit_default' };
  let topVarValueAttributions:
    | Readonly<Record<string, readonly PermissionRuleAttribution[]>>
    | undefined = includeEmptyRoles ? {} : undefined;

  if (pageContributors.length > 0) {
    const primaryVarEntries: VariableRuleEntry[] = [];
    const seenRuleVarSig = new Set<string>();
    for (const rule of pageContributors) {
      for (const [pageId, pageCfg] of Object.entries(rule.pageConfigs)) {
        const pageMeta = pageMetaById.get(pageId);
        if (isZeroVariablePage(pageMeta)) {
          continue;
        }
        const supportsPrimaryOrgVar =
          pageId === '*' ||
          !pageMeta ||
          (pageMeta.supportsVariableFilter !== false &&
            (pageMeta.variableKeys === undefined ||
              pageMeta.variableKeys.includes(primaryOrgVarKey)));
        const effectiveMode = resolveEffectivePageVariantMode(pageCfg);
        let varRule: PageVariableRuleV2 | undefined;
        if (effectiveMode === 'override') {
          if (pageCfg.variables && Object.hasOwn(pageCfg.variables, primaryOrgVarKey)) {
            varRule = pageCfg.variables[primaryOrgVarKey];
          } else if (supportsPrimaryOrgVar) {
            varRule = { mode: 'all', allowUnfilteredAll: true };
          }
        } else if (supportsPrimaryOrgVar) {
          varRule =
            rule.globalVariants && Object.hasOwn(rule.globalVariants, primaryOrgVarKey)
              ? rule.globalVariants[primaryOrgVarKey]
              : { mode: 'all', allowUnfilteredAll: true };
        }
        if (!varRule) {
          continue;
        }
        const sig = `${rule.id}:${JSON.stringify(varRule)}`;
        if (!seenRuleVarSig.has(sig)) {
          seenRuleVarSig.add(sig);
          primaryVarEntries.push({ rule, varRule });
        }
      }
    }

    if (primaryVarEntries.length > 0) {
      const primaryVarMeta = varMetaByKey.get(primaryOrgVarKey);
      const summary = resolveUnionedVariablePermission({
        entries: primaryVarEntries,
        varKind: primaryVarMeta?.kind ?? 'org_hierarchy',
        identity,
        graph,
        catalog,
        tree: orgTree,
        displayName,
        nodeIndex,
        includeEmptyRoles,
      });
      topVarMode = summary.mode === 'dynamic' ? 'org_bound' : summary.mode;
      topAllowUnfilteredAll = summary.allowUnfilteredAll;
      topResolvedVarValues =
        isSingleLegacyPage &&
        primaryVarEntries.length === 1 &&
        primaryVarEntries[0]!.varRule.mode === 'manual'
          ? dedupNonEmptyStrings(primaryVarEntries[0]!.varRule.manualValues ?? [])
          : [...summary.allowedValues];
      if (summary.mode === 'dynamic') {
        if (summary.orgTreeMode !== undefined) {
          topVarOrgTreeMode = summary.orgTreeMode;
        }
        if (summary.orgBindingMode !== undefined) {
          topVarOrgBindingMode = summary.orgBindingMode;
        }
      }
      topVarAttribution = summary.attribution;
      topVarValueAttributions = isSingleLegacyPage ? undefined : summary.valueAttributions;
    }
  }

  const dataSources: Record<string, SimulatedEffectiveDataSourcePermission> = {};

  for (const ds of catalog?.dataSources ?? []) {
    const rawDsRules = matchedRules.filter(
      (r) =>
        Object.hasOwn(r.dataSourcePolicies, ds.key) &&
        r.dataSourcePolicies[ds.key] !== undefined,
    );
    const dsContributors = filterLegacyPrecedenceWinners(
      rawDsRules,
      candidateKeys,
      deptRuleKeys,
    );

    if (dsContributors.length === 0) {
      if (includeEmptyRoles) {
        const implicitAttr: PermissionRuleAttribution = {
          kind: 'implicit_default',
          roles: assignedRolesSummary,
        };
        dataSources[ds.key] = {
          allowed: false,
          mode: 'denied',
          allowedValues: [],
          enabled: false,
          actions: [],
          attribution: implicitAttr,
          sourceAttributions: [implicitAttr],
        };
      } else {
        dataSources[ds.key] = {
          allowed: false,
          mode: 'denied',
          allowedValues: [],
          enabled: false,
          actions: [],
          attribution: { kind: 'implicit_default' },
        };
      }
      continue;
    }

    const isSingleLegacyDs = isPureSingleLegacyNonRbac(dsContributors);
    const normalizedEntries = dsContributors.map((rule) => ({
      rule,
      policy: migrateDataSourceRuleToV3(rule.dataSourcePolicies[ds.key]!, ds, catalog),
    }));

    const enabledEntries = normalizedEntries.filter((e) => e.policy.enabled);
    if (enabledEntries.length === 0) {
      const sourceAttributions = dsContributors.map((r) =>
        makeSingleRuleAttribution(r, displayName, graph, nodeIndex),
      );
      dataSources[ds.key] = {
        allowed: false,
        mode: 'denied',
        allowedValues: [],
        enabled: false,
        actions: [],
        attribution: summarizeRuleAttributions(
          dsContributors,
          displayName,
          graph,
          nodeIndex,
          includeEmptyRoles,
        ),
        ...(!isSingleLegacyDs ? { sourceAttributions } : {}),
      };
      continue;
    }

    const unionedActions = dedupNonEmptyStrings(
      enabledEntries.flatMap((e) =>
        e.policy.actions.length > 0 ? e.policy.actions : resolveDefaultDataSourceActions(ds, catalog),
      ),
    );

    const resolveEffectiveFieldPermissions = (
      entries: readonly { readonly policy: DataSourcePolicyV3 }[],
    ): DataSourceFieldPermissionV3 | undefined => {
      if (entries.length === 0) {
        return undefined;
      }
      if (entries.some((e) => !e.policy.fieldPermissions || e.policy.fieldPermissions.mode === 'all')) {
        return undefined;
      }
      const readableFields = dedupNonEmptyStrings(
        entries.flatMap((e) => e.policy.fieldPermissions?.readableFields ?? []),
      );
      const editableFields = dedupNonEmptyStrings(
        entries.flatMap((e) => e.policy.fieldPermissions?.editableFields ?? []),
      );
      return {
        mode: 'custom',
        readableFields,
        ...(editableFields.length > 0 ? { editableFields } : {}),
      };
    };

    const resolveEffectiveViewPermissions = (
      entries: readonly { readonly policy: DataSourcePolicyV3 }[],
    ): DataSourceViewPermissionV3 | undefined => {
      if (entries.length === 0) {
        return undefined;
      }
      if (entries.some((e) => !e.policy.viewPermissions || e.policy.viewPermissions.mode === 'all')) {
        return undefined;
      }
      const allowedViewIds = dedupNonEmptyStrings(
        entries.flatMap((e) => e.policy.viewPermissions?.allowedViewIds ?? []),
      );
      const canManageViews = entries.some((e) => e.policy.viewPermissions?.canManageViews === true);
      return {
        mode: 'custom',
        allowedViewIds,
        ...(canManageViews ? { canManageViews: true } : {}),
      };
    };

    const effectiveFieldPermissions = resolveEffectiveFieldPermissions(enabledEntries);
    const effectiveViewPermissions = resolveEffectiveViewPermissions(enabledEntries);

    const allScopeEntries = enabledEntries.filter((e) => e.policy.recordScope.kind === 'all');
    if (allScopeEntries.length > 0) {
      const allRules = allScopeEntries.map((e) => e.rule);
      const sourceAttributions = allRules.map((r) =>
        makeSingleRuleAttribution(r, displayName, graph, nodeIndex),
      );
      dataSources[ds.key] = {
        allowed: true,
        mode: 'all',
        allowedValues: ['*'],
        enabled: true,
        actions: unionedActions,
        recordScopeKind: 'all',
        ...(effectiveFieldPermissions !== undefined
          ? { fieldPermissions: effectiveFieldPermissions }
          : {}),
        ...(effectiveViewPermissions !== undefined
          ? { viewPermissions: effectiveViewPermissions }
          : {}),
        attribution: summarizeRuleAttributions(
          allRules,
          displayName,
          graph,
          nodeIndex,
          includeEmptyRoles,
        ),
        ...(!isSingleLegacyDs ? { sourceAttributions } : {}),
      };
      continue;
    }

    const grantRules = enabledEntries.map((e) => e.rule);
    const sourceAttributions = grantRules.map((r) =>
      makeSingleRuleAttribution(r, displayName, graph, nodeIndex),
    );
    const attribution = summarizeRuleAttributions(
      grantRules,
      displayName,
      graph,
      nodeIndex,
      includeEmptyRoles,
    );
    const recordScopeKind: DataSourceRecordScopeKindV3 = enabledEntries.every(
      (e) => e.policy.recordScope.kind === 'related_to_me',
    )
      ? 'related_to_me'
      : 'conditions';

    let relatedToMeCombinator: DataSourceRelatedToMeCombinatorV3 | undefined;
    if (recordScopeKind === 'related_to_me') {
      const relatedScopes = enabledEntries
        .map((e) => e.policy.recordScope)
        .filter((sc): sc is Extract<DataSourceRecordScopeV3, { readonly kind: 'related_to_me' }> =>
          sc.kind === 'related_to_me',
        );
      const canonicalTargetKey = (t: DataSourceRelatedToMeTargetV3): string =>
        t.kind === 'org_field' ? `org:${t.field}:${t.orgTreeMode}` : `user:${t.field}`;

      if (relatedScopes.length === 1) {
        const sc = relatedScopes[0]!;
        if (sc.targets.length >= 2) {
          relatedToMeCombinator = sc.combinator === 'and' ? 'and' : 'or';
        }
      } else if (relatedScopes.length > 1) {
        const hasAnyConjunctive = relatedScopes.some(
          (sc) => sc.targets.length >= 2 && sc.combinator === 'and',
        );
        if (!hasAnyConjunctive) {
          const unionDistinctTargets = new Set<string>();
          let anyMultiTarget = false;
          for (const sc of relatedScopes) {
            if (sc.targets.length >= 2) anyMultiTarget = true;
            for (const t of sc.targets) {
              unionDistinctTargets.add(canonicalTargetKey(t));
            }
          }
          if (anyMultiTarget || unionDistinctTargets.size >= 2) {
            relatedToMeCombinator = 'or';
          }
        } else {
          const allConjunctive = relatedScopes.every(
            (sc) => sc.targets.length >= 2 && sc.combinator === 'and',
          );
          if (allConjunctive) {
            const sigs = new Set(
              relatedScopes.map((sc) =>
                Array.from(new Set(sc.targets.map(canonicalTargetKey))).sort().join('|'),
              ),
            );
            if (sigs.size === 1) {
              relatedToMeCombinator = 'and';
            }
          }
        }
      }
    }

    const rawClauses: ResolvedDataSourceExpressionClause[] = [];
    for (const { rule, policy } of enabledEntries) {
      const clauseRoleId =
        rule.sourceOrigin?.kind === 'role_rule'
          ? (rule.sourceOrigin.key ?? rule.id)
          : rule.sourceOrigin?.kind === 'default_policy'
            ? DEFAULT_FALLBACK_ROLE_ID
            : rule.id;
      const clauseRoleName =
        rule.sourceOrigin?.kind === 'role_rule'
          ? (rule.sourceOrigin.label ?? rule.name)
          : rule.sourceOrigin?.kind === 'default_policy'
            ? BUILTIN_DEFAULT_ROLE.name
            : rule.name;
      rawClauses.push(
        ...resolveDataSourcePolicyV3Clauses({
          policy,
          dsMeta: ds,
          identity,
          graph,
          catalog,
          tree: orgTree,
          roleId: clauseRoleId,
          roleName: clauseRoleName,
        }),
      );
    }

    const expressions = mergeResolvedExpressionClauses(rawClauses);
    const potentiallyMatchable =
      expressions.length > 0 && expressions.some((c) => clauseCanPotentiallyMatch(c));
    const allowedValues = potentiallyMatchable
      ? extractAllowedValuesFromExpressionClauses(expressions, catalog, orgTree)
      : [];
    const allowed = potentiallyMatchable && allowedValues.length > 0;

    const defaultOrgField = resolveDefaultOrgFieldKey(ds);
    const allSimpleOrgOrManual = enabledEntries.every(
      (e) =>
        isSimpleDefaultOrgBoundPolicyV3(e.policy, defaultOrgField) ||
        isSimpleDefaultManualPolicyV3(e.policy, defaultOrgField),
    );
    const effectiveMode: DataSourceRuleMode = allSimpleOrgOrManual
      ? enabledEntries.every((e) => isSimpleDefaultOrgBoundPolicyV3(e.policy, defaultOrgField))
        ? 'org_bound'
        : 'manual'
      : 'expression';

    dataSources[ds.key] = {
      allowed,
      mode: effectiveMode,
      allowedValues,
      expressions,
      enabled: true,
      actions: allowed ? unionedActions : [],
      recordScopeKind,
      ...(relatedToMeCombinator !== undefined ? { relatedToMeCombinator } : {}),
      ...(effectiveFieldPermissions !== undefined
        ? { fieldPermissions: effectiveFieldPermissions }
        : {}),
      ...(effectiveViewPermissions !== undefined
        ? { viewPermissions: effectiveViewPermissions }
        : {}),
      attribution,
      ...(!isSingleLegacyDs ? { sourceAttributions } : {}),
    };
  }

  const usedDefaultFallback = !hasExplicitAssignment;

  return {
    userId: identity.userId,
    displayName,
    departmentId,
    ...(departmentName !== undefined ? { departmentName } : {}),
    isAdmin: false,
    isGuest: false,
    loginAllowed,
    policyRevision,
    assignedRoles: assignedRolesSummary,
    matchedRules: matchedRuleSummaries,
    usedDefaultFallback,
    allowedPages,
    ...(catalog?.defaultLandingRoute !== undefined
      ? { defaultLandingRoute: catalog.defaultLandingRoute }
      : {}),
    hiddenPages,
    pagesAttribution,
    pageAttributions,
    variables: {
      mode: topVarMode,
      allowUnfilteredAll: topAllowUnfilteredAll,
      allowedValues: topResolvedVarValues,
      ...(topVarOrgBindingMode !== undefined ? { orgBindingMode: topVarOrgBindingMode } : {}),
      ...(topVarOrgTreeMode !== undefined ? { orgTreeMode: topVarOrgTreeMode } : {}),
      attribution: topVarAttribution,
      ...(topVarValueAttributions !== undefined
        ? { valueAttributions: topVarValueAttributions }
        : {}),
    },
    pageVariables,
    dataSources,
  };
}

export function resolveEffectivePermissions(
  input: ResolveEffectivePermissionsInput,
): EffectivePermissionsResponse {
  const simulated = resolveEffectivePermissionsWithAttribution(input);
  const dataSources: Record<string, EffectiveDataSourcePermission> = {};
  for (const [key, perm] of Object.entries(simulated.dataSources)) {
    dataSources[key] = {
      allowed: perm.allowed,
      mode: perm.mode,
      allowedValues: perm.allowedValues,
      ...(perm.expressions !== undefined ? { expressions: perm.expressions } : {}),
      ...(perm.enabled !== undefined ? { enabled: perm.enabled } : {}),
      ...(perm.actions !== undefined ? { actions: [...perm.actions] } : {}),
      ...(perm.recordScopeKind !== undefined ? { recordScopeKind: perm.recordScopeKind } : {}),
      ...(perm.relatedToMeCombinator !== undefined
        ? { relatedToMeCombinator: perm.relatedToMeCombinator }
        : {}),
      ...(perm.fieldPermissions !== undefined
        ? { fieldPermissions: cloneDataSourceFieldPermissionV3(perm.fieldPermissions) }
        : {}),
      ...(perm.viewPermissions !== undefined
        ? { viewPermissions: cloneDataSourceViewPermissionV3(perm.viewPermissions) }
        : {}),
    };
  }
  let pageVariables: Record<string, Record<string, EffectivePageVariablePermission>> | undefined;
  if (simulated.pageVariables !== undefined) {
    pageVariables = {};
    for (const [pageId, varsMap] of Object.entries(simulated.pageVariables)) {
      const strippedMap: Record<string, EffectivePageVariablePermission> = {};
      for (const [varKey, varPerm] of Object.entries(varsMap)) {
        strippedMap[varKey] = {
          mode: varPerm.mode,
          allowUnfilteredAll: varPerm.allowUnfilteredAll,
          allowedValues: varPerm.allowedValues,
          ...(varPerm.dynamicBinding !== undefined
            ? { dynamicBinding: varPerm.dynamicBinding }
            : {}),
          ...(varPerm.orgBindingMode !== undefined
            ? { orgBindingMode: varPerm.orgBindingMode }
            : {}),
          ...(varPerm.orgTreeMode !== undefined ? { orgTreeMode: varPerm.orgTreeMode } : {}),
          ...(varPerm.variantSource !== undefined ? { variantSource: varPerm.variantSource } : {}),
        };
      }
      pageVariables[pageId] = strippedMap;
    }
  }
  return {
    ok: true,
    userId: simulated.userId,
    isAdmin: simulated.isAdmin,
    ...(simulated.isEnvAdmin ? { isEnvAdmin: true } : {}),
    isGuest: simulated.isGuest,
    loginAllowed: simulated.loginAllowed,
    permHash: input.permHash,
    policyRevision: simulated.policyRevision,
    allowedPages: simulated.allowedPages,
    ...(simulated.defaultLandingRoute !== undefined
      ? { defaultLandingRoute: simulated.defaultLandingRoute }
      : {}),
    ...(simulated.hiddenPages !== undefined ? { hiddenPages: simulated.hiddenPages } : {}),
    variables: {
      mode: simulated.variables.mode,
      allowUnfilteredAll: simulated.variables.allowUnfilteredAll,
      allowedValues: simulated.variables.allowedValues,
      ...(simulated.variables.orgBindingMode !== undefined
        ? { orgBindingMode: simulated.variables.orgBindingMode }
        : {}),
      ...(simulated.variables.orgTreeMode !== undefined
        ? { orgTreeMode: simulated.variables.orgTreeMode }
        : {}),
    },
    ...(pageVariables !== undefined ? { pageVariables } : {}),
    dataSources,
  };
}

export function validateLoginAllowlistUpdate(raw: unknown): ValidationResult<LoginAllowlistConfig> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'loginAllowlist payload must be a JSON object' };
  }
  if (raw.mode !== undefined && raw.mode !== 'allowlist' && raw.mode !== 'all_org') {
    return { ok: false, message: 'loginAllowlist.mode must be "allowlist"' };
  }
  const userIds = normalizeStringArrayField(raw.allowedUserIds, 'loginAllowlist.allowedUserIds');
  if (!userIds.ok) return userIds;
  const emails = normalizeStringArrayField(raw.allowedEmails, 'loginAllowlist.allowedEmails');
  if (!emails.ok) return emails;
  const deptIds = normalizeStringArrayField(raw.allowedDeptIds, 'loginAllowlist.allowedDeptIds');
  if (!deptIds.ok) return deptIds;

  return {
    ok: true,
    value: {
      mode: 'allowlist',
      allowedUserIds: userIds.value,
      allowedEmails: emails.value.map((e) => e.toLowerCase()),
      allowedDeptIds: deptIds.value,
    },
  };
}

function validatePagePolicyRuleInput(
  raw: unknown,
  path: string,
  validPageIds: ReadonlySet<string>,
  alwaysIncluded: readonly string[],
): ValidationResult<PagePolicyRule> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  const pagesRes = normalizeStringArrayField(raw.allowedPages, `${path}.allowedPages`);
  if (!pagesRes.ok) {
    return pagesRes;
  }
  if (validPageIds.size > 0) {
    for (const pageId of pagesRes.value) {
      if (pageId !== '*' && !validPageIds.has(pageId)) {
        return {
          ok: false,
          message: `${path}.allowedPages contains unknown page id "${pageId}"`,
        };
      }
    }
  }
  const normalizedPages = pagesRes.value.includes('*')
    ? ['*']
    : dedupNonEmptyStrings([...pagesRes.value, ...alwaysIncluded]);

  if (!isPlainObject(raw.variables)) {
    return { ok: false, message: `${path}.variables must be an object` };
  }
  const vars = raw.variables;
  if (typeof vars.mode !== 'string' || !VALID_VARIABLE_MODES.has(vars.mode as VariableScopeMode)) {
    return {
      ok: false,
      message: `${path}.variables.mode must be "all", "org_bound", or "manual"`,
    };
  }
  if (typeof vars.allowUnfilteredAll !== 'boolean') {
    return { ok: false, message: `${path}.variables.allowUnfilteredAll must be a boolean` };
  }
  const manualRes = normalizeStringArrayField(vars.manualValues, `${path}.variables.manualValues`);
  if (!manualRes.ok) {
    return manualRes;
  }
  if (
    vars.orgBindingMode !== undefined &&
    (typeof vars.orgBindingMode !== 'string' ||
      !VALID_ORG_BINDING_MODES.has(vars.orgBindingMode as OrgHierarchyBindingMode))
  ) {
    return {
      ok: false,
      message: `${path}.variables.orgBindingMode must be "l1", "l2", or "self_and_descendants"`,
    };
  }

  return {
    ok: true,
    value: {
      allowedPages: normalizedPages,
      variables: {
        mode: vars.mode as VariableScopeMode,
        allowUnfilteredAll: vars.allowUnfilteredAll,
        manualValues: manualRes.value,
        ...(vars.orgBindingMode !== undefined
          ? { orgBindingMode: vars.orgBindingMode as OrgHierarchyBindingMode }
          : {}),
      },
    },
  };
}

export function validatePagePoliciesUpdate(
  raw: unknown,
  catalog?: DomainPermissionsCatalog,
  validRoleIds?: ReadonlySet<string>,
): ValidationResult<PagePoliciesConfig> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'pagePolicies payload must be a JSON object' };
  }
  const validPageIds = new Set((catalog?.pages ?? []).map((p) => p.id));
  const alwaysIncluded = getAlwaysIncludedPages(catalog);

  const defaultRes = validatePagePolicyRuleInput(
    raw.defaultPolicy,
    'pagePolicies.defaultPolicy',
    validPageIds,
    alwaysIncluded,
  );
  if (!defaultRes.ok) return defaultRes;

  const roleRules: Record<string, PagePolicyRule> = {};
  if (raw.roleRules !== undefined) {
    if (!isPlainObject(raw.roleRules)) {
      return { ok: false, message: 'pagePolicies.roleRules must be an object' };
    }
    for (const [key, val] of Object.entries(raw.roleRules)) {
      const trimmedKey = key.trim();
      if (FORBIDDEN_KEYS.has(key) || trimmedKey.length === 0) {
        return { ok: false, message: `Invalid key "${key}" in pagePolicies.roleRules` };
      }
      if (trimmedKey === DEFAULT_FALLBACK_ROLE_ID) {
        return {
          ok: false,
          message: `Built-in role "${DEFAULT_FALLBACK_ROLE_ID}" must be configured via defaultPolicy`,
        };
      }
      if (validRoleIds && !validRoleIds.has(trimmedKey)) {
        return {
          ok: false,
          message: `Unknown roleId "${trimmedKey}" in pagePolicies.roleRules`,
        };
      }
      const ruleRes = validatePagePolicyRuleInput(
        val,
        `pagePolicies.roleRules.${trimmedKey}`,
        validPageIds,
        alwaysIncluded,
      );
      if (!ruleRes.ok) return ruleRes;
      roleRules[trimmedKey] = ruleRes.value;
    }
  }

  const deptRules: Record<string, PagePolicyRule> = {};
  if (raw.deptRules !== undefined) {
    if (!isPlainObject(raw.deptRules)) {
      return { ok: false, message: 'pagePolicies.deptRules must be an object' };
    }
    for (const [key, val] of Object.entries(raw.deptRules)) {
      if (FORBIDDEN_KEYS.has(key) || key.trim().length === 0) {
        return { ok: false, message: `Invalid key "${key}" in pagePolicies.deptRules` };
      }
      const ruleRes = validatePagePolicyRuleInput(
        val,
        `pagePolicies.deptRules.${key}`,
        validPageIds,
        alwaysIncluded,
      );
      if (!ruleRes.ok) return ruleRes;
      deptRules[key.trim()] = ruleRes.value;
    }
  }

  const userOverrides: Record<string, PagePolicyRule> = {};
  if (raw.userOverrides !== undefined) {
    if (!isPlainObject(raw.userOverrides)) {
      return { ok: false, message: 'pagePolicies.userOverrides must be an object' };
    }
    for (const [key, val] of Object.entries(raw.userOverrides)) {
      if (FORBIDDEN_KEYS.has(key) || key.trim().length === 0) {
        return { ok: false, message: `Invalid key "${key}" in pagePolicies.userOverrides` };
      }
      const ruleRes = validatePagePolicyRuleInput(
        val,
        `pagePolicies.userOverrides.${key}`,
        validPageIds,
        alwaysIncluded,
      );
      if (!ruleRes.ok) return ruleRes;
      userOverrides[key.trim()] = ruleRes.value;
    }
  }

  return {
    ok: true,
    value: {
      defaultPolicy: defaultRes.value,
      roleRules,
      deptRules,
      userOverrides,
    },
  };
}

function validateTypedLiteralValues(
  values: readonly string[],
  operator: string,
  field: string,
  fieldMeta: DomainPermissionDataSourceFieldMeta | undefined,
  cPath: string,
): ValidationResult<string[]> {
  if (values.length === 0) {
    return {
      ok: false,
      message: `${cPath}.valueSource.values must contain at least one non-empty string`,
    };
  }
  if (SCALAR_COMPARISON_OPERATORS.has(operator) && values.length !== 1) {
    return {
      ok: false,
      message: `${cPath}.valueSource.values must contain exactly one value for operator "${operator}"`,
    };
  }
  if (fieldMeta?.type === 'number') {
    for (const v of values) {
      if (parseFiniteNumberToken(v) === null) {
        return {
          ok: false,
          message: `${cPath}.valueSource.values contains non-numeric value "${v}" for number field "${field}"`,
        };
      }
    }
    return { ok: true, value: [...values] };
  }
  if (fieldMeta?.type === 'date') {
    const normalizedDates: string[] = [];
    for (const v of values) {
      const parsedDate = parseIsoDateDayToken(v);
      if (!parsedDate) {
        return {
          ok: false,
          message: `${cPath}.valueSource.values contains invalid date "${v}" for date field "${field}" (expected YYYY-MM-DD)`,
        };
      }
      if (!normalizedDates.includes(parsedDate)) {
        normalizedDates.push(parsedDate);
      }
    }
    return { ok: true, value: normalizedDates };
  }
  if (fieldMeta?.type === 'boolean') {
    const normalizedBools: string[] = [];
    for (const v of values) {
      const parsedBool = parseBooleanToken(v);
      if (parsedBool === null) {
        return {
          ok: false,
          message: `${cPath}.valueSource.values contains invalid boolean "${v}" for boolean field "${field}" (expected true or false)`,
        };
      }
      const canonical = parsedBool ? 'true' : 'false';
      if (!normalizedBools.includes(canonical)) {
        normalizedBools.push(canonical);
      }
    }
    return { ok: true, value: normalizedBools };
  }
  return { ok: true, value: [...values] };
}

function validateDataSourceExpressionInput(
  raw: unknown,
  path: string,
  dsMeta?: DomainPermissionDataSourceMeta,
): ValidationResult<DataSourceExpressionGroup> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  if (raw.combinator !== 'all' && raw.combinator !== 'any') {
    return { ok: false, message: `${path}.combinator must be "all" or "any"` };
  }
  if (!Array.isArray(raw.conditions) || raw.conditions.length === 0) {
    return { ok: false, message: `${path}.conditions must be a non-empty array` };
  }

  const fieldMap = buildDataSourceFieldMap(dsMeta);
  const conditions: DataSourceExpressionCondition[] = [];

  for (let i = 0; i < raw.conditions.length; i += 1) {
    const condRaw = raw.conditions[i];
    const cPath = `${path}.conditions[${i}]`;
    if (!isPlainObject(condRaw)) {
      return { ok: false, message: `${cPath} must be an object` };
    }
    if (typeof condRaw.field !== 'string' || condRaw.field.trim().length === 0) {
      return { ok: false, message: `${cPath}.field must be a non-empty string` };
    }
    const field = condRaw.field.trim();
    const fieldMeta = fieldMap.get(field);
    if (fieldMap.size > 0 && !fieldMeta) {
      return { ok: false, message: `${cPath}.field "${field}" is not declared in catalog` };
    }

    if (
      typeof condRaw.operator !== 'string' ||
      !VALID_EXPRESSION_OPERATORS.has(condRaw.operator as DataSourceExpressionOperator)
    ) {
      return { ok: false, message: `${cPath}.operator is invalid` };
    }
    const operator = condRaw.operator as DataSourceExpressionOperator;
    const isLegacyOrgOp =
      operator === 'equals_user_l1' ||
      operator === 'equals_user_l2' ||
      operator === 'org_subtree_of' ||
      operator === 'eq' ||
      operator === 'neq' ||
      operator === 'in' ||
      operator === 'not_in';
    const opAllowedByCatalog =
      !fieldMeta?.operators ||
      fieldMeta.operators.includes(operator) ||
      (isLegacyOrgOp &&
        fieldMeta.type === 'org_hierarchy' &&
        fieldMeta.operators.some(
          (op) =>
            op === 'org_matches_user' ||
            op === 'org_exact' ||
            op === 'org_subtree_of' ||
            op === 'org_self_and_descendants' ||
            op === 'org_self_and_ancestors' ||
            op === 'org_ancestors_self_and_descendants',
        ));
    const opAllowedByFieldType =
      !fieldMeta ||
      (DEFAULT_V3_OPERATORS_BY_FIELD_TYPE[fieldMeta.type] as ReadonlySet<string>).has(operator) ||
      (fieldMeta.type === 'org_hierarchy' &&
        (operator === 'org_subtree_of' ||
          operator === 'equals_user_l1' ||
          operator === 'equals_user_l2' ||
          operator === 'eq' ||
          operator === 'neq' ||
          operator === 'in' ||
          operator === 'not_in' ||
          operator === 'contains' ||
          operator === 'not_contains' ||
          operator === 'is_empty' ||
          operator === 'is_not_empty')) ||
      (fieldMeta.type === 'user_id' &&
        (operator === 'contains' ||
          operator === 'not_contains' ||
          operator === 'is_empty' ||
          operator === 'is_not_empty')) ||
      (fieldMeta.type === 'string' &&
        (operator === 'equals_user_l1' || operator === 'equals_user_l2'));
    if (!opAllowedByFieldType || !opAllowedByCatalog) {
      return {
        ok: false,
        message: `${cPath}.operator "${operator}" is not supported for field "${field}"`,
      };
    }

    const isUnaryOrgOp = operator === 'equals_user_l1' || operator === 'equals_user_l2';
    const isUnaryEmptyOp = UNARY_EMPTY_OPERATORS.has(operator);
    if (
      isUnaryOrgOp &&
      fieldMeta &&
      fieldMeta.type !== 'org_hierarchy' &&
      fieldMeta.type !== 'string'
    ) {
      return {
        ok: false,
        message: `${cPath}.operator "${operator}" requires an org_hierarchy or string field`,
      };
    }

    if (isUnaryEmptyOp) {
      if (condRaw.valueSource !== undefined) {
        if (
          !isPlainObject(condRaw.valueSource) ||
          condRaw.valueSource.kind !== 'literal' ||
          !Array.isArray(condRaw.valueSource.values) ||
          condRaw.valueSource.values.some((v) => typeof v !== 'string' || v.trim().length > 0)
        ) {
          return {
            ok: false,
            message: `${cPath}.valueSource must be omitted for operator "${operator}"`,
          };
        }
      }
      conditions.push({ field, operator });
      continue;
    }

    if (condRaw.valueSource === undefined) {
      if (!isUnaryOrgOp) {
        return {
          ok: false,
          message: `${cPath}.valueSource is required for operator "${operator}"`,
        };
      }
      conditions.push({ field, operator });
      continue;
    }

    if (!isPlainObject(condRaw.valueSource)) {
      return { ok: false, message: `${cPath}.valueSource must be an object` };
    }
    const vs = condRaw.valueSource;
    if (vs.kind === 'user_attribute') {
      if (
        typeof vs.attribute !== 'string' ||
        !VALID_USER_ATTRIBUTE_KEYS.has(vs.attribute as DataSourceUserAttributeKey)
      ) {
        return { ok: false, message: `${cPath}.valueSource.attribute is invalid` };
      }
      conditions.push({
        field,
        operator,
        valueSource: {
          kind: 'user_attribute',
          attribute: vs.attribute as DataSourceUserAttributeKey,
        },
      });
    } else if (vs.kind === 'literal') {
      const valsRes = normalizeStringArrayField(vs.values, `${cPath}.valueSource.values`);
      if (!valsRes.ok) return valsRes;
      const typedRes = validateTypedLiteralValues(valsRes.value, operator, field, fieldMeta, cPath);
      if (!typedRes.ok) return typedRes;
      conditions.push({
        field,
        operator,
        valueSource: { kind: 'literal', values: typedRes.value },
      });
    } else {
      return {
        ok: false,
        message: `${cPath}.valueSource.kind must be "user_attribute" or "literal"`,
      };
    }
  }

  return {
    ok: true,
    value: {
      combinator: raw.combinator,
      conditions,
    },
  };
}

function validateDataSourceConditionGroupV3Input(
  raw: unknown,
  path: string,
  depth: number,
  dsMeta?: DomainPermissionDataSourceMeta,
): ValidationResult<DataSourceConditionGroupV3> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  if (raw.combinator !== 'and' && raw.combinator !== 'or') {
    return { ok: false, message: `${path}.combinator must be "and" or "or"` };
  }
  const combinator = raw.combinator;

  if (!Array.isArray(raw.conditions)) {
    return { ok: false, message: `${path}.conditions must be an array` };
  }

  const fieldMap = buildDataSourceFieldMap(dsMeta);
  const conditions: DataSourceConditionV3[] = [];

  for (let i = 0; i < raw.conditions.length; i += 1) {
    const condRaw = raw.conditions[i];
    const cPath = `${path}.conditions[${i}]`;
    if (!isPlainObject(condRaw)) {
      return { ok: false, message: `${cPath} must be an object` };
    }
    if (typeof condRaw.field !== 'string' || condRaw.field.trim().length === 0) {
      return { ok: false, message: `${cPath}.field must be a non-empty string` };
    }
    const field = condRaw.field.trim();
    const fieldMeta = fieldMap.get(field);
    if (fieldMap.size > 0 && !fieldMeta) {
      return { ok: false, message: `${cPath}.field "${field}" is not declared in catalog` };
    }

    if (
      typeof condRaw.operator !== 'string' ||
      !VALID_V3_CONDITION_OPERATORS.has(condRaw.operator as DataSourceConditionOperatorV3)
    ) {
      return { ok: false, message: `${cPath}.operator is invalid` };
    }
    const operator = condRaw.operator as DataSourceConditionOperatorV3;
    if (fieldMeta) {
      const allowedByType = DEFAULT_V3_OPERATORS_BY_FIELD_TYPE[fieldMeta.type];
      if (allowedByType && !allowedByType.has(operator)) {
        return {
          ok: false,
          message: `${cPath}.operator "${operator}" is not supported for field type "${fieldMeta.type}"`,
        };
      }
      if (fieldMeta.operators && fieldMeta.operators.length > 0 && !fieldMeta.operators.includes(operator)) {
        return {
          ok: false,
          message: `${cPath}.operator "${operator}" is not supported for field "${field}"`,
        };
      }
    }

    if (UNARY_EMPTY_OPERATORS.has(operator)) {
      if (condRaw.valueSource !== undefined) {
        if (
          !isPlainObject(condRaw.valueSource) ||
          condRaw.valueSource.kind !== 'literal' ||
          !Array.isArray(condRaw.valueSource.values) ||
          condRaw.valueSource.values.some((v) => typeof v !== 'string' || v.trim().length > 0)
        ) {
          return {
            ok: false,
            message: `${cPath}.valueSource must be omitted for operator "${operator}"`,
          };
        }
      }
      conditions.push({
        field,
        operator,
      });
      continue;
    }

    let condOrgTreeMode: OrgTreeMatchMode | undefined;
    if (condRaw.orgTreeMode !== undefined) {
      if (
        typeof condRaw.orgTreeMode !== 'string' ||
        !VALID_ORG_TREE_MATCH_MODES.has(condRaw.orgTreeMode as OrgTreeMatchMode)
      ) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode must be one of ${ORG_TREE_MATCH_MODES.join(', ')}`,
        };
      }
      condOrgTreeMode = condRaw.orgTreeMode as OrgTreeMatchMode;
      if (
        fieldMeta?.supportedOrgTreeModes &&
        fieldMeta.supportedOrgTreeModes.length > 0 &&
        !fieldMeta.supportedOrgTreeModes.includes(condOrgTreeMode)
      ) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode "${condOrgTreeMode}" is not supported for field "${field}"`,
        };
      }
    }

    const opImpliedOrgMode: OrgTreeMatchMode | undefined =
      operator === 'org_exact'
        ? 'exact'
        : operator === 'org_self_and_descendants'
          ? 'self_and_descendants'
          : operator === 'org_self_and_ancestors'
            ? 'self_and_ancestors'
            : operator === 'org_ancestors_self_and_descendants'
              ? 'ancestors_self_and_descendants'
              : undefined;

    if (opImpliedOrgMode !== undefined) {
      if (condOrgTreeMode !== undefined && condOrgTreeMode !== opImpliedOrgMode) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode "${condOrgTreeMode}" conflicts with operator "${operator}"`,
        };
      }
      condOrgTreeMode = opImpliedOrgMode;
      if (
        fieldMeta?.supportedOrgTreeModes &&
        fieldMeta.supportedOrgTreeModes.length > 0 &&
        !fieldMeta.supportedOrgTreeModes.includes(condOrgTreeMode)
      ) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode "${condOrgTreeMode}" is not supported for field "${field}"`,
        };
      }
    }

    if (operator === 'is_current_user') {
      if (
        fieldMeta &&
        fieldMeta.type !== 'user_id' &&
        fieldMeta.type !== 'string'
      ) {
        return {
          ok: false,
          message: `${cPath}.operator "is_current_user" requires a user_id or string field`,
        };
      }
      if (condRaw.valueSource !== undefined) {
        if (!isPlainObject(condRaw.valueSource) || condRaw.valueSource.kind !== 'current_user') {
          return {
            ok: false,
            message: `${cPath}.valueSource must be { kind: "current_user" } for operator "is_current_user"`,
          };
        }
      }
      conditions.push({
        field,
        operator,
        valueSource: { kind: 'current_user' },
      });
      continue;
    }

    if (operator === 'org_matches_user') {
      if (
        fieldMeta &&
        fieldMeta.type !== 'org_hierarchy' &&
        fieldMeta.type !== 'string'
      ) {
        return {
          ok: false,
          message: `${cPath}.operator "org_matches_user" requires an org_hierarchy or string field`,
        };
      }
      let vsMode: OrgTreeMatchMode | undefined;
      if (condRaw.valueSource !== undefined) {
        if (!isPlainObject(condRaw.valueSource) || condRaw.valueSource.kind !== 'current_user_org') {
          return {
            ok: false,
            message: `${cPath}.valueSource must be { kind: "current_user_org", orgTreeMode } for operator "org_matches_user"`,
          };
        }
        if (
          typeof condRaw.valueSource.orgTreeMode !== 'string' ||
          !VALID_ORG_TREE_MATCH_MODES.has(condRaw.valueSource.orgTreeMode as OrgTreeMatchMode)
        ) {
          return {
            ok: false,
            message: `${cPath}.valueSource.orgTreeMode must be one of ${ORG_TREE_MATCH_MODES.join(', ')}`,
          };
        }
        vsMode = condRaw.valueSource.orgTreeMode as OrgTreeMatchMode;
      }
      const effectiveMode = vsMode ?? condOrgTreeMode;
      if (!effectiveMode) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode is required for operator "org_matches_user"`,
        };
      }
      if (condOrgTreeMode !== undefined && vsMode !== undefined && condOrgTreeMode !== vsMode) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode conflicts with valueSource.orgTreeMode`,
        };
      }
      if (
        fieldMeta?.supportedOrgTreeModes &&
        fieldMeta.supportedOrgTreeModes.length > 0 &&
        !fieldMeta.supportedOrgTreeModes.includes(effectiveMode)
      ) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode "${effectiveMode}" is not supported for field "${field}"`,
        };
      }
      conditions.push({
        field,
        operator,
        orgTreeMode: effectiveMode,
        valueSource: { kind: 'current_user_org', orgTreeMode: effectiveMode },
      });
      continue;
    }

    if (!isPlainObject(condRaw.valueSource)) {
      return {
        ok: false,
        message: `${cPath}.valueSource is required and must be an object for operator "${operator}"`,
      };
    }

    const vs = condRaw.valueSource;
    let validatedVs: DataSourceConditionValueSourceV3;
    if (vs.kind === 'current_user') {
      if (opImpliedOrgMode !== undefined) {
        return {
          ok: false,
          message: `${cPath}.valueSource.kind "current_user" is incompatible with org operator "${operator}"`,
        };
      }
      validatedVs = { kind: 'current_user' };
    } else if (vs.kind === 'current_user_org') {
      if (
        typeof vs.orgTreeMode !== 'string' ||
        !VALID_ORG_TREE_MATCH_MODES.has(vs.orgTreeMode as OrgTreeMatchMode)
      ) {
        return {
          ok: false,
          message: `${cPath}.valueSource.orgTreeMode must be one of ${ORG_TREE_MATCH_MODES.join(', ')}`,
        };
      }
      const vsMode = vs.orgTreeMode as OrgTreeMatchMode;
      if (condOrgTreeMode !== undefined && condOrgTreeMode !== vsMode) {
        return {
          ok: false,
          message: `${cPath}.orgTreeMode conflicts with valueSource.orgTreeMode`,
        };
      }
      if (
        fieldMeta?.supportedOrgTreeModes &&
        fieldMeta.supportedOrgTreeModes.length > 0 &&
        !fieldMeta.supportedOrgTreeModes.includes(vsMode)
      ) {
        return {
          ok: false,
          message: `${cPath}.valueSource.orgTreeMode "${vsMode}" is not supported for field "${field}"`,
        };
      }
      condOrgTreeMode = vsMode;
      validatedVs = { kind: 'current_user_org', orgTreeMode: vsMode };
    } else if (vs.kind === 'literal') {
      const valsRes = normalizeStringArrayField(vs.values, `${cPath}.valueSource.values`);
      if (!valsRes.ok) return valsRes;
      const typedRes = validateTypedLiteralValues(valsRes.value, operator, field, fieldMeta, cPath);
      if (!typedRes.ok) return typedRes;
      const normalizedLiteralValues = typedRes.value;
      let vsMode: OrgTreeMatchMode | undefined;
      if (vs.orgTreeMode !== undefined) {
        if (
          typeof vs.orgTreeMode !== 'string' ||
          !VALID_ORG_TREE_MATCH_MODES.has(vs.orgTreeMode as OrgTreeMatchMode)
        ) {
          return {
            ok: false,
            message: `${cPath}.valueSource.orgTreeMode must be one of ${ORG_TREE_MATCH_MODES.join(', ')}`,
          };
        }
        vsMode = vs.orgTreeMode as OrgTreeMatchMode;
        if (condOrgTreeMode !== undefined && condOrgTreeMode !== vsMode) {
          return {
            ok: false,
            message: `${cPath}.orgTreeMode conflicts with valueSource.orgTreeMode`,
          };
        }
        condOrgTreeMode = vsMode;
      }
      validatedVs = {
        kind: 'literal',
        values: normalizedLiteralValues,
        ...(condOrgTreeMode !== undefined ? { orgTreeMode: condOrgTreeMode } : {}),
      };
    } else if (vs.kind === 'user_attribute') {
      if (
        typeof vs.attribute !== 'string' ||
        !VALID_V3_USER_ATTRIBUTE_KEYS.has(vs.attribute as DataSourceUserAttributeKey)
      ) {
        return {
          ok: false,
          message: `${cPath}.valueSource.attribute is invalid or uses legacy L1/L2 attribute`,
        };
      }
      let vsMode: OrgTreeMatchMode | undefined;
      if (vs.orgTreeMode !== undefined) {
        if (
          typeof vs.orgTreeMode !== 'string' ||
          !VALID_ORG_TREE_MATCH_MODES.has(vs.orgTreeMode as OrgTreeMatchMode)
        ) {
          return {
            ok: false,
            message: `${cPath}.valueSource.orgTreeMode must be one of ${ORG_TREE_MATCH_MODES.join(', ')}`,
          };
        }
        vsMode = vs.orgTreeMode as OrgTreeMatchMode;
        if (condOrgTreeMode !== undefined && condOrgTreeMode !== vsMode) {
          return {
            ok: false,
            message: `${cPath}.orgTreeMode conflicts with valueSource.orgTreeMode`,
          };
        }
        condOrgTreeMode = vsMode;
      }
      validatedVs = {
        kind: 'user_attribute',
        attribute: vs.attribute as DataSourceUserAttributeKey,
        ...(condOrgTreeMode !== undefined ? { orgTreeMode: condOrgTreeMode } : {}),
      };
    } else {
      return {
        ok: false,
        message: `${cPath}.valueSource.kind must be "current_user", "current_user_org", "literal", or "user_attribute"`,
      };
    }

    conditions.push({
      field,
      operator,
      ...(condOrgTreeMode !== undefined ? { orgTreeMode: condOrgTreeMode } : {}),
      valueSource: validatedVs,
    });
  }

  const groups: DataSourceConditionGroupV3[] = [];
  if (raw.groups !== undefined) {
    if (!Array.isArray(raw.groups)) {
      return { ok: false, message: `${path}.groups must be an array` };
    }
    if (raw.groups.length > 0 && depth >= MAX_DATA_SOURCE_CONDITION_DEPTH) {
      return {
        ok: false,
        message: `${path}.groups exceeds maximum nesting depth of ${MAX_DATA_SOURCE_CONDITION_DEPTH}`,
      };
    }
    for (let i = 0; i < raw.groups.length; i += 1) {
      const subRes = validateDataSourceConditionGroupV3Input(
        raw.groups[i],
        `${path}.groups[${i}]`,
        depth + 1,
        dsMeta,
      );
      if (!subRes.ok) {
        return subRes;
      }
      groups.push(subRes.value);
    }
  }

  if (conditions.length === 0 && groups.length === 0) {
    return {
      ok: false,
      message: `${path} must contain at least one condition or nested group`,
    };
  }

  const normalizedGroup: DataSourceConditionGroupV3 = {
    combinator,
    conditions,
    ...(groups.length > 0 ? { groups } : {}),
  };

  if (depth === 1) {
    const projectedClauses = estimateDataSourceConditionGroupDnfClauses(
      normalizedGroup,
      dsMeta,
      MAX_DATA_SOURCE_DNF_CLAUSES,
    );
    if (projectedClauses > MAX_DATA_SOURCE_DNF_CLAUSES) {
      return {
        ok: false,
        message: `${path} exceeds maximum flattened DNF clause limit (${MAX_DATA_SOURCE_DNF_CLAUSES})`,
      };
    }
  }

  return {
    ok: true,
    value: normalizedGroup,
  };
}

function validateRelatedToMeTargetV3(
  raw: unknown,
  path: string,
  fieldMap: ReadonlyMap<string, NonNullable<DomainPermissionDataSourceMeta['fields']>[number]>,
): ValidationResult<DataSourceRelatedToMeTargetV3> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  const kind = raw.kind;
  if (kind !== 'user_field' && kind !== 'org_field') {
    return { ok: false, message: `${path}.kind must be "user_field" or "org_field"` };
  }
  if (typeof raw.field !== 'string' || raw.field.trim().length === 0) {
    return { ok: false, message: `${path}.field must be a non-empty string` };
  }
  const field = raw.field.trim();
  const fieldMeta = fieldMap.get(field);
  if (fieldMap.size > 0 && !fieldMeta) {
    return { ok: false, message: `${path}.field "${field}" is not declared in catalog` };
  }
  if (kind === 'user_field') {
    if (fieldMeta && fieldMeta.type !== 'user_id' && fieldMeta.type !== 'string') {
      return {
        ok: false,
        message: `${path}.field "${field}" must be a user_id or string field for user_field target`,
      };
    }
    return { ok: true, value: { kind: 'user_field', field } };
  }
  if (fieldMeta && fieldMeta.type !== 'org_hierarchy' && fieldMeta.type !== 'string') {
    return {
      ok: false,
      message: `${path}.field "${field}" must be an org_hierarchy or string field for org_field target`,
    };
  }
  if (
    typeof raw.orgTreeMode !== 'string' ||
    !VALID_ORG_TREE_MATCH_MODES.has(raw.orgTreeMode as OrgTreeMatchMode)
  ) {
    return {
      ok: false,
      message: `${path}.orgTreeMode must be one of ${ORG_TREE_MATCH_MODES.join(', ')}`,
    };
  }
  const orgTreeMode = raw.orgTreeMode as OrgTreeMatchMode;
  if (
    fieldMeta?.supportedOrgTreeModes &&
    fieldMeta.supportedOrgTreeModes.length > 0 &&
    !fieldMeta.supportedOrgTreeModes.includes(orgTreeMode)
  ) {
    return {
      ok: false,
      message: `${path}.orgTreeMode "${orgTreeMode}" is not supported for field "${field}"`,
    };
  }
  return { ok: true, value: { kind: 'org_field', field, orgTreeMode } };
}

function validateDataSourceRecordScopeV3Input(
  raw: unknown,
  path: string,
  dsMeta?: DomainPermissionDataSourceMeta,
): ValidationResult<DataSourceRecordScopeV3> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  if (raw.kind === 'all') {
    return { ok: true, value: { kind: 'all' } };
  }
  if (raw.kind === 'related_to_me') {
    const fieldMap = buildDataSourceFieldMap(dsMeta);
    let combinator: DataSourceRelatedToMeCombinatorV3 | undefined;
    if (raw.combinator !== undefined) {
      if (raw.combinator !== 'or' && raw.combinator !== 'and') {
        return { ok: false, message: `${path}.combinator must be "or" or "and"` };
      }
      combinator = raw.combinator;
    }
    if (raw.targets === undefined && typeof raw.matchBy === 'string') {
      const shorthandTarget =
        raw.matchBy === 'org_field'
          ? {
              kind: 'org_field',
              field: raw.field,
              orgTreeMode: raw.orgTreeMode ?? 'self_and_descendants',
            }
          : {
              kind: raw.matchBy,
              field: raw.field,
            };
      const targetRes = validateRelatedToMeTargetV3(shorthandTarget, `${path}.targets[0]`, fieldMap);
      if (!targetRes.ok) return targetRes;
      return {
        ok: true,
        value: {
          kind: 'related_to_me',
          ...(combinator !== undefined ? { combinator } : {}),
          targets: [targetRes.value],
        },
      };
    }
    if (!Array.isArray(raw.targets) || raw.targets.length === 0) {
      return { ok: false, message: `${path}.targets must be a non-empty array` };
    }
    const targets: DataSourceRelatedToMeTargetV3[] = [];
    const effectiveCombinator: DataSourceRelatedToMeCombinatorV3 = combinator ?? 'or';
    let projectedClauses = effectiveCombinator === 'and' ? 1 : 0;
    for (let i = 0; i < raw.targets.length; i += 1) {
      const targetRes = validateRelatedToMeTargetV3(
        raw.targets[i],
        `${path}.targets[${i}]`,
        fieldMap,
      );
      if (!targetRes.ok) return targetRes;
      targets.push(targetRes.value);
      const targetClauses =
        targetRes.value.kind === 'org_field' &&
        targetRes.value.orgTreeMode === 'ancestors_self_and_descendants'
          ? 2
          : 1;
      projectedClauses =
        effectiveCombinator === 'and'
          ? projectedClauses * targetClauses
          : projectedClauses + targetClauses;
      if (projectedClauses > MAX_DATA_SOURCE_DNF_CLAUSES) {
        return {
          ok: false,
          message: `${path}.targets exceeds maximum flattened DNF clause limit (${MAX_DATA_SOURCE_DNF_CLAUSES})`,
        };
      }
    }
    return {
      ok: true,
      value: {
        kind: 'related_to_me',
        ...(combinator !== undefined ? { combinator } : {}),
        targets,
      },
    };
  }
  if (raw.kind === 'conditions') {
    const groupRes = validateDataSourceConditionGroupV3Input(
      raw.conditionGroup,
      `${path}.conditionGroup`,
      1,
      dsMeta,
    );
    if (!groupRes.ok) return groupRes;
    return {
      ok: true,
      value: {
        kind: 'conditions',
        conditionGroup: groupRes.value,
      },
    };
  }
  return {
    ok: false,
    message: `${path}.kind must be "all", "related_to_me", or "conditions"`,
  };
}

function validateDataSourcePolicyV3Input(
  raw: Record<string, unknown>,
  path: string,
  dsMeta?: DomainPermissionDataSourceMeta,
  catalog?: DomainPermissionsCatalog,
): ValidationResult<DataSourcePolicyV3> {
  if (typeof raw.enabled !== 'boolean') {
    return { ok: false, message: `${path}.enabled must be a boolean` };
  }
  const enabled = raw.enabled;
  const supportedActions = resolveSupportedDataSourceActions(dsMeta, catalog);
  const supportedActionSet = supportedActions ? new Set<string>(supportedActions) : null;
  const defaultActions = resolveDefaultDataSourceActions(dsMeta, catalog);

  let actions: DataSourceAction[];
  if (!enabled) {
    if (raw.actions !== undefined) {
      const actionsRes = normalizeStringArrayField(raw.actions, `${path}.actions`);
      if (!actionsRes.ok) return actionsRes;
    }
    actions = [];
  } else if (raw.actions === undefined) {
    actions = [...defaultActions];
  } else {
    const actionsRes = normalizeStringArrayField(raw.actions, `${path}.actions`);
    if (!actionsRes.ok) return actionsRes;
    if (actionsRes.value.length === 0) {
      return {
        ok: false,
        message: `${path}.actions must contain at least one action when enabled is true`,
      };
    }
    for (const action of actionsRes.value) {
      if (!ACTION_IDENT_RE.test(action)) {
        return { ok: false, message: `${path}.actions contains invalid action "${action}"` };
      }
      if (supportedActionSet && !supportedActionSet.has(action)) {
        return {
          ok: false,
          message: `${path}.actions contains unsupported action "${action}"`,
        };
      }
    }
    actions = actionsRes.value;
  }

  let recordScope: DataSourceRecordScopeV3;
  if (raw.recordScope === undefined) {
    if (!enabled) {
      recordScope = { kind: 'all' };
    } else {
      return { ok: false, message: `${path}.recordScope is required when enabled is true` };
    }
  } else {
    const scopeRes = validateDataSourceRecordScopeV3Input(
      raw.recordScope,
      `${path}.recordScope`,
      dsMeta,
    );
    if (!scopeRes.ok) return scopeRes;
    recordScope = scopeRes.value;
  }

  let actionRecordScopes: Record<string, DataSourceRecordScopeV3> | undefined;
  if (raw.actionRecordScopes !== undefined) {
    if (!isPlainObject(raw.actionRecordScopes)) {
      return { ok: false, message: `${path}.actionRecordScopes must be an object` };
    }
    const scopesMap: Record<string, DataSourceRecordScopeV3> = {};
    for (const [actionKey, scopeRaw] of Object.entries(raw.actionRecordScopes)) {
      const trimmedAction = actionKey.trim();
      if (
        FORBIDDEN_KEYS.has(actionKey) ||
        FORBIDDEN_KEYS.has(trimmedAction) ||
        !ACTION_IDENT_RE.test(trimmedAction)
      ) {
        return {
          ok: false,
          message: `${path}.actionRecordScopes contains invalid action key "${actionKey}"`,
        };
      }
      if (supportedActionSet && !supportedActionSet.has(trimmedAction)) {
        return {
          ok: false,
          message: `${path}.actionRecordScopes contains unsupported action "${trimmedAction}"`,
        };
      }
      if (scopeRaw === undefined) {
        continue;
      }
      const scopeRes = validateDataSourceRecordScopeV3Input(
        scopeRaw,
        `${path}.actionRecordScopes.${trimmedAction}`,
        dsMeta,
      );
      if (!scopeRes.ok) return scopeRes;
      scopesMap[trimmedAction] = scopeRes.value;
    }
    if (Object.keys(scopesMap).length > 0) {
      actionRecordScopes = scopesMap;
    }
  }

  let fieldPermissions: DataSourceFieldPermissionV3 | undefined;
  if (raw.fieldPermissions !== undefined) {
    if (!isPlainObject(raw.fieldPermissions)) {
      return { ok: false, message: `${path}.fieldPermissions must be an object` };
    }
    if (raw.fieldPermissions.mode !== 'all' && raw.fieldPermissions.mode !== 'custom') {
      return { ok: false, message: `${path}.fieldPermissions.mode must be "all" or "custom"` };
    }
    let readableFields: string[] | undefined;
    if (raw.fieldPermissions.readableFields !== undefined) {
      const res = normalizeStringArrayField(
        raw.fieldPermissions.readableFields,
        `${path}.fieldPermissions.readableFields`,
      );
      if (!res.ok) return res;
      readableFields = res.value;
    }
    let editableFields: string[] | undefined;
    if (raw.fieldPermissions.editableFields !== undefined) {
      const res = normalizeStringArrayField(
        raw.fieldPermissions.editableFields,
        `${path}.fieldPermissions.editableFields`,
      );
      if (!res.ok) return res;
      editableFields = res.value;
    }
    fieldPermissions = {
      mode: raw.fieldPermissions.mode,
      ...(readableFields !== undefined ? { readableFields } : {}),
      ...(editableFields !== undefined ? { editableFields } : {}),
    };
  }

  let viewPermissions: DataSourceViewPermissionV3 | undefined;
  if (raw.viewPermissions !== undefined) {
    if (!isPlainObject(raw.viewPermissions)) {
      return { ok: false, message: `${path}.viewPermissions must be an object` };
    }
    if (raw.viewPermissions.mode !== 'all' && raw.viewPermissions.mode !== 'custom') {
      return { ok: false, message: `${path}.viewPermissions.mode must be "all" or "custom"` };
    }
    let allowedViewIds: string[] | undefined;
    if (raw.viewPermissions.allowedViewIds !== undefined) {
      const res = normalizeStringArrayField(
        raw.viewPermissions.allowedViewIds,
        `${path}.viewPermissions.allowedViewIds`,
      );
      if (!res.ok) return res;
      allowedViewIds = res.value;
    }
    if (
      raw.viewPermissions.canManageViews !== undefined &&
      typeof raw.viewPermissions.canManageViews !== 'boolean'
    ) {
      return {
        ok: false,
        message: `${path}.viewPermissions.canManageViews must be a boolean`,
      };
    }
    viewPermissions = {
      mode: raw.viewPermissions.mode,
      ...(allowedViewIds !== undefined ? { allowedViewIds } : {}),
      ...(raw.viewPermissions.canManageViews !== undefined
        ? { canManageViews: raw.viewPermissions.canManageViews }
        : {}),
    };
  }

  return {
    ok: true,
    value: {
      enabled,
      actions,
      recordScope,
      ...(actionRecordScopes !== undefined ? { actionRecordScopes } : {}),
      ...(fieldPermissions !== undefined ? { fieldPermissions } : {}),
      ...(viewPermissions !== undefined ? { viewPermissions } : {}),
    },
  };
}

function validateDataSourceRuleInput(
  raw: unknown,
  path: string,
  dsMeta?: DomainPermissionDataSourceMeta,
  catalog?: DomainPermissionsCatalog,
  options?: { readonly strictV3?: boolean },
): ValidationResult<DataSourceRule> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }

  if (typeof raw.enabled === 'boolean') {
    return validateDataSourcePolicyV3Input(raw, path, dsMeta, catalog);
  }

  if (typeof raw.mode !== 'string' || !VALID_DS_MODES.has(raw.mode as DataSourceRuleMode)) {
    return {
      ok: false,
      message: options?.strictV3
        ? `${path} must be a valid DataSourcePolicyV3 with boolean enabled and recordScope`
        : `${path}.mode must be "all", "org_bound", "manual", "expression", or "denied"`,
    };
  }
  const mode = raw.mode as DataSourceRuleMode;
  if (raw.orgBindingMode !== undefined) {
    if (options?.strictV3) {
      if (
        typeof raw.orgBindingMode !== 'string' ||
        !VALID_PAGE_ORG_DYNAMIC_MODES.has(raw.orgBindingMode as PageOrgDynamicMode)
      ) {
        return {
          ok: false,
          message: `${path}.orgBindingMode "${String(raw.orgBindingMode)}" is not allowed in V3; use orgTreeMode ("self_and_descendants" | "ancestors_self_and_descendants")`,
        };
      }
    } else if (
      typeof raw.orgBindingMode !== 'string' ||
      !VALID_ORG_BINDING_MODES.has(raw.orgBindingMode as OrgHierarchyBindingMode)
    ) {
      return {
        ok: false,
        message: `${path}.orgBindingMode must be "l1", "l2", "self_and_descendants", or "ancestors_self_and_descendants"`,
      };
    }
  }

  let manualValues: string[] | undefined;
  if (raw.manualValues !== undefined) {
    const manualRes = normalizeStringArrayField(raw.manualValues, `${path}.manualValues`);
    if (!manualRes.ok) return manualRes;
    manualValues = manualRes.value;
  }

  let expression: DataSourceExpressionGroup | undefined;
  if (mode === 'expression' || raw.expression !== undefined) {
    const exprRes = validateDataSourceExpressionInput(
      raw.expression,
      `${path}.expression`,
      dsMeta,
    );
    if (!exprRes.ok) return exprRes;
    if (options?.strictV3) {
      for (const cond of exprRes.value.conditions) {
        if (cond.operator === 'equals_user_l1' || cond.operator === 'equals_user_l2') {
          return {
            ok: false,
            message: `${path}.expression operator "${cond.operator}" is not allowed in V3`,
          };
        }
        if (
          cond.valueSource?.kind === 'user_attribute' &&
          (cond.valueSource.attribute === 'user.l1Dept' ||
            cond.valueSource.attribute === 'user.l2Dept')
        ) {
          return {
            ok: false,
            message: `${path}.expression user_attribute "${cond.valueSource.attribute}" is not allowed in V3`,
          };
        }
      }
    }
    expression = exprRes.value;
  }

  const legacyRule: DataSourceLegacyRule = {
    mode,
    ...(manualValues !== undefined ? { manualValues } : {}),
    ...(raw.orgBindingMode !== undefined
      ? { orgBindingMode: raw.orgBindingMode as OrgHierarchyBindingMode }
      : {}),
    ...(expression !== undefined ? { expression } : {}),
  };

  if (options?.strictV3) {
    return {
      ok: true,
      value: migrateDataSourceRuleToV3(legacyRule, dsMeta, catalog),
    };
  }
  return {
    ok: true,
    value: legacyRule,
  };
}

function validateDataSourceRuleMap(
  raw: unknown,
  path: string,
  validDataSourceKeys: ReadonlySet<string>,
  dsMetaByKey: ReadonlyMap<string, DomainPermissionDataSourceMeta>,
  catalog?: DomainPermissionsCatalog,
  options?: { readonly strictV3?: boolean },
): ValidationResult<DataSourcePolicySet> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  const out: Record<string, DataSourceRule> = {};
  for (const [dsKey, ruleRaw] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(dsKey) || dsKey.trim().length === 0) {
      return { ok: false, message: `Invalid data source key "${dsKey}" in ${path}` };
    }
    if (validDataSourceKeys.size > 0 && !validDataSourceKeys.has(dsKey)) {
      return {
        ok: false,
        message: `${path} contains unknown data source key "${dsKey}"`,
      };
    }
    if (ruleRaw === undefined) {
      continue;
    }
    const validated = validateDataSourceRuleInput(
      ruleRaw,
      `${path}.${dsKey}`,
      dsMetaByKey.get(dsKey),
      catalog,
      options,
    );
    if (!validated.ok) return validated;
    out[dsKey] = validated.value;
  }
  return { ok: true, value: out };
}

export function validateDataSourcePoliciesUpdate(
  raw: unknown,
  catalog?: DomainPermissionsCatalog,
  validRoleIds?: ReadonlySet<string>,
): ValidationResult<DataSourcePoliciesConfig> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'dataSourcePolicies payload must be a JSON object' };
  }
  const dsMetaByKey = new Map((catalog?.dataSources ?? []).map((ds) => [ds.key, ds]));
  const validDataSourceKeys = new Set(dsMetaByKey.keys());

  const defaultRes = validateDataSourceRuleMap(
    raw.defaultRules,
    'dataSourcePolicies.defaultRules',
    validDataSourceKeys,
    dsMetaByKey,
    catalog,
  );
  if (!defaultRes.ok) return defaultRes;

  const normalizedDefaults: Record<string, DataSourceRule> = { ...defaultRes.value };
  for (const dsKey of validDataSourceKeys) {
    if (!Object.hasOwn(normalizedDefaults, dsKey)) {
      normalizedDefaults[dsKey] = { mode: 'denied' };
    }
  }

  const roleRules: Record<string, Partial<DataSourcePolicySet>> = {};
  if (raw.roleRules !== undefined) {
    if (!isPlainObject(raw.roleRules)) {
      return { ok: false, message: 'dataSourcePolicies.roleRules must be an object' };
    }
    for (const [scopeKey, ruleMap] of Object.entries(raw.roleRules)) {
      const trimmedKey = scopeKey.trim();
      if (FORBIDDEN_KEYS.has(scopeKey) || trimmedKey.length === 0) {
        return {
          ok: false,
          message: `Invalid key "${scopeKey}" in dataSourcePolicies.roleRules`,
        };
      }
      if (trimmedKey === DEFAULT_FALLBACK_ROLE_ID) {
        return {
          ok: false,
          message: `Built-in role "${DEFAULT_FALLBACK_ROLE_ID}" must be configured via defaultRules`,
        };
      }
      if (validRoleIds && !validRoleIds.has(trimmedKey)) {
        return {
          ok: false,
          message: `Unknown roleId "${trimmedKey}" in dataSourcePolicies.roleRules`,
        };
      }
      const mapRes = validateDataSourceRuleMap(
        ruleMap,
        `dataSourcePolicies.roleRules.${trimmedKey}`,
        validDataSourceKeys,
        dsMetaByKey,
        catalog,
      );
      if (!mapRes.ok) return mapRes;
      roleRules[trimmedKey] = mapRes.value;
    }
  }

  const deptRules: Record<string, Partial<DataSourcePolicySet>> = {};
  if (raw.deptRules !== undefined) {
    if (!isPlainObject(raw.deptRules)) {
      return { ok: false, message: 'dataSourcePolicies.deptRules must be an object' };
    }
    for (const [scopeKey, ruleMap] of Object.entries(raw.deptRules)) {
      if (FORBIDDEN_KEYS.has(scopeKey) || scopeKey.trim().length === 0) {
        return { ok: false, message: `Invalid key "${scopeKey}" in dataSourcePolicies.deptRules` };
      }
      const mapRes = validateDataSourceRuleMap(
        ruleMap,
        `dataSourcePolicies.deptRules.${scopeKey}`,
        validDataSourceKeys,
        dsMetaByKey,
        catalog,
      );
      if (!mapRes.ok) return mapRes;
      deptRules[scopeKey.trim()] = mapRes.value;
    }
  }

  const userOverrides: Record<string, Partial<DataSourcePolicySet>> = {};
  if (raw.userOverrides !== undefined) {
    if (!isPlainObject(raw.userOverrides)) {
      return { ok: false, message: 'dataSourcePolicies.userOverrides must be an object' };
    }
    for (const [scopeKey, ruleMap] of Object.entries(raw.userOverrides)) {
      if (FORBIDDEN_KEYS.has(scopeKey) || scopeKey.trim().length === 0) {
        return {
          ok: false,
          message: `Invalid key "${scopeKey}" in dataSourcePolicies.userOverrides`,
        };
      }
      const mapRes = validateDataSourceRuleMap(
        ruleMap,
        `dataSourcePolicies.userOverrides.${scopeKey}`,
        validDataSourceKeys,
        dsMetaByKey,
        catalog,
      );
      if (!mapRes.ok) return mapRes;
      userOverrides[scopeKey.trim()] = mapRes.value;
    }
  }

  return {
    ok: true,
    value: {
      defaultRules: normalizedDefaults,
      roleRules,
      deptRules,
      userOverrides,
    },
  };
}

export function validateRoleCreateInput(
  raw: unknown,
  existingRoles: readonly PermissionRoleDefinition[],
): ValidationResult<{ readonly id: string; readonly name: string; readonly description?: string }> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'Role payload must be a JSON object' };
  }
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    return { ok: false, message: 'role.name must be a non-empty string' };
  }
  const name = raw.name.trim();
  if (name.length > 64) {
    return { ok: false, message: 'role.name must be at most 64 characters' };
  }
  if (RESERVED_BUILTIN_DEFAULT_ROLE_NAMES.has(name.toLowerCase())) {
    return { ok: false, message: `role.name "${name}" is reserved` };
  }
  if (isReservedSuperAdminRoleIdOrName(undefined, name)) {
    return {
      ok: false,
      code: 'SUPER_ADMIN_ROLE_FORBIDDEN',
      message: `Role name "${name}" is reserved for system super administrators`,
    };
  }
  if (existingRoles.some((r) => r.name.trim().toLowerCase() === name.toLowerCase())) {
    return { ok: false, message: `Role name "${name}" already exists` };
  }

  let description: string | undefined;
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string') {
      return { ok: false, message: 'role.description must be a string' };
    }
    const trimmed = raw.description.trim();
    if (trimmed.length > 0) {
      description = trimmed;
    }
  }

  let id: string;
  if (raw.id !== undefined) {
    if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
      return { ok: false, message: 'role.id must be a non-empty string' };
    }
    const candidateId = raw.id.trim();
    if (isReservedSuperAdminRoleIdOrName(candidateId, undefined)) {
      return {
        ok: false,
        code: 'SUPER_ADMIN_ROLE_FORBIDDEN',
        message: `Role id "${candidateId}" is reserved for system super administrators`,
      };
    }
    if (
      FORBIDDEN_KEYS.has(candidateId) ||
      candidateId === DEFAULT_FALLBACK_ROLE_ID ||
      !ROLE_ID_RE.test(candidateId)
    ) {
      return {
        ok: false,
        message: `role.id "${candidateId}" is invalid or reserved`,
      };
    }
    if (existingRoles.some((r) => r.id === candidateId)) {
      return { ok: false, message: `Role id "${candidateId}" already exists` };
    }
    id = candidateId;
  } else {
    do {
      id = `role_${browserRandomUUID().slice(0, 8)}`;
    } while (existingRoles.some((r) => r.id === id));
  }

  return {
    ok: true,
    value: {
      id,
      name,
      ...(description !== undefined ? { description } : {}),
    },
  };
}

export function validateRoleUpdateInput(
  raw: unknown,
  roleId: string,
  existingRoles: readonly PermissionRoleDefinition[],
): ValidationResult<{ readonly name: string; readonly description?: string }> {
  const existing = existingRoles.find((r) => r.id === roleId);
  if (
    roleId === DEFAULT_FALLBACK_ROLE_ID ||
    roleId === PLATFORM_ADMIN_ROLE_ID ||
    existing?.isBuiltin
  ) {
    return {
      ok: false,
      code: 'BUILTIN_ROLE_PROTECTED',
      message:
        roleId === PLATFORM_ADMIN_ROLE_ID
          ? 'Built-in admin role cannot be modified'
          : 'Built-in fallback role cannot be modified',
    };
  }
  if (isReservedSuperAdminRoleIdOrName(roleId, existing?.name)) {
    return {
      ok: false,
      code: 'SUPER_ADMIN_ROLE_FORBIDDEN',
      message: `Role "${roleId}" is reserved for system super administrators`,
    };
  }
  if (!existing) {
    return { ok: false, code: 'ROLE_NOT_FOUND', message: `Role "${roleId}" not found` };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'Role payload must be a JSON object' };
  }
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    return { ok: false, message: 'role.name must be a non-empty string' };
  }
  const name = raw.name.trim();
  if (name.length > 64) {
    return { ok: false, message: 'role.name must be at most 64 characters' };
  }
  if (RESERVED_BUILTIN_DEFAULT_ROLE_NAMES.has(name.toLowerCase())) {
    return { ok: false, message: `role.name "${name}" is reserved` };
  }
  if (isReservedSuperAdminRoleIdOrName(undefined, name)) {
    return {
      ok: false,
      code: 'SUPER_ADMIN_ROLE_FORBIDDEN',
      message: `Role name "${name}" is reserved for system super administrators`,
    };
  }
  if (
    existingRoles.some(
      (r) => r.id !== roleId && r.name.trim().toLowerCase() === name.toLowerCase(),
    )
  ) {
    return { ok: false, message: `Role name "${name}" already exists` };
  }

  let description: string | undefined;
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string') {
      return { ok: false, message: 'role.description must be a string' };
    }
    const trimmed = raw.description.trim();
    if (trimmed.length > 0) {
      description = trimmed;
    }
  } else if (typeof existing.description === 'string' && existing.description.trim().length > 0) {
    description = existing.description.trim();
  }

  return {
    ok: true,
    value: {
      name,
      ...(description !== undefined ? { description } : {}),
    },
  };
}

export interface RoleAssignmentValidationContext {
  readonly roles?: readonly PermissionRoleDefinition[];
  readonly orgStore?: PermissionsOrgLookup;
  readonly catalog?: DomainPermissionsCatalog;
  readonly extraDepartments?: readonly OrgDepartmentNode[];
  readonly isProtectedSuperAdmin?: (userId: string) => boolean;
}

function collectKnownOrgUnitTokens(context: RoleAssignmentValidationContext): Set<string> {
  const tokens = new Set<string>();
  const add = (raw: string | undefined) => {
    const trimmed = raw?.trim().toLowerCase();
    if (trimmed) {
      tokens.add(trimmed);
      if (trimmed.startsWith('feishu:')) {
        tokens.add(trimmed.slice('feishu:'.length));
      }
    }
  };
  for (const dept of context.orgStore?.listDepartments() ?? []) {
    add(dept.deptId);
    add(dept.externalId);
    add(dept.name);
  }
  for (const dept of context.extraDepartments ?? []) {
    add(dept.deptId);
    add(dept.externalId);
    add(dept.name);
  }
  const nodeIndex = buildUnifiedOrgNodeIndex(context.catalog);
  for (const node of nodeIndex.byKey.values()) {
    add(node.key);
    add(node.canonicalId);
    add(node.label.zh);
    add(node.label.en);
    add(node.fullLabel?.zh);
    add(node.fullLabel?.en);
    for (const alias of node.aliases) {
      add(alias);
    }
  }
  return tokens;
}

function checkForbiddenOrgUnitPayloadFields(obj: Record<string, unknown>): string | null {
  for (const field of FORBIDDEN_ORG_PAYLOAD_FIELDS) {
    if (Object.hasOwn(obj, field) && obj[field] !== undefined) {
      return `Role assignments only accept individual users; forbidden department field "${field}"`;
    }
  }
  if (typeof obj.targetKind === 'string' && obj.targetKind.trim().toLowerCase() !== 'user') {
    return `Role assignments only accept targetKind "user", got "${obj.targetKind}"`;
  }
  if (typeof obj.scope === 'string' && obj.scope.trim().toLowerCase() !== 'user') {
    return `Role assignments only accept scope "user", got "${obj.scope}"`;
  }
  return null;
}

function validateUserOnlyToken(
  token: string,
  knownOrgTokens: ReadonlySet<string>,
): ValidationResult<string> {
  const trimmed = token.trim();
  if (!trimmed || FORBIDDEN_KEYS.has(trimmed) || trimmed === '*' || trimmed === DEFAULT_FALLBACK_ROLE_ID) {
    return {
      ok: false,
      code: 'INVALID_PERMISSIONS_CONFIG',
      message: `Invalid userId "${token}"`,
    };
  }
  if (trimmed.includes('::')) {
    return {
      ok: false,
      code: 'ORG_UNIT_ROLE_ASSIGNMENT_FORBIDDEN',
      message: `Role assignments only accept individual users; department hierarchy key "${trimmed}" is forbidden`,
    };
  }
  if (ORG_UNIT_PREFIX_RE.test(trimmed)) {
    return {
      ok: false,
      code: 'ORG_UNIT_ROLE_ASSIGNMENT_FORBIDDEN',
      message: `Role assignments only accept individual users; org-unit token "${trimmed}" is forbidden`,
    };
  }
  const lower = trimmed.toLowerCase();
  const stripped = lower.startsWith('feishu:') ? lower.slice('feishu:'.length) : lower;
  if (knownOrgTokens.has(lower) || knownOrgTokens.has(stripped)) {
    return {
      ok: false,
      code: 'ORG_UNIT_ROLE_ASSIGNMENT_FORBIDDEN',
      message: `Role assignments only accept individual users; "${trimmed}" matches an organization unit/department`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateRoleMembersAssignmentInput(
  raw: unknown,
  context: RoleAssignmentValidationContext,
): ValidationResult<{ readonly userIds: readonly string[] }> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'Role members payload must be a JSON object' };
  }
  const forbiddenFieldMsg = checkForbiddenOrgUnitPayloadFields(raw);
  if (forbiddenFieldMsg) {
    return {
      ok: false,
      code: 'ORG_UNIT_ROLE_ASSIGNMENT_FORBIDDEN',
      message: forbiddenFieldMsg,
    };
  }
  const userIdsRes = normalizeStringArrayField(raw.userIds, 'userIds');
  if (!userIdsRes.ok) {
    return userIdsRes;
  }

  const knownOrgTokens = collectKnownOrgUnitTokens(context);
  const validatedUserIds: string[] = [];
  for (const userId of userIdsRes.value) {
    const targetRes = validateUserOnlyToken(userId, knownOrgTokens);
    if (!targetRes.ok) {
      return targetRes;
    }
    if (context.isProtectedSuperAdmin?.(targetRes.value)) {
      return {
        ok: false,
        code: 'SUPER_ADMIN_ROLE_ASSIGNMENT_FORBIDDEN',
        message: `Super administrator "${targetRes.value}" cannot be assigned RBAC roles`,
      };
    }
    validatedUserIds.push(targetRes.value);
  }

  return { ok: true, value: { userIds: validatedUserIds } };
}

export function validateUserRolesAssignmentInput(
  raw: unknown,
  context: RoleAssignmentValidationContext,
): ValidationResult<Readonly<Record<string, readonly string[]>>> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'User role assignment payload must be a JSON object' };
  }
  const forbiddenFieldMsg = checkForbiddenOrgUnitPayloadFields(raw);
  if (forbiddenFieldMsg) {
    return {
      ok: false,
      code: 'ORG_UNIT_ROLE_ASSIGNMENT_FORBIDDEN',
      message: forbiddenFieldMsg,
    };
  }

  const validAssignableRoleIds = new Set<string>([
    DEFAULT_FALLBACK_ROLE_ID,
    PLATFORM_ADMIN_ROLE_ID,
    ...(context.roles ?? [])
      .filter(
        (r) =>
          (r.id === DEFAULT_FALLBACK_ROLE_ID ||
            r.id === PLATFORM_ADMIN_ROLE_ID ||
            !r.isBuiltin) &&
          (r.id === PLATFORM_ADMIN_ROLE_ID || !isReservedSuperAdminRoleIdOrName(r.id, r.name)),
      )
      .map((r) => r.id),
  ]);
  const knownOrgTokens = collectKnownOrgUnitTokens(context);

  const validateRoleIdsList = (
    rawRoleIds: unknown,
    path: string,
  ): ValidationResult<readonly string[]> => {
    const roleIdsRes = normalizeStringArrayField(rawRoleIds, path);
    if (!roleIdsRes.ok) return roleIdsRes;
    for (const roleId of roleIdsRes.value) {
      if (!validAssignableRoleIds.has(roleId)) {
        return {
          ok: false,
          code: 'INVALID_PERMISSIONS_CONFIG',
          message: `Unknown roleId "${roleId}" in ${path}`,
        };
      }
    }
    return { ok: true, value: roleIdsRes.value };
  };

  if (raw.assignments !== undefined) {
    if (!isPlainObject(raw.assignments)) {
      return { ok: false, message: 'assignments must be an object mapping userId to roleIds' };
    }
    const out: Record<string, readonly string[]> = {};
    for (const [rawUserId, rawRoleIds] of Object.entries(raw.assignments)) {
      const userRes = validateUserOnlyToken(rawUserId, knownOrgTokens);
      if (!userRes.ok) return userRes;
      if (context.isProtectedSuperAdmin?.(userRes.value)) {
        return {
          ok: false,
          code: 'SUPER_ADMIN_ROLE_ASSIGNMENT_FORBIDDEN',
          message: `Super administrator "${userRes.value}" cannot be assigned RBAC roles`,
        };
      }
      const rolesRes = validateRoleIdsList(rawRoleIds, `assignments.${userRes.value}`);
      if (!rolesRes.ok) return rolesRes;
      out[userRes.value] = rolesRes.value;
    }
    return { ok: true, value: out };
  }

  if (typeof raw.userId !== 'string') {
    return { ok: false, message: 'userId or assignments is required' };
  }
  const userRes = validateUserOnlyToken(raw.userId, knownOrgTokens);
  if (!userRes.ok) return userRes;
  if (context.isProtectedSuperAdmin?.(userRes.value)) {
    return {
      ok: false,
      code: 'SUPER_ADMIN_ROLE_ASSIGNMENT_FORBIDDEN',
      message: `Super administrator "${userRes.value}" cannot be assigned RBAC roles`,
    };
  }
  const rolesRes = validateRoleIdsList(raw.roleIds, 'roleIds');
  if (!rolesRes.ok) return rolesRes;
  return { ok: true, value: { [userRes.value]: rolesRes.value } };
}

export interface ValidatePermissionRuleOptions {
  readonly catalog?: DomainPermissionsCatalog;
  readonly validRoleIds?: ReadonlySet<string>;
  readonly existingRuleIds?: ReadonlySet<string>;
  readonly fixedRuleId?: string;
  readonly isCurrentAdminUser?: (userId: string) => boolean;
  readonly existingAllowedScopeUsers?: ReadonlySet<string>;
}

export function collectRuleScopeUserTokens(group: RuleScopeGroup | undefined): string[] {
  if (!group) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (node: RuleScopeGroup) => {
    for (const cond of node.conditions ?? []) {
      if (cond.dimension === 'user') {
        for (const raw of cond.values ?? []) {
          const trimmed = raw.trim();
          if (trimmed && !seen.has(trimmed)) {
            seen.add(trimmed);
            out.push(trimmed);
          }
        }
      }
    }
    for (const sub of node.groups ?? []) {
      visit(sub);
    }
  };
  visit(group);
  return out;
}

export type ValidatedPermissionRuleBody = Omit<PermissionRuleV2, 'createdAt' | 'updatedAt' | 'sourceOrigin'>;

function validateRuleScopeGroupInput(
  raw: unknown,
  path: string,
  depth: number,
  validRoleIds?: ReadonlySet<string>,
  adminUserValidation?: {
    readonly isCurrentAdminUser?: (userId: string) => boolean;
    readonly existingAllowedScopeUsers?: ReadonlySet<string>;
  },
): ValidationResult<RuleScopeGroup> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  if (
    typeof raw.combinator !== 'string' ||
    !VALID_RULE_SCOPE_COMBINATORS.has(raw.combinator as RuleScopeCombinator)
  ) {
    return { ok: false, message: `${path}.combinator must be "and" or "or"` };
  }
  const combinator = raw.combinator as RuleScopeCombinator;

  if (!Array.isArray(raw.conditions)) {
    return { ok: false, message: `${path}.conditions must be an array` };
  }
  const conditions: RuleScopeCondition[] = [];
  for (let i = 0; i < raw.conditions.length; i += 1) {
    const cRaw = raw.conditions[i];
    const cPath = `${path}.conditions[${i}]`;
    if (!isPlainObject(cRaw)) {
      return { ok: false, message: `${cPath} must be an object` };
    }
    if (
      typeof cRaw.dimension !== 'string' ||
      !VALID_RULE_SCOPE_DIMENSIONS.has(cRaw.dimension as RuleScopeDimension)
    ) {
      return { ok: false, message: `${cPath}.dimension must be "role", "user", or "org_unit"` };
    }
    const dimension = cRaw.dimension as RuleScopeDimension;
    if (
      typeof cRaw.operator !== 'string' ||
      !VALID_RULE_SCOPE_OPERATORS.has(cRaw.operator as RuleScopeOperator)
    ) {
      return { ok: false, message: `${cPath}.operator must be "in" or "not_in"` };
    }
    const operator = cRaw.operator as RuleScopeOperator;
    const valsRes = normalizeStringArrayField(cRaw.values, `${cPath}.values`);
    if (!valsRes.ok) {
      return valsRes;
    }
    if (valsRes.value.length === 0) {
      return { ok: false, message: `${cPath}.values must contain at least one non-empty string` };
    }
    if (dimension === 'role') {
      for (const roleVal of valsRes.value) {
        if (isReservedSuperAdminRoleIdOrName(roleVal)) {
          return {
            ok: false,
            code: 'SUPER_ADMIN_ROLE_FORBIDDEN',
            message: `${cPath}.values contains reserved super admin role "${roleVal}"`,
          };
        }
        if (
          validRoleIds &&
          validRoleIds.size > 0 &&
          roleVal !== DEFAULT_FALLBACK_ROLE_ID &&
          !validRoleIds.has(roleVal)
        ) {
          return {
            ok: false,
            message: `${cPath}.values contains unknown roleId "${roleVal}"`,
          };
        }
      }
    }
    if (dimension === 'user' && adminUserValidation?.isCurrentAdminUser) {
      for (const userVal of valsRes.value) {
        const lower = userVal.trim().toLowerCase();
        if (
          adminUserValidation.isCurrentAdminUser(userVal) &&
          !adminUserValidation.existingAllowedScopeUsers?.has(lower)
        ) {
          return {
            ok: false,
            code: 'ADMIN_RULE_SCOPE_FORBIDDEN',
            message: `${cPath}.values cannot add administrator "${userVal}" to permission rule scope`,
          };
        }
      }
    }
    conditions.push({ dimension, operator, values: valsRes.value });
  }

  const groups: RuleScopeGroup[] = [];
  if (raw.groups !== undefined) {
    if (!Array.isArray(raw.groups)) {
      return { ok: false, message: `${path}.groups must be an array` };
    }
    if (raw.groups.length > 0 && depth >= MAX_RULE_SCOPE_DEPTH) {
      return {
        ok: false,
        message: `${path}.groups exceeds maximum nesting depth of ${MAX_RULE_SCOPE_DEPTH}`,
      };
    }
    for (let i = 0; i < raw.groups.length; i += 1) {
      const subRes = validateRuleScopeGroupInput(
        raw.groups[i],
        `${path}.groups[${i}]`,
        depth + 1,
        validRoleIds,
        adminUserValidation,
      );
      if (!subRes.ok) {
        return subRes;
      }
      groups.push(subRes.value);
    }
  }

  if (conditions.length === 0 && groups.length === 0) {
    return {
      ok: false,
      message: `${path} must contain at least one condition or nested group`,
    };
  }

  return {
    ok: true,
    value: {
      combinator,
      conditions,
      ...(groups.length > 0 ? { groups } : {}),
    },
  };
}

function validatePageVariableRuleV2Input(
  raw: unknown,
  path: string,
  varMeta?: DomainPermissionVariableMeta,
): ValidationResult<PageVariableRuleV2> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: `${path} must be an object` };
  }
  if (
    typeof raw.mode !== 'string' ||
    !VALID_PAGE_VARIABLE_MODES_V2.has(raw.mode as PageVariableModeV2)
  ) {
    return { ok: false, message: `${path}.mode must be "all", "dynamic", or "manual"` };
  }
  const mode = raw.mode as PageVariableModeV2;

  const isOrgVar =
    varMeta?.kind === 'org_hierarchy' ||
    (!varMeta &&
      (raw.orgTreeMode !== undefined ||
        raw.dynamicBinding === 'user.orgSubtree' ||
        raw.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
        raw.dynamicBinding === 'user.l1Dept' ||
        raw.dynamicBinding === 'user.l2Dept'));

  if (mode === 'all') {
    if (raw.allowUnfilteredAll !== undefined && typeof raw.allowUnfilteredAll !== 'boolean') {
      return { ok: false, message: `${path}.allowUnfilteredAll must be a boolean` };
    }
    return {
      ok: true,
      value: {
        mode: 'all',
        allowUnfilteredAll: true,
      },
    };
  }

  if (mode === 'dynamic') {
    if (raw.dynamicBinding === 'user.l1Dept' || raw.dynamicBinding === 'user.l2Dept') {
      return {
        ok: false,
        message: `${path}.dynamicBinding "${raw.dynamicBinding}" is deprecated in V3; use orgTreeMode ("self_and_descendants" | "ancestors_self_and_descendants")`,
      };
    }
    if (raw.orgTreeMode === 'l1' || raw.orgTreeMode === 'l2') {
      return {
        ok: false,
        message: `${path}.orgTreeMode "${raw.orgTreeMode}" is deprecated in V3; use "self_and_descendants" or "ancestors_self_and_descendants"`,
      };
    }

    if (isOrgVar) {
      if (raw.allowUnfilteredAll === true) {
        return {
          ok: false,
          message: `${path}.allowUnfilteredAll must be false for dynamic org_hierarchy variables in V3`,
        };
      }
      if (raw.allowUnfilteredAll !== undefined && typeof raw.allowUnfilteredAll !== 'boolean') {
        return { ok: false, message: `${path}.allowUnfilteredAll must be a boolean` };
      }

      let modeFromField: PageOrgDynamicMode | undefined;
      if (raw.orgTreeMode !== undefined) {
        if (
          typeof raw.orgTreeMode !== 'string' ||
          !VALID_PAGE_ORG_DYNAMIC_MODES.has(raw.orgTreeMode as PageOrgDynamicMode)
        ) {
          return {
            ok: false,
            message: `${path}.orgTreeMode must be "self_and_descendants" or "ancestors_self_and_descendants"`,
          };
        }
        modeFromField = raw.orgTreeMode as PageOrgDynamicMode;
      }

      let modeFromBinding: PageOrgDynamicMode | undefined;
      if (raw.dynamicBinding !== undefined) {
        if (raw.dynamicBinding === 'user.orgSubtree') {
          modeFromBinding = 'self_and_descendants';
        } else if (raw.dynamicBinding === 'user.orgAncestorsAndSubtree') {
          modeFromBinding = 'ancestors_self_and_descendants';
        } else {
          return {
            ok: false,
            message: `${path}.dynamicBinding "${String(raw.dynamicBinding)}" is invalid for org_hierarchy variable`,
          };
        }
      }

      if (modeFromField !== undefined && modeFromBinding !== undefined && modeFromField !== modeFromBinding) {
        return {
          ok: false,
          message: `${path}.orgTreeMode "${modeFromField}" conflicts with dynamicBinding "${String(raw.dynamicBinding)}"`,
        };
      }
      const orgTreeMode = modeFromField ?? modeFromBinding;
      if (!orgTreeMode) {
        return {
          ok: false,
          message: `${path}.orgTreeMode (or dynamicBinding) is required for dynamic org_hierarchy variables`,
        };
      }
      if (
        varMeta?.supportedOrgModes &&
        varMeta.supportedOrgModes.length > 0 &&
        !varMeta.supportedOrgModes.includes(orgTreeMode)
      ) {
        return {
          ok: false,
          message: `${path}.orgTreeMode "${orgTreeMode}" is not supported for variable "${varMeta.key}"`,
        };
      }
      const canonicalBinding = pageOrgDynamicModeToDynamicBinding(orgTreeMode);
      if (
        varMeta?.supportedDynamicBindings &&
        varMeta.supportedDynamicBindings.length > 0 &&
        !varMeta.supportedDynamicBindings.includes(canonicalBinding)
      ) {
        return {
          ok: false,
          message: `${path}.dynamicBinding "${canonicalBinding}" is not supported for variable "${varMeta.key}"`,
        };
      }

      return {
        ok: true,
        value: {
          mode: 'dynamic',
          allowUnfilteredAll: false,
          orgTreeMode,
          dynamicBinding: canonicalBinding,
        },
      };
    }

    let allowUnfilteredAll = false;
    if (raw.allowUnfilteredAll !== undefined) {
      if (typeof raw.allowUnfilteredAll !== 'boolean') {
        return { ok: false, message: `${path}.allowUnfilteredAll must be a boolean` };
      }
      allowUnfilteredAll = raw.allowUnfilteredAll;
    }
    if (
      typeof raw.dynamicBinding !== 'string' ||
      !VALID_V3_NON_ORG_DYNAMIC_BINDINGS.has(raw.dynamicBinding as VariableDynamicBinding)
    ) {
      return { ok: false, message: `${path}.dynamicBinding is required and must be valid` };
    }
    const dynamicBinding = raw.dynamicBinding as VariableDynamicBinding;
    if (
      varMeta?.supportedDynamicBindings &&
      varMeta.supportedDynamicBindings.length > 0 &&
      !varMeta.supportedDynamicBindings.includes(dynamicBinding)
    ) {
      return {
        ok: false,
        message: `${path}.dynamicBinding "${dynamicBinding}" is not supported for variable "${varMeta.key}"`,
      };
    }
    return {
      ok: true,
      value: {
        mode: 'dynamic',
        allowUnfilteredAll,
        dynamicBinding,
      },
    };
  }

  let allowUnfilteredAll = false;
  if (raw.allowUnfilteredAll !== undefined) {
    if (typeof raw.allowUnfilteredAll !== 'boolean') {
      return { ok: false, message: `${path}.allowUnfilteredAll must be a boolean` };
    }
    allowUnfilteredAll = raw.allowUnfilteredAll;
  }

  let manualValues: string[];
  if (raw.manualValues !== undefined) {
    const manualRes = normalizeStringArrayField(raw.manualValues, `${path}.manualValues`);
    if (!manualRes.ok) {
      return manualRes;
    }
    manualValues = manualRes.value;
  } else {
    manualValues = [];
  }

  return {
    ok: true,
    value: {
      mode: 'manual',
      allowUnfilteredAll,
      manualValues,
    },
  };
}

export function validatePermissionRuleInput(
  raw: unknown,
  options: ValidatePermissionRuleOptions = {},
): ValidationResult<ValidatedPermissionRuleBody> {
  if (!isPlainObject(raw)) {
    return { ok: false, message: 'Rule payload must be a JSON object' };
  }

  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    return { ok: false, message: 'rule.name must be a non-empty string' };
  }
  const name = raw.name.trim();
  if (name.length > 128) {
    return { ok: false, message: 'rule.name must be at most 128 characters' };
  }

  let description: string | undefined;
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string') {
      return { ok: false, message: 'rule.description must be a string' };
    }
    const trimmed = raw.description.trim();
    if (trimmed.length > 500) {
      return { ok: false, message: 'rule.description must be at most 500 characters' };
    }
    if (trimmed.length > 0) {
      description = trimmed;
    }
  }

  let enabled = true;
  if (raw.enabled !== undefined) {
    if (typeof raw.enabled !== 'boolean') {
      return { ok: false, message: 'rule.enabled must be a boolean' };
    }
    enabled = raw.enabled;
  }

  let id: string;
  if (options.fixedRuleId !== undefined) {
    const fixed = options.fixedRuleId.trim();
    if (!fixed || FORBIDDEN_KEYS.has(fixed) || !RULE_ID_RE.test(fixed)) {
      return { ok: false, message: `rule.id "${options.fixedRuleId}" is invalid` };
    }
    id = fixed;
  } else if (raw.id !== undefined) {
    if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
      return { ok: false, message: 'rule.id must be a non-empty string' };
    }
    const candidateId = raw.id.trim();
    if (FORBIDDEN_KEYS.has(candidateId) || !RULE_ID_RE.test(candidateId)) {
      return { ok: false, message: `rule.id "${candidateId}" is invalid or reserved` };
    }
    if (options.existingRuleIds?.has(candidateId)) {
      return { ok: false, message: `Rule id "${candidateId}" already exists` };
    }
    id = candidateId;
  } else {
    do {
      id = `rule_${browserRandomUUID().slice(0, 8)}`;
    } while (options.existingRuleIds?.has(id));
  }

  const scopeRes = validateRuleScopeGroupInput(
    raw.scope,
    'rule.scope',
    1,
    options.validRoleIds,
    options.isCurrentAdminUser
      ? {
          isCurrentAdminUser: options.isCurrentAdminUser,
          existingAllowedScopeUsers: options.existingAllowedScopeUsers,
        }
      : undefined,
  );
  if (!scopeRes.ok) {
    return scopeRes;
  }

  const pageMetaById = new Map((options.catalog?.pages ?? []).map((p) => [p.id, p]));
  const validPageIds = new Set(pageMetaById.keys());
  const varMetaByKey = new Map((options.catalog?.variables ?? []).map((v) => [v.key, v]));

  let globalVariants: Record<string, PageVariableRuleV2> | undefined;
  if (raw.globalVariants !== undefined) {
    if (!isPlainObject(raw.globalVariants)) {
      return { ok: false, message: 'rule.globalVariants must be an object' };
    }
    const validatedGlobal: Record<string, PageVariableRuleV2> = {};
    for (const [varKey, varRaw] of Object.entries(raw.globalVariants)) {
      const trimmedVarKey = varKey.trim();
      if (
        FORBIDDEN_KEYS.has(varKey) ||
        FORBIDDEN_KEYS.has(trimmedVarKey) ||
        trimmedVarKey.length === 0
      ) {
        return {
          ok: false,
          message: `Invalid variable key "${varKey}" in rule.globalVariants`,
        };
      }
      const varMeta = varMetaByKey.get(trimmedVarKey);
      if (varMetaByKey.size > 0 && !varMeta) {
        return {
          ok: false,
          message: `Unknown variable key "${trimmedVarKey}" in rule.globalVariants`,
        };
      }
      const varRes = validatePageVariableRuleV2Input(
        varRaw,
        `rule.globalVariants.${trimmedVarKey}`,
        varMeta,
      );
      if (!varRes.ok) {
        return varRes;
      }
      validatedGlobal[trimmedVarKey] = varRes.value;
    }
    if (Object.keys(validatedGlobal).length > 0) {
      globalVariants = validatedGlobal;
    }
  }

  const pageConfigs: Record<string, PageAccessConfigV2> = {};

  if (raw.pageConfigs !== undefined) {
    if (!isPlainObject(raw.pageConfigs)) {
      return { ok: false, message: 'rule.pageConfigs must be an object' };
    }
    for (const [pageId, pageCfgRaw] of Object.entries(raw.pageConfigs)) {
      const trimmedPageId = pageId.trim();
      if (FORBIDDEN_KEYS.has(pageId) || FORBIDDEN_KEYS.has(trimmedPageId) || trimmedPageId.length === 0) {
        return { ok: false, message: `Invalid pageId "${pageId}" in rule.pageConfigs` };
      }
      if (validPageIds.size > 0 && trimmedPageId !== '*' && !validPageIds.has(trimmedPageId)) {
        return {
          ok: false,
          message: `rule.pageConfigs contains unknown page id "${trimmedPageId}"`,
        };
      }
      if (!isPlainObject(pageCfgRaw)) {
        return { ok: false, message: `rule.pageConfigs.${trimmedPageId} must be an object` };
      }
      const pageMeta = pageMetaById.get(trimmedPageId);
      let variantMode: PageVariantMode | undefined;
      if (pageCfgRaw.variantMode !== undefined) {
        if (pageCfgRaw.variantMode !== 'inherit' && pageCfgRaw.variantMode !== 'override') {
          return {
            ok: false,
            message: `rule.pageConfigs.${trimmedPageId}.variantMode must be "inherit" or "override"`,
          };
        }
        if (isZeroVariablePage(pageMeta) && pageCfgRaw.variantMode === 'override') {
          return {
            ok: false,
            message: `Page "${trimmedPageId}" does not support page variables`,
          };
        }
        variantMode = pageCfgRaw.variantMode;
      }

      if (pageCfgRaw.variables !== undefined) {
        if (!isPlainObject(pageCfgRaw.variables)) {
          return {
            ok: false,
            message: `rule.pageConfigs.${trimmedPageId}.variables must be an object`,
          };
        }
        const varEntries = Object.entries(pageCfgRaw.variables);
        if (isZeroVariablePage(pageMeta) && varEntries.length > 0) {
          return {
            ok: false,
            message: `Page "${trimmedPageId}" does not support page variables`,
          };
        }
        const allowedPageVars =
          pageMeta?.variableKeys && pageMeta.variableKeys.length > 0
            ? new Set<string>([
                ...pageMeta.variableKeys,
                ...(pageMeta.headerBindings ?? []).map((b) => b.variableKey),
              ])
            : null;
        const validatedVars: Record<string, PageVariableRuleV2> = {};
        for (const [varKey, varRaw] of varEntries) {
          const trimmedVarKey = varKey.trim();
          if (
            FORBIDDEN_KEYS.has(varKey) ||
            FORBIDDEN_KEYS.has(trimmedVarKey) ||
            trimmedVarKey.length === 0
          ) {
            return {
              ok: false,
              message: `Invalid variable key "${varKey}" in rule.pageConfigs.${trimmedPageId}.variables`,
            };
          }
          const varMeta = varMetaByKey.get(trimmedVarKey);
          if (varMetaByKey.size > 0 && !varMeta) {
            return {
              ok: false,
              message: `Unknown variable key "${trimmedVarKey}" in rule.pageConfigs.${trimmedPageId}.variables`,
            };
          }
          if (allowedPageVars !== null && !allowedPageVars.has(trimmedVarKey)) {
            return {
              ok: false,
              message: `Variable key "${trimmedVarKey}" is not bound to page "${trimmedPageId}"`,
            };
          }
          const varRes = validatePageVariableRuleV2Input(
            varRaw,
            `rule.pageConfigs.${trimmedPageId}.variables.${trimmedVarKey}`,
            varMeta,
          );
          if (!varRes.ok) {
            return varRes;
          }
          validatedVars[trimmedVarKey] = varRes.value;
        }
        if (variantMode === 'inherit') {
          pageConfigs[trimmedPageId] = { variantMode: 'inherit' };
        } else {
          pageConfigs[trimmedPageId] = {
            ...(variantMode !== undefined ? { variantMode } : {}),
            ...(Object.keys(validatedVars).length > 0 ? { variables: validatedVars } : {}),
          };
        }
      } else {
        pageConfigs[trimmedPageId] =
          variantMode !== undefined && !isZeroVariablePage(pageMeta)
            ? { variantMode }
            : {};
      }
    }
  }

  const dsMetaByKey = new Map((options.catalog?.dataSources ?? []).map((ds) => [ds.key, ds]));
  const validDataSourceKeys = new Set(dsMetaByKey.keys());
  let dataSourcePolicies: Partial<DataSourcePolicySet> = {};
  if (raw.dataSourcePolicies !== undefined) {
    const dsRes = validateDataSourceRuleMap(
      raw.dataSourcePolicies,
      'rule.dataSourcePolicies',
      validDataSourceKeys,
      dsMetaByKey,
      options.catalog,
      { strictV3: true },
    );
    if (!dsRes.ok) {
      return dsRes;
    }
    dataSourcePolicies = dsRes.value;
  }

  return {
    ok: true,
    value: {
      id,
      name,
      ...(description !== undefined ? { description } : {}),
      enabled,
      scope: scopeRes.value,
      ...(globalVariants !== undefined ? { globalVariants } : {}),
      pageConfigs,
      dataSourcePolicies,
    },
  };
}

export function validatePermissionRulesBulkInput(
  raw: unknown,
  options: Omit<
    ValidatePermissionRuleOptions,
    'existingRuleIds' | 'fixedRuleId' | 'existingAllowedScopeUsers'
  > & {
    readonly resolveExistingAllowedScopeUsers?: (
      ruleId: string | undefined,
    ) => ReadonlySet<string> | undefined;
  } = {},
): ValidationResult<readonly ValidatedPermissionRuleBody[]> {
  let rawRules: unknown;
  if (Array.isArray(raw)) {
    rawRules = raw;
  } else if (isPlainObject(raw) && Array.isArray(raw.rules)) {
    rawRules = raw.rules;
  } else {
    return { ok: false, message: 'rules payload must be an array or an object with a rules array' };
  }

  const rulesArr = rawRules as unknown[];
  const out: ValidatedPermissionRuleBody[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < rulesArr.length; i += 1) {
    const rawItem = rulesArr[i];
    const itemId =
      isPlainObject(rawItem) && typeof rawItem.id === 'string' ? rawItem.id.trim() : undefined;
    const itemRes = validatePermissionRuleInput(rawItem, {
      ...options,
      existingRuleIds: seenIds,
      existingAllowedScopeUsers: options.resolveExistingAllowedScopeUsers?.(itemId),
    });
    if (!itemRes.ok) {
      return {
        ok: false,
        ...(itemRes.code !== undefined ? { code: itemRes.code } : {}),
        message: `rules[${i}]: ${itemRes.message}`,
      };
    }
    seenIds.add(itemRes.value.id);
    out.push(itemRes.value);
  }
  return { ok: true, value: out };
}
