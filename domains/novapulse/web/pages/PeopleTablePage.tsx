import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ArrowDown, ArrowUp, Star, Users } from 'lucide-react';
import { Badge, type BadgeColor, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  EntityRelationValue,
  useEntityRelationResolver,
} from '@local-bi/ui-kit/arc/entity-relation';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import {
  evaluateFilterCondition,
  isOrgFilterOperator,
  resolveViewerOrgNodeIds,
  type FilterEvaluationContext,
} from '@local-bi/ui-kit/filters';
import type { OrgFieldGroupMeta } from '@local-bi/ui-kit/table-schema';
import {
  DisplayMenu,
  type DisplayColumnItem,
  type TableDensity,
} from '../components/workbench/DisplayMenu.tsx';
import {
  FilterBar,
  type ActiveFilterCondition,
  type FilterFieldDef,
} from '../components/workbench/FilterBar.tsx';
import { Money, PersonField } from '../components/workbench/SensitiveValue.tsx';
import {
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  pruneFilterConditionsByPermissions,
  useWorkbench,
} from '../context/workbench-context.tsx';
import {
  buildPeopleOrgTreeNodes,
  buildPeopleTableRows,
  type PeopleTableRow,
} from '../data/people-table-selector.ts';
import { makeL2DepartmentKey } from '../data/selectors.ts';
import { navigateViaEntityRelation } from '../lib/entity-relations.ts';
import { opaqueDomKey } from './projects-view-settings.ts';
import type { PersonRoleTag } from '../data/types.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  enforceRequiredDeptConditions,
  getAllowedL1KeysFromScope,
  projectEffectivePermissionsForPage,
} from '../lib/permissions-scope.ts';
import styles from './PeopleTablePage.module.css';

const SUPPORTED_PEOPLE_FILTER_FIELDS = new Set(['department', 'org', 'subDept', 'role']);

type SortKey =
  | 'name'
  | 'org'
  | 'totalCost'
  | 'laborCost'
  | 'ownedProjectCount'
  | 'participatingProjectCount'
  | 'associatedContract'
  | 'associatedCollection';

type GroupByKey = 'none' | 'org' | 'role';

type PeopleColId =
  | 'name'
  | 'org'
  | 'role'
  | 'totalCost'
  | 'laborCost'
  | 'rdManhourCost'
  | 'travelAndReimbCost'
  | 'ownedProjectCount'
  | 'participatingProjectCount'
  | 'associatedContract'
  | 'associatedCollection';

const DEFAULT_COLUMN_ORDER: PeopleColId[] = [
  'name',
  'org',
  'role',
  'totalCost',
  'laborCost',
  'rdManhourCost',
  'travelAndReimbCost',
  'ownedProjectCount',
  'participatingProjectCount',
  'associatedContract',
  'associatedCollection',
];

const DEFAULT_VISIBLE_COLUMNS: Record<PeopleColId, boolean> = {
  name: true,
  org: true,
  role: true,
  totalCost: true,
  laborCost: true,
  rdManhourCost: true,
  travelAndReimbCost: true,
  ownedProjectCount: true,
  participatingProjectCount: true,
  associatedContract: true,
  associatedCollection: true,
};

const PEOPLE_COL_WIDTHS_KEY = 'novapulse_bi:people-table-col-widths-v2';

const DEFAULT_PEOPLE_COL_WIDTHS: Record<PeopleColId, number> = {
  name: 220,
  org: 204,
  role: 132,
  totalCost: 124,
  laborCost: 120,
  rdManhourCost: 116,
  travelAndReimbCost: 116,
  ownedProjectCount: 104,
  participatingProjectCount: 108,
  associatedContract: 128,
  associatedCollection: 128,
};

const ROLE_ORDER: readonly PersonRoleTag[] = [
  'delivery_pm',
  'account_manager',
  'rd_staff',
  'staff',
];

function loadStoredColWidths(
  storageKey: string,
  defaults: Record<PeopleColId, number>,
): Record<PeopleColId, number> {
  if (typeof window === 'undefined') return { ...defaults };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...defaults };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next = { ...defaults };
    for (const key of Object.keys(defaults) as PeopleColId[]) {
      const val = parsed[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 80 && val <= 720) {
        next[key] = Math.round(val);
      }
    }
    return next;
  } catch {
    return { ...defaults };
  }
}

function saveStoredColWidths(
  storageKey: string,
  widths: Record<PeopleColId, number>,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(widths));
  } catch {}
}

function colWidthsEqual(
  a: Record<PeopleColId, number>,
  b: Record<PeopleColId, number>,
  keys: readonly PeopleColId[],
): boolean {
  for (const k of keys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function normalizeColumnOrder(order?: string[]): PeopleColId[] {
  if (!order?.length) return DEFAULT_COLUMN_ORDER;
  const validSet = new Set<PeopleColId>(DEFAULT_COLUMN_ORDER);
  const restored: PeopleColId[] = [];
  for (const rawId of order) {
    const mapped =
      rawId === 'department' || rawId === 'l2Dept' ? 'org' : rawId;
    if (validSet.has(mapped as PeopleColId) && !restored.includes(mapped as PeopleColId)) {
      restored.push(mapped as PeopleColId);
    }
  }
  for (const col of DEFAULT_COLUMN_ORDER) {
    if (!restored.includes(col)) restored.push(col);
  }
  return restored;
}

function normalizeVisibleColumns(
  raw?: Record<string, boolean>,
): Record<PeopleColId, boolean> {
  if (!raw) return DEFAULT_VISIBLE_COLUMNS;
  const legacyOrgVisible =
    typeof raw.org === 'boolean'
      ? raw.org
      : typeof raw.department === 'boolean' || typeof raw.l2Dept === 'boolean'
        ? Boolean(raw.department ?? true) || Boolean(raw.l2Dept ?? true)
        : true;
  return {
    ...DEFAULT_VISIBLE_COLUMNS,
    ...(raw as Partial<Record<PeopleColId, boolean>>),
    org: legacyOrgVisible,
    name: true,
  };
}

function normalizeGroupBy(raw?: string): GroupByKey {
  if (raw === 'org' || raw === 'department' || raw === 'role') {
    return raw === 'department' ? 'org' : raw;
  }
  return 'none';
}

function normalizeSortKey(raw?: string): SortKey {
  if (raw === 'department' || raw === 'org') return 'org';
  const valid: readonly SortKey[] = [
    'name',
    'org',
    'totalCost',
    'laborCost',
    'ownedProjectCount',
    'participatingProjectCount',
    'associatedContract',
    'associatedCollection',
  ];
  return valid.includes(raw as SortKey) ? (raw as SortKey) : 'totalCost';
}

function normalizeConditions(conds: ActiveFilterCondition[] = []): string {
  return JSON.stringify(
    [...conds]
      .filter((c) => c.values.length > 0 || isOrgFilterOperator(c.operator))
      .map((c) => ({
        field: c.field,
        operator: c.operator,
        values: [...c.values].sort(),
      }))
      .sort((a, b) => a.field.localeCompare(b.field) || a.operator.localeCompare(b.operator)),
  );
}

function getRoleLabel(role: PersonRoleTag, isZh: boolean): string {
  switch (role) {
    case 'delivery_pm':
      return isZh ? '交付经理' : 'Delivery PM';
    case 'account_manager':
      return isZh ? '客户经理' : 'Account Manager';
    case 'rd_staff':
      return isZh ? '产研人员' : 'R&D Staff';
    case 'staff':
    default:
      return isZh ? '团队成员' : 'Team Member';
  }
}

function getRoleBadgeProps(role: PersonRoleTag): { color?: BadgeColor; tone?: BadgeTone } {
  if (role === 'delivery_pm') return { color: 'sky' };
  if (role === 'account_manager') return { color: 'teal' };
  if (role === 'rd_staff') return { color: 'violet' };
  return { tone: 'neutral' };
}

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  dir: 1 | -1,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * dir;
}

export function PeopleTablePage() {
  const {
    dataset,
    authUser,
    directoryUsers,
    departmentOptions,
    effectivePermissions,
    openPersonDetail,
    getDepartmentLabel,
    toggleFavoritePerson,
    isPersonFavorited,
    savedViews,
    savedViewApplySeq,
    savedViewApplyFromUrl,
    activeSavedViewId,
    saveCustomView,
    visibleEntityFilterSets,
    locationSearch,
    setRouteQueryParams,
  } = useWorkbench();
  const { locale, t, privacyMask, maskName, maskTooltip } = useI18n();
  const relationResolver = useEntityRelationResolver();
  const isZh = locale === 'zh';

  const pageScopedPermissions = useMemo(
    () => projectEffectivePermissionsForPage(effectivePermissions, 'people-table'),
    [effectivePermissions],
  );

  const allRows = useMemo(
    () =>
      buildPeopleTableRows(
        dataset,
        pageScopedPermissions,
        getDepartmentLabel,
        directoryUsers,
      ),
    [dataset, directoryUsers, getDepartmentLabel, pageScopedPermissions],
  );

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'people-table'),
    [departmentOptions, effectivePermissions],
  );

  const parsePeopleTableQuery = (searchStr: string) => {
    const params = new URLSearchParams(searchStr);
    const q = params.get('q') ?? '';
    const group = normalizeGroupBy(params.get('group') ?? undefined);
    const sortKey = normalizeSortKey(params.get('sort') ?? undefined);
    const sortDir: 1 | -1 = params.get('dir') === '1' ? 1 : -1;
    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    const prunedConds = pruneFilterConditionsByPermissions(rawConds, {
      route: 'people-table',
      effectivePermissions,
      allowedL1Keys,
      supportedFields: SUPPORTED_PEOPLE_FILTER_FIELDS,
      visibleDepartmentKeys: visibleEntityFilterSets?.visibleDepartmentKeys,
      enforceRequiredDept: true,
    }).conditions;
    return {
      search: q,
      groupBy: group,
      sort: { key: sortKey, dir: sortDir },
      conditions: prunedConds,
    };
  };

  const buildPeopleTableQuerySig = (st: {
    search: string;
    groupBy: GroupByKey;
    sort: { key: SortKey; dir: 1 | -1 };
    conditions: ActiveFilterCondition[];
  }) =>
    JSON.stringify([
      st.search,
      st.groupBy === 'none' ? '' : st.groupBy,
      st.sort.key === 'totalCost' ? '' : st.sort.key,
      st.sort.dir === -1 ? '' : String(st.sort.dir),
      encodeFilterConditionsParam(st.conditions) ?? '',
    ]);

  const initialPeopleTableQuery = parsePeopleTableQuery(locationSearch);

  const [search, setSearch] = useState(initialPeopleTableQuery.search);
  const [conditions, setConditions] = useState<ActiveFilterCondition[]>(
    initialPeopleTableQuery.conditions,
  );
  const [groupBy, setGroupBy] = useState<GroupByKey>(initialPeopleTableQuery.groupBy);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(initialPeopleTableQuery.sort);
  const lastUrlSigRef = useRef<string>(buildPeopleTableQuerySig(initialPeopleTableQuery));

  useEffect(() => {
    const parsed = parsePeopleTableQuery(locationSearch);
    const sig = buildPeopleTableQuerySig(parsed);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setSearch(parsed.search);
    setGroupBy(parsed.groupBy);
    setSort(parsed.sort);
    setConditions(parsed.conditions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedL1Keys, effectivePermissions, locationSearch]);

  useEffect(() => {
    const currentSt = { search, groupBy, sort, conditions };
    const sig = buildPeopleTableQuerySig(currentSt);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    const defaultEnforced = encodeFilterConditionsParam(
      enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'people-table'),
    );
    const encodedFilters = encodeFilterConditionsParam(conditions);
    setRouteQueryParams(
      {
        q: search.trim() ? search : null,
        group: groupBy === 'none' ? null : groupBy,
        sort: sort.key === 'totalCost' ? null : sort.key,
        dir: sort.dir === -1 ? null : String(sort.dir),
        filters: encodedFilters === defaultEnforced ? null : encodedFilters,
      },
      { route: 'people-table' },
    );
  }, [allowedL1Keys, conditions, effectivePermissions, groupBy, search, setRouteQueryParams, sort]);
  const [columnOrder, setColumnOrder] = useState<PeopleColId[]>(DEFAULT_COLUMN_ORDER);
  const [visibleColumns, setVisibleColumns] = useState<Record<PeopleColId, boolean>>(
    DEFAULT_VISIBLE_COLUMNS,
  );
  const [columnWidths, setColumnWidths] = useState<Record<PeopleColId, number>>(() =>
    loadStoredColWidths(PEOPLE_COL_WIDTHS_KEY, DEFAULT_PEOPLE_COL_WIDTHS),
  );
  const [density, setDensity] = useState<TableDensity>('compact');
  const [showGridlines, setShowGridlines] = useState(false);

  const activeSavedId = activeSavedViewId('people-table');
  const routeViews = useMemo(
    () => savedViews.filter((v) => v.route === 'people-table'),
    [savedViews],
  );
  const activeView = useMemo(
    () => (activeSavedId ? routeViews.find((v) => v.id === activeSavedId) ?? null : null),
    [activeSavedId, routeViews],
  );

  const viewBaseline = useMemo(
    () => ({
      search: activeView?.search ?? '',
      conditions: enforceRequiredDeptConditions(
        activeView?.conditions ?? ([] as ActiveFilterCondition[]),
        allowedL1Keys,
        effectivePermissions,
        'people-table',
      ),
      sortKey: normalizeSortKey(activeView?.sortKey),
      sortDir: (activeView?.sortDir ?? -1) as 1 | -1,
      groupBy: normalizeGroupBy(activeView?.groupBy),
      columnOrder: normalizeColumnOrder(activeView?.columnOrder),
      visibleColumns: normalizeVisibleColumns(activeView?.visibleColumns),
      columnWidths: activeView?.columnWidths
        ? {
            ...DEFAULT_PEOPLE_COL_WIDTHS,
            ...(activeView.columnWidths as Partial<Record<PeopleColId, number>>),
          }
        : DEFAULT_PEOPLE_COL_WIDTHS,
      density: (activeView?.density ?? 'compact') as TableDensity,
      showGridlines: Boolean(activeView?.showGridlines),
    }),
    [activeView, allowedL1Keys, effectivePermissions],
  );

  useEffect(() => {
    setConditions((prev) => {
      const next = enforceRequiredDeptConditions(
        prev,
        allowedL1Keys,
        effectivePermissions,
        'people-table',
      );
      return normalizeConditions(prev) === normalizeConditions(next) ? prev : next;
    });
  }, [allowedL1Keys, effectivePermissions]);

  const lastSavedViewApplySeqRef = useRef(savedViewApplySeq);
  const lastAppliedSavedIdRef = useRef<string | null>(null);

  useEffect(() => {
    const seqChanged = savedViewApplySeq !== lastSavedViewApplySeqRef.current;
    const idChanged = activeSavedId !== lastAppliedSavedIdRef.current;
    if (!seqChanged && !idChanged) return;
    if (!activeSavedId) {
      lastSavedViewApplySeqRef.current = savedViewApplySeq;
      lastAppliedSavedIdRef.current = null;
      if (seqChanged && !savedViewApplyFromUrl) {
        setSearch('');
        setConditions(
          enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'people-table'),
        );
        setSort({ key: 'totalCost', dir: -1 });
        setGroupBy('none');
      }
      setColumnOrder(DEFAULT_COLUMN_ORDER);
      setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
      setColumnWidths(DEFAULT_PEOPLE_COL_WIDTHS);
      saveStoredColWidths(PEOPLE_COL_WIDTHS_KEY, DEFAULT_PEOPLE_COL_WIDTHS);
      setDensity('compact');
      setShowGridlines(false);
      return;
    }
    const view = savedViews.find((v) => v.id === activeSavedId);
    if (!view) return;
    lastSavedViewApplySeqRef.current = savedViewApplySeq;
    lastAppliedSavedIdRef.current = activeSavedId;
    const params = !seqChanged || savedViewApplyFromUrl ? new URLSearchParams(locationSearch) : null;
    if (!params?.has('q')) {
      setSearch(view.search ?? '');
    }
    if (!params?.has('filters')) {
      setConditions(
        enforceRequiredDeptConditions(
          view.conditions ?? [],
          allowedL1Keys,
          effectivePermissions,
          'people-table',
        ),
      );
    }
    if (!params?.has('sort') && !params?.has('dir')) {
      setSort({
        key: normalizeSortKey(view.sortKey),
        dir: view.sortDir ?? -1,
      });
    }
    if (!params?.has('group')) {
      setGroupBy(normalizeGroupBy(view.groupBy));
    }
    setColumnOrder(normalizeColumnOrder(view.columnOrder));
    setVisibleColumns(normalizeVisibleColumns(view.visibleColumns));
    setColumnWidths(
      view.columnWidths
        ? {
            ...DEFAULT_PEOPLE_COL_WIDTHS,
            ...(view.columnWidths as Partial<Record<PeopleColId, number>>),
          }
        : DEFAULT_PEOPLE_COL_WIDTHS,
    );
    setDensity(view.density ?? 'compact');
    setShowGridlines(Boolean(view.showGridlines));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedViewApplySeq, activeSavedId, savedViews]);

  const isDirty = useMemo(() => {
    if (search !== viewBaseline.search) return true;
    if (groupBy !== viewBaseline.groupBy) return true;
    if (sort.key !== viewBaseline.sortKey || sort.dir !== viewBaseline.sortDir) return true;
    if (density !== viewBaseline.density) return true;
    if (showGridlines !== viewBaseline.showGridlines) return true;
    if (!colWidthsEqual(columnWidths, viewBaseline.columnWidths, DEFAULT_COLUMN_ORDER)) {
      return true;
    }
    if (
      columnOrder.length !== viewBaseline.columnOrder.length ||
      columnOrder.some((id, idx) => id !== viewBaseline.columnOrder[idx])
    ) {
      return true;
    }
    for (const col of DEFAULT_COLUMN_ORDER) {
      if (Boolean(visibleColumns[col]) !== Boolean(viewBaseline.visibleColumns[col])) {
        return true;
      }
    }
    return normalizeConditions(conditions) !== normalizeConditions(viewBaseline.conditions);
  }, [
    columnOrder,
    columnWidths,
    conditions,
    density,
    groupBy,
    search,
    showGridlines,
    sort.dir,
    sort.key,
    viewBaseline,
    visibleColumns,
  ]);

  const handleResetView = () => {
    setSearch(viewBaseline.search);
    setConditions(
      enforceRequiredDeptConditions(
        viewBaseline.conditions,
        allowedL1Keys,
        effectivePermissions,
        'people-table',
      ),
    );
    setSort({ key: viewBaseline.sortKey, dir: viewBaseline.sortDir });
    setGroupBy(viewBaseline.groupBy);
    setColumnOrder(viewBaseline.columnOrder);
    setVisibleColumns(viewBaseline.visibleColumns);
    setColumnWidths(viewBaseline.columnWidths);
    saveStoredColWidths(PEOPLE_COL_WIDTHS_KEY, viewBaseline.columnWidths);
    setDensity(viewBaseline.density);
    setShowGridlines(viewBaseline.showGridlines);
  };

  const builtInNames = useMemo(
    () => [
      '默认视图',
      'Default',
      ...routeViews
        .filter((v) => v.builtIn)
        .flatMap((v) => [v.name, v.nameEn].filter((n): n is string => Boolean(n))),
    ],
    [routeViews],
  );

  const existingCustomNames = useMemo(
    () => routeViews.filter((v) => !v.builtIn).map((v) => v.name),
    [routeViews],
  );

  const activeCustomViewName =
    activeView && !activeView.builtIn ? activeView.name : undefined;

  const orgTreeNodes = useMemo(
    () =>
      buildPeopleOrgTreeNodes(
        allRows,
        dataset,
        isZh ? 'zh' : 'en',
        getDepartmentLabel,
        allowedL1Keys.length > 0 ? allowedL1Keys : undefined,
      ),
    [allRows, allowedL1Keys, dataset, getDepartmentLabel, isZh],
  );

  const orgFieldGroup = useMemo<OrgFieldGroupMeta>(
    () => ({
      nodeIdField: 'orgUnitId',
      labelField: isZh ? 'orgDisplayZh' : 'orgDisplayEn',
      parentField: 'departmentKey',
      subNodeField: 'l2DeptName',
      pathField: 'orgPathIds',
      backingFields: ['departmentKey', 'l2DeptName', 'orgUnitId', 'orgNodeIds'],
      nodes: orgTreeNodes,
    }),
    [isZh, orgTreeNodes],
  );

  const viewerOrgNodeIds = useMemo(() => {
    const rawDeptId = authUser?.departmentId?.trim() ?? '';
    const isRealDeptId =
      Boolean(rawDeptId) && rawDeptId !== 'dept_root' && rawDeptId !== 'dept_external';
    return resolveViewerOrgNodeIds(
      {
        nodeId: isRealDeptId ? rawDeptId : undefined,
        label: authUser?.departmentName,
        ancestorIds: authUser?.ancestorDeptIds,
      },
      orgTreeNodes,
    );
  }, [authUser?.ancestorDeptIds, authUser?.departmentId, authUser?.departmentName, orgTreeNodes]);

  const filterEvalContext = useMemo<FilterEvaluationContext>(
    () => ({
      viewerOrgNodeIds,
      orgNodes: orgTreeNodes,
      orgFieldGroupsByField: {
        department: orgFieldGroup,
        org: orgFieldGroup,
      },
    }),
    [orgFieldGroup, orgTreeNodes, viewerOrgNodeIds],
  );

  const roleFilterOptions = useMemo(() => {
    const counts = new Map<PersonRoleTag, number>();
    for (const row of allRows) {
      for (const r of row.roles) {
        counts.set(r, (counts.get(r) ?? 0) + 1);
      }
    }
    return ROLE_ORDER.map((r) => ({
      value: r,
      label: getRoleLabel(r, isZh),
      count: counts.get(r) ?? 0,
    })).filter((opt) => opt.count > 0 || allRows.length === 0);
  }, [allRows, isZh]);

  const filterFields: FilterFieldDef[] = useMemo(() => {
    const fields: FilterFieldDef[] = [
      {
        id: 'department',
        label: isZh ? '组织' : 'Organization',
        kind: 'org_hierarchy',
        orgFieldGroup,
        orgNodes: orgTreeNodes,
        options: orgTreeNodes.map((n) => ({
          value: n.id,
          label: n.fullLabel ?? n.label,
        })),
      },
      {
        id: 'role',
        label: isZh ? '岗位角色' : 'Role',
        options: roleFilterOptions,
      },
    ];
    return fields;
  }, [isZh, orgFieldGroup, orgTreeNodes, roleFilterOptions]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const supportedConditions = conditions.filter((c) =>
      SUPPORTED_PEOPLE_FILTER_FIELDS.has(c.field),
    );

    const list = allRows.filter((row) => {
      for (const cond of supportedConditions) {
        if (isOrgFilterOperator(cond.operator)) {
          const matched = evaluateFilterCondition(
            row,
            cond,
            (r) => r.orgUnitId || r.departmentKey,
            filterEvalContext,
          );
          if (!matched) return false;
          continue;
        }
        const matched = evaluateFilterCondition(row, cond, (r, field) => {
          if (field === 'department' || field === 'org') {
            return Array.from(
              new Set(
                [r.departmentKey, r.orgUnitId, ...r.orgNodeIds, r.l2DeptName?.trim() ?? ''].filter(
                  Boolean,
                ),
              ),
            );
          }
          if (field === 'subDept') return r.l2DeptName?.trim() ?? '';
          if (field === 'role') return r.roles;
          return undefined;
        });
        if (!matched) return false;
      }

      if (q) {
        const roleHay = row.roles
          .flatMap((r) => [getRoleLabel(r, true), getRoleLabel(r, false)])
          .join(' ');
        const searchableName = privacyMask ? maskName(row.displayName) : row.displayName;
        const hay = [
          searchableName,
          row.orgDisplayZh,
          row.orgDisplayEn,
          row.departmentNameZh,
          row.departmentNameEn,
          row.l2DeptName ?? '',
          roleHay,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (sort.key) {
        case 'name': {
          const aName = privacyMask ? maskName(a.displayName) : a.displayName;
          const bName = privacyMask ? maskName(b.displayName) : b.displayName;
          cmp = aName.localeCompare(bName, isZh ? 'zh-Hans-CN' : 'en') * sort.dir;
          break;
        }
        case 'org': {
          const aOrg = isZh ? a.orgDisplayZh : a.orgDisplayEn;
          const bOrg = isZh ? b.orgDisplayZh : b.orgDisplayEn;
          cmp = aOrg.localeCompare(bOrg, isZh ? 'zh-Hans-CN' : 'en') * sort.dir;
          break;
        }
        case 'totalCost':
          cmp = compareNullableNumbers(a.totalCostCny, b.totalCostCny, sort.dir);
          break;
        case 'laborCost':
          cmp = compareNullableNumbers(a.laborCostCny, b.laborCostCny, sort.dir);
          break;
        case 'ownedProjectCount':
          cmp = (a.ownedProjectCount - b.ownedProjectCount) * sort.dir;
          break;
        case 'participatingProjectCount':
          cmp = (a.participatingProjectCount - b.participatingProjectCount) * sort.dir;
          break;
        case 'associatedContract':
          cmp = (a.associatedContractCny - b.associatedContractCny) * sort.dir;
          break;
        case 'associatedCollection':
          cmp = (a.associatedCollectionCny - b.associatedCollectionCny) * sort.dir;
          break;
      }
      if (cmp !== 0) return cmp;
      if (b.associatedContractCny !== a.associatedContractCny) {
        return b.associatedContractCny - a.associatedContractCny;
      }
      const aTie = privacyMask ? maskName(a.displayName) : a.displayName;
      const bTie = privacyMask ? maskName(b.displayName) : b.displayName;
      return aTie.localeCompare(bTie, isZh ? 'zh-Hans-CN' : 'en');
    });
  }, [allRows, conditions, filterEvalContext, isZh, maskName, privacyMask, search, sort]);

  const groupedRows = useMemo(() => {
    if (groupBy === 'none') {
      return [{ key: '__all__', label: '', rows: filteredRows }];
    }
    const groups = new Map<string, { label: string; rows: PeopleTableRow[] }>();
    for (const row of filteredRows) {
      const key = groupBy === 'org' ? row.orgUnitId || row.departmentKey : row.primaryRole;
      const label =
        groupBy === 'org'
          ? isZh
            ? row.orgDisplayZh
            : row.orgDisplayEn
          : getRoleLabel(row.primaryRole, isZh);
      const existing = groups.get(key);
      if (existing) {
        existing.rows.push(row);
      } else {
        groups.set(key, { label, rows: [row] });
      }
    }
    return Array.from(groups.entries()).map(([key, g]) => ({
      key,
      label: g.label,
      rows: g.rows,
    }));
  }, [filteredRows, groupBy, isZh]);

  const tableTotals = useMemo(() => {
    let totalCost = 0;
    let hasVisibleTotalCost = false;
    let laborCost = 0;
    let hasVisibleLaborCost = false;
    let rdManhour = 0;
    let travelReimb = 0;
    let contract = 0;
    let collection = 0;

    for (const row of filteredRows) {
      if (row.totalCostCny !== null) {
        totalCost += row.totalCostCny;
        hasVisibleTotalCost = true;
      }
      if (!row.laborCostHidden && row.laborCostCny !== null) {
        laborCost += row.laborCostCny;
        hasVisibleLaborCost = true;
      }
      rdManhour += row.rdManhourCostCny;
      travelReimb += row.travelAndReimbCostCny;
      contract += row.associatedContractCny;
      collection += row.associatedCollectionCny;
    }

    return {
      totalCost: hasVisibleTotalCost ? totalCost : null,
      laborCost: hasVisibleLaborCost ? laborCost : null,
      rdManhour,
      travelReimb,
      contract,
      collection,
    };
  }, [filteredRows]);

  const toggleSort = (key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 1 ? -1 : 1 }
        : { key, dir: key === 'name' || key === 'org' ? 1 : -1 },
    );
  };

  const clearFilters = () => {
    setConditions(
      enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'people-table'),
    );
    setSearch('');
  };

  const resetDisplay = () => {
    setSort({ key: 'totalCost', dir: -1 });
    setGroupBy('none');
    setColumnOrder(DEFAULT_COLUMN_ORDER);
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    setColumnWidths(DEFAULT_PEOPLE_COL_WIDTHS);
    saveStoredColWidths(PEOPLE_COL_WIDTHS_KEY, DEFAULT_PEOPLE_COL_WIDTHS);
    setDensity('compact');
    setShowGridlines(false);
  };

  const displayColumns: DisplayColumnItem[] = useMemo(
    () => [
      { id: 'name', label: isZh ? '人员姓名' : 'Person', primary: true, pinned: true },
      { id: 'org', label: isZh ? '组织' : 'Organization' },
      { id: 'role', label: isZh ? '岗位角色' : 'Role' },
      { id: 'totalCost', label: isZh ? '总人力成本' : 'Total Cost' },
      { id: 'laborCost', label: isZh ? '用工成本' : 'Labor Cost' },
      { id: 'rdManhourCost', label: isZh ? '产研工时' : 'R&D Hours' },
      { id: 'travelAndReimbCost', label: isZh ? '差旅报销' : 'Travel & Reimb' },
      { id: 'ownedProjectCount', label: isZh ? '负责项目' : 'Owned Projects' },
      { id: 'participatingProjectCount', label: isZh ? '参与项目' : 'Participating' },
      { id: 'associatedContract', label: isZh ? '关联合同额' : 'Assoc. Contract' },
      { id: 'associatedCollection', label: isZh ? '关联回款额' : 'Assoc. Collected' },
    ],
    [isZh],
  );

  const peopleGroupOptions = useMemo(
    () => [
      { value: 'none', label: isZh ? '无分组' : 'No grouping' },
      { value: 'org', label: isZh ? '组织' : 'Organization' },
      { value: 'role', label: isZh ? '岗位角色' : 'Role' },
    ],
    [isZh],
  );

  const visibleOrderedColumns = useMemo(() => {
    const rest = columnOrder.filter((id) => id !== 'name' && visibleColumns[id]);
    return ['name' as PeopleColId, ...rest];
  }, [columnOrder, visibleColumns]);

  const totalTableWidth = useMemo(
    () => visibleOrderedColumns.reduce((sum, id) => sum + columnWidths[id], 0),
    [columnWidths, visibleOrderedColumns],
  );

  const colResizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      colResizeCleanupRef.current?.();
      colResizeCleanupRef.current = null;
    },
    [],
  );

  const startColResize = (
    colId: PeopleColId,
    e: ReactPointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    colResizeCleanupRef.current?.();
    const startX = e.clientX;
    const startWidth = columnWidths[colId];
    const minW = colId === 'name' ? 170 : 88;
    const maxW = colId === 'name' ? 480 : 380;
    const initialWidths = columnWidths;
    let latestWidths = initialWidths;

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.round(
        Math.min(maxW, Math.max(minW, startWidth + (ev.clientX - startX))),
      );
      latestWidths = { ...initialWidths, [colId]: nextW };
      setColumnWidths(latestWidths);
    };

    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (colResizeCleanupRef.current === detach) {
        colResizeCleanupRef.current = null;
      }
    };

    const onUp = () => {
      detach();
      saveStoredColWidths(PEOPLE_COL_WIDTHS_KEY, latestWidths);
    };

    colResizeCleanupRef.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetColWidth = (
    colId: PeopleColId,
    e: ReactMouseEvent<HTMLDivElement>,
  ) => {
    e.stopPropagation();
    const next = { ...columnWidths, [colId]: DEFAULT_PEOPLE_COL_WIDTHS[colId] };
    setColumnWidths(next);
    saveStoredColWidths(PEOPLE_COL_WIDTHS_KEY, next);
  };

  const handleResizeKeyDown = (
    colId: PeopleColId,
    e: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    const minW = colId === 'name' ? 170 : 88;
    const maxW = colId === 'name' ? 480 : 380;
    const step = e.shiftKey ? 32 : 16;
    let nextW: number | null = null;
    if (e.key === 'ArrowRight') {
      nextW = Math.min(maxW, columnWidths[colId] + step);
    } else if (e.key === 'ArrowLeft') {
      nextW = Math.max(minW, columnWidths[colId] - step);
    } else if (e.key === 'Home') {
      nextW = DEFAULT_PEOPLE_COL_WIDTHS[colId];
    }
    if (nextW === null) return;
    e.preventDefault();
    e.stopPropagation();
    const next = { ...columnWidths, [colId]: nextW };
    setColumnWidths(next);
    saveStoredColWidths(PEOPLE_COL_WIDTHS_KEY, next);
  };

  const renderResizeHandle = (colId: PeopleColId) => {
    const minW = colId === 'name' ? 170 : 88;
    const maxW = colId === 'name' ? 480 : 380;
    return (
      <div
        className={styles.colResizeHandle}
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuenow={columnWidths[colId]}
        aria-valuemin={minW}
        aria-valuemax={maxW}
        aria-label={
          isZh
            ? '调整列宽（左右方向键调整，Home 重置）'
            : 'Resize column (Left/Right arrows, Home to reset)'
        }
        onPointerDown={(e) => startColResize(colId, e)}
        onDoubleClick={(e) => resetColWidth(colId, e)}
        onKeyDown={(e) => handleResizeKeyDown(colId, e)}
        onClick={(e) => e.stopPropagation()}
      />
    );
  };

  const sortIcon = (key: SortKey) => {
    if (sort.key !== key) {
      return (
        <ArrowDown
          size={12}
          strokeWidth={2}
          className={styles.sortGhost}
          aria-hidden="true"
        />
      );
    }
    return sort.dir === 1 ? (
      <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
    ) : (
      <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
    );
  };

  const renderSortableHeader = (
    colId: PeopleColId,
    sortKey: SortKey,
    label: string,
    opts?: { sticky?: boolean; alignEnd?: boolean },
  ) => (
    <th
      key={colId}
      scope="col"
      className={opts?.sticky ? styles.stickyCol : undefined}
      data-align={opts?.alignEnd ? 'end' : undefined}
      aria-sort={
        sort.key === sortKey ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined
      }
    >
      <button
        type="button"
        className={styles.sortBtn}
        data-active={sort.key === sortKey ? 'true' : undefined}
        onClick={() => toggleSort(sortKey)}
      >
        <span>{label}</span>
        {sortIcon(sortKey)}
      </button>
      {renderResizeHandle(colId)}
    </th>
  );

  const renderColumnHeader = (colId: PeopleColId) => {
    switch (colId) {
      case 'name':
        return renderSortableHeader(colId, 'name', isZh ? '人员姓名' : 'Person', {
          sticky: true,
        });
      case 'totalCost':
        return renderSortableHeader(colId, 'totalCost', isZh ? '总人力成本' : 'Total Cost', {
          alignEnd: true,
        });
      case 'laborCost':
        return renderSortableHeader(colId, 'laborCost', isZh ? '用工成本' : 'Labor Cost', {
          alignEnd: true,
        });
      case 'ownedProjectCount':
        return renderSortableHeader(
          colId,
          'ownedProjectCount',
          isZh ? '负责项目' : 'Owned Projects',
          { alignEnd: true },
        );
      case 'participatingProjectCount':
        return renderSortableHeader(
          colId,
          'participatingProjectCount',
          isZh ? '参与项目' : 'Participating',
          { alignEnd: true },
        );
      case 'associatedContract':
        return renderSortableHeader(
          colId,
          'associatedContract',
          isZh ? '关联合同额' : 'Assoc. Contract',
          { alignEnd: true },
        );
      case 'associatedCollection':
        return renderSortableHeader(
          colId,
          'associatedCollection',
          isZh ? '关联回款额' : 'Assoc. Collected',
          { alignEnd: true },
        );
      case 'rdManhourCost':
        return (
          <th key={colId} scope="col" data-align="end">
            {isZh ? '产研工时' : 'R&D Hours'}
            {renderResizeHandle(colId)}
          </th>
        );
      case 'travelAndReimbCost':
        return (
          <th key={colId} scope="col" data-align="end">
            {isZh ? '差旅报销' : 'Travel & Reimb'}
            {renderResizeHandle(colId)}
          </th>
        );
      case 'org':
        return renderSortableHeader(colId, 'org', isZh ? '组织' : 'Organization');
      case 'role':
        return (
          <th key={colId} scope="col">
            {isZh ? '岗位角色' : 'Role'}
            {renderResizeHandle(colId)}
          </th>
        );
    }
  };

  const renderColumnCell = (row: PeopleTableRow, colId: PeopleColId) => {
    const orgLabel = isZh ? row.orgDisplayZh : row.orgDisplayEn;
    const canOpenDept =
      Boolean(row.departmentKey) &&
      row.departmentKey !== 'rd_period_pool' &&
      row.departmentKey !== 'unknown';
    const targetOrgKey =
      row.l2DeptName &&
      row.l2DeptName.trim() !== '未标注' &&
      row.l2DeptName.trim() !== row.departmentNameZh &&
      row.l2DeptName.trim() !== row.departmentNameEn &&
      canOpenDept
        ? makeL2DepartmentKey(row.l2DeptName, row.departmentKey)
        : row.departmentKey;

    switch (colId) {
      case 'name': {
        const favorited = isPersonFavorited(row.key);
        return (
          <td key={colId} className={styles.stickyCol}>
            <div className={styles.nameCellInner}>
              <EntityRelationValue
                entityType="person"
                entityId={row.key}
                label={row.displayName}
                sourceContext="people-table"
                as="link"
                className={styles.personLink}
              >
                <PersonField
                  name={row.displayName}
                  userId={row.userId}
                  showAvatar
                />
              </EntityRelationValue>
              <button
                type="button"
                className={styles.rowStarBtn}
                data-favorited={favorited ? 'true' : undefined}
                aria-pressed={favorited}
                aria-label={
                  favorited
                    ? `${t.detailActions.unfavorite}: ${maskTooltip(row.displayName)}`
                    : `${t.detailActions.favorite}: ${maskTooltip(row.displayName)}`
                }
                title={favorited ? t.detailActions.unfavorite : t.detailActions.favorite}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavoritePerson({
                    key: row.key,
                    name: row.displayName,
                  });
                }}
              >
                <Star
                  size={13}
                  strokeWidth={1.75}
                  fill={favorited ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>
            </div>
          </td>
        );
      }
      case 'org':
        return (
          <td key={colId} className={styles.singleTextCell}>
            <EntityRelationValue
              entityType="department"
              entityId={canOpenDept ? targetOrgKey : ''}
              label={orgLabel}
              sourceContext="people-table"
              dataAttributes={{ 'org-unit-id': row.orgUnitId }}
            />
          </td>
        );
      case 'role': {
        const primaryLabel = getRoleLabel(row.primaryRole, isZh);
        const badgeProps = getRoleBadgeProps(row.primaryRole);
        const allRoleLabels = row.roles.map((r) => getRoleLabel(r, isZh)).join(' / ');
        return (
          <td key={colId}>
            <div className={styles.roleCell} title={allRoleLabels}>
              <Badge size="sm" pill {...badgeProps}>
                {primaryLabel}
              </Badge>
              {row.roles.length > 1 && (
                <span className={styles.roleMore}>+{row.roles.length - 1}</span>
              )}
            </div>
          </td>
        );
      }
      case 'totalCost':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {row.totalCostCny !== null ? (
              <Money value={row.totalCostCny} compact />
            ) : (
              <span className={styles.mutedDash}>—</span>
            )}
          </td>
        );
      case 'laborCost':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {!row.laborCostHidden && row.laborCostCny !== null ? (
              <Money value={row.laborCostCny} compact />
            ) : (
              <span className={styles.mutedDash}>—</span>
            )}
          </td>
        );
      case 'rdManhourCost':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.rdManhourCostCny} compact />
          </td>
        );
      case 'travelAndReimbCost':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.travelAndReimbCostCny} compact />
          </td>
        );
      case 'ownedProjectCount':
        return (
          <td key={colId} data-align="end" className={styles.countCell}>
            {row.ownedProjectCount}
          </td>
        );
      case 'participatingProjectCount':
        return (
          <td key={colId} data-align="end" className={styles.countCell}>
            {row.participatingProjectCount}
          </td>
        );
      case 'associatedContract':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.associatedContractCny} compact />
          </td>
        );
      case 'associatedCollection':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.associatedCollectionCny} compact />
          </td>
        );
    }
  };

  const displayMenuNode = (
    <DisplayMenu
      groupOptions={peopleGroupOptions}
      groupBy={groupBy}
      onGroupByChange={(next) => setGroupBy(normalizeGroupBy(next))}
      sortOptions={[
        { value: 'totalCost', label: isZh ? '总人力成本' : 'Total Cost' },
        { value: 'laborCost', label: isZh ? '用工成本' : 'Labor Cost' },
        { value: 'ownedProjectCount', label: isZh ? '负责项目数' : 'Owned Projects' },
        {
          value: 'participatingProjectCount',
          label: isZh ? '参与项目数' : 'Participating Projects',
        },
        { value: 'associatedContract', label: isZh ? '关联合同额' : 'Assoc. Contract' },
        { value: 'associatedCollection', label: isZh ? '关联回款额' : 'Assoc. Collected' },
        { value: 'org', label: isZh ? '组织' : 'Organization' },
        { value: 'name', label: isZh ? '人员姓名' : 'Person Name' },
      ]}
      sortBy={sort.key}
      sortDirection={sort.dir === 1 ? 'asc' : 'desc'}
      onSortByChange={(next) =>
        setSort((prev) => ({ ...prev, key: next as SortKey }))
      }
      onSortDirectionChange={(dir) =>
        setSort((prev) => ({ ...prev, dir: dir === 'asc' ? 1 : -1 }))
      }
      columns={displayColumns}
      columnOrder={columnOrder}
      visibleColumns={visibleColumns}
      onColumnOrderChange={(nextOrder) =>
        setColumnOrder(nextOrder as PeopleColId[])
      }
      onColumnVisibilityChange={(colId, visible) =>
        setVisibleColumns((prev) => ({
          ...prev,
          [colId as PeopleColId]: colId === 'name' ? true : visible,
        }))
      }
      density={density}
      onDensityChange={setDensity}
      showGridlines={showGridlines}
      onShowGridlinesChange={setShowGridlines}
      onReset={resetDisplay}
    />
  );

  return (
    <div className={styles.page} data-testid="people-table-page">
      <FilterBar
        flush
        search={{
          value: search,
          onChange: setSearch,
          placeholder: isZh
            ? '搜索姓名、组织、角色'
            : 'Search name, org, role',
          ariaLabel: isZh ? '搜索人员' : 'Search people',
        }}
        fields={filterFields}
        conditions={conditions}
        onConditionsChange={(next) =>
          setConditions(
            enforceRequiredDeptConditions(
              next,
              allowedL1Keys,
              effectivePermissions,
              'people-table',
            ),
          )
        }
        saveView={{
          isDirty,
          onReset: handleResetView,
          onSave: (name) =>
            saveCustomView({
              route: 'people-table',
              name,
              search,
              conditions,
              groupBy,
              sortKey: sort.key,
              sortDir: sort.dir,
              visibleColumns,
              columnOrder,
              columnWidths,
              density,
              showGridlines,
            }),
          activeCustomViewName,
          existingCustomNames,
          builtInNames,
          defaultName: isZh ? '自定义人员视图' : 'Custom People View',
        }}
        right={displayMenuNode}
      />

      {filteredRows.length === 0 ? (
        <div className={styles.emptyWrap}>
          <EmptyState
            icon={<Users size={20} strokeWidth={1.75} />}
            title={isZh ? '无匹配人员' : 'No people match'}
            action={
              conditions.length > 0 || search.trim() !== '' ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  {isZh ? '清除筛选' : 'Clear filters'}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={styles.tableFrame}>
          <ScrollArea
            axis="both"
            className={styles.tableScrollWrap}
            viewportClassName={styles.tableScroll}
          >
            <table
              className={styles.table}
              style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}
              data-density={density}
              data-gridlines={showGridlines ? 'true' : undefined}
              data-testid="people-table-grid"
            >
              <colgroup>
                {visibleOrderedColumns.map((colId) => (
                  <col key={colId} style={{ width: `${columnWidths[colId]}px` }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {visibleOrderedColumns.map((colId) => renderColumnHeader(colId))}
                </tr>
              </thead>
              <tbody>
                {groupedRows.map((group) => (
                  <Fragment key={group.key}>
                    {groupBy !== 'none' && (
                      <tr className={styles.groupRow} data-testid="people-table-group-row">
                        <td
                          colSpan={visibleOrderedColumns.length}
                          className={styles.groupRowCell}
                        >
                          <span className={styles.groupRowTitle}>{group.label}</span>
                          <span className={styles.groupRowCount}>{group.rows.length}</span>
                        </td>
                      </tr>
                    )}
                    {group.rows.map((row) => (
                      <tr
                        key={row.key}
                        tabIndex={0}
                        className={styles.tableRow}
                        data-testid="people-table-row"
                        data-person-key={
                          privacyMask ? opaqueDomKey('person', row.key) : row.key
                        }
                        onClick={(e) => {
                          navigateViaEntityRelation(
                            relationResolver,
                            {
                              entityType: 'person',
                              entityId: row.key,
                              displayLabel: row.displayName,
                              sourceContext: 'people-table',
                            },
                            e,
                          );
                        }}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigateViaEntityRelation(relationResolver, {
                              entityType: 'person',
                              entityId: row.key,
                              displayLabel: row.displayName,
                              sourceContext: 'people-table',
                            });
                          }
                        }}
                      >
                        {visibleOrderedColumns.map((colId) => renderColumnCell(row, colId))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </ScrollArea>

          <div className={styles.tableFooterBar}>
            <span className={styles.tableFooterCount}>
              {filteredRows.length} {isZh ? '位人员' : 'people'}
            </span>
            <div className={styles.tableFooterMetrics}>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '总人力成本' : 'Total Cost'}
                </span>
                <span className={styles.tableFooterVal}>
                  {tableTotals.totalCost !== null ? (
                    <Money value={tableTotals.totalCost} compact />
                  ) : (
                    '—'
                  )}
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '用工成本' : 'Labor Cost'}
                </span>
                <span className={styles.tableFooterVal}>
                  {tableTotals.laborCost !== null ? (
                    <Money value={tableTotals.laborCost} compact />
                  ) : (
                    '—'
                  )}
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '产研工时' : 'R&D Hours'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={tableTotals.rdManhour} compact />
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '差旅报销' : 'Travel & Reimb'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={tableTotals.travelReimb} compact />
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '关联合同额' : 'Assoc. Contract'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={tableTotals.contract} compact />
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
