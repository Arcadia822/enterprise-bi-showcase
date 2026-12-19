import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { HeartbeatGuard } from '../packages/analytics-core/src/heartbeat-guard.ts';
import {
  SHOWCASE_PERSONAS,
  ShowcaseSandboxEngine,
  type ShowcaseDirectoryFile,
  type ShowcaseManifestFile,
} from '../domains/novapulse/web/showcase/sandbox-store.ts';
import { createShowcaseFetch } from '../domains/novapulse/web/showcase/mock-api.ts';
import {
  isLakehouseExpensesRawRowAllowedByDataSource,
  isLakehouseLedgerRawRowAllowedByDataSource,
} from '../domains/novapulse/web/lib/permissions-scope.ts';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const SHOWCASE_DATA_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'showcase-data');

function loadStaticFixtures(): {
  directory: ShowcaseDirectoryFile;
  manifest: ShowcaseManifestFile;
} {
  const directory = JSON.parse(
    fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'directory.json'), 'utf8'),
  ) as ShowcaseDirectoryFile;
  const manifest = JSON.parse(
    fs.readFileSync(path.join(SHOWCASE_DATA_DIR, 'manifest.json'), 'utf8'),
  ) as ShowcaseManifestFile;
  return { directory, manifest };
}

function createTestEngine(): ShowcaseSandboxEngine {
  const { directory, manifest } = loadStaticFixtures();
  const engine = new ShowcaseSandboxEngine(async () => new Response('', { status: 404 }));
  engine.seedStaticData(directory, manifest);
  return engine;
}

describe('NovaPulse BI Showcase V3 Permissions Sandbox', () => {
  test('provides 5 distinct personas with progressive RBAC & V3 RLS scopes', () => {
    const engine = createTestEngine();
    expect(SHOWCASE_PERSONAS.length).toBe(5);

    // 1. SuperAdmin (林致远)
    engine.switchPersona('np_u01');
    const adminEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    expect(adminEff.isAdmin).toBe(true);
    expect(adminEff.allowedPages).toContain('*');

    // 2. APAC Regional Director (苏明月)
    engine.switchPersona('np_u02');
    const eastEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    expect(eastEff.isAdmin).toBe(false);
    expect(eastEff.variables.allowedValues).toContain('east_delivery');
    const eastAuthz = engine.buildTwoLayerAuthz(engine.getActiveIdentity());
    expect(eastAuthz.layer1.detailDrilldownScope).toBe('scoped');
    expect(eastAuthz.slices.find((s) => s.name === 'projects')?.compiledWhere.sql).not.toBe('1 = 1');

    // 3. Project Manager (陈景行) — labor_cost denied & people-cost hidden
    engine.switchPersona('np_u03');
    const pmEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    expect(pmEff.isAdmin).toBe(false);
    expect(pmEff.allowedPages).not.toContain('people-cost');
    expect(pmEff.dataSources.labor_cost?.allowed).toBe(false);
    expect(pmEff.dataSources.contracts?.allowed).toBe(true);

    // Verify EXP_LABOR_COST raw row filtering AND partitioned SQL exclude labor cost for np_u03
    const laborRow = {
      direction: 'OUTFLOW',
      cashflow_item_code: 'EXP_LABOR_COST',
      cashflow_item: '用工成本 / 离职补偿金',
      outflow_bucket: 'exp_labor',
      l1_dept_id: 'DEPT_SOUTH_SOLUTIONS',
      attribution_dept: '东南亚与中东方案部',
      is_period_expense: false,
    };
    const generalExpenseRow = {
      direction: 'OUTFLOW',
      cashflow_item_code: 'EXP_PROJ_PROC',
      cashflow_item: '项目采购 / 采购03',
      outflow_bucket: 'exp_proc',
      l1_dept_id: 'DEPT_SOUTH_SOLUTIONS',
      attribution_dept: '东南亚与中东方案部',
      is_period_expense: false,
    };
    expect(isLakehouseExpensesRawRowAllowedByDataSource(laborRow, pmEff)).toBe(false);
    expect(isLakehouseLedgerRawRowAllowedByDataSource(laborRow, pmEff)).toBe(false);
    expect(isLakehouseExpensesRawRowAllowedByDataSource(generalExpenseRow, pmEff)).toBe(true);
    const pmAuthz = engine.buildTwoLayerAuthz(engine.getActiveIdentity());
    const pmExpSql = pmAuthz.slices.find((s) => s.name === 'expenses')?.compiledWhere.sql ?? '';
    expect(pmExpSql).toContain("NOT ((outflow_bucket = 'exp_labor'");

    // 4. Finance Analyst (周安宁) — full group data, non-admin
    engine.switchPersona('np_u04');
    const finEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    expect(finEff.isAdmin).toBe(false);
    expect(finEff.allowedPages).toContain('departments');
    expect(finEff.allowedPages).toContain('pivot');
    expect(finEff.dataSources.collections?.mode).toBe('all');

    // 5. Restricted Viewer (顾晓禾) — minimal read-only pages + mixed ledger excludes OUTFLOW
    engine.switchPersona('np_u05');
    const viewerEff = engine.resolveEffectiveForIdentity(engine.getActiveIdentity());
    expect(viewerEff.isAdmin).toBe(false);
    expect(viewerEff.allowedPages).toEqual(['overview-today']);
    expect(viewerEff.allowedPages).not.toContain('projects');
    expect(viewerEff.allowedPages).not.toContain('people-cost');
    expect(viewerEff.dataSources.expenses?.allowed).toBe(false);
    const viewerAuthz = engine.buildTwoLayerAuthz(engine.getActiveIdentity());
    const viewerLedgerSql = viewerAuthz.slices.find((s) => s.name === 'latest_day_detail')?.compiledWhere.sql ?? '';
    expect(viewerLedgerSql).toContain("direction = 'INFLOW'");
    expect(viewerLedgerSql).not.toContain("direction = 'OUTFLOW'");
  });

  test('live V3 rule & role edits immediately affect persona effective permissions and reset restores defaults', () => {
    const engine = createTestEngine();

    // Test member role assignment mutation (single + batch) without TypeError
    const assignRes = engine.updateUserRoles({
      userId: 'np_u05',
      roleIds: ['role_finance_analyst'],
    });
    expect(assignRes.ok).toBe(true);
    engine.switchPersona('np_u05');
    expect(engine.resolveEffectiveForIdentity(engine.getActiveIdentity()).allowedPages).toContain('pivot');

    // Reset back to defaults
    engine.resetDemoSandbox();
    expect(engine.getState().activePersonaId).toBe('np_u01');
    engine.switchPersona('np_u05');
    expect(engine.resolveEffectiveForIdentity(engine.getActiveIdentity()).allowedPages).not.toContain('projects');

    // Switch to Admin and edit rule_restricted_viewer_scope to grant /projects
    engine.switchPersona('np_u01');
    const existingRule = engine
      .getState()
      .config.rules?.find((r) => r.id === 'rule_restricted_viewer_scope');
    expect(existingRule).toBeDefined();

    const editRes = engine.upsertRule('rule_restricted_viewer_scope', {
      name: existingRule!.name,
      description: existingRule!.description,
      enabled: true,
      scope: existingRule!.scope,
      pageConfigs: {
        ...existingRule!.pageConfigs,
        projects: { variantMode: 'inherit' },
      },
      dataSourcePolicies: existingRule!.dataSourcePolicies,
    });
    expect(editRes.ok).toBe(true);

    // Switch back to np_u05 — /projects is IMMEDIATELY granted!
    engine.switchPersona('np_u05');
    expect(engine.resolveEffectiveForIdentity(engine.getActiveIdentity()).allowedPages).toContain('projects');

    // Reset Demo Data -> np_u05 returns to minimal scope and active user resets to np_u01
    engine.resetDemoSandbox();
    expect(engine.getState().activePersonaId).toBe('np_u01');
    engine.switchPersona('np_u05');
    expect(engine.resolveEffectiveForIdentity(engine.getActiveIdentity()).allowedPages).not.toContain('projects');
  });

  test('HeartbeatGuard stays synced across persona switch without false purge', async () => {
    const engine = createTestEngine();
    engine.switchPersona('np_u01');
    const adminHash = engine.computePermHash(engine.getActiveIdentity(), engine.getState().policyRevision);
    let purgedCount = 0;
    const guard = new HeartbeatGuard(
      () => {
        purgedCount += 1;
      },
      { securityEpoch: 1, permHash: adminHash },
    );
    expect(
      await guard.evaluate({
        ok: true,
        status: 'active',
        securityEpoch: 1,
        permHash: adminHash,
        dataVersion: '2026.12.17-showcase.2',
      }),
    ).toBe('ok');

    // Switch persona & sync HeartbeatGuard baseline as BiShellApp now does
    engine.switchPersona('np_u02');
    const eastHash = engine.computePermHash(engine.getActiveIdentity(), engine.getState().policyRevision);
    expect(eastHash).not.toBe(adminHash);
    guard.syncPolicyRevision(eastHash);

    const outcome = await guard.evaluate({
      ok: true,
      status: 'active',
      securityEpoch: 1,
      permHash: eastHash,
      dataVersion: '2026.12.17-showcase.2',
    });
    expect(outcome).toBe('ok');
    expect(purgedCount).toBe(0);
  });

  test('guards Object.prototype keys and retries ensureLoaded after transient failure', async () => {
    const engine = createTestEngine();
    // Must never throw TypeError on prototype keys like 'toString' or 'constructor'
    const sim = engine.simulateUser('toString');
    expect(sim.userId).toBe('toString');
    expect(sim.isAdmin).toBe(false);

    // ensureLoaded retries cleanly after an initial transient network error
    const { directory, manifest } = loadStaticFixtures();
    let attempts = 0;
    const flakyEngine = new ShowcaseSandboxEngine(async (input) => {
      attempts += 1;
      if (attempts <= 2) {
        return new Response('temporary error', { status: 503 });
      }
      const url = typeof input === 'string' ? input : input.toString();
      return new Response(JSON.stringify(url.includes('directory') ? directory : manifest), {
        status: 200,
      });
    });
    await expect(flakyEngine.ensureLoaded()).rejects.toThrow();
    await flakyEngine.ensureLoaded();
    expect(flakyEngine.getOrgStore().listUsers().length).toBeGreaterThanOrEqual(24);
  });

  test('mock API enforces loginAllowlist (403), admin authz (403), and signed-out 401 semantics', async () => {
    const engine = createTestEngine();
    const mockFetch = createShowcaseFetch(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/showcase-data/')) {
        const rel = url.slice('/showcase-data/'.length);
        const abs = path.join(SHOWCASE_DATA_DIR, rel);
        return new Response(fs.readFileSync(abs), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }, engine);

    const sessionRes = await mockFetch('/api/auth/session');
    expect(sessionRes.status).toBe(200);
    const sessionJson = (await sessionRes.json()) as { ok: boolean; user: { userId: string } };
    expect(sessionJson.ok).toBe(true);
    expect(sessionJson.user.userId).toBe('np_u01');

    const manifestRes = await mockFetch('/api/datasets/manifest?format=parquet');
    expect(manifestRes.status).toBe(200);
    const manifestJson = (await manifestRes.json()) as { domainId: string; slices: unknown[] };
    expect(manifestJson.domainId).toBe('novapulse');
    expect(manifestJson.slices.length).toBe(13);

    // Restrict login allowlist to only np_u01 & np_u02 -> np_u05 login must return 403 LOGIN_NOT_ALLOWED
    const allowRes = await mockFetch('/api/admin/permissions/login-allowlist', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'allowlist',
        allowedUserIds: ['np_u01', 'np_u02'],
        allowedEmails: [],
        allowedDeptIds: [],
      }),
    });
    expect(allowRes.status).toBe(200);

    const deniedLogin = await mockFetch('/api/auth/mock/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personaId: 'np_u05' }),
    });
    expect(deniedLogin.status).toBe(403);
    const deniedJson = (await deniedLogin.json()) as { ok: boolean; code: string };
    expect(deniedJson.code).toBe('LOGIN_NOT_ALLOWED');

    // Non-admin persona np_u02 must get 403 FORBIDDEN on /api/admin/permissions/config
    const loginEast = await mockFetch('/api/auth/mock/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personaId: 'np_u02' }),
    });
    expect(loginEast.status).toBe(200);
    const nonAdminCfg = await mockFetch('/api/admin/permissions/config');
    expect(nonAdminCfg.status).toBe(403);

    // Sign out -> session, refresh, and heartbeat return HTTP 401
    const logoutRes = await mockFetch('/api/auth/logout', { method: 'POST' });
    expect(logoutRes.status).toBe(200);
    expect((await mockFetch('/api/auth/session')).status).toBe(401);
    expect((await mockFetch('/api/auth/heartbeat')).status).toBe(401);
    expect((await mockFetch('/api/auth/refresh', { method: 'POST' })).status).toBe(401);
  });
});
