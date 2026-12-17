import type { EffectivePermissionsResponse } from '@local-bi/contracts';
import {
  isMaskedOrRedactedValue,
  type EntityRelationResolveInput,
  type EntityRelationResolution,
  type EntityRelationResolver,
} from '@local-bi/ui-kit/arc/entity-relation';
import type { EntityRelationBinding } from '@local-bi/ui-kit/table-schema';
import { NOVAPULSE_PERIOD_EXPENSE_POOL } from '../../contracts/domain-taxonomy.ts';
import {
  getAllDepartmentDetailKeys,
  getAllPersonKeys,
  resolveDepartmentHeaderMeta,
} from '../data/selectors.ts';
import type { BiDataset, RouteId } from '../data/types.ts';
import {
  isBudgetReviewAllowedByDataSource,
  isL2SubDeptAllowed,
  isPageAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
  scopeDatasetByVariableScope,
} from './permissions-scope.ts';
import {
  obfuscateContractNo,
  obfuscatePersonName,
  obfuscateProjectName,
} from './privacy-mask.ts';

/**
 * STRICT 1:1 Data Table <-> Detail Page Boundary (#180).
 * In NovaPulse domain, ONLY these 4 top-level entities have detail pages and detail navigation.
 */
export const NOVAPULSE_DETAIL_ENTITY_TYPES = [
  'project',
  'client',
  'department',
  'person',
] as const;

export type NovaPulseDetailEntityType = (typeof NOVAPULSE_DETAIL_ENTITY_TYPES)[number];

/** Top-level return route for PersonDetailPage (aligned with Department & Client detail pages). */
export type NovaPulsePersonReturnRoute = RouteId;

export interface NovaPulseEntityDescriptor {
  readonly entityType: NovaPulseDetailEntityType;
  readonly detailRoute:
    | 'project-detail'
    | 'client-detail'
    | 'department-detail'
    | 'person-detail';
  readonly dataTableRoute: 'projects' | 'dept-table' | 'people-table';
  /**
   * Optional table-registry dataset ID when a 1:1 registered entity table exists in
   * `buildNovaPulseTableRegistry().tablesById` (currently `'projects'`).
   * Omitted for entities whose canonical list lives on a dedicated data-table route
   * rather than a 1:1 table-registry slice.
   */
  readonly targetTableId?: 'projects';
  readonly privacySensitive: boolean;
  readonly buildHref: (resolvedId: string) => string;
}

export const NOVAPULSE_ENTITY_DESCRIPTORS: Readonly<
  Record<NovaPulseDetailEntityType, NovaPulseEntityDescriptor>
> = {
  project: {
    entityType: 'project',
    detailRoute: 'project-detail',
    dataTableRoute: 'projects',
    targetTableId: 'projects',
    privacySensitive: true,
    buildHref: (id) => `/projects/${encodeURIComponent(id)}`,
  },
  client: {
    entityType: 'client',
    detailRoute: 'client-detail',
    dataTableRoute: 'projects',
    privacySensitive: true,
    buildHref: (id) => `/clients/${encodeURIComponent(id)}`,
  },
  department: {
    entityType: 'department',
    detailRoute: 'department-detail',
    dataTableRoute: 'dept-table',
    privacySensitive: false,
    buildHref: (id) => `/departments/${encodeURIComponent(id)}`,
  },
  person: {
    entityType: 'person',
    detailRoute: 'person-detail',
    dataTableRoute: 'people-table',
    privacySensitive: true,
    buildHref: (id) => `/people/${encodeURIComponent(id)}`,
  },
};

export function isNovaPulseDetailEntityType(
  entityType: string,
): entityType is NovaPulseDetailEntityType {
  return (NOVAPULSE_DETAIL_ENTITY_TYPES as readonly string[]).includes(entityType);
}

/** Helper to declare a NovaPulse column entityRelation binding cleanly and type-safely. */
export function novapulseEntityRelation(
  entityType: NovaPulseDetailEntityType,
  options?: {
    readonly keyField?: string;
    readonly displayField?: string;
    readonly availabilityField?: string;
    readonly meta?: Readonly<Record<string, unknown>>;
  },
): EntityRelationBinding {
  const descriptor = NOVAPULSE_ENTITY_DESCRIPTORS[entityType];
  return {
    entityType,
    ...(options?.keyField ? { keyField: options.keyField } : {}),
    ...(options?.displayField ? { displayField: options.displayField } : {}),
    ...(descriptor.targetTableId ? { targetTableId: descriptor.targetTableId } : {}),
    ...(options?.availabilityField
      ? { availabilityField: options.availabilityField }
      : {}),
    ...(options?.meta ? { meta: options.meta } : {}),
  };
}

const UNASSIGNED_CONTRACT_VALUES = new Set([
  '',
  '-',
  '—',
  '无合同编号',
  '未归集',
  '无关联项目',
  'none',
  'unassigned',
  'n/a',
]);

const UNASSIGNED_CLIENT_VALUES = new Set([
  '',
  '-',
  '—',
  '未标注',
  '未分配',
  '无关联客户',
  'none',
  'unassigned',
  'n/a',
]);

const UNASSIGNED_PERSON_VALUES = new Set([
  '',
  '-',
  '—',
  '未分配',
  '未指定',
  '未分配 pm',
  '未标注',
  '其他人员/中心',
  'other staff',
  'ai robot',
  '未登录用户',
  'guest',
  'unassigned',
  'unspecified',
  'none',
  'n/a',
]);

const UNASSIGNED_DEPT_VALUES = new Set([
  '',
  '-',
  '—',
  'all',
  '未标注',
  '未分配',
  'unassigned',
  'none',
  NOVAPULSE_PERIOD_EXPENSE_POOL.key.toLowerCase(),
]);

const VALID_RETURN_ROUTES = new Set<RouteId>([
  'overview',
  'overview-today',
  'overview-month',
  'departments',
  'people-cost',
  'manager-efficiency',
  'projects',
  'dept-table',
  'people-table',
  'activities',
  'pivot',
  'funnel',
]);

function toRouteId(sourceContext?: string): RouteId | undefined {
  if (!sourceContext) return undefined;
  return VALID_RETURN_ROUTES.has(sourceContext as RouteId)
    ? (sourceContext as RouteId)
    : undefined;
}

interface ParsedPersonTokens {
  readonly fullLower: string;
  readonly primary: string;
  readonly secondary: string;
  readonly hasDualTokens: boolean;
}

function extractPersonTokens(raw: string): ParsedPersonTokens {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.+?)\s*[（(]([^）)]+)[）)]$/);
  if (!match) {
    const lower = trimmed.toLowerCase();
    return { fullLower: lower, primary: lower, secondary: lower, hasDualTokens: false };
  }
  const primary = match[1]!.trim().toLowerCase();
  const secondary = match[2]!.trim().toLowerCase();
  return {
    fullLower: trimmed.toLowerCase(),
    primary,
    secondary,
    hasDualTokens: Boolean(primary && secondary && primary !== secondary),
  };
}

function parseL2CanonicalKey(
  key: string,
): { parentKey: string | null; l2Name: string } | null {
  if (!key.startsWith('l2:')) return null;
  const rest = key.slice(3).trim();
  if (!rest) return null;
  const colonIdx = rest.indexOf(':');
  if (colonIdx <= 0) {
    // Parentless canonical L2 key emitted by makeL2DepartmentKey(name, null)
    return { parentKey: null, l2Name: rest };
  }
  const parentKey = rest.slice(0, colonIdx).trim();
  const l2Name = rest.slice(colonIdx + 1).trim();
  if (!parentKey || !l2Name) return null;
  return { parentKey, l2Name };
}

interface IndexedPersonEntry {
  readonly key: string;
  readonly tokens: ParsedPersonTokens;
}

export interface NovaPulseEntityRelationIndex {
  readonly canOpenProjectPage: boolean;
  readonly canOpenClientPage: boolean;
  readonly canOpenDepartmentPage: boolean;
  readonly canOpenPersonPage: boolean;
  readonly authorizedProjects: ReadonlyMap<string, string>;
  readonly authorizedProjectsLower: ReadonlyMap<string, string>;
  readonly authorizedClientsLower: ReadonlyMap<string, string>;
  readonly authorizedDeptKeys: ReadonlyMap<string, string>;
  readonly authorizedDeptKeysLower: ReadonlyMap<string, string>;
  readonly deptScopedDataset: BiDataset;
  readonly authorizedPersonsExact: ReadonlyMap<string, IndexedPersonEntry>;
  readonly authorizedPersonsToken: ReadonlyMap<string, IndexedPersonEntry | null>;
}

/**
 * Pre-computes authorized lookup indices for all 4 NovaPulse detail entities strictly from
 * `[dataset, effectivePermissions]` using each target entity detail page's own Tab 2 variable
 * scope (`project-detail`, `client-detail`, `department-detail`, `person-detail`) and Tab 3
 * DataSource rules. Memoizable independently of route transitions, locale, or privacyMask.
 */
export function buildNovaPulseEntityRelationIndex(
  dataset: BiDataset,
  effectivePermissions?: EffectivePermissionsResponse | null,
): NovaPulseEntityRelationIndex {
  const canOpenProjectPage = isPageAllowed('project-detail', effectivePermissions);
  const canOpenClientPage = isPageAllowed('client-detail', effectivePermissions);
  const canOpenDepartmentPage = isPageAllowed('department-detail', effectivePermissions);
  const canOpenPersonPage = isPageAllowed('person-detail', effectivePermissions);

  // 1. Authorized projects (scoped by project-detail Tab 2 + Tab 3 DataSource)
  const projectScopedDataset = effectivePermissions
    ? scopeDatasetByVariableScope(dataset, effectivePermissions, 'project-detail')
    : dataset;
  const projectVarScope = parseVariableScope(effectivePermissions, 'project-detail');
  const authorizedProjects = new Map<string, string>();
  const authorizedProjectsLower = new Map<string, string>();

  for (const proj of projectScopedDataset.projects) {
    if (!projectVarScope.isWildcard && !projectVarScope.allowedL1Set.has(proj.departmentKey)) {
      continue;
    }
    if (
      !isL2SubDeptAllowed(proj.salesSubDept, proj.departmentKey, effectivePermissions, {
        allowL1AttributedFallback: true,
        pageId: 'project-detail',
      })
    ) {
      continue;
    }
    if (!isProjectAllowedByDataSource(proj, effectivePermissions)) {
      continue;
    }
    const cn = (proj.contractNo ?? '').trim();
    if (cn && !UNASSIGNED_CONTRACT_VALUES.has(cn.toLowerCase())) {
      authorizedProjects.set(cn, cn);
      authorizedProjectsLower.set(cn.toLowerCase(), cn);
    }
  }

  // 2. Authorized clients (scoped by client-detail Tab 2 + Tab 3 DataSource)
  const clientScopedDataset = effectivePermissions
    ? scopeDatasetByVariableScope(dataset, effectivePermissions, 'client-detail')
    : dataset;
  const clientVarScope = parseVariableScope(effectivePermissions, 'client-detail');
  const authorizedClientsLower = new Map<string, string>();

  for (const proj of clientScopedDataset.projects) {
    if (!clientVarScope.isWildcard && !clientVarScope.allowedL1Set.has(proj.departmentKey)) {
      continue;
    }
    if (
      !isL2SubDeptAllowed(proj.salesSubDept, proj.departmentKey, effectivePermissions, {
        allowL1AttributedFallback: true,
        pageId: 'client-detail',
      })
    ) {
      continue;
    }
    if (!isProjectAllowedByDataSource(proj, effectivePermissions)) {
      continue;
    }
    const client = (proj.client ?? '').trim();
    if (client && !UNASSIGNED_CLIENT_VALUES.has(client.toLowerCase())) {
      const lower = client.toLowerCase();
      if (!authorizedClientsLower.has(lower)) {
        authorizedClientsLower.set(lower, client);
      }
    }
  }

  // 3. Authorized departments (L1 + parented & parentless L2, scoped by department-detail Tab 2)
  const deptScopedDataset = effectivePermissions
    ? scopeDatasetByVariableScope(dataset, effectivePermissions, 'department-detail')
    : dataset;
  const deptVarScope = parseVariableScope(effectivePermissions, 'department-detail');
  const authorizedDeptKeys = new Map<string, string>();
  const authorizedDeptKeysLower = new Map<string, string>();

  for (const deptKey of getAllDepartmentDetailKeys(deptScopedDataset)) {
    const trimmed = deptKey.trim();
    if (!trimmed || UNASSIGNED_DEPT_VALUES.has(trimmed.toLowerCase())) continue;
    const l2 = parseL2CanonicalKey(trimmed);
    if (l2) {
      if (l2.parentKey && !deptVarScope.isWildcard && !deptVarScope.allowedL1Set.has(l2.parentKey)) {
        continue;
      }
      if (
        !isL2SubDeptAllowed(l2.l2Name, l2.parentKey ?? undefined, effectivePermissions, {
          pageId: 'department-detail',
        })
      ) {
        continue;
      }
    } else if (!deptVarScope.isWildcard && !deptVarScope.allowedL1Set.has(trimmed)) {
      continue;
    }
    authorizedDeptKeys.set(trimmed, trimmed);
    authorizedDeptKeysLower.set(trimmed.toLowerCase(), trimmed);
  }

  // 4. Authorized persons (scoped by person-detail Tab 2 + Tab 3 DataSource gating)
  const personScopedDataset = effectivePermissions
    ? scopeDatasetByVariableScope(dataset, effectivePermissions, 'person-detail')
    : dataset;
  const dsRestrictionActive = Boolean(
    effectivePermissions && !effectivePermissions.isAdmin && !effectivePermissions.isGuest,
  );
  const contractsPerm = effectivePermissions?.dataSources?.contracts;
  const contractsDenied =
    dsRestrictionActive &&
    Boolean(contractsPerm && (!contractsPerm.allowed || contractsPerm.mode === 'denied'));
  const dsGatedPersonDataset: BiDataset = effectivePermissions
    ? {
        ...personScopedDataset,
        projects: personScopedDataset.projects.filter((p) =>
          isProjectAllowedByDataSource(p, effectivePermissions),
        ),
        records: personScopedDataset.records.filter((r) =>
          isRecordAllowedByDataSource(r, effectivePermissions),
        ),
        budgetReviews: personScopedDataset.budgetReviews.filter((br) =>
          isBudgetReviewAllowedByDataSource(br, effectivePermissions),
        ),
        accountManagers: contractsDenied ? [] : personScopedDataset.accountManagers,
      }
    : personScopedDataset;

  const authorizedPersonsExact = new Map<string, IndexedPersonEntry>();
  const authorizedPersonsToken = new Map<string, IndexedPersonEntry | null>();

  for (const personKey of getAllPersonKeys(dsGatedPersonDataset)) {
    const trimmed = personKey.trim();
    if (!trimmed || UNASSIGNED_PERSON_VALUES.has(trimmed.toLowerCase())) continue;
    const tokens = extractPersonTokens(trimmed);
    const entry: IndexedPersonEntry = { key: trimmed, tokens };
    authorizedPersonsExact.set(tokens.fullLower, entry);
    const uniqueTokens = tokens.hasDualTokens
      ? [tokens.primary, tokens.secondary]
      : [tokens.primary];
    for (const tok of uniqueTokens) {
      if (!tok || UNASSIGNED_PERSON_VALUES.has(tok)) continue;
      const existing = authorizedPersonsToken.get(tok);
      if (existing === undefined) {
        authorizedPersonsToken.set(tok, entry);
      } else if (existing !== null && existing.key !== trimmed) {
        authorizedPersonsToken.set(tok, null);
      }
    }
  }

  return {
    canOpenProjectPage,
    canOpenClientPage,
    canOpenDepartmentPage,
    canOpenPersonPage,
    authorizedProjects,
    authorizedProjectsLower,
    authorizedClientsLower,
    authorizedDeptKeys,
    authorizedDeptKeysLower,
    deptScopedDataset,
    authorizedPersonsExact,
    authorizedPersonsToken,
  };
}

export interface CreateNovaPulseEntityRelationResolverParams {
  readonly dataset: BiDataset;
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
  /** Optional pre-computed index from `buildNovaPulseEntityRelationIndex` to avoid re-indexing on route/privacy updates. */
  readonly index?: NovaPulseEntityRelationIndex;
  readonly privacyMask: boolean;
  readonly maskTooltip?: (text: string) => string;
  readonly openProjectDetail: (contractNo: string) => void;
  readonly openClientDetail: (clientKey: string, fromRoute?: RouteId) => void;
  readonly openDepartmentDetail: (deptKey: string, fromRoute?: RouteId) => void;
  readonly openPersonDetail: (
    personKey: string,
    fromRoute?: NovaPulsePersonReturnRoute,
  ) => void;
}

const CONTRACT_CODE_LIKE_RE = /^[A-Za-z]{1,6}[-_]\d{2,}/;

/**
 * Builds the NovaPulse domain implementation of the platform-generic `EntityRelationResolver`.
 * Enforces:
 * - Strict 4-entity 1:1 Data Table <-> Detail Page boundary (#180): project | client | department | person only
 * - Per-target-page Tab 2 variable-scope (L1/L2 org), page-level, and Tab 3 DataSource permission checks
 * - Privacy masking awareness (sensitive entities degrade, mask display values, and scrub IDs/titles when privacyMask is active)
 */
export function createNovaPulseEntityRelationResolver(
  params: CreateNovaPulseEntityRelationResolverParams,
): EntityRelationResolver {
  const {
    dataset,
    effectivePermissions,
    privacyMask,
    maskTooltip,
    openProjectDetail,
    openClientDetail,
    openDepartmentDetail,
    openPersonDetail,
  } = params;

  const index =
    params.index ?? buildNovaPulseEntityRelationIndex(dataset, effectivePermissions);

  const resolveProject = (
    input: EntityRelationResolveInput,
  ): EntityRelationResolution => {
    if (!index.canOpenProjectPage) {
      return { navigable: false, reason: 'unauthorized' };
    }
    if (input.row?._canOpenProjectDetail === false) {
      return { navigable: false, reason: 'unauthorized' };
    }
    const raw = input.entityId.trim();
    if (!raw || UNASSIGNED_CONTRACT_VALUES.has(raw.toLowerCase())) {
      return { navigable: false, reason: 'missing' };
    }
    const canonical =
      index.authorizedProjects.get(raw) ??
      index.authorizedProjectsLower.get(raw.toLowerCase());
    if (!canonical) {
      return { navigable: false, reason: 'unauthorized' };
    }
    return {
      navigable: true,
      resolvedId: canonical,
      href: NOVAPULSE_ENTITY_DESCRIPTORS.project.buildHref(canonical),
      onNavigate: () => openProjectDetail(canonical),
    };
  };

  const resolveClient = (
    input: EntityRelationResolveInput,
  ): EntityRelationResolution => {
    if (!index.canOpenClientPage) {
      return { navigable: false, reason: 'unauthorized' };
    }
    if (input.row?._canOpenClientDetail === false) {
      return { navigable: false, reason: 'unauthorized' };
    }
    const raw = input.entityId.trim();
    if (!raw || UNASSIGNED_CLIENT_VALUES.has(raw.toLowerCase())) {
      return { navigable: false, reason: 'missing' };
    }
    const canonical = index.authorizedClientsLower.get(raw.toLowerCase());
    if (!canonical) {
      return { navigable: false, reason: 'unauthorized' };
    }
    const returnRoute = toRouteId(input.sourceContext);
    return {
      navigable: true,
      resolvedId: canonical,
      href: NOVAPULSE_ENTITY_DESCRIPTORS.client.buildHref(canonical),
      onNavigate: () => openClientDetail(canonical, returnRoute),
    };
  };

  const resolveDepartment = (
    input: EntityRelationResolveInput,
  ): EntityRelationResolution => {
    if (!index.canOpenDepartmentPage) {
      return { navigable: false, reason: 'unauthorized' };
    }
    if (input.row?._canOpenDepartmentDetail === false) {
      return { navigable: false, reason: 'unauthorized' };
    }
    const raw = input.entityId.trim();
    if (!raw || UNASSIGNED_DEPT_VALUES.has(raw.toLowerCase())) {
      return { navigable: false, reason: 'missing' };
    }
    let canonical =
      index.authorizedDeptKeys.get(raw) ??
      index.authorizedDeptKeysLower.get(raw.toLowerCase());
    if (!canonical) {
      const meta = resolveDepartmentHeaderMeta(raw, index.deptScopedDataset);
      if (meta?.key) {
        canonical =
          index.authorizedDeptKeys.get(meta.key) ??
          index.authorizedDeptKeysLower.get(meta.key.toLowerCase());
      }
    }
    if (!canonical) {
      return { navigable: false, reason: 'unauthorized' };
    }
    const returnRoute = toRouteId(input.sourceContext);
    return {
      navigable: true,
      resolvedId: canonical,
      href: NOVAPULSE_ENTITY_DESCRIPTORS.department.buildHref(canonical),
      onNavigate: () => openDepartmentDetail(canonical, returnRoute),
    };
  };

  const resolvePerson = (
    input: EntityRelationResolveInput,
  ): EntityRelationResolution => {
    if (!index.canOpenPersonPage) {
      return { navigable: false, reason: 'unauthorized' };
    }
    if (input.row?._canOpenPersonDetail === false) {
      return { navigable: false, reason: 'unauthorized' };
    }
    const raw = input.entityId.trim();
    if (!raw || UNASSIGNED_PERSON_VALUES.has(raw.toLowerCase())) {
      return { navigable: false, reason: 'missing' };
    }
    const tokens = extractPersonTokens(raw);
    let matched: IndexedPersonEntry | undefined = index.authorizedPersonsExact.get(
      tokens.fullLower,
    );
    if (!matched) {
      const probeTokens = tokens.hasDualTokens
        ? [tokens.primary, tokens.secondary]
        : [tokens.primary];
      for (const tok of probeTokens) {
        if (!tok) continue;
        const candidate = index.authorizedPersonsToken.get(tok);
        if (!candidate) continue;
        // Guard against cross-person misrouting: if BOTH input and candidate explicitly specify
        // dual tokens (e.g. "Alex (李四)" vs "Alex (张伟)"), require BOTH tokens to match.
        if (tokens.hasDualTokens && candidate.tokens.hasDualTokens) {
          const samePair =
            (tokens.primary === candidate.tokens.primary &&
              tokens.secondary === candidate.tokens.secondary) ||
            (tokens.primary === candidate.tokens.secondary &&
              tokens.secondary === candidate.tokens.primary);
          if (!samePair) continue;
        }
        matched = candidate;
        break;
      }
    }
    if (!matched) {
      return { navigable: false, reason: 'unauthorized' };
    }
    const returnRoute = toRouteId(input.sourceContext);
    return {
      navigable: true,
      resolvedId: matched.key,
      href: NOVAPULSE_ENTITY_DESCRIPTORS.person.buildHref(matched.key),
      onNavigate: () => openPersonDetail(matched.key, returnRoute),
    };
  };

  // Invoked ONLY when `resolved.isMasked` is already true (explicit `masked={true}`,
  // server/ETL-redacted value, or global `privacyMask` on a sensitive entity). Always
  // mask unconditionally regardless of global `privacyMask` so plaintext never leaks.
  const maskDisplayValue = (value: string, entityType: string): string => {
    const trimmed = value.trim();
    if (!trimmed) return value;
    if (isMaskedOrRedactedValue(trimmed)) return value;
    if (entityType === 'person') {
      return obfuscatePersonName(value, true);
    }
    if (entityType === 'project') {
      return CONTRACT_CODE_LIKE_RE.test(trimmed)
        ? obfuscateContractNo(value, true)
        : obfuscateProjectName(value, true);
    }
    if (entityType === 'client') {
      return obfuscateProjectName(value, true);
    }
    return '•••';
  };

  return {
    registeredEntityTypes: NOVAPULSE_DETAIL_ENTITY_TYPES,
    isPrivacyMasked: privacyMask,
    isEntityTypeSensitive: (entityType) => {
      if (!isNovaPulseDetailEntityType(entityType)) return true;
      return NOVAPULSE_ENTITY_DESCRIPTORS[entityType].privacySensitive;
    },
    scrubTooltip: maskTooltip,
    maskDisplayValue,
    resolve: (input) => {
      if (!isNovaPulseDetailEntityType(input.entityType)) {
        return { navigable: false, reason: 'unregistered' };
      }
      switch (input.entityType) {
        case 'project':
          return resolveProject(input);
        case 'client':
          return resolveClient(input);
        case 'department':
          return resolveDepartment(input);
        case 'person':
          return resolvePerson(input);
      }
    },
  };
}

/**
 * Safely navigates via the injected `EntityRelationResolver` from container/chart click
 * handlers (table rows, Kanban cards, horizontal bars), enforcing privacy masking, page
 * permissions, L1/L2 scope, DataSource rules, and sentinel values.
 * If `event` is supplied and the click originated inside a degraded `[data-entity-relation-state]`
 * element (not `"navigable"`), navigation is suppressed so clicking an unauthorized or masked
 * secondary cell does not hijack into the row's primary detail page.
 */
export function navigateViaEntityRelation(
  resolver: EntityRelationResolver | null,
  input: EntityRelationResolveInput,
  event?: { readonly target?: EventTarget | null },
): boolean {
  if (!resolver) return false;
  if (event?.target && typeof (event.target as Element).closest === 'function') {
    const relEl = (event.target as Element).closest('[data-entity-relation-state]');
    if (relEl && relEl.getAttribute('data-entity-relation-state') !== 'navigable') {
      return false;
    }
  }
  const entityType = input.entityType.trim();
  const entityId = input.entityId.trim();
  if (!entityType || !entityId) return false;
  const sensitive = resolver.isEntityTypeSensitive
    ? resolver.isEntityTypeSensitive(entityType)
    : true;
  if (resolver.isPrivacyMasked && sensitive) return false;
  if (isMaskedOrRedactedValue(entityId) || isMaskedOrRedactedValue(input.displayLabel)) {
    return false;
  }
  const res = resolver.resolve({ ...input, entityType, entityId });
  if (!res.navigable) return false;
  if (res.onNavigate) {
    res.onNavigate();
  } else {
    resolver.navigate?.(input, res);
  }
  return true;
}
