#!/usr/bin/env node
/**
 * Static CSS Scrollbar Standard Lint Guardrail (CBI-56).
 *
 * Scans all `.css` and `.module.css` files in the repository and blocks any
 * unexempted raw native scrollbar declaration outside the canonical
 * `packages/ui-kit/src/arc/scroll-area/` implementation:
 *
 *   1. `scrollbar-width` with any value other than `none` (e.g., `thin`, `auto`).
 *   2. `overflow`, `overflow-x`, `overflow-y`, `overflow-block`, or `overflow-inline`
 *      set to `auto` or `scroll` without BOTH:
 *        - `scrollbar-width: none` in the same CSS rule block, AND
 *        - a matching root `::-webkit-scrollbar` rule in the same file (at the same
 *          or broader `@media`/`@supports` scope) setting `display: none`.
 *
 * Minimal explicit exemptions are supported ONLY when genuinely required
 * (e.g., print stylesheets, iframe/third-party containers) via an immediately
 * adjacent CSS comment (no intervening CSS tokens) with a mandatory reason
 * (>= 8 non-whitespace chars):
 *   /* scrollbar-lint-ignore: <clear justification> *\/
 *
 * Usage:
 *   node scripts/check-standard-scrollbars.mjs [--root <dir>] [--json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.vercel',
  '.factory',
  '.factory-state',
  '.turbo',
  'coverage',
  'tmp',
]);

const CANONICAL_SCROLL_AREA_PREFIX = 'packages/ui-kit/src/arc/scroll-area/';
const EXEMPTION_REGEX = /scrollbar-lint-ignore\s*:\s*(.+)/i;
const BARE_EXEMPTION_REGEX = /scrollbar-lint-ignore\b/i;
const ROOT_WEBKIT_SCROLLBAR_REGEX = /::?-webkit-scrollbar(?![-\w])\s*$/i;
const OVERFLOW_PROPS = new Set([
  'overflow',
  'overflow-x',
  'overflow-y',
  'overflow-block',
  'overflow-inline',
]);

function normalizeRelPath(rootDir, absPath) {
  return path.relative(rootDir, absPath).split(path.sep).join('/');
}

/**
 * True iff character at `idx` is preceded by an odd number of backslashes
 * (handles escaped trailing backslashes like `"\\"` accurately).
 */
function isEscaped(str, idx) {
  let backslashes = 0;
  for (let k = idx - 1; k >= 0 && str[k] === '\\'; k -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function collectCssFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      collectCssFiles(path.join(dir, entry.name), out);
    } else if (entry.isFile() && entry.name.endsWith('.css')) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

/**
 * Strip comments while preserving newlines/line numbers and recording
 * comment text keyed by end line number so exemption directives stay attached
 * strictly to the rule or declaration immediately following them.
 */
function stripCommentsAndRecord(source) {
  const commentsByEndLine = new Map();
  let out = '';
  let i = 0;
  let line = 1;
  let inSingle = false;
  let inDouble = false;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (!inSingle && !inDouble && ch === '/' && next === '*') {
      const startLine = line;
      let j = i + 2;
      let commentBody = '';
      while (j < source.length && !(source[j] === '*' && source[j + 1] === '/')) {
        if (source[j] === '\n') line += 1;
        commentBody += source[j];
        j += 1;
      }
      const endLine = line;
      const list = commentsByEndLine.get(endLine) ?? [];
      list.push({ startLine, endLine, text: commentBody.trim() });
      commentsByEndLine.set(endLine, list);

      const newlineCount = endLine - startLine;
      out += newlineCount > 0 ? '\n'.repeat(newlineCount) : ' ';
      i = j + 2;
      continue;
    }

    if (!inDouble && ch === "'" && !isEscaped(source, i)) {
      inSingle = !inSingle;
    } else if (!inSingle && ch === '"' && !isEscaped(source, i)) {
      inDouble = !inDouble;
    }

    if (ch === '\n') line += 1;
    out += ch;
    i += 1;
  }

  return { cleaned: out, commentsByEndLine };
}

function parseExemptionFromComments(comments) {
  if (!comments) return null;
  for (let k = comments.length - 1; k >= 0; k -= 1) {
    const c = comments[k];
    const m = c.text.match(EXEMPTION_REGEX);
    if (m) {
      const reason = m[1].trim();
      if (reason.replace(/\s+/g, '').length >= 8) {
        return { valid: true, reason, line: c.startLine };
      }
      return { valid: false, reason, line: c.startLine };
    }
    if (BARE_EXEMPTION_REGEX.test(c.text)) {
      return { valid: false, reason: '', line: c.startLine };
    }
  }
  return null;
}

/**
 * Look up an exemption comment immediately preceding `targetLine` (or on `targetLine`),
 * walking backward ONLY across blank/comment-only lines so an exemption above Rule A
 * can never bleed across Rule A onto Rule B.
 */
function getExemptionForLine(commentsByEndLine, cleanedLines, targetLine, minLine = 1) {
  // Inline comment on the exact same line (e.g. `overflow: auto; /* scrollbar-lint-ignore: ... */`)
  const sameLineMatch = parseExemptionFromComments(commentsByEndLine.get(targetLine));
  if (sameLineMatch) return sameLineMatch;

  for (let ln = targetLine - 1; ln >= Math.max(1, minLine); ln -= 1) {
    const match = parseExemptionFromComments(commentsByEndLine.get(ln));
    if (match) {
      // Only accept if line `ln` itself had no preceding CSS tokens (or only whitespace after stripping comments)
      const cleanedLine = cleanedLines[ln - 1] ?? '';
      if (cleanedLine.trim().length === 0) {
        return match;
      }
      return null;
    }
    // Stop walking upward as soon as any non-whitespace CSS token appears on an intervening line
    const cleanedLine = cleanedLines[ln - 1] ?? '';
    if (cleanedLine.trim().length > 0) {
      return null;
    }
  }
  return null;
}

function splitTopLevelSelectors(selectorList) {
  const parts = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i];
    if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function resolveNestedSelector(parentSelector, childSelector) {
  if (!parentSelector) return childSelector.replace(/\s+/g, ' ').trim();
  const parents = splitTopLevelSelectors(parentSelector);
  const children = splitTopLevelSelectors(childSelector);
  const resolved = [];
  for (const p of parents) {
    for (const c of children) {
      if (c.includes('&')) {
        resolved.push(c.replace(/&/g, p).replace(/\s+/g, ' ').trim());
      } else {
        resolved.push(`${p} ${c}`.replace(/\s+/g, ' ').trim());
      }
    }
  }
  return resolved.join(', ');
}

function normalizeAtRule(atRule) {
  return atRule.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Recursive CSS parser supporting:
 * - Conditional at-rules (`@media`, `@supports`, `@layer`, `@container`, `@scope`, `@document`)
 * - Native CSS nesting (`& .child { ... }`, `&::-webkit-scrollbar { ... }`, nested `@media`)
 * - Accurate quote escaping via backslash parity
 * - Preserved line numbers for selectors and individual declarations.
 */
function parseCssRules(cleaned) {
  const rules = [];
  const len = cleaned.length;
  let i = 0;
  let line = 1;

  function skipBlockBody() {
    let depth = 1;
    let inSingle = false;
    let inDouble = false;
    while (i < len && depth > 0) {
      const ch = cleaned[i];
      if (ch === '\n') line += 1;
      if (!inDouble && ch === "'" && !isEscaped(cleaned, i)) inSingle = !inSingle;
      else if (!inSingle && ch === '"' && !isEscaped(cleaned, i)) inDouble = !inDouble;
      if (!inSingle && !inDouble) {
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
      }
      i += 1;
    }
  }

  function pushDeclaration(declarations, rawText, declLine) {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) return;
    const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const rawVal = trimmed.slice(colonIdx + 1).trim();
    const val = rawVal.replace(/\s*!important\s*$/i, '').trim().toLowerCase();
    declarations.push({ prop, val, rawVal, line: declLine });
  }

  function parseBlock(atRuleStack, parentSelector, parentRuleRecord) {
    let buffer = '';
    let bufferStartLine = line;
    let parenDepth = 0;
    let inSingle = false;
    let inDouble = false;

    while (i < len) {
      const ch = cleaned[i];

      if (ch === '\n') {
        line += 1;
      }

      if (!inDouble && ch === "'" && !isEscaped(cleaned, i)) {
        inSingle = !inSingle;
        buffer += ch;
        i += 1;
        continue;
      }
      if (!inSingle && ch === '"' && !isEscaped(cleaned, i)) {
        inDouble = !inDouble;
        buffer += ch;
        i += 1;
        continue;
      }

      if (!inSingle && !inDouble) {
        if (ch === '(') {
          parenDepth += 1;
          buffer += ch;
          i += 1;
          continue;
        }
        if (ch === ')' && parenDepth > 0) {
          parenDepth -= 1;
          buffer += ch;
          i += 1;
          continue;
        }

        if (ch === '{' && parenDepth === 0) {
          const prelude = buffer.trim();
          const startLine = bufferStartLine;
          buffer = '';
          i += 1;

          if (/^@(media|supports|layer|container|document|scope)\b/i.test(prelude)) {
            const nextAtRules = [...atRuleStack, normalizeAtRule(prelude)];
            if (parentSelector) {
              // Nested @media / @supports inside a selector block
              const nestedRule = {
                selector: parentSelector,
                selectorLine: startLine,
                bodyStartLine: line,
                atRules: nextAtRules,
                declarations: [],
              };
              rules.push(nestedRule);
              parseBlock(nextAtRules, parentSelector, nestedRule);
            } else {
              parseBlock(nextAtRules, null, null);
            }
          } else if (
            /^@(-webkit-)?keyframes\b/i.test(prelude) ||
            /^@(font-face|property|counter-style|page)\b/i.test(prelude)
          ) {
            skipBlockBody();
          } else if (prelude && !prelude.startsWith('@')) {
            const resolvedSelector = resolveNestedSelector(parentSelector, prelude);
            const ruleRecord = {
              selector: resolvedSelector,
              selectorLine: startLine,
              bodyStartLine: line,
              atRules: atRuleStack,
              declarations: [],
            };
            rules.push(ruleRecord);
            parseBlock(atRuleStack, resolvedSelector, ruleRecord);
          } else {
            skipBlockBody();
          }
          bufferStartLine = line;
          continue;
        }

        if (ch === ';' && parenDepth === 0) {
          if (parentRuleRecord) {
            pushDeclaration(parentRuleRecord.declarations, buffer, bufferStartLine);
          }
          buffer = '';
          bufferStartLine = line;
          i += 1;
          continue;
        }

        if (ch === '}' && parenDepth === 0) {
          if (parentRuleRecord) {
            pushDeclaration(parentRuleRecord.declarations, buffer, bufferStartLine);
          }
          i += 1;
          return;
        }
      }

      if (!buffer && /\s/.test(ch)) {
        bufferStartLine = line;
      } else {
        buffer += ch;
      }
      i += 1;
    }
  }

  parseBlock([], null, null);
  return rules;
}

function normalizeSelectorBase(sel) {
  return sel
    .replace(ROOT_WEBKIT_SCROLLBAR_REGEX, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTrailingAttributeOrState(sel) {
  return sel
    .replace(/(?:\[[^\]]+\]|:[a-z-]+(?:\([^)]*\))?)+$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A conditional `::-webkit-scrollbar` rule (e.g. inside `@media (max-width: 640px)`)
 * only covers an overflow rule if every `@rule` guarding the webkit rule also guards
 * the overflow rule. Top-level unconditional webkit rules (`atRules: []`) cover all scopes.
 */
function atRuleCovers(webkitAtRules, overflowAtRules) {
  if (webkitAtRules.length === 0) return true;
  return webkitAtRules.every((cond) => overflowAtRules.includes(cond));
}

function isWebkitHiddenForRule(rule, webkitHiddenEntries) {
  const targets = splitTopLevelSelectors(rule.selector);
  if (targets.length === 0) return false;
  return targets.every((target) => {
    const norm = target.replace(/\s+/g, ' ').trim();
    const stripped = stripTrailingAttributeOrState(norm);
    return webkitHiddenEntries.some((entry) => {
      if (!atRuleCovers(entry.atRules, rule.atRules)) return false;
      if (entry.base === norm) return true;
      if (stripped && entry.base === stripped) return true;
      if (norm.includes('[data-fade]') && entry.base.endsWith('[data-fade]')) return true;
      return false;
    });
  });
}

function hasScrollOverflowValue(prop, val) {
  if (!OVERFLOW_PROPS.has(prop)) {
    return false;
  }
  const tokens = val.split(/\s+/).filter(Boolean);
  return tokens.some((t) => t === 'auto' || t === 'scroll');
}

export function lintCssContent(content, relPath) {
  const violations = [];
  const exemptions = [];

  if (relPath.startsWith(CANONICAL_SCROLL_AREA_PREFIX)) {
    return { violations, exemptions };
  }

  const { cleaned, commentsByEndLine } = stripCommentsAndRecord(content);
  const cleanedLines = cleaned.split('\n');
  const rules = parseCssRules(cleaned);

  // Collect all root `::-webkit-scrollbar` selectors setting `display: none` along with their `@rule` scope
  const webkitHiddenEntries = [];
  for (const rule of rules) {
    const hidesWebkit = rule.declarations.some((d) => d.prop === 'display' && d.val === 'none');
    if (!hidesWebkit) continue;
    for (const part of splitTopLevelSelectors(rule.selector)) {
      if (ROOT_WEBKIT_SCROLLBAR_REGEX.test(part.trim())) {
        webkitHiddenEntries.push({
          base: normalizeSelectorBase(part),
          atRules: rule.atRules,
        });
      }
    }
  }

  for (const rule of rules) {
    if (rule.declarations.length === 0) continue;

    const ruleExemption = getExemptionForLine(commentsByEndLine, cleanedLines, rule.selectorLine, 1);
    const hasScrollbarWidthNone = rule.declarations.some(
      (d) => d.prop === 'scrollbar-width' && d.val === 'none',
    );

    for (const decl of rule.declarations) {
      const declExemption =
        getExemptionForLine(commentsByEndLine, cleanedLines, decl.line, rule.bodyStartLine) ??
        ruleExemption;

      // 1. Disallow non-none scrollbar-width (e.g. thin, auto)
      if (decl.prop === 'scrollbar-width' && decl.val !== 'none') {
        if (declExemption?.valid) {
          exemptions.push({
            file: relPath,
            line: decl.line,
            selector: rule.selector,
            rule: 'FORBIDDEN_SCROLLBAR_WIDTH',
            reason: declExemption.reason,
          });
          continue;
        }
        violations.push({
          file: relPath,
          line: decl.line,
          selector: rule.selector,
          code: declExemption && !declExemption.valid ? 'INVALID_EXEMPTION' : 'FORBIDDEN_SCROLLBAR_WIDTH',
          declaration: `${decl.prop}: ${decl.rawVal}`,
          message:
            declExemption && !declExemption.valid
              ? `scrollbar-lint-ignore requires a clear justification (>= 8 chars) for "${decl.prop}: ${decl.rawVal}".`
              : `Forbidden "${decl.prop}: ${decl.rawVal}" outside scroll-area; migrate to <ScrollArea> or suppress with "scrollbar-width: none" + "::-webkit-scrollbar { display: none }".`,
        });
        continue;
      }

      // 2. Disallow raw overflow(-x|-y|-block|-inline)?: auto|scroll without full native scrollbar suppression
      if (hasScrollOverflowValue(decl.prop, decl.val)) {
        const webkitHidden = isWebkitHiddenForRule(rule, webkitHiddenEntries);
        if (hasScrollbarWidthNone && webkitHidden) {
          continue;
        }
        if (declExemption?.valid) {
          exemptions.push({
            file: relPath,
            line: decl.line,
            selector: rule.selector,
            rule: 'UNSUPPRESSED_NATIVE_SCROLLBAR',
            reason: declExemption.reason,
          });
          continue;
        }
        const missing = [];
        if (!hasScrollbarWidthNone) missing.push('scrollbar-width: none');
        if (!webkitHidden) missing.push(`${rule.selector}::-webkit-scrollbar { display: none }`);
        violations.push({
          file: relPath,
          line: decl.line,
          selector: rule.selector,
          code:
            declExemption && !declExemption.valid
              ? 'INVALID_EXEMPTION'
              : !hasScrollbarWidthNone
                ? 'MISSING_SCROLLBAR_SUPPRESSION'
                : 'MISSING_WEBKIT_SCROLLBAR_SUPPRESSION',
          declaration: `${decl.prop}: ${decl.rawVal}`,
          message:
            declExemption && !declExemption.valid
              ? `scrollbar-lint-ignore requires a clear justification (>= 8 chars) for "${decl.prop}: ${decl.rawVal}".`
              : `Unexempted native scroll container "${decl.prop}: ${decl.rawVal}" on "${rule.selector}" is missing ${missing.join(' and ')}. Migrate to <ScrollArea> or add standard native scrollbar suppression.`,
        });
      }
    }
  }

  return { violations, exemptions };
}

export function scanStandardScrollbars(rootDir = DEFAULT_REPO_ROOT) {
  const files = collectCssFiles(rootDir);
  const violations = [];
  const exemptions = [];

  for (const absPath of files) {
    const relPath = normalizeRelPath(rootDir, absPath);
    const content = fs.readFileSync(absPath, 'utf-8');
    const result = lintCssContent(content, relPath);
    violations.push(...result.violations);
    exemptions.push(...result.exemptions);
  }

  return {
    ok: violations.length === 0,
    rootDir,
    scannedFiles: files.length,
    violationCount: violations.length,
    exemptionCount: exemptions.length,
    violations,
    exemptions,
  };
}

function parseCliArgs(argv) {
  let rootDir = DEFAULT_REPO_ROOT;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { rootDir, json };
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const { rootDir, json } = parseCliArgs(process.argv.slice(2));
  const report = scanStandardScrollbars(rootDir);

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    console.log(
      `[lint:scrollbars] PASS (${report.scannedFiles} CSS files scanned, 0 violations, ${report.exemptionCount} exemptions).`,
    );
  } else {
    console.error(
      `[lint:scrollbars] FAIL (${report.violationCount} violations across ${report.scannedFiles} CSS files):`,
    );
    for (const v of report.violations) {
      console.error(`  - ${v.file}:${v.line} [${v.code}] ${v.selector} -> ${v.message}`);
    }
  }

  process.exit(report.ok ? 0 : 1);
}
