import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, ShieldCheck, UserCheck } from 'lucide-react';
import {
  DEFAULT_FALLBACK_ROLE_ID,
  PLATFORM_ADMIN_ROLE_ID,
  buildV3RlsOrgIndex,
  filterRowsWithV3Rls,
  type AdminPermissionsSimulateResponse,
  type DataSourceFieldType,
  type DataSourceRecordScopeKindV3,
  type DataSourceRuleMode,
  type DirectoryUserItem,
  type DirectoryUsersResponse,
  type DomainPermissionsCatalog,
  type DomainPermissionVariableMeta,
  type EffectiveDataSourcePermission,
  type LoginAllowlistConfig,
  type OrgDirectoryDepartmentRecord,
  type OrgDirectorySnapshot,
  type OrgUserAttributes,
  type PageVariableModeV2,
  type PermissionRuleAttribution,
  type ProtectedAdminSummary,
  type SimulatedEffectiveDataSourcePermission,
  type SimulatedEffectivePermissions,
  type UserRoleAssignmentsMap,
  type VariableScopeMode,
  type V3RlsDynamicOrgNodeInput,
} from '@local-bi/contracts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  MasterDetailItem,
  MasterDetailLayout,
} from '@local-bi/ui-kit/arc/master-detail-layout';
import { SearchField } from '@local-bi/ui-kit/arc/search-field/search-field.tsx';
import { useOptionalAppShell } from '../../AppShellContext.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import {
  buildDeptMap,
  extractOrgUserMeta,
  getActiveOrgDepartments,
  getActiveOrgUsers,
  isMemberLoginAuthorized,
} from './org-tree-utils.ts';
import {
  buildUnifiedPermissionMembers,
  formatAttributionLabel,
  formatOrgBindingModeLabel,
  formatResolvedExpressionSummary,
  resolveOrgNodeDisplayLabel,
} from './policy-rules-utils.ts';
import {
  formatDynamicBindingDisplay,
  resolveVariableValueDisplay,
} from './rule-studio-utils.ts';
import styles from './EffectivePermissionsSimulator.module.css';

export interface EffectivePermissionsSimulatorProps {
  readonly focusSection?: 'all' | 'pages' | 'dataSources';
  readonly catalog: DomainPermissionsCatalog;
  readonly orgSnapshot: OrgDirectorySnapshot | null;
  readonly directoryUsers: readonly DirectoryUserItem[];
  readonly loginAllowlist: LoginAllowlistConfig;
  readonly protectedAdmins?: readonly ProtectedAdminSummary[];
  readonly envAdminSubjectIds?: readonly string[];
  readonly envAdminEmails?: readonly string[];
  readonly userRoleAssignments?: UserRoleAssignmentsMap;
  readonly policyRevision: number;
  readonly fetchProtected?: typeof fetch;
  readonly apiBaseUrl?: string;
  readonly pageLabelFallbacks?: Readonly<Record<string, string>>;
  readonly sampleRowsByDataSource?: Readonly<
    Record<string, readonly Readonly<Record<string, unknown>>[]>
  >;
  readonly evaluateLocalSimulation?: (
    member: SimulatorMember,
  ) => SimulatedEffectivePermissions | null;
}

export interface EvaluateSimulatorSampleRowsInput<
  TRow extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
> {
  readonly catalog: DomainPermissionsCatalog;
  readonly orgSnapshot?: OrgDirectorySnapshot | null;
  readonly dataSourceKey: string;
  readonly permission: EffectiveDataSourcePermission;
  readonly rows: readonly TRow[];
}

export function evaluateSimulatorSampleRows<
  TRow extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
>(input: EvaluateSimulatorSampleRowsInput<TRow>): TRow[] {
  if (!input.permission.allowed || input.permission.mode === 'denied') {
    return [];
  }
  const activeDepts = getActiveOrgDepartments(input.orgSnapshot?.departments ?? []);
  const dynamicOrgNodes: V3RlsDynamicOrgNodeInput[] = activeDepts.map((dept) => ({
    key: dept.deptId,
    canonicalId: dept.externalId || dept.deptId,
    ...(dept.parentDeptId ? { parentKey: dept.parentDeptId } : {}),
    tokens: [dept.deptId, dept.externalId ?? '', dept.name].filter(Boolean),
  }));
  const orgIndex = buildV3RlsOrgIndex(input.catalog, dynamicOrgNodes);
  return filterRowsWithV3Rls({
    rows: input.rows,
    rule: input.permission,
    catalog: input.catalog,
    dataSourceKey: input.dataSourceKey,
    orgIndex,
  });
}

function resolveSimulatorApiUrl(path: string, apiBaseUrl?: string): string {
  const base = apiBaseUrl?.trim().replace(/\/+$/, '') ?? '';
  return base ? `${base}${path}` : path;
}

export interface SimulatorMember {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
  readonly deptId: string;
  readonly deptLabel: string;
  readonly avatarUrl?: string;
  readonly jobTitle: string;
  readonly candidateIds: readonly string[];
  readonly primaryDeptId?: string;
  readonly deptIds?: readonly string[];
  readonly l1DeptId?: string;
  readonly l2DeptId?: string;
  readonly l1DeptName?: string;
  readonly l2DeptName?: string;
  readonly departmentPath?: readonly string[];
  readonly ancestorDeptIds?: readonly string[];
  readonly externalSubjectId?: string;
  readonly openId?: string;
  readonly unionId?: string;
  readonly roles?: readonly string[];
  readonly attributes?: OrgUserAttributes;
  readonly isEnvAdmin?: boolean;
}

function collectDirectoryCandidateIds(item: DirectoryUserItem): string[] {
  const keys = [
    item.userId,
    item.open_id,
    item.open_id ? `feishu:${item.open_id}` : undefined,
    item.union_id,
    item.union_id ? `feishu:${item.union_id}` : undefined,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keys) {
    const trimmed = raw?.trim() ?? '';
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function resolveDirectoryDeptLabel(
  item: DirectoryUserItem,
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
): string {
  return (
    item.l2DeptName?.trim() ||
    item.l1DeptName?.trim() ||
    item.departmentPath.map((s) => s.trim()).filter(Boolean).join(' / ') ||
    deptById.get(item.primaryDeptId)?.name ||
    ''
  );
}

function mergeMemberSources(
  orgSnapshot: OrgDirectorySnapshot | null,
  directoryUsers: readonly DirectoryUserItem[],
  deptById: ReadonlyMap<string, OrgDirectoryDepartmentRecord>,
  remoteUsers: readonly DirectoryUserItem[],
  protectedAdmins: readonly ProtectedAdminSummary[] = [],
): SimulatorMember[] {
  const members: SimulatorMember[] = [];
  const indexByAlias = new Map<string, number>();

  const registerAliases = (aliases: readonly string[], idx: number) => {
    for (const alias of aliases) {
      const trimmed = alias.trim();
      if (trimmed && !indexByAlias.has(trimmed)) {
        indexByAlias.set(trimmed, idx);
      }
      const lower = trimmed.toLowerCase();
      if (lower && !indexByAlias.has(lower)) {
        indexByAlias.set(lower, idx);
      }
    }
  };

  const activeOrgUsers = getActiveOrgUsers(orgSnapshot?.users ?? []);
  for (const user of activeOrgUsers) {
    const meta = extractOrgUserMeta(user);
    const userId = user.userId.trim();
    if (!userId) continue;
    const deptId = user.primaryDeptId?.trim() || user.deptIds?.[0]?.trim() || '';
    const deptLabel = deptById.get(deptId)?.name || '';
    const attrs = (user.attributes ?? {}) as OrgUserAttributes;
    const email = typeof attrs.email === 'string' ? attrs.email.trim() : '';
    const displayName = user.displayName.trim() || email || userId;

    const idx = members.length;
    members.push({
      userId,
      displayName,
      email,
      deptId,
      deptLabel,
      avatarUrl: meta.avatarUrl,
      jobTitle: meta.jobTitle,
      candidateIds: meta.candidateIds,
      primaryDeptId: user.primaryDeptId,
      deptIds: user.deptIds,
      ancestorDeptIds: user.ancestorDeptIds,
      externalSubjectId: user.externalSubjectId,
      openId: meta.openId,
      roles: user.roles,
      attributes: attrs,
    });
    registerAliases(meta.candidateIds, idx);
  }

  const upsertDirectoryUser = (item: DirectoryUserItem) => {
    const candidateIds = collectDirectoryCandidateIds(item);
    const dirDeptLabel = resolveDirectoryDeptLabel(item, deptById);
    const dirDeptId =
      item.primaryDeptId?.trim() || item.l2DeptId?.trim() || item.l1DeptId?.trim() || '';

    let existingIdx: number | undefined;
    for (const key of candidateIds) {
      const hit = indexByAlias.get(key) ?? indexByAlias.get(key.toLowerCase());
      if (hit !== undefined) {
        existingIdx = hit;
        break;
      }
    }

    if (existingIdx !== undefined) {
      const prev = members[existingIdx]!;
      const mergedCandidates = Array.from(new Set([...prev.candidateIds, ...candidateIds]));
      const mergedDeptIds = Array.from(
        new Set([...(prev.deptIds ?? []), ...(item.deptIds ?? [])].filter(Boolean)),
      );
      members[existingIdx] = {
        ...prev,
        email: prev.email || item.email?.trim() || '',
        deptId: prev.deptId || dirDeptId,
        deptLabel: prev.deptLabel || dirDeptLabel,
        avatarUrl: prev.avatarUrl || item.avatarUrl || undefined,
        jobTitle: prev.jobTitle || item.jobTitle?.trim() || '',
        candidateIds: mergedCandidates,
        primaryDeptId: prev.primaryDeptId || item.primaryDeptId,
        deptIds: mergedDeptIds,
        l1DeptId: prev.l1DeptId || item.l1DeptId,
        l2DeptId: prev.l2DeptId || item.l2DeptId,
        l1DeptName: prev.l1DeptName || item.l1DeptName,
        l2DeptName: prev.l2DeptName || item.l2DeptName,
        departmentPath: prev.departmentPath?.length ? prev.departmentPath : item.departmentPath,
        openId: prev.openId || item.open_id,
        unionId: prev.unionId || item.union_id,
      };
      registerAliases(candidateIds, existingIdx);
      return;
    }

    const fallbackId = item.userId.trim() || item.open_id?.trim() || '';
    if (!fallbackId) return;

    const idx = members.length;
    members.push({
      userId: fallbackId,
      displayName: item.name.trim() || item.email?.trim() || fallbackId,
      email: item.email?.trim() || '',
      deptId: dirDeptId,
      deptLabel: dirDeptLabel,
      avatarUrl: item.avatarUrl || undefined,
      jobTitle: item.jobTitle?.trim() || '',
      candidateIds: candidateIds.length > 0 ? candidateIds : [fallbackId],
      primaryDeptId: item.primaryDeptId,
      deptIds: item.deptIds,
      l1DeptId: item.l1DeptId,
      l2DeptId: item.l2DeptId,
      l1DeptName: item.l1DeptName,
      l2DeptName: item.l2DeptName,
      departmentPath: item.departmentPath,
      openId: item.open_id,
      unionId: item.union_id,
    });
    registerAliases(candidateIds.length > 0 ? candidateIds : [fallbackId], idx);
  };

  for (const item of directoryUsers) {
    upsertDirectoryUser(item);
  }
  for (const item of remoteUsers) {
    upsertDirectoryUser(item);
  }

  for (const admin of protectedAdmins) {
    const adminCandidates = [
      admin.userId,
      admin.externalSubjectId,
      admin.openId,
      admin.openId ? `feishu:${admin.openId}` : undefined,
      admin.unionId,
      admin.unionId ? `feishu:${admin.unionId}` : undefined,
    ]
      .map((v) => v?.trim() ?? '')
      .filter(Boolean);
    const adminEmailLower = admin.email?.trim().toLowerCase() ?? '';
    const existingHit =
      adminCandidates.some((k) => indexByAlias.has(k) || indexByAlias.has(k.toLowerCase())) ||
      (adminEmailLower !== '' &&
        members.some((m) => m.email.trim().toLowerCase() === adminEmailLower));
    if (existingHit || !admin.userId?.trim()) continue;

    const deptId = admin.primaryDeptId?.trim() || admin.deptIds?.[0]?.trim() || '';
    const deptLabel = deptById.get(deptId)?.name || '';
    const idx = members.length;
    members.push({
      userId: admin.userId.trim(),
      displayName: admin.name?.trim() || admin.email?.trim() || admin.userId.trim(),
      email: admin.email?.trim() ?? '',
      deptId,
      deptLabel,
      avatarUrl: admin.avatarUrl?.trim() || undefined,
      jobTitle: admin.jobTitle?.trim() ?? '',
      candidateIds: adminCandidates.length > 0 ? adminCandidates : [admin.userId.trim()],
      primaryDeptId: admin.primaryDeptId,
      deptIds: admin.deptIds,
      externalSubjectId: admin.externalSubjectId,
      openId: admin.openId,
      unionId: admin.unionId,
      roles: ['platform_admin'],
      isEnvAdmin: true,
    });
    registerAliases(adminCandidates, idx);
  }

  return members;
}

function getAttributionTone(kind: PermissionRuleAttribution['kind']): BadgeTone {
  switch (kind) {
    case 'admin_bypass':
    case 'guest_bypass':
    case 'user_override':
    case 'role_rule':
    case 'role_union':
    case 'policy_rule':
    case 'policy_rule_union':
      return 'info';
    case 'dept_rule':
    case 'default_policy':
    case 'implicit_default':
    default:
      return 'neutral';
  }
}

export function EffectivePermissionsSimulator({
  focusSection = 'all',
  catalog,
  orgSnapshot,
  directoryUsers,
  loginAllowlist,
  protectedAdmins,
  envAdminSubjectIds,
  envAdminEmails,
  userRoleAssignments,
  policyRevision,
  fetchProtected: fetchProtectedProp,
  apiBaseUrl: apiBaseUrlProp,
  pageLabelFallbacks: pageLabelFallbacksProp,
  sampleRowsByDataSource,
  evaluateLocalSimulation,
}: EffectivePermissionsSimulatorProps) {
  const appShell = useOptionalAppShell();
  const usingRuntimeFetchProtected =
    Boolean(appShell?.runtime.fetchProtected) &&
    (!fetchProtectedProp || fetchProtectedProp === appShell?.runtime.fetchProtected);
  const fetchProtected =
    fetchProtectedProp ?? appShell?.runtime.fetchProtected ?? appShell?.runtime.fetchImpl;
  const apiBaseUrl = usingRuntimeFetchProtected
    ? undefined
    : (apiBaseUrlProp ?? appShell?.runtime.apiBaseUrl);
  const {
    locale,
    copy,
    privacyMask,
    maskName,
    maskEmail,
    pageLabelFallbacks: ctxPageLabelFallbacks,
  } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const ts = copy.simulator;
  const dynamicBindingLabels = copy.ruleStudio.pages.dynamicBindings;
  const effectivePageLabelFallbacks = pageLabelFallbacksProp ?? ctxPageLabelFallbacks;

  const [searchQuery, setSearchQuery] = useState('');
  const [remoteSearchUsers, setRemoteSearchUsers] = useState<readonly DirectoryUserItem[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<SimulatedEffectivePermissions | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const searchSeqRef = useRef(0);
  const simSeqRef = useRef(0);

  const activeDepts = useMemo(
    () => getActiveOrgDepartments(orgSnapshot?.departments ?? []),
    [orgSnapshot?.departments],
  );
  const deptById = useMemo(() => buildDeptMap(activeDepts), [activeDepts]);

  const resolveOrgNodeLabel = useCallback(
    (rawKey: string | undefined): string => {
      const key = rawKey?.trim() ?? '';
      if (!key) return '';
      return resolveOrgNodeDisplayLabel(key, catalog, orgSnapshot, isZh, true);
    },
    [catalog, orgSnapshot, isZh],
  );

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || typeof fetchProtected !== 'function') {
      searchSeqRef.current += 1;
      setRemoteSearchUsers([]);
      setSearchingRemote(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    const controller = new AbortController();
    setSearchingRemote(true);

    const runSearch = async () => {
      try {
        const url = resolveSimulatorApiUrl(
          `/api/directory/users?q=${encodeURIComponent(trimmed)}&limit=30`,
          apiBaseUrl,
        );
        const res = await fetchProtected(url, { signal: controller.signal });
        if (controller.signal.aborted || searchSeqRef.current !== seq) return;
        if (!res.ok) {
          setRemoteSearchUsers([]);
          return;
        }
        const payload = (await res.json()) as DirectoryUsersResponse;
        if (controller.signal.aborted || searchSeqRef.current !== seq) return;
        const users = Array.isArray(payload.users) ? payload.users : [];
        setRemoteSearchUsers(users);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        if (searchSeqRef.current === seq) {
          setRemoteSearchUsers([]);
        }
      } finally {
        if (!controller.signal.aborted && searchSeqRef.current === seq) {
          setSearchingRemote(false);
        }
      }
    };

    void runSearch();

    return () => {
      controller.abort();
    };
  }, [searchQuery, fetchProtected, apiBaseUrl]);

  const remoteMatchedIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of remoteSearchUsers) {
      for (const id of collectDirectoryCandidateIds(item)) {
        set.add(id);
      }
    }
    return set;
  }, [remoteSearchUsers]);

  const allMembers = useMemo(
    () =>
      mergeMemberSources(
        orgSnapshot,
        directoryUsers,
        deptById,
        remoteSearchUsers,
        protectedAdmins,
      ),
    [orgSnapshot, directoryUsers, deptById, remoteSearchUsers, protectedAdmins],
  );

  const authorizedMembers = useMemo(
    () =>
      allMembers.filter((member) =>
        isMemberLoginAuthorized(member, {
          loginAllowlist,
          orgSnapshot,
          catalog,
          protectedAdmins,
          envAdminSubjectIds,
          envAdminEmails,
          userRoleAssignments,
        }),
      ),
    [
      allMembers,
      loginAllowlist,
      orgSnapshot,
      catalog,
      protectedAdmins,
      envAdminSubjectIds,
      envAdminEmails,
      userRoleAssignments,
    ],
  );

  const displayedMembers = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return authorizedMembers.filter((member) => {
      if (!qLower) return true;
      const localMatch =
        member.displayName.toLowerCase().includes(qLower) ||
        member.email.toLowerCase().includes(qLower) ||
        member.deptLabel.toLowerCase().includes(qLower) ||
        member.jobTitle.toLowerCase().includes(qLower) ||
        member.userId.toLowerCase().includes(qLower);
      if (localMatch) return true;
      return member.candidateIds.some((id) => remoteMatchedIdSet.has(id));
    });
  }, [authorizedMembers, searchQuery, remoteMatchedIdSet]);

  useEffect(() => {
    if (selectedUserId && authorizedMembers.some((m) => m.userId === selectedUserId)) {
      return;
    }
    const nextId = displayedMembers[0]?.userId ?? authorizedMembers[0]?.userId ?? null;
    if (nextId !== selectedUserId) {
      setSelectedUserId(nextId);
    }
  }, [selectedUserId, authorizedMembers, displayedMembers]);

  const selectedMember = useMemo(
    () => authorizedMembers.find((m) => m.userId === selectedUserId) ?? null,
    [authorizedMembers, selectedUserId],
  );

  useEffect(() => {
    if (!selectedUserId) {
      simSeqRef.current += 1;
      setSimulation(null);
      setSimLoading(false);
      setSimError(null);
      return;
    }

    if (evaluateLocalSimulation && selectedMember) {
      const localResult = evaluateLocalSimulation(selectedMember);
      if (localResult) {
        simSeqRef.current += 1;
        setSimulation(localResult);
        setSimLoading(false);
        setSimError(null);
        return;
      }
    }

    const fetcher = fetchProtected ?? globalThis.fetch;
    if (typeof fetcher !== 'function') {
      setSimError(ts.previewError);
      setSimLoading(false);
      return;
    }

    const seq = ++simSeqRef.current;
    const controller = new AbortController();
    setSimLoading(true);
    setSimError(null);

    const runSimulate = async () => {
      try {
        const url = resolveSimulatorApiUrl(
          `/api/admin/permissions/simulate?userId=${encodeURIComponent(selectedUserId)}`,
          apiBaseUrl,
        );
        const res = await fetcher(url, { signal: controller.signal });
        if (controller.signal.aborted || simSeqRef.current !== seq) return;
        if (!res.ok) {
          let detail = ts.previewError;
          try {
            const errBody = (await res.json()) as { error?: string; message?: string };
            if (errBody?.error || errBody?.message) {
              detail = errBody.error || errBody.message || detail;
            }
          } catch {}
          setSimError(detail);
          setSimulation(null);
          return;
        }
        const payload = (await res.json()) as AdminPermissionsSimulateResponse;
        if (controller.signal.aborted || simSeqRef.current !== seq) return;
        if (!payload?.ok || !payload.simulation) {
          setSimError(ts.previewError);
          setSimulation(null);
          return;
        }
        setSimulation(payload.simulation);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        if (simSeqRef.current === seq) {
          setSimError(err instanceof Error && err.message ? err.message : ts.previewError);
          setSimulation(null);
        }
      } finally {
        if (!controller.signal.aborted && simSeqRef.current === seq) {
          setSimLoading(false);
        }
      }
    };

    void runSimulate();

    return () => {
      controller.abort();
    };
  }, [
    selectedUserId,
    selectedMember,
    policyRevision,
    retryTick,
    fetchProtected,
    apiBaseUrl,
    evaluateLocalSimulation,
    ts.previewError,
  ]);

  const formatAttribution = useCallback(
    (attribution: PermissionRuleAttribution): string =>
      formatAttributionLabel(attribution, catalog.departmentOptions, orgSnapshot, isZh, ts),
    [catalog.departmentOptions, orgSnapshot, isZh, ts],
  );

  const formatItemRoleSources = useCallback(
    (attrs: readonly PermissionRuleAttribution[] | undefined): string | null => {
      if (!attrs || attrs.length === 0) return null;
      const sourceLabels: string[] = [];
      for (const attr of attrs) {
        if (attr.kind === 'policy_rule' || attr.kind === 'policy_rule_union') {
          for (const rule of attr.rules ?? []) {
            if (rule.ruleName && !sourceLabels.includes(rule.ruleName)) {
              sourceLabels.push(rule.ruleName);
            }
          }
          if ((!attr.rules || attr.rules.length === 0) && attr.matchedLabel) {
            if (!sourceLabels.includes(attr.matchedLabel)) {
              sourceLabels.push(attr.matchedLabel);
            }
          }
        } else if (attr.kind === 'role_rule' || attr.kind === 'role_union') {
          for (const r of attr.roles ?? []) {
            if (r.roleName && !sourceLabels.includes(r.roleName)) {
              sourceLabels.push(r.roleName);
            }
          }
          if ((!attr.roles || attr.roles.length === 0) && attr.matchedLabel) {
            if (!sourceLabels.includes(attr.matchedLabel)) {
              sourceLabels.push(attr.matchedLabel);
            }
          }
        } else {
          const formatted = formatAttribution(attr);
          if (formatted && !sourceLabels.includes(formatted)) {
            sourceLabels.push(formatted);
          }
        }
      }
      return sourceLabels.length > 0 ? sourceLabels.join(' · ') : null;
    },
    [formatAttribution],
  );

  const unifiedMembers = useMemo(
    () => buildUnifiedPermissionMembers(orgSnapshot, directoryUsers),
    [orgSnapshot, directoryUsers],
  );

  const variableMetaByKey = useMemo(() => {
    const map = new Map<string, DomainPermissionVariableMeta>();
    for (const v of catalog.variables ?? []) {
      map.set(v.key, v);
    }
    return map;
  }, [catalog.variables]);

  const pageLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const page of catalog.pages) {
      map.set(page.id, isZh ? page.label.zh : page.label.en);
    }
    if (effectivePageLabelFallbacks) {
      for (const [id, label] of Object.entries(effectivePageLabelFallbacks)) {
        if (!map.has(id)) {
          map.set(id, label);
        }
      }
    }
    return map;
  }, [catalog.pages, effectivePageLabelFallbacks, isZh]);

  const formatVariableMode = (mode: VariableScopeMode): string => {
    switch (mode) {
      case 'all':
        return ts.varModeAllShort;
      case 'org_bound':
        return ts.varModeOrgBoundShort;
      case 'manual':
      default:
        return ts.varModeManualShort;
    }
  };

  const formatPageVariableMode = (mode: PageVariableModeV2): string => {
    switch (mode) {
      case 'all':
        return ts.varModeAllShort;
      case 'dynamic':
        return ts.varModeDynamicShort;
      case 'manual':
      default:
        return ts.varModeManualShort;
    }
  };

  const formatRecordScopeKind = (kind: DataSourceRecordScopeKindV3): string => {
    switch (kind) {
      case 'all':
        return ts.scopeKindAll;
      case 'related_to_me':
        return ts.scopeKindRelatedToMe;
      case 'conditions':
      default:
        return ts.scopeKindConditions;
    }
  };

  const formatDataSourceMode = (mode: DataSourceRuleMode): string => {
    switch (mode) {
      case 'all':
        return ts.dsModeAllShort;
      case 'org_bound':
        return ts.dsModeOrgBoundShort;
      case 'manual':
        return ts.dsModeManualShort;
      case 'expression':
        return ts.dsModeExpressionShort;
      case 'denied':
      default:
        return ts.dsModeDeniedShort;
    }
  };

  const maskConditionValue = useCallback(
    (fieldType: DataSourceFieldType | undefined, val: string): string => {
      if (!privacyMask) return val;
      if (val.includes('@')) return maskEmail(val);
      if (fieldType === 'user_id') return maskName(val);
      return val;
    },
    [privacyMask, maskEmail, maskName],
  );

  const renderPagesSection = (sim: SimulatedEffectivePermissions) => {
    const isAllPages = sim.allowedPages.includes('*');
    const allPagesSource = formatItemRoleSources(sim.pageAttributions?.['*']);
    return (
      <section key="pages" className={styles.sectionBlock} data-testid="sim-section-pages">
        <div className={styles.sectionHeader}>
          <h4 className={styles.sectionTitle}>{ts.pagesSectionTitle}</h4>
          <Badge
            size="sm"
            outline
            tone={getAttributionTone(sim.pagesAttribution.kind)}
            data-testid="sim-pages-attribution"
            data-attribution-kind={sim.pagesAttribution.kind}
          >
            {formatAttribution(sim.pagesAttribution)}
          </Badge>
        </div>

        {isAllPages ? (
          <div className={styles.chipList}>
            <span className={styles.chip}>
              <span>{ts.allPagesAllowed}</span>
              {allPagesSource && (
                <span className={styles.chipSource} data-testid="sim-page-attribution-*">
                  {`(${allPagesSource})`}
                </span>
              )}
            </span>
          </div>
        ) : sim.allowedPages.length === 0 ? (
          <div className={styles.chipList}>
            {(sim.defaultLandingRoute ?? catalog.defaultLandingRoute) ? (
              <span className={styles.chip}>
                <span>
                  {pageLabelById.get(sim.defaultLandingRoute ?? catalog.defaultLandingRoute!) ??
                    (sim.defaultLandingRoute ?? catalog.defaultLandingRoute)}
                </span>
              </span>
            ) : (
              <span className={styles.mutedNote}>
                {isZh ? '暂无可见页面' : 'No visible pages'}
              </span>
            )}
          </div>
        ) : (
          <div className={styles.chipList}>
            {sim.allowedPages.map((pageId) => {
              const sourceLabel = formatItemRoleSources(sim.pageAttributions?.[pageId]);
              return (
                <span key={pageId} className={styles.chip}>
                  <span>{pageLabelById.get(pageId) ?? pageId}</span>
                  {sourceLabel && (
                    <span
                      className={styles.chipSource}
                      data-testid={`sim-page-attribution-${pageId}`}
                    >
                      {`(${sourceLabel})`}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}
        {sim.hiddenPages && sim.hiddenPages.length > 0 && (
          <div className={styles.chipList} data-testid="sim-hidden-pages">
            <span className={styles.mutedNote}>{`${ts.hiddenPagesTitle}:`}</span>
            {sim.hiddenPages.map((hidden) => (
              <Badge
                key={hidden.pageId}
                size="sm"
                tone="warning"
                data-testid={`sim-hidden-page-${hidden.pageId}`}
              >
                {`${pageLabelById.get(hidden.pageId) ?? hidden.pageId} (${ts.hiddenPageEmptyVarsReason})`}
              </Badge>
            ))}
          </div>
        )}
      </section>
    );
  };

  const renderVariablesSection = (sim: SimulatedEffectivePermissions) => {
    const pageVarEntries = sim.pageVariables ? Object.entries(sim.pageVariables) : [];

    if (pageVarEntries.length > 0) {
      return (
        <section key="variables" className={styles.sectionBlock} data-testid="sim-section-variables">
          <div className={styles.sectionHeader}>
            <h4 className={styles.sectionTitle}>{ts.pageVariablesSectionTitle}</h4>
          </div>

          <div className={styles.pageVarList}>
            {pageVarEntries.map(([pageId, varsMap]) => {
              const pageTitle =
                pageId === '*' ? ts.allPagesAllowed : (pageLabelById.get(pageId) ?? pageId);
              const varEntries = Object.entries(varsMap ?? {});

              return (
                <div
                  key={pageId}
                  className={styles.pageVarRow}
                  data-testid={`sim-page-vars-${pageId}`}
                >
                  <div className={styles.pageVarHeader}>
                    <span className={styles.pageVarTitle}>{pageTitle}</span>
                  </div>

                  {varEntries.length === 0 ? (
                    <span className={styles.mutedNote}>{ts.varModeAllShort}</span>
                  ) : (
                    <div className={styles.pageVarItems}>
                      {varEntries.map(([varKey, perm]) => {
                        const varMeta = variableMetaByKey.get(varKey);
                        const varLabel = varMeta
                          ? isZh
                            ? varMeta.label.zh
                            : varMeta.label.en
                          : varKey;
                        const isAll = perm.allowedValues.includes('*');
                        const isDynamicOrgVar =
                          perm.mode === 'dynamic' &&
                          (varMeta?.kind === 'org_hierarchy' || Boolean(perm.orgTreeMode));
                        const resolvedOrgTreeMode =
                          perm.orgTreeMode ??
                          (perm.orgBindingMode === 'ancestors_self_and_descendants' ||
                          perm.orgBindingMode === 'l1' ||
                          perm.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
                          perm.dynamicBinding === 'user.l1Dept'
                            ? 'ancestors_self_and_descendants'
                            : perm.orgBindingMode === 'self_and_descendants' ||
                                perm.orgBindingMode === 'l2' ||
                                perm.dynamicBinding === 'user.orgSubtree' ||
                                perm.dynamicBinding === 'user.l2Dept' ||
                                isDynamicOrgVar
                              ? 'self_and_descendants'
                              : undefined);
                        const bindingText = resolvedOrgTreeMode
                          ? formatOrgBindingModeLabel(resolvedOrgTreeMode, isZh)
                          : perm.dynamicBinding
                            ? formatDynamicBindingDisplay(
                                perm.dynamicBinding,
                                dynamicBindingLabels,
                              )
                            : '';

                        return (
                          <div
                            key={`${pageId}-${varKey}`}
                            className={styles.pageVarItem}
                            data-testid={`sim-page-var-${pageId}-${varKey}`}
                          >
                            <div className={styles.pageVarItemMain}>
                              <span className={styles.pageVarKeyLabel}>{varLabel}</span>
                              <Badge size="sm" tone="neutral">
                                {formatPageVariableMode(perm.mode)}
                              </Badge>
                              {perm.variantSource && (
                                <Badge
                                  size="sm"
                                  tone={perm.variantSource === 'global_inherit' ? 'neutral' : 'info'}
                                  outline
                                  data-testid={`sim-page-var-source-${pageId}-${varKey}`}
                                  data-variant-source={perm.variantSource}
                                >
                                  {perm.variantSource === 'global_inherit'
                                    ? ts.variantSourceGlobalInherit
                                    : perm.variantSource === 'page_override'
                                      ? ts.variantSourcePageOverride
                                      : ts.variantSourceMixed}
                                </Badge>
                              )}
                              {bindingText && (
                                <Badge
                                  size="sm"
                                  tone="info"
                                  data-testid="sim-var-org-binding-mode"
                                >
                                  {bindingText}
                                </Badge>
                              )}
                              {!isDynamicOrgVar && perm.mode !== 'all' && (
                                <Badge
                                  size="sm"
                                  tone={perm.allowUnfilteredAll ? 'success' : 'neutral'}
                                >
                                  {perm.allowUnfilteredAll
                                    ? ts.allowUnfilteredYes
                                    : ts.allowUnfilteredNo}
                                </Badge>
                              )}
                              <div className={styles.chipList}>
                                {isAll ? (
                                  <span className={styles.chip}>{ts.varModeAllShort}</span>
                                ) : perm.allowedValues.length === 0 ? (
                                  <span className={styles.mutedNote}>{ts.noDeptsAllowed}</span>
                                ) : (
                                  (() => {
                                    const chipEntries: Array<{
                                      readonly keyVal: string;
                                      readonly label: string;
                                      readonly sourceLabel: string | null;
                                    }> = [];
                                    const seenLabels = new Map<string, number>();
                                    for (const val of perm.allowedValues) {
                                      const label = resolveVariableValueDisplay(
                                        varMeta,
                                        val,
                                        catalog,
                                        orgSnapshot,
                                        unifiedMembers,
                                        isZh,
                                        maskName,
                                      );
                                      const sourceLabel = formatItemRoleSources(
                                        perm.valueAttributions?.[val],
                                      );
                                      if (varMeta?.kind === 'user') {
                                        const existingIdx = seenLabels.get(label);
                                        if (existingIdx !== undefined) {
                                          if (sourceLabel && !chipEntries[existingIdx]!.sourceLabel) {
                                            chipEntries[existingIdx] = {
                                              ...chipEntries[existingIdx]!,
                                              sourceLabel,
                                            };
                                          }
                                          continue;
                                        }
                                        seenLabels.set(label, chipEntries.length);
                                      }
                                      chipEntries.push({ keyVal: val, label, sourceLabel });
                                    }
                                    return chipEntries.map((entry) => (
                                      <span key={entry.keyVal} className={styles.chip}>
                                        <span>{entry.label}</span>
                                        {entry.sourceLabel && (
                                          <span
                                            className={styles.chipSource}
                                            data-testid={`sim-var-value-attribution-${entry.keyVal}`}
                                          >
                                            {`(${entry.sourceLabel})`}
                                          </span>
                                        )}
                                      </span>
                                    ));
                                  })()
                                )}
                              </div>
                            </div>

                            <Badge
                              size="sm"
                              outline
                              tone={getAttributionTone(perm.attribution.kind)}
                              data-attribution-kind={perm.attribution.kind}
                            >
                              {formatAttribution(perm.attribution)}
                            </Badge>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    const {
      mode,
      allowUnfilteredAll,
      allowedValues,
      orgBindingMode,
      orgTreeMode,
      attribution,
      valueAttributions,
    } = sim.variables;
    const effectiveVarOrgMode =
      orgTreeMode ??
      (orgBindingMode === 'ancestors_self_and_descendants' || orgBindingMode === 'l1'
        ? 'ancestors_self_and_descendants'
        : orgBindingMode === 'self_and_descendants' || orgBindingMode === 'l2'
          ? 'self_and_descendants'
          : undefined);
    const isDynamicOrgVar = mode === 'org_bound' || Boolean(orgTreeMode);
    const isAllDepts = allowedValues.includes('*');
    return (
      <section key="variables" className={styles.sectionBlock} data-testid="sim-section-variables">
        <div className={styles.sectionHeader}>
          <h4 className={styles.sectionTitle}>{ts.variablesSectionTitle}</h4>
          <Badge
            size="sm"
            outline
            tone={getAttributionTone(attribution.kind)}
            data-testid="sim-vars-attribution"
            data-attribution-kind={attribution.kind}
          >
            {formatAttribution(attribution)}
          </Badge>
        </div>

        <div className={styles.varMetaRows}>
          <div className={styles.varMetaRow}>
            <span className={styles.varMetaLabel}>
              {isZh ? '筛选范围模式' : 'Filter scope mode'}
            </span>
            <span className={styles.varMetaValue}>
              <span>{formatVariableMode(mode)}</span>
              {effectiveVarOrgMode && (
                <Badge size="sm" tone="info" data-testid="sim-var-org-binding-mode">
                  {formatOrgBindingModeLabel(effectiveVarOrgMode, isZh)}
                </Badge>
              )}
              {!isDynamicOrgVar && mode !== 'all' && (
                <Badge size="sm" tone={allowUnfilteredAll ? 'success' : 'neutral'}>
                  {allowUnfilteredAll ? ts.allowUnfilteredYes : ts.allowUnfilteredNo}
                </Badge>
              )}
            </span>
          </div>

          <div className={styles.varMetaRow}>
            <span className={styles.varMetaLabel}>
              {isZh ? '生效组织节点' : 'Effective org nodes'}
            </span>
            <div className={styles.varMetaValue}>
              {isAllDepts ? (
                <span className={styles.chip}>{ts.allDeptsAllowed}</span>
              ) : allowedValues.length === 0 ? (
                <span className={styles.mutedNote}>{ts.noDeptsAllowed}</span>
              ) : (
                <div className={styles.chipList}>
                  {allowedValues.map((val) => {
                    const sourceLabel = formatItemRoleSources(valueAttributions?.[val]);
                    return (
                      <span key={val} className={styles.chip}>
                        <span>{resolveOrgNodeLabel(val)}</span>
                        {sourceLabel && (
                          <span
                            className={styles.chipSource}
                            data-testid={`sim-var-value-attribution-${val}`}
                          >
                            {`(${sourceLabel})`}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
        {sim.hiddenPages && sim.hiddenPages.length > 0 && (
          <div className={styles.chipList} data-testid="sim-hidden-pages">
            <span className={styles.mutedNote}>{`${ts.hiddenPagesTitle}:`}</span>
            {sim.hiddenPages.map((hidden) => (
              <Badge
                key={hidden.pageId}
                size="sm"
                tone="warning"
                data-testid={`sim-hidden-page-${hidden.pageId}`}
              >
                {`${pageLabelById.get(hidden.pageId) ?? hidden.pageId} (${ts.hiddenPageEmptyVarsReason})`}
              </Badge>
            ))}
          </div>
        )}
      </section>
    );
  };

  const renderDataSourcesSection = (sim: SimulatedEffectivePermissions) => {
    const fallbackEntry: SimulatedEffectiveDataSourcePermission = {
      allowed: false,
      mode: 'denied',
      allowedValues: [],
      attribution: { kind: 'implicit_default' },
    };

    return (
      <section
        key="datasources"
        className={styles.sectionBlock}
        data-testid="sim-section-datasources"
      >
        <div className={styles.sectionHeader}>
          <h4 className={styles.sectionTitle}>{ts.dataSourcesSectionTitle}</h4>
        </div>

        <div className={styles.dsRows}>
          {catalog.dataSources.map((ds) => {
            const entry = sim.dataSources[ds.key] ?? fallbackEntry;
            const isAllDepts = entry.allowedValues.includes('*');
            const dsName = isZh ? ds.label.zh : ds.label.en;
            const exprSummaries =
              entry.allowed && entry.expressions && entry.expressions.length > 0
                ? formatResolvedExpressionSummary(
                    entry.expressions,
                    ds,
                    catalog,
                    orgSnapshot,
                    isZh,
                    maskConditionValue,
                  )
                : [];
            const sourceAttributions = entry.sourceAttributions ?? [];
            const scopeLabel =
              entry.allowed && entry.recordScopeKind
                ? formatRecordScopeKind(entry.recordScopeKind)
                : formatDataSourceMode(entry.mode);
            const showLegacyAllowedValues =
              entry.allowed &&
              entry.mode !== 'denied' &&
              entry.mode !== 'expression' &&
              exprSummaries.length === 0 &&
              entry.recordScopeKind !== 'all';

            return (
              <div
                key={ds.key}
                className={styles.dsRow}
                data-testid={`sim-ds-row-${ds.key}`}
              >
                <div className={styles.dsRowMain}>
                  <div className={styles.dsRowTitleLine}>
                    <span className={styles.dsRowName}>{dsName}</span>
                    <Badge size="sm" tone={entry.allowed ? 'success' : 'danger'}>
                      {entry.allowed ? ts.dsAllowedBadge : ts.dsDeniedBadge}
                    </Badge>
                    {entry.allowed && entry.actions && entry.actions.length > 0 && (
                      <Badge
                        size="sm"
                        tone="neutral"
                        data-testid={`sim-ds-actions-${ds.key}`}
                      >
                        {entry.actions
                          .map((act) => {
                            if (act === 'read') return ts.dsActionRead;
                            if (act === 'create') {
                              return copy.ruleStudio.dataSources.actionCreate;
                            }
                            if (act === 'update') {
                              return copy.ruleStudio.dataSources.actionUpdate;
                            }
                            if (act === 'delete') {
                              return copy.ruleStudio.dataSources.actionDelete;
                            }
                            return act;
                          })
                          .join(', ')}
                      </Badge>
                    )}
                  </div>
                  <div className={styles.dsRowScope}>
                    <span>{scopeLabel}</span>
                    {entry.allowed &&
                      entry.recordScopeKind === 'related_to_me' &&
                      entry.relatedToMeCombinator && (
                        <>
                          <span aria-hidden="true">·</span>
                          <Badge
                            size="sm"
                            tone="info"
                            data-testid={`sim-ds-related-combinator-${ds.key}`}
                            data-combinator={entry.relatedToMeCombinator}
                          >
                            {entry.relatedToMeCombinator === 'and'
                              ? ts.relatedCombinatorAndBadge
                              : ts.relatedCombinatorOrBadge}
                          </Badge>
                        </>
                      )}
                    {showLegacyAllowedValues && (
                      <>
                        <span aria-hidden="true">·</span>
                        {isAllDepts ? (
                          <span>{ts.allDeptsAllowed}</span>
                        ) : entry.allowedValues.length === 0 ? (
                          <span>{ts.noDeptsAllowed}</span>
                        ) : (
                          <span>
                            {entry.allowedValues.map((v) => resolveOrgNodeLabel(v)).join('、')}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  {exprSummaries.length > 0 && (
                    <div
                      className={styles.dsExprList}
                      data-testid={`sim-ds-expressions-${ds.key}`}
                    >
                      {exprSummaries.map((line, i) => (
                        <span key={`${ds.key}-expr-${i}`} className={styles.dsExprItem}>
                          {line}
                        </span>
                      ))}
                    </div>
                  )}
                  {sampleRowsByDataSource?.[ds.key] && (
                    (() => {
                      const sampleRows = sampleRowsByDataSource[ds.key]!;
                      const matchedRows = evaluateSimulatorSampleRows({
                        catalog,
                        orgSnapshot,
                        dataSourceKey: ds.key,
                        permission: entry,
                        rows: sampleRows,
                      });
                      return (
                        <Badge
                          size="sm"
                          tone={matchedRows.length > 0 ? 'info' : 'neutral'}
                          data-testid={`sim-ds-sample-match-${ds.key}`}
                        >
                          {isZh
                            ? `样本命中 ${matchedRows.length}/${sampleRows.length}`
                            : `Sample match ${matchedRows.length}/${sampleRows.length}`}
                        </Badge>
                      );
                    })()
                  )}
                </div>

                <div className={styles.dsRowAttribution}>
                  <Badge
                    size="sm"
                    outline
                    tone={getAttributionTone(entry.attribution.kind)}
                    data-testid={`sim-ds-attribution-${ds.key}`}
                    data-attribution-kind={entry.attribution.kind}
                  >
                    {formatAttribution(entry.attribution)}
                  </Badge>
                  {sourceAttributions.length > 1 &&
                    sourceAttributions.map((srcAttr, sIdx) => (
                      <Badge
                        key={`${ds.key}-src-${srcAttr.matchedKey ?? sIdx}`}
                        size="sm"
                        tone="neutral"
                      >
                        {formatAttribution(srcAttr)}
                      </Badge>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
        {sim.hiddenPages && sim.hiddenPages.length > 0 && (
          <div className={styles.chipList} data-testid="sim-hidden-pages">
            <span className={styles.mutedNote}>{`${ts.hiddenPagesTitle}:`}</span>
            {sim.hiddenPages.map((hidden) => (
              <Badge
                key={hidden.pageId}
                size="sm"
                tone="warning"
                data-testid={`sim-hidden-page-${hidden.pageId}`}
              >
                {`${pageLabelById.get(hidden.pageId) ?? hidden.pageId} (${ts.hiddenPageEmptyVarsReason})`}
              </Badge>
            ))}
          </div>
        )}
      </section>
    );
  };

  const resolvedHeaderDeptName = simulation
    ? (simulation.departmentId ? resolveOrgNodeLabel(simulation.departmentId) : '') ||
      simulation.departmentName ||
      selectedMember?.deptLabel ||
      ''
    : '';

  const assignedRoles = simulation?.assignedRoles ?? [];
  const showDefaultFallbackBadge =
    Boolean(simulation) &&
    !simulation!.isAdmin &&
    !simulation!.isGuest &&
    simulation!.usedDefaultFallback === true;
  const showNoRoleBadge =
    Boolean(simulation) &&
    !simulation!.isAdmin &&
    !simulation!.isGuest &&
    assignedRoles.length === 0 &&
    simulation!.usedDefaultFallback !== true;

  return (
    <MasterDetailLayout
      variant="flush"
      className={styles.root}
      listWidth="compact"
      listPaneTestId="simulator-left-pane"
      listTestId="simulator-member-list"
      detailTestId="simulator-result-pane"
      listHeader={
        <div className={styles.controls}>
          <div className={styles.searchWrap}>
            <SearchField
              data-testid="simulator-member-search"
              label={ts.searchMemberPlaceholder}
              placeholder={ts.searchMemberPlaceholder}
              value={searchQuery}
              onValueChange={setSearchQuery}
            />
          </div>
        </div>
      }
      list={
        <>
          {searchingRemote && (
            <div className={styles.searchingBar}>
              <Loader2 size={13} className={styles.spinner} aria-hidden="true" />
              <span>{isZh ? '正在搜索成员…' : 'Searching members…'}</span>
            </div>
          )}

          {authorizedMembers.length === 0 ? (
            <div className={styles.listEmpty} data-testid="simulator-no-authorized-members">
              <p className={styles.listEmptyTitle}>{ts.noAuthorizedMembers}</p>
              <p className={styles.listEmptyDesc}>{ts.noAuthorizedMembersDesc}</p>
            </div>
          ) : displayedMembers.length === 0 ? (
            <div className={styles.listEmpty}>{ts.memberListEmpty}</div>
          ) : (
            displayedMembers.map((member) => {
              const selected = member.userId === selectedUserId;
              const subtitle =
                member.deptLabel ||
                member.jobTitle ||
                (member.email ? maskEmail(member.email) : '');
              const renderedName =
                member.email && member.displayName === member.email
                  ? maskEmail(member.displayName)
                  : maskName(member.displayName);
              return (
                <MasterDetailItem
                  key={member.userId}
                  align="center"
                  selected={selected}
                  className={styles.memberRow}
                  data-testid={`simulator-member-item-${member.userId}`}
                  aria-pressed={selected}
                  onClick={() => setSelectedUserId(member.userId)}
                >
                  <Avatar
                    name={member.displayName}
                    src={member.avatarUrl}
                    masked={privacyMask}
                    size="sm"
                  />
                  <span className={styles.memberCopy}>
                    <span className={styles.memberName}>{renderedName}</span>
                    {subtitle && <span className={styles.memberSub}>{subtitle}</span>}
                  </span>
                </MasterDetailItem>
              );
            })
          )}
        </>
      }
      detail={
        !selectedUserId ? (
          <div className={styles.stateWrap}>
            <EmptyState
              icon={<UserCheck size={22} strokeWidth={1.5} />}
              title={authorizedMembers.length === 0 ? ts.noAuthorizedMembers : ts.selectMemberPrompt}
              description={authorizedMembers.length === 0 ? ts.noAuthorizedMembersDesc : undefined}
            />
          </div>
        ) : simLoading ? (
          <div className={styles.stateWrap} data-testid="simulator-loading">
            <Loader2 size={20} className={styles.spinner} aria-hidden="true" />
            <span>{ts.loadingPreview}</span>
          </div>
        ) : simError ? (
          <div className={styles.stateWrap} data-testid="simulator-error">
            <AlertCircle size={22} strokeWidth={1.6} aria-hidden="true" />
            <p className={styles.errorText}>{ts.previewError}</p>
            {simError !== ts.previewError && (
              <p className={styles.errorDetail}>{simError}</p>
            )}
            <Button
              variant="secondary"
              size="sm"
              data-testid="simulator-retry-btn"
              onClick={() => setRetryTick((prev) => prev + 1)}
            >
              {ts.retryPreview}
            </Button>
          </div>
        ) : simulation ? (
          <>
            <header className={styles.memberHeader} data-testid="simulator-member-header">
              <div className={styles.memberHeaderIdentity}>
                <Avatar
                  name={simulation.displayName}
                  src={selectedMember?.avatarUrl}
                  masked={privacyMask}
                  size="md"
                />
                <div className={styles.memberHeaderText}>
                  <span className={styles.memberHeaderName}>
                    {selectedMember?.email && simulation.displayName === selectedMember.email
                      ? maskEmail(simulation.displayName)
                      : maskName(simulation.displayName)}
                  </span>
                  {resolvedHeaderDeptName && (
                    <span className={styles.memberHeaderDept}>{resolvedHeaderDeptName}</span>
                  )}
                </div>
              </div>

              <div className={styles.memberHeaderBadges}>
                {simulation.isAdmin && (
                  <Badge size="sm" tone="info" data-testid="sim-admin-badge">
                    {ts.adminBadge}
                  </Badge>
                )}
                {simulation.isAdmin && simulation.isEnvAdmin && (
                  <Badge size="sm" tone="neutral" outline data-testid="sim-env-admin-badge">
                    {copy.allowlist.envLockedBadge}
                  </Badge>
                )}
                <Badge size="sm" tone={simulation.loginAllowed ? 'success' : 'warning'}>
                  {simulation.loginAllowed ? ts.loginAllowedBadge : ts.loginDeniedBadge}
                </Badge>
              </div>

              {(assignedRoles.length > 0 || showDefaultFallbackBadge || showNoRoleBadge) && (
                <div className={styles.assignedRolesBar} data-testid="sim-assigned-roles">
                  <span className={styles.assignedRolesLabel}>{ts.assignedRolesLabel}:</span>
                  {assignedRoles.map((r) => {
                    const isBuiltinDefault = r.roleId === DEFAULT_FALLBACK_ROLE_ID;
                    const isBuiltinAdmin = r.roleId === PLATFORM_ADMIN_ROLE_ID;
                    return (
                      <Badge
                        key={r.roleId}
                        size="sm"
                        tone={isBuiltinDefault ? 'neutral' : 'info'}
                        data-testid={`sim-assigned-role-${r.roleId}`}
                      >
                        {isBuiltinDefault
                          ? ts.defaultFallbackBadge
                          : isBuiltinAdmin
                            ? copy.allowlist.adminRoleBadge
                            : r.roleName}
                      </Badge>
                    );
                  })}
                  {showDefaultFallbackBadge && (
                    <Badge
                      size="sm"
                      tone="neutral"
                      data-testid="sim-default-fallback-badge"
                    >
                      {ts.defaultFallbackBadge}
                    </Badge>
                  )}
                  {showNoRoleBadge && (
                    <Badge
                      size="sm"
                      tone="neutral"
                      outline
                      data-testid="sim-no-role-badge"
                    >
                      {ts.noRoleBadge}
                    </Badge>
                  )}
                </div>
              )}

              {Array.isArray(simulation.matchedRules) && (
                <div className={styles.matchedRulesBar} data-testid="sim-matched-rules">
                  <span className={styles.assignedRolesLabel}>{ts.matchedRulesLabel}:</span>
                  {simulation.isAdmin ? (
                    <span
                      className={styles.mutedNote}
                      data-testid="sim-admin-rules-bypass-note"
                    >
                      {ts.adminRulesBypassNote}
                    </span>
                  ) : simulation.matchedRules.length === 0 ? (
                    <span className={styles.mutedNote}>{ts.noMatchedRules}</span>
                  ) : (
                    simulation.matchedRules.map((rule) => (
                      <Badge
                        key={rule.ruleId}
                        size="sm"
                        tone="info"
                        outline
                        data-testid={`sim-matched-rule-${rule.ruleId}`}
                      >
                        {rule.ruleName}
                      </Badge>
                    ))
                  )}
                </div>
              )}
            </header>

            {simulation.isAdmin && (
              <div
                className={styles.adminGlobalBanner}
                data-testid="sim-admin-global-invariant"
                data-admin-tier={simulation.isEnvAdmin ? 'env' : 'assigned'}
              >
                <ShieldCheck
                  size={16}
                  strokeWidth={1.85}
                  className={styles.adminGlobalBannerIcon}
                  aria-hidden="true"
                />
                <div className={styles.adminGlobalBannerCopy}>
                  <span className={styles.adminGlobalBannerTitle}>
                    {ts.adminGlobalInvariantTitle}
                  </span>
                  <span className={styles.adminGlobalBannerDesc}>
                    {ts.adminGlobalInvariantDesc}
                  </span>
                </div>
              </div>
            )}

            <div className={styles.sectionsBody}>
              {focusSection === 'dataSources' ? (
                <>
                  {renderDataSourcesSection(simulation)}
                  {renderPagesSection(simulation)}
                  {renderVariablesSection(simulation)}
                </>
              ) : (
                <>
                  {renderPagesSection(simulation)}
                  {renderVariablesSection(simulation)}
                  {renderDataSourcesSection(simulation)}
                </>
              )}
            </div>
          </>
        ) : (
          <div className={styles.stateWrap}>
            <EmptyState
              icon={<UserCheck size={22} strokeWidth={1.5} />}
              title={ts.selectMemberPrompt}
            />
          </div>
        )
      }
    />
  );
}
