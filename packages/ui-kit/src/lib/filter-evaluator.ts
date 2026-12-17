import type { ReactNode } from "react";
import {
  getLocalizedColumnLabel,
  type OrgFieldGroupMeta,
  type OrgHierarchyFieldNode,
  type SensitiveFieldKind,
  type TableColumnSchema,
} from "./table-schema";

export type OrgFilterOperator =
  | "org_matches_user"
  | "org_exact"
  | "org_self_and_descendants";

export type OrgUserMatchMode = "exact" | "self_and_descendants";

export const ORG_FILTER_OPERATORS: readonly OrgFilterOperator[] = [
  "org_matches_user",
  "org_exact",
  "org_self_and_descendants",
];

export const ORG_USER_MATCH_MODES: readonly OrgUserMatchMode[] = [
  "exact",
  "self_and_descendants",
];

export type ComparisonFilterOperator =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "between";

export const NUMERIC_FILTER_OPERATORS: readonly ComparisonFilterOperator[] = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "between",
];

export const DATE_FILTER_OPERATORS: readonly ComparisonFilterOperator[] = [
  "eq",
  "gte",
  "lte",
  "between",
];

export type FilterOperator =
  | "in"
  | "not"
  | "not_in"
  | OrgFilterOperator
  | ComparisonFilterOperator;

export function isComparisonFilterOperator(
  operator: string,
): operator is ComparisonFilterOperator {
  return (
    operator === "eq" ||
    operator === "neq" ||
    operator === "gt" ||
    operator === "gte" ||
    operator === "lt" ||
    operator === "lte" ||
    operator === "between"
  );
}

export function isOrgFilterOperator(operator: string): operator is OrgFilterOperator {
  return (
    operator === "org_matches_user" ||
    operator === "org_exact" ||
    operator === "org_self_and_descendants"
  );
}

export function isOrgUserMatchMode(value: string): value is OrgUserMatchMode {
  return value === "exact" || value === "self_and_descendants";
}

export interface ActiveFilterCondition {
  field: string;
  operator: FilterOperator;
  values: string[];
}

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
  icon?: ReactNode;
  avatar?: { name: string; src?: string };
}

export interface FilterFieldDef {
  id: string;
  label: string;
  kind?: "enum" | "boolean" | "number" | "date" | "text" | "org_hierarchy";
  mask?: SensitiveFieldKind;
  options: FilterOption[];
  orgFieldGroup?: OrgFieldGroupMeta;
  orgNodes?: readonly OrgHierarchyFieldNode[];
}

export interface OrgFilterContext {
  readonly viewerOrgNodeIds?: readonly string[];
  readonly orgNodes?: readonly OrgHierarchyFieldNode[];
  readonly orgFieldGroupsByField?: Readonly<Record<string, OrgFieldGroupMeta>>;
}

export interface FilterEvaluationContext {
  readonly org?: OrgFilterContext;
  readonly viewerOrgNodeIds?: readonly string[];
  readonly orgNodes?: readonly OrgHierarchyFieldNode[];
  readonly orgFieldGroupsByField?: Readonly<Record<string, OrgFieldGroupMeta>>;
}

export type FieldValueExtractor<T> = (row: T, fieldId: string) => unknown;

export interface OrgHierarchyIndex {
  readonly byId: ReadonlyMap<string, OrgHierarchyFieldNode>;
  readonly childrenByParentId: ReadonlyMap<string, readonly string[]>;
  readonly resolveTokenToIds: (rawToken: string) => readonly string[];
  readonly expandSelfAndDescendants: (seedTokens: readonly string[]) => ReadonlySet<string>;
}

const ORG_INDEX_CACHE = new WeakMap<readonly OrgHierarchyFieldNode[], OrgHierarchyIndex>();

function addTokenMapping(map: Map<string, Set<string>>, token: string | undefined, nodeId: string): void {
  if (!token) return;
  const normalized = token.trim().toLowerCase();
  if (!normalized) return;
  let bucket = map.get(normalized);
  if (!bucket) {
    bucket = new Set<string>();
    map.set(normalized, bucket);
  }
  bucket.add(nodeId);
}

export function buildOrgHierarchyIndex(
  nodes: readonly OrgHierarchyFieldNode[],
): OrgHierarchyIndex {
  const cached = ORG_INDEX_CACHE.get(nodes);
  if (cached) return cached;

  const byId = new Map<string, OrgHierarchyFieldNode>();
  const idLowerToId = new Map<string, string>();
  const aliasToIds = new Map<string, Set<string>>();
  const childSets = new Map<string, Set<string>>();

  const linkParentChild = (parentId: string, childId: string) => {
    if (!parentId || !childId || parentId === childId) return;
    let set = childSets.get(parentId);
    if (!set) {
      set = new Set<string>();
      childSets.set(parentId, set);
    }
    set.add(childId);
  };

  for (const node of nodes) {
    const id = node.id?.trim();
    if (!id || byId.has(id)) continue;
    byId.set(id, node);
    idLowerToId.set(id.toLowerCase(), id);
  }

  for (const node of byId.values()) {
    addTokenMapping(aliasToIds, node.fullLabel, node.id);
    addTokenMapping(aliasToIds, node.label, node.id);
    addTokenMapping(aliasToIds, node.labelZh, node.id);
    addTokenMapping(aliasToIds, node.labelEn, node.id);
    for (const alias of node.aliases ?? []) {
      addTokenMapping(aliasToIds, alias, node.id);
    }

    const rawParent = typeof node.parentId === "string" ? node.parentId.trim() : "";
    if (rawParent && rawParent !== node.id) {
      const canonicalParent = idLowerToId.get(rawParent.toLowerCase()) ?? rawParent;
      if (byId.has(canonicalParent)) {
        linkParentChild(canonicalParent, node.id);
      }
    }

    if (Array.isArray(node.path) && node.path.length >= 2) {
      for (let i = 0; i < node.path.length - 1; i += 1) {
        const p = idLowerToId.get(node.path[i]!.trim().toLowerCase()) ?? node.path[i]!.trim();
        const c = idLowerToId.get(node.path[i + 1]!.trim().toLowerCase()) ?? node.path[i + 1]!.trim();
        if (byId.has(p) && byId.has(c)) {
          linkParentChild(p, c);
        }
      }
    }
  }

  const childrenByParentId = new Map<string, readonly string[]>();
  for (const [parentId, set] of childSets.entries()) {
    childrenByParentId.set(parentId, Array.from(set));
  }

  const resolveTokenToIds = (rawToken: string): readonly string[] => {
    const normalized = rawToken.trim().toLowerCase();
    if (!normalized) return [];
    const exactId = idLowerToId.get(normalized);
    if (exactId) return [exactId];
    const aliased = aliasToIds.get(normalized);
    if (aliased && aliased.size > 0) return Array.from(aliased);
    return [];
  };

  const expandSelfAndDescendants = (seedTokens: readonly string[]): ReadonlySet<string> => {
    const visited = new Set<string>();
    const queue: string[] = [];

    for (const raw of seedTokens) {
      const ids = resolveTokenToIds(raw);
      for (const id of ids) {
        if (!visited.has(id)) {
          visited.add(id);
          queue.push(id);
        }
      }
    }

    while (queue.length > 0) {
      const current = queue.shift()!;
      const children = childrenByParentId.get(current);
      if (!children) continue;
      for (const childId of children) {
        if (!visited.has(childId)) {
          visited.add(childId);
          queue.push(childId);
        }
      }
    }

    return visited;
  };

  const index: OrgHierarchyIndex = {
    byId,
    childrenByParentId,
    resolveTokenToIds,
    expandSelfAndDescendants,
  };
  ORG_INDEX_CACHE.set(nodes, index);
  return index;
}

export function buildFilterEvaluationContextFromSchema(
  schema: readonly TableColumnSchema[],
  options?: {
    readonly viewerOrgNodeIds?: readonly string[];
    readonly orgNodes?: readonly OrgHierarchyFieldNode[];
  },
): FilterEvaluationContext {
  const orgFieldGroupsByField: Record<string, OrgFieldGroupMeta> = {};
  let fallbackOrgNodes: readonly OrgHierarchyFieldNode[] | undefined = options?.orgNodes;

  for (const col of schema) {
    if (col.orgFieldGroup) {
      orgFieldGroupsByField[col.id] = col.orgFieldGroup;
      if (!fallbackOrgNodes && col.orgFieldGroup.nodes && col.orgFieldGroup.nodes.length > 0) {
        fallbackOrgNodes = col.orgFieldGroup.nodes;
      }
    }
  }

  return {
    ...(options?.viewerOrgNodeIds ? { viewerOrgNodeIds: options.viewerOrgNodeIds } : {}),
    ...(fallbackOrgNodes ? { orgNodes: fallbackOrgNodes } : {}),
    ...(Object.keys(orgFieldGroupsByField).length > 0 ? { orgFieldGroupsByField } : {}),
  };
}

export function resolveViewerOrgNodeIds(
  viewer:
    | {
        readonly nodeId?: string | null;
        readonly label?: string | null;
        readonly ancestorIds?: readonly string[];
      }
    | null
    | undefined,
  orgNodes: readonly OrgHierarchyFieldNode[],
): string[] {
  const rawId = viewer?.nodeId?.trim() ?? "";
  const rawLabel = viewer?.label?.trim() ?? "";
  const rawAncestors = (viewer?.ancestorIds ?? [])
    .map((a) => a.trim())
    .filter(Boolean);

  if (orgNodes.length === 0) {
    if (rawId) return [rawId];
    return rawLabel ? [rawLabel] : [];
  }

  const index = buildOrgHierarchyIndex(orgNodes);
  if (rawId) {
    const byId = index.resolveTokenToIds(rawId);
    if (byId.length > 0) {
      return [...byId];
    }
  }

  if (rawLabel) {
    for (const anc of rawAncestors) {
      const ancIds = index.resolveTokenToIds(anc);
      for (const ancId of ancIds) {
        for (const composed of [`${ancId}::${rawLabel}`, `${ancId}/${rawLabel}`, `${ancId}.${rawLabel}`]) {
          const hit = index.resolveTokenToIds(composed);
          if (hit.length > 0) return [...hit];
        }
      }
    }

    const candidates = index.resolveTokenToIds(rawLabel);
    if (candidates.length === 1) {
      return [candidates[0]!];
    }
    if (candidates.length > 1) {
      if (rawAncestors.length > 0) {
        const ancestorCanonicalIds = new Set(
          rawAncestors.flatMap((anc) => [...index.resolveTokenToIds(anc)]),
        );
        const directParentMatch = candidates.filter((id) => {
          const node = index.byId.get(id);
          return Boolean(node?.parentId && ancestorCanonicalIds.has(node.parentId));
        });
        if (directParentMatch.length > 0) {
          return directParentMatch;
        }
        const ancestorSubtree = index.expandSelfAndDescendants(Array.from(ancestorCanonicalIds));
        const subtreeMatch = candidates.filter(
          (id) => ancestorSubtree.has(id) && !ancestorCanonicalIds.has(id),
        );
        if (subtreeMatch.length > 0) {
          return subtreeMatch;
        }
      }
      // Fail closed on ambiguous bare labels to prevent cross-org bleed.
      return rawId ? [rawId] : [];
    }
  }

  if (rawId) return [rawId];
  return rawLabel ? [rawLabel] : [];
}
export function expandOrgNodeSelfAndDescendants(
  seedTokens: readonly string[],
  nodes: readonly OrgHierarchyFieldNode[],
): Set<string> {
  return new Set(buildOrgHierarchyIndex(nodes).expandSelfAndDescendants(seedTokens));
}

export function normalizeFilterCellValues(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const item of raw) {
      if (item === null || item === undefined) continue;
      const text = typeof item === "boolean" ? (item ? "true" : "false") : String(item).trim();
      if (text) out.push(text);
    }
    return out;
  }
  if (typeof raw === "boolean") return [raw ? "true" : "false"];
  if (typeof raw === "number") return Number.isFinite(raw) ? [String(raw)] : [];
  if (raw instanceof Date) return [raw.toISOString()];
  const text = String(raw).trim();
  return text ? [text] : [];
}

function isDescendantPathMatch(candidateLower: string, targetLower: string): boolean {
  if (!candidateLower || !targetLower) return false;
  if (candidateLower === targetLower) return true;
  return (
    candidateLower.startsWith(`${targetLower}.`) ||
    candidateLower.startsWith(`${targetLower}/`) ||
    candidateLower.startsWith(`${targetLower}::`)
  );
}

function resolveOrgFieldGroupForCondition(
  conditionField: string,
  context?: FilterEvaluationContext,
): OrgFieldGroupMeta | undefined {
  return (
    context?.org?.orgFieldGroupsByField?.[conditionField] ??
    context?.orgFieldGroupsByField?.[conditionField]
  );
}

function resolveOrgNodesForCondition(
  orgFieldGroup: OrgFieldGroupMeta | undefined,
  context?: FilterEvaluationContext,
): readonly OrgHierarchyFieldNode[] {
  if (orgFieldGroup?.nodes && orgFieldGroup.nodes.length > 0) {
    return orgFieldGroup.nodes;
  }
  if (context?.org?.orgNodes && context.org.orgNodes.length > 0) {
    return context.org.orgNodes;
  }
  if (context?.orgNodes && context.orgNodes.length > 0) {
    return context.orgNodes;
  }
  return [];
}

function extractRowOrgTokens<T>(
  row: T,
  conditionField: string,
  orgFieldGroup: OrgFieldGroupMeta | undefined,
  orgIndex: OrgHierarchyIndex | null,
  getValue?: FieldValueExtractor<T>,
): string[] {
  if (getValue) {
    return normalizeFilterCellValues(getValue(row, conditionField));
  }
  const record = row as Record<string, unknown>;
  if (!orgFieldGroup) {
    return normalizeFilterCellValues(record[conditionField]);
  }

  const nodeIdTokens = normalizeFilterCellValues(record[orgFieldGroup.nodeIdField]);
  const subTokens = orgFieldGroup.subNodeField
    ? normalizeFilterCellValues(record[orgFieldGroup.subNodeField])
    : [];

  if (subTokens.length > 0 && orgIndex) {
    const parentIds = new Set(
      nodeIdTokens.flatMap((t) => [...orgIndex.resolveTokenToIds(t)]),
    );
    const allowedSubtree =
      nodeIdTokens.length > 0 ? orgIndex.expandSelfAndDescendants(nodeIdTokens) : null;
    const resolvedSubIds: string[] = [];
    for (const sub of subTokens) {
      let matched: readonly string[] = [];
      for (const parentTok of nodeIdTokens) {
        const parentCandidates = new Set<string>([
          parentTok,
          ...orgIndex.resolveTokenToIds(parentTok),
        ]);
        for (const pCandidate of parentCandidates) {
          const composed = [
            `${pCandidate}::${sub}`,
            `${pCandidate}/${sub}`,
            `${pCandidate}.${sub}`,
          ];
          for (const candidate of composed) {
            const ids = orgIndex.resolveTokenToIds(candidate);
            if (ids.length > 0) {
              matched = ids;
              break;
            }
          }
          if (matched.length > 0) break;
        }
        if (matched.length > 0) break;
      }
      if (matched.length === 0) {
        const direct = orgIndex.resolveTokenToIds(sub);
        if (direct.length > 0) {
          if (allowedSubtree && allowedSubtree.size > 0) {
            // Strictly scope sub-node resolution to descendants of nodeIdTokens (never hijack unrelated orgs or roots)
            matched = direct.filter((id) => allowedSubtree.has(id) && !parentIds.has(id));
          } else if (nodeIdTokens.length === 0) {
            matched = direct;
          }
        }
      }
      for (const id of matched) {
        if (!resolvedSubIds.includes(id)) resolvedSubIds.push(id);
      }
    }
    if (resolvedSubIds.length > 0) {
      return resolvedSubIds;
    }
  }

  if (nodeIdTokens.length > 0) {
    return nodeIdTokens;
  }

  if (orgFieldGroup.pathField) {
    const pathTokens = normalizeFilterCellValues(record[orgFieldGroup.pathField]);
    if (pathTokens.length > 0) {
      return [pathTokens[pathTokens.length - 1]!];
    }
  }

  if (orgFieldGroup.labelField) {
    const labelTokens = normalizeFilterCellValues(record[orgFieldGroup.labelField]);
    if (labelTokens.length > 0) return labelTokens;
  }

  return normalizeFilterCellValues(record[conditionField]);
}

function evaluateOrgMatch(
  rowTokens: readonly string[],
  targetTokens: readonly string[],
  mode: OrgUserMatchMode,
  orgIndex: OrgHierarchyIndex | null,
): boolean {
  if (rowTokens.length === 0 || targetTokens.length === 0) return false;

  const targetRawLower = new Set(targetTokens.map((t) => t.trim().toLowerCase()).filter(Boolean));
  const rowRawLower = rowTokens.map((t) => t.trim().toLowerCase()).filter(Boolean);

  if (mode === "exact") {
    if (orgIndex && orgIndex.byId.size > 0) {
      const targetCanonicalIds = new Set<string>();
      for (const t of targetTokens) {
        for (const id of orgIndex.resolveTokenToIds(t)) {
          targetCanonicalIds.add(id);
        }
      }
      for (const raw of rowTokens) {
        const resolved = orgIndex.resolveTokenToIds(raw);
        if (resolved.length > 0) {
          if (resolved.some((id) => targetCanonicalIds.has(id))) {
            return true;
          }
        } else if (targetRawLower.has(raw.trim().toLowerCase())) {
          return true;
        }
      }
      return false;
    }

    return rowRawLower.some((v) => targetRawLower.has(v));
  }

  if (orgIndex && orgIndex.byId.size > 0) {
    const expandedIds = orgIndex.expandSelfAndDescendants(targetTokens);
    for (const raw of rowTokens) {
      const resolved = orgIndex.resolveTokenToIds(raw);
      if (resolved.length > 0) {
        if (resolved.some((id) => expandedIds.has(id))) {
          return true;
        }
      }
      const lower = raw.trim().toLowerCase();
      for (const tLower of targetRawLower) {
        if (isDescendantPathMatch(lower, tLower)) {
          return true;
        }
      }
    }
    return false;
  }

  for (const rLower of rowRawLower) {
    for (const tLower of targetRawLower) {
      if (isDescendantPathMatch(rLower, tLower)) {
        return true;
      }
    }
  }
  return false;
}

function parseFiniteNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}(?:-\d{2})?/;

function normalizeComparableDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\//g, "-");
  if (!trimmed) return null;
  const match = ISO_DATE_PREFIX_RE.exec(trimmed);
  return match ? match[0] : null;
}

function compareNumericOrDate(
  rawCell: unknown,
  operator: ComparisonFilterOperator,
  rawValues: readonly string[],
): boolean {
  if (operator === "between") {
    const rawMin = rawValues[0]?.trim() ?? "";
    const rawMax = rawValues[1]?.trim() ?? "";
    if (!rawMin && !rawMax) return true;

    const minNum = rawMin ? parseFiniteNumber(rawMin) : null;
    const maxNum = rawMax ? parseFiniteNumber(rawMax) : null;
    const isNumericRange = (!rawMin || minNum !== null) && (!rawMax || maxNum !== null);
    if (isNumericRange) {
      const cellNum = parseFiniteNumber(rawCell);
      if (cellNum === null) return false;
      if (minNum !== null && cellNum < minNum) return false;
      if (maxNum !== null && cellNum > maxNum) return false;
      return true;
    }

    const cellDate = normalizeComparableDate(rawCell);
    if (!cellDate) return false;
    const minDate = rawMin ? normalizeComparableDate(rawMin) : null;
    const maxDate = rawMax ? normalizeComparableDate(rawMax) : null;
    if (minDate && cellDate < minDate) return false;
    if (maxDate && cellDate > maxDate) return false;
    return true;
  }

  const rawTarget = rawValues[0]?.trim() ?? "";
  if (!rawTarget) return true;

  const targetNum = parseFiniteNumber(rawTarget);
  if (targetNum !== null) {
    const cellNum = parseFiniteNumber(rawCell);
    if (cellNum === null) return false;
    switch (operator) {
      case "eq":
        return cellNum === targetNum;
      case "neq":
        return cellNum !== targetNum;
      case "gt":
        return cellNum > targetNum;
      case "gte":
        return cellNum >= targetNum;
      case "lt":
        return cellNum < targetNum;
      case "lte":
        return cellNum <= targetNum;
    }
  }

  const targetDate = normalizeComparableDate(rawTarget);
  if (targetDate !== null) {
    const cellDate = normalizeComparableDate(rawCell);
    if (!cellDate) return false;
    switch (operator) {
      case "eq":
        return cellDate === targetDate;
      case "neq":
        return cellDate !== targetDate;
      case "gt":
        return cellDate > targetDate;
      case "gte":
        return cellDate >= targetDate;
      case "lt":
        return cellDate < targetDate;
      case "lte":
        return cellDate <= targetDate;
    }
  }

  const cellText = normalizeFilterCellValues(rawCell)[0] ?? "";
  if (!cellText) return false;
  switch (operator) {
    case "eq":
      return cellText === rawTarget;
    case "neq":
      return cellText !== rawTarget;
    case "gt":
      return cellText > rawTarget;
    case "gte":
      return cellText >= rawTarget;
    case "lt":
      return cellText < rawTarget;
    case "lte":
      return cellText <= rawTarget;
  }
}

export function evaluateFilterCondition<T>(
  row: T,
  condition: ActiveFilterCondition,
  getValue?: FieldValueExtractor<T>,
  context?: FilterEvaluationContext,
): boolean {
  if (condition.operator === "org_matches_user") {
    const rawMode = condition.values[0]?.trim() ?? "";
    if (!isOrgUserMatchMode(rawMode)) {
      return false;
    }
    const viewerIds = (
      context?.org?.viewerOrgNodeIds ??
      context?.viewerOrgNodeIds ??
      []
    )
      .map((id) => id.trim())
      .filter(Boolean);
    if (viewerIds.length === 0) {
      return false;
    }
    const orgFieldGroup = resolveOrgFieldGroupForCondition(condition.field, context);
    const orgNodes = resolveOrgNodesForCondition(orgFieldGroup, context);
    const orgIndex = orgNodes.length > 0 ? buildOrgHierarchyIndex(orgNodes) : null;
    const rowTokens = extractRowOrgTokens(row, condition.field, orgFieldGroup, orgIndex, getValue);
    return evaluateOrgMatch(rowTokens, viewerIds, rawMode, orgIndex);
  }

  if (isComparisonFilterOperator(condition.operator)) {
    const raw = getValue
      ? getValue(row, condition.field)
      : (row as Record<string, unknown>)[condition.field];
    return compareNumericOrDate(raw, condition.operator, condition.values);
  }

  if (!condition.values.length) return true;

  if (isOrgFilterOperator(condition.operator)) {
    const orgFieldGroup = resolveOrgFieldGroupForCondition(condition.field, context);
    const orgNodes = resolveOrgNodesForCondition(orgFieldGroup, context);
    const orgIndex = orgNodes.length > 0 ? buildOrgHierarchyIndex(orgNodes) : null;
    const rowTokens = extractRowOrgTokens(row, condition.field, orgFieldGroup, orgIndex, getValue);
    const mode: OrgUserMatchMode =
      condition.operator === "org_exact" ? "exact" : "self_and_descendants";
    return evaluateOrgMatch(rowTokens, condition.values, mode, orgIndex);
  }

  const raw = getValue
    ? getValue(row, condition.field)
    : (row as Record<string, unknown>)[condition.field];
  const cellValues = normalizeFilterCellValues(raw);
  const targets = new Set(condition.values);
  const hasMatch = cellValues.some((v) => targets.has(v));
  if (condition.operator === "not" || condition.operator === "not_in") {
    return !hasMatch;
  }
  return hasMatch;
}

export function evaluateFilterConditions<T>(
  row: T,
  conditions: readonly ActiveFilterCondition[],
  getValue?: FieldValueExtractor<T>,
  context?: FilterEvaluationContext,
): boolean {
  for (const condition of conditions) {
    if (!evaluateFilterCondition(row, condition, getValue, context)) return false;
  }
  return true;
}

export function filterRowsByConditions<T>(
  rows: readonly T[],
  conditions: readonly ActiveFilterCondition[],
  getValue?: FieldValueExtractor<T>,
  context?: FilterEvaluationContext,
): T[] {
  if (!conditions.length) return [...rows];
  return rows.filter((row) => evaluateFilterConditions(row, conditions, getValue, context));
}

export interface BuildFilterFieldsOptions {
  locale?: string;
  formatOptionLabel?: (col: TableColumnSchema, rawValue: string) => string;
  resolveOptionAvatar?: (
    col: TableColumnSchema,
    rawValue: string,
    label: string,
  ) => FilterOption["avatar"] | undefined;
  maxOptions?: number;
  includeNumeric?: boolean;
}

function mapColumnKind(col: TableColumnSchema): FilterFieldDef["kind"] {
  if (col.type === "org_hierarchy" || col.orgFieldGroup) return "org_hierarchy";
  if (col.type === "boolean") return "boolean";
  if (col.type === "number") return "number";
  if (col.type === "date") return "date";
  return "enum";
}

export function buildFilterFieldsFromSchema(
  schema: readonly TableColumnSchema[],
  rows: readonly Record<string, unknown>[],
  options?: BuildFilterFieldsOptions,
): FilterFieldDef[] {
  const maxOptions = options?.maxOptions ?? 200;
  const locale = options?.locale;
  const isZh = locale?.toLowerCase().startsWith("zh");
  const compareLocale = isZh ? "zh-CN" : "en";

  const absorbedOrgBackingFields = new Set<string>();
  for (const col of schema) {
    if (!col.orgFieldGroup) continue;
    for (const backingId of col.orgFieldGroup.backingFields ?? []) {
      if (backingId !== col.id) absorbedOrgBackingFields.add(backingId);
    }
    if (col.orgFieldGroup.subNodeField && col.orgFieldGroup.subNodeField !== col.id) {
      absorbedOrgBackingFields.add(col.orgFieldGroup.subNodeField);
    }
  }

  const filterable = schema.filter(
    (col) =>
      !absorbedOrgBackingFields.has(col.id) &&
      (col.isDimension || (options?.includeNumeric && col.type === "number")),
  );

  return filterable.map((col) => {
    const kind = mapColumnKind(col);
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const cellTokens = new Set(normalizeFilterCellValues(row[col.id]));
      for (const token of cellTokens) {
        counts.set(token, (counts.get(token) ?? 0) + 1);
      }
    }

    const distinctValues =
      counts.size > 0 ? new Set(counts.keys()) : new Set(col.values ?? []);
    const order = col.valueOrder ?? [];
    const orderSet = new Set(order);
    const known = order.filter((v) => distinctValues.has(v));
    const rest = [...distinctValues]
      .filter((v) => !orderSet.has(v))
      .sort((a, b) => a.localeCompare(b, compareLocale));
    const ordered = [...known, ...rest].slice(0, maxOptions);

    const fieldOptions: FilterOption[] = ordered.map((val) => {
      const label = options?.formatOptionLabel
        ? options.formatOptionLabel(col, val)
        : col.formatValue
          ? col.formatValue(val, locale)
          : val;
      const avatar = options?.resolveOptionAvatar?.(col, val, label);
      return {
        value: val,
        label,
        count: counts.get(val) ?? 0,
        ...(avatar ? { avatar } : {}),
      };
    });

    const orgNodes = col.orgFieldGroup?.nodes
      ? col.orgFieldGroup.nodes.map((n) => ({
          ...n,
          label: isZh
            ? (n.labelZh ?? n.label ?? n.labelEn ?? n.id)
            : locale
              ? (n.labelEn ?? n.label ?? n.labelZh ?? n.id)
              : n.label,
        }))
      : undefined;

    return {
      id: col.id,
      label: getLocalizedColumnLabel(col, locale),
      kind,
      ...(col.sensitive !== undefined ? { mask: col.sensitive } : {}),
      options: fieldOptions,
      ...(col.orgFieldGroup !== undefined ? { orgFieldGroup: col.orgFieldGroup } : {}),
      ...(orgNodes !== undefined ? { orgNodes } : {}),
    };
  });
}
