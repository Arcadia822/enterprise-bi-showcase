import type {
  AuthUserIdentity,
  DataSourceExpressionOperator,
  DataSourceOrgHierarchyMatcher,
  DomainPermissionsCatalog,
  OrgTreeMatchMode,
} from '@local-bi/contracts';
import type { DepartmentHierarchyNode } from '../org-sync/dept-hierarchy.ts';

export interface PermissionsOrgDepartmentRecord {
  readonly deptId: string;
  readonly parentDeptId: string | null;
  readonly name: string;
  readonly ancestorDeptIds: readonly string[];
  readonly externalId?: string;
  readonly isDeleted?: boolean;
}

export interface PermissionsOrgUserRecord {
  readonly userId: string;
  readonly displayName?: string;
  readonly primaryDeptId: string;
  readonly deptIds: readonly string[];
  readonly ancestorDeptIds: readonly string[];
  readonly externalProvider: string;
  readonly externalSubjectId: string;
  readonly externalIdentities?: Readonly<Record<string, string>>;
  readonly status: 'active' | 'inactive';
  readonly attributes?: Record<string, unknown>;
}

export interface PermissionsOrgLookup {
  getDepartment(deptId: string): PermissionsOrgDepartmentRecord | null;
  listDepartments(): readonly PermissionsOrgDepartmentRecord[];
  getUser(userId: string): PermissionsOrgUserRecord | null;
  getUserByExternalSubject?(
    externalProvider: string,
    externalSubjectId: string,
  ): PermissionsOrgUserRecord | null;
}

export interface OrgDeptGraph {
  readonly deptMap: Map<string, DepartmentHierarchyNode & { readonly externalId?: string }>;
  readonly deletedDeptIds?: ReadonlySet<string>;
  readonly orgUser: ReturnType<PermissionsOrgLookup['getUser']>;
  readonly primaryDeptId: string;
  readonly secondaryDeptIds: readonly string[];
}

export interface ArbitraryOrgTreeNode {
  readonly key: string;
  readonly canonicalId: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly fullLabel?: { readonly zh: string; readonly en: string };
  readonly depth: number;
  readonly parentKey?: string;
  readonly childKeys: readonly string[];
  readonly isCatalogNode: boolean;
  readonly orgDeptIds: readonly string[];
  readonly aliases: readonly string[];
  readonly tokens: readonly string[];
}

export interface ArbitraryOrgTree {
  readonly byKey: ReadonlyMap<string, ArbitraryOrgTreeNode>;
  readonly byToken: ReadonlyMap<string, readonly ArbitraryOrgTreeNode[]>;
  readonly childrenByParentKey: ReadonlyMap<string, readonly ArbitraryOrgTreeNode[]>;
  readonly topLevelKeys: readonly string[];
  readonly orgDeptIdToKey: ReadonlyMap<string, string>;
  readonly deletedDeptIds: ReadonlySet<string>;
}

export interface ResolvedArbitraryDepthOrgNodes {
  readonly selfKeys: readonly string[];
  readonly subtreeRootKeys: readonly string[];
  readonly ancestorKeys: readonly string[];
  readonly pureAncestorKeys: readonly string[];
  readonly descendantKeys: readonly string[];
  readonly matchedKeys: readonly string[];
  readonly onDemoRoot: boolean;
}

const VIRTUAL_ROOT_SENTINEL = '__VIRTUAL_ROOT__';

export function dedupNonEmptyStrings(values: readonly (string | undefined | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (typeof val !== 'string') {
      continue;
    }
    const trimmed = val.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export function isDemoRootDeptId(deptId: string | undefined | null): boolean {
  if (typeof deptId !== 'string') {
    return false;
  }
  const norm = deptId.trim().toLowerCase();
  return norm === 'dept_root' || norm === '0';
}

export function buildUserOrgGraph(
  identity: AuthUserIdentity,
  orgStore?: PermissionsOrgLookup,
): OrgDeptGraph {
  const deptMap = new Map<string, DepartmentHierarchyNode & { readonly externalId?: string }>();
  const deletedDeptIds = new Set<string>();
  if (orgStore) {
    for (const dept of orgStore.listDepartments()) {
      if (dept.isDeleted) {
        deletedDeptIds.add(dept.deptId);
      } else {
        deptMap.set(dept.deptId, dept);
      }
    }
  }

  let orgUser = orgStore?.getUser(identity.userId) ?? null;
  if (
    !orgUser &&
    orgStore?.getUserByExternalSubject &&
    identity.externalProvider &&
    identity.externalSubjectId
  ) {
    orgUser = orgStore.getUserByExternalSubject(
      identity.externalProvider,
      identity.externalSubjectId,
    );
  }

  const primaryDeptId = orgUser ? orgUser.primaryDeptId : identity.departmentId;
  const secondaryDeptIds = dedupNonEmptyStrings(
    (orgUser?.deptIds ?? []).filter((id) => id !== primaryDeptId),
  );

  if (orgStore) {
    for (const deptId of dedupNonEmptyStrings([primaryDeptId, ...secondaryDeptIds])) {
      if (!deptMap.has(deptId) && !deletedDeptIds.has(deptId)) {
        const lookedUp = orgStore.getDepartment(deptId);
        if (lookedUp?.isDeleted) {
          deletedDeptIds.add(deptId);
        } else if (lookedUp && !lookedUp.isDeleted) {
          deptMap.set(lookedUp.deptId, lookedUp);
        }
      }
    }
  }

  return {
    deptMap,
    deletedDeptIds,
    orgUser,
    primaryDeptId,
    secondaryDeptIds,
  };
}

interface MutableCatalogSpec {
  readonly key: string;
  readonly canonicalId: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly fullLabel?: { readonly zh: string; readonly en: string };
  readonly parentKey?: string;
  readonly aliases: string[];
}

interface MutableTreeNode {
  readonly key: string;
  readonly canonicalId: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly fullLabel?: { readonly zh: string; readonly en: string };
  parentKey?: string;
  readonly isCatalogNode: boolean;
  readonly orgDeptIds: string[];
  readonly aliases: string[];
  readonly extraTokens: string[];
}

function addTokenToMap<T>(map: Map<string, T[]>, raw: string | undefined, item: T): void {
  const token = raw?.trim().toLowerCase();
  if (!token) {
    return;
  }
  const existing = map.get(token);
  if (existing) {
    if (!existing.includes(item)) {
      existing.push(item);
    }
  } else {
    map.set(token, [item]);
  }
}

function dedupCatalogSpecs(list: readonly MutableCatalogSpec[]): MutableCatalogSpec[] {
  const seen = new Set<string>();
  const out: MutableCatalogSpec[] = [];
  for (const item of list) {
    if (!seen.has(item.key)) {
      seen.add(item.key);
      out.push(item);
    }
  }
  return out;
}

export function buildArbitraryOrgTree(input: {
  readonly orgStore?: PermissionsOrgLookup;
  readonly graph?: OrgDeptGraph;
  readonly catalog?: DomainPermissionsCatalog;
}): ArbitraryOrgTree {
  const catalogByKey = new Map<string, MutableCatalogSpec>();
  const upsertCatalogSpec = (raw: {
    readonly key: string;
    readonly canonicalId: string;
    readonly label: { readonly zh: string; readonly en: string };
    readonly fullLabel?: { readonly zh: string; readonly en: string };
    readonly parentKey?: string;
    readonly aliases?: readonly string[];
  }) => {
    const key = raw.key.trim();
    if (!key || isDemoRootDeptId(key)) {
      return;
    }
    const existing = catalogByKey.get(key);
    const parentKey =
      raw.parentKey && !isDemoRootDeptId(raw.parentKey)
        ? raw.parentKey.trim()
        : existing?.parentKey;
    catalogByKey.set(key, {
      key,
      canonicalId: raw.canonicalId.trim() || key,
      label: raw.label,
      ...(raw.fullLabel
        ? { fullLabel: raw.fullLabel }
        : existing?.fullLabel
          ? { fullLabel: existing.fullLabel }
          : {}),
      ...(parentKey ? { parentKey } : {}),
      aliases: dedupNonEmptyStrings([...(existing?.aliases ?? []), ...(raw.aliases ?? [])]),
    });
  };

  for (const dept of input.catalog?.departmentOptions ?? []) {
    upsertCatalogSpec(dept);
  }
  for (const variable of input.catalog?.variables ?? []) {
    if (variable.kind === 'org_hierarchy') {
      for (const node of variable.nodes ?? []) {
        upsertCatalogSpec(node);
      }
    }
  }

  const catalogByExactId = new Map<string, MutableCatalogSpec[]>();
  const catalogByStrongToken = new Map<string, MutableCatalogSpec[]>();
  const catalogByLabelToken = new Map<string, MutableCatalogSpec[]>();

  for (const spec of catalogByKey.values()) {
    addTokenToMap(catalogByExactId, spec.key, spec);
    addTokenToMap(catalogByExactId, spec.canonicalId, spec);

    addTokenToMap(catalogByStrongToken, spec.key, spec);
    addTokenToMap(catalogByStrongToken, spec.canonicalId, spec);
    for (const alias of spec.aliases) {
      addTokenToMap(catalogByStrongToken, alias, spec);
    }

    addTokenToMap(catalogByLabelToken, spec.label.zh, spec);
    addTokenToMap(catalogByLabelToken, spec.label.en, spec);
    addTokenToMap(catalogByLabelToken, spec.fullLabel?.zh, spec);
    addTokenToMap(catalogByLabelToken, spec.fullLabel?.en, spec);
  }

  const deptMap = new Map<string, DepartmentHierarchyNode & { readonly externalId?: string }>();
  const deletedDeptIds = new Set<string>();
  if (input.graph) {
    for (const [id, dept] of input.graph.deptMap.entries()) {
      if (!dept.isDeleted) {
        deptMap.set(id, dept);
      }
    }
    for (const delId of input.graph.deletedDeptIds ?? []) {
      deletedDeptIds.add(delId);
    }
  } else if (input.orgStore) {
    for (const dept of input.orgStore.listDepartments()) {
      if (dept.isDeleted) {
        deletedDeptIds.add(dept.deptId);
      } else {
        deptMap.set(dept.deptId, dept);
      }
    }
  }

  const mutableNodes = new Map<string, MutableTreeNode>();
  for (const spec of catalogByKey.values()) {
    mutableNodes.set(spec.key, {
      key: spec.key,
      canonicalId: spec.canonicalId,
      label: spec.label,
      ...(spec.fullLabel ? { fullLabel: spec.fullLabel } : {}),
      ...(spec.parentKey ? { parentKey: spec.parentKey } : {}),
      isCatalogNode: true,
      orgDeptIds: [],
      aliases: [...spec.aliases],
      extraTokens: [],
    });
  }

  const orgDeptIdToKey = new Map<string, string>();

  const matchCatalogForOrgDept = (
    dept: DepartmentHierarchyNode & { readonly externalId?: string },
    parentNodeKey: string | undefined,
    parentIsRoot: boolean,
  ): MutableCatalogSpec | undefined => {
    const idTokens = dedupNonEmptyStrings([dept.deptId, dept.externalId]);
    const parentMutable =
      parentNodeKey !== undefined ? mutableNodes.get(parentNodeKey) : undefined;
    const parentIsUnmappedRoot =
      parentMutable !== undefined &&
      !parentMutable.isCatalogNode &&
      parentMutable.parentKey === undefined;

    const exactCandidates = dedupCatalogSpecs(
      idTokens.flatMap((t) => catalogByExactId.get(t.toLowerCase()) ?? []),
    );
    if (exactCandidates.length > 0) {
      if (parentNodeKey !== undefined) {
        const scoped = exactCandidates.find((c) => c.parentKey === parentNodeKey);
        if (scoped) return scoped;
        if (parentIsUnmappedRoot) {
          const top = exactCandidates.find((c) => !c.parentKey);
          if (top) return top;
        }
      } else if (parentIsRoot) {
        const top = exactCandidates.find((c) => !c.parentKey);
        if (top) return top;
      }
      if (exactCandidates.length === 1) {
        return exactCandidates[0];
      }
    }

    const strongCandidates = dedupCatalogSpecs(
      idTokens.flatMap((t) => catalogByStrongToken.get(t.toLowerCase()) ?? []),
    );
    if (strongCandidates.length > 0) {
      if (parentNodeKey !== undefined) {
        const scoped = strongCandidates.find((c) => c.parentKey === parentNodeKey);
        if (scoped) return scoped;
        if (parentIsUnmappedRoot) {
          const top = strongCandidates.find((c) => !c.parentKey);
          if (top) return top;
        }
        const compatible = strongCandidates.filter(
          (c) => !c.parentKey || !catalogByKey.has(parentNodeKey) || c.parentKey === parentNodeKey,
        );
        if (compatible.length === 1) {
          return compatible[0];
        }
      } else if (parentIsRoot) {
        const top = strongCandidates.find((c) => !c.parentKey);
        if (top) return top;
        if (strongCandidates.length === 1) {
          return strongCandidates[0];
        }
      } else if (strongCandidates.length === 1) {
        return strongCandidates[0];
      }
    }

    const nameTrim = dept.name.trim();
    if (nameTrim) {
      const nameLower = nameTrim.toLowerCase();
      const nameCandidates = dedupCatalogSpecs([
        ...(catalogByLabelToken.get(nameLower) ?? []),
        ...(catalogByStrongToken.get(nameLower) ?? []),
      ]);
      if (nameCandidates.length > 0) {
        if (parentNodeKey !== undefined) {
          const scoped = nameCandidates.find((c) => c.parentKey === parentNodeKey);
          if (scoped) return scoped;
          if (parentIsUnmappedRoot) {
            const topMatches = nameCandidates.filter((c) => !c.parentKey);
            if (topMatches.length === 1) {
              return topMatches[0];
            }
          }
        } else if (parentIsRoot) {
          const top = nameCandidates.find((c) => !c.parentKey);
          if (top) return top;
        } else if (nameCandidates.length === 1) {
          return nameCandidates[0];
        }
      }
    }

    return undefined;
  };

  const mapOrgDept = (deptId: string, visiting: Set<string>): string | undefined => {
    const trimmed = deptId.trim();
    if (!trimmed) {
      return undefined;
    }
    if (isDemoRootDeptId(trimmed)) {
      return VIRTUAL_ROOT_SENTINEL;
    }
    if (deletedDeptIds.has(trimmed)) {
      return undefined;
    }
    const existing = orgDeptIdToKey.get(trimmed);
    if (existing !== undefined) {
      return existing;
    }
    const dept = deptMap.get(trimmed);
    if (!dept) {
      return undefined;
    }
    if (visiting.has(trimmed)) {
      return undefined;
    }

    visiting.add(trimmed);
    let parentNodeKey: string | undefined;
    let parentIsRoot = false;
    if (dept.parentDeptId === null || isDemoRootDeptId(dept.parentDeptId)) {
      parentIsRoot = true;
    } else if (dept.parentDeptId && !deletedDeptIds.has(dept.parentDeptId)) {
      if (deptMap.has(dept.parentDeptId)) {
        const mappedParent = mapOrgDept(dept.parentDeptId, visiting);
        if (mappedParent === VIRTUAL_ROOT_SENTINEL) {
          parentIsRoot = true;
        } else if (mappedParent !== undefined && mappedParent !== trimmed) {
          parentNodeKey = mappedParent;
        }
      } else if (catalogByKey.has(dept.parentDeptId)) {
        parentNodeKey = dept.parentDeptId;
      }
    }
    visiting.delete(trimmed);

    const matchedCatalog = matchCatalogForOrgDept(dept, parentNodeKey, parentIsRoot);
    if (matchedCatalog) {
      const targetNode = mutableNodes.get(matchedCatalog.key)!;
      if (!targetNode.orgDeptIds.includes(trimmed)) {
        targetNode.orgDeptIds.push(trimmed);
      }
      for (const tok of dedupNonEmptyStrings([dept.deptId, dept.externalId, dept.name])) {
        if (!targetNode.extraTokens.includes(tok)) {
          targetNode.extraTokens.push(tok);
        }
      }
      if (!targetNode.parentKey && parentNodeKey && parentNodeKey !== matchedCatalog.key) {
        targetNode.parentKey = parentNodeKey;
      }
      orgDeptIdToKey.set(trimmed, matchedCatalog.key);
      return matchedCatalog.key;
    }

    const nodeKey = trimmed;
    const existingNode = mutableNodes.get(nodeKey);
    if (existingNode) {
      if (!existingNode.orgDeptIds.includes(trimmed)) {
        existingNode.orgDeptIds.push(trimmed);
      }
      for (const tok of dedupNonEmptyStrings([dept.deptId, dept.externalId, dept.name])) {
        if (!existingNode.extraTokens.includes(tok)) {
          existingNode.extraTokens.push(tok);
        }
      }
    } else {
      const displayName = dept.name.trim() || trimmed;
      mutableNodes.set(nodeKey, {
        key: nodeKey,
        canonicalId: dept.externalId?.trim() || trimmed,
        label: { zh: displayName, en: displayName },
        ...(parentNodeKey && parentNodeKey !== nodeKey ? { parentKey: parentNodeKey } : {}),
        isCatalogNode: false,
        orgDeptIds: [trimmed],
        aliases: [],
        extraTokens: dedupNonEmptyStrings([dept.deptId, dept.externalId, dept.name]),
      });
    }
    orgDeptIdToKey.set(trimmed, nodeKey);
    return nodeKey;
  };

  for (const deptId of deptMap.keys()) {
    mapOrgDept(deptId, new Set<string>());
  }

  const resolvedParentByKey = new Map<string, string | undefined>();
  for (const [key, node] of mutableNodes.entries()) {
    const rawParent = node.parentKey;
    if (
      rawParent &&
      rawParent !== key &&
      !isDemoRootDeptId(rawParent) &&
      mutableNodes.has(rawParent)
    ) {
      resolvedParentByKey.set(key, rawParent);
    } else {
      resolvedParentByKey.set(key, undefined);
    }
  }

  const depthByKey = new Map<string, number>();
  const computeDepth = (key: string, path: Set<string>): number => {
    const cached = depthByKey.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const parentKey = resolvedParentByKey.get(key);
    if (!parentKey) {
      depthByKey.set(key, 1);
      return 1;
    }
    if (path.has(parentKey)) {
      resolvedParentByKey.set(key, undefined);
      depthByKey.set(key, 1);
      return 1;
    }
    path.add(key);
    const parentDepth = computeDepth(parentKey, path);
    path.delete(key);
    const depth = parentDepth + 1;
    depthByKey.set(key, depth);
    return depth;
  };

  for (const key of mutableNodes.keys()) {
    computeDepth(key, new Set<string>());
  }

  const childKeysByParent = new Map<string, string[]>();
  const topLevelKeys: string[] = [];
  for (const key of mutableNodes.keys()) {
    const parentKey = resolvedParentByKey.get(key);
    if (parentKey) {
      const list = childKeysByParent.get(parentKey);
      if (list) {
        list.push(key);
      } else {
        childKeysByParent.set(parentKey, [key]);
      }
    } else {
      topLevelKeys.push(key);
    }
  }

  const byKey = new Map<string, ArbitraryOrgTreeNode>();
  const byToken = new Map<string, ArbitraryOrgTreeNode[]>();

  for (const [key, raw] of mutableNodes.entries()) {
    const parentKey = resolvedParentByKey.get(key);
    const tokens = dedupNonEmptyStrings([
      raw.key,
      raw.canonicalId,
      raw.label.zh,
      raw.label.en,
      raw.fullLabel?.zh,
      raw.fullLabel?.en,
      ...raw.aliases,
      ...raw.orgDeptIds,
      ...raw.extraTokens,
    ]);
    const node: ArbitraryOrgTreeNode = {
      key: raw.key,
      canonicalId: raw.canonicalId,
      label: raw.label,
      ...(raw.fullLabel ? { fullLabel: raw.fullLabel } : {}),
      depth: depthByKey.get(key) ?? 1,
      ...(parentKey ? { parentKey } : {}),
      childKeys: childKeysByParent.get(key) ?? [],
      isCatalogNode: raw.isCatalogNode,
      orgDeptIds: [...raw.orgDeptIds],
      aliases: [...raw.aliases],
      tokens,
    };
    byKey.set(key, node);
    for (const tok of tokens) {
      addTokenToMap(byToken, tok, node);
    }
  }

  const childrenByParentKey = new Map<string, ArbitraryOrgTreeNode[]>();
  for (const [parentKey, childKeys] of childKeysByParent.entries()) {
    childrenByParentKey.set(
      parentKey,
      childKeys.map((ck) => byKey.get(ck)!).filter(Boolean),
    );
  }

  return {
    byKey,
    byToken,
    childrenByParentKey,
    topLevelKeys,
    orgDeptIdToKey,
    deletedDeptIds,
  };
}

function collectStrictAncestorsTopDown(tree: ArbitraryOrgTree, nodeKey: string): string[] {
  const chainBottomUp: string[] = [];
  const visited = new Set<string>([nodeKey]);
  let curr = tree.byKey.get(nodeKey)?.parentKey;
  while (curr && !visited.has(curr)) {
    visited.add(curr);
    if (!isDemoRootDeptId(curr) && tree.byKey.has(curr)) {
      chainBottomUp.push(curr);
    }
    curr = tree.byKey.get(curr)?.parentKey;
  }
  return chainBottomUp.reverse();
}

function collectStrictDescendantsBfs(tree: ArbitraryOrgTree, rootKey: string): string[] {
  const out: string[] = [];
  const visited = new Set<string>([rootKey]);
  const queue: string[] = [rootKey];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const children = tree.childrenByParentKey.get(curr) ?? [];
    for (const child of children) {
      if (!visited.has(child.key)) {
        visited.add(child.key);
        if (!isDemoRootDeptId(child.key)) {
          out.push(child.key);
        }
        queue.push(child.key);
      }
    }
  }
  return out;
}

function resolveCatalogPathFromSegments(
  tree: ArbitraryOrgTree,
  segments: readonly string[],
): string | undefined {
  let currParentKey: string | undefined;
  let lastMatched: ArbitraryOrgTreeNode | undefined;
  let skippedUnmatchedPrefix = false;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]?.trim();
    if (!seg || isDemoRootDeptId(seg)) {
      continue;
    }
    const candidates = tree.byToken.get(seg.toLowerCase()) ?? [];
    if (candidates.length === 0) {
      // Once inside a matched catalog subtree, any unmatched child segment must fail closed
      // so we never skip over an unknown intermediate node onto a sibling or cousin.
      if (currParentKey !== undefined || i === segments.length - 1) {
        return undefined;
      }
      skippedUnmatchedPrefix = true;
      continue;
    }
    const picked =
      currParentKey !== undefined
        ? candidates.find((c) => c.parentKey === currParentKey)
        : (candidates.find((c) => !c.parentKey) ??
          (!skippedUnmatchedPrefix && candidates.length === 1 ? candidates[0] : undefined));
    if (picked) {
      lastMatched = picked;
      currParentKey = picked.key;
    } else if (currParentKey !== undefined || i === segments.length - 1) {
      return undefined;
    } else {
      skippedUnmatchedPrefix = true;
    }
  }

  return lastMatched?.key;
}

function disambiguateCandidatesWithAncestors(
  tree: ArbitraryOrgTree,
  candidates: readonly ArbitraryOrgTreeNode[],
  ancestorTokensLower: ReadonlySet<string>,
): ArbitraryOrgTreeNode | undefined {
  if (candidates.length === 0) {
    return undefined;
  }
  if (candidates.length === 1) {
    return candidates[0];
  }
  if (ancestorTokensLower.size === 0) {
    return undefined;
  }

  let best: ArbitraryOrgTreeNode | undefined;
  let bestScore = -1;
  let tie = false;

  for (const cand of candidates) {
    let score = 0;
    const ancestors = collectStrictAncestorsTopDown(tree, cand.key);
    for (const ancKey of ancestors) {
      const ancNode = tree.byKey.get(ancKey);
      if (ancNode && ancNode.tokens.some((t) => ancestorTokensLower.has(t.toLowerCase()))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = cand;
      tie = false;
    } else if (score === bestScore) {
      tie = true;
    }
  }

  return bestScore > 0 && !tie ? best : undefined;
}

export function resolveUserOrgSelfNodes(
  tree: ArbitraryOrgTree,
  identity: AuthUserIdentity,
  graph: OrgDeptGraph,
): { readonly selfKeys: readonly string[]; readonly onDemoRoot: boolean } {
  const userDepts = dedupNonEmptyStrings([graph.primaryDeptId, ...graph.secondaryDeptIds]);
  if (userDepts.length === 0) {
    return { selfKeys: [], onDemoRoot: false };
  }

  const ancestorTokensLower = new Set<string>(
    dedupNonEmptyStrings([
      ...(graph.orgUser?.ancestorDeptIds ?? []),
      ...identity.ancestorDeptIds,
    ]).map((t) => t.toLowerCase()),
  );

  const selfKeys: string[] = [];
  const seen = new Set<string>();
  let onDemoRoot = false;
  const pushKey = (key: string | undefined) => {
    if (key && !isDemoRootDeptId(key) && !seen.has(key) && tree.byKey.has(key)) {
      seen.add(key);
      selfKeys.push(key);
    }
  };

  for (const deptId of userDepts) {
    if (tree.deletedDeptIds.has(deptId)) {
      continue;
    }
    if (isDemoRootDeptId(deptId)) {
      onDemoRoot = true;
      continue;
    }

    const mappedFromOrgStore = tree.orgDeptIdToKey.get(deptId);
    if (mappedFromOrgStore) {
      pushKey(mappedFromOrgStore);
      continue;
    }

    if (tree.byKey.has(deptId)) {
      pushKey(deptId);
      continue;
    }

    const byTokenMatches = tree.byToken.get(deptId.toLowerCase()) ?? [];
    if (byTokenMatches.length > 0) {
      const picked = disambiguateCandidatesWithAncestors(tree, byTokenMatches, ancestorTokensLower);
      if (picked) {
        pushKey(picked.key);
        continue;
      }
    }

    if (graph.deptMap.size === 0 && deptId === graph.primaryDeptId && identity.departmentName) {
      const parts = identity.departmentName
        .split('/')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const pathMatch = resolveCatalogPathFromSegments(tree, parts);
      if (pathMatch) {
        pushKey(pathMatch);
      }
    }
  }

  return { selfKeys, onDemoRoot };
}

export function resolveNodeKeysByOrgTreeMode(
  tree: ArbitraryOrgTree,
  startKeys: readonly string[],
  mode: OrgTreeMatchMode,
  options?: { readonly onDemoRoot?: boolean },
): {
  readonly selfKeys: readonly string[];
  readonly subtreeRootKeys: readonly string[];
  readonly ancestorKeys: readonly string[];
  readonly pureAncestorKeys: readonly string[];
  readonly descendantKeys: readonly string[];
  readonly matchedKeys: readonly string[];
} {
  const validSelfKeys = dedupNonEmptyStrings(
    startKeys.filter((k) => !isDemoRootDeptId(k) && tree.byKey.has(k)),
  );
  const onDemoRoot = options?.onDemoRoot === true;

  const subtreeRootKeys = dedupNonEmptyStrings([
    ...validSelfKeys,
    ...(onDemoRoot ? tree.topLevelKeys : []),
  ]);

  const ancestorKeys: string[] = [];
  const seenAnc = new Set<string>();
  for (const selfKey of validSelfKeys) {
    for (const ancKey of collectStrictAncestorsTopDown(tree, selfKey)) {
      if (!seenAnc.has(ancKey)) {
        seenAnc.add(ancKey);
        ancestorKeys.push(ancKey);
      }
    }
  }

  const subtreeRootSet = new Set(subtreeRootKeys);
  const pureAncestorKeys = ancestorKeys.filter((k) => !subtreeRootSet.has(k));

  const descendantKeys: string[] = [];
  const seenDesc = new Set<string>(validSelfKeys);
  for (const rootKey of subtreeRootKeys) {
    if (onDemoRoot && !seenDesc.has(rootKey) && !isDemoRootDeptId(rootKey)) {
      seenDesc.add(rootKey);
      descendantKeys.push(rootKey);
    }
    for (const descKey of collectStrictDescendantsBfs(tree, rootKey)) {
      if (!seenDesc.has(descKey)) {
        seenDesc.add(descKey);
        descendantKeys.push(descKey);
      }
    }
  }

  let matchedKeys: string[];
  switch (mode) {
    case 'exact':
      matchedKeys = [...validSelfKeys];
      break;
    case 'self_and_descendants':
      matchedKeys = dedupNonEmptyStrings([...validSelfKeys, ...descendantKeys]);
      break;
    case 'self_and_ancestors':
      matchedKeys = dedupNonEmptyStrings([...ancestorKeys, ...validSelfKeys]);
      break;
    case 'ancestors_self_and_descendants':
      matchedKeys = dedupNonEmptyStrings([...ancestorKeys, ...validSelfKeys, ...descendantKeys]);
      break;
  }

  return {
    selfKeys: validSelfKeys,
    subtreeRootKeys,
    ancestorKeys,
    pureAncestorKeys,
    descendantKeys,
    matchedKeys,
  };
}

export function resolveArbitraryDepthOrgNodes(input: {
  readonly identity: AuthUserIdentity;
  readonly graph?: OrgDeptGraph;
  readonly orgStore?: PermissionsOrgLookup;
  readonly catalog?: DomainPermissionsCatalog;
  readonly tree?: ArbitraryOrgTree;
  readonly mode: OrgTreeMatchMode;
}): ResolvedArbitraryDepthOrgNodes {
  const graph = input.graph ?? buildUserOrgGraph(input.identity, input.orgStore);
  const tree =
    input.tree ??
    buildArbitraryOrgTree({
      orgStore: input.orgStore,
      graph,
      catalog: input.catalog,
    });

  const { selfKeys, onDemoRoot } = resolveUserOrgSelfNodes(tree, input.identity, graph);
  if (selfKeys.length === 0 && !onDemoRoot) {
    return {
      selfKeys: [],
      subtreeRootKeys: [],
      ancestorKeys: [],
      pureAncestorKeys: [],
      descendantKeys: [],
      matchedKeys: [],
      onDemoRoot: false,
    };
  }

  const resolved = resolveNodeKeysByOrgTreeMode(tree, selfKeys, input.mode, { onDemoRoot });
  return {
    ...resolved,
    onDemoRoot,
  };
}

export function resolveLiteralOrgTokensInTree(
  tree: ArbitraryOrgTree,
  rawTokens: readonly string[],
): {
  readonly canonicalKeys: readonly string[];
  readonly ancestorKeys: readonly string[];
  readonly pureAncestorKeys: readonly string[];
} {
  const canonicalKeys: string[] = [];
  const seenKeys = new Set<string>();
  const pushCanonical = (k: string) => {
    if (k && !isDemoRootDeptId(k) && !seenKeys.has(k)) {
      seenKeys.add(k);
      canonicalKeys.push(k);
    }
  };

  for (const raw of dedupNonEmptyStrings(rawTokens)) {
    if (isDemoRootDeptId(raw)) {
      continue;
    }
    if (tree.byKey.has(raw)) {
      pushCanonical(raw);
      continue;
    }
    const mappedOrg = tree.orgDeptIdToKey.get(raw);
    if (mappedOrg) {
      pushCanonical(mappedOrg);
      continue;
    }
    const tokenHits = tree.byToken.get(raw.toLowerCase()) ?? [];
    if (tokenHits.length > 0) {
      for (const hit of tokenHits) {
        pushCanonical(hit.key);
      }
      continue;
    }
    pushCanonical(raw);
  }

  const ancestorKeys: string[] = [];
  const seenAnc = new Set<string>();
  for (const key of canonicalKeys) {
    if (!tree.byKey.has(key)) {
      continue;
    }
    for (const anc of collectStrictAncestorsTopDown(tree, key)) {
      if (!seenAnc.has(anc)) {
        seenAnc.add(anc);
        ancestorKeys.push(anc);
      }
    }
  }
  const pureAncestorKeys = ancestorKeys.filter((k) => !seenKeys.has(k));

  return { canonicalKeys, ancestorKeys, pureAncestorKeys };
}

export function createRuntimeOrgTreeMatcher(tree: ArbitraryOrgTree): DataSourceOrgHierarchyMatcher {
  const resolveKeys = (raw: string): readonly string[] => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return [];
    }
    if (tree.byKey.has(trimmed)) {
      return [trimmed];
    }
    const fromOrg = tree.orgDeptIdToKey.get(trimmed);
    if (fromOrg) {
      return [fromOrg];
    }
    const hits = tree.byToken.get(trimmed.toLowerCase());
    if (hits && hits.length > 0) {
      return hits.map((h) => h.key);
    }
    return [trimmed];
  };

  const isSameNode = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

  const isNodeUnderTarget = (childKey: string, targetKey: string): boolean => {
    if (isSameNode(childKey, targetKey)) {
      return true;
    }
    if (childKey.toLowerCase().startsWith(`${targetKey.toLowerCase()}::`)) {
      return true;
    }
    let curr: string | undefined = childKey;
    const visited = new Set<string>();
    while (curr && !visited.has(curr)) {
      visited.add(curr);
      const node = tree.byKey.get(curr);
      if (!node?.parentKey) {
        break;
      }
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

  return (
    rowValues: readonly string[],
    targetValues: readonly string[],
    operator: DataSourceExpressionOperator,
    orgTreeMode?: OrgTreeMatchMode,
  ): boolean => {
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
