import {
  DEFAULT_DATA_SOURCE_ACTIONS,
  DEFAULT_FALLBACK_ROLE_ID,
  PLATFORM_ADMIN_ROLE_ID,
  type AuthUserIdentity,
  type CerbosPrincipal,
  type CompiledDuckDbWhere,
  type DatasetTaxonomyManifest,
  type DirectoryUserItem,
  type EffectivePermissionsResponse,
  type MockPersonaSummary,
  type OrgDirectoryDepartmentRecord,
  type OrgDirectoryUserRecord,
  type PageAccessConfigV2,
  type PermissionRoleDefinition,
  type PermissionRuleV2,
  type PermissionsPolicyConfig,
  type PlatformRole,
  type ProtectedAdminSummary,
  type SimulatedEffectivePermissions,
  type SliceAuthzSummary,
} from '@local-bi/contracts';
import {
  BUILTIN_ADMIN_ROLE,
  BUILTIN_DEFAULT_ROLE,
  InMemoryOrgDirectoryStore,
  cleanupDeletedRoleFromRules,
  compileGenericDataSourcePermissionsWhere,
  createZeroLegacyDataSourcePolicies,
  createZeroLegacyPagePolicies,
  reindexV3RlsSqlPlaceholders,
  resolveEffectivePermissions,
  resolveEffectivePermissionsWithAttribution,
  sha256Hex,
  validateLoginAllowlistUpdate,
  validatePermissionRuleInput,
  validateRoleCreateInput,
  validateRoleUpdateInput,
  validateUserRolesAssignmentInput,
} from '@local-bi/platform-core/permissions';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_CASHFLOW_ITEMS,
  NOVAPULSE_L2_DEPARTMENTS,
  NOVAPULSE_PERIOD_EXPENSE_POOL,
  NOVAPULSE_PERMISSIONS_CATALOG,
  NOVAPULSE_PROJECT_STATES,
  NOVAPULSE_RD_SOURCE_ORG,
  NOVAPULSE_REGIONS,
  NOVAPULSE_SLICES,
  NOVAPULSE_WHITELISTS,
} from '../../contracts/index.ts';
import {
  NOVAPULSE_VIEW_SCHEMAS,
  type NovaPulseAnalyticsViewName,
} from '../analytics/novapulse-schemas.ts';
import {
  SHOWCASE_ANCHOR_DATE,
  computeShowcaseDeltaDays,
  computeShowcaseDeltaMonths,
  shiftIsoDate,
  shiftIsoDateCalendarAligned,
  shiftIsoMonth,
  shiftIsoTimestamp,
} from './date-shift.ts';
import { loadShowcaseBootstrap } from './bootstrap-loader.ts';

export const SANDBOX_STORAGE_KEY = 'novapulse_showcase_v3_state_v2';
export const SHOWCASE_PERSONA_EVENT = 'novapulse:persona-changed';

export interface ShowcasePersonaMeta {
  readonly personaId: string;
  readonly userId: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly badgeZh: string;
  readonly badgeEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly deptLabelZh: string;
  readonly deptLabelEn: string;
  readonly roleId: string;
  readonly isAdmin: boolean;
}

export const SHOWCASE_PERSONAS: readonly ShowcasePersonaMeta[] = [
  {
    personaId: 'np_u01',
    userId: 'np_u01',
    nameZh: '林致远',
    nameEn: 'Zhiyuan Lin',
    badgeZh: '超级管理员',
    badgeEn: 'SuperAdmin',
    descZh: '全部 6 个全球业务部门、全量经营看板与 V3 权限工作台',
    descEn: 'Full access to all 6 global departments, dashboards & V3 Permissions',
    deptLabelZh: '全球产品研发部 · 全集团视野',
    deptLabelEn: 'Global Product & R&D · Full Group',
    roleId: PLATFORM_ADMIN_ROLE_ID,
    isAdmin: true,
  },
  {
    personaId: 'np_u02',
    userId: 'np_u02',
    nameZh: '苏明月',
    nameEn: 'Mingyue Su',
    badgeZh: '亚太大区总监',
    badgeEn: 'APAC Director',
    descZh: '组织隔离至亚太大区交付部及下属 2 个子团队，全部经营视图可见',
    descEn: 'Org-scoped to APAC Delivery & sub-teams across dashboards',
    deptLabelZh: '亚太大区交付部',
    deptLabelEn: 'APAC Delivery',
    roleId: 'role_east_director',
    isAdmin: false,
  },
  {
    personaId: 'np_u03',
    userId: 'np_u03',
    nameZh: '陈景行',
    nameEn: 'Jingxing Chen',
    badgeZh: '项目交付经理',
    badgeEn: 'Delivery Manager',
    descZh: '聚焦东南亚与中东方案部项目/客户/漏斗/动态，用工成本页面与明细隐藏',
    descEn: 'Scoped to SEA & MEA Solutions delivery, projects & funnel; labor cost hidden',
    deptLabelZh: '东南亚与中东方案部',
    deptLabelEn: 'SEA & MEA Solutions',
    roleId: 'role_project_manager',
    isAdmin: false,
  },
  {
    personaId: 'np_u04',
    userId: 'np_u04',
    nameZh: '周安宁',
    nameEn: 'Anning Zhou',
    badgeZh: '财务分析师',
    badgeEn: 'Finance Analyst',
    descZh: '全集团回款、应收、支出、预算与透视分析权限，无权限管理后台',
    descEn: 'Group-wide collections, AR, expenses, budget & pivot; non-admin',
    deptLabelZh: '全球经营财务部',
    deptLabelEn: 'Global Finance & Ops',
    roleId: 'role_finance_analyst',
    isAdmin: false,
  },
  {
    personaId: 'np_u05',
    userId: 'np_u05',
    nameZh: '顾晓禾',
    nameEn: 'Xiaohe Gu',
    badgeZh: '受限访客',
    badgeEn: 'Restricted Viewer',
    descZh: '仅限今日概览与最新动态（只读），仅可见美洲行业部回款与合同',
    descEn: 'Minimal read-only Today Overview & Activities scoped to Americas Industry',
    deptLabelZh: '美洲行业部',
    deptLabelEn: 'Americas Industry',
    roleId: 'role_restricted_viewer',
    isAdmin: false,
  },
];

export interface ShowcaseDirectoryUser extends OrgDirectoryUserRecord {
  readonly name?: string;
  readonly nameEn?: string;
  readonly email?: string;
  readonly jobTitle?: string;
  readonly jobTitleEn?: string;
  readonly avatarUrl?: string;
  readonly l1DeptId?: string;
  readonly l1DeptName?: string;
  readonly l2DeptId?: string;
  readonly l2DeptName?: string;
  readonly departmentPath?: readonly string[];
  readonly personaRole?: string | null;
}

export interface ShowcaseDirectoryFile {
  readonly schemaVersion: number;
  readonly dataVersion: string;
  readonly generatedAt: string;
  readonly departments: readonly OrgDirectoryDepartmentRecord[];
  readonly users: readonly ShowcaseDirectoryUser[];
}

export interface ShowcaseManifestArtifact {
  readonly path: string;
  readonly url: string;
  readonly rows: number;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ShowcaseManifestFile {
  readonly schemaVersion: number;
  readonly domainId: string;
  readonly dataVersion: string;
  readonly anchorDate?: string;
  readonly publishedAt: string;
  readonly isDemoData: boolean;
  readonly seed: number;
  readonly bootstrapUrl?: string;
  readonly bootstrapBytes?: number;
  readonly summary: Record<string, number>;
  readonly artifacts: Readonly<Record<string, ShowcaseManifestArtifact>>;
}

export interface SavedViewRecord {
  readonly id: string;
  readonly scope: string;
  readonly name: string;
  readonly isDefault?: boolean;
  readonly isShared?: boolean;
  readonly ownerUserId: string;
  readonly sortOrder: number;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ShowcasePersistedState {
  readonly schemaVersion: 1;
  readonly policyRevision: number;
  readonly securityEpoch: number;
  readonly activePersonaId: string;
  readonly signedOut: boolean;
  readonly config: PermissionsPolicyConfig;
  readonly savedViews: readonly SavedViewRecord[];
  readonly updatedAt: string;
}

function makeDefaultRoles(): readonly PermissionRoleDefinition[] {
  return [
    BUILTIN_ADMIN_ROLE,
    BUILTIN_DEFAULT_ROLE,
    {
      id: 'role_east_director',
      name: '亚太大区总监',
      description: '亚太大区交付部及下属子团队全量经营驾驶舱与业务台账权限',
      isBuiltin: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'role_project_manager',
      name: '项目交付经理',
      description: '聚焦项目交付、客户管理、漏斗追踪与日常动态，不开放人员用工成本',
      isBuiltin: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'role_finance_analyst',
      name: '财务分析师',
      description: '全集团回款、应收、预算评审与多维透视分析权限，不含系统权限管理',
      isBuiltin: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'role_restricted_viewer',
      name: '受限访客',
      description: '最小只读范围：仅可见今日概览与动态，数据范围限定为美洲行业部',
      isBuiltin: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
}

function makePageConfigs(
  pageIds: readonly string[],
  orgDeptVar: {
    readonly mode: 'all' | 'manual' | 'dynamic';
    readonly allowUnfilteredAll?: boolean;
    readonly manualValues?: readonly string[];
    readonly orgTreeMode?: 'self_and_descendants';
    readonly dynamicBinding?: 'user.orgSubtree';
  },
): Readonly<Record<string, PageAccessConfigV2>> {
  const pagesSupportingVar = new Set(
    NOVAPULSE_PERMISSIONS_CATALOG.pages
      .filter((p) => p.supportsVariableFilter)
      .map((p) => p.id),
  );
  const out: Record<string, PageAccessConfigV2> = {};
  for (const pageId of pageIds) {
    if (pagesSupportingVar.has(pageId)) {
      out[pageId] = {
        variantMode: 'override',
        variables: {
          org_dept: {
            mode: orgDeptVar.mode,
            ...(orgDeptVar.allowUnfilteredAll !== undefined
              ? { allowUnfilteredAll: orgDeptVar.allowUnfilteredAll }
              : {}),
            ...(orgDeptVar.manualValues ? { manualValues: orgDeptVar.manualValues } : {}),
            ...(orgDeptVar.orgTreeMode ? { orgTreeMode: orgDeptVar.orgTreeMode } : {}),
            ...(orgDeptVar.dynamicBinding ? { dynamicBinding: orgDeptVar.dynamicBinding } : {}),
          },
        },
      };
    } else {
      out[pageId] = { variantMode: 'inherit' };
    }
  }
  return out;
}

function makeOrgScopedV3Policy(deptKey: string) {
  return {
    enabled: true,
    actions: DEFAULT_DATA_SOURCE_ACTIONS,
    recordScope: {
      kind: 'conditions' as const,
      conditionGroup: {
        combinator: 'and' as const,
        conditions: [
          {
            field: 'dept',
            operator: 'org_self_and_descendants' as const,
            orgTreeMode: 'self_and_descendants' as const,
            valueSource: { kind: 'literal' as const, values: [deptKey] },
          },
        ],
      },
    },
  };
}

function makeAllV3Policy() {
  return {
    enabled: true,
    actions: DEFAULT_DATA_SOURCE_ACTIONS,
    recordScope: { kind: 'all' as const },
  };
}

function makeNoneV3Policy() {
  return {
    enabled: false,
    actions: [] as readonly string[],
    recordScope: { kind: 'all' as const },
  };
}

function makeDefaultRules(): readonly PermissionRuleV2[] {
  const ts = '2026-01-01T00:00:00.000Z';
  return [
    {
      id: 'rule_east_director_scope',
      name: '亚太大区总监 · 亚太大区交付部全视图',
      description: '仅限亚太大区交付部及下属 2 个子团队的经营分析与业务明细',
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [{ dimension: 'role', operator: 'in', values: ['role_east_director'] }],
      },
      pageConfigs: makePageConfigs(
        [
          'overview-today',
          'overview-month',
          'overview',
          'departments',
          'people-cost',
          'manager-efficiency',
          'projects',
          'clients',
          'dept-table',
          'people-table',
          'pivot',
          'funnel',
        ],
        { mode: 'manual', allowUnfilteredAll: false, manualValues: ['east_delivery'] },
      ),
      dataSourcePolicies: {
        contracts: makeOrgScopedV3Policy('east_delivery'),
        collections: makeOrgScopedV3Policy('east_delivery'),
        expenses: makeOrgScopedV3Policy('east_delivery'),
        budget_reviews: makeOrgScopedV3Policy('east_delivery'),
        labor_cost: makeOrgScopedV3Policy('east_delivery'),
        period_expenses: makeOrgScopedV3Policy('east_delivery'),
      },
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'rule_project_manager_scope',
      name: '项目交付经理 · 东南亚与中东方案部交付范围（隐匿用工成本）',
      description: '开放项目、客户、漏斗、经理人效与今日概览，隐藏用工成本与期间费用明细',
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [{ dimension: 'role', operator: 'in', values: ['role_project_manager'] }],
      },
      pageConfigs: makePageConfigs(
        ['overview-today', 'projects', 'clients', 'manager-efficiency', 'funnel'],
        { mode: 'manual', allowUnfilteredAll: false, manualValues: ['south_solutions'] },
      ),
      dataSourcePolicies: {
        contracts: makeOrgScopedV3Policy('south_solutions'),
        collections: makeOrgScopedV3Policy('south_solutions'),
        expenses: makeOrgScopedV3Policy('south_solutions'),
        budget_reviews: makeOrgScopedV3Policy('south_solutions'),
        labor_cost: makeNoneV3Policy(),
        period_expenses: makeNoneV3Policy(),
      },
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'rule_finance_analyst_scope',
      name: '财务分析师 · 全集团财经经营视角',
      description: '开放全集团经营概览、部门损益、人员成本、项目/客户台账与透视分析',
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [{ dimension: 'role', operator: 'in', values: ['role_finance_analyst'] }],
      },
      pageConfigs: makePageConfigs(
        [
          'overview-today',
          'overview-month',
          'overview',
          'departments',
          'dept-table',
          'people-cost',
          'projects',
          'clients',
          'pivot',
        ],
        { mode: 'all', allowUnfilteredAll: true },
      ),
      dataSourcePolicies: {
        contracts: makeAllV3Policy(),
        collections: makeAllV3Policy(),
        expenses: makeAllV3Policy(),
        budget_reviews: makeAllV3Policy(),
        labor_cost: makeAllV3Policy(),
        period_expenses: makeAllV3Policy(),
      },
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'rule_restricted_viewer_scope',
      name: '受限访客 · 美洲行业部最小只读',
      description: '仅限今日概览与动态页，且行级数据限定为美洲行业部的合同与回款',
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [{ dimension: 'role', operator: 'in', values: ['role_restricted_viewer'] }],
      },
      pageConfigs: makePageConfigs(['overview-today'], {
        mode: 'manual',
        allowUnfilteredAll: false,
        manualValues: ['southwest_ind'],
      }),
      dataSourcePolicies: {
        contracts: makeOrgScopedV3Policy('southwest_ind'),
        collections: makeOrgScopedV3Policy('southwest_ind'),
        expenses: makeNoneV3Policy(),
        budget_reviews: makeNoneV3Policy(),
        labor_cost: makeNoneV3Policy(),
        period_expenses: makeNoneV3Policy(),
      },
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'rule_default_member_scope',
      name: '默认成员 · 所属组织范围',
      description: '未显式分配自定义角色成员的基础只读策略',
      enabled: true,
      scope: {
        combinator: 'and',
        conditions: [{ dimension: 'role', operator: 'in', values: [DEFAULT_FALLBACK_ROLE_ID] }],
      },
      pageConfigs: makePageConfigs(['overview-today', 'projects'], {
        mode: 'dynamic',
        orgTreeMode: 'self_and_descendants',
        dynamicBinding: 'user.orgSubtree',
        allowUnfilteredAll: false,
      }),
      dataSourcePolicies: {
        contracts: {
          enabled: true,
          actions: DEFAULT_DATA_SOURCE_ACTIONS,
          recordScope: {
            kind: 'conditions',
            conditionGroup: {
              combinator: 'and',
              conditions: [
                {
                  field: 'dept',
                  operator: 'org_matches_user',
                  orgTreeMode: 'self_and_descendants',
                  valueSource: { kind: 'user_attribute', attribute: 'user.orgSubtree' },
                },
              ],
            },
          },
        },
        collections: {
          enabled: true,
          actions: DEFAULT_DATA_SOURCE_ACTIONS,
          recordScope: {
            kind: 'conditions',
            conditionGroup: {
              combinator: 'and',
              conditions: [
                {
                  field: 'dept',
                  operator: 'org_matches_user',
                  orgTreeMode: 'self_and_descendants',
                  valueSource: { kind: 'user_attribute', attribute: 'user.orgSubtree' },
                },
              ],
            },
          },
        },
        expenses: makeNoneV3Policy(),
        budget_reviews: makeNoneV3Policy(),
        labor_cost: makeNoneV3Policy(),
        period_expenses: makeNoneV3Policy(),
      },
      createdAt: ts,
      updatedAt: ts,
    },
  ];
}

export function createDefaultPermissionsConfig(): PermissionsPolicyConfig {
  return {
    schemaVersion: 3,
    revision: 1,
    loginAllowlist: {
      mode: 'allowlist',
      allowedUserIds: SHOWCASE_PERSONAS.map((p) => p.userId),
      allowedEmails: [],
      allowedDeptIds: ['DEPT_ROOT'],
    },
    roles: makeDefaultRoles(),
    userRoleAssignments: {
      np_u01: [PLATFORM_ADMIN_ROLE_ID],
      np_u02: ['role_east_director'],
      np_u03: ['role_project_manager'],
      np_u04: ['role_finance_analyst'],
      np_u05: ['role_restricted_viewer'],
    },
    rules: makeDefaultRules(),
    pagePolicies: createZeroLegacyPagePolicies(),
    dataSourcePolicies: createZeroLegacyDataSourcePolicies(),
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'np_u01',
  };
}

export function createDefaultSandboxState(): ShowcasePersistedState {
  return {
    schemaVersion: 1,
    policyRevision: 1,
    securityEpoch: 1,
    activePersonaId: 'np_u01',
    signedOut: false,
    config: createDefaultPermissionsConfig(),
    savedViews: [],
    updatedAt: new Date().toISOString(),
  };
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function getOwnAssignedRoles(
  assignments: Readonly<Record<string, readonly string[]>> | null | undefined,
  userId: string,
): readonly string[] {
  if (!assignments || typeof assignments !== 'object' || !Object.hasOwn(assignments, userId)) {
    return [];
  }
  const value = assignments[userId];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function sanitizeUserRoleAssignments(
  raw: unknown,
): Record<string, readonly string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, readonly string[]> = Object.create(null) as Record<string, readonly string[]>;
  for (const key of Object.keys(raw as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const val = (raw as Record<string, unknown>)[key];
    if (Array.isArray(val)) {
      const strs = val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
      if (strs.length > 0) {
        clean[key] = strs;
      }
    }
  }
  return { ...clean };
}

export function loadSandboxState(): ShowcasePersistedState {
  const storage = getStorage();
  if (!storage) {
    return createDefaultSandboxState();
  }
  try {
    const raw = storage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) {
      const initial = createDefaultSandboxState();
      storage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<ShowcasePersistedState>;
    if (
      parsed &&
      parsed.schemaVersion === 1 &&
      typeof parsed.policyRevision === 'number' &&
      parsed.config &&
      Array.isArray(parsed.config.roles) &&
      Array.isArray(parsed.config.rules)
    ) {
      const sanitizedConfig: PermissionsPolicyConfig = {
        ...parsed.config,
        userRoleAssignments: sanitizeUserRoleAssignments(parsed.config.userRoleAssignments),
      };
      return {
        schemaVersion: 1,
        policyRevision: parsed.policyRevision,
        securityEpoch: typeof parsed.securityEpoch === 'number' ? parsed.securityEpoch : 1,
        activePersonaId:
          typeof parsed.activePersonaId === 'string' && parsed.activePersonaId.trim()
            ? parsed.activePersonaId
            : 'np_u01',
        signedOut: Boolean(parsed.signedOut),
        config: sanitizedConfig,
        savedViews: Array.isArray(parsed.savedViews) ? parsed.savedViews : [],
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
  } catch {
    // fall through
  }
  const reset = createDefaultSandboxState();
  saveSandboxState(reset);
  return reset;
}

export function saveSandboxState(next: ShowcasePersistedState): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

export class ShowcaseSandboxEngine {
  private state: ShowcasePersistedState;
  private directoryData: ShowcaseDirectoryFile | null = null;
  private manifestData: ShowcaseManifestFile | null = null;
  private orgStore: InMemoryOrgDirectoryStore | null = null;
  private initPromise: Promise<void> | null = null;
  private rawFetch: typeof fetch;

  constructor(rawFetch: typeof fetch) {
    this.rawFetch = rawFetch;
    this.state = loadSandboxState();
  }

  async ensureLoaded(): Promise<void> {
    if (this.directoryData && this.manifestData && this.orgStore) {
      return;
    }
    if (!this.initPromise) {
      this.initPromise = (async () => {
        void loadShowcaseBootstrap(this.rawFetch);
        const [dirRes, manRes] = await Promise.all([
          this.rawFetch('/showcase-data/directory.json'),
          this.rawFetch('/showcase-data/manifest.json'),
        ]);
        if (!dirRes.ok) {
          throw new Error(`Failed to load /showcase-data/directory.json: HTTP ${dirRes.status}`);
        }
        if (!manRes.ok) {
          throw new Error(`Failed to load /showcase-data/manifest.json: HTTP ${manRes.status}`);
        }
        this.directoryData = (await dirRes.json()) as ShowcaseDirectoryFile;
        this.manifestData = (await manRes.json()) as ShowcaseManifestFile;
        this.orgStore = new InMemoryOrgDirectoryStore({
          departments: this.directoryData.departments,
          users: this.directoryData.users,
          updatedAt: this.directoryData.generatedAt,
        });
      })().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    await this.initPromise;
  }

  seedStaticData(directory: ShowcaseDirectoryFile, manifest: ShowcaseManifestFile): void {
    this.directoryData = directory;
    this.manifestData = manifest;
    this.orgStore = new InMemoryOrgDirectoryStore({
      departments: directory.departments,
      users: directory.users,
      updatedAt: directory.generatedAt,
    });
  }

  getState(): ShowcasePersistedState {
    return this.state;
  }

  getOrgStore(): InMemoryOrgDirectoryStore {
    if (!this.orgStore) {
      throw new Error('ShowcaseSandboxEngine not initialized');
    }
    return this.orgStore;
  }

  getManifestFile(): ShowcaseManifestFile {
    if (!this.manifestData) {
      throw new Error('ShowcaseSandboxEngine manifest not initialized');
    }
    return this.manifestData;
  }

  getDirectoryFile(): ShowcaseDirectoryFile {
    if (!this.directoryData) {
      throw new Error('ShowcaseSandboxEngine directory not initialized');
    }
    return this.directoryData;
  }

  private persist(next: ShowcasePersistedState, emitPolicyEvent = false): void {
    this.state = next;
    saveSandboxState(next);
    if (emitPolicyEvent && typeof window !== 'undefined') {
      const identity = this.getActiveIdentity();
      const permHash = this.computePermHash(identity, next.policyRevision);
      window.dispatchEvent(
        new CustomEvent('bi:policy-revision', {
          detail: { permHash, policyRevision: next.policyRevision },
        }),
      );
    }
  }

  computePermHash(identity: AuthUserIdentity, policyRevision: number): string {
    const rolesKey = [...identity.roles].sort().join(',');
    const deptsKey = [...identity.ancestorDeptIds, identity.departmentId].sort().join(',');
    const assignedRoles = getOwnAssignedRoles(this.state.config.userRoleAssignments, identity.userId);
    return sha256Hex(
      `np|${identity.userId}|${rolesKey}|${assignedRoles.join(',')}|${deptsKey}|rev=${policyRevision}`,
    ).slice(0, 24);
  }

  buildIdentityForUser(userId: string): AuthUserIdentity {
    const dirUser = this.directoryData?.users.find((u) => u.userId === userId);
    const assigned = getOwnAssignedRoles(this.state.config.userRoleAssignments, userId);
    const isAdmin =
      userId === 'np_u01' ||
      assigned.includes(PLATFORM_ADMIN_ROLE_ID) ||
      Boolean(dirUser?.roles?.includes('platform_admin'));
    const roles: readonly PlatformRole[] = isAdmin ? ['platform_admin'] : ['platform_user'];

    if (dirUser) {
      return {
        userId: dirUser.userId,
        displayName: dirUser.displayName || dirUser.name || dirUser.userId,
        email: dirUser.email ?? (typeof dirUser.attributes?.email === 'string' ? dirUser.attributes.email : undefined),
        avatarUrl: dirUser.avatarUrl ?? (typeof dirUser.attributes?.avatarUrl === 'string' ? dirUser.attributes.avatarUrl : undefined),
        departmentId: dirUser.primaryDeptId,
        departmentName: dirUser.l2DeptName ?? dirUser.l1DeptName,
        ancestorDeptIds: [...dirUser.ancestorDeptIds],
        roles,
        activeSecurityEpoch: this.state.securityEpoch,
        permVersion: this.state.policyRevision,
        isDemoData: true,
        externalProvider: 'mock',
        externalSubjectId: dirUser.externalSubjectId ?? dirUser.userId,
        attributes: {
          deptIds: [...dirUser.deptIds],
          ancestorDeptIds: [...dirUser.ancestorDeptIds],
          email: dirUser.email,
          jobTitle: dirUser.jobTitle,
          avatarUrl: dirUser.avatarUrl,
          roles,
          permVersion: this.state.policyRevision,
          isDemoData: true,
        },
      };
    }

    const meta = SHOWCASE_PERSONAS.find((p) => p.userId === userId);
    if (meta) {
      return {
        userId: meta.userId,
        displayName: meta.nameZh,
        email: `${meta.userId}@novapulse.demo`,
        departmentId: 'DEPT_ROOT',
        departmentName: meta.deptLabelZh,
        ancestorDeptIds: [],
        roles: meta.isAdmin ? ['platform_admin'] : ['platform_user'],
        activeSecurityEpoch: this.state.securityEpoch,
        permVersion: this.state.policyRevision,
        isDemoData: true,
        externalProvider: 'mock',
        externalSubjectId: meta.userId,
      };
    }

    return {
      userId,
      displayName: userId,
      departmentId: 'DEPT_ROOT',
      ancestorDeptIds: [],
      roles,
      activeSecurityEpoch: this.state.securityEpoch,
      permVersion: this.state.policyRevision,
      isDemoData: true,
      externalProvider: 'mock',
      externalSubjectId: userId,
    };
  }

  getActiveIdentity(): AuthUserIdentity {
    return this.buildIdentityForUser(this.state.activePersonaId);
  }

  getMockPersonaSummaries(): readonly MockPersonaSummary[] {
    return SHOWCASE_PERSONAS.map((p) => {
      const dirUser = this.directoryData?.users.find((u) => u.userId === p.userId);
      const explicitAssigned = getOwnAssignedRoles(this.state.config.userRoleAssignments, p.userId);
      const assigned = explicitAssigned.length > 0 ? explicitAssigned : [p.roleId];
      const isAdmin = p.userId === 'np_u01' || assigned.includes(PLATFORM_ADMIN_ROLE_ID);
      return {
        personaId: p.personaId,
        userId: p.userId,
        displayName: `${p.badgeZh} · ${p.nameZh}`,
        departmentId: dirUser?.primaryDeptId ?? 'DEPT_ROOT',
        roles: isAdmin ? ['platform_admin'] : ['platform_user'],
        isDemoData: true,
        allowDetailDrilldown: p.personaId !== 'np_u05',
        scopeSummary: p.descZh,
      };
    });
  }

  switchPersona(personaId: string): void {
    const valid = SHOWCASE_PERSONAS.some((p) => p.personaId === personaId || p.userId === personaId);
    const targetId = valid ? personaId : 'np_u01';
    const next: ShowcasePersistedState = {
      ...this.state,
      activePersonaId: targetId,
      signedOut: false,
      updatedAt: new Date().toISOString(),
    };
    this.persist(next, true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SHOWCASE_PERSONA_EVENT, { detail: { personaId: targetId } }));
    }
  }

  private purgePersistedAiChats(): void {
    if (typeof window === 'undefined') return;
    try {
      const storage = window.localStorage;
      if (!storage) return;
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith('novapulse_ai_chats_v1:')) {
          keys.push(k);
        }
      }
      for (const k of keys) {
        storage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }

  signOut(): void {
    const next: ShowcasePersistedState = {
      ...this.state,
      signedOut: true,
      updatedAt: new Date().toISOString(),
    };
    this.persist(next, false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bi:cache-purge'));
      this.purgePersistedAiChats();
    }
  }

  resetDemoSandbox(): ShowcasePersistedState {
    const fresh: ShowcasePersistedState = {
      ...createDefaultSandboxState(),
      policyRevision: this.state.policyRevision + 1,
    };
    this.persist(fresh, true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bi:cache-purge'));
      this.purgePersistedAiChats();
      window.dispatchEvent(
        new CustomEvent(SHOWCASE_PERSONA_EVENT, {
          detail: { personaId: fresh.activePersonaId, reset: true },
        }),
      );
    }
    return fresh;
  }

  resolveEffectiveForIdentity(identity: AuthUserIdentity): EffectivePermissionsResponse {
    const orgStore = this.getOrgStore();
    const assigned = getOwnAssignedRoles(this.state.config.userRoleAssignments, identity.userId);
    const isAdmin =
      identity.userId === 'np_u01' ||
      identity.roles.includes('platform_admin') ||
      assigned.includes(PLATFORM_ADMIN_ROLE_ID);
    const permHash = this.computePermHash(identity, this.state.policyRevision);
    return resolveEffectivePermissions({
      identity,
      config: this.state.config,
      catalog: NOVAPULSE_PERMISSIONS_CATALOG,
      orgStore,
      isAdmin,
      isGuest: false,
      permHash,
      policyRevision: this.state.policyRevision,
      isConfiguredAdmin: identity.userId === 'np_u01',
    });
  }

  simulateUser(userId: string): SimulatedEffectivePermissions {
    const orgStore = this.getOrgStore();
    const identity = this.buildIdentityForUser(userId);
    const isAdmin = identity.roles.includes('platform_admin');
    const permHash = this.computePermHash(identity, this.state.policyRevision);
    return resolveEffectivePermissionsWithAttribution({
      identity,
      config: this.state.config,
      catalog: NOVAPULSE_PERMISSIONS_CATALOG,
      orgStore,
      isAdmin,
      isGuest: false,
      policyRevision: this.state.policyRevision,
      isConfiguredAdmin: userId === 'np_u01',
    });
  }

  buildPrincipal(identity: AuthUserIdentity, eff: EffectivePermissionsResponse): CerbosPrincipal {
    const dirDepts = this.directoryData?.departments ?? [];
    const orgTreeNodes = dirDepts.map((d) => ({
      key: d.deptId,
      canonicalId: d.deptId,
      parentKey: d.parentDeptId ?? undefined,
      tokens: [d.deptId, d.name],
    }));
    const deptIds = Array.isArray(identity.attributes?.deptIds)
      ? identity.attributes.deptIds
      : [identity.departmentId];
    const allowedDepts = eff.isAdmin
      ? ['*']
      : eff.variables.allowUnfilteredAll
        ? ['*']
        : [...eff.variables.allowedValues];

    return {
      id: identity.userId,
      roles: identity.roles,
      attr: {
        status: 'active',
        env: 'dev',
        is_demo_data: true,
        primary_dept_id: identity.departmentId,
        dept_ids: deptIds,
        ancestor_dept_ids: identity.ancestorDeptIds,
        allowed_dept_ids: allowedDepts,
        allowed_agg_dept_ids: allowedDepts,
        allowed_menus: eff.isAdmin ? ['*'] : [...eff.allowedPages],
        delegated_user_ids: [],
        allowed_project_ids: [],
        allow_detail_drilldown: true,
        perm_version: this.state.policyRevision,
        security_epoch: this.state.securityEpoch,
        custom: {
          orgTreeNodes,
          isGuest: false,
        },
      },
    };
  }

  buildTwoLayerAuthz(identity: AuthUserIdentity): {
    readonly ok: true;
    readonly domainId: string;
    readonly policyRevision: number;
    readonly permHash: string;
    readonly layer1: {
      readonly allowedMenus: readonly string[];
      readonly canDrilldownFromBoard: boolean;
      readonly allowedAggDeptIds: readonly string[];
      readonly detailDrilldownScope: 'all' | 'scoped' | 'denied';
      readonly allowedDetailDeptIds: readonly string[];
    };
    readonly layer2: Record<string, CompiledDuckDbWhere>;
    readonly slices: readonly SliceAuthzSummary[];
    readonly effectivePermissions: EffectivePermissionsResponse;
  } {
    const eff = this.resolveEffectiveForIdentity(identity);
    const principal = this.buildPrincipal(identity, eff);
    const allowAll: CompiledDuckDbWhere = { allowed: true, sql: '1 = 1', params: [] };
    const denyAll: CompiledDuckDbWhere = { allowed: false, sql: '1 = 0', params: [] };

    const SLICE_DATA_SOURCE_KEYS: Readonly<Record<string, readonly string[]>> = {
      projects: ['contracts'],
      project_board: ['contracts'],
      calendar_milestones: ['contracts'],
      budget_reviews: ['budget_reviews', 'contracts'],
      collections: ['collections'],
      expenses: ['expenses'],
      monthly_cube: ['collections', 'expenses', 'contracts'],
      dept_monthly_summary: ['collections', 'expenses', 'contracts'],
      daily_cashflow_summary: ['collections', 'expenses', 'contracts'],
      account_managers: ['contracts', 'collections'],
      current_month_daily: ['collections', 'expenses'],
      latest_day_detail: ['collections', 'expenses'],
      entity_drilldown: ['collections', 'expenses'],
    };

    const ORG_COLUMN_ROLES = {
      l1Columns: ['l1_dept_id', 'l1_dept_name', 'attribution_dept', 'dept_name', 'dept_key', 'attribution_dept_key'],
      l2Columns: ['l2_dept_id', 'l2_dept_name', 'owner_l2_dept_id', 'owner_l2_dept_name'],
      l3Columns: ['l3_dept_id', 'l3_dept_name'],
      orgUnitIdColumns: ['org_unit_id'],
      orgPathColumns: ['org_path'],
    };

    const compileSingleDs = (
      sliceName: string,
      targetKind: string,
      dsKey: string,
      availableColumns?: readonly string[],
    ): CompiledDuckDbWhere | null => {
      const rule = eff.dataSources[dsKey];
      if (!rule || !rule.allowed || rule.mode === 'denied') {
        return null;
      }
      const compiled = compileGenericDataSourcePermissionsWhere({
        catalog: NOVAPULSE_PERMISSIONS_CATALOG,
        columnWhitelists: NOVAPULSE_WHITELISTS,
        targetKind,
        sliceName,
        layer: 'layer2_row',
        activeDataSourceKey: dsKey,
        principal,
        dataSourcePermissions: eff.dataSources,
        availableColumns,
        orgColumnRoles: ORG_COLUMN_ROLES,
        dialect: 'duckdb',
        quoteIdentifiers: false,
      });
      if (!compiled || !compiled.allowed || compiled.sql.trim() === '1 = 0') {
        return null;
      }
      return compiled;
    };

    const combineOrBranches = (
      branches: readonly { readonly guardSql?: string; readonly where: CompiledDuckDbWhere }[],
    ): CompiledDuckDbWhere => {
      if (branches.length === 0) return denyAll;
      const params: unknown[] = [];
      const parts: string[] = [];
      for (const b of branches) {
        const reindexed = reindexV3RlsSqlPlaceholders(b.where.sql, params.length);
        params.push(...b.where.params);
        if (b.guardSql) {
          parts.push(`((${b.guardSql}) AND (${reindexed}))`);
        } else {
          parts.push(`(${reindexed})`);
        }
      }
      return {
        allowed: true,
        sql: parts.length === 1 ? parts[0]! : `(${parts.join(' OR ')})`,
        params,
      };
    };

    const compileOutflowPartition = (
      sliceName: string,
      targetKind: string,
      availableColumns?: readonly string[],
      laborGuardSql = `(outflow_bucket = 'exp_labor' OR LOWER(COALESCE(cashflow_item_code, '')) = 'exp_labor_cost')`,
    ): CompiledDuckDbWhere => {
      const expWhere = compileSingleDs(sliceName, targetKind, 'expenses', availableColumns);
      const laborWhere = compileSingleDs(sliceName, targetKind, 'labor_cost', availableColumns);
      const periodWhere = compileSingleDs(sliceName, targetKind, 'period_expenses', availableColumns);

      const branches: { readonly guardSql: string; readonly where: CompiledDuckDbWhere }[] = [];
      if (laborWhere) {
        branches.push({ guardSql: laborGuardSql, where: laborWhere });
      }
      if (periodWhere) {
        branches.push({
          guardSql: `NOT (${laborGuardSql}) AND is_period_expense = TRUE`,
          where: periodWhere,
        });
      }
      if (expWhere) {
        branches.push({
          guardSql: `NOT (${laborGuardSql}) AND COALESCE(is_period_expense, FALSE) = FALSE`,
          where: expWhere,
        });
      }
      return combineOrBranches(branches);
    };

    const compileForSlice = (
      sliceName: string,
      targetKind: string,
      _layer: 'layer1_summary' | 'layer2_row',
    ): CompiledDuckDbWhere => {
      if (eff.isAdmin) {
        return allowAll;
      }
      const viewSchema = NOVAPULSE_VIEW_SCHEMAS[sliceName as NovaPulseAnalyticsViewName];
      const availableColumns = viewSchema ? Object.keys(viewSchema) : undefined;

      // Partitioned expenses slice (separates labor_cost, period_expenses, and general expenses)
      if (sliceName === 'expenses') {
        return compileOutflowPartition(sliceName, targetKind, availableColumns);
      }

      // Partitioned mixed ledger slices (direction = 'INFLOW' vs 'OUTFLOW')
      if (
        sliceName === 'latest_day_detail' ||
        sliceName === 'current_month_daily' ||
        sliceName === 'entity_drilldown' ||
        sliceName === 'daily_cashflow_summary'
      ) {
        const laborGuard =
          sliceName === 'daily_cashflow_summary'
            ? `category_key = 'labor'`
            : `(outflow_bucket = 'exp_labor' OR LOWER(COALESCE(cashflow_item_code, '')) = 'exp_labor_cost')`;
        const collWhere = compileSingleDs(sliceName, targetKind, 'collections', availableColumns);
        const outWhere = compileOutflowPartition(sliceName, targetKind, availableColumns, laborGuard);
        const mixedBranches: { readonly guardSql: string; readonly where: CompiledDuckDbWhere }[] = [];
        if (collWhere) {
          mixedBranches.push({ guardSql: `direction = 'INFLOW'`, where: collWhere });
        }
        if (outWhere.allowed && outWhere.sql.trim() !== '1 = 0') {
          mixedBranches.push({ guardSql: `direction = 'OUTFLOW'`, where: outWhere });
        }
        return combineOrBranches(mixedBranches);
      }

      const candidateDsKeys = SLICE_DATA_SOURCE_KEYS[sliceName] ?? ['contracts', 'collections', 'expenses'];
      const unionBranches: { readonly where: CompiledDuckDbWhere }[] = [];
      for (const dsKey of candidateDsKeys) {
        const compiled = compileSingleDs(sliceName, targetKind, dsKey, availableColumns);
        if (compiled) {
          if (compiled.sql.trim() === '1 = 1' && compiled.params.length === 0) {
            return allowAll;
          }
          unionBranches.push({ where: compiled });
        }
      }
      return combineOrBranches(unionBranches);
    };

    const slices: SliceAuthzSummary[] = NOVAPULSE_SLICES.map((desc) => {
      const sliceLayer: 'layer1_summary' | 'layer2_row' =
        desc.layer ?? (desc.wave === 1 ? 'layer1_summary' : 'layer2_row');
      const compiled = compileForSlice(desc.name, desc.targetKind, sliceLayer);
      return {
        name: desc.name,
        wave: desc.wave,
        layer: sliceLayer,
        targetKind: desc.targetKind,
        allowed: compiled.allowed && compiled.sql.trim() !== '1 = 0',
        compiledWhere: compiled,
      };
    });

    const findSliceWhere = (name: string): CompiledDuckDbWhere =>
      slices.find((s) => s.name === name)?.compiledWhere ?? denyAll;

    const monthlyCubeWhere = findSliceWhere('monthly_cube');
    const projectBoardWhere = findSliceWhere('project_board');
    const ledgerWhere = findSliceWhere('latest_day_detail');

    const anyDetailAllowed =
      ledgerWhere.allowed ||
      findSliceWhere('collections').allowed ||
      findSliceWhere('expenses').allowed;

    const varOrg = eff.variables;
    const allowedDepts = eff.isAdmin
      ? ['*']
      : varOrg.allowUnfilteredAll
        ? ['*']
        : varOrg.allowedValues.length > 0
          ? [...varOrg.allowedValues]
          : [];

    const detailScope: 'all' | 'scoped' | 'denied' = eff.isAdmin
      ? 'all'
      : !anyDetailAllowed
        ? 'denied'
        : allowedDepts.includes('*') &&
            Object.values(eff.dataSources).every((d) => d.allowed && d.mode === 'all')
          ? 'all'
          : 'scoped';

    return {
      ok: true,
      domainId: 'novapulse',
      policyRevision: eff.policyRevision,
      permHash: eff.permHash,
      layer1: {
        allowedMenus: eff.isAdmin ? ['*'] : [...eff.allowedPages],
        canDrilldownFromBoard: anyDetailAllowed,
        allowedAggDeptIds: allowedDepts.length > 0 ? allowedDepts : ['*'],
        detailDrilldownScope: detailScope,
        allowedDetailDeptIds: allowedDepts,
      },
      layer2: {
        ledger_row: ledgerWhere.allowed
          ? ledgerWhere
          : anyDetailAllowed
            ? findSliceWhere('collections')
            : denyAll,
        monthly_cube: monthlyCubeWhere.allowed ? monthlyCubeWhere : allowAll,
        project_board_row: projectBoardWhere.allowed ? projectBoardWhere : allowAll,
      },
      slices,
      effectivePermissions: eff,
    };
  }

  buildTaxonomyManifest(now: Date = new Date()): DatasetTaxonomyManifest {
    const manifest = this.getManifestFile();
    const anchorDate = manifest.anchorDate || SHOWCASE_ANCHOR_DATE;
    const deltaDays = computeShowcaseDeltaDays(anchorDate, now);
    const deltaMonths = computeShowcaseDeltaMonths(anchorDate, now);
    const months = Array.from({ length: 12 }, (_, idx) =>
      shiftIsoMonth(`2026-${String(idx + 1).padStart(2, '0')}`, deltaMonths),
    );
    const earliestBizDate = shiftIsoDateCalendarAligned('2026-01-04', deltaDays, anchorDate, deltaMonths);
    const latestBizDate = shiftIsoDate(anchorDate, deltaDays);
    const shiftedPublishedAt = shiftIsoTimestamp(manifest.publishedAt, deltaDays);
    return {
      schemaVersion: 1,
      domainId: 'novapulse',
      dataVersion: manifest.dataVersion,
      generatedAt: shiftedPublishedAt,
      isDemoData: true,
      sourceMode: 'local-demo',
      departments: [
        ...NOVAPULSE_BUSINESS_UNITS.map((bu) => ({
          key: bu.key,
          code: bu.canonicalId,
          canonicalId: bu.canonicalId,
          labelZh: bu.labelZh,
          labelEn: bu.labelEn,
          canonicalLabelZh: bu.labelZh,
          kind: 'business_unit',
          level: 1,
          parentOrgZh: bu.parentOrgZh,
          parentOrgEn: bu.parentOrgEn,
          aliases: [...bu.sourceAliases],
        })),
        {
          key: NOVAPULSE_RD_SOURCE_ORG.key,
          code: NOVAPULSE_RD_SOURCE_ORG.canonicalId,
          canonicalId: NOVAPULSE_RD_SOURCE_ORG.canonicalId,
          labelZh: NOVAPULSE_RD_SOURCE_ORG.labelZh,
          labelEn: NOVAPULSE_RD_SOURCE_ORG.labelEn,
          canonicalLabelZh: NOVAPULSE_RD_SOURCE_ORG.labelZh,
          kind: 'rd_source_org',
          level: 1,
          aliases: [...NOVAPULSE_RD_SOURCE_ORG.sourceAliases],
        },
        {
          key: NOVAPULSE_PERIOD_EXPENSE_POOL.key,
          code: NOVAPULSE_PERIOD_EXPENSE_POOL.canonicalId,
          canonicalId: NOVAPULSE_PERIOD_EXPENSE_POOL.canonicalId,
          labelZh: NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
          labelEn: NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn,
          canonicalLabelZh: NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
          kind: 'period_expense_pool',
          level: 1,
          aliases: [...NOVAPULSE_PERIOD_EXPENSE_POOL.sourceAliases],
        },
        ...NOVAPULSE_L2_DEPARTMENTS.map((l2) => {
          const parent = NOVAPULSE_BUSINESS_UNITS.find((b) => b.key === l2.l1Key);
          return {
            key: `${l2.l1Key}::${l2.labelZh}`,
            code: l2.canonicalId,
            canonicalId: l2.canonicalId,
            labelZh: l2.labelZh,
            labelEn: l2.labelEn,
            canonicalLabelZh: l2.labelZh,
            kind: 'business_unit',
            level: 2,
            parentDeptKey: l2.l1Key,
            parentDeptId: l2.l1DeptId,
            l1DeptId: l2.l1DeptId,
            l1DeptName: parent?.labelZh,
            parentOrgZh: parent?.labelZh,
            parentOrgEn: parent?.labelEn,
            aliases: [...l2.sourceAliases],
          };
        }),
      ],
      enums: {
        regions: NOVAPULSE_REGIONS.map((r) => ({
          key: r.key,
          code: r.code,
          labelZh: r.labelZh,
          labelEn: r.labelEn,
          group: 'region',
        })),
        project_states: NOVAPULSE_PROJECT_STATES.map((s) => ({
          key: s.key,
          code: s.code,
          labelZh: s.labelZh,
          labelEn: s.labelEn,
          group: 'project_state',
        })),
        cashflow_items: NOVAPULSE_CASHFLOW_ITEMS.map((item) => ({
          key: item.webCategoryKey,
          code: item.code,
          labelZh: item.labelZh,
          labelEn: item.labelEn,
          group: 'cashflow_item',
        })),
      },
      temporal: {
        availableMonths: months,
        availableDates: [latestBizDate],
        earliestMonth: months[0] ?? '2026-01',
        latestMonth: months[months.length - 1] ?? '2026-12',
        earliestBizDate,
        latestBizDate,
      },
      slices: Object.entries(manifest.artifacts).map(([path, art]) => ({
        name: path.replace(/^(ads|dwd)\//, '').replace(/\.parquet$/, ''),
        path,
        format: 'parquet',
        rowCount: art.rows,
        byteSize: art.bytes,
        sha256: art.sha256,
      })),
    };
  }

  getProtectedAdmins(): readonly ProtectedAdminSummary[] {
    const adminUser = this.directoryData?.users.find((u) => u.userId === 'np_u01');
    return [
      {
        userId: 'np_u01',
        name: adminUser?.displayName ?? adminUser?.name ?? '林致远',
        email: adminUser?.email ?? 'zhiyuan.lin@novapulse.demo',
        jobTitle: adminUser?.jobTitle ?? '超级管理员 · 经营分析总监',
        isEnvAdmin: true,
      },
    ];
  }

  getDirectoryUsers(query?: string, limit = 100): readonly DirectoryUserItem[] {
    const users = this.directoryData?.users ?? [];
    const q = (query ?? '').trim().toLowerCase();
    const filtered = q
      ? users.filter((u) => {
          const dispName = u.displayName || u.name || '';
          return (
            u.userId.toLowerCase().includes(q) ||
            dispName.toLowerCase().includes(q) ||
            (u.nameEn ?? '').toLowerCase().includes(q) ||
            (u.email ?? '').toLowerCase().includes(q) ||
            (u.l1DeptName ?? '').toLowerCase().includes(q) ||
            (u.l2DeptName ?? '').toLowerCase().includes(q)
          );
        })
      : users;
    return filtered.slice(0, limit).map((u) => ({
      userId: u.userId,
      name: u.displayName || u.name || u.userId,
      email: u.email,
      jobTitle: u.jobTitle,
      avatarUrl: u.avatarUrl,
      primaryDeptId: u.primaryDeptId,
      deptIds: [...u.deptIds],
      l1DeptId: u.l1DeptId,
      l1DeptName: u.l1DeptName,
      l2DeptId: u.l2DeptId,
      l2DeptName: u.l2DeptName,
      departmentPath: u.departmentPath ? [...u.departmentPath] : [],
      isDemoData: true,
    }));
  }

  // -------------------------------------------------------------------------
  // Live V3 Permissions Admin Mutations (Persisted to localStorage)
  // -------------------------------------------------------------------------

  updateLoginAllowlist(
    body: unknown,
  ):
    | { ok: true; policyRevision: number; config: PermissionsPolicyConfig }
    | { ok: false; error: string } {
    const validated = validateLoginAllowlistUpdate(body);
    if (!validated.ok) {
      return { ok: false, error: validated.message };
    }
    const nextRev = this.state.policyRevision + 1;
    const now = new Date().toISOString();
    const nextConfig: PermissionsPolicyConfig = {
      ...this.state.config,
      revision: nextRev,
      loginAllowlist: validated.value,
      updatedAt: now,
      updatedBy: this.state.activePersonaId,
    };
    this.persist({ ...this.state, policyRevision: nextRev, config: nextConfig, updatedAt: now }, true);
    return { ok: true, policyRevision: nextRev, config: nextConfig };
  }

  createRole(
    body: unknown,
  ):
    | { ok: true; policyRevision: number; role: PermissionRoleDefinition; config: PermissionsPolicyConfig }
    | { ok: false; error: string } {
    const validated = validateRoleCreateInput(body, this.state.config.roles ?? []);
    if (!validated.ok) {
      return { ok: false, error: validated.message };
    }
    const now = new Date().toISOString();
    const role: PermissionRoleDefinition = {
      id: validated.value.id,
      name: validated.value.name,
      ...(validated.value.description !== undefined ? { description: validated.value.description } : {}),
      isBuiltin: false,
      createdAt: now,
      updatedAt: now,
    };
    const nextRev = this.state.policyRevision + 1;
    const nextConfig: PermissionsPolicyConfig = {
      ...this.state.config,
      revision: nextRev,
      roles: [...(this.state.config.roles ?? []), role],
      updatedAt: now,
      updatedBy: this.state.activePersonaId,
    };
    this.persist({ ...this.state, policyRevision: nextRev, config: nextConfig, updatedAt: now }, true);
    return { ok: true, policyRevision: nextRev, role, config: nextConfig };
  }

  updateRole(
    roleId: string,
    body: unknown,
  ):
    | { ok: true; policyRevision: number; role: PermissionRoleDefinition; config: PermissionsPolicyConfig }
    | { ok: false; error: string } {
    const existing = (this.state.config.roles ?? []).find((r) => r.id === roleId);
    if (!existing) {
      return { ok: false, error: `Role "${roleId}" not found` };
    }
    const validated = validateRoleUpdateInput(body, roleId, this.state.config.roles ?? []);
    if (!validated.ok) {
      return { ok: false, error: validated.message };
    }
    const now = new Date().toISOString();
    const updatedRole: PermissionRoleDefinition = {
      ...existing,
      name: validated.value.name,
      ...(validated.value.description !== undefined ? { description: validated.value.description } : {}),
      updatedAt: now,
    };
    const nextRev = this.state.policyRevision + 1;
    const nextRoles = (this.state.config.roles ?? []).map((r) => (r.id === roleId ? updatedRole : r));
    const nextConfig: PermissionsPolicyConfig = {
      ...this.state.config,
      revision: nextRev,
      roles: nextRoles,
      updatedAt: now,
      updatedBy: this.state.activePersonaId,
    };
    this.persist({ ...this.state, policyRevision: nextRev, config: nextConfig, updatedAt: now }, true);
    return { ok: true, policyRevision: nextRev, role: updatedRole, config: nextConfig };
  }

  deleteRole(
    roleId: string,
  ):
    | { ok: true; policyRevision: number; deletedRoleId: string; config: PermissionsPolicyConfig }
    | { ok: false; error: string } {
    if (roleId === PLATFORM_ADMIN_ROLE_ID || roleId === DEFAULT_FALLBACK_ROLE_ID) {
      return { ok: false, error: 'Built-in system roles cannot be deleted' };
    }
    const nextRoles = (this.state.config.roles ?? []).filter((r) => r.id !== roleId);
    const nextAssignments: Record<string, readonly string[]> = {};
    for (const [uid, rids] of Object.entries(this.state.config.userRoleAssignments ?? {})) {
      const kept = rids.filter((id) => id !== roleId);
      if (kept.length > 0) {
        nextAssignments[uid] = kept;
      }
    }
    const nextRules = cleanupDeletedRoleFromRules(this.state.config.rules ?? [], roleId);
    const nextRev = this.state.policyRevision + 1;
    const now = new Date().toISOString();
    const nextConfig: PermissionsPolicyConfig = {
      ...this.state.config,
      revision: nextRev,
      roles: nextRoles,
      userRoleAssignments: nextAssignments,
      rules: nextRules,
      updatedAt: now,
      updatedBy: this.state.activePersonaId,
    };
    this.persist({ ...this.state, policyRevision: nextRev, config: nextConfig, updatedAt: now }, true);
    return { ok: true, policyRevision: nextRev, deletedRoleId: roleId, config: nextConfig };
  }

  updateUserRoles(
    body: Record<string, unknown>,
  ):
    | { ok: true; policyRevision: number; config: PermissionsPolicyConfig }
    | { ok: false; error: string } {
    const nextAssignments: Record<string, readonly string[]> = sanitizeUserRoleAssignments(
      this.state.config.userRoleAssignments,
    );
    const applyValidatedUser = (uid: string, rawRids: unknown[]): { ok: true } | { ok: false; error: string } => {
      const validated = validateUserRolesAssignmentInput(
        { userId: uid, roleIds: rawRids },
        {
          roles: this.state.config.roles ?? [],
          orgStore: this.getOrgStore(),
          catalog: NOVAPULSE_PERMISSIONS_CATALOG,
        },
      );
      if (!validated.ok) {
        return { ok: false, error: validated.message };
      }
      const validatedRoles = Object.hasOwn(validated.value, uid)
        ? validated.value[uid]!
        : (Object.values(validated.value)[0] ?? []);
      if (uid === 'np_u01' && !validatedRoles.includes(PLATFORM_ADMIN_ROLE_ID)) {
        nextAssignments[uid] = [PLATFORM_ADMIN_ROLE_ID, ...validatedRoles];
      } else if (validatedRoles.length > 0) {
        nextAssignments[uid] = validatedRoles;
      } else {
        delete nextAssignments[uid];
      }
      return { ok: true };
    };

    if (body.assignments && typeof body.assignments === 'object' && !Array.isArray(body.assignments)) {
      for (const [uid, rawRids] of Object.entries(body.assignments as Record<string, unknown>)) {
        if (!Array.isArray(rawRids)) continue;
        const applied = applyValidatedUser(uid, rawRids);
        if (!applied.ok) return applied;
      }
    } else if (typeof body.userId === 'string' && Array.isArray(body.roleIds)) {
      const applied = applyValidatedUser(body.userId, body.roleIds);
      if (!applied.ok) return applied;
    }
    const nextRev = this.state.policyRevision + 1;
    const now = new Date().toISOString();
    const nextConfig: PermissionsPolicyConfig = {
      ...this.state.config,
      revision: nextRev,
      userRoleAssignments: nextAssignments,
      updatedAt: now,
      updatedBy: this.state.activePersonaId,
    };
    this.persist({ ...this.state, policyRevision: nextRev, config: nextConfig, updatedAt: now }, true);
    return { ok: true, policyRevision: nextRev, config: nextConfig };
  }

  upsertRule(
    ruleId: string | null,
    body: unknown,
  ):
    | { ok: true; policyRevision: number; rule: PermissionRuleV2; config: PermissionsPolicyConfig }
    | { ok: false; error: string } {
    const existingRules = this.state.config.rules ?? [];
    const existing = ruleId ? existingRules.find((r) => r.id === ruleId) : undefined;
    const validated = validatePermissionRuleInput(body, {
      catalog: NOVAPULSE_PERMISSIONS_CATALOG,
      validRoleIds: new Set((this.state.config.roles ?? []).map((r) => r.id)),
      existingRuleIds: new Set(existingRules.map((r) => r.id)),
      ...(existing ? { fixedRuleId: existing.id } : {}),
    });
    if (!validated.ok) {
      return { ok: false, error: validated.message };
    }
    const now = new Date().toISOString();
    const rule: PermissionRuleV2 = {
      id: existing?.id ?? validated.value.id,
      name: validated.value.name,
      ...(validated.value.description !== undefined ? { description: validated.value.description } : {}),
      enabled: validated.value.enabled,
      scope: validated.value.scope,
      ...(validated.value.globalVariants ? { globalVariants: validated.value.globalVariants } : {}),
      pageConfigs: validated.value.pageConfigs,
      dataSourcePolicies: validated.value.dataSourcePolicies,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const nextRules = existing
      ? existingRules.map((r) => (r.id === existing.id ? rule : r))
      : [...existingRules, rule];
    const nextRev = this.state.policyRevision + 1;
    const nextConfig: PermissionsPolicyConfig = {
      ...this.state.config,
      revision: nextRev,
      rules: nextRules,
      updatedAt: now,
      updatedBy: this.state.activePersonaId,
    };
    this.persist({ ...this.state, policyRevision: nextRev, config: nextConfig, updatedAt: now }, true);
    return { ok: true, policyRevision: nextRev, rule, config: nextConfig };
  }

  deleteRule(
    ruleId: string,
  ):
    | { ok: true; policyRevision: number; deletedRuleId: string; config: PermissionsPolicyConfig }
    | { ok: false; error: string } {
    const existingRules = this.state.config.rules ?? [];
    if (!existingRules.some((r) => r.id === ruleId)) {
      return { ok: false, error: `Rule "${ruleId}" not found` };
    }
    const nextRev = this.state.policyRevision + 1;
    const now = new Date().toISOString();
    const nextConfig: PermissionsPolicyConfig = {
      ...this.state.config,
      revision: nextRev,
      rules: existingRules.filter((r) => r.id !== ruleId),
      updatedAt: now,
      updatedBy: this.state.activePersonaId,
    };
    this.persist({ ...this.state, policyRevision: nextRev, config: nextConfig, updatedAt: now }, true);
    return { ok: true, policyRevision: nextRev, deletedRuleId: ruleId, config: nextConfig };
  }

  listSavedViews(scope?: string): readonly SavedViewRecord[] {
    if (!scope) return this.state.savedViews;
    return this.state.savedViews.filter((v) => v.scope === scope);
  }

  upsertSavedView(id: string | null, body: Record<string, unknown>): SavedViewRecord {
    const now = new Date().toISOString();
    const existing = id ? this.state.savedViews.find((v) => v.id === id) : undefined;
    const record: SavedViewRecord = existing
      ? {
          ...existing,
          name: typeof body.name === 'string' ? body.name : existing.name,
          isDefault: typeof body.isDefault === 'boolean' ? body.isDefault : existing.isDefault,
          isShared: typeof body.isShared === 'boolean' ? body.isShared : existing.isShared,
          payload: (body.payload && typeof body.payload === 'object' ? body.payload : existing.payload) as Record<string, unknown>,
          updatedAt: now,
        }
      : {
          id: id ?? `sv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          scope: typeof body.scope === 'string' ? body.scope : 'projects',
          name: typeof body.name === 'string' ? body.name : '自定义视图',
          isDefault: Boolean(body.isDefault),
          isShared: Boolean(body.isShared),
          ownerUserId: this.state.activePersonaId,
          sortOrder: this.state.savedViews.length,
          payload: (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>,
          createdAt: now,
          updatedAt: now,
        };
    const nextViews = existing
      ? this.state.savedViews.map((v) => (v.id === existing.id ? record : v))
      : [...this.state.savedViews, record];
    this.persist({ ...this.state, savedViews: nextViews, updatedAt: now }, false);
    return record;
  }

  deleteSavedView(id: string): boolean {
    const nextViews = this.state.savedViews.filter((v) => v.id !== id);
    if (nextViews.length === this.state.savedViews.length) return false;
    this.persist({ ...this.state, savedViews: nextViews, updatedAt: new Date().toISOString() }, false);
    return true;
  }
}

let singletonEngine: ShowcaseSandboxEngine | null = null;

export function getShowcaseSandboxEngine(rawFetch?: typeof fetch): ShowcaseSandboxEngine {
  if (!singletonEngine) {
    const baseFetch = rawFetch ?? globalThis.fetch.bind(globalThis);
    singletonEngine = new ShowcaseSandboxEngine(baseFetch);
  }
  return singletonEngine;
}
