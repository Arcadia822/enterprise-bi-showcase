import {
  PLATFORM_ADMIN_ROLE_ID,
  type DomainPermissionsCatalog,
  type LoginAllowlistConfig,
  type OrgDirectoryDepartmentRecord,
  type OrgDirectorySnapshot,
  type OrgDirectoryUserRecord,
  type OrgUserAttributes,
  type ProtectedAdminSummary,
  type UserRoleAssignmentsMap,
} from '@local-bi/contracts';

export interface AuthorizedMemberItem {
  readonly userId: string;
  readonly displayName: string;
  readonly jobTitle: string;
  readonly avatarUrl?: string;
  readonly isDirect: boolean;
  readonly isDeptDerived: boolean;
  readonly isSuperAdmin: boolean;
  readonly candidateIds: readonly string[];
  readonly rawUser: OrgDirectoryUserRecord;
}

export interface SuperAdminContext {
  readonly protectedAdmins?: readonly ProtectedAdminSummary[];
  readonly envAdminSubjectIds?: readonly string[];
  readonly envAdminEmails?: readonly string[];
}

export interface SuperAdminMatcher {
  readonly subjectTokenSet: ReadonlySet<string>;
  readonly emailSet: ReadonlySet<string>;
  readonly protectedAdmins: readonly ProtectedAdminSummary[];
}

export interface SuperAdminMatchCandidate {
  readonly userId?: string;
  readonly email?: string | null;
  readonly candidateIds?: readonly string[];
  readonly candidateKeys?: readonly string[];
  readonly externalSubjectId?: string;
  readonly openId?: string;
  readonly open_id?: string;
  readonly unionId?: string;
  readonly union_id?: string;
  readonly roles?: readonly string[];
  readonly attributes?: OrgUserAttributes;
  readonly isEnvAdmin?: boolean;
}

export interface LoginAuthorizedCheckMember extends SuperAdminMatchCandidate {
  readonly primaryDeptId?: string;
  readonly deptId?: string;
  readonly deptIds?: readonly string[];
  readonly l1DeptId?: string;
  readonly l2DeptId?: string;
  readonly l1DeptName?: string;
  readonly l2DeptName?: string;
  readonly departmentPath?: readonly string[];
  readonly ancestorDeptIds?: readonly string[];
}

export interface LoginAuthorizedContext extends SuperAdminContext {
  readonly loginAllowlist: LoginAllowlistConfig;
  readonly orgSnapshot?: OrgDirectorySnapshot | null;
  readonly catalog?: DomainPermissionsCatalog | null;
  readonly userRoleAssignments?: UserRoleAssignmentsMap;
}

export interface AuthorizedOrgTreeNode {
  readonly dept: OrgDirectoryDepartmentRecord;
  readonly isAuthorized: boolean;
  readonly children: readonly AuthorizedOrgTreeNode[];
  readonly members: readonly AuthorizedMemberItem[];
}

export interface AuthorizedOrgTreeResult {
  readonly roots: readonly AuthorizedOrgTreeNode[];
  readonly unassignedMembers: readonly AuthorizedMemberItem[];
  readonly totalAuthorizedDepts: number;
  readonly totalAuthorizedMembers: number;
  readonly activeOrgDeptCount: number;
  readonly activeOrgUserCount: number;
}

export interface OrgUserExtractedMeta {
  readonly jobTitle: string;
  readonly avatarUrl?: string;
  readonly openId?: string;
  readonly candidateIds: readonly string[];
}

export interface DeptLevelContent {
  readonly ancestors: readonly OrgDirectoryDepartmentRecord[];
  readonly subDepartments: readonly OrgDirectoryDepartmentRecord[];
  readonly members: readonly OrgDirectoryUserRecord[];
}

export function isDemoRootDept(dept: OrgDirectoryDepartmentRecord): boolean {
  if (dept.parentDeptId !== null) return false;
  const deptId = dept.deptId.trim().toLowerCase();
  const extId = dept.externalId?.trim();
  const name = dept.name.trim();
  return (
    deptId === '0' ||
    extId === '0' ||
    (deptId === 'dept_root' &&
      (name === 'Organization Root' || extId === 'mock_dept_root' || !extId))
  );
}

export function getActiveOrgDepartments(
  departments: readonly OrgDirectoryDepartmentRecord[],
): OrgDirectoryDepartmentRecord[] {
  return departments.filter((dept) => !dept.isDeleted && !isDemoRootDept(dept));
}

export function getActiveOrgUsers(
  users: readonly OrgDirectoryUserRecord[],
): OrgDirectoryUserRecord[] {
  return users.filter((user) => user.status === 'active');
}

export function extractOrgUserMeta(user: OrgDirectoryUserRecord): OrgUserExtractedMeta {
  const attrs = (user.attributes ?? {}) as OrgUserAttributes;
  const jobTitle = typeof attrs.jobTitle === 'string' ? attrs.jobTitle.trim() : '';
  const avatarUrl =
    typeof attrs.avatarUrl === 'string' && attrs.avatarUrl.trim()
      ? attrs.avatarUrl.trim()
      : undefined;
  const rawOpenId =
    (typeof attrs.openId === 'string' && attrs.openId.trim()) ||
    (typeof attrs.open_id === 'string' && attrs.open_id.trim()) ||
    (user.externalProvider === 'feishu' && user.externalSubjectId?.trim()
      ? user.externalSubjectId.trim()
      : '');
  const openId = rawOpenId || undefined;

  const rawUnionId =
    (typeof attrs.unionId === 'string' && attrs.unionId.trim()) ||
    (typeof attrs.union_id === 'string' && attrs.union_id.trim()) ||
    '';
  const unionId = rawUnionId || undefined;

  const ids = new Set<string>();
  if (user.userId?.trim()) ids.add(user.userId.trim());
  if (openId) {
    ids.add(openId);
    ids.add(`feishu:${openId}`);
  }
  if (unionId) {
    ids.add(unionId);
    ids.add(`feishu:${unionId}`);
  }
  if (user.externalSubjectId?.trim()) {
    ids.add(user.externalSubjectId.trim());
    if (user.externalProvider?.trim()) {
      ids.add(`${user.externalProvider.trim()}:${user.externalSubjectId.trim()}`);
    }
  }

  return {
    jobTitle,
    avatarUrl,
    openId,
    candidateIds: Array.from(ids),
  };
}

export function buildDeptMap(
  departments: readonly OrgDirectoryDepartmentRecord[],
): Map<string, OrgDirectoryDepartmentRecord> {
  const map = new Map<string, OrgDirectoryDepartmentRecord>();
  for (const dept of departments) {
    if (!dept.isDeleted && dept.deptId) {
      map.set(dept.deptId, dept);
    }
  }
  return map;
}

export function normalizeDeptParentId(
  dept: OrgDirectoryDepartmentRecord,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
): string | null {
  const parentId = dept.parentDeptId?.trim() ?? '';
  if (!parentId || parentId === '0' || parentId === dept.deptId || !deptById.has(parentId)) {
    return null;
  }
  return parentId;
}

export function getDeptAncestors(
  deptId: string,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
): OrgDirectoryDepartmentRecord[] {
  const result: OrgDirectoryDepartmentRecord[] = [];
  const visited = new Set<string>([deptId]);
  let current = deptById.get(deptId);
  while (current) {
    const parentId = normalizeDeptParentId(current, deptById);
    if (!parentId || visited.has(parentId)) break;
    visited.add(parentId);
    const parent = deptById.get(parentId);
    if (!parent) break;
    result.unshift(parent);
    current = parent;
  }
  return result;
}

export function isDeptDirectlyMatched(
  deptId: string,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
  allowedDeptSet: ReadonlySet<string>,
): boolean {
  if (allowedDeptSet.has(deptId)) return true;
  const dept = deptById.get(deptId);
  if (dept?.externalId && allowedDeptSet.has(dept.externalId)) {
    return true;
  }
  return false;
}

export function isDeptOrAncestorAuthorized(
  deptId: string,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
  allowedDeptSet: ReadonlySet<string>,
): boolean {
  if (isDeptDirectlyMatched(deptId, deptById, allowedDeptSet)) return true;
  const dept = deptById.get(deptId);
  if (dept) {
    for (const ancId of dept.ancestorDeptIds ?? []) {
      if (isDeptDirectlyMatched(ancId, deptById, allowedDeptSet)) return true;
    }
  }
  for (const anc of getDeptAncestors(deptId, deptById)) {
    if (isDeptDirectlyMatched(anc.deptId, deptById, allowedDeptSet)) return true;
  }
  return false;
}

function getUserDirectDeptIds(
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
  for (const id of user.deptIds ?? []) {
    addIfValid(id);
  }
  addIfValid(user.primaryDeptId);
  return out;
}

export function getDeptLevelContent(
  departments: readonly OrgDirectoryDepartmentRecord[],
  users: readonly OrgDirectoryUserRecord[],
  currentDeptId: string | null,
): DeptLevelContent {
  const activeDepts = getActiveOrgDepartments(departments);
  const activeUsers = getActiveOrgUsers(users);
  const deptById = buildDeptMap(activeDepts);

  const validCurrentId =
    currentDeptId && deptById.has(currentDeptId) ? currentDeptId : null;

  const ancestors: OrgDirectoryDepartmentRecord[] = validCurrentId
    ? [...getDeptAncestors(validCurrentId, deptById), deptById.get(validCurrentId)!]
    : [];

  const subDepartments = activeDepts.filter(
    (dept) => normalizeDeptParentId(dept, deptById) === validCurrentId,
  );

  const members = activeUsers.filter((user) => {
    const directDepts = getUserDirectDeptIds(user, deptById);
    if (validCurrentId === null) {
      return directDepts.length === 0;
    }
    return directDepts.includes(validCurrentId);
  });

  return { ancestors, subDepartments, members };
}

export function addSubjectTokens(target: Set<string>, raw: string | undefined | null): void {
  const trimmed = raw?.trim().toLowerCase() ?? '';
  if (!trimmed) return;
  target.add(trimmed);
  if (trimmed.startsWith('feishu:')) {
    const bare = trimmed.slice('feishu:'.length).trim();
    if (bare) target.add(bare);
  } else {
    target.add(`feishu:${trimmed}`);
  }
}

function collectCandidateSubjectTokens(member: SuperAdminMatchCandidate): Set<string> {
  const tokens = new Set<string>();
  const attrs = member.attributes;
  const rawValues: Array<string | undefined | null> = [
    member.userId,
    member.externalSubjectId,
    member.openId,
    member.open_id,
    member.unionId,
    member.union_id,
    ...(member.candidateIds ?? []),
    ...(member.candidateKeys ?? []),
    typeof attrs?.openId === 'string' ? attrs.openId : undefined,
    typeof attrs?.open_id === 'string' ? attrs.open_id : undefined,
    typeof attrs?.unionId === 'string' ? attrs.unionId : undefined,
    typeof attrs?.union_id === 'string' ? attrs.union_id : undefined,
  ];
  for (const val of rawValues) {
    addSubjectTokens(tokens, val);
  }
  return tokens;
}

function collectCandidateEmails(member: SuperAdminMatchCandidate): string[] {
  const out: string[] = [];
  const rawEmail = typeof member.email === 'string' ? member.email.trim().toLowerCase() : '';
  if (rawEmail) out.push(rawEmail);
  const attrEmail =
    typeof member.attributes?.email === 'string'
      ? member.attributes.email.trim().toLowerCase()
      : '';
  if (attrEmail && !out.includes(attrEmail)) out.push(attrEmail);
  return out;
}

export function buildSuperAdminMatcher(
  protectedAdmins: readonly ProtectedAdminSummary[] = [],
  envAdminSubjectIds: readonly string[] = [],
  envAdminEmails: readonly string[] = [],
): SuperAdminMatcher {
  const subjectTokenSet = new Set<string>();
  const emailSet = new Set<string>();

  for (const rawId of envAdminSubjectIds) {
    addSubjectTokens(subjectTokenSet, rawId);
  }
  for (const rawEmail of envAdminEmails) {
    const norm = rawEmail.trim().toLowerCase();
    if (norm) emailSet.add(norm);
  }
  for (const admin of protectedAdmins) {
    addSubjectTokens(subjectTokenSet, admin.userId);
    addSubjectTokens(subjectTokenSet, admin.externalSubjectId);
    addSubjectTokens(subjectTokenSet, admin.openId);
    addSubjectTokens(subjectTokenSet, admin.unionId);
    const email = admin.email?.trim().toLowerCase() ?? '';
    if (email) emailSet.add(email);
  }

  return {
    subjectTokenSet,
    emailSet,
    protectedAdmins,
  };
}

export function isSuperAdminMember(
  member: SuperAdminMatchCandidate,
  matcher: SuperAdminMatcher,
): boolean {
  if (member.isEnvAdmin === true) return true;
  if (member.roles?.includes('platform_admin')) return true;
  const attrRoles = member.attributes?.roles;
  if (Array.isArray(attrRoles) && attrRoles.includes('platform_admin')) return true;

  for (const email of collectCandidateEmails(member)) {
    if (matcher.emailSet.has(email)) return true;
  }
  const tokens = collectCandidateSubjectTokens(member);
  for (const token of tokens) {
    if (matcher.subjectTokenSet.has(token)) return true;
  }
  return false;
}

export function buildProtectedAdminCandidateIds(admin: ProtectedAdminSummary): string[] {
  const ids = new Set<string>();
  const add = (raw: string | undefined) => {
    const trimmed = raw?.trim() ?? '';
    if (trimmed) ids.add(trimmed);
  };
  add(admin.userId);
  add(admin.externalSubjectId);
  if (admin.openId?.trim()) {
    const openId = admin.openId.trim();
    add(openId);
    add(`feishu:${openId}`);
  }
  if (admin.unionId?.trim()) {
    const unionId = admin.unionId.trim();
    add(unionId);
    add(`feishu:${unionId}`);
  }
  return Array.from(ids);
}

export function doesProtectedAdminMatchOrgUser(
  admin: ProtectedAdminSummary,
  user: OrgDirectoryUserRecord,
  userMeta: Pick<OrgUserExtractedMeta, 'candidateIds'>,
): boolean {
  const adminTokens = new Set<string>();
  addSubjectTokens(adminTokens, admin.userId);
  addSubjectTokens(adminTokens, admin.externalSubjectId);
  addSubjectTokens(adminTokens, admin.openId);
  addSubjectTokens(adminTokens, admin.unionId);

  const userTokens = new Set<string>();
  for (const id of userMeta.candidateIds) {
    addSubjectTokens(userTokens, id);
  }
  for (const token of adminTokens) {
    if (userTokens.has(token)) return true;
  }

  const adminEmail = admin.email?.trim().toLowerCase() ?? '';
  const attrs = (user.attributes ?? {}) as OrgUserAttributes;
  const userEmail = typeof attrs.email === 'string' ? attrs.email.trim().toLowerCase() : '';
  return Boolean(adminEmail && userEmail && adminEmail === userEmail);
}

function synthesizeProtectedAdminMember(admin: ProtectedAdminSummary): AuthorizedMemberItem {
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
  return {
    userId: admin.userId,
    displayName,
    jobTitle,
    avatarUrl,
    isDirect: false,
    isDeptDerived: false,
    isSuperAdmin: true,
    candidateIds,
    rawUser,
  };
}

export function buildAuthorizedOrgTree(
  snapshot: OrgDirectorySnapshot | null,
  allowlist: LoginAllowlistConfig,
  superAdminCtx?: SuperAdminContext,
): AuthorizedOrgTreeResult {
  const protectedAdmins = superAdminCtx?.protectedAdmins ?? [];
  const superAdminMatcher = buildSuperAdminMatcher(
    protectedAdmins,
    superAdminCtx?.envAdminSubjectIds,
    superAdminCtx?.envAdminEmails,
  );

  if (!snapshot) {
    const pinned: AuthorizedMemberItem[] = [];
    const seen = new Set<string>();
    for (const admin of protectedAdmins) {
      if (!admin.userId || seen.has(admin.userId)) continue;
      seen.add(admin.userId);
      pinned.push(synthesizeProtectedAdminMember(admin));
    }
    return {
      roots: [],
      unassignedMembers: pinned,
      totalAuthorizedDepts: 0,
      totalAuthorizedMembers: pinned.length,
      activeOrgDeptCount: 0,
      activeOrgUserCount: 0,
    };
  }

  const activeDepts = getActiveOrgDepartments(snapshot.departments);
  const activeUsers = getActiveOrgUsers(snapshot.users);
  const deptById = buildDeptMap(activeDepts);

  const allowedDeptSet = new Set(
    allowlist.allowedDeptIds.map((id) => id.trim()).filter(Boolean),
  );
  const allowedUserSet = new Set(
    allowlist.allowedUserIds.map((id) => id.trim()).filter(Boolean),
  );
  const allowedEmailSet = new Set(
    allowlist.allowedEmails.map((email) => email.trim().toLowerCase()).filter(Boolean),
  );

  const membersByDeptId = new Map<string, AuthorizedMemberItem[]>();
  const unassignedMembers: AuthorizedMemberItem[] = [];
  const authorizedUserIds = new Set<string>();
  const matchedProtectedAdminIndices = new Set<number>();

  for (const user of activeUsers) {
    const meta = extractOrgUserMeta(user);
    const attrs = (user.attributes ?? {}) as OrgUserAttributes;
    const userEmailLower = typeof attrs.email === 'string' ? attrs.email.trim().toLowerCase() : '';
    const isDirect =
      meta.candidateIds.some((id) => allowedUserSet.has(id)) ||
      (userEmailLower.length > 0 && allowedEmailSet.has(userEmailLower));
    const isSuperAdmin = isSuperAdminMember(user, superAdminMatcher);
    const directDepts = getUserDirectDeptIds(user, deptById);

    const authorizedDirectDepts = directDepts.filter((deptId) =>
      isDeptOrAncestorAuthorized(deptId, deptById, allowedDeptSet),
    );
    const hasAuthorizedUserAncestor = (user.ancestorDeptIds ?? []).some((ancId) =>
      isDeptDirectlyMatched(ancId, deptById, allowedDeptSet),
    );
    const isDeptDerived = authorizedDirectDepts.length > 0 || hasAuthorizedUserAncestor;

    if (!isDirect && !isDeptDerived && !isSuperAdmin) {
      continue;
    }

    if (isSuperAdmin) {
      protectedAdmins.forEach((admin, idx) => {
        if (!matchedProtectedAdminIndices.has(idx) && doesProtectedAdminMatchOrgUser(admin, user, meta)) {
          matchedProtectedAdminIndices.add(idx);
        }
      });
    }

    authorizedUserIds.add(user.userId);
    const item: AuthorizedMemberItem = {
      userId: user.userId,
      displayName: user.displayName,
      jobTitle: meta.jobTitle,
      avatarUrl: meta.avatarUrl,
      isDirect,
      isDeptDerived,
      isSuperAdmin,
      candidateIds: meta.candidateIds,
      rawUser: user,
    };

    if (directDepts.length === 0) {
      unassignedMembers.push(item);
      continue;
    }

    const targetDepts =
      authorizedDirectDepts.length > 0
        ? authorizedDirectDepts
        : hasAuthorizedUserAncestor
          ? [directDepts[0]!]
          : [
              user.primaryDeptId && deptById.has(user.primaryDeptId)
                ? user.primaryDeptId
                : directDepts[0]!,
            ];

    for (const deptId of targetDepts) {
      const list = membersByDeptId.get(deptId) ?? [];
      list.push(item);
      membersByDeptId.set(deptId, list);
    }
  }

  for (let i = 0; i < protectedAdmins.length; i += 1) {
    if (matchedProtectedAdminIndices.has(i)) continue;
    const admin = protectedAdmins[i]!;
    if (!admin.userId || authorizedUserIds.has(admin.userId)) continue;
    authorizedUserIds.add(admin.userId);
    const synthesized = synthesizeProtectedAdminMember(admin);
    const primaryDeptId = admin.primaryDeptId?.trim() ?? '';
    if (primaryDeptId && deptById.has(primaryDeptId)) {
      const list = membersByDeptId.get(primaryDeptId) ?? [];
      list.push(synthesized);
      membersByDeptId.set(primaryDeptId, list);
    } else {
      unassignedMembers.push(synthesized);
    }
  }

  const childrenMap = new Map<string | null, OrgDirectoryDepartmentRecord[]>();
  for (const dept of activeDepts) {
    const parentId = normalizeDeptParentId(dept, deptById);
    const list = childrenMap.get(parentId) ?? [];
    list.push(dept);
    childrenMap.set(parentId, list);
  }

  let authorizedDeptCount = 0;

  function pruneNode(
    dept: OrgDirectoryDepartmentRecord,
    visited: Set<string>,
  ): AuthorizedOrgTreeNode | null {
    if (visited.has(dept.deptId)) return null;
    visited.add(dept.deptId);

    const isAuthorized = isDeptDirectlyMatched(dept.deptId, deptById, allowedDeptSet);
    const directChildren = childrenMap.get(dept.deptId) ?? [];
    const keptChildren: AuthorizedOrgTreeNode[] = [];
    for (const child of directChildren) {
      const prunedChild = pruneNode(child, visited);
      if (prunedChild) {
        keptChildren.push(prunedChild);
      }
    }

    const members = membersByDeptId.get(dept.deptId) ?? [];
    if (!isAuthorized && members.length === 0 && keptChildren.length === 0) {
      return null;
    }

    if (isAuthorized) {
      authorizedDeptCount += 1;
    }

    return {
      dept,
      isAuthorized,
      children: keptChildren,
      members,
    };
  }

  const rootDepts = childrenMap.get(null) ?? [];
  const roots: AuthorizedOrgTreeNode[] = [];
  const visited = new Set<string>();
  for (const rootDept of rootDepts) {
    const pruned = pruneNode(rootDept, visited);
    if (pruned) {
      roots.push(pruned);
    }
  }

  return {
    roots,
    unassignedMembers,
    totalAuthorizedDepts: authorizedDeptCount,
    totalAuthorizedMembers: authorizedUserIds.size,
    activeOrgDeptCount: activeDepts.length,
    activeOrgUserCount: activeUsers.length,
  };
}

export function isAssignedPlatformAdminMember(
  member: SuperAdminMatchCandidate,
  userRoleAssignments?: UserRoleAssignmentsMap,
): boolean {
  if (!userRoleAssignments) return false;
  const tokens = collectCandidateSubjectTokens(member);
  if (tokens.size === 0) return false;
  for (const [rawKey, roleIds] of Object.entries(userRoleAssignments)) {
    if (!Array.isArray(roleIds) || !roleIds.includes(PLATFORM_ADMIN_ROLE_ID)) {
      continue;
    }
    const keyTokens = new Set<string>();
    addSubjectTokens(keyTokens, rawKey);
    for (const tok of keyTokens) {
      if (tokens.has(tok)) {
        return true;
      }
    }
  }
  return false;
}

export function isMemberLoginAuthorized(
  member: LoginAuthorizedCheckMember,
  ctx: LoginAuthorizedContext,
): boolean {
  const superAdminMatcher = buildSuperAdminMatcher(
    ctx.protectedAdmins,
    ctx.envAdminSubjectIds,
    ctx.envAdminEmails,
  );
  if (isSuperAdminMember(member, superAdminMatcher)) {
    return true;
  }
  if (isAssignedPlatformAdminMember(member, ctx.userRoleAssignments)) {
    return true;
  }

  const allowlist = ctx.loginAllowlist;
  const allowedUserIds = allowlist?.allowedUserIds ?? [];
  const allowedEmails = allowlist?.allowedEmails ?? [];
  const allowedDeptIds = allowlist?.allowedDeptIds ?? [];

  const allowedUserTokens = new Set<string>();
  for (const rawId of allowedUserIds) {
    addSubjectTokens(allowedUserTokens, rawId);
  }
  if (allowedUserTokens.size > 0) {
    const memberSubjectTokens = collectCandidateSubjectTokens(member);
    for (const token of memberSubjectTokens) {
      if (allowedUserTokens.has(token)) {
        return true;
      }
    }
  }

  const allowedEmailSet = new Set(
    allowedEmails.map((e) => e.trim().toLowerCase()).filter(Boolean),
  );
  if (allowedEmailSet.size > 0) {
    for (const email of collectCandidateEmails(member)) {
      if (allowedEmailSet.has(email)) {
        return true;
      }
    }
  }

  const allowedDeptSet = new Set(
    allowedDeptIds.map((d) => d.trim()).filter(Boolean),
  );
  if (allowedDeptSet.size === 0) {
    return false;
  }
  const allowedDeptLowerSet = new Set(
    Array.from(allowedDeptSet).map((d) => d.toLowerCase()),
  );

  const activeDepts = getActiveOrgDepartments(ctx.orgSnapshot?.departments ?? []);
  const deptById = buildDeptMap(activeDepts);
  const deptByExternalId = new Map<string, OrgDirectoryDepartmentRecord>();
  for (const dept of activeDepts) {
    if (dept.externalId?.trim()) {
      deptByExternalId.set(dept.externalId.trim().toLowerCase(), dept);
    }
    if (
      allowedDeptSet.has(dept.deptId) ||
      (dept.externalId && allowedDeptSet.has(dept.externalId))
    ) {
      allowedDeptLowerSet.add(dept.deptId.toLowerCase());
      if (dept.externalId?.trim()) allowedDeptLowerSet.add(dept.externalId.trim().toLowerCase());
      if (dept.name?.trim()) allowedDeptLowerSet.add(dept.name.trim().toLowerCase());
    }
  }

  interface CatalogNodeInfo {
    readonly key: string;
    readonly parentKey?: string;
    readonly tokens: readonly string[];
  }
  const catalogByKey = new Map<string, CatalogNodeInfo>();
  const catalogByToken = new Map<string, CatalogNodeInfo[]>();
  const registerCatalogNode = (node: {
    readonly key: string;
    readonly canonicalId: string;
    readonly label: { readonly zh: string; readonly en: string };
    readonly fullLabel?: { readonly zh: string; readonly en: string };
    readonly parentKey?: string;
    readonly aliases?: readonly string[];
  }) => {
    const tokens = [
      node.key,
      node.canonicalId,
      node.label.zh,
      node.label.en,
      node.fullLabel?.zh,
      node.fullLabel?.en,
      ...(node.aliases ?? []),
    ]
      .map((t) => t?.trim().toLowerCase() ?? '')
      .filter(Boolean);
    const info: CatalogNodeInfo = {
      key: node.key,
      parentKey: node.parentKey,
      tokens,
    };
    catalogByKey.set(node.key, info);
    for (const tok of tokens) {
      const list = catalogByToken.get(tok) ?? [];
      list.push(info);
      catalogByToken.set(tok, list);
    }
  };
  for (const deptOpt of ctx.catalog?.departmentOptions ?? []) {
    registerCatalogNode(deptOpt);
  }
  for (const variable of ctx.catalog?.variables ?? []) {
    if (variable.kind === 'org_hierarchy') {
      for (const node of variable.nodes ?? []) {
        registerCatalogNode(node);
      }
    }
  }

  for (const rawAllowed of allowedDeptSet) {
    const matches = catalogByToken.get(rawAllowed.toLowerCase()) ?? [];
    for (const node of matches) {
      for (const tok of node.tokens) {
        allowedDeptLowerSet.add(tok);
      }
    }
  }

  const memberDeptTokens = [
    member.deptId,
    member.primaryDeptId,
    member.l1DeptId,
    member.l2DeptId,
    member.l1DeptName,
    member.l2DeptName,
    ...(member.deptIds ?? []),
    ...(member.ancestorDeptIds ?? []),
    ...(member.departmentPath ?? []),
    ...(member.attributes?.deptIds ?? []),
    ...(member.attributes?.ancestorDeptIds ?? []),
  ]
    .map((v) => v?.trim() ?? '')
    .filter(Boolean);

  for (const rawToken of memberDeptTokens) {
    const lower = rawToken.toLowerCase();
    if (allowedDeptLowerSet.has(lower)) {
      return true;
    }

    const orgDept = deptById.get(rawToken) ?? deptByExternalId.get(lower);
    if (orgDept && isDeptOrAncestorAuthorized(orgDept.deptId, deptById, allowedDeptSet)) {
      return true;
    }

    const catalogNodes = catalogByToken.get(lower) ?? [];
    for (const startNode of catalogNodes) {
      let curr: CatalogNodeInfo | undefined = startNode;
      const visited = new Set<string>();
      while (curr && !visited.has(curr.key)) {
        visited.add(curr.key);
        if (curr.tokens.some((tok) => allowedDeptLowerSet.has(tok))) {
          return true;
        }
        curr = curr.parentKey ? catalogByKey.get(curr.parentKey) : undefined;
      }
    }
  }

  return false;
}

export function normalizeSelectedDeptIds(
  rawDeptIds: readonly string[],
  departments: readonly OrgDirectoryDepartmentRecord[],
): string[] {
  const activeByAnyId = new Map<string, string>();
  const deletedIds = new Set<string>();
  for (const dept of departments) {
    if (dept.isDeleted) {
      if (dept.deptId) deletedIds.add(dept.deptId);
      if (dept.externalId) deletedIds.add(dept.externalId);
      continue;
    }
    if (dept.deptId) {
      activeByAnyId.set(dept.deptId, dept.deptId);
    }
    if (dept.externalId && dept.deptId) {
      activeByAnyId.set(dept.externalId, dept.deptId);
    }
  }
  const result = new Set<string>();
  for (const raw of rawDeptIds) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const mapped = activeByAnyId.get(trimmed);
    if (mapped) {
      result.add(mapped);
    } else if (!deletedIds.has(trimmed)) {
      result.add(trimmed);
    }
  }
  return Array.from(result);
}

export function normalizeSelectedUserIds(
  rawUserIds: readonly string[],
  users: readonly OrgDirectoryUserRecord[],
): string[] {
  const activeByAnyId = new Map<string, string>();
  const inactiveIds = new Set<string>();
  for (const user of users) {
    const meta = extractOrgUserMeta(user);
    if (user.status !== 'active') {
      for (const candidate of meta.candidateIds) {
        inactiveIds.add(candidate);
      }
      continue;
    }
    for (const candidate of meta.candidateIds) {
      if (!activeByAnyId.has(candidate)) {
        activeByAnyId.set(candidate, user.userId);
      }
    }
  }
  const result = new Set<string>();
  for (const raw of rawUserIds) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const mapped = activeByAnyId.get(trimmed);
    if (mapped) {
      result.add(mapped);
    } else if (!inactiveIds.has(trimmed)) {
      result.add(trimmed);
    }
  }
  return Array.from(result);
}

export function removeDeptFromAllowlist(
  allowedDeptIds: readonly string[],
  dept: OrgDirectoryDepartmentRecord,
): string[] {
  const toRemove = new Set<string>([dept.deptId]);
  if (dept.externalId) toRemove.add(dept.externalId);
  return allowedDeptIds.filter((id) => !toRemove.has(id.trim()));
}

export function removeUserFromAllowlist(
  allowedUserIds: readonly string[],
  user: OrgDirectoryUserRecord,
): string[] {
  const meta = extractOrgUserMeta(user);
  const toRemove = new Set<string>(meta.candidateIds);
  return allowedUserIds.filter((id) => !toRemove.has(id.trim()));
}

export function removeUserEmailFromAllowlist(
  allowedEmails: readonly string[],
  user: OrgDirectoryUserRecord,
): string[] {
  const attrs = (user.attributes ?? {}) as OrgUserAttributes;
  const userEmailLower = typeof attrs.email === 'string' ? attrs.email.trim().toLowerCase() : '';
  if (!userEmailLower) {
    return [...allowedEmails];
  }
  return allowedEmails.filter((email) => email.trim().toLowerCase() !== userEmailLower);
}
