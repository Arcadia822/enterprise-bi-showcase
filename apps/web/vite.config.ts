import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../..');
const DEFAULT_DOMAINS_ROOT = join(REPO_ROOT, 'domains');
const DOMAIN_ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
const VIRTUAL_DOMAIN_MODULE_ID = 'virtual:active-domain-plugin';
const RESOLVED_VIRTUAL_DOMAIN_MODULE_ID = `\0${VIRTUAL_DOMAIN_MODULE_ID}`;

export interface DiscoveredWebDomain {
  readonly domainId: string;
  readonly dirName: string;
  readonly domainDir: string;
  readonly webEntryPath: string;
  readonly status?: string;
  readonly displayName: { readonly zh: string; readonly en: string };
  readonly aliases: readonly string[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function findWebEntryPath(domainDir: string): string | null {
  for (const rel of ['web/index.tsx', 'web/index.ts', 'web/index.jsx', 'web/index.js']) {
    const candidate = join(domainDir, rel);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function discoverWebDomains(
  domainsRoot: string = process.env.BI_DOMAINS_DIR?.trim()
    ? resolve(process.env.BI_DOMAINS_DIR.trim())
    : DEFAULT_DOMAINS_ROOT,
): readonly DiscoveredWebDomain[] {
  if (!existsSync(domainsRoot)) {
    return [];
  }

  let canonicalRoot: string;
  try {
    canonicalRoot = realpathSync(domainsRoot);
  } catch {
    return [];
  }

  const discovered: DiscoveredWebDomain[] = [];
  const seenDomainIds = new Map<string, string>();
  for (const dirName of readdirSync(canonicalRoot).sort()) {
    if (dirName.startsWith('.') || dirName === '__pycache__') {
      continue;
    }
    const rawDomainDir = join(canonicalRoot, dirName);
    let domainDir: string;
    try {
      domainDir = realpathSync(rawDomainDir);
      if (!statSync(domainDir).isDirectory()) {
        continue;
      }
    } catch {
      continue;
    }
    if (!domainDir.startsWith(canonicalRoot + sep)) {
      continue;
    }
    const manifestPath = join(domainDir, 'domain.manifest.json');
    if (!existsSync(manifestPath)) {
      continue;
    }
    const webEntryPath = findWebEntryPath(domainDir);
    if (!webEntryPath) {
      continue;
    }

    let parsed: {
      readonly domainId?: unknown;
      readonly status?: unknown;
      readonly displayName?: { readonly zh?: unknown; readonly en?: unknown };
    };
    try {
      parsed = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
        readonly domainId?: unknown;
        readonly status?: unknown;
        readonly displayName?: { readonly zh?: unknown; readonly en?: unknown };
      };
    } catch {
      continue;
    }
    if (typeof parsed.domainId !== 'string') {
      continue;
    }

    const domainId = parsed.domainId.trim();
    if (!DOMAIN_ID_RE.test(domainId)) {
      continue;
    }
    const existingDir = seenDomainIds.get(domainId);
    if (existingDir !== undefined) {
      throw new Error(
        `Duplicate domainId "${domainId}" declared in both "${existingDir}" and "${domainDir}"`,
      );
    }
    seenDomainIds.set(domainId, domainDir);

    const status =
      typeof parsed.status === 'string' && parsed.status.trim().length > 0
        ? parsed.status.trim()
        : undefined;
    const zh =
      typeof parsed.displayName?.zh === 'string' && parsed.displayName.zh.trim().length > 0
        ? parsed.displayName.zh.trim()
        : domainId;
    const en =
      typeof parsed.displayName?.en === 'string' && parsed.displayName.en.trim().length > 0
        ? parsed.displayName.en.trim()
        : domainId;
    const aliases = dirName !== domainId ? [dirName] : [];

    discovered.push({
      domainId,
      dirName,
      domainDir,
      webEntryPath,
      ...(status ? { status } : {}),
      displayName: { zh, en },
      aliases,
    });
  }

  return discovered;
}

export function resolveActiveWebDomain(
  requestedDomainId: string,
  domainsRoot?: string,
): DiscoveredWebDomain {
  const normalized = requestedDomainId.trim();
  const discovered = discoverWebDomains(domainsRoot);
  if (!normalized) {
    const defaultDomain =
      discovered.find((entry) => !entry.dirName.startsWith('_') && entry.status !== 'template') ??
      discovered[0];
    if (defaultDomain) {
      return defaultDomain;
    }
    throw new Error('No domains discovered for web build');
  }
  const exact = discovered.find((entry) => entry.domainId === normalized);
  if (exact) {
    return exact;
  }
  const byAlias = discovered.find((entry) => entry.aliases.includes(normalized));
  if (byAlias) {
    return byAlias;
  }
  const available = discovered.map((entry) => entry.domainId).join(', ') || '(none)';
  throw new Error(
    `Unsupported VITE_BI_DOMAIN "${requestedDomainId}". Discovered domains: ${available}`,
  );
}

function createActiveDomainPlugin(): Plugin {
  let activeDomain: DiscoveredWebDomain | null = null;

  const ensureActiveDomain = (mode: string = 'production'): DiscoveredWebDomain => {
    if (activeDomain) {
      return activeDomain;
    }
    const env = loadEnv(mode, __dirname, 'VITE_');
    const requestedDomainId =
      (process.env.VITE_BI_DOMAIN ?? '').trim() ||
      (env.VITE_BI_DOMAIN ?? '').trim();
    const domainsRoot = process.env.BI_DOMAINS_DIR?.trim()
      ? resolve(process.env.BI_DOMAINS_DIR.trim())
      : DEFAULT_DOMAINS_ROOT;
    activeDomain = resolveActiveWebDomain(requestedDomainId, domainsRoot);
    return activeDomain;
  };

  return {
    name: 'local-bi-active-domain-bundler',
    enforce: 'pre',
    config(_userConfig, env) {
      const resolved = ensureActiveDomain(env.mode);
      return {
        server: {
          fs: {
            allow: [REPO_ROOT, dirname(resolved.domainDir)],
          },
        },
      };
    },
    resolveId(id) {
      if (id === VIRTUAL_DOMAIN_MODULE_ID) {
        return RESOLVED_VIRTUAL_DOMAIN_MODULE_ID;
      }
      return undefined;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_DOMAIN_MODULE_ID) {
        return undefined;
      }
      const resolved = ensureActiveDomain();
      const normalizedEntryPath = resolved.webEntryPath.replace(/\\/g, '/');
      return [
        `import * as domainWebModule from ${JSON.stringify(normalizedEntryPath)};`,
        '',
        'function isCoreAppDomainPlugin(value) {',
        '  return (',
        '    value !== null &&',
        "    typeof value === 'object' &&",
        '    !Array.isArray(value) &&',
        "    typeof value.domainId === 'string' &&",
        "    value.navigation !== null && typeof value.navigation === 'object' &&",
        "    typeof value.getPageTitle === 'function'",
        '  );',
        '}',
        '',
        'function extractDomainPlugin(mod, expectedDomainId) {',
        '  let fallback = null;',
        '  for (const value of Object.values(mod)) {',
        '    if (!isCoreAppDomainPlugin(value)) continue;',
        '    if (value.domainId === expectedDomainId) return value;',
        '    if (fallback === null) fallback = value;',
        '  }',
        '  if (fallback !== null) return fallback;',
        '  throw new Error(`No CoreAppDomainPlugin exported for domain "${expectedDomainId}"`);',
        '}',
        '',
        `export const activeDomainId = ${JSON.stringify(resolved.domainId)};`,
        `export const activeDomainAliases = ${JSON.stringify(resolved.aliases)};`,
        'export const activeDomainPlugin = extractDomainPlugin(domainWebModule, activeDomainId);',
      ].join('\n');
    },
    transformIndexHtml(html) {
      const resolved = ensureActiveDomain();
      const pageTitle = resolved.displayName.en || resolved.displayName.zh;
      return html
        .replace(/<html([^>]*)>/, (_match, attrs: string) =>
          attrs.includes('data-bi-domain=')
            ? `<html${attrs.replace(/data-bi-domain="[^"]*"/, `data-bi-domain="${escapeHtml(resolved.domainId)}"`)}>`
            : `<html${attrs} data-bi-domain="${escapeHtml(resolved.domainId)}">`,
        )
        .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(pageTitle)}</title>`);
    },
  };
}

export function resolveVendorChunk(id: string): string | undefined {
  const normalizedId = id.replace(/\\/g, '/');

  if (normalizedId.includes('/node_modules/')) {
    // Keep @duckdb/duckdb-wasm and apache-arrow completely out of eager vendor chunks
    // so DuckDB-WASM stays lazily loaded via dynamic import() and worker/wasm assets stay separate.
    if (
      /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:@duckdb\/|apache-arrow\/)/.test(
        normalizedId,
      )
    ) {
      return undefined;
    }

    if (
      /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(react|react-dom|scheduler)\//.test(
        normalizedId,
      )
    ) {
      return 'react-vendor';
    }

    if (
      /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(motion|framer-motion|motion-dom|motion-utils)\//.test(
        normalizedId,
      )
    ) {
      return 'motion';
    }

    if (/\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?lucide-react\//.test(normalizedId)) {
      return 'lucide';
    }

    if (/\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?@radix-ui\//.test(normalizedId)) {
      return 'radix-ui';
    }

    return undefined;
  }

  if (normalizedId.includes('/pages/')) {
    return undefined;
  }

  if (
    /\/domains\/[^/]+\/web\/i18n\/translations\.ts$/.test(normalizedId) ||
    /\/packages\/bi-shell\/src\/components\/permissions\/permissions-i18n-defaults\.ts$/.test(
      normalizedId,
    )
  ) {
    return 'i18n-translations';
  }

  if (
    /\/domains\/[^/]+\/web\/data\/(?:selectors|lakehouse-adapter)\.ts$/.test(normalizedId) ||
    /\/domains\/[^/]+\/contracts\/domain-taxonomy\.(?:json|ts)$/.test(normalizedId)
  ) {
    return 'analytics-selectors';
  }

  if (/\/packages\/analytics-core\/src\//.test(normalizedId)) {
    return 'analytics-core';
  }

  // Keep lazy workbench overlays (AiAssistantPanel, DrilldownModal, SettingsModal,
  // CommandPalette, ai-chat) unpinned from manualChunks so Rollup splits them into
  // true on-demand async chunks instead of hoisting shared entry code into an
  // eagerly modulepreloaded chunk.
  return undefined;
}

function createLocalAiChatDevPlugin(): Plugin {
  const apiEntryPath = resolve(REPO_ROOT, 'api', 'ai', 'chat.ts');
  return {
    name: 'local-bi-ai-chat-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        if (pathname !== '/api/ai/chat') {
          next();
          return;
        }
        try {
          const mod = (await server.ssrLoadModule(apiEntryPath)) as {
            default?: (request: typeof req, response: typeof res) => Promise<void>;
          };
          if (typeof mod.default === 'function') {
            await mod.default(req, res);
            return;
          }
        } catch {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                ok: false,
                code: 'DEV_PROXY_ERROR',
                message: 'Local AI proxy failed to load.',
              }),
            );
          }
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [createActiveDomainPlugin(), createLocalAiChatDevPlugin(), react()],
  optimizeDeps: {
    include: ['@duckdb/duckdb-wasm > apache-arrow'],
    exclude: ['@duckdb/duckdb-wasm'],
  },
  server: {
    port: Number(process.env.WEB_PORT ?? '3000'),
    allowedHosts: true,
  },
  preview: {
    port: Number(process.env.WEB_PREVIEW_PORT ?? '4173'),
    allowedHosts: true,
  },
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: resolveVendorChunk,
      },
    },
  },
  worker: {
    format: 'es',
  },
});
