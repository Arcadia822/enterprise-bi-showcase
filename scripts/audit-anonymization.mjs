#!/usr/bin/env node
/**
 * Strict Anonymization Audit Gate for NovaPulse BI Showcase.
 *
 * Scans:
 *   1. All repository source, config, documentation, and static text files
 *   2. All public/showcase-data/ assets (INCLUDING parsing every Apache Parquet
 *      file's schema, column names, file/field metadata, and string cell values
 *      via Python pyarrow — never raw binary grep!)
 *   3. All apps/web/dist/ production build artifacts (JS, CSS, HTML, JSON, SVG, Parquet)
 *
 * Encodes blacklist terms in base64 so this audit script itself contains ZERO
 * raw forbidden literals and passes its own scan cleanly.
 *
 * Exits 0 ONLY when totalHits === 0 AND Parquet inspection succeeded.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// Base64-encoded case-insensitive forbidden terms (35 patterns)
const ENCODED_PATTERNS = [
  'Y2xvdWR3aXNl',
  '5LqR5pm65oWn',
  'YXJjYWRpYQ==',
  '6Z+p5Y2r',
  'aGFycnkgbGFuZw==',
  '6YOO5b+X',
  'eXVtaQ==',
  '6LWW546J5Li5',
  'YmFrZXI=',
  '5a2Z5biF5qCL',
  'cXVlbnRpbg==',
  '6ZmI5Z2k',
  'd2lsbGlhbSBob3U=',
  '5L6v5Lyf6LaF',
  'cnlhbm4=',
  '6YK16L+c',
  'bGVvIGxpdQ==',
  '5YiY55KQ',
  '6L275biG',
  '55Om5pe2',
  'aWJ5dGVwbHVz',
  'Ynl0ZXBsdXNlcw==',
  'ZmVpc2h1LmNu',
  'bGFya3N1aXRl',
  'Z2l0LmNsb3Vkd2lzZQ==',
  'aGFyYm9yLmNsb3Vkd2lzZQ==',
  'MTAuMTA1LjIu',
  'b3Vf',
  'b2Nf',
  'Y2xpXw==',
  'U1lOVEhFVElD',
  '6I2S5Z2C',
  '54uX6ZWH',
  '6L6+5ouJ54S2',
  'TlVTQQ==',
];

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  '.vite',
  '.turbo',
  'pnpm-lock.yaml',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.html',
  '.md',
  '.txt',
  '.svg',
  '.py',
  '.yaml',
  '.yml',
  '.toml',
  '.sh',
  '.env',
  '.xml',
]);

const BINARY_SKIP_EXTENSIONS = new Set([
  '.wasm',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.zip',
  '.gz',
]);

export function decodePatterns() {
  return ENCODED_PATTERNS.map((b64, index) => ({
    index,
    token: Buffer.from(b64, 'base64').toString('utf8'),
    lower: Buffer.from(b64, 'base64').toString('utf8').toLowerCase(),
  }));
}

function collectFiles(rootDir) {
  const textFiles = [];
  const parquetFiles = [];

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (entry.name === 'pnpm-lock.yaml') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.parquet') {
          parquetFiles.push(fullPath);
        } else if (BINARY_SKIP_EXTENSIONS.has(ext)) {
          continue;
        } else if (
          TEXT_EXTENSIONS.has(ext) ||
          entry.name === '.env' ||
          entry.name.startsWith('.env.') ||
          entry.name.startsWith('.git')
        ) {
          textFiles.push(fullPath);
        }
      }
    }
  }

  walk(rootDir);
  return { textFiles, parquetFiles };
}

function scanTextContent(relPath, content, patterns) {
  const hits = [];
  const lower = content.toLowerCase();
  for (const pat of patterns) {
    // Short ASCII ID-prefix tokens (2-3 letters + "_") require a non-alphanumeric left
    // boundary so real prefixed IDs still fail while random Vite CSS module hashes
    // ending in those characters before "_<line>" do not false-positive.
    const requireLeftBoundary = /^[a-z]{2,3}_$/.test(pat.lower);
    let searchFrom = 0;
    while (true) {
      const idx = lower.indexOf(pat.lower, searchFrom);
      if (idx === -1) break;
      if (requireLeftBoundary && idx > 0 && /[a-z0-9]/.test(lower[idx - 1])) {
        searchFrom = idx + 1;
        continue;
      }
      const lineNumber = content.slice(0, idx).split('\n').length;
      const snippetStart = Math.max(0, idx - 24);
      const snippetEnd = Math.min(content.length, idx + pat.lower.length + 24);
      const snippet = content
        .slice(snippetStart, snippetEnd)
        .replace(/[\r\n\t]+/g, ' ')
        .trim();
      hits.push({
        kind: 'text',
        file: relPath,
        line: lineNumber,
        patternIndex: pat.index,
        snippet,
      });
      if (hits.length >= 20) break;
      searchFrom = idx + pat.lower.length;
    }
  }
  return hits;
}

function auditParquetFiles(parquetFiles, rootDir, encodedPatterns) {
  if (parquetFiles.length === 0) {
    return {
      ok: false,
      error: 'No Parquet files found to audit!',
      scannedParquetFiles: 0,
      scannedRows: 0,
      scannedStringCells: 0,
      hits: [],
    };
  }

  const pyScript = `
import base64, json, sys
import pyarrow as pa
import pyarrow.parquet as pq

payload = json.loads(sys.stdin.read())
root = payload["root"]
files = payload["files"]
patterns = [
    (idx, base64.b64decode(b64).decode("utf-8").lower())
    for idx, b64 in enumerate(payload["encodedPatterns"])
]

hits = []
total_rows = 0
total_str_cells = 0

def check_str(rel, location, text):
    low = text.lower()
    for idx, pat in patterns:
        if pat in low:
            hits.append({
                "kind": "parquet",
                "file": rel,
                "location": location,
                "patternIndex": idx,
                "snippet": text[:80],
            })

for abs_path in files:
    rel = abs_path[len(root) + 1:] if abs_path.startswith(root + "/") else abs_path
    pf = pq.ParquetFile(abs_path)
    schema = pf.schema_arrow
    if schema.metadata:
        for k, v in schema.metadata.items():
            check_str(rel, f"schema_meta_key:{k!r}", k.decode("utf-8", "replace"))
            check_str(rel, f"schema_meta_val:{k.decode('utf-8', 'replace')}", v.decode("utf-8", "replace"))
    for field in schema:
        check_str(rel, f"column_name:{field.name}", field.name)
        if field.metadata:
            for k, v in field.metadata.items():
                check_str(rel, f"field_meta:{field.name}", k.decode("utf-8", "replace"))
                check_str(rel, f"field_meta:{field.name}", v.decode("utf-8", "replace"))
    table = pf.read()
    total_rows += table.num_rows
    for col_idx, name in enumerate(table.column_names):
        col = table.column(col_idx)
        if pa.types.is_string(col.type) or pa.types.is_large_string(col.type):
            for row_idx, val in enumerate(col.to_pylist()):
                if val is None:
                    continue
                total_str_cells += 1
                check_str(rel, f"row[{row_idx}].{name}", str(val))

print(json.dumps({
    "ok": True,
    "scannedParquetFiles": len(files),
    "scannedRows": total_rows,
    "scannedStringCells": total_str_cells,
    "hits": hits,
}, ensure_ascii=False))
`;

  const input = JSON.stringify({
    root: rootDir,
    files: parquetFiles,
    encodedPatterns,
  });

  const stdout = execFileSync(
    'uv',
    ['run', '--with', 'pyarrow', 'python3', '-c', pyScript],
    {
      input,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  return JSON.parse(stdout);
}

export function runAnonymizationAudit(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : REPO_ROOT;
  const requireDist = options.requireDist ?? false;
  const patterns = decodePatterns();
  const { textFiles, parquetFiles } = collectFiles(rootDir);

  const distDir = path.join(rootDir, 'apps', 'web', 'dist');
  const distPresent = fs.existsSync(distDir);
  if (requireDist && !distPresent) {
    return {
      ok: false,
      error: 'Expected apps/web/dist to exist before running audit with --require-dist',
      scannedTextFiles: 0,
      scannedParquetFiles: 0,
      scannedRows: 0,
      scannedStringCells: 0,
      distScanned: false,
      totalHits: 1,
      hits: [],
    };
  }

  const hits = [];
  for (const absPath of textFiles) {
    const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');
    const content = fs.readFileSync(absPath, 'utf8');
    hits.push(...scanTextContent(relPath, content, patterns));
  }

  const parquetReport = auditParquetFiles(parquetFiles, rootDir, ENCODED_PATTERNS);
  if (!parquetReport.ok) {
    return {
      ok: false,
      error: parquetReport.error ?? 'Parquet inspection failed',
      scannedTextFiles: textFiles.length,
      scannedParquetFiles: parquetReport.scannedParquetFiles ?? 0,
      scannedRows: 0,
      scannedStringCells: 0,
      distScanned: distPresent,
      totalHits: hits.length + 1,
      hits,
    };
  }

  hits.push(...parquetReport.hits);

  return {
    ok: hits.length === 0,
    rootDir,
    patternCount: patterns.length,
    scannedTextFiles: textFiles.length,
    scannedParquetFiles: parquetReport.scannedParquetFiles,
    scannedRows: parquetReport.scannedRows,
    scannedStringCells: parquetReport.scannedStringCells,
    distScanned: distPresent,
    totalHits: hits.length,
    hits,
  };
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const args = process.argv.slice(2);
  const jsonFlag = args.includes('--json');
  const requireDist = args.includes('--require-dist');
  const report = runAnonymizationAudit({ requireDist });

  if (jsonFlag) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    console.log(
      `[audit:anonymization] PASS (patterns=${report.patternCount}, textFiles=${report.scannedTextFiles}, parquetFiles=${report.scannedParquetFiles}, parquetRows=${report.scannedRows}, parquetStringCells=${report.scannedStringCells}, distScanned=${report.distScanned}, hits=0).`,
    );
  } else {
    console.error(
      `[audit:anonymization] FAIL (hits=${report.totalHits}${report.error ? `, error=${report.error}` : ''}):`,
    );
    for (const h of report.hits.slice(0, 50)) {
      const loc = h.kind === 'parquet' ? h.location : `L${h.line}`;
      console.error(`  - [${h.kind}] ${h.file}:${loc} (pattern#${h.patternIndex}) -> ${h.snippet}`);
    }
  }

  process.exit(report.ok ? 0 : 1);
}
