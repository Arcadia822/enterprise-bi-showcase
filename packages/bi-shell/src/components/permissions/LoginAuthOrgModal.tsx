import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Loader2, X } from 'lucide-react';
import type {
  DirectoryUserItem,
  DirectoryUsersResponse,
  OrgDirectoryDepartmentRecord,
  OrgDirectoryUserRecord,
  OrgUserAttributes,
  ProtectedAdminSummary,
} from '@local-bi/contracts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Checkbox } from '@local-bi/ui-kit/arc/checkbox/checkbox.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import {
  buildDeptMap,
  buildSuperAdminMatcher,
  extractOrgUserMeta,
  getActiveOrgDepartments,
  getActiveOrgUsers,
  getDeptAncestors,
  getDeptLevelContent,
  isSuperAdminMember,
  normalizeSelectedDeptIds,
  normalizeSelectedUserIds,
} from './org-tree-utils.ts';
import styles from './LoginAuthOrgModal.module.css';

interface ResolvedMemberDisplay {
  readonly userId: string;
  readonly name: string;
  readonly jobTitle: string;
  readonly avatarUrl?: string;
  readonly deptLabel?: string;
  readonly email?: string;
  readonly candidateIds?: readonly string[];
}

export interface LoginAuthOrgModalProps {
  readonly open: boolean;
  readonly departments: readonly OrgDirectoryDepartmentRecord[];
  readonly users: readonly OrgDirectoryUserRecord[];
  readonly initialSelectedDeptIds: readonly string[];
  readonly initialSelectedUserIds: readonly string[];
  readonly protectedAdmins?: readonly ProtectedAdminSummary[];
  readonly envAdminSubjectIds?: readonly string[];
  readonly envAdminEmails?: readonly string[];
  readonly fetchProtected?: typeof fetch;
  readonly apiBaseUrl?: string;
  readonly onClose: () => void;
  readonly onConfirm: (selection: { deptIds: string[]; userIds: string[] }) => Promise<boolean>;
}

function OrgNodeIcon() {
  return (
    <span className={styles.orgIconCircle} aria-hidden="true">
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
        <circle cx="10" cy="4.5" r="2" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="5.2" cy="14.5" r="2" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="14.8" cy="14.5" r="2" stroke="currentColor" strokeWidth="1.6" />
        <path
          d="M10 6.5V10M10 10H5.2V12.5M10 10H14.8V12.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

function toggleSelectionId(list: readonly string[], id: string, checked: boolean): string[] {
  const set = new Set(list);
  if (checked) {
    set.add(id);
  } else {
    set.delete(id);
  }
  return Array.from(set);
}

export function LoginAuthOrgModal({
  open,
  departments,
  users,
  initialSelectedDeptIds,
  initialSelectedUserIds,
  protectedAdmins = [],
  envAdminSubjectIds = [],
  envAdminEmails = [],
  fetchProtected,
  apiBaseUrl,
  onClose,
  onConfirm,
}: LoginAuthOrgModalProps) {
  const { locale, copy, privacyMask, maskName } = usePermissionsI18n();
  const tp = copy.allowlist;
  const isZh = locale === 'zh';

  const activeDepts = useMemo(() => getActiveOrgDepartments(departments), [departments]);
  const activeUsers = useMemo(() => getActiveOrgUsers(users), [users]);
  const deptById = useMemo(() => buildDeptMap(activeDepts), [activeDepts]);

  const superAdminMatcher = useMemo(
    () => buildSuperAdminMatcher(protectedAdmins, envAdminSubjectIds, envAdminEmails),
    [protectedAdmins, envAdminSubjectIds, envAdminEmails],
  );

  const { userByAnyId, userDisplayById } = useMemo(() => {
    const byAny = new Map<string, OrgDirectoryUserRecord>();
    const byId = new Map<string, ResolvedMemberDisplay>();
    for (const user of activeUsers) {
      const meta = extractOrgUserMeta(user);
      const attrs = (user.attributes ?? {}) as OrgUserAttributes;
      const email = typeof attrs.email === 'string' ? attrs.email.trim() : undefined;
      for (const candidate of meta.candidateIds) {
        if (!byAny.has(candidate)) {
          byAny.set(candidate, user);
        }
      }
      const primaryDeptName = deptById.get(user.primaryDeptId)?.name ?? '';
      byId.set(user.userId, {
        userId: user.userId,
        name: user.displayName,
        jobTitle: meta.jobTitle,
        avatarUrl: meta.avatarUrl,
        deptLabel: primaryDeptName,
        email,
        candidateIds: meta.candidateIds,
      });
    }
    return { userByAnyId: byAny, userDisplayById: byId };
  }, [activeUsers, deptById]);

  const { pinnedSuperAdmins, pinnedSuperAdminIdSet } = useMemo(() => {
    const pinned: ResolvedMemberDisplay[] = [];
    const idSet = new Set<string>();
    const matchedEmails = new Set<string>();

    for (const user of activeUsers) {
      if (!isSuperAdminMember(user, superAdminMatcher)) continue;
      const meta = extractOrgUserMeta(user);
      const attrs = (user.attributes ?? {}) as OrgUserAttributes;
      const email = typeof attrs.email === 'string' ? attrs.email.trim().toLowerCase() : '';
      if (email) matchedEmails.add(email);
      for (const c of meta.candidateIds) {
        idSet.add(c);
      }
      idSet.add(user.userId);
      pinned.push({
        userId: user.userId,
        name: user.displayName,
        jobTitle: meta.jobTitle,
        avatarUrl: meta.avatarUrl,
        deptLabel: deptById.get(user.primaryDeptId)?.name ?? '',
        email: email || undefined,
        candidateIds: meta.candidateIds,
      });
    }

    for (const admin of protectedAdmins) {
      const adminTokens = [
        admin.userId,
        admin.externalSubjectId,
        admin.openId,
        admin.openId ? `feishu:${admin.openId}` : undefined,
        admin.unionId,
        admin.unionId ? `feishu:${admin.unionId}` : undefined,
      ]
        .map((v) => v?.trim() ?? '')
        .filter(Boolean);
      const adminEmail = admin.email?.trim().toLowerCase() ?? '';
      const alreadyIncluded =
        adminTokens.some((tok) => idSet.has(tok)) ||
        (adminEmail !== '' && matchedEmails.has(adminEmail));
      if (alreadyIncluded || !admin.userId) continue;
      for (const tok of adminTokens) {
        idSet.add(tok);
      }
      if (adminEmail) matchedEmails.add(adminEmail);
      pinned.push({
        userId: admin.userId,
        name: admin.name?.trim() || admin.email?.trim() || admin.userId,
        jobTitle: admin.jobTitle?.trim() ?? '',
        avatarUrl: admin.avatarUrl,
        deptLabel: admin.primaryDeptId ? (deptById.get(admin.primaryDeptId)?.name ?? '') : '',
        email: admin.email ?? undefined,
        candidateIds: adminTokens,
      });
    }

    return { pinnedSuperAdmins: pinned, pinnedSuperAdminIdSet: idSet };
  }, [activeUsers, deptById, protectedAdmins, superAdminMatcher]);

  const isSuperAdminId = useMemo(
    () => (rawUserId: string): boolean => {
      if (pinnedSuperAdminIdSet.has(rawUserId)) return true;
      const matched = userByAnyId.get(rawUserId);
      if (matched && isSuperAdminMember(matched, superAdminMatcher)) return true;
      return isSuperAdminMember({ userId: rawUserId }, superAdminMatcher);
    },
    [pinnedSuperAdminIdSet, superAdminMatcher, userByAnyId],
  );

  const isResolvedMemberSuperAdmin = useMemo(
    () => (member: ResolvedMemberDisplay): boolean => {
      if (pinnedSuperAdminIdSet.has(member.userId)) return true;
      const matched = userByAnyId.get(member.userId);
      if (matched && isSuperAdminMember(matched, superAdminMatcher)) return true;
      return isSuperAdminMember(
        {
          userId: member.userId,
          email: member.email,
          candidateIds: member.candidateIds,
        },
        superAdminMatcher,
      );
    },
    [pinnedSuperAdminIdSet, superAdminMatcher, userByAnyId],
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [currentDeptId, setCurrentDeptId] = useState<string | null>(null);
  const [selectedDeptIds, setSelectedDeptIds] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<readonly ResolvedMemberDisplay[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cachedSearchDisplay, setCachedSearchDisplay] = useState<
    ReadonlyMap<string, ResolvedMemberDisplay>
  >(() => new Map());

  const searchSeqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  // Initialize modal draft state ONLY on false -> true open transition (never wipe mid-interaction)
  useEffect(() => {
    const justOpened = !wasOpenRef.current && open;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setSearchQuery('');
    setCurrentDeptId(null);
    setSelectedDeptIds(normalizeSelectedDeptIds(initialSelectedDeptIds, departments));
    setSelectedUserIds(
      normalizeSelectedUserIds(initialSelectedUserIds, users).filter((id) => !isSuperAdminId(id)),
    );
    setSearchResults([]);
    setSearching(false);
    setSaving(false);
  }, [open, initialSelectedDeptIds, initialSelectedUserIds, departments, users, isSuperAdminId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    const controller = new AbortController();
    setSearchResults([]);
    setSearching(true);

    const resolveDirectoryItem = (item: DirectoryUserItem): ResolvedMemberDisplay => {
      const candidateKeys = [
        item.userId,
        item.open_id,
        item.open_id ? `feishu:${item.open_id}` : undefined,
        item.union_id,
        item.union_id ? `feishu:${item.union_id}` : undefined,
      ]
        .map((v) => v?.trim() ?? '')
        .filter(Boolean);

      for (const key of candidateKeys) {
        const matched = userByAnyId.get(key);
        if (matched) {
          const meta = extractOrgUserMeta(matched);
          const deptLabel =
            item.l2DeptName ||
            item.l1DeptName ||
            item.departmentPath.filter(Boolean).join(' / ') ||
            deptById.get(matched.primaryDeptId)?.name ||
            '';
          return {
            userId: matched.userId,
            name: item.name || matched.displayName,
            jobTitle: item.jobTitle?.trim() || meta.jobTitle,
            avatarUrl: item.avatarUrl || meta.avatarUrl,
            deptLabel,
            email: item.email?.trim() || undefined,
            candidateIds: Array.from(new Set([...meta.candidateIds, ...candidateKeys])),
          };
        }
      }

      const fallbackId = item.userId.trim();
      const deptLabel =
        item.l2DeptName ||
        item.l1DeptName ||
        item.departmentPath.filter(Boolean).join(' / ') ||
        '';
      return {
        userId: fallbackId,
        name: item.name,
        jobTitle: item.jobTitle?.trim() ?? '',
        avatarUrl: item.avatarUrl,
        deptLabel,
        email: item.email?.trim() || undefined,
        candidateIds: candidateKeys,
      };
    };

    const runLocalFallbackSearch = (): ResolvedMemberDisplay[] => {
      const qLower = trimmed.toLowerCase();
      return activeUsers
        .filter((u) => {
          const meta = extractOrgUserMeta(u);
          const deptName = deptById.get(u.primaryDeptId)?.name ?? '';
          return (
            u.displayName.toLowerCase().includes(qLower) ||
            meta.jobTitle.toLowerCase().includes(qLower) ||
            deptName.toLowerCase().includes(qLower)
          );
        })
        .slice(0, 30)
        .map((u) => {
          const meta = extractOrgUserMeta(u);
          return {
            userId: u.userId,
            name: u.displayName,
            jobTitle: meta.jobTitle,
            avatarUrl: meta.avatarUrl,
            deptLabel: deptById.get(u.primaryDeptId)?.name ?? '',
          };
        });
    };

    const runSearch = async () => {
      if (typeof fetchProtected !== 'function') {
        if (searchSeqRef.current === seq) {
          setSearchResults(runLocalFallbackSearch());
          setSearching(false);
        }
        return;
      }

      try {
        const base = apiBaseUrl?.trim().replace(/\/+$/, '') ?? '';
        const path = `/api/directory/users?q=${encodeURIComponent(trimmed)}&limit=30`;
        const url = base ? `${base}${path}` : path;
        const res = await fetchProtected(url, { signal: controller.signal });
        if (controller.signal.aborted || searchSeqRef.current !== seq) return;
        if (!res.ok) {
          setSearchResults(runLocalFallbackSearch());
          return;
        }
        const payload = (await res.json()) as DirectoryUsersResponse;
        if (controller.signal.aborted || searchSeqRef.current !== seq) return;

        const rawItems = Array.isArray(payload.users) ? payload.users : [];
        const serverFiltered =
          payload.total !== undefined || payload.hasMore !== undefined;
        const qLower = trimmed.toLowerCase();
        const filteredItems = serverFiltered
          ? rawItems
          : rawItems.filter((item) => {
              const deptText = [
                item.l1DeptName,
                item.l2DeptName,
                ...(item.departmentPath ?? []),
              ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
              return (
                item.name.toLowerCase().includes(qLower) ||
                (item.jobTitle ?? '').toLowerCase().includes(qLower) ||
                deptText.includes(qLower)
              );
            });

        const resolved: ResolvedMemberDisplay[] = [];
        const seenIds = new Set<string>();
        for (const item of filteredItems.slice(0, 30)) {
          const mapped = resolveDirectoryItem(item);
          if (!mapped.userId || seenIds.has(mapped.userId)) continue;
          seenIds.add(mapped.userId);
          resolved.push(mapped);
        }

        setCachedSearchDisplay((prev) => {
          const next = new Map(prev);
          for (const item of resolved) {
            next.set(item.userId, item);
          }
          return next;
        });
        setSearchResults(resolved);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        if (searchSeqRef.current === seq) {
          setSearchResults(runLocalFallbackSearch());
        }
      } finally {
        if (!controller.signal.aborted && searchSeqRef.current === seq) {
          setSearching(false);
        }
      }
    };

    void runSearch();

    return () => {
      controller.abort();
    };
  }, [open, searchQuery, fetchProtected, activeUsers, deptById, userByAnyId]);

  const levelContent = useMemo(
    () => getDeptLevelContent(activeDepts, activeUsers, currentDeptId),
    [activeDepts, activeUsers, currentDeptId],
  );

  const matchedSearchDepts = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    if (!qLower) return [];
    const directMatches: Array<{ dept: OrgDirectoryDepartmentRecord; ancestorPath: string }> = [];
    const ancestorMatches: Array<{ dept: OrgDirectoryDepartmentRecord; ancestorPath: string }> = [];
    for (const dept of activeDepts) {
      const ancestorNames = getDeptAncestors(dept.deptId, deptById).map((d) => d.name);
      const ancestorPath = ancestorNames.join(' / ');
      const fullPath = [...ancestorNames, dept.name].join(' / ').toLowerCase();
      if (dept.name.toLowerCase().includes(qLower)) {
        directMatches.push({ dept, ancestorPath });
      } else if (ancestorPath.toLowerCase().includes(qLower) || fullPath.includes(qLower)) {
        ancestorMatches.push({ dept, ancestorPath });
      }
    }
    return [...directMatches, ...ancestorMatches];
  }, [activeDepts, deptById, searchQuery]);

  const toggleDeptSelection = (deptId: string) => {
    setSelectedDeptIds((prev) =>
      toggleSelectionId(prev, deptId, !prev.includes(deptId)),
    );
  };

  const toggleUserSelection = (userId: string) => {
    if (isSuperAdminId(userId)) return;
    setSelectedUserIds((prev) =>
      toggleSelectionId(prev, userId, !prev.includes(userId)),
    );
  };

  if (!open) return null;

  const selectedDeptSet = new Set(selectedDeptIds);
  const nonSuperAdminSelectedUserIds = selectedUserIds.filter((id) => !isSuperAdminId(id));
  const selectedUserSet = new Set(nonSuperAdminSelectedUserIds);
  const totalSelected =
    selectedDeptIds.length + nonSuperAdminSelectedUserIds.length + pinnedSuperAdmins.length;
  const isSearchMode = searchQuery.trim().length > 0;

  const handleConfirm = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ok = await onConfirm({
        deptIds: selectedDeptIds,
        userIds: nonSuperAdminSelectedUserIds,
      });
      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      data-testid="login-auth-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-auth-modal-title"
        data-testid="login-auth-modal"
      >
        <header className={styles.header}>
          <h3 id="login-auth-modal-title" className={styles.title}>
            {tp.addAuthTitle}
          </h3>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label={tp.modalCancel}
            data-testid="login-auth-modal-close"
            disabled={saving}
            onClick={onClose}
          >
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.splitContainer}>
          <div className={styles.leftPane}>
            <div className={styles.searchWrap}>
              <div className={styles.searchBox}>
                <input
                  ref={searchInputRef}
                  type="text"
                  className={styles.searchInput}
                  data-testid="login-auth-modal-search"
                  placeholder={tp.modalSearchPlaceholder}
                  aria-label={tp.modalSearchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    className={styles.clearBtn}
                    data-testid="login-auth-modal-search-clear"
                    aria-label={isZh ? '清空搜索' : 'Clear search'}
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                  >
                    <X size={11} strokeWidth={2.4} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {!isSearchMode && (
              <nav
                className={styles.breadcrumbBar}
                aria-label={tp.orgRootLabel}
                data-testid="login-auth-modal-breadcrumb"
              >
                {levelContent.ancestors.length === 0 ? (
                  <span className={styles.breadcrumbCurrent}>{tp.orgRootLabel}</span>
                ) : (
                  <button
                    type="button"
                    className={styles.breadcrumbLink}
                    data-testid="modal-breadcrumb-root"
                    onClick={() => setCurrentDeptId(null)}
                  >
                    {tp.orgRootLabel}
                  </button>
                )}
                {levelContent.ancestors.map((anc, idx) => {
                  const isLast = idx === levelContent.ancestors.length - 1;
                  return (
                    <span key={anc.deptId} className={styles.breadcrumbSegment}>
                      <ChevronRight
                        size={13}
                        strokeWidth={1.75}
                        className={styles.breadcrumbChevron}
                        aria-hidden="true"
                      />
                      {isLast ? (
                        <span className={styles.breadcrumbCurrent}>{anc.name}</span>
                      ) : (
                        <button
                          type="button"
                          className={styles.breadcrumbLink}
                          data-testid={`modal-breadcrumb-${anc.deptId}`}
                          onClick={() => setCurrentDeptId(anc.deptId)}
                        >
                          {anc.name}
                        </button>
                      )}
                    </span>
                  );
                })}
              </nav>
            )}

            <ScrollArea
              axis="vertical"
              overscroll="contain"
              className={styles.listScroll}
              viewportClassName={styles.listScrollViewport}
            >
              {isSearchMode ? (
                <>
                  {searching && searchResults.length === 0 && matchedSearchDepts.length === 0 ? (
                    <div className={styles.emptyNotice} data-testid="modal-search-loading">
                      <Loader2 size={15} className={styles.spinner} aria-hidden="true" />
                      <span>{isZh ? '正在搜索…' : 'Searching…'}</span>
                    </div>
                  ) : !searching && searchResults.length === 0 && matchedSearchDepts.length === 0 ? (
                    <div className={styles.emptyNotice}>{tp.noMembersMatch}</div>
                  ) : (
                    <>
                      {matchedSearchDepts.length > 0 && (
                        <div className={styles.searchSection} data-testid="modal-search-depts-section">
                          <div className={styles.searchSectionTitle}>{tp.modalSearchDeptsLabel}</div>
                          {matchedSearchDepts.map(({ dept, ancestorPath }) => {
                            const checked = selectedDeptSet.has(dept.deptId);
                            return (
                              <div
                                key={dept.deptId}
                                className={styles.itemRow}
                                data-selected={checked ? 'true' : undefined}
                                data-testid={`modal-dept-row-${dept.deptId}`}
                                onClick={() => toggleDeptSelection(dept.deptId)}
                              >
                                <div className={styles.itemMain}>
                                  <Checkbox
                                    data-testid={`modal-dept-check-${dept.deptId}`}
                                    aria-label={dept.name}
                                    checked={checked}
                                    onClick={(e) => e.stopPropagation()}
                                    onCheckedChange={(next) =>
                                      setSelectedDeptIds((prev) =>
                                        toggleSelectionId(prev, dept.deptId, next === true),
                                      )
                                    }
                                  />
                                  <OrgNodeIcon />
                                  <div className={styles.itemCopy}>
                                    <span className={styles.itemTitle}>{dept.name}</span>
                                    {ancestorPath && (
                                      <span className={styles.itemSubtitle}>{ancestorPath}</span>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className={styles.drilldownBtn}
                                  data-testid={`modal-dept-drilldown-${dept.deptId}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSearchQuery('');
                                    setCurrentDeptId(dept.deptId);
                                  }}
                                >
                                  <span>{tp.modalSubDept}</span>
                                  <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {(searchResults.length > 0 || searching) && (
                        <div className={styles.searchSection} data-testid="modal-search-members-section">
                          <div className={styles.searchSectionTitle}>{tp.modalSearchMembersLabel}</div>
                          {searching && (
                            <div
                              className={styles.inlineSearching}
                              data-testid="modal-search-members-loading"
                            >
                              <Loader2 size={13} className={styles.spinner} aria-hidden="true" />
                              <span>{isZh ? '正在搜索成员…' : 'Searching members…'}</span>
                            </div>
                          )}
                          {searchResults.map((member) => {
                            const locked = isResolvedMemberSuperAdmin(member);
                            const checked = locked || selectedUserSet.has(member.userId);
                            const subtitle = member.jobTitle || member.deptLabel || '';
                            return (
                              <div
                                key={member.userId}
                                className={styles.itemRow}
                                data-selected={checked ? 'true' : undefined}
                                data-locked={locked ? 'true' : undefined}
                                data-testid={`modal-member-row-${member.userId}`}
                                onClick={() => {
                                  if (!locked) toggleUserSelection(member.userId);
                                }}
                              >
                                <div className={styles.itemMain}>
                                  <Checkbox
                                    data-testid={`modal-member-check-${member.userId}`}
                                    data-locked={locked ? 'true' : undefined}
                                    aria-label={maskName(member.name)}
                                    checked={checked}
                                    disabled={locked}
                                    onClick={(e) => e.stopPropagation()}
                                    onCheckedChange={(next) => {
                                      if (locked) return;
                                      setSelectedUserIds((prev) =>
                                        toggleSelectionId(prev, member.userId, next === true),
                                      );
                                    }}
                                  />
                                  <Avatar
                                    name={member.name}
                                    src={member.avatarUrl}
                                    masked={privacyMask}
                                    size="sm"
                                    className={styles.avatar32}
                                  />
                                  <div className={styles.itemCopy}>
                                    <span className={styles.itemTitle}>{maskName(member.name)}</span>
                                    {subtitle && <span className={styles.itemSubtitle}>{subtitle}</span>}
                                  </div>
                                </div>
                                {locked && (
                                  <Badge size="sm" tone="warning" data-testid="modal-super-admin-badge">
                                    {tp.superAdminBadge}
                                  </Badge>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  {levelContent.subDepartments.length === 0 && levelContent.members.length === 0 ? (
                    <div className={styles.emptyNotice}>{tp.noOrgItems}</div>
                  ) : (
                    <>
                      {levelContent.subDepartments.map((dept) => {
                        const checked = selectedDeptSet.has(dept.deptId);
                        return (
                          <div
                            key={dept.deptId}
                            className={styles.itemRow}
                            data-selected={checked ? 'true' : undefined}
                            data-testid={`modal-dept-row-${dept.deptId}`}
                            onClick={() => toggleDeptSelection(dept.deptId)}
                          >
                            <div className={styles.itemMain}>
                              <Checkbox
                                data-testid={`modal-dept-check-${dept.deptId}`}
                                aria-label={dept.name}
                                checked={checked}
                                onClick={(e) => e.stopPropagation()}
                                onCheckedChange={(next) =>
                                  setSelectedDeptIds((prev) =>
                                    toggleSelectionId(prev, dept.deptId, next === true),
                                  )
                                }
                              />
                              <OrgNodeIcon />
                              <div className={styles.itemCopy}>
                                <span className={styles.itemTitle}>{dept.name}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              className={styles.drilldownBtn}
                              data-testid={`modal-dept-drilldown-${dept.deptId}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCurrentDeptId(dept.deptId);
                              }}
                            >
                              <span>{tp.modalSubDept}</span>
                              <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}

                      {levelContent.members.map((user) => {
                        const meta = extractOrgUserMeta(user);
                        const locked = isSuperAdminMember(user, superAdminMatcher);
                        const checked = locked || selectedUserSet.has(user.userId);
                        return (
                          <div
                            key={user.userId}
                            className={styles.itemRow}
                            data-selected={checked ? 'true' : undefined}
                            data-locked={locked ? 'true' : undefined}
                            data-testid={`modal-member-row-${user.userId}`}
                            onClick={() => {
                              if (!locked) toggleUserSelection(user.userId);
                            }}
                          >
                            <div className={styles.itemMain}>
                              <Checkbox
                                data-testid={`modal-member-check-${user.userId}`}
                                data-locked={locked ? 'true' : undefined}
                                aria-label={maskName(user.displayName)}
                                checked={checked}
                                disabled={locked}
                                onClick={(e) => e.stopPropagation()}
                                onCheckedChange={(next) => {
                                  if (locked) return;
                                  setSelectedUserIds((prev) =>
                                    toggleSelectionId(prev, user.userId, next === true),
                                  );
                                }}
                              />
                              <Avatar
                                name={user.displayName}
                                src={meta.avatarUrl}
                                masked={privacyMask}
                                size="sm"
                                className={styles.avatar32}
                              />
                              <div className={styles.itemCopy}>
                                <span className={styles.itemTitle}>
                                  {maskName(user.displayName)}
                                </span>
                                {meta.jobTitle && (
                                  <span className={styles.itemSubtitle}>{meta.jobTitle}</span>
                                )}
                              </div>
                            </div>
                            {locked && (
                              <Badge size="sm" tone="warning" data-testid="modal-super-admin-badge">
                                {tp.superAdminBadge}
                              </Badge>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </ScrollArea>
          </div>

          <div className={styles.rightPane}>
            <div className={styles.selectedHeader} data-testid="login-auth-selected-count">
              {isZh ? `已选：${totalSelected} 个` : `Selected: ${totalSelected}`}
            </div>

            <ScrollArea
              axis="vertical"
              overscroll="contain"
              className={styles.selectedList}
              viewportClassName={styles.selectedListViewport}
            >
              {selectedDeptIds.map((deptId) => {
                const dept = deptById.get(deptId);
                const deptName = dept?.name ?? deptId;
                return (
                  <div key={deptId} className={styles.selectedRow}>
                    <div className={styles.itemMain}>
                      <OrgNodeIcon />
                      <div className={styles.itemCopy}>
                        <span className={styles.itemTitle}>{deptName}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.removeSelectedBtn}
                      data-testid={`modal-selected-remove-${deptId}`}
                      aria-label={isZh ? `移除 ${deptName}` : `Remove ${deptName}`}
                      onClick={() =>
                        setSelectedDeptIds((prev) => prev.filter((id) => id !== deptId))
                      }
                    >
                      <X size={14} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}

              {pinnedSuperAdmins.map((admin) => (
                <div
                  key={`pinned-${admin.userId}`}
                  className={styles.selectedRow}
                  data-locked="true"
                  data-testid={`modal-selected-row-${admin.userId}`}
                >
                  <div className={styles.itemMain}>
                    <Avatar
                      name={admin.name}
                      src={admin.avatarUrl}
                      masked={privacyMask}
                      size="sm"
                      className={styles.avatar32}
                    />
                    <div className={styles.itemCopy}>
                      <span className={styles.itemTitle}>{maskName(admin.name)}</span>
                      {admin.jobTitle && (
                        <span className={styles.itemSubtitle}>{admin.jobTitle}</span>
                      )}
                    </div>
                  </div>
                  <Badge size="sm" tone="warning" data-testid="modal-super-admin-badge">
                    {tp.superAdminBadge}
                  </Badge>
                </div>
              ))}

              {nonSuperAdminSelectedUserIds.map((userId) => {
                const display =
                  userDisplayById.get(userId) ??
                  cachedSearchDisplay.get(userId) ?? {
                    userId,
                    name: userId,
                    jobTitle: '',
                  };
                return (
                  <div
                    key={userId}
                    className={styles.selectedRow}
                    data-testid={`modal-selected-row-${userId}`}
                  >
                    <div className={styles.itemMain}>
                      <Avatar
                        name={display.name}
                        src={display.avatarUrl}
                        masked={privacyMask}
                        size="sm"
                        className={styles.avatar32}
                      />
                      <div className={styles.itemCopy}>
                        <span className={styles.itemTitle}>{maskName(display.name)}</span>
                        {display.jobTitle && (
                          <span className={styles.itemSubtitle}>{display.jobTitle}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.removeSelectedBtn}
                      data-testid={`modal-selected-remove-${userId}`}
                      aria-label={
                        isZh ? `移除 ${maskName(display.name)}` : `Remove ${maskName(display.name)}`
                      }
                      onClick={() =>
                        setSelectedUserIds((prev) => prev.filter((id) => id !== userId))
                      }
                    >
                      <X size={14} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </ScrollArea>
          </div>
        </div>

        <footer className={styles.footer}>
          <Button
            variant="secondary"
            size="sm"
            data-testid="login-auth-modal-cancel"
            disabled={saving}
            onClick={onClose}
          >
            {tp.modalCancel}
          </Button>
          <Button
            variant="primary"
            size="sm"
            className={styles.confirmBtn}
            data-testid="login-auth-modal-confirm"
            loading={saving}
            disabled={saving}
            onClick={() => void handleConfirm()}
          >
            {tp.modalConfirm}
          </Button>
        </footer>
      </div>
    </div>
  );
}

export default LoginAuthOrgModal;
