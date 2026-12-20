#!/usr/bin/env node
/**
 * Monorepo package & security boundary checker for enterprise-bi-showcase.
 * Ensures clean dependency layering across packages/, domains/, apps/, and api/,
 * and guards against leaking server secrets into browser bundles.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.vercel', 'public']);

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

/**
 * @param {string} dir
 * @returns {string[]}
 */
function walkSourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(abs));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(abs);
    }
  }
  return out;
}

/**
 * @param {string} source
 * @returns {string[]}
 */
function extractSpecifiers(source) {
  /** @type {string[]} */
  const specs = [];
  for (const re of [IMPORT_RE, DYNAMIC_IMPORT_RE]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(source)) !== null) {
      if (m[1]) specs.push(m[1]);
    }
  }
  return specs;
}

/**
 * Resolve a relative import specifier to a repo-relative posix path (or null for package imports).
 * @param {string} importerAbs
 * @param {string} specifier
 * @returns {string | null}
 */
function resolveRelativeTarget(importerAbs, specifier) {
  if (!specifier.startsWith('.')) return null;
  const resolved = path.resolve(path.dirname(importerAbs), specifier);
  return path.relative(REPO_ROOT, resolved).split(path.sep).join('/');
}

/**
 * Classify a repo-relative file path into its workspace layer.
 * @param {string} relPath
 * @returns {string}
 */
function classifyLayer(relPath) {
  if (relPath.startsWith('packages/contracts/')) return 'contracts';
  if (relPath.startsWith('packages/analytics-core/')) return 'analytics-core';
  if (relPath.startsWith('packages/platform-core/')) return 'platform-core';
  if (relPath.startsWith('packages/ui-kit/')) return 'ui-kit';
  if (relPath.startsWith('packages/app-shell/')) return 'app-shell';
  if (relPath.startsWith('packages/bi-shell/')) return 'bi-shell';
  if (relPath.startsWith('domains/')) return 'domains';
  if (relPath.startsWith('apps/')) return 'apps';
  if (relPath.startsWith('api/')) return 'api';
  return 'other';
}

/**
 * Forbidden package specifiers or resolved layer targets per source layer.
 * @type {Record<string, { forbiddenLayers: Set<string>; forbiddenPackages: RegExp[] }>}
 */
const LAYER_RULES = {
  contracts: {
    forbiddenLayers: new Set([
      'analytics-core',
      'platform-core',
      'ui-kit',
      'app-shell',
      'bi-shell',
      'domains',
      'apps',
      'api',
    ]),
    forbiddenPackages: [
      /^@local-bi\/(analytics-core|platform-core|ui-kit|app-shell|bi-shell|domain-|web)/,
      /^react(-dom)?(\/|$)/,
    ],
  },
  'analytics-core': {
    forbiddenLayers: new Set(['ui-kit', 'app-shell', 'bi-shell', 'domains', 'apps', 'api']),
    forbiddenPackages: [/^@local-bi\/(ui-kit|app-shell|bi-shell|domain-|web)/],
  },
  'platform-core': {
    forbiddenLayers: new Set(['ui-kit', 'app-shell', 'bi-shell', 'domains', 'apps', 'api']),
    forbiddenPackages: [/^@local-bi\/(ui-kit|app-shell|bi-shell|domain-|web)/],
  },
  'ui-kit': {
    forbiddenLayers: new Set(['bi-shell', 'domains', 'apps', 'api']),
    forbiddenPackages: [/^@local-bi\/(bi-shell|domain-|web)/],
  },
  'app-shell': {
    forbiddenLayers: new Set(['domains', 'apps', 'api']),
    forbiddenPackages: [/^@local-bi\/(domain-|web)/],
  },
  'bi-shell': {
    forbiddenLayers: new Set(['domains', 'apps', 'api']),
    forbiddenPackages: [/^@local-bi\/(domain-|web)/],
  },
  domains: {
    forbiddenLayers: new Set(['apps', 'api']),
    forbiddenPackages: [/^@local-bi\/web/],
  },
  apps: {
    forbiddenLayers: new Set(['api']),
    forbiddenPackages: [],
  },
  api: {
    forbiddenLayers: new Set(['ui-kit', 'app-shell', 'bi-shell', 'domains', 'apps']),
    forbiddenPackages: [
      /^@local-bi\/(ui-kit|app-shell|bi-shell|domain-|web)/,
      /^react(-dom)?(\/|$)/,
    ],
  },
};

const scanRoots = ['packages', 'domains', 'apps', 'api'].map((d) => path.join(REPO_ROOT, d));
const files = scanRoots.flatMap((root) => walkSourceFiles(root));

/** @type {string[]} */
const violations = [];

for (const absFile of files) {
  const relFile = path.relative(REPO_ROOT, absFile).split(path.sep).join('/');
  const layer = classifyLayer(relFile);
  const rule = LAYER_RULES[layer];
  const content = fs.readFileSync(absFile, 'utf8');

  if (rule) {
    const specifiers = extractSpecifiers(content);
    for (const spec of specifiers) {
      for (const rx of rule.forbiddenPackages) {
        if (rx.test(spec)) {
          violations.push(`${relFile}: layer "${layer}" must not import "${spec}"`);
        }
      }
      const targetRel = resolveRelativeTarget(absFile, spec);
      if (targetRel) {
        const targetLayer = classifyLayer(targetRel);
        if (rule.forbiddenLayers.has(targetLayer)) {
          violations.push(
            `${relFile}: layer "${layer}" must not import "${spec}" (resolves to forbidden layer "${targetLayer}")`,
          );
        }
      }
    }
  }

  // Frontend secret-hygiene guard: browser code must never access server AI keys or BYOK headers
  if (
    layer !== 'api' &&
    /\b(?:process\.env\.(?:[A-Z0-9_]*MAAS_API_KEY|FACTORY_API_KEY)|VITE_(?:[A-Z0-9_]*MAAS_API_KEY|FACTORY_API_KEY)|x-byok-api-key)\b/i.test(
      content,
    )
  ) {
    violations.push(`${relFile}: frontend code must never read server AI secret env vars or BYOK headers`);
  }
}

if (violations.length > 0) {
  console.error(`Boundary check FAILED (${violations.length} violation(s)):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(`Boundary check PASSED (${files.length} files scanned, 0 violations).`);
