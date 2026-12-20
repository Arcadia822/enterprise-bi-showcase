import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import aiChatDefaultHandler, {
  createAiChatHandler,
  createSlidingWindowRateLimiter,
  normalizeServerBaseUrl,
  normalizeUpstreamChatPayload,
  resolveServerAiConfig,
  sanitizeUpstreamError,
} from '../api/ai/chat.ts';
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  WORLD_LAND_PATHS,
  buildArcPath,
  projectLonLat,
} from '../packages/ui-kit/src/arc/blocks/office-map/world-paths.ts';
import {
  SHOWCASE_ANCHOR_DATE,
  computeShowcaseDeltaDays,
  computeShowcaseDeltaMonths,
  shiftIsoDate,
  shiftIsoDateCalendarAligned,
  shiftIsoMonth,
  shiftIsoTimestamp,
  shiftLakehouseRowDates,
  unshiftSearchDslDates,
} from '../domains/novapulse/web/showcase/date-shift.ts';
import {
  buildAuthorizedBootstrapDataset,
  unpackShowcaseBootstrap,
  type ShowcaseBootstrapBundle,
} from '../domains/novapulse/web/showcase/bootstrap-loader.ts';
import {
  ShowcaseSandboxEngine,
  type ShowcaseDirectoryFile,
  type ShowcaseManifestFile,
} from '../domains/novapulse/web/showcase/sandbox-store.ts';
import {
  executeShowcaseMcpTool,
  listAuthorizedMcpTools,
} from '../domains/novapulse/web/showcase/mcp-tool-runner.ts';
import {
  buildPeopleTableRows,
  resolvePrimaryPersonRole,
} from '../domains/novapulse/web/data/people-table-selector.ts';
import {
  getGlobalOverviewSnapshot,
  getMonthOverviewSnapshot,
  getMonthsForTimeRange,
  getPersonDetail,
  getTodayOverviewSnapshot,
} from '../domains/novapulse/web/data/selectors.ts';
import { buildOfficeMapHubs } from '../domains/novapulse/web/data/office-map-data.ts';
import { resolveEmployeeAvatarPath } from '../domains/novapulse/web/components/workbench/AvatarUrl.ts';
import {
  formatMilestoneStatusTransition,
  resolveMilestoneStatusTransition,
} from '../domains/novapulse/web/pages/activities-descriptors.ts';
import { resolveAiFeaturesEnabled } from '../domains/novapulse/web/config/feature-flags.ts';
import { NOVAPULSE_ANALYTICS_VIEWS, NOVAPULSE_VIEW_SCHEMAS } from '../domains/novapulse/web/analytics/novapulse-schemas.ts';
import {
  MAX_AI_TOOL_ROUNDS,
  buildCleanConversationHistory,
  executeAgenticChatTurn,
  formatAiProxyError,
  serializeToolResultForLlm,
} from '../domains/novapulse/web/components/workbench/AiAssistantPanel.tsx';
import type { DirectoryUserItem, RoleId } from '../domains/novapulse/web/data/types.ts';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const SHOWCASE_DATA_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'showcase-data');

function loadFixtures() {
  const directory = JSON.parse(
    fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'directory.json'), 'utf8'),
  ) as ShowcaseDirectoryFile;
  const directoryUsers: DirectoryUserItem[] = directory.users.map((u) => ({
    ...u,
    name: u.name ?? u.displayName,
    departmentPath: u.departmentPath ?? [],
  }));
  const manifest = JSON.parse(
    fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'manifest.json'), 'utf8'),
  ) as ShowcaseManifestFile;
  const rawBootstrap = JSON.parse(
    fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'bootstrap.json'), 'utf8'),
  ) as ShowcaseBootstrapBundle;
  const bootstrap = unpackShowcaseBootstrap(rawBootstrap);
  return { directory, directoryUsers, manifest, rawBootstrap, bootstrap };
}

function createSeededEngine() {
  const { directory, manifest } = loadFixtures();
  const engine = new ShowcaseSandboxEngine(async () => new Response('', { status: 404 }));
  engine.seedStaticData(directory, manifest);
  return engine;
}

describe('CBI-139: Dynamic Today Date Shifting & Instant Bootstrap Hydration', () => {
  test('computes delta days/months and shifts dates, months, and timestamps across year & leap boundaries', () => {
    const anchor = '2026-12-17';
    // Shift forward into 2028 leap year (2028-02-29)
    const leapNow = new Date(2028, 1, 29, 12, 0, 0);
    const deltaDays = computeShowcaseDeltaDays(anchor, leapNow);
    const deltaMonths = computeShowcaseDeltaMonths(anchor, leapNow);
    expect(deltaDays).toBeGreaterThan(400);
    expect(deltaMonths).toBe(14);
    expect(shiftIsoDate(anchor, deltaDays)).toBe('2028-02-29');
    expect(shiftIsoDateCalendarAligned(anchor, deltaDays, anchor, deltaMonths)).toBe('2028-02-29');
    expect(shiftIsoMonth('2026-12', deltaMonths)).toBe('2028-02');
    expect(shiftIsoTimestamp('2026-12-17T08:30:00Z', deltaDays)).toBe('2028-02-29T08:30:00.000Z');

    // Shift backwards
    const pastNow = new Date(2026, 5, 10, 9, 0, 0);
    const backDelta = computeShowcaseDeltaDays(anchor, pastNow);
    expect(backDelta).toBeLessThan(0);
    expect(shiftIsoDate(anchor, backDelta)).toBe('2026-06-10');

    // Calendar-aligned row shifting keeps biz_month aligned with cubes and preserves future due_date offsets
    const row = shiftLakehouseRowDates(
      {
        biz_date: '2026-12-17',
        biz_month: '2026-12',
        due_date: '2026-12-20',
        amount: 1000,
      },
      deltaDays,
      deltaMonths,
      anchor,
    );
    expect(row.biz_date).toBe('2028-02-29');
    expect(row.biz_month).toBe('2028-02');
    expect(row.due_date).toBe('2028-03-03');
    expect(row.amount).toBe(1000);

    // Reverse search DSL shifting restores anchor dates and months for DuckDB queries
    expect(unshiftSearchDslDates('date:2028-02-29 month:2028-02', deltaDays, anchor, deltaMonths)).toBe(
      'date:2026-12-17 month:2026-12',
    );
  });

  test('reconciles monthlyCube, dailySeries, YTD overview, and OfficeMap across month/year boundaries (2026-12-31 & 2027-01-02)', () => {
    const { bootstrap, directoryUsers } = loadFixtures();
    const engine = createSeededEngine();
    engine.switchPersona('np_u01');
    const eff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());

    for (const simulatedNow of [
      new Date(2026, 11, 31, 10, 0, 0), // 2026-12-31 (month end, deltaMonths=0)
      new Date(2027, 0, 2, 10, 0, 0),   // 2027-01-02 (new year boundary, deltaMonths=+1)
      new Date(2027, 4, 15, 10, 0, 0),  // 2027-05-15 (mid-year)
    ]) {
      const { dataset } = buildAuthorizedBootstrapDataset({
        bootstrap,
        effectivePermissions: eff,
        taxonomy: engine.buildTaxonomyManifest(simulatedNow),
        now: simulatedNow,
      });

      const expectedIso = `${simulatedNow.getFullYear()}-${String(simulatedNow.getMonth() + 1).padStart(2, '0')}-${String(simulatedNow.getDate()).padStart(2, '0')}`;
      expect(dataset.meta.latestBusinessDay).toBe(expectedIso);
      expect(dataset.meta.currentMonth).toBe(expectedIso.slice(0, 7));
      // Strictly 12 shifted months — never 13 partial months
      expect(dataset.meta.availableMonths.length).toBe(12);

      // Month Overview cube inflow must match daily series sum exactly
      const monthSnap = getMonthOverviewSnapshot({
        departmentKey: 'all',
        role: 'ops_admin',
        includePeriodExpense: false,
        locale: 'zh',
        dataset,
      });
      const dailyInflowSum = monthSnap.dailySeries.reduce((sum, pt) => sum + pt.inflowCny, 0);
      expect(Math.abs(monthSnap.inflowCny - dailyInflowSum)).toBeLessThan(1);

      // Year Overview KPI actual collection must reconcile with OfficeMap hub actual collection
      const ytdMonths = getMonthsForTimeRange('ytd', dataset);
      expect(ytdMonths.length).toBeGreaterThanOrEqual(3);
      const globalSnap = getGlobalOverviewSnapshot({
        departmentKey: 'all',
        role: 'ops_admin',
        includePeriodExpense: false,
        locale: 'zh',
        dataset,
      });
      const yearHubs = buildOfficeMapHubs(dataset, {
        mode: 'year',
        months: ytdMonths,
        effectivePermissions: eff,
        directoryUsers,
      });
      const mapCollectionSum = yearHubs.reduce((sum, h) => sum + h.collectionCny, 0);
      expect(Math.abs(globalSnap.ytdCollectionCny - mapCollectionSum)).toBeLessThan(1);
    }

    // Verify EXP_OFFICE_AMORT maps to category_key='office_amort' in dailyCashflowSummary
    // and PM persona (np_u03, labor_cost denied) reconciles Today & Month outflow KPIs with ledger rows
    const officeAmortSummaryRows = bootstrap.dailyCashflowSummary.filter(
      (r) => r.category_key === 'office_amort',
    );
    expect(officeAmortSummaryRows.length).toBeGreaterThanOrEqual(50);

    engine.switchPersona('np_u03');
    const pmEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    const { dataset: pmDataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: pmEff,
      taxonomy: engine.buildTaxonomyManifest(),
    });
    const pmToday = getTodayOverviewSnapshot({
      departmentKey: 'all',
      role: 'dept_head',
      includePeriodExpense: false,
      locale: 'zh',
      dataset: pmDataset,
    });
    const pmTodayOutflowLedgerSum = pmToday.outflowRecords.reduce((s, r) => s + r.amountCny, 0);
    expect(Math.abs(pmToday.outflowCny - pmTodayOutflowLedgerSum)).toBeLessThan(1);

    const pmMonth = getMonthOverviewSnapshot({
      departmentKey: 'all',
      role: 'dept_head',
      includePeriodExpense: false,
      locale: 'zh',
      dataset: pmDataset,
    });
    const pmMonthSpendMixSum = pmMonth.spendMix.reduce((s, m) => s + m.amountCny, 0);
    expect(Math.abs(pmMonth.outflowCny - pmMonthSpendMixSum)).toBeLessThan(1);
  });
});

describe('CBI-139: Single Primary Role, Department Peers & Avatar Paths', () => {
  test('normalizes every employee to strictly one primary role (preserving staff roles) and deterministic WebP avatar path', () => {
    expect(resolvePrimaryPersonRole({ isPm: true, isAm: true, isRd: false })).toBe('delivery_pm');
    expect(resolvePrimaryPersonRole({ isPm: false, isAm: true, isRd: true })).toBe('account_manager');
    expect(resolvePrimaryPersonRole({ isPm: false, isAm: false, isRd: true })).toBe('rd_staff');
    expect(resolvePrimaryPersonRole({ isPm: false, isAm: false, isRd: false })).toBe('staff');
    expect(resolveEmployeeAvatarPath('np_u01')).toBe('/avatars/emp_01.webp');
    expect(resolveEmployeeAvatarPath('np_u14')).toBe('/avatars/emp_14.webp');
    expect(resolveEmployeeAvatarPath('unknown_id')).toBeUndefined();

    const { directory, directoryUsers, bootstrap } = loadFixtures();
    expect(directory.users.length).toBeGreaterThanOrEqual(24);
    for (const user of directory.users) {
      expect(user.avatarUrl).toMatch(/^\/avatars\/emp_\d{2}\.webp$/);
    }

    const engine = createSeededEngine();
    engine.switchPersona('np_u01');
    const eff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    const { dataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: eff,
      taxonomy: engine.buildTaxonomyManifest(),
    });
    const rows = buildPeopleTableRows(dataset, eff, (k) => String(k), directoryUsers);

    expect(rows.length).toBeGreaterThanOrEqual(24);
    for (const row of rows) {
      expect(row.roles.length).toBe(1);
    }

    // Staff employees (np_u04 周安宁, np_u05 顾晓禾, np_u22 David Morales) must resolve to 'staff', NOT 'rd_staff'
    const staffIds = ['np_u04', 'np_u05', 'np_u22'];
    for (const uid of staffIds) {
      const tableRow = rows.find((r) => r.userId === uid);
      expect(tableRow).toBeDefined();
      expect(tableRow!.roles).toEqual(['staff']);
      expect(tableRow!.primaryRole).toBe('staff');

      const detail = getPersonDetail(tableRow!.displayName, dataset);
      expect(detail).not.toBeNull();
      expect(detail!.roles).toEqual(['staff']);
    }

    // Product R&D peers on PersonDetailPage must resolve consistently to ['rd_staff'] (never 'staff')
    const rdDetail = getPersonDetail('林致远', dataset);
    expect(rdDetail).not.toBeNull();
    expect(rdDetail!.roles).toEqual(['rd_staff']);
    const rdPeers = rdDetail!.peerPeople.filter((p) => p.displayName === '叶云深' || p.displayName === 'Elena Rossi');
    expect(rdPeers.length).toBeGreaterThanOrEqual(2);
    for (const peer of rdPeers) {
      expect(peer.roles).toEqual(['rd_staff']);
    }

    // Org-scoped APAC Director (np_u02 苏明月) must NOT see product_rd employees as same-department peers
    engine.switchPersona('np_u02');
    const eastEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    const { dataset: eastDataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: eastEff,
      taxonomy: engine.buildTaxonomyManifest(),
    });
    const eastDetail = getPersonDetail('苏明月', eastDataset);
    expect(eastDetail).not.toBeNull();
    const leakedRdPeers = eastDetail!.peerPeople.filter(
      (p) => p.displayName === '林致远' || p.displayName === '叶云深' || p.displayName === 'Elena Rossi',
    );
    expect(leakedRdPeers.length).toBe(0);
  });
});

describe('CBI-139: Activities Milestone Old -> New Status Transitions', () => {
  test('parses explicit & fallback milestone status transitions, verifies generated data and DuckDB schema', () => {
    const explicit = resolveMilestoneStatusTransition({
      locale: 'zh',
      previousStatusZh: '初验中',
      nextStatusZh: '终验通过',
      previousStatusEn: 'Initial Review',
      nextStatusEn: 'Final Acceptance',
    });
    expect(explicit).toEqual({ from: '初验中', to: '终验通过' });
    expect(formatMilestoneStatusTransition(explicit!)).toBe('初验中 → 终验通过');

    const explicitEn = resolveMilestoneStatusTransition({
      locale: 'en',
      previousStatusZh: '初验中',
      nextStatusZh: '终验通过',
      previousStatusEn: 'Initial Review',
      nextStatusEn: 'Final Acceptance',
    });
    expect(formatMilestoneStatusTransition(explicitEn!)).toBe(
      'Initial Review → Final Acceptance',
    );

    const parsedFromArrow = resolveMilestoneStatusTransition({
      locale: 'zh',
      rawText: '执行中 -> 初验通过',
    });
    expect(parsedFromArrow).toEqual({ from: '执行中', to: '初验通过' });

    // DuckDB calendar_milestones schema must preserve the 4 transition columns
    const msSchema = NOVAPULSE_VIEW_SCHEMAS[NOVAPULSE_ANALYTICS_VIEWS.calendarMilestones];
    expect(msSchema.from_status).toBeDefined();
    expect(msSchema.to_status).toBeDefined();
    expect(msSchema.from_status_en).toBeDefined();
    expect(msSchema.to_status_en).toBeDefined();

    // Every generated calendar milestone row carries explicit from_status and to_status
    const { bootstrap } = loadFixtures();
    expect(bootstrap.calendarMilestones.length).toBeGreaterThan(0);
    for (const m of bootstrap.calendarMilestones) {
      expect(typeof m.from_status).toBe('string');
      expect((m.from_status ?? '').length).toBeGreaterThan(0);
      expect(typeof m.to_status).toBe('string');
      expect((m.to_status ?? '').length).toBeGreaterThan(0);
      expect(m.from_status).not.toBe(m.to_status);
      expect((m.from_status_en ?? '').length).toBeGreaterThan(0);
      expect((m.to_status_en ?? '').length).toBeGreaterThan(0);
    }
  });
});

describe('CBI-139: Global Flat Vector OfficeMap & Multi-Region Hubs', () => {
  test('projects coordinates cleanly, spans all 5 macro-regions, excludes in_transit from actuals, and isolates org-scoped headcounts', () => {
    expect(WORLD_LAND_PATHS.length).toBeGreaterThanOrEqual(8);
    const sf = projectLonLat(-122.4194, 37.7749);
    const sh = projectLonLat(121.4737, 31.2304);
    expect(sf.x).toBeGreaterThan(0);
    expect(sf.x).toBeLessThan(MAP_WIDTH);
    expect(sf.y).toBeGreaterThan(0);
    expect(sf.y).toBeLessThan(MAP_HEIGHT);
    const arc = buildArcPath(sh, sf);
    expect(arc.startsWith('M ')).toBe(true);
    expect(arc).toContain(' Q ');

    const { bootstrap, directoryUsers } = loadFixtures();
    const engine = createSeededEngine();
    engine.switchPersona('np_u01');
    const adminEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    const { dataset: adminDataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: adminEff,
      taxonomy: engine.buildTaxonomyManifest(),
    });

    // In-transit receivables must exist and remain distinct from actual inflow
    const inTransitRows = adminDataset.records.filter((r) => r.direction === 'in_transit');
    expect(inTransitRows.length).toBeGreaterThan(10);

    const adminHubs = buildOfficeMapHubs(adminDataset, {
      mode: 'year',
      months: getMonthsForTimeRange('ytd', adminDataset),
      effectivePermissions: adminEff,
      directoryUsers,
    });
    const macroRegions = new Set(adminHubs.map((h) => h.macroRegion));
    expect(macroRegions.has('apac')).toBe(true);
    expect(macroRegions.has('north_america')).toBe(true);
    expect(macroRegions.has('europe')).toBe(true);
    expect(macroRegions.has('middle_east')).toBe(true);
    expect(macroRegions.has('latam')).toBe(true);
    expect(adminHubs.some((h) => h.isHq)).toBe(true);

    // Org-scoped persona (np_u02 east_delivery) must NOT leak headcount or hubs from unauthorized departments
    engine.switchPersona('np_u02');
    const eastEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    const { dataset: eastDataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: eastEff,
      taxonomy: engine.buildTaxonomyManifest(),
    });
    const eastHubs = buildOfficeMapHubs(eastDataset, {
      mode: 'year',
      months: getMonthsForTimeRange('ytd', eastDataset),
      allowedDepts: ['east_delivery'],
      effectivePermissions: eastEff,
      directoryUsers,
    });
    expect(eastHubs.length).toBeGreaterThan(0);
    expect(eastHubs.length).toBeLessThan(adminHubs.length);
    const totalEastHeadcount = eastHubs.reduce((sum, h) => sum + h.headcount, 0);
    const totalAdminHeadcount = adminHubs.reduce((sum, h) => sum + h.headcount, 0);
    expect(totalEastHeadcount).toBeLessThan(totalAdminHeadcount);
  });
});

describe('CBI-139: In-Browser MCP Tool Runner V3 Permission Enforcement', () => {
  function runToolForPersona(
    engine: ShowcaseSandboxEngine,
    personaId: string,
    toolName: string,
    args?: Record<string, unknown>,
  ) {
    const { bootstrap, directoryUsers } = loadFixtures();
    engine.switchPersona(personaId);
    const identity = engine.getActiveIdentity();
    const eff = engine.resolveEffectiveForIdentity(identity);
    const { dataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: eff,
      taxonomy: engine.buildTaxonomyManifest(),
    });
    const role: RoleId = eff.isAdmin ? 'ops_admin' : personaId === 'np_u02' ? 'dept_head' : 'executive';
    return {
      eff,
      dataset,
      role,
      directoryUsers,
      tools: listAuthorizedMcpTools(eff),
      result: executeShowcaseMcpTool(toolName, args, {
        dataset,
        effectivePermissions: eff,
        role,
        locale: 'zh',
        allowPeriodExpenseDetail: eff.isAdmin || Boolean(eff.dataSources?.period_expenses?.allowed),
        directoryUsers,
        getDepartmentLabel: (k) => String(k),
      }),
    };
  }

  test('enforces persona RBAC & V3 RLS boundaries including bi_query_global_offices and in_transit collections', () => {
    const engine = createSeededEngine();

    // 1. SuperAdmin (np_u01): all 9 MCP tools authorized, in_transit collections > 0
    const adminCheck = runToolForPersona(engine, 'np_u01', 'bi_query_projects', { limit: 50 });
    expect(adminCheck.tools.length).toBe(9);
    expect(adminCheck.tools.every((t) => t.authorized)).toBe(true);
    expect(adminCheck.result.ok).toBe(true);
    expect(adminCheck.result.rowCount).toBeGreaterThanOrEqual(20);

    const adminInTransit = runToolForPersona(engine, 'np_u01', 'bi_query_collections', {
      direction: 'in_transit',
      limit: 50,
    });
    expect(adminInTransit.result.ok).toBe(true);
    expect(adminInTransit.result.rowCount).toBeGreaterThan(10);

    // 2. APAC Regional Director (np_u02): org-scoped to east_delivery only
    const eastCheck = runToolForPersona(engine, 'np_u02', 'bi_query_projects', { limit: 50 });
    expect(eastCheck.result.ok).toBe(true);
    expect(eastCheck.result.rowCount).toBeGreaterThan(0);
    expect(eastCheck.result.rowCount).toBeLessThan(adminCheck.result.rowCount);
    const eastRows = (eastCheck.result.data as { projects: Array<{ departmentKey: string }> }).projects;
    expect(eastRows.length).toBeGreaterThan(0);
    expect(eastRows.every((p) => p.departmentKey === 'east_delivery')).toBe(true);

    // 3. Project Manager (np_u03): labor_cost & people-cost strictly denied
    const pmPeople = runToolForPersona(engine, 'np_u03', 'bi_query_people_cost');
    expect(pmPeople.result.ok).toBe(false);
    expect(pmPeople.result.authorized).toBe(false);
    expect(pmPeople.tools.find((t) => t.name === 'bi_query_people_cost')?.authorized).toBe(false);

    // 4. Restricted Viewer (np_u05): expenses, budget_reviews, AND year-level bi_query_global_offices strictly denied
    const viewerExpenses = runToolForPersona(engine, 'np_u05', 'bi_query_expenses');
    expect(viewerExpenses.result.ok).toBe(false);
    expect(viewerExpenses.result.authorized).toBe(false);
    const viewerBudgets = runToolForPersona(engine, 'np_u05', 'bi_query_budget_reviews');
    expect(viewerBudgets.result.ok).toBe(false);
    expect(viewerBudgets.result.authorized).toBe(false);
    const viewerYearOffices = runToolForPersona(engine, 'np_u05', 'bi_query_global_offices', {
      period: 'year',
    });
    expect(viewerYearOffices.result.ok).toBe(false);
    expect(viewerYearOffices.result.authorized).toBe(false);
    expect(viewerYearOffices.result.deniedReason).toBe('PAGE_DENIED:overview');

    // V3-enforced MCP tools return structured authorized results for expenses, budget_reviews & collections
    const adminExpenses = runToolForPersona(engine, 'np_u01', 'bi_query_expenses', { limit: 10 });
    expect(adminExpenses.result.ok).toBe(true);
    expect(adminExpenses.result.authorized).toBe(true);
    expect(adminExpenses.result.rowCount).toBeGreaterThan(0);

    const adminBudgets = runToolForPersona(engine, 'np_u01', 'bi_query_budget_reviews', { limit: 10 });
    expect(adminBudgets.result.ok).toBe(true);
    expect(adminBudgets.result.authorized).toBe(true);
    expect(adminBudgets.result.rowCount).toBeGreaterThan(0);

    const adminCollections = runToolForPersona(engine, 'np_u01', 'bi_query_collections', {
      direction: 'in_transit',
      limit: 10,
    });
    expect(adminCollections.result.ok).toBe(true);
    expect(adminCollections.result.authorized).toBe(true);
    expect(adminCollections.result.rowCount).toBeGreaterThan(0);
  });

  test('live V3 rule mutation immediately unlocks/restricts MCP tool execution for target persona', () => {
    const engine = createSeededEngine();

    // Initially np_u05 is denied bi_query_budget_reviews
    const before = runToolForPersona(engine, 'np_u05', 'bi_query_budget_reviews');
    expect(before.result.authorized).toBe(false);

    // Admin edits rule_restricted_viewer_scope to allow budget_reviews
    engine.switchPersona('np_u01');
    const rule = engine
      .getState()
      .config.rules?.find((r) => r.id === 'rule_restricted_viewer_scope');
    expect(rule).toBeDefined();
    engine.upsertRule('rule_restricted_viewer_scope', {
      name: rule!.name,
      description: rule!.description,
      enabled: true,
      scope: rule!.scope,
      pageConfigs: rule!.pageConfigs,
      dataSourcePolicies: {
        ...rule!.dataSourcePolicies,
        budget_reviews: { mode: 'all', actions: ['view'] },
      },
    });

    // Immediately after rule edit, np_u05 CAN execute bi_query_budget_reviews
    const after = runToolForPersona(engine, 'np_u05', 'bi_query_budget_reviews');
    expect(after.result.authorized).toBe(true);
    expect(after.result.ok).toBe(true);
  });
});

describe('SHOWCASE-MAAS: api/ai/chat.ts Real MaaS Proxy, Zero BYOK, Rate Limit & Normalization', () => {
  test('resolves server-only MaaS & Factory env vars, rejects public VITE_ vars, and redacts secrets', () => {
    // 1. Vendor-prefixed *_MAAS_* env vars take priority over FACTORY_API_*
    const prefixed = resolveServerAiConfig({
      ACME_MAAS_API_KEY: 'sk-maas-prefixed-123',
      ACME_MAAS_BASE_URL: 'https://maas.example.com/v1/',
      ACME_MAAS_MODEL: 'qwen-max',
      FACTORY_API_KEY: 'sk-factory-fallback',
      FACTORY_API_BASE_URL: 'https://factory.example.com/v1',
      AI_MODEL: 'fallback-model',
    });
    expect(prefixed).toEqual({
      apiKey: 'sk-maas-prefixed-123',
      baseUrl: 'https://maas.example.com/v1',
      model: 'qwen-max',
    });

    // 2. Generic MAAS_* env vars work
    const generic = resolveServerAiConfig({
      MAAS_API_KEY: 'sk-maas-generic-456',
      MAAS_BASE_URL: 'https://gateway.example.com/openai/v1',
      MAAS_MODEL: 'deepseek-v3',
    });
    expect(generic).toEqual({
      apiKey: 'sk-maas-generic-456',
      baseUrl: 'https://gateway.example.com/openai/v1',
      model: 'deepseek-v3',
    });

    // 3. FACTORY_API_* / AI_MODEL fallback works
    const factory = resolveServerAiConfig({
      FACTORY_API_KEY: 'sk-factory-789',
      FACTORY_API_BASE_URL: 'https://api.example.com/v1',
      AI_MODEL: 'glm-4.5',
    });
    expect(factory).toEqual({
      apiKey: 'sk-factory-789',
      baseUrl: 'https://api.example.com/v1',
      model: 'glm-4.5',
    });

    // 4. Fail-closed per provider family: NEVER mix credentials across providers or let partial prefix shadow complete config
    expect(resolveServerAiConfig({})).toBeNull();
    expect(
      resolveServerAiConfig({
        FACTORY_API_KEY: 'sk-only-key',
      }),
    ).toBeNull();
    // Incomplete ALPHA_MAAS_* must NOT borrow FACTORY_API_BASE_URL and must NOT shadow complete ZETA_MAAS_*
    expect(
      resolveServerAiConfig({
        ALPHA_MAAS_API_KEY: 'sk-alpha-incomplete',
        ZETA_MAAS_API_KEY: 'sk-zeta-complete',
        ZETA_MAAS_BASE_URL: 'https://zeta.example.com/v1',
        ZETA_MAAS_MODEL: 'zeta-model',
      }),
    ).toEqual({
      apiKey: 'sk-zeta-complete',
      baseUrl: 'https://zeta.example.com/v1',
      model: 'zeta-model',
    });
    // Partial prefix with only API key + Factory base/model falls through to complete Factory family (never mixes Alpha key with Factory URL!)
    expect(
      resolveServerAiConfig({
        ALPHA_MAAS_API_KEY: 'sk-alpha-only',
        FACTORY_API_KEY: 'sk-factory-own',
        FACTORY_API_BASE_URL: 'https://factory.example.com/v1',
        AI_MODEL: 'factory-model',
      }),
    ).toEqual({
      apiKey: 'sk-factory-own',
      baseUrl: 'https://factory.example.com/v1',
      model: 'factory-model',
    });
    // Partial prefix + Factory URL without Factory key fails closed (null)
    expect(
      resolveServerAiConfig({
        ALPHA_MAAS_API_KEY: 'sk-alpha-only',
        FACTORY_API_BASE_URL: 'https://factory.example.com/v1',
        AI_MODEL: 'factory-model',
      }),
    ).toBeNull();
    expect(
      resolveServerAiConfig({
        VITE_MAAS_API_KEY: 'sk-public-should-ignore',
        VITE_MAAS_BASE_URL: 'https://maas.example.com/v1',
        VITE_MAAS_MODEL: 'qwen-max',
      }),
    ).toBeNull();
    expect(normalizeServerBaseUrl('https://user:pass@maas.example.com/v1')).toBeNull();
    expect(normalizeServerBaseUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeServerBaseUrl('https://maas.example.com/v1?x=1')).toBeNull();
    expect(normalizeServerBaseUrl('https://maas.example.com/v1?')).toBeNull();
    expect(normalizeServerBaseUrl('https://maas.example.com/v1#')).toBeNull();

    // 5. Secret redaction covers JSON-quoted keys, multi-word auth schemes, special-char tokens, URL-encoded & JSON-escaped secrets
    const rawSecret = 'sec/ret+token=123';
    const leaked = `{"api_key":"json_secret_999","Authorization":"Basic dXNlcjpwYXNz"} Bearer sk-a+b/c=d:e ${encodeURIComponent(rawSecret)} ${rawSecret.replace(/\//g, '\\/')}`;
    const sanitized = sanitizeUpstreamError(leaked, [rawSecret]);
    expect(sanitized).not.toContain('json_secret_999');
    expect(sanitized).not.toContain('dXNlcjpwYXNz');
    expect(sanitized).not.toContain('sk-a+b/c=d:e');
    expect(sanitized).not.toContain(encodeURIComponent(rawSecret));
    expect(sanitized).not.toContain(rawSecret.replace(/\//g, '\\/'));
    expect(sanitized).toContain('[REDACTED]');
  });

  test('normalizes OpenAI & MaaS variants (multipart content, legacy function_call, object args, reasoning_content, empty)', () => {
    const multiPart = normalizeUpstreamChatPayload(
      {
        model: 'qwen-plus',
        choices: [
          {
            finish_reason: 'stop',
            message: {
              role: 'assistant',
              content: [
                { type: 'thinking', text: 'Internal chain of thought.' },
                { type: 'text', text: 'Part 1. ' },
                { type: 'output_text', text: 'Part 2.' },
              ],
            },
          },
        ],
      },
      'fallback',
    );
    expect(multiPart.ok).toBe(true);
    if (multiPart.ok) {
      expect(multiPart.message.content).toBe('Part 1. Part 2.');
      expect(multiPart.message.reasoning_content).toBe('Internal chain of thought.');
    }

    const refusalRes = normalizeUpstreamChatPayload(
      {
        choices: [
          {
            finish_reason: 'stop',
            message: {
              role: 'assistant',
              content: null,
              refusal: 'I cannot fulfill that request.',
            },
          },
        ],
      },
      'maas-model',
    );
    expect(refusalRes.ok).toBe(true);
    if (refusalRes.ok) {
      expect(refusalRes.message.content).toBe('I cannot fulfill that request.');
    }

    const legacyFn = normalizeUpstreamChatPayload(
      {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              function_call: { name: 'bi_query_projects', arguments: { riskOnly: true } },
            },
          },
        ],
      },
      'maas-model',
    );
    expect(legacyFn.ok).toBe(true);
    if (legacyFn.ok) {
      expect(legacyFn.message.tool_calls?.length).toBe(1);
      expect(legacyFn.message.tool_calls?.[0]?.function.name).toBe('bi_query_projects');
      expect(legacyFn.message.tool_calls?.[0]?.function.arguments).toBe('{"riskOnly":true}');
    }

    const emptyRes = normalizeUpstreamChatPayload(
      { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '   ' } }] },
      'maas-model',
    );
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.code).toBe('UPSTREAM_EMPTY');
    }
  });

  test('server env key works without leaking to client, enforces redirect: error, ignores body overrides, and passes tool_calls', async () => {
    const serverSecret = 'sk-server-env-only-never-leak-12345';
    let capturedAuth = '';
    let capturedRedirect: RequestRedirect | undefined;
    let capturedModel = '';
    const handler = createAiChatHandler({
      env: {
        FACTORY_API_KEY: serverSecret,
        FACTORY_API_BASE_URL: 'https://maas.example.com/v1',
        AI_MODEL: 'maas-prod-v1',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      fetchImpl: async (_url, init) => {
        capturedAuth = (init?.headers as Record<string, string>)?.Authorization ?? '';
        capturedRedirect = init?.redirect;
        const sentBody = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
        capturedModel = sentBody.model ?? '';
        return new Response(
          JSON.stringify({
            model: 'maas-prod-v1',
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_1',
                      type: 'function',
                      function: { name: 'bi_get_dashboard_summary', arguments: '{"period":"today"}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    // GET status reports configured without leaking secret or BYOK flags
    const statusRes = await handler({ method: 'GET', headers: {} });
    expect(statusRes.status).toBe(200);
    expect(JSON.stringify(statusRes.body)).not.toContain(serverSecret);
    expect(statusRes.body.configured).toBe(true);
    expect(statusRes.body.model).toBe('maas-prod-v1');
    expect('supportsByok' in statusRes.body).toBe(false);

    // POST uses server key, disables redirects, ignores any client model/base_url override, preserves reasoning_content & tool_choice, and passes tool_calls
    let capturedPayload: Record<string, unknown> = {};
    const handlerWithCapture = createAiChatHandler({
      env: {
        FACTORY_API_KEY: serverSecret,
        FACTORY_API_BASE_URL: 'https://maas.example.com/v1',
        AI_MODEL: 'maas-prod-v1',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      fetchImpl: async (_url, init) => {
        capturedAuth = (init?.headers as Record<string, string>)?.Authorization ?? '';
        capturedRedirect = init?.redirect;
        capturedPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        capturedModel = String(capturedPayload.model ?? '');
        return new Response(
          JSON.stringify({
            model: 'maas-prod-v1',
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  role: 'assistant',
                  content: null,
                  reasoning_content: 'Step 1 thought',
                  tool_calls: [
                    {
                      id: 'call_1',
                      type: 'function',
                      function: { name: 'bi_get_dashboard_summary', arguments: '{"period":"today"}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const postRes = await handlerWithCapture({
      method: 'POST',
      headers: {
        'x-forwarded-for': '203.0.113.10',
        'x-byok-api-key': 'sk-attacker-override',
        'x-byok-base-url': 'https://evil.example.com/v1',
        'x-byok-model': 'evil-model',
      },
      body: {
        model: 'client-override-attempt',
        base_url: 'https://evil.example.com/v1',
        tool_choice: 'none',
        messages: [
          { role: 'user', content: 'Today summary' },
          {
            role: 'assistant',
            content: null,
            reasoning_content: 'Prior thought preserved for thinking models',
            tool_calls: [
              { id: 'c0', type: 'function', function: { name: 'bi_get_dashboard_summary', arguments: '{}' } },
            ],
          },
          { role: 'tool', tool_call_id: 'c0', name: 'bi_get_dashboard_summary', content: '{"ok":true}' },
        ],
        tools: [{ type: 'function', function: { name: 'bi_get_dashboard_summary' } }],
      },
    });
    expect(postRes.status).toBe(200);
    expect(capturedAuth).toBe(`Bearer ${serverSecret}`);
    expect(capturedModel).toBe('maas-prod-v1');
    expect(capturedRedirect).toBe('error');
    expect(capturedPayload.tool_choice).toBe('none');
    expect(Number(capturedPayload.max_tokens)).toBeGreaterThanOrEqual(4096);
    const forwardedMsgs = capturedPayload.messages as Array<{ reasoning_content?: string }>;
    expect(forwardedMsgs[1]?.reasoning_content).toBe('Prior thought preserved for thinking models');
    expect(postRes.body.source).toBe('server');
    expect(JSON.stringify(postRes.body)).not.toContain(serverSecret);
    const msg = postRes.body.message as { tool_calls?: unknown[]; reasoning_content?: string };
    expect(msg.tool_calls?.length).toBe(1);
    expect(msg.reasoning_content).toBe('Step 1 thought');

    // Reject provider built-in tools (web_search, builtin_function, code_interpreter) & non-bi_* tool names
    for (const badTools of [
      [{ type: 'web_search' }],
      [{ type: 'builtin_function', function: { name: '$web_search' } }],
      [{ type: 'function', function: { name: 'exec_shell' } }],
      [null],
    ]) {
      const badRes = await handler({
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.11' },
        body: {
          messages: [{ role: 'user', content: 'hi' }],
          tools: badTools,
        },
      });
      expect(badRes.status).toBe(400);
      expect(badRes.body.code).toBe('INVALID_REQUEST');
    }
  });

  test('strictly rejects client BYOK headers when server env is unset, prevents session-rotation rate limit bypass, and maps upstream errors honestly', async () => {
    let fetchCalls = 0;
    const limiter = createSlidingWindowRateLimiter({ maxRequests: 2, windowMs: 60_000 });
    const unconfiguredHandler = createAiChatHandler({
      env: {},
      rateLimiter: limiter,
      fetchImpl: async () => {
        fetchCalls += 1;
        return new Response('should never be called', { status: 200 });
      },
    });

    // Missing server env -> 503 AI_NOT_CONFIGURED (consumes 1st IP slot)
    const noKeyRes = await unconfiguredHandler({
      method: 'POST',
      headers: { 'x-vercel-forwarded-for': '198.51.100.1', 'x-showcase-session': 'sess-a' },
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(noKeyRes.status).toBe(503);
    expect(noKeyRes.body.code).toBe('AI_NOT_CONFIGURED');
    expect('needsByok' in noKeyRes.body).toBe(false);

    // Client-supplied x-byok-* headers MUST be completely ignored -> still 503, 0 upstream calls (consumes 2nd IP slot)
    const byokIgnoredRes = await unconfiguredHandler({
      method: 'POST',
      headers: {
        'x-vercel-forwarded-for': '198.51.100.1',
        'x-showcase-session': 'sess-b',
        'x-byok-api-key': 'sk-byok-demo-987654321',
        'x-byok-base-url': 'https://api.openai.com/v1',
        'x-byok-model': 'gpt-4o-mini',
      },
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(byokIgnoredRes.status).toBe(503);
    expect(byokIgnoredRes.body.code).toBe('AI_NOT_CONFIGURED');
    expect(fetchCalls).toBe(0);

    // 3rd request from SAME IP with a NEW rotated session header -> MUST still be 429 RATE_LIMITED!
    const rateLimited = await unconfiguredHandler({
      method: 'POST',
      headers: { 'x-vercel-forwarded-for': '198.51.100.1', 'x-showcase-session': 'sess-c-rotated' },
      body: { messages: [{ role: 'user', content: 'hi again' }] },
    });
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.body.code).toBe('RATE_LIMITED');
    expect(Number(rateLimited.headers['Retry-After'])).toBeGreaterThanOrEqual(1);

    // Upstream 401 -> 502 UPSTREAM_AUTH_ERROR without reflecting sensitive body
    const authErrHandler = createAiChatHandler({
      env: {
        MAAS_API_KEY: 'sk-server-secret-999',
        MAAS_BASE_URL: 'https://maas.example.com/v1',
        MAAS_MODEL: 'qwen-plus',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      fetchImpl: async () => new Response('Invalid token sk-server-secret-999', { status: 401 }),
    });
    const authErr = await authErrHandler({
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.9' },
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(authErr.status).toBe(502);
    expect(authErr.body.code).toBe('UPSTREAM_AUTH_ERROR');
    expect(JSON.stringify(authErr.body)).not.toContain('sk-server-secret-999');

    // Upstream 429 -> 429 UPSTREAM_RATE_LIMITED with Retry-After
    const upstream429Handler = createAiChatHandler({
      env: {
        MAAS_API_KEY: 'sk-server-secret-999',
        MAAS_BASE_URL: 'https://maas.example.com/v1',
        MAAS_MODEL: 'qwen-plus',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      fetchImpl: async () => new Response('Rate limit exceeded', { status: 429, headers: { 'Retry-After': '12' } }),
    });
    const upstream429 = await upstream429Handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.10' },
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(upstream429.status).toBe(429);
    expect(upstream429.body.code).toBe('UPSTREAM_RATE_LIMITED');
    expect(upstream429.body.retryAfterSeconds).toBe(12);

    // Oversized payload rejected with 413
    const tooLarge = await unconfiguredHandler({
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.3' },
      rawBodyBytes: 300 * 1024,
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.code).toBe('PAYLOAD_TOO_LARGE');

    // Upstream DNS/network error MUST NEVER leak internal hostname to clients
    const dnsErrHandler = createAiChatHandler({
      env: {
        MAAS_API_KEY: 'sk-server-secret-999',
        MAAS_BASE_URL: 'https://secret-internal-host.corp.example/v1',
        MAAS_MODEL: 'qwen-plus',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      fetchImpl: async () => {
        throw new Error('getaddrinfo ENOTFOUND secret-internal-host.corp.example');
      },
    });
    const dnsErr = await dnsErrHandler({
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.11' },
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(dnsErr.status).toBe(502);
    expect(JSON.stringify(dnsErr.body)).not.toContain('secret-internal-host.corp.example');

    // Vercel lazy req.body getter throwing Invalid JSON -> 400 INVALID_JSON (never 500)
    // and oversized Content-Length -> 413 before reading req.body
    const runDefaultHandler = async (fakeReq: Record<string, unknown>) => {
      let status = 200;
      let rawOut = '';
      const fakeRes = {
        setHeader() {},
        set statusCode(code: number) {
          status = code;
        },
        get statusCode() {
          return status;
        },
        end(chunk?: string) {
          rawOut = chunk ?? '';
        },
      };
      await aiChatDefaultHandler(fakeReq as never, fakeRes as never);
      return { status, body: JSON.parse(rawOut) as Record<string, unknown> };
    };

    const throwingReq: Record<string, unknown> = { method: 'POST', headers: {} };
    Object.defineProperty(throwingReq, 'body', {
      get() {
        throw new Error('Invalid JSON');
      },
    });
    const invalidJsonRes = await runDefaultHandler(throwingReq);
    expect(invalidJsonRes.status).toBe(400);
    expect(invalidJsonRes.body.code).toBe('INVALID_JSON');

    let getterTouched = false;
    const oversizedHeaderReq: Record<string, unknown> = {
      method: 'POST',
      headers: { 'content-length': String(512 * 1024) },
    };
    Object.defineProperty(oversizedHeaderReq, 'body', {
      get() {
        getterTouched = true;
        return {};
      },
    });
    const oversizedHeaderRes = await runDefaultHandler(oversizedHeaderReq);
    expect(oversizedHeaderRes.status).toBe(413);
    expect(getterTouched).toBe(false);

    // Rate limiter enforces hard maxBuckets cap without unbounded Map growth
    const boundedLimiter = createSlidingWindowRateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      maxBuckets: 20,
    });
    const now = Date.now();
    for (let i = 0; i < 60; i += 1) {
      expect(boundedLimiter.check(`ip:198.51.100.${i}`, now).allowed).toBe(true);
    }
  });

  test('executeAgenticChatTurn executes real multi-turn tool_calls under V3 permissions, enforces round cap, and never falls back to fake replies on errors', async () => {
    const engine = createSeededEngine();
    const { bootstrap, directoryUsers } = loadFixtures();
    engine.switchPersona('np_u05'); // Restricted viewer (expenses denied)
    const eff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    const { dataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: eff,
      taxonomy: engine.buildTaxonomyManifest(),
    });

    const getSnapshot = () => ({
      route: 'overview-today',
      role: 'dept_head' as const,
      departmentScope: 'all',
      dataset,
      directoryUsers,
      effectivePermissions: eff,
      allowPeriodExpenseDetail: false,
      locale: 'zh' as const,
      maskText: (s: string) => s,
      getDepartmentLabel: (k: string) => k,
    });

    // 1. Multi-turn tool calling: LLM calls bi_query_expenses -> V3 denies -> LLM explains denial in real answer
    let turnCount = 0;
    let sawToolDenialInLlmInput = false;
    const mockFetch: typeof fetch = async (_url, init) => {
      turnCount += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages: Array<{ role: string; content: string | null }>;
      };
      if (turnCount === 1) {
        return new Response(
          JSON.stringify({
            ok: true,
            source: 'server',
            model: 'maas-test',
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_exp_1',
                  type: 'function',
                  function: { name: 'bi_query_expenses', arguments: '{"limit":5}' },
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const toolMsg = body.messages.find((m) => m.role === 'tool');
      if (toolMsg?.content?.includes('"authorized":false')) {
        sawToolDenialInLlmInput = true;
      }
      return new Response(
        JSON.stringify({
          ok: true,
          source: 'server',
          model: 'maas-test',
          message: {
            role: 'assistant',
            content: '根据实时 V3 权限校验，当前受限访客身份无权查看支出明细（DATA_SOURCE_DENIED:expenses）。',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const events: Array<{ type: string; delta?: string; status?: string }> = [];
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '查看全公司支出明细' }],
      getSnapshot,
      signal: new AbortController().signal,
      sessionId: 'test-sess-1',
      fetchImpl: mockFetch,
      streamChunkDelayMs: 0,
    })) {
      events.push({
        type: ev.type,
        delta: ev.type === 'text' ? ev.delta : undefined,
        status: ev.type === 'tool' ? ev.tool.status : undefined,
      });
    }
    expect(turnCount).toBe(2);
    expect(sawToolDenialInLlmInput).toBe(true);
    expect(events.some((e) => e.type === 'tool' && e.status === 'error')).toBe(true);
    const finalText = events
      .filter((e) => e.type === 'text')
      .map((e) => e.delta ?? '')
      .join('');
    expect(finalText).toContain('DATA_SOURCE_DENIED:expenses');

    // 2. Multi-turn termination protection: after MAX_AI_TOOL_ROUNDS tool turns, final call keeps tools with tool_choice: 'none', and preserves reasoning_content
    let loopCalls = 0;
    let finalCallHadTools = false;
    let finalCallToolChoice = '';
    let round2PreservedReasoning = false;
    const loopingFetch: typeof fetch = async (_url, init) => {
      loopCalls += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        tools?: unknown[];
        tool_choice?: string;
        messages?: Array<{ role: string; reasoning_content?: string }>;
      };
      if (loopCalls === 2) {
        round2PreservedReasoning = Boolean(
          body.messages?.some((m) => m.role === 'assistant' && m.reasoning_content === 'Thinking step 1'),
        );
      }
      if (loopCalls <= MAX_AI_TOOL_ROUNDS) {
        return new Response(
          JSON.stringify({
            ok: true,
            message: {
              role: 'assistant',
              content: null,
              reasoning_content: `Thinking step ${loopCalls}`,
              tool_calls: [
                {
                  id: `call_loop_${loopCalls}`,
                  type: 'function',
                  function: { name: 'bi_get_active_permissions', arguments: '{}' },
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      finalCallHadTools = Array.isArray(body.tools) && body.tools.length > 0;
      finalCallToolChoice = body.tool_choice ?? '';
      return new Response(
        JSON.stringify({
          ok: true,
          message: { role: 'assistant', content: 'Final synthesized summary after max rounds.' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    let loopText = '';
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: 'Check permissions' }],
      getSnapshot,
      signal: new AbortController().signal,
      sessionId: 'test-sess-loop',
      fetchImpl: loopingFetch,
      streamChunkDelayMs: 0,
    })) {
      if (ev.type === 'text') loopText += ev.delta;
    }
    expect(loopCalls).toBe(MAX_AI_TOOL_ROUNDS + 1);
    expect(round2PreservedReasoning).toBe(true);
    expect(finalCallHadTools).toBe(true);
    expect(finalCallToolChoice).toBe('none');
    expect(loopText).toBe('Final synthesized summary after max rounds.');

    // 2b. Clean history slicing: Turn >= 6 NEVER starts with assistant and drops empty/errored assistant turns
    const longHistory = [
      ...Array.from({ length: 7 }, (_, i) => [
        { role: 'user' as const, content: `Q${i + 1}` },
        { role: 'assistant' as const, content: i === 4 ? '' : `A${i + 1}` },
      ]).flat(),
      { role: 'user' as const, content: 'Q8' },
    ];
    const cleaned = buildCleanConversationHistory(longHistory, 10);
    expect(cleaned[0]?.role).toBe('user');
    expect(cleaned[cleaned.length - 1]?.role).toBe('user');
    expect(cleaned.every((m) => (m.content ?? '').length > 0)).toBe(true);
    for (let i = 1; i < cleaned.length; i += 1) {
      expect(cleaned[i]?.role).not.toBe(cleaned[i - 1]?.role);
    }

    // 2c. serializeToolResultForLlm stays strictly <= maxChars even with quote-dense JSON escaping
    const quoteDense = serializeToolResultForLlm(
      {
        ok: true,
        tool: 'bi_query_projects',
        authorized: true,
        scopeNote: 'test',
        rowCount: 100,
        data: { items: Array.from({ length: 300 }, (_, i) => ({ k: `"quoted_${i}"` })) },
      },
      2000,
    );
    expect(quoteDense.length).toBeLessThanOrEqual(2000);

    // 2d. Static host 200 text/html SPA fallback maps cleanly to PROXY_UNAVAILABLE
    let htmlErr: Error | null = null;
    try {
      for await (const _ev of executeAgenticChatTurn({
        messages: [{ role: 'user', content: 'hi' }],
        getSnapshot,
        signal: new AbortController().signal,
        sessionId: 'test-sess-html',
        fetchImpl: async () =>
          new Response('<!doctype html><html><body>SPA</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
        streamChunkDelayMs: 0,
      })) {
        // should throw
      }
    } catch (e) {
      htmlErr = e as Error;
    }
    expect(htmlErr?.message).toContain('/api/ai/chat');

    // 3. Honest error states (503, 429, 502) MUST throw clear localized error and NEVER return fake text
    for (const errCase of [
      { status: 503, code: 'AI_NOT_CONFIGURED', expectZh: '环境变量尚未配置', expectEn: 'not configured' },
      { status: 429, code: 'RATE_LIMITED', retryAfterSeconds: 20, expectZh: '20 秒', expectEn: '20s' },
      { status: 502, code: 'UPSTREAM_ERROR', expectZh: '暂时不可用', expectEn: 'temporarily unavailable' },
    ]) {
      expect(formatAiProxyError(errCase, 'zh')).toContain(errCase.expectZh);
      expect(formatAiProxyError(errCase, 'en')).toContain(errCase.expectEn);

      let caught: Error | null = null;
      try {
        for await (const _ev of executeAgenticChatTurn({
          messages: [{ role: 'user', content: 'hello' }],
          getSnapshot,
          signal: new AbortController().signal,
          sessionId: 'test-sess-err',
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                ok: false,
                code: errCase.code,
                retryAfterSeconds: errCase.retryAfterSeconds,
              }),
              { status: errCase.status, headers: { 'Content-Type': 'application/json' } },
            ),
          streamChunkDelayMs: 0,
        })) {
          // should throw before emitting text
        }
      } catch (e) {
        caught = e as Error;
      }
      expect(caught).not.toBeNull();
      expect(caught?.message).toContain(errCase.expectZh);
    }
  });

  test('removes all BYOK UI/storage/headers and fake fallback code, removes compact PersonaSwitcher, and excludes avatars/ from SPA rewrite', () => {
    expect(resolveAiFeaturesEnabled(undefined)).toBe(true);
    expect(resolveAiFeaturesEnabled('true')).toBe(true);
    expect(resolveAiFeaturesEnabled('false')).toBe(false);

    const aiPanelSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/AiAssistantPanel.tsx'),
      'utf8',
    );
    const aiCssSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/AiAssistantPanel.module.css'),
      'utf8',
    );
    const apiChatSrc = fs.readFileSync(path.join(REPO_ROOT, 'api/ai/chat.ts'), 'utf8');

    for (const src of [aiPanelSrc, aiCssSrc, apiChatSrc]) {
      expect(src.toLowerCase()).not.toContain('byok');
    }
    expect(aiPanelSrc).not.toContain('sessionStorage');
    expect(aiPanelSrc).not.toContain('novapulse_ai_byok');
    expect(aiPanelSrc).not.toContain('buildAiGroundedAnswer');
    expect(aiPanelSrc).not.toContain('selectLocalMcpCallForPrompt');
    expect(aiPanelSrc).not.toMatch(/\blocalStorage\s*\./);
    expect(aiPanelSrc).toContain('key={`${activeUserId}-${chatSessionKey}`}');

    const shellSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/WorkbenchShell.tsx'),
      'utf8',
    );
    expect(shellSrc).not.toContain('PersonaSwitcher');

    const vercelCfg = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf8'),
    ) as {
      rewrites: Array<{ source: string; destination: string }>;
      functions?: Record<string, { maxDuration?: number }>;
    };
    expect(vercelCfg.rewrites[0]?.source).toBe('/((?!api/|avatars/).*)');
    expect(vercelCfg.functions?.['api/ai/chat.ts']?.maxDuration).toBeGreaterThanOrEqual(30);
  });
});
