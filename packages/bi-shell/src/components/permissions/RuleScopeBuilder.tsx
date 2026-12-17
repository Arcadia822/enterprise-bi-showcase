import { useMemo, useState } from 'react';
import { ChevronDown, FolderPlus, Plus, Trash2, Users, X } from 'lucide-react';
import {
  PLATFORM_ADMIN_ROLE_ID,
  type DomainPermissionsCatalog,
  type OrgDirectorySnapshot,
  type PermissionRoleDefinition,
  type RuleScopeCombinator,
  type RuleScopeCondition,
  type RuleScopeDimension,
  type RuleScopeGroup,
  type RuleScopeOperator,
  type UserRoleAssignmentsMap,
} from '@local-bi/contracts';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { IconButton } from '@local-bi/ui-kit/arc/icon-button';
import { OrgTreePicker } from '@local-bi/ui-kit/arc/org-tree-picker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { Select } from '@local-bi/ui-kit/arc/select/select.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import {
  EnumMultiSelectMenu,
  type EnumMultiSelectOption,
} from '../workbench/EnumMultiSelectMenu.tsx';
import {
  addSubjectTokens,
  isAssignedPlatformAdminMember,
} from './org-tree-utils.ts';
import type { UnifiedPermissionMember } from './policy-rules-utils.ts';
import {
  MAX_SCOPE_GROUP_DEPTH,
  buildScopeOrgTreeNodes,
  countMatchedAuthorizedMembers,
  getSortedScopeRoles,
  type ScopeOrgTreeNode,
} from './rule-studio-utils.ts';
import styles from './RuleScopeBuilder.module.css';

export interface RuleScopeBuilderProps {
  readonly scope: RuleScopeGroup;
  readonly roles: readonly PermissionRoleDefinition[];
  readonly userRoleAssignments: UserRoleAssignmentsMap;
  readonly members: readonly UnifiedPermissionMember[];
  readonly allMembers?: readonly UnifiedPermissionMember[];
  readonly authorizedMembers: readonly UnifiedPermissionMember[];
  readonly catalog: DomainPermissionsCatalog;
  readonly orgSnapshot: OrgDirectorySnapshot | null;
  readonly foldSameLabelParentChild?: boolean;
  readonly onChange: (
    nextOrUpdater: RuleScopeGroup | ((prev: RuleScopeGroup) => RuleScopeGroup),
  ) => void;
}

interface ScopeValuePickerProps {
  readonly path: string;
  readonly dimension: RuleScopeDimension;
  readonly values: readonly string[];
  readonly sortedRoles: readonly {
    readonly id: string;
    readonly name: string;
    readonly isBuiltin: boolean;
  }[];
  readonly members: readonly UnifiedPermissionMember[];
  readonly allMembers: readonly UnifiedPermissionMember[];
  readonly orgTreeNodes: readonly ScopeOrgTreeNode[];
  readonly onChange: (
    nextOrUpdater: string[] | ((prev: readonly string[]) => string[]),
  ) => void;
}

function ScopeValuePicker({
  path,
  dimension,
  values,
  sortedRoles,
  members,
  allMembers,
  orgTreeNodes,
  onChange,
}: ScopeValuePickerProps) {
  const { copy, privacyMask, maskName } = usePermissionsI18n();
  const ts = copy.ruleStudio.scope;
  const tr = copy.rolesTab;
  const ta = copy.allowlist;

  const [open, setOpen] = useState(false);

  const selectedSet = useMemo(() => new Set(values), [values]);

  const toggleValue = (val: string, checked: boolean) => {
    onChange((prevValues) => {
      const next = new Set(prevValues);
      if (checked) {
        next.add(val);
      } else {
        next.delete(val);
      }
      return Array.from(next);
    });
  };

  const handleToggleUser = (userId: string, checked: boolean) => {
    if (checked) {
      toggleValue(userId, true);
      return;
    }
    const member = allMembers.find(
      (item) => item.userId === userId || item.candidateKeys.includes(userId),
    );
    onChange((prevValues) => {
      const toRemove = new Set(
        member ? [member.userId, ...member.candidateKeys] : [userId],
      );
      return prevValues.filter((v) => !toRemove.has(v));
    });
  };

  const roleMenuOptions = useMemo<readonly EnumMultiSelectOption[]>(
    () =>
      sortedRoles.map((role) => ({
        value: role.id,
        label: role.name,
        description: role.isBuiltin ? tr.builtinBadge : undefined,
      })),
    [sortedRoles, tr.builtinBadge],
  );

  const userMenuOptions = useMemo<readonly EnumMultiSelectOption[]>(
    () =>
      members.map((member) => ({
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
      })),
    [maskName, members, ta.unassignedOrg],
  );

  const normalizedUserSelectedValues = useMemo(() => {
    if (dimension !== 'user') return values;
    const resolved = new Set(values);
    for (const member of members) {
      if (
        selectedSet.has(member.userId) ||
        member.candidateKeys.some((k) => selectedSet.has(k))
      ) {
        resolved.add(member.userId);
      }
    }
    return Array.from(resolved);
  }, [dimension, members, selectedSet, values]);

  const resolveChipLabel = (val: string): string => {
    if (dimension === 'role') {
      return sortedRoles.find((r) => r.id === val)?.name ?? val;
    }
    if (dimension === 'user') {
      const m = allMembers.find((item) => item.userId === val || item.candidateKeys.includes(val));
      return m ? maskName(m.displayName) : maskName(val);
    }
    return orgTreeNodes.find((o) => o.id === val)?.fullLabel ?? val;
  };

  const placeholder =
    dimension === 'role'
      ? ts.selectRolesPlaceholder
      : dimension === 'user'
        ? ts.selectUsersPlaceholder
        : ts.selectOrgsPlaceholder;

  return (
    <div className={styles.valuePickerCell} data-testid={`scope-values-${path}`}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={styles.valuePickerTrigger}
            data-testid={`scope-values-trigger-${path}`}
            aria-expanded={open}
          >
            {values.length === 0 ? (
              <span className={styles.valuePlaceholder}>{placeholder}</span>
            ) : (
              <span className={styles.selectedChipsWrap}>
                {values.slice(0, 3).map((val) => (
                  <span key={val} className={styles.selectedChip}>
                    <span className={styles.selectedChipText}>{resolveChipLabel(val)}</span>
                    <span
                      role="button"
                      tabIndex={0}
                      className={styles.selectedChipRemove}
                      aria-label={ts.removeConditionLabel}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleValue(val, false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleValue(val, false);
                        }
                      }}
                    >
                      <X size={11} strokeWidth={2} aria-hidden="true" />
                    </span>
                  </span>
                ))}
                {values.length > 3 && (
                  <span className={styles.extraCountChip}>{`+${values.length - 3}`}</span>
                )}
              </span>
            )}
            <ChevronDown size={14} strokeWidth={1.75} className={styles.chevronIcon} aria-hidden="true" />
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="start"
          className={styles.valuePopoverContent}
          data-testid={`scope-values-popover-${path}`}
        >
          {dimension === 'role' && (
            <EnumMultiSelectMenu
              options={roleMenuOptions}
              selectedValues={values}
              onToggle={toggleValue}
              ariaLabel={ts.dimRole}
              searchThreshold={8}
              searchPlaceholder={ts.selectRolesPlaceholder}
              optionTestIdPrefix={`scope-val-opt-${path}`}
              scrollClassName={styles.popoverListScroll}
            />
          )}

          {dimension === 'user' && (
            <EnumMultiSelectMenu
              options={userMenuOptions}
              selectedValues={normalizedUserSelectedValues}
              onToggle={handleToggleUser}
              ariaLabel={ts.dimUser}
              masked={privacyMask}
              searchThreshold={0}
              searchPlaceholder={ts.searchUsersPlaceholder}
              emptyText={ts.noUsersMatch}
              optionTestIdPrefix={`scope-val-opt-${path}`}
              scrollClassName={styles.popoverListScroll}
            />
          )}

          {dimension === 'org_unit' && (
            <OrgTreePicker
              nodes={orgTreeNodes}
              selectedIds={values}
              onToggle={toggleValue}
              searchable
              searchThreshold={0}
              searchPlaceholder={ts.searchOrgsPlaceholder}
              emptyText={ts.noOrgsMatch}
              ariaLabel={ts.dimOrgUnit}
              optionTestIdPrefix={`scope-val-opt-${path}`}
              expandTestIdPrefix={`scope-org-expand-${path}`}
              testId={`scope-org-tree-${path}`}
              scrollClassName={styles.popoverListScroll}
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

interface ScopeGroupNodeProps {
  readonly group: RuleScopeGroup;
  readonly groupPath: string;
  readonly depth: number;
  readonly sortedRoles: readonly {
    readonly id: string;
    readonly name: string;
    readonly isBuiltin: boolean;
  }[];
  readonly members: readonly UnifiedPermissionMember[];
  readonly allMembers: readonly UnifiedPermissionMember[];
  readonly orgTreeNodes: readonly ScopeOrgTreeNode[];
  readonly onChange: (
    nextOrUpdater: RuleScopeGroup | ((prev: RuleScopeGroup) => RuleScopeGroup),
  ) => void;
  readonly onRemoveGroup?: () => void;
}

function ScopeGroupNode({
  group,
  groupPath,
  depth,
  sortedRoles,
  members,
  allMembers,
  orgTreeNodes,
  onChange,
  onRemoveGroup,
}: ScopeGroupNodeProps) {
  const { copy } = usePermissionsI18n();
  const ts = copy.ruleStudio.scope;

  const isRoot = depth === 1;
  const canNestMore = depth < MAX_SCOPE_GROUP_DEPTH;
  const conditions = group.conditions ?? [];
  const subGroups = group.groups ?? [];

  const setCombinator = (combinator: RuleScopeCombinator) => {
    onChange((prev) => ({ ...prev, combinator }));
  };

  const handleAddCondition = () => {
    onChange((prev) => ({
      ...prev,
      conditions: [
        ...(prev.conditions ?? []),
        { dimension: 'role', operator: 'in', values: [] },
      ],
    }));
  };

  const handleAddNestedGroup = () => {
    if (!canNestMore) return;
    onChange((prev) => {
      const childCombinator: RuleScopeCombinator = prev.combinator === 'and' ? 'or' : 'and';
      return {
        ...prev,
        groups: [
          ...(prev.groups ?? []),
          {
            combinator: childCombinator,
            conditions: [{ dimension: 'org_unit', operator: 'in', values: [] }],
            groups: [],
          },
        ],
      };
    });
  };

  const handleUpdateCondition = (
    idx: number,
    updater: (prev: RuleScopeCondition) => RuleScopeCondition,
  ) => {
    onChange((prev) => ({
      ...prev,
      conditions: (prev.conditions ?? []).map((c, i) => (i === idx ? updater(c) : c)),
    }));
  };

  const handleRemoveCondition = (idx: number) => {
    onChange((prev) => ({
      ...prev,
      conditions: (prev.conditions ?? []).filter((_, i) => i !== idx),
    }));
  };

  const handleUpdateSubGroup = (
    gIdx: number,
    nextOrUpdater: RuleScopeGroup | ((prev: RuleScopeGroup) => RuleScopeGroup),
  ) => {
    onChange((prev) => ({
      ...prev,
      groups: (prev.groups ?? []).map((g, i) =>
        i === gIdx ? (typeof nextOrUpdater === 'function' ? nextOrUpdater(g) : nextOrUpdater) : g,
      ),
    }));
  };

  const handleRemoveSubGroup = (gIdx: number) => {
    onChange((prev) => ({
      ...prev,
      groups: (prev.groups ?? []).filter((_, i) => i !== gIdx),
    }));
  };

  const combinatorTestId = isRoot
    ? 'scope-root-combinator'
    : `scope-combinator-${groupPath}`;

  const dimensionOptions: { value: RuleScopeDimension; label: string }[] = [
    { value: 'role', label: ts.dimRole },
    { value: 'user', label: ts.dimUser },
    { value: 'org_unit', label: ts.dimOrgUnit },
  ];

  const operatorOptions: { value: RuleScopeOperator; label: string }[] = [
    { value: 'in', label: ts.opIn },
    { value: 'not_in', label: ts.opNotIn },
  ];

  return (
    <div
      className={isRoot ? styles.rootGroup : styles.nestedGroup}
      data-depth={depth}
      data-testid={isRoot ? 'scope-group-root' : `scope-group-${groupPath}`}
    >
      <div className={styles.groupBar}>
        <div className={styles.groupBarLeft}>
          {!isRoot && <span className={styles.nestedLabel}>{ts.groupPrefix}</span>}
          <SegmentedControl
            label={isRoot ? ts.title : ts.groupPrefix}
            testId={combinatorTestId}
            value={group.combinator}
            onValueChange={(next) => setCombinator(next as RuleScopeCombinator)}
            options={[
              {
                value: 'and',
                label: ts.combinatorAnd,
                testId: `${combinatorTestId}-and`,
              },
              {
                value: 'or',
                label: ts.combinatorOr,
                testId: `${combinatorTestId}-or`,
              },
            ]}
          />
        </div>

        {!isRoot && onRemoveGroup && (
          <IconButton
            variant="danger"
            size="sm"
            aria-label={ts.removeGroupLabel}
            title={ts.removeGroupLabel}
            data-testid={`scope-remove-group-${groupPath}`}
            onClick={onRemoveGroup}
          >
            <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
          </IconButton>
        )}
      </div>

      {conditions.length === 0 && subGroups.length === 0 ? (
        <div className={styles.emptyGroupPrompt}>{ts.emptyConditionsPrompt}</div>
      ) : (
        <div className={styles.itemsStack}>
          {conditions.map((cond, idx) => {
            const condPath = isRoot ? `${idx}` : `${groupPath}.${idx}`;
            const canRemoveCond = !isRoot || conditions.length + subGroups.length > 1;
            return (
              <div
                key={`cond-${condPath}`}
                className={styles.conditionRow}
                data-testid={`scope-condition-row-${condPath}`}
              >
                <div className={styles.selectCell} data-testid={`scope-dim-${condPath}`}>
                  <Select
                    label={ts.dimRole}
                    value={cond.dimension}
                    onValueChange={(nextDim) =>
                      handleUpdateCondition(idx, (prev) => ({
                        ...prev,
                        dimension: nextDim as RuleScopeDimension,
                        values: [],
                      }))
                    }
                    options={dimensionOptions}
                  />
                </div>

                <div className={styles.selectCell} data-testid={`scope-op-${condPath}`}>
                  <Select
                    label={ts.opIn}
                    value={cond.operator}
                    onValueChange={(nextOp) =>
                      handleUpdateCondition(idx, (prev) => ({
                        ...prev,
                        operator: nextOp === 'not_in' ? 'not_in' : 'in',
                      }))
                    }
                    options={operatorOptions}
                  />
                </div>

                <ScopeValuePicker
                  path={condPath}
                  dimension={cond.dimension}
                  values={cond.values}
                  sortedRoles={sortedRoles}
                  members={members}
                  allMembers={allMembers}
                  orgTreeNodes={orgTreeNodes}
                  onChange={(nextValuesOrUpdater) =>
                    handleUpdateCondition(idx, (prev) => ({
                      ...prev,
                      values:
                        typeof nextValuesOrUpdater === 'function'
                          ? nextValuesOrUpdater(prev.values)
                          : nextValuesOrUpdater,
                    }))
                  }
                />

                <div className={styles.rowActionCell}>
                  <IconButton
                    variant="danger"
                    size="sm"
                    disabled={!canRemoveCond}
                    aria-label={ts.removeConditionLabel}
                    title={ts.removeConditionLabel}
                    data-testid={`scope-remove-cond-${condPath}`}
                    onClick={() => handleRemoveCondition(idx)}
                  >
                    <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  </IconButton>
                </div>
              </div>
            );
          })}

          {subGroups.map((sub, gIdx) => {
            const nextPath = isRoot ? `g${gIdx}` : `${groupPath}.g${gIdx}`;
            return (
              <ScopeGroupNode
                key={`grp-${nextPath}`}
                group={sub}
                groupPath={nextPath}
                depth={depth + 1}
                sortedRoles={sortedRoles}
                members={members}
                allMembers={allMembers}
                orgTreeNodes={orgTreeNodes}
                onChange={(updated) => handleUpdateSubGroup(gIdx, updated)}
                onRemoveGroup={() => handleRemoveSubGroup(gIdx)}
              />
            );
          })}
        </div>
      )}

      <div className={styles.groupFooterActions}>
        <Button
          variant="secondary"
          size="sm"
          data-testid={
            isRoot ? 'scope-add-condition-btn' : `scope-add-condition-${groupPath}`
          }
          onClick={handleAddCondition}
        >
          <Plus size={13} strokeWidth={2} aria-hidden="true" />
          <span>{ts.addConditionBtn}</span>
        </Button>

        {canNestMore && (
          <Button
            variant="ghost"
            size="sm"
            data-testid={isRoot ? 'scope-add-group-btn' : `scope-add-group-${groupPath}`}
            onClick={handleAddNestedGroup}
          >
            <FolderPlus size={13} strokeWidth={1.85} aria-hidden="true" />
            <span>{ts.addGroupBtn}</span>
          </Button>
        )}
      </div>
    </div>
  );
}

export function RuleScopeBuilder({
  scope,
  roles,
  userRoleAssignments,
  members,
  allMembers,
  authorizedMembers,
  catalog,
  orgSnapshot,
  foldSameLabelParentChild,
  onChange,
}: RuleScopeBuilderProps) {
  const { locale, copy } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const ts = copy.ruleStudio.scope;

  const sortedRoles = useMemo(() => getSortedScopeRoles(roles, isZh), [roles, isZh]);
  const orgTreeNodes = useMemo(
    () =>
      buildScopeOrgTreeNodes(catalog, orgSnapshot, isZh, {
        foldSameLabelParentChild,
      }),
    [catalog, orgSnapshot, isZh, foldSameLabelParentChild],
  );

  const orgAdminTokens = useMemo(() => {
    const tokens = new Set<string>();
    for (const user of orgSnapshot?.users ?? []) {
      const attrRoles = (user.attributes as Record<string, unknown> | undefined)?.roles;
      const hasAdminRole =
        (Array.isArray(user.roles) && user.roles.includes(PLATFORM_ADMIN_ROLE_ID)) ||
        (Array.isArray(attrRoles) && attrRoles.includes(PLATFORM_ADMIN_ROLE_ID));
      if (!hasAdminRole) continue;
      addSubjectTokens(tokens, user.userId);
      addSubjectTokens(tokens, user.externalSubjectId);
      const attrs = (user.attributes ?? {}) as Record<string, unknown>;
      if (typeof attrs.openId === 'string') addSubjectTokens(tokens, attrs.openId);
      if (typeof attrs.open_id === 'string') addSubjectTokens(tokens, attrs.open_id);
      if (typeof attrs.unionId === 'string') addSubjectTokens(tokens, attrs.unionId);
      if (typeof attrs.union_id === 'string') addSubjectTokens(tokens, attrs.union_id);
    }
    return tokens;
  }, [orgSnapshot]);

  const isExcludedAdminMember = useMemo(() => {
    return (member: UnifiedPermissionMember): boolean => {
      if (isAssignedPlatformAdminMember(member, userRoleAssignments)) {
        return true;
      }
      if (orgAdminTokens.size > 0) {
        const candidateTokens = new Set<string>();
        addSubjectTokens(candidateTokens, member.userId);
        for (const key of member.candidateKeys) {
          addSubjectTokens(candidateTokens, key);
        }
        for (const tok of candidateTokens) {
          if (orgAdminTokens.has(tok)) {
            return true;
          }
        }
      }
      return false;
    };
  }, [orgAdminTokens, userRoleAssignments]);

  const selectableMembers = useMemo(
    () => members.filter((member) => !isExcludedAdminMember(member)),
    [members, isExcludedAdminMember],
  );

  const selectableAuthorizedMembers = useMemo(
    () => authorizedMembers.filter((member) => !isExcludedAdminMember(member)),
    [authorizedMembers, isExcludedAdminMember],
  );

  const matchedCount = useMemo(
    () =>
      countMatchedAuthorizedMembers(scope, selectableAuthorizedMembers, {
        roles,
        userRoleAssignments,
        catalog,
        orgSnapshot,
      }),
    [scope, selectableAuthorizedMembers, roles, userRoleAssignments, catalog, orgSnapshot],
  );

  const totalAuthorized = selectableAuthorizedMembers.length;

  return (
    <div className={styles.root} data-testid="rule-scope-builder">
      <div className={styles.header}>
        <h4 className={styles.title}>{ts.title}</h4>

        <div
          className={styles.matchedPreview}
          data-testid="scope-matched-preview"
          data-matched-count={matchedCount}
          data-total-authorized={totalAuthorized}
        >
          <Users size={14} strokeWidth={1.85} aria-hidden="true" />
          <span>{ts.matchedPreviewPrefix}</span>
          <span className={styles.matchedCountNum}>
            {`${matchedCount} / ${totalAuthorized}${ts.matchedPreviewUnit ? ` ${ts.matchedPreviewUnit}` : ''}`}
          </span>
        </div>
      </div>

      <ScopeGroupNode
        group={scope}
        groupPath="root"
        depth={1}
        sortedRoles={sortedRoles}
        members={selectableMembers}
        allMembers={allMembers ?? members}
        orgTreeNodes={orgTreeNodes}
        onChange={onChange}
      />
    </div>
  );
}

export default RuleScopeBuilder;
