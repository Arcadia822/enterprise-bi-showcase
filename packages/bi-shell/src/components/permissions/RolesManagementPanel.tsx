import { useMemo } from 'react';
import { Globe, Lock, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import {
  DEFAULT_FALLBACK_ROLE_ID,
  PLATFORM_ADMIN_ROLE_ID,
  type PermissionRoleDefinition,
  type ProtectedAdminSummary,
  type UserRoleAssignmentsMap,
} from '@local-bi/contracts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { AvatarGroup } from '@local-bi/ui-kit/arc/avatar-group/avatar-group.tsx';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { IconButton } from '@local-bi/ui-kit/arc/icon-button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import { buildProtectedAdminCandidateIds } from './org-tree-utils.ts';
import {
  getDefaultRoleMembers,
  getRoleAssignedMemberDetails,
  isSuperAdminRoleDefinition,
  type UnifiedPermissionMember,
} from './policy-rules-utils.ts';
import styles from './RolesManagementPanel.module.css';

export interface RolesManagementPanelProps {
  readonly roles: readonly PermissionRoleDefinition[];
  readonly userRoleAssignments: UserRoleAssignmentsMap;
  readonly members: readonly UnifiedPermissionMember[];
  readonly authorizedMembers?: readonly UnifiedPermissionMember[];
  readonly protectedAdmins?: readonly ProtectedAdminSummary[];
  readonly deletingRoleId: string | null;
  readonly onCreateRole: () => void;
  readonly onEditRole: (role: PermissionRoleDefinition) => void;
  readonly onDeleteRole: (role: PermissionRoleDefinition) => void;
}

const MAX_STACKED_AVATARS = 4;

interface AdminMemberEntry {
  readonly member: UnifiedPermissionMember;
  readonly isEnvProtected: boolean;
}

export function RolesManagementPanel({
  roles,
  userRoleAssignments,
  members,
  authorizedMembers,
  protectedAdmins = [],
  deletingRoleId,
  onCreateRole,
  onEditRole,
  onDeleteRole,
}: RolesManagementPanelProps) {
  const { copy, privacyMask, maskName } = usePermissionsI18n();
  const tr = copy.rolesTab;
  const ta = copy.allowlist;

  const sortedRoles = useMemo(
    () =>
      [...roles]
        .filter(
          (role) =>
            role.id === PLATFORM_ADMIN_ROLE_ID ||
            role.id === DEFAULT_FALLBACK_ROLE_ID ||
            !isSuperAdminRoleDefinition(role),
        )
        .sort((a, b) => {
          const rank = (role: PermissionRoleDefinition): number => {
            if (role.id === PLATFORM_ADMIN_ROLE_ID) return 0;
            if (role.id === DEFAULT_FALLBACK_ROLE_ID || role.isBuiltin) return 2;
            return 1;
          };
          const rankDiff = rank(a) - rank(b);
          if (rankDiff !== 0) return rankDiff;
          return a.name.localeCompare(b.name);
        }),
    [roles],
  );

  const envProtectedAdminMembers = useMemo<UnifiedPermissionMember[]>(() => {
    const out: UnifiedPermissionMember[] = [];
    const seen = new Set<string>();
    for (const admin of protectedAdmins) {
      const uid = admin.userId?.trim();
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);
      out.push({
        userId: uid,
        displayName: admin.name?.trim() || admin.email?.trim() || uid,
        email: admin.email ?? undefined,
        deptId: admin.primaryDeptId,
        deptIds: admin.deptIds,
        deptLabel: '',
        avatarUrl: admin.avatarUrl,
        jobTitle: admin.jobTitle,
        candidateKeys: buildProtectedAdminCandidateIds(admin),
      });
    }
    return out;
  }, [protectedAdmins]);

  const defaultRoleMembers = getDefaultRoleMembers(
    authorizedMembers ?? members,
    userRoleAssignments,
    sortedRoles,
  );

  return (
    <div
      className={styles.root}
      data-testid="roles-management-panel"
      data-density="compact"
    >
      <div className={styles.header}>
        <div className={styles.headerMeta}>
          <h3 className={styles.title}>{copy.tabs.roles}</h3>
          <Badge size="sm" tone="neutral" data-testid="roles-count-badge">
            {`${sortedRoles.length} ${tr.countSuffix}`}
          </Badge>
        </div>

        <Button
          variant="primary"
          size="sm"
          data-testid="roles-create-btn"
          onClick={onCreateRole}
        >
          <Plus size={15} strokeWidth={2} aria-hidden="true" />
          <span>{tr.createBtn}</span>
        </Button>
      </div>

      <ScrollArea axis="vertical" className={styles.listScroll}>
        <div
          className={styles.list}
          data-testid="roles-list"
          data-density="compact"
        >
          <div className={styles.listHeader} data-testid="roles-list-header">
            <span>{tr.colRole}</span>
            <span>{tr.colMembers}</span>
            <span aria-hidden="true" />
          </div>
          {sortedRoles.map((role) => {
            const isBuiltinAdmin = role.id === PLATFORM_ADMIN_ROLE_ID;
            const isBuiltinDefault = role.id === DEFAULT_FALLBACK_ROLE_ID;
            const isBuiltin = Boolean(role.isBuiltin || isBuiltinAdmin || isBuiltinDefault);
            const isDeleting = deletingRoleId === role.id;
            const displayRoleName = isBuiltinAdmin
              ? ta.adminRoleBadge
              : isBuiltinDefault
                ? copy.rules.defaultTargetName
                : role.name;

            let roleMembers: UnifiedPermissionMember[];
            let adminMemberEntries: AdminMemberEntry[] = [];

            if (isBuiltinAdmin) {
              const details = getRoleAssignedMemberDetails(
                PLATFORM_ADMIN_ROLE_ID,
                userRoleAssignments,
                members,
              );
              const assignedMembers: UnifiedPermissionMember[] = [
                ...details.matchedMembers,
                ...details.unmatchedUserIds.map((uid) => ({
                  userId: uid,
                  displayName: uid,
                  deptLabel: '',
                  candidateKeys: [uid],
                })),
              ];
              const seenAdminIds = new Set<string>();
              for (const envAdmin of envProtectedAdminMembers) {
                seenAdminIds.add(envAdmin.userId);
                adminMemberEntries.push({ member: envAdmin, isEnvProtected: true });
              }
              for (const assigned of assignedMembers) {
                if (seenAdminIds.has(assigned.userId)) continue;
                seenAdminIds.add(assigned.userId);
                adminMemberEntries.push({ member: assigned, isEnvProtected: false });
              }
              roleMembers = adminMemberEntries.map((entry) => entry.member);
            } else if (isBuiltinDefault) {
              roleMembers = defaultRoleMembers;
            } else {
              const details = getRoleAssignedMemberDetails(role.id, userRoleAssignments, members);
              roleMembers = [
                ...details.matchedMembers,
                ...details.unmatchedUserIds.map((uid) => ({
                  userId: uid,
                  displayName: uid,
                  deptLabel: '',
                  candidateKeys: [uid],
                })),
              ];
            }

            const avatarMembers = roleMembers.map((m) => ({
              id: m.userId,
              name: maskName(m.displayName),
              src: privacyMask ? undefined : m.avatarUrl,
            }));

            return (
              <div
                key={role.id}
                className={styles.row}
                data-testid={`role-row-${role.id}`}
                data-builtin={isBuiltin ? 'true' : undefined}
                data-builtin-admin={isBuiltinAdmin ? 'true' : undefined}
              >
                <div className={styles.identityCell}>
                  <span
                    className={styles.roleIcon}
                    data-builtin={isBuiltin && !isBuiltinAdmin ? 'true' : undefined}
                    aria-hidden="true"
                  >
                    {isBuiltinDefault ? (
                      <Globe size={14} strokeWidth={1.85} />
                    ) : (
                      <ShieldCheck size={14} strokeWidth={1.85} />
                    )}
                  </span>
                  <div className={styles.nameLine}>
                    <span className={styles.roleName}>{displayRoleName}</span>
                    {isBuiltin && (
                      <Badge size="sm" tone="neutral" data-testid="role-builtin-badge">
                        {tr.builtinBadge}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className={styles.membersCell}>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={styles.membersTriggerBtn}
                        data-testid={`role-members-trigger-${role.id}`}
                        aria-label={`${displayRoleName}: ${roleMembers.length} ${tr.membersCountUnit}`}
                      >
                        {roleMembers.length > 0 ? (
                          <>
                            <span
                              className={styles.avatarStackWrap}
                              data-testid={`role-avatar-group-${role.id}`}
                            >
                              <AvatarGroup
                                members={avatarMembers}
                                max={MAX_STACKED_AVATARS}
                                size="sm"
                                masked={privacyMask}
                                showTooltip={false}
                                label={displayRoleName}
                              />
                            </span>
                            <span className={styles.memberCountText}>
                              {`${roleMembers.length} ${tr.membersCountUnit}`}
                            </span>
                          </>
                        ) : (
                          <span className={styles.mutedNote}>{tr.noMembersAssigned}</span>
                        )}
                      </button>
                    </PopoverTrigger>

                    <PopoverContent
                      align="start"
                      className={styles.membersPopoverContent}
                      data-testid={`role-members-popover-${role.id}`}
                    >
                      <div className={styles.membersPopoverHeader}>
                        <span className={styles.membersPopoverTitle}>{displayRoleName}</span>
                        <Badge size="sm" tone="neutral">
                          {`${roleMembers.length} ${tr.membersCountUnit}`}
                        </Badge>
                      </div>

                      {roleMembers.length === 0 ? (
                        <div
                          className={styles.membersPopoverEmpty}
                          data-testid={`role-members-empty-${role.id}`}
                        >
                          {tr.noMembersAssigned}
                        </div>
                      ) : (
                        <ScrollArea
                          axis="vertical"
                          overscroll="contain"
                          className={styles.membersPopoverScroll}
                          data-testid={`role-members-scroll-${role.id}`}
                        >
                          <div className={styles.membersPopoverList}>
                            {isBuiltinAdmin
                              ? adminMemberEntries.map(({ member: m, isEnvProtected }) => {
                                  const maskedDisplay = maskName(m.displayName);
                                  const deptText = m.deptLabel || ta.unassignedOrg;
                                  return (
                                    <div
                                      key={m.userId}
                                      className={styles.membersPopoverItem}
                                      data-testid={`role-member-item-${m.userId}`}
                                      data-env-protected={isEnvProtected ? 'true' : undefined}
                                    >
                                      <Avatar
                                        name={m.displayName}
                                        src={m.avatarUrl}
                                        masked={privacyMask}
                                        size="sm"
                                      />
                                      <div className={styles.membersPopoverItemCopy}>
                                        <span className={styles.membersPopoverItemName}>
                                          {maskedDisplay}
                                        </span>
                                        {isEnvProtected ? (
                                          <Badge
                                            size="sm"
                                            tone="neutral"
                                            outline
                                            data-testid={`role-member-env-locked-${m.userId}`}
                                            data-env-protected="true"
                                          >
                                            <Lock size={10} strokeWidth={2} aria-hidden="true" />
                                            <span>{tr.envLockedBadge}</span>
                                          </Badge>
                                        ) : (
                                          <span
                                            className={styles.membersPopoverItemDept}
                                            title={deptText}
                                          >
                                            {deptText}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })
                              : roleMembers.map((m) => {
                                  const maskedDisplay = maskName(m.displayName);
                                  const deptText = m.deptLabel || ta.unassignedOrg;
                                  return (
                                    <div
                                      key={m.userId}
                                      className={styles.membersPopoverItem}
                                      data-testid={`role-member-item-${m.userId}`}
                                    >
                                      <Avatar
                                        name={m.displayName}
                                        src={m.avatarUrl}
                                        masked={privacyMask}
                                        size="sm"
                                      />
                                      <div className={styles.membersPopoverItemCopy}>
                                        <span className={styles.membersPopoverItemName}>
                                          {maskedDisplay}
                                        </span>
                                        <span
                                          className={styles.membersPopoverItemDept}
                                          title={deptText}
                                        >
                                          {deptText}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                          </div>
                        </ScrollArea>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>

                <div className={styles.actionsCell}>
                  {!isBuiltin && (
                    <>
                      <IconButton
                        variant="ghost"
                        size="sm"
                        data-testid={`role-edit-btn-${role.id}`}
                        aria-label={tr.editBtn}
                        title={tr.editBtn}
                        disabled={deletingRoleId !== null}
                        onClick={() => onEditRole(role)}
                      >
                        <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        variant="danger"
                        size="sm"
                        loading={isDeleting}
                        data-testid={`role-delete-btn-${role.id}`}
                        aria-label={isDeleting ? tr.deleting : tr.deleteBtn}
                        title={tr.deleteBtn}
                        disabled={deletingRoleId !== null && !isDeleting}
                        onClick={() => onDeleteRole(role)}
                      >
                        <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                      </IconButton>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
}

export default RolesManagementPanel;
