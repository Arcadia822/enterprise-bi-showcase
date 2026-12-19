import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  createAiChatHandler,
  createSlidingWindowRateLimiter,
  isSafeByokBaseUrl,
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
import { buildAiGroundedAnswer } from '../domains/novapulse/web/components/workbench/AiAssistantPanel.tsx';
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

    // Local MCP fallback formats expenses / budget_reviews / collections without discarding authorized results
    const answerCtx = {
      locale: 'zh' as const,
      role: adminCheck.role,
      departmentScope: 'all' as const,
      dataset: adminCheck.dataset,
      effectivePermissions: adminCheck.eff,
      allowPeriodExpenseDetail: true,
      directoryUsers: adminCheck.directoryUsers,
      getDepartmentLabel: (k: string) => k,
      getCategoryLabel: (k: string) => k,
      formatCompactCurrency: (n: number) => `¥${Math.round(n)}`,
      formatCurrency: (n: number) => `¥${Math.round(n)}`,
      maskText: (s: string) => s,
      maskName: (s: string) => s,
      maskProject: (s: string) => s,
      maskContract: (s: string) => s,
    };
    const expAnswer = buildAiGroundedAnswer('查看支出明细', answerCtx);
    expect(expAnswer.mcpToolKey).toBe('bi_query_expenses');
    const budgetAnswer = buildAiGroundedAnswer('查看预算评审', answerCtx);
    expect(budgetAnswer.mcpToolKey).toBe('bi_query_budget_reviews');
    const collAnswer = buildAiGroundedAnswer('查询在途回款', answerCtx);
    expect(collAnswer.mcpToolKey).toBe('bi_query_collections');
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

describe('CBI-139: api/ai/chat.ts Serverless Proxy Security, Rate Limit, No Key Leak & BYOK', () => {
  test('hardens BYOK URLs against FQDN dot, RFC 6598/2544, query/hash, bare IPs, and redacts secrets', () => {
    expect(isSafeByokBaseUrl('https://api.deepseek.com/v1')).toBe(true);
    expect(isSafeByokBaseUrl('https://api.openai.com/v1')).toBe(true);
    expect(isSafeByokBaseUrl('http://api.openai.com/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://localhost/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://localhost./v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://metadata.google.internal./v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://127.0.0.1/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeByokBaseUrl('https://100.64.0.1/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://198.18.0.1/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://10.0.0.5/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://192.168.1.10/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://8.8.8.8/v1')).toBe(false);
    expect(isSafeByokBaseUrl('https://api.openai.com/v1?x=1')).toBe(false);
    expect(isSafeByokBaseUrl('https://api.openai.com/v1#frag')).toBe(false);
    expect(isSafeByokBaseUrl('https://user:pass@api.openai.com/v1')).toBe(false);

    const leaked = 'Upstream failed for Bearer sk-secret999999999 and raw my_top_secret_token';
    const sanitized = sanitizeUpstreamError(leaked, ['my_top_secret_token']);
    expect(sanitized).not.toContain('sk-secret999999999');
    expect(sanitized).not.toContain('my_top_secret_token');
    expect(sanitized).toContain('[REDACTED]');
  });

  test('server env key works without ever leaking to client, enforces redirect: error, and passes tool_calls', async () => {
    const serverSecret = 'sk-server-env-only-never-leak-12345';
    let capturedAuth = '';
    let capturedRedirect: RequestRedirect | undefined;
    const handler = createAiChatHandler({
      env: {
        FACTORY_API_KEY: serverSecret,
        FACTORY_API_BASE_URL: 'https://api.deepseek.com/v1',
        AI_MODEL: 'deepseek-chat',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      fetchImpl: async (_url, init) => {
        capturedAuth = (init?.headers as Record<string, string>)?.Authorization ?? '';
        capturedRedirect = init?.redirect;
        return new Response(
          JSON.stringify({
            model: 'deepseek-chat',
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

    // GET status reports configured without leaking secret
    const statusRes = await handler({ method: 'GET', headers: {} });
    expect(statusRes.status).toBe(200);
    expect(JSON.stringify(statusRes.body)).not.toContain(serverSecret);
    expect(statusRes.body.configured).toBe(true);

    // POST uses server key, disables redirects, and returns tool_calls cleanly
    const postRes = await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: {
        messages: [{ role: 'user', content: 'Today summary' }],
        tools: [{ type: 'function', function: { name: 'bi_get_dashboard_summary' } }],
      },
    });
    expect(postRes.status).toBe(200);
    expect(capturedAuth).toBe(`Bearer ${serverSecret}`);
    expect(capturedRedirect).toBe('error');
    expect(postRes.body.source).toBe('server');
    expect(JSON.stringify(postRes.body)).not.toContain(serverSecret);
    const msg = postRes.body.message as { tool_calls?: unknown[] };
    expect(msg.tool_calls?.length).toBe(1);
  });

  test('supports BYOK fallback, blocks error body reflection, prevents session-rotation rate limit bypass, and enforces 413/400', async () => {
    let seenEndpoint = '';
    let returnErrorBody = false;
    const limiter = createSlidingWindowRateLimiter({ maxRequests: 2, windowMs: 60_000 });
    const handler = createAiChatHandler({
      env: {},
      rateLimiter: limiter,
      fetchImpl: async (url) => {
        seenEndpoint = String(url);
        if (returnErrorBody) {
          return new Response('SENSITIVE_INTERNAL_METADATA_PAYLOAD', { status: 500 });
        }
        return new Response(
          JSON.stringify({
            model: 'gpt-4o-mini',
            choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }],
          }),
          { status: 200 },
        );
      },
    });

    // Missing both server key and BYOK -> 503 AI_NOT_CONFIGURED (consumes 1st IP slot)
    const noKeyRes = await handler({
      method: 'POST',
      headers: { 'x-vercel-forwarded-for': '198.51.100.1', 'x-showcase-session': 'sess-a' },
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(noKeyRes.status).toBe(503);
    expect(noKeyRes.body.code).toBe('AI_NOT_CONFIGURED');

    // Valid BYOK succeeds with rotated session header (consumes 2nd IP slot)
    const byokRes = await handler({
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
    expect(byokRes.status).toBe(200);
    expect(byokRes.body.source).toBe('byok');
    expect(seenEndpoint).toBe('https://api.openai.com/v1/chat/completions');
    expect(JSON.stringify(byokRes.body)).not.toContain('sk-byok-demo-987654321');

    // 3rd request from SAME IP with a NEW rotated session header -> MUST still be 429 RATE_LIMITED!
    const rateLimited = await handler({
      method: 'POST',
      headers: { 'x-vercel-forwarded-for': '198.51.100.1', 'x-showcase-session': 'sess-c-rotated' },
      body: { messages: [{ role: 'user', content: 'hi again' }] },
    });
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.body.code).toBe('RATE_LIMITED');
    expect(Number(rateLimited.headers['Retry-After'])).toBeGreaterThanOrEqual(1);

    // BYOK upstream error MUST NOT reflect raw body excerpts
    returnErrorBody = true;
    const byokErr = await handler({
      method: 'POST',
      headers: {
        'x-vercel-forwarded-for': '198.51.100.9',
        'x-byok-api-key': 'sk-byok-demo-987654321',
        'x-byok-base-url': 'https://api.openai.com/v1',
      },
      body: { messages: [{ role: 'user', content: 'trigger error' }] },
    });
    expect(byokErr.status).toBe(500);
    expect(String(byokErr.body.message)).not.toContain('SENSITIVE_INTERNAL_METADATA_PAYLOAD');
    returnErrorBody = false;

    // Unsafe BYOK URL rejected with 400 (from fresh IP)
    const ssrfRes = await handler({
      method: 'POST',
      headers: {
        'x-forwarded-for': '198.51.100.2',
        'x-byok-api-key': 'sk-byok-demo-987654321',
        'x-byok-base-url': 'https://localhost./v1',
      },
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(ssrfRes.status).toBe(400);
    expect(ssrfRes.body.code).toBe('INVALID_BYOK_BASE_URL');

    // Oversized payload rejected with 413
    const tooLarge = await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.3' },
      rawBodyBytes: 128 * 1024,
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('enables AI assistant by default, uses sessionStorage-only BYOK, removes compact PersonaSwitcher, and excludes avatars/ from SPA rewrite', () => {
    expect(resolveAiFeaturesEnabled(undefined)).toBe(true);
    expect(resolveAiFeaturesEnabled('true')).toBe(true);
    expect(resolveAiFeaturesEnabled('false')).toBe(false);

    const aiPanelSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/AiAssistantPanel.tsx'),
      'utf8',
    );
    expect(aiPanelSrc).toContain('sessionStorage');
    expect(aiPanelSrc).not.toMatch(/\blocalStorage\s*\./);

    const shellSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/WorkbenchShell.tsx'),
      'utf8',
    );
    expect(shellSrc).not.toContain('PersonaSwitcher');

    const vercelCfg = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf8'),
    ) as { rewrites: Array<{ source: string; destination: string }> };
    expect(vercelCfg.rewrites[0]?.source).toBe('/((?!api/|avatars/).*)');
  });
});
