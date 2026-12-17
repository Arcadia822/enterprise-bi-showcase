"use client";

import { useCallback, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { ScrollArea } from "../scroll-area";
import { SearchField } from "../search-field/search-field";
import styles from "./org-tree-picker.module.css";

export interface OrgTreeNode {
  readonly id: string;
  readonly label: string;
  readonly fullLabel?: string;
  readonly parentId?: string | null;
  readonly level?: number;
  readonly searchText?: string;
  readonly badge?: string;
  readonly disabled?: boolean;
}

export type OrgTreePickerMode = "multiple" | "single";

export interface OrgTreePickerProps {
  readonly nodes: readonly OrgTreeNode[];
  readonly selectedIds: readonly string[];
  readonly onToggle?: (id: string, nextChecked: boolean) => void;
  readonly onSelectionChange?: (nextIds: string[]) => void;
  readonly mode?: OrgTreePickerMode;
  readonly searchable?: boolean;
  readonly searchThreshold?: number;
  readonly searchPlaceholder?: string;
  readonly emptyText?: string;
  readonly ariaLabel?: string;
  readonly disabled?: boolean;
  readonly defaultExpandAll?: boolean;
  readonly optionTestIdPrefix?: string;
  readonly expandTestIdPrefix?: string;
  readonly scrollClassName?: string;
  readonly className?: string;
  readonly testId?: string;
}

export interface OrgTreeHierarchyNode {
  readonly node: OrgTreeNode;
  readonly id: string;
  readonly depth: number;
  readonly parentId: string | null;
  readonly ancestorIds: readonly string[];
  readonly children: readonly OrgTreeHierarchyNode[];
}

export interface OrgTreeHierarchy {
  readonly roots: readonly OrgTreeHierarchyNode[];
  readonly flatNodes: readonly OrgTreeHierarchyNode[];
  readonly nodeById: ReadonlyMap<string, OrgTreeHierarchyNode>;
}

export function buildOrgTreeHierarchy(nodes: readonly OrgTreeNode[]): OrgTreeHierarchy {
  const uniqueNodes: OrgTreeNode[] = [];
  const inputIndexById = new Map<string, number>();

  for (const node of nodes) {
    if (!node.id || inputIndexById.has(node.id)) continue;
    inputIndexById.set(node.id, uniqueNodes.length);
    uniqueNodes.push(node);
  }

  const parentOf = new Map<string, string | null>();
  for (const node of uniqueNodes) {
    const rawParent = typeof node.parentId === "string" ? node.parentId.trim() : "";
    if (!rawParent || rawParent === node.id || !inputIndexById.has(rawParent)) {
      parentOf.set(node.id, null);
    } else {
      parentOf.set(node.id, rawParent);
    }
  }

  // Break any cycle deterministically by promoting the earliest input-order node in the cycle to a root.
  const resolved = new Set<string>();
  for (const node of uniqueNodes) {
    if (resolved.has(node.id)) continue;

    const walkPath: string[] = [];
    const walkIndex = new Map<string, number>();
    let current: string | null = node.id;

    while (current !== null && !resolved.has(current)) {
      const seenAt = walkIndex.get(current);
      if (seenAt !== undefined) {
        const cycleSlice = walkPath.slice(seenAt);
        let breakId = cycleSlice[0]!;
        let minIdx = inputIndexById.get(breakId) ?? Number.MAX_SAFE_INTEGER;
        for (let i = 1; i < cycleSlice.length; i += 1) {
          const candidateId = cycleSlice[i]!;
          const candidateIdx = inputIndexById.get(candidateId) ?? Number.MAX_SAFE_INTEGER;
          if (candidateIdx < minIdx) {
            minIdx = candidateIdx;
            breakId = candidateId;
          }
        }
        parentOf.set(breakId, null);
        break;
      }

      walkIndex.set(current, walkPath.length);
      walkPath.push(current);
      current = parentOf.get(current) ?? null;
    }

    for (const visitedId of walkPath) {
      resolved.add(visitedId);
    }
  }

  const childrenByParent = new Map<string | null, OrgTreeNode[]>();
  for (const node of uniqueNodes) {
    const resolvedParentId = parentOf.get(node.id) ?? null;
    const siblings = childrenByParent.get(resolvedParentId);
    if (siblings) {
      siblings.push(node);
    } else {
      childrenByParent.set(resolvedParentId, [node]);
    }
  }

  const flatNodes: OrgTreeHierarchyNode[] = [];
  const nodeById = new Map<string, OrgTreeHierarchyNode>();

  function buildSubtree(
    node: OrgTreeNode,
    depth: number,
    parentId: string | null,
    ancestorIds: readonly string[],
  ): OrgTreeHierarchyNode {
    const childSource = childrenByParent.get(node.id) ?? [];
    const nextAncestors = [...ancestorIds, node.id];
    const children: OrgTreeHierarchyNode[] = [];

    const entry: OrgTreeHierarchyNode = {
      node,
      id: node.id,
      depth,
      parentId,
      ancestorIds,
      children,
    };

    flatNodes.push(entry);
    nodeById.set(node.id, entry);

    for (const childNode of childSource) {
      children.push(buildSubtree(childNode, depth + 1, node.id, nextAncestors));
    }

    return entry;
  }

  const rootSource = childrenByParent.get(null) ?? [];
  const roots = rootSource.map((rootNode) => buildSubtree(rootNode, 0, null, []));

  return {
    roots,
    flatNodes,
    nodeById,
  };
}

function matchesSearchQuery(node: OrgTreeNode, normalizedQuery: string): boolean {
  if (node.label.toLowerCase().includes(normalizedQuery)) return true;
  if (node.fullLabel && node.fullLabel.toLowerCase().includes(normalizedQuery)) return true;
  if (node.id.toLowerCase().includes(normalizedQuery)) return true;
  if (node.searchText && node.searchText.toLowerCase().includes(normalizedQuery)) return true;
  return false;
}

interface VisibleTreeRow {
  readonly item: OrgTreeHierarchyNode;
  readonly hasVisibleChildren: boolean;
  readonly isExpanded: boolean;
}

export function OrgTreePicker({
  nodes,
  selectedIds,
  onToggle,
  onSelectionChange,
  mode = "multiple",
  searchable,
  searchThreshold,
  searchPlaceholder = "Search…",
  emptyText = "No matches",
  ariaLabel = "Organization tree",
  disabled = false,
  defaultExpandAll = true,
  optionTestIdPrefix,
  expandTestIdPrefix,
  scrollClassName,
  className,
  testId,
}: OrgTreePickerProps) {
  const [query, setQuery] = useState("");
  const [manualExpandState, setManualExpandState] = useState<Record<string, boolean>>({});
  const [searchExpandOverrides, setSearchExpandOverrides] = useState<Record<string, boolean>>({});

  const hierarchy = useMemo(() => buildOrgTreeHierarchy(nodes), [nodes]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const effectiveThreshold = searchThreshold ?? 6;
  const showSearch =
    searchable === false
      ? false
      : searchable === true && searchThreshold === undefined
        ? true
        : nodes.length > effectiveThreshold;

  const normalizedQuery = query.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const searchFilter = useMemo(() => {
    if (!isSearching) {
      return null;
    }

    const visibleIds = new Set<string>();
    const autoExpandedIds = new Set<string>();

    for (const item of hierarchy.flatNodes) {
      if (matchesSearchQuery(item.node, normalizedQuery)) {
        visibleIds.add(item.id);
        for (const ancestorId of item.ancestorIds) {
          visibleIds.add(ancestorId);
          autoExpandedIds.add(ancestorId);
        }
      }
    }

    return { visibleIds, autoExpandedIds };
  }, [hierarchy.flatNodes, isSearching, normalizedQuery]);

  const visibleRows = useMemo<readonly VisibleTreeRow[]>(() => {
    const rows: VisibleTreeRow[] = [];

    function visit(item: OrgTreeHierarchyNode) {
      if (searchFilter && !searchFilter.visibleIds.has(item.id)) {
        return;
      }

      const visibleChildren = searchFilter
        ? item.children.filter((child) => searchFilter.visibleIds.has(child.id))
        : item.children;

      const hasVisibleChildren = visibleChildren.length > 0;
      const isExpanded = !hasVisibleChildren
        ? false
        : searchFilter
          ? (searchExpandOverrides[item.id] ?? searchFilter.autoExpandedIds.has(item.id))
          : (manualExpandState[item.id] ?? defaultExpandAll);

      rows.push({
        item,
        hasVisibleChildren,
        isExpanded,
      });

      if (hasVisibleChildren && isExpanded) {
        for (const child of visibleChildren) {
          visit(child);
        }
      }
    }

    for (const root of hierarchy.roots) {
      visit(root);
    }

    return rows;
  }, [
    defaultExpandAll,
    hierarchy.roots,
    manualExpandState,
    searchExpandOverrides,
    searchFilter,
  ]);

  const handleQueryChange = useCallback((nextValue: string) => {
    setQuery(nextValue);
    setSearchExpandOverrides({});
  }, []);

  const handleToggleExpand = useCallback(
    (nodeId: string, currentlyExpanded: boolean) => {
      const nextExpanded = !currentlyExpanded;
      if (isSearching) {
        setSearchExpandOverrides((prev) => ({ ...prev, [nodeId]: nextExpanded }));
      } else {
        setManualExpandState((prev) => ({ ...prev, [nodeId]: nextExpanded }));
      }
    },
    [isSearching],
  );

  const handleSelect = useCallback(
    (nodeId: string, currentlyChecked: boolean) => {
      const nextChecked = !currentlyChecked;
      let nextIds: string[];

      if (mode === "single") {
        nextIds = nextChecked ? [nodeId] : [];
      } else if (nextChecked) {
        nextIds = selectedSet.has(nodeId) ? [...selectedIds] : [...selectedIds, nodeId];
      } else {
        nextIds = selectedIds.filter((id) => id !== nodeId);
      }

      onToggle?.(nodeId, nextChecked);
      onSelectionChange?.(nextIds);
    },
    [mode, onSelectionChange, onToggle, selectedIds, selectedSet],
  );

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-testid={testId}
      data-org-tree-picker="true"
    >
      {showSearch ? (
        <div className={styles.searchWrap}>
          <SearchField
            label={searchPlaceholder}
            name="org-tree-picker-search"
            spellCheck={false}
            value={query}
            onValueChange={handleQueryChange}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
        </div>
      ) : null}

      {visibleRows.length === 0 ? (
        <p className={styles.emptyText}>{emptyText}</p>
      ) : (
        <ScrollArea
          axis="vertical"
          className={[styles.treeScroll, scrollClassName].filter(Boolean).join(" ")}
        >
          <div className={styles.treeList} role="group" aria-label={ariaLabel}>
            {visibleRows.map(({ item, hasVisibleChildren, isExpanded }) => {
              const { node } = item;
              const checked = selectedSet.has(node.id);
              const isItemDisabled = Boolean(disabled || node.disabled);
              const rowStyle = { "--org-tree-depth": item.depth } as CSSProperties;

              return (
                <div
                  key={node.id}
                  className={styles.row}
                  style={rowStyle}
                  data-active={checked ? "true" : undefined}
                  data-disabled={isItemDisabled ? "true" : undefined}
                  data-depth={item.depth}
                  onClick={(event) => {
                    if (isItemDisabled) return;
                    if (event.target instanceof Element && event.target.closest("button")) {
                      return;
                    }
                    handleSelect(node.id, checked);
                  }}
                >
                  {hasVisibleChildren ? (
                    <button
                      type="button"
                      className={styles.chevronButton}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? `Collapse ${node.label}` : `Expand ${node.label}`}
                      data-testid={
                        expandTestIdPrefix
                          ? `${expandTestIdPrefix}-${node.id}`
                          : `org-tree-toggle-${node.id}`
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        handleToggleExpand(node.id, isExpanded);
                      }}
                    >
                      {isExpanded ? (
                        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <span className={styles.chevronSpacer} aria-hidden="true" />
                  )}

                  <button
                    type="button"
                    role={mode === "single" ? "menuitemradio" : "menuitemcheckbox"}
                    aria-checked={checked}
                    disabled={isItemDisabled}
                    className={styles.selectButton}
                    data-org-node={node.id}
                    data-active={checked ? "true" : undefined}
                    data-disabled={isItemDisabled ? "true" : undefined}
                    data-testid={
                      optionTestIdPrefix ? `${optionTestIdPrefix}-${node.id}` : undefined
                    }
                    title={
                      node.fullLabel && node.fullLabel !== node.label ? node.fullLabel : undefined
                    }
                    onClick={() => {
                      if (isItemDisabled) return;
                      handleSelect(node.id, checked);
                    }}
                  >
                    <span
                      className={
                        mode === "single" ? styles.radioIndicator : styles.checkboxIndicator
                      }
                      data-checked={checked ? "true" : undefined}
                      aria-hidden="true"
                    >
                      {mode === "single" ? (
                        checked ? (
                          <span className={styles.radioDot} />
                        ) : null
                      ) : checked ? (
                        <Check size={11} strokeWidth={2.5} />
                      ) : null}
                    </span>
                    <span className={styles.label}>{node.label}</span>
                    {node.badge ? <span className={styles.badge}>{node.badge}</span> : null}
                  </button>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      )}
    </div>
  );
}

export default OrgTreePicker;
