"use client";

import { memo } from "react";
import type { ReactNode } from "react";
import { Globe } from "lucide-react";
import { CopyButton } from "../../copy-button/copy-button";
import { HoverCard } from "../../hover-card/hover-card";
import { ScrollArea } from "../../scroll-area";
import type { ChatSource } from "./chat-data";
import styles from "./chat.module.css";

/*
 * A markdown reader for chat answers: paragraphs, GFM tables, h1-h6 headings, horizontal rules, blockquotes,
 * ordered and bulleted lists, fenced code, **bold**, *italic*, ~~strikethrough~~, `inline code`, safe [label](url)
 * links, and [1] citations. Every text run keeps its offset in the source, so streamed text can be split at the
 * chunk boundaries the reveal clock produced. Each chunk is its own span keyed by where it starts: it mounts once and
 * fades in once, and nothing that is already on screen re-renders or reflows. Settled text renders as plain strings.
 */

export type TableAlign = "left" | "center" | "right" | null;
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Run = {
  text: string;
  start: number;
  strong: boolean;
  italic?: boolean;
  del?: boolean;
  code: boolean;
};
export type Cite = { cite: number; start: number };
export type LinkSegment = {
  link: true;
  href: string;
  start: number;
  segments: Segment[];
};
export type Segment = Run | Cite | LinkSegment;

export type TableCell = { start: number; segments: Segment[] };
export type TableHeaderCell = TableCell & { align: TableAlign };
export type TableRow = { start: number; cells: TableCell[] };

export type Block =
  | { kind: "p"; start: number; segments: Segment[] }
  | { kind: "h"; level: HeadingLevel; start: number; segments: Segment[] }
  | { kind: "hr"; start: number }
  | { kind: "blockquote"; start: number; blocks: Block[] }
  | { kind: "ol" | "ul"; start: number; first: number; items: { start: number; segments: Segment[] }[] }
  | { kind: "code"; start: number; lang: string; code: string; codeStart: number; closed: boolean }
  | { kind: "table"; start: number; headers: TableHeaderCell[]; rows: TableRow[] };

/** Strictly allow only http: and https: URLs; reject javascript:, data:, vbscript:, relative/protocol-relative URLs. */
export function safeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function stripLinkTitle(rawTarget: string): string {
  const trimmed = rawTarget.trim();
  const withoutTitle = trimmed.replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, "");
  if (withoutTitle.startsWith("<") && withoutTitle.endsWith(">") && withoutTitle.length > 2) {
    return withoutTitle.slice(1, -1);
  }
  return withoutTitle;
}

function matchMarkdownLink(
  line: string,
  start: number,
): { label: string; labelOffset: number; rawTarget: string; end: number } | null {
  if (line[start] !== "[") return null;
  let bracketDepth = 1;
  let inCode = false;
  let closeBracket = -1;
  for (let i = start + 1; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length) {
      i += 1;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      continue;
    }
    if (!inCode) {
      if (ch === "[") bracketDepth += 1;
      else if (ch === "]") {
        bracketDepth -= 1;
        if (bracketDepth === 0) {
          closeBracket = i;
          break;
        }
      }
    }
  }
  if (closeBracket <= start + 1 || line[closeBracket + 1] !== "(") return null;
  let parenDepth = 1;
  let closeParen = -1;
  for (let i = closeBracket + 2; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length) {
      i += 1;
      continue;
    }
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) {
        closeParen = i;
        break;
      }
    }
  }
  if (closeParen === -1) return null;
  const label = line.slice(start + 1, closeBracket);
  const rawTarget = line.slice(closeBracket + 2, closeParen);
  if (!label.trim() || !rawTarget.trim()) return null;
  return { label, labelOffset: start + 1, rawTarget, end: closeParen + 1 };
}

function hasClosingDouble(line: string, delim: string, from: number): boolean {
  let inCode = false;
  for (let i = from; i < line.length; i += 1) {
    if (line[i] === "`") {
      inCode = !inCode;
      continue;
    }
    if (!inCode && line.startsWith(delim, i)) {
      return i > from;
    }
  }
  return false;
}

function hasClosingItalic(line: string, from: number): boolean {
  let inCode = false;
  for (let i = from; i < line.length; i += 1) {
    if (line[i] === "`") {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (line[i] === "*") {
      const prev = line[i - 1];
      if (prev && prev !== " " && prev !== "\t") {
        // Allow single `*` or `***` (closing both italic and bold), skip pure `**` unless followed by `*`
        if (line[i + 1] !== "*" || line[i + 2] === "*") {
          return i > from;
        }
        i += 1;
      }
    }
  }
  return false;
}

interface InlineOptions {
  inLink?: boolean;
  unescapePipe?: boolean;
  strong?: boolean;
  italic?: boolean;
  del?: boolean;
}

function inline(line: string, offset: number, into: Segment[], opts: InlineOptions = {}) {
  let strong = opts.strong ?? false;
  let italic = opts.italic ?? false;
  let del = opts.del ?? false;
  let code = false;
  let buffer = "";
  let bufferStart = offset;
  const flush = (next: number) => {
    if (buffer) {
      const run: Run = { text: buffer, start: bufferStart, strong, code };
      if (italic) run.italic = true;
      if (del) run.del = true;
      into.push(run);
    }
    buffer = "";
    bufferStart = next;
  };
  for (let i = 0; i < line.length;) {
    if (opts.unescapePipe && line[i] === "\\") {
      let slashEnd = i;
      while (slashEnd < line.length && line[slashEnd] === "\\") slashEnd += 1;
      if (line[slashEnd] === "|" && (slashEnd - i) % 2 === 1) {
        if (!buffer) bufferStart = offset + i;
        buffer += `${line.slice(i, slashEnd - 1)}|`;
        i = slashEnd + 1;
        continue;
      }
      if (!buffer) bufferStart = offset + i;
      buffer += line.slice(i, slashEnd);
      i = slashEnd;
      continue;
    }
    if (line[i] === "`") {
      flush(offset + i + 1);
      code = !code;
      i += 1;
      continue;
    }
    if (!code && line.startsWith("***", i)) {
      if (strong && italic) {
        flush(offset + i + 3);
        strong = false;
        italic = false;
        i += 3;
        continue;
      }
      if (!strong && !italic && hasClosingDouble(line, "***", i + 3)) {
        flush(offset + i + 3);
        strong = true;
        italic = true;
        i += 3;
        continue;
      }
    }
    if (!code && line.startsWith("**", i)) {
      flush(offset + i + 2);
      strong = !strong;
      i += 2;
      continue;
    }
    if (!code && line[i] === "*" && line[i + 1] !== "*") {
      if (italic && i > 0 && line[i - 1] !== " " && line[i - 1] !== "\t") {
        flush(offset + i + 1);
        italic = false;
        i += 1;
        continue;
      }
      if (
        !italic &&
        i + 1 < line.length &&
        line[i + 1] !== " " &&
        line[i + 1] !== "\t" &&
        hasClosingItalic(line, i + 1)
      ) {
        flush(offset + i + 1);
        italic = true;
        i += 1;
        continue;
      }
    }
    if (!code && line.startsWith("~~", i)) {
      if (del) {
        flush(offset + i + 2);
        del = false;
        i += 2;
        continue;
      }
      if (hasClosingDouble(line, "~~", i + 2)) {
        flush(offset + i + 2);
        del = true;
        i += 2;
        continue;
      }
    }
    if (!code && line[i] === "[") {
      if (!opts.inLink) {
        const matched = matchMarkdownLink(line, i);
        if (matched) {
          flush(offset + matched.end);
          const href = safeHref(stripLinkTitle(matched.rawTarget));
          const labelSegments: Segment[] = [];
          inline(matched.label, offset + matched.labelOffset, labelSegments, {
            inLink: true,
            unescapePipe: opts.unescapePipe,
            strong,
            italic,
            del,
          });
          if (href) {
            into.push({ link: true, href, start: offset + i, segments: labelSegments });
          } else {
            into.push(...labelSegments);
          }
          i = matched.end;
          continue;
        }
      }
      const match = /^\[(\d{1,2})\]/.exec(line.slice(i, i + 5));
      if (match) {
        flush(offset + i + match[0].length);
        into.push({ cite: Number(match[1]), start: offset + i });
        i += match[0].length;
        continue;
      }
    }
    if (!buffer) bufferStart = offset + i;
    buffer += line[i];
    i += 1;
  }
  flush(offset + line.length);
}

const LIST = /^(\s*)(\d+\.|[-*+])\s+/;
const HEADING = /^(#{1,6})\s+/;
const FENCE = /^\s*```/;
const HR = /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const BLOCKQUOTE = /^\s*>\s?/;

function stripCr(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

function isEscapedPipe(line: string, index: number): boolean {
  let slashes = 0;
  for (let k = index - 1; k >= 0 && line[k] === "\\"; k -= 1) slashes += 1;
  return slashes % 2 === 1;
}

function hasUnescapedPipe(rawLine: string): boolean {
  const line = stripCr(rawLine);
  let inCode = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "`") {
      if (!inCode && line.indexOf("`", i + 1) === -1) continue;
      inCode = !inCode;
      continue;
    }
    if (!inCode && ch === "|" && !isEscapedPipe(line, i)) return true;
  }
  return false;
}

interface RawTableCell {
  raw: string;
  start: number;
}

function splitTableCells(rawLine: string, lineOffset: number): RawTableCell[] {
  const line = stripCr(rawLine);
  let left = 0;
  let right = line.length;
  while (left < right && (line[left] === " " || line[left] === "\t")) left += 1;
  while (right > left && (line[right - 1] === " " || line[right - 1] === "\t")) right -= 1;
  if (left < right && line[left] === "|") left += 1;
  if (right > left && line[right - 1] === "|" && !isEscapedPipe(line, right - 1)) right -= 1;

  const cells: RawTableCell[] = [];
  let cellStart = left;
  let inCode = false;

  const pushCell = (end: number) => {
    let s = cellStart;
    let e = end;
    while (s < e && (line[s] === " " || line[s] === "\t")) s += 1;
    while (e > s && (line[e - 1] === " " || line[e - 1] === "\t")) e -= 1;
    cells.push({ raw: line.slice(s, e), start: lineOffset + s });
  };

  for (let i = left; i < right; i += 1) {
    const ch = line[i];
    if (ch === "`") {
      if (!inCode) {
        const closing = line.indexOf("`", i + 1);
        if (closing !== -1 && closing < right) inCode = true;
      } else {
        inCode = false;
      }
      continue;
    }
    if (!inCode && ch === "|" && !isEscapedPipe(line, i)) {
      pushCell(i);
      cellStart = i + 1;
    }
  }
  pushCell(right);
  return cells;
}

function parseTableAlignments(rawLine: string): TableAlign[] | null {
  const line = stripCr(rawLine);
  if (!line.includes("|")) return null;
  const cells = splitTableCells(line, 0);
  if (cells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-+:?$/.test(cell.raw)) return null;
    const left = cell.raw.startsWith(":");
    const right = cell.raw.endsWith(":");
    aligns.push(left && right ? "center" : left ? "left" : right ? "right" : null);
  }
  return aligns;
}

function parseBlocks(lines: string[], offsets: number[], sourceLength: number, depth: number): Block[] {
  const blocks: Block[] = [];
  let paragraph: Extract<Block, { kind: "p" }> | null = null;
  let list: Extract<Block, { kind: "ol" | "ul" }> | null = null;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i], at = offsets[i];

    if (FENCE.test(line)) {
      paragraph = null; list = null;
      const lang = line.trim().slice(3).trim();
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== "```") body.push(lines[j++]);
      blocks.push({
        kind: "code",
        start: at,
        lang,
        code: body.join("\n"),
        codeStart: offsets[i + 1] ?? sourceLength,
        closed: j < lines.length,
      });
      i = j + 1;
      continue;
    }

    if (!line.trim()) {
      paragraph = null; list = null;
      i += 1;
      continue;
    }

    // GFM table: header row with unescaped pipe + matching delimiter row
    if (i + 1 < lines.length && hasUnescapedPipe(line)) {
      const aligns = parseTableAlignments(lines[i + 1]);
      if (aligns) {
        const rawHeaders = splitTableCells(line, at);
        if (rawHeaders.length === aligns.length) {
          paragraph = null; list = null;
          const headers: TableHeaderCell[] = rawHeaders.map((cell, idx) => {
            const segments: Segment[] = [];
            inline(cell.raw, cell.start, segments, { unescapePipe: true });
            return { start: cell.start, align: aligns[idx], segments };
          });
          const rows: TableRow[] = [];
          let j = i + 2;
          while (j < lines.length) {
            const rowLine = lines[j];
            if (
              !rowLine.trim() ||
              FENCE.test(rowLine) ||
              HEADING.test(rowLine) ||
              HR.test(rowLine) ||
              BLOCKQUOTE.test(rowLine) ||
              !hasUnescapedPipe(rowLine)
            ) {
              break;
            }
            const rawCells = splitTableCells(rowLine, offsets[j]);
            const cells: TableCell[] = [];
            for (let c = 0; c < aligns.length; c += 1) {
              const rawCell = rawCells[c];
              if (rawCell) {
                const segments: Segment[] = [];
                inline(rawCell.raw, rawCell.start, segments, { unescapePipe: true });
                cells.push({ start: rawCell.start, segments });
              } else {
                cells.push({ start: offsets[j] + rowLine.length, segments: [] });
              }
            }
            rows.push({ start: offsets[j], cells });
            j += 1;
          }
          blocks.push({ kind: "table", start: at, headers, rows });
          i = j;
          continue;
        }
      }
    }

    if (HR.test(line)) {
      paragraph = null; list = null;
      blocks.push({ kind: "hr", start: at });
      i += 1;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      paragraph = null; list = null;
      const segments: Segment[] = [];
      inline(line.slice(heading[0].length), at + heading[0].length, segments);
      blocks.push({ kind: "h", level: heading[1].length as HeadingLevel, start: at, segments });
      i += 1;
      continue;
    }

    if (BLOCKQUOTE.test(line) && depth < 4) {
      paragraph = null; list = null;
      const innerLines: string[] = [];
      const innerOffsets: number[] = [];
      let j = i;
      while (j < lines.length && BLOCKQUOTE.test(lines[j])) {
        const match = BLOCKQUOTE.exec(lines[j])!;
        innerLines.push(lines[j].slice(match[0].length));
        innerOffsets.push(offsets[j] + match[0].length);
        j += 1;
      }
      const innerBlocks = parseBlocks(innerLines, innerOffsets, sourceLength, depth + 1);
      blocks.push({ kind: "blockquote", start: at, blocks: innerBlocks });
      i = j;
      continue;
    }

    const item = LIST.exec(line);
    if (item) {
      paragraph = null;
      const kind = item[2].endsWith(".") ? "ol" : "ul";
      if (!list || list.kind !== kind) {
        list = { kind, start: at, first: kind === "ol" ? parseInt(item[2], 10) : 1, items: [] };
        blocks.push(list);
      }
      const segments: Segment[] = [];
      inline(line.slice(item[0].length), at + item[0].length, segments);
      list.items.push({ start: at, segments });
      i += 1;
      continue;
    }

    // A plain line after a list item continues that item; otherwise it continues or opens a paragraph.
    const target = list ? list.items[list.items.length - 1].segments : paragraph?.segments;
    if (target) {
      target.push({ text: " ", start: at - 1, strong: false, code: false });
      inline(line.trim(), at + (line.length - line.trimStart().length), target);
    } else {
      paragraph = { kind: "p", start: at, segments: [] };
      inline(line, at, paragraph.segments);
      blocks.push(paragraph);
    }
    i += 1;
  }
  return blocks;
}

export function parseMarkdown(source: string): Block[] {
  const cleanSource =
    source.includes("\u2060") || source.includes("\u2061")
      ? source.replace(/[\u2060\u2061]/g, "")
      : source;
  const rawLines = cleanSource.split("\n");
  const lines: string[] = [];
  const offsets: number[] = [];
  let at = 0;
  for (const rawLine of rawLines) {
    offsets.push(at);
    lines.push(rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine);
    at += rawLine.length + 1;
  }
  return parseBlocks(lines, offsets, cleanSource.length, 0);
}

/* The reveal clock ------------------------------------------------------------------------------------------------ */

const isSpace = (char: string | undefined) => char === " " || char === "\n" || char === "\r" || char === "\t";

const isCjkChar = (char: string | undefined): boolean => {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return (
    (code >= 0x3000 && code <= 0x30ff) ||
    (code >= 0x3400 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef)
  );
};

function wordEnd(text: string, from: number) {
  let i = from;
  while (i < text.length && isSpace(text[i])) i += 1;
  if (i < text.length && isCjkChar(text[i])) {
    let steps = 0;
    while (i < text.length && isCjkChar(text[i]) && steps < 4) {
      i += 1;
      steps += 1;
    }
    return i;
  }
  while (i < text.length && !isSpace(text[i]) && !isCjkChar(text[i])) i += 1;
  return i;
}

/** True iff an incomplete line (no `\n` yet) could still become a GFM table delimiter row. */
function isPartialTableDelimiterPrefix(rawLine: string): boolean {
  return /^[\s|:-]*$/.test(stripCr(rawLine));
}

function isTableBlockTerminator(line: string): boolean {
  return !line.trim() || FENCE.test(line) || HEADING.test(line) || HR.test(line) || BLOCKQUOTE.test(line);
}

function isPreviousLineInTable(text: string, lineStart: number): boolean {
  if (lineStart <= 0) return false;
  let cursor = lineStart;
  while (cursor > 0) {
    const end = cursor - 1;
    const start = text.lastIndexOf("\n", end - 1) + 1;
    const candidate = stripCr(text.slice(start, end));
    const aligns = parseTableAlignments(candidate);
    if (aligns) {
      // Confirm there is a matching header row directly above this delimiter row.
      if (start <= 0) return false;
      const headerEnd = start - 1;
      const headerStart = text.lastIndexOf("\n", headerEnd - 1) + 1;
      const headerLine = stripCr(text.slice(headerStart, headerEnd));
      return hasUnescapedPipe(headerLine) && splitTableCells(headerLine, 0).length === aligns.length;
    }
    if (isTableBlockTerminator(candidate) || !hasUnescapedPipe(candidate)) return false;
    cursor = start;
  }
  return false;
}

/**
 * Where the next chunk ends: `words` whole words after `from`. A word still arriving waits for the next tick, a code
 * fence shows as a whole line, GFM table headers + delimiters and table rows reveal atomically without flashing raw
 * pipes, and a list marker, blockquote, horizontal rule, or heading mark never shows without its first word, so no
 * block changes shape after it appears.
 */
export function nextCut(text: string, from: number, words: number, final: boolean): number {
  if (from >= text.length) return text.length;
  const stepWords = Math.max(1, words);
  let i = from;
  for (let n = 0; n < stepWords && i < text.length; n += 1) i = wordEnd(text, i);
  if (i >= text.length && !final) {
    let j = text.length;
    while (j > from && !isSpace(text[j - 1]) && !isCjkChar(text[j - 1])) j -= 1;
    if (j === text.length && isCjkChar(text[j - 1]) && text.length - from > 1) {
      j = text.length - 1;
    }
    i = j;
  }
  if (i <= from) return final ? text.length : from;
  const clamp = (cut: number) => {
    const bounded = Math.min(text.length, Math.max(from, cut));
    return final && bounded <= from ? text.length : bounded;
  };
  for (let guard = 0; guard < 6; guard += 1) {
    // When `i` sits right after `\n`, inspect the line that just ended rather than an empty trailing line.
    const probe = i > from && text[i - 1] === "\n" ? i - 1 : i;
    const lineStart = text.lastIndexOf("\n", probe - 1) + 1;
    const newline = text.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? text.length : newline;
    const line = stripCr(text.slice(lineStart, lineEnd));

    if (FENCE.test(line)) {
      if (newline !== -1) return clamp(Math.max(i, newline + 1));
      return final ? text.length : Math.max(from, lineStart);
    }

    // GFM table streaming protection (1): continuation body row inside an active table — checked unconditionally
    // so outerless rows (no leading `|` yet) and >25-row tables never leak into `<p>` or cut mid-cell.
    if (isPreviousLineInTable(text, lineStart)) {
      if (!isTableBlockTerminator(line)) {
        if (newline === -1) {
          return final ? text.length : Math.max(from, lineStart);
        }
        if (hasUnescapedPipe(line)) {
          return clamp(Math.max(i, newline + 1));
        }
      }
    }

    // GFM table streaming protection (2): delimiter or partial delimiter line directly following a pipe header.
    const prevEnd = lineStart > 0 ? lineStart - 1 : -1;
    const prevStart = prevEnd >= 0 ? text.lastIndexOf("\n", prevEnd - 1) + 1 : -1;
    const prevLine = prevEnd >= 0 ? stripCr(text.slice(prevStart, prevEnd)) : "";
    const prevIsHeaderCandidate = prevEnd >= 0 && hasUnescapedPipe(prevLine);

    if (prevIsHeaderCandidate) {
      const aligns = parseTableAlignments(line);
      if (aligns && splitTableCells(prevLine, 0).length === aligns.length) {
        if (newline !== -1) return clamp(Math.max(i, newline + 1));
        return final ? text.length : Math.max(from, prevStart);
      }
      if (newline === -1 && !final && isPartialTableDelimiterPrefix(line)) {
        return Math.max(from, prevStart);
      }
    }

    // Horizontal rule: wait while partial (e.g. `--` before `\n`), reveal whole line once complete.
    if (/^\s*([-*_])\1{0,2}\s*$/.test(line) && !final && newline === -1) {
      return Math.max(from, lineStart);
    }
    if (HR.test(line)) {
      if (newline !== -1) return clamp(Math.max(i, newline + 1));
      return final ? text.length : Math.max(from, lineStart);
    }

    // GFM table streaming protection (3): potential table header row — hold until delimiter row confirms or refutes.
    if (hasUnescapedPipe(line)) {
      if (newline === -1) {
        return final ? text.length : Math.max(from, lineStart);
      }
      const nextLineStart = newline + 1;
      const nextNewline = text.indexOf("\n", nextLineStart);
      const nextLineEnd = nextNewline === -1 ? text.length : nextNewline;
      const nextLine = stripCr(text.slice(nextLineStart, nextLineEnd));

      const aligns = parseTableAlignments(nextLine);
      if (aligns && splitTableCells(line, 0).length === aligns.length) {
        if (nextNewline !== -1) return clamp(Math.max(i, nextNewline + 1));
        return final ? text.length : Math.max(from, lineStart);
      }
      // Only wait when the next line is STILL incomplete (`nextNewline === -1`) AND could still become a delimiter.
      // A completed blank line (`\n\n`, where `nextNewline !== -1`) immediately refutes a table with zero stall.
      if (nextNewline === -1 && !final && isPartialTableDelimiterPrefix(nextLine)) {
        return Math.max(from, lineStart);
      }
    }

    const prefixSlice = stripCr(text.slice(lineStart, i));
    if (/^\s*(\d+\.|[-*+]|#{1,6}|>)\s*$/.test(prefixSlice)) {
      const end = wordEnd(text, i);
      if (end >= text.length && !final) return Math.max(from, lineStart);
      i = end;
      continue;
    }
    break;
  }
  return clamp(i);
}

function segmentsToPlainText(segments: Segment[]): string {
  let out = "";
  for (const segment of segments) {
    if ("cite" in segment) continue;
    if ("link" in segment) {
      out += segmentsToPlainText(segment.segments);
    } else {
      out += segment.text;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function blocksToPlainText(blocks: Block[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.kind === "hr") continue;
    if (block.kind === "p" || block.kind === "h") {
      const text = segmentsToPlainText(block.segments);
      if (text) parts.push(text);
    } else if (block.kind === "blockquote") {
      const inner = blocksToPlainText(block.blocks);
      if (inner) parts.push(inner);
    } else if (block.kind === "code") {
      parts.push(block.code);
    } else if (block.kind === "ol") {
      parts.push(block.items.map((item, idx) => `${block.first + idx}. ${segmentsToPlainText(item.segments)}`).join("\n"));
    } else if (block.kind === "ul") {
      parts.push(block.items.map(item => `- ${segmentsToPlainText(item.segments)}`).join("\n"));
    } else if (block.kind === "table") {
      const lines = [
        block.headers.map(h => segmentsToPlainText(h.segments)).join("\t"),
        ...block.rows.map(row => row.cells.map(c => segmentsToPlainText(c.segments)).join("\t")),
      ];
      parts.push(lines.join("\n"));
    }
  }
  return parts.join("\n\n").trim();
}

/** Markdown to plain text for copying: citations, formatting markers, and table pipes drop out cleanly. */
export function plainText(markdown: string) {
  return blocksToPlainText(parseMarkdown(markdown));
}

export const domainOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

/* Rendering ------------------------------------------------------------------------------------------------------- */

/** Splits one text run at the chunk starts inside it. Each piece is keyed by its source offset, so it mounts once. */
function pieces(text: string, start: number, marks: number[] | undefined, render: (value: string) => ReactNode = value => value): ReactNode {
  if (!marks) return render(text);
  const end = start + text.length;
  const out: ReactNode[] = [];
  let from = start;
  for (const mark of marks) {
    if (mark <= from) continue;
    if (mark >= end) break;
    out.push(<span key={from} className={styles.chunk}>{render(text.slice(from - start, mark - start))}</span>);
    from = mark;
  }
  out.push(<span key={from} className={styles.chunk}>{render(text.slice(from - start))}</span>);
  return out;
}

const SQL = /\b(SELECT|FROM|WHERE|AND|OR|NOT|NULL|IS|ALTER|TABLE|ADD|COLUMN|CONSTRAINT|CHECK|VALID|VALIDATE|SET|DROP|UPDATE|INSERT|INTO|VALUES|CREATE|INDEX|CONCURRENTLY|ON|AS|IN|BEGIN|COMMIT|text|bigint|integer|count|now)\b|('[^']*')|(\$\d+|\b\d[\d_]*\b)|(--.*$)/gm;

/** A light pass that tints keywords, strings and numbers. It runs per piece, and pieces always end between words. */
function highlight(value: string): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of value.matchAll(SQL)) {
    const at = match.index ?? 0;
    if (at > last) out.push(value.slice(last, at));
    const tone = match[1] ? styles.tokKeyword : match[2] ? styles.tokString : match[3] ? styles.tokNumber : styles.tokComment;
    out.push(<span key={at} className={tone}>{match[0]}</span>);
    last = at + match[0].length;
  }
  if (last < value.length) out.push(value.slice(last));
  return out.length === 1 ? out[0] : out;
}

function SourcePreview({ source, n, transformText }: { source: ChatSource; n: number; transformText?: (value: string) => string }) {
  const Mark = source.mark;
  const fmt = (v: string) => (transformText ? transformText(v) : v);
  return <div className={styles.sourcePreview}>
    <p className={styles.sourceSite}>
      {Mark ? <Mark className={styles.sourceMark} style={{ color: source.color }} aria-hidden="true" /> : <Globe className={styles.sourceMark} size={14} strokeWidth={1.75} aria-hidden="true" />}
      <span>{domainOf(source.url)}</span>
      <span className={styles.sourceN}>{n}</span>
    </p>
    <p className={styles.sourceTitle}>{fmt(source.title)}</p>
    {source.snippet && <p className={styles.sourceSnippet}>{fmt(source.snippet)}</p>}
  </div>;
}

function CiteChip({ n, source, fresh, transformText }: { n: number; source?: ChatSource; fresh: boolean; transformText?: (value: string) => string }) {
  const className = [styles.cite, fresh ? styles.chunk : ""].filter(Boolean).join(" ");
  const href = source ? safeHref(source.url) : null;
  if (!source || !href) return <span className={className} data-missing="">{n}</span>;
  const displayTitle = transformText ? transformText(source.title) : source.title;
  return <HoverCard side="top" align="center" openDelay={220} className={styles.sourceCard} content={<SourcePreview source={source} n={n} transformText={transformText} />}>
    <a className={className} href={href} target="_blank" rel="noopener noreferrer" aria-label={`Source ${n}: ${displayTitle}, ${domainOf(source.url)}`}>{n}</a>
  </HoverCard>;
}

function Segments({ segments, marks, sources, transformText }: { segments: Segment[]; marks?: number[]; sources: ChatSource[]; transformText?: (value: string) => string }) {
  return segments.map((segment, idx) => {
    if ("cite" in segment) return <CiteChip key={`c${segment.start}-${idx}`} n={segment.cite} source={sources[segment.cite - 1]} fresh={!!marks} transformText={transformText} />;
    if ("link" in segment) {
      return <a key={`l${segment.start}-${idx}`} className={styles.mdLink} href={segment.href} target="_blank" rel="noopener noreferrer">
        <Segments segments={segment.segments} marks={marks} sources={sources} transformText={transformText} />
      </a>;
    }
    const body = pieces(segment.text, segment.start, marks);
    if (segment.code) return <code key={`${segment.start}-${idx}`} className={styles.inlineCode}>{body}</code>;
    let node: ReactNode = body;
    if (segment.strong) node = <strong className={styles.strong}>{node}</strong>;
    if (segment.italic) node = <em className={styles.em}>{node}</em>;
    if (segment.del) node = <del className={styles.del}>{node}</del>;
    if (segment.strong || segment.italic || segment.del) {
      return <span key={`${segment.start}-${idx}`}>{node}</span>;
    }
    return <span key={`${segment.start}-${idx}`}>{body}</span>;
  });
}

function CodeBlock({ block, marks }: { block: Extract<Block, { kind: "code" }>; marks?: number[] }) {
  return <div className={[styles.codeBlock, marks ? styles.chunk : ""].filter(Boolean).join(" ")}>
    <div className={styles.codeHead}>
      <span className={styles.codeLang}>{block.lang || "code"}</span>
      <CopyButton value={block.code} label="Copy" variant="plain" className={styles.codeCopy} disabled={!block.closed} />
    </div>
    <pre className={styles.codePre}><code>{pieces(block.code, block.codeStart, marks, highlight)}</code></pre>
  </div>;
}

function HeadingBlock({ block, marks, sources, transformText }: { block: Extract<Block, { kind: "h" }>; marks?: number[]; sources: ChatSource[]; transformText?: (value: string) => string }) {
  const content = <Segments segments={block.segments} marks={marks} sources={sources} transformText={transformText} />;
  const props = { className: styles.heading, "data-level": block.level };
  switch (block.level) {
    case 1: return <h1 {...props}>{content}</h1>;
    case 2: return <h2 {...props}>{content}</h2>;
    case 3: return <h3 {...props}>{content}</h3>;
    case 4: return <h4 {...props}>{content}</h4>;
    case 5: return <h5 {...props}>{content}</h5>;
    case 6: return <h6 {...props}>{content}</h6>;
  }
}

function alignClass(align: TableAlign): string | undefined {
  if (align === "left") return styles.alignLeft;
  if (align === "center") return styles.alignCenter;
  if (align === "right") return styles.alignRight;
  return undefined;
}

function TableBlock({ block, marks, sources, transformText }: { block: Extract<Block, { kind: "table" }>; marks?: number[]; sources: ChatSource[]; transformText?: (value: string) => string }) {
  return <ScrollArea axis="horizontal" className={[styles.tableWrap, marks ? styles.chunk : ""].filter(Boolean).join(" ")}>
    <table className={styles.table}>
      <thead>
        <tr>
          {block.headers.map((header, idx) => (
            <th key={`${header.start}-${idx}`} className={alignClass(header.align)} data-align={header.align ?? undefined}>
              <Segments segments={header.segments} marks={marks} sources={sources} transformText={transformText} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {block.rows.map((row, rowIdx) => (
          <tr key={`${row.start}-${rowIdx}`} className={marks ? styles.chunk : undefined}>
            {row.cells.map((cell, cellIdx) => {
              const align = block.headers[cellIdx]?.align ?? null;
              return (
                <td key={`${cell.start}-${cellIdx}`} className={alignClass(align)} data-align={align ?? undefined}>
                  <Segments segments={cell.segments} marks={marks} sources={sources} transformText={transformText} />
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  </ScrollArea>;
}

function Blocks({ blocks, marks, sources, transformText }: { blocks: Block[]; marks?: number[]; sources: ChatSource[]; transformText?: (value: string) => string }) {
  return blocks.map(block => {
    if (block.kind === "code") return <CodeBlock key={`code${block.start}`} block={block} marks={marks} />;
    if (block.kind === "hr") return <hr key={`hr${block.start}`} className={styles.hr} />;
    if (block.kind === "blockquote") {
      return <blockquote key={`bq${block.start}`} className={styles.blockquote}>
        <Blocks blocks={block.blocks} marks={marks} sources={sources} transformText={transformText} />
      </blockquote>;
    }
    if (block.kind === "table") return <TableBlock key={`table${block.start}`} block={block} marks={marks} sources={sources} transformText={transformText} />;
    if (block.kind === "h") return <HeadingBlock key={`h${block.start}`} block={block} marks={marks} sources={sources} transformText={transformText} />;
    if (block.kind === "p") return <p key={`p${block.start}`} className={styles.paragraph}><Segments segments={block.segments} marks={marks} sources={sources} transformText={transformText} /></p>;
    const items = block.items.map(item => <li key={item.start} className={marks ? styles.chunk : undefined}><Segments segments={item.segments} marks={marks} sources={sources} transformText={transformText} /></li>);
    return block.kind === "ol"
      ? <ol key={`ol${block.start}`} className={styles.list} start={block.first !== 1 ? block.first : undefined}>{items}</ol>
      : <ul key={`ul${block.start}`} className={styles.list}>{items}</ul>;
  });
}

export interface MarkdownProps {
  source: string;
  /** Characters of `source` on screen. Defaults to all of it. */
  shown?: number;
  /** Chunk start offsets while streaming; leave undefined for settled text. */
  marks?: number[];
  sources?: ChatSource[];
  transformText?: (value: string) => string;
}

export const Markdown = memo(function Markdown({ source, shown, marks, sources = [], transformText }: MarkdownProps) {
  const blocks = parseMarkdown(shown === undefined ? source : source.slice(0, shown));
  return <div className={styles.markdown}>
    <Blocks blocks={blocks} marks={marks} sources={sources} transformText={transformText} />
  </div>;
});
