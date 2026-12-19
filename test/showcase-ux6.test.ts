import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_INITIAL_UNREAD_COUNT,
  MAX_DAILY_ACTIVITY_ITEMS,
  curateActivitiesPerDay,
  isActivityItemUnread,
  resolveDefaultUnreadIdSet,
} from '../domains/novapulse/web/pages/activities-unread.ts';
import { translations } from '../domains/novapulse/web/i18n/translations.ts';
import {
  SHOWCASE_PERSONAS,
  ShowcaseSandboxEngine,
  type ShowcaseDirectoryFile,
  type ShowcaseManifestFile,
} from '../domains/novapulse/web/showcase/sandbox-store.ts';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_L2_DEPARTMENTS,
} from '../domains/novapulse/contracts/domain-taxonomy.ts';
import {
  buildAuthorizedBootstrapDataset,
  unpackShowcaseBootstrap,
  type ShowcaseBootstrapBundle,
} from '../domains/novapulse/web/showcase/bootstrap-loader.ts';
import { buildAiGroundedAnswer } from '../domains/novapulse/web/components/workbench/AiAssistantPanel.tsx';
import type { DirectoryUserItem, RouteId } from '../domains/novapulse/web/data/types.ts';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const SHOWCASE_DATA_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'showcase-data');

function oklchToRelativeLuminance(L: number, C: number, H: number): number {
  const hRad = (H * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = Math.max(0, Math.min(1, +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s));
  const g = Math.max(0, Math.min(1, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s));
  const bl = Math.max(0, Math.min(1, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s));
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function wcagContrast(c1: [number, number, number], c2: [number, number, number]): number {
  const l1 = oklchToRelativeLuminance(...c1);
  const l2 = oklchToRelativeLuminance(...c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('SHOWCASE-UX6: World Map Redesign, Placement & Tooltip', () => {
  test('removes legend, connection arcs, office-hub titles, and fixed sidebar; uses hover/tap tooltip', () => {
    const mapTsx = fs.readFileSync(
      path.join(REPO_ROOT, 'packages/ui-kit/src/arc/blocks/office-map/office-map.tsx'),
      'utf8',
    );
    const mapCss = fs.readFileSync(
      path.join(REPO_ROOT, 'packages/ui-kit/src/arc/blocks/office-map/office-map.module.css'),
      'utf8',
    );

    expect(mapTsx).not.toContain('buildArcPath');
    expect(mapTsx).not.toContain('mapLegend');
    expect(mapTsx).not.toContain('<aside');
    expect(mapTsx).not.toContain('全球办公枢纽');
    expect(mapTsx).not.toContain('Global Office');
    expect(mapTsx).toContain('data-testid="office-map-tooltip"');
    expect(mapCss).not.toContain('.mapLegend');
    expect(mapCss).not.toContain('.sidebar');
    expect(mapCss).toContain('.tooltip');
  });

  test('places OfficeMap below the 4 KPI cards and first visualization row on all 3 overview pages', () => {
    const checks: Array<{ file: string; firstChartMarker: string; mapMarker: string }> = [
      {
        file: 'domains/novapulse/web/pages/OverviewPage.tsx',
        firstChartMarker: 't.overview.cumulativeCurveTitle',
        mapMarker: 'data-testid="year-office-map"',
      },
      {
        file: 'domains/novapulse/web/pages/MonthOverviewPage.tsx',
        firstChartMarker: 'Daily Cashflow Cadence',
        mapMarker: 'data-testid="month-office-map"',
      },
      {
        file: 'domains/novapulse/web/pages/TodayOverviewPage.tsx',
        firstChartMarker: 'Today vs 30-Day Daily Average',
        mapMarker: 'data-testid="today-office-map"',
      },
    ];

    for (const c of checks) {
      const src = fs.readFileSync(path.join(REPO_ROOT, c.file), 'utf8');
      expect(src).not.toContain('全球办公枢纽');
      expect(src).not.toContain('Global Office Hubs');
      expect(src).not.toContain('Global Office Footprint');

      const gridStart = src.lastIndexOf('<DashboardGrid>');
      expect(gridStart).toBeGreaterThan(-1);
      const jsx = src.slice(gridStart);
      const kpiIdx = jsx.indexOf('span={3}');
      const chartIdx = jsx.indexOf(c.firstChartMarker);
      const mapIdx = jsx.indexOf(c.mapMarker);
      expect(kpiIdx).toBeGreaterThan(-1);
      expect(chartIdx).toBeGreaterThan(kpiIdx);
      expect(mapIdx).toBeGreaterThan(chartIdx);
    }
  });
});

describe('SHOWCASE-UX6: Activities Default Unread (Top 3) & Daily 3-5 Curation', () => {
  test('marks only top 3 items unread by default and respects persisted read state', () => {
    expect(DEFAULT_INITIAL_UNREAD_COUNT).toBe(3);
    const items = Array.from({ length: 10 }, (_, idx) => ({ id: `act-${idx + 1}` }));
    const defaultUnread = resolveDefaultUnreadIdSet(items);
    expect(defaultUnread.size).toBe(3);

    const readIds = new Set<string>();
    const initialUnreadIds = items.filter((it) => isActivityItemUnread(it.id, defaultUnread, readIds));
    expect(initialUnreadIds.map((it) => it.id)).toEqual(['act-1', 'act-2', 'act-3']);

    readIds.add('act-1');
    const afterClick = items.filter((it) => isActivityItemUnread(it.id, defaultUnread, readIds));
    expect(afterClick.map((it) => it.id)).toEqual(['act-2', 'act-3']);
  });

  test('curates busy days down to 3-5 diverse high-signal items per day', () => {
    expect(MAX_DAILY_ACTIVITY_ITEMS).toBeGreaterThanOrEqual(3);
    expect(MAX_DAILY_ACTIVITY_ITEMS).toBeLessThanOrEqual(5);

    const sampleItems = [
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `d1-rec-${i}`,
        date: '2026-12-17',
        kind: i % 2 === 0 ? 'receipt' : 'spend',
        sortOrder: i % 2 === 0 ? 4 : 5,
        amountValue: (i + 1) * 100_000,
      })),
      { id: 'd1-ms-1', date: '2026-12-17', kind: 'milestone', sortOrder: 3 },
      { id: 'd1-risk-1', date: '2026-12-17', kind: 'risk', sortOrder: 3, isHighRisk: true, amountValue: 500_000 },
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `d2-rec-${i}`,
        date: '2026-12-16',
        kind: 'receipt',
        sortOrder: 4,
        amountValue: (i + 1) * 50_000,
      })),
    ];

    const curated = curateActivitiesPerDay(sampleItems);
    const d1 = curated.filter((it) => it.date === '2026-12-17');
    const d2 = curated.filter((it) => it.date === '2026-12-16');
    expect(d1.length).toBeGreaterThanOrEqual(3);
    expect(d1.length).toBeLessThanOrEqual(5);
    expect(d2.length).toBeGreaterThanOrEqual(3);
    expect(d2.length).toBeLessThanOrEqual(5);
    // Ensures diverse kinds (risk, milestone, receipt, spend) are preserved on today
    const d1Kinds = new Set(d1.map((it) => it.kind));
    expect(d1Kinds.has('risk')).toBe(true);
    expect(d1Kinds.has('milestone')).toBe(true);
    expect(d1Kinds.has('receipt')).toBe(true);
  });
});

describe('SHOWCASE-UX6: Dark Theme 3-Layer Surface & WCAG AA+ Contrast Calibration', () => {
  test('verifies dark surface luminance ladder and text contrast ratios (>=11:1 / >=6:1 / >=4.5:1)', () => {
    const foundationCss = fs.readFileSync(
      path.join(REPO_ROOT, 'packages/ui-kit/src/arc/foundation.css'),
      'utf8',
    );
    const factoryCss = fs.readFileSync(
      path.join(REPO_ROOT, 'packages/ui-kit/src/theme/factory-themes.css'),
      'utf8',
    );
    expect(foundationCss).toContain('--background: oklch(14.5% .008 265)');
    expect(foundationCss).toContain('--surface: oklch(20.5% .009 265)');
    expect(foundationCss).toContain('--surface-raised: oklch(27.8% .011 265)');
    expect(factoryCss).toContain('--background: oklch(0.145 0.008 265)');
    expect(factoryCss).toContain('--panel: oklch(0.205 0.009 265)');
    expect(factoryCss).toContain('--popover: oklch(0.278 0.011 265)');

    const canvas: [number, number, number] = [0.145, 0.008, 265];
    const card: [number, number, number] = [0.205, 0.009, 265];
    const floating: [number, number, number] = [0.278, 0.011, 265];
    const primary: [number, number, number] = [0.955, 0.004, 265];
    const secondary: [number, number, number] = [0.815, 0.009, 265];
    const muted: [number, number, number] = [0.715, 0.01, 265];

    // 3-layer distinct surface steps
    expect(card[0] - canvas[0]).toBeGreaterThanOrEqual(0.05);
    expect(floating[0] - card[0]).toBeGreaterThanOrEqual(0.06);

    for (const surface of [canvas, card, floating]) {
      expect(wcagContrast(primary, surface)).toBeGreaterThanOrEqual(11);
      expect(wcagContrast(secondary, surface)).toBeGreaterThanOrEqual(6);
      expect(wcagContrast(muted, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('SHOWCASE-UX6: AI Dialog Clean Header & Page-Aware ZH/EN Preset Prompts', () => {
  test('removes MCP local sandbox badge and MCP greeting copy, and populates ZH/EN prompts for all workspace pages', () => {
    const aiSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/AiAssistantPanel.tsx'),
      'utf8',
    );
    expect(aiSrc).not.toContain('浏览器 MCP 本地沙盒');
    expect(aiSrc).not.toContain('Local MCP Sandbox');
    expect(aiSrc).not.toContain('ai-mcp-status-pill');
    expect(aiSrc).not.toContain('V3 权限受控 MCP 工具');
    expect(aiSrc).not.toContain('V3-scoped MCP tools active');

    const activeRoutes: RouteId[] = [
      'overview',
      'overview-month',
      'overview-today',
      'activities',
      'departments',
      'projects',
      'clients',
      'dept-table',
      'people-table',
      'pivot',
      'funnel',
      'people-cost',
      'manager-efficiency',
      'project-detail',
      'person-detail',
      'department-detail',
      'client-detail',
      'permissions',
    ];

    for (const route of activeRoutes) {
      const zh = translations.zh.ai.suggestions[route];
      const en = translations.en.ai.suggestions[route];
      expect(zh.length).toBeGreaterThanOrEqual(3);
      expect(en.length).toBeGreaterThanOrEqual(3);
      expect(zh[0]).not.toBe(en[0]);
    }
    // Different pages produce distinct prompts
    expect(translations.zh.ai.suggestions.overview).not.toEqual(translations.zh.ai.suggestions.projects);
    expect(translations.en.ai.suggestions.overview).not.toEqual(translations.en.ai.suggestions.permissions);
  });

  test('routes all 3 /permissions ZH and EN preset prompts accurately to bi_get_active_permissions', () => {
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

    const engine = new ShowcaseSandboxEngine(async () => new Response('', { status: 404 }));
    engine.seedStaticData(directory, manifest);
    engine.switchPersona('np_u01');
    const eff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    const { dataset } = buildAuthorizedBootstrapDataset({
      bootstrap,
      effectivePermissions: eff,
      taxonomy: engine.buildTaxonomyManifest(),
    });

    for (const locale of ['zh', 'en'] as const) {
      const ctx = {
        locale,
        role: 'ops_admin' as const,
        departmentScope: 'all' as const,
        dataset,
        effectivePermissions: eff,
        allowPeriodExpenseDetail: true,
        directoryUsers,
        getDepartmentLabel: (k: string) => k,
        getCategoryLabel: (k: string) => k,
        formatCompactCurrency: (n: number) => `¥${Math.round(n)}`,
        formatCurrency: (n: number) => `¥${Math.round(n)}`,
        maskText: (s: string) => s,
        maskName: (s: string) => s,
        maskProject: (s: string) => s,
        maskContract: (s: string) => s,
      };
      const prompts = translations[locale].ai.suggestions.permissions;
      expect(prompts.length).toBe(3);

      const ans0 = buildAiGroundedAnswer(prompts[0]!, ctx);
      expect(ans0.mcpToolKey).toBe('bi_get_active_permissions');

      const ans1 = buildAiGroundedAnswer(prompts[1]!, ctx);
      expect(ans1.mcpToolKey).toBe('bi_get_active_permissions');
      expect(ans1.markdown).toContain(locale === 'zh' ? '亚太大区交付部' : 'APAC Delivery');
      expect(ans1.markdown).not.toContain('全球项目区域收支分布');

      const ans2 = buildAiGroundedAnswer(prompts[2]!, ctx);
      expect(ans2.mcpToolKey).toBe('bi_get_active_permissions');
      expect(ans2.markdown).toContain('org_self_and_descendants');
      expect(ans2.markdown).toContain('period_expenses');
    }
  });
});

describe('SHOWCASE-UX6: Global Data Consistency Across Org Tree, Projects, People & Permissions', () => {
  test('aligns taxonomy, directory.json, bootstrap.json, personas, and default V3 rules to global business units', () => {
    const legacyLabels = ['华东交付部', '华南方案部', '华北政务部', '西南行业部', '华东大区总监'];

    // 1. Taxonomy L1 & L2 labels
    for (const bu of NOVAPULSE_BUSINESS_UNITS) {
      for (const old of legacyLabels) {
        expect(bu.labelZh).not.toContain(old);
      }
    }
    for (const l2 of NOVAPULSE_L2_DEPARTMENTS) {
      for (const old of legacyLabels) {
        expect(l2.labelZh).not.toContain(old);
      }
    }

    // 2. Personas & V3 default rules/roles
    const directory = JSON.parse(
      fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'directory.json'), 'utf8'),
    ) as ShowcaseDirectoryFile;
    const manifest = JSON.parse(
      fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'manifest.json'), 'utf8'),
    ) as ShowcaseManifestFile;
    const rawBootstrap = JSON.parse(
      fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'bootstrap.json'), 'utf8'),
    ) as ShowcaseBootstrapBundle;
    const bootstrap = unpackShowcaseBootstrap(rawBootstrap);

    for (const persona of SHOWCASE_PERSONAS) {
      for (const old of legacyLabels) {
        expect(persona.badgeZh).not.toContain(old);
        expect(persona.deptLabelZh).not.toContain(old);
        expect(persona.descZh).not.toContain(old);
      }
    }

    const engine = new ShowcaseSandboxEngine(async () => new Response('', { status: 404 }));
    engine.seedStaticData(directory, manifest);
    const state = engine.getState();
    for (const r of state.config.roles ?? []) {
      for (const old of legacyLabels) {
        expect(r.name).not.toContain(old);
        expect(r.description ?? '').not.toContain(old);
      }
    }
    for (const rule of state.config.rules ?? []) {
      for (const old of legacyLabels) {
        expect(rule.name).not.toContain(old);
        expect(rule.description ?? '').not.toContain(old);
      }
    }

    // 3. Directory departments & bootstrap projects/collections/expenses strictly use global L1 names
    const globalDeptNames = new Set(NOVAPULSE_BUSINESS_UNITS.map((b) => b.labelZh));
    for (const dept of directory.departments) {
      for (const old of legacyLabels) {
        expect(dept.name).not.toContain(old);
      }
    }
    expect(bootstrap.projects.length).toBe(36);
    const projectRegions = new Set<string>();
    for (const p of bootstrap.projects) {
      expect(globalDeptNames.has(String(p.dept_name))).toBe(true);
      projectRegions.add(String(p.region_key));
    }
    // Global footprint spans APAC, North America, Europe, Middle East, and LATAM
    expect(projectRegions.has('mainland')).toBe(true);
    expect(projectRegions.has('southeast_asia')).toBe(true);
    expect(projectRegions.has('europe')).toBe(true);
    expect(projectRegions.has('north_america')).toBe(true);
    expect(projectRegions.has('middle_east_africa')).toBe(true);
    expect(projectRegions.has('latin_america')).toBe(true);

    // Every project's account manager & PM exist in directory.json
    const userIds = new Set(directory.users.map((u) => u.userId));
    for (const p of bootstrap.projects) {
      expect(userIds.has(String(p.account_manager_id))).toBe(true);
      expect(userIds.has(String(p.pm_user_id))).toBe(true);
    }
  });
});
