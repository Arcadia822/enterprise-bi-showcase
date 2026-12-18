import {
  type AdminPermissionsConfigResponse,
  type AdminPermissionsRoleMutationResponse,
  type AdminPermissionsRolesResponse,
  type AdminPermissionsRuleMutationResponse,
  type AdminPermissionsRulesResponse,
  type AdminPermissionsSimulateResponse,
  type AdminPermissionsUpdateResponse,
  type AuthProvidersResponse,
  type DatasetManifestResponse,
  type SliceManifestItem,
} from '@local-bi/contracts';
import {
  NOVAPULSE_PERMISSIONS_CATALOG,
  NOVAPULSE_SLICES,
} from '../../contracts/index.ts';
import {
  ShowcaseSandboxEngine,
  getOwnAssignedRoles,
  getShowcaseSandboxEngine,
} from './sandbox-store.ts';
import {
  SHOWCASE_ANCHOR_DATE,
  computeShowcaseDeltaDays,
  shiftIsoDate,
  shiftIsoTimestamp,
} from './date-shift.ts';
import {
  buildAuthorizedBootstrapDataset,
  loadShowcaseBootstrap,
} from './bootstrap-loader.ts';
import {
  executeShowcaseMcpTool,
  listAuthorizedMcpTools,
} from './mcp-tool-runner.ts';

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function errorResponse(status: number, code: string, message: string): Response {
  return jsonResponse({ ok: false, code, message }, status);
}

async function parseRequestJson(init?: RequestInit): Promise<Record<string, unknown>> {
  if (!init?.body) return {};
  if (typeof init.body === 'string') {
    try {
      const parsed = JSON.parse(init.body) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function resolveRequestUrl(input: RequestInfo | URL): URL {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
  if (typeof input === 'string') {
    return new URL(input, origin);
  }
  if (input instanceof URL) {
    return input;
  }
  return new URL(input.url, origin);
}

function resolveRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

export function createShowcaseFetch(
  rawFetch: typeof fetch,
  engine: ShowcaseSandboxEngine = getShowcaseSandboxEngine(rawFetch),
): typeof fetch {
  const showcaseFetch: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = resolveRequestUrl(input);
    const pathname = url.pathname;
    const method = resolveRequestMethod(input, init);

    // Always allow real Vercel Serverless AI chat proxy to pass through to network
    if (pathname === '/api/ai/chat') {
      return rawFetch(input, init);
    }

    const isIntercepted =
      pathname.startsWith('/api/') ||
      pathname.startsWith('/slices/') ||
      pathname === '/healthz' ||
      pathname === '/readyz' ||
      pathname.startsWith('/agent-guide/');

    if (!isIntercepted) {
      return rawFetch(input, init);
    }

    await engine.ensureLoaded();
    const state = engine.getState();

    const requireActiveSession = () => {
      if (state.signedOut) {
        return { ok: false as const, response: errorResponse(401, 'UNAUTHENTICATED', 'Authentication required') };
      }
      const identity = engine.getActiveIdentity();
      const eff = engine.resolveEffectiveForIdentity(identity);
      if (eff.loginAllowed === false) {
        return {
          ok: false as const,
          response: jsonResponse(
            {
              ok: false,
              code: 'LOGIN_NOT_ALLOWED',
              message: 'Account is not permitted to access this workspace',
              action: 'PURGE_LOCAL_CACHE',
            },
            403,
          ),
        };
      }
      return { ok: true as const, identity, eff };
    };

    const requireAdminSession = () => {
      const authed = requireActiveSession();
      if (!authed.ok) return authed;
      if (!authed.eff.isAdmin) {
        return { ok: false as const, response: errorResponse(403, 'FORBIDDEN', 'Administrator access required') };
      }
      return authed;
    };

    // 1. Health & Readiness
    if (pathname === '/healthz' || pathname === '/readyz') {
      return jsonResponse({ ok: true, mode: 'showcase-static', version: engine.getManifestFile().dataVersion });
    }

    // 2. Agent guide static markdown fallback
    if (pathname.startsWith('/agent-guide/')) {
      return new Response('# NovaPulse BI Interactive Showcase\n\nPure static frontend demo.\n', {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      });
    }

    // 3. Static Parquet slice forwarding
    if (pathname.startsWith('/slices/')) {
      const sliceRel = pathname.replace(/^\/slices\//, '');
      const cleanRel = sliceRel.replace(/^[^/]+\//, '');
      const manifest = engine.getManifestFile();
      const targetArtifact =
        manifest.artifacts[sliceRel] ??
        manifest.artifacts[cleanRel] ??
        Object.values(manifest.artifacts).find((a) => sliceRel.endsWith(a.path));
      if (!targetArtifact) {
        return errorResponse(404, 'SLICE_NOT_FOUND', `Slice not found: ${sliceRel}`);
      }
      return rawFetch(targetArtifact.url, { method: 'GET', signal: init?.signal });
    }

    // 4. Auth Endpoints
    if (method === 'GET' && pathname === '/api/auth/providers') {
      const payload: AuthProvidersResponse = {
        ok: true,
        activeProvider: 'mock',
        providerDisplayName: 'NovaPulse 演示身份',
        supportsMockLogin: true,
        guestEnabled: false,
        mockPersonas: engine.getMockPersonaSummaries(),
      };
      return jsonResponse(payload);
    }

    if (method === 'GET' && pathname === '/api/auth/session') {
      if (state.signedOut) {
        return jsonResponse({ ok: false, code: 'UNAUTHENTICATED', message: 'Signed out' }, 401);
      }
      const identity = engine.getActiveIdentity();
      const eff = engine.resolveEffectiveForIdentity(identity);
      if (eff.loginAllowed === false) {
        return jsonResponse(
          {
            ok: false,
            code: 'LOGIN_NOT_ALLOWED',
            message: 'Account is not in login allowlist',
            action: 'PURGE_LOCAL_CACHE',
          },
          403,
        );
      }
      const permHash = engine.computePermHash(identity, state.policyRevision);
      const now = Date.now();
      return jsonResponse({
        ok: true,
        user: identity,
        session: {
          sessionId: `np_sess_${identity.userId}`,
          provider: 'mock',
          createdAt: now - 60_000,
          expiresAt: now + 86_400_000,
          securityEpoch: state.securityEpoch,
          permHash,
          policyRevision: state.policyRevision,
          isGuest: false,
        },
        policyRevision: state.policyRevision,
        accessToken: `np_token_${identity.userId}_${state.policyRevision}`,
        tokenType: 'Bearer',
        expiresIn: 86400,
      });
    }

    if (method === 'POST' && pathname === '/api/auth/refresh') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const { identity } = authed;
      const permHash = engine.computePermHash(identity, state.policyRevision);
      const now = Date.now();
      return jsonResponse({
        ok: true,
        accessToken: `np_token_${identity.userId}_${state.policyRevision}`,
        tokenType: 'Bearer',
        expiresIn: 86400,
        user: identity,
        session: {
          sessionId: `np_sess_${identity.userId}`,
          provider: 'mock',
          createdAt: now - 60_000,
          expiresAt: now + 86_400_000,
          securityEpoch: state.securityEpoch,
          permHash,
          policyRevision: state.policyRevision,
          isGuest: false,
        },
        policyRevision: state.policyRevision,
      });
    }

    if (method === 'GET' && pathname === '/api/auth/heartbeat') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const { identity } = authed;
      const permHash = engine.computePermHash(identity, state.policyRevision);
      return jsonResponse({
        ok: true,
        status: 'active',
        securityEpoch: state.securityEpoch,
        permHash,
        policyRevision: state.policyRevision,
        dataVersion: engine.getManifestFile().dataVersion,
        serverTime: Date.now(),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/mock/login') {
      const body = await parseRequestJson(init);
      const personaId =
        typeof body.personaId === 'string' && body.personaId.trim()
          ? body.personaId.trim()
          : 'np_u01';
      const candidateIdentity = engine.buildIdentityForUser(personaId);
      const candidateEff = engine.resolveEffectiveForIdentity(candidateIdentity);
      if (candidateEff.loginAllowed === false) {
        return errorResponse(403, 'LOGIN_NOT_ALLOWED', 'Account is not in login allowlist');
      }
      engine.switchPersona(personaId);
      const identity = engine.getActiveIdentity();
      const freshState = engine.getState();
      const permHash = engine.computePermHash(identity, freshState.policyRevision);
      const now = Date.now();
      return jsonResponse({
        ok: true,
        accessToken: `np_token_${identity.userId}_${freshState.policyRevision}`,
        tokenType: 'Bearer',
        expiresIn: 86400,
        user: identity,
        session: {
          sessionId: `np_sess_${identity.userId}`,
          provider: 'mock',
          createdAt: now,
          expiresAt: now + 86_400_000,
          securityEpoch: freshState.securityEpoch,
          permHash,
          policyRevision: freshState.policyRevision,
          isGuest: false,
        },
        policyRevision: freshState.policyRevision,
      });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      engine.signOut();
      return jsonResponse({ ok: true });
    }

    if (method === 'GET' && pathname === '/api/auth/sessions') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const now = Date.now();
      return jsonResponse({
        ok: true,
        sessions: [
          {
            sessionId: `np_sess_${authed.identity.userId}`,
            deviceName: 'NovaPulse Browser Sandbox',
            createdAt: new Date(now - 60_000).toISOString(),
            lastSeenAt: new Date(now).toISOString(),
            current: true,
          },
        ],
      });
    }

    if (method === 'POST' && (pathname === '/api/auth/sessions/revoke' || pathname === '/api/auth/device/revoke')) {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({ ok: true, revoked: true });
    }

    if (pathname.startsWith('/api/auth/device/')) {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({ ok: true, sessions: [], status: 'approved' });
    }

    // 5. Authz & Effective Permissions
    if (method === 'GET' && pathname === '/api/auth/permissions') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse(engine.buildTwoLayerAuthz(authed.identity));
    }

    if (method === 'GET' && pathname === '/api/permissions/effective') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse(authed.eff);
    }

    // 6. Dataset Manifest, Taxonomy, Domain Meta & In-Browser MCP Endpoints
    if (method === 'GET' && pathname === '/api/meta/domain') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({
        ok: true,
        domainId: 'novapulse',
        slices: NOVAPULSE_SLICES,
        mcpTools: listAuthorizedMcpTools(authed.eff),
      });
    }

    if (method === 'GET' && pathname === '/api/mcp/tools') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const manifestFile = engine.getManifestFile();
      const permHash = engine.computePermHash(authed.identity, state.policyRevision);
      return jsonResponse({
        ok: true,
        domainId: 'novapulse',
        dataVersion: manifestFile.dataVersion,
        securityEpoch: state.securityEpoch,
        permHash,
        tools: listAuthorizedMcpTools(authed.eff),
      });
    }

    if (method === 'POST' && pathname === '/api/mcp/call') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const body = await parseRequestJson(init);
      const toolName = typeof body.name === 'string' ? body.name.trim() : '';
      const toolArgs =
        body.arguments && typeof body.arguments === 'object' && !Array.isArray(body.arguments)
          ? (body.arguments as Record<string, unknown>)
          : {};
      if (!toolName) {
        return errorResponse(400, 'INVALID_MCP_REQUEST', 'Missing tool name');
      }
      const bootstrap = await loadShowcaseBootstrap(rawFetch, init?.signal ?? undefined);
      if (!bootstrap) {
        return errorResponse(503, 'DATASET_UNAVAILABLE', 'Showcase bootstrap dataset not available');
      }
      const taxonomy = engine.buildTaxonomyManifest();
      const { dataset } = buildAuthorizedBootstrapDataset({
        bootstrap,
        effectivePermissions: authed.eff,
        taxonomy,
      });
      const result = executeShowcaseMcpTool(toolName, toolArgs, {
        dataset,
        effectivePermissions: authed.eff,
        role: authed.eff.isAdmin ? 'ops_admin' : 'dept_head',
        locale: 'zh',
        directoryUsers: engine.getDirectoryUsers(undefined, 100),
        getDepartmentLabel: (key) => {
          if (key === 'all') return '全集团';
          const hit = taxonomy.departments.find((d) => d.key === key);
          return hit?.labelZh ?? String(key);
        },
      });
      const manifestFile = engine.getManifestFile();
      const permHash = engine.computePermHash(authed.identity, state.policyRevision);
      return jsonResponse(
        {
          ok: result.ok,
          domainId: 'novapulse',
          tool: result.tool,
          authorized: result.authorized,
          ...(result.deniedReason ? { deniedReason: result.deniedReason } : {}),
          readOnly: true,
          tier: 'domain',
          dataVersion: manifestFile.dataVersion,
          securityEpoch: state.securityEpoch,
          permHash,
          scopeNote: result.scopeNote,
          rowCount: result.rowCount,
          data: result.data,
        },
        result.authorized ? 200 : 403,
      );
    }

    if (method === 'GET' && pathname === '/api/datasets/taxonomy') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse(engine.buildTaxonomyManifest());
    }

    if (method === 'GET' && pathname === '/api/datasets/manifest') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const authz = engine.buildTwoLayerAuthz(authed.identity);
      const manifestFile = engine.getManifestFile();
      const authzBySlice = new Map(authz.slices.map((s) => [s.name, s]));
      const slices: SliceManifestItem[] = [];

      for (const desc of NOVAPULSE_SLICES) {
        const sliceAuthz = authzBySlice.get(desc.name);
        if (!sliceAuthz || !sliceAuthz.allowed) {
          continue;
        }
        const parquetRel = desc.lakeArtifact.replace(/\.json$/i, '.parquet');
        const artifact = manifestFile.artifacts[parquetRel];
        if (!artifact) {
          continue;
        }
        slices.push({
          name: desc.name,
          wave: desc.wave,
          authzLayer: desc.layer,
          format: 'parquet',
          url: artifact.url,
          sha256: artifact.sha256,
          byteSize: artifact.bytes,
          rowCount: artifact.rows,
          edgeCacheable: true,
        });
      }

      const anchorDate = manifestFile.anchorDate || SHOWCASE_ANCHOR_DATE;
      const deltaDays = computeShowcaseDeltaDays(anchorDate);
      const payload: DatasetManifestResponse = {
        domainId: 'novapulse',
        dataVersion: manifestFile.dataVersion,
        generatedAt: shiftIsoTimestamp(manifestFile.publishedAt, deltaDays),
        isDemoData: true,
        sourceMode: 'local-demo',
        permHash: authz.permHash,
        policyRevision: authz.policyRevision,
        securityEpoch: state.securityEpoch,
        taxonomyUrl: '/api/datasets/taxonomy',
        slices,
      };
      return jsonResponse(payload);
    }

    // 7. Organization Directory Endpoints
    if (method === 'GET' && pathname === '/api/org/directory') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({
        ok: true,
        snapshot: engine.getOrgStore().getSnapshot(),
      });
    }

    if (method === 'POST' && pathname === '/api/org/sync/reconcile') {
      const authed = requireAdminSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({
        ok: true,
        report: {
          mode: 'showcase-static',
          syncedAt: new Date().toISOString(),
          departmentsCount: engine.getOrgStore().listDepartments().length,
          usersCount: engine.getOrgStore().listUsers().length,
          added: 0,
          updated: 0,
          deactivated: 0,
        },
      });
    }

    if (method === 'GET' && pathname === '/api/directory/users') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const q = url.searchParams.get('q') ?? undefined;
      const rawLimit = Number(url.searchParams.get('limit') ?? '100');
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 100;
      const users = engine.getDirectoryUsers(q, limit);
      return jsonResponse({
        ok: true,
        providerId: 'mock',
        generatedAt: engine.getDirectoryFile().generatedAt,
        users,
        total: users.length,
        hasMore: false,
      });
    }

    // 8. Admin Permissions Workbench (V3 Live Sandbox — Admin Guarded)
    if (
      pathname.startsWith('/api/admin/permissions') ||
      pathname.startsWith('/api/permissions/users/')
    ) {
      const authed = requireAdminSession();
      if (!authed.ok) return authed.response;

      if (method === 'GET' && pathname === '/api/admin/permissions/config') {
        const payload: AdminPermissionsConfigResponse = {
          ok: true,
          policyRevision: state.policyRevision,
          config: state.config,
          catalog: NOVAPULSE_PERMISSIONS_CATALOG,
          protectedAdmins: engine.getProtectedAdmins(),
          envAdminSubjectIds: ['np_u01'],
          envAdminEmails: ['zhiyuan.lin@novapulse.demo'],
          currentAdminUserId: state.activePersonaId,
        };
        return jsonResponse(payload);
      }

      if (method === 'GET' && pathname === '/api/admin/permissions/simulate') {
        const targetUserId = url.searchParams.get('userId') ?? state.activePersonaId;
        const simulation = engine.simulateUser(targetUserId);
        const payload: AdminPermissionsSimulateResponse = {
          ok: true,
          simulation,
        };
        return jsonResponse(payload);
      }

      if ((method === 'PUT' || method === 'PATCH') && pathname === '/api/admin/permissions/login-allowlist') {
        const body = await parseRequestJson(init);
        const res = engine.updateLoginAllowlist(body);
        if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
        const payload: AdminPermissionsUpdateResponse = res;
        return jsonResponse(payload);
      }

      if (method === 'GET' && pathname === '/api/admin/permissions/roles') {
        const payload: AdminPermissionsRolesResponse = {
          ok: true,
          policyRevision: state.policyRevision,
          roles: state.config.roles ?? [],
          userRoleAssignments: state.config.userRoleAssignments ?? {},
        };
        return jsonResponse(payload);
      }

      if (method === 'POST' && pathname === '/api/admin/permissions/roles') {
        const body = await parseRequestJson(init);
        const res = engine.createRole(body);
        if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
        const payload: AdminPermissionsRoleMutationResponse = res;
        return jsonResponse(payload, 201);
      }

      if (pathname.startsWith('/api/admin/permissions/roles/')) {
        const roleId = decodeURIComponent(pathname.slice('/api/admin/permissions/roles/'.length));
        if (method === 'PUT' || method === 'PATCH') {
          const body = await parseRequestJson(init);
          const res = engine.updateRole(roleId, body);
          if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
          return jsonResponse(res);
        }
        if (method === 'DELETE') {
          const res = engine.deleteRole(roleId);
          if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
          return jsonResponse(res);
        }
      }

      if ((method === 'PUT' || method === 'PATCH') && pathname === '/api/admin/permissions/user-roles') {
        const body = await parseRequestJson(init);
        const res = engine.updateUserRoles(body);
        if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
        return jsonResponse(res);
      }

      if (
        (pathname.startsWith('/api/permissions/users/') || pathname.startsWith('/api/admin/permissions/users/')) &&
        pathname.endsWith('/roles')
      ) {
        const prefix = pathname.startsWith('/api/admin/')
          ? '/api/admin/permissions/users/'
          : '/api/permissions/users/';
        const userId = decodeURIComponent(pathname.slice(prefix.length, -'/roles'.length));
        if (method === 'GET') {
          const assigned = getOwnAssignedRoles(state.config.userRoleAssignments, userId);
          return jsonResponse({
            ok: true,
            policyRevision: state.policyRevision,
            userId,
            roleIds: assigned,
            hasExplicitAssignment: assigned.length > 0,
          });
        }
        if (method === 'PUT' || method === 'PATCH') {
          const body = await parseRequestJson(init);
          const res = engine.updateUserRoles({ userId, roleIds: body.roleIds });
          if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
          const updatedRoles = getOwnAssignedRoles(res.config.userRoleAssignments, userId);
          return jsonResponse({
            ok: true,
            policyRevision: res.policyRevision,
            userId,
            roleIds: updatedRoles,
            hasExplicitAssignment: updatedRoles.length > 0,
          });
        }
        if (method === 'DELETE') {
          const res = engine.updateUserRoles({ userId, roleIds: [] });
          if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
          return jsonResponse({
            ok: true,
            policyRevision: res.policyRevision,
            userId,
            deleted: true,
          });
        }
      }

      if (method === 'GET' && pathname === '/api/admin/permissions/rules') {
        const payload: AdminPermissionsRulesResponse = {
          ok: true,
          policyRevision: state.policyRevision,
          rules: state.config.rules ?? [],
        };
        return jsonResponse(payload);
      }

      if (method === 'POST' && pathname === '/api/admin/permissions/rules') {
        const body = await parseRequestJson(init);
        const res = engine.upsertRule(null, body);
        if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
        const payload: AdminPermissionsRuleMutationResponse = res;
        return jsonResponse(payload, 201);
      }

      if (pathname.startsWith('/api/admin/permissions/rules/')) {
        const ruleId = decodeURIComponent(pathname.slice('/api/admin/permissions/rules/'.length));
        if (method === 'PUT' || method === 'PATCH') {
          const body = await parseRequestJson(init);
          const res = engine.upsertRule(ruleId, body);
          if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
          return jsonResponse(res);
        }
        if (method === 'DELETE') {
          const res = engine.deleteRule(ruleId);
          if (!res.ok) return errorResponse(400, 'INVALID_PERMISSIONS_CONFIG', res.error);
          return jsonResponse(res);
        }
      }
    }

    // 9. Saved Views (localStorage-persisted)
    if (pathname === '/api/saved-views') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      if (method === 'GET') {
        const scope = url.searchParams.get('scope') ?? undefined;
        return jsonResponse({ ok: true, views: engine.listSavedViews(scope) });
      }
      if (method === 'POST') {
        const body = await parseRequestJson(init);
        const view = engine.upsertSavedView(null, body);
        return jsonResponse({ ok: true, view }, 201);
      }
    }
    if (pathname === '/api/saved-views/reorder' && (method === 'POST' || method === 'PUT')) {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({ ok: true });
    }
    if (pathname.startsWith('/api/saved-views/')) {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      const id = decodeURIComponent(pathname.slice('/api/saved-views/'.length));
      if (method === 'PUT' || method === 'PATCH') {
        const body = await parseRequestJson(init);
        const view = engine.upsertSavedView(id, body);
        return jsonResponse({ ok: true, view });
      }
      if (method === 'DELETE') {
        engine.deleteSavedView(id);
        return jsonResponse({ ok: true, deleted: true });
      }
    }

    // 10. Reports (Demo Routines & Channels)
    if (pathname === '/api/reports/channels') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({
        ok: true,
        channels: [
          {
            id: 'ch_showcase_exec',
            name: '经营例会演示频道',
            type: 'showcase_preview',
            enabled: true,
          },
        ],
      });
    }
    if (pathname === '/api/reports/routines') {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({ ok: true, routines: [] });
    }
    if (pathname.startsWith('/api/reports/routines/')) {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({ ok: true, status: 'completed' });
    }
    if (pathname === '/api/reports/runs' || pathname.startsWith('/api/reports/runs/')) {
      const authed = requireActiveSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({ ok: true, runs: [] });
    }

    // 11. System Status & Freshness (public status page)
    if (method === 'GET' && pathname === '/api/status') {
      const manifestFile = engine.getManifestFile();
      const anchorDate = manifestFile.anchorDate || SHOWCASE_ANCHOR_DATE;
      const deltaDays = computeShowcaseDeltaDays(anchorDate);
      const shiftedPublishedAt = shiftIsoTimestamp(manifestFile.publishedAt, deltaDays);
      const todayCompact = shiftIsoDate(anchorDate, deltaDays).replace(/-/g, '');
      return jsonResponse({
        ok: true,
        status: 'healthy',
        overallStatus: 'operational',
        generatedAt: new Date().toISOString(),
        domainId: 'novapulse',
        releasePointer: {
          activeVersion: manifestFile.dataVersion,
          publishedAt: shiftedPublishedAt,
          isDemoData: true,
          storageBackend: 'static-parquet',
          rollbackTargetVersion: null,
        },
        diagnostics: {
          demoDataOnly: true,
          mode: 'static-browser-sandbox',
          securityEpoch: state.securityEpoch,
          policyRevision: state.policyRevision,
        },
        recentBatches: [
          {
            batchId: `batch_${todayCompact}_01`,
            status: 'succeeded',
            startedAt: shiftedPublishedAt,
            finishedAt: shiftedPublishedAt,
            isDemoData: true,
            rowCount: manifestFile.summary.ledgerRows ?? 680,
          },
        ],
        versions: [
          {
            version: manifestFile.dataVersion,
            publishedAt: shiftedPublishedAt,
            isActive: true,
            isDemoData: true,
          },
        ],
      });
    }

    if (pathname.startsWith('/api/control/')) {
      const authed = requireAdminSession();
      if (!authed.ok) return authed.response;
      return jsonResponse({ ok: true, simulated: true, durationMs: 42 });
    }

    return jsonResponse({ ok: true });
  };

  return showcaseFetch;
}

let installedShowcaseFetch: typeof fetch | null = null;

export function installShowcaseMockApi(): typeof fetch {
  if (installedShowcaseFetch) {
    return installedShowcaseFetch;
  }
  const originalFetch = globalThis.fetch.bind(globalThis);
  const engine = getShowcaseSandboxEngine(originalFetch);
  installedShowcaseFetch = createShowcaseFetch(originalFetch, engine);
  globalThis.fetch = installedShowcaseFetch;
  return installedShowcaseFetch;
}
