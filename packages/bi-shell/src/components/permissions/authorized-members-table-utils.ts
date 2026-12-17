import {
  DEFAULT_FALLBACK_ROLE_ID,
  PLATFORM_ADMIN_ROLE_ID,
  type LoginAllowlistConfig,
  type OrgDirectoryDepartmentRecord,
  type OrgDirectorySnapshot,
  type OrgDirectoryUserRecord,
  type OrgUserAttributes,
  type PermissionRoleDefinition,
  type ProtectedAdminSummary,
  type UserRoleAssignmentsMap,
} from '@local-bi/contracts';
import {
  buildDeptMap,
  buildProtectedAdminCandidateIds,
  buildSuperAdminMatcher,
  doesProtectedAdminMatchOrgUser,
  extractOrgUserMeta,
  getActiveOrgDepartments,
  getActiveOrgUsers,
  getDeptAncestors,
  isAssignedPlatformAdminMember,
  isDeptDirectlyMatched,
  isDeptOrAncestorAuthorized,
  isSuperAdminMember,
  removeUserEmailFromAllowlist,
  removeUserFromAllowlist,
  type SuperAdminContext,
} from './org-tree-utils.ts';
import { resolveMemberEffectiveRoleIds } from './policy-rules-utils.ts';

export interface AuthorizedFlatMemberRow {
  readonly userId: string;
  readonly displayName: string;
  readonly jobTitle: string;
  readonly avatarUrl?: string;
  readonly deptPath: string;
  readonly deptPaths: readonly string[];
  readonly isDirect: boolean;
  readonly isDeptDerived: boolean;
  readonly isPureDeptInherited: boolean;
  readonly isSuperAdmin: boolean;
  readonly isAssignedAdmin?: boolean;
  readonly canEditRoles: boolean;
  readonly canRemoveDirect: boolean;
  readonly candidateIds: readonly string[];
  readonly rawUser: OrgDirectoryUserRecord;
}

export interface AuthorizedDeptChipItem {
  readonly deptId: string;
  readonly name: string;
  readonly fullPath: string;
  readonly rawDept: OrgDirectoryDepartmentRecord;
}

export interface AuthorizedFlatTableModel {
  readonly members: readonly AuthorizedFlatMemberRow[];
  readonly authorizedDepts: readonly AuthorizedDeptChipItem[];
  readonly totalAuthorizedDepts: number;
  readonly totalAuthorizedMembers: number;
}

export type AuthorizedTableSortKey = 'member' | 'org';
export type AuthorizedTableSortDirection = 'asc' | 'desc';

export interface AuthorizedTableSortState {
  readonly key: AuthorizedTableSortKey;
  readonly direction: AuthorizedTableSortDirection;
}

export interface BatchSelectionTargets {
  readonly totalSelected: number;
  readonly roleEligibleMembers: readonly AuthorizedFlatMemberRow[];
  readonly skippedSuperAdmins: readonly AuthorizedFlatMemberRow[];
  readonly removeEligibleMembers: readonly AuthorizedFlatMemberRow[];
  readonly skippedDeptOnlyMembers: readonly AuthorizedFlatMemberRow[];
}

export function formatDeptHierarchyPath(
  deptId: string,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
): string {
  const dept = deptById.get(deptId);
  if (!dept) return '';
  const ancestors = getDeptAncestors(deptId, deptById);
  return [...ancestors, dept]
    .map((d) => d.name.trim())
    .filter(Boolean)
    .join(' / ');
}

function getUserOrderedDeptIds(
  user: OrgDirectoryUserRecord,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const addIfValid = (rawId: string | undefined) => {
    const id = rawId?.trim() ?? '';
    if (id && !seen.has(id) && deptById.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  addIfValid(user.primaryDeptId);
  for (const id of user.deptIds ?? []) {
    addIfValid(id);
  }
  return out;
}

function synthesizeProtectedAdminFlatRow(
  admin: ProtectedAdminSummary,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
): AuthorizedFlatMemberRow {
  const candidateIds = buildProtectedAdminCandidateIds(admin);
  const displayName = admin.name?.trim() || admin.email?.trim() || admin.userId;
  const jobTitle = admin.jobTitle?.trim() ?? '';
  const avatarUrl = admin.avatarUrl?.trim() || undefined;
  const deptIds = admin.deptIds
    ? admin.deptIds.map((d) => d.trim()).filter(Boolean)
    : admin.primaryDeptId?.trim()
      ? [admin.primaryDeptId.trim()]
      : [];
  const rawUser: OrgDirectoryUserRecord = {
    userId: admin.userId,
    externalProvider: 'feishu',
    externalSubjectId: admin.externalSubjectId?.trim() || admin.openId?.trim() || admin.userId,
    displayName,
    primaryDeptId: admin.primaryDeptId?.trim() ?? '',
    deptIds,
    ancestorDeptIds: [],
    status: 'active',
    roles: ['platform_admin'],
    permVersion: 0,
    isDemoData: true,
    lastEventTs: 0,
    lastEventId: '',
    attributes: {
      ...(admin.email ? { email: admin.email } : {}),
      ...(jobTitle ? { jobTitle } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      ...(admin.openId ? { openId: admin.openId } : {}),
      ...(admin.unionId ? { unionId: admin.unionId } : {}),
      roles: ['platform_admin'],
    },
  };
  const validDeptIds = getUserOrderedDeptIds(rawUser, deptById);
  const deptPaths = Array.from(
    new Set(validDeptIds.map((id) => formatDeptHierarchyPath(id, deptById)).filter(Boolean)),
  );
  return {
    userId: admin.userId,
    displayName,
    jobTitle,
    avatarUrl,
    deptPath: deptPaths.join(' · '),
    deptPaths,
    isDirect: false,
    isDeptDerived: false,
    isPureDeptInherited: false,
    isSuperAdmin: true,
    canEditRoles: false,
    canRemoveDirect: false,
    candidateIds,
    rawUser,
  };
}

function buildFallbackDeptRecord(deptId: string): OrgDirectoryDepartmentRecord {
  return {
    deptId,
    externalProvider: 'feishu',
    externalId: deptId,
    name: deptId,
    parentDeptId: null,
    ancestorDeptIds: [],
    isDeleted: false,
    unresolvedParent: false,
    lastEventTs: 0,
    lastEventId: '',
  };
}

export function buildAuthorizedFlatTableModel(
  snapshot: OrgDirectorySnapshot | null,
  allowlist: LoginAllowlistConfig,
  superAdminCtx?: SuperAdminContext,
  userRoleAssignments?: UserRoleAssignmentsMap,
): AuthorizedFlatTableModel {
  const protectedAdmins = superAdminCtx?.protectedAdmins ?? [];
  const superAdminMatcher = buildSuperAdminMatcher(
    protectedAdmins,
    superAdminCtx?.envAdminSubjectIds,
    superAdminCtx?.envAdminEmails,
  );

  const activeDepts = snapshot ? getActiveOrgDepartments(snapshot.departments) : [];
  const activeUsers = snapshot ? getActiveOrgUsers(snapshot.users) : [];
  const deptById = buildDeptMap(activeDepts);
  const deptByExternalId = new Map<string, OrgDirectoryDepartmentRecord>();
  for (const dept of activeDepts) {
    if (dept.externalId?.trim()) {
      deptByExternalId.set(dept.externalId.trim(), dept);
    }
  }

  const allowedDeptSet = new Set(
    allowlist.allowedDeptIds.map((id) => id.trim()).filter(Boolean),
  );
  const allowedUserSet = new Set(
    allowlist.allowedUserIds.map((id) => id.trim()).filter(Boolean),
  );
  const allowedEmailSet = new Set(
    allowlist.allowedEmails.map((email) => email.trim().toLowerCase()).filter(Boolean),
  );

  const authorizedDepts: AuthorizedDeptChipItem[] = [];
  const seenAuthorizedDeptIds = new Set<string>();
  for (const rawDeptId of allowlist.allowedDeptIds) {
    const trimmed = rawDeptId.trim();
    if (!trimmed) continue;
    const matched = deptById.get(trimmed) ?? deptByExternalId.get(trimmed);
    const canonicalId = matched ? matched.deptId : trimmed;
    if (seenAuthorizedDeptIds.has(canonicalId)) continue;
    seenAuthorizedDeptIds.add(canonicalId);
    if (matched) {
      const fullPath = formatDeptHierarchyPath(matched.deptId, deptById) || matched.name;
      authorizedDepts.push({
        deptId: matched.deptId,
        name: matched.name,
        fullPath,
        rawDept: matched,
      });
    } else {
      authorizedDepts.push({
        deptId: trimmed,
        name: trimmed,
        fullPath: trimmed,
        rawDept: buildFallbackDeptRecord(trimmed),
      });
    }
  }

  const members: AuthorizedFlatMemberRow[] = [];
  const seenUserIds = new Set<string>();
  const matchedProtectedAdminIndices = new Set<number>();

  for (const user of activeUsers) {
    if (!user.userId || seenUserIds.has(user.userId)) continue;
    const meta = extractOrgUserMeta(user);
    const attrs = (user.attributes ?? {}) as OrgUserAttributes;
    const userEmailLower = typeof attrs.email === 'string' ? attrs.email.trim().toLowerCase() : '';
    const isDirect =
      meta.candidateIds.some((id) => allowedUserSet.has(id)) ||
      (userEmailLower.length > 0 && allowedEmailSet.has(userEmailLower));
    const isSuperAdmin = isSuperAdminMember(user, superAdminMatcher);
    const isAssignedAdmin =
      !isSuperAdmin &&
      isAssignedPlatformAdminMember(
        { ...user, candidateIds: meta.candidateIds },
        userRoleAssignments,
      );
    const orderedDeptIds = getUserOrderedDeptIds(user, deptById);
    const authorizedDirectDepts = orderedDeptIds.filter((deptId) =>
      isDeptOrAncestorAuthorized(deptId, deptById, allowedDeptSet),
    );
    const hasAuthorizedUserAncestor = (user.ancestorDeptIds ?? []).some((ancId) =>
      isDeptDirectlyMatched(ancId, deptById, allowedDeptSet),
    );
    const isDeptDerived = authorizedDirectDepts.length > 0 || hasAuthorizedUserAncestor;

    if (!isDirect && !isDeptDerived && !isSuperAdmin && !isAssignedAdmin) {
      continue;
    }

    if (isSuperAdmin) {
      protectedAdmins.forEach((admin, idx) => {
        if (
          !matchedProtectedAdminIndices.has(idx) &&
          doesProtectedAdminMatchOrgUser(admin, user, meta)
        ) {
          matchedProtectedAdminIndices.add(idx);
        }
      });
    }

    seenUserIds.add(user.userId);
    const deptPaths = Array.from(
      new Set(orderedDeptIds.map((id) => formatDeptHierarchyPath(id, deptById)).filter(Boolean)),
    );
    const isPureDeptInherited = !isSuperAdmin && isDeptDerived && !isDirect;

    members.push({
      userId: user.userId,
      displayName: user.displayName,
      jobTitle: meta.jobTitle,
      avatarUrl: meta.avatarUrl,
      deptPath: deptPaths.join(' · '),
      deptPaths,
      isDirect,
      isDeptDerived,
      isPureDeptInherited,
      isSuperAdmin,
      isAssignedAdmin,
      canEditRoles: !isSuperAdmin,
      canRemoveDirect: !isSuperAdmin && isDirect,
      candidateIds: meta.candidateIds,
      rawUser: user,
    });
  }

  for (let i = 0; i < protectedAdmins.length; i += 1) {
    if (matchedProtectedAdminIndices.has(i)) continue;
    const admin = protectedAdmins[i]!;
    if (!admin.userId || seenUserIds.has(admin.userId)) continue;
    seenUserIds.add(admin.userId);
    members.push(synthesizeProtectedAdminFlatRow(admin, deptById));
  }

  members.sort((a, b) => {
    if (a.isSuperAdmin !== b.isSuperAdmin) return a.isSuperAdmin ? -1 : 1;
    const aAssigned = Boolean(a.isAssignedAdmin);
    const bAssigned = Boolean(b.isAssignedAdmin);
    if (aAssigned !== bAssigned) return aAssigned ? -1 : 1;
    if (Boolean(a.deptPath) !== Boolean(b.deptPath)) return a.deptPath ? -1 : 1;
    const pathCmp = a.deptPath.localeCompare(b.deptPath, 'zh-CN');
    if (pathCmp !== 0) return pathCmp;
    return a.displayName.localeCompare(b.displayName, 'zh-CN');
  });

  return {
    members,
    authorizedDepts,
    totalAuthorizedDepts: authorizedDepts.length,
    totalAuthorizedMembers: members.length,
  };
}

export function resolveMemberRoleIds(
  member: Pick<AuthorizedFlatMemberRow, 'userId' | 'candidateIds' | 'isSuperAdmin'>,
  userRoleAssignments: UserRoleAssignmentsMap,
  roles?: readonly PermissionRoleDefinition[],
  validCustomRoleIds?: ReadonlySet<string>,
): string[] {
  if (member.isSuperAdmin) return [];
  const resolved = resolveMemberEffectiveRoleIds(
    {
      userId: member.userId,
      candidateKeys: member.candidateIds,
    },
    userRoleAssignments,
    roles,
  );
  if (!validCustomRoleIds) return resolved;
  return resolved.filter(
    (roleId) =>
      roleId === PLATFORM_ADMIN_ROLE_ID ||
      roleId === DEFAULT_FALLBACK_ROLE_ID ||
      validCustomRoleIds.has(roleId),
  );
}

export function filterAuthorizedMembers(
  members: readonly AuthorizedFlatMemberRow[],
  query: string,
  options: {
    readonly userRoleAssignments: UserRoleAssignmentsMap;
    readonly roles?: readonly PermissionRoleDefinition[];
    readonly customRoleNameById: ReadonlyMap<string, string>;
    readonly defaultRoleLabel: string;
    readonly noRoleLabel: string;
    readonly adminRoleLabel: string;
    readonly deptInheritedLabel: string;
    readonly unassignedOrgLabel: string;
  },
): AuthorizedFlatMemberRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...members];

  const validCustomRoleIdSet = new Set(options.customRoleNameById.keys());

  return members.filter((member) => {
    if (member.displayName.toLowerCase().includes(needle)) return true;
    if (member.jobTitle.toLowerCase().includes(needle)) return true;
    const orgText = member.deptPath || options.unassignedOrgLabel;
    if (orgText.toLowerCase().includes(needle)) return true;

    if (member.isSuperAdmin) {
      if (options.adminRoleLabel.toLowerCase().includes(needle)) return true;
    } else {
      if (member.isDeptDerived && options.deptInheritedLabel.toLowerCase().includes(needle)) {
        return true;
      }
      const roleIds = resolveMemberRoleIds(
        member,
        options.userRoleAssignments,
        options.roles,
        validCustomRoleIdSet,
      );
      if (roleIds.length === 0) {
        if (options.noRoleLabel.toLowerCase().includes(needle)) return true;
      } else {
        for (const roleId of roleIds) {
          const roleName =
            roleId === PLATFORM_ADMIN_ROLE_ID
              ? options.adminRoleLabel
              : roleId === DEFAULT_FALLBACK_ROLE_ID
                ? options.defaultRoleLabel
                : options.customRoleNameById.get(roleId);
          if (roleName && roleName.toLowerCase().includes(needle)) return true;
        }
      }
    }
    return false;
  });
}

export function sortAuthorizedMembers(
  members: readonly AuthorizedFlatMemberRow[],
  sort: AuthorizedTableSortState | null,
  locale: 'zh' | 'en',
): AuthorizedFlatMemberRow[] {
  if (!sort) return [...members];
  const collator = new Intl.Collator(locale === 'zh' ? 'zh-CN' : 'en', {
    numeric: true,
    sensitivity: 'base',
  });
  const dir = sort.direction === 'asc' ? 1 : -1;

  return members
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const leftVal = sort.key === 'member' ? a.row.displayName.trim() : a.row.deptPath.trim();
      const rightVal = sort.key === 'member' ? b.row.displayName.trim() : b.row.deptPath.trim();
      const leftEmpty = leftVal.length === 0;
      const rightEmpty = rightVal.length === 0;
      if (leftEmpty || rightEmpty) {
        if (leftEmpty && rightEmpty) return a.index - b.index;
        return leftEmpty ? 1 : -1;
      }
      const cmp = collator.compare(leftVal, rightVal);
      if (cmp !== 0) return cmp * dir;
      if (sort.key === 'org') {
        const nameCmp = collator.compare(a.row.displayName, b.row.displayName);
        if (nameCmp !== 0) return nameCmp;
      }
      return a.index - b.index;
    })
    .map((item) => item.row);
}

export function computeBatchSelectionTargets(
  members: readonly AuthorizedFlatMemberRow[],
  selectedKeys: readonly string[],
): BatchSelectionTargets {
  const selectedSet = new Set(selectedKeys);
  const selectedMembers = members.filter((m) => selectedSet.has(m.userId));
  const roleEligibleMembers: AuthorizedFlatMemberRow[] = [];
  const skippedSuperAdmins: AuthorizedFlatMemberRow[] = [];
  const removeEligibleMembers: AuthorizedFlatMemberRow[] = [];
  const skippedDeptOnlyMembers: AuthorizedFlatMemberRow[] = [];

  for (const member of selectedMembers) {
    if (member.isSuperAdmin) {
      skippedSuperAdmins.push(member);
      continue;
    }
    roleEligibleMembers.push(member);
    if (member.canRemoveDirect) {
      removeEligibleMembers.push(member);
    } else if (member.isPureDeptInherited) {
      skippedDeptOnlyMembers.push(member);
    }
  }

  return {
    totalSelected: selectedMembers.length,
    roleEligibleMembers,
    skippedSuperAdmins,
    removeEligibleMembers,
    skippedDeptOnlyMembers,
  };
}

export function buildBatchRoleAssignmentsPayload(
  roleEligibleMembers: readonly Pick<AuthorizedFlatMemberRow, 'userId' | 'isSuperAdmin'>[],
  roleIds: readonly string[],
): Record<string, string[]> {
  const normalizedRoleIds = Array.from(
    new Set(roleIds.map((id) => id.trim()).filter(Boolean)),
  );
  const assignments: Record<string, string[]> = {};
  for (const member of roleEligibleMembers) {
    if (member.isSuperAdmin) continue;
    if (!member.userId.trim()) continue;
    assignments[member.userId] = [...normalizedRoleIds];
  }
  return assignments;
}

export function removeDirectMembersFromAllowlist(
  allowlist: LoginAllowlistConfig,
  membersToRemove: readonly Pick<AuthorizedFlatMemberRow, 'isSuperAdmin' | 'canRemoveDirect' | 'rawUser'>[],
): LoginAllowlistConfig {
  let nextUserIds = [...allowlist.allowedUserIds];
  let nextEmails = [...allowlist.allowedEmails];

  for (const member of membersToRemove) {
    if (member.isSuperAdmin || !member.canRemoveDirect) continue;
    nextUserIds = removeUserFromAllowlist(nextUserIds, member.rawUser);
    nextEmails = removeUserEmailFromAllowlist(nextEmails, member.rawUser);
  }

  return {
    ...allowlist,
    mode: 'allowlist',
    allowedUserIds: nextUserIds,
    allowedEmails: nextEmails,
  };
}
