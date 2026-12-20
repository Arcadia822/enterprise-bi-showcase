import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  createAiChatHandler,
  createNormalizedSseStream,
  createSlidingWindowRateLimiter,
  normalizeUpstreamSseData,
} from '../api/ai/chat.ts';
import {
  AI_CHAT_STORAGE_PREFIX,
  buildCleanConversationHistory,
  executeAgenticChatTurn,
  formatLengthTruncationNotice,
  getAiChatStorageKey,
  parseOpenAiSseStream,
  purgeAllPersistedAiChats,
  trimConversationToPayloadBudget,
} from '../domains/novapulse/web/components/workbench/AiAssistantPanel.tsx';
import {
  PII_SENTINEL,
  PII_SENTINEL_END,
  maskEmail,
  maskFreeformText,
  obfuscateMoney,
  setPrivacyTokensFromDataset,
  stripPiiSentinel,
} from '../domains/novapulse/web/lib/privacy-mask.ts';
import { purgeLocalAuthAndDataCaches } from '../packages/bi-shell/src/auth/auth-client.ts';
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
import type { DirectoryUserItem } from '../domains/novapulse/web/data/types.ts';
import {
  nextCut,
  parseMarkdown,
} from '../packages/ui-kit/src/arc/blocks/ai-chat/chat-markdown.tsx';
import {
  ReplyHead,
  formatThinkingLabel,
  formatThoughtForLabel,
} from '../packages/ui-kit/src/arc/blocks/ai-chat/chat-parts.tsx';
import {
  MAX_PERSISTED_CHATS,
  MAX_PERSISTED_STORAGE_BYTES,
  MAX_PERSISTED_TURNS_PER_CHAT,
  MAX_PERSISTED_VERSIONS_PER_TURN,
  buildPersistedChatState,
  loadPersistedChatState,
  parsePersistedChatState,
  savePersistedChatState,
  threadFrom,
  walk,
  type Chat,
} from '../packages/ui-kit/src/arc/blocks/ai-chat/chat-state.ts';
import type { ChatModel } from '../packages/ui-kit/src/arc/blocks/ai-chat/chat-data.ts';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const SHOWCASE_DATA_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'showcase-data');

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

function makeChunkedStream(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

async function readStreamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function loadAgenticFixtures() {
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
  return { directoryUsers, eff, dataset };
}

describe('SHOWCASE-AI-SSE: Real OpenAI-Compatible SSE Proxy & Parser', () => {
  test('api/ai/chat streams real SSE deltas (reasoning_content, tool_calls, content, finish_reason) with 8192 max_tokens and keeps JSON backwards-compatible', async () => {
    const serverSecret = 'sk-sse-secret-never-leak-999';
    let capturedBody: Record<string, unknown> = {};

    const sseUpstreamChunks = [
      'data: {"model":"maas-think-v1","choices":[{"index":0,"delta":{"reasoning_content":"先核对"},"finish_reason":null}]}\n\n',
      'data: {"model":"maas-think-v1","choices":[{"index":0,"delta":{"reasoning_content":"全公司营收数据。"},"finish_reason":null}]}\r\n\r\n',
      // Intentionally split a JSON SSE line across two chunks
      'data: {"model":"maas-think-v1","choices":[{"index":0,"delta":{"content":"| 部门 | 营收 |\\n| --- | ---: |\\n"},"fini',
      'sh_reason":null}]}\n\n',
      'data: {"model":"maas-think-v1","choices":[{"index":0,"delta":{"content":"| 亚太区 | ¥18.6M |"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ];

    const handler = createAiChatHandler({
      env: {
        MAAS_API_KEY: serverSecret,
        MAAS_BASE_URL: 'https://maas.example.com/v1',
        MAAS_MODEL: 'maas-think-v1',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      fetchImpl: async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        if (capturedBody.stream === true) {
          return new Response(makeChunkedStream(sseUpstreamChunks), {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
          });
        }
        return new Response(
          JSON.stringify({
            model: 'maas-think-v1',
            choices: [
              {
                finish_reason: 'stop',
                message: { role: 'assistant', content: 'JSON mode ok' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    // 1. Streaming SSE mode
    const sseRes = await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.50' },
      body: {
        stream: true,
        messages: [{ role: 'user', content: '按部门列出营收表' }],
      },
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers['Content-Type']).toContain('text/event-stream');
    expect(sseRes.headers['X-Accel-Buffering']).toBe('no');
    expect(sseRes.sseStream).toBeDefined();
    expect(capturedBody.stream).toBe(true);
    expect(Number(capturedBody.max_tokens)).toBeGreaterThanOrEqual(8192);

    const parsedEvents: Array<{
      reasoning?: string;
      content?: string;
      finishReason?: string;
    }> = [];
    for await (const ev of parseOpenAiSseStream(sseRes.sseStream!)) {
      parsedEvents.push({
        reasoning: ev.reasoningDelta,
        content: ev.contentDelta,
        finishReason: ev.finishReason,
      });
    }
    expect(parsedEvents.map((e) => e.reasoning ?? '').join('')).toBe('先核对全公司营收数据。');
    expect(parsedEvents.map((e) => e.content ?? '').join('')).toBe(
      '| 部门 | 营收 |\n| --- | ---: |\n| 亚太区 | ¥18.6M |',
    );
    expect(parsedEvents.some((e) => e.finishReason === 'stop')).toBe(true);

    // 2. Non-streaming JSON mode remains backwards-compatible
    const jsonRes = await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.50' },
      body: {
        messages: [{ role: 'user', content: 'ping' }],
      },
    });
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.sseStream).toBeUndefined();
    expect(jsonRes.headers['Content-Type']).toContain('application/json');
    expect(capturedBody.stream).toBe(false);
    expect((jsonRes.body.message as { content: string }).content).toBe('JSON mode ok');
  });

  test('normalizes upstream JSON fallback in stream mode, tool_calls deltas, and redacted mid-stream errors', async () => {
    // 1. Upstream responds with JSON despite stream: true -> handler wraps as buffered SSE
    const jsonFallbackHandler = createAiChatHandler({
      env: {
        MAAS_API_KEY: 'sk-fallback-secret-123',
        MAAS_BASE_URL: 'https://maas.example.com/v1',
        MAAS_MODEL: 'maas-fallback',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            model: 'maas-fallback',
            choices: [
              {
                finish_reason: 'length',
                message: {
                  role: 'assistant',
                  reasoning_content: 'Thought summary',
                  content: 'Partial table content',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    const fallbackRes = await jsonFallbackHandler({
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.51' },
      body: { stream: true, messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.sseStream).toBeDefined();
    const fallbackOut = await readStreamText(fallbackRes.sseStream!);
    expect(fallbackOut).toContain('Thought summary');
    expect(fallbackOut).toContain('Partial table content');
    expect(fallbackOut).toContain('"finish_reason":"length"');
    expect(fallbackOut).toContain('data: [DONE]');

    // 2. Mid-stream upstream error never leaks raw provider secret or hostname
    const errStream = createNormalizedSseStream(
      makeChunkedStream([
        'data: {"error":{"message":"Auth failed sk-fallback-secret-123 at internal.corp.local"}}\n\n',
      ]),
      { fallbackModel: 'maas-fallback' },
    );
    const errText = await readStreamText(errStream);
    expect(errText).toContain('"code":"UPSTREAM_ERROR"');
    expect(errText).not.toContain('sk-fallback-secret-123');
    expect(errText).not.toContain('internal.corp.local');

    // 3. Tool call delta normalization
    const tcEvent = normalizeUpstreamSseData(
      {
        model: 'maas-v1',
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_abc',
                  type: 'function',
                  function: { name: 'bi_query_projects', arguments: '{"limit":' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      },
      'maas-v1',
    );
    expect(tcEvent.kind).toBe('chunk');
    if (tcEvent.kind === 'chunk') {
      expect(tcEvent.delta.tool_calls?.[0]?.id).toBe('call_abc');
      expect(tcEvent.delta.tool_calls?.[0]?.function?.name).toBe('bi_query_projects');
      expect(tcEvent.delta.tool_calls?.[0]?.function?.arguments).toBe('{"limit":');
    }
  });

  test('executeAgenticChatTurn streams live reasoning deltas across multi-round SSE tool_calls and renders full wide table without cutoff', async () => {
    const { directoryUsers, eff, dataset } = loadAgenticFixtures();
    const getSnapshot = () => ({
      route: 'projects',
      role: 'ops_admin' as const,
      departmentScope: 'all',
      dataset,
      directoryUsers,
      effectivePermissions: eff,
      allowPeriodExpenseDetail: true,
      locale: 'zh' as const,
      maskText: (s: string) => s,
      getDepartmentLabel: (k: string) => k,
    });

    const tableRows = Array.from(
      { length: 16 },
      (_, idx) =>
        `| P-${String(idx + 1).padStart(2, '0')} | 全球核心交付项目 ${idx + 1} | 亚太交付部 | ¥${(idx + 3) * 1.2}M | ¥${(idx + 2) * 0.9}M | +${10 + idx}% | 进行中 |`,
    );
    const fullTableMd = [
      '以下是全量重点项目明细：',
      '',
      '| 编号 | 项目名称 | 部门 | 合同额 | 已回款 | 毛利率 | 状态 |',
      '| :--- | :--- | :--- | ---: | ---: | ---: | :---: |',
      ...tableRows,
      '',
      '以上 16 条数据已完整输出。',
    ].join('\n');

    let round = 0;
    const sseFetch: typeof fetch = async (_url, init) => {
      round += 1;
      const reqBody = JSON.parse(String(init?.body ?? '{}')) as { stream?: boolean };
      expect(reqBody.stream).toBe(true);

      if (round === 1) {
        return new Response(
          makeChunkedStream([
            'data: {"choices":[{"index":0,"delta":{"reasoning_content":"第一轮："},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"index":0,"delta":{"reasoning_content":"调用项目工具查询。"},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_p1","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"lim"}}]},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"it\\":16}"}}]},"finish_reason":"tool_calls"}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
        );
      }

      // Split the full wide Markdown table into small SSE chunks (splitting mid-row and mid-cell)
      const contentChunks: string[] = [];
      for (let i = 0; i < fullTableMd.length; i += 23) {
        const piece = fullTableMd.slice(i, i + 23);
        contentChunks.push(
          `data: ${JSON.stringify({
            choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
          })}\n\n`,
        );
      }
      return new Response(
        makeChunkedStream([
          'data: {"choices":[{"index":0,"delta":{"reasoning_content":"第二轮：汇总并整理表格。"},"finish_reason":null}]}\n\n',
          ...contentChunks,
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
          'data: [DONE]\n\n',
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
      );
    };

    const eventTypes: string[] = [];
    const reasoningDeltas: string[] = [];
    let finalText = '';
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '用表格列出重点项目' }],
      getSnapshot,
      signal: new AbortController().signal,
      sessionId: 'sse-test-1',
      fetchImpl: sseFetch,
      streamChunkDelayMs: 0,
    })) {
      eventTypes.push(ev.type);
      if (ev.type === 'reasoning') reasoningDeltas.push(ev.delta);
      if (ev.type === 'text') finalText += ev.delta;
    }

    expect(round).toBe(2);
    // Live streaming: reasoning emitted in incremental deltas BEFORE tool and BEFORE text,
    // pausing cleanly around tool execution and emitting final reasoning-end before text.
    expect(reasoningDeltas.length).toBeGreaterThanOrEqual(3);
    expect(reasoningDeltas.join('')).toBe('第一轮：调用项目工具查询。\n\n第二轮：汇总并整理表格。');
    expect(eventTypes.filter((t) => t === 'reasoning-end').length).toBeGreaterThanOrEqual(1);
    const lastReasoningEndIdx = eventTypes.lastIndexOf('reasoning-end');
    const firstTextIdx = eventTypes.indexOf('text');
    const lastToolIdx = eventTypes.lastIndexOf('tool');
    expect(lastReasoningEndIdx).toBeGreaterThan(lastToolIdx);
    expect(lastReasoningEndIdx).toBeLessThan(firstTextIdx);
    expect(finalText).toBe(fullTableMd);

    // Verify full wide table parses completely with all 16 rows intact
    const parsedBlocks = parseMarkdown(finalText);
    const tableBlock = parsedBlocks.find((b) => b.kind === 'table');
    expect(tableBlock?.kind).toBe('table');
    if (tableBlock?.kind === 'table') {
      expect(tableBlock.headers.length).toBe(7);
      expect(tableBlock.rows.length).toBe(16);
    }
  });

  test('handles finish_reason === "length" gracefully without silent truncation', async () => {
    const { directoryUsers, eff, dataset } = loadAgenticFixtures();
    const noticeClosed = formatLengthTruncationNotice('```sql\nSELECT * FROM orders', 'zh');
    expect(noticeClosed).toContain('\n```');
    expect(noticeClosed).toContain('最大输出长度');

    const lengthFetch: typeof fetch = async () =>
      new Response(
        makeChunkedStream([
          'data: {"choices":[{"index":0,"delta":{"content":"| A | B |\\n| --- | --- |\\n| 1 | 2 |"},"finish_reason":"length"}]}\n\n',
          'data: [DONE]\n\n',
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      );

    let out = '';
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '导出超长明细' }],
      getSnapshot: () => ({
        route: 'overview',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => s,
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'sse-length-1',
      fetchImpl: lengthFetch,
      streamChunkDelayMs: 0,
    })) {
      if (ev.type === 'text') out += ev.delta;
    }
    expect(out).toContain('| 1 | 2 |');
    expect(out).toContain('最大输出长度');

    // Truncated tool-call round (finish_reason === 'length' with partial JSON args) MUST NOT execute unfiltered {} tool call
    let toolEventsOnLength = 0;
    let lengthToolOut = '';
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '查项目' }],
      getSnapshot: () => ({
        route: 'projects',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => s,
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'sse-length-tool',
      fetchImpl: async () =>
        new Response(
          makeChunkedStream([
            'data: {"choices":[{"index":0,"delta":{"reasoning_content":"准备查询"},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"department\\":\\"ap"}}]},"finish_reason":"length"}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      streamChunkDelayMs: 0,
    })) {
      if (ev.type === 'tool') toolEventsOnLength += 1;
      if (ev.type === 'text') lengthToolOut += ev.delta;
    }
    expect(toolEventsOnLength).toBe(0);
    expect(lengthToolOut).toContain('最大输出长度');
  });

  test('zero-reasoning turns never emit false reasoning-end, split-token PII stays uncorrupted in stream, and SSE bounds/EOF/parallel tool calls behave safely', async () => {
    const { directoryUsers, eff, dataset } = loadAgenticFixtures();

    // 1. Zero-reasoning turn: MUST NOT emit reasoning-end; split-token PII ("¥" + "18.6M") stays canonical in stream
    const zeroReasoningEvents: Array<{ type: string; delta?: string }> = [];
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '今日回款' }],
      getSnapshot: () => ({
        route: 'overview',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => maskFreeformText(s, true),
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'sse-zero-reason',
      fetchImpl: async () =>
        new Response(
          makeChunkedStream([
            'data: {"choices":[{"index":0,"delta":{"content":"今日回款 ¥"},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"index":0,"delta":{"content":"18.6M。"},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      streamChunkDelayMs: 0,
    })) {
      zeroReasoningEvents.push({
        type: ev.type,
        delta: ev.type === 'text' ? ev.delta : undefined,
      });
    }
    expect(zeroReasoningEvents.some((e) => e.type === 'reasoning-end')).toBe(false);
    const canonicalOut = zeroReasoningEvents
      .filter((e) => e.type === 'text')
      .map((e) => e.delta ?? '')
      .join('');
    // Canonical text stays intact without per-delta corruption; render-time masking masks the full string cleanly
    expect(canonicalOut).toBe('今日回款 ¥18.6M。');
    expect(maskFreeformText(canonicalOut, true)).not.toContain('18.6M');

    // 2. EOF flush preserves BOTH an already-complete data event AND a trailing newline-less data line
    const eofParsed: string[] = [];
    for await (const ev of parseOpenAiSseStream(
      makeChunkedStream([
        'data: {"choices":[{"index":0,"delta":{"content":"A"},"finish_reason":null}]}\n',
        'data: {"choices":[{"index":0,"delta":{"content":"B"},"finish_reason":"stop"}]}',
      ]),
    )) {
      if (ev.contentDelta) eofParsed.push(ev.contentDelta);
    }
    expect(eofParsed.join('')).toBe('AB');

    // 3. Oversized SSE line (>512KB) fails closed cleanly instead of buffering unbounded memory
    const hugeLineEvents: Array<{ errorCode?: string }> = [];
    for await (const ev of parseOpenAiSseStream(
      makeChunkedStream([`data: ${'x'.repeat(600 * 1024)}`]),
    )) {
      if (ev.error) hugeLineEvents.push({ errorCode: ev.error.code });
    }
    expect(hugeLineEvents.some((e) => e.errorCode === 'UPSTREAM_ERROR')).toBe(true);

    // 4. Outgoing history message cap prevents HTTP 400 on follow-ups after 8192-token wide tables
    const giantReply = '宽表行数据'.repeat(8000); // 40,000 chars
    const cappedHistory = buildCleanConversationHistory([
      { role: 'user', content: '列出全量明细' },
      { role: 'assistant', content: giantReply },
      { role: 'user', content: '继续分析' },
    ]);
    expect((cappedHistory[1]?.content ?? '').length).toBeLessThanOrEqual(30_000);
  });
});

describe('SHOWCASE-AI-SSE: nextCut Table Completion & Live Thinking Seconds', () => {
  test('nextCut NEVER stalls on wide multi-row Markdown tables or trailing partial rows when final=true', () => {
    const wideTable = [
      '核心指标汇总：',
      '',
      '| 区域 | 一级部门 | 项目数 | 签约额 | 回款额 | 回款率 | 支出额 | 净现金流 |',
      '| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...Array.from(
        { length: 24 },
        (_, i) =>
          `| 区域-${i + 1} | 全球交付部门${i + 1} | ${i + 5} | ¥${(i + 1) * 2.5}M | ¥${(i + 1) * 1.8}M | 72.0% | ¥${(i + 1) * 0.9}M | ¥${(i + 1) * 0.9}M |`,
      ),
      '| 合计 | 全集团 | 36 | ¥128.4M | ¥94.2M | 73.4% | ¥48.1M | ¥46.1M |',
    ].join('\n');

    // Every single offset `from` with final=true MUST strictly advance (even with words=0)
    for (let from = 0; from < wideTable.length; from += 17) {
      expect(nextCut(wideTable, from, 3, true)).toBeGreaterThan(from);
      expect(nextCut(wideTable, from, 0, true)).toBeGreaterThan(from);
    }

    // Incomplete trailing row / partial delimiter with final=true MUST complete to full length
    const partialRow = '| A | B |\n| --- | --- |\n| partial cell without newline';
    let shown = 0;
    let ticks = 0;
    while (shown < partialRow.length && ticks < 50) {
      const cut = nextCut(partialRow, shown, 3, true);
      expect(cut).toBeGreaterThan(shown);
      shown = cut;
      ticks += 1;
    }
    expect(shown).toBe(partialRow.length);

    const partialDelimiter = '| Header A | Header B |\n| ---';
    let delimShown = 0;
    let delimTicks = 0;
    while (delimShown < partialDelimiter.length && delimTicks < 50) {
      const cut = nextCut(partialDelimiter, delimShown, 3, true);
      expect(cut).toBeGreaterThan(delimShown);
      delimShown = cut;
      delimTicks += 1;
    }
    expect(delimShown).toBe(partialDelimiter.length);

    // Spaceless Chinese paragraph MUST stream incrementally even under final=false (no freeze at shown=0)
    const spacelessCjk =
      '根据全集团实时经营口径分析，亚太与北美交付部本季度回款增速领跑全公司，整体现金流保持健康稳健。';
    const firstCjkCut = nextCut(spacelessCjk, 0, 3, false);
    expect(firstCjkCut).toBeGreaterThan(0);
    expect(firstCjkCut).toBeLessThan(spacelessCjk.length);
  });

  test('ReplyHead formats live ticking thinking seconds and settled thoughtFor cleanly in ZH & EN', () => {
    expect(formatThinkingLabel('zh', 0)).toBe('正在思考');
    expect(formatThinkingLabel('zh', 3)).toBe('正在思考 · 3 秒');
    expect(formatThinkingLabel('en', 0)).toBe('Thinking');
    expect(formatThinkingLabel('en', 4)).toBe('Thinking · 4s');
    expect(formatThoughtForLabel('zh', 5)).toBe('已思考 5 秒');
    expect(formatThoughtForLabel('en', 5)).toBe('Thought for 5s');

    const model: ChatModel = { id: 'novapulse-maas-agent', name: 'NovaPulse 经营助手' };
    const startedThreeSecondsAgo = Date.now() - 3300;

    const liveZhHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ReplyHead, {
        model,
        reasoning: '正在检索项目明细…',
        thinking: true,
        thinkingStartedAt: startedThreeSecondsAgo,
        reduced: true,
        locale: 'zh',
      }),
    );
    expect(liveZhHtml.replace(/<[^>]+>/g, '')).toContain('正在思考 · 3 秒');
    expect(liveZhHtml).toContain('data-testid="reply-thought-head"');

    const liveEnHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ReplyHead, {
        model,
        reasoning: 'Querying project details…',
        thinking: true,
        thinkingStartedAt: startedThreeSecondsAgo,
        reduced: true,
        locale: 'en',
      }),
    );
    expect(liveEnHtml.replace(/<[^>]+>/g, '')).toContain('Thinking · 3s');

    const settledZhHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ReplyHead, {
        model,
        reasoning: '已核对所有部门口径。',
        thinking: false,
        thoughtFor: 6,
        reduced: true,
        locale: 'zh',
      }),
    );
    expect(settledZhHtml).toContain('已思考 6 秒');
  });
});

describe('SHOWCASE-AI-SSE: localStorage Chat Persistence & Cross-Persona V3 Isolation', () => {
  test('persists chats/currentId/turns/tools/reasoning/thoughtFor, strips transient states on hydrate, and enforces persona isolation', () => {
    expect(getAiChatStorageKey('np_u01')).toBe(`${AI_CHAT_STORAGE_PREFIX}np_u01`);
    expect(getAiChatStorageKey('np_u05')).toBe(`${AI_CHAT_STORAGE_PREFIX}np_u05`);
    expect(getAiChatStorageKey('')).toBeUndefined();
    expect(getAiChatStorageKey('anonymous')).toBeUndefined();
    expect(getAiChatStorageKey('guest')).toBeUndefined();
    expect(getAiChatStorageKey('GUEST')).toBeUndefined();

    const storage = createMemoryStorage();
    const u01Key = getAiChatStorageKey('np_u01')!;
    const u05Key = getAiChatStorageKey('np_u05')!;

    const u01Thread = threadFrom(
      [
        { role: 'user', content: '全公司回款明细' },
        {
          role: 'assistant',
          model: 'novapulse-maas-agent',
          content: '| 区域 | 回款 |\n| --- | ---: |\n| 亚太 | ¥18.6M |',
          reasoning: '核对全公司回款口径',
          thoughtFor: 4,
          tools: [
            {
              id: 'tool-1',
              name: '查询回款明细',
              status: 'done',
              summary: '24 条 · 全集团',
              icon: 'database',
              input: ['bi_query_collections({})'],
            },
            {
              id: 'tool-transient',
              name: '运行中的工具',
              status: 'running',
              icon: 'database',
            },
          ],
        },
      ],
      'novapulse-maas-agent',
      'u01',
    );
    // Simulate a reply captured mid-stream with transient marks & thinkingStartedAt
    const rootTurn = u01Thread.turns[u01Thread.root!];
    rootTurn.versions[0].reply.status = 'streaming';
    rootTurn.versions[0].reply.streamDone = false;
    rootTurn.versions[0].reply.marks = [0, 12, 24];
    rootTurn.versions[0].reply.thinkingStartedAt = Date.now();

    const u01Chats: Chat[] = [
      { id: 'chat-u01-active', title: '全公司回款明细', group: '今天', thread: u01Thread },
      {
        id: 'chat-u01-second',
        title: '历史提问',
        group: '今天',
        thread: threadFrom(
          [
            { role: 'user', content: '利润趋势' },
            { role: 'assistant', content: '毛利率稳步提升。', thoughtFor: 2 },
          ],
          'novapulse-maas-agent',
          'u01b',
        ),
      },
    ];

    expect(savePersistedChatState(u01Key, u01Chats, 'chat-u01-active', storage)).toBe(true);

    // Cross-persona V3 isolation: np_u05 MUST see zero np_u01 chats
    expect(loadPersistedChatState(u05Key, storage)).toBeNull();

    // Reload hydration for np_u01 restores both chats & currentId cleanly
    const restored = loadPersistedChatState(u01Key, storage);
    expect(restored).not.toBeNull();
    expect(restored!.currentId).toBe('chat-u01-active');
    expect(restored!.chats.length).toBe(2);

    const restoredPath = walk(restored!.chats[0].thread);
    expect(restoredPath.length).toBe(1);
    const restoredReply = restoredPath[0].version.reply;
    // Transient streaming/thinking state & marks/thinkingStartedAt stripped cleanly
    expect(restoredReply.status).toBe('stopped');
    expect(restoredReply.streamDone).toBe(true);
    expect(restoredReply.shown).toBe(restoredReply.text.length);
    expect(restoredReply.marks).toBeUndefined();
    expect(restoredReply.thinkingStartedAt).toBeUndefined();
    expect(restoredReply.reasoning).toBe('核对全公司回款口径');
    expect(restoredReply.thoughtFor).toBe(4);
    expect(restoredReply.tools[0]?.status).toBe('done');
    expect(restoredReply.tools[1]?.status).toBe('error');

    // Persisting np_u05 chat does not affect np_u01
    const u05Chats: Chat[] = [
      {
        id: 'chat-u05-only',
        title: '今日经营概览',
        group: '今天',
        thread: threadFrom(
          [
            { role: 'user', content: '今日概览' },
            { role: 'assistant', content: '受限访客仅可查看今日回款。', thoughtFor: 1 },
          ],
          'novapulse-maas-agent',
          'u05',
        ),
      },
    ];
    expect(savePersistedChatState(u05Key, u05Chats, 'chat-u05-only', storage)).toBe(true);
    expect(loadPersistedChatState(u05Key, storage)?.chats[0]?.id).toBe('chat-u05-only');
    expect(loadPersistedChatState(u01Key, storage)?.chats.length).toBe(2);
    expect(loadPersistedChatState(u01Key, storage)?.chats.some((c) => c.id === 'chat-u05-only')).toBe(
      false,
    );
  });

  test('enforces chat/byte caps, rejects corrupted JSON & prototype keys, and tolerates QuotaExceededError', () => {
    expect(parsePersistedChatState('not-json')).toBeNull();
    expect(parsePersistedChatState(JSON.stringify({ version: 99, chats: [] }))).toBeNull();

    // Prototype pollution guard
    const poisoned = parsePersistedChatState(
      JSON.stringify({
        version: 1,
        currentId: '__proto__',
        chats: [
          {
            id: '__proto__',
            title: 'bad',
            group: 'Today',
            thread: { root: 'constructor', turns: { constructor: {} } },
          },
        ],
      }),
    );
    expect(poisoned).toBeNull();

    // Chat cap enforced (MAX_PERSISTED_CHATS) while always retaining currentId
    const manyChats: Chat[] = Array.from({ length: MAX_PERSISTED_CHATS + 8 }, (_, idx) => ({
      id: `chat-${idx}`,
      title: `Chat ${idx}`,
      group: '今天',
      thread: threadFrom(
        [
          { role: 'user', content: `Prompt ${idx}` },
          { role: 'assistant', content: `Reply ${idx}` },
        ],
        'novapulse-maas-agent',
        `c${idx}`,
      ),
    }));
    const capped = buildPersistedChatState(manyChats, `chat-${MAX_PERSISTED_CHATS + 5}`);
    expect(capped.chats.length).toBe(MAX_PERSISTED_CHATS);
    expect(capped.currentId).toBe(`chat-${MAX_PERSISTED_CHATS + 5}`);
    expect(capped.chats.some((c) => c.id === capped.currentId)).toBe(true);

    // Byte cap progressively drops older non-current chats so total fits <= MAX_PERSISTED_STORAGE_BYTES
    const storage = createMemoryStorage();
    const hugeBody = 'A'.repeat(30_000);
    const heavyChats: Chat[] = Array.from({ length: 20 }, (_, idx) => ({
      id: `heavy-${idx}`,
      title: `Heavy ${idx}`,
      group: '今天',
      thread: threadFrom(
        [
          { role: 'user', content: `Q ${idx}` },
          { role: 'assistant', content: hugeBody },
        ],
        'novapulse-maas-agent',
        `h${idx}`,
      ),
    }));
    expect(savePersistedChatState('novapulse_ai_chats_v1:np_heavy', heavyChats, 'heavy-0', storage)).toBe(
      true,
    );
    const savedRaw = storage.getItem('novapulse_ai_chats_v1:np_heavy')!;
    expect(savedRaw.length).toBeLessThanOrEqual(MAX_PERSISTED_STORAGE_BYTES);
    expect(loadPersistedChatState('novapulse_ai_chats_v1:np_heavy', storage)?.currentId).toBe('heavy-0');

    // QuotaExceededError never throws
    const throwingStorage: Pick<Storage, 'setItem' | 'removeItem'> = {
      setItem() {
        throw new Error('QuotaExceededError');
      },
      removeItem() {},
    };
    expect(savePersistedChatState('novapulse_ai_chats_v1:np_quota', heavyChats.slice(0, 1), 'heavy-0', throwingStorage)).toBe(
      false,
    );

    // Permission scopeTag (permHash) mismatch invalidates & purges stale restricted chats; purgeAllPersistedAiChats clears all keys
    const permStorage = createMemoryStorage();
    expect(
      savePersistedChatState(
        'novapulse_ai_chats_v1:np_u02',
        heavyChats.slice(0, 1),
        'heavy-0',
        permStorage,
        'perm-hash-v1',
      ),
    ).toBe(true);
    expect(loadPersistedChatState('novapulse_ai_chats_v1:np_u02', permStorage, 'perm-hash-v1')?.currentId).toBe(
      'heavy-0',
    );
    expect(loadPersistedChatState('novapulse_ai_chats_v1:np_u02', permStorage, 'perm-hash-v2-revoked')).toBeNull();
    expect(permStorage.getItem('novapulse_ai_chats_v1:np_u02')).toBeNull();

    // purgeAllPersistedAiChats wipes all novapulse_ai_chats_v1:* keys without touching unrelated keys
    permStorage.setItem('novapulse_ai_chats_v1:np_u01', '{}');
    permStorage.setItem('novapulse_ai_chats_v1:np_u05', '{}');
    permStorage.setItem('unrelated_key', 'keep');
    purgeAllPersistedAiChats(permStorage);
    expect(permStorage.getItem('novapulse_ai_chats_v1:np_u01')).toBeNull();
    expect(permStorage.getItem('novapulse_ai_chats_v1:np_u05')).toBeNull();
    expect(permStorage.getItem('unrelated_key')).toBe('keep');

    // Thread exceeding MAX_PERSISTED_TURNS_PER_CHAT keeps NEWEST turns, and active version >= MAX_PERSISTED_VERSIONS_PER_TURN is preserved
    const manyTurnsMsgs = Array.from({ length: MAX_PERSISTED_TURNS_PER_CHAT + 10 }, (_, idx) => [
      { role: 'user' as const, content: `TurnPrompt-${idx}` },
      { role: 'assistant' as const, content: `TurnReply-${idx}` },
    ]).flat();
    const longThread = threadFrom(manyTurnsMsgs, 'novapulse-maas-agent', 'long');
    const longChat: Chat = { id: 'chat-long', title: 'Long', group: '今天', thread: longThread };
    const sanitizedLong = buildPersistedChatState([longChat], 'chat-long');
    const keptPath = walk(sanitizedLong.chats[0]!.thread);
    expect(keptPath.length).toBe(MAX_PERSISTED_TURNS_PER_CHAT);
    expect(keptPath[keptPath.length - 1]?.version.prompt).toBe(
      `TurnPrompt-${MAX_PERSISTED_TURNS_PER_CHAT + 9}`,
    );

    // Active version at index >= MAX_PERSISTED_VERSIONS_PER_TURN is retained
    const multiVerThread = threadFrom(
      [
        { role: 'user', content: 'v0' },
        { role: 'assistant', content: 'r0' },
      ],
      'novapulse-maas-agent',
      'mv',
    );
    const mvRoot = multiVerThread.turns[multiVerThread.root!]!;
    const baseVer = mvRoot.versions[0]!;
    mvRoot.versions = Array.from({ length: MAX_PERSISTED_VERSIONS_PER_TURN + 4 }, (_, i) => ({
      ...baseVer,
      id: `mv-v${i}`,
      prompt: `VersionPrompt-${i}`,
    }));
    mvRoot.active = MAX_PERSISTED_VERSIONS_PER_TURN + 2;
    const sanitizedMv = buildPersistedChatState(
      [{ id: 'chat-mv', title: 'MV', group: '今天', thread: multiVerThread }],
      'chat-mv',
    );
    const mvPath = walk(sanitizedMv.chats[0]!.thread);
    expect(mvPath[0]?.version.prompt).toBe(`VersionPrompt-${MAX_PERSISTED_VERSIONS_PER_TURN + 2}`);

    // Single active chat exceeding MAX_PERSISTED_STORAGE_BYTES trims oldest turns instead of stalling
    const singleHugeStorage = createMemoryStorage();
    const hugeTurnMsgs = Array.from({ length: 24 }, (_, i) => [
      { role: 'user' as const, content: `Q-${i}` },
      { role: 'assistant' as const, content: `R-${i}-` + '宽'.repeat(10_000) },
    ]).flat();
    const singleHugeChat: Chat = {
      id: 'chat-single-huge',
      title: 'Huge Single',
      group: '今天',
      thread: threadFrom(hugeTurnMsgs, 'novapulse-maas-agent', 'sh'),
    };
    expect(savePersistedChatState('novapulse_ai_chats_v1:np_sh', [singleHugeChat], 'chat-single-huge', singleHugeStorage)).toBe(
      true,
    );
    const reloadedSingleHuge = loadPersistedChatState('novapulse_ai_chats_v1:np_sh', singleHugeStorage);
    expect(reloadedSingleHuge).not.toBeNull();
    const reloadedSinglePath = walk(reloadedSingleHuge!.chats[0]!.thread);
    expect(reloadedSinglePath[reloadedSinglePath.length - 1]?.version.prompt).toBe('Q-23');
  });

  test('Round 2 P1 regressions: sentinel-free Markdown masking, cold-boot cache purge, UTF-8 body budget, implicit-index SSE tool calls, TTFT timer & multi-version pruning', async () => {
    // P1 #1: Sentinel-free masking + parseMarkdown strips U+2060 so line-1 GFM tables/headings/fences NEVER collapse;
    // pre-sentineled values are never double-obfuscated.
    const line1Table = '| 合同 | 金额 |\n| :--- | ---: |\n| NP-2026-0101 | ¥18.6M |';
    const maskedNoSentinel = maskFreeformText(line1Table, true, false);
    expect(maskedNoSentinel.startsWith(PII_SENTINEL)).toBe(false);
    expect(maskedNoSentinel).not.toContain('18.6M');
    const blocksNoSentinel = parseMarkdown(maskedNoSentinel);
    expect(blocksNoSentinel[0]?.kind).toBe('table');

    // Even if a pre-sentineled string reaches parseMarkdown, defense-in-depth preserves line-1 table & heading
    const withSentinel = `${PII_SENTINEL}${line1Table}`;
    expect(parseMarkdown(withSentinel)[0]?.kind).toBe('table');
    expect(parseMarkdown(`${PII_SENTINEL}### 标题`)[0]?.kind).toBe('h');

    // Idempotent masking: already-sentineled token is NOT double-obfuscated
    const onceMasked = maskFreeformText('¥18.6M', true, true);
    expect(onceMasked.startsWith(PII_SENTINEL)).toBe(true);
    expect(onceMasked.endsWith(PII_SENTINEL_END)).toBe(true);
    const secondPass = maskFreeformText(`总金额 ${onceMasked} 备注`, true, false);
    expect(secondPass).toContain(onceMasked.slice(1, -1));

    // P1 #2: Cold-boot purgeLocalAuthAndDataCaches('novapulse_bi') clears novapulse_ai_chats_v1:*
    const bootStorage = createMemoryStorage();
    bootStorage.setItem('novapulse_ai_chats_v1:np_u01', '{"version":1,"currentId":"c1","chats":[]}');
    bootStorage.setItem('novapulse_bi:session', 'old');
    await purgeLocalAuthAndDataCaches('novapulse_bi', {
      storage: bootStorage,
      sessionStorage: createMemoryStorage(),
      cacheStorage: null,
      getOpfsDirectory: null,
      indexedDb: null,
    });
    expect(bootStorage.getItem('novapulse_ai_chats_v1:np_u01')).toBeNull();
    expect(bootStorage.getItem('novapulse_bi:session')).toBeNull();

    // P1 #3: Multi-turn CJK wide-table history + tool calls stays strictly <= 220 KB UTF-8 and <= 96 messages
    const hugeCjkTable = '亚太核心交付项目明细表数据行'.repeat(1800); // ~25.2k chars (~75KB UTF-8)
    const heavyConversation = [
      { role: 'system' as const, content: 'System prompt' },
      { role: 'user' as const, content: '第一轮提问' },
      { role: 'assistant' as const, content: hugeCjkTable },
      { role: 'user' as const, content: '第二轮提问' },
      { role: 'assistant' as const, content: hugeCjkTable },
      { role: 'user' as const, content: '第三轮提问' },
      { role: 'assistant' as const, content: hugeCjkTable },
      { role: 'user' as const, content: '第四轮提问' },
      { role: 'assistant' as const, content: hugeCjkTable },
      { role: 'user' as const, content: '当前最新提问' },
    ];
    const budgeted = trimConversationToPayloadBudget(heavyConversation, [], 220 * 1024, 96);
    const budgetedBytes = new TextEncoder().encode(JSON.stringify({ messages: budgeted })).byteLength;
    expect(budgetedBytes).toBeLessThanOrEqual(220 * 1024);
    expect(budgeted[0]?.role).toBe('system');
    expect(budgeted[budgeted.length - 1]?.content).toBe('当前最新提问');

    // P1 #4: Upstream SSE omitting `index` across 2 parallel multi-chunk tool calls assigns stable distinct slots
    const implicitIdxStream = createNormalizedSseStream(
      makeChunkedStream([
        'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_a","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"lim"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":"it\\":2}"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_b","type":"function","function":{"name":"bi_query_collections","arguments":"{\\"lim"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":"it\\":3}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ]),
      { fallbackModel: 'maas-v1' },
    );
    const { directoryUsers, eff, dataset } = loadAgenticFixtures();
    let implicitRound = 0;
    const executedToolNames: string[] = [];
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '同时查项目和回款' }],
      getSnapshot: () => ({
        route: 'overview',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => s,
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'sse-implicit-idx',
      fetchImpl: async () => {
        implicitRound += 1;
        if (implicitRound === 1) {
          return new Response(implicitIdxStream, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response(
          makeChunkedStream([
            'data: {"choices":[{"delta":{"content":"两个工具均已正确并行执行。"},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
      streamChunkDelayMs: 0,
    })) {
      if (ev.type === 'tool' && ev.tool.status === 'done') {
        executedToolNames.push(ev.tool.input?.[0] ?? '');
      }
    }
    expect(implicitRound).toBe(2);
    expect(executedToolNames.length).toBe(2);
    expect(executedToolNames[0]).toContain('bi_query_projects({"limit":2})');
    expect(executedToolNames[1]).toContain('bi_query_collections({"limit":3})');

    // P2: Single-turn multi-version chat >512 KB UTF-8 prunes non-active versions instead of failing persistence
    const mvStorage = createMemoryStorage();
    const mvThread = threadFrom(
      [
        { role: 'user', content: '重试多次的宽表' },
        { role: 'assistant', content: '行'.repeat(28_000) },
      ],
      'novapulse-maas-agent',
      'mvbig',
    );
    const rootT = mvThread.turns[mvThread.root!]!;
    const baseV = rootT.versions[0]!;
    rootT.versions = Array.from({ length: 8 }, (_, idx) => ({
      ...baseV,
      id: `mvbig-v${idx}`,
      prompt: `Retry-${idx}`,
      reply: { ...baseV.reply, id: `mvbig-r${idx}`, text: `V${idx}-` + '宽'.repeat(28_000), shown: 28_003 },
    }));
    rootT.active = 7;
    expect(
      savePersistedChatState(
        'novapulse_ai_chats_v1:np_mvbig',
        [{ id: 'chat-mvbig', title: 'Big MV', group: '今天', thread: mvThread }],
        'chat-mvbig',
        mvStorage,
      ),
    ).toBe(true);
    const restoredMvBig = loadPersistedChatState('novapulse_ai_chats_v1:np_mvbig', mvStorage);
    expect(walk(restoredMvBig!.chats[0]!.thread)[0]?.version.prompt).toBe('Retry-7');
  });

  test('Round 3 adversarial regressions: framed sentinel masking, atomic tool-round UTF-8 budgeting, colliding explicit index:0 & indexless/idless parallel SSE tool calls', async () => {
    const { directoryUsers, eff, dataset } = loadAgenticFixtures();
    setPrivacyTokensFromDataset(dataset);
    const sampleProject = dataset.projects[0]!;
    const realPerson = sampleProject.pm || '林致远';
    const realContract = sampleProject.contractNo || 'NP-2026-0101';

    // P1 #1A: Leading framed sentinel MUST NOT bypass masking of subsequent PII
    const maskedLeading = maskFreeformText(
      `${obfuscateMoney('¥18.6M', true)}（负责人：${realPerson}，合同 ${realContract}，未收 ¥6.2M，邮箱 alice@novapulse.io）`,
      true,
      false,
    );
    expect(maskedLeading).not.toContain(realPerson);
    expect(maskedLeading).not.toContain(realContract);
    expect(maskedLeading).not.toContain('¥6.2M');
    expect(maskedLeading).not.toContain('alice@novapulse.io');
    expect(maskedLeading).not.toContain(PII_SENTINEL);
    expect(maskedLeading).not.toContain(PII_SENTINEL_END);

    // P1 #1B: Mid-string Chinese/quoted prose around framed sentinel MUST mask subsequent PII
    const maskedChinese = maskFreeformText(
      `项目「${obfuscateMoney('¥18.6M', true)}」负责人${realPerson}、未收¥6.2M`,
      true,
      false,
    );
    expect(maskedChinese).not.toContain(realPerson);
    expect(maskedChinese).not.toContain('¥6.2M');

    // P1 #1C: Spaced signed money framed sentinel is 100% idempotent (zero double-obfuscation)
    const signedMasked = obfuscateMoney('+ ¥18.6M', true);
    const signedInner = signedMasked.replace(/[\u2060\u2061]/g, '');
    const signedSecond = maskFreeformText(`净增 ${signedMasked} 环比上升`, true, false);
    expect(signedSecond).toContain(signedInner);

    // P1 #2: 4-round x 11-tool CJK turn (>300KB raw) converges <= 220KB UTF-8, preserves reasoning_content key, and never orphans role:"tool"
    const cjkToolPayload = '项目经营回款明细宽表记录数据'.repeat(160); // ~2240 chars (~6.7KB UTF-8 each)
    const toolTurnConversation: Array<{
      role: 'system' | 'user' | 'assistant' | 'tool';
      content: string | null;
      reasoning_content?: string;
      tool_call_id?: string;
      name?: string;
      tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
    }> = [
      { role: 'system', content: 'System prompt' },
      { role: 'user', content: '汇总全部 4 个区域 44 个项目明细' },
    ];
    for (let r = 0; r < 4; r += 1) {
      const tcs = Array.from({ length: 11 }, (_, idx) => ({
        id: `call_r${r}_${idx}`,
        type: 'function' as const,
        function: { name: 'bi_query_projects', arguments: `{"limit":${idx + 1}}` },
      }));
      toolTurnConversation.push({
        role: 'assistant',
        content: null,
        reasoning_content: `第 ${r + 1} 轮思考：` + '核对口径'.repeat(400),
        tool_calls: tcs,
      });
      for (const tc of tcs) {
        toolTurnConversation.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: 'bi_query_projects',
          content: cjkToolPayload,
        });
      }
    }
    const trimmedTools = trimConversationToPayloadBudget(toolTurnConversation, [], 220 * 1024, 30);
    const trimmedBytes = new TextEncoder().encode(JSON.stringify({ messages: trimmedTools })).byteLength;
    expect(trimmedBytes).toBeLessThanOrEqual(220 * 1024);
    expect(trimmedTools.length).toBeLessThanOrEqual(30);
    expect(trimmedTools[0]?.role).toBe('system');
    expect(trimmedTools[1]?.role).toBe('user');
    // Every surviving assistant(tool_calls) retains the reasoning_content key, and zero orphaned role:"tool" messages exist
    let seenAssistantToolCall = false;
    for (let i = 2; i < trimmedTools.length; i += 1) {
      const msg = trimmedTools[i]!;
      if (msg.role === 'assistant' && msg.tool_calls?.length) {
        expect('reasoning_content' in msg).toBe(true);
        seenAssistantToolCall = true;
      } else if (msg.role === 'tool') {
        expect(seenAssistantToolCall).toBe(true);
      }
    }

    // P1 #3A: Colliding explicit index:0 with id-less continuation chunk routes cleanly to remapped slot 1
    const collidingStream = createNormalizedSseStream(
      makeChunkedStream([
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"limit\\":2}"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_b","type":"function","function":{"name":"bi_query_collections","arguments":"{\\"lim"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"it\\":3}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ]),
      { fallbackModel: 'maas-v1' },
    );
    let collideRound = 0;
    const collideTools: string[] = [];
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '并行查询' }],
      getSnapshot: () => ({
        route: 'overview',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => s,
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'sse-collide-idx0',
      fetchImpl: async () => {
        collideRound += 1;
        if (collideRound === 1) {
          return new Response(collidingStream, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response(
          makeChunkedStream([
            'data: {"choices":[{"delta":{"content":"并行查询已完成。"},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
      streamChunkDelayMs: 0,
    })) {
      if (ev.type === 'tool' && ev.tool.status === 'done') {
        collideTools.push(ev.tool.input?.[0] ?? '');
      }
    }
    expect(collideRound).toBe(2);
    expect(collideTools).toEqual(['bi_query_projects({"limit":2})', 'bi_query_collections({"limit":3})']);

    // P1 #3B: Parallel tool calls omitting BOTH index and id get distinct slots 0 and 1
    const indexlessIdlessStream = createNormalizedSseStream(
      makeChunkedStream([
        'data: {"choices":[{"delta":{"tool_calls":[{"function":{"name":"bi_query_projects","arguments":"{\\"limit\\":2}"}},{"function":{"name":"bi_query_collections","arguments":"{\\"limit\\":3}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ]),
      { fallbackModel: 'maas-v1' },
    );
    const parsedIndexless: Array<{ index: number; name?: string; arguments?: string }> = [];
    for await (const ev of parseOpenAiSseStream(indexlessIdlessStream)) {
      for (const tc of ev.toolCallDeltas ?? []) {
        parsedIndexless.push({ index: tc.index, name: tc.name, arguments: tc.arguments });
      }
    }
    expect(parsedIndexless.length).toBe(2);
    expect(parsedIndexless[0]).toEqual({ index: 0, name: 'bi_query_projects', arguments: '{"limit":2}' });
    expect(parsedIndexless[1]).toEqual({ index: 1, name: 'bi_query_collections', arguments: '{"limit":3}' });
  });

  test('Round 4 regressions: canonical stripPiiSentinel, end-to-end reasoning_content:"", threadFrom thinkingActive=false, ingress sentinel strip, 13th-tool-call isolation & payload budget guards', async () => {
    const { directoryUsers, eff, dataset } = loadAgenticFixtures();
    setPrivacyTokensFromDataset(dataset);

    // P1 #1: stripPiiSentinel removes both U+2060 and U+2061 cleanly so masked compact money parses to non-zero numbers
    const maskedCompact = obfuscateMoney('¥18.6万', true);
    expect(maskedCompact.startsWith(PII_SENTINEL)).toBe(true);
    expect(maskedCompact.endsWith(PII_SENTINEL_END)).toBe(true);
    const strippedCompact = stripPiiSentinel(maskedCompact);
    expect(strippedCompact).not.toContain(PII_SENTINEL);
    expect(strippedCompact).not.toContain(PII_SENTINEL_END);
    expect(strippedCompact.endsWith('万')).toBe(true);
    expect(Number(strippedCompact.replace(/[¥万,\s]/g, ''))).toBeGreaterThan(0);

    // Source-invariant: FunnelPage.tsx and DrilldownModal.tsx MUST use canonical stripPiiSentinel (no ad-hoc \u2060-only stripping)
    const funnelSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'domains/novapulse/web/pages/FunnelPage.tsx'),
      'utf8',
    );
    const drilldownSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'domains/novapulse/web/components/workbench/DrilldownModal.tsx'),
      'utf8',
    );
    expect(funnelSrc).toContain('stripPiiSentinel');
    expect(funnelSrc).not.toMatch(/\.replace\(\/\\u2060\/g\s*,/);
    expect(funnelSrc).not.toMatch(/\.replaceAll\(\s*PII_SENTINEL\s*,/);
    expect(drilldownSrc).toContain('stripPiiSentinel');
    expect(drilldownSrc).not.toMatch(/\.replaceAll\(\s*PII_SENTINEL\s*,/);

    // P1 #2A: End-to-end trimConversationToPayloadBudget Stage 4 -> createAiChatHandler preserves `reasoning_content: ""` key
    const forwardedPayloads: Array<{ messages?: Array<Record<string, unknown>> }> = [];
    const handler = createAiChatHandler({
      env: {
        MAAS_API_KEY: 'test-secret-key',
        MAAS_BASE_URL: 'https://maas.example.test/v1',
        MAAS_MODEL: 'deepseek-reasoner-test',
      },
      rateLimiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      fetchImpl: async (_url, init) => {
        forwardedPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(
          JSON.stringify({
            id: 'chatcmpl-r4',
            model: 'deepseek-reasoner-test',
            choices: [{ message: { role: 'assistant', content: '核对完成。' }, finish_reason: 'stop' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const compactedForProxy = trimConversationToPayloadBudget(
      [
        { role: 'system', content: 'System' },
        { role: 'user', content: '查项目' },
        {
          role: 'assistant',
          content: null,
          reasoning_content: 'R'.repeat(6000),
          tool_calls: [{ id: 'c1', type: 'function', function: { name: 'bi_query_projects', arguments: '{"limit":2}' } }],
        },
        { role: 'tool', tool_call_id: 'c1', name: 'bi_query_projects', content: 'X'.repeat(6000) },
      ],
      [],
      900,
      96,
    );
    const res = await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.54' },
      body: { messages: compactedForProxy, stream: false },
    });
    expect(res.status).toBe(200);
    const forwardedAssistant = forwardedPayloads[0]?.messages?.find(
      (m) => m.role === 'assistant' && Array.isArray(m.tool_calls),
    );
    expect(forwardedAssistant).toBeDefined();
    expect('reasoning_content' in forwardedAssistant!).toBe(true);
    expect(forwardedAssistant!.reasoning_content).toBe('');

    // P1 #2B: executeAgenticChatTurn preserves `reasoning_content: ""` on empty-reasoning Round 2 tool call in a thinking turn
    const turnBodies: Array<{ messages?: Array<Record<string, unknown>> }> = [];
    let emptyReasonRound = 0;
    for await (const _ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '两轮工具查询' }],
      getSnapshot: () => ({
        route: 'overview',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => s,
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'r4-empty-reasoning-round2',
      fetchImpl: async (_url, init) => {
        emptyReasonRound += 1;
        turnBodies.push(JSON.parse(String(init?.body ?? '{}')));
        if (emptyReasonRound === 1) {
          return new Response(
            makeChunkedStream([
              'data: {"choices":[{"delta":{"reasoning_content":"第一轮先查项目。"},"finish_reason":null}]}\n\n',
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_r1","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"limit\\":1}"}}]},"finish_reason":"tool_calls"}]}\n\n',
              'data: [DONE]\n\n',
            ]),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        if (emptyReasonRound === 2) {
          return new Response(
            makeChunkedStream([
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_r2","type":"function","function":{"name":"bi_query_collections","arguments":"{\\"limit\\":1}"}}]},"finish_reason":"tool_calls"}]}\n\n',
              'data: [DONE]\n\n',
            ]),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        return new Response(
          makeChunkedStream([
            'data: {"choices":[{"delta":{"content":"两轮已完成。"},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
      streamChunkDelayMs: 0,
    })) {
      // drain
    }
    expect(emptyReasonRound).toBe(3);
    const round3Assistants = (turnBodies[2]?.messages ?? []).filter(
      (m) => m.role === 'assistant' && Array.isArray(m.tool_calls),
    );
    expect(round3Assistants.length).toBe(2);
    expect(round3Assistants[1] && 'reasoning_content' in round3Assistants[1]).toBe(true);
    expect(round3Assistants[1]?.reasoning_content).toBe('');

    // P1 #3: threadFrom settled assistant replies have thinkingActive: false & thinkingStartedAt: undefined
    const settledThread = threadFrom(
      [
        { role: 'user', content: '分析图表异常' },
        { role: 'assistant', content: '图表异常原因为 Q3 季节性回款集中。', thoughtFor: 3 },
      ],
      'novapulse-maas-agent',
      'chart-continue',
    );
    const settledReply = walk(settledThread)[0]!.version.reply;
    expect(settledReply.status).toBe('done');
    expect(settledReply.streamDone).toBe(true);
    expect(settledReply.thinkingActive).toBe(false);
    expect(settledReply.thinkingStartedAt).toBeUndefined();

    // P2 #5: Incoming LLM `\u2060<raw PII>\u2061` is stripped at ingress and masked by privacyMask; multi-span maskEmail is not bypassed
    const injectedEmail = 'alice@novapulse.io';
    let streamedText = '';
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '测试脱敏' }],
      getSnapshot: () => ({
        route: 'overview',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => s,
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'r4-ingress-strip',
      fetchImpl: async () =>
        new Response(
          makeChunkedStream([
            `data: {"choices":[{"delta":{"content":"联系人 ${PII_SENTINEL}${injectedEmail}${PII_SENTINEL_END} 金额 ${PII_SENTINEL}¥18.6M${PII_SENTINEL_END}"},"finish_reason":"stop"}]}\n\n`,
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      streamChunkDelayMs: 0,
    })) {
      if (ev.type === 'text') streamedText += ev.delta;
    }
    expect(streamedText).not.toContain(PII_SENTINEL);
    expect(streamedText).not.toContain(PII_SENTINEL_END);
    const maskedRendered = maskFreeformText(streamedText, true, false);
    expect(maskedRendered).not.toContain(injectedEmail);
    expect(maskedRendered).not.toContain('18.6M');
    const multiSpanEmail = maskEmail(`${PII_SENTINEL}a***@b.io${PII_SENTINEL_END} ${injectedEmail} ${PII_SENTINEL}c***@d.io${PII_SENTINEL_END}`, true, false);
    expect(multiSpanEmail).not.toContain(injectedEmail);

    // P2 #6: 13th parallel indexless SSE tool call & continuation NEVER corrupt Slot 11's valid JSON; sparse index >= 12 maps cleanly
    const thirteenChunks: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      thirteenChunks.push(
        `data: {"choices":[{"delta":{"tool_calls":[{"id":"call_${i}","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"limit\\":${i + 1}}"}}]},"finish_reason":null}]}\n\n`,
      );
    }
    // 13th call overflows the 12-slot cap, followed by an id-less continuation chunk
    thirteenChunks.push(
      'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_12","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"limit\\":"}}]},"finish_reason":null}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":"13}"}}]},"finish_reason":"tool_calls"}]}\n\n',
      'data: [DONE]\n\n',
    );
    const thirteenNorm = createNormalizedSseStream(makeChunkedStream(thirteenChunks), { fallbackModel: 'maas-v1' });
    let thirteenRound = 0;
    const thirteenExecuted: string[] = [];
    for await (const ev of executeAgenticChatTurn({
      messages: [{ role: 'user', content: '13 个并发工具' }],
      getSnapshot: () => ({
        route: 'overview',
        role: 'ops_admin',
        departmentScope: 'all',
        dataset,
        directoryUsers,
        effectivePermissions: eff,
        locale: 'zh',
        maskText: (s) => s,
        getDepartmentLabel: (k) => k,
      }),
      signal: new AbortController().signal,
      sessionId: 'r4-13-tools',
      fetchImpl: async () => {
        thirteenRound += 1;
        if (thirteenRound === 1) {
          return new Response(thirteenNorm, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response(
          makeChunkedStream([
            'data: {"choices":[{"delta":{"content":"全部 12 个工具完整执行。"},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
      streamChunkDelayMs: 0,
    })) {
      if (ev.type === 'tool' && ev.tool.status === 'done') {
        thirteenExecuted.push(ev.tool.input?.[0] ?? '');
      }
    }
    expect(thirteenExecuted.length).toBe(12);
    expect(thirteenExecuted[11]).toBe('bi_query_projects({"limit":12})');

    // Sparse explicit index >= 12 maps cleanly into free slot 0
    const sparseStream = createNormalizedSseStream(
      makeChunkedStream([
        'data: {"choices":[{"delta":{"tool_calls":[{"index":15,"id":"call_sparse","type":"function","function":{"name":"bi_query_projects","arguments":"{\\"lim"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":15,"function":{"arguments":"it\\":4}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ]),
      { fallbackModel: 'maas-v1' },
    );
    const sparseDeltas: Array<{ index: number; arguments?: string }> = [];
    for await (const ev of parseOpenAiSseStream(sparseStream)) {
      for (const tc of ev.toolCallDeltas ?? []) {
        sparseDeltas.push({ index: tc.index, arguments: tc.arguments });
      }
    }
    expect(sparseDeltas.length).toBe(2);
    expect(sparseDeltas[0]?.index).toBe(0);
    expect(sparseDeltas[1]?.index).toBe(0);

    // P2 #7: trimConversationToPayloadBudget clamps >30K single message even under 220KB and handles systemless/userless arrays cleanly
    const overSingleChar = trimConversationToPayloadBudget(
      [
        { role: 'system', content: 'S' },
        { role: 'user', content: 'U'.repeat(40_000) },
      ],
      [],
      220 * 1024,
      96,
    );
    expect((overSingleChar[1]?.content ?? '').length).toBeLessThanOrEqual(30_000);

    const systemless = trimConversationToPayloadBudget(
      [
        { role: 'user', content: 'Q1' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'bi_query_projects', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'tc1', name: 'bi_query_projects', content: 'T'.repeat(2000) },
      ],
      [],
      500,
      96,
    );
    expect(systemless[0]?.role).toBe('user');
    expect(systemless.filter((m) => m.role === 'tool').length).toBe(
      systemless.some((m) => m.role === 'assistant' && m.tool_calls?.length) ? 1 : 0,
    );
  });
});
