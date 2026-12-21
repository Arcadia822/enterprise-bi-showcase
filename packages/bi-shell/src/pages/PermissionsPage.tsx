import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_FALLBACK_ROLE_ID,
  PLATFORM_ADMIN_ROLE_ID,
  type AdminPermissionsConfigResponse,
  type AdminPermissionsRoleMutationResponse,
  type AdminPermissionsRuleMutationResponse,
  type AdminPermissionsUpdateResponse,
  type AuthSessionView,
  type AuthUserIdentity,
  type DirectoryUserItem,
  type DomainPermissionsCatalog,
  type EffectivePermissionsResponse,
  type Locale,
  type LoginAllowlistConfig,
  type OrgDirectoryDepartmentRecord,
  type OrgDirectoryResponse,
  type OrgDirectorySnapshot,
  type OrgDirectoryUserRecord,
  type OrgUserAttributes,
  type PermissionRoleDefinition,
  type PermissionRuleV2,
  type PermissionRuleV2Input,
  type ProtectedAdminSummary,
  type SimulatedEffectivePermissions,
  type UserRoleAssignmentsMap,
} from '@local-bi/contracts';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { IconButton } from '@local-bi/ui-kit/arc/icon-button';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { Switch } from '@local-bi/ui-kit/arc/switch/switch.tsx';
import { useToastStack } from '@local-bi/ui-kit/arc/toast-stack/toast-stack.tsx';
import {
  useAppShellHeader,
  useOptionalAppShell,
  type AppShellHeaderConfig,
} from '../AppShellContext.tsx';
import { AuthorizedMembersTable } from '../components/permissions/AuthorizedMembersTable.tsx';
import {
  buildAuthorizedFlatTableModel,
  buildBatchRoleAssignmentsPayload,
  removeDirectMembersFromAllowlist,
  type AuthorizedDeptChipItem,
  type AuthorizedFlatMemberRow,
} from '../components/permissions/authorized-members-table-utils.ts';
import type { SimulatorMember } from '../components/permissions/EffectivePermissionsSimulator.tsx';
import { PermissionsConfirmDialog } from '../components/permissions/PermissionsConfirmDialog.tsx';
import {
  PermissionsI18nProvider,
  getDefaultPermissionsPageCopy,
  type PermissionsPageCopy,
} from '../components/permissions/permissions-i18n.tsx';
import { RoleEditorModal } from '../components/permissions/RoleEditorModal.tsx';
import { RolesManagementPanel } from '../components/permissions/RolesManagementPanel.tsx';
import {
  buildSuperAdminMatcher,
  isSuperAdminMember,
  removeDeptFromAllowlist,
} from '../components/permissions/org-tree-utils.ts';
import {
  buildUnifiedPermissionMembers,
  countMembersPerRole,
  expandLookupKeys,
  isSuperAdminRoleDefinition,
  type UnifiedPermissionMember,
} from '../components/permissions/policy-rules-utils.ts';
import {
  formatScopeBadgeItems,
  summarizeRulePermissions,
} from '../components/permissions/rule-studio-utils.ts';
import { optimizeFeishuAvatarUrl } from '../components/workbench/AvatarUrl.ts';
import { maskSensitiveEmail, maskSensitiveName } from '../privacy.ts';
import styles from './PermissionsPage.module.css';

const RuleStudioEditor = lazy(() =>
  import('../components/permissions/RuleStudioEditor.tsx').then((m) => ({
    default: m.RuleStudioEditor,
  })),
);
const EffectivePermissionsSimulator = lazy(() =>
  import('../components/permissions/EffectivePermissionsSimulator.tsx').then((m) => ({
    default: m.EffectivePermissionsSimulator,
  })),
);
const LoginAuthOrgModal = lazy(() =>
  import('../components/permissions/LoginAuthOrgModal.tsx').then((m) => ({
    default: m.LoginAuthOrgModal,
  })),
);

export type PermissionsTabId = 'allowlist' | 'roles' | 'rules' | 'preview';

export interface AppPermissionsPageProps {
  readonly domainId?: string;
  readonly activeTab?: PermissionsTabId;
  readonly defaultTab?: PermissionsTabId;
  readonly onActiveTabChange?: (tab: PermissionsTabId) => void;
  readonly showBuiltInTabs?: boolean;
  readonly locale?: Locale;
  readonly privacyMask?: boolean;
  readonly maskName?: (name: string) => string;
  readonly maskEmail?: (email: string) => string;
  readonly copy?: PermissionsPageCopy;
  readonly pageLabelFallbacks?: Readonly<Record<string, string>>;
  readonly dataSourceLabelFallbacks?: Readonly<Record<string, string>>;
  readonly apiBaseUrl?: string;
  readonly fetchProtected?: typeof fetch;
  readonly authUser?: AuthUserIdentity | null;
  readonly authSession?: AuthSessionView | null;
  readonly isGuest?: boolean;
  readonly isAdmin?: boolean;
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
  readonly effectivePolicyRevision?: number;
  readonly directoryUsers?: readonly DirectoryUserItem[];
  readonly onRefreshEffectivePermissions?: () => Promise<unknown> | void;
  readonly onOrgSnapshotLoaded?: (snapshot: OrgDirectorySnapshot | null) => void;
  readonly foldSameLabelParentChild?: boolean;
  readonly sampleRowsByDataSource?: Readonly<
    Record<string, readonly Readonly<Record<string, unknown>>[]>
  >;
  readonly evaluateLocalSimulation?: (
    member: SimulatorMember,
  ) => SimulatedEffectivePermissions | null;
}

type EditingRuleState =
  | { readonly mode: 'create' }
  | { readonly mode: 'edit'; readonly rule: PermissionRuleV2 }
  | null;

interface RoleEditorModalState {
  readonly open: boolean;
  readonly mode: 'create' | 'edit';
  readonly role: PermissionRoleDefinition | null;
}

interface ConfirmDialogState {
  readonly title: string;
  readonly message: string;
  readonly impact?: string;
  readonly onConfirm: () => Promise<void>;
}

const EMPTY_ORG_DEPTS: readonly OrgDirectoryDepartmentRecord[] = [];
const EMPTY_ORG_USERS: readonly OrgDirectoryUserRecord[] = [];
const EMPTY_DIRECTORY_USERS: readonly DirectoryUserItem[] = [];

export interface PermissionsSwrCacheEntry {
  readonly generation: number;
  readonly userId: string;
  readonly policyRevision: number;
  readonly configEtag: string | null;
  readonly orgEtag: string | null;
  readonly configData: AdminPermissionsConfigResponse;
  readonly orgSnapshot: OrgDirectorySnapshot | null;
  readonly updatedAt: number;
}

let swrCacheGeneration = 0;
let permissionsSwrCacheByFetch = new WeakMap<
  typeof fetch,
  Map<string, PermissionsSwrCacheEntry>
>();
const boundPurgeWindows = new WeakSet<object>();

export function clearPermissionsSwrCache(): void {
  swrCacheGeneration += 1;
  permissionsSwrCacheByFetch = new WeakMap();
}

function ensurePermissionsPurgeListener(): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  if (!boundPurgeWindows.has(window)) {
    boundPurgeWindows.add(window);
    window.addEventListener('bi:cache-purge', clearPermissionsSwrCache);
  }
}

ensurePermissionsPurgeListener();

function resolvePermApiUrl(path: string, apiBaseUrl?: string): string {
  const base = apiBaseUrl?.trim().replace(/\/+$/, '') ?? '';
  return base ? `${base}${path}` : path;
}

function buildPermissionsSwrKey(
  userId: string,
  sessionId?: string | null,
  domainId?: string | null,
  apiBaseUrl?: string | null,
): string {
  const uid = userId.trim();
  if (!uid) {
    return '';
  }
  const normDomain = domainId?.trim() || 'default';
  const normBase = apiBaseUrl?.trim().replace(/\/+$/, '') ?? '';
  return `${normDomain}::${normBase}::${uid}::${sessionId ?? 'default'}`;
}

function readPermissionsSwrCache(
  fetchImpl: typeof fetch | undefined,
  key: string,
): PermissionsSwrCacheEntry | null {
  if (!fetchImpl || !key) {
    return null;
  }
  const bucket = permissionsSwrCacheByFetch.get(fetchImpl);
  if (!bucket) {
    return null;
  }
  const entry = bucket.get(key);
  if (!entry || entry.generation !== swrCacheGeneration) {
    return null;
  }
  return entry;
}

function writePermissionsSwrCache(
  fetchImpl: typeof fetch | undefined,
  key: string,
  entry: Omit<PermissionsSwrCacheEntry, 'generation'>,
): void {
  if (!fetchImpl || !key) {
    return;
  }
  ensurePermissionsPurgeListener();
  let bucket = permissionsSwrCacheByFetch.get(fetchImpl);
  if (!bucket) {
    bucket = new Map();
    permissionsSwrCacheByFetch.set(fetchImpl, bucket);
  }
  bucket.set(key, {
    ...entry,
    generation: swrCacheGeneration,
  });
}

function compactSnapshotAvatars(
  snapshot: OrgDirectorySnapshot | null,
): OrgDirectorySnapshot | null {
  if (!snapshot || !Array.isArray(snapshot.users) || snapshot.users.length === 0) {
    return snapshot;
  }
  let mutated = false;
  const nextUsers = snapshot.users.map((user) => {
    const attrs = user.attributes as Record<string, unknown> | undefined;
    const rawAvatar = typeof attrs?.avatarUrl === 'string' ? attrs.avatarUrl : undefined;
    if (!rawAvatar) {
      return user;
    }
    const compact = optimizeFeishuAvatarUrl(rawAvatar, 72);
    if (!compact || compact === rawAvatar) {
      return user;
    }
    mutated = true;
    return {
      ...user,
      attributes: {
        ...attrs,
        avatarUrl: compact,
      },
    };
  });
  return mutated ? { ...snapshot, users: nextUsers } : snapshot;
}

function compactProtectedAdminAvatars(
  admins: readonly ProtectedAdminSummary[],
): readonly ProtectedAdminSummary[] {
  if (!Array.isArray(admins) || admins.length === 0) {
    return admins;
  }
  let mutated = false;
  const next = admins.map((admin) => {
    if (!admin.avatarUrl) {
      return admin;
    }
    const compact = optimizeFeishuAvatarUrl(admin.avatarUrl, 72);
    if (!compact || compact === admin.avatarUrl) {
      return admin;
    }
    mutated = true;
    return { ...admin, avatarUrl: compact };
  });
  return mutated ? next : admins;
}

function PermissionsSubViewFallback({ label }: { readonly label: string }) {
  return (
    <div
      className={styles.loadingWrap}
      role="status"
      aria-live="polite"
      data-testid="permissions-subview-fallback"
    >
      <Loader2 size={18} strokeWidth={1.75} className={styles.spinner} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

const FALLBACK_BUILTIN_ROLE: PermissionRoleDefinition = {
  id: DEFAULT_FALLBACK_ROLE_ID,
  name: '成员',
  description: '',
  isBuiltin: true,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

const FALLBACK_BUILTIN_ADMIN_ROLE: PermissionRoleDefinition = {
  id: PLATFORM_ADMIN_ROLE_ID,
  name: '管理员',
  description: '',
  isBuiltin: true,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

function ensureBuiltinRoles(
  rawRoles: readonly PermissionRoleDefinition[] | undefined,
): PermissionRoleDefinition[] {
  const list = rawRoles && rawRoles.length > 0 ? [...rawRoles] : [];
  const hasDefault = list.some((r) => r.id === DEFAULT_FALLBACK_ROLE_ID);
  const hasAdmin = list.some((r) => r.id === PLATFORM_ADMIN_ROLE_ID);
  return [
    ...(hasDefault ? [] : [FALLBACK_BUILTIN_ROLE]),
    ...(hasAdmin ? [] : [FALLBACK_BUILTIN_ADMIN_ROLE]),
    ...list,
  ];
}

const CLOSED_ROLE_EDITOR_MODAL: RoleEditorModalState = {
  open: false,
  mode: 'create',
  role: null,
};

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    return body?.message || body?.error || fallback;
  } catch {
    return fallback;
  }
}

const PERMISSIONS_FULL_BLEED_HEADER: AppShellHeaderConfig = {
  fullBleed: true,
  priority: 0,
};

export function AppPermissionsPage({
  domainId: domainIdProp,
  activeTab: activeTabProp,
  defaultTab = 'allowlist',
  onActiveTabChange,
  showBuiltInTabs,
  locale: localeProp,
  privacyMask: privacyMaskProp,
  maskName: maskNameProp,
  maskEmail: maskEmailProp,
  copy: copyProp,
  pageLabelFallbacks,
  dataSourceLabelFallbacks,
  apiBaseUrl: apiBaseUrlProp,
  fetchProtected: fetchProtectedProp,
  authUser: authUserProp,
  authSession: authSessionProp,
  isGuest: isGuestProp,
  isAdmin: isAdminProp,
  effectivePermissions: effectivePermissionsProp,
  effectivePolicyRevision = 0,
  directoryUsers = EMPTY_DIRECTORY_USERS,
  onRefreshEffectivePermissions,
  onOrgSnapshotLoaded,
  foldSameLabelParentChild,
  sampleRowsByDataSource,
  evaluateLocalSimulation,
}: AppPermissionsPageProps) {
  const appShell = useOptionalAppShell();
  useAppShellHeader(PERMISSIONS_FULL_BLEED_HEADER);
  const locale: Locale = localeProp ?? appShell?.runtime.locale ?? 'zh';
  const privacyMask = privacyMaskProp ?? Boolean(appShell?.runtime.privacyMask);
  const tp = copyProp ?? getDefaultPermissionsPageCopy(locale);
  const maskName = useCallback(
    (name: string) =>
      maskNameProp ? maskNameProp(name) : privacyMask ? maskSensitiveName(name) : name,
    [maskNameProp, privacyMask],
  );
  const maskEmail = useCallback(
    (email: string) =>
      maskEmailProp ? maskEmailProp(email) : maskSensitiveEmail(email, privacyMask),
    [maskEmailProp, privacyMask],
  );

  const usingRuntimeFetchProtected =
    Boolean(appShell?.runtime.fetchProtected) &&
    (!fetchProtectedProp || fetchProtectedProp === appShell?.runtime.fetchProtected);
  const fetchProtected =
    fetchProtectedProp ?? appShell?.runtime.fetchProtected ?? appShell?.runtime.fetchImpl;
  const apiBaseUrl = usingRuntimeFetchProtected
    ? undefined
    : (apiBaseUrlProp ?? appShell?.runtime.apiBaseUrl);
  const swrDomainId = domainIdProp ?? appShell?.plugin.domainId ?? 'default';
  const swrApiBaseUrl = apiBaseUrlProp ?? appShell?.runtime.apiBaseUrl ?? '';
  const authUser = authUserProp !== undefined ? authUserProp : (appShell?.runtime.user ?? null);
  const authSession =
    authSessionProp !== undefined ? authSessionProp : (appShell?.runtime.session ?? null);
  const isGuest = isGuestProp ?? Boolean(appShell?.runtime.isGuest);

  const [internalTab, setInternalTab] = useState<PermissionsTabId>(defaultTab);
  const permissionsTab: PermissionsTabId = activeTabProp ?? internalTab;
  const shouldRenderBuiltInTabs = showBuiltInTabs ?? activeTabProp === undefined;

  const handleSelectTab = useCallback(
    (next: PermissionsTabId) => {
      if (activeTabProp === undefined) {
        setInternalTab(next);
      }
      onActiveTabChange?.(next);
    },
    [activeTabProp, onActiveTabChange],
  );

  const { toast } = useToastStack();
  const isZh = locale === 'zh';

  const isConfirmedAdmin =
    isAdminProp !== undefined
      ? !isGuest && isAdminProp
      : !isGuest && Boolean(authUser?.roles.includes('platform_admin'));

  const [fetchedEffectivePerms, setFetchedEffectivePerms] =
    useState<EffectivePermissionsResponse | null>(null);

  useEffect(() => {
    if (
      isConfirmedAdmin ||
      effectivePermissionsProp !== undefined ||
      typeof fetchProtected !== 'function' ||
      typeof window === 'undefined'
    ) {
      return;
    }
    let cancelled = false;
    void fetchProtected(resolvePermApiUrl('/api/permissions/effective', apiBaseUrl), {
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: EffectivePermissionsResponse | null) => {
        if (!cancelled && data && Array.isArray(data.allowedPages)) {
          setFetchedEffectivePerms(data);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, effectivePermissionsProp, fetchProtected, isConfirmedAdmin, authUser?.userId]);

  const resolvedEffectivePerms =
    effectivePermissionsProp !== undefined ? effectivePermissionsProp : fetchedEffectivePerms;

  const swrUserId = authUser?.userId ?? '';
  const swrCacheKey = buildPermissionsSwrKey(
    swrUserId,
    authSession?.sessionId,
    swrDomainId,
    swrApiBaseUrl,
  );
  const effectivePolicyRevisionRef = useRef<number>(effectivePolicyRevision);
  effectivePolicyRevisionRef.current = effectivePolicyRevision;
  const initialSwrEntry = useMemo(
    () =>
      isConfirmedAdmin && typeof fetchProtected === 'function'
        ? readPermissionsSwrCache(fetchProtected, swrCacheKey)
        : null,
    [fetchProtected, isConfirmedAdmin, swrCacheKey],
  );

  const [loading, setLoading] = useState<boolean>(() => isConfirmedAdmin && !initialSwrEntry);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<DomainPermissionsCatalog | null>(
    () => initialSwrEntry?.configData.catalog ?? null,
  );
  const [orgSnapshot, setOrgSnapshot] = useState<OrgDirectorySnapshot | null>(
    () => initialSwrEntry?.orgSnapshot ?? null,
  );
  const [policyRevision, setPolicyRevision] = useState<number>(
    () => initialSwrEntry?.policyRevision ?? 0,
  );
  const policyRevisionRef = useRef<number>(initialSwrEntry?.policyRevision ?? 0);
  const [protectedAdmins, setProtectedAdmins] = useState<readonly ProtectedAdminSummary[]>(() =>
    initialSwrEntry && Array.isArray(initialSwrEntry.configData.protectedAdmins)
      ? compactProtectedAdminAvatars(initialSwrEntry.configData.protectedAdmins)
      : [],
  );
  const [envAdminSubjectIds, setEnvAdminSubjectIds] = useState<readonly string[]>(() =>
    initialSwrEntry && Array.isArray(initialSwrEntry.configData.envAdminSubjectIds)
      ? initialSwrEntry.configData.envAdminSubjectIds
      : [],
  );
  const [envAdminEmails, setEnvAdminEmails] = useState<readonly string[]>(() =>
    initialSwrEntry && Array.isArray(initialSwrEntry.configData.envAdminEmails)
      ? initialSwrEntry.configData.envAdminEmails
      : [],
  );
  const [currentAdminUserId, setCurrentAdminUserId] = useState<string>(
    () => initialSwrEntry?.configData.currentAdminUserId ?? authUser?.userId ?? '',
  );

  const [allowlistDraft, setAllowlistDraft] = useState<LoginAllowlistConfig>(() =>
    initialSwrEntry?.configData.config.loginAllowlist
      ? { ...initialSwrEntry.configData.config.loginAllowlist, mode: 'allowlist' }
      : {
          mode: 'allowlist',
          allowedUserIds: [],
          allowedEmails: [],
          allowedDeptIds: [],
        },
  );
  const [savingAllowlist, setSavingAllowlist] = useState(false);
  const savingAllowlistRef = useRef(false);
  const [loginAuthModalOpen, setLoginAuthModalOpen] = useState(false);
  const [savingRoleUserId, setSavingRoleUserId] = useState<string | null>(null);
  const [batchSavingRoles, setBatchSavingRoles] = useState(false);
  const savingRolesRef = useRef(false);
  const reconcileAttemptedRef = useRef(false);

  const [roles, setRoles] = useState<readonly PermissionRoleDefinition[]>(() =>
    ensureBuiltinRoles(initialSwrEntry?.configData.config.roles),
  );
  const [userRoleAssignments, setUserRoleAssignments] = useState<UserRoleAssignmentsMap>(
    () => initialSwrEntry?.configData.config.userRoleAssignments ?? {},
  );
  const [roleEditorModal, setRoleEditorModal] = useState<RoleEditorModalState>(
    CLOSED_ROLE_EDITOR_MODAL,
  );
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);
  const deletingRoleRef = useRef(false);

  const [rules, setRules] = useState<readonly PermissionRuleV2[]>(() =>
    Array.isArray(initialSwrEntry?.configData.config.rules)
      ? initialSwrEntry.configData.config.rules
      : [],
  );
  const [editingRuleState, setEditingRuleState] = useState<EditingRuleState>(null);
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null);
  const togglingRuleRef = useRef(false);
  const [deletingRuleId, setDeletingRuleId] = useState<string | null>(null);
  const deletingRuleRef = useRef(false);

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmingDialog, setConfirmingDialog] = useState(false);
  const confirmingDialogRef = useRef(false);

  const refreshEffectivePermissions = useCallback(async () => {
    await onRefreshEffectivePermissions?.();
  }, [onRefreshEffectivePermissions]);

  useEffect(() => {
    if (permissionsTab !== 'rules') {
      setEditingRuleState(null);
    }
  }, [permissionsTab]);

  const applyConfigSnapshot = useCallback(
    (
      config: AdminPermissionsConfigResponse['config'],
      revisionNum?: number,
      options?: { readonly force?: boolean; readonly preserveEtag?: boolean },
    ) => {
      const nextRevision =
        typeof revisionNum === 'number'
          ? revisionNum
          : typeof config.revision === 'number'
            ? config.revision
            : undefined;
      if (
        !options?.force &&
        nextRevision !== undefined &&
        nextRevision < policyRevisionRef.current
      ) {
        return;
      }
      setAllowlistDraft({ ...config.loginAllowlist, mode: 'allowlist' });
      setRoles(ensureBuiltinRoles(config.roles));
      setUserRoleAssignments(config.userRoleAssignments ?? {});
      setRules(Array.isArray(config.rules) ? config.rules : []);
      if (nextRevision !== undefined) {
        policyRevisionRef.current = nextRevision;
        setPolicyRevision(nextRevision);
      }
      if (!options?.preserveEtag && typeof fetchProtected === 'function') {
        const existing = readPermissionsSwrCache(fetchProtected, swrCacheKey);
        if (existing) {
          const updatedRev = nextRevision ?? existing.policyRevision;
          writePermissionsSwrCache(fetchProtected, swrCacheKey, {
            ...existing,
            policyRevision: updatedRev,
            configEtag: null,
            configData: {
              ...existing.configData,
              policyRevision: updatedRev,
              config,
            },
            updatedAt: Date.now(),
          });
        }
      }
    },
    [fetchProtected, swrCacheKey],
  );

  const refreshOrgDirectory = useCallback(async () => {
    if (!isConfirmedAdmin || typeof fetchProtected !== 'function') return;
    try {
      const cached = readPermissionsSwrCache(fetchProtected, swrCacheKey);
      const orgRes = await fetchProtected(
        resolvePermApiUrl('/api/org/directory', apiBaseUrl),
        cached?.orgEtag ? { headers: { 'If-None-Match': cached.orgEtag } } : undefined,
      );
      if (orgRes.status === 304) {
        return;
      }
      if (orgRes.ok) {
        const orgData = (await orgRes.json()) as OrgDirectoryResponse;
        if (orgData?.snapshot) {
          const compacted = compactSnapshotAvatars(orgData.snapshot);
          setOrgSnapshot(compacted);
          onOrgSnapshotLoaded?.(compacted);
          const nextOrgEtag = orgRes.headers?.get?.('etag') ?? null;
          if (cached) {
            writePermissionsSwrCache(fetchProtected, swrCacheKey, {
              ...cached,
              orgEtag: nextOrgEtag,
              orgSnapshot: compacted,
              updatedAt: Date.now(),
            });
          }
        }
      } else {
        toast({
          type: 'error',
          title: isZh ? '组织目录刷新失败，当前保留缓存数据' : 'Failed to refresh org directory',
        });
      }
    } catch {
      toast({
        type: 'error',
        title: isZh ? '组织目录刷新失败，请稍后重试' : 'Failed to refresh org directory',
      });
    }
  }, [apiBaseUrl, fetchProtected, isConfirmedAdmin, isZh, onOrgSnapshotLoaded, swrCacheKey, toast]);

  const loadConfig = useCallback(
    async (options?: { readonly forceBlocking?: boolean }) => {
      if (!isConfirmedAdmin || typeof fetchProtected !== 'function') {
        setLoading(false);
        return;
      }
      const cached = options?.forceBlocking
        ? null
        : readPermissionsSwrCache(fetchProtected, swrCacheKey);
      const isBackgroundRevalidation = cached !== null;

      if (cached) {
        setCatalog(cached.configData.catalog);
        setProtectedAdmins(
          Array.isArray(cached.configData.protectedAdmins)
            ? compactProtectedAdminAvatars(cached.configData.protectedAdmins)
            : [],
        );
        setEnvAdminSubjectIds(
          Array.isArray(cached.configData.envAdminSubjectIds)
            ? cached.configData.envAdminSubjectIds
            : [],
        );
        setEnvAdminEmails(
          Array.isArray(cached.configData.envAdminEmails)
            ? cached.configData.envAdminEmails
            : [],
        );
        setCurrentAdminUserId(cached.configData.currentAdminUserId || authUser?.userId || '');
        applyConfigSnapshot(cached.configData.config, cached.policyRevision, {
          force: true,
          preserveEtag: true,
        });
        setOrgSnapshot(cached.orgSnapshot);
        onOrgSnapshotLoaded?.(cached.orgSnapshot);
        setLoading(false);
        setLoadError(null);
      } else {
        setLoading(true);
        setLoadError(null);
      }

      try {
        const startGeneration = swrCacheGeneration;
        const canSendConfigEtag =
          Boolean(cached?.configEtag) &&
          cached!.policyRevision >= effectivePolicyRevisionRef.current;
        const configInit = canSendConfigEtag
          ? { headers: { 'If-None-Match': cached!.configEtag! } }
          : undefined;
        const orgInit = cached?.orgEtag
          ? { headers: { 'If-None-Match': cached.orgEtag } }
          : undefined;

        const [configRes, orgRes] = await Promise.all([
          fetchProtected(resolvePermApiUrl('/api/admin/permissions/config', apiBaseUrl), configInit),
          fetchProtected(resolvePermApiUrl('/api/org/directory', apiBaseUrl), orgInit).catch(
            () => null,
          ),
        ]);

        if (swrCacheGeneration !== startGeneration) {
          return;
        }

        const latestCached = readPermissionsSwrCache(fetchProtected, swrCacheKey);
        const currentLiveRev = Math.max(
          policyRevisionRef.current,
          latestCached?.policyRevision ?? 0,
        );

        let resolvedConfigData: AdminPermissionsConfigResponse | null =
          latestCached?.configData ?? cached?.configData ?? null;
        let resolvedConfigEtag: string | null =
          latestCached !== null ? latestCached.configEtag : (cached?.configEtag ?? null);
        let resolvedPolicyRev = latestCached?.policyRevision ?? cached?.policyRevision ?? 0;

        if (configRes.status === 304 && cached) {
          if (cached.policyRevision >= currentLiveRev) {
            resolvedConfigData = cached.configData;
            resolvedConfigEtag = cached.configEtag;
            resolvedPolicyRev = cached.policyRevision;
          }
        } else {
          if (!configRes.ok) {
            if (!isBackgroundRevalidation) {
              setLoadError(tp.loadError);
              setLoading(false);
            }
            return;
          }
          const data = (await configRes.json()) as AdminPermissionsConfigResponse;
          const incomingPolicyRev =
            typeof data.policyRevision === 'number'
              ? data.policyRevision
              : typeof data.config.revision === 'number'
                ? data.config.revision
                : 0;
          const isStaleBackgroundResponse =
            isBackgroundRevalidation && incomingPolicyRev < currentLiveRev;
          if (!isStaleBackgroundResponse) {
            resolvedConfigData = data;
            resolvedConfigEtag = configRes.headers?.get?.('etag') ?? null;
            resolvedPolicyRev = incomingPolicyRev;
            setCatalog(data.catalog);
            setProtectedAdmins(
              Array.isArray(data.protectedAdmins)
                ? compactProtectedAdminAvatars(data.protectedAdmins)
                : [],
            );
            setEnvAdminSubjectIds(
              Array.isArray(data.envAdminSubjectIds) ? data.envAdminSubjectIds : [],
            );
            setEnvAdminEmails(Array.isArray(data.envAdminEmails) ? data.envAdminEmails : []);
            setCurrentAdminUserId(data.currentAdminUserId || authUser?.userId || '');
            applyConfigSnapshot(data.config, data.policyRevision, {
              force: !isBackgroundRevalidation,
              preserveEtag: true,
            });
          }
        }

        let resolvedOrgSnapshot: OrgDirectorySnapshot | null =
          latestCached?.orgSnapshot ?? cached?.orgSnapshot ?? null;
        let resolvedOrgEtag: string | null =
          latestCached !== null ? latestCached.orgEtag : (cached?.orgEtag ?? null);

        if (orgRes && orgRes.status === 304 && cached) {
          // 304 Not Modified: keep cached org snapshot.
        } else if (orgRes && orgRes.ok) {
          const orgData = (await orgRes.json()) as OrgDirectoryResponse;
          let nextSnapshot = compactSnapshotAvatars(orgData?.snapshot ?? null);
          resolvedOrgEtag = orgRes.headers?.get?.('etag') ?? null;
          if (
            nextSnapshot &&
            nextSnapshot.cursor === null &&
            nextSnapshot.departments.length === 0 &&
            nextSnapshot.users.length === 0 &&
            !reconcileAttemptedRef.current
          ) {
            reconcileAttemptedRef.current = true;
            const reconcileRes = await fetchProtected(
              resolvePermApiUrl('/api/org/sync/reconcile', apiBaseUrl),
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
              },
            ).catch(() => null);
            if (reconcileRes && reconcileRes.ok) {
              const refreshedOrgRes = await fetchProtected(
                resolvePermApiUrl('/api/org/directory', apiBaseUrl),
              ).catch(() => null);
              if (refreshedOrgRes && refreshedOrgRes.ok) {
                const refreshedData = (await refreshedOrgRes.json()) as OrgDirectoryResponse;
                nextSnapshot = compactSnapshotAvatars(refreshedData?.snapshot ?? nextSnapshot);
                resolvedOrgEtag = refreshedOrgRes.headers?.get?.('etag') ?? resolvedOrgEtag;
              }
            }
          }
          if (swrCacheGeneration !== startGeneration) {
            return;
          }
          resolvedOrgSnapshot = nextSnapshot;
          setOrgSnapshot(nextSnapshot);
          onOrgSnapshotLoaded?.(nextSnapshot);
        } else if (!isBackgroundRevalidation) {
          resolvedOrgSnapshot = null;
          setOrgSnapshot(null);
          toast({
            type: 'error',
            title: isZh
              ? '组织目录加载失败，部分成员或部门可能暂不可见'
              : 'Failed to load org directory',
          });
        }

        if (resolvedConfigData && swrCacheGeneration === startGeneration) {
          writePermissionsSwrCache(fetchProtected, swrCacheKey, {
            userId: swrUserId,
            policyRevision: resolvedPolicyRev,
            configEtag: resolvedConfigEtag,
            orgEtag: resolvedOrgEtag,
            configData: resolvedConfigData,
            orgSnapshot: resolvedOrgSnapshot,
            updatedAt: Date.now(),
          });
        }
      } catch {
        if (!isBackgroundRevalidation) {
          setLoadError(tp.loadError);
        }
      } finally {
        setLoading(false);
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      authUser?.userId,
      fetchProtected,
      isConfirmedAdmin,
      isZh,
      onOrgSnapshotLoaded,
      swrCacheKey,
      swrUserId,
      toast,
      tp.loadError,
    ],
  );

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const superAdminMatcher = useMemo(
    () => buildSuperAdminMatcher(protectedAdmins, envAdminSubjectIds, envAdminEmails),
    [protectedAdmins, envAdminSubjectIds, envAdminEmails],
  );

  const fallbackDirectoryUsers =
    orgSnapshot && orgSnapshot.users.length > 0 ? EMPTY_DIRECTORY_USERS : directoryUsers;

  const unifiedMembers = useMemo(
    () => buildUnifiedPermissionMembers(orgSnapshot, fallbackDirectoryUsers),
    [orgSnapshot, fallbackDirectoryUsers],
  );

  const superAdminKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const tok of superAdminMatcher.subjectTokenSet) {
      set.add(tok);
    }
    for (const member of unifiedMembers) {
      if (!isSuperAdminMember(member, superAdminMatcher)) continue;
      for (const raw of [member.userId, ...member.candidateKeys]) {
        for (const expanded of expandLookupKeys(raw)) {
          set.add(expanded.toLowerCase());
        }
      }
    }
    return set;
  }, [superAdminMatcher, unifiedMembers]);

  const nonSuperAdminUnifiedMembers = useMemo(
    () => unifiedMembers.filter((m) => !isSuperAdminMember(m, superAdminMatcher)),
    [unifiedMembers, superAdminMatcher],
  );

  const nonSuperAdminUserRoleAssignments = useMemo(() => {
    const out: Record<string, readonly string[]> = {};
    for (const [rawUserId, roleIds] of Object.entries(userRoleAssignments)) {
      const expanded = expandLookupKeys(rawUserId);
      const isAdminKey = expanded.some((k) => superAdminKeySet.has(k.toLowerCase()));
      if (!isAdminKey) {
        out[rawUserId] = roleIds;
      }
    }
    return out;
  }, [userRoleAssignments, superAdminKeySet]);

  const visibleRoles = useMemo(
    () =>
      roles.filter(
        (role) =>
          role.id === PLATFORM_ADMIN_ROLE_ID ||
          role.id === DEFAULT_FALLBACK_ROLE_ID ||
          !isSuperAdminRoleDefinition(role),
      ),
    [roles],
  );

  const ruleScopeRoles = useMemo(
    () => visibleRoles.filter((role) => role.id !== PLATFORM_ADMIN_ROLE_ID),
    [visibleRoles],
  );

  const roleMemberCounts = useMemo(
    () =>
      countMembersPerRole(
        nonSuperAdminUserRoleAssignments,
        nonSuperAdminUnifiedMembers,
        visibleRoles,
      ),
    [nonSuperAdminUserRoleAssignments, nonSuperAdminUnifiedMembers, visibleRoles],
  );

  const authorizedFlatTable = useMemo(
    () =>
      buildAuthorizedFlatTableModel(
        orgSnapshot,
        allowlistDraft,
        {
          protectedAdmins,
          envAdminSubjectIds,
          envAdminEmails,
        },
        nonSuperAdminUserRoleAssignments,
      ),
    [
      orgSnapshot,
      allowlistDraft,
      protectedAdmins,
      envAdminSubjectIds,
      envAdminEmails,
      nonSuperAdminUserRoleAssignments,
    ],
  );

  const authorizedNonSuperAdminMembers = useMemo<UnifiedPermissionMember[]>(
    () =>
      authorizedFlatTable.members
        .filter((m) => !m.isSuperAdmin)
        .map((m) => {
          const attrs = (m.rawUser.attributes ?? {}) as OrgUserAttributes;
          const email =
            typeof attrs.email === 'string' && attrs.email.trim()
              ? attrs.email.trim()
              : undefined;
          return {
            userId: m.userId,
            displayName: m.displayName,
            email,
            deptId: m.rawUser.primaryDeptId || m.rawUser.deptIds?.[0],
            deptIds: m.rawUser.deptIds,
            ancestorDeptIds: m.rawUser.ancestorDeptIds,
            deptLabel: m.deptPath,
            avatarUrl: m.avatarUrl,
            jobTitle: m.jobTitle || undefined,
            candidateKeys: m.candidateIds,
          };
        }),
    [authorizedFlatTable.members],
  );

  const persistAllowlist = useCallback(
    async (nextAllowlist: LoginAllowlistConfig, successToast?: string): Promise<boolean> => {
      if (typeof fetchProtected !== 'function' || savingAllowlistRef.current) return false;
      savingAllowlistRef.current = true;
      setSavingAllowlist(true);
      const normalizedPayload: LoginAllowlistConfig = {
        ...nextAllowlist,
        mode: 'allowlist',
      };
      try {
        const res = await fetchProtected(
          resolvePermApiUrl('/api/admin/permissions/login-allowlist', apiBaseUrl),
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(normalizedPayload),
          },
        );
        if (!res.ok) {
          toast({ type: 'error', title: tp.saveFailedToast });
          return false;
        }
        const data = (await res.json()) as AdminPermissionsUpdateResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await Promise.all([refreshOrgDirectory(), refreshEffectivePermissions()]);
        toast({ type: 'success', title: successToast ?? tp.savedToast });
        return true;
      } catch {
        toast({ type: 'error', title: tp.saveFailedToast });
        return false;
      } finally {
        savingAllowlistRef.current = false;
        setSavingAllowlist(false);
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      refreshOrgDirectory,
      toast,
      tp.saveFailedToast,
      tp.savedToast,
    ],
  );

  const handleRemoveAuthorizedDept = useCallback(
    async (dept: AuthorizedDeptChipItem) => {
      const nextDeptIds = removeDeptFromAllowlist(allowlistDraft.allowedDeptIds, dept.rawDept);
      await persistAllowlist({
        ...allowlistDraft,
        mode: 'allowlist',
        allowedDeptIds: nextDeptIds,
      });
    },
    [allowlistDraft, persistAllowlist],
  );

  const handleRemoveDirectMember = useCallback(
    async (member: AuthorizedFlatMemberRow) => {
      const nextAllowlist = removeDirectMembersFromAllowlist(allowlistDraft, [member]);
      await persistAllowlist(nextAllowlist);
    },
    [allowlistDraft, persistAllowlist],
  );

  const handleBatchRemoveDirectMembers = useCallback(
    async (eligibleMembers: readonly AuthorizedFlatMemberRow[]) => {
      if (eligibleMembers.length === 0) return;
      const nextAllowlist = removeDirectMembersFromAllowlist(allowlistDraft, eligibleMembers);
      await persistAllowlist(nextAllowlist, tp.allowlist.batchRemoveSuccessToast);
    },
    [allowlistDraft, persistAllowlist, tp.allowlist.batchRemoveSuccessToast],
  );

  const handleSubmitRoleEditor = useCallback(
    async (input: {
      readonly name: string;
      readonly description?: string;
    }): Promise<{ readonly ok: boolean; readonly error?: string }> => {
      if (typeof fetchProtected !== 'function') {
        return { ok: false, error: tp.saveFailedToast };
      }
      const isEdit = roleEditorModal.mode === 'edit' && roleEditorModal.role !== null;
      const path = isEdit
        ? `/api/admin/permissions/roles/${encodeURIComponent(roleEditorModal.role!.id)}`
        : '/api/admin/permissions/roles';
      try {
        const res = await fetchProtected(resolvePermApiUrl(path, apiBaseUrl), {
          method: isEdit ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        if (!res.ok) {
          const msg = await readErrorMessage(res, tp.saveFailedToast);
          return { ok: false, error: msg };
        }
        const data = (await res.json()) as AdminPermissionsRoleMutationResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await refreshEffectivePermissions();
        toast({
          type: 'success',
          title: isEdit ? tp.rolesTab.updateSuccessToast : tp.rolesTab.createSuccessToast,
        });
        return { ok: true };
      } catch {
        return { ok: false, error: tp.saveFailedToast };
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      roleEditorModal,
      toast,
      tp.rolesTab.createSuccessToast,
      tp.rolesTab.updateSuccessToast,
      tp.saveFailedToast,
    ],
  );

  const handleSaveMemberRoles = useCallback(
    async (
      userId: string,
      roleIds: readonly string[],
    ): Promise<{ readonly ok: boolean; readonly error?: string }> => {
      if (typeof fetchProtected !== 'function' || savingRolesRef.current) {
        return { ok: false, error: tp.allowlist.memberRolesSaveFailedToast };
      }
      savingRolesRef.current = true;
      setSavingRoleUserId(userId);
      try {
        const res = await fetchProtected(
          resolvePermApiUrl('/api/admin/permissions/user-roles', apiBaseUrl),
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, roleIds }),
          },
        );
        if (!res.ok) {
          const msg = await readErrorMessage(res, tp.allowlist.memberRolesSaveFailedToast);
          toast({ type: 'error', title: msg });
          return { ok: false, error: msg };
        }
        const data = (await res.json()) as AdminPermissionsRoleMutationResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await refreshEffectivePermissions();
        toast({ type: 'success', title: tp.allowlist.memberRolesSavedToast });
        return { ok: true };
      } catch {
        toast({ type: 'error', title: tp.allowlist.memberRolesSaveFailedToast });
        return { ok: false, error: tp.allowlist.memberRolesSaveFailedToast };
      } finally {
        savingRolesRef.current = false;
        setSavingRoleUserId(null);
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      toast,
      tp.allowlist.memberRolesSaveFailedToast,
      tp.allowlist.memberRolesSavedToast,
    ],
  );

  const handleBatchSaveRoles = useCallback(
    async (
      eligibleMembers: readonly AuthorizedFlatMemberRow[],
      roleIds: readonly string[],
    ): Promise<{ readonly ok: boolean; readonly error?: string }> => {
      if (typeof fetchProtected !== 'function' || savingRolesRef.current) {
        return { ok: false, error: tp.allowlist.memberRolesSaveFailedToast };
      }
      const assignments = buildBatchRoleAssignmentsPayload(eligibleMembers, roleIds);
      if (Object.keys(assignments).length === 0) {
        return { ok: false, error: tp.allowlist.memberRolesSaveFailedToast };
      }
      savingRolesRef.current = true;
      setBatchSavingRoles(true);
      try {
        const res = await fetchProtected(
          resolvePermApiUrl('/api/admin/permissions/user-roles', apiBaseUrl),
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ assignments }),
          },
        );
        if (!res.ok) {
          const msg = await readErrorMessage(res, tp.allowlist.memberRolesSaveFailedToast);
          toast({ type: 'error', title: msg });
          return { ok: false, error: msg };
        }
        const data = (await res.json()) as AdminPermissionsRoleMutationResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await refreshEffectivePermissions();
        toast({ type: 'success', title: tp.allowlist.batchRolesSavedToast });
        return { ok: true };
      } catch {
        toast({ type: 'error', title: tp.allowlist.memberRolesSaveFailedToast });
        return { ok: false, error: tp.allowlist.memberRolesSaveFailedToast };
      } finally {
        savingRolesRef.current = false;
        setBatchSavingRoles(false);
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      toast,
      tp.allowlist.batchRolesSavedToast,
      tp.allowlist.memberRolesSaveFailedToast,
    ],
  );

  const handleDeleteRole = useCallback(
    async (role: PermissionRoleDefinition) => {
      if (
        role.isBuiltin ||
        role.id === DEFAULT_FALLBACK_ROLE_ID ||
        role.id === PLATFORM_ADMIN_ROLE_ID
      ) {
        return;
      }
      if (typeof fetchProtected !== 'function' || deletingRoleRef.current) return;
      deletingRoleRef.current = true;
      setDeletingRoleId(role.id);
      try {
        const res = await fetchProtected(
          resolvePermApiUrl(
            `/api/admin/permissions/roles/${encodeURIComponent(role.id)}`,
            apiBaseUrl,
          ),
          { method: 'DELETE' },
        );
        if (!res.ok) {
          const msg = await readErrorMessage(res, tp.rolesTab.deleteFailedToast);
          toast({ type: 'error', title: msg });
          return;
        }
        const data = (await res.json()) as AdminPermissionsRoleMutationResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await refreshEffectivePermissions();
        toast({ type: 'success', title: tp.rolesTab.deleteSuccessToast });
      } catch {
        toast({ type: 'error', title: tp.rolesTab.deleteFailedToast });
      } finally {
        deletingRoleRef.current = false;
        setDeletingRoleId(null);
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      toast,
      tp.rolesTab.deleteFailedToast,
      tp.rolesTab.deleteSuccessToast,
    ],
  );

  const handleSaveUnifiedRule = useCallback(
    async (
      input: PermissionRuleV2Input,
      ruleId?: string,
    ): Promise<{ readonly ok: boolean; readonly error?: string }> => {
      if (typeof fetchProtected !== 'function') {
        return { ok: false, error: tp.saveFailedToast };
      }
      const isEdit = Boolean(ruleId);
      const path = isEdit
        ? `/api/admin/permissions/rules/${encodeURIComponent(ruleId!)}`
        : '/api/admin/permissions/rules';
      try {
        const res = await fetchProtected(resolvePermApiUrl(path, apiBaseUrl), {
          method: isEdit ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        if (!res.ok) {
          const msg = await readErrorMessage(res, tp.saveFailedToast);
          toast({ type: 'error', title: msg });
          return { ok: false, error: msg };
        }
        const data = (await res.json()) as AdminPermissionsRuleMutationResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await refreshEffectivePermissions();
        toast({
          type: 'success',
          title: isEdit ? tp.rules.updatedToast : tp.rules.createdToast,
        });
        setEditingRuleState(null);
        return { ok: true };
      } catch {
        toast({ type: 'error', title: tp.saveFailedToast });
        return { ok: false, error: tp.saveFailedToast };
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      toast,
      tp.rules.createdToast,
      tp.rules.updatedToast,
      tp.saveFailedToast,
    ],
  );

  const handleToggleRuleEnabled = useCallback(
    async (rule: PermissionRuleV2, nextEnabled: boolean) => {
      if (typeof fetchProtected !== 'function' || togglingRuleRef.current) return;
      togglingRuleRef.current = true;
      setTogglingRuleId(rule.id);
      const payload: PermissionRuleV2Input = {
        id: rule.id,
        name: rule.name,
        ...(rule.description !== undefined ? { description: rule.description } : {}),
        enabled: nextEnabled,
        scope: rule.scope,
        ...(rule.globalVariants !== undefined ? { globalVariants: rule.globalVariants } : {}),
        pageConfigs: rule.pageConfigs,
        dataSourcePolicies: rule.dataSourcePolicies,
      };
      try {
        const res = await fetchProtected(
          resolvePermApiUrl(
            `/api/admin/permissions/rules/${encodeURIComponent(rule.id)}`,
            apiBaseUrl,
          ),
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          },
        );
        if (!res.ok) {
          const msg = await readErrorMessage(res, tp.saveFailedToast);
          toast({ type: 'error', title: msg });
          return;
        }
        const data = (await res.json()) as AdminPermissionsRuleMutationResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await refreshEffectivePermissions();
        toast({ type: 'success', title: tp.rules.toggledToast });
      } catch {
        toast({ type: 'error', title: tp.saveFailedToast });
      } finally {
        togglingRuleRef.current = false;
        setTogglingRuleId(null);
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      toast,
      tp.rules.toggledToast,
      tp.saveFailedToast,
    ],
  );

  const handleDeleteUnifiedRule = useCallback(
    async (rule: PermissionRuleV2) => {
      if (typeof fetchProtected !== 'function' || deletingRuleRef.current) return;
      deletingRuleRef.current = true;
      setDeletingRuleId(rule.id);
      try {
        const res = await fetchProtected(
          resolvePermApiUrl(
            `/api/admin/permissions/rules/${encodeURIComponent(rule.id)}`,
            apiBaseUrl,
          ),
          { method: 'DELETE' },
        );
        if (!res.ok) {
          const msg = await readErrorMessage(res, tp.rules.deleteFailedToast);
          toast({ type: 'error', title: msg });
          return;
        }
        const data = (await res.json()) as AdminPermissionsRuleMutationResponse;
        applyConfigSnapshot(data.config, data.policyRevision);
        await refreshEffectivePermissions();
        toast({ type: 'success', title: tp.rules.deletedToast });
      } catch {
        toast({ type: 'error', title: tp.rules.deleteFailedToast });
      } finally {
        deletingRuleRef.current = false;
        setDeletingRuleId(null);
      }
    },
    [
      apiBaseUrl,
      applyConfigSnapshot,
      fetchProtected,
      refreshEffectivePermissions,
      toast,
      tp.rules.deleteFailedToast,
      tp.rules.deletedToast,
    ],
  );

  const executeConfirmDialog = useCallback(async () => {
    if (!confirmDialog || confirmingDialogRef.current) return;
    confirmingDialogRef.current = true;
    setConfirmingDialog(true);
    try {
      await confirmDialog.onConfirm();
    } finally {
      confirmingDialogRef.current = false;
      setConfirmingDialog(false);
      setConfirmDialog(null);
    }
  }, [confirmDialog]);

  const requestRemoveDirectMember = useCallback(
    (member: AuthorizedFlatMemberRow) => {
      if (member.isSuperAdmin || !member.canRemoveDirect) return;
      const display = maskName(member.displayName);
      setConfirmDialog({
        title: tp.confirmDialog.removeMemberTitle,
        message: isZh
          ? `确定移除成员「${display}」的直接登录授权吗？`
          : `Remove direct login access for "${display}"?`,
        impact: tp.confirmDialog.removeMemberImpact,
        onConfirm: () => handleRemoveDirectMember(member),
      });
    },
    [
      handleRemoveDirectMember,
      isZh,
      maskName,
      tp.confirmDialog.removeMemberImpact,
      tp.confirmDialog.removeMemberTitle,
    ],
  );

  const requestBatchRemoveDirectMembers = useCallback(
    (eligibleMembers: readonly AuthorizedFlatMemberRow[], skippedCount: number) => {
      if (eligibleMembers.length === 0) return;
      const count = eligibleMembers.length;
      const skippedNote =
        skippedCount > 0
          ? isZh
            ? `（已自动跳过 ${skippedCount} 名超管或部门继承成员）`
            : ` (${skippedCount} locked or dept-inherited skipped)`
          : '';
      setConfirmDialog({
        title: tp.confirmDialog.batchRemoveMembersTitle,
        message: isZh
          ? `确定批量移除所选 ${count} 名成员的直接登录授权吗？${skippedNote}`
          : `Remove direct login access for ${count} selected members?${skippedNote}`,
        impact: tp.confirmDialog.batchRemoveMembersImpact,
        onConfirm: () => handleBatchRemoveDirectMembers(eligibleMembers),
      });
    },
    [
      handleBatchRemoveDirectMembers,
      isZh,
      tp.confirmDialog.batchRemoveMembersImpact,
      tp.confirmDialog.batchRemoveMembersTitle,
    ],
  );

  const requestRemoveAuthorizedDept = useCallback(
    (dept: AuthorizedDeptChipItem) => {
      const deptLabel = dept.fullPath || dept.name;
      setConfirmDialog({
        title: tp.confirmDialog.removeDeptTitle,
        message: isZh
          ? `确定移除部门「${deptLabel}」的登录授权吗？`
          : `Remove login access for department "${deptLabel}"?`,
        impact: tp.confirmDialog.removeDeptImpact,
        onConfirm: () => handleRemoveAuthorizedDept(dept),
      });
    },
    [
      handleRemoveAuthorizedDept,
      isZh,
      tp.confirmDialog.removeDeptImpact,
      tp.confirmDialog.removeDeptTitle,
    ],
  );

  const requestDeleteRole = useCallback(
    (role: PermissionRoleDefinition) => {
      if (
        role.isBuiltin ||
        role.id === DEFAULT_FALLBACK_ROLE_ID ||
        role.id === PLATFORM_ADMIN_ROLE_ID
      ) {
        return;
      }
      const memberCount = roleMemberCounts.get(role.id) ?? 0;
      setConfirmDialog({
        title: tp.confirmDialog.deleteRoleTitle,
        message: isZh
          ? `确定删除角色「${role.name}」吗？（当前已分配 ${memberCount} 名成员）`
          : `Delete role "${role.name}"? (${memberCount} assigned members)`,
        impact: tp.confirmDialog.deleteRoleImpact,
        onConfirm: () => handleDeleteRole(role),
      });
    },
    [
      handleDeleteRole,
      isZh,
      roleMemberCounts,
      tp.confirmDialog.deleteRoleImpact,
      tp.confirmDialog.deleteRoleTitle,
    ],
  );

  const requestDeleteUnifiedRule = useCallback(
    (rule: PermissionRuleV2) => {
      setConfirmDialog({
        title: tp.confirmDialog.deleteRuleTitle,
        message: isZh
          ? `确定删除权限规则「${rule.name}」吗？`
          : `Delete permission rule "${rule.name}"?`,
        impact: tp.confirmDialog.deleteRuleImpact,
        onConfirm: () => handleDeleteUnifiedRule(rule),
      });
    },
    [
      handleDeleteUnifiedRule,
      isZh,
      tp.confirmDialog.deleteRuleImpact,
      tp.confirmDialog.deleteRuleTitle,
    ],
  );

  const wrapWithI18n = (children: React.ReactNode) => (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={tp}
      pageLabelFallbacks={pageLabelFallbacks}
    >
      {children}
    </PermissionsI18nProvider>
  );

  if (!isConfirmedAdmin) {
    const navItems = appShell?.plugin.navigation.items ?? [];
    const resolvePageName = (pageId: string): string => {
      if (pageId === '*') {
        return isZh ? '全部业务页面' : 'All workspace pages';
      }
      const navHit = navItems.find((item) => item.id === pageId || item.menuCode === pageId);
      if (navHit) {
        return navHit.label[locale];
      }
      return pageLabelFallbacks?.[pageId] ?? pageId;
    };

    const formatRoleDisplay = (roleId: string): string => {
      if (roleId === PLATFORM_ADMIN_ROLE_ID) return isZh ? '管理员' : 'Administrator';
      if (roleId === 'platform_user') return isZh ? '普通成员' : 'Member';
      if (roleId === DEFAULT_FALLBACK_ROLE_ID) return isZh ? '默认成员' : 'Default Member';
      return roleId;
    };

    const allowedPagesList = resolvedEffectivePerms?.allowedPages ?? [];
    const roleLabels = (authUser?.roles ?? [])
      .filter((r) => r.trim().length > 0)
      .map(formatRoleDisplay);
    const departmentDisplay = authUser?.departmentName ?? authUser?.departmentId ?? '';
    const defaultLanding = resolvedEffectivePerms?.defaultLandingRoute;
    const allowedDataSourceKeys = Object.entries(resolvedEffectivePerms?.dataSources ?? {})
      .filter(([, perm]) => perm?.allowed)
      .map(([key]) => key);
    const labeledDataSources = allowedDataSourceKeys
      .map((dsKey) => dataSourceLabelFallbacks?.[dsKey])
      .filter((label): label is string => Boolean(label));

    return wrapWithI18n(
      <ScrollArea axis="vertical" className={styles.pageScroll}>
        <div
          className={styles.nonAdminWrap}
          data-testid="permissions-non-admin-notice"
          role="region"
          aria-label={isZh ? '权限配置访问说明' : 'Permission Settings Access Notice'}
        >
          <div className={styles.nonAdminCard}>
            <div className={styles.nonAdminHeader}>
              <span className={styles.nonAdminIcon} aria-hidden="true">
                <Lock size={18} strokeWidth={1.75} />
              </span>
              <div className={styles.nonAdminHeadingGroup}>
                <h2 className={styles.nonAdminTitle}>
                  {isZh ? '仅管理员可管理权限配置' : 'Administrator Access Required'}
                </h2>
                <p className={styles.nonAdminDesc}>
                  {isZh
                    ? '您当前为非管理员账号，仅平台管理员可编辑登录授权、角色及数据权限规则。以下为您当前生效的只读权限摘要。'
                    : 'Only administrators can edit login access, roles, and permission rules. Below is a read-only summary of your current active access.'}
                </p>
              </div>
            </div>

            <dl className={styles.nonAdminSummaryList} data-testid="permissions-non-admin-summary">
              {authUser?.displayName ? (
                <div className={styles.nonAdminSummaryRow}>
                  <dt className={styles.nonAdminSummaryLabel}>
                    {isZh ? '当前账号' : 'Account'}
                  </dt>
                  <dd className={styles.nonAdminSummaryValue}>
                    {maskName(authUser.displayName)}
                  </dd>
                </div>
              ) : null}

              {departmentDisplay ? (
                <div className={styles.nonAdminSummaryRow}>
                  <dt className={styles.nonAdminSummaryLabel}>
                    {isZh ? '所属部门' : 'Department'}
                  </dt>
                  <dd className={styles.nonAdminSummaryValue}>{departmentDisplay}</dd>
                </div>
              ) : null}

              {roleLabels.length > 0 ? (
                <div className={styles.nonAdminSummaryRow}>
                  <dt className={styles.nonAdminSummaryLabel}>
                    {isZh ? '当前角色' : 'Active Roles'}
                  </dt>
                  <dd className={styles.nonAdminBadgeRow}>
                    {roleLabels.map((roleId) => (
                      <Badge key={roleId} size="sm" tone="neutral">
                        {roleId}
                      </Badge>
                    ))}
                  </dd>
                </div>
              ) : null}

              {allowedPagesList.length > 0 ? (
                <div className={styles.nonAdminSummaryRow}>
                  <dt className={styles.nonAdminSummaryLabel}>
                    {isZh ? '可访问页面' : 'Accessible Pages'}
                  </dt>
                  <dd className={styles.nonAdminBadgeRow}>
                    {allowedPagesList.map((pageId) => (
                      <Badge key={pageId} size="sm" tone="info">
                        {resolvePageName(pageId)}
                      </Badge>
                    ))}
                  </dd>
                </div>
              ) : null}

              {defaultLanding ? (
                <div className={styles.nonAdminSummaryRow}>
                  <dt className={styles.nonAdminSummaryLabel}>
                    {isZh ? '默认工作台' : 'Default Workbench'}
                  </dt>
                  <dd className={styles.nonAdminSummaryValue}>
                    {resolvePageName(defaultLanding)}
                  </dd>
                </div>
              ) : null}

              {allowedDataSourceKeys.length > 0 ? (
                <div className={styles.nonAdminSummaryRow}>
                  <dt className={styles.nonAdminSummaryLabel}>
                    {isZh ? '数据访问范围' : 'Data Access'}
                  </dt>
                  <dd className={styles.nonAdminBadgeRow}>
                    {labeledDataSources.length > 0 ? (
                      labeledDataSources.map((dsLabel) => (
                        <Badge key={dsLabel} size="sm" tone="success">
                          {dsLabel}
                        </Badge>
                      ))
                    ) : (
                      <Badge size="sm" tone="success">
                        {isZh
                          ? `已授权 ${allowedDataSourceKeys.length} 项业务数据源`
                          : `${allowedDataSourceKeys.length} authorized data source(s)`}
                      </Badge>
                    )}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>
      </ScrollArea>,
    );
  }

  if (loading) {
    return wrapWithI18n(
      <div className={styles.loadingWrap} role="status" aria-live="polite">
        <Loader2 size={18} strokeWidth={1.75} className={styles.spinner} aria-hidden="true" />
        <span>{tp.loading}</span>
      </div>,
    );
  }

  if (loadError || !catalog) {
    return wrapWithI18n(
      <div className={styles.page}>
        <EmptyState
          icon={<ShieldCheck size={22} strokeWidth={1.75} />}
          title={loadError ?? tp.loadError}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadConfig({ forceBlocking: true })}
            >
              {tp.retry}
            </Button>
          }
        />
      </div>,
    );
  }

  const tabItems: readonly { readonly id: PermissionsTabId; readonly label: string }[] = [
    { id: 'allowlist', label: tp.tabs.allowlist },
    { id: 'roles', label: tp.tabs.roles },
    { id: 'rules', label: tp.tabs.rules },
    { id: 'preview', label: tp.tabs.preview },
  ];

  return wrapWithI18n(
    <div
      className={styles.pageFullBleed}
      data-testid="permissions-page"
      data-active-tab={permissionsTab}
      data-full-bleed="true"
    >
      {shouldRenderBuiltInTabs && (
        <div
          className={styles.builtInTabBar}
          role="tablist"
          aria-label={tp.title}
          data-testid="permissions-builtin-tabs"
        >
          {tabItems.map((tab) => {
            const active = permissionsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active ? 'true' : undefined}
                data-testid={`permissions-tab-${tab.id}`}
                className={styles.builtInTabBtn}
                onClick={() => handleSelectTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {permissionsTab === 'allowlist' && (
        <AuthorizedMembersTable
          model={authorizedFlatTable}
          roles={visibleRoles}
          userRoleAssignments={nonSuperAdminUserRoleAssignments}
          currentAdminUserId={currentAdminUserId || authUser?.userId}
          savingAllowlist={savingAllowlist}
          savingRoleUserId={savingRoleUserId}
          batchSavingRoles={batchSavingRoles}
          onOpenAddLoginAuth={() => setLoginAuthModalOpen(true)}
          onRequestRemoveDept={requestRemoveAuthorizedDept}
          onRequestRemoveMember={requestRemoveDirectMember}
          onRequestBatchRemoveMembers={requestBatchRemoveDirectMembers}
          onSaveMemberRoles={handleSaveMemberRoles}
          onBatchSaveRoles={handleBatchSaveRoles}
        />
      )}

      {permissionsTab === 'roles' && (
        <RolesManagementPanel
          roles={visibleRoles}
          userRoleAssignments={nonSuperAdminUserRoleAssignments}
          members={nonSuperAdminUnifiedMembers}
          authorizedMembers={authorizedNonSuperAdminMembers}
          protectedAdmins={protectedAdmins}
          deletingRoleId={deletingRoleId}
          onCreateRole={() =>
            setRoleEditorModal({ open: true, mode: 'create', role: null })
          }
          onEditRole={(role) =>
            setRoleEditorModal({ open: true, mode: 'edit', role })
          }
          onDeleteRole={(role) => requestDeleteRole(role)}
        />
      )}

      {permissionsTab === 'rules' &&
        (editingRuleState !== null ? (
          <ScrollArea axis="vertical" className={styles.pageScroll}>
            <div className={styles.editorFullWidth} data-testid="rule-studio-fullwidth">
              <Suspense fallback={<PermissionsSubViewFallback label={tp.loading} />}>
                <RuleStudioEditor
                  key={
                    editingRuleState.mode === 'edit'
                      ? `edit-${editingRuleState.rule.id}-${editingRuleState.rule.updatedAt}`
                      : 'create-new'
                  }
                  mode={editingRuleState.mode}
                  initialRule={
                    editingRuleState.mode === 'edit' ? editingRuleState.rule : undefined
                  }
                  catalog={catalog}
                  roles={ruleScopeRoles}
                  userRoleAssignments={nonSuperAdminUserRoleAssignments}
                  members={nonSuperAdminUnifiedMembers}
                  allMembers={unifiedMembers}
                  authorizedMembers={authorizedNonSuperAdminMembers}
                  orgSnapshot={orgSnapshot}
                  foldSameLabelParentChild={foldSameLabelParentChild}
                  onCancel={() => setEditingRuleState(null)}
                  onSave={handleSaveUnifiedRule}
                />
              </Suspense>
            </div>
          </ScrollArea>
        ) : (
          <div className={styles.tabPane} data-testid="permissions-rules-pane">
            <div className={styles.topChrome}>
              <div className={styles.toolbarRow} data-testid="permissions-rules-toolbar">
                <div className={styles.headerMeta}>
                  <h3 className={styles.sectionTitle}>{tp.tabs.rules}</h3>
                  <Badge size="sm" tone="neutral" data-testid="rules-count-badge">
                    {isZh ? `${rules.length} 条规则` : `${rules.length} rules`}
                  </Badge>
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  data-testid="rules-new-rule-btn"
                  onClick={() => setEditingRuleState({ mode: 'create' })}
                >
                  <Plus size={15} strokeWidth={2} aria-hidden="true" />
                  <span>{tp.rules.newRuleBtn}</span>
                </Button>
              </div>
            </div>

            <ScrollArea axis="vertical" className={styles.pageScroll}>
              <div
                className={styles.ruleList}
                data-testid="unified-rules-list"
                data-density="compact"
              >
                {rules.length === 0 ? (
                  <div className={styles.emptyRulesWrap} data-testid="unified-rules-empty">
                    <EmptyState
                      icon={<SlidersHorizontal size={20} strokeWidth={1.65} />}
                      title={tp.rules.emptyRulesTitle}
                      description={tp.rules.emptyRulesDesc}
                      action={
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setEditingRuleState({ mode: 'create' })}
                        >
                          <Plus size={14} strokeWidth={2} aria-hidden="true" />
                          <span>{tp.rules.newRuleBtn}</span>
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <>
                    <div className={styles.ruleListHeader} data-testid="unified-rules-header">
                      <span>{tp.rules.colName}</span>
                      <span>{tp.rules.colScope}</span>
                      <span>{tp.rules.colSummary}</span>
                      <span aria-hidden="true" />
                    </div>

                    {rules.map((rule) => {
                      const isDeleting = deletingRuleId === rule.id;
                      const isToggling = togglingRuleId === rule.id;
                      const scopeChips = formatScopeBadgeItems(rule.scope, {
                        roles: ruleScopeRoles,
                        members: unifiedMembers,
                        catalog,
                        orgSnapshot,
                        isZh,
                        maskName,
                      });
                      const scopeTitle = scopeChips.map((c) => c.text).join(' ');
                      const summary = summarizeRulePermissions(rule, catalog);

                      const pagesBadgeText = `${summary.grantedPagesCount}/${summary.totalConfigurablePagesCount} ${tp.rules.pagesBadgeUnit}`;
                      const dataSourcesBadgeText =
                        summary.allowedDataSourcesCount > 0
                          ? `${summary.allowedDataSourcesCount}/${summary.totalDataSourcesCount} ${tp.rules.dataSourcesBadgeUnit}`
                          : tp.rules.deniedBadge;

                      return (
                        <div
                          key={rule.id}
                          className={styles.ruleRow}
                          data-disabled={!rule.enabled ? 'true' : undefined}
                          data-testid={`unified-rule-row-${rule.id}`}
                        >
                          <div className={styles.ruleNameCell}>
                            <span className={styles.ruleName} title={rule.name}>
                              {rule.name}
                            </span>
                          </div>

                          <div
                            className={styles.ruleScopeCell}
                            data-testid={`unified-rule-scope-${rule.id}`}
                            title={scopeTitle || undefined}
                          >
                            {scopeChips.length === 0 ? (
                              <span className={styles.emptyScopeNote}>
                                {tp.rules.emptyScopeSummary}
                              </span>
                            ) : (
                              scopeChips.map((chip) => {
                                if (chip.kind === 'combinator') {
                                  return (
                                    <span key={chip.key} className={styles.scopeCombinatorChip}>
                                      {chip.text}
                                    </span>
                                  );
                                }
                                if (chip.kind === 'paren') {
                                  return (
                                    <span key={chip.key} className={styles.scopeParen}>
                                      {chip.text}
                                    </span>
                                  );
                                }
                                return (
                                  <span
                                    key={chip.key}
                                    className={styles.scopeCondChip}
                                    data-negated={chip.operator === 'not_in' ? 'true' : undefined}
                                  >
                                    {chip.text}
                                  </span>
                                );
                              })
                            )}
                          </div>

                          <div
                            className={styles.ruleSummaryCell}
                            data-testid={`unified-rule-summary-${rule.id}`}
                          >
                            <Badge
                              size="sm"
                              tone={summary.grantedPagesCount > 0 ? 'info' : 'neutral'}
                              data-testid={`unified-rule-summary-pages-${rule.id}`}
                            >
                              {pagesBadgeText}
                            </Badge>
                            <Badge
                              size="sm"
                              tone={summary.allowedDataSourcesCount > 0 ? 'success' : 'neutral'}
                              data-testid={`unified-rule-summary-datasources-${rule.id}`}
                            >
                              {dataSourcesBadgeText}
                            </Badge>
                          </div>

                          <div className={styles.ruleActionsCell}>
                            <Switch
                              data-testid={`toggle-rule-enabled-${rule.id}`}
                              aria-label={
                                rule.enabled ? tp.rules.enabledLabel : tp.rules.disabledLabel
                              }
                              checked={rule.enabled}
                              disabled={isToggling || isDeleting}
                              onCheckedChange={(checked) =>
                                void handleToggleRuleEnabled(rule, checked)
                              }
                            />

                            <IconButton
                              variant="ghost"
                              size="sm"
                              data-testid={`edit-rule-btn-${rule.id}`}
                              aria-label={tp.rules.editRuleBtn}
                              title={tp.rules.editRuleBtn}
                              disabled={isDeleting}
                              onClick={() =>
                                setEditingRuleState({ mode: 'edit', rule })
                              }
                            >
                              <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                            </IconButton>

                            <IconButton
                              variant="danger"
                              size="sm"
                              loading={isDeleting}
                              data-testid={`delete-rule-btn-${rule.id}`}
                              aria-label={isDeleting ? tp.rules.deleting : tp.rules.deleteRuleBtn}
                              title={tp.rules.deleteRuleBtn}
                              disabled={deletingRuleId !== null && !isDeleting}
                              onClick={() => requestDeleteUnifiedRule(rule)}
                            >
                              <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                            </IconButton>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </ScrollArea>
          </div>
        ))}

      {permissionsTab === 'preview' && (
        <div className={styles.previewPane} data-testid="permissions-preview-pane">
          <Suspense fallback={<PermissionsSubViewFallback label={tp.loading} />}>
            <EffectivePermissionsSimulator
              focusSection="all"
              catalog={catalog}
              orgSnapshot={orgSnapshot}
              directoryUsers={fallbackDirectoryUsers}
              loginAllowlist={allowlistDraft}
              protectedAdmins={protectedAdmins}
              envAdminSubjectIds={envAdminSubjectIds}
              envAdminEmails={envAdminEmails}
              userRoleAssignments={nonSuperAdminUserRoleAssignments}
              policyRevision={policyRevision}
              fetchProtected={fetchProtected}
              apiBaseUrl={apiBaseUrl}
              pageLabelFallbacks={pageLabelFallbacks}
              sampleRowsByDataSource={sampleRowsByDataSource}
              evaluateLocalSimulation={evaluateLocalSimulation}
            />
          </Suspense>
        </div>
      )}

      {loginAuthModalOpen && (
        <Suspense fallback={null}>
          <LoginAuthOrgModal
            open={loginAuthModalOpen}
            departments={orgSnapshot?.departments ?? EMPTY_ORG_DEPTS}
            users={orgSnapshot?.users ?? EMPTY_ORG_USERS}
            initialSelectedDeptIds={allowlistDraft.allowedDeptIds}
            initialSelectedUserIds={allowlistDraft.allowedUserIds}
            protectedAdmins={protectedAdmins}
            envAdminSubjectIds={envAdminSubjectIds}
            envAdminEmails={envAdminEmails}
            fetchProtected={fetchProtected}
            apiBaseUrl={apiBaseUrl}
            onClose={() => setLoginAuthModalOpen(false)}
            onConfirm={async ({ deptIds, userIds }) =>
              persistAllowlist({
                ...allowlistDraft,
                mode: 'allowlist',
                allowedDeptIds: deptIds,
                allowedUserIds: userIds,
              })
            }
          />
        </Suspense>
      )}

      <RoleEditorModal
        open={roleEditorModal.open}
        mode={roleEditorModal.mode}
        role={roleEditorModal.role}
        onClose={() => setRoleEditorModal(CLOSED_ROLE_EDITOR_MODAL)}
        onSubmit={handleSubmitRoleEditor}
      />

      <PermissionsConfirmDialog
        open={confirmDialog !== null}
        title={confirmDialog?.title ?? ''}
        message={confirmDialog?.message ?? ''}
        impact={confirmDialog?.impact}
        confirming={confirmingDialog}
        onCancel={() => {
          if (!confirmingDialogRef.current) {
            setConfirmDialog(null);
          }
        }}
        onConfirm={executeConfirmDialog}
      />
    </div>,
  );
}

export { AppPermissionsPage as PermissionsPage };
export default AppPermissionsPage;
