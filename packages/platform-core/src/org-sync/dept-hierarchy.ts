export interface DepartmentHierarchyNode {
  readonly deptId: string;
  readonly parentDeptId: string | null;
  readonly name: string;
  readonly ancestorDeptIds?: readonly string[];
  readonly isDeleted?: boolean;
}

export interface ResolvedDepartmentHierarchy {
  readonly l1DeptId?: string;
  readonly l1DeptName?: string;
  readonly l2DeptId?: string;
  readonly l2DeptName?: string;
  readonly departmentPath: readonly string[];
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isRootNode(deptId: string, node?: DepartmentHierarchyNode): boolean {
  const lower = deptId.trim().toLowerCase();
  if (lower === 'dept_root' || lower === '0') {
    return true;
  }
  return node?.parentDeptId === null;
}

function isReadonlyMap(
  value:
    | readonly DepartmentHierarchyNode[]
    | ReadonlyMap<string, DepartmentHierarchyNode>,
): value is ReadonlyMap<string, DepartmentHierarchyNode> {
  return !Array.isArray(value);
}

function toDepartmentMap(
  departments:
    | readonly DepartmentHierarchyNode[]
    | ReadonlyMap<string, DepartmentHierarchyNode>,
): ReadonlyMap<string, DepartmentHierarchyNode> {
  if (isReadonlyMap(departments)) {
    return departments;
  }
  const map = new Map<string, DepartmentHierarchyNode>();
  for (const dept of departments) {
    const id = nonEmptyString(dept.deptId);
    if (id) {
      map.set(id, dept);
    }
  }
  return map;
}

export function resolveDepartmentHierarchy(
  primaryDeptId: string,
  departments:
    | readonly DepartmentHierarchyNode[]
    | ReadonlyMap<string, DepartmentHierarchyNode>,
  ancestorDeptIds?: readonly string[],
): ResolvedDepartmentHierarchy {
  const primary = nonEmptyString(primaryDeptId);
  if (!primary) {
    return { departmentPath: [] };
  }

  const deptMap = toDepartmentMap(departments);
  const visited = new Set<string>();
  const chainReversed: string[] = [];

  let curr: string | undefined = primary;
  while (curr && !visited.has(curr)) {
    visited.add(curr);
    chainReversed.push(curr);
    const node = deptMap.get(curr);
    if (!node || node.parentDeptId === null) {
      break;
    }
    const nextParent = nonEmptyString(node.parentDeptId);
    if (!nextParent) {
      break;
    }
    curr = nextParent;
  }

  const topReached = chainReversed[chainReversed.length - 1];
  const fallbackAncestors =
    ancestorDeptIds && ancestorDeptIds.length > 0
      ? ancestorDeptIds
      : deptMap.get(primary)?.ancestorDeptIds;

  if (fallbackAncestors && fallbackAncestors.length > 0) {
    const topNode = topReached ? deptMap.get(topReached) : undefined;
    const needsFallbackWalk = !topNode || (topNode.parentDeptId !== null && !visited.has(topNode.parentDeptId));
    if (needsFallbackWalk && topReached) {
      const idx = fallbackAncestors.lastIndexOf(topReached);
      if (idx > 0) {
        for (let i = idx - 1; i >= 0; i -= 1) {
          const ancestorId = nonEmptyString(fallbackAncestors[i]);
          if (ancestorId && !visited.has(ancestorId)) {
            visited.add(ancestorId);
            chainReversed.push(ancestorId);
          }
        }
      } else if (idx === -1 && chainReversed.length === 1 && !deptMap.has(primary)) {
        for (let i = fallbackAncestors.length - 1; i >= 0; i -= 1) {
          const ancestorId = nonEmptyString(fallbackAncestors[i]);
          if (ancestorId && !visited.has(ancestorId)) {
            visited.add(ancestorId);
            chainReversed.push(ancestorId);
          }
        }
      }
    }
  }

  const orderedIds = chainReversed.reverse();
  const resolvedNodes: { readonly deptId: string; readonly name: string }[] = [];
  for (const deptId of orderedIds) {
    const node = deptMap.get(deptId);
    if (isRootNode(deptId, node)) {
      continue;
    }
    const name = nonEmptyString(node?.name) ?? deptId;
    resolvedNodes.push({ deptId, name });
  }

  const l1 = resolvedNodes[0];
  const l2 = resolvedNodes[1];

  return {
    ...(l1 ? { l1DeptId: l1.deptId, l1DeptName: l1.name } : {}),
    ...(l2 ? { l2DeptId: l2.deptId, l2DeptName: l2.name } : {}),
    departmentPath: resolvedNodes.map((entry) => entry.name),
  };
}
