import type { SavedViewRecord } from '@local-bi/contracts';
import type { UpsertSavedViewBody } from '@local-bi/analytics-core';
import type { ActiveFilterCondition } from '@local-bi/ui-kit/filters';
import type { TableDensity } from '../components/workbench/DisplayMenu.tsx';
import {
  resolvePivotViewUserKey,
  sanitizeFilterConditions,
  type StorageLike,
} from './pivot-views-store.ts';

export type ClientsTableSortKey =
  | 'clientName'
  | 'org'
  | 'accountManager'
  | 'region'
  | 'totalProjectCount'
  | 'activeProjectCount'
  | 'contractTotalCny'
  | 'collectedCny'
  | 'collectionRatePct'
  | 'arCny'
  | 'inTransitCny'
  | 'riskStatus';

export type ClientsTableGroupByKey =
  | 'none'
  | 'org'
  | 'accountManager'
  | 'region'
  | 'riskStatus';

export type ClientsTableColId =
  | 'clientName'
  | 'org'
  | 'accountManager'
  | 'region'
  | 'totalProjectCount'
  | 'activeProjectCount'
  | 'contractTotalCny'
  | 'collectedCny'
  | 'collectionRatePct'
  | 'arCny'
  | 'inTransitCny'
  | 'riskStatus';

export const DEFAULT_CLIENTS_COLUMN_ORDER: readonly ClientsTableColId[] = [
  'clientName',
  'org',
  'accountManager',
  'region',
  'activeProjectCount',
  'totalProjectCount',
  'contractTotalCny',
  'collectedCny',
  'collectionRatePct',
  'inTransitCny',
  'arCny',
  'riskStatus',
];

export const DEFAULT_CLIENTS_VISIBLE_COLUMNS: Readonly<Record<ClientsTableColId, boolean>> = {
  clientName: true,
  org: true,
  accountManager: true,
  region: true,
  activeProjectCount: true,
  totalProjectCount: true,
  contractTotalCny: true,
  collectedCny: true,
  collectionRatePct: true,
  inTransitCny: true,
  arCny: true,
  riskStatus: true,
};

export interface ClientsTableViewConfig {
  readonly search: string;
  readonly conditions: ActiveFilterCondition[];
  readonly groupBy: ClientsTableGroupByKey;
  readonly sortKey: ClientsTableSortKey;
  readonly sortDir: 1 | -1;
  readonly columnOrder: ClientsTableColId[];
  readonly visibleColumns: Record<ClientsTableColId, boolean>;
  readonly density: TableDensity;
  readonly showGridlines: boolean;
}

export interface ClientsBuiltInView {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly isBuiltIn: true;
  readonly config: ClientsTableViewConfig;
}

export interface ClientsCustomView {
  readonly id: string;
  readonly name: string;
  readonly isBuiltIn: false;
  readonly config: ClientsTableViewConfig;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const CLIENTS_SAVED_VIEW_SCOPE = 'clients';
export const CLIENTS_VIEWS_STORAGE_PREFIX = 'novapulse-bi:clients-views-v1';
export const DEFAULT_CLIENTS_BUILTIN_VIEW_ID = 'clients-all';

const VALID_SORT_KEYS = new Set<string>([
  'clientName',
  'org',
  'accountManager',
  'region',
  'totalProjectCount',
  'activeProjectCount',
  'contractTotalCny',
  'collectedCny',
  'collectionRatePct',
  'arCny',
  'inTransitCny',
  'riskStatus',
]);

const VALID_GROUP_BY_KEYS = new Set<string>([
  'none',
  'org',
  'accountManager',
  'region',
  'riskStatus',
]);

const VALID_COL_IDS = new Set<string>(DEFAULT_CLIENTS_COLUMN_ORDER);

const VALID_DENSITIES = new Set<string>(['compact', 'standard', 'comfortable']);

export function normalizeClientsSortKey(raw?: string | null): ClientsTableSortKey {
  if (!raw) return 'contractTotalCny';
  if (raw === 'department') return 'org';
  return VALID_SORT_KEYS.has(raw) ? (raw as ClientsTableSortKey) : 'contractTotalCny';
}

export function normalizeClientsGroupBy(raw?: string | null): ClientsTableGroupByKey {
  if (!raw) return 'none';
  if (raw === 'department') return 'org';
  return VALID_GROUP_BY_KEYS.has(raw) ? (raw as ClientsTableGroupByKey) : 'none';
}

export function normalizeClientsColumnOrder(order?: readonly string[]): ClientsTableColId[] {
  if (!order?.length) return [...DEFAULT_CLIENTS_COLUMN_ORDER];
  const restored: ClientsTableColId[] = [];
  for (const id of order) {
    if (VALID_COL_IDS.has(id) && !restored.includes(id as ClientsTableColId)) {
      restored.push(id as ClientsTableColId);
    }
  }
  for (const col of DEFAULT_CLIENTS_COLUMN_ORDER) {
    if (!restored.includes(col)) restored.push(col);
  }
  return restored;
}

export function normalizeClientsVisibleColumns(
  raw?: Record<string, boolean>,
): Record<ClientsTableColId, boolean> {
  if (!raw) return { ...DEFAULT_CLIENTS_VISIBLE_COLUMNS };
  const next: Record<ClientsTableColId, boolean> = { ...DEFAULT_CLIENTS_VISIBLE_COLUMNS };
  for (const col of DEFAULT_CLIENTS_COLUMN_ORDER) {
    if (col === 'clientName') {
      next.clientName = true;
    } else if (typeof raw[col] === 'boolean') {
      next[col] = raw[col]!;
    }
  }
  return next;
}

export function createDefaultClientsViewConfig(): ClientsTableViewConfig {
  return {
    search: '',
    conditions: [],
    groupBy: 'none',
    sortKey: 'contractTotalCny',
    sortDir: -1,
    columnOrder: [...DEFAULT_CLIENTS_COLUMN_ORDER],
    visibleColumns: { ...DEFAULT_CLIENTS_VISIBLE_COLUMNS },
    density: 'compact',
    showGridlines: false,
  };
}

export const CLIENTS_BUILTIN_VIEWS: readonly ClientsBuiltInView[] = [
  {
    id: DEFAULT_CLIENTS_BUILTIN_VIEW_ID,
    nameZh: '全部客户',
    nameEn: 'All Clients',
    isBuiltIn: true,
    config: createDefaultClientsViewConfig(),
  },
  {
    id: 'clients-at-risk',
    nameZh: '风险关注',
    nameEn: 'At-Risk',
    isBuiltIn: true,
    config: {
      ...createDefaultClientsViewConfig(),
      conditions: [{ field: 'riskStatus', operator: 'in', values: ['high', 'watch'] }],
      sortKey: 'arCny',
      sortDir: -1,
    },
  },
  {
    id: 'clients-in-transit',
    nameZh: '在途回款',
    nameEn: 'In-Transit AR',
    isBuiltIn: true,
    config: {
      ...createDefaultClientsViewConfig(),
      conditions: [{ field: 'inTransitStatus', operator: 'in', values: ['has_in_transit'] }],
      sortKey: 'inTransitCny',
      sortDir: -1,
    },
  },
];

const BUILTIN_ID_SET = new Set<string>(CLIENTS_BUILTIN_VIEWS.map((v) => v.id));

export function isBuiltInClientsViewId(viewId: string): boolean {
  return BUILTIN_ID_SET.has(viewId);
}

export const resolveClientsViewUserKey = resolvePivotViewUserKey;

export function getClientsViewsStorageKey(userKey: string): string {
  const normalized = (typeof userKey === 'string' ? userKey.trim() : '') || 'anonymous';
  return `${CLIENTS_VIEWS_STORAGE_PREFIX}:${normalized}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function cloneClientsViewConfig(config: ClientsTableViewConfig): ClientsTableViewConfig {
  return {
    search: config.search,
    conditions: (sanitizeFilterConditions(config.conditions) ?? []).map((c) => ({
      field: c.field,
      operator: c.operator,
      values: [...c.values],
    })),
    groupBy: normalizeClientsGroupBy(config.groupBy),
    sortKey: normalizeClientsSortKey(config.sortKey),
    sortDir: config.sortDir === 1 ? 1 : -1,
    columnOrder: normalizeClientsColumnOrder(config.columnOrder),
    visibleColumns: normalizeClientsVisibleColumns(config.visibleColumns),
    density: VALID_DENSITIES.has(config.density) ? config.density : 'compact',
    showGridlines: Boolean(config.showGridlines),
  };
}

export function parseClientsViewConfig(raw: unknown): ClientsTableViewConfig | null {
  if (!isPlainObject(raw)) return null;
  const conditions = raw.conditions !== undefined ? sanitizeFilterConditions(raw.conditions) : [];
  if (conditions === undefined) return null;

  const rawVisible = isPlainObject(raw.visibleColumns)
    ? Object.fromEntries(
        Object.entries(raw.visibleColumns).filter(
          ([k, v]) => VALID_COL_IDS.has(k) && typeof v === 'boolean',
        ),
      ) as Record<string, boolean>
    : undefined;

  const rawOrder = Array.isArray(raw.columnOrder)
    ? raw.columnOrder.filter((item): item is string => typeof item === 'string')
    : undefined;

  return {
    search: typeof raw.search === 'string' ? raw.search : '',
    conditions,
    groupBy: normalizeClientsGroupBy(typeof raw.groupBy === 'string' ? raw.groupBy : undefined),
    sortKey: normalizeClientsSortKey(typeof raw.sortKey === 'string' ? raw.sortKey : undefined),
    sortDir: raw.sortDir === 1 ? 1 : -1,
    columnOrder: normalizeClientsColumnOrder(rawOrder),
    visibleColumns: normalizeClientsVisibleColumns(rawVisible),
    density:
      typeof raw.density === 'string' && VALID_DENSITIES.has(raw.density)
        ? (raw.density as TableDensity)
        : 'compact',
    showGridlines: Boolean(raw.showGridlines),
  };
}

export function generateCustomClientsViewId(existingIds: ReadonlySet<string>): string {
  const ts = Date.now();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let randomHex: string;
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      randomHex = buf[0]!.toString(16).padStart(8, '0');
    } else {
      randomHex = Math.floor(Math.random() * 0x100000000)
        .toString(16)
        .padStart(8, '0');
    }
    const candidate = `cv_${ts}_${randomHex}`;
    if (!existingIds.has(candidate) && !isBuiltInClientsViewId(candidate)) {
      return candidate;
    }
  }
  return `cv_${ts}_${Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')}`;
}

export function clientsCustomViewToSavedViewPayload(
  view: Pick<ClientsCustomView, 'name' | 'config'>,
  orderIndex?: number,
): UpsertSavedViewBody {
  return {
    scope: CLIENTS_SAVED_VIEW_SCOPE,
    name: view.name.trim(),
    config: cloneClientsViewConfig(view.config) as unknown as Record<string, unknown>,
    ...(orderIndex !== undefined ? { orderIndex } : {}),
  };
}

export function savedViewRecordToClientsCustomView(
  record: SavedViewRecord,
): ClientsCustomView | null {
  if (!record || record.scope !== CLIENTS_SAVED_VIEW_SCOPE) return null;
  if (typeof record.id !== 'string' || !record.id.trim() || isBuiltInClientsViewId(record.id)) {
    return null;
  }
  if (typeof record.name !== 'string' || !record.name.trim()) return null;
  const config = parseClientsViewConfig(record.config);
  if (!config) return null;
  const fallbackTs = new Date(0).toISOString();
  return {
    id: record.id,
    name: record.name.trim(),
    isBuiltIn: false,
    config,
    createdAt: record.createdAt || fallbackTs,
    updatedAt: record.updatedAt || record.createdAt || fallbackTs,
  };
}

export function loadLocalClientsViews(
  userKey: string,
  storage?: StorageLike | null,
): ClientsCustomView[] {
  const resolved = resolveStorage(storage);
  if (!resolved) return [];
  let raw: string | null = null;
  try {
    raw = resolved.getItem(getClientsViewsStorageKey(userKey));
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const result: ClientsCustomView[] = [];
  const seen = new Set<string>();
  const fallbackTs = new Date(0).toISOString();
  for (const item of parsed) {
    if (!isPlainObject(item)) continue;
    if (typeof item.id !== 'string' || !item.id.trim() || isBuiltInClientsViewId(item.id)) continue;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    const config = parseClientsViewConfig(item.config);
    if (!config || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push({
      id: item.id,
      name: item.name.trim(),
      isBuiltIn: false,
      config,
      createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : fallbackTs,
      updatedAt: typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : fallbackTs,
    });
  }
  return result;
}

export function saveLocalClientsViews(
  userKey: string,
  views: readonly ClientsCustomView[],
  storage?: StorageLike | null,
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) return;
  try {
    resolved.setItem(getClientsViewsStorageKey(userKey), JSON.stringify(views));
  } catch {}
}

export function clearLocalClientsViews(
  userKey: string,
  storage?: StorageLike | null,
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) return;
  try {
    resolved.removeItem(getClientsViewsStorageKey(userKey));
  } catch {}
}
