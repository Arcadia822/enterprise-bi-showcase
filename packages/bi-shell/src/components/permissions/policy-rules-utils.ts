import {
  DEFAULT_DATA_SOURCE_ACTIONS,
  DEFAULT_FALLBACK_ROLE_ID,
  PLATFORM_ADMIN_ROLE_ID,
  isDataSourcePolicyV3,
  type DataSourceConditionGroupV3,
  type DataSourceConditionOperatorV3,
  type DataSourceConditionV3,
  type DataSourceExpressionCondition,
  type DataSourceExpressionGroup,
  type DataSourceExpressionOperator,
  type DataSourceExpressionValueSource,
  type DataSourceFieldType,
  type DataSourceLegacyRule,
  type DataSourcePolicyV3,
  type DataSourceRule,
  type DirectoryUserItem,
  type DomainPermissionDataSourceFieldMeta,
  type DomainPermissionDataSourceMeta,
  type DomainPermissionDeptMeta,
  type DomainPermissionsCatalog,
  type DomainPermissionUserAttributeMeta,
  type OrgDirectorySnapshot,
  type OrgHierarchyBindingMode,
  type OrgTreeMatchMode,
  type OrgUserAttributes,
  type PermissionRoleDefinition,
  type PermissionRuleAttribution,
  type ResolvedDataSourceCondition,
  type ResolvedDataSourceExpressionClause,
  type UserRoleAssignmentsMap,
} from '@local-bi/contracts';
import {
  buildDeptMap,
  extractOrgUserMeta,
  getActiveOrgDepartments,
  getActiveOrgUsers,
} from './org-tree-utils.ts';

export interface UnifiedPermissionMember {
  readonly userId: string;
  readonly displayName: string;
  readonly email?: string;
  readonly deptId?: string;
  readonly deptIds?: readonly string[];
  readonly ancestorDeptIds?: readonly string[];
  readonly deptLabel: string;
  readonly avatarUrl?: string;
  readonly jobTitle?: string;
  readonly candidateKeys: readonly string[];
}

export interface OrgHierarchyTreeNode {
  readonly key: string;
  readonly canonicalId: string;
  readonly level: number;
  readonly parentKey?: string;
  readonly label: string;
  readonly fullLabel: string;
  readonly aliases: readonly string[];
}

export interface AttributionLabelCopy {
  readonly attributionAdminBypass: string;
  readonly attributionGuestBypass: string;
  readonly attributionUserOverride: string;
  readonly attributionDeptRulePrefix: string;
  readonly attributionDeptRuleSuffix: string;
  readonly attributionRolePrefix: string;
  readonly attributionRoleSuffix: string;
  readonly attributionRoleUnionPrefix: string;
  readonly attributionPolicyRulePrefix?: string;
  readonly attributionPolicyRuleUnionPrefix?: string;
  readonly attributionDefaultPolicy: string;
  readonly attributionImplicitDefault: string;
}

function collectCandidateKeys(values: ReadonlyArray<string | undefined>): string[] {
  const keys = new Set<string>();
  for (const raw of values) {
    const trimmed = raw?.trim() ?? '';
    if (trimmed) {
      keys.add(trimmed);
    }
  }
  return Array.from(keys);
}

function buildDirectoryUserCandidateKeys(item: DirectoryUserItem): string[] {
  const openId = item.open_id?.trim() ?? '';
  const unionId = item.union_id?.trim() ?? '';
  return collectCandidateKeys([
    item.userId,
    openId,
    openId ? `feishu:${openId}` : undefined,
    unionId,
    unionId ? `feishu:${unionId}` : undefined,
  ]);
}

export function expandLookupKeys(key: string): string[] {
  const trimmed = key.trim();
  if (!trimmed) return [];
  const keys = [trimmed];
  if (trimmed.startsWith('feishu:')) {
    const bare = trimmed.slice('feishu:'.length).trim();
    if (bare) keys.push(bare);
  } else {
    keys.push(`feishu:${trimmed}`);
  }
  return keys;
}

export function buildUnifiedPermissionMembers(
  orgSnapshot: OrgDirectorySnapshot | null,
  directoryUsers: readonly DirectoryUserItem[],
): UnifiedPermissionMember[] {
  const activeDepts = getActiveOrgDepartments(orgSnapshot?.departments ?? []);
  const activeUsers = getActiveOrgUsers(orgSnapshot?.users ?? []);
  const deptById = buildDeptMap(activeDepts);

  const members: UnifiedPermissionMember[] = [];
  const keyToIndex = new Map<string, number>();

  const registerKeys = (keys: readonly string[], index: number) => {
    for (const key of keys) {
      for (const expanded of expandLookupKeys(key)) {
        if (!keyToIndex.has(expanded)) {
          keyToIndex.set(expanded, index);
        }
      }
    }
  };

  for (const user of activeUsers) {
    const meta = extractOrgUserMeta(user);
    const attrs = (user.attributes ?? {}) as OrgUserAttributes;
    const email = typeof attrs.email === 'string' && attrs.email.trim() ? attrs.email.trim() : undefined;
    const primaryDeptId = user.primaryDeptId?.trim() || user.deptIds?.[0]?.trim() || undefined;
    const deptLabel = (primaryDeptId ? deptById.get(primaryDeptId)?.name : undefined) ?? '';
    const candidateKeys = collectCandidateKeys([user.userId, ...meta.candidateIds]);
    const canonicalId = user.userId.trim() || candidateKeys[0] || '';
    if (!canonicalId) continue;

    const index = members.length;
    members.push({
      userId: canonicalId,
      displayName: user.displayName?.trim() || canonicalId,
      email,
      deptId: primaryDeptId,
      deptIds: user.deptIds,
      ancestorDeptIds: user.ancestorDeptIds,
      deptLabel,
      avatarUrl: meta.avatarUrl,
      jobTitle: meta.jobTitle || undefined,
      candidateKeys,
    });
    registerKeys(candidateKeys, index);
  }

  for (const item of directoryUsers) {
    const itemKeys = buildDirectoryUserCandidateKeys(item);
    const fallbackId = item.userId?.trim() || item.open_id?.trim() || itemKeys[0] || '';
    if (!fallbackId) continue;

    const dirDeptLabel =
      item.l2DeptName?.trim() ||
      item.l1DeptName?.trim() ||
      item.departmentPath.map((p) => p.trim()).filter(Boolean).join(' / ') ||
      '';
    const dirDeptId =
      item.l2DeptId?.trim() ||
      item.l1DeptId?.trim() ||
      item.primaryDeptId?.trim() ||
      item.deptIds?.[0]?.trim() ||
      undefined;
    const dirEmail = item.email?.trim() || undefined;
    const dirJobTitle = item.jobTitle?.trim() || undefined;
    const dirAvatarUrl = item.avatarUrl?.trim() || undefined;

    let matchedIndex: number | undefined;
    for (const key of itemKeys) {
      for (const expanded of expandLookupKeys(key)) {
        const idx = keyToIndex.get(expanded);
        if (idx !== undefined) {
          matchedIndex = idx;
          break;
        }
      }
      if (matchedIndex !== undefined) break;
    }

    if (matchedIndex !== undefined) {
      const existing = members[matchedIndex]!;
      const mergedKeys = collectCandidateKeys([...existing.candidateKeys, ...itemKeys]);
      const mergedDeptIds = collectCandidateKeys([
        ...(existing.deptIds ?? []),
        ...(item.deptIds ?? []),
        item.primaryDeptId,
        item.l1DeptId,
        item.l2DeptId,
      ]);
      members[matchedIndex] = {
        ...existing,
        displayName: existing.displayName || item.name?.trim() || existing.userId,
        email: existing.email || dirEmail,
        deptId: existing.deptId || dirDeptId,
        deptIds: mergedDeptIds.length > 0 ? mergedDeptIds : existing.deptIds,
        deptLabel: dirDeptLabel || existing.deptLabel,
        avatarUrl: existing.avatarUrl || dirAvatarUrl,
        jobTitle: existing.jobTitle || dirJobTitle,
        candidateKeys: mergedKeys,
      };
      registerKeys(mergedKeys, matchedIndex);
      continue;
    }

    const index = members.length;
    const itemDeptIds = collectCandidateKeys([
      ...(item.deptIds ?? []),
      item.primaryDeptId,
      item.l1DeptId,
      item.l2DeptId,
    ]);
    members.push({
      userId: fallbackId,
      displayName: item.name?.trim() || fallbackId,
      email: dirEmail,
      deptId: dirDeptId,
      deptIds: itemDeptIds.length > 0 ? itemDeptIds : undefined,
      deptLabel: dirDeptLabel,
      avatarUrl: dirAvatarUrl,
      jobTitle: dirJobTitle,
      candidateKeys: itemKeys,
    });
    registerKeys(itemKeys, index);
  }

  return members;
}

export function buildMemberLookup(
  members: readonly UnifiedPermissionMember[],
): Map<string, UnifiedPermissionMember> {
  const map = new Map<string, UnifiedPermissionMember>();
  for (const member of members) {
    for (const key of [member.userId, ...member.candidateKeys]) {
      for (const expanded of expandLookupKeys(key)) {
        if (!map.has(expanded)) {
          map.set(expanded, member);
        }
      }
    }
  }
  return map;
}

export function buildOrgHierarchyTreeNodes(
  catalog: DomainPermissionsCatalog | null | undefined,
  isZh: boolean,
): OrgHierarchyTreeNode[] {
  const orgVar = catalog?.variables?.find((v) => v.kind === 'org_hierarchy');
  const rawNodes =
    orgVar?.nodes && orgVar.nodes.length > 0
      ? orgVar.nodes
      : (catalog?.departmentOptions ?? []).map((dept) => ({
          key: dept.key,
          canonicalId: dept.canonicalId,
          label: dept.label,
          level: dept.level,
          parentKey: dept.parentKey,
          aliases: dept.aliases,
        }));

  const labelByKey = new Map<string, string>();
  for (const node of rawNodes) {
    labelByKey.set(node.key, isZh ? node.label.zh : node.label.en);
  }

  const normalizedNodes: OrgHierarchyTreeNode[] = rawNodes.map((node) => {
    const label = isZh ? node.label.zh : node.label.en;
    const parentLabel = node.parentKey ? labelByKey.get(node.parentKey) : undefined;
    const explicitFull =
      'fullLabel' in node && node.fullLabel
        ? isZh
          ? node.fullLabel.zh
          : node.fullLabel.en
        : undefined;
    const fullLabel =
      explicitFull ?? (node.level > 1 && parentLabel ? `${parentLabel} - ${label}` : label);
    return {
      key: node.key,
      canonicalId: node.canonicalId,
      level: node.level,
      ...(node.parentKey !== undefined ? { parentKey: node.parentKey } : {}),
      label,
      fullLabel,
      aliases: node.aliases ?? [],
    };
  });

  const childrenByParent = new Map<string, OrgHierarchyTreeNode[]>();
  const l1Nodes: OrgHierarchyTreeNode[] = [];
  const placedKeys = new Set<string>();

  for (const node of normalizedNodes) {
    if (node.level === 1 || !node.parentKey) {
      l1Nodes.push(node);
    } else {
      const list = childrenByParent.get(node.parentKey) ?? [];
      list.push(node);
      childrenByParent.set(node.parentKey, list);
    }
  }

  const ordered: OrgHierarchyTreeNode[] = [];
  const visitChildren = (parentKey: string) => {
    const children = childrenByParent.get(parentKey) ?? [];
    for (const child of children) {
      if (placedKeys.has(child.key)) continue;
      placedKeys.add(child.key);
      ordered.push(child);
      visitChildren(child.key);
    }
  };

  for (const l1 of l1Nodes) {
    if (!placedKeys.has(l1.key)) {
      placedKeys.add(l1.key);
      ordered.push(l1);
    }
    visitChildren(l1.key);
  }

  for (const node of normalizedNodes) {
    if (!placedKeys.has(node.key)) {
      placedKeys.add(node.key);
      ordered.push(node);
    }
  }

  return ordered;
}

function findOrgDeptLabel(deptKey: string, orgSnapshot: OrgDirectorySnapshot | null): string | null {
  const trimmed = deptKey.trim();
  if (!trimmed || !orgSnapshot) return null;
  for (const dept of orgSnapshot.departments) {
    if (dept.isDeleted) continue;
    if (dept.deptId === trimmed || dept.externalId === trimmed) {
      return dept.name;
    }
  }
  return null;
}

export function resolveOrgNodeDisplayLabel(
  nodeKey: string,
  catalog: DomainPermissionsCatalog | null | undefined,
  orgSnapshot: OrgDirectorySnapshot | null,
  isZh: boolean,
  preferFullLabel = true,
): string {
  const trimmed = nodeKey.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const treeNodes = buildOrgHierarchyTreeNodes(catalog, isZh);

  for (const node of treeNodes) {
    const matches =
      node.key.toLowerCase() === lower ||
      node.canonicalId.toLowerCase() === lower ||
      node.label.toLowerCase() === lower ||
      node.fullLabel.toLowerCase() === lower ||
      node.aliases.some((alias) => alias.toLowerCase() === lower);
    if (matches) {
      return preferFullLabel ? node.fullLabel : node.label;
    }
  }

  return findOrgDeptLabel(trimmed, orgSnapshot) ?? trimmed;
}

export function resolveDeptDisplayLabel(
  deptKey: string,
  allDepts: readonly DomainPermissionDeptMeta[],
  orgSnapshot: OrgDirectorySnapshot | null,
  isZh: boolean,
): string {
  const trimmed = deptKey.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  for (const dept of allDepts) {
    if (
      dept.key.toLowerCase() === lower ||
      dept.canonicalId.toLowerCase() === lower ||
      (dept.aliases ?? []).some((a) => a.toLowerCase() === lower)
    ) {
      if (dept.level === 2 && dept.parentKey) {
        const parent = allDepts.find((d) => d.key === dept.parentKey);
        if (parent) {
          return `${isZh ? parent.label.zh : parent.label.en} - ${isZh ? dept.label.zh : dept.label.en}`;
        }
      }
      return isZh ? dept.label.zh : dept.label.en;
    }
  }
  return findOrgDeptLabel(trimmed, orgSnapshot) ?? trimmed;
}

export function resolveMemberEffectiveRoleIds(
  member: Pick<UnifiedPermissionMember, 'userId' | 'candidateKeys'>,
  userRoleAssignments: UserRoleAssignmentsMap | undefined,
  roles?: readonly PermissionRoleDefinition[],
): string[] {
  const assignments = userRoleAssignments ?? {};
  const validRoleIdSet = roles
    ? new Set<string>([
        DEFAULT_FALLBACK_ROLE_ID,
        PLATFORM_ADMIN_ROLE_ID,
        ...roles.filter((r) => isCustomAssignableRole(r)).map((r) => r.id),
      ])
    : null;

  const candidateKeys = new Set<string>();
  for (const raw of [member.userId, ...member.candidateKeys]) {
    for (const expanded of expandLookupKeys(raw)) {
      candidateKeys.add(expanded);
    }
  }

  let hasExplicitAssignment = false;
  const roleIds = new Set<string>();
  for (const key of candidateKeys) {
    if (Object.hasOwn(assignments, key)) {
      hasExplicitAssignment = true;
      for (const rawRoleId of assignments[key] ?? []) {
        const trimmed = rawRoleId?.trim() ?? '';
        if (!trimmed) continue;
        if (validRoleIdSet) {
          if (validRoleIdSet.has(trimmed)) {
            roleIds.add(trimmed);
          }
        } else if (trimmed === PLATFORM_ADMIN_ROLE_ID || !isSuperAdminRoleDefinition({ id: trimmed })) {
          roleIds.add(trimmed);
        }
      }
    }
  }

  if (!hasExplicitAssignment) {
    return [DEFAULT_FALLBACK_ROLE_ID];
  }
  return Array.from(roleIds);
}

export function countMembersPerRole(
  userRoleAssignments: UserRoleAssignmentsMap | undefined,
  members?: readonly UnifiedPermissionMember[],
  roles?: readonly PermissionRoleDefinition[],
): Map<string, number> {
  const counts = new Map<string, Set<string>>();
  const memberByKey = members ? buildMemberLookup(members) : null;
  const countedMemberIds = new Set<string>();

  if (members) {
    for (const member of members) {
      if (!member.userId || countedMemberIds.has(member.userId)) continue;
      countedMemberIds.add(member.userId);
      const effectiveRoles = resolveMemberEffectiveRoleIds(member, userRoleAssignments, roles);
      for (const roleId of effectiveRoles) {
        const set = counts.get(roleId) ?? new Set<string>();
        set.add(member.userId);
        counts.set(roleId, set);
      }
    }
  }

  for (const [rawUserId, roleIds] of Object.entries(userRoleAssignments ?? {})) {
    const matched = memberByKey
      ? expandLookupKeys(rawUserId)
          .map((k) => memberByKey.get(k))
          .find((m): m is UnifiedPermissionMember => Boolean(m))
      : undefined;
    if (matched && countedMemberIds.has(matched.userId)) continue;
    const canonicalUserKey = matched?.userId ?? rawUserId.trim();
    if (!canonicalUserKey) continue;
    for (const roleId of roleIds ?? []) {
      const trimmed = roleId?.trim() ?? '';
      if (!trimmed) continue;
      const set = counts.get(trimmed) ?? new Set<string>();
      set.add(canonicalUserKey);
      counts.set(trimmed, set);
    }
  }

  const result = new Map<string, number>();
  for (const [roleId, set] of counts.entries()) {
    result.set(roleId, set.size);
  }
  return result;
}

export function getDefaultRoleMembers(
  authorizedMembers: readonly UnifiedPermissionMember[],
  userRoleAssignments: UserRoleAssignmentsMap | undefined,
  roles: readonly PermissionRoleDefinition[],
): UnifiedPermissionMember[] {
  const out: UnifiedPermissionMember[] = [];
  const seen = new Set<string>();
  for (const member of authorizedMembers) {
    if (!member.userId || seen.has(member.userId)) continue;
    seen.add(member.userId);
    const effective = resolveMemberEffectiveRoleIds(member, userRoleAssignments, roles);
    if (effective.includes(DEFAULT_FALLBACK_ROLE_ID)) {
      out.push(member);
    }
  }
  return out;
}

export function getRoleAssignedMemberDetails(
  roleId: string,
  userRoleAssignments: UserRoleAssignmentsMap | undefined,
  members: readonly UnifiedPermissionMember[],
): {
  readonly count: number;
  readonly matchedMembers: UnifiedPermissionMember[];
  readonly unmatchedUserIds: string[];
} {
  const memberByKey = buildMemberLookup(members);
  const matchedMembers: UnifiedPermissionMember[] = [];
  const matchedIds = new Set<string>();
  const unmatchedUserIds: string[] = [];
  const unmatchedSeen = new Set<string>();

  for (const [rawUserId, roleIds] of Object.entries(userRoleAssignments ?? {})) {
    if (!(roleIds ?? []).includes(roleId)) continue;
    const matched = expandLookupKeys(rawUserId)
      .map((k) => memberByKey.get(k))
      .find((m): m is UnifiedPermissionMember => Boolean(m));
    if (matched) {
      if (!matchedIds.has(matched.userId)) {
        matchedIds.add(matched.userId);
        matchedMembers.push(matched);
      }
    } else {
      const trimmed = rawUserId.trim();
      if (trimmed && !unmatchedSeen.has(trimmed)) {
        unmatchedSeen.add(trimmed);
        unmatchedUserIds.push(trimmed);
      }
    }
  }

  return {
    count: matchedMembers.length + unmatchedUserIds.length,
    matchedMembers,
    unmatchedUserIds,
  };
}

export function formatOrgBindingModeLabel(
  mode: OrgHierarchyBindingMode | undefined,
  isZh: boolean,
): string {
  const effective = mode ?? 'self_and_descendants';
  switch (effective) {
    case 'ancestors_self_and_descendants':
      return isZh ? '上级、自身及下级' : 'Ancestors, self & descendants';
    case 'l1':
      return isZh ? '一级组织' : 'L1 Org';
    case 'l2':
      return isZh ? '二级组织' : 'L2 Org';
    case 'self_and_descendants':
    default:
      return isZh ? '所属组织节点及下级' : 'Self & descendants';
  }
}

export function formatOrgTreeMatchModeLabel(
  mode: OrgTreeMatchMode | undefined,
  isZh: boolean,
): string {
  switch (mode) {
    case 'exact':
      return isZh ? '节点一致' : 'Exact node';
    case 'self_and_ancestors':
      return isZh ? '节点一致及上级' : 'Node & ancestors';
    case 'ancestors_self_and_descendants':
      return isZh ? '节点一致、上级及下级' : 'Node, ancestors & descendants';
    case 'self_and_descendants':
    default:
      return isZh ? '节点一致及下级' : 'Node & descendants';
  }
}

export function formatOperatorSymbol(
  operator: DataSourceExpressionOperator | DataSourceConditionOperatorV3,
  isZh: boolean,
): string {
  switch (operator) {
    case 'eq':
      return '=';
    case 'neq':
      return '≠';
    case 'in':
      return isZh ? '属于' : 'in';
    case 'not_in':
      return isZh ? '不属于' : 'not in';
    case 'contains':
      return isZh ? '包含' : 'contains';
    case 'not_contains':
      return isZh ? '不包含' : 'not contains';
    case 'gt':
      return '>';
    case 'gte':
      return '≥';
    case 'lt':
      return '<';
    case 'lte':
      return '≤';
    case 'is_empty':
      return isZh ? '为空' : 'is empty';
    case 'is_not_empty':
      return isZh ? '不为空' : 'is not empty';
    case 'org_subtree_of':
    case 'org_self_and_descendants':
      return isZh ? '指定组织及所有下级组织' : 'Specific orgs & descendants';
    case 'org_exact':
      return isZh ? '指定组织' : 'Specific orgs';
    case 'org_self_and_ancestors':
      return isZh ? '节点一致及上级' : 'node & ancestors';
    case 'org_ancestors_self_and_descendants':
      return isZh ? '节点一致、上级及下级' : 'node, ancestors & descendants';
    case 'org_matches_user':
      return isZh ? '匹配访问者组织' : 'Matches visitor org';
    case 'is_current_user':
      return isZh ? '访问者本人' : 'current visitor';
    case 'equals_user_l1':
      return isZh ? '= 用户一级组织' : '= User L1 Org';
    case 'equals_user_l2':
      return isZh ? '= 用户二级组织' : '= User L2 Org';
  }
}

export function formatDataSourceRecordScopeSummary(
  policy: DataSourcePolicyV3 | DataSourceRule | null | undefined,
  dsMeta: DomainPermissionDataSourceMeta | undefined,
  catalog: DomainPermissionsCatalog | undefined,
  isZh: boolean,
): string {
  const normalized = isDataSourcePolicyV3(policy)
    ? policy
    : convertDataSourceRuleToPolicyV3(policy, dsMeta, catalog);

  if (!normalized.enabled) {
    return isZh ? '未开启' : 'Disabled';
  }
  switch (normalized.recordScope.kind) {
    case 'all':
      return isZh ? '全部可读' : 'All records';
    case 'related_to_me': {
      const targets = normalized.recordScope.targets ?? [];
      if (targets.length >= 2) {
        const isAnd = normalized.recordScope.combinator === 'and';
        return isZh
          ? `与成员本人相关 · ${isAnd ? '全部（且）' : '任一（或）'}`
          : `Related to current member · ${isAnd ? 'All (AND)' : 'Any (OR)'}`;
      }
      return isZh ? '与成员本人相关' : 'Related to current member';
    }
    case 'conditions':
      return isZh ? '满足特定条件' : 'Matching specific conditions';
  }
}

export function isDataSourceRuleEnabled(rule: DataSourceRule | null | undefined): boolean {
  if (!rule) return false;
  if (isDataSourcePolicyV3(rule)) {
    return rule.enabled === true;
  }
  return rule.mode !== 'denied';
}

function mapLegacyOrgModeToTreeMode(mode: OrgHierarchyBindingMode | undefined): OrgTreeMatchMode {
  if (mode === 'l1' || mode === 'ancestors_self_and_descendants') {
    return 'ancestors_self_and_descendants';
  }
  return 'self_and_descendants';
}

function flattenV3ConditionsToLegacy(
  group: DataSourceConditionGroupV3,
): DataSourceExpressionCondition[] {
  const out: DataSourceExpressionCondition[] = [];
  for (const cond of group.conditions ?? []) {
    if (cond.operator === 'is_current_user' || cond.valueSource?.kind === 'current_user') {
      out.push({
        field: cond.field,
        operator: 'eq',
        valueSource: { kind: 'user_attribute', attribute: 'user.userId' },
      });
    } else if (
      cond.operator === 'org_matches_user' ||
      cond.valueSource?.kind === 'current_user_org'
    ) {
      out.push({
        field: cond.field,
        operator: 'org_subtree_of',
        valueSource: { kind: 'user_attribute', attribute: 'user.orgSubtree' },
      });
    } else if (
      cond.operator === 'org_exact' ||
      cond.operator === 'org_self_and_descendants' ||
      cond.operator === 'org_self_and_ancestors' ||
      cond.operator === 'org_ancestors_self_and_descendants'
    ) {
      const literalValues =
        cond.valueSource?.kind === 'literal' ? [...cond.valueSource.values] : [];
      out.push({
        field: cond.field,
        operator: cond.operator === 'org_exact' ? 'in' : 'org_subtree_of',
        valueSource: { kind: 'literal', values: literalValues },
      });
    } else {
      const legacyOp = cond.operator as DataSourceExpressionOperator;
      out.push({
        field: cond.field,
        operator: legacyOp,
        ...(cond.valueSource?.kind === 'literal'
          ? { valueSource: { kind: 'literal', values: [...cond.valueSource.values] } }
          : cond.valueSource?.kind === 'user_attribute'
            ? {
                valueSource: {
                  kind: 'user_attribute',
                  attribute: cond.valueSource.attribute,
                },
              }
            : {}),
      });
    }
  }
  for (const sub of group.groups ?? []) {
    out.push(...flattenV3ConditionsToLegacy(sub));
  }
  return out;
}

export function convertDataSourceRuleToLegacyDraft(
  rule: DataSourceRule | null | undefined,
): DataSourceLegacyRule {
  if (!rule) {
    return { mode: 'denied' };
  }
  if (!isDataSourcePolicyV3(rule)) {
    return {
      mode: rule.mode,
      ...(rule.manualValues ? { manualValues: [...rule.manualValues] } : {}),
      ...(rule.orgBindingMode ? { orgBindingMode: rule.orgBindingMode } : {}),
      ...(rule.expression
        ? {
            expression: {
              combinator: rule.expression.combinator === 'any' ? 'any' : 'all',
              conditions: rule.expression.conditions.map((c) => ({
                field: c.field,
                operator: c.operator,
                ...(c.valueSource
                  ? {
                      valueSource:
                        c.valueSource.kind === 'literal'
                          ? { kind: 'literal' as const, values: [...c.valueSource.values] }
                          : { kind: 'user_attribute' as const, attribute: c.valueSource.attribute },
                    }
                  : {}),
              })),
            },
          }
        : {}),
    };
  }

  if (!rule.enabled) {
    return { mode: 'denied' };
  }
  const scope = rule.recordScope;
  if (scope.kind === 'all') {
    return { mode: 'all' };
  }
  if (scope.kind === 'related_to_me') {
    if (
      scope.targets.length === 1 &&
      scope.targets[0]!.kind === 'org_field' &&
      (scope.targets[0]!.orgTreeMode === 'self_and_descendants' ||
        scope.targets[0]!.orgTreeMode === 'ancestors_self_and_descendants')
    ) {
      return {
        mode: 'org_bound',
        orgBindingMode: scope.targets[0]!.orgTreeMode,
      };
    }
    const conditions: DataSourceExpressionCondition[] = scope.targets.map((target) =>
      target.kind === 'user_field'
        ? {
            field: target.field,
            operator: 'eq',
            valueSource: { kind: 'user_attribute', attribute: 'user.userId' },
          }
        : {
            field: target.field,
            operator: 'org_subtree_of',
            valueSource: { kind: 'user_attribute', attribute: 'user.orgSubtree' },
          },
    );
    return {
      mode: 'expression',
      expression: { combinator: scope.combinator === 'and' ? 'all' : 'any', conditions },
    };
  }
  const group = scope.conditionGroup;
  if (
    group.combinator === 'and' &&
    (!group.groups || group.groups.length === 0) &&
    group.conditions.length === 1
  ) {
    const only = group.conditions[0]!;
    if (
      only.operator === 'org_self_and_descendants' &&
      only.valueSource?.kind === 'literal' &&
      only.valueSource.values.length > 0
    ) {
      return {
        mode: 'manual',
        manualValues: [...only.valueSource.values],
      };
    }
  }
  return {
    mode: 'expression',
    expression: {
      combinator: group.combinator === 'or' ? 'any' : 'all',
      conditions: flattenV3ConditionsToLegacy(group),
    },
  };
}

function pickSupportedOrgTreeMode(
  fieldMeta: DomainPermissionDataSourceFieldMeta | undefined,
  preferred: OrgTreeMatchMode,
): OrgTreeMatchMode {
  const supported = fieldMeta?.supportedOrgTreeModes;
  if (supported && supported.length > 0 && !supported.includes(preferred)) {
    return supported[0]!;
  }
  return preferred;
}

function findDataSourceFieldMeta(
  fieldKey: string,
  dsMeta?: DomainPermissionDataSourceMeta,
): DomainPermissionDataSourceFieldMeta | undefined {
  return dsMeta?.fields?.find(
    (f) => f.key === fieldKey || Boolean(f.legacyKeys?.includes(fieldKey)),
  );
}

function canonicalizeConditionFieldKey(
  fieldKey: string,
  dsMeta?: DomainPermissionDataSourceMeta,
): string {
  const matched = findDataSourceFieldMeta(fieldKey, dsMeta);
  return matched ? matched.key : fieldKey;
}

function mapOrgModeToExplicitV3Operator(mode: OrgTreeMatchMode): DataSourceConditionOperatorV3 {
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

function canonicalizeV3Condition(
  cond: DataSourceConditionV3,
  dsMeta?: DomainPermissionDataSourceMeta,
): DataSourceConditionV3 {
  const fieldMeta = findDataSourceFieldMeta(cond.field, dsMeta);
  const canonicalField = fieldMeta ? fieldMeta.key : cond.field;

  if (fieldMeta?.type === 'org_hierarchy' && (cond.operator === 'in' || cond.operator === 'eq')) {
    if (cond.valueSource?.kind === 'current_user_org') {
      const mode: OrgTreeMatchMode =
        cond.valueSource.orgTreeMode ?? cond.orgTreeMode ?? 'self_and_descendants';
      return {
        field: canonicalField,
        operator: 'org_matches_user',
        orgTreeMode: mode,
        valueSource: { kind: 'current_user_org', orgTreeMode: mode },
      };
    }
    if (
      cond.valueSource?.kind === 'user_attribute' &&
      (cond.valueSource.attribute === 'user.l1Dept' ||
        cond.valueSource.attribute === 'user.l2Dept' ||
        cond.valueSource.attribute === 'user.orgSubtree')
    ) {
      const mode: OrgTreeMatchMode =
        cond.valueSource.attribute === 'user.l1Dept'
          ? 'ancestors_self_and_descendants'
          : 'self_and_descendants';
      return {
        field: canonicalField,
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
      const cleanedValues = Array.from(
        new Set(cond.valueSource.values.map((v) => v.trim()).filter((v) => v.length > 0)),
      );
      return {
        field: canonicalField,
        operator: mapOrgModeToExplicitV3Operator(effectiveMode),
        orgTreeMode: effectiveMode,
        valueSource: {
          kind: 'literal',
          values: cleanedValues,
          orgTreeMode: effectiveMode,
        },
      };
    }
  }

  if (fieldMeta?.type === 'user_id') {
    if (
      cond.valueSource?.kind === 'current_user' &&
      (cond.operator === 'eq' || cond.operator === 'in')
    ) {
      return {
        field: canonicalField,
        operator: 'is_current_user',
        valueSource: { kind: 'current_user' },
      };
    }
    if (
      (cond.operator === 'eq' || cond.operator === 'neq') &&
      cond.valueSource?.kind === 'literal'
    ) {
      const cleanedValues = Array.from(
        new Set(cond.valueSource.values.map((v) => v.trim()).filter((v) => v.length > 0)),
      );
      if (cleanedValues.length > 1) {
        return {
          ...cond,
          field: canonicalField,
          operator: cond.operator === 'eq' ? 'in' : 'not_in',
          valueSource: {
            kind: 'literal',
            values: cleanedValues,
          },
        };
      }
    }
  }

  return {
    ...cond,
    field: canonicalField,
  };
}

function canonicalizeV3ConditionGroupFields(
  group: DataSourceConditionGroupV3,
  dsMeta?: DomainPermissionDataSourceMeta,
): DataSourceConditionGroupV3 {
  return {
    ...group,
    conditions: (group.conditions ?? []).map((cond) => canonicalizeV3Condition(cond, dsMeta)),
    ...(group.groups && group.groups.length > 0
      ? { groups: group.groups.map((sub) => canonicalizeV3ConditionGroupFields(sub, dsMeta)) }
      : {}),
  };
}

export function convertDataSourceRuleToPolicyV3(
  rule: DataSourceRule | null | undefined,
  dsMeta?: DomainPermissionDataSourceMeta,
  catalog?: DomainPermissionsCatalog,
): DataSourcePolicyV3 {
  const defaultActions =
    dsMeta?.supportedActions && dsMeta.supportedActions.length > 0
      ? dsMeta.supportedActions.includes('read')
        ? ['read']
        : [dsMeta.supportedActions[0]!]
      : catalog?.defaultDataSourceActions && catalog.defaultDataSourceActions.length > 0
        ? [...catalog.defaultDataSourceActions]
        : [...DEFAULT_DATA_SOURCE_ACTIONS];

  if (!rule) {
    return { enabled: false, actions: [], recordScope: { kind: 'all' } };
  }
  if (isDataSourcePolicyV3(rule)) {
    const cloned = structuredClone(rule);
    let recordScope = cloned.recordScope;
    if (recordScope.kind === 'related_to_me') {
      const preservedCombinator =
        recordScope.combinator === 'and' || recordScope.combinator === 'or'
          ? recordScope.combinator
          : undefined;
      if (recordScope.targets.length === 0) {
        const dsFields = dsMeta?.fields ?? [];
        const orgField = dsFields.find((f) => f.type === 'org_hierarchy');
        const userField = dsFields.find((f) => f.type === 'user_id');
        if (orgField) {
          recordScope = {
            kind: 'related_to_me',
            ...(preservedCombinator !== undefined ? { combinator: preservedCombinator } : {}),
            targets: [
              {
                kind: 'org_field',
                field: orgField.key,
                orgTreeMode: pickSupportedOrgTreeMode(orgField, 'self_and_descendants'),
              },
            ],
          };
        } else if (userField) {
          recordScope = {
            kind: 'related_to_me',
            ...(preservedCombinator !== undefined ? { combinator: preservedCombinator } : {}),
            targets: [{ kind: 'user_field', field: userField.key }],
          };
        } else if (!cloned.enabled) {
          recordScope = { kind: 'all' };
        }
      } else {
        const seenTargets = new Set<string>();
        const dedupedTargets = [];
        for (const target of recordScope.targets) {
          const canonicalField = canonicalizeConditionFieldKey(target.field, dsMeta);
          const key = `${target.kind}:${canonicalField}`;
          if (seenTargets.has(key)) continue;
          seenTargets.add(key);
          dedupedTargets.push({
            ...target,
            field: canonicalField,
          });
        }
        recordScope = {
          kind: 'related_to_me',
          ...(preservedCombinator !== undefined ? { combinator: preservedCombinator } : {}),
          targets: dedupedTargets,
        };
      }
    } else if (recordScope.kind === 'conditions') {
      recordScope = {
        kind: 'conditions',
        conditionGroup: canonicalizeV3ConditionGroupFields(recordScope.conditionGroup, dsMeta),
      };
    }
    return {
      ...cloned,
      recordScope,
      actions: cloned.enabled
        ? cloned.actions.length > 0
          ? [...cloned.actions]
          : defaultActions
        : [],
    };
  }

  const defaultOrgFieldMeta = dsMeta?.fields?.find((f) => f.type === 'org_hierarchy');
  const defaultOrgField = defaultOrgFieldMeta?.key ?? 'dept';

  if (rule.mode === 'denied') {
    return { enabled: false, actions: [], recordScope: { kind: 'all' } };
  }
  if (rule.mode === 'all') {
    return { enabled: true, actions: defaultActions, recordScope: { kind: 'all' } };
  }
  if (rule.mode === 'org_bound') {
    const orgTreeMode = pickSupportedOrgTreeMode(
      defaultOrgFieldMeta,
      mapLegacyOrgModeToTreeMode(rule.orgBindingMode),
    );
    return {
      enabled: true,
      actions: defaultActions,
      recordScope: {
        kind: 'related_to_me',
        targets: [{ kind: 'org_field', field: defaultOrgField, orgTreeMode }],
      },
    };
  }
  if (rule.mode === 'manual') {
    const cleaned = Array.from(
      new Set((rule.manualValues ?? []).map((v) => v.trim()).filter((v) => v.length > 0)),
    );
    if (cleaned.length === 0) {
      return { enabled: false, actions: [], recordScope: { kind: 'all' } };
    }
    if (cleaned.includes('*')) {
      return { enabled: true, actions: defaultActions, recordScope: { kind: 'all' } };
    }
    return {
      enabled: true,
      actions: defaultActions,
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
                values: cleaned,
                orgTreeMode: 'self_and_descendants',
              },
            },
          ],
        },
      },
    };
  }

  const expr = rule.expression;
  const v3Conditions: DataSourceConditionV3[] = (expr?.conditions ?? []).map((cond) => {
    const fieldMeta = findDataSourceFieldMeta(cond.field, dsMeta);
    const canonicalField = fieldMeta ? fieldMeta.key : cond.field;
    const isOrgField = fieldMeta?.type === 'org_hierarchy';

    if (cond.operator === 'equals_user_l1') {
      return {
        field: canonicalField,
        operator: 'org_matches_user',
        orgTreeMode: 'ancestors_self_and_descendants',
        valueSource: {
          kind: 'current_user_org',
          orgTreeMode: 'ancestors_self_and_descendants',
        },
      };
    }
    if (cond.operator === 'equals_user_l2') {
      return {
        field: canonicalField,
        operator: 'org_matches_user',
        orgTreeMode: 'self_and_descendants',
        valueSource: {
          kind: 'current_user_org',
          orgTreeMode: 'self_and_descendants',
        },
      };
    }
    if (cond.operator === 'org_subtree_of') {
      if (cond.valueSource?.kind === 'user_attribute') {
        const treeMode: OrgTreeMatchMode =
          cond.valueSource.attribute === 'user.l1Dept'
            ? 'ancestors_self_and_descendants'
            : 'self_and_descendants';
        return {
          field: canonicalField,
          operator: 'org_matches_user',
          orgTreeMode: treeMode,
          valueSource: { kind: 'current_user_org', orgTreeMode: treeMode },
        };
      }
      const literalValues =
        cond.valueSource?.kind === 'literal'
          ? cond.valueSource.values.map((v) => v.trim()).filter((v) => v.length > 0)
          : [];
      return {
        field: canonicalField,
        operator: 'org_self_and_descendants',
        orgTreeMode: 'self_and_descendants',
        valueSource: {
          kind: 'literal',
          values: literalValues,
          orgTreeMode: 'self_and_descendants',
        },
      };
    }
    if (isOrgField && (cond.operator === 'in' || cond.operator === 'eq')) {
      if (cond.valueSource?.kind === 'user_attribute') {
        const treeMode: OrgTreeMatchMode =
          cond.valueSource.attribute === 'user.l1Dept'
            ? 'ancestors_self_and_descendants'
            : 'self_and_descendants';
        return {
          field: canonicalField,
          operator: 'org_matches_user',
          orgTreeMode: treeMode,
          valueSource: { kind: 'current_user_org', orgTreeMode: treeMode },
        };
      }
      if (cond.valueSource?.kind === 'literal') {
        const literalValues = Array.from(
          new Set(cond.valueSource.values.map((v) => v.trim()).filter((v) => v.length > 0)),
        );
        // Match backend migrateLegacyExpressionConditionToV3: legacy V2 org `eq`/`in` literals
        // carry subtree (`self_and_descendants`) semantics.
        return {
          field: canonicalField,
          operator: 'org_self_and_descendants',
          orgTreeMode: 'self_and_descendants',
          valueSource: {
            kind: 'literal',
            values: literalValues,
            orgTreeMode: 'self_and_descendants',
          },
        };
      }
    }
    const baseCondition: DataSourceConditionV3 = {
      field: canonicalField,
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
    };
    return canonicalizeV3Condition(baseCondition, dsMeta);
  });

  return {
    enabled: true,
    actions: defaultActions,
    recordScope: {
      kind: 'conditions',
      conditionGroup: {
        combinator: expr?.combinator === 'any' ? 'or' : 'and',
        conditions: v3Conditions,
      },
    },
  };
}

function formatFieldLabel(
  fieldKey: string,
  dsMeta: DomainPermissionDataSourceMeta | undefined,
): string | undefined {
  return dsMeta?.fields?.find((f) => f.key === fieldKey)?.key ? fieldKey : undefined;
}

export function formatResolvedConditionText(
  cond: ResolvedDataSourceCondition,
  dsMeta: DomainPermissionDataSourceMeta | undefined,
  catalog: DomainPermissionsCatalog,
  orgSnapshot: OrgDirectorySnapshot | null,
  isZh: boolean,
  maskValue?: (fieldType: ResolvedDataSourceCondition['fieldType'], val: string) => string,
): string {
  const fieldMeta = findDataSourceFieldMeta(cond.field, dsMeta);
  const fieldLabel = fieldMeta ? (isZh ? fieldMeta.label.zh : fieldMeta.label.en) : cond.field;
  const op = cond.operator as DataSourceExpressionOperator | DataSourceConditionOperatorV3;
  const opLabel = formatOperatorSymbol(op, isZh);

  if (cond.emptyUserAttribute) {
    return `${fieldLabel} ${opLabel} (${isZh ? '用户属性为空' : 'empty user attr'})`;
  }

  if (op === 'is_empty' || op === 'is_not_empty') {
    return `${fieldLabel} ${opLabel}`;
  }

  const isExplicitOrgOp =
    op === 'org_exact' ||
    op === 'org_self_and_descendants' ||
    op === 'org_self_and_ancestors' ||
    op === 'org_ancestors_self_and_descendants';
  const isOrgCondition =
    cond.fieldType === 'org_hierarchy' ||
    fieldMeta?.type === 'org_hierarchy' ||
    op === 'org_subtree_of' ||
    op === 'equals_user_l1' ||
    op === 'equals_user_l2' ||
    op === 'org_matches_user' ||
    isExplicitOrgOp;
  const isBooleanCondition =
    cond.fieldType === 'boolean' || fieldMeta?.type === 'boolean';

  const formattedValues = cond.values.map((v) => {
    if (isOrgCondition) {
      return resolveOrgNodeDisplayLabel(v, catalog, orgSnapshot, isZh, true);
    }
    if (isBooleanCondition) {
      const lower = v.trim().toLowerCase();
      if (lower === 'true' || lower === '1') {
        return isZh ? '是' : 'True';
      }
      if (lower === 'false' || lower === '0') {
        return isZh ? '否' : 'False';
      }
    }
    if (fieldMeta?.enumOptions) {
      const lower = v.trim().toLowerCase();
      const enumOpt = fieldMeta.enumOptions.find(
        (o) => o.value === v || o.value.toLowerCase() === lower,
      );
      if (enumOpt) {
        return isZh ? enumOpt.label.zh : enumOpt.label.en;
      }
    }
    return maskValue ? maskValue(cond.fieldType ?? fieldMeta?.type, v) : v;
  });

  if (op === 'is_current_user') {
    const valStr = formattedValues.length > 0 ? ` (${formattedValues.join(', ')})` : '';
    return `${fieldLabel} = ${opLabel}${valStr}`;
  }

  if (op === 'org_matches_user') {
    const modeTag = cond.orgTreeMode
      ? ` [${formatOrgTreeMatchModeLabel(cond.orgTreeMode, isZh)}]`
      : '';
    const valStr = formattedValues.length > 0 ? ` (${formattedValues.join(', ')})` : '';
    return `${fieldLabel} ${opLabel}${modeTag}${valStr}`;
  }

  if (op === 'equals_user_l1' || op === 'equals_user_l2') {
    const valStr = formattedValues.length > 0 ? ` (${formattedValues.join(', ')})` : '';
    return `${fieldLabel} ${opLabel}${valStr}`;
  }

  if (op === 'org_subtree_of' && cond.orgTreeMode) {
    const modeLabel = formatOrgTreeMatchModeLabel(cond.orgTreeMode, isZh);
    return formattedValues.length > 0
      ? `${fieldLabel} [${modeLabel}] ${formattedValues.join(', ')}`
      : `${fieldLabel} [${modeLabel}]`;
  }

  const modeTag =
    cond.orgTreeMode && isOrgCondition && !isExplicitOrgOp
      ? ` [${formatOrgTreeMatchModeLabel(cond.orgTreeMode, isZh)}]`
      : '';

  return formattedValues.length > 0
    ? `${fieldLabel} ${opLabel}${modeTag} ${formattedValues.join(', ')}`
    : `${fieldLabel} ${opLabel}${modeTag}`;
}

function formatResolvedClauseBody(
  clause: ResolvedDataSourceExpressionClause,
  dsMeta: DomainPermissionDataSourceMeta | undefined,
  catalog: DomainPermissionsCatalog,
  orgSnapshot: OrgDirectorySnapshot | null,
  isZh: boolean,
  maskValue?: (fieldType: ResolvedDataSourceCondition['fieldType'], val: string) => string,
): string {
  const joiner = clause.combinator === 'all' ? ' AND ' : ' OR ';
  const parts: string[] = [
    ...(clause.conditions ?? []).map((cond) =>
      formatResolvedConditionText(cond, dsMeta, catalog, orgSnapshot, isZh, maskValue),
    ),
    ...(clause.groups ?? [])
      .map((sub) => formatResolvedClauseBody(sub, dsMeta, catalog, orgSnapshot, isZh, maskValue))
      .filter((text) => text.length > 0)
      .map((text) => `(${text})`),
  ];
  return parts.join(joiner);
}

export function formatResolvedExpressionSummary(
  clauses: readonly ResolvedDataSourceExpressionClause[] | undefined,
  dsMeta: DomainPermissionDataSourceMeta | undefined,
  catalog: DomainPermissionsCatalog,
  orgSnapshot: OrgDirectorySnapshot | null,
  isZh: boolean,
  maskValue?: (fieldType: ResolvedDataSourceCondition['fieldType'], val: string) => string,
): string[] {
  if (!clauses || clauses.length === 0) return [];
  return clauses.map((clause) => {
    const body = formatResolvedClauseBody(clause, dsMeta, catalog, orgSnapshot, isZh, maskValue);
    const rolesPrefix =
      clause.sourceRoleNames && clause.sourceRoleNames.length > 0
        ? `[${clause.sourceRoleNames.join(' + ')}] `
        : '';
    return `${rolesPrefix}${body}`;
  });
}

export function formatAttributionLabel(
  attribution: PermissionRuleAttribution,
  allDepts: readonly DomainPermissionDeptMeta[],
  orgSnapshot: OrgDirectorySnapshot | null,
  isZh: boolean,
  simCopy: AttributionLabelCopy,
): string {
  switch (attribution.kind) {
    case 'admin_bypass':
      return simCopy.attributionAdminBypass;
    case 'guest_bypass':
      return simCopy.attributionGuestBypass;
    case 'role_rule': {
      const roleName =
        attribution.roles?.[0]?.roleName?.trim() ||
        attribution.matchedLabel?.trim() ||
        attribution.matchedKey?.trim() ||
        '';
      return `${simCopy.attributionRolePrefix}${roleName}${simCopy.attributionRoleSuffix}`;
    }
    case 'role_union': {
      const roleNames = (attribution.roles ?? [])
        .map((r) => r.roleName.trim())
        .filter(Boolean);
      const joined = roleNames.length > 0 ? roleNames.join(' + ') : attribution.matchedLabel ?? '';
      return `${simCopy.attributionRoleUnionPrefix}${joined}`;
    }
    case 'policy_rule': {
      const ruleName =
        attribution.rules?.[0]?.ruleName?.trim() ||
        attribution.matchedLabel?.trim() ||
        attribution.matchedKey?.trim() ||
        '';
      const prefix = simCopy.attributionPolicyRulePrefix ?? (isZh ? '命中规则：' : 'Rule: ');
      return `${prefix}${ruleName}`;
    }
    case 'policy_rule_union': {
      const ruleNames = (attribution.rules ?? [])
        .map((r) => r.ruleName.trim())
        .filter(Boolean);
      const joined = ruleNames.length > 0 ? ruleNames.join(' + ') : attribution.matchedLabel ?? '';
      const prefix =
        simCopy.attributionPolicyRuleUnionPrefix ?? (isZh ? '多规则并集：' : 'Rule Union: ');
      return `${prefix}${joined}`;
    }
    case 'user_override':
      return simCopy.attributionUserOverride;
    case 'dept_rule': {
      const matchedKey = attribution.matchedKey?.trim() ?? '';
      const resolvedLabel =
        (matchedKey
          ? resolveDeptDisplayLabel(matchedKey, allDepts, orgSnapshot, isZh)
          : null) ??
        (attribution.matchedLabel?.trim() || matchedKey);
      return `${simCopy.attributionDeptRulePrefix}${resolvedLabel}${simCopy.attributionDeptRuleSuffix}`;
    }
    case 'default_policy':
      return simCopy.attributionDefaultPolicy;
    case 'implicit_default':
    default:
      return simCopy.attributionImplicitDefault;
  }
}

const RESERVED_SUPER_ADMIN_ROLE_IDS = new Set([
  'platform_admin',
  'super_admin',
  'superadmin',
  '__super_admin__',
  '__admin__',
  'env_super_admin',
  'role_super_admin',
  'role_superadmin',
]);

const RESERVED_SUPER_ADMIN_ROLE_NAMES = new Set([
  '超级管理员',
  '系统超级管理员',
  'super admin',
  'superadmin',
  'super_admin',
  'platform admin',
  'platform_admin',
]);

export function isSuperAdminRoleDefinition(
  role: Pick<PermissionRoleDefinition, 'id'> & { readonly name?: string },
): boolean {
  const idLower = role.id.trim().toLowerCase();
  if (idLower && RESERVED_SUPER_ADMIN_ROLE_IDS.has(idLower)) {
    return true;
  }
  const nameLower =
    typeof role.name === 'string' ? role.name.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  return nameLower.length > 0 && RESERVED_SUPER_ADMIN_ROLE_NAMES.has(nameLower);
}

export function isCustomAssignableRole(
  role: Pick<PermissionRoleDefinition, 'id' | 'isBuiltin'> & { readonly name?: string },
): boolean {
  return (
    !role.isBuiltin &&
    role.id !== DEFAULT_FALLBACK_ROLE_ID &&
    !isSuperAdminRoleDefinition(role)
  );
}

export const FALLBACK_DS_EXPRESSION_FIELDS: readonly DomainPermissionDataSourceFieldMeta[] = [
  {
    key: 'dept',
    legacyKeys: ['l2_dept'],
    label: { zh: '组织', en: 'Organization' },
    type: 'org_hierarchy',
    operators: ['org_matches_user', 'org_exact', 'org_self_and_descendants'],
    supportedOrgTreeModes: [
      'exact',
      'self_and_descendants',
      'self_and_ancestors',
      'ancestors_self_and_descendants',
    ],
  },
  {
    key: 'owner',
    label: { zh: '负责人', en: 'Owner' },
    type: 'user_id',
    operators: ['is_current_user', 'eq', 'neq', 'in', 'not_in'],
  },
];

export const FALLBACK_DS_USER_ATTRIBUTES: readonly DomainPermissionUserAttributeMeta[] = [
  { key: 'user.userId', label: { zh: '用户 ID', en: 'User ID' }, valueType: 'scalar' },
  { key: 'user.openId', label: { zh: '飞书 Open ID', en: 'Feishu Open ID' }, valueType: 'scalar' },
  { key: 'user.email', label: { zh: '用户邮箱', en: 'User Email' }, valueType: 'scalar' },
  { key: 'user.name', label: { zh: '用户姓名', en: 'User Name' }, valueType: 'scalar' },
  { key: 'user.orgSubtree', label: { zh: '所属组织及下级', en: 'User Org & Subtree' }, valueType: 'org_hierarchy' },
];

const LEGACY_EXPRESSION_OPERATOR_SET = new Set<string>([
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

export function getDefaultOperatorsForFieldType(
  type: DataSourceFieldType,
): readonly DataSourceExpressionOperator[] {
  switch (type) {
    case 'org_hierarchy':
      return ['org_subtree_of', 'eq', 'in', 'neq', 'not_in'];
    case 'user_id':
      return ['eq', 'neq', 'in', 'not_in'];
    case 'enum':
      return ['eq', 'in', 'neq', 'not_in', 'contains', 'not_contains', 'is_empty', 'is_not_empty'];
    case 'number':
    case 'date':
      return ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'];
    case 'boolean':
      return ['eq', 'neq', 'is_empty', 'is_not_empty'];
    case 'string':
    default:
      return ['eq', 'neq', 'in', 'not_in', 'contains', 'not_contains', 'is_empty', 'is_not_empty'];
  }
}

export function resolveEditableExpressionOperators(
  fieldMeta: DomainPermissionDataSourceFieldMeta,
): readonly DataSourceExpressionOperator[] {
  const filtered = (fieldMeta.operators ?? []).filter((op): op is DataSourceExpressionOperator =>
    LEGACY_EXPRESSION_OPERATOR_SET.has(op),
  );
  return filtered.length > 0 ? filtered : getDefaultOperatorsForFieldType(fieldMeta.type);
}

export function isUnaryOrgOperator(
  operator: DataSourceExpressionOperator | DataSourceConditionOperatorV3,
): boolean {
  return (
    operator === 'equals_user_l1' ||
    operator === 'equals_user_l2' ||
    operator === 'is_current_user' ||
    operator === 'org_matches_user' ||
    operator === 'is_empty' ||
    operator === 'is_not_empty'
  );
}

function buildDefaultExpressionValueSource(
  fieldMeta: DomainPermissionDataSourceFieldMeta,
  userAttrs: readonly DomainPermissionUserAttributeMeta[],
): DataSourceExpressionValueSource {
  if (fieldMeta.type === 'user_id') {
    const preferred =
      userAttrs.find((a) => a.key === 'user.openId')?.key ??
      userAttrs[0]?.key ??
      'user.openId';
    return { kind: 'user_attribute', attribute: preferred };
  }
  if (fieldMeta.type === 'org_hierarchy') {
    const preferred =
      userAttrs.find((a) => a.key === 'user.orgSubtree')?.key ??
      userAttrs.find((a) => a.valueType === 'org_hierarchy')?.key ??
      'user.orgSubtree';
    return { kind: 'user_attribute', attribute: preferred };
  }
  if (fieldMeta.enumOptions && fieldMeta.enumOptions.length > 0) {
    return { kind: 'literal', values: [fieldMeta.enumOptions[0]!.value] };
  }
  return { kind: 'literal', values: [] };
}

export function createDefaultExpressionGroup(
  dsMeta: DomainPermissionDataSourceMeta,
  catalog: DomainPermissionsCatalog,
): DataSourceExpressionGroup {
  const fields =
    dsMeta.fields && dsMeta.fields.length > 0 ? dsMeta.fields : FALLBACK_DS_EXPRESSION_FIELDS;
  const firstField = fields[0]!;
  const ops = resolveEditableExpressionOperators(firstField);
  const firstOp = ops[0] ?? 'eq';
  const userAttrs =
    catalog.dataSourceUserAttributes && catalog.dataSourceUserAttributes.length > 0
      ? catalog.dataSourceUserAttributes
      : FALLBACK_DS_USER_ATTRIBUTES;

  const firstCondition: DataSourceExpressionCondition = isUnaryOrgOperator(firstOp)
    ? { field: firstField.key, operator: firstOp }
    : {
        field: firstField.key,
        operator: firstOp,
        valueSource: buildDefaultExpressionValueSource(firstField, userAttrs),
      };

  return {
    combinator: 'all',
    conditions: [firstCondition],
  };
}

export { formatFieldLabel };
