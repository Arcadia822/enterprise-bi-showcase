import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  Markdown,
  nextCut,
  parseMarkdown,
  plainText,
  safeHref,
} from '../packages/ui-kit/src/arc/blocks/ai-chat/chat-markdown.tsx';
import {
  ModelMark,
  ReplyHead,
} from '../packages/ui-kit/src/arc/blocks/ai-chat/chat-parts.tsx';
import type { ChatModel } from '../packages/ui-kit/src/arc/blocks/ai-chat/chat-data.ts';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const uiKitRequire = createRequire(path.join(REPO_ROOT, 'packages/ui-kit/package.json'));
const React = uiKitRequire('react') as {
  createElement: (
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ) => unknown;
};
const ReactDOMServer = uiKitRequire('react-dom/server') as {
  renderToStaticMarkup: (element: unknown) => string;
};

function renderHtml(element: unknown): string {
  return ReactDOMServer.renderToStaticMarkup(element);
}

describe('AI Chat Markdown — GFM Tables', () => {
  test('parses GFM table alignments, inline formatting, escaped pipes, and uneven rows', () => {
    const md = [
      '| 部门 | 核心指标 | 同比增速 | 说明 |',
      '| :--- | :---: | ---: | --- |',
      '| **华东区** | `¥12.4M` | *+14.2%* | ~~旧口径~~ [详情](https://example.com/east) |',
      '| 华南区 | `a \\| b` | +8.5% | 含转义 \\| 竖线 |',
      '| 华北区 | `¥6.1M` |',
      '| 西南区 | `¥4.2M` | +3.1% | 正常 | 多余列忽略 |',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.length).toBe(1);
    const table = blocks[0];
    expect(table?.kind).toBe('table');
    if (table?.kind !== 'table') throw new Error('Expected table block');

    expect(table.headers.map((h) => h.align)).toEqual(['left', 'center', 'right', null]);
    expect(table.rows.length).toBe(4);
    expect(table.rows[2]?.cells.length).toBe(4);
    expect(table.rows[2]?.cells[2]?.segments).toEqual([]);
    expect(table.rows[3]?.cells.length).toBe(4);

    const html = renderHtml(React.createElement(Markdown, { source: md }));
    expect(html).toContain('<table');
    expect(html).toContain('<thead>');
    expect(html).toContain('<tbody>');
    expect(html).toContain('data-axis="horizontal"');
    expect(html).toContain('data-align="left"');
    expect(html).toContain('data-align="center"');
    expect(html).toContain('data-align="right"');
    expect(html).toContain('<strong>华东区</strong>');
    expect(html).toContain('<code>¥12.4M</code>');
    expect(html).toContain('<em>+14.2%</em>');
    expect(html).toContain('<del>旧口径</del>');
    expect(html).toContain('href="https://example.com/east"');
    expect(html).toContain('<code>a | b</code>');
    expect(html).toContain('含转义 | 竖线');
    expect(html).not.toContain('| :--- |');
    expect(html).not.toContain('多余列忽略');
  });

  test('supports GFM tables without outer pipes and rejects mismatched delimiter columns', () => {
    const outerless = [
      'Region | Cost | Share',
      ':--- | ---: | :---:',
      'EMEA | $2.1M | 34%',
    ].join('\n');

    const parsed = parseMarkdown(outerless);
    expect(parsed.length).toBe(1);
    expect(parsed[0]?.kind).toBe('table');

    const mismatched = [
      '| A | B |',
      '| --- | --- | --- |',
      '| 1 | 2 |',
    ].join('\n');

    const bad = parseMarkdown(mismatched);
    expect(bad.every((b) => b.kind !== 'table')).toBe(true);
  });

  test('streams GFM tables via nextCut without flashing raw pipes or partial delimiter rows', () => {
    const full = [
      '本季度经营概览如下：',
      '',
      '| 业务单元 | 营收 | 利润率 |',
      '| :--- | ---: | ---: |',
      '| 云基础设施 | ¥18.6M | 24.5% |',
      '| 企业数据平台 | ¥12.1M | 31.2% |',
      '',
      '总体保持稳健增长。',
    ].join('\n');

    let shown = 0;
    const revealedSlices: string[] = [];

    // Simulate incremental arrival 7 chars at a time (mid-cell, mid-delimiter, mid-row)
    for (let arrived = 7; arrived <= full.length; arrived += 7) {
      const partial = full.slice(0, arrived);
      const isFinal = arrived >= full.length;
      for (let tick = 0; tick < 8; tick += 1) {
        const cut = nextCut(partial, shown, 3, isFinal);
        if (cut <= shown) break;
        shown = cut;
        revealedSlices.push(partial.slice(0, shown));
      }
    }

    // Final flush
    while (shown < full.length) {
      const cut = nextCut(full, shown, 3, true);
      expect(cut).toBeGreaterThan(shown);
      shown = cut;
      revealedSlices.push(full.slice(0, shown));
    }

    expect(shown).toBe(full.length);
    expect(revealedSlices.length).toBeGreaterThan(2);

    // No intermediate reveal may ever produce a paragraph containing raw markdown table pipes or separators
    for (const slice of revealedSlices) {
      const blocks = parseMarkdown(slice);
      for (const block of blocks) {
        if (block.kind === 'p') {
          const text = block.segments
            .map((seg) => ('text' in seg ? seg.text : ''))
            .join('');
          expect(text).not.toContain('| :---');
          expect(text).not.toContain('| 业务单元');
          expect(text).not.toContain('| 云基础设施');
        }
      }
    }

    const finalBlocks = parseMarkdown(full);
    expect(finalBlocks.some((b) => b.kind === 'table')).toBe(true);
  });

  test('plainText outputs clean tab-separated table rows without raw pipes or delimiters', () => {
    const md = [
      '## 季度汇总',
      '',
      '| 区域 | 营收 | 同比 |',
      '| :--- | ---: | :---: |',
      '| **华东** | `¥12.4M` | +14.2% [1] |',
      '| 华南 | ¥9.8M | +8.5% |',
      '',
      '> 参考 [内部报表](https://example.com/report)',
    ].join('\n');

    const plain = plainText(md);
    expect(plain).toContain('季度汇总');
    expect(plain).toContain('区域\t营收\t同比');
    expect(plain).toContain('华东\t¥12.4M\t+14.2%');
    expect(plain).toContain('华南\t¥9.8M\t+8.5%');
    expect(plain).toContain('参考 内部报表');
    expect(plain).not.toContain('|');
    expect(plain).not.toContain(':---');
    expect(plain).not.toContain('**');
    expect(plain).not.toContain('[1]');
    expect(plain).not.toContain('https://example.com/report');
  });
});

describe('AI Chat Markdown — Extended Syntax & XSS Protection', () => {
  test('renders h1-h6 headings, horizontal rules, blockquotes, italic, strikethrough, and keeps math literal', () => {
    const md = [
      '# 一级标题',
      '###### 六级标题',
      '',
      '---',
      '',
      '> 引用段落，包含 *斜体*、~~删除线~~ 与 ***粗斜体***。',
      '> - 引用列表项',
      '',
      '算式 100 * 1.2 = 120 保持原样。',
    ].join('\n');

    const html = renderHtml(React.createElement(Markdown, { source: md }));
    expect(html).toContain('<h1');
    expect(html).toContain('data-level="1"');
    expect(html).toContain('<h6');
    expect(html).toContain('data-level="6"');
    expect(html).toContain('<hr');
    expect(html).toContain('<blockquote');
    expect(html).toContain('<em>斜体</em>');
    expect(html).toContain('<del>删除线</del>');
    expect(html).toContain('<em><strong>粗斜体</strong></em>');
    expect(html).toContain('<li><span>引用列表项</span></li>');
    expect(html).toContain('100 * 1.2 = 120');
  });

  test('strictly allows only http/https links and neutralizes javascript:/data:/vbscript: XSS vectors', () => {
    expect(safeHref('https://bi-showcase.example.com/path?a=1')).toBe(
      'https://bi-showcase.example.com/path?a=1',
    );
    expect(safeHref('http://example.com')).toBe('http://example.com/');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('JAVASCRIPT:alert(1)')).toBeNull();
    expect(safeHref('java\tscript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeHref('vbscript:msgbox(1)')).toBeNull();
    expect(safeHref('//evil.example.com/xss')).toBeNull();
    expect(safeHref('/local-relative')).toBeNull();

    const xssMd = [
      '[Safe Docs](https://example.com/docs "Docs")',
      '[Click XSS](javascript:alert(1))',
      '[Data XSS](data:text/html,<svg/onload=alert(1)>)',
      '[Upper XSS](JaVaScRiPt:alert(2))',
      '[Proto Relative](//evil.example.com)',
    ].join(' | ');

    const html = renderHtml(
      React.createElement(Markdown, {
        source: xssMd,
        sources: [{ title: 'Bad Source', url: 'javascript:alert(3)' }],
      }),
    );

    expect(html).toContain('href="https://example.com/docs"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('Click XSS');
    expect(html).toContain('Data XSS');
    expect(html).toContain('Upper XSS');
    expect(html).toContain('Proto Relative');
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html.toLowerCase()).not.toContain('data:text/html');
    expect(html).not.toContain('evil.example.com');
    // Only the single safe https link renders an <a> element
    expect(html.match(/<a\b/g)?.length ?? 0).toBe(1);
  });
});

describe('AI Assistant Thinking / ReplyHead — Zero Claude Icon', () => {
  test('omits brand icon, tooltip wrapper, and Claude SVG when model.mark is undefined', () => {
    const modelWithoutMark: ChatModel = {
      id: 'novapulse-maas-agent',
      name: 'NovaPulse 经营助手',
    };

    expect(renderHtml(React.createElement(ModelMark, { model: modelWithoutMark }))).toBe('');

    const thinkingHtml = renderHtml(
      React.createElement(ReplyHead, {
        model: modelWithoutMark,
        reasoning: '',
        thinking: true,
        reduced: true,
        locale: 'zh',
      }),
    );

    expect(thinkingHtml).toContain('data-no-mark="true"');
    expect(thinkingHtml).toContain('正在思考');
    expect(thinkingHtml.toLowerCase()).not.toContain('claude');
    expect(thinkingHtml).not.toContain('m4.7144 15.9555');
    // Only the chevron SVG inside thoughtButton exists; zero brand mark SVG
    expect(thinkingHtml.match(/<svg\b/g)?.length ?? 0).toBe(1);
  });

  test('AiAssistantPanel and ChartAiInsight contain zero ClaudeMark or Claude icon references', () => {
    const aiPanelSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/AiAssistantPanel.tsx'),
      'utf8',
    );
    const chartAiSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'domains/novapulse/web/components/workbench/ChartAiInsight.tsx'),
      'utf8',
    );

    expect(aiPanelSrc).not.toMatch(/ClaudeMark/i);
    expect(aiPanelSrc).not.toMatch(/claude/i);
    expect(chartAiSrc).not.toMatch(/ClaudeMark/i);
    expect(chartAiSrc).not.toMatch(/claude/i);
  });
});
