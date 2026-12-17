import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  ChevronDown,
  Loader2,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_FALLBACK_ROLE_ID,
  PLATFORM_ADMIN_ROLE_ID,
  type PermissionRoleDefinition,
  type UserRoleAssignmentsMap,
} from '@local-bi/contracts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Checkbox } from '@local-bi/ui-kit/arc/checkbox/checkbox.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { Popover, PopoverContent, PopoverTrigger } from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { resolveFilterBarLabels } from '../workbench/FilterBar.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import {
  EnumMultiSelectMenu,
  enumMultiSelectMenuStyles,
  type EnumMultiSelectOption,
} from '../workbench/EnumMultiSelectMenu.tsx';
import { FloatingTableBatchBar } from '../workbench/FloatingTableBatchBar.tsx';
import { expandLookupKeys } from './policy-rules-utils.ts';
import {
  computeBatchSelectionTargets,
  filterAuthorizedMembers,
  resolveMemberRoleIds,
  sortAuthorizedMembers,
  type AuthorizedDeptChipItem,
  type AuthorizedFlatMemberRow,
  type AuthorizedFlatTableModel,
  type AuthorizedTableSortKey,
  type AuthorizedTableSortState,
} from './authorized-members-table-utils.ts';
import { isCustomAssignableRole } from './policy-rules-utils.ts';
import styles from './AuthorizedMembersTable.module.css';

const MAX_VISIBLE_ROLE_BADGES = 2;

export interface AuthorizedMembersTableProps {
  readonly model: AuthorizedFlatTableModel;
  readonly roles: readonly PermissionRoleDefinition[];
  readonly userRoleAssignments: UserRoleAssignmentsMap;
  readonly currentAdminUserId?: string;
  readonly savingAllowlist: boolean;
  readonly savingRoleUserId: string | null;
  readonly batchSavingRoles: boolean;
  readonly onOpenAddLoginAuth: () => void;
  readonly onRequestRemoveDept: (dept: AuthorizedDeptChipItem) => void;
  readonly onRequestRemoveMember: (member: AuthorizedFlatMemberRow) => void;
  readonly onRequestBatchRemoveMembers: (
    eligibleMembers: readonly AuthorizedFlatMemberRow[],
    skippedCount: number,
  ) => void;
  readonly onSaveMemberRoles: (
    userId: string,
    roleIds: readonly string[],
  ) => Promise<{ readonly ok: boolean; readonly error?: string }>;
  readonly onBatchSaveRoles: (
    eligibleMembers: readonly AuthorizedFlatMemberRow[],
    roleIds: readonly string[],
  ) => Promise<{ readonly ok: boolean; readonly error?: string }>;
}

export function AuthorizedMembersTable({
  model,
  roles,
  userRoleAssignments,
  currentAdminUserId,
  savingAllowlist,
  savingRoleUserId,
  batchSavingRoles,
  onOpenAddLoginAuth,
  onRequestRemoveDept,
  onRequestRemoveMember,
  onRequestBatchRemoveMembers,
  onSaveMemberRoles,
  onBatchSaveRoles,
}: AuthorizedMembersTableProps) {
  const { locale, copy, privacyMask, maskName } = usePermissionsI18n();
  const ta = copy.allowlist;
  const filterLabels = resolveFilterBarLabels(locale);
  const isZh = locale === 'zh';

  const [searchQuery, setSearchQuery] = useState('');
  const [sortState, setSortState] = useState<AuthorizedTableSortState | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const anchorUserIdRef = useRef<string | null>(null);
  const shiftKeyPendingRef = useRef(false);

  const [openRolePopoverUserId, setOpenRolePopoverUserId] = useState<string | null>(null);
  const [inlineRoleError, setInlineRoleError] = useState<{
    readonly userId: string;
    readonly message: string;
  } | null>(null);

  const [batchRolePopoverOpen, setBatchRolePopoverOpen] = useState(false);
  const [batchDraftRoleIds, setBatchDraftRoleIds] = useState<string[]>([]);
  const [batchRoleError, setBatchRoleError] = useState<string | null>(null);

  const customRoles = useMemo(
    () =>
      roles
        .filter((role) => isCustomAssignableRole(role))
        .sort((a, b) => a.name.localeCompare(b.name, isZh ? 'zh-CN' : 'en')),
    [roles, isZh],
  );

  const customRoleNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const role of customRoles) {
      map.set(role.id, role.name);
    }
    return map;
  }, [customRoles]);

  const validCustomRoleIdSet = useMemo(
    () => new Set(customRoles.map((role) => role.id)),
    [customRoles],
  );

  const assignableRoleOptions = useMemo<EnumMultiSelectOption[]>(
    () => [
      {
        value: PLATFORM_ADMIN_ROLE_ID,
        label: ta.adminRoleBadge,
      },
      {
        value: DEFAULT_FALLBACK_ROLE_ID,
        label: ta.defaultRoleBadge,
      },
      ...customRoles.map((role) => ({
        value: role.id,
        label: role.name,
        description: role.description || undefined,
      })),
    ],
    [customRoles, ta.adminRoleBadge, ta.defaultRoleBadge],
  );

  const validMemberIdSet = useMemo(
    () => new Set(model.members.map((m) => m.userId)),
    [model.members],
  );

  const effectiveSelectedKeys = useMemo(
    () => selectedUserIds.filter((id) => validMemberIdSet.has(id)),
    [selectedUserIds, validMemberIdSet],
  );

  useEffect(() => {
    if (effectiveSelectedKeys.length !== selectedUserIds.length) {
      setSelectedUserIds(effectiveSelectedKeys);
    }
    if (anchorUserIdRef.current && !validMemberIdSet.has(anchorUserIdRef.current)) {
      anchorUserIdRef.current = null;
    }
  }, [effectiveSelectedKeys, selectedUserIds.length, validMemberIdSet]);

  const filteredMembers = useMemo(
    () =>
      filterAuthorizedMembers(model.members, searchQuery, {
        userRoleAssignments,
        roles,
        customRoleNameById,
        defaultRoleLabel: ta.defaultRoleBadge,
        noRoleLabel: ta.noRoleBadge,
        adminRoleLabel: ta.adminRoleBadge,
        deptInheritedLabel: ta.memberDeptDerivedBadge,
        unassignedOrgLabel: ta.unassignedOrg,
      }),
    [
      model.members,
      searchQuery,
      userRoleAssignments,
      roles,
      customRoleNameById,
      ta.defaultRoleBadge,
      ta.noRoleBadge,
      ta.adminRoleBadge,
      ta.memberDeptDerivedBadge,
      ta.unassignedOrg,
    ],
  );

  const sortedMembers = useMemo(
    () => sortAuthorizedMembers(filteredMembers, sortState, isZh ? 'zh' : 'en'),
    [filteredMembers, sortState, isZh],
  );

  const visibleRowKeys = useMemo(
    () => sortedMembers.map((m) => m.userId),
    [sortedMembers],
  );

  const selectedSet = useMemo(
    () => new Set(effectiveSelectedKeys),
    [effectiveSelectedKeys],
  );

  const visibleSelectedCount = useMemo(
    () => visibleRowKeys.filter((key) => selectedSet.has(key)).length,
    [visibleRowKeys, selectedSet],
  );

  const allVisibleSelected =
    visibleRowKeys.length > 0 && visibleSelectedCount === visibleRowKeys.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;
  const headerCheckedState: boolean | 'indeterminate' = allVisibleSelected
    ? true
    : someVisibleSelected
      ? 'indeterminate'
      : false;

  const batchTargets = useMemo(
    () => computeBatchSelectionTargets(model.members, effectiveSelectedKeys),
    [model.members, effectiveSelectedKeys],
  );

  useEffect(() => {
    if (
      openRolePopoverUserId !== null &&
      !visibleRowKeys.includes(openRolePopoverUserId) &&
      savingRoleUserId !== openRolePopoverUserId
    ) {
      setOpenRolePopoverUserId(null);
      setInlineRoleError((prev) => (prev?.userId === openRolePopoverUserId ? null : prev));
    }
  }, [openRolePopoverUserId, visibleRowKeys, savingRoleUserId]);

  useEffect(() => {
    if (
      batchRolePopoverOpen &&
      batchTargets.roleEligibleMembers.length === 0 &&
      !batchSavingRoles
    ) {
      setBatchRolePopoverOpen(false);
      setBatchDraftRoleIds([]);
      setBatchRoleError(null);
    }
  }, [batchRolePopoverOpen, batchTargets.roleEligibleMembers.length, batchSavingRoles]);

  const currentAdminKeySet = useMemo(() => {
    const keys = new Set<string>();
    if (currentAdminUserId) {
      for (const exp of expandLookupKeys(currentAdminUserId)) {
        keys.add(exp.toLowerCase());
      }
    }
    return keys;
  }, [currentAdminUserId]);

  const isMemberCurrentAdminSelf = (member: AuthorizedFlatMemberRow): boolean => {
    if (currentAdminKeySet.size === 0) return false;
    for (const raw of [member.userId, ...member.candidateIds]) {
      for (const exp of expandLookupKeys(raw)) {
        if (currentAdminKeySet.has(exp.toLowerCase())) {
          return true;
        }
      }
    }
    return false;
  };

  const batchIncludesCurrentAssignedAdmin = useMemo(
    () =>
      batchTargets.roleEligibleMembers.some(
        (member) =>
          isMemberCurrentAdminSelf(member) &&
          resolveMemberRoleIds(member, userRoleAssignments, roles).includes(
            PLATFORM_ADMIN_ROLE_ID,
          ),
      ),
    [batchTargets.roleEligibleMembers, currentAdminKeySet, userRoleAssignments, roles],
  );

  const batchAssignableRoleOptions = useMemo<EnumMultiSelectOption[]>(() => {
    if (!batchIncludesCurrentAssignedAdmin) {
      return assignableRoleOptions;
    }
    return assignableRoleOptions.map((opt) =>
      opt.value === PLATFORM_ADMIN_ROLE_ID && batchDraftRoleIds.includes(PLATFORM_ADMIN_ROLE_ID)
        ? { ...opt, disabled: true }
        : opt,
    );
  }, [assignableRoleOptions, batchDraftRoleIds, batchIncludesCurrentAssignedAdmin]);

  const isAnyMutationBusy =
    savingAllowlist || savingRoleUserId !== null || batchSavingRoles;

  const toggleSort = (key: AuthorizedTableSortKey) => {
    setSortState((prev) => {
      if (prev && prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };

  const handleToggleSelectAllVisible = () => {
    if (visibleRowKeys.length === 0) return;
    setSelectedUserIds((prev) => {
      const next = new Set(prev.filter((id) => validMemberIdSet.has(id)));
      if (allVisibleSelected) {
        for (const key of visibleRowKeys) {
          next.delete(key);
        }
      } else {
        for (const key of visibleRowKeys) {
          next.add(key);
        }
      }
      return Array.from(next);
    });
  };

  const toggleRowSelection = (userId: string, extendRange: boolean) => {
    const anchorKey = anchorUserIdRef.current;
    anchorUserIdRef.current = userId;
    setSelectedUserIds((prev) => {
      const next = new Set(prev.filter((id) => validMemberIdSet.has(id)));
      const targetChecked = !next.has(userId);
      const fromIdx = extendRange && anchorKey ? visibleRowKeys.indexOf(anchorKey) : -1;
      const toIdx = visibleRowKeys.indexOf(userId);

      if (fromIdx >= 0 && toIdx >= 0) {
        const start = Math.min(fromIdx, toIdx);
        const end = Math.max(fromIdx, toIdx);
        for (let i = start; i <= end; i += 1) {
          const key = visibleRowKeys[i]!;
          if (targetChecked) {
            next.add(key);
          } else {
            next.delete(key);
          }
        }
      } else if (targetChecked) {
        next.add(userId);
      } else {
        next.delete(userId);
      }
      return Array.from(next);
    });
  };

  const handleRowClick = (
    event: ReactMouseEvent<HTMLTableRowElement>,
    userId: string,
  ) => {
    const target = event.target as HTMLElement | null;
    // Ignore React demo events bubbling across Portals (e.g. Radix PopoverContent rendered in document.body)
    if (!target || !event.currentTarget.contains(target)) {
      return;
    }
    if (
      target.closest?.(
        'a, button, input, label, select, textarea, [role="checkbox"], [role="button"], [data-inline-interactive="true"]',
      )
    ) {
      return;
    }
    if (typeof window !== 'undefined' && window.getSelection?.()?.toString()) {
      return;
    }
    toggleRowSelection(userId, event.shiftKey === true);
  };

  const handleTableContainerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    const target = event.target as HTMLElement | null;
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') {
      if (target.getAttribute?.('data-testid') === 'authorized-members-search' && searchQuery) {
        event.preventDefault();
        setSearchQuery('');
      }
      return;
    }
    if (
      effectiveSelectedKeys.length > 0 &&
      openRolePopoverUserId === null &&
      !batchRolePopoverOpen
    ) {
      event.preventDefault();
      setSelectedUserIds([]);
      anchorUserIdRef.current = null;
    }
  };

  const handleInlineRoleToggle = async (
    member: AuthorizedFlatMemberRow,
    currentRoleIds: readonly string[],
    roleId: string,
    nextChecked: boolean,
  ) => {
    if (member.isSuperAdmin || isAnyMutationBusy) return;
    const set = new Set(currentRoleIds);
    if (nextChecked) {
      set.add(roleId);
    } else {
      set.delete(roleId);
    }
    const nextRoleIds = Array.from(set);
    setInlineRoleError(null);
    const result = await onSaveMemberRoles(member.userId, nextRoleIds);
    if (!result.ok) {
      setInlineRoleError({
        userId: member.userId,
        message: result.error || ta.memberRolesSaveFailedToast,
      });
    }
  };

  const toggleBatchDraftRole = (roleId: string, nextChecked: boolean) => {
    if (isAnyMutationBusy) return;
    setBatchDraftRoleIds((prev) => {
      const set = new Set(prev);
      if (nextChecked) {
        set.add(roleId);
      } else {
        set.delete(roleId);
      }
      return Array.from(set);
    });
    setBatchRoleError(null);
  };

  const handleBatchApplyRoles = async (roleIds: readonly string[]) => {
    if (batchTargets.roleEligibleMembers.length === 0 || isAnyMutationBusy) return;
    setBatchRoleError(null);
    const result = await onBatchSaveRoles(batchTargets.roleEligibleMembers, roleIds);
    if (result.ok) {
      setBatchRolePopoverOpen(false);
      setBatchDraftRoleIds([]);
    } else {
      setBatchRoleError(result.error || ta.memberRolesSaveFailedToast);
    }
  };

  const batchSelectionHint = useMemo(() => {
    const parts: string[] = [];
    if (batchTargets.skippedSuperAdmins.length > 0) {
      parts.push(
        isZh
          ? `含 ${batchTargets.skippedSuperAdmins.length} 名管理员（已跳过）`
          : `${batchTargets.skippedSuperAdmins.length} admin skipped`,
      );
    }
    if (batchTargets.skippedDeptOnlyMembers.length > 0) {
      parts.push(
        isZh
          ? `含 ${batchTargets.skippedDeptOnlyMembers.length} 名纯部门继承成员（不可移除直授）`
          : `${batchTargets.skippedDeptOnlyMembers.length} dept-inherited cannot be removed`,
      );
    }
    return parts.join(isZh ? '，' : ' · ');
  }, [
    batchTargets.skippedDeptOnlyMembers.length,
    batchTargets.skippedSuperAdmins.length,
    isZh,
  ]);

  const renderSortIcon = (key: AuthorizedTableSortKey) => {
    if (sortState?.key !== key) {
      return <ArrowUpDown size={13} strokeWidth={1.75} className={styles.sortIcon} aria-hidden="true" />;
    }
    return sortState.direction === 'asc' ? (
      <ArrowUp size={13} strokeWidth={2} className={styles.sortIcon} aria-hidden="true" />
    ) : (
      <ArrowDown size={13} strokeWidth={2} className={styles.sortIcon} aria-hidden="true" />
    );
  };

  const resolveRoleDisplayLabel = (roleId: string): string =>
    roleId === PLATFORM_ADMIN_ROLE_ID
      ? ta.adminRoleBadge
      : roleId === DEFAULT_FALLBACK_ROLE_ID
        ? ta.defaultRoleBadge
        : customRoleNameById.get(roleId) ?? roleId;

  const hasBatchBar = batchTargets.totalSelected > 0;

  return (
    <div
      className={styles.container}
      data-testid="authorized-members-section"
      onKeyDown={handleTableContainerKeyDown}
    >
      <div className={styles.topChrome}>
        <div className={styles.toolbarRow} data-testid="authorized-members-toolbar">
          <div className={styles.headerMeta}>
            <h3 className={styles.sectionTitle}>{ta.authorizedMembersTitle}</h3>
            <div className={styles.summaryMetrics}>
              {model.totalAuthorizedDepts > 0 && (
                <Badge size="sm" tone="neutral" data-testid="authorized-depts-count-badge">
                  {isZh
                    ? `${model.totalAuthorizedDepts} 个已授权整部门`
                    : `${model.totalAuthorizedDepts} depts`}
                </Badge>
              )}
              <Badge size="sm" tone="neutral" data-testid="authorized-members-count-badge">
                {isZh
                  ? `${model.totalAuthorizedMembers} 名可登录成员`
                  : `${model.totalAuthorizedMembers} members`}
              </Badge>
            </div>
          </div>

          <div className={styles.toolbarControls}>
            <div className={styles.searchWrap}>
              <Search size={14} strokeWidth={1.85} className={styles.searchIcon} aria-hidden="true" />
              <input
                type="search"
                className={styles.searchInput}
                data-testid="authorized-members-search"
                aria-label={ta.searchPlaceholder}
                placeholder={ta.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className={styles.searchClearBtn}
                  data-testid="authorized-members-search-clear"
                  aria-label={ta.searchClearLabel}
                  onClick={() => setSearchQuery('')}
                >
                  <X size={13} strokeWidth={1.85} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className={styles.toolbarRight}>
              <Button
                variant="primary"
                size="sm"
                data-testid="open-add-login-auth-modal"
                disabled={isAnyMutationBusy}
                onClick={onOpenAddLoginAuth}
              >
                <Plus size={15} strokeWidth={2} aria-hidden="true" />
                <span>{ta.addLoginAuthBtn}</span>
              </Button>
            </div>
          </div>
        </div>

        {model.authorizedDepts.length > 0 && (
          <div className={styles.deptStrip} data-testid="authorized-depts-strip">
            <span className={styles.deptStripLabel}>
              <Building2 size={13} strokeWidth={1.85} aria-hidden="true" />
              <span>{ta.authorizedDeptsLabel}</span>
            </span>
            <div className={styles.deptChipList}>
              {model.authorizedDepts.map((dept) => (
                <span
                  key={dept.deptId}
                  className={styles.deptChip}
                  data-testid={`authorized-dept-chip-${dept.deptId}`}
                >
                  <Building2
                    size={12}
                    strokeWidth={1.85}
                    className={styles.deptChipIcon}
                    aria-hidden="true"
                  />
                  <span className={styles.deptChipText} title={dept.fullPath}>
                    {dept.fullPath}
                  </span>
                  <button
                    type="button"
                    className={styles.deptChipRemoveBtn}
                    data-testid={`remove-authorized-dept-${dept.deptId}`}
                    aria-label={`${ta.removeGrant}: ${dept.fullPath || dept.name}`}
                    disabled={isAnyMutationBusy}
                    onClick={() => onRequestRemoveDept(dept)}
                  >
                    <X size={12} strokeWidth={2} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {model.members.length === 0 ? (
        <div className={styles.tableFrame} data-testid="authorized-members-table-empty">
          <div className={styles.emptyTableWrap}>
            <EmptyState
              icon={<Users size={22} strokeWidth={1.75} />}
              title={ta.authorizedEmptyTitle}
              description={ta.authorizedEmptyDesc}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isAnyMutationBusy}
                  onClick={onOpenAddLoginAuth}
                >
                  {ta.addLoginAuthBtn}
                </Button>
              }
            />
          </div>
        </div>
      ) : (
        <div className={styles.tableFrame} data-testid="authorized-members-table">
          <ScrollArea axis="both" className={styles.tableScroll}>
            <div
              className={
                hasBatchBar ? styles.tableScrollInnerWithBatch : styles.tableScrollInner
              }
              data-testid="authorized-table-scroll-inner"
              data-has-batch-buffer={hasBatchBar ? 'true' : undefined}
            >
              <table className={styles.table} role="table">
                <colgroup>
                  <col className={styles.colSelect} />
                  <col className={styles.colMember} />
                  <col className={styles.colOrg} />
                  <col className={styles.colRole} />
                  <col className={styles.colActions} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={styles.selectHeader}>
                      <span className={styles.checkboxCellWrap}>
                        <Checkbox
                          className={styles.tableCheckbox}
                          data-testid="select-all-members-checkbox"
                          aria-label={ta.selectAllLabel}
                          checked={headerCheckedState}
                          disabled={visibleRowKeys.length === 0}
                          onCheckedChange={() => handleToggleSelectAllVisible()}
                        />
                      </span>
                    </th>
                    <th
                      scope="col"
                      className={styles.sortableHeader}
                      aria-sort={
                        sortState?.key === 'member'
                          ? sortState.direction === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        className={styles.sortButton}
                        data-testid="sort-col-member"
                        data-sorted={sortState?.key === 'member' ? 'true' : undefined}
                        onClick={() => toggleSort('member')}
                      >
                        <span>{ta.colMember}</span>
                        {renderSortIcon('member')}
                      </button>
                    </th>
                    <th
                      scope="col"
                      className={styles.sortableHeader}
                      aria-sort={
                        sortState?.key === 'org'
                          ? sortState.direction === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        className={styles.sortButton}
                        data-testid="sort-col-org"
                        data-sorted={sortState?.key === 'org' ? 'true' : undefined}
                        onClick={() => toggleSort('org')}
                      >
                        <span>{ta.colOrg}</span>
                        {renderSortIcon('org')}
                      </button>
                    </th>
                    <th scope="col">{ta.colRole}</th>
                    <th scope="col" className={styles.actionsHeader}>
                      <span className={styles.actionsHeaderWrap}>{ta.colActions}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedMembers.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        <div className={styles.emptyTableWrap} data-testid="authorized-members-search-empty">
                          <EmptyState
                            icon={<Search size={20} strokeWidth={1.75} />}
                            title={ta.searchEmptyTitle}
                            description={ta.searchEmptyDesc}
                            action={
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setSearchQuery('')}
                              >
                                {ta.searchClearLabel}
                              </Button>
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  ) : (
                    sortedMembers.map((member) => {
                      const isSelected = selectedSet.has(member.userId);
                      const assignedRoleIds = resolveMemberRoleIds(
                        member,
                        userRoleAssignments,
                        roles,
                        validCustomRoleIdSet,
                      );
                      const visibleRoleIds = assignedRoleIds.slice(0, MAX_VISIBLE_ROLE_BADGES);
                      const overflowRoleCount = Math.max(
                        0,
                        assignedRoleIds.length - MAX_VISIBLE_ROLE_BADGES,
                      );
                      const roleSummaryTitle =
                        assignedRoleIds.length > 0
                          ? assignedRoleIds.map(resolveRoleDisplayLabel).join('、')
                          : ta.noRoleBadge;
                      const isSavingThisMember = savingRoleUserId === member.userId;
                      const isPopoverOpen = openRolePopoverUserId === member.userId;
                      const memberError =
                        inlineRoleError?.userId === member.userId ? inlineRoleError.message : null;
                      const maskedDisplay = maskName(member.displayName);

                      const isCurrentAdminSelf = isMemberCurrentAdminSelf(member);
                      const inlineRoleOptions: EnumMultiSelectOption[] =
                        isCurrentAdminSelf && assignedRoleIds.includes(PLATFORM_ADMIN_ROLE_ID)
                          ? assignableRoleOptions.map((opt) =>
                              opt.value === PLATFORM_ADMIN_ROLE_ID
                                ? { ...opt, disabled: true }
                                : opt,
                            )
                          : assignableRoleOptions;

                      return (
                        <tr
                          key={member.userId}
                          data-testid="authorized-member-row"
                          data-user-id={member.userId}
                          data-selected={isSelected ? 'true' : undefined}
                          data-super-admin={member.isSuperAdmin ? 'true' : undefined}
                          data-env-protected={member.isSuperAdmin ? 'true' : undefined}
                          data-assigned-admin={
                            !member.isSuperAdmin &&
                            assignedRoleIds.includes(PLATFORM_ADMIN_ROLE_ID)
                              ? 'true'
                              : undefined
                          }
                          data-dept-derived={member.isDeptDerived ? 'true' : undefined}
                          onClick={(e) => handleRowClick(e, member.userId)}
                          onMouseDown={(e) => {
                            if (e.shiftKey && e.currentTarget.contains(e.target as Node)) {
                              e.preventDefault();
                            }
                          }}
                        >
                          <td className={styles.selectCell}>
                            <span className={styles.checkboxCellWrap}>
                              <Checkbox
                                className={styles.tableCheckbox}
                                data-testid={`member-select-checkbox-${member.userId}`}
                                aria-label={`${ta.selectMemberLabel}: ${maskedDisplay}`}
                                checked={isSelected}
                                onPointerDown={(e) => {
                                  shiftKeyPendingRef.current = e.shiftKey === true;
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  shiftKeyPendingRef.current = e.shiftKey === true;
                                }}
                                onCheckedChange={() => {
                                  const extend = shiftKeyPendingRef.current;
                                  shiftKeyPendingRef.current = false;
                                  toggleRowSelection(member.userId, extend);
                                }}
                              />
                            </span>
                          </td>

                          <td>
                            <div className={styles.memberCell}>
                              <Avatar
                                name={member.displayName}
                                src={member.avatarUrl}
                                masked={privacyMask}
                                size="sm"
                              />
                              <div className={styles.memberCopy}>
                                <div className={styles.memberNameLine}>
                                  <span className={styles.memberName}>{maskedDisplay}</span>
                                  {!member.isSuperAdmin && member.isDeptDerived && (
                                    <Badge
                                      size="sm"
                                      tone="neutral"
                                      data-testid="member-dept-derived-badge"
                                    >
                                      {ta.memberDeptDerivedBadge}
                                    </Badge>
                                  )}
                                </div>
                                {member.jobTitle ? (
                                  <span className={styles.memberJobTitle}>{member.jobTitle}</span>
                                ) : null}
                              </div>
                            </div>
                          </td>

                          <td data-testid={`member-org-cell-${member.userId}`}>
                            <span
                              className={[
                                styles.orgPathText,
                                !member.deptPath ? styles.orgPathMuted : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              title={member.deptPath || ta.unassignedOrg}
                            >
                              {member.deptPath || ta.unassignedOrg}
                            </span>
                          </td>

                          <td className={styles.roleCell} data-inline-interactive="true">
                            {member.isSuperAdmin ? (
                              <span
                                className={styles.roleStaticWrap}
                                data-env-protected="true"
                              >
                                <Badge
                                  size="sm"
                                  tone="neutral"
                                  data-testid="member-admin-role-badge"
                                >
                                  {ta.adminRoleBadge}
                                </Badge>
                                <Badge
                                  size="sm"
                                  tone="neutral"
                                  outline
                                  data-testid="member-env-admin-lock-badge"
                                  data-env-protected="true"
                                >
                                  <Lock size={11} strokeWidth={2} aria-hidden="true" />
                                  <span>{ta.envLockedBadge}</span>
                                </Badge>
                              </span>
                            ) : (
                              <Popover
                                open={isPopoverOpen}
                                onOpenChange={(nextOpen) => {
                                  if (!nextOpen && isSavingThisMember) return;
                                  setOpenRolePopoverUserId(nextOpen ? member.userId : null);
                                  if (!nextOpen) {
                                    setInlineRoleError((prev) =>
                                      prev?.userId === member.userId ? null : prev,
                                    );
                                  }
                                }}
                              >
                                <PopoverTrigger asChild>
                                  <button
                                    type="button"
                                    className={styles.roleTriggerBtn}
                                    data-testid={`inline-role-trigger-${member.userId}`}
                                    aria-label={`${ta.roleTriggerAriaLabel}: ${maskedDisplay}`}
                                    title={roleSummaryTitle}
                                    disabled={isAnyMutationBusy && !isPopoverOpen}
                                  >
                                    <span className={styles.roleBadgesWrap}>
                                      {assignedRoleIds.length === 0 ? (
                                        <Badge
                                          size="sm"
                                          tone="neutral"
                                          outline
                                          data-testid="member-no-role-badge"
                                        >
                                          {ta.noRoleBadge}
                                        </Badge>
                                      ) : (
                                        <>
                                          {visibleRoleIds.map((roleId) => {
                                            const isDefaultRole = roleId === DEFAULT_FALLBACK_ROLE_ID;
                                            const isAdminRole = roleId === PLATFORM_ADMIN_ROLE_ID;
                                            return (
                                              <Badge
                                                key={roleId}
                                                size="sm"
                                                tone={isDefaultRole ? 'neutral' : 'info'}
                                                data-role-id={roleId}
                                                data-testid={
                                                  isAdminRole
                                                    ? 'member-assigned-admin-badge'
                                                    : isDefaultRole
                                                      ? 'member-default-role-badge'
                                                      : 'member-assigned-role-badge'
                                                }
                                              >
                                                {resolveRoleDisplayLabel(roleId)}
                                              </Badge>
                                            );
                                          })}
                                          {overflowRoleCount > 0 && (
                                            <Badge
                                              size="sm"
                                              tone="neutral"
                                              data-testid="member-role-overflow-badge"
                                            >
                                              {`+${overflowRoleCount}`}
                                            </Badge>
                                          )}
                                        </>
                                      )}
                                    </span>
                                    {isSavingThisMember ? (
                                      <Loader2
                                        size={13}
                                        strokeWidth={2}
                                        className={styles.spinner}
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <ChevronDown
                                        size={13}
                                        strokeWidth={1.85}
                                        className={styles.roleTriggerCaret}
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                </PopoverTrigger>

                                <PopoverContent
                                  align="start"
                                  className={enumMultiSelectMenuStyles.menuPopover}
                                  data-testid={`inline-role-popover-${member.userId}`}
                                  data-inline-interactive="true"
                                  onClick={(e) => e.stopPropagation()}
                                  onMouseDown={(e) => e.stopPropagation()}
                                >
                                  <EnumMultiSelectMenu
                                    options={inlineRoleOptions}
                                    selectedValues={assignedRoleIds}
                                    disabled={isAnyMutationBusy}
                                    ariaLabel={`${ta.roleTriggerAriaLabel}: ${maskedDisplay}`}
                                    searchPlaceholder={filterLabels.searchOptions}
                                    searchInputName={`inline-role-search-${member.userId}`}
                                    emptyText={filterLabels.noMatches}
                                    optionTestIdPrefix="inline-role-check"
                                    onToggle={(roleId, nextChecked) =>
                                      void handleInlineRoleToggle(
                                        member,
                                        assignedRoleIds,
                                        roleId,
                                        nextChecked,
                                      )
                                    }
                                    header={
                                      <>
                                        <span className={styles.rolePopoverTitle}>
                                          {maskedDisplay}
                                        </span>
                                        {isSavingThisMember && (
                                          <span
                                            className={styles.rolePopoverSaving}
                                            data-testid="inline-role-saving"
                                          >
                                            <Loader2
                                              size={12}
                                              strokeWidth={2}
                                              className={styles.spinner}
                                              aria-hidden="true"
                                            />
                                            <span>{ta.roleSaving}</span>
                                          </span>
                                        )}
                                      </>
                                    }
                                    error={
                                      memberError ? (
                                        <p
                                          className={styles.rolePopoverError}
                                          role="alert"
                                          data-testid="inline-role-error"
                                        >
                                          {memberError}
                                        </p>
                                      ) : undefined
                                    }
                                  />
                                </PopoverContent>
                              </Popover>
                            )}
                          </td>

                          <td className={styles.actionsCell} data-inline-interactive="true">
                            <div className={styles.actionsCellWrap}>
                              {member.canRemoveDirect ? (
                                <button
                                  type="button"
                                  className={styles.removeRowBtn}
                                  data-testid="remove-direct-member-btn"
                                  data-user-id={member.userId}
                                  aria-label={`${ta.removeGrant}: ${maskedDisplay}`}
                                  title={ta.removeGrant}
                                  disabled={isAnyMutationBusy}
                                  onClick={() => onRequestRemoveMember(member)}
                                >
                                  <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </ScrollArea>

          <FloatingTableBatchBar
            open={hasBatchBar}
            testId="members-batch-bar"
            countTestId="batch-selected-count"
            hintTestId="batch-selection-hint"
            clearTestId="batch-clear-selection-btn"
            ariaLabel={ta.batchAssignRolesBtn}
            countLabel={
              isZh
                ? `已选 ${batchTargets.totalSelected} 名成员`
                : `${batchTargets.totalSelected} selected`
            }
            hint={batchSelectionHint || undefined}
            clearLabel={ta.batchClearSelectionBtn}
            clearDisabled={isAnyMutationBusy}
            onClear={() => {
              setSelectedUserIds([]);
              anchorUserIdRef.current = null;
            }}
            actions={
              <>
                <Popover
                  open={batchRolePopoverOpen}
                  onOpenChange={(nextOpen) => {
                    if (batchSavingRoles) return;
                    setBatchRolePopoverOpen(nextOpen);
                    if (nextOpen) {
                      setBatchDraftRoleIds([]);
                      setBatchRoleError(null);
                    }
                  }}
                >
                  <PopoverTrigger asChild>
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="batch-assign-roles-btn"
                      disabled={batchTargets.roleEligibleMembers.length === 0 || isAnyMutationBusy}
                    >
                      <ShieldCheck size={14} strokeWidth={1.85} aria-hidden="true" />
                      <span>{ta.batchAssignRolesBtn}</span>
                      <ChevronDown size={13} strokeWidth={1.85} aria-hidden="true" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    side="top"
                    align="center"
                    className={enumMultiSelectMenuStyles.menuPopover}
                    data-testid="batch-roles-popover"
                    data-inline-interactive="true"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <EnumMultiSelectMenu
                      options={batchAssignableRoleOptions}
                      selectedValues={batchDraftRoleIds}
                      disabled={isAnyMutationBusy}
                      ariaLabel={ta.batchAssignRolesBtn}
                      searchPlaceholder={filterLabels.searchOptions}
                      searchInputName="batch-role-search"
                      emptyText={filterLabels.noMatches}
                      optionTestIdPrefix="batch-role-check"
                      onToggle={(roleId, nextChecked) =>
                        toggleBatchDraftRole(roleId, nextChecked)
                      }
                      header={
                        <>
                          <span className={styles.rolePopoverTitle}>
                            {isZh
                              ? `批量分配角色（${batchTargets.roleEligibleMembers.length} 人）`
                              : `Assign Roles (${batchTargets.roleEligibleMembers.length})`}
                          </span>
                          {batchSavingRoles && (
                            <span className={styles.rolePopoverSaving}>
                              <Loader2
                                size={12}
                                strokeWidth={2}
                                className={styles.spinner}
                                aria-hidden="true"
                              />
                              <span>{ta.roleSaving}</span>
                            </span>
                          )}
                        </>
                      }
                      hint={
                        batchTargets.skippedSuperAdmins.length > 0
                          ? isZh
                            ? `${ta.batchRolesHint}（将自动跳过 ${batchTargets.skippedSuperAdmins.length} 名管理员）`
                            : `${ta.batchRolesHint} (${batchTargets.skippedSuperAdmins.length} admin skipped)`
                          : ta.batchRolesHint
                      }
                      error={
                        batchRoleError ? (
                          <p
                            className={styles.rolePopoverError}
                            role="alert"
                            data-testid="batch-roles-error"
                          >
                            {batchRoleError}
                          </p>
                        ) : undefined
                      }
                      footer={
                        <Button
                          variant="primary"
                          size="sm"
                          data-testid="batch-roles-apply-btn"
                          loading={batchSavingRoles}
                          disabled={
                            isAnyMutationBusy || batchTargets.roleEligibleMembers.length === 0
                          }
                          onClick={() => void handleBatchApplyRoles(batchDraftRoleIds)}
                        >
                          {ta.batchRolesApplyBtn}
                        </Button>
                      }
                    />
                  </PopoverContent>
                </Popover>

                <Button
                  variant="secondary"
                  size="sm"
                  className={styles.batchDangerBtn}
                  data-testid="batch-remove-auth-btn"
                  disabled={batchTargets.removeEligibleMembers.length === 0 || isAnyMutationBusy}
                  onClick={() =>
                    onRequestBatchRemoveMembers(
                      batchTargets.removeEligibleMembers,
                      batchTargets.skippedSuperAdmins.length +
                        batchTargets.skippedDeptOnlyMembers.length,
                    )
                  }
                >
                  <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>{ta.batchRemoveAuthBtn}</span>
                </Button>
              </>
            }
          />
        </div>
      )}
    </div>
  );
}

export default AuthorizedMembersTable;
