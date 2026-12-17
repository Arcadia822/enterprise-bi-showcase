import { sha256Hex } from './browser-hash.ts';
import {
  createCatalogOrgHierarchyMatcher,
  extractExternalIdentities,
  MAX_DATA_SOURCE_CONDITION_DEPTH,
  normalizeAuthProviderId,
  type AuthUserIdentity,
  type CerbosPrincipal,
  type DataSourceConditionGroupV3,
  type DataSourceConditionOperatorV3,
  type DataSourceConditionV3,
  type DataSourceExpressionGroup,
  type DataSourceExpressionOperator,
  type DataSourceFieldType,
  type DataSourcePolicyV3,
  type DataSourceRecordScopeV3,
  type DataSourceRelatedToMeCombinatorV3,
  type DataSourceRelatedToMeTargetV3,
  type DataSourceUserAttributeKey,
  type DomainPermissionDataSourceMeta,
  type DomainPermissionsCatalog,
  type EffectiveDataSourcePermission,
  type EffectivePermissionsResponse,
  type McpStarterDataSourceDescriptor,
  type OrgHierarchyBindingMode,
  type OrgTreeMatchMode,
  type PermissionRuleAttribution,
  type ResolvedDataSourceCondition,
  type ResolvedDataSourceExpressionClause,
} from '@local-bi/contracts';
import {
  buildArbitraryOrgTree,
  buildUserOrgGraph,
  createRuntimeOrgTreeMatcher,
  dedupNonEmptyStrings,
  isDemoRootDeptId,
  resolveArbitraryDepthOrgNodes,
  resolveLiteralOrgTokensInTree,
  resolveNodeKeysByOrgTreeMode,
  type ArbitraryOrgTree,
  type OrgDeptGraph,
  type PermissionsOrgLookup,
} from './org-tree-engine.ts';

export {
  buildArbitraryOrgTree,
  buildUserOrgGraph,
  createRuntimeOrgTreeMatcher,
  dedupNonEmptyStrings,
  isDemoRootDeptId,
  resolveArbitraryDepthOrgNodes,
  resolveLiteralOrgTokensInTree,
  resolveNodeKeysByOrgTreeMode,
  type ArbitraryOrgTree,
  type ArbitraryOrgTreeNode,
  type OrgDeptGraph,
  type PermissionsOrgDepartmentRecord,
  type PermissionsOrgLookup,
  type PermissionsOrgUserRecord,
  type ResolvedArbitraryDepthOrgNodes,
} from './org-tree-engine.ts';

export interface UnifiedOrgNode {
  readonly key: string;
  readonly canonicalId: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly fullLabel?: { readonly zh: string; readonly en: string };
  readonly level: number;
  readonly parentKey?: string;
  readonly aliases: readonly string[];
}

export interface UnifiedOrgNodeIndex {
  readonly byKey: ReadonlyMap<string, UnifiedOrgNode>;
  readonly byToken: ReadonlyMap<string, readonly UnifiedOrgNode[]>;
  readonly childrenByParentKey: ReadonlyMap<string, readonly UnifiedOrgNode[]>;
}

export const MAX_DATA_SOURCE_DNF_CLAUSES = 256;
const MAX_DNF_CLAUSES = MAX_DATA_SOURCE_DNF_CLAUSES;

export function getLeafToRootAncestry(
  deptId: string,
  graph: OrgDeptGraph,
  fallbackAncestors: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (id: string | undefined) => {
    const trimmed = id?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  };

  let curr: string | undefined = deptId;
  while (curr && !seen.has(curr)) {
    push(curr);
    const node = graph.deptMap.get(curr);
    if (!node || node.parentDeptId === null) {
      break;
    }
    curr = node.parentDeptId;
  }

  const nodeAncestors = graph.deptMap.get(deptId)?.ancestorDeptIds ?? [];
  for (let i = nodeAncestors.length - 1; i >= 0; i -= 1) {
    push(nodeAncestors[i]);
  }
  if (deptId === graph.primaryDeptId) {
    for (let i = fallbackAncestors.length - 1; i >= 0; i -= 1) {
      push(fallbackAncestors[i]);
    }
  }

  return out;
}

export function buildUnifiedOrgNodeIndex(catalog?: DomainPermissionsCatalog): UnifiedOrgNodeIndex {
  const byKey = new Map<string, UnifiedOrgNode>();
  const upsertNode = (raw: {
    readonly key: string;
    readonly canonicalId: string;
    readonly label: { readonly zh: string; readonly en: string };
    readonly fullLabel?: { readonly zh: string; readonly en: string };
    readonly level: number;
    readonly parentKey?: string;
    readonly aliases?: readonly string[];
  }) => {
    const existing = byKey.get(raw.key);
    const mergedAliases = dedupNonEmptyStrings([
      ...(existing?.aliases ?? []),
      ...(raw.aliases ?? []),
    ]);
    byKey.set(raw.key, {
      key: raw.key,
      canonicalId: raw.canonicalId,
      label: raw.label,
      ...(raw.fullLabel
        ? { fullLabel: raw.fullLabel }
        : existing?.fullLabel
          ? { fullLabel: existing.fullLabel }
          : {}),
      level: raw.level,
      ...(raw.parentKey !== undefined
        ? { parentKey: raw.parentKey }
        : existing?.parentKey !== undefined
          ? { parentKey: existing.parentKey }
          : {}),
      aliases: mergedAliases,
    });
  };

  for (const dept of catalog?.departmentOptions ?? []) {
    upsertNode(dept);
  }
  for (const variable of catalog?.variables ?? []) {
    if (variable.kind === 'org_hierarchy') {
      for (const node of variable.nodes ?? []) {
        upsertNode(node);
      }
    }
  }

  const byToken = new Map<string, UnifiedOrgNode[]>();
  const addToken = (raw: string | undefined, node: UnifiedOrgNode) => {
    const token = raw?.trim().toLowerCase();
    if (!token) {
      return;
    }
    const list = byToken.get(token);
    if (list) {
      if (!list.includes(node)) {
        list.push(node);
      }
    } else {
      byToken.set(token, [node]);
    }
  };

  const childrenByParentKey = new Map<string, UnifiedOrgNode[]>();
  for (const node of byKey.values()) {
    addToken(node.key, node);
    addToken(node.canonicalId, node);
    addToken(node.label.zh, node);
    addToken(node.label.en, node);
    addToken(node.fullLabel?.zh, node);
    addToken(node.fullLabel?.en, node);
    for (const alias of node.aliases) {
      addToken(alias, node);
    }
    if (node.parentKey) {
      const siblings = childrenByParentKey.get(node.parentKey);
      if (siblings) {
        siblings.push(node);
      } else {
        childrenByParentKey.set(node.parentKey, [node]);
      }
    }
  }

  return { byKey, byToken, childrenByParentKey };
}

export function getDeptTokensForNode(
  deptId: string,
  graph: OrgDeptGraph,
  identityDeptName: string | undefined,
  nodeIndex: UnifiedOrgNodeIndex,
): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (t: string | undefined) => {
    const trimmed = t?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      tokens.push(trimmed);
    }
  };

  push(deptId);
  const node = graph.deptMap.get(deptId);
  if (node?.externalId) {
    push(node.externalId);
  }
  if (node?.name) {
    push(node.name);
  } else if (deptId === graph.primaryDeptId && identityDeptName) {
    const parts = identityDeptName
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      push(parts[i]);
    }
  }

  const matchedMetas: UnifiedOrgNode[] = [];
  for (const candidate of [...tokens]) {
    const found = nodeIndex.byToken.get(candidate.toLowerCase());
    if (found) {
      for (const meta of found) {
        if (!matchedMetas.includes(meta)) {
          matchedMetas.push(meta);
        }
      }
    }
  }
  for (const meta of matchedMetas) {
    push(meta.key);
    push(meta.canonicalId);
  }
  return tokens;
}

export function resolveOrgValuesByMode(
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
  catalog: DomainPermissionsCatalog | undefined,
  mode: OrgHierarchyBindingMode | OrgTreeMatchMode,
  tree?: ArbitraryOrgTree,
): string[] {
  const effectiveTree = tree ?? buildArbitraryOrgTree({ graph, catalog });
  if (
    mode === 'exact' ||
    mode === 'self_and_descendants' ||
    mode === 'self_and_ancestors' ||
    mode === 'ancestors_self_and_descendants'
  ) {
    return [
      ...resolveArbitraryDepthOrgNodes({
        identity,
        graph,
        catalog,
        tree: effectiveTree,
        mode,
      }).matchedKeys,
    ];
  }

  const resolved = resolveArbitraryDepthOrgNodes({
    identity,
    graph,
    catalog,
    tree: effectiveTree,
    mode: 'exact',
  });
  if (resolved.selfKeys.length === 0) {
    return [];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  const addKey = (key: string | undefined) => {
    if (key && !isDemoRootDeptId(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  };

  for (const selfKey of resolved.selfKeys) {
    const chainBottomUp: string[] = [];
    const visited = new Set<string>();
    let curr: string | undefined = selfKey;
    while (curr && !visited.has(curr)) {
      visited.add(curr);
      if (!isDemoRootDeptId(curr) && effectiveTree.byKey.has(curr)) {
        chainBottomUp.push(curr);
      }
      curr = effectiveTree.byKey.get(curr)?.parentKey;
    }
    const topDown = chainBottomUp.reverse();
    if (mode === 'l1') {
      addKey(topDown[0]);
    } else {
      addKey(topDown[1] ?? topDown[0]);
    }
  }
  return out;
}

export interface OrgNodeUnionEntry {
  readonly values: readonly string[];
  readonly roleId: string;
  readonly roleName: string;
  readonly attribution?: PermissionRuleAttribution;
}

export interface OrgNodeUnionResult {
  readonly values: string[];
  readonly valueAttributions: Record<string, PermissionRuleAttribution[]>;
}

export interface UnionOrgNodeValuesOptions {
  readonly collapseDescendants?: boolean;
  readonly tree?: ArbitraryOrgTree;
}

function attributionDedupKey(attr: PermissionRuleAttribution): string {
  return `${attr.kind}:${attr.matchedKey ?? ''}:${attr.matchedLabel ?? ''}`;
}

function appendOrgValueAttribution(
  target: Record<string, PermissionRuleAttribution[]>,
  valueKey: string,
  attr: PermissionRuleAttribution,
): void {
  const existingList = target[valueKey] ?? [];
  const nextKey = attributionDedupKey(attr);
  if (!existingList.some((a) => attributionDedupKey(a) === nextKey)) {
    target[valueKey] = [...existingList, attr];
  }
}

function resolveEntryAttribution(entry: OrgNodeUnionEntry): PermissionRuleAttribution {
  return (
    entry.attribution ?? {
      kind: 'role_rule',
      matchedKey: entry.roleId,
      matchedLabel: entry.roleName,
      roles: [{ roleId: entry.roleId, roleName: entry.roleName }],
    }
  );
}

export function unionOrgNodeValues(
  entries: readonly OrgNodeUnionEntry[],
  catalog?: DomainPermissionsCatalog,
  options?: UnionOrgNodeValuesOptions,
): OrgNodeUnionResult {
  const wildcardRoles = entries.filter((e) => e.values.includes('*'));
  if (wildcardRoles.length > 0) {
    const valueAttributions: Record<string, PermissionRuleAttribution[]> = {};
    for (const entry of wildcardRoles) {
      appendOrgValueAttribution(valueAttributions, '*', resolveEntryAttribution(entry));
    }
    return { values: ['*'], valueAttributions };
  }

  const orderedValues: string[] = [];
  const rawAttributions: Record<string, PermissionRuleAttribution[]> = {};

  for (const entry of entries) {
    const attr = resolveEntryAttribution(entry);
    for (const val of dedupNonEmptyStrings(entry.values)) {
      if (!Object.hasOwn(rawAttributions, val)) {
        orderedValues.push(val);
      }
      appendOrgValueAttribution(rawAttributions, val, attr);
    }
  }

  if (options?.collapseDescendants === false) {
    return { values: orderedValues, valueAttributions: rawAttributions };
  }

  const nodeIndex = buildUnifiedOrgNodeIndex(catalog);
  const tree = options?.tree;
  const presentSet = new Set(orderedValues);

  const findSubsumingAncestorKey = (val: string): string | undefined => {
    if (tree && tree.byKey.has(val)) {
      let curr = tree.byKey.get(val);
      // Never collapse dynamic non-catalog orgStore nodes into an ancestor, because
      // catalog-only downstream matchers (DuckDB SQL / client scope) rely on explicit
      // dynamic node keys to match depth-3+ orgStore subtrees.
      if (curr && !curr.isCatalogNode) {
        return undefined;
      }
      let topSubsuming: string | undefined;
      const visited = new Set<string>([val]);
      while (curr?.parentKey && !visited.has(curr.parentKey)) {
        visited.add(curr.parentKey);
        const parent = tree.byKey.get(curr.parentKey);
        if (!parent) {
          break;
        }
        if (presentSet.has(parent.key)) {
          topSubsuming = parent.key;
        }
        curr = parent;
      }
      return topSubsuming;
    }

    const node = nodeIndex.byKey.get(val);
    if (!node || node.level === 1) {
      return undefined;
    }
    let curr: UnifiedOrgNode | undefined = node;
    let topSubsuming: string | undefined;
    const visited = new Set<string>([val]);
    while (curr?.parentKey && !visited.has(curr.parentKey)) {
      visited.add(curr.parentKey);
      const parent = nodeIndex.byKey.get(curr.parentKey);
      if (!parent) {
        break;
      }
      if (presentSet.has(parent.key)) {
        topSubsuming = parent.key;
      }
      curr = parent;
    }
    return topSubsuming;
  };

  const finalValues: string[] = [];
  const valueAttributions: Record<string, PermissionRuleAttribution[]> = {};
  for (const val of orderedValues) {
    const subsuming = findSubsumingAncestorKey(val);
    const targetKey = subsuming ?? val;
    if (!subsuming) {
      finalValues.push(val);
    }
    for (const attr of rawAttributions[val] ?? []) {
      appendOrgValueAttribution(valueAttributions, targetKey, attr);
    }
  }

  return { values: finalValues, valueAttributions };
}

export function resolveCurrentUserIdentityTokens(
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
): string[] {
  const orgAttrs = (graph.orgUser?.attributes ?? {}) as Record<string, unknown>;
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
  const extValues: string[] = [];
  if (extIds) {
    for (const [k, v] of Object.entries(extIds)) {
      extValues.push(v);
      extValues.push(`${k}:${v}`);
    }
  }
  const rawIds: Array<string | undefined> = [
    identity.userId,
    graph.orgUser?.userId,
    identity.externalSubjectId,
    graph.orgUser?.externalSubjectId,
    typeof orgAttrs.open_id === 'string' ? orgAttrs.open_id : undefined,
    typeof orgAttrs.openId === 'string' ? orgAttrs.openId : undefined,
    typeof orgAttrs.union_id === 'string' ? orgAttrs.union_id : undefined,
    typeof orgAttrs.unionId === 'string' ? orgAttrs.unionId : undefined,
    ...extValues,
  ];
  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (val: string | undefined) => {
    const trimmed = val?.trim();
    if (!trimmed) {
      return;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      tokens.push(trimmed);
    }
  };

  for (const raw of rawIds) {
    const trimmed = raw?.trim();
    if (!trimmed) {
      continue;
    }
    push(trimmed);
    const colonIdx = trimmed.indexOf(':');
    if (
      colonIdx > 0 &&
      colonIdx < trimmed.length - 1 &&
      normalizeAuthProviderId(trimmed.slice(0, colonIdx))
    ) {
      push(trimmed.slice(colonIdx + 1));
    }
  }

  push(identity.email?.trim().toLowerCase());
  if (typeof orgAttrs.email === 'string') {
    push(orgAttrs.email.trim().toLowerCase());
  }
  push(identity.displayName);
  push(graph.orgUser?.displayName);
  return tokens;
}

export function resolveUserAttributeValues(
  attribute: DataSourceUserAttributeKey,
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
  catalog?: DomainPermissionsCatalog,
  tree?: ArbitraryOrgTree,
): string[] {
  const orgAttrs = (graph.orgUser?.attributes ?? {}) as Record<string, unknown>;
  switch (attribute) {
    case 'user.userId':
      return dedupNonEmptyStrings([identity.userId, graph.orgUser?.userId]);
    case 'user.openId': {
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
      const openIdAttr =
        typeof orgAttrs.open_id === 'string'
          ? orgAttrs.open_id
          : typeof orgAttrs.openId === 'string'
            ? orgAttrs.openId
            : undefined;
      const feishuSubject =
        identity.externalProvider === 'feishu' || graph.orgUser?.externalProvider === 'feishu'
          ? (identity.externalSubjectId ?? graph.orgUser?.externalSubjectId)
          : undefined;
      const prefixedId = identity.userId.startsWith('feishu:')
        ? identity.userId.slice('feishu:'.length)
        : undefined;
      return dedupNonEmptyStrings([
        openIdAttr,
        extIds?.feishu_open_id,
        extIds?.feishu,
        feishuSubject,
        prefixedId,
        identity.externalSubjectId,
        graph.orgUser?.externalSubjectId,
      ]);
    }
    case 'user.email': {
      const attrEmail = typeof orgAttrs.email === 'string' ? orgAttrs.email : undefined;
      const seen = new Set<string>();
      const out: string[] = [];
      for (const candidate of [identity.email, attrEmail]) {
        const trimmed = candidate?.trim();
        const lower = trimmed?.toLowerCase();
        if (trimmed && lower && !seen.has(lower)) {
          seen.add(lower);
          out.push(trimmed);
        }
      }
      return out;
    }
    case 'user.name':
      return dedupNonEmptyStrings([identity.displayName, graph.orgUser?.displayName]);
    case 'user.l1Dept':
      return resolveOrgValuesByMode(identity, graph, catalog, 'l1', tree);
    case 'user.l2Dept':
      return resolveOrgValuesByMode(identity, graph, catalog, 'l2', tree);
    case 'user.orgSubtree':
      return resolveOrgValuesByMode(identity, graph, catalog, 'self_and_descendants', tree);
  }
}

function buildFieldTypeByKeyMap(
  dsMeta?: DomainPermissionDataSourceMeta,
): Map<string, DataSourceFieldType> {
  const fieldTypeByKey = new Map<string, DataSourceFieldType>();
  for (const field of dsMeta?.fields ?? []) {
    fieldTypeByKey.set(field.key, field.type);
    for (const legacyKey of field.legacyKeys ?? []) {
      const trimmed = legacyKey.trim();
      if (trimmed && !fieldTypeByKey.has(trimmed)) {
        fieldTypeByKey.set(trimmed, field.type);
      }
    }
  }
  return fieldTypeByKey;
}

export function resolveDataSourceExpressionGroup(input: {
  readonly group: DataSourceExpressionGroup;
  readonly dsMeta?: DomainPermissionDataSourceMeta;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree?: ArbitraryOrgTree;
  readonly roleId: string;
  readonly roleName: string;
}): ResolvedDataSourceExpressionClause {
  const fieldTypeByKey = buildFieldTypeByKeyMap(input.dsMeta);

  const conditions: ResolvedDataSourceCondition[] = input.group.conditions.map((cond) => {
    const fieldType = fieldTypeByKey.get(cond.field);
    let values: string[];
    let isUserAttr = false;

    if (cond.operator === 'equals_user_l1' && !cond.valueSource) {
      isUserAttr = true;
      values = resolveUserAttributeValues(
        'user.l1Dept',
        input.identity,
        input.graph,
        input.catalog,
        input.tree,
      );
    } else if (cond.operator === 'equals_user_l2' && !cond.valueSource) {
      isUserAttr = true;
      values = resolveUserAttributeValues(
        'user.l2Dept',
        input.identity,
        input.graph,
        input.catalog,
        input.tree,
      );
    } else if (cond.valueSource?.kind === 'user_attribute') {
      isUserAttr = true;
      values = resolveUserAttributeValues(
        cond.valueSource.attribute,
        input.identity,
        input.graph,
        input.catalog,
        input.tree,
      );
    } else if (cond.valueSource?.kind === 'literal') {
      values = dedupNonEmptyStrings(cond.valueSource.values);
    } else {
      values = [];
    }

    const emptyUserAttribute = isUserAttr && values.length === 0;
    return {
      field: cond.field,
      operator: cond.operator,
      values,
      ...(fieldType !== undefined ? { fieldType } : {}),
      ...(emptyUserAttribute ? { emptyUserAttribute: true } : {}),
    };
  });

  return {
    combinator: input.group.combinator,
    conditions,
    sourceRoleIds: [input.roleId],
    sourceRoleNames: [input.roleName],
  };
}

function orgOperatorToMatchMode(op: DataSourceConditionOperatorV3): OrgTreeMatchMode | undefined {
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

function compilePositiveOrgBranches(input: {
  readonly field: string;
  readonly mode: OrgTreeMatchMode;
  readonly selfKeys: readonly string[];
  readonly subtreeRootKeys: readonly string[];
  readonly ancestorKeys: readonly string[];
  readonly pureAncestorKeys: readonly string[];
  readonly isUserDynamic: boolean;
}): ResolvedDataSourceCondition[][] {
  const { field, mode, selfKeys, subtreeRootKeys, ancestorKeys, pureAncestorKeys, isUserDynamic } =
    input;

  switch (mode) {
    case 'exact': {
      if (selfKeys.length === 0) {
        return [
          [
            {
              field,
              operator: 'in',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'exact',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return [
        [
          {
            field,
            operator: 'in',
            values: [...selfKeys],
            fieldType: 'org_hierarchy',
            orgTreeMode: 'exact',
          },
        ],
      ];
    }

    case 'self_and_descendants': {
      if (subtreeRootKeys.length === 0) {
        return [
          [
            {
              field,
              operator: 'org_subtree_of',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'self_and_descendants',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return [
        [
          {
            field,
            operator: 'org_subtree_of',
            values: [...subtreeRootKeys],
            fieldType: 'org_hierarchy',
            orgTreeMode: 'self_and_descendants',
          },
        ],
      ];
    }

    case 'self_and_ancestors': {
      const ancAndSelf = dedupNonEmptyStrings([...ancestorKeys, ...selfKeys]);
      if (ancAndSelf.length === 0) {
        return [
          [
            {
              field,
              operator: 'in',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'exact',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return [
        [
          {
            field,
            operator: 'in',
            values: ancAndSelf,
            fieldType: 'org_hierarchy',
            orgTreeMode: 'exact',
          },
        ],
      ];
    }

    case 'ancestors_self_and_descendants': {
      const branches: ResolvedDataSourceCondition[][] = [];
      if (pureAncestorKeys.length > 0) {
        branches.push([
          {
            field,
            operator: 'in',
            values: [...pureAncestorKeys],
            fieldType: 'org_hierarchy',
            orgTreeMode: 'exact',
          },
        ]);
      }
      if (subtreeRootKeys.length > 0) {
        branches.push([
          {
            field,
            operator: 'org_subtree_of',
            values: [...subtreeRootKeys],
            fieldType: 'org_hierarchy',
            orgTreeMode: 'self_and_descendants',
          },
        ]);
      }
      if (branches.length === 0) {
        return [
          [
            {
              field,
              operator: 'org_subtree_of',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'ancestors_self_and_descendants',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return branches;
    }
  }
}

/**
 * Compile negated org-hierarchy matching (`neq` / `not_in`) via De Morgan's Law into a single
 * conjunction branch using wire-strip-invariant standard operators:
 * - `not_in` (defaults to 'exact' when orgTreeMode is stripped by legacy V2 clients)
 * - `neq` (defaults to 'self_and_descendants' when orgTreeMode is stripped by legacy V2 clients)
 */
function compileNegatedOrgBranches(input: {
  readonly field: string;
  readonly mode: OrgTreeMatchMode;
  readonly selfKeys: readonly string[];
  readonly subtreeRootKeys: readonly string[];
  readonly ancestorKeys: readonly string[];
  readonly pureAncestorKeys: readonly string[];
  readonly isUserDynamic: boolean;
}): ResolvedDataSourceCondition[][] {
  const { field, mode, selfKeys, subtreeRootKeys, ancestorKeys, pureAncestorKeys, isUserDynamic } =
    input;

  switch (mode) {
    case 'exact': {
      if (selfKeys.length === 0) {
        return [
          [
            {
              field,
              operator: 'not_in',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'exact',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return [
        [
          {
            field,
            operator: 'not_in',
            values: [...selfKeys],
            fieldType: 'org_hierarchy',
            orgTreeMode: 'exact',
          },
        ],
      ];
    }

    case 'self_and_descendants': {
      if (subtreeRootKeys.length === 0) {
        return [
          [
            {
              field,
              operator: 'neq',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'self_and_descendants',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return [
        [
          {
            field,
            operator: 'neq',
            values: [...subtreeRootKeys],
            fieldType: 'org_hierarchy',
            orgTreeMode: 'self_and_descendants',
          },
        ],
      ];
    }

    case 'self_and_ancestors': {
      const ancAndSelf = dedupNonEmptyStrings([...ancestorKeys, ...selfKeys]);
      if (ancAndSelf.length === 0) {
        return [
          [
            {
              field,
              operator: 'not_in',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'exact',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return [
        [
          {
            field,
            operator: 'not_in',
            values: ancAndSelf,
            fieldType: 'org_hierarchy',
            orgTreeMode: 'exact',
          },
        ],
      ];
    }

    case 'ancestors_self_and_descendants': {
      const conj: ResolvedDataSourceCondition[] = [];
      if (pureAncestorKeys.length > 0) {
        conj.push({
          field,
          operator: 'not_in',
          values: [...pureAncestorKeys],
          fieldType: 'org_hierarchy',
          orgTreeMode: 'exact',
        });
      }
      if (subtreeRootKeys.length > 0) {
        conj.push({
          field,
          operator: 'neq',
          values: [...subtreeRootKeys],
          fieldType: 'org_hierarchy',
          orgTreeMode: 'self_and_descendants',
        });
      }
      if (conj.length === 0) {
        return [
          [
            {
              field,
              operator: 'neq',
              values: [],
              fieldType: 'org_hierarchy',
              orgTreeMode: 'self_and_descendants',
              ...(isUserDynamic ? { emptyUserAttribute: true } : {}),
            },
          ],
        ];
      }
      return [conj];
    }
  }
}

function expandSubtreeRootKeysWithNonCatalogDescendants(
  tree: ArbitraryOrgTree,
  rootKeys: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const queue: string[] = [];

  for (const raw of dedupNonEmptyStrings(rootKeys)) {
    if (!seen.has(raw)) {
      seen.add(raw);
      out.push(raw);
      queue.push(raw);
    }
  }

  const visited = new Set<string>(queue);
  while (queue.length > 0) {
    const currKey = queue.shift()!;
    for (const child of tree.childrenByParentKey.get(currKey) ?? []) {
      if (visited.has(child.key)) {
        continue;
      }
      visited.add(child.key);
      queue.push(child.key);
      if (!child.isCatalogNode && !seen.has(child.key)) {
        seen.add(child.key);
        out.push(child.key);
      }
    }
  }

  return out;
}

function compileAtomicConditionV3ToDnf(input: {
  readonly cond: DataSourceConditionV3;
  readonly fieldTypeByKey: ReadonlyMap<string, DataSourceFieldType>;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree: ArbitraryOrgTree;
}): ResolvedDataSourceCondition[][] {
  const { cond, fieldTypeByKey, identity, graph, catalog, tree } = input;
  const fieldType = fieldTypeByKey.get(cond.field);
  const vs = cond.valueSource;

  if (cond.operator === 'is_current_user' || vs?.kind === 'current_user') {
    const tokens = resolveCurrentUserIdentityTokens(identity, graph);
    const resolvedOp: DataSourceExpressionOperator =
      cond.operator === 'is_current_user'
        ? 'in'
        : cond.operator === 'eq' ||
            cond.operator === 'neq' ||
            cond.operator === 'in' ||
            cond.operator === 'not_in' ||
            cond.operator === 'contains'
          ? cond.operator
          : 'in';
    return [
      [
        {
          field: cond.field,
          operator: resolvedOp,
          values: tokens,
          fieldType: fieldType ?? 'user_id',
          ...(tokens.length === 0 ? { emptyUserAttribute: true } : {}),
        },
      ],
    ];
  }

  if (cond.operator === 'org_matches_user' || vs?.kind === 'current_user_org') {
    const mode: OrgTreeMatchMode =
      (vs?.kind === 'current_user_org' ? vs.orgTreeMode : undefined) ??
      cond.orgTreeMode ??
      orgOperatorToMatchMode(cond.operator) ??
      'self_and_descendants';
    const resolved = resolveArbitraryDepthOrgNodes({
      identity,
      graph,
      catalog,
      tree,
      mode,
    });
    const expandedSubtreeRoots = expandSubtreeRootKeysWithNonCatalogDescendants(
      tree,
      resolved.subtreeRootKeys,
    );
    const isNegated = cond.operator === 'neq' || cond.operator === 'not_in';
    return isNegated
      ? compileNegatedOrgBranches({
          field: cond.field,
          mode,
          selfKeys: resolved.selfKeys,
          subtreeRootKeys: expandedSubtreeRoots,
          ancestorKeys: resolved.ancestorKeys,
          pureAncestorKeys: resolved.pureAncestorKeys,
          isUserDynamic: true,
        })
      : compilePositiveOrgBranches({
          field: cond.field,
          mode,
          selfKeys: resolved.selfKeys,
          subtreeRootKeys: expandedSubtreeRoots,
          ancestorKeys: resolved.ancestorKeys,
          pureAncestorKeys: resolved.pureAncestorKeys,
          isUserDynamic: true,
        });
  }

  const explicitOrgOpMode = orgOperatorToMatchMode(cond.operator);
  if (explicitOrgOpMode !== undefined) {
    let rawTokens: string[] = [];
    let isUserDynamic = false;
    if (vs?.kind === 'literal') {
      rawTokens = dedupNonEmptyStrings(vs.values);
    } else if (vs?.kind === 'user_attribute') {
      isUserDynamic = true;
      rawTokens = resolveUserAttributeValues(vs.attribute, identity, graph, catalog, tree);
    }
    const resolvedLiteral = resolveLiteralOrgTokensInTree(tree, rawTokens);
    const expandedSubtreeRoots = expandSubtreeRootKeysWithNonCatalogDescendants(
      tree,
      resolvedLiteral.canonicalKeys,
    );
    return compilePositiveOrgBranches({
      field: cond.field,
      mode: explicitOrgOpMode,
      selfKeys: resolvedLiteral.canonicalKeys,
      subtreeRootKeys: expandedSubtreeRoots,
      ancestorKeys: resolvedLiteral.ancestorKeys,
      pureAncestorKeys: resolvedLiteral.pureAncestorKeys,
      isUserDynamic,
    });
  }

  if (cond.operator === 'is_empty' || cond.operator === 'is_not_empty') {
    return [
      [
        {
          field: cond.field,
          operator: cond.operator,
          values: [],
          ...(fieldType !== undefined ? { fieldType } : {}),
        },
      ],
    ];
  }

  const stdOp: DataSourceExpressionOperator =
    cond.operator === 'eq' ||
    cond.operator === 'neq' ||
    cond.operator === 'in' ||
    cond.operator === 'not_in' ||
    cond.operator === 'contains' ||
    cond.operator === 'not_contains' ||
    cond.operator === 'gt' ||
    cond.operator === 'gte' ||
    cond.operator === 'lt' ||
    cond.operator === 'lte'
      ? cond.operator
      : 'in';

  let values: string[] = [];
  let isUserDynamic = false;
  let explicitOrgTreeMode: OrgTreeMatchMode | undefined = cond.orgTreeMode;

  if (vs?.kind === 'user_attribute') {
    isUserDynamic = true;
    values = resolveUserAttributeValues(vs.attribute, identity, graph, catalog, tree);
    explicitOrgTreeMode = explicitOrgTreeMode ?? vs.orgTreeMode;
  } else if (vs?.kind === 'literal') {
    values = dedupNonEmptyStrings(vs.values);
    explicitOrgTreeMode = explicitOrgTreeMode ?? vs.orgTreeMode;
  }

  if (
    fieldType === 'org_hierarchy' &&
    (stdOp === 'eq' || stdOp === 'neq' || stdOp === 'in' || stdOp === 'not_in')
  ) {
    const effectiveOrgMode: OrgTreeMatchMode =
      explicitOrgTreeMode ??
      (stdOp === 'eq' || stdOp === 'neq' ? 'self_and_descendants' : 'exact');
    const resolvedTokens = resolveLiteralOrgTokensInTree(tree, values);
    const expandedSubtreeRoots = expandSubtreeRootKeysWithNonCatalogDescendants(
      tree,
      resolvedTokens.canonicalKeys,
    );
    const isNegated = stdOp === 'neq' || stdOp === 'not_in';
    return isNegated
      ? compileNegatedOrgBranches({
          field: cond.field,
          mode: effectiveOrgMode,
          selfKeys: resolvedTokens.canonicalKeys,
          subtreeRootKeys: expandedSubtreeRoots,
          ancestorKeys: resolvedTokens.ancestorKeys,
          pureAncestorKeys: resolvedTokens.pureAncestorKeys,
          isUserDynamic,
        })
      : compilePositiveOrgBranches({
          field: cond.field,
          mode: effectiveOrgMode,
          selfKeys: resolvedTokens.canonicalKeys,
          subtreeRootKeys: expandedSubtreeRoots,
          ancestorKeys: resolvedTokens.ancestorKeys,
          pureAncestorKeys: resolvedTokens.pureAncestorKeys,
          isUserDynamic,
        });
  }

  const emptyUserAttribute = isUserDynamic && values.length === 0;
  return [
    [
      {
        field: cond.field,
        operator: stdOp,
        values,
        ...(fieldType !== undefined ? { fieldType } : {}),
        ...(explicitOrgTreeMode !== undefined ? { orgTreeMode: explicitOrgTreeMode } : {}),
        ...(emptyUserAttribute ? { emptyUserAttribute: true } : {}),
      },
    ],
  ];
}

function estimateAtomicConditionDnfBranches(
  cond: DataSourceConditionV3,
  fieldTypeByKey: ReadonlyMap<string, DataSourceFieldType>,
): number {
  const op = cond.operator;
  const vs = cond.valueSource;
  if (op === 'is_current_user' || vs?.kind === 'current_user') {
    return 1;
  }
  const opMode = orgOperatorToMatchMode(op);
  if (op === 'org_matches_user' || opMode !== undefined || vs?.kind === 'current_user_org') {
    const mode: OrgTreeMatchMode =
      opMode ??
      cond.orgTreeMode ??
      (vs?.kind === 'current_user_org' ? vs.orgTreeMode : undefined) ??
      (vs?.kind === 'literal' || vs?.kind === 'user_attribute' ? vs.orgTreeMode : undefined) ??
      'self_and_descendants';
    const isNegated = op === 'neq' || op === 'not_in';
    return !isNegated && mode === 'ancestors_self_and_descendants' ? 2 : 1;
  }
  if (op === 'is_empty' || op === 'is_not_empty') {
    return 1;
  }
  const fieldType = fieldTypeByKey.get(cond.field);
  if (
    fieldType === 'org_hierarchy' &&
    (op === 'eq' || op === 'neq' || op === 'in' || op === 'not_in')
  ) {
    const explicitMode =
      cond.orgTreeMode ??
      (vs?.kind === 'literal' || vs?.kind === 'user_attribute' ? vs.orgTreeMode : undefined);
    const isNegated = op === 'neq' || op === 'not_in';
    return !isNegated && explicitMode === 'ancestors_self_and_descendants' ? 2 : 1;
  }
  return 1;
}

export function estimateDataSourceConditionGroupDnfClauses(
  group: DataSourceConditionGroupV3,
  dsMeta?: DomainPermissionDataSourceMeta,
  maxLimit: number = MAX_DATA_SOURCE_DNF_CLAUSES,
): number {
  const fieldTypeByKey = buildFieldTypeByKeyMap(dsMeta);
  const cap = maxLimit + 1;

  const estimateRecursive = (curr: DataSourceConditionGroupV3, depth: number): number => {
    if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH) {
      return 0;
    }
    const conds = Array.isArray(curr.conditions) ? curr.conditions : [];
    const subGroups = Array.isArray(curr.groups) ? curr.groups : [];
    if (conds.length === 0 && subGroups.length === 0) {
      return 0;
    }

    const childCounts: number[] = [];
    for (const cond of conds) {
      childCounts.push(estimateAtomicConditionDnfBranches(cond, fieldTypeByKey));
    }
    for (const sub of subGroups) {
      childCounts.push(estimateRecursive(sub, depth + 1));
    }

    if (curr.combinator === 'or') {
      let sum = 0;
      for (const c of childCounts) {
        sum += c;
        if (sum >= cap) {
          return cap;
        }
      }
      return sum;
    }

    let prod = 1;
    for (const c of childCounts) {
      if (c === 0) {
        return 0;
      }
      prod *= c;
      if (prod >= cap) {
        return cap;
      }
    }
    return prod;
  };

  return estimateRecursive(group, 1);
}

function compileConditionGroupV3ToFlatDnf(input: {
  readonly group: DataSourceConditionGroupV3;
  readonly depth: number;
  readonly fieldTypeByKey: ReadonlyMap<string, DataSourceFieldType>;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree: ArbitraryOrgTree;
}): ResolvedDataSourceCondition[][] | null {
  const { group, depth, fieldTypeByKey, identity, graph, catalog, tree } = input;
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH) {
    return [];
  }
  const conditions = Array.isArray(group.conditions) ? group.conditions : [];
  const subGroups = Array.isArray(group.groups) ? group.groups : [];
  if (conditions.length === 0 && subGroups.length === 0) {
    return [];
  }

  const childBranchLists: ResolvedDataSourceCondition[][][] = [];
  for (const cond of conditions) {
    childBranchLists.push(
      compileAtomicConditionV3ToDnf({
        cond,
        fieldTypeByKey,
        identity,
        graph,
        catalog,
        tree,
      }),
    );
  }
  for (const sub of subGroups) {
    const subCompiled = compileConditionGroupV3ToFlatDnf({
      group: sub,
      depth: depth + 1,
      fieldTypeByKey,
      identity,
      graph,
      catalog,
      tree,
    });
    if (subCompiled === null) {
      return null;
    }
    childBranchLists.push(subCompiled);
  }

  if (group.combinator === 'or') {
    let total = 0;
    for (const list of childBranchLists) {
      total += list.length;
      if (total > MAX_DNF_CLAUSES) {
        return null;
      }
    }
    const unioned: ResolvedDataSourceCondition[][] = [];
    for (const list of childBranchLists) {
      unioned.push(...list);
    }
    return unioned;
  }

  let productSize = 1;
  for (const list of childBranchLists) {
    if (list.length === 0) {
      return [];
    }
    productSize *= list.length;
    if (productSize > MAX_DNF_CLAUSES) {
      return null;
    }
  }
  let acc: ResolvedDataSourceCondition[][] = [[]];
  for (const list of childBranchLists) {
    const next: ResolvedDataSourceCondition[][] = [];
    for (const left of acc) {
      for (const right of list) {
        next.push([...left, ...right]);
      }
    }
    acc = next;
  }
  return acc;
}

export function resolveDataSourceConditionGroupV3(input: {
  readonly group: DataSourceConditionGroupV3;
  readonly dsMeta?: DomainPermissionDataSourceMeta;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree?: ArbitraryOrgTree;
  readonly roleId: string;
  readonly roleName: string;
}): ResolvedDataSourceExpressionClause[] {
  const fieldTypeByKey = buildFieldTypeByKeyMap(input.dsMeta);
  const tree =
    input.tree ??
    buildArbitraryOrgTree({
      graph: input.graph,
      catalog: input.catalog,
    });

  const conjunctions = compileConditionGroupV3ToFlatDnf({
    group: input.group,
    depth: 1,
    fieldTypeByKey,
    identity: input.identity,
    graph: input.graph,
    catalog: input.catalog,
    tree,
  });

  // Fail closed if DNF expansion exceeds MAX_DNF_CLAUSES (never emit wire-strippable clause.groups).
  if (conjunctions === null || conjunctions.length === 0) {
    return [];
  }

  return conjunctions.map((conditions) => ({
    combinator: 'all' as const,
    conditions,
    sourceRoleIds: [input.roleId],
    sourceRoleNames: [input.roleName],
  }));
}

export function resolveDataSourceRelatedToMeV3(input: {
  readonly targets: readonly DataSourceRelatedToMeTargetV3[];
  readonly combinator?: DataSourceRelatedToMeCombinatorV3;
  readonly dsMeta?: DomainPermissionDataSourceMeta;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree?: ArbitraryOrgTree;
  readonly roleId: string;
  readonly roleName: string;
}): ResolvedDataSourceExpressionClause[] {
  if (!input.targets || input.targets.length === 0) {
    return [];
  }
  const demoGroup: DataSourceConditionGroupV3 = {
    combinator: input.combinator === 'and' ? 'and' : 'or',
    conditions: input.targets.map((target): DataSourceConditionV3 => {
      if (target.kind === 'user_field') {
        return {
          field: target.field,
          operator: 'is_current_user',
          valueSource: { kind: 'current_user' },
        };
      }
      return {
        field: target.field,
        operator: 'org_matches_user',
        orgTreeMode: target.orgTreeMode,
        valueSource: { kind: 'current_user_org', orgTreeMode: target.orgTreeMode },
      };
    }),
  };
  return resolveDataSourceConditionGroupV3({
    group: demoGroup,
    dsMeta: input.dsMeta,
    identity: input.identity,
    graph: input.graph,
    catalog: input.catalog,
    tree: input.tree,
    roleId: input.roleId,
    roleName: input.roleName,
  });
}

export function resolveDataSourceRecordScopeV3Clauses(input: {
  readonly recordScope: DataSourceRecordScopeV3;
  readonly dsMeta?: DomainPermissionDataSourceMeta;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree?: ArbitraryOrgTree;
  readonly roleId: string;
  readonly roleName: string;
}): ResolvedDataSourceExpressionClause[] {
  if (input.recordScope.kind === 'all') {
    return [];
  }
  if (input.recordScope.kind === 'related_to_me') {
    return resolveDataSourceRelatedToMeV3({
      targets: input.recordScope.targets,
      ...(input.recordScope.combinator !== undefined
        ? { combinator: input.recordScope.combinator }
        : {}),
      dsMeta: input.dsMeta,
      identity: input.identity,
      graph: input.graph,
      catalog: input.catalog,
      tree: input.tree,
      roleId: input.roleId,
      roleName: input.roleName,
    });
  }
  return resolveDataSourceConditionGroupV3({
    group: input.recordScope.conditionGroup,
    dsMeta: input.dsMeta,
    identity: input.identity,
    graph: input.graph,
    catalog: input.catalog,
    tree: input.tree,
    roleId: input.roleId,
    roleName: input.roleName,
  });
}

export function resolveDataSourcePolicyV3Clauses(input: {
  readonly policy: DataSourcePolicyV3;
  readonly dsMeta?: DomainPermissionDataSourceMeta;
  readonly identity: AuthUserIdentity;
  readonly graph: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree?: ArbitraryOrgTree;
  readonly roleId: string;
  readonly roleName: string;
}): ResolvedDataSourceExpressionClause[] {
  if (!input.policy.enabled) {
    return [];
  }
  return resolveDataSourceRecordScopeV3Clauses({
    recordScope: input.policy.recordScope,
    dsMeta: input.dsMeta,
    identity: input.identity,
    graph: input.graph,
    catalog: input.catalog,
    tree: input.tree,
    roleId: input.roleId,
    roleName: input.roleName,
  });
}

export function resolveDefaultOrgFieldKey(dsMeta?: DomainPermissionDataSourceMeta): string {
  const orgField = dsMeta?.fields?.find((f) => f.type === 'org_hierarchy');
  return orgField?.key ?? 'dept_key';
}

function normalizeClauseForHash(clause: ResolvedDataSourceExpressionClause): Record<string, unknown> {
  return {
    combinator: clause.combinator,
    conditions: clause.conditions.map((cond) => ({
      field: cond.field,
      operator: cond.operator,
      values: [...cond.values],
      ...(cond.fieldType !== undefined ? { fieldType: cond.fieldType } : {}),
      ...(cond.orgTreeMode !== undefined ? { orgTreeMode: cond.orgTreeMode } : {}),
      ...(cond.emptyUserAttribute !== undefined
        ? { emptyUserAttribute: cond.emptyUserAttribute }
        : {}),
    })),
    ...(clause.groups && clause.groups.length > 0
      ? { groups: clause.groups.map(normalizeClauseForHash) }
      : {}),
  };
}

export function mergeResolvedExpressionClauses(
  clauses: readonly ResolvedDataSourceExpressionClause[],
): ResolvedDataSourceExpressionClause[] {
  const bySignature = new Map<
    string,
    {
      readonly combinator: 'all' | 'any';
      readonly conditions: readonly ResolvedDataSourceCondition[];
      readonly groups?: readonly ResolvedDataSourceExpressionClause[];
      readonly roleIds: string[];
      readonly roleNames: string[];
    }
  >();

  for (const clause of clauses) {
    const sig = JSON.stringify(normalizeClauseForHash(clause));
    const existing = bySignature.get(sig);
    const ids = clause.sourceRoleIds ?? [];
    const names = clause.sourceRoleNames ?? [];
    if (!existing) {
      const roleIds: string[] = [];
      const roleNames: string[] = [];
      for (let i = 0; i < ids.length; i += 1) {
        const id = ids[i]!;
        if (!roleIds.includes(id)) {
          roleIds.push(id);
          roleNames.push(names[i] ?? id);
        }
      }
      bySignature.set(sig, {
        combinator: clause.combinator,
        conditions: clause.conditions,
        ...(clause.groups && clause.groups.length > 0 ? { groups: clause.groups } : {}),
        roleIds,
        roleNames,
      });
    } else {
      for (let i = 0; i < ids.length; i += 1) {
        const id = ids[i]!;
        if (!existing.roleIds.includes(id)) {
          existing.roleIds.push(id);
          existing.roleNames.push(names[i] ?? id);
        }
      }
    }
  }

  return Array.from(bySignature.values(), (entry) => ({
    combinator: entry.combinator,
    conditions: entry.conditions,
    ...(entry.groups && entry.groups.length > 0 ? { groups: entry.groups } : {}),
    ...(entry.roleIds.length > 0 ? { sourceRoleIds: entry.roleIds } : {}),
    ...(entry.roleNames.length > 0 ? { sourceRoleNames: entry.roleNames } : {}),
  }));
}

function conditionCanPotentiallyMatch(cond: ResolvedDataSourceCondition): boolean {
  if (cond.operator === 'is_empty' || cond.operator === 'is_not_empty') {
    return cond.emptyUserAttribute !== true;
  }
  return cond.emptyUserAttribute !== true && cond.values.length > 0;
}

export function clauseCanPotentiallyMatch(
  clause: ResolvedDataSourceExpressionClause,
  depth = 1,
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
    return (
      conds.every(conditionCanPotentiallyMatch) &&
      subGroups.every((sub) => clauseCanPotentiallyMatch(sub, depth + 1))
    );
  }
  return (
    conds.some(conditionCanPotentiallyMatch) ||
    subGroups.some((sub) => clauseCanPotentiallyMatch(sub, depth + 1))
  );
}

function isPositiveBoundedOrgCondition(cond: ResolvedDataSourceCondition): boolean {
  if (cond.emptyUserAttribute === true || cond.values.length === 0) {
    return false;
  }
  if (
    cond.operator === 'org_subtree_of' ||
    cond.operator === 'equals_user_l1' ||
    cond.operator === 'equals_user_l2'
  ) {
    return true;
  }
  if (cond.operator === 'eq' || cond.operator === 'in') {
    return cond.fieldType === 'org_hierarchy';
  }
  return false;
}

interface OrgFieldConstraint {
  readonly values: string[];
  readonly operator: DataSourceExpressionOperator;
  readonly orgTreeMode?: OrgTreeMatchMode;
}

interface ExtractedClauseOrgResult {
  readonly values: readonly string[];
  readonly hasExactMode: boolean;
  readonly fieldConstraints?: ReadonlyMap<string, readonly OrgFieldConstraint[]>;
}

function intersectOrgFieldConstraints(
  constraints: readonly OrgFieldConstraint[],
  orgMatcher: ReturnType<typeof createCatalogOrgHierarchyMatcher>,
): { readonly values: string[]; readonly merged: OrgFieldConstraint } | null {
  if (constraints.length === 0) {
    return null;
  }
  let acc = constraints[0]!;
  let intersected = acc.values;
  for (let i = 1; i < constraints.length; i += 1) {
    const next = constraints[i]!;
    const fromLeft = intersected.filter((a) =>
      next.values.some((b) => orgMatcher([a], [b], next.operator, next.orgTreeMode)),
    );
    const fromRight = next.values.filter((b) =>
      intersected.some((a) => orgMatcher([b], [a], acc.operator, acc.orgTreeMode)),
    );
    intersected = dedupNonEmptyStrings([...fromLeft, ...fromRight]);
    if (intersected.length === 0) {
      return null;
    }
    const isExact = acc.orgTreeMode === 'exact' || next.orgTreeMode === 'exact';
    acc = {
      values: intersected,
      operator: isExact ? 'in' : 'org_subtree_of',
      orgTreeMode: isExact ? 'exact' : 'self_and_descendants',
    };
  }
  return { values: intersected, merged: acc };
}

function extractClauseAllowedOrgValues(
  clause: ResolvedDataSourceExpressionClause,
  orgMatcher: ReturnType<typeof createCatalogOrgHierarchyMatcher>,
  depth: number,
): ExtractedClauseOrgResult {
  if (depth > MAX_DATA_SOURCE_CONDITION_DEPTH + 2 || !clauseCanPotentiallyMatch(clause, depth)) {
    return { values: [], hasExactMode: false };
  }

  const conds = clause.conditions ?? [];
  const subGroups = clause.groups ?? [];

  if (clause.combinator === 'any') {
    const outVals: string[] = [];
    let hasExactMode = false;
    const branchFields = new Set<string>();
    let canTrackSingleField = true;

    for (const cond of conds) {
      if (!conditionCanPotentiallyMatch(cond)) {
        continue;
      }
      if (!isPositiveBoundedOrgCondition(cond)) {
        return { values: ['*'], hasExactMode: false };
      }
      if (cond.orgTreeMode === 'exact' || cond.orgTreeMode === 'self_and_ancestors') {
        hasExactMode = true;
      }
      branchFields.add(cond.field);
      outVals.push(...cond.values);
    }

    for (const sub of subGroups) {
      if (!clauseCanPotentiallyMatch(sub, depth + 1)) {
        continue;
      }
      const subRes = extractClauseAllowedOrgValues(sub, orgMatcher, depth + 1);
      if (subRes.values.includes('*')) {
        return { values: ['*'], hasExactMode: false };
      }
      if (subRes.hasExactMode) {
        hasExactMode = true;
      }
      if (subRes.fieldConstraints && subRes.fieldConstraints.size === 1) {
        const [onlyField] = subRes.fieldConstraints.keys();
        if (onlyField) {
          branchFields.add(onlyField);
        }
      } else {
        canTrackSingleField = false;
      }
      outVals.push(...subRes.values);
    }

    const deduped = dedupNonEmptyStrings(outVals);
    let fieldConstraints: Map<string, readonly OrgFieldConstraint[]> | undefined;
    if (canTrackSingleField && branchFields.size === 1 && deduped.length > 0) {
      const [onlyField] = branchFields;
      if (onlyField) {
        fieldConstraints = new Map([
          [
            onlyField,
            [
              {
                values: deduped,
                operator: hasExactMode ? 'in' : 'org_subtree_of',
                orgTreeMode: hasExactMode ? 'exact' : 'self_and_descendants',
              },
            ],
          ],
        ]);
      }
    }
    return {
      values: deduped,
      hasExactMode,
      ...(fieldConstraints ? { fieldConstraints } : {}),
    };
  }

  const constraintsByField = new Map<string, OrgFieldConstraint[]>();
  const pushFieldConstraint = (fieldKey: string, constraint: OrgFieldConstraint) => {
    const existing = constraintsByField.get(fieldKey);
    if (existing) {
      existing.push(constraint);
    } else {
      constraintsByField.set(fieldKey, [constraint]);
    }
  };
  let hasExactMode = false;

  for (const cond of conds) {
    if (isPositiveBoundedOrgCondition(cond)) {
      const vals = dedupNonEmptyStrings(cond.values);
      if (vals.length > 0) {
        if (cond.orgTreeMode === 'exact' || cond.orgTreeMode === 'self_and_ancestors') {
          hasExactMode = true;
        }
        pushFieldConstraint(cond.field, {
          values: vals,
          operator: cond.operator,
          ...(cond.orgTreeMode !== undefined ? { orgTreeMode: cond.orgTreeMode } : {}),
        });
      }
    }
  }

  for (let subIdx = 0; subIdx < subGroups.length; subIdx += 1) {
    const sub = subGroups[subIdx]!;
    const subRes = extractClauseAllowedOrgValues(sub, orgMatcher, depth + 1);
    if (subRes.values.length === 0) {
      return { values: [], hasExactMode: false };
    }
    if (!subRes.values.includes('*')) {
      if (subRes.hasExactMode) {
        hasExactMode = true;
      }
      if (subRes.fieldConstraints && subRes.fieldConstraints.size > 0) {
        for (const [subField, subList] of subRes.fieldConstraints.entries()) {
          for (const item of subList) {
            pushFieldConstraint(subField, item);
          }
        }
      } else {
        pushFieldConstraint(`__subgroup_${depth}_${subIdx}`, {
          values: [...subRes.values],
          operator: subRes.hasExactMode ? 'in' : 'org_subtree_of',
          orgTreeMode: subRes.hasExactMode ? 'exact' : 'self_and_descendants',
        });
      }
    }
  }

  if (constraintsByField.size === 0) {
    return { values: ['*'], hasExactMode: false };
  }

  const mergedFieldConstraints = new Map<string, readonly OrgFieldConstraint[]>();
  const unionedValues: string[] = [];

  for (const [fieldKey, list] of constraintsByField.entries()) {
    const intersected = intersectOrgFieldConstraints(list, orgMatcher);
    if (!intersected) {
      return { values: [], hasExactMode };
    }
    if (!fieldKey.startsWith('__subgroup_')) {
      mergedFieldConstraints.set(fieldKey, [intersected.merged]);
    }
    unionedValues.push(...intersected.values);
  }

  return {
    values: dedupNonEmptyStrings(unionedValues),
    hasExactMode,
    ...(mergedFieldConstraints.size > 0 ? { fieldConstraints: mergedFieldConstraints } : {}),
  };
}

export function extractAllowedValuesFromExpressionClauses(
  clauses: readonly ResolvedDataSourceExpressionClause[],
  catalog?: DomainPermissionsCatalog,
  tree?: ArbitraryOrgTree,
): string[] {
  const matchable = clauses.filter((c) => clauseCanPotentiallyMatch(c));
  if (matchable.length === 0) {
    return [];
  }

  const orgMatcher = tree
    ? createRuntimeOrgTreeMatcher(tree)
    : createCatalogOrgHierarchyMatcher(catalog);
  const orgEntries: OrgNodeUnionEntry[] = [];
  let anyExactMode = false;

  for (const clause of matchable) {
    const roleId = clause.sourceRoleIds?.[0] ?? 'expr';
    const roleName = clause.sourceRoleNames?.[0] ?? roleId;
    const extracted = extractClauseAllowedOrgValues(clause, orgMatcher, 1);
    if (extracted.values.includes('*')) {
      return ['*'];
    }
    if (extracted.hasExactMode) {
      anyExactMode = true;
    }
    if (extracted.values.length > 0) {
      orgEntries.push({
        values: extracted.values,
        roleId,
        roleName,
      });
    }
  }

  if (orgEntries.length === 0) {
    return [];
  }
  return unionOrgNodeValues(orgEntries, catalog, {
    collapseDescendants: !anyExactMode,
    ...(tree !== undefined ? { tree } : {}),
  }).values;
}

export function extractPrincipalDataSourcePermissions(
  principal: CerbosPrincipal,
): Readonly<Record<string, EffectiveDataSourcePermission>> | null {
  if (principal.roles.includes('platform_admin') || principal.attr.custom?.isGuest === true) {
    return null;
  }
  const raw = principal.attr.custom?.dataSourcePermissions;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  return raw as Readonly<Record<string, EffectiveDataSourcePermission>>;
}

export function hasActiveDataSourceExpressions(
  dsPerms: Readonly<Record<string, EffectiveDataSourcePermission>> | null | undefined,
  opts?: {
    readonly activeDataSourceKey?: string;
    readonly catalog?: DomainPermissionsCatalog;
    readonly sliceName?: string;
    readonly targetKind?: string;
    readonly layer?: 'layer1_summary' | 'layer2_row';
  },
): boolean {
  if (!dsPerms || typeof dsPerms !== 'object') {
    return false;
  }
  if (opts?.activeDataSourceKey) {
    return dsPerms[opts.activeDataSourceKey]?.mode === 'expression';
  }
  const dataSources = opts?.catalog?.dataSources;
  if (!dataSources || dataSources.length === 0) {
    if (opts?.layer === 'layer1_summary') {
      return false;
    }
    return Object.values(dsPerms).some((perm) => perm?.mode === 'expression');
  }

  const sliceName = opts?.sliceName;
  const targetKind = opts?.targetKind;
  if (!sliceName && !targetKind) {
    if (opts?.layer === 'layer1_summary') {
      return false;
    }
    return dataSources.some((ds) => dsPerms[ds.key]?.mode === 'expression');
  }

  if (sliceName) {
    const bySlice = dataSources.filter((ds) => ds.sliceNames?.includes(sliceName));
    if (bySlice.length > 0) {
      return bySlice.some((ds) => dsPerms[ds.key]?.mode === 'expression');
    }
  }

  if (targetKind) {
    const byTargetKind = dataSources.filter((ds) => {
      if (!ds.targetKinds?.includes(targetKind)) {
        return false;
      }
      if (
        opts?.layer === 'layer1_summary' &&
        sliceName &&
        ds.sliceNames &&
        ds.sliceNames.length > 0 &&
        !ds.sliceNames.includes(sliceName)
      ) {
        return false;
      }
      return true;
    });
    if (byTargetKind.length > 0) {
      return byTargetKind.some((ds) => dsPerms[ds.key]?.mode === 'expression');
    }
  }

  if (opts?.layer === 'layer1_summary') {
    return false;
  }

  const compatible = dataSources.filter((ds) => {
    const targetOk =
      !ds.targetKinds ||
      ds.targetKinds.length === 0 ||
      (targetKind !== undefined && ds.targetKinds.includes(targetKind));
    const sliceOk =
      !ds.sliceNames ||
      ds.sliceNames.length === 0 ||
      (sliceName !== undefined && ds.sliceNames.includes(sliceName));
    return targetOk && sliceOk;
  });
  return compatible.some((ds) => dsPerms[ds.key]?.mode === 'expression');
}

function isScopedEffectiveDataSourcePerm(
  perm: EffectiveDataSourcePermission | undefined,
  _layer?: 'layer1_summary' | 'layer2_row',
  hasNativeV3Rules?: boolean,
): boolean {
  if (!perm) {
    return false;
  }
  if (perm.mode === 'expression') {
    return true;
  }
  if (perm.recordScopeKind === 'related_to_me') {
    return !perm.allowed || perm.mode === 'denied' || !perm.allowedValues.includes('*');
  }
  if (hasNativeV3Rules) {
    if (!perm.allowed || perm.mode === 'denied') {
      return true;
    }
    if (perm.mode === 'all') {
      return false;
    }
    return !perm.allowedValues.includes('*');
  }
  return false;
}

export function hasScopedDataSourcePolicy(
  dsPerms: Readonly<Record<string, EffectiveDataSourcePermission>> | null | undefined,
  opts?: {
    readonly activeDataSourceKey?: string;
    readonly catalog?: DomainPermissionsCatalog;
    readonly sliceName?: string;
    readonly targetKind?: string;
    readonly layer?: 'layer1_summary' | 'layer2_row';
    readonly principal?: CerbosPrincipal;
  },
): boolean {
  if (!dsPerms || typeof dsPerms !== 'object') {
    return false;
  }
  const enforceV3Layer1 = opts?.principal?.attr.custom?.__hasV3Rules === true;
  if (opts?.activeDataSourceKey) {
    return isScopedEffectiveDataSourcePerm(
      dsPerms[opts.activeDataSourceKey],
      opts?.layer,
      enforceV3Layer1,
    );
  }
  const dataSources = opts?.catalog?.dataSources;
  if (!dataSources || dataSources.length === 0) {
    if (opts?.layer === 'layer1_summary') {
      return false;
    }
    return Object.values(dsPerms).some((perm) =>
      isScopedEffectiveDataSourcePerm(perm, opts?.layer, enforceV3Layer1),
    );
  }

  const sliceName = opts?.sliceName;
  const targetKind = opts?.targetKind;
  if (!sliceName && !targetKind) {
    if (opts?.layer === 'layer1_summary') {
      return false;
    }
    return dataSources.some((ds) =>
      isScopedEffectiveDataSourcePerm(dsPerms[ds.key], opts?.layer, enforceV3Layer1),
    );
  }

  if (sliceName) {
    const bySlice = dataSources.filter((ds) => ds.sliceNames?.includes(sliceName));
    if (bySlice.length > 0) {
      return bySlice.some((ds) =>
        isScopedEffectiveDataSourcePerm(dsPerms[ds.key], opts?.layer, enforceV3Layer1),
      );
    }
  }

  if (targetKind) {
    const byTargetKind = dataSources.filter((ds) => {
      if (!ds.targetKinds?.includes(targetKind)) {
        return false;
      }
      if (
        opts?.layer === 'layer1_summary' &&
        sliceName &&
        ds.sliceNames &&
        ds.sliceNames.length > 0 &&
        !ds.sliceNames.includes(sliceName)
      ) {
        return false;
      }
      return true;
    });
    if (byTargetKind.length > 0) {
      return byTargetKind.some((ds) =>
        isScopedEffectiveDataSourcePerm(dsPerms[ds.key], opts?.layer, enforceV3Layer1),
      );
    }
  }

  if (opts?.layer === 'layer1_summary') {
    return false;
  }

  const compatible = dataSources.filter((ds) => {
    const targetOk =
      !ds.targetKinds ||
      ds.targetKinds.length === 0 ||
      (targetKind !== undefined && ds.targetKinds.includes(targetKind));
    const sliceOk =
      !ds.sliceNames ||
      ds.sliceNames.length === 0 ||
      (sliceName !== undefined && ds.sliceNames.includes(sliceName));
    return targetOk && sliceOk;
  });
  return compatible.some((ds) =>
    isScopedEffectiveDataSourcePerm(dsPerms[ds.key], opts?.layer, enforceV3Layer1),
  );
}

export function computeDataSourceExpressionsHash(
  dsPerms: Readonly<Record<string, EffectiveDataSourcePermission>> | null | undefined,
): string {
  if (!dsPerms || typeof dsPerms !== 'object') {
    return sha256Hex('null');
  }
  const normalized: Record<string, unknown> = {};
  for (const key of Object.keys(dsPerms).sort()) {
    const perm = dsPerms[key];
    if (!perm) {
      continue;
    }
    normalized[key] = {
      allowed: perm.allowed,
      mode: perm.mode,
      allowedValues: [...perm.allowedValues],
      ...(perm.enabled !== undefined ? { enabled: perm.enabled } : {}),
      ...(perm.actions !== undefined ? { actions: [...perm.actions] } : {}),
      ...(perm.recordScopeKind !== undefined ? { recordScopeKind: perm.recordScopeKind } : {}),
      ...(perm.fieldPermissions !== undefined
        ? {
            fieldPermissions: {
              mode: perm.fieldPermissions.mode,
              ...(perm.fieldPermissions.readableFields !== undefined
                ? { readableFields: [...perm.fieldPermissions.readableFields] }
                : {}),
              ...(perm.fieldPermissions.editableFields !== undefined
                ? { editableFields: [...perm.fieldPermissions.editableFields] }
                : {}),
            },
          }
        : {}),
      ...(perm.expressions
        ? {
            expressions: perm.expressions.map(normalizeClauseForHash),
          }
        : {}),
    };
  }
  return sha256Hex(JSON.stringify(normalized));
}

export interface ResolvedSliceColumnPermissions {
  readonly restricted: boolean;
  readonly denied: boolean;
  readonly allowedColumns: readonly string[] | null;
  readonly excludedColumns: readonly string[] | null;
}

export function resolveAllowedColumnsForSlice(
  dsPerms: Readonly<Record<string, EffectiveDataSourcePermission>> | null | undefined,
  opts?: {
    readonly activeDataSourceKey?: string;
    readonly catalog?: DomainPermissionsCatalog;
    readonly dataSourceCatalog?: readonly McpStarterDataSourceDescriptor[];
    readonly sliceName?: string;
    readonly targetKind?: string;
    readonly principal?: CerbosPrincipal;
    readonly effectivePermissions?: EffectivePermissionsResponse | null;
  },
): ResolvedSliceColumnPermissions {
  if (
    opts?.principal &&
    (opts.principal.roles.includes('platform_admin') || opts.principal.attr.custom?.isGuest === true)
  ) {
    return { restricted: false, denied: false, allowedColumns: null, excludedColumns: null };
  }

  const sliceName = opts?.sliceName;
  const targetKind = opts?.targetKind;
  const activeKey = opts?.activeDataSourceKey;
  const catalogDataSources = opts?.catalog?.dataSources ?? [];
  const mcpCatalog = opts?.dataSourceCatalog ?? [];

  // Check custom filterAllowedFields hooks on matching dataSourceCatalog descriptors (e.g. summary cubes).
  // Strip ONLY the rejected field keys + aliases so non-MCP structural cube columns remain intact.
  if (sliceName && opts?.principal && opts?.effectivePermissions) {
    const matchingHookDs = mcpCatalog.filter(
      (ds) =>
        (ds.sliceName === sliceName || ds.fallbackSliceName === sliceName) &&
        !ds.permissionDataSourceKey &&
        typeof ds.filterAllowedFields === 'function',
    );
    if (matchingHookDs.length === 1) {
      const ds = matchingHookDs[0]!;
      const filtered = ds.filterAllowedFields!(ds.fields, {
        principal: opts.principal,
        effectivePermissions: opts.effectivePermissions,
      });
      if (filtered.length < ds.fields.length) {
        if (filtered.length === 0) {
          return { restricted: true, denied: true, allowedColumns: [], excludedColumns: null };
        }
        const keptKeys = new Set(filtered.map((f) => f.key.toLowerCase()));
        const deniedCols = dedupNonEmptyStrings(
          ds.fields
            .filter((f) => !keptKeys.has(f.key.toLowerCase()))
            .flatMap((f) => [f.key, ...(f.aliases ?? [])]),
        );
        if (deniedCols.length > 0) {
          return {
            restricted: true,
            denied: false,
            allowedColumns: null,
            excludedColumns: deniedCols,
          };
        }
      }
    }
  }

  if (!dsPerms || typeof dsPerms !== 'object') {
    return { restricted: false, denied: false, allowedColumns: null, excludedColumns: null };
  }

  const matchedKeys = new Set<string>();
  if (activeKey) {
    matchedKeys.add(activeKey);
  } else {
    if (sliceName) {
      for (const ds of mcpCatalog) {
        if (
          (ds.sliceName === sliceName || ds.fallbackSliceName === sliceName) &&
          ds.permissionDataSourceKey
        ) {
          matchedKeys.add(ds.permissionDataSourceKey);
        }
      }
      for (const ds of catalogDataSources) {
        if (ds.sliceNames?.includes(sliceName)) {
          // Only apply a data source's fieldPermissions to slices whose schema matches its MCP
          // descriptor (avoid clobbering unrelated schemas like account_managers or calendar_milestones).
          const mcpDs = mcpCatalog.find((m) => (m.permissionDataSourceKey ?? m.key) === ds.key);
          if (!mcpDs || mcpDs.sliceName === sliceName || mcpDs.fallbackSliceName === sliceName) {
            matchedKeys.add(ds.key);
          }
        }
      }
    }
    if (matchedKeys.size === 0 && targetKind) {
      for (const ds of mcpCatalog) {
        if (ds.targetKind === targetKind && ds.permissionDataSourceKey) {
          matchedKeys.add(ds.permissionDataSourceKey);
        }
      }
      for (const ds of catalogDataSources) {
        if (ds.targetKinds?.includes(targetKind)) {
          matchedKeys.add(ds.key);
        }
      }
    }
  }

  if (matchedKeys.size === 0) {
    return { restricted: false, denied: false, allowedColumns: null, excludedColumns: null };
  }

  const enabledCustomKeys: string[] = [];
  let anyEnabledUnrestricted = false;
  for (const key of matchedKeys) {
    const perm = dsPerms[key];
    if (!perm || !perm.allowed || perm.mode === 'denied') {
      continue;
    }
    if (perm.fieldPermissions?.mode === 'custom') {
      enabledCustomKeys.push(key);
    } else {
      anyEnabledUnrestricted = true;
    }
  }

  if (enabledCustomKeys.length === 0 || anyEnabledUnrestricted) {
    return { restricted: false, denied: false, allowedColumns: null, excludedColumns: null };
  }

  const SAFE_SQL_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const allowedCols = new Set<string>();
  for (const key of enabledCustomKeys) {
    const perm = dsPerms[key]!;
    const readable = perm.fieldPermissions?.readableFields ?? [];
    const readableLower = new Set(readable.map((f) => f.trim().toLowerCase()).filter(Boolean));
    const mcpDs = mcpCatalog.find((d) => (d.permissionDataSourceKey ?? d.key) === key);
    if (mcpDs && mcpDs.fields.length > 0) {
      for (const field of mcpDs.fields) {
        if (
          readableLower.has(field.key.toLowerCase()) ||
          (field.aliases ?? []).some((a) => readableLower.has(a.toLowerCase()))
        ) {
          if (SAFE_SQL_IDENT_RE.test(field.key)) {
            allowedCols.add(field.key);
          }
          for (const alias of field.aliases ?? []) {
            if (readableLower.has(alias.toLowerCase()) && SAFE_SQL_IDENT_RE.test(alias)) {
              allowedCols.add(alias);
            }
          }
        }
      }
    } else {
      for (const rawCol of readable) {
        const trimmed = rawCol.trim();
        if (trimmed && SAFE_SQL_IDENT_RE.test(trimmed)) {
          allowedCols.add(trimmed);
        }
      }
    }
  }

  if (allowedCols.size === 0) {
    return { restricted: true, denied: true, allowedColumns: [], excludedColumns: null };
  }
  return {
    restricted: true,
    denied: false,
    allowedColumns: Array.from(allowedCols),
    excludedColumns: null,
  };
}

export function projectRowToAllowedColumns(
  row: Record<string, unknown>,
  allowedColumns: readonly string[],
): Record<string, unknown> {
  const allowedLower = new Set(allowedColumns.map((c) => c.trim().toLowerCase()).filter(Boolean));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (allowedLower.has(key.toLowerCase())) {
      out[key] = value;
    }
  }
  return out;
}

export function excludeRowColumns(
  row: Record<string, unknown>,
  excludedColumns: readonly string[],
): Record<string, unknown> {
  const excludedLower = new Set(excludedColumns.map((c) => c.trim().toLowerCase()).filter(Boolean));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (!excludedLower.has(key.toLowerCase())) {
      out[key] = value;
    }
  }
  return out;
}
