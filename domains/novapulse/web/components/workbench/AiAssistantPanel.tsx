import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AiMascot } from '@local-bi/ui-kit/arc/ai-mascot/ai-mascot.tsx';
import {
  AiChat,
  type AiChatHistoryItem,
  type AiChatMessage,
  type ChatModel,
  type ChatRespond,
  type ChatStreamEvent,
  type ChatSuggestion,
} from '@local-bi/ui-kit/arc/blocks/ai-chat/ai-chat.tsx';
import {
  ClaudeMark,
  PostgresqlMark,
} from '@local-bi/ui-kit/arc/blocks/ai-chat/ai-chat-marks.tsx';
import type { Locale } from '@local-bi/contracts';
import { useWorkbench } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';
import {
  SHOWCASE_MCP_TOOLS,
  executeShowcaseMcpTool,
  getOpenAiToolDefinitions,
  type ShowcaseMcpToolResult,
} from '../../showcase/mcp-tool-runner.ts';
import styles from './AiAssistantPanel.module.css';

export const MAX_AI_TOOL_ROUNDS = 5;
const MAX_TOOL_RESULT_CHARS = 12_000;
const MAX_HISTORY_MESSAGES = 11;

export interface ProxyToolCall {
  readonly id: string;
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly arguments: string;
  };
}

export interface ProxyChatMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string | null;
  readonly tool_call_id?: string;
  readonly name?: string;
  readonly tool_calls?: readonly ProxyToolCall[];
  readonly reasoning_content?: string;
}

export interface ProxyChatResponse {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: ProxyChatMessage | string;
  readonly model?: string;
  readonly source?: 'server';
  readonly retryAfterSeconds?: number;
}

export interface AiProxyFailure {
  readonly status?: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;
  readonly isNetworkError?: boolean;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

export function parseToolCallArguments(rawArgs: unknown): Record<string, unknown> {
  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, unknown>;
  }
  if (typeof rawArgs === 'string' && rawArgs.trim()) {
    try {
      const parsed = JSON.parse(rawArgs) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function serializeToolResultForLlm(
  result: ShowcaseMcpToolResult,
  maxChars: number = MAX_TOOL_RESULT_CHARS,
): string {
  const full = JSON.stringify(result);
  if (full.length <= maxChars) {
    return full;
  }

  const baseEnvelope = {
    ok: result.ok,
    tool: result.tool,
    authorized: result.authorized,
    ...(result.deniedReason ? { deniedReason: result.deniedReason } : {}),
    scopeNote: result.scopeNote,
    rowCount: result.rowCount,
    truncated: true,
    preview: '',
  };

  // Shrink preview budget conservatively to guarantee the double-encoded JSON fits <= maxChars.
  let previewChars = Math.max(0, maxChars - JSON.stringify(baseEnvelope).length);
  let serialized = JSON.stringify({ ...baseEnvelope, preview: full.slice(0, previewChars) });
  while (serialized.length > maxChars && previewChars > 0) {
    const excess = serialized.length - maxChars;
    previewChars = Math.max(0, previewChars - Math.max(excess, Math.ceil(previewChars * 0.15)));
    serialized = JSON.stringify({ ...baseEnvelope, preview: full.slice(0, previewChars) });
  }
  return serialized;
}

/**
 * Produces a strictly valid alternating `user -> assistant -> ... -> user` history slice:
 * - Drops empty/whitespace assistant entries (from failed or stopped turns)
 * - Collapses consecutive same-role turns so strict MaaS chat templates never reject them
 * - Trims any leading assistant message after slicing so the first message after `system` is always `user`
 */
export function buildCleanConversationHistory(
  messages: readonly AiChatMessage[],
  maxMessages: number = MAX_HISTORY_MESSAGES,
): ProxyChatMessage[] {
  const normalized: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of messages) {
    const role: 'user' | 'assistant' = m.role === 'assistant' ? 'assistant' : 'user';
    const content = typeof m.content === 'string' ? m.content.trim() : '';
    if (!content) continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === role) {
      // If a previous user turn had no valid assistant reply, replace with latest user turn;
      // if consecutive assistant entries appear, keep the latest non-empty one.
      normalized[normalized.length - 1] = { role, content };
    } else {
      normalized.push({ role, content });
    }
  }

  let sliced = normalized.slice(-Math.max(1, maxMessages));
  while (sliced.length > 0 && sliced[0]?.role === 'assistant') {
    sliced = sliced.slice(1);
  }
  return sliced;
}

export function formatAiProxyError(failure: AiProxyFailure, locale: Locale): string {
  const isZh = locale === 'zh';
  const code = failure.code ?? '';
  const status = failure.status ?? 0;

  if (failure.isNetworkError) {
    return isZh
      ? '无法连接到 AI 服务端代理，请检查网络连接后重试。'
      : 'Unable to reach the AI server proxy. Please check your network connection and retry.';
  }

  if (status === 503 || code === 'AI_NOT_CONFIGURED') {
    return isZh
      ? '服务端 AI 模型环境变量尚未配置，当前无法调用真实大模型。请联系管理员在服务端完成 MaaS 密钥、接口地址与模型配置后重试。'
      : 'Server-side AI model credentials are not configured yet. Please ask an administrator to configure the MaaS server environment variables and try again.';
  }

  if (status === 429 || code === 'RATE_LIMITED' || code === 'UPSTREAM_RATE_LIMITED') {
    const waitSeconds =
      typeof failure.retryAfterSeconds === 'number' && failure.retryAfterSeconds > 0
        ? Math.ceil(failure.retryAfterSeconds)
        : null;
    if (waitSeconds !== null) {
      return isZh
        ? `当前 AI 请求过于频繁，已触发限流保护，请在 ${waitSeconds} 秒后重试。`
        : `Too many AI requests. Rate limit is active — please retry in ${waitSeconds}s.`;
    }
    return isZh
      ? '当前 AI 请求过于频繁，已触发限流保护，请稍后重试。'
      : 'Too many AI requests. Rate limit is active — please try again shortly.';
  }

  if (status === 504 || code === 'UPSTREAM_TIMEOUT') {
    return isZh
      ? '上游大模型响应超时，请稍后重试。'
      : 'The upstream AI model service timed out. Please try again shortly.';
  }

  if (code === 'UPSTREAM_AUTH_ERROR') {
    return isZh
      ? '服务端大模型鉴权失败，请联系管理员核对服务端 MaaS 凭证配置。'
      : 'Server AI credentials were rejected by the upstream model service. Please ask an administrator to verify the MaaS configuration.';
  }

  if (code === 'UPSTREAM_EMPTY' || code === 'UPSTREAM_INVALID_JSON') {
    return isZh
      ? '上游大模型未返回有效回复内容，请稍后重试或换一种问法。'
      : 'The upstream AI model returned an empty or invalid response. Please try again or rephrase your question.';
  }

  if (status === 404 || code === 'PROXY_UNAVAILABLE') {
    return isZh
      ? '当前环境未挂载 /api/ai/chat 服务端代理，无法调用真实大模型。'
      : 'The /api/ai/chat server proxy is unavailable in this environment.';
  }

  if (status === 400 || status === 413 || code === 'INVALID_REQUEST' || code === 'PAYLOAD_TOO_LARGE') {
    return isZh
      ? '当前对话请求超出长度限制或格式无效，请缩短问题或新建对话后重试。'
      : 'The request is invalid or exceeds the maximum payload size. Please shorten your prompt or start a new chat.';
  }

  return isZh
    ? '上游大模型服务暂时不可用，请稍后重试。'
    : 'The upstream AI model service is temporarily unavailable. Please try again shortly.';
}

function isAssistantPayload(value: unknown): value is ProxyChatMessage {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export interface AgenticChatContextSnapshot {
  readonly route: string;
  readonly role: Parameters<typeof executeShowcaseMcpTool>[2]['role'];
  readonly departmentScope: string;
  readonly dataset: Parameters<typeof executeShowcaseMcpTool>[2]['dataset'];
  readonly directoryUsers: Parameters<typeof executeShowcaseMcpTool>[2]['directoryUsers'];
  readonly effectivePermissions: Parameters<typeof executeShowcaseMcpTool>[2]['effectivePermissions'];
  readonly allowPeriodExpenseDetail?: boolean;
  readonly locale: Locale;
  readonly maskText: (value: string) => string;
  readonly getDepartmentLabel: Parameters<typeof executeShowcaseMcpTool>[2]['getDepartmentLabel'];
}

export async function* executeAgenticChatTurn(params: {
  readonly messages: readonly AiChatMessage[];
  readonly getSnapshot: () => AgenticChatContextSnapshot;
  readonly signal: AbortSignal;
  readonly sessionId: string;
  readonly fetchImpl?: typeof fetch;
  readonly onWriting?: () => void;
  readonly streamChunkDelayMs?: number;
}): AsyncIterable<ChatStreamEvent> {
  const {
    messages,
    getSnapshot,
    signal,
    sessionId,
    fetchImpl = globalThis.fetch,
    onWriting,
    streamChunkDelayMs = 14,
  } = params;

  const snap = getSnapshot();
  const initialIsZh = snap.locale === 'zh';

  const eff = snap.effectivePermissions;
  const today = snap.dataset.meta.latestBusinessDay || new Date().toISOString().slice(0, 10);
  const systemPrompt = [
    'You are the NovaPulse BI Executive AI Assistant.',
    `Today's live business date is ${today}. Active page route: ${snap.route}. Active department filter: ${snap.departmentScope}.`,
    `Respond in ${initialIsZh ? 'Chinese (简体中文)' : 'English'}.`,
    `Active persona userId: ${eff.userId || 'unknown'} (isAdmin=${eff.isAdmin}).`,
    'Always call the provided BI tools to obtain live, V3-authorized figures and NEVER fabricate numbers.',
    'If a tool returns authorized=false or redacted/null fields due to V3 permissions, transparently explain the active V3 permission restriction to the user without guessing restricted figures.',
    'Keep answers concise, analytical, scannable, and formatted with Markdown.',
  ].join(' ');

  const toolDefinitions = getOpenAiToolDefinitions();

  const callProxy = async (
    conversation: readonly ProxyChatMessage[],
    toolChoice: 'auto' | 'none',
  ): Promise<ProxyChatMessage> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-showcase-session': sessionId,
    };

    let res: Response;
    try {
      res = await fetchImpl('/api/ai/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          messages: conversation,
          tools: toolDefinitions,
          tool_choice: toolChoice,
          temperature: 0.2,
        }),
        signal,
      });
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw err;
      }
      throw new Error(formatAiProxyError({ isNetworkError: true }, getSnapshot().locale));
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (res.ok && contentType && !contentType.includes('application/json')) {
      throw new Error(
        formatAiProxyError(
          { status: res.status, code: 'PROXY_UNAVAILABLE' },
          getSnapshot().locale,
        ),
      );
    }

    const json = (await res.json().catch(() => null)) as ProxyChatResponse | null;
    if (!res.ok || !json?.ok || !isAssistantPayload(json.message)) {
      const retryHeader = res.headers.get('Retry-After');
      const retryFromHeader = retryHeader ? Number.parseInt(retryHeader, 10) : NaN;
      const retryAfterSeconds =
        typeof json?.retryAfterSeconds === 'number'
          ? json.retryAfterSeconds
          : Number.isFinite(retryFromHeader) && retryFromHeader > 0
            ? retryFromHeader
            : undefined;

      throw new Error(
        formatAiProxyError(
          {
            status: res.status,
            code: json?.code ?? (res.ok && json === null ? 'PROXY_UNAVAILABLE' : undefined),
            retryAfterSeconds,
          },
          getSnapshot().locale,
        ),
      );
    }

    return json.message;
  };

  const cleanHistory = buildCleanConversationHistory(messages, MAX_HISTORY_MESSAGES);
  const conversation: ProxyChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...cleanHistory,
  ];

  let finalContent = '';

  // Real server LLM + in-browser V3-permission-enforced tool-calling loop.
  // Allows up to MAX_AI_TOOL_ROUNDS tool turns plus one guaranteed final synthesis turn with tool_choice: 'none'.
  for (let round = 0; round <= MAX_AI_TOOL_ROUNDS; round += 1) {
    const allowTools = round < MAX_AI_TOOL_ROUNDS;
    const msg = await callProxy(conversation, allowTools ? 'auto' : 'none');

    const reasoning =
      typeof msg.reasoning_content === 'string' && msg.reasoning_content.trim()
        ? msg.reasoning_content.trim()
        : undefined;
    if (reasoning) {
      yield {
        type: 'reasoning',
        delta: getSnapshot().maskText(reasoning),
      };
      yield { type: 'reasoning-end' };
    }

    const rawToolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (allowTools && rawToolCalls.length > 0) {
      const normalizedToolCalls: ProxyToolCall[] = rawToolCalls.map((tc, idx) => ({
        id: tc.id?.trim() || `bi-tool-${Date.now()}-${round}-${idx}`,
        type: 'function',
        function: {
          name: tc.function?.name?.trim() || 'unknown',
          arguments:
            typeof tc.function?.arguments === 'string'
              ? tc.function.arguments
              : JSON.stringify(tc.function?.arguments ?? {}),
        },
      }));

      // Preserve reasoning_content alongside tool_calls for thinking MaaS models (DeepSeek/Kimi/Qwen3).
      conversation.push({
        role: 'assistant',
        content: msg.content ?? null,
        tool_calls: normalizedToolCalls,
        ...(reasoning ? { reasoning_content: reasoning } : {}),
      });

      for (const tc of normalizedToolCalls) {
        const currentSnap = getSnapshot();
        const isZhNow = currentSnap.locale === 'zh';
        const fnName = tc.function.name;
        const parsedArgs = parseToolCallArguments(tc.function.arguments);
        const toolSpec = SHOWCASE_MCP_TOOLS.find((item) => item.name === fnName);
        const displayLabel = toolSpec ? (isZhNow ? toolSpec.labelZh : toolSpec.labelEn) : fnName;

        yield {
          type: 'tool',
          tool: {
            id: tc.id,
            name: displayLabel,
            activeName: isZhNow ? `正在查询: ${displayLabel}` : `Querying: ${displayLabel}`,
            status: 'running',
            icon: 'database',
            mark: PostgresqlMark,
            input: [`${fnName}(${JSON.stringify(parsedArgs)})`],
          },
        };

        // Execute strictly under LIVE current persona's V3 permissions.
        const toolRes: ShowcaseMcpToolResult = executeShowcaseMcpTool(fnName, parsedArgs, {
          dataset: currentSnap.dataset,
          effectivePermissions: currentSnap.effectivePermissions,
          role: currentSnap.role,
          locale: currentSnap.locale,
          allowPeriodExpenseDetail: currentSnap.allowPeriodExpenseDetail,
          directoryUsers: currentSnap.directoryUsers,
          getDepartmentLabel: currentSnap.getDepartmentLabel,
        });

        yield {
          type: 'tool',
          tool: {
            id: tc.id,
            name: toolRes.authorized
              ? displayLabel
              : `${displayLabel} (${isZhNow ? 'V3 拦截' : 'V3 Denied'})`,
            status: toolRes.authorized ? 'done' : 'error',
            summary: toolRes.authorized
              ? `${toolRes.rowCount} ${isZhNow ? '条 · ' : 'rows · '}${toolRes.scopeNote}`
              : (toolRes.deniedReason ?? 'PERMISSION_DENIED'),
            icon: 'database',
            mark: PostgresqlMark,
            input: [`${fnName}(${JSON.stringify(parsedArgs)})`],
          },
        };

        conversation.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: fnName,
          content: serializeToolResultForLlm(toolRes),
        });
      }
      continue;
    }

    finalContent = typeof msg.content === 'string' ? msg.content.trim() : '';
    break;
  }

  if (!finalContent) {
    throw new Error(
      formatAiProxyError({ status: 502, code: 'UPSTREAM_EMPTY' }, getSnapshot().locale),
    );
  }

  onWriting?.();
  const text = getSnapshot().maskText(finalContent);
  const chunkSize = 32;
  for (let i = 0; i < text.length; i += chunkSize) {
    yield { type: 'text', delta: text.slice(i, i + chunkSize) };
    if (streamChunkDelayMs > 0) {
      await sleep(streamChunkDelayMs, signal);
    }
  }
}

export function AiAssistantPanel() {
  const {
    route,
    role,
    departmentScope,
    dataset,
    directoryUsers,
    effectivePermissions,
    allowPeriodExpenseDetail,
    setAiOpen,
    aiStatus,
    setAiStatus,
    pendingAiPrompt,
    clearPendingAiPrompt,
    aiChartSessions,
    activeAiChartSessionId,
    aiChartSyncSeq,
    clearActiveChartAiChat,
  } = useWorkbench();
  const {
    locale,
    t,
    maskText,
    getDepartmentLabel,
  } = useI18n();

  const activeUserId = effectivePermissions.userId || 'anonymous';
  const [chatSessionKey, setChatSessionKey] = useState(0);
  const [seedMessages, setSeedMessages] = useState<AiChatMessage[] | undefined>(undefined);
  const [activeChatTitle, setActiveChatTitle] = useState<string | undefined>(undefined);
  const idleTimerRef = useRef<number | null>(null);
  const activeRunSeqRef = useRef(0);
  const prevUserIdRef = useRef<string>(activeUserId);
  const sessionIdRef = useRef<string>(`np_ai_${Math.random().toString(36).slice(2, 10)}`);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearIdleTimer();
      setAiStatus('idle');
    };
  }, [clearIdleTimer, setAiStatus]);

  // Strict cross-persona V3 isolation: switching personas aborts in-flight turns (via key remount),
  // rotates session ID, and wipes prior persona messages & chart seeds immediately.
  useEffect(() => {
    if (prevUserIdRef.current === activeUserId) return;
    prevUserIdRef.current = activeUserId;
    activeRunSeqRef.current += 1;
    clearIdleTimer();
    setAiStatus('idle');
    clearActiveChartAiChat();
    setSeedMessages(undefined);
    setActiveChatTitle(undefined);
    sessionIdRef.current = `np_ai_${Math.random().toString(36).slice(2, 10)}`;
    setChatSessionKey((k) => k + 1);
  }, [activeUserId, clearIdleTimer, setAiStatus, clearActiveChartAiChat]);

  const stateRef = useRef({
    route,
    role,
    departmentScope,
    dataset,
    directoryUsers,
    effectivePermissions,
    allowPeriodExpenseDetail,
    locale,
    maskText,
    getDepartmentLabel,
  });
  stateRef.current = {
    route,
    role,
    departmentScope,
    dataset,
    directoryUsers,
    effectivePermissions,
    allowPeriodExpenseDetail,
    locale,
    maskText,
    getDepartmentLabel,
  };

  useEffect(() => {
    if (!pendingAiPrompt) return;
    clearActiveChartAiChat();
    setActiveChatTitle(undefined);
    setSeedMessages([{ role: 'user', content: maskText(pendingAiPrompt.text) }]);
    setChatSessionKey((k) => k + 1);
    clearPendingAiPrompt();
  }, [pendingAiPrompt, clearPendingAiPrompt, clearActiveChartAiChat, maskText]);

  useEffect(() => {
    if (aiChartSyncSeq <= 0 || !activeAiChartSessionId) return;
    const session = aiChartSessions.find((item) => item.id === activeAiChartSessionId);
    if (!session) return;
    clearIdleTimer();
    setAiStatus('idle');
    setSeedMessages(
      session.messages.map((m) => ({
        role: m.role,
        content: maskText(m.content),
      })),
    );
    setActiveChatTitle(maskText(session.title));
    setChatSessionKey((k) => k + 1);
  }, [aiChartSyncSeq, activeAiChartSessionId, aiChartSessions, clearIdleTimer, setAiStatus, maskText]);

  const chartHistory = useMemo<AiChatHistoryItem[]>(
    () =>
      aiChartSessions
        .filter((s) => s.id !== activeAiChartSessionId)
        .map((s) => ({
          id: s.id,
          title: maskText(s.title),
          group: locale === 'zh' ? '图表分析' : 'Chart Analysis',
          messages: s.messages.map((m) => ({
            role: m.role,
            content: maskText(m.content),
          })),
        })),
    [aiChartSessions, activeAiChartSessionId, locale, maskText],
  );

  const models = useMemo<ChatModel[]>(
    () => [
      {
        id: 'novapulse-maas-agent',
        name: locale === 'zh' ? 'NovaPulse 经营助手' : 'NovaPulse AI Assistant',
        mark: ClaudeMark,
        color: 'var(--tone-sky)',
      },
    ],
    [locale],
  );

  const suggestions = useMemo<ChatSuggestion[]>(() => {
    const routePrompts = t.ai.suggestions[route];
    const raw = routePrompts && routePrompts.length > 0 ? routePrompts : t.ai.suggestions.overview;
    const icons: ChatSuggestion['icon'][] = ['activity', 'database', 'timer', 'search'];
    return raw.map((label, idx) => ({
      label,
      prompt: label,
      icon: icons[idx % icons.length],
    }));
  }, [route, t.ai.suggestions]);

  const respond = useCallback<ChatRespond>(
    async function* (messages, { signal }): AsyncIterable<ChatStreamEvent> {
      const runSeq = activeRunSeqRef.current + 1;
      activeRunSeqRef.current = runSeq;
      const isCurrentRun = () => activeRunSeqRef.current === runSeq;

      clearIdleTimer();
      setAiStatus('thinking');

      try {
        yield* executeAgenticChatTurn({
          messages,
          getSnapshot: () => stateRef.current,
          signal,
          sessionId: sessionIdRef.current,
          onWriting: () => {
            if (isCurrentRun()) {
              setAiStatus('writing');
            }
          },
        });

        if (!signal.aborted && isCurrentRun()) {
          setAiStatus('done');
          idleTimerRef.current = window.setTimeout(() => {
            idleTimerRef.current = null;
            if (isCurrentRun()) {
              setAiStatus('idle');
            }
          }, 2400);
        }
      } catch (err) {
        if (isCurrentRun()) {
          if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            setAiStatus('idle');
          } else {
            setAiStatus('error');
            idleTimerRef.current = window.setTimeout(() => {
              idleTimerRef.current = null;
              if (isCurrentRun()) {
                setAiStatus('idle');
              }
            }, 2400);
          }
        }
        throw err;
      } finally {
        if (signal.aborted && isCurrentRun()) {
          setAiStatus('idle');
        }
      }
    },
    [clearIdleTimer, setAiStatus],
  );

  return (
    <div className={styles.panel}>
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
          <span className={styles.mascotSlot}>
            <AiMascot
              size={22}
              status={aiStatus}
              tone="ink"
              followPointer="page"
              companion={false}
              decorative
            />
          </span>
          <span className={styles.topTitle} data-testid="ai-panel-title">
            {locale === 'zh' ? 'AI 经营助手' : 'AI Assistant'}
          </span>
        </div>

        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={locale === 'zh' ? '关闭 AI 助手面板' : 'Close AI assistant'}
            onClick={() => setAiOpen(false)}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className={styles.chatContainer}>
        <AiChat
          key={`${activeUserId}-${chatSessionKey}`}
          className={styles.chatRoot}
          locale={locale}
          models={models}
          defaultModel="novapulse-maas-agent"
          respond={respond}
          initialMessages={seedMessages}
          title={activeChatTitle}
          history={chartHistory}
          suggestions={suggestions}
          greeting={
            locale === 'zh'
              ? `当前位于「${t.nav[route]}」，想了解哪项经营指标或明细？`
              : `You're on ${t.nav[route]}. What would you like to explore?`
          }
          placeholder={locale === 'zh' ? '输入经营指标、项目区域或明细问题…' : 'Ask about KPIs, project regions, or details…'}
          autoPlay={false}
          onNewChat={() => {
            activeRunSeqRef.current += 1;
            clearIdleTimer();
            setAiStatus('idle');
            clearActiveChartAiChat();
            setActiveChatTitle(undefined);
            setSeedMessages(undefined);
          }}
        />
      </div>
    </div>
  );
}
