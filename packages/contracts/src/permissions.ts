export type LoginAllowlistMode = 'allowlist';

export interface LoginAllowlistConfig {
  readonly mode: LoginAllowlistMode;
  readonly allowedUserIds: readonly string[];
  readonly allowedEmails: readonly string[];
  readonly allowedDeptIds: readonly string[];
}

export const DEFAULT_FALLBACK_ROLE_ID = '__default__' as const;
export const PLATFORM_ADMIN_ROLE_ID = 'platform_admin' as const;

export type DataSourceAction = 'read' | 'create' | 'update' | 'delete' | (string & {});

export const DEFAULT_DATA_SOURCE_ACTIONS: readonly DataSourceAction[] = ['read'] as const;

export const MAX_DATA_SOURCE_CONDITION_DEPTH = 4;

export type OrgTreeMatchMode =
  | 'exact'
  | 'self_and_descendants'
  | 'self_and_ancestors'
  | 'ancestors_self_and_descendants';

export const ORG_TREE_MATCH_MODES: readonly OrgTreeMatchMode[] = [
  'exact',
  'self_and_descendants',
  'self_and_ancestors',
  'ancestors_self_and_descendants',
] as const;

export type PageOrgDynamicMode = 'self_and_descendants' | 'ancestors_self_and_descendants';

export const PAGE_ORG_DYNAMIC_MODES: readonly PageOrgDynamicMode[] = [
  'self_and_descendants',
  'ancestors_self_and_descendants',
] as const;

export type LegacyOrgHierarchyBindingMode = 'l1' | 'l2' | 'self_and_descendants';

export type OrgHierarchyBindingMode = PageOrgDynamicMode | LegacyOrgHierarchyBindingMode;

export interface PermissionRoleDefinition {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly isBuiltin?: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type UserRoleAssignmentsMap = Readonly<Record<string, readonly string[]>>;

export type DomainPermissionVariableKind = 'org_hierarchy' | 'enum' | 'user';

export type PageVariableDynamicBindingV3 =
  | 'user.orgSubtree'
  | 'user.orgAncestorsAndSubtree'
  | 'user.self'
  | 'user.email'
  | 'user.region';

export type VariableDynamicBinding =
  | PageVariableDynamicBindingV3
  | 'user.l1Dept'
  | 'user.l2Dept';

export type PageHeaderSlot = 'primary' | 'secondary' | 'toolbar' | 'custom';

export type PageVariableControlType =
  | 'segmented'
  | 'select'
  | 'multi_select'
  | 'tree_select'
  | 'user_picker'
  | 'custom';

export interface PageVariableHeaderBinding {
  readonly variableKey: string;
  readonly slot: PageHeaderSlot;
  readonly controlType: PageVariableControlType;
  readonly paramKey: string;
  readonly requiredForVisibility?: boolean;
  readonly label?: { readonly zh: string; readonly en: string };
}

export interface DomainPermissionVariableEnumOption {
  readonly value: string;
  readonly label: { readonly zh: string; readonly en: string };
}

export interface DomainPermissionOrgHierarchyNode {
  readonly key: string;
  readonly canonicalId: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly fullLabel?: { readonly zh: string; readonly en: string };
  readonly level: number;
  readonly parentKey?: string;
  readonly aliases?: readonly string[];
}

export interface DomainPermissionVariableMeta {
  readonly key: string;
  readonly kind: DomainPermissionVariableKind;
  readonly label: { readonly zh: string; readonly en: string };
  readonly description?: { readonly zh: string; readonly en: string };
  readonly defaultHeaderBinding?: Omit<PageVariableHeaderBinding, 'variableKey'>;
  readonly supportedOrgModes?: readonly OrgHierarchyBindingMode[];
  readonly supportedDynamicBindings?: readonly VariableDynamicBinding[];
  readonly nodes?: readonly DomainPermissionOrgHierarchyNode[];
  readonly enumOptions?: readonly DomainPermissionVariableEnumOption[];
  readonly dynamicUserAttributeKey?: string;
}

export type VariableScopeMode = 'all' | 'org_bound' | 'manual';

export type PageVariableModeV2 = 'all' | 'dynamic' | 'manual';
export type PageVariableModeV3 = PageVariableModeV2;

export interface PageVariableRuleV2 {
  readonly mode: PageVariableModeV2;
  readonly allowUnfilteredAll?: boolean;
  readonly orgTreeMode?: PageOrgDynamicMode;
  readonly dynamicBinding?: VariableDynamicBinding;
  readonly manualValues?: readonly string[];
}

export type PageVariableRuleV3 = PageVariableRuleV2;

export type PageVariantMode = 'inherit' | 'override';

export type PageVariableSourceMode = 'global_inherit' | 'page_override' | 'mixed';

export interface PageAccessConfigV2 {
  readonly variantMode?: PageVariantMode;
  readonly variables?: Readonly<Record<string, PageVariableRuleV2>>;
}

export type PageAccessConfigV3 = PageAccessConfigV2;

export type RuleScopeDimension = 'role' | 'user' | 'org_unit';

export type RuleScopeOperator = 'in' | 'not_in';

export type RuleScopeCombinator = 'and' | 'or';

export interface RuleScopeCondition {
  readonly dimension: RuleScopeDimension;
  readonly operator: RuleScopeOperator;
  readonly values: readonly string[];
}

export interface RuleScopeGroup {
  readonly combinator: RuleScopeCombinator;
  readonly conditions: readonly RuleScopeCondition[];
  readonly groups?: readonly RuleScopeGroup[];
}

export interface PermissionRuleSourceOrigin {
  readonly kind: 'role_rule' | 'user_override' | 'dept_rule' | 'default_policy';
  readonly key?: string;
  readonly label?: string;
  readonly catalogNormalized?: boolean;
}

export interface PageVariablesRule {
  readonly mode: VariableScopeMode;
  readonly allowUnfilteredAll: boolean;
  readonly manualValues: readonly string[];
  readonly orgBindingMode?: OrgHierarchyBindingMode;
}

export interface PagePolicyRule {
  readonly allowedPages: readonly string[];
  readonly variables: PageVariablesRule;
}

export interface PagePoliciesConfig {
  readonly defaultPolicy: PagePolicyRule;
  readonly roleRules?: Readonly<Record<string, PagePolicyRule>>;
  readonly deptRules?: Readonly<Record<string, PagePolicyRule>>;
  readonly userOverrides?: Readonly<Record<string, PagePolicyRule>>;
}

export type DataSourceRuleMode = 'all' | 'org_bound' | 'manual' | 'expression' | 'denied';

export type DataSourceFieldType =
  | 'org_hierarchy'
  | 'user_id'
  | 'enum'
  | 'string'
  | 'number'
  | 'date'
  | 'boolean';

export type DataSourceUserAttributeKey =
  | 'user.userId'
  | 'user.openId'
  | 'user.email'
  | 'user.name'
  | 'user.l1Dept'
  | 'user.l2Dept'
  | 'user.orgSubtree';

export type DataSourceExpressionOperator =
  | 'eq'
  | 'neq'
  | 'in'
  | 'not_in'
  | 'contains'
  | 'not_contains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'is_empty'
  | 'is_not_empty'
  | 'org_subtree_of'
  | 'equals_user_l1'
  | 'equals_user_l2';

export type DataSourceExpressionValueSource =
  | { readonly kind: 'user_attribute'; readonly attribute: DataSourceUserAttributeKey }
  | { readonly kind: 'literal'; readonly values: readonly string[] };

export interface DataSourceExpressionCondition {
  readonly field: string;
  readonly operator: DataSourceExpressionOperator;
  readonly valueSource?: DataSourceExpressionValueSource;
}

export interface DataSourceExpressionGroup {
  readonly combinator: 'all' | 'any';
  readonly conditions: readonly DataSourceExpressionCondition[];
}

export interface DataSourceLegacyRule {
  readonly mode: DataSourceRuleMode;
  readonly manualValues?: readonly string[];
  readonly orgBindingMode?: OrgHierarchyBindingMode;
  readonly expression?: DataSourceExpressionGroup;
}

export type DataSourceRelatedToMeTargetV3 =
  | {
      readonly kind: 'user_field';
      readonly field: string;
    }
  | {
      readonly kind: 'org_field';
      readonly field: string;
      readonly orgTreeMode: OrgTreeMatchMode;
    };

export type DataSourceConditionValueSourceV3 =
  | { readonly kind: 'current_user' }
  | { readonly kind: 'current_user_org'; readonly orgTreeMode: OrgTreeMatchMode }
  | {
      readonly kind: 'literal';
      readonly values: readonly string[];
      readonly orgTreeMode?: OrgTreeMatchMode;
    }
  | {
      readonly kind: 'user_attribute';
      readonly attribute: DataSourceUserAttributeKey;
      readonly orgTreeMode?: OrgTreeMatchMode;
    };

export type DataSourceConditionOperatorV3 =
  | 'eq'
  | 'neq'
  | 'in'
  | 'not_in'
  | 'contains'
  | 'not_contains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'is_empty'
  | 'is_not_empty'
  | 'is_current_user'
  | 'org_matches_user'
  | 'org_exact'
  | 'org_self_and_descendants'
  | 'org_self_and_ancestors'
  | 'org_ancestors_self_and_descendants';

export interface DataSourceConditionV3 {
  readonly field: string;
  readonly operator: DataSourceConditionOperatorV3;
  readonly orgTreeMode?: OrgTreeMatchMode;
  readonly valueSource?: DataSourceConditionValueSourceV3;
}

export interface DataSourceConditionGroupV3 {
  readonly combinator: 'and' | 'or';
  readonly conditions: readonly DataSourceConditionV3[];
  readonly groups?: readonly DataSourceConditionGroupV3[];
}

export type DataSourceRecordScopeKindV3 = 'all' | 'related_to_me' | 'conditions';

export type DataSourceRelatedToMeCombinatorV3 = 'or' | 'and';

export type DataSourceRecordScopeV3 =
  | { readonly kind: 'all' }
  | {
      readonly kind: 'related_to_me';
      readonly combinator?: DataSourceRelatedToMeCombinatorV3;
      readonly targets: readonly DataSourceRelatedToMeTargetV3[];
    }
  | {
      readonly kind: 'conditions';
      readonly conditionGroup: DataSourceConditionGroupV3;
    };

export interface DataSourceFieldPermissionV3 {
  readonly mode: 'all' | 'custom';
  readonly readableFields?: readonly string[];
  readonly editableFields?: readonly string[];
}

export interface DataSourceViewPermissionV3 {
  readonly mode: 'all' | 'custom';
  readonly allowedViewIds?: readonly string[];
  readonly canManageViews?: boolean;
}

export interface DataSourcePolicyV3 {
  readonly enabled: boolean;
  readonly actions: readonly DataSourceAction[];
  readonly recordScope: DataSourceRecordScopeV3;
  readonly actionRecordScopes?: Readonly<Partial<Record<string, DataSourceRecordScopeV3>>>;
  readonly fieldPermissions?: DataSourceFieldPermissionV3;
  readonly viewPermissions?: DataSourceViewPermissionV3;
}

export type DataSourceRule = DataSourcePolicyV3 | DataSourceLegacyRule;

export function isDataSourcePolicyV3(
  rule: DataSourceRule | null | undefined,
): rule is DataSourcePolicyV3 {
  return (
    rule !== null &&
    rule !== undefined &&
    typeof rule === 'object' &&
    'enabled' in rule &&
    typeof rule.enabled === 'boolean'
  );
}

export function isDataSourceLegacyRule(
  rule: DataSourceRule | null | undefined,
): rule is DataSourceLegacyRule {
  return (
    rule !== null &&
    rule !== undefined &&
    typeof rule === 'object' &&
    (!('enabled' in rule) || typeof rule.enabled !== 'boolean') &&
    'mode' in rule &&
    typeof rule.mode === 'string'
  );
}

export type DataSourcePolicySet = Readonly<Record<string, DataSourceRule>>;
export type DataSourcePolicySetV3 = Readonly<Record<string, DataSourcePolicyV3>>;

export interface DataSourcePoliciesConfig {
  readonly defaultRules: DataSourcePolicySet;
  readonly roleRules?: Readonly<Record<string, Partial<DataSourcePolicySet>>>;
  readonly deptRules?: Readonly<Record<string, Partial<DataSourcePolicySet>>>;
  readonly userOverrides?: Readonly<Record<string, Partial<DataSourcePolicySet>>>;
}

export interface PermissionRuleV2 {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly enabled: boolean;
  readonly scope: RuleScopeGroup;
  readonly globalVariants?: Readonly<Record<string, PageVariableRuleV2>>;
  readonly pageConfigs: Readonly<Record<string, PageAccessConfigV2>>;
  readonly dataSourcePolicies: Readonly<Partial<DataSourcePolicySet>>;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly sourceOrigin?: PermissionRuleSourceOrigin;
}

export type PermissionRuleV3 = PermissionRuleV2;
export type PermissionRule = PermissionRuleV2;

export interface PermissionRuleV2Input {
  readonly id?: string;
  readonly name: string;
  readonly description?: string;
  readonly enabled?: boolean;
  readonly scope: RuleScopeGroup;
  readonly globalVariants?: Readonly<Record<string, PageVariableRuleV2>>;
  readonly pageConfigs: Readonly<Record<string, PageAccessConfigV2>>;
  readonly dataSourcePolicies: Readonly<Partial<DataSourcePolicySet>>;
}

export type PermissionRuleV3Input = PermissionRuleV2Input;

export interface PermissionsPolicyConfig {
  readonly schemaVersion: 1 | 2 | 3;
  readonly updatedAt: string;
  readonly updatedBy: string | null;
  readonly revision: number;
  readonly roles?: readonly PermissionRoleDefinition[];
  readonly userRoleAssignments?: UserRoleAssignmentsMap;
  readonly loginAllowlist: LoginAllowlistConfig;
  readonly rules?: readonly PermissionRuleV2[];
  readonly pagePolicies: PagePoliciesConfig;
  readonly dataSourcePolicies: DataSourcePoliciesConfig;
}

export type DomainPermissionPageGroup = 'overview' | 'core' | 'analytics' | 'detail';

export interface DomainPermissionSidebarGroupMeta {
  readonly id: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly ungrouped?: boolean;
}

export interface DomainPermissionSidebarParentMeta {
  readonly id: string;
  readonly sidebarGroup: string;
  readonly label: { readonly zh: string; readonly en: string };
}

export interface DomainPermissionPageMeta {
  readonly id: string;
  readonly group: DomainPermissionPageGroup;
  readonly sidebarGroup?: string;
  readonly parentNodeId?: string;
  readonly derivedFromPages?: readonly string[];
  readonly label: { readonly zh: string; readonly en: string };
  readonly shortLabel?: { readonly zh: string; readonly en: string };
  readonly alwaysIncluded?: boolean;
  readonly supportsVariableFilter?: boolean;
  readonly variableKeys?: readonly string[];
  readonly headerBindings?: readonly PageVariableHeaderBinding[];
}

export interface DomainPermissionDeptMeta {
  readonly key: string;
  readonly canonicalId: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly level: number;
  readonly parentKey?: string;
  readonly aliases?: readonly string[];
}

export interface DomainPermissionDataSourceFieldMeta {
  readonly key: string;
  readonly legacyKeys?: readonly string[];
  readonly label: { readonly zh: string; readonly en: string };
  readonly type: DataSourceFieldType;
  readonly enumOptions?: readonly {
    readonly value: string;
    readonly label: { readonly zh: string; readonly en: string };
  }[];
  readonly operators?: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[];
  readonly supportedOrgTreeModes?: readonly OrgTreeMatchMode[];
}

export interface DomainPermissionUserAttributeMeta {
  readonly key: DataSourceUserAttributeKey;
  readonly label: { readonly zh: string; readonly en: string };
  readonly valueType: 'scalar' | 'list' | 'org_hierarchy';
}

export interface DomainPermissionDataSourceMeta {
  readonly key: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly description?: { readonly zh: string; readonly en: string };
  readonly supportedActions?: readonly DataSourceAction[];
  readonly targetKinds?: readonly string[];
  readonly sliceNames?: readonly string[];
  readonly fields?: readonly DomainPermissionDataSourceFieldMeta[];
}

export interface DomainPermissionsCapabilities {
  readonly readOnly?: boolean;
  readonly supportedActions?: readonly DataSourceAction[];
}

export interface DomainPermissionsCatalog {
  readonly pages: readonly DomainPermissionPageMeta[];
  readonly sidebarGroups?: readonly DomainPermissionSidebarGroupMeta[];
  readonly sidebarParents?: readonly DomainPermissionSidebarParentMeta[];
  readonly departmentOptions: readonly DomainPermissionDeptMeta[];
  readonly dataSources: readonly DomainPermissionDataSourceMeta[];
  readonly variables?: readonly DomainPermissionVariableMeta[];
  readonly dataSourceUserAttributes?: readonly DomainPermissionUserAttributeMeta[];
  readonly defaultLandingRoute?: string;
  readonly defaultDataSourceActions?: readonly DataSourceAction[];
  readonly capabilities?: DomainPermissionsCapabilities;
  readonly defaultPolicy?: PermissionsPolicyConfig;
}

export interface ResolvedDataSourceCondition {
  readonly field: string;
  readonly operator: DataSourceExpressionOperator;
  readonly values: readonly string[];
  readonly fieldType?: DataSourceFieldType;
  readonly emptyUserAttribute?: boolean;
  readonly orgTreeMode?: OrgTreeMatchMode;
}

export interface ResolvedDataSourceExpressionClause {
  readonly combinator: 'all' | 'any';
  readonly conditions: readonly ResolvedDataSourceCondition[];
  readonly groups?: readonly ResolvedDataSourceExpressionClause[];
  readonly sourceRoleIds?: readonly string[];
  readonly sourceRoleNames?: readonly string[];
}

export interface EffectiveDataSourcePermission {
  readonly allowed: boolean;
  readonly mode: DataSourceRuleMode;
  readonly allowedValues: readonly string[];
  readonly expressions?: readonly ResolvedDataSourceExpressionClause[];
  readonly enabled?: boolean;
  readonly actions?: readonly DataSourceAction[];
  readonly recordScopeKind?: DataSourceRecordScopeKindV3;
  readonly relatedToMeCombinator?: DataSourceRelatedToMeCombinatorV3;
  readonly fieldPermissions?: DataSourceFieldPermissionV3;
  readonly viewPermissions?: DataSourceViewPermissionV3;
}

export interface EffectivePageVariablePermission {
  readonly mode: PageVariableModeV2;
  readonly allowUnfilteredAll: boolean;
  readonly allowedValues: readonly string[];
  readonly dynamicBinding?: VariableDynamicBinding;
  readonly orgBindingMode?: OrgHierarchyBindingMode;
  readonly orgTreeMode?: PageOrgDynamicMode;
  readonly variantSource?: PageVariableSourceMode;
}

export interface HiddenPageReason {
  readonly pageId: string;
  readonly reason: 'empty_variable_values';
  readonly emptyVariableKeys: readonly string[];
}

export interface EffectivePermissionsResponse {
  readonly ok: true;
  readonly userId: string;
  readonly isAdmin: boolean;
  readonly isEnvAdmin?: boolean;
  readonly isGuest: boolean;
  readonly loginAllowed: boolean;
  readonly permHash: string;
  readonly policyRevision: number;
  readonly allowedPages: readonly string[];
  readonly defaultLandingRoute?: string;
  readonly hiddenPages?: readonly HiddenPageReason[];
  readonly variables: {
    readonly mode: VariableScopeMode;
    readonly allowUnfilteredAll: boolean;
    readonly allowedValues: readonly string[];
    readonly orgBindingMode?: OrgHierarchyBindingMode;
    readonly orgTreeMode?: PageOrgDynamicMode;
  };
  readonly pageVariables?: Readonly<
    Record<string, Readonly<Record<string, EffectivePageVariablePermission>>>
  >;
  readonly dataSources: Readonly<Record<string, EffectiveDataSourcePermission>>;
}

export interface ProtectedAdminSummary {
  readonly userId: string;
  readonly name: string;
  readonly email: string | null;
  readonly externalSubjectId?: string;
  readonly openId?: string;
  readonly unionId?: string;
  readonly primaryDeptId?: string;
  readonly deptIds?: readonly string[];
  readonly avatarUrl?: string;
  readonly jobTitle?: string;
  readonly isEnvAdmin?: boolean;
}

export interface AdminPermissionsConfigResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly config: PermissionsPolicyConfig;
  readonly catalog: DomainPermissionsCatalog;
  readonly protectedAdmins: readonly ProtectedAdminSummary[];
  readonly envAdminSubjectIds?: readonly string[];
  readonly envAdminEmails?: readonly string[];
  readonly currentAdminUserId: string;
}

export interface AdminPermissionsUpdateResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly config: PermissionsPolicyConfig;
}

export interface AdminPermissionsRolesResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly roles: readonly PermissionRoleDefinition[];
  readonly userRoleAssignments: UserRoleAssignmentsMap;
}

export interface AdminPermissionsRoleMutationResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly role?: PermissionRoleDefinition;
  readonly deletedRoleId?: string;
  readonly roleId?: string;
  readonly userIds?: readonly string[];
  readonly config: PermissionsPolicyConfig;
}

export interface AdminUserRoleAssignmentResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly userId: string;
  readonly roleIds: readonly string[];
  readonly hasExplicitAssignment: boolean;
}

export interface AdminUserRoleDeleteResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly userId: string;
  readonly deleted: boolean;
}

export interface AdminLoginAllowlistEntryView {
  readonly entryType: 'user_id' | 'email' | 'dept_id';
  readonly entryValue: string;
  readonly createdBy: string | null;
  readonly createdAt: string;
}

export interface AdminLoginAllowlistListResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly total: number;
  readonly entries: readonly AdminLoginAllowlistEntryView[];
}

export interface AdminLoginAllowlistEntryMutationResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly entry: AdminLoginAllowlistEntryView;
  readonly created: boolean;
}

export interface AdminLoginAllowlistEntryDeleteResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly entryType: 'user_id' | 'email' | 'dept_id';
  readonly entryValue: string;
  readonly deleted: boolean;
}

export interface AdminPermissionsRulesResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly rules: readonly PermissionRuleV2[];
}

export interface AdminPermissionsRuleMutationResponse {
  readonly ok: true;
  readonly policyRevision: number;
  readonly rule?: PermissionRuleV2;
  readonly deletedRuleId?: string;
  readonly rules?: readonly PermissionRuleV2[];
  readonly config: PermissionsPolicyConfig;
}

export type PermissionRuleSourceKind =
  | 'admin_bypass'
  | 'guest_bypass'
  | 'user_override'
  | 'dept_rule'
  | 'role_rule'
  | 'role_union'
  | 'policy_rule'
  | 'policy_rule_union'
  | 'default_policy'
  | 'implicit_default';

export interface MatchedPermissionRuleSummary {
  readonly ruleId: string;
  readonly ruleName: string;
}

export interface PermissionRuleAttribution {
  readonly kind: PermissionRuleSourceKind;
  readonly matchedKey?: string;
  readonly matchedLabel?: string;
  readonly roles?: readonly { readonly roleId: string; readonly roleName: string }[];
  readonly rules?: readonly MatchedPermissionRuleSummary[];
}

export interface SimulatedEffectivePageVariablePermission
  extends EffectivePageVariablePermission {
  readonly attribution: PermissionRuleAttribution;
  readonly valueAttributions?: Readonly<Record<string, readonly PermissionRuleAttribution[]>>;
}

export interface SimulatedEffectiveDataSourcePermission extends EffectiveDataSourcePermission {
  readonly attribution: PermissionRuleAttribution;
  readonly sourceAttributions?: readonly PermissionRuleAttribution[];
}

export interface SimulatedEffectivePermissions {
  readonly userId: string;
  readonly displayName: string;
  readonly departmentId: string;
  readonly departmentName?: string;
  readonly isAdmin: boolean;
  readonly isEnvAdmin?: boolean;
  readonly isGuest: boolean;
  readonly loginAllowed: boolean;
  readonly policyRevision: number;
  readonly assignedRoles?: readonly { readonly roleId: string; readonly roleName: string }[];
  readonly matchedRules?: readonly MatchedPermissionRuleSummary[];
  readonly usedDefaultFallback?: boolean;
  readonly allowedPages: readonly string[];
  readonly defaultLandingRoute?: string;
  readonly hiddenPages?: readonly HiddenPageReason[];
  readonly pagesAttribution: PermissionRuleAttribution;
  readonly pageAttributions?: Readonly<Record<string, readonly PermissionRuleAttribution[]>>;
  readonly variables: {
    readonly mode: VariableScopeMode;
    readonly allowUnfilteredAll: boolean;
    readonly allowedValues: readonly string[];
    readonly orgBindingMode?: OrgHierarchyBindingMode;
    readonly orgTreeMode?: PageOrgDynamicMode;
    readonly attribution: PermissionRuleAttribution;
    readonly valueAttributions?: Readonly<Record<string, readonly PermissionRuleAttribution[]>>;
  };
  readonly pageVariables?: Readonly<
    Record<string, Readonly<Record<string, SimulatedEffectivePageVariablePermission>>>
  >;
  readonly dataSources: Readonly<Record<string, SimulatedEffectiveDataSourcePermission>>;
}

export interface AdminPermissionsSimulateResponse {
  readonly ok: true;
  readonly simulation: SimulatedEffectivePermissions;
}

export type DataSourceRowValue = string | readonly string[] | boolean | number | null | undefined;
export type DataSourceRowAccessor = (field: string) => DataSourceRowValue;
export type DataSourceOrgHierarchyMatcher = (
  rowValues: readonly string[],
  targetValues: readonly string[],
  operator: DataSourceExpressionOperator,
  orgTreeMode?: OrgTreeMatchMode,
) => boolean;

function extractRowValueStrings(raw: DataSourceRowValue): string[] {
  if (raw === null || raw === undefined) {
    return [];
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const entry of raw) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (trimmed) out.push(trimmed);
      } else if (typeof entry === 'number' && Number.isFinite(entry)) {
        out.push(String(entry));
      } else if (typeof entry === 'boolean') {
        out.push(entry ? 'true' : 'false');
      }
    }
    return out;
  }
  if (typeof raw === 'boolean') {
    return [raw ? 'true' : 'false'];
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? [String(raw)] : [];
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed ? [trimmed] : [];
  }
  return [];
}

function matchesUserIdToken(rowVal: string, targetVal: string): boolean {
  const rowLower = rowVal.toLowerCase();
  const targetLower = targetVal.toLowerCase();
  if (rowLower === targetLower) {
    return true;
  }
  const stripFeishu = (s: string) => (s.startsWith('feishu:') ? s.slice('feishu:'.length) : s);
  return stripFeishu(rowLower) === stripFeishu(targetLower);
}

export function createCatalogOrgHierarchyMatcher(
  catalog?: DomainPermissionsCatalog,
): DataSourceOrgHierarchyMatcher {
  const byKey = new Map<string, { readonly key: string; readonly parentKey?: string }>();
  const byToken = new Map<string, string[]>();

  const registerNode = (node: {
    readonly key: string;
    readonly canonicalId: string;
    readonly label: { readonly zh: string; readonly en: string };
    readonly fullLabel?: { readonly zh: string; readonly en: string };
    readonly parentKey?: string;
    readonly aliases?: readonly string[];
  }) => {
    byKey.set(node.key, { key: node.key, parentKey: node.parentKey });
    const tokens = [
      node.key,
      node.canonicalId,
      node.label.zh,
      node.label.en,
      node.fullLabel?.zh,
      node.fullLabel?.en,
      ...(node.aliases ?? []),
    ];
    for (const raw of tokens) {
      const norm = raw?.trim().toLowerCase();
      if (!norm) continue;
      const list = byToken.get(norm);
      if (list) {
        if (!list.includes(node.key)) list.push(node.key);
      } else {
        byToken.set(norm, [node.key]);
      }
    }
  };

  for (const dept of catalog?.departmentOptions ?? []) {
    registerNode(dept);
  }
  for (const variable of catalog?.variables ?? []) {
    if (variable.kind === 'org_hierarchy') {
      for (const node of variable.nodes ?? []) {
        registerNode(node);
      }
    }
  }

  const resolveKeys = (raw: string): readonly string[] => {
    const norm = raw.trim().toLowerCase();
    if (!norm) return [];
    const matched = byToken.get(norm);
    return matched && matched.length > 0 ? matched : [raw.trim()];
  };

  const isSameNode = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

  const isNodeUnderTarget = (rowKey: string, targetKey: string): boolean => {
    if (isSameNode(rowKey, targetKey)) {
      return true;
    }
    if (rowKey.toLowerCase().startsWith(`${targetKey.toLowerCase()}::`)) {
      return true;
    }
    let curr: string | undefined = rowKey;
    const visited = new Set<string>();
    while (curr && !visited.has(curr)) {
      visited.add(curr);
      const node = byKey.get(curr);
      if (!node?.parentKey) break;
      if (isSameNode(node.parentKey, targetKey)) {
        return true;
      }
      curr = node.parentKey;
    }
    return false;
  };

  const matchPair = (rk: string, tk: string, mode: OrgTreeMatchMode): boolean => {
    switch (mode) {
      case 'exact':
        return isSameNode(rk, tk);
      case 'self_and_descendants':
        return isNodeUnderTarget(rk, tk);
      case 'self_and_ancestors':
        return isNodeUnderTarget(tk, rk);
      case 'ancestors_self_and_descendants':
        return isNodeUnderTarget(rk, tk) || isNodeUnderTarget(tk, rk);
    }
  };

  return (rowValues, targetValues, operator, orgTreeMode) => {
    const effectiveMode: OrgTreeMatchMode =
      orgTreeMode ??
      (operator === 'in' || operator === 'not_in' ? 'exact' : 'self_and_descendants');

    for (const rv of rowValues) {
      const rKeys = resolveKeys(rv);
      for (const tv of targetValues) {
        const tKeys = resolveKeys(tv);
        for (const rk of rKeys) {
          for (const tk of tKeys) {
            if (matchPair(rk, tk, effectiveMode)) {
              return true;
            }
          }
        }
      }
    }
    return false;
  };
}

const STRICT_DECIMAL_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export function parseFiniteNumberToken(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !STRICT_DECIMAL_NUMBER_RE.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/;

export function parseIsoDateDayToken(raw: string): string | null {
  const trimmed = raw.trim();
  const match = ISO_DATE_PREFIX_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function parseBooleanToken(raw: string): boolean | null {
  const lower = raw.trim().toLowerCase();
  if (lower === 'true' || lower === '1') return true;
  if (lower === 'false' || lower === '0') return false;
  return null;
}

export interface DataSourceExpressionEvalOptions {
  readonly containsAliasResolver?: (
    cond: ResolvedDataSourceCondition,
    substringsLower: readonly string[],
  ) => ReadonlySet<string> | readonly string[] | undefined;
  readonly enumValueExpander?: (field: string, values: readonly string[]) => readonly string[];
  readonly rawFieldValuesAccessor?: DataSourceRowAccessor;
}

export function evaluateResolvedDataSourceCondition(
  cond: ResolvedDataSourceCondition,
  rowAccessor: DataSourceRowAccessor,
  orgMatcher?: DataSourceOrgHierarchyMatcher,
  evalOptions?: DataSourceExpressionEvalOptions,
): boolean {
  if (cond.emptyUserAttribute === true) {
    return false;
  }

  const isContainsOp = cond.operator === 'contains' || cond.operator === 'not_contains';
  const rowValues = extractRowValueStrings(
    isContainsOp && evalOptions?.rawFieldValuesAccessor
      ? evalOptions.rawFieldValuesAccessor(cond.field)
      : rowAccessor(cond.field),
  );

  if (cond.operator === 'is_empty') {
    if (cond.fieldType === 'number') {
      return rowValues.every((rv) => parseFiniteNumberToken(rv) === null);
    }
    return rowValues.length === 0;
  }

  if (cond.operator === 'is_not_empty') {
    if (cond.fieldType === 'number') {
      return rowValues.some((rv) => parseFiniteNumberToken(rv) !== null);
    }
    return rowValues.length > 0;
  }

  const targetValues = cond.values.map((v) => v.trim()).filter((v) => v.length > 0);
  if (targetValues.length === 0) {
    return false;
  }

  if (rowValues.length === 0) {
    return false;
  }

  if (cond.fieldType === 'number') {
    const rowNums = rowValues
      .map(parseFiniteNumberToken)
      .filter((n): n is number => n !== null);
    const targetNums = targetValues
      .map(parseFiniteNumberToken)
      .filter((n): n is number => n !== null);
    if (rowNums.length === 0 || targetNums.length === 0) {
      return false;
    }
    switch (cond.operator) {
      case 'eq':
      case 'in':
        return rowNums.some((rn) => targetNums.some((tn) => rn === tn));
      case 'neq':
      case 'not_in':
        return !rowNums.some((rn) => targetNums.some((tn) => rn === tn));
      case 'gt':
        return targetNums.length === 1 && rowNums.some((rn) => rn > targetNums[0]!);
      case 'gte':
        return targetNums.length === 1 && rowNums.some((rn) => rn >= targetNums[0]!);
      case 'lt':
        return targetNums.length === 1 && rowNums.some((rn) => rn < targetNums[0]!);
      case 'lte':
        return targetNums.length === 1 && rowNums.some((rn) => rn <= targetNums[0]!);
      default:
        return false;
    }
  }

  if (cond.fieldType === 'date') {
    const rowDates = rowValues
      .map(parseIsoDateDayToken)
      .filter((d): d is string => d !== null);
    const targetDates = targetValues
      .map(parseIsoDateDayToken)
      .filter((d): d is string => d !== null);
    if (rowDates.length === 0 || targetDates.length === 0) {
      return false;
    }
    switch (cond.operator) {
      case 'eq':
      case 'in':
        return rowDates.some((rd) => targetDates.some((td) => rd === td));
      case 'neq':
      case 'not_in':
        return !rowDates.some((rd) => targetDates.some((td) => rd === td));
      case 'gt':
        return targetDates.length === 1 && rowDates.some((rd) => rd > targetDates[0]!);
      case 'gte':
        return targetDates.length === 1 && rowDates.some((rd) => rd >= targetDates[0]!);
      case 'lt':
        return targetDates.length === 1 && rowDates.some((rd) => rd < targetDates[0]!);
      case 'lte':
        return targetDates.length === 1 && rowDates.some((rd) => rd <= targetDates[0]!);
      default:
        return false;
    }
  }

  if (cond.fieldType === 'boolean') {
    const rowBools = rowValues
      .map(parseBooleanToken)
      .filter((b): b is boolean => b !== null);
    const targetBools = targetValues
      .map(parseBooleanToken)
      .filter((b): b is boolean => b !== null);
    if (rowBools.length === 0 || targetBools.length === 0) {
      return false;
    }
    switch (cond.operator) {
      case 'eq':
      case 'in':
        return rowBools.some((rb) => targetBools.some((tb) => rb === tb));
      case 'neq':
      case 'not_in':
        return !rowBools.some((rb) => targetBools.some((tb) => rb === tb));
      default:
        return false;
    }
  }

  const matchesSingle = (rv: string, tv: string): boolean => {
    if (cond.fieldType === 'user_id') {
      return matchesUserIdToken(rv, tv);
    }
    if (cond.fieldType === 'org_hierarchy' && orgMatcher) {
      return orgMatcher([rv], [tv], cond.operator, cond.orgTreeMode);
    }
    return rv.toLowerCase() === tv.toLowerCase();
  };

  switch (cond.operator) {
    case 'org_subtree_of':
    case 'equals_user_l1':
    case 'equals_user_l2': {
      const mode: OrgTreeMatchMode = cond.orgTreeMode ?? 'self_and_descendants';
      if (orgMatcher) {
        return orgMatcher(rowValues, targetValues, cond.operator, mode);
      }
      return rowValues.some((rv) =>
        targetValues.some((tv) => {
          const lr = rv.toLowerCase();
          const lt = tv.toLowerCase();
          if (mode === 'exact') return lr === lt;
          if (mode === 'self_and_ancestors') return lr === lt || lt.startsWith(`${lr}::`);
          if (mode === 'ancestors_self_and_descendants') {
            return lr === lt || lr.startsWith(`${lt}::`) || lt.startsWith(`${lr}::`);
          }
          return lr === lt || lr.startsWith(`${lt}::`);
        }),
      );
    }
    case 'eq':
    case 'in': {
      if (cond.fieldType === 'org_hierarchy' && orgMatcher) {
        const mode: OrgTreeMatchMode =
          cond.orgTreeMode ?? (cond.operator === 'in' ? 'exact' : 'self_and_descendants');
        return orgMatcher(rowValues, targetValues, cond.operator, mode);
      }
      const effectiveTargets =
        cond.fieldType !== 'user_id' &&
        cond.fieldType !== 'org_hierarchy' &&
        evalOptions?.enumValueExpander
          ? dedupV3RlsNonEmpty(evalOptions.enumValueExpander(cond.field, targetValues))
          : targetValues;
      if (effectiveTargets.length === 0) {
        return false;
      }
      return rowValues.some((rv) => effectiveTargets.some((tv) => matchesSingle(rv, tv)));
    }
    case 'neq':
    case 'not_in': {
      if (cond.fieldType === 'org_hierarchy' && orgMatcher) {
        const mode: OrgTreeMatchMode =
          cond.orgTreeMode ?? (cond.operator === 'not_in' ? 'exact' : 'self_and_descendants');
        return !orgMatcher(rowValues, targetValues, cond.operator, mode);
      }
      const effectiveTargets =
        cond.fieldType !== 'user_id' &&
        cond.fieldType !== 'org_hierarchy' &&
        evalOptions?.enumValueExpander
          ? dedupV3RlsNonEmpty(evalOptions.enumValueExpander(cond.field, targetValues))
          : targetValues;
      if (effectiveTargets.length === 0) {
        return false;
      }
      return !rowValues.some((rv) => effectiveTargets.some((tv) => matchesSingle(rv, tv)));
    }
    case 'contains':
    case 'not_contains': {
      const substringsLower = dedupV3RlsLower(targetValues);
      if (substringsLower.length === 0) {
        return false;
      }
      const rawAliases = evalOptions?.containsAliasResolver?.(cond, substringsLower);
      const aliasSet =
        rawAliases !== undefined
          ? new Set(dedupV3RlsLower(Array.from(rawAliases)))
          : null;
      const matched = rowValues.some((rv) => {
        const lr = rv.toLowerCase();
        if (substringsLower.some((sub) => lr.includes(sub))) {
          return true;
        }
        return aliasSet !== null && aliasSet.size > 0 && aliasSet.has(lr);
      });
      return cond.operator === 'contains' ? matched : !matched;
    }
    case 'gt':
      if (
        cond.fieldType === 'org_hierarchy' ||
        cond.fieldType === 'enum' ||
        cond.fieldType === 'user_id'
      ) {
        return false;
      }
      return (
        targetValues.length === 1 &&
        rowValues.some((rv) => rv.toLowerCase() > targetValues[0]!.toLowerCase())
      );
    case 'gte':
      if (
        cond.fieldType === 'org_hierarchy' ||
        cond.fieldType === 'enum' ||
        cond.fieldType === 'user_id'
      ) {
        return false;
      }
      return (
        targetValues.length === 1 &&
        rowValues.some((rv) => rv.toLowerCase() >= targetValues[0]!.toLowerCase())
      );
    case 'lt':
      if (
        cond.fieldType === 'org_hierarchy' ||
        cond.fieldType === 'enum' ||
        cond.fieldType === 'user_id'
      ) {
        return false;
      }
      return (
        targetValues.length === 1 &&
        rowValues.some((rv) => rv.toLowerCase() < targetValues[0]!.toLowerCase())
      );
    case 'lte':
      if (
        cond.fieldType === 'org_hierarchy' ||
        cond.fieldType === 'enum' ||
        cond.fieldType === 'user_id'
      ) {
        return false;
      }
      return (
        targetValues.length === 1 &&
        rowValues.some((rv) => rv.toLowerCase() <= targetValues[0]!.toLowerCase())
      );
    default:
      return false;
  }
}

function evaluateResolvedClauseRecursive(
  clause: ResolvedDataSourceExpressionClause,
  rowAccessor: DataSourceRowAccessor,
  orgMatcher: DataSourceOrgHierarchyMatcher | undefined,
  depth: number,
  evalOptions?: DataSourceExpressionEvalOptions,
): boolean {
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH + 2) {
    return false;
  }
  const conds = clause.conditions ?? [];
  const subGroups = clause.groups ?? [];
  if (conds.length === 0 && subGroups.length === 0) {
    return false;
  }
  if (clause.combinator === 'all') {
    for (const cond of conds) {
      if (!evaluateResolvedDataSourceCondition(cond, rowAccessor, orgMatcher, evalOptions)) {
        return false;
      }
    }
    for (const sub of subGroups) {
      if (!evaluateResolvedClauseRecursive(sub, rowAccessor, orgMatcher, depth + 1, evalOptions)) {
        return false;
      }
    }
    return true;
  }
  for (const cond of conds) {
    if (evaluateResolvedDataSourceCondition(cond, rowAccessor, orgMatcher, evalOptions)) {
      return true;
    }
  }
  for (const sub of subGroups) {
    if (evaluateResolvedClauseRecursive(sub, rowAccessor, orgMatcher, depth + 1, evalOptions)) {
      return true;
    }
  }
  return false;
}

export function evaluateResolvedDataSourceExpressions(
  clauses: readonly ResolvedDataSourceExpressionClause[],
  rowAccessor: DataSourceRowAccessor,
  orgMatcher?: DataSourceOrgHierarchyMatcher,
  evalOptions?: DataSourceExpressionEvalOptions,
): boolean {
  if (!clauses || clauses.length === 0) {
    return false;
  }
  return clauses.some((clause) =>
    evaluateResolvedClauseRecursive(clause, rowAccessor, orgMatcher, 1, evalOptions),
  );
}

// ============================================================================
// Domain-Agnostic V3 RLS SQL + JS Compiler (100% Pure Browser-Safe TypeScript)
// ============================================================================

export type V3RlsSqlDialect = 'duckdb' | 'postgres';

export type V3RlsSchemaColumnMap = Readonly<Record<string, readonly string[]>>;

export interface V3RlsOrgNode {
  readonly key: string;
  readonly canonicalId: string;
  readonly level: number;
  readonly parentKey?: string;
  readonly tokensLower: readonly string[];
}

export interface V3RlsDynamicOrgNodeInput {
  readonly key: string;
  readonly canonicalId?: string;
  readonly parentKey?: string;
  readonly depth?: number;
  readonly level?: number;
  readonly tokens?: readonly string[];
}

export interface V3RlsOrgIndex {
  readonly byKey: ReadonlyMap<string, V3RlsOrgNode>;
  readonly byToken: ReadonlyMap<string, readonly V3RlsOrgNode[]>;
  readonly childrenByParent: ReadonlyMap<string, readonly V3RlsOrgNode[]>;
  readonly hasDynamicNodes: boolean;
}

export interface V3RlsOrgColumnRoles {
  readonly l1Columns?: readonly string[];
  readonly l2Columns?: readonly string[];
  readonly l3Columns?: readonly string[];
  readonly orgUnitIdColumns?: readonly string[];
  readonly orgPathColumns?: readonly string[];
  readonly structuredPathColumns?: readonly string[];
}

export const DEFAULT_V3_RLS_ORG_COLUMN_ROLES: Required<V3RlsOrgColumnRoles> = {
  l1Columns: ['l1_dept_id', 'l1_dept_name', 'dept_name', 'dept_key'],
  l2Columns: ['l2_dept_id', 'l2_dept_name', 'owner_l2_dept_id', 'owner_l2_dept_name'],
  l3Columns: ['l3_dept_id', 'l3_dept_name'],
  orgUnitIdColumns: ['org_unit_id'],
  orgPathColumns: ['org_path'],
  structuredPathColumns: ['org_path', 'org_node_ids'],
};

export interface V3RlsEntityRelationBinding {
  readonly field: string;
  readonly targetEntity: 'user' | 'org_unit';
  readonly columns?: readonly string[];
  readonly orgTreeMode?: OrgTreeMatchMode;
}

export interface V3RlsUserContext {
  readonly userId?: string;
  readonly openId?: string;
  readonly email?: string | null;
  readonly name?: string;
  readonly userTokens?: readonly string[];
  readonly orgUnitKeys?: readonly string[];
  readonly l1OrgKeys?: readonly string[];
  readonly l2OrgKeys?: readonly string[];
  readonly orgSubtreeKeys?: readonly string[];
  readonly attributes?: Readonly<Record<string, string | readonly string[] | undefined>>;
}

export type V3RlsPolicyEffect = 'allow' | 'deny';

export interface V3RlsPolicyEntry {
  readonly policy: DataSourcePolicyV3;
  readonly effect?: V3RlsPolicyEffect;
  readonly roleId?: string;
  readonly roleName?: string;
}

export interface V3RlsCompiledPredicate {
  readonly allowed: boolean;
  readonly sql: string;
  readonly whereSql: string;
  readonly params: readonly unknown[];
}

export interface V3RlsDomainExtensionHooks {
  readonly orgColumnRoles?: V3RlsOrgColumnRoles;
  readonly unassignedTokensLower?: readonly string[];
  readonly extraNodeTokensResolver?: (node: V3RlsOrgNode) => readonly string[];
  readonly enumValueExpander?: (field: string, values: readonly string[]) => readonly string[];
  readonly containsAliasExpander?: (
    field: string,
    fieldType: DataSourceFieldType | undefined,
    substringsLower: readonly string[],
  ) => readonly string[];
  readonly includeParentL1ForL2?: boolean;
  readonly defaultOrgField?: string;
  readonly entityRelations?: readonly V3RlsEntityRelationBinding[];
}

export interface V3RlsCompileSqlInput extends V3RlsDomainExtensionHooks {
  readonly rule?: EffectiveDataSourcePermission | null;
  readonly policy?: DataSourcePolicyV3 | null;
  readonly policies?: readonly V3RlsPolicyEntry[];
  readonly userContext?: V3RlsUserContext;
  readonly catalog?: DomainPermissionsCatalog;
  readonly dataSourceKey?: string;
  readonly schemaCols: V3RlsSchemaColumnMap;
  readonly fieldTypes?: ReadonlyMap<string, DataSourceFieldType> | Readonly<Record<string, DataSourceFieldType>>;
  readonly orgIndex?: V3RlsOrgIndex;
  readonly dynamicOrgNodes?: readonly V3RlsDynamicOrgNodeInput[];
  readonly dialect?: V3RlsSqlDialect;
  readonly quoteIdentifiers?: boolean;
}

export interface V3RlsRowEvaluateInput extends V3RlsDomainExtensionHooks {
  readonly row: Readonly<Record<string, unknown>>;
  readonly rule?: EffectiveDataSourcePermission | null;
  readonly policy?: DataSourcePolicyV3 | null;
  readonly policies?: readonly V3RlsPolicyEntry[];
  readonly userContext?: V3RlsUserContext;
  readonly catalog?: DomainPermissionsCatalog;
  readonly dataSourceKey?: string;
  readonly schemaCols?: V3RlsSchemaColumnMap;
  readonly fieldTypes?: ReadonlyMap<string, DataSourceFieldType> | Readonly<Record<string, DataSourceFieldType>>;
  readonly orgIndex?: V3RlsOrgIndex;
  readonly dynamicOrgNodes?: readonly V3RlsDynamicOrgNodeInput[];
  readonly rowAccessor?: DataSourceRowAccessor;
  readonly rawFieldValuesAccessor?: DataSourceRowAccessor;
  readonly orgMatcher?: DataSourceOrgHierarchyMatcher;
}

export interface V3RlsFilterRowsInput<TRow extends Readonly<Record<string, unknown>> = Record<string, unknown>>
  extends Omit<V3RlsRowEvaluateInput, 'row' | 'rowAccessor'> {
  readonly rows: readonly TRow[];
  readonly buildRowAccessor?: (row: TRow, orgIndex: V3RlsOrgIndex) => DataSourceRowAccessor;
}

export const SAFE_V3_RLS_SQL_COLUMN_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function isSafeV3RlsSqlIdentifier(name: string): boolean {
  return SAFE_V3_RLS_SQL_COLUMN_NAME.test(name);
}

export function dedupV3RlsNonEmpty(values: readonly (string | undefined | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export function dedupV3RlsLower(values: readonly (string | undefined | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (typeof val !== 'string') continue;
    const lower = val.trim().toLowerCase();
    if (lower && !seen.has(lower)) {
      seen.add(lower);
      out.push(lower);
    }
  }
  return out;
}

export function escapeV3RlsSqlLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

export function reindexV3RlsSqlPlaceholders(sql: string, offset: number): string {
  if (offset === 0) return sql;
  return sql.replace(/\$(\d+)\b/g, (_match, rawIdx: string) => `$${Number(rawIdx) + offset}`);
}

export function expandV3RlsUserIdTokens(values: readonly string[]): string[] {
  const tokens = new Set<string>();
  for (const raw of values) {
    const lower = raw.trim().toLowerCase();
    if (!lower) continue;
    tokens.add(lower);
    if (lower.startsWith('feishu:')) {
      const stripped = lower.slice('feishu:'.length).trim();
      if (stripped) tokens.add(stripped);
    } else {
      tokens.add(`feishu:${lower}`);
    }
  }
  return Array.from(tokens);
}

const V3_RLS_LEVEL_PREFIX_ORG_TOKEN_RE = /^l([2-9]|\d{2,}):([^:]+):(.+)$/i;

export interface ParsedV3RlsLevelPrefixedOrgToken {
  readonly level: number;
  readonly l1Raw: string;
  readonly l1Key: string;
  readonly subSegs: readonly string[];
  readonly composite: string;
}

export function parseV3RlsLevelPrefixedOrgToken(
  raw: string,
  orgIndex: V3RlsOrgIndex,
): ParsedV3RlsLevelPrefixedOrgToken | null {
  const match = V3_RLS_LEVEL_PREFIX_ORG_TOKEN_RE.exec(raw.trim());
  if (!match) return null;
  const level = Number(match[1]);
  const l1Raw = match[2]!.trim();
  const tailRaw = match[3]!.trim();
  if (!l1Raw || !tailRaw || !Number.isFinite(level) || level < 2) return null;
  const subSegs = tailRaw
    .split(':')
    .map((s) => s.trim())
    .filter(Boolean);
  if (subSegs.length === 0) return null;
  const l1Nodes = orgIndex.byToken.get(l1Raw.toLowerCase()) ?? [];
  const l1Key = l1Nodes.find((n) => n.level === 1)?.key ?? l1Raw;
  return {
    level,
    l1Raw,
    l1Key,
    subSegs,
    composite: `${l1Key}::${subSegs.join('::')}`,
  };
}

export function buildV3RlsOrgIndex(
  catalog?: DomainPermissionsCatalog,
  dynamicNodes?: readonly V3RlsDynamicOrgNodeInput[],
  baseIndex?: V3RlsOrgIndex,
): V3RlsOrgIndex {
  const byKey = new Map<string, V3RlsOrgNode>(baseIndex ? baseIndex.byKey : []);

  if (!baseIndex && catalog) {
    const rawCatalogNodes: Array<{
      readonly key: string;
      readonly canonicalId: string;
      readonly label: { readonly zh: string; readonly en: string };
      readonly fullLabel?: { readonly zh: string; readonly en: string };
      readonly level: number;
      readonly parentKey?: string;
      readonly aliases?: readonly string[];
    }> = [
      ...(catalog.departmentOptions ?? []),
      ...(catalog.variables ?? []).flatMap((v) =>
        v.kind === 'org_hierarchy' ? (v.nodes ?? ([] as readonly DomainPermissionOrgHierarchyNode[])) : [],
      ),
    ];
    for (const raw of rawCatalogNodes) {
      const existing = byKey.get(raw.key);
      const mergedTokens = dedupV3RlsLower([
        ...(existing?.tokensLower ?? []),
        raw.key,
        raw.canonicalId,
        raw.label.zh,
        raw.label.en,
        raw.fullLabel?.zh,
        raw.fullLabel?.en,
        ...(raw.aliases ?? []),
      ]);
      byKey.set(raw.key, {
        key: raw.key,
        canonicalId: raw.canonicalId,
        level: raw.level,
        ...(raw.parentKey !== undefined
          ? { parentKey: raw.parentKey }
          : existing?.parentKey !== undefined
            ? { parentKey: existing.parentKey }
            : {}),
        tokensLower: mergedTokens,
      });
    }
  }

  let hasDynamicNodes = baseIndex?.hasDynamicNodes ?? false;
  if (Array.isArray(dynamicNodes) && dynamicNodes.length > 0) {
    for (const item of dynamicNodes) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.key !== 'string' || !item.key.trim()) continue;
      const key = item.key.trim();
      const canonicalId =
        typeof item.canonicalId === 'string' && item.canonicalId.trim()
          ? item.canonicalId.trim()
          : key;
      const parentKey =
        typeof item.parentKey === 'string' && item.parentKey.trim()
          ? item.parentKey.trim()
          : undefined;
      const rawLevel =
        typeof item.depth === 'number' && Number.isFinite(item.depth)
          ? item.depth
          : typeof item.level === 'number' && Number.isFinite(item.level)
            ? item.level
            : 1;
      const rawTokens = Array.isArray(item.tokens)
        ? item.tokens.filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
      const existing = byKey.get(key);
      const mergedTokens = dedupV3RlsLower([
        ...(existing?.tokensLower ?? []),
        key,
        canonicalId,
        ...rawTokens,
      ]);
      byKey.set(key, {
        key,
        canonicalId: existing?.canonicalId ?? canonicalId,
        level: existing?.level ?? rawLevel,
        ...(existing?.parentKey !== undefined
          ? { parentKey: existing.parentKey }
          : parentKey !== undefined
            ? { parentKey }
            : {}),
        tokensLower: mergedTokens,
      });
      hasDynamicNodes = true;
    }
  }

  const byToken = new Map<string, V3RlsOrgNode[]>();
  const childrenByParent = new Map<string, V3RlsOrgNode[]>();
  for (const node of byKey.values()) {
    for (const token of node.tokensLower) {
      const list = byToken.get(token);
      if (list) {
        if (!list.includes(node)) list.push(node);
      } else {
        byToken.set(token, [node]);
      }
    }
    if (node.parentKey) {
      const children = childrenByParent.get(node.parentKey);
      if (children) {
        if (!children.includes(node)) children.push(node);
      } else {
        childrenByParent.set(node.parentKey, [node]);
      }
    }
  }

  return {
    byKey,
    byToken,
    childrenByParent,
    hasDynamicNodes,
  };
}

export function canonicalizeV3RlsCompositeOrgTargetValues(
  values: readonly string[],
  orgIndex: V3RlsOrgIndex,
): string[] {
  const out = new Set<string>();
  const enqueueComposite = (trimmed: string) => {
    const sep = trimmed.indexOf('::');
    if (sep <= 0) return;
    const first = trimmed.slice(0, sep).trim();
    const rest = trimmed.slice(sep + 2).trim();
    if (!first || !rest) return;

    const firstNodes = orgIndex.byToken.get(first.toLowerCase()) ?? [];
    const firstL2 = firstNodes.find((n) => n.level >= 2);
    if (firstL2) {
      out.add(`${firstL2.key}::${rest}`);
    }

    const l1Keys = new Set(firstNodes.filter((n) => n.level === 1).map((n) => n.key));
    for (const l1Key of l1Keys) {
      out.add(`${l1Key}::${rest}`);
    }
    const restSep = rest.indexOf('::');
    if (restSep > 0) {
      const l2Head = rest.slice(0, restSep).trim();
      const l2Tail = rest.slice(restSep + 2).trim();
      if (l2Head && l2Tail && l1Keys.size > 0) {
        const headCandidates = orgIndex.byToken.get(l2Head.toLowerCase()) ?? [];
        const matchedL2 = headCandidates.find(
          (n) => n.level >= 2 && Boolean(n.parentKey && l1Keys.has(n.parentKey)),
        );
        if (matchedL2) {
          out.add(`${matchedL2.key}::${l2Tail}`);
        }
      }
    }
  };

  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    out.add(trimmed);
    const parsedLevel = parseV3RlsLevelPrefixedOrgToken(trimmed, orgIndex);
    if (parsedLevel) {
      out.add(parsedLevel.composite);
      enqueueComposite(parsedLevel.composite);
      continue;
    }
    enqueueComposite(trimmed);
  }
  return Array.from(out);
}

export function collectV3RlsAncestorNodes(
  node: V3RlsOrgNode,
  orgIndex: V3RlsOrgIndex,
): V3RlsOrgNode[] {
  const out: V3RlsOrgNode[] = [];
  const visited = new Set<string>([node.key]);
  let currParentKey = node.parentKey;
  while (currParentKey && !visited.has(currParentKey)) {
    visited.add(currParentKey);
    const parent = orgIndex.byKey.get(currParentKey);
    if (!parent) break;
    out.push(parent);
    currParentKey = parent.parentKey;
  }
  return out;
}

export function collectV3RlsDescendantNodes(
  node: V3RlsOrgNode,
  targetMap: Map<string, V3RlsOrgNode>,
  orgIndex: V3RlsOrgIndex,
  visited = new Set<string>(),
): void {
  if (visited.has(node.key)) return;
  visited.add(node.key);
  for (const child of orgIndex.childrenByParent.get(node.key) ?? []) {
    targetMap.set(child.key, child);
    collectV3RlsDescendantNodes(child, targetMap, orgIndex, visited);
  }
}

export function resolveV3RlsRootL1Ancestor(
  node: V3RlsOrgNode,
  orgIndex: V3RlsOrgIndex,
): V3RlsOrgNode | undefined {
  const ancestors = collectV3RlsAncestorNodes(node, orgIndex);
  return (
    ancestors.find((a) => a.level === 1) ??
    (node.parentKey ? orgIndex.byKey.get(node.parentKey) : undefined)
  );
}

function collectV3RlsNodeTokens(
  node: V3RlsOrgNode,
  extraNodeTokensResolver?: (node: V3RlsOrgNode) => readonly string[],
): string[] {
  const extra = extraNodeTokensResolver ? extraNodeTokensResolver(node) : [];
  return dedupV3RlsLower([...node.tokensLower, ...extra]);
}

function resolveV3RlsCatalogNodesForRawTarget(
  raw: string,
  orgIndex: V3RlsOrgIndex,
): readonly V3RlsOrgNode[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const byKey = orgIndex.byKey.get(trimmed);
  if (byKey) {
    return [byKey];
  }
  const lower = trimmed.toLowerCase();
  const direct = orgIndex.byToken.get(lower);
  if (direct && direct.length > 0) {
    if (direct.length === 1 || !orgIndex.hasDynamicNodes) {
      return direct;
    }
    const exactMatch = direct.find(
      (n) => n.key.toLowerCase() === lower || n.canonicalId.toLowerCase() === lower,
    );
    return exactMatch ? [exactMatch] : direct;
  }
  if (trimmed.includes('::')) {
    const sep = trimmed.indexOf('::');
    const l1Raw = trimmed.slice(0, sep).trim().toLowerCase();
    const l2Raw = trimmed.slice(sep + 2).trim().toLowerCase();
    if (l2Raw) {
      const l1Nodes = orgIndex.byToken.get(l1Raw) ?? [];
      const l1Keys = new Set(l1Nodes.map((n) => n.key));
      const l2Candidates = orgIndex.byToken.get(l2Raw) ?? [];
      if (l1Keys.size > 0) {
        return l2Candidates.filter((n) => n.parentKey && l1Keys.has(n.parentKey));
      }
      return l1Raw ? [] : l2Candidates;
    }
  }
  return [];
}

export function expandV3RlsOrgTargetTokens(
  values: readonly string[],
  orgIndex: V3RlsOrgIndex,
  options: {
    readonly extraNodeTokensResolver?: (node: V3RlsOrgNode) => readonly string[];
    readonly includeParentL1ForL2?: boolean;
  } = {},
): string[] {
  const tokens = new Set<string>();
  const collectDescTokens = (node: V3RlsOrgNode, visited = new Set<string>()): void => {
    if (visited.has(node.key)) return;
    visited.add(node.key);
    for (const t of collectV3RlsNodeTokens(node, options.extraNodeTokensResolver)) {
      tokens.add(t);
    }
    for (const child of orgIndex.childrenByParent.get(node.key) ?? []) {
      collectDescTokens(child, visited);
    }
  };

  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    tokens.add(lower);

    let matched = orgIndex.byToken.get(lower);
    if ((!matched || matched.length === 0) && trimmed.includes('::')) {
      const sep = trimmed.indexOf('::');
      const l1Raw = trimmed.slice(0, sep).trim().toLowerCase();
      const l2Raw = trimmed.slice(sep + 2).trim().toLowerCase();
      if (l2Raw) {
        const l1Nodes = orgIndex.byToken.get(l1Raw) ?? [];
        const l1Keys = new Set(l1Nodes.map((n) => n.key));
        const l2Candidates = orgIndex.byToken.get(l2Raw) ?? [];
        if (l1Keys.size > 0) {
          for (const l1Key of l1Keys) {
            tokens.add(`${l1Key.toLowerCase()}::${l2Raw}`);
          }
          matched = l2Candidates.filter((n) => n.parentKey && l1Keys.has(n.parentKey));
          if (matched.length === 0 && options.includeParentL1ForL2) {
            for (const l1Node of l1Nodes) {
              const rootL1 = l1Node.level === 1 ? l1Node : resolveV3RlsRootL1Ancestor(l1Node, orgIndex);
              if (rootL1) {
                for (const pt of collectV3RlsNodeTokens(rootL1, options.extraNodeTokensResolver)) {
                  tokens.add(pt);
                }
              }
            }
          }
        } else {
          matched = l1Raw ? [] : l2Candidates;
          if (l1Raw && options.includeParentL1ForL2) {
            tokens.add(l1Raw);
          }
        }
      }
    }

    if (matched && matched.length > 0) {
      for (const node of matched) {
        collectDescTokens(node);
        if (options.includeParentL1ForL2 && node.level >= 2) {
          const parent = resolveV3RlsRootL1Ancestor(node, orgIndex);
          if (parent) {
            for (const pt of collectV3RlsNodeTokens(parent, options.extraNodeTokensResolver)) {
              tokens.add(pt);
            }
          }
        }
      }
    }
  }
  return Array.from(tokens);
}

export function createV3RlsOrgHierarchyMatcher(
  orgIndex: V3RlsOrgIndex,
  options: {
    readonly baseCatalogMatcher?: DataSourceOrgHierarchyMatcher;
  } = {},
): DataSourceOrgHierarchyMatcher {
  const resolveKeys = (raw: string): readonly string[] => {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    const directKey = orgIndex.byKey.get(trimmed);
    if (directKey) {
      return [directKey.key];
    }
    const parsedLevel = parseV3RlsLevelPrefixedOrgToken(trimmed, orgIndex);
    const effective = parsedLevel ? parsedLevel.composite : trimmed;
    const lower = effective.toLowerCase();
    if (effective.includes('::')) {
      const parts = effective
        .split('::')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        const currParents = orgIndex.byToken.get(parts[0]!.toLowerCase()) ?? [];
        let matched: readonly V3RlsOrgNode[] = currParents;
        let bestMatched: readonly V3RlsOrgNode[] = currParents;
        let bestIdx = currParents.length > 0 ? 1 : 0;
        for (let idx = 1; idx < parts.length; idx += 1) {
          const parentKeys = new Set(matched.map((n) => n.key));
          const segCandidates = orgIndex.byToken.get(parts[idx]!.toLowerCase()) ?? [];
          const scoped = segCandidates.filter((n) => n.parentKey && parentKeys.has(n.parentKey));
          if (scoped.length > 0) {
            matched = scoped;
            bestMatched = scoped;
            bestIdx = idx + 1;
          } else {
            matched = [];
            break;
          }
        }
        if (matched.length > 0) {
          return matched.map((n) => n.key);
        }
        if (bestMatched.length > 0 && bestIdx > 0 && bestIdx < parts.length) {
          const tail = parts.slice(bestIdx).join('::');
          return dedupV3RlsNonEmpty([
            ...bestMatched.map((n) => `${n.key}::${tail}`),
            effective,
          ]);
        }
      }
    }
    const hits = orgIndex.byToken.get(lower);
    if (hits && hits.length === 1) {
      return [hits[0]!.key];
    }
    if (hits && hits.length > 1) {
      const exactKeyHit = hits.find(
        (h) => h.key.toLowerCase() === lower || h.canonicalId.toLowerCase() === lower,
      );
      if (exactKeyHit) {
        return [exactKeyHit.key];
      }
      if (!orgIndex.hasDynamicNodes) {
        return hits.map((h) => h.key);
      }
      return [effective];
    }
    return [effective];
  };

  const isSame = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

  const isUnder = (childKey: string, targetKey: string): boolean => {
    if (isSame(childKey, targetKey)) return true;
    const childLower = childKey.toLowerCase();
    const targetLower = targetKey.toLowerCase();
    if (childLower.startsWith(`${targetLower}::`)) return true;
    const targetNode = orgIndex.byKey.get(targetKey);
    if (targetNode) {
      for (const tok of targetNode.tokensLower) {
        if (tok.includes('::') && childLower.startsWith(`${tok}::`)) {
          return true;
        }
      }
    }
    const walkUpFrom = (startKey: string): boolean => {
      let curr: string | undefined = startKey;
      const visited = new Set<string>();
      while (curr && !visited.has(curr)) {
        visited.add(curr);
        const node = orgIndex.byKey.get(curr);
        if (!node?.parentKey) break;
        if (isSame(node.parentKey, targetKey)) return true;
        curr = node.parentKey;
      }
      return false;
    };
    if (walkUpFrom(childKey)) return true;
    if (!orgIndex.byKey.has(childKey) && childKey.includes('::')) {
      let cutIdx = childKey.lastIndexOf('::');
      while (cutIdx > 0) {
        const prefixKey = childKey.slice(0, cutIdx).trim();
        if (prefixKey) {
          if (isSame(prefixKey, targetKey) || walkUpFrom(prefixKey)) {
            return true;
          }
        }
        cutIdx = childKey.lastIndexOf('::', cutIdx - 1);
      }
    }
    return false;
  };

  const matchPair = (rk: string, tk: string, mode: OrgTreeMatchMode): boolean => {
    switch (mode) {
      case 'exact':
        return isSame(rk, tk);
      case 'self_and_descendants':
        return isUnder(rk, tk);
      case 'self_and_ancestors':
        return isUnder(tk, rk);
      case 'ancestors_self_and_descendants':
        return isUnder(rk, tk) || isUnder(tk, rk);
    }
  };

  return (
    rowValues: readonly string[],
    targetValues: readonly string[],
    operator: DataSourceExpressionOperator,
    orgTreeMode?: OrgTreeMatchMode,
  ): boolean => {
    const canonicalTargets = canonicalizeV3RlsCompositeOrgTargetValues(targetValues, orgIndex);
    if (
      options.baseCatalogMatcher &&
      options.baseCatalogMatcher(rowValues, canonicalTargets, operator, orgTreeMode)
    ) {
      return true;
    }
    const effectiveMode: OrgTreeMatchMode =
      orgTreeMode ??
      (operator === 'in' || operator === 'not_in' ? 'exact' : 'self_and_descendants');
    for (const rv of rowValues) {
      const rKeys = resolveKeys(rv);
      for (const tv of canonicalTargets) {
        const tKeys = resolveKeys(tv);
        for (const rk of rKeys) {
          for (const tk of tKeys) {
            if (matchPair(rk, tk, effectiveMode)) {
              return true;
            }
          }
        }
      }
    }
    return false;
  };
}

function buildFieldTypeMapFromSources(
  catalog?: DomainPermissionsCatalog,
  dataSourceKey?: string,
  explicitFieldTypes?:
    | ReadonlyMap<string, DataSourceFieldType>
    | Readonly<Record<string, DataSourceFieldType>>,
): Map<string, DataSourceFieldType> {
  const map = new Map<string, DataSourceFieldType>();
  if (explicitFieldTypes) {
    if (explicitFieldTypes instanceof Map) {
      for (const [k, v] of explicitFieldTypes.entries()) {
        map.set(k, v);
      }
    } else {
      for (const [k, v] of Object.entries(explicitFieldTypes)) {
        map.set(k, v);
      }
    }
  }
  const registerDs = (ds: DomainPermissionDataSourceMeta) => {
    for (const field of ds.fields ?? []) {
      if (!map.has(field.key)) {
        map.set(field.key, field.type);
      }
      for (const legacyKey of field.legacyKeys ?? []) {
        const trimmed = legacyKey.trim();
        if (trimmed && !map.has(trimmed)) {
          map.set(trimmed, field.type);
        }
      }
    }
  };
  if (catalog?.dataSources) {
    if (dataSourceKey) {
      const matched = catalog.dataSources.find((d) => d.key === dataSourceKey);
      if (matched) registerDs(matched);
    } else {
      for (const ds of catalog.dataSources) {
        registerDs(ds);
      }
    }
  }
  return map;
}

export function getV3RlsAllowlistedCols(
  schemaCols: V3RlsSchemaColumnMap,
  field: string,
): readonly string[] {
  if (!Object.prototype.hasOwnProperty.call(schemaCols, field)) {
    return [];
  }
  const cols = schemaCols[field];
  if (!cols || cols.length === 0) {
    return [];
  }
  return cols.filter((col) => SAFE_V3_RLS_SQL_COLUMN_NAME.test(col));
}

export function normalizeV3RlsClauses(
  clauses: readonly ResolvedDataSourceExpressionClause[],
  options: {
    readonly schemaCols?: V3RlsSchemaColumnMap;
    readonly fieldTypes?: ReadonlyMap<string, DataSourceFieldType>;
    readonly enforceFieldAllowlist?: boolean;
  } = {},
  depth = 1,
): ResolvedDataSourceExpressionClause[] {
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH + 2) {
    return [];
  }
  return clauses.map((clause) => normalizeV3RlsClauseRecursive(clause, options, depth));
}

function normalizeV3RlsClauseRecursive(
  clause: ResolvedDataSourceExpressionClause,
  options: {
    readonly schemaCols?: V3RlsSchemaColumnMap;
    readonly fieldTypes?: ReadonlyMap<string, DataSourceFieldType>;
    readonly enforceFieldAllowlist?: boolean;
  },
  depth: number,
): ResolvedDataSourceExpressionClause {
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH + 2) {
    return { combinator: clause.combinator, conditions: [] };
  }
  const normalizedConditions = (clause.conditions ?? []).map((cond) => {
    const isKnownField =
      options.schemaCols !== undefined
        ? getV3RlsAllowlistedCols(options.schemaCols, cond.field).length > 0
        : options.fieldTypes !== undefined
          ? options.fieldTypes.has(cond.field)
          : options.enforceFieldAllowlist === true
            ? false
            : true;
    if (!isKnownField) {
      return { ...cond, emptyUserAttribute: true };
    }
    if (cond.fieldType !== undefined) {
      return cond;
    }
    const inferred = options.fieldTypes?.get(cond.field);
    return inferred !== undefined ? { ...cond, fieldType: inferred } : cond;
  });
  const normalizedGroups =
    clause.groups && clause.groups.length > 0
      ? clause.groups.map((g) => normalizeV3RlsClauseRecursive(g, options, depth + 1))
      : undefined;
  return {
    ...clause,
    conditions: normalizedConditions,
    ...(normalizedGroups ? { groups: normalizedGroups } : {}),
  };
}

function resolveUserContextTokens(userContext?: V3RlsUserContext): string[] {
  if (!userContext) return [];
  const raw: Array<string | undefined | null> = [
    userContext.userId,
    userContext.openId,
    userContext.email,
    userContext.name,
    ...(userContext.userTokens ?? []),
  ];
  return dedupV3RlsNonEmpty(raw);
}

function resolveUserContextAttribute(
  attribute: DataSourceUserAttributeKey,
  userContext: V3RlsUserContext | undefined,
  orgIndex: V3RlsOrgIndex,
): string[] {
  if (!userContext) return [];
  switch (attribute) {
    case 'user.userId':
      return dedupV3RlsNonEmpty([userContext.userId]);
    case 'user.openId':
      return dedupV3RlsNonEmpty([
        userContext.openId,
        userContext.userId?.startsWith('feishu:')
          ? userContext.userId.slice('feishu:'.length)
          : undefined,
      ]);
    case 'user.email':
      return dedupV3RlsNonEmpty([userContext.email]);
    case 'user.name':
      return dedupV3RlsNonEmpty([userContext.name]);
    case 'user.l1Dept': {
      if (userContext.l1OrgKeys && userContext.l1OrgKeys.length > 0) {
        return dedupV3RlsNonEmpty(userContext.l1OrgKeys);
      }
      const roots: string[] = [];
      for (const k of userContext.orgUnitKeys ?? []) {
        const node = orgIndex.byKey.get(k);
        if (!node) {
          roots.push(k);
        } else if (node.level === 1) {
          roots.push(node.key);
        } else {
          const root = resolveV3RlsRootL1Ancestor(node, orgIndex);
          roots.push(root?.key ?? node.key);
        }
      }
      return dedupV3RlsNonEmpty(roots);
    }
    case 'user.l2Dept': {
      if (userContext.l2OrgKeys && userContext.l2OrgKeys.length > 0) {
        return dedupV3RlsNonEmpty(userContext.l2OrgKeys);
      }
      return dedupV3RlsNonEmpty(userContext.orgUnitKeys ?? []);
    }
    case 'user.orgSubtree':
      return dedupV3RlsNonEmpty([
        ...(userContext.orgSubtreeKeys ?? []),
        ...(userContext.orgUnitKeys ?? []),
      ]);
  }
}

function mapV3OrgOperatorToMode(op: DataSourceConditionOperatorV3): OrgTreeMatchMode | undefined {
  switch (op) {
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

function resolveV3ConditionGroupToClause(
  group: DataSourceConditionGroupV3,
  userContext: V3RlsUserContext | undefined,
  fieldTypes: ReadonlyMap<string, DataSourceFieldType>,
  orgIndex: V3RlsOrgIndex,
  entityRelations: readonly V3RlsEntityRelationBinding[] | undefined,
  depth = 1,
): ResolvedDataSourceExpressionClause {
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH + 2) {
    return { combinator: group.combinator === 'and' ? 'all' : 'any', conditions: [] };
  }
  const relationByField = new Map<string, V3RlsEntityRelationBinding>();
  for (const rel of entityRelations ?? []) {
    relationByField.set(rel.field, rel);
  }

  const conditions: ResolvedDataSourceCondition[] = (group.conditions ?? []).map((cond) => {
    const rel = relationByField.get(cond.field);
    const inferredFieldType: DataSourceFieldType | undefined =
      fieldTypes.get(cond.field) ??
      (rel ? (rel.targetEntity === 'user' ? 'user_id' : 'org_hierarchy') : undefined);

    if (cond.operator === 'is_current_user') {
      const userTokens = resolveUserContextTokens(userContext);
      return {
        field: cond.field,
        operator: 'in',
        values: userTokens,
        fieldType: inferredFieldType ?? 'user_id',
        ...(userTokens.length === 0 ? { emptyUserAttribute: true } : {}),
      };
    }

    if (cond.operator === 'org_matches_user') {
      const mode: OrgTreeMatchMode =
        cond.orgTreeMode ??
        (cond.valueSource?.kind === 'current_user_org' ? cond.valueSource.orgTreeMode : undefined) ??
        rel?.orgTreeMode ??
        'self_and_descendants';
      const orgKeys = dedupV3RlsNonEmpty(userContext?.orgUnitKeys ?? []);
      return {
        field: cond.field,
        operator: mode === 'exact' ? 'in' : 'org_subtree_of',
        values: orgKeys,
        fieldType: 'org_hierarchy',
        orgTreeMode: mode,
        ...(orgKeys.length === 0 ? { emptyUserAttribute: true } : {}),
      };
    }

    const explicitOrgMode = mapV3OrgOperatorToMode(cond.operator);
    if (explicitOrgMode) {
      let vals: string[] = [];
      let isDynamic = false;
      if (cond.valueSource?.kind === 'current_user_org') {
        isDynamic = true;
        vals = dedupV3RlsNonEmpty(userContext?.orgUnitKeys ?? []);
      } else if (cond.valueSource?.kind === 'user_attribute') {
        isDynamic = true;
        vals = resolveUserContextAttribute(cond.valueSource.attribute, userContext, orgIndex);
      } else if (cond.valueSource?.kind === 'literal') {
        vals = dedupV3RlsNonEmpty(cond.valueSource.values);
      }
      return {
        field: cond.field,
        operator: explicitOrgMode === 'exact' ? 'in' : 'org_subtree_of',
        values: vals,
        fieldType: 'org_hierarchy',
        orgTreeMode: explicitOrgMode,
        ...(isDynamic && vals.length === 0 ? { emptyUserAttribute: true } : {}),
      };
    }

    let values: string[] = [];
    let isDynamic = false;
    let orgTreeMode: OrgTreeMatchMode | undefined = cond.orgTreeMode ?? rel?.orgTreeMode;

    if (cond.valueSource?.kind === 'current_user') {
      isDynamic = true;
      values = resolveUserContextTokens(userContext);
    } else if (cond.valueSource?.kind === 'current_user_org') {
      isDynamic = true;
      values = dedupV3RlsNonEmpty(userContext?.orgUnitKeys ?? []);
      orgTreeMode = orgTreeMode ?? cond.valueSource.orgTreeMode;
    } else if (cond.valueSource?.kind === 'user_attribute') {
      isDynamic = true;
      values = resolveUserContextAttribute(cond.valueSource.attribute, userContext, orgIndex);
      orgTreeMode = orgTreeMode ?? cond.valueSource.orgTreeMode;
    } else if (cond.valueSource?.kind === 'literal') {
      values = dedupV3RlsNonEmpty(cond.valueSource.values);
      orgTreeMode = orgTreeMode ?? cond.valueSource.orgTreeMode;
    }

    return {
      field: cond.field,
      operator: cond.operator as DataSourceExpressionOperator,
      values,
      ...(inferredFieldType !== undefined ? { fieldType: inferredFieldType } : {}),
      ...(orgTreeMode !== undefined ? { orgTreeMode } : {}),
      ...(isDynamic && values.length === 0 ? { emptyUserAttribute: true } : {}),
    };
  });

  const subGroups =
    group.groups && group.groups.length > 0
      ? group.groups.map((sub) =>
          resolveV3ConditionGroupToClause(
            sub,
            userContext,
            fieldTypes,
            orgIndex,
            entityRelations,
            depth + 1,
          ),
        )
      : undefined;

  return {
    combinator: group.combinator === 'and' ? 'all' : 'any',
    conditions,
    ...(subGroups ? { groups: subGroups } : {}),
  };
}

export function resolveV3RlsPolicyToEffectiveRule(
  policy: DataSourcePolicyV3,
  userContext: V3RlsUserContext | undefined,
  options: {
    readonly catalog?: DomainPermissionsCatalog;
    readonly dataSourceKey?: string;
    readonly fieldTypes?: ReadonlyMap<string, DataSourceFieldType>;
    readonly orgIndex?: V3RlsOrgIndex;
    readonly entityRelations?: readonly V3RlsEntityRelationBinding[];
  } = {},
): EffectiveDataSourcePermission {
  if (!policy.enabled) {
    return {
      allowed: false,
      mode: 'denied',
      allowedValues: [],
      enabled: false,
    };
  }
  if (policy.recordScope.kind === 'all') {
    return {
      allowed: true,
      mode: 'all',
      allowedValues: ['*'],
      enabled: true,
      actions: policy.actions,
      recordScopeKind: 'all',
      ...(policy.fieldPermissions ? { fieldPermissions: policy.fieldPermissions } : {}),
      ...(policy.viewPermissions ? { viewPermissions: policy.viewPermissions } : {}),
    };
  }

  const orgIndex = options.orgIndex ?? buildV3RlsOrgIndex(options.catalog);
  const fieldTypes =
    options.fieldTypes ?? buildFieldTypeMapFromSources(options.catalog, options.dataSourceKey);

  if (policy.recordScope.kind === 'related_to_me') {
    const combinator = policy.recordScope.combinator === 'and' ? 'all' : 'any';
    const userTokens = resolveUserContextTokens(userContext);
    const orgKeys = dedupV3RlsNonEmpty(userContext?.orgUnitKeys ?? []);
    const conditions: ResolvedDataSourceCondition[] = policy.recordScope.targets.map((target) => {
      if (target.kind === 'user_field') {
        return {
          field: target.field,
          operator: 'in',
          values: userTokens,
          fieldType: 'user_id',
          ...(userTokens.length === 0 ? { emptyUserAttribute: true } : {}),
        };
      }
      return {
        field: target.field,
        operator: target.orgTreeMode === 'exact' ? 'in' : 'org_subtree_of',
        values: orgKeys,
        fieldType: 'org_hierarchy',
        orgTreeMode: target.orgTreeMode,
        ...(orgKeys.length === 0 ? { emptyUserAttribute: true } : {}),
      };
    });
    return {
      allowed: true,
      mode: 'expression',
      allowedValues: [],
      enabled: true,
      actions: policy.actions,
      recordScopeKind: 'related_to_me',
      relatedToMeCombinator: policy.recordScope.combinator ?? 'or',
      expressions: [{ combinator, conditions }],
      ...(policy.fieldPermissions ? { fieldPermissions: policy.fieldPermissions } : {}),
      ...(policy.viewPermissions ? { viewPermissions: policy.viewPermissions } : {}),
    };
  }

  const clause = resolveV3ConditionGroupToClause(
    policy.recordScope.conditionGroup,
    userContext,
    fieldTypes,
    orgIndex,
    options.entityRelations,
    1,
  );
  return {
    allowed: true,
    mode: 'expression',
    allowedValues: [],
    enabled: true,
    actions: policy.actions,
    recordScopeKind: 'conditions',
    expressions: [clause],
    ...(policy.fieldPermissions ? { fieldPermissions: policy.fieldPermissions } : {}),
    ...(policy.viewPermissions ? { viewPermissions: policy.viewPermissions } : {}),
  };
}

function resolveSqlDialectHelpers(dialect: V3RlsSqlDialect, quoteIdentifiers: boolean) {
  const isPg = dialect === 'postgres';
  const textType = isPg ? 'TEXT' : 'VARCHAR';
  const ident = (col: string): string => (quoteIdentifiers ? `"${col}"` : col);
  const castText = (col: string): string => `CAST(${ident(col)} AS ${textType})`;
  const trimText = (col: string): string => `TRIM(${castText(col)})`;
  const lowerTrimText = (col: string): string => `LOWER(${trimText(col)})`;
  const nonEmptyText = (col: string): string => `(${ident(col)} IS NOT NULL AND ${trimText(col)} <> '')`;
  const emptyText = (col: string): string => `(${ident(col)} IS NULL OR ${trimText(col)} = '')`;
  const listContains = (
    ph: string,
    expr: string,
    kind: 'varchar' | 'double' | 'date' | 'boolean',
  ): string => {
    if (isPg) {
      const pgType =
        kind === 'varchar'
          ? 'text[]'
          : kind === 'double'
            ? 'double precision[]'
            : kind === 'date'
              ? 'text[]'
              : 'boolean[]';
      return `${expr} = ANY(${ph}::${pgType})`;
    }
    const duckType =
      kind === 'varchar'
        ? 'VARCHAR[]'
        : kind === 'double'
          ? 'DOUBLE[]'
          : kind === 'date'
            ? 'DATE[]'
            : 'BOOLEAN[]';
    return `list_contains(${ph}::${duckType}, ${expr})`;
  };
  const normOrgPathExpr = (col: string): string =>
    `LOWER(REGEXP_REPLACE(${trimText(col)}, '\\s*/\\s*', ' / ', 'g'))`;
  const orgPathMaxDepthGuard = (col: string, maxDepth: number): string =>
    isPg
      ? `(${ident(col)} IS NULL OR ${trimText(col)} = '' OR cardinality(string_to_array(${trimText(col)}, '/')) <= ${maxDepth})`
      : `(${ident(col)} IS NULL OR ${trimText(col)} = '' OR len(string_split(${trimText(col)}, '/')) <= ${maxDepth})`;
  return {
    isPg,
    ident,
    castText,
    trimText,
    lowerTrimText,
    nonEmptyText,
    emptyText,
    listContains,
    normOrgPathExpr,
    orgPathMaxDepthGuard,
  };
}

function resolveV3RlsEffectiveOrgTreeMode(cond: ResolvedDataSourceCondition): OrgTreeMatchMode {
  if (cond.orgTreeMode) {
    return cond.orgTreeMode;
  }
  if (cond.operator === 'in' || cond.operator === 'not_in') {
    return 'exact';
  }
  return 'self_and_descendants';
}

function resolveOrgColumnRoles(roles?: V3RlsOrgColumnRoles) {
  return {
    l1Set: new Set(roles?.l1Columns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.l1Columns),
    l2Set: new Set(roles?.l2Columns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.l2Columns),
    l3Set: new Set(roles?.l3Columns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.l3Columns),
    orgUnitIdSet: new Set(roles?.orgUnitIdColumns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.orgUnitIdColumns),
    orgPathSet: new Set(roles?.orgPathColumns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.orgPathColumns),
    structuredPathSet: new Set(
      roles?.structuredPathColumns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.structuredPathColumns,
    ),
  };
}

export function compileV3RlsOrgConditionSql(
  cond: ResolvedDataSourceCondition,
  cols: readonly string[],
  bindParam: (value: unknown) => string,
  options: {
    readonly orgIndex: V3RlsOrgIndex;
    readonly orgColumnRoles?: V3RlsOrgColumnRoles;
    readonly unassignedTokensLower?: readonly string[];
    readonly extraNodeTokensResolver?: (node: V3RlsOrgNode) => readonly string[];
    readonly includeParentL1ForL2?: boolean;
    readonly sliceL1GuardCols?: readonly string[];
    readonly dialect?: V3RlsSqlDialect;
    readonly quoteIdentifiers?: boolean;
  },
): string {
  const trimmedValues = dedupV3RlsNonEmpty(cond.values);
  if (trimmedValues.length === 0) {
    return '1 = 0';
  }

  const safeCols = cols.filter((c) => SAFE_V3_RLS_SQL_COLUMN_NAME.test(c));
  if (safeCols.length === 0) {
    return '1 = 0';
  }

  const orgIndex = options.orgIndex;
  const effectiveMode = resolveV3RlsEffectiveOrgTreeMode(cond);
  const dialect = options.dialect ?? 'duckdb';
  const quoteIdentifiers = options.quoteIdentifiers ?? true;
  const h = resolveSqlDialectHelpers(dialect, quoteIdentifiers);
  const roles = resolveOrgColumnRoles(options.orgColumnRoles);
  const unassignedLower = dedupV3RlsLower(options.unassignedTokensLower ?? []);

  const scalarCols = safeCols.filter((c) => !roles.structuredPathSet.has(c));
  const l1Cols = scalarCols.filter((c) => roles.l1Set.has(c));
  const l2OnlyCols = scalarCols.filter((c) => roles.l2Set.has(c));
  const l3Cols = scalarCols.filter((c) => roles.l3Set.has(c));
  const orgUnitIdCols = scalarCols.filter((c) => roles.orgUnitIdSet.has(c));
  const hasOrgUnitIdCol = orgUnitIdCols.length > 0;
  const primaryOrgUnitIdCol = orgUnitIdCols[0];
  const hasL2DeptIdCol = scalarCols.includes('l2_dept_id');
  const hasL3DeptIdCol = scalarCols.includes('l3_dept_id');
  const orgPathCols = safeCols.filter((c) => roles.orgPathSet.has(c));
  const hasOrgPathCol = orgPathCols.length > 0;
  const primaryOrgPathCol = orgPathCols[0];
  const unifiedOrgCols = scalarCols.filter(
    (c) => !roles.l1Set.has(c) && !roles.l2Set.has(c) && !roles.l3Set.has(c) && !roles.orgUnitIdSet.has(c),
  );
  const l2Cols = [...l2OnlyCols, ...orgUnitIdCols];
  const subDeptCols = [...l2OnlyCols, ...l3Cols, ...orgUnitIdCols];
  const l1GuardCols =
    options.sliceL1GuardCols && options.sliceL1GuardCols.length > 0
      ? options.sliceL1GuardCols.filter(
          (c) => SAFE_V3_RLS_SQL_COLUMN_NAME.test(c) && !roles.structuredPathSet.has(c),
        )
      : l1Cols;

  const emptyOrUnassignedOf = (col: string): string => {
    if (unassignedLower.length === 0) {
      return h.emptyText(col);
    }
    const ph = bindParam(unassignedLower);
    return `(${h.ident(col)} IS NULL OR ${h.trimText(col)} = '' OR ${h.listContains(ph, h.lowerTrimText(col), 'varchar')})`;
  };

  const subtreeL1Nodes = new Map<string, V3RlsOrgNode>();
  const exactL1Nodes = new Map<string, V3RlsOrgNode>();
  const matchedSubNodes = new Map<string, V3RlsOrgNode>();
  const subtreeSubNodes = new Map<string, V3RlsOrgNode>();
  const rawSubtreeTokens = new Set<string>();
  const rawExactTokens = new Set<string>();
  const rawCompositePairs: Array<{
    readonly l1Tokens: readonly string[];
    readonly l1Keys: readonly string[];
    readonly l1DisplayTokens: readonly string[];
    readonly subSegs: readonly string[];
    readonly l2HeadTokens: readonly string[];
    readonly l2Variants: readonly string[];
    readonly fullVariants: readonly string[];
    readonly levelPrefixTokens: readonly string[];
    readonly isSubtree: boolean;
  }> = [];

  for (const rawInput of trimmedValues) {
    const parsedLevelTarget = parseV3RlsLevelPrefixedOrgToken(rawInput, orgIndex);
    const raw = parsedLevelTarget ? parsedLevelTarget.composite : rawInput;
    const lower = raw.toLowerCase();
    const matched = resolveV3RlsCatalogNodesForRawTarget(raw, orgIndex);

    if (matched.length > 0) {
      for (const node of matched) {
        if (effectiveMode === 'exact') {
          if (node.level === 1) {
            exactL1Nodes.set(node.key, node);
          } else {
            matchedSubNodes.set(node.key, node);
          }
        } else if (effectiveMode === 'self_and_descendants') {
          if (node.level === 1) {
            subtreeL1Nodes.set(node.key, node);
            collectV3RlsDescendantNodes(node, matchedSubNodes, orgIndex);
            collectV3RlsDescendantNodes(node, subtreeSubNodes, orgIndex);
          } else {
            matchedSubNodes.set(node.key, node);
            subtreeSubNodes.set(node.key, node);
            collectV3RlsDescendantNodes(node, matchedSubNodes, orgIndex);
            collectV3RlsDescendantNodes(node, subtreeSubNodes, orgIndex);
            if (options.includeParentL1ForL2 && !hasOrgUnitIdCol && l2Cols.length === 0 && unifiedOrgCols.length === 0) {
              const parent = resolveV3RlsRootL1Ancestor(node, orgIndex);
              if (parent && parent.level === 1) {
                subtreeL1Nodes.set(parent.key, parent);
              }
            }
          }
        } else if (effectiveMode === 'self_and_ancestors') {
          if (node.level === 1) {
            exactL1Nodes.set(node.key, node);
          } else {
            matchedSubNodes.set(node.key, node);
          }
          for (const anc of collectV3RlsAncestorNodes(node, orgIndex)) {
            if (anc.level === 1) {
              exactL1Nodes.set(anc.key, anc);
            } else {
              matchedSubNodes.set(anc.key, anc);
            }
          }
        } else {
          for (const anc of collectV3RlsAncestorNodes(node, orgIndex)) {
            if (anc.level === 1) {
              exactL1Nodes.set(anc.key, anc);
            } else {
              matchedSubNodes.set(anc.key, anc);
            }
          }
          if (node.level === 1) {
            subtreeL1Nodes.set(node.key, node);
            collectV3RlsDescendantNodes(node, matchedSubNodes, orgIndex);
            collectV3RlsDescendantNodes(node, subtreeSubNodes, orgIndex);
          } else {
            matchedSubNodes.set(node.key, node);
            subtreeSubNodes.set(node.key, node);
            collectV3RlsDescendantNodes(node, matchedSubNodes, orgIndex);
            collectV3RlsDescendantNodes(node, subtreeSubNodes, orgIndex);
          }
        }
      }
      continue;
    }

    if (raw.includes('::')) {
      const sep = raw.indexOf('::');
      const l1Raw = raw.slice(0, sep).trim();
      const l2Raw = raw.slice(sep + 2).trim();
      const l1RawLower = l1Raw.toLowerCase();
      const l2RawLower = l2Raw.toLowerCase();
      const l1Matched = resolveV3RlsCatalogNodesForRawTarget(l1Raw, orgIndex);
      const isSubtreePair =
        effectiveMode === 'self_and_descendants' ||
        effectiveMode === 'ancestors_self_and_descendants';

      const l1HeadAsSubNodes = l1Matched.filter((n) => n.level >= 2);
      if (l1HeadAsSubNodes.length > 0 && l2RawLower) {
        const parentL1Nodes: V3RlsOrgNode[] = [];
        for (const subNode of l1HeadAsSubNodes) {
          const rootL1 = resolveV3RlsRootL1Ancestor(subNode, orgIndex);
          if (rootL1 && !parentL1Nodes.includes(rootL1)) parentL1Nodes.push(rootL1);
        }
        const l1Tokens = dedupV3RlsLower(
          parentL1Nodes.flatMap((n) => collectV3RlsNodeTokens(n, options.extraNodeTokensResolver)),
        );
        const l2Variants = dedupV3RlsLower([
          lower,
          ...l1HeadAsSubNodes.flatMap((n) =>
            n.tokensLower
              .filter((t) => !t.includes('::'))
              .map((t) => `${t}::${l2RawLower}`),
          ),
        ]);
        const fullVariants = dedupV3RlsLower(
          l1HeadAsSubNodes.flatMap((n) =>
            dedupV3RlsLower([n.key, ...n.tokensLower.filter((t) => t.includes('::'))]).map(
              (t) => `${t}::${l2RawLower}`,
            ),
          ),
        );
        const l1KeysList = parentL1Nodes.map((n) => n.key);
        const l1DisplayTokens = dedupV3RlsLower(
          parentL1Nodes.flatMap((n) => n.tokensLower.filter((t) => !t.includes('::'))),
        );
        const tailPartsForPair = l2Raw
          .split('::')
          .map((p) => p.trim())
          .filter(Boolean);
        const l2HeadNode = l1HeadAsSubNodes[0];
        const l2HeadLabel =
          l2HeadNode?.tokensLower.find(
            (t) =>
              !t.includes('::') &&
              t !== l2HeadNode.key.toLowerCase() &&
              t !== l2HeadNode.canonicalId.toLowerCase(),
          ) ?? l1Raw;
        const subSegs = [l2HeadLabel, ...tailPartsForPair];
        const l2HeadTokens = dedupV3RlsLower(
          l1HeadAsSubNodes.flatMap((n) => n.tokensLower.filter((t) => !t.includes('::'))),
        );
        const depthLevel = subSegs.length + 1;
        const levelPrefixTokens = dedupV3RlsLower([
          ...(parsedLevelTarget ? [rawInput.toLowerCase()] : []),
          ...l1KeysList.flatMap((k) =>
            l2HeadTokens.map(
              (hd) => `l${depthLevel}:${k.toLowerCase()}:${hd}:${tailPartsForPair.join(':').toLowerCase()}`,
            ),
          ),
        ]);
        rawCompositePairs.push({
          l1Tokens,
          l1Keys: l1KeysList,
          l1DisplayTokens,
          subSegs,
          l2HeadTokens,
          l2Variants,
          fullVariants: dedupV3RlsLower([...fullVariants, ...levelPrefixTokens]),
          levelPrefixTokens,
          isSubtree: isSubtreePair,
        });
        if (isSubtreePair) {
          for (const fv of fullVariants) rawSubtreeTokens.add(fv);
        }
        if (
          options.includeParentL1ForL2 &&
          effectiveMode === 'self_and_descendants' &&
          !hasOrgUnitIdCol &&
          l2Cols.length === 0 &&
          unifiedOrgCols.length === 0
        ) {
          for (const p of parentL1Nodes) {
            if (p.level === 1) subtreeL1Nodes.set(p.key, p);
          }
        }
        if (
          effectiveMode === 'self_and_ancestors' ||
          effectiveMode === 'ancestors_self_and_descendants'
        ) {
          const tailParts = l2Raw
            .split('::')
            .map((part) => part.trim())
            .filter((part) => part.length > 0);
          for (let idx = 1; idx < tailParts.length; idx += 1) {
            const subTailLower = tailParts.slice(0, idx).join('::').toLowerCase();
            const ancL2Variants = dedupV3RlsLower([
              `${l1RawLower}::${subTailLower}`,
              ...l1HeadAsSubNodes.flatMap((n) =>
                n.tokensLower
                  .filter((t) => !t.includes('::'))
                  .map((t) => `${t}::${subTailLower}`),
              ),
            ]);
            const ancFullVariants = dedupV3RlsLower(
              l1HeadAsSubNodes.flatMap((n) =>
                dedupV3RlsLower([n.key, ...n.tokensLower.filter((t) => t.includes('::'))]).map(
                  (t) => `${t}::${subTailLower}`,
                ),
              ),
            );
            const ancSubSegs = [l2HeadLabel, ...tailParts.slice(0, idx)];
            const ancDepth = ancSubSegs.length + 1;
            const ancLevelTokens = dedupV3RlsLower(
              l1KeysList.flatMap((k) =>
                l2HeadTokens.map(
                  (hd) =>
                    `l${ancDepth}:${k.toLowerCase()}:${hd}:${tailParts.slice(0, idx).join(':').toLowerCase()}`,
                ),
              ),
            );
            rawCompositePairs.push({
              l1Tokens,
              l1Keys: l1KeysList,
              l1DisplayTokens,
              subSegs: ancSubSegs,
              l2HeadTokens,
              l2Variants: ancL2Variants,
              fullVariants: dedupV3RlsLower([...ancFullVariants, ...ancLevelTokens]),
              levelPrefixTokens: ancLevelTokens,
              isSubtree: false,
            });
          }
          for (const subNode of l1HeadAsSubNodes) {
            matchedSubNodes.set(subNode.key, subNode);
            for (const anc of collectV3RlsAncestorNodes(subNode, orgIndex)) {
              if (anc.level === 1) exactL1Nodes.set(anc.key, anc);
              else matchedSubNodes.set(anc.key, anc);
            }
          }
        }
        continue;
      }

      const l1KeySet = new Set(l1Matched.filter((n) => n.level === 1).map((n) => n.key));
      const l1Tokens =
        l1Matched.length > 0
          ? dedupV3RlsLower(
              l1Matched.flatMap((n) => collectV3RlsNodeTokens(n, options.extraNodeTokensResolver)),
            )
          : [l1RawLower];

      const l2VariantSet = new Set<string>();
      const fullVariantSet = new Set<string>([lower]);
      for (const k of l1KeySet) {
        if (l2RawLower) {
          fullVariantSet.add(`${k.toLowerCase()}::${l2RawLower}`);
        }
      }
      const matchedDeepL2Heads: V3RlsOrgNode[] = [];
      if (l2RawLower) {
        l2VariantSet.add(l2RawLower);
        const l2Sep = l2Raw.indexOf('::');
        if (l2Sep > 0) {
          const l2Head = l2Raw.slice(0, l2Sep).trim();
          const l2TailLower = l2Raw.slice(l2Sep + 2).trim().toLowerCase();
          if (l2Head && l2TailLower && l1KeySet.size > 0) {
            const directScoped = Array.from(l1KeySet).flatMap((k) =>
              resolveV3RlsCatalogNodesForRawTarget(`${k}::${l2Head}`, orgIndex),
            );
            const fallbackHeads = resolveV3RlsCatalogNodesForRawTarget(l2Head, orgIndex).filter(
              (n) => n.level >= 2 && Boolean(n.parentKey && l1KeySet.has(n.parentKey)),
            );
            const headNodes = directScoped.length > 0 ? directScoped : fallbackHeads;
            for (const hn of headNodes) {
              matchedDeepL2Heads.push(hn);
              for (const uTok of hn.tokensLower.filter((t) => !t.includes('::'))) {
                l2VariantSet.add(`${uTok}::${l2TailLower}`);
              }
              for (const qTok of dedupV3RlsLower([
                hn.key,
                ...hn.tokensLower.filter((t) => t.includes('::')),
              ])) {
                fullVariantSet.add(`${qTok}::${l2TailLower}`);
              }
            }
          }
        }
        const subSegs = l2Raw
          .split('::')
          .map((p) => p.trim())
          .filter(Boolean);
        const l1KeysList = l1KeySet.size > 0 ? Array.from(l1KeySet) : [l1RawLower];
        const l1DisplayTokens = dedupV3RlsLower([
          l1RawLower,
          ...l1Matched.flatMap((n) => n.tokensLower.filter((t) => !t.includes('::'))),
        ]);
        const l2HeadTokens = dedupV3RlsLower([
          ...(subSegs[0] ? [subSegs[0].toLowerCase()] : []),
          ...matchedDeepL2Heads.flatMap((hn) => hn.tokensLower.filter((t) => !t.includes('::'))),
        ]);
        const depthLevel = subSegs.length + 1;
        const levelPrefixTokens = dedupV3RlsLower([
          ...(parsedLevelTarget ? [rawInput.toLowerCase()] : []),
          ...l1KeysList.map(
            (k) => `l${depthLevel}:${k.toLowerCase()}:${subSegs.join(':').toLowerCase()}`,
          ),
        ]);
        for (const lpt of levelPrefixTokens) {
          fullVariantSet.add(lpt);
        }
        rawCompositePairs.push({
          l1Tokens,
          l1Keys: l1KeysList,
          l1DisplayTokens,
          subSegs,
          l2HeadTokens,
          l2Variants: Array.from(l2VariantSet),
          fullVariants: Array.from(fullVariantSet),
          levelPrefixTokens,
          isSubtree: isSubtreePair,
        });
      }
      if (isSubtreePair) {
        for (const fv of fullVariantSet) rawSubtreeTokens.add(fv);
      }
      if (
        options.includeParentL1ForL2 &&
        effectiveMode === 'self_and_descendants' &&
        !hasOrgUnitIdCol &&
        l2Cols.length === 0 &&
        unifiedOrgCols.length === 0
      ) {
        if (l1KeySet.size > 0) {
          for (const n of l1Matched) {
            if (n.level === 1) subtreeL1Nodes.set(n.key, n);
          }
        } else if (l1RawLower) {
          rawSubtreeTokens.add(l1RawLower);
        }
      }
      if (
        effectiveMode === 'self_and_ancestors' ||
        effectiveMode === 'ancestors_self_and_descendants'
      ) {
        for (const hn of matchedDeepL2Heads) {
          matchedSubNodes.set(hn.key, hn);
        }
        if (l2RawLower) {
          const l2Parts = l2Raw
            .split('::')
            .map((part) => part.trim())
            .filter((part) => part.length > 0);
          for (let idx = 1; idx < l2Parts.length; idx += 1) {
            if (idx === 1 && matchedDeepL2Heads.length > 0) continue;
            const prefixL2Lower = l2Parts.slice(0, idx).join('::').toLowerCase();
            const ancL2Variants = new Set<string>([prefixL2Lower]);
            const ancFullVariants = new Set<string>([`${l1RawLower}::${prefixL2Lower}`]);
            for (const k of l1KeySet) {
              ancFullVariants.add(`${k.toLowerCase()}::${prefixL2Lower}`);
            }
            if (idx >= 2 && matchedDeepL2Heads.length > 0) {
              const subTailLower = l2Parts.slice(1, idx).join('::').toLowerCase();
              for (const hn of matchedDeepL2Heads) {
                for (const uTok of hn.tokensLower.filter((t) => !t.includes('::'))) {
                  ancL2Variants.add(`${uTok}::${subTailLower}`);
                }
                for (const qTok of dedupV3RlsLower([
                  hn.key,
                  ...hn.tokensLower.filter((t) => t.includes('::')),
                ])) {
                  ancFullVariants.add(`${qTok}::${subTailLower}`);
                }
              }
            }
            const ancSubSegs = l2Parts.slice(0, idx);
            const ancL1Keys = l1KeySet.size > 0 ? Array.from(l1KeySet) : [l1RawLower];
            const ancL1Display = dedupV3RlsLower([
              l1RawLower,
              ...l1Matched.flatMap((n) => n.tokensLower.filter((t) => !t.includes('::'))),
            ]);
            const ancDepth = ancSubSegs.length + 1;
            const ancLevelTokens = dedupV3RlsLower(
              ancL1Keys.map(
                (k) => `l${ancDepth}:${k.toLowerCase()}:${ancSubSegs.join(':').toLowerCase()}`,
              ),
            );
            for (const lpt of ancLevelTokens) ancFullVariants.add(lpt);
            rawCompositePairs.push({
              l1Tokens,
              l1Keys: ancL1Keys,
              l1DisplayTokens: ancL1Display,
              subSegs: ancSubSegs,
              l2HeadTokens: dedupV3RlsLower([
                ...(ancSubSegs[0] ? [ancSubSegs[0].toLowerCase()] : []),
                ...matchedDeepL2Heads.flatMap((hn) => hn.tokensLower.filter((t) => !t.includes('::'))),
              ]),
              l2Variants: Array.from(ancL2Variants),
              fullVariants: Array.from(ancFullVariants),
              levelPrefixTokens: ancLevelTokens,
              isSubtree: false,
            });
          }
        }
        if (l1Matched.length > 0) {
          for (const n of l1Matched) {
            if (n.level === 1) exactL1Nodes.set(n.key, n);
            else matchedSubNodes.set(n.key, n);
          }
        } else if (l1RawLower && (l1Cols.length > 0 || unifiedOrgCols.length > 0)) {
          rawExactTokens.add(l1RawLower);
        }
      }
      continue;
    }

    if (
      effectiveMode === 'self_and_descendants' ||
      effectiveMode === 'ancestors_self_and_descendants'
    ) {
      rawSubtreeTokens.add(lower);
    } else {
      rawExactTokens.add(lower);
    }
  }

  for (const key of subtreeL1Nodes.keys()) {
    exactL1Nodes.delete(key);
  }

  const positiveBranches: string[] = [];
  const rootMatchCols =
    l1Cols.length > 0
      ? l1Cols
      : unifiedOrgCols.length > 0
        ? unifiedOrgCols
        : l2OnlyCols.length === 0 && l3Cols.length === 0 && orgUnitIdCols.length > 0 && cond.field !== 'l2_dept'
          ? orgUnitIdCols
          : [];
  const exactSubDeptGuardCols = subDeptCols.filter((c) => !rootMatchCols.includes(c));

  if (subtreeL1Nodes.size > 0) {
    if (rootMatchCols.length > 0) {
      const branchChecks: string[] = [];
      for (const node of subtreeL1Nodes.values()) {
        const nodeTokens = collectV3RlsNodeTokens(node, options.extraNodeTokensResolver);
        if (nodeTokens.length > 0) {
          const ph = bindParam(nodeTokens);
          for (const col of rootMatchCols) {
            branchChecks.push(`(${h.nonEmptyText(col)} AND ${h.listContains(ph, h.lowerTrimText(col), 'varchar')})`);
          }
        }
        const prefixPh = bindParam(`${escapeV3RlsSqlLike(node.key.toLowerCase())}::%`);
        for (const col of scalarCols) {
          branchChecks.push(`(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${prefixPh} ESCAPE '\\')`);
        }
      }
      if (branchChecks.length > 0) {
        positiveBranches.push(`(${branchChecks.join(' OR ')})`);
      }
    } else if (subDeptCols.length > 0) {
      const branchChecks: string[] = [];
      for (const node of subtreeL1Nodes.values()) {
        const nodeTokens = collectV3RlsNodeTokens(node, options.extraNodeTokensResolver);
        const disallowedL2 = dedupV3RlsLower([...unassignedLower, ...nodeTokens]);
        const disallowedPh = bindParam(disallowedL2);
        const l2RealSql = `(${subDeptCols
          .map(
            (col) =>
              `(${h.nonEmptyText(col)} AND NOT ${h.listContains(disallowedPh, h.lowerTrimText(col), 'varchar')})`,
          )
          .join(' OR ')})`;
        if (l1GuardCols.length > 0 && nodeTokens.length > 0) {
          const l1Ph = bindParam(nodeTokens);
          const l1MatchSql = `(${l1GuardCols
            .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(l1Ph, h.lowerTrimText(col), 'varchar')})`)
            .join(' OR ')})`;
          branchChecks.push(`(${l1MatchSql} AND ${l2RealSql})`);
        }
        const prefixPh = bindParam(`${escapeV3RlsSqlLike(node.key.toLowerCase())}::%`);
        for (const col of subDeptCols) {
          branchChecks.push(`(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${prefixPh} ESCAPE '\\')`);
        }
      }
      if (branchChecks.length > 0) {
        positiveBranches.push(`(${branchChecks.join(' OR ')})`);
      }
    }
  }

  if (exactL1Nodes.size > 0 && rootMatchCols.length > 0) {
    for (const node of exactL1Nodes.values()) {
      const nodeTokens = collectV3RlsNodeTokens(node, options.extraNodeTokensResolver);
      if (nodeTokens.length === 0) continue;
      const l1Ph = bindParam(nodeTokens);
      const l1MatchSql = `(${rootMatchCols
        .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(l1Ph, h.lowerTrimText(col), 'varchar')})`)
        .join(' OR ')})`;
      const exactGuards: string[] = [];
      if (exactSubDeptGuardCols.length > 0) {
        const allowedEmptyOrSelfL2 = dedupV3RlsLower([...unassignedLower, ...nodeTokens]);
        const l2GuardPh = bindParam(allowedEmptyOrSelfL2);
        exactGuards.push(
          `(${exactSubDeptGuardCols
            .map(
              (col) =>
                `(${h.ident(col)} IS NULL OR ${h.trimText(col)} = '' OR ${h.listContains(l2GuardPh, h.lowerTrimText(col), 'varchar')})`,
            )
            .join(' AND ')})`,
        );
      }
      if (hasOrgPathCol && primaryOrgPathCol) {
        exactGuards.push(h.orgPathMaxDepthGuard(primaryOrgPathCol, 1));
      }
      if (exactGuards.length > 0) {
        positiveBranches.push(`(${l1MatchSql} AND ${exactGuards.join(' AND ')})`);
      } else {
        positiveBranches.push(l1MatchSql);
      }
    }
  }

  if (matchedSubNodes.size > 0) {
    const colChecks: string[] = [];
    const subsumedQualifiedTokens: string[] = [];
    const nonSubsumedSubNodes: V3RlsOrgNode[] = [];
    for (const node of matchedSubNodes.values()) {
      const parentL1 = resolveV3RlsRootL1Ancestor(node, orgIndex);
      if (
        l1Cols.length > 0 &&
        parentL1 &&
        subtreeL1Nodes.has(parentL1.key) &&
        effectiveMode !== 'exact'
      ) {
        subsumedQualifiedTokens.push(
          node.key,
          node.canonicalId,
          ...node.tokensLower.filter((tok) => tok.includes('::') || tok.startsWith('feishu_dept:')),
        );
        continue;
      }
      nonSubsumedSubNodes.push(node);
    }
    const dedupSubsumed = dedupV3RlsLower(subsumedQualifiedTokens);
    if (dedupSubsumed.length > 0) {
      const subPh = bindParam(dedupSubsumed);
      for (const col of scalarCols) {
        colChecks.push(`(${h.nonEmptyText(col)} AND ${h.listContains(subPh, h.lowerTrimText(col), 'varchar')})`);
      }
    }

    for (const node of nonSubsumedSubNodes) {
      const nodeAncestors = collectV3RlsAncestorNodes(node, orgIndex);
      const parentL1 = resolveV3RlsRootL1Ancestor(node, orgIndex);
      const parentL2 = node.level >= 3 ? nodeAncestors.find((a) => a.level === 2) : undefined;
      const unqualifiedNodeTokens = dedupV3RlsLower(
        node.tokensLower.filter((tok) => !tok.includes('::')),
      );
      const nodeLevelColonTokens = dedupV3RlsLower([
        ...(node.level === 2 && parentL1
          ? unqualifiedNodeTokens.map((t) => `l2:${parentL1.key.toLowerCase()}:${t}`)
          : []),
        ...node.tokensLower
          .filter((tok) => tok.includes('::'))
          .flatMap((tok) => {
            const parts = tok
              .split('::')
              .map((p) => p.trim())
              .filter(Boolean);
            return parts.length >= 2 ? [`l${parts.length}:${parts.join(':')}`] : [];
          }),
        ...(node.level === 3 && parentL1 && parentL2
          ? parentL2.tokensLower
              .filter((p2) => !p2.includes('::'))
              .flatMap((p2) =>
                unqualifiedNodeTokens.map((u) => `l3:${parentL1.key.toLowerCase()}:${p2}:${u}`),
              )
          : []),
      ]);
      const nodeAllTokens = dedupV3RlsLower([
        node.key,
        node.canonicalId,
        ...node.tokensLower,
        ...nodeLevelColonTokens,
      ]);
      const exactDepthGuards: string[] = [];
      if (!subtreeSubNodes.has(node.key)) {
        if (hasOrgUnitIdCol && primaryOrgUnitIdCol && nodeAllTokens.length > 0) {
          const ouPh = bindParam(nodeAllTokens);
          const sameLevelColMatch =
            node.level === 2 && hasL2DeptIdCol
              ? ` OR (${h.nonEmptyText('l2_dept_id')} AND ${h.lowerTrimText(primaryOrgUnitIdCol)} = ${h.lowerTrimText('l2_dept_id')})`
              : node.level === 3 && hasL3DeptIdCol
                ? ` OR (${h.nonEmptyText('l3_dept_id')} AND ${h.lowerTrimText(primaryOrgUnitIdCol)} = ${h.lowerTrimText('l3_dept_id')})`
                : '';
          exactDepthGuards.push(
            `(${h.ident(primaryOrgUnitIdCol)} IS NULL OR ${h.trimText(primaryOrgUnitIdCol)} = '' OR ${h.listContains(ouPh, h.lowerTrimText(primaryOrgUnitIdCol), 'varchar')}${sameLevelColMatch})`,
          );
        }
        if (node.level === 2 && l3Cols.length > 0) {
          exactDepthGuards.push(`(${l3Cols.map(emptyOrUnassignedOf).join(' AND ')})`);
        }
        if (hasOrgPathCol && primaryOrgPathCol) {
          exactDepthGuards.push(h.orgPathMaxDepthGuard(primaryOrgPathCol, node.level));
        }
      }
      const exactGuardSql = exactDepthGuards.length > 0 ? exactDepthGuards.join(' AND ') : null;
      const wrapWithExactGuard = (checkSql: string): string =>
        exactGuardSql ? `(${checkSql} AND ${exactGuardSql})` : checkSql;

      const qualifiedTokens = dedupV3RlsLower([
        node.key,
        ...node.tokensLower.filter((tok) => tok.includes('::')),
        ...nodeLevelColonTokens,
      ]);
      const unqualifiedTokens = unqualifiedNodeTokens;
      if (qualifiedTokens.length > 0) {
        const qPh = bindParam(qualifiedTokens);
        for (const col of scalarCols) {
          colChecks.push(
            wrapWithExactGuard(
              `(${h.nonEmptyText(col)} AND ${h.listContains(qPh, h.lowerTrimText(col), 'varchar')})`,
            ),
          );
        }
      }
      if (unqualifiedTokens.length > 0) {
        const uPh = bindParam(unqualifiedTokens);
        const targetColsForUnqualified =
          node.level === 2 && l2Cols.length > 0
            ? l2Cols
            : node.level >= 3 && (l3Cols.length > 0 || hasOrgUnitIdCol)
              ? [...l3Cols, ...orgUnitIdCols, ...l2OnlyCols]
              : scalarCols;
        const uMatchSql = `(${targetColsForUnqualified
          .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(uPh, h.lowerTrimText(col), 'varchar')})`)
          .join(' OR ')})`;
        const parentGuards: string[] = [];
        if (l1GuardCols.length > 0 && parentL1) {
          const parentTokens = collectV3RlsNodeTokens(parentL1, options.extraNodeTokensResolver);
          if (parentTokens.length > 0) {
            const l1Ph = bindParam(parentTokens);
            const l1MatchSql = `(${l1GuardCols
              .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(l1Ph, h.lowerTrimText(col), 'varchar')})`)
              .join(' OR ')})`;
            const allL1EmptySql = `(${l1GuardCols.map(h.emptyText).join(' AND ')})`;
            parentGuards.push(`(${l1MatchSql} OR ${allL1EmptySql})`);
          }
        }
        if (parentL2 && l2OnlyCols.length > 0) {
          const l2ParentTokens = dedupV3RlsLower([
            parentL2.key,
            parentL2.canonicalId,
            ...parentL2.tokensLower,
          ]);
          if (l2ParentTokens.length > 0) {
            const l2pPh = bindParam(l2ParentTokens);
            const l2pMatchSql = `(${l2OnlyCols
              .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(l2pPh, h.lowerTrimText(col), 'varchar')})`)
              .join(' OR ')})`;
            const allL2EmptySql = `(${l2OnlyCols.map(h.emptyText).join(' AND ')})`;
            parentGuards.push(`(${l2pMatchSql} OR ${allL2EmptySql})`);
          }
        }
        if (parentGuards.length > 0) {
          colChecks.push(wrapWithExactGuard(`(${parentGuards.join(' AND ')} AND ${uMatchSql})`));
        } else {
          colChecks.push(wrapWithExactGuard(uMatchSql));
        }
      }
    }
    if (subtreeSubNodes.size > 0) {
      for (const node of subtreeSubNodes.values()) {
        const parentL1 = resolveV3RlsRootL1Ancestor(node, orgIndex);
        if (l1Cols.length > 0 && parentL1 && subtreeL1Nodes.has(parentL1.key)) {
          continue;
        }
        const qualifiedTokens = dedupV3RlsLower([
          node.key,
          ...node.tokensLower.filter((tok) => tok.includes('::')),
        ]);
        for (const qTok of qualifiedTokens) {
          const prefixPh = bindParam(`${escapeV3RlsSqlLike(qTok)}::%`);
          for (const col of scalarCols) {
            colChecks.push(`(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${prefixPh} ESCAPE '\\')`);
          }
        }
        const unqualifiedTokens = dedupV3RlsLower(
          node.tokensLower.filter((tok) => !tok.includes('::')),
        );
        if (node.level === 2 && parentL1) {
          for (const uTok of unqualifiedTokens) {
            const levelColonPrefixPh = bindParam(
              `l%:${escapeV3RlsSqlLike(parentL1.key.toLowerCase())}:${escapeV3RlsSqlLike(uTok)}:%`,
            );
            for (const col of subDeptCols) {
              colChecks.push(
                `(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${levelColonPrefixPh} ESCAPE '\\')`,
              );
            }
          }
        }
        if (node.level >= 3) {
          for (const qTok of node.tokensLower.filter((tok) => tok.includes('::'))) {
            const parts = qTok
              .split('::')
              .map((p) => p.trim())
              .filter(Boolean);
            if (parts.length >= 2) {
              const levelColonPrefixPh = bindParam(
                `l%:${parts.map((p) => escapeV3RlsSqlLike(p)).join(':')}:%`,
              );
              for (const col of subDeptCols) {
                colChecks.push(
                  `(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${levelColonPrefixPh} ESCAPE '\\')`,
                );
              }
            }
          }
        }
        if (l2Cols.length > 0 && unqualifiedTokens.length > 0) {
          const l2PrefixChecks: string[] = [];
          for (const uTok of unqualifiedTokens) {
            const prefixPh = bindParam(`${escapeV3RlsSqlLike(uTok)}::%`);
            for (const col of l2Cols) {
              l2PrefixChecks.push(
                `(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${prefixPh} ESCAPE '\\')`,
              );
            }
          }
          const l2PrefixSql = `(${l2PrefixChecks.join(' OR ')})`;
          if (l1GuardCols.length > 0 && parentL1) {
            const parentTokens = collectV3RlsNodeTokens(parentL1, options.extraNodeTokensResolver);
            if (parentTokens.length > 0) {
              const l1Ph = bindParam(parentTokens);
              const l1MatchSql = `(${l1GuardCols
                .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(l1Ph, h.lowerTrimText(col), 'varchar')})`)
                .join(' OR ')})`;
              const allL1EmptySql = `(${l1GuardCols.map(h.emptyText).join(' AND ')})`;
              colChecks.push(`((${l1MatchSql} OR ${allL1EmptySql}) AND ${l2PrefixSql})`);
            } else {
              colChecks.push(l2PrefixSql);
            }
          } else {
            colChecks.push(l2PrefixSql);
          }
        }
      }
    }
    if (colChecks.length > 0) {
      positiveBranches.push(`(${colChecks.join(' OR ')})`);
    }
  }

  for (const pair of rawCompositePairs) {
    const checks: string[] = [];
    const targetDepth = pair.subSegs.length + 1;
    const pairExactGuards: string[] = [];
    if (!pair.isSubtree) {
      if (hasOrgUnitIdCol && primaryOrgUnitIdCol && pair.fullVariants.length > 0) {
        const ouPh = bindParam(dedupV3RlsLower([...pair.fullVariants, ...pair.l2Variants]));
        const sameLevelColMatch =
          targetDepth === 2 && hasL2DeptIdCol
            ? ` OR (${h.nonEmptyText('l2_dept_id')} AND ${h.lowerTrimText(primaryOrgUnitIdCol)} = ${h.lowerTrimText('l2_dept_id')})`
            : targetDepth === 3 && hasL3DeptIdCol
              ? ` OR (${h.nonEmptyText('l3_dept_id')} AND ${h.lowerTrimText(primaryOrgUnitIdCol)} = ${h.lowerTrimText('l3_dept_id')})`
              : '';
        pairExactGuards.push(
          `(${h.ident(primaryOrgUnitIdCol)} IS NULL OR ${h.trimText(primaryOrgUnitIdCol)} = '' OR ${h.listContains(ouPh, h.lowerTrimText(primaryOrgUnitIdCol), 'varchar')}${sameLevelColMatch})`,
        );
      }
      if (targetDepth === 2 && l3Cols.length > 0) {
        pairExactGuards.push(`(${l3Cols.map(emptyOrUnassignedOf).join(' AND ')})`);
      }
      if (hasOrgPathCol && primaryOrgPathCol) {
        pairExactGuards.push(h.orgPathMaxDepthGuard(primaryOrgPathCol, targetDepth));
      }
    }
    const pairExactGuardSql = pairExactGuards.length > 0 ? pairExactGuards.join(' AND ') : null;
    const wrapPairExact = (sql: string): string =>
      pairExactGuardSql ? `(${sql} AND ${pairExactGuardSql})` : sql;

    if (pair.fullVariants.length > 0) {
      const fullPh = bindParam([...pair.fullVariants]);
      for (const col of scalarCols) {
        checks.push(
          wrapPairExact(
            `(${h.nonEmptyText(col)} AND ${h.listContains(fullPh, h.lowerTrimText(col), 'varchar')})`,
          ),
        );
      }
      if (pair.isSubtree) {
        for (const fv of pair.fullVariants) {
          const fullPrefixPh = bindParam(`${escapeV3RlsSqlLike(fv)}::%`);
          for (const col of scalarCols) {
            checks.push(`(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${fullPrefixPh} ESCAPE '\\')`);
          }
        }
        for (const l1Key of pair.l1Keys) {
          const colonTail = pair.subSegs.map((s) => escapeV3RlsSqlLike(s.toLowerCase())).join(':');
          if (colonTail) {
            const levelSubPrefixPh = bindParam(
              `l%:${escapeV3RlsSqlLike(l1Key.toLowerCase())}:${colonTail}:%`,
            );
            for (const col of subDeptCols) {
              checks.push(
                `(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${levelSubPrefixPh} ESCAPE '\\')`,
              );
            }
          }
        }
      }
    }

    if (pair.subSegs.length === 2 && l2OnlyCols.length > 0 && l3Cols.length > 0) {
      const l2HeadList = dedupV3RlsLower(pair.l2HeadTokens);
      const l3SegLower = pair.subSegs[1]!.toLowerCase();
      const l3Tokens = dedupV3RlsLower([l3SegLower, ...pair.levelPrefixTokens]);
      if (l2HeadList.length > 0 && l3Tokens.length > 0) {
        const l2hPh = bindParam(l2HeadList);
        const l3tPh = bindParam(l3Tokens);
        const l2MatchSql = `(${l2OnlyCols
          .map((c) => `(${h.nonEmptyText(c)} AND ${h.listContains(l2hPh, h.lowerTrimText(c), 'varchar')})`)
          .join(' OR ')})`;
        const l3MatchSql = `(${l3Cols
          .map((c) => `(${h.nonEmptyText(c)} AND ${h.listContains(l3tPh, h.lowerTrimText(c), 'varchar')})`)
          .join(' OR ')})`;
        if (l1GuardCols.length > 0 && pair.l1Tokens.length > 0) {
          const l1Ph = bindParam([...pair.l1Tokens]);
          const l1Sql = l1GuardCols
            .map((c) => `(${h.nonEmptyText(c)} AND ${h.listContains(l1Ph, h.lowerTrimText(c), 'varchar')})`)
            .join(' OR ');
          const allL1EmptySql = l1GuardCols.map(h.emptyText).join(' AND ');
          checks.push(
            wrapPairExact(`(((${l1Sql}) OR (${allL1EmptySql})) AND ${l2MatchSql} AND ${l3MatchSql})`),
          );
        } else {
          checks.push(wrapPairExact(`(${l2MatchSql} AND ${l3MatchSql})`));
        }
      }
    }

    if (hasOrgPathCol && primaryOrgPathCol && pair.subSegs.length >= 1 && pair.l1DisplayTokens.length > 0) {
      const subSlash = pair.subSegs.map((s) => s.toLowerCase()).join(' / ');
      const slashExactVariants = dedupV3RlsLower(
        pair.l1DisplayTokens.map((l1Disp) => `${l1Disp} / ${subSlash}`),
      );
      if (slashExactVariants.length > 0) {
        const slashPh = bindParam(slashExactVariants);
        const normPath = h.normOrgPathExpr(primaryOrgPathCol);
        checks.push(
          `(${h.nonEmptyText(primaryOrgPathCol)} AND ${h.listContains(slashPh, normPath, 'varchar')})`,
        );
        if (pair.isSubtree) {
          for (const sv of slashExactVariants) {
            const slashPrefixPh = bindParam(`${escapeV3RlsSqlLike(sv)} / %`);
            checks.push(
              `(${h.nonEmptyText(primaryOrgPathCol)} AND ${normPath} LIKE ${slashPrefixPh} ESCAPE '\\')`,
            );
          }
        }
      }
    }

    if (l2Cols.length > 0 && pair.l2Variants.length > 0) {
      const l2Ph = bindParam([...pair.l2Variants]);
      const l2PrefixPhs = pair.isSubtree
        ? pair.l2Variants.map((lv) => bindParam(`${escapeV3RlsSqlLike(lv)}::%`))
        : [];
      const l2Parts = l2Cols.map((c) => {
        const subChecks = [h.listContains(l2Ph, h.lowerTrimText(c), 'varchar')];
        for (const prefixPh of l2PrefixPhs) {
          subChecks.push(`${h.lowerTrimText(c)} LIKE ${prefixPh} ESCAPE '\\'`);
        }
        return `(${h.nonEmptyText(c)} AND (${subChecks.join(' OR ')}))`;
      });
      const l2Sql = l2Parts.join(' OR ');
      if (l1GuardCols.length > 0 && pair.l1Tokens.length > 0) {
        const l1Ph = bindParam([...pair.l1Tokens]);
        const l1Sql = l1GuardCols
          .map((c) => `(${h.nonEmptyText(c)} AND ${h.listContains(l1Ph, h.lowerTrimText(c), 'varchar')})`)
          .join(' OR ');
        const allL1EmptySql = l1GuardCols.map(h.emptyText).join(' AND ');
        checks.push(wrapPairExact(`(((${l1Sql}) OR (${allL1EmptySql})) AND (${l2Sql}))`));
      } else {
        checks.push(wrapPairExact(`(${l2Sql})`));
      }
    }
    if (checks.length > 0) {
      positiveBranches.push(`(${checks.join(' OR ')})`);
    }
  }

  if (rawSubtreeTokens.size > 0) {
    const rawList = Array.from(rawSubtreeTokens);
    const rawPh = bindParam(rawList);
    const checks = scalarCols.map(
      (col) => `(${h.nonEmptyText(col)} AND ${h.listContains(rawPh, h.lowerTrimText(col), 'varchar')})`,
    );
    for (const tok of rawList) {
      const prefixPh = bindParam(`${escapeV3RlsSqlLike(tok)}::%`);
      for (const col of scalarCols) {
        checks.push(`(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${prefixPh} ESCAPE '\\')`);
      }
      const parsedRawLevel = parseV3RlsLevelPrefixedOrgToken(tok, orgIndex);
      if (parsedRawLevel) {
        const levelColonPrefixPh = bindParam(
          `l%:${escapeV3RlsSqlLike(parsedRawLevel.l1Key.toLowerCase())}:${parsedRawLevel.subSegs
            .map((s) => escapeV3RlsSqlLike(s.toLowerCase()))
            .join(':')}:%`,
        );
        for (const col of subDeptCols) {
          checks.push(
            `(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} LIKE ${levelColonPrefixPh} ESCAPE '\\')`,
          );
        }
      }
      if (
        l1Cols.length === 0 &&
        subDeptCols.length > 0 &&
        l1GuardCols.length > 0 &&
        !tok.includes('::')
      ) {
        const tokPh = bindParam([tok]);
        const disallowedPh = bindParam(dedupV3RlsLower([...unassignedLower, tok]));
        const l1MatchSql = `(${l1GuardCols
          .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(tokPh, h.lowerTrimText(col), 'varchar')})`)
          .join(' OR ')})`;
        const l2RealSql = `(${subDeptCols
          .map(
            (col) =>
              `(${h.nonEmptyText(col)} AND NOT ${h.listContains(disallowedPh, h.lowerTrimText(col), 'varchar')})`,
          )
          .join(' OR ')})`;
        checks.push(`(${l1MatchSql} AND ${l2RealSql})`);
      }
    }
    positiveBranches.push(`(${checks.join(' OR ')})`);
  }

  if (rawExactTokens.size > 0) {
    const rawList = Array.from(rawExactTokens);
    const rawPh = bindParam(rawList);
    if (l1Cols.length > 0 && subDeptCols.length > 0) {
      const l1Hit = l1Cols
        .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(rawPh, h.lowerTrimText(col), 'varchar')})`)
        .join(' OR ');
      const allowedEmptyL2Ph = bindParam(dedupV3RlsLower([...unassignedLower, ...rawList]));
      const l2Guard = subDeptCols
        .map(
          (col) =>
            `(${h.ident(col)} IS NULL OR ${h.trimText(col)} = '' OR ${h.listContains(allowedEmptyL2Ph, h.lowerTrimText(col), 'varchar')})`,
        )
        .join(' AND ');
      const l2Hit = subDeptCols
        .map((col) => `(${h.nonEmptyText(col)} AND ${h.listContains(rawPh, h.lowerTrimText(col), 'varchar')})`)
        .join(' OR ');
      positiveBranches.push(`(((${l1Hit}) AND (${l2Guard})) OR (${l2Hit}))`);
    } else {
      const checks = scalarCols.map(
        (col) => `(${h.nonEmptyText(col)} AND ${h.listContains(rawPh, h.lowerTrimText(col), 'varchar')})`,
      );
      positiveBranches.push(`(${checks.join(' OR ')})`);
    }
  }

  const positiveSql =
    positiveBranches.length === 0
      ? '1 = 0'
      : positiveBranches.length === 1
        ? positiveBranches[0]!
        : `(${positiveBranches.join(' OR ')})`;

  if (cond.operator === 'neq' || cond.operator === 'not_in') {
    const isSubDeptOnlyField = l1Cols.length === 0 && unifiedOrgCols.length === 0 && subDeptCols.length > 0;
    const hasValueSql = isSubDeptOnlyField
      ? subDeptCols
          .map((col) => {
            if (unassignedLower.length === 0) return h.nonEmptyText(col);
            const uPh = bindParam(unassignedLower);
            return `(${h.nonEmptyText(col)} AND NOT ${h.listContains(uPh, h.lowerTrimText(col), 'varchar')})`;
          })
          .join(' OR ')
      : scalarCols.map(h.nonEmptyText).join(' OR ');
    if (positiveSql === '1 = 0') {
      return `(${hasValueSql})`;
    }
    return `((${hasValueSql}) AND NOT (${positiveSql}))`;
  }

  if (
    cond.operator === 'org_subtree_of' ||
    cond.operator === 'equals_user_l1' ||
    cond.operator === 'equals_user_l2' ||
    cond.operator === 'eq' ||
    cond.operator === 'in'
  ) {
    return positiveSql;
  }

  return '1 = 0';
}

export function compileV3RlsConditionSql(
  cond: ResolvedDataSourceCondition,
  schemaCols: V3RlsSchemaColumnMap,
  params: unknown[],
  options: {
    readonly orgIndex: V3RlsOrgIndex;
    readonly fieldTypes?: ReadonlyMap<string, DataSourceFieldType>;
    readonly orgColumnRoles?: V3RlsOrgColumnRoles;
    readonly unassignedTokensLower?: readonly string[];
    readonly extraNodeTokensResolver?: (node: V3RlsOrgNode) => readonly string[];
    readonly enumValueExpander?: (field: string, values: readonly string[]) => readonly string[];
    readonly containsAliasExpander?: (
      field: string,
      fieldType: DataSourceFieldType | undefined,
      substringsLower: readonly string[],
    ) => readonly string[];
    readonly includeParentL1ForL2?: boolean;
    readonly defaultOrgField?: string;
    readonly dialect?: V3RlsSqlDialect;
    readonly quoteIdentifiers?: boolean;
  },
): string {
  if (cond.emptyUserAttribute === true) {
    return '1 = 0';
  }

  const cols = getV3RlsAllowlistedCols(schemaCols, cond.field);
  if (cols.length === 0) {
    return '1 = 0';
  }

  const dialect = options.dialect ?? 'duckdb';
  const quoteIdentifiers = options.quoteIdentifiers ?? true;
  const h = resolveSqlDialectHelpers(dialect, quoteIdentifiers);
  const fieldType = cond.fieldType ?? options.fieldTypes?.get(cond.field);
  const unassignedLower = dedupV3RlsLower(options.unassignedTokensLower ?? []);
  const roles = resolveOrgColumnRoles(options.orgColumnRoles);

  const bindParam = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  const pgNumExpr = (col: string) => {
    const trimmed = h.trimText(col);
    const asNumeric = `CAST(${trimmed} AS NUMERIC)`;
    return `CASE WHEN ${h.ident(col)} IS NOT NULL AND ${trimmed} ~ '^[+-]?([0-9]+\\.?[0-9]*|\\.[0-9]+)([eE][+-]?0*[0-9]{1,3})?$' THEN CASE WHEN ABS(${asNumeric}) > 1.7976931348623157e+308::numeric THEN NULL WHEN ABS(${asNumeric}) > 0::numeric AND ABS(${asNumeric}) < 2.2250738585072014e-308::numeric THEN 0::double precision ELSE CAST(${asNumeric} AS DOUBLE PRECISION) END ELSE NULL END`;
  };
  const numExpr = (col: string) =>
    h.isPg ? pgNumExpr(col) : `TRY_CAST(${h.ident(col)} AS DOUBLE)`;
  const numValid = (col: string) =>
    h.isPg
      ? `(${numExpr(col)} IS NOT NULL)`
      : `(${numExpr(col)} IS NOT NULL AND isfinite(${numExpr(col)}))`;

  if (cond.operator === 'is_empty' || cond.operator === 'is_not_empty') {
    const isEmptyOp = cond.operator === 'is_empty';
    if (fieldType === 'number') {
      return isEmptyOp
        ? `(${cols.map((col) => `NOT ${numValid(col)}`).join(' AND ')})`
        : `(${cols.map(numValid).join(' OR ')})`;
    }
    const isSubDeptOnlyField =
      fieldType === 'org_hierarchy' &&
      unassignedLower.length > 0 &&
      cols.every((c) => roles.l2Set.has(c) || roles.l3Set.has(c) || roles.orgUnitIdSet.has(c));
    if (isSubDeptOnlyField) {
      const uPh = bindParam(unassignedLower);
      const subNonEmpty = (col: string) =>
        `(${h.nonEmptyText(col)} AND NOT ${h.listContains(uPh, h.lowerTrimText(col), 'varchar')})`;
      return isEmptyOp
        ? `(${cols.map((col) => `NOT ${subNonEmpty(col)}`).join(' AND ')})`
        : `(${cols.map(subNonEmpty).join(' OR ')})`;
    }
    return isEmptyOp
      ? `(${cols.map(h.emptyText).join(' AND ')})`
      : `(${cols.map(h.nonEmptyText).join(' OR ')})`;
  }

  const trimmedValues = dedupV3RlsNonEmpty(cond.values);
  if (trimmedValues.length === 0) {
    return '1 = 0';
  }

  if (fieldType === 'number') {
    const targetNums = trimmedValues
      .map(parseFiniteNumberToken)
      .filter((n): n is number => n !== null);
    if (targetNums.length === 0) {
      return '1 = 0';
    }
    if (cond.operator === 'eq' || cond.operator === 'in') {
      const ph = bindParam(targetNums);
      return `(${cols.map((col) => `(${numValid(col)} AND ${h.listContains(ph, numExpr(col), 'double')})`).join(' OR ')})`;
    }
    if (cond.operator === 'neq' || cond.operator === 'not_in') {
      const ph = bindParam(targetNums);
      const validAny = cols.map(numValid).join(' OR ');
      const noneMatched = cols
        .map((col) => `(NOT ${numValid(col)} OR NOT ${h.listContains(ph, numExpr(col), 'double')})`)
        .join(' AND ');
      return `((${validAny}) AND (${noneMatched}))`;
    }
    if (
      cond.operator === 'gt' ||
      cond.operator === 'gte' ||
      cond.operator === 'lt' ||
      cond.operator === 'lte'
    ) {
      if (targetNums.length !== 1) return '1 = 0';
      const sqlOp =
        cond.operator === 'gt'
          ? '>'
          : cond.operator === 'gte'
            ? '>='
            : cond.operator === 'lt'
              ? '<'
              : '<=';
      const ph = bindParam(targetNums[0]!);
      const castType = h.isPg ? 'DOUBLE PRECISION' : 'DOUBLE';
      return `(${cols.map((col) => `(${numValid(col)} AND ${numExpr(col)} ${sqlOp} ${ph}::${castType})`).join(' OR ')})`;
    }
    return '1 = 0';
  }

  if (fieldType === 'date') {
    const targetDates = trimmedValues
      .map(parseIsoDateDayToken)
      .filter((d): d is string => d !== null);
    if (targetDates.length === 0) {
      return '1 = 0';
    }
    const dateVal = (col: string) =>
      h.isPg
        ? `LEFT(${h.trimText(col)}, 10)`
        : `TRY_CAST(LEFT(${h.trimText(col)}, 10) AS DATE)`;
    const dateValid = (col: string) => {
      if (!h.isPg) {
        return `(${h.ident(col)} IS NOT NULL AND regexp_matches(${h.trimText(col)}, '^[0-9]{4}-[0-9]{2}-[0-9]{2}($|T| )') AND ${dateVal(col)} IS NOT NULL)`;
      }
      const t = h.trimText(col);
      const yr = `CAST(SUBSTRING(${t} FROM 1 FOR 4) AS INTEGER)`;
      const mo = `SUBSTRING(${t} FROM 6 FOR 2)`;
      const dy = `CAST(SUBSTRING(${t} FROM 9 FOR 2) AS INTEGER)`;
      return `(CASE WHEN ${h.ident(col)} IS NOT NULL AND ${t} ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])($|T| )' THEN ((${mo} IN ('01','03','05','07','08','10','12')) OR (${mo} IN ('04','06','09','11') AND ${dy} <= 30) OR (${mo} = '02' AND ${dy} <= (CASE WHEN (${yr} % 4 = 0 AND (${yr} % 100 <> 0 OR ${yr} % 400 = 0)) THEN 29 ELSE 28 END))) ELSE FALSE END)`;
    };
    if (cond.operator === 'eq' || cond.operator === 'in') {
      const ph = bindParam(targetDates);
      return `(${cols.map((col) => `(${dateValid(col)} AND ${h.listContains(ph, dateVal(col), 'date')})`).join(' OR ')})`;
    }
    if (cond.operator === 'neq' || cond.operator === 'not_in') {
      const ph = bindParam(targetDates);
      const validAny = cols.map(dateValid).join(' OR ');
      const noneMatched = cols
        .map((col) => `(NOT ${dateValid(col)} OR NOT ${h.listContains(ph, dateVal(col), 'date')})`)
        .join(' AND ');
      return `((${validAny}) AND (${noneMatched}))`;
    }
    if (
      cond.operator === 'gt' ||
      cond.operator === 'gte' ||
      cond.operator === 'lt' ||
      cond.operator === 'lte'
    ) {
      if (targetDates.length !== 1) return '1 = 0';
      const sqlOp =
        cond.operator === 'gt'
          ? '>'
          : cond.operator === 'gte'
            ? '>='
            : cond.operator === 'lt'
              ? '<'
              : '<=';
      const ph = bindParam(targetDates[0]!);
      const rhs = h.isPg ? `${ph}::text` : `TRY_CAST(${ph} AS DATE)`;
      return `(${cols.map((col) => `(${dateValid(col)} AND ${dateVal(col)} ${sqlOp} ${rhs})`).join(' OR ')})`;
    }
    return '1 = 0';
  }

  if (fieldType === 'boolean') {
    const targetBools = trimmedValues
      .map(parseBooleanToken)
      .filter((b): b is boolean => b !== null);
    if (targetBools.length === 0) {
      return '1 = 0';
    }
    const boolExpr = (col: string) =>
      `CASE ${h.lowerTrimText(col)} WHEN 'true' THEN TRUE WHEN '1' THEN TRUE WHEN 'false' THEN FALSE WHEN '0' THEN FALSE ELSE NULL END`;
    const boolValid = (col: string) => `(${boolExpr(col)} IS NOT NULL)`;
    if (cond.operator === 'eq' || cond.operator === 'in') {
      const ph = bindParam(targetBools);
      return `(${cols.map((col) => `(${boolValid(col)} AND ${h.listContains(ph, boolExpr(col), 'boolean')})`).join(' OR ')})`;
    }
    if (cond.operator === 'neq' || cond.operator === 'not_in') {
      const ph = bindParam(targetBools);
      const validAny = cols.map(boolValid).join(' OR ');
      const noneMatched = cols
        .map((col) => `(NOT ${boolValid(col)} OR NOT ${h.listContains(ph, boolExpr(col), 'boolean')})`)
        .join(' AND ');
      return `((${validAny}) AND (${noneMatched}))`;
    }
    return '1 = 0';
  }

  if (cond.operator === 'contains' || cond.operator === 'not_contains') {
    const substringsLower = dedupV3RlsLower(trimmedValues);
    if (substringsLower.length === 0) {
      return '1 = 0';
    }
    const aliasMatches = new Set<string>(
      options.containsAliasExpander
        ? dedupV3RlsLower(options.containsAliasExpander(cond.field, fieldType, substringsLower))
        : [],
    );
    if (fieldType === 'org_hierarchy') {
      for (const node of options.orgIndex.byKey.values()) {
        const nodeToks = collectV3RlsNodeTokens(node, options.extraNodeTokensResolver);
        if (nodeToks.some((t) => substringsLower.some((sub) => t.includes(sub)))) {
          for (const t of nodeToks) aliasMatches.add(t);
        }
      }
    }
    const aliasMatchList = Array.from(aliasMatches);
    const likePlaceholders = substringsLower.map((sub) => bindParam(`%${escapeV3RlsSqlLike(sub)}%`));
    const aliasPlaceholder = aliasMatchList.length > 0 ? bindParam(aliasMatchList) : null;

    const colPredicates = cols.map((col) => {
      const expr = h.lowerTrimText(col);
      const checks = likePlaceholders.map((ph) => `${expr} LIKE ${ph} ESCAPE '\\'`);
      if (aliasPlaceholder) {
        checks.push(h.listContains(aliasPlaceholder, expr, 'varchar'));
      }
      return `(${h.nonEmptyText(col)} AND (${checks.join(' OR ')}))`;
    });
    const positiveContainsSql = `(${colPredicates.join(' OR ')})`;
    if (cond.operator === 'contains') {
      return positiveContainsSql;
    }
    const nonEmptyAny = cols.map(h.nonEmptyText).join(' OR ');
    return `((${nonEmptyAny}) AND NOT (${positiveContainsSql}))`;
  }

  if (
    fieldType === 'org_hierarchy' ||
    cond.operator === 'org_subtree_of' ||
    cond.operator === 'equals_user_l1' ||
    cond.operator === 'equals_user_l2'
  ) {
    const orgFieldKey = options.defaultOrgField ?? 'dept';
    const rootOrgCols =
      Object.prototype.hasOwnProperty.call(schemaCols, orgFieldKey)
        ? schemaCols[orgFieldKey]!
        : cols;
    const sliceL1GuardCols = rootOrgCols.filter((c) => roles.l1Set.has(c));
    return compileV3RlsOrgConditionSql(cond, cols, bindParam, {
      orgIndex: options.orgIndex,
      orgColumnRoles: options.orgColumnRoles,
      unassignedTokensLower: options.unassignedTokensLower,
      extraNodeTokensResolver: options.extraNodeTokensResolver,
      includeParentL1ForL2: options.includeParentL1ForL2,
      sliceL1GuardCols,
      dialect,
      quoteIdentifiers,
    });
  }

  if (
    cond.operator === 'gt' ||
    cond.operator === 'gte' ||
    cond.operator === 'lt' ||
    cond.operator === 'lte'
  ) {
    if (fieldType === 'enum' || fieldType === 'user_id') {
      return '1 = 0';
    }
    const lowerTargets = dedupV3RlsLower(trimmedValues);
    if (lowerTargets.length !== 1) return '1 = 0';
    const sqlOp =
      cond.operator === 'gt'
        ? '>'
        : cond.operator === 'gte'
          ? '>='
          : cond.operator === 'lt'
            ? '<'
            : '<=';
    const ph = bindParam(lowerTargets[0]!);
    return `(${cols.map((col) => `(${h.nonEmptyText(col)} AND ${h.lowerTrimText(col)} ${sqlOp} ${ph})`).join(' OR ')})`;
  }

  let expandedLower: string[];
  if (fieldType === 'user_id') {
    expandedLower = expandV3RlsUserIdTokens(trimmedValues);
  } else if (options.enumValueExpander) {
    expandedLower = dedupV3RlsLower(options.enumValueExpander(cond.field, trimmedValues));
  } else {
    expandedLower = dedupV3RlsLower(trimmedValues);
  }

  if (expandedLower.length === 0) {
    return '1 = 0';
  }

  const placeholder = bindParam(expandedLower);

  if (cond.operator === 'neq' || cond.operator === 'not_in') {
    const nonEmptyAny = cols.map(h.nonEmptyText).join(' OR ');
    const noneMatched = cols
      .map(
        (col) =>
          `(${h.ident(col)} IS NULL OR ${h.trimText(col)} = '' OR NOT ${h.listContains(placeholder, h.lowerTrimText(col), 'varchar')})`,
      )
      .join(' AND ');
    return `((${nonEmptyAny}) AND ${noneMatched})`;
  }

  if (cond.operator === 'eq' || cond.operator === 'in') {
    const anyMatched = cols
      .map(
        (col) =>
          `(${h.nonEmptyText(col)} AND ${h.listContains(placeholder, h.lowerTrimText(col), 'varchar')})`,
      )
      .join(' OR ');
    return `(${anyMatched})`;
  }

  return '1 = 0';
}

export function compileV3RlsClauseSql(
  clause: ResolvedDataSourceExpressionClause,
  schemaCols: V3RlsSchemaColumnMap,
  params: unknown[],
  options: Parameters<typeof compileV3RlsConditionSql>[3],
  depth = 1,
): string {
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH + 2) {
    return '1 = 0';
  }
  const conds = clause.conditions ?? [];
  const subGroups = clause.groups ?? [];
  if (conds.length === 0 && subGroups.length === 0) {
    return '1 = 0';
  }

  const localParams: unknown[] = [];
  const partSqls: string[] = [];

  for (const cond of conds) {
    const condParams: unknown[] = [];
    const condSql = compileV3RlsConditionSql(cond, schemaCols, condParams, options);
    if (condSql === '1 = 0') {
      if (clause.combinator === 'all') return '1 = 0';
      continue;
    }
    if (condSql === '1 = 1') {
      if (clause.combinator === 'any') return '1 = 1';
      continue;
    }
    partSqls.push(reindexV3RlsSqlPlaceholders(condSql, localParams.length));
    localParams.push(...condParams);
  }

  for (const sub of subGroups) {
    const subParams: unknown[] = [];
    const subSql = compileV3RlsClauseSql(sub, schemaCols, subParams, options, depth + 1);
    if (subSql === '1 = 0') {
      if (clause.combinator === 'all') return '1 = 0';
      continue;
    }
    if (subSql === '1 = 1') {
      if (clause.combinator === 'any') return '1 = 1';
      continue;
    }
    partSqls.push(reindexV3RlsSqlPlaceholders(subSql, localParams.length));
    localParams.push(...subParams);
  }

  if (partSqls.length === 0) {
    return clause.combinator === 'all' ? '1 = 1' : '1 = 0';
  }

  const joiner = clause.combinator === 'all' ? ' AND ' : ' OR ';
  const combinedLocal = partSqls.length === 1 ? partSqls[0]! : `(${partSqls.join(joiner)})`;
  const reindexed = reindexV3RlsSqlPlaceholders(combinedLocal, params.length);
  params.push(...localParams);
  return reindexed;
}

function makeCompiledPredicate(
  allowed: boolean,
  sql: string,
  params: readonly unknown[],
): V3RlsCompiledPredicate {
  return { allowed, sql, whereSql: sql, params };
}

function resolveDefaultOrgFieldKey(
  schemaCols: V3RlsSchemaColumnMap,
  fieldTypes: ReadonlyMap<string, DataSourceFieldType>,
  explicitDefault?: string,
): string | undefined {
  if (explicitDefault && getV3RlsAllowlistedCols(schemaCols, explicitDefault).length > 0) {
    return explicitDefault;
  }
  for (const [fieldKey, fType] of fieldTypes.entries()) {
    if (fType === 'org_hierarchy' && getV3RlsAllowlistedCols(schemaCols, fieldKey).length > 0) {
      return fieldKey;
    }
  }
  if (getV3RlsAllowlistedCols(schemaCols, 'dept').length > 0) {
    return 'dept';
  }
  return undefined;
}

function compileSingleEffectiveRuleSql(
  rule: EffectiveDataSourcePermission | null | undefined,
  schemaCols: V3RlsSchemaColumnMap,
  fieldTypes: ReadonlyMap<string, DataSourceFieldType>,
  condOpts: Parameters<typeof compileV3RlsConditionSql>[3],
): V3RlsCompiledPredicate {
  if (!rule || rule.allowed !== true || rule.mode === 'denied') {
    return makeCompiledPredicate(false, '1 = 0', []);
  }
  if (rule.mode === 'all') {
    return makeCompiledPredicate(true, '1 = 1', []);
  }
  if (rule.mode === 'org_bound' || rule.mode === 'manual') {
    if (rule.allowedValues.includes('*')) {
      return makeCompiledPredicate(true, '1 = 1', []);
    }
    if (rule.allowedValues.length === 0) {
      return makeCompiledPredicate(false, '1 = 0', []);
    }
    const orgField = resolveDefaultOrgFieldKey(schemaCols, fieldTypes, condOpts.defaultOrgField);
    if (!orgField) {
      return makeCompiledPredicate(false, '1 = 0', []);
    }
    const params: unknown[] = [];
    const sql = compileV3RlsConditionSql(
      {
        field: orgField,
        operator: 'org_subtree_of',
        values: rule.allowedValues,
        fieldType: 'org_hierarchy',
      },
      schemaCols,
      params,
      condOpts,
    );
    if (sql === '1 = 0') {
      return makeCompiledPredicate(false, '1 = 0', []);
    }
    return makeCompiledPredicate(true, sql, params);
  }

  if (rule.mode === 'expression') {
    const clauses = normalizeV3RlsClauses(rule.expressions ?? [], { schemaCols, fieldTypes });
    if (clauses.length === 0) {
      return makeCompiledPredicate(false, '1 = 0', []);
    }

    const compiledClauseSqls: string[] = [];
    const combinedParams: unknown[] = [];

    for (const clause of clauses) {
      const clauseParams: unknown[] = [];
      const clauseSql = compileV3RlsClauseSql(clause, schemaCols, clauseParams, condOpts, 1);
      if (clauseSql === '1 = 0') continue;
      if (clauseSql === '1 = 1') {
        return makeCompiledPredicate(true, '1 = 1', []);
      }
      compiledClauseSqls.push(reindexV3RlsSqlPlaceholders(clauseSql, combinedParams.length));
      combinedParams.push(...clauseParams);
    }

    if (compiledClauseSqls.length === 0) {
      return makeCompiledPredicate(false, '1 = 0', []);
    }

    const combinedSql =
      compiledClauseSqls.length === 1
        ? compiledClauseSqls[0]!
        : `(${compiledClauseSqls.join(' OR ')})`;
    return makeCompiledPredicate(true, combinedSql, combinedParams);
  }

  return makeCompiledPredicate(false, '1 = 0', []);
}

export function compileV3RlsSql(input: V3RlsCompileSqlInput): V3RlsCompiledPredicate {
  const orgIndex =
    input.orgIndex ?? buildV3RlsOrgIndex(input.catalog, input.dynamicOrgNodes);
  const fieldTypes = buildFieldTypeMapFromSources(
    input.catalog,
    input.dataSourceKey,
    input.fieldTypes,
  );
  const effectiveSchemaCols: Record<string, readonly string[]> = { ...input.schemaCols };
  for (const rel of input.entityRelations ?? []) {
    if (rel.columns && rel.columns.length > 0 && !Object.prototype.hasOwnProperty.call(effectiveSchemaCols, rel.field)) {
      effectiveSchemaCols[rel.field] = rel.columns;
    }
    if (!fieldTypes.has(rel.field)) {
      fieldTypes.set(rel.field, rel.targetEntity === 'user' ? 'user_id' : 'org_hierarchy');
    }
  }
  const defaultOrgField = resolveDefaultOrgFieldKey(
    effectiveSchemaCols,
    fieldTypes,
    input.defaultOrgField,
  );
  const condOpts: Parameters<typeof compileV3RlsConditionSql>[3] = {
    orgIndex,
    fieldTypes,
    orgColumnRoles: input.orgColumnRoles,
    unassignedTokensLower: input.unassignedTokensLower,
    extraNodeTokensResolver: input.extraNodeTokensResolver,
    enumValueExpander: input.enumValueExpander,
    containsAliasExpander: input.containsAliasExpander,
    includeParentL1ForL2: input.includeParentL1ForL2,
    defaultOrgField,
    dialect: input.dialect ?? 'duckdb',
    quoteIdentifiers: input.quoteIdentifiers ?? true,
  };

  if (input.policies && input.policies.length > 0) {
    const allowEntries = input.policies.filter(
      (entry) => (entry.effect ?? 'allow') === 'allow' && entry.policy.enabled,
    );
    const denyEntries = input.policies.filter(
      (entry) => entry.effect === 'deny' && entry.policy.enabled,
    );
    if (allowEntries.length === 0) {
      return makeCompiledPredicate(false, '1 = 0', []);
    }

    const allowParts: V3RlsCompiledPredicate[] = [];
    let allowAll = false;
    for (const entry of allowEntries) {
      const resolvedRule = resolveV3RlsPolicyToEffectiveRule(entry.policy, input.userContext, {
        catalog: input.catalog,
        dataSourceKey: input.dataSourceKey,
        fieldTypes,
        orgIndex,
        entityRelations: input.entityRelations,
      });
      const compiled = compileSingleEffectiveRuleSql(
        resolvedRule,
        effectiveSchemaCols,
        fieldTypes,
        condOpts,
      );
      if (compiled.allowed && compiled.sql !== '1 = 0') {
        if (compiled.sql === '1 = 1') {
          allowAll = true;
          break;
        }
        allowParts.push(compiled);
      }
    }

    if (!allowAll && allowParts.length === 0) {
      return makeCompiledPredicate(false, '1 = 0', []);
    }

    const denyParts: V3RlsCompiledPredicate[] = [];
    for (const entry of denyEntries) {
      const resolvedRule = resolveV3RlsPolicyToEffectiveRule(entry.policy, input.userContext, {
        catalog: input.catalog,
        dataSourceKey: input.dataSourceKey,
        fieldTypes,
        orgIndex,
        entityRelations: input.entityRelations,
      });
      const compiled = compileSingleEffectiveRuleSql(
        resolvedRule,
        effectiveSchemaCols,
        fieldTypes,
        condOpts,
      );
      if (compiled.allowed && compiled.sql !== '1 = 0') {
        if (compiled.sql === '1 = 1') {
          return makeCompiledPredicate(false, '1 = 0', []);
        }
        denyParts.push(compiled);
      }
    }

    const finalParams: unknown[] = [];
    let allowSql = '1 = 1';
    if (!allowAll) {
      const sqls: string[] = [];
      for (const part of allowParts) {
        sqls.push(reindexV3RlsSqlPlaceholders(part.sql, finalParams.length));
        finalParams.push(...part.params);
      }
      allowSql = sqls.length === 1 ? sqls[0]! : `(${sqls.join(' OR ')})`;
    }

    if (denyParts.length === 0) {
      return makeCompiledPredicate(true, allowSql, finalParams);
    }

    const denySqls: string[] = [];
    for (const part of denyParts) {
      denySqls.push(reindexV3RlsSqlPlaceholders(part.sql, finalParams.length));
      finalParams.push(...part.params);
    }
    const combinedDenySql = denySqls.length === 1 ? denySqls[0]! : `(${denySqls.join(' OR ')})`;
    const finalSql =
      allowSql === '1 = 1'
        ? `(NOT (${combinedDenySql}))`
        : `((${allowSql}) AND NOT (${combinedDenySql}))`;
    return makeCompiledPredicate(true, finalSql, finalParams);
  }

  if (input.policy) {
    const resolvedRule = resolveV3RlsPolicyToEffectiveRule(input.policy, input.userContext, {
      catalog: input.catalog,
      dataSourceKey: input.dataSourceKey,
      fieldTypes,
      orgIndex,
      entityRelations: input.entityRelations,
    });
    return compileSingleEffectiveRuleSql(resolvedRule, effectiveSchemaCols, fieldTypes, condOpts);
  }

  return compileSingleEffectiveRuleSql(input.rule, effectiveSchemaCols, fieldTypes, condOpts);
}

export function combineV3RlsPartitionBranches(
  branches: readonly { readonly guardSql: string; readonly compiled: { readonly allowed: boolean; readonly sql: string; readonly params: readonly unknown[] } }[],
): V3RlsCompiledPredicate {
  const activeSqls: string[] = [];
  const combinedParams: unknown[] = [];

  for (const branch of branches) {
    if (!branch.compiled.allowed || branch.compiled.sql.trim() === '1 = 0') {
      continue;
    }
    const trimmed = branch.compiled.sql.trim();
    if (trimmed === '1 = 1' && branch.compiled.params.length === 0) {
      activeSqls.push(`(${branch.guardSql})`);
      continue;
    }
    const reindexed = reindexV3RlsSqlPlaceholders(branch.compiled.sql, combinedParams.length);
    activeSqls.push(`(${branch.guardSql} AND (${reindexed}))`);
    combinedParams.push(...branch.compiled.params);
  }

  if (activeSqls.length === 0) {
    return makeCompiledPredicate(false, '1 = 0', []);
  }
  return makeCompiledPredicate(
    true,
    activeSqls.length === 1 ? activeSqls[0]! : `(${activeSqls.join(' OR ')})`,
    combinedParams,
  );
}

function readRowFieldStrings(row: Readonly<Record<string, unknown>>, cols: readonly string[]): string[] {
  const raw: string[] = [];
  for (const col of cols) {
    if (!Object.prototype.hasOwnProperty.call(row, col)) continue;
    const val = row[col];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) raw.push(trimmed);
    } else if (Array.isArray(val)) {
      for (const entry of val) {
        if (typeof entry === 'string') {
          const trimmed = entry.trim();
          if (trimmed) raw.push(trimmed);
        }
      }
    }
  }
  return dedupV3RlsNonEmpty(raw);
}

function readRowFieldValues(row: Readonly<Record<string, unknown>>, cols: readonly string[]): DataSourceRowValue {
  const collected: string[] = [];
  for (const col of cols) {
    if (!Object.prototype.hasOwnProperty.call(row, col)) continue;
    const val = row[col];
    if (val === null || val === undefined) continue;
    if (Array.isArray(val)) {
      for (const entry of val) {
        if (typeof entry === 'string') {
          const trimmed = entry.trim();
          if (trimmed) collected.push(trimmed);
        } else if (typeof entry === 'number' && Number.isFinite(entry)) {
          collected.push(String(entry));
        } else if (typeof entry === 'boolean') {
          collected.push(entry ? 'true' : 'false');
        }
      }
    } else if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) collected.push(trimmed);
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      collected.push(String(val));
    } else if (typeof val === 'boolean') {
      collected.push(val ? 'true' : 'false');
    }
  }
  if (collected.length === 0) return undefined;
  return collected.length === 1 ? collected[0] : dedupV3RlsNonEmpty(collected);
}

export function buildGenericV3RlsRowAccessor(
  row: Readonly<Record<string, unknown>>,
  schemaCols: V3RlsSchemaColumnMap | undefined,
  options: {
    readonly orgIndex: V3RlsOrgIndex;
    readonly fieldTypes?: ReadonlyMap<string, DataSourceFieldType>;
    readonly orgColumnRoles?: V3RlsOrgColumnRoles;
    readonly unassignedTokensLower?: readonly string[];
    readonly enumValueExpander?: (field: string, values: readonly string[]) => readonly string[];
  },
): DataSourceRowAccessor {
  const roles = resolveOrgColumnRoles(options.orgColumnRoles);
  const unassignedSet = new Set(dedupV3RlsLower(options.unassignedTokensLower ?? []));
  const orgIndex = options.orgIndex;

  return (field: string): DataSourceRowValue => {
    const mappedCols = schemaCols
      ? getV3RlsAllowlistedCols(schemaCols, field)
      : SAFE_V3_RLS_SQL_COLUMN_NAME.test(field)
        ? [field]
        : [];
    if (mappedCols.length === 0) {
      return undefined;
    }

    const fieldType = options.fieldTypes?.get(field);
    if (fieldType === 'org_hierarchy') {
      const l1Cols = mappedCols.filter((c) => roles.l1Set.has(c));
      const l2Cols = mappedCols.filter((c) => roles.l2Set.has(c));
      const l3Cols = mappedCols.filter((c) => roles.l3Set.has(c));
      const orgUnitCols = mappedCols.filter((c) => roles.orgUnitIdSet.has(c));
      const orgPathCols = mappedCols.filter((c) => roles.orgPathSet.has(c));
      const unifiedCols = mappedCols.filter(
        (c) =>
          !roles.l1Set.has(c) &&
          !roles.l2Set.has(c) &&
          !roles.l3Set.has(c) &&
          !roles.orgUnitIdSet.has(c) &&
          !roles.structuredPathSet.has(c),
      );

      const isStructuredMultiCol =
        l1Cols.length > 0 || l2Cols.length > 0 || l3Cols.length > 0 || orgPathCols.length > 0;

      if (!isStructuredMultiCol) {
        const unifiedVals = readRowFieldStrings(row, unifiedCols);
        const orgUnitVals = readRowFieldStrings(row, orgUnitCols).filter(
          (v) => !unassignedSet.has(v.toLowerCase()),
        );
        const directVals = dedupV3RlsNonEmpty([...unifiedVals, ...orgUnitVals]);
        return directVals.length > 0 ? directVals : undefined;
      }

      const l1Candidates = readRowFieldStrings(row, l1Cols);
      let l1Key: string | undefined;
      for (const cand of l1Candidates) {
        const nodes = orgIndex.byToken.get(cand.toLowerCase());
        const l1 = nodes?.find((n) => n.level === 1);
        if (l1) {
          l1Key = l1.key;
          break;
        }
      }
      const effectiveL1Key = l1Key ?? l1Candidates[0];
      const isIgnoredSubToken = (token: string): boolean => {
        const trimmed = token.trim();
        if (!trimmed || unassignedSet.has(trimmed.toLowerCase())) return true;
        if (effectiveL1Key && trimmed.toLowerCase() === effectiveL1Key.toLowerCase()) return true;
        if (effectiveL1Key) {
          const nodes = orgIndex.byToken.get(trimmed.toLowerCase());
          if (nodes?.some((n) => n.level === 1 && n.key === effectiveL1Key)) return true;
        }
        if (!l1Key && l1Candidates.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
          return true;
        }
        return false;
      };

      const rawOrgUnitId = readRowFieldStrings(row, orgUnitCols)[0];
      const resolvedOrgUnitNode =
        rawOrgUnitId && !isIgnoredSubToken(rawOrgUnitId)
          ? (orgIndex.byKey.get(rawOrgUnitId) ??
            (() => {
              const hits = orgIndex.byToken.get(rawOrgUnitId.toLowerCase()) ?? [];
              return hits.length === 1 ? hits[0] : undefined;
            })())
          : undefined;
      const hasDeepOrgUnitId =
        Boolean(rawOrgUnitId && !isIgnoredSubToken(rawOrgUnitId)) &&
        (resolvedOrgUnitNode ? resolvedOrgUnitNode.level >= 2 : true);

      const l2RawCandidates = readRowFieldStrings(row, l2Cols).filter((t) => !isIgnoredSubToken(t));
      const l3RawCandidates = readRowFieldStrings(row, l3Cols).filter((t) => !isIgnoredSubToken(t));

      const rawOrgPath = readRowFieldStrings(row, orgPathCols)[0];
      const orgPathSegs =
        rawOrgPath && rawOrgPath.includes('/')
          ? rawOrgPath
              .split('/')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      const rawSubFromPath = orgPathSegs.length >= 2 ? orgPathSegs.slice(1) : [];
      const foldedOrgPathSubSegs: string[] = [];
      for (const seg of rawSubFromPath) {
        // L1=L2 auto-fold + consecutive duplicate fold
        if (foldedOrgPathSubSegs.length === 0 && isIgnoredSubToken(seg)) continue;
        if (
          foldedOrgPathSubSegs.length > 0 &&
          foldedOrgPathSubSegs[foldedOrgPathSubSegs.length - 1]!.toLowerCase() === seg.toLowerCase()
        ) {
          continue;
        }
        foldedOrgPathSubSegs.push(seg);
      }

      const deepTokens: string[] = [];
      if (hasDeepOrgUnitId && rawOrgUnitId) {
        deepTokens.push(rawOrgUnitId);
        const parsed = parseV3RlsLevelPrefixedOrgToken(rawOrgUnitId, orgIndex);
        if (parsed) deepTokens.push(parsed.composite);
        if (resolvedOrgUnitNode) {
          deepTokens.push(resolvedOrgUnitNode.key);
          if (resolvedOrgUnitNode.canonicalId !== resolvedOrgUnitNode.key) {
            deepTokens.push(resolvedOrgUnitNode.canonicalId);
          }
        }
      }
      if (foldedOrgPathSubSegs.length > 0) {
        const prefix = effectiveL1Key ?? orgPathSegs[0]!;
        deepTokens.push(`${prefix}::${foldedOrgPathSubSegs.join('::')}`);
        deepTokens.push(`l${foldedOrgPathSubSegs.length + 1}:${prefix}:${foldedOrgPathSubSegs.join(':')}`);
      }
      const isLeafDeeperThanL3 =
        foldedOrgPathSubSegs.length >= 3 ||
        Boolean(resolvedOrgUnitNode && resolvedOrgUnitNode.level >= 4) ||
        Boolean(rawOrgUnitId && /^l([4-9]|\d{2,}):/i.test(rawOrgUnitId));
      if (!isLeafDeeperThanL3 && l3RawCandidates.length > 0) {
        if (l2RawCandidates[0] && effectiveL1Key) {
          deepTokens.push(`${effectiveL1Key}::${l2RawCandidates[0]}::${l3RawCandidates[0]}`);
          deepTokens.push(`l3:${effectiveL1Key}:${l2RawCandidates[0]}:${l3RawCandidates[0]}`);
        }
        for (const l3Tok of l3RawCandidates) {
          if (l3Tok.startsWith('l3:') || l3Tok.includes('::')) {
            deepTokens.push(l3Tok);
            const parsed = parseV3RlsLevelPrefixedOrgToken(l3Tok, orgIndex);
            if (parsed) deepTokens.push(parsed.composite);
          }
        }
      }

      const isDeeperLeafThanL2 =
        l3RawCandidates.length > 0 ||
        foldedOrgPathSubSegs.length >= 2 ||
        (hasDeepOrgUnitId &&
          Boolean(
            (resolvedOrgUnitNode && resolvedOrgUnitNode.level >= 3) ||
              (rawOrgUnitId &&
                l2RawCandidates.length > 0 &&
                !l2RawCandidates.some((c) => c.toLowerCase() === rawOrgUnitId.toLowerCase()) &&
                resolvedOrgUnitNode?.level !== 1),
          ));

      if (isDeeperLeafThanL2 && deepTokens.length > 0) {
        return dedupV3RlsNonEmpty(deepTokens);
      }

      if (l2RawCandidates.length > 0 || deepTokens.length > 0) {
        const safeL2 = l2RawCandidates.filter((token) => {
          if (!effectiveL1Key) return true;
          const sep = token.indexOf('::');
          const checkTok = sep > 0 ? token.slice(0, sep).trim() : token;
          const matches = orgIndex.byToken.get(checkTok.toLowerCase());
          if (!matches || matches.length === 0) return true;
          return matches.every((n) => {
            if (n.key === effectiveL1Key || n.parentKey === effectiveL1Key) return true;
            return resolveV3RlsRootL1Ancestor(n, orgIndex)?.key === effectiveL1Key;
          });
        });
        const synthesized: string[] = [];
        if (effectiveL1Key && l2RawCandidates[0]) {
          synthesized.push(`${effectiveL1Key}::${l2RawCandidates[0]}`);
        }
        const out = dedupV3RlsNonEmpty([...deepTokens, ...synthesized, ...safeL2]);
        return out.length > 0 ? out : undefined;
      }

      const unifiedVals = readRowFieldStrings(row, unifiedCols);
      const fallbackOrgUnitVals =
        l1Candidates.length === 0
          ? readRowFieldStrings(row, orgUnitCols).filter((v) => !unassignedSet.has(v.toLowerCase()))
          : [];
      const out = dedupV3RlsNonEmpty([...l1Candidates, ...unifiedVals, ...fallbackOrgUnitVals]);
      return out.length > 0 ? out : undefined;
    }

    return readRowFieldValues(row, mappedCols);
  };
}

function evaluateSingleEffectiveRuleRow(
  rule: EffectiveDataSourcePermission | null | undefined,
  row: Readonly<Record<string, unknown>>,
  rowAccessor: DataSourceRowAccessor,
  orgMatcher: DataSourceOrgHierarchyMatcher,
  options: {
    readonly orgIndex: V3RlsOrgIndex;
    readonly schemaCols?: V3RlsSchemaColumnMap;
    readonly fieldTypes: ReadonlyMap<string, DataSourceFieldType>;
    readonly orgColumnRoles?: V3RlsOrgColumnRoles;
    readonly unassignedTokensLower?: readonly string[];
    readonly extraNodeTokensResolver?: (node: V3RlsOrgNode) => readonly string[];
    readonly enumValueExpander?: (field: string, values: readonly string[]) => readonly string[];
    readonly containsAliasExpander?: (
      field: string,
      fieldType: DataSourceFieldType | undefined,
      substringsLower: readonly string[],
    ) => readonly string[];
    readonly includeParentL1ForL2?: boolean;
    readonly defaultOrgField?: string;
    readonly rawFieldValuesAccessor?: DataSourceRowAccessor;
    readonly hasCustomRowAccessor?: boolean;
  },
): boolean {
  if (!rule || rule.allowed !== true || rule.mode === 'denied') {
    return false;
  }
  if (rule.mode === 'all') {
    return true;
  }
  if (rule.mode === 'org_bound' || rule.mode === 'manual') {
    if (rule.allowedValues.includes('*')) {
      return true;
    }
    if (rule.allowedValues.length === 0) {
      return false;
    }
    const orgField = options.schemaCols
      ? resolveDefaultOrgFieldKey(options.schemaCols, options.fieldTypes, options.defaultOrgField)
      : (options.defaultOrgField ??
        Array.from(options.fieldTypes.entries()).find(([, t]) => t === 'org_hierarchy')?.[0] ??
        'dept');
    if (!orgField) {
      return false;
    }
    const rawPrimary = rowAccessor(orgField);
    const rawSecondary = orgField === 'dept' ? rowAccessor('l2_dept') : undefined;
    const rowOrgValues = dedupV3RlsNonEmpty([
      ...(Array.isArray(rawPrimary)
        ? rawPrimary
        : typeof rawPrimary === 'string'
          ? [rawPrimary]
          : []),
      ...(Array.isArray(rawSecondary)
        ? rawSecondary
        : typeof rawSecondary === 'string'
          ? [rawSecondary]
          : []),
    ]);
    if (rowOrgValues.length === 0) {
      return false;
    }
    const roles = resolveOrgColumnRoles(options.orgColumnRoles);
    const unassignedSet = new Set(dedupV3RlsLower(options.unassignedTokensLower ?? []));
    const hasExplicitSubOrUnit = [...roles.orgUnitIdSet, ...roles.l2Set, ...roles.l3Set].some(
      (col) => {
        if (!Object.prototype.hasOwnProperty.call(row, col)) return false;
        const v = row[col];
        return typeof v === 'string' && v.trim().length > 0 && !unassignedSet.has(v.trim().toLowerCase());
      },
    );
    if (options.includeParentL1ForL2 && !hasExplicitSubOrUnit) {
      const expandedTargets = expandV3RlsOrgTargetTokens(rule.allowedValues, options.orgIndex, {
        extraNodeTokensResolver: options.extraNodeTokensResolver,
        includeParentL1ForL2: true,
      });
      return orgMatcher(rowOrgValues, expandedTargets, 'org_subtree_of');
    }
    return orgMatcher(rowOrgValues, rule.allowedValues, 'org_subtree_of');
  }

  if (rule.mode === 'expression') {
    const clauses = normalizeV3RlsClauses(rule.expressions ?? [], {
      schemaCols: options.schemaCols,
      fieldTypes: options.fieldTypes,
      enforceFieldAllowlist: true,
    });
    const rawFieldValuesAccessor: DataSourceRowAccessor | undefined =
      options.rawFieldValuesAccessor ??
      (options.schemaCols
        ? (field: string): DataSourceRowValue => {
            const mappedCols = getV3RlsAllowlistedCols(options.schemaCols!, field);
            if (mappedCols.length === 0) return undefined;
            return readRowFieldValues(row, mappedCols);
          }
        : !options.hasCustomRowAccessor
          ? (field: string): DataSourceRowValue =>
              SAFE_V3_RLS_SQL_COLUMN_NAME.test(field) ? readRowFieldValues(row, [field]) : undefined
          : undefined);
    const evalOptions: DataSourceExpressionEvalOptions = {
      ...(options.enumValueExpander ? { enumValueExpander: options.enumValueExpander } : {}),
      ...(rawFieldValuesAccessor ? { rawFieldValuesAccessor } : {}),
      containsAliasResolver: (cond, substringsLower) => {
        const fieldType = cond.fieldType ?? options.fieldTypes.get(cond.field);
        const aliasMatches = new Set<string>(
          options.containsAliasExpander
            ? dedupV3RlsLower(options.containsAliasExpander(cond.field, fieldType, substringsLower))
            : [],
        );
        if (fieldType === 'org_hierarchy') {
          for (const node of options.orgIndex.byKey.values()) {
            const nodeToks = collectV3RlsNodeTokens(node, options.extraNodeTokensResolver);
            if (nodeToks.some((t) => substringsLower.some((sub) => t.includes(sub)))) {
              for (const t of nodeToks) aliasMatches.add(t);
            }
          }
        }
        return aliasMatches;
      },
    };
    return evaluateResolvedDataSourceExpressions(clauses, rowAccessor, orgMatcher, evalOptions);
  }

  return false;
}

export function evaluateV3RlsRow(input: V3RlsRowEvaluateInput): boolean {
  const orgIndex =
    input.orgIndex ?? buildV3RlsOrgIndex(input.catalog, input.dynamicOrgNodes);
  const fieldTypes = buildFieldTypeMapFromSources(
    input.catalog,
    input.dataSourceKey,
    input.fieldTypes,
  );
  let effectiveSchemaCols = input.schemaCols;
  if (input.entityRelations && input.entityRelations.length > 0) {
    const merged: Record<string, readonly string[]> = effectiveSchemaCols
      ? { ...effectiveSchemaCols }
      : {};
    for (const rel of input.entityRelations) {
      if (rel.columns && rel.columns.length > 0 && !Object.prototype.hasOwnProperty.call(merged, rel.field)) {
        merged[rel.field] = rel.columns;
      }
      if (!fieldTypes.has(rel.field)) {
        fieldTypes.set(rel.field, rel.targetEntity === 'user' ? 'user_id' : 'org_hierarchy');
      }
    }
    effectiveSchemaCols = merged;
  }

  const orgMatcher = input.orgMatcher ?? createV3RlsOrgHierarchyMatcher(orgIndex);
  const rowAccessor =
    input.rowAccessor ??
    buildGenericV3RlsRowAccessor(input.row, effectiveSchemaCols, {
      orgIndex,
      fieldTypes,
      orgColumnRoles: input.orgColumnRoles,
      unassignedTokensLower: input.unassignedTokensLower,
    });

  const evalOpts = {
    orgIndex,
    schemaCols: effectiveSchemaCols,
    fieldTypes,
    orgColumnRoles: input.orgColumnRoles,
    unassignedTokensLower: input.unassignedTokensLower,
    extraNodeTokensResolver: input.extraNodeTokensResolver,
    enumValueExpander: input.enumValueExpander,
    containsAliasExpander: input.containsAliasExpander,
    includeParentL1ForL2: input.includeParentL1ForL2,
    defaultOrgField: input.defaultOrgField,
    rawFieldValuesAccessor: input.rawFieldValuesAccessor,
    hasCustomRowAccessor: input.rowAccessor !== undefined,
  };

  if (input.policies && input.policies.length > 0) {
    const allowEntries = input.policies.filter(
      (entry) => (entry.effect ?? 'allow') === 'allow' && entry.policy.enabled,
    );
    const denyEntries = input.policies.filter(
      (entry) => entry.effect === 'deny' && entry.policy.enabled,
    );
    if (allowEntries.length === 0) {
      return false;
    }

    let allowed = false;
    for (const entry of allowEntries) {
      const resolvedRule = resolveV3RlsPolicyToEffectiveRule(entry.policy, input.userContext, {
        catalog: input.catalog,
        dataSourceKey: input.dataSourceKey,
        fieldTypes,
        orgIndex,
        entityRelations: input.entityRelations,
      });
      if (evaluateSingleEffectiveRuleRow(resolvedRule, input.row, rowAccessor, orgMatcher, evalOpts)) {
        allowed = true;
        break;
      }
    }
    if (!allowed) {
      return false;
    }

    for (const entry of denyEntries) {
      const resolvedRule = resolveV3RlsPolicyToEffectiveRule(entry.policy, input.userContext, {
        catalog: input.catalog,
        dataSourceKey: input.dataSourceKey,
        fieldTypes,
        orgIndex,
        entityRelations: input.entityRelations,
      });
      if (evaluateSingleEffectiveRuleRow(resolvedRule, input.row, rowAccessor, orgMatcher, evalOpts)) {
        return false;
      }
    }
    return true;
  }

  if (input.policy) {
    const resolvedRule = resolveV3RlsPolicyToEffectiveRule(input.policy, input.userContext, {
      catalog: input.catalog,
      dataSourceKey: input.dataSourceKey,
      fieldTypes,
      orgIndex,
      entityRelations: input.entityRelations,
    });
    return evaluateSingleEffectiveRuleRow(resolvedRule, input.row, rowAccessor, orgMatcher, evalOpts);
  }

  return evaluateSingleEffectiveRuleRow(input.rule, input.row, rowAccessor, orgMatcher, evalOpts);
}

export function filterRowsWithV3Rls<
  TRow extends Readonly<Record<string, unknown>> = Record<string, unknown>,
>(input: V3RlsFilterRowsInput<TRow>): TRow[] {
  const orgIndex =
    input.orgIndex ?? buildV3RlsOrgIndex(input.catalog, input.dynamicOrgNodes);
  const fieldTypes = buildFieldTypeMapFromSources(
    input.catalog,
    input.dataSourceKey,
    input.fieldTypes,
  );
  const orgMatcher = input.orgMatcher ?? createV3RlsOrgHierarchyMatcher(orgIndex);

  return input.rows.filter((row) =>
    evaluateV3RlsRow({
      ...input,
      row,
      orgIndex,
      fieldTypes,
      orgMatcher,
      ...(input.buildRowAccessor
        ? { rowAccessor: input.buildRowAccessor(row, orgIndex) }
        : {}),
    }),
  );
}
