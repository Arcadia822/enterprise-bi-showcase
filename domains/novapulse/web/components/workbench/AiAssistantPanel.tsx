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
export const AI_CHAT_STORAGE_PREFIX = 'novapulse_ai_chats_v1:';
const MAX_TOOL_RESULT_CHARS = 12_000;
const MAX_HISTORY_MESSAGES = 11;

export function getAiChatStorageKey(userId: string | null | undefined): string | undefined {
  const normalized = typeof userId === 'string' ? userId.trim() : '';
  if (!normalized || normalized === 'anonymous') return undefined;
  return `${AI_CHAT_STORAGE_PREFIX}${normalized}`;
}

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
  readonly finishReason?: string;
  readonly source?: 'server';
  readonly retryAfterSeconds?: number;
}

export interface ParsedSseToolCallDelta {
  readonly index: number;
  readonly id?: string;
  readonly name?: string;
  readonly arguments?: string;
}

export interface ParsedSseEvent {
  readonly reasoningDelta?: string;
  readonly contentDelta?: string;
  readonly toolCallDeltas?: readonly ParsedSseToolCallDelta[];
  readonly finishReason?: string;
  readonly error?: { readonly code?: string; readonly message?: string };
}

export function formatLengthTruncationNotice(alreadyStreamed: string, locale: Locale): string {
  const fenceCount = (alreadyStreamed.match(/^\s*```/gm) ?? []).length;
  const closeFence = fenceCount % 2 === 1 ? '\n```' : '';
  const note =
    locale === 'zh'
      ? '> 注：本次回复已达到最大输出长度限制，如需查看其余明细可继续追问。'
      : '> Note: Response reached the maximum output length. Ask a follow-up to continue.';
  return `${closeFence}\n\n${note}`;
}

export async function* parseOpenAiSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterable<ParsedSseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let lineBuffer = '';
  let dataLines: string[] = [];

  const parseBlock = (rawBlock: string): ParsedSseEvent | 'DONE' | null => {
    const trimmed = rawBlock.trim();
    if (!trimmed) return null;
    if (trimmed === '[DONE]') return 'DONE';
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.error) {
      const errObj =
        typeof obj.error === 'object' && obj.error !== null && !Array.isArray(obj.error)
          ? (obj.error as Record<string, unknown>)
          : null;
      return {
        error: {
          code: typeof errObj?.code === 'string' ? errObj.code : 'UPSTREAM_ERROR',
          message:
            typeof errObj?.message === 'string'
              ? errObj.message
              : typeof obj.error === 'string'
                ? obj.error
                : undefined,
        },
      };
    }

    const choices = Array.isArray(obj.choices) ? obj.choices : [];
    const choice =
      choices[0] && typeof choices[0] === 'object' && !Array.isArray(choices[0])
        ? (choices[0] as Record<string, unknown>)
        : null;
    if (!choice) return null;

    const delta =
      choice.delta && typeof choice.delta === 'object' && !Array.isArray(choice.delta)
        ? (choice.delta as Record<string, unknown>)
        : choice.message && typeof choice.message === 'object' && !Array.isArray(choice.message)
          ? (choice.message as Record<string, unknown>)
          : null;

    const reasoningDelta =
      delta && typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0
        ? delta.reasoning_content
        : delta && typeof delta.reasoning === 'string' && delta.reasoning.length > 0
          ? delta.reasoning
          : undefined;

    const contentDelta =
      delta && typeof delta.content === 'string' && delta.content.length > 0
        ? delta.content
        : typeof choice.text === 'string' && choice.text.length > 0
          ? choice.text
          : undefined;

    const rawToolCalls = delta && Array.isArray(delta.tool_calls) ? delta.tool_calls : [];
    const toolCallDeltas: ParsedSseToolCallDelta[] = [];
    for (let i = 0; i < rawToolCalls.length; i += 1) {
      const entry = rawToolCalls[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const tc = entry as Record<string, unknown>;
      const index =
        typeof tc.index === 'number' && Number.isInteger(tc.index) && tc.index >= 0 ? tc.index : i;
      const id = typeof tc.id === 'string' && tc.id.trim() ? tc.id.trim() : undefined;
      const fn =
        tc.function && typeof tc.function === 'object' && !Array.isArray(tc.function)
          ? (tc.function as Record<string, unknown>)
          : null;
      const name = typeof fn?.name === 'string' && fn.name.length > 0 ? fn.name : undefined;
      const args =
        typeof fn?.arguments === 'string'
          ? fn.arguments
          : fn?.arguments !== undefined && fn?.arguments !== null
            ? JSON.stringify(fn.arguments)
            : undefined;
      if (id || name || args !== undefined) {
        toolCallDeltas.push({
          index,
          ...(id ? { id } : {}),
          ...(name ? { name } : {}),
          ...(args !== undefined ? { arguments: args } : {}),
        });
      }
    }

    const finishReason =
      typeof choice.finish_reason === 'string' && choice.finish_reason.trim()
        ? choice.finish_reason.trim()
        : undefined;

    if (!reasoningDelta && !contentDelta && toolCallDeltas.length === 0 && !finishReason) {
      return null;
    }

    return {
      ...(reasoningDelta ? { reasoningDelta } : {}),
      ...(contentDelta ? { contentDelta } : {}),
      ...(toolCallDeltas.length > 0 ? { toolCallDeltas } : {}),
      ...(finishReason ? { finishReason } : {}),
    };
  };

  try {
    while (true) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      lineBuffer += decoder.decode(value, { stream: true });
      let nl = lineBuffer.indexOf('\n');
      while (nl !== -1) {
        const rawLine = lineBuffer.slice(0, nl);
        lineBuffer = lineBuffer.slice(nl + 1);
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if (line === '') {
          if (dataLines.length > 0) {
            const block = dataLines.join('\n');
            dataLines = [];
            const event = parseBlock(block);
            if (event === 'DONE') return;
            if (event) yield event;
          }
        } else if (!line.startsWith(':') && line.startsWith('data:')) {
          const payload = line.slice(5).startsWith(' ') ? line.slice(6) : line.slice(5);
          if (dataLines.length > 0) {
            const prevCandidate = dataLines.join('\n').trim();
            if (prevCandidate === '[DONE]') {
              dataLines = [];
              return;
            }
            try {
              JSON.parse(prevCandidate);
              const event = parseBlock(prevCandidate);
              dataLines = [];
              if (event === 'DONE') return;
              if (event) yield event;
            } catch {
              // continue multi-line data payload
            }
          }
          dataLines.push(payload);
        }
        nl = lineBuffer.indexOf('\n');
      }
    }

    lineBuffer += decoder.decode();
    if (lineBuffer.length > 0) {
      const line = lineBuffer.endsWith('\r') ? lineBuffer.slice(0, -1) : lineBuffer;
      if (line.startsWith('data:')) {
        const payload = line.slice(5).startsWith(' ') ? line.slice(6) : line.slice(5);
        dataLines.push(payload);
      }
    }
    if (dataLines.length > 0) {
      const event = parseBlock(dataLines.join('\n'));
      if (event && event !== 'DONE') yield event;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore reader cancel errors
    }
    reader.releaseLock();
  }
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

  const fetchProxyResponse = async (
    conversation: readonly ProxyChatMessage[],
    toolChoice: 'auto' | 'none',
  ): Promise<Response> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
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
          stream: true,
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
    if (
      res.ok &&
      contentType &&
      !contentType.includes('text/event-stream') &&
      !contentType.includes('application/json')
    ) {
      throw new Error(
        formatAiProxyError(
          { status: res.status, code: 'PROXY_UNAVAILABLE' },
          getSnapshot().locale,
        ),
      );
    }

    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as ProxyChatResponse | null;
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
            code: json?.code,
            retryAfterSeconds,
          },
          getSnapshot().locale,
        ),
      );
    }

    return res;
  };

  const cleanHistory = buildCleanConversationHistory(messages, MAX_HISTORY_MESSAGES);
  const conversation: ProxyChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...cleanHistory,
  ];

  let totalStreamedText = '';
  let sawAnyReasoning = false;
  let emittedReasoningEnd = false;
  let writingNotified = false;

  const ensureReasoningEnded = (): ChatStreamEvent | null => {
    if (emittedReasoningEnd) return null;
    emittedReasoningEnd = true;
    return { type: 'reasoning-end' };
  };

  const notifyWritingOnce = () => {
    if (writingNotified) return;
    writingNotified = true;
    onWriting?.();
  };

  // Real server LLM (SSE streaming with JSON fallback) + in-browser V3-permission-enforced tool-calling loop.
  // Allows up to MAX_AI_TOOL_ROUNDS tool turns plus one guaranteed final synthesis turn with tool_choice: 'none'.
  for (let round = 0; round <= MAX_AI_TOOL_ROUNDS; round += 1) {
    const allowTools = round < MAX_AI_TOOL_ROUNDS;
    const res = await fetchProxyResponse(conversation, allowTools ? 'auto' : 'none');
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();

    let roundReasoning = '';
    let roundContent = '';
    let roundFinishReason = '';
    let rawToolCalls: ProxyToolCall[] = [];
    let streamedContentThisRound = false;

    if (contentType.includes('text/event-stream') && res.body) {
      const toolCallAcc = new Map<number, { id: string; name: string; arguments: string }>();
      let roundReasoningPrefixInserted = false;

      for await (const sseEvent of parseOpenAiSseStream(res.body, signal)) {
        if (sseEvent.error) {
          throw new Error(
            formatAiProxyError(
              { status: 502, code: sseEvent.error.code ?? 'UPSTREAM_ERROR' },
              getSnapshot().locale,
            ),
          );
        }

        if (sseEvent.reasoningDelta) {
          if (sawAnyReasoning && !roundReasoningPrefixInserted && roundReasoning.length === 0) {
            roundReasoningPrefixInserted = true;
            yield { type: 'reasoning', delta: '\n\n' };
          }
          sawAnyReasoning = true;
          roundReasoning += sseEvent.reasoningDelta;
          yield {
            type: 'reasoning',
            delta: getSnapshot().maskText(sseEvent.reasoningDelta),
          };
        }

        if (sseEvent.toolCallDeltas && sseEvent.toolCallDeltas.length > 0) {
          for (const tcDelta of sseEvent.toolCallDeltas) {
            const existing = toolCallAcc.get(tcDelta.index) ?? {
              id: '',
              name: '',
              arguments: '',
            };
            if (tcDelta.id) existing.id = tcDelta.id;
            if (tcDelta.name) existing.name += tcDelta.name;
            if (tcDelta.arguments) existing.arguments += tcDelta.arguments;
            toolCallAcc.set(tcDelta.index, existing);
          }
        }

        if (sseEvent.contentDelta) {
          const endEv = ensureReasoningEnded();
          if (endEv) yield endEv;
          notifyWritingOnce();
          const maskedDelta = getSnapshot().maskText(sseEvent.contentDelta);
          if (totalStreamedText.length > 0 && !streamedContentThisRound) {
            totalStreamedText += '\n\n';
            yield { type: 'text', delta: '\n\n' };
          }
          streamedContentThisRound = true;
          roundContent += sseEvent.contentDelta;
          totalStreamedText += maskedDelta;
          yield { type: 'text', delta: maskedDelta };
        }

        if (sseEvent.finishReason) {
          roundFinishReason = sseEvent.finishReason;
        }
      }

      const sortedEntries = [...toolCallAcc.entries()].sort((a, b) => a[0] - b[0]);
      rawToolCalls = sortedEntries
        .filter(([, item]) => item.name.trim().length > 0)
        .map(([idx, item]) => ({
          id: item.id.trim() || `bi-tool-${Date.now()}-${round}-${idx}`,
          type: 'function' as const,
          function: {
            name: item.name.trim(),
            arguments: item.arguments || '{}',
          },
        }));
    } else {
      // Backwards-compatible JSON response path
      const json = (await res.json().catch(() => null)) as ProxyChatResponse | null;
      if (!json?.ok || !isAssistantPayload(json.message)) {
        throw new Error(
          formatAiProxyError(
            {
              status: res.status,
              code: json?.code ?? (json === null ? 'PROXY_UNAVAILABLE' : undefined),
              retryAfterSeconds: json?.retryAfterSeconds,
            },
            getSnapshot().locale,
          ),
        );
      }

      const msg = json.message;
      roundFinishReason = typeof json.finishReason === 'string' ? json.finishReason : '';
      const reasoning =
        typeof msg.reasoning_content === 'string' && msg.reasoning_content.trim()
          ? msg.reasoning_content.trim()
          : '';
      if (reasoning) {
        if (sawAnyReasoning) {
          yield { type: 'reasoning', delta: '\n\n' };
        }
        sawAnyReasoning = true;
        roundReasoning = reasoning;
        yield {
          type: 'reasoning',
          delta: getSnapshot().maskText(reasoning),
        };
      }

      rawToolCalls = Array.isArray(msg.tool_calls)
        ? msg.tool_calls.map((tc, idx) => ({
            id: tc.id?.trim() || `bi-tool-${Date.now()}-${round}-${idx}`,
            type: 'function' as const,
            function: {
              name: tc.function?.name?.trim() || 'unknown',
              arguments:
                typeof tc.function?.arguments === 'string'
                  ? tc.function.arguments
                  : JSON.stringify(tc.function?.arguments ?? {}),
            },
          }))
        : [];
      roundContent = typeof msg.content === 'string' ? msg.content.trim() : '';
    }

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
        content: roundContent || null,
        tool_calls: normalizedToolCalls,
        ...(roundReasoning.trim() ? { reasoning_content: roundReasoning.trim() } : {}),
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

    // Final non-tool round: if content arrived via JSON mode (not yet streamed), emit it now.
    if (!streamedContentThisRound && roundContent) {
      const endEv = ensureReasoningEnded();
      if (endEv) yield endEv;
      notifyWritingOnce();
      const text = getSnapshot().maskText(roundContent);
      const chunkSize = 32;
      for (let i = 0; i < text.length; i += chunkSize) {
        const chunk = text.slice(i, i + chunkSize);
        totalStreamedText += chunk;
        yield { type: 'text', delta: chunk };
        if (streamChunkDelayMs > 0) {
          await sleep(streamChunkDelayMs, signal);
        }
      }
    }

    if (roundFinishReason === 'length' && totalStreamedText.trim().length > 0) {
      const notice = formatLengthTruncationNotice(totalStreamedText, getSnapshot().locale);
      totalStreamedText += notice;
      yield { type: 'text', delta: notice };
    }
    break;
  }

  if (!totalStreamedText.trim()) {
    throw new Error(
      formatAiProxyError({ status: 502, code: 'UPSTREAM_EMPTY' }, getSnapshot().locale),
    );
  }

  const endEv = ensureReasoningEnded();
  if (endEv) yield endEv;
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
  const chatStorageKey = getAiChatStorageKey(effectivePermissions.userId);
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
          storageKey={chatStorageKey}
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
