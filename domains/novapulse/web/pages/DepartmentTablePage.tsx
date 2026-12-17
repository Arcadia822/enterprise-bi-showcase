import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronRight,
  Star,
} from 'lucide-react';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  EntityRelationValue,
  useEntityRelationResolver,
} from '@local-bi/ui-kit/arc/entity-relation';
import { navigateViaEntityRelation } from '../lib/entity-relations.ts';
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
import { Money } from '../components/workbench/SensitiveValue.tsx';
import {
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  pruneFilterConditionsByPermissions,
  useWorkbench,
} from '../context/workbench-context.tsx';
import {
  buildDepartmentOrgTreeNodes,
  buildDepartmentTableRows,
  type DepartmentTableRow,
} from '../data/dept-table-selector.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  enforceRequiredDeptConditions,
  getAllowedL1KeysFromScope,
  projectEffectivePermissionsForPage,
} from '../lib/permissions-scope.ts';
import styles from './DepartmentTablePage.module.css';

type SortKey =
  | 'org'
  | 'projectCount'
  | 'headcount'
  | 'contractTotal'
  | 'budgetTotal'
  | 'collected'
  | 'inTransit'
  | 'spend'
  | 'netCashflow'
  | 'budgetBurnPct'
  | 'collectionRatePct';

type SortMode = 'hierarchy' | 'flat';

type DeptColId =
  | 'org'
  | 'projectCount'
  | 'headcount'
  | 'contractTotal'
  | 'budgetTotal'
  | 'collected'
  | 'inTransit'
  | 'spend'
  | 'netCashflow'
  | 'budgetBurnPct'
  | 'collectionRatePct';

interface VisibleDeptRow {
  readonly row: DepartmentTableRow;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly isExpanded: boolean;
  readonly showBreadcrumb: boolean;
  readonly isLastChild: boolean;
}

const DEFAULT_COLUMN_ORDER: DeptColId[] = [
  'org',
  'projectCount',
  'headcount',
  'contractTotal',
  'budgetTotal',
  'collected',
  'inTransit',
  'spend',
  'netCashflow',
  'budgetBurnPct',
  'collectionRatePct',
];

const DEFAULT_VISIBLE_COLUMNS: Record<DeptColId, boolean> = {
  org: true,
  projectCount: true,
  headcount: true,
  contractTotal: true,
  budgetTotal: true,
  collected: true,
  inTransit: true,
  spend: true,
  netCashflow: true,
  budgetBurnPct: true,
  collectionRatePct: true,
};

const DEPT_TABLE_COL_WIDTHS_KEY = 'novapulse_bi:dept-table-col-widths-v2';
const LEGACY_DEPT_TABLE_COL_WIDTHS_KEY = 'novapulse_bi:dept-table-col-widths-v1';

const DEFAULT_DEPT_COL_WIDTHS: Record<DeptColId, number> = {
  org: 280,
  projectCount: 92,
  headcount: 88,
  contractTotal: 124,
  budgetTotal: 124,
  collected: 124,
  inTransit: 124,
  spend: 124,
  netCashflow: 128,
  budgetBurnPct: 112,
  collectionRatePct: 108,
};

function loadStoredColWidths(
  storageKey: string,
  defaults: Record<DeptColId, number>,
): Record<DeptColId, number> {
  if (typeof window === 'undefined') return { ...defaults };
  try {
    const raw =
      window.localStorage.getItem(storageKey) ??
      window.localStorage.getItem(LEGACY_DEPT_TABLE_COL_WIDTHS_KEY);
    if (!raw) return { ...defaults };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next = { ...defaults };
    for (const key of Object.keys(defaults) as DeptColId[]) {
      const val = key === 'org' ? (parsed.org ?? parsed.name) : parsed[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 80 && val <= 640) {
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
  widths: Record<DeptColId, number>,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(widths));
  } catch {}
}

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  dir: 1 | -1,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a < b ? -1 : a > b ? 1 : 0) * dir;
}

function colWidthsEqual(
  a: Record<DeptColId, number>,
  b: Record<DeptColId, number>,
  keys: readonly DeptColId[],
): boolean {
  for (const k of keys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function normalizeColumnOrder(order?: string[]): DeptColId[] {
  if (!order?.length) return DEFAULT_COLUMN_ORDER;
  const validSet = new Set<DeptColId>(DEFAULT_COLUMN_ORDER);
  const mapped = order
    .map((id) => (id === 'name' ? 'org' : id))
    .filter((id): id is DeptColId => validSet.has(id as DeptColId));
  const restored: DeptColId[] = [];
  for (const id of mapped) {
    if (!restored.includes(id)) restored.push(id);
  }
  for (const col of DEFAULT_COLUMN_ORDER) {
    if (!restored.includes(col)) restored.push(col);
  }
  return restored;
}

function normalizeVisibleColumns(
  raw?: Record<string, boolean>,
): Record<DeptColId, boolean> {
  if (!raw) return DEFAULT_VISIBLE_COLUMNS;
  const next: Record<DeptColId, boolean> = { ...DEFAULT_VISIBLE_COLUMNS };
  for (const col of DEFAULT_COLUMN_ORDER) {
    if (col === 'org') {
      next.org = true;
    } else if (typeof raw[col] === 'boolean') {
      next[col] = raw[col]!;
    }
  }
  return next;
}

function normalizeColumnWidths(
  raw?: Record<string, number>,
): Record<DeptColId, number> {
  if (!raw) return DEFAULT_DEPT_COL_WIDTHS;
  const next: Record<DeptColId, number> = { ...DEFAULT_DEPT_COL_WIDTHS };
  for (const col of DEFAULT_COLUMN_ORDER) {
    const val = col === 'org' ? (raw.org ?? raw.name) : raw[col];
    if (typeof val === 'number' && Number.isFinite(val)) {
      next[col] = val;
    }
  }
  return next;
}

function normalizeSortKey(raw?: string): SortKey {
  if (raw === 'name' || raw === 'org') return 'org';
  const valid: readonly SortKey[] = [
    'org',
    'projectCount',
    'headcount',
    'contractTotal',
    'budgetTotal',
    'collected',
    'inTransit',
    'spend',
    'netCashflow',
    'budgetBurnPct',
    'collectionRatePct',
  ];
  return valid.includes(raw as SortKey) ? (raw as SortKey) : 'contractTotal';
}

function inferSortModeForSavedView(rawSortKey?: string, rawSortDir?: 1 | -1): SortMode {
  if (!rawSortKey) return 'hierarchy';
  const normalized = normalizeSortKey(rawSortKey);
  if (normalized === 'org') return 'hierarchy';
  if (normalized === 'contractTotal' && (rawSortDir === undefined || rawSortDir === -1)) {
    return 'hierarchy';
  }
  return 'flat';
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

function compareDepartmentRows(
  a: DepartmentTableRow,
  b: DepartmentTableRow,
  sortKey: SortKey,
  sortDir: 1 | -1,
  isZh: boolean,
): number {
  if (sortKey === 'budgetBurnPct') {
    return compareNullableNumbers(a.budgetBurnPct, b.budgetBurnPct, sortDir);
  }
  if (sortKey === 'collectionRatePct') {
    return compareNullableNumbers(a.collectionRatePct, b.collectionRatePct, sortDir);
  }
  let av: string | number = 0;
  let bv: string | number = 0;
  switch (sortKey) {
    case 'org':
      av = (isZh ? a.nameZh : a.nameEn).toLowerCase();
      bv = (isZh ? b.nameZh : b.nameEn).toLowerCase();
      break;
    case 'projectCount':
      av = a.projectCount;
      bv = b.projectCount;
      break;
    case 'headcount':
      av = a.headcount;
      bv = b.headcount;
      break;
    case 'budgetTotal':
      av = a.budgetTotalCny;
      bv = b.budgetTotalCny;
      break;
    case 'collected':
      av = a.collectedCny;
      bv = b.collectedCny;
      break;
    case 'inTransit':
      av = a.inTransitCny;
      bv = b.inTransitCny;
      break;
    case 'spend':
      av = a.spendCny;
      bv = b.spendCny;
      break;
    case 'netCashflow':
      av = a.netCashflowCny;
      bv = b.netCashflowCny;
      break;
    case 'contractTotal':
    default:
      av = a.contractTotalCny;
      bv = b.contractTotalCny;
      break;
  }
  if (av === bv) {
    return (isZh ? a.nameZh : a.nameEn).localeCompare(isZh ? b.nameZh : b.nameEn);
  }
  return (av < bv ? -1 : 1) * sortDir;
}

export function DepartmentTablePage() {
  const {
    dataset,
    authUser,
    departmentOptions,
    effectivePermissions,
    openDepartmentDetail,
    getDepartmentLabel,
    toggleFavoriteDepartment,
    isDepartmentFavorited,
    savedViews,
    savedViewApplySeq,
    savedViewApplyFromUrl,
    activeSavedViewId,
    saveCustomView,
    locationSearch,
    setRouteQueryParams,
  } = useWorkbench();
  const { locale, t, maskTooltip } = useI18n();
  const relationResolver = useEntityRelationResolver();
  const isZh = locale === 'zh';

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'dept-table'),
    [departmentOptions, effectivePermissions],
  );
  const pageScopedPermissions = useMemo(
    () => projectEffectivePermissionsForPage(effectivePermissions, 'dept-table'),
    [effectivePermissions],
  );

  const parseDeptTableQuery = (searchStr: string) => {
    const params = new URLSearchParams(searchStr);
    const q = params.get('q') ?? '';
    const sortKey = normalizeSortKey(params.get('sort') ?? undefined);
    const sortDir: 1 | -1 = params.get('dir') === '1' ? 1 : -1;
    const rawMode = params.get('sortMode')?.trim();
    const sortMode: SortMode = rawMode === 'flat' ? 'flat' : 'hierarchy';
    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    const prunedConds = pruneFilterConditionsByPermissions(rawConds, {
      route: 'dept-table',
      effectivePermissions,
      allowedL1Keys,
      supportedFields: new Set(['department']),
      enforceRequiredDept: true,
    }).conditions;
    return {
      search: q,
      sort: { key: sortKey, dir: sortDir, mode: sortMode },
      conditions: prunedConds,
    };
  };

  const buildDeptTableQuerySig = (st: {
    search: string;
    sort: { key: SortKey; dir: 1 | -1; mode: SortMode };
    conditions: ActiveFilterCondition[];
  }) =>
    JSON.stringify([
      st.search,
      st.sort.key === 'contractTotal' ? '' : st.sort.key,
      st.sort.dir === -1 ? '' : String(st.sort.dir),
      st.sort.mode === 'hierarchy' ? '' : st.sort.mode,
      encodeFilterConditionsParam(st.conditions) ?? '',
    ]);

  const initialDeptTableQuery = parseDeptTableQuery(locationSearch);

  const [search, setSearch] = useState(initialDeptTableQuery.search);
  const [conditions, setConditions] = useState<ActiveFilterCondition[]>(
    initialDeptTableQuery.conditions,
  );
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1; mode: SortMode }>(
    initialDeptTableQuery.sort,
  );
  const lastUrlSigRef = useRef<string>(buildDeptTableQuerySig(initialDeptTableQuery));

  useEffect(() => {
    const parsed = parseDeptTableQuery(locationSearch);
    const sig = buildDeptTableQuerySig(parsed);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setSearch(parsed.search);
    setSort(parsed.sort);
    setConditions(parsed.conditions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedL1Keys, effectivePermissions, locationSearch]);

  useEffect(() => {
    const currentSt = { search, sort, conditions };
    const sig = buildDeptTableQuerySig(currentSt);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    const defaultEnforced = encodeFilterConditionsParam(
      enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'dept-table'),
    );
    const encodedFilters = encodeFilterConditionsParam(conditions);
    setRouteQueryParams(
      {
        q: search.trim() ? search : null,
        sort: sort.key === 'contractTotal' ? null : sort.key,
        dir: sort.dir === -1 ? null : String(sort.dir),
        sortMode: sort.mode === 'hierarchy' ? null : sort.mode,
        filters: encodedFilters === defaultEnforced ? null : encodedFilters,
      },
      { route: 'dept-table' },
    );
  }, [allowedL1Keys, conditions, effectivePermissions, search, setRouteQueryParams, sort]);
  const [collapsedKeys, setCollapsedKeys] = useState<Record<string, boolean>>({});
  const [columnOrder, setColumnOrder] = useState<DeptColId[]>(DEFAULT_COLUMN_ORDER);
  const [visibleColumns, setVisibleColumns] = useState<Record<DeptColId, boolean>>(
    DEFAULT_VISIBLE_COLUMNS,
  );
  const [columnWidths, setColumnWidths] = useState<Record<DeptColId, number>>(() =>
    loadStoredColWidths(DEPT_TABLE_COL_WIDTHS_KEY, DEFAULT_DEPT_COL_WIDTHS),
  );
  const [density, setDensity] = useState<TableDensity>('compact');
  const [showGridlines, setShowGridlines] = useState(false);

  const activeSavedId = activeSavedViewId('dept-table');
  const routeViews = useMemo(
    () => savedViews.filter((v) => v.route === 'dept-table'),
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
        'dept-table',
      ),
      sortKey: normalizeSortKey(activeView?.sortKey),
      sortDir: (activeView?.sortDir ?? -1) as 1 | -1,
      sortMode:
        activeView?.sortMode ??
        inferSortModeForSavedView(activeView?.sortKey, activeView?.sortDir),
      columnOrder: normalizeColumnOrder(activeView?.columnOrder),
      visibleColumns: normalizeVisibleColumns(activeView?.visibleColumns),
      columnWidths: normalizeColumnWidths(activeView?.columnWidths),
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
        'dept-table',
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
          enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'dept-table'),
        );
        setSort({ key: 'contractTotal', dir: -1, mode: 'hierarchy' });
      }
      setCollapsedKeys({});
      setColumnOrder(DEFAULT_COLUMN_ORDER);
      setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
      setColumnWidths(DEFAULT_DEPT_COL_WIDTHS);
      saveStoredColWidths(DEPT_TABLE_COL_WIDTHS_KEY, DEFAULT_DEPT_COL_WIDTHS);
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
          'dept-table',
        ),
      );
    }
    if (!params?.has('sort') && !params?.has('dir') && !params?.has('sortMode')) {
      setSort({
        key: normalizeSortKey(view.sortKey),
        dir: view.sortDir ?? -1,
        mode: view.sortMode ?? inferSortModeForSavedView(view.sortKey, view.sortDir),
      });
    }
    setCollapsedKeys({});
    setColumnOrder(normalizeColumnOrder(view.columnOrder));
    setVisibleColumns(normalizeVisibleColumns(view.visibleColumns));
    setColumnWidths(normalizeColumnWidths(view.columnWidths));
    setDensity(view.density ?? 'compact');
    setShowGridlines(Boolean(view.showGridlines));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedViewApplySeq, activeSavedId, savedViews]);

  const isDirty = useMemo(() => {
    if (search !== viewBaseline.search) return true;
    if (
      sort.key !== viewBaseline.sortKey ||
      sort.dir !== viewBaseline.sortDir ||
      sort.mode !== viewBaseline.sortMode
    ) {
      return true;
    }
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
    search,
    showGridlines,
    sort.dir,
    sort.key,
    sort.mode,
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
        'dept-table',
      ),
    );
    setSort({
      key: viewBaseline.sortKey,
      dir: viewBaseline.sortDir,
      mode: viewBaseline.sortMode,
    });
    setCollapsedKeys({});
    setColumnOrder(viewBaseline.columnOrder);
    setVisibleColumns(viewBaseline.visibleColumns);
    setColumnWidths(viewBaseline.columnWidths);
    saveStoredColWidths(DEPT_TABLE_COL_WIDTHS_KEY, viewBaseline.columnWidths);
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

  const allRows = useMemo(
    () => buildDepartmentTableRows(dataset, pageScopedPermissions, getDepartmentLabel),
    [dataset, getDepartmentLabel, pageScopedPermissions],
  );

  const orgTreeNodes = useMemo(
    () => buildDepartmentOrgTreeNodes(allRows, isZh ? 'zh' : 'en'),
    [allRows, isZh],
  );

  const orgFieldGroup = useMemo<OrgFieldGroupMeta>(
    () => ({
      nodeIdField: 'key',
      labelField: isZh ? 'nameZh' : 'nameEn',
      levelField: 'level',
      parentField: 'parentDeptKey',
      pathField: 'orgPathKeys',
      backingFields: [
        'key',
        'nameZh',
        'nameEn',
        'level',
        'parentDeptKey',
        'parentDeptNameZh',
        'parentDeptNameEn',
      ],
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

  const filterFields = useMemo<FilterFieldDef[]>(() => {
    if (orgTreeNodes.length === 0) return [];
    return [
      {
        id: 'department',
        label: isZh ? '组织' : 'Organization',
        kind: 'org_hierarchy',
        orgFieldGroup,
        orgNodes: orgTreeNodes,
        options: orgTreeNodes.map((n) => ({
          value: n.id,
          label: n.label,
        })),
      },
    ];
  }, [isZh, orgFieldGroup, orgTreeNodes]);

  const SUPPORTED_DEPT_FILTER_FIELDS = useMemo(
    () => new Set(['department', 'org', 'level', 'parentDept']),
    [],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const supportedConditions = conditions.filter((c) =>
      SUPPORTED_DEPT_FILTER_FIELDS.has(c.field),
    );

    return allRows.filter((row) => {
      for (const cond of supportedConditions) {
        if (isOrgFilterOperator(cond.operator)) {
          const matched = evaluateFilterCondition(
            row,
            cond,
            (r) => r.key,
            filterEvalContext,
          );
          if (!matched) return false;
          continue;
        }
        const matched = evaluateFilterCondition(row, cond, (r, field) => {
          if (field === 'level') return String(r.level);
          if (field === 'department' || field === 'parentDept' || field === 'org') {
            if (r.orgPathKeys.length > 0) {
              return [...r.orgPathKeys];
            }
            return r.level === 1
              ? [r.key]
              : [r.key, ...(r.parentDeptKey ? [r.parentDeptKey] : [])];
          }
          return undefined;
        });
        if (!matched) return false;
      }

      if (q) {
        const hay = [
          row.key,
          row.nameZh,
          row.nameEn,
          row.parentDeptNameZh ?? '',
          row.parentDeptNameEn ?? '',
          ...row.orgPathLabelsZh,
          ...row.orgPathLabelsEn,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [SUPPORTED_DEPT_FILTER_FIELDS, allRows, conditions, filterEvalContext, search]);

  const visibleTreeRows = useMemo<VisibleDeptRow[]>(() => {
    if (sort.mode === 'flat') {
      const sorted = [...filteredRows].sort((a, b) =>
        compareDepartmentRows(a, b, sort.key, sort.dir, isZh),
      );
      return sorted.map((row) => ({
        row,
        depth: 0,
        hasChildren: false,
        isExpanded: false,
        showBreadcrumb:
          row.level > 1 &&
          Boolean(
            row.orgPathLabelsZh.length > 1 ||
              row.parentDeptNameZh ||
              row.parentDeptNameEn,
          ),
        isLastChild: false,
      }));
    }

    const presentKeySet = new Set<string>(filteredRows.map((r) => r.key));
    const l1Roots: DepartmentTableRow[] = [];
    const orphanRoots: DepartmentTableRow[] = [];
    const childrenByParent = new Map<string, DepartmentTableRow[]>();

    for (const row of filteredRows) {
      if (row.parentDeptKey && presentKeySet.has(row.parentDeptKey)) {
        const list = childrenByParent.get(row.parentDeptKey);
        if (list) list.push(row);
        else childrenByParent.set(row.parentDeptKey, [row]);
      } else if (row.level === 1) {
        l1Roots.push(row);
      } else {
        orphanRoots.push(row);
      }
    }

    const sortList = (list: DepartmentTableRow[]) =>
      list.sort((a, b) => compareDepartmentRows(a, b, sort.key, sort.dir, isZh));

    sortList(l1Roots);
    sortList(orphanRoots);

    const out: VisibleDeptRow[] = [];
    const visited = new Set<string>();
    const visit = (
      node: DepartmentTableRow,
      depth: number,
      isLastChild: boolean,
      isOrphanRoot: boolean,
    ) => {
      if (visited.has(node.key)) return;
      visited.add(node.key);

      const children = childrenByParent.get(node.key);
      if (children) sortList(children);
      const hasChildren = Boolean(children && children.length > 0);
      const isExpanded = hasChildren && !collapsedKeys[node.key];

      out.push({
        row: node,
        depth,
        hasChildren,
        isExpanded,
        showBreadcrumb:
          isOrphanRoot &&
          Boolean(
            node.orgPathLabelsZh.length > 1 ||
              node.parentDeptNameZh ||
              node.parentDeptNameEn,
          ),
        isLastChild,
      });

      if (isExpanded && children) {
        for (let i = 0; i < children.length; i += 1) {
          visit(children[i]!, depth + 1, i === children.length - 1, false);
        }
      }
    };

    for (const root of l1Roots) {
      visit(root, 0, false, false);
    }
    for (const orphan of orphanRoots) {
      visit(orphan, 0, false, true);
    }

    return out;
  }, [collapsedKeys, filteredRows, isZh, sort.dir, sort.key, sort.mode]);

  // Avoid double-counting ancestor + descendant rows at any depth while still including orphan sub-org rows whose ancestors are absent
  const footerTotals = useMemo(() => {
    const presentKeys = new Set(filteredRows.map((r) => r.key));
    const base = filteredRows.filter((r) => {
      if (r.parentDeptKey && presentKeys.has(r.parentDeptKey)) return false;
      if (r.orgPathKeys.length > 1) {
        const ancestors = r.orgPathKeys.slice(0, -1);
        if (ancestors.some((anc) => presentKeys.has(anc))) return false;
      }
      return true;
    });
    let contractTotal = 0;
    let collected = 0;
    let spend = 0;
    let netCashflow = 0;
    for (const r of base) {
      contractTotal += r.contractTotalCny;
      collected += r.collectedCny;
      spend += r.spendCny;
      netCashflow += r.netCashflowCny;
    }
    return { contractTotal, collected, spend, netCashflow };
  }, [filteredRows]);

  const displayColumns: DisplayColumnItem[] = useMemo(
    () => [
      { id: 'org', label: isZh ? '组织' : 'Organization', primary: true, pinned: true },
      { id: 'projectCount', label: isZh ? '项目数' : 'Projects' },
      { id: 'headcount', label: isZh ? '人数' : 'Headcount' },
      { id: 'contractTotal', label: isZh ? '合同总额' : 'Contract Total' },
      { id: 'budgetTotal', label: isZh ? '预算总额' : 'Budget Total' },
      { id: 'collected', label: isZh ? '已回款' : 'Collected' },
      { id: 'inTransit', label: isZh ? '在途应收' : 'In-Transit AR' },
      { id: 'spend', label: isZh ? '已支出' : 'Spend' },
      { id: 'netCashflow', label: isZh ? '净现金流' : 'Net Cashflow' },
      { id: 'budgetBurnPct', label: isZh ? '预算消耗率' : 'Budget Burn' },
      { id: 'collectionRatePct', label: isZh ? '回款率' : 'Collection Rate' },
    ],
    [isZh],
  );

  const visibleOrderedColumns = useMemo(() => {
    const rest = columnOrder.filter((id) => id !== 'org' && visibleColumns[id]);
    return ['org' as DeptColId, ...rest];
  }, [columnOrder, visibleColumns]);

  const totalTableWidth = useMemo(
    () => visibleOrderedColumns.reduce((sum, id) => sum + columnWidths[id], 0),
    [columnWidths, visibleOrderedColumns],
  );

  const toggleExpand = (deptKey: string) => {
    setCollapsedKeys((prev) => ({
      ...prev,
      [deptKey]: !prev[deptKey],
    }));
  };

  const toggleSort = (key: SortKey) => {
    setSort((prev) => {
      const nextMode: SortMode = key === 'org' ? 'hierarchy' : 'flat';
      if (prev.key === key) {
        return {
          key,
          dir: prev.dir === 1 ? -1 : 1,
          mode: nextMode,
        };
      }
      return {
        key,
        dir: key === 'org' ? 1 : -1,
        mode: nextMode,
      };
    });
  };

  const clearFilters = () => {
    setConditions(
      enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'dept-table'),
    );
    setSearch('');
  };

  const resetDisplay = () => {
    setSort({ key: 'contractTotal', dir: -1, mode: 'hierarchy' });
    setCollapsedKeys({});
    setColumnOrder(DEFAULT_COLUMN_ORDER);
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    setColumnWidths(DEFAULT_DEPT_COL_WIDTHS);
    saveStoredColWidths(DEPT_TABLE_COL_WIDTHS_KEY, DEFAULT_DEPT_COL_WIDTHS);
    setDensity('compact');
    setShowGridlines(false);
  };

  const colResizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      colResizeCleanupRef.current?.();
      colResizeCleanupRef.current = null;
    },
    [],
  );

  const startColResize = (
    colId: DeptColId,
    e: ReactPointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    colResizeCleanupRef.current?.();
    const startX = e.clientX;
    const startWidth = columnWidths[colId];
    const minW = colId === 'org' ? 200 : 84;
    const maxW = colId === 'org' ? 520 : 380;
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
      saveStoredColWidths(DEPT_TABLE_COL_WIDTHS_KEY, latestWidths);
    };

    colResizeCleanupRef.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetColWidth = (
    colId: DeptColId,
    e: ReactMouseEvent<HTMLDivElement>,
  ) => {
    e.stopPropagation();
    const next = { ...columnWidths, [colId]: DEFAULT_DEPT_COL_WIDTHS[colId] };
    setColumnWidths(next);
    saveStoredColWidths(DEPT_TABLE_COL_WIDTHS_KEY, next);
  };

  const handleResizeKeyDown = (
    colId: DeptColId,
    e: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    const minW = colId === 'org' ? 200 : 84;
    const maxW = colId === 'org' ? 520 : 380;
    const step = e.shiftKey ? 32 : 16;
    let nextW: number | null = null;
    if (e.key === 'ArrowRight') {
      nextW = Math.min(maxW, columnWidths[colId] + step);
    } else if (e.key === 'ArrowLeft') {
      nextW = Math.max(minW, columnWidths[colId] - step);
    } else if (e.key === 'Home') {
      nextW = DEFAULT_DEPT_COL_WIDTHS[colId];
    }
    if (nextW === null) return;
    e.preventDefault();
    e.stopPropagation();
    const next = { ...columnWidths, [colId]: nextW };
    setColumnWidths(next);
    saveStoredColWidths(DEPT_TABLE_COL_WIDTHS_KEY, next);
  };

  const renderResizeHandle = (colId: DeptColId) => {
    const minW = colId === 'org' ? 200 : 84;
    const maxW = colId === 'org' ? 520 : 380;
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
    colId: DeptColId,
    sortKey: SortKey,
    label: string,
    opts?: { sticky?: boolean; alignEnd?: boolean },
  ) => (
    <th
      key={colId}
      scope="col"
      className={opts?.sticky ? styles.stickyCol : undefined}
      data-col-id={colId}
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

  const renderColumnHeader = (colId: DeptColId) => {
    switch (colId) {
      case 'org':
        return renderSortableHeader(colId, 'org', isZh ? '组织' : 'Organization', {
          sticky: true,
        });
      case 'projectCount':
        return renderSortableHeader(
          colId,
          'projectCount',
          isZh ? '项目数' : 'Projects',
          { alignEnd: true },
        );
      case 'headcount':
        return renderSortableHeader(colId, 'headcount', isZh ? '人数' : 'Headcount', {
          alignEnd: true,
        });
      case 'contractTotal':
        return renderSortableHeader(
          colId,
          'contractTotal',
          isZh ? '合同总额' : 'Contract Total',
          { alignEnd: true },
        );
      case 'budgetTotal':
        return renderSortableHeader(
          colId,
          'budgetTotal',
          isZh ? '预算总额' : 'Budget Total',
          { alignEnd: true },
        );
      case 'collected':
        return renderSortableHeader(colId, 'collected', isZh ? '已回款' : 'Collected', {
          alignEnd: true,
        });
      case 'inTransit':
        return renderSortableHeader(
          colId,
          'inTransit',
          isZh ? '在途应收' : 'In-Transit AR',
          { alignEnd: true },
        );
      case 'spend':
        return renderSortableHeader(colId, 'spend', isZh ? '已支出' : 'Spend', {
          alignEnd: true,
        });
      case 'netCashflow':
        return renderSortableHeader(
          colId,
          'netCashflow',
          isZh ? '净现金流' : 'Net Cashflow',
          { alignEnd: true },
        );
      case 'budgetBurnPct':
        return renderSortableHeader(
          colId,
          'budgetBurnPct',
          isZh ? '预算消耗率' : 'Budget Burn',
          { alignEnd: true },
        );
      case 'collectionRatePct':
        return renderSortableHeader(
          colId,
          'collectionRatePct',
          isZh ? '回款率' : 'Collection Rate',
          { alignEnd: true },
        );
    }
  };

  const renderColumnCell = (entry: VisibleDeptRow, colId: DeptColId) => {
    const { row, depth, hasChildren, isExpanded, showBreadcrumb, isLastChild } = entry;
    const displayName = isZh ? row.nameZh : row.nameEn;
    const pathLabels = isZh ? row.orgPathLabelsZh : row.orgPathLabelsEn;
    const ancestorBreadcrumb =
      pathLabels.length > 1
        ? pathLabels.slice(0, -1).join(' / ')
        : isZh
          ? row.parentDeptNameZh
          : row.parentDeptNameEn;
    const fullOrgLabel =
      showBreadcrumb && ancestorBreadcrumb
        ? `${ancestorBreadcrumb} / ${displayName}`
        : displayName;

    switch (colId) {
      case 'org': {
        const favorited = isDepartmentFavorited(row.key);
        return (
          <td key={colId} className={styles.stickyCol}>
            <div
              className={styles.orgCellInner}
              data-level={row.level}
              data-tree-depth={depth}
              data-tree-mode={sort.mode}
              style={
                sort.mode === 'hierarchy' && depth > 1
                  ? { paddingLeft: `${(depth - 1) * 18}px` }
                  : undefined
              }
            >
              {sort.mode === 'hierarchy' && depth > 0 ? (
                <span
                  className={styles.treeChildGuide}
                  data-last-child={isLastChild ? 'true' : undefined}
                  aria-hidden="true"
                />
              ) : null}
              {sort.mode === 'hierarchy' && hasChildren ? (
                <button
                  type="button"
                  className={styles.treeToggleBtn}
                  data-testid={`dept-tree-toggle-${row.key}`}
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded
                      ? isZh
                        ? `折叠 ${displayName}`
                        : `Collapse ${displayName}`
                      : isZh
                        ? `展开 ${displayName}`
                        : `Expand ${displayName}`
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(row.key);
                  }}
                >
                  {isExpanded ? (
                    <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
                  )}
                </button>
              ) : sort.mode === 'hierarchy' && depth === 0 && !showBreadcrumb ? (
                <span className={styles.treeToggleSpacer} aria-hidden="true" />
              ) : null}

              <div className={styles.orgLabelWrap}>
                {showBreadcrumb && ancestorBreadcrumb ? (
                  <span
                    className={styles.orgBreadcrumb}
                    data-testid={`dept-org-breadcrumb-${row.key}`}
                    title={maskTooltip(fullOrgLabel)}
                  >
                    <span className={styles.orgBreadcrumbParent}>{ancestorBreadcrumb}</span>
                    <span className={styles.orgBreadcrumbSep} aria-hidden="true">
                      /
                    </span>
                  </span>
                ) : null}
                <EntityRelationValue
                  entityType="department"
                  entityId={row.key}
                  label={displayName}
                  title={maskTooltip(fullOrgLabel)}
                  sourceContext="dept-table"
                  as="link"
                  className={styles.deptLink}
                  dataAttributes={{ level: row.level }}
                />
              </div>

              <button
                type="button"
                className={styles.rowStarBtn}
                data-testid={`dept-row-star-${row.key}`}
                data-favorited={favorited ? 'true' : undefined}
                aria-pressed={favorited}
                aria-label={
                  favorited
                    ? `${t.favorites.removeDepartment}: ${maskTooltip(displayName)}`
                    : `${t.favorites.addDepartment}: ${maskTooltip(displayName)}`
                }
                title={favorited ? t.favorites.removeDepartment : t.favorites.addDepartment}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavoriteDepartment({
                    key: row.key,
                    name: row.nameZh,
                    nameEn: row.nameEn,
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
      case 'projectCount':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {row.projectCount}
          </td>
        );
      case 'headcount':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {row.headcount}
          </td>
        );
      case 'contractTotal':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.contractTotalCny} />
          </td>
        );
      case 'budgetTotal':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            {row.budgetTotalCny > 0 ? (
              <Money value={row.budgetTotalCny} />
            ) : (
              <span className={styles.mutedDash}>—</span>
            )}
          </td>
        );
      case 'collected':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.collectedCny} />
          </td>
        );
      case 'inTransit':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.inTransitCny} />
          </td>
        );
      case 'spend':
        return (
          <td key={colId} data-align="end" className={styles.numCell}>
            <Money value={row.spendCny} />
          </td>
        );
      case 'netCashflow': {
        const netTone =
          row.netCashflowCny > 0
            ? 'success'
            : row.netCashflowCny < 0
              ? 'danger'
              : undefined;
        return (
          <td
            key={colId}
            data-align="end"
            className={styles.pctCell}
            data-tone={netTone}
          >
            <Money value={row.netCashflowCny} signed />
          </td>
        );
      }
      case 'budgetBurnPct': {
        if (row.budgetBurnPct === null) {
          return (
            <td key={colId} data-align="end" className={styles.mutedDash}>
              —
            </td>
          );
        }
        const burnTone =
          row.budgetBurnPct > 100
            ? 'danger'
            : row.budgetBurnPct >= 85
              ? 'warning'
              : undefined;
        return (
          <td
            key={colId}
            data-align="end"
            className={styles.pctCell}
            data-tone={burnTone}
          >
            {row.budgetBurnPct.toFixed(1)}%
          </td>
        );
      }
      case 'collectionRatePct': {
        if (row.collectionRatePct === null) {
          return (
            <td key={colId} data-align="end" className={styles.mutedDash}>
              —
            </td>
          );
        }
        const rateTone = row.collectionRatePct >= 80 ? 'success' : undefined;
        return (
          <td
            key={colId}
            data-align="end"
            className={styles.pctCell}
            data-tone={rateTone}
          >
            {row.collectionRatePct.toFixed(1)}%
          </td>
        );
      }
    }
  };

  const displayMenuNode = (
    <DisplayMenu
      sortOptions={[
        { value: 'org', label: isZh ? '组织' : 'Organization' },
        { value: 'contractTotal', label: isZh ? '合同总额' : 'Contract Total' },
        { value: 'budgetTotal', label: isZh ? '预算总额' : 'Budget Total' },
        { value: 'collected', label: isZh ? '已回款' : 'Collected' },
        { value: 'spend', label: isZh ? '已支出' : 'Spend' },
        { value: 'netCashflow', label: isZh ? '净现金流' : 'Net Cashflow' },
        { value: 'inTransit', label: isZh ? '在途应收' : 'In-Transit AR' },
        { value: 'projectCount', label: isZh ? '项目数' : 'Projects' },
        { value: 'headcount', label: isZh ? '人数' : 'Headcount' },
        { value: 'budgetBurnPct', label: isZh ? '预算消耗率' : 'Budget Burn' },
        { value: 'collectionRatePct', label: isZh ? '回款率' : 'Collection Rate' },
      ]}
      sortBy={sort.key}
      sortDirection={sort.dir === 1 ? 'asc' : 'desc'}
      onSortByChange={(next) => {
        const nextKey = next as SortKey;
        setSort((prev) => ({
          ...prev,
          key: nextKey,
          mode: nextKey === 'org' ? 'hierarchy' : 'flat',
        }));
      }}
      onSortDirectionChange={(dir) =>
        setSort((prev) => ({ ...prev, dir: dir === 'asc' ? 1 : -1 }))
      }
      columns={displayColumns}
      columnOrder={columnOrder}
      visibleColumns={visibleColumns}
      onColumnOrderChange={(nextOrder) =>
        setColumnOrder(nextOrder as DeptColId[])
      }
      onColumnVisibilityChange={(colId, visible) =>
        setVisibleColumns((prev) => ({
          ...prev,
          [colId as DeptColId]: colId === 'org' ? true : visible,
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
    <div className={styles.page} data-testid="dept-table-page">
      <FilterBar
        flush
        search={{
          value: search,
          onChange: setSearch,
          placeholder: isZh ? '搜索组织名称' : 'Search organization',
          ariaLabel: isZh ? '搜索组织' : 'Search organizations',
        }}
        fields={filterFields}
        conditions={conditions}
        onConditionsChange={(next) =>
          setConditions(
            enforceRequiredDeptConditions(next, allowedL1Keys, effectivePermissions, 'dept-table'),
          )
        }
        saveView={{
          isDirty,
          onReset: handleResetView,
          onSave: (name) =>
            saveCustomView({
              route: 'dept-table',
              name,
              search,
              conditions,
              sortKey: sort.key,
              sortDir: sort.dir,
              sortMode: sort.mode,
              visibleColumns,
              columnOrder,
              columnWidths,
              density,
              showGridlines,
            }),
          activeCustomViewName,
          existingCustomNames,
          builtInNames,
          defaultName: isZh ? '自定义组织视图' : 'Custom Organization View',
        }}
        right={displayMenuNode}
      />

      {visibleTreeRows.length === 0 ? (
        <div className={styles.emptyWrap}>
          <EmptyState
            icon={<Building2 size={20} strokeWidth={1.75} />}
            title={isZh ? '无匹配组织' : 'No organizations match'}
            action={
              search.trim() !== '' ||
              normalizeConditions(conditions) !==
                normalizeConditions(
                  enforceRequiredDeptConditions(
                    [],
                    allowedL1Keys,
                    effectivePermissions,
                    'dept-table',
                  ),
                ) ? (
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
              data-tree-mode={sort.mode}
              data-testid="dept-table-grid"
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
                {visibleTreeRows.map((entry) => {
                  const { row, depth } = entry;
                  return (
                    <tr
                      key={row.key}
                      className={styles.tableRow}
                      data-testid="dept-table-row"
                      data-dept-key={row.key}
                      data-org-level={row.level}
                      data-tree-depth={depth}
                      data-parent-key={row.parentDeptKey ?? undefined}
                      tabIndex={0}
                      onClick={(e) => {
                        navigateViaEntityRelation(
                          relationResolver,
                          {
                            entityType: 'department',
                            entityId: row.key,
                            displayLabel: row.nameZh,
                            sourceContext: 'dept-table',
                          },
                          e,
                        );
                      }}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          navigateViaEntityRelation(relationResolver, {
                            entityType: 'department',
                            entityId: row.key,
                            displayLabel: row.nameZh,
                            sourceContext: 'dept-table',
                          });
                        }
                      }}
                    >
                      {visibleOrderedColumns.map((colId) =>
                        renderColumnCell(entry, colId),
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollArea>

          <div className={styles.tableFooterBar}>
            <span className={styles.tableFooterCount}>
              {filteredRows.length} {isZh ? '个组织单元' : 'organization units'}
            </span>
            <div className={styles.tableFooterMetrics}>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '合同总额' : 'Contract'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={footerTotals.contractTotal} />
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '已回款' : 'Collected'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={footerTotals.collected} />
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '已支出' : 'Spend'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={footerTotals.spend} />
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '净现金流' : 'Net Cashflow'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={footerTotals.netCashflow} signed />
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
