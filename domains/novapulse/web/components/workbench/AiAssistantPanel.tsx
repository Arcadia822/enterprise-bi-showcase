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
import { purgePersistedChatsByPrefix } from '@local-bi/ui-kit/arc/blocks/ai-chat/chat-state.ts';
import {
  PostgresqlMark,
} from '@local-bi/ui-kit/arc/blocks/ai-chat/ai-chat-marks.tsx';
import type { Locale } from '@local-bi/contracts';
import { useWorkbench } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';
import { maskFreeformText, stripPiiSentinel } from '../../lib/privacy-mask.ts';
import {
  SHOWCASE_MCP_TOOLS,
  executeShowcaseMcpTool,
  getOpenAiToolDefinitions,
  type ShowcaseMcpToolResult,
} from '../../showcase/mcp-tool-runner.ts';
import { SHOWCASE_PERSONA_EVENT } from '../../showcase/sandbox-store.ts';
import styles from './AiAssistantPanel.module.css';

export const MAX_AI_TOOL_ROUNDS = 5;
export const AI_CHAT_STORAGE_PREFIX = 'novapulse_ai_chats_v1:';
const MAX_TOOL_RESULT_CHARS = 12_000;
const MAX_HISTORY_MESSAGES = 11;
const MAX_OUTGOING_MESSAGE_CHARS = 30_000;
const MAX_PROXY_REQUEST_BYTES = 220 * 1024;
const MAX_PROXY_MESSAGES = 96;
const MAX_CLIENT_SSE_LINE_BUFFER_CHARS = 512 * 1024;
const MAX_CLIENT_SSE_EVENT_DATA_CHARS = 512 * 1024;
const MAX_CLIENT_SSE_DATA_LINES = 512;
const MAX_TOOL_CALLS_PER_TURN = 12;
const ALLOWED_BI_TOOL_NAME_RE = /^bi_[a-z0-9_]{1,60}$/;

export function getAiChatStorageKey(userId: string | null | undefined): string | undefined {
  const normalized = typeof userId === 'string' ? userId.trim() : '';
  const lowered = normalized.toLowerCase();
  if (!normalized || lowered === 'anonymous' || lowered === 'guest') return undefined;
  return `${AI_CHAT_STORAGE_PREFIX}${normalized}`;
}

export function purgeAllPersistedAiChats(
  storage?: Pick<Storage, 'length' | 'key' | 'removeItem'> | null,
): void {
  purgePersistedChatsByPrefix(AI_CHAT_STORAGE_PREFIX, storage);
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
  readonly hasExplicitIndex: boolean;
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
  const hasContent = alreadyStreamed.trim().length > 0;
  const fenceCount = (alreadyStreamed.match(/^\s*```/gm) ?? []).length;
  const closeFence = fenceCount % 2 === 1 ? '\n```' : '';
  const note =
    locale === 'zh'
      ? hasContent
        ? '> 注：本次回复已达到最大输出长度限制，如需查看其余明细可继续追问。'
        : '> 注：本次思考与工具调用已达到最大输出长度限制，请缩小查询范围或拆分问题后重试。'
      : hasContent
        ? '> Note: Response reached the maximum output length. Ask a follow-up to continue.'
        : '> Note: Thinking reached the maximum output length before producing a reply. Please narrow your question and retry.';
  return hasContent ? `${closeFence}\n\n${note}` : note;
}

export async function* parseOpenAiSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterable<ParsedSseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let lineBuffer = '';
  let dataLines: string[] = [];
  let dataChars = 0;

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
    for (let i = 0; i < Math.min(rawToolCalls.length, 64); i += 1) {
      const entry = rawToolCalls[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const tc = entry as Record<string, unknown>;
      const hasExplicitIndex =
        typeof tc.index === 'number' && Number.isInteger(tc.index) && tc.index >= 0;
      const index = hasExplicitIndex ? (tc.index as number) : i;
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
          hasExplicitIndex,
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

  const processLine = (
    rawLine: string,
  ): { done: boolean; event?: ParsedSseEvent } => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      if (dataLines.length > 0) {
        const block = dataLines.join('\n');
        dataLines = [];
        dataChars = 0;
        const event = parseBlock(block);
        if (event === 'DONE') return { done: true };
        if (event) return { done: false, event };
      }
      return { done: false };
    }
    if (line.startsWith(':')) {
      return { done: false };
    }
    if (line.startsWith('data:')) {
      const payload = line.slice(5).startsWith(' ') ? line.slice(6) : line.slice(5);
      let flushedEvent: ParsedSseEvent | undefined;
      if (dataLines.length > 0) {
        const lastTrimmed = dataLines[dataLines.length - 1]?.trimEnd() ?? '';
        if (lastTrimmed === '[DONE]' || lastTrimmed.endsWith('}')) {
          const prevCandidate = dataLines.join('\n').trim();
          if (prevCandidate === '[DONE]') {
            dataLines = [];
            dataChars = 0;
            return { done: true };
          }
          try {
            JSON.parse(prevCandidate);
            const event = parseBlock(prevCandidate);
            dataLines = [];
            dataChars = 0;
            if (event === 'DONE') return { done: true };
            if (event) flushedEvent = event;
          } catch {
            // continue multi-line data payload
          }
        }
      }
      if (
        dataLines.length + 1 > MAX_CLIENT_SSE_DATA_LINES ||
        dataChars + payload.length > MAX_CLIENT_SSE_EVENT_DATA_CHARS
      ) {
        return {
          done: true,
          event: { error: { code: 'UPSTREAM_ERROR', message: 'SSE event exceeded size limit' } },
        };
      }
      dataLines.push(payload);
      dataChars += payload.length;
      return { done: false, ...(flushedEvent ? { event: flushedEvent } : {}) };
    }
    return { done: false };
  };

  try {
    while (true) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      lineBuffer += decoder.decode(value, { stream: true });
      if (lineBuffer.length > MAX_CLIENT_SSE_LINE_BUFFER_CHARS) {
        yield { error: { code: 'UPSTREAM_ERROR', message: 'SSE line exceeded size limit' } };
        return;
      }
      let nl = lineBuffer.indexOf('\n');
      while (nl !== -1) {
        const rawLine = lineBuffer.slice(0, nl);
        lineBuffer = lineBuffer.slice(nl + 1);
        const res = processLine(rawLine);
        if (res.event) yield res.event;
        if (res.done) return;
        nl = lineBuffer.indexOf('\n');
      }
    }

    lineBuffer += decoder.decode();
    if (lineBuffer.length > MAX_CLIENT_SSE_LINE_BUFFER_CHARS) {
      yield { error: { code: 'UPSTREAM_ERROR', message: 'SSE line exceeded size limit' } };
      return;
    }
    if (lineBuffer.length > 0) {
      const res = processLine(lineBuffer);
      lineBuffer = '';
      if (res.event) yield res.event;
      if (res.done) return;
    }
    if (dataLines.length > 0) {
      const event = parseBlock(dataLines.join('\n'));
      dataLines = [];
      dataChars = 0;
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
  const parsed = parseToolCallArgumentsStrict(rawArgs);
  return parsed.ok ? parsed.args : {};
}

function parseToolCallArgumentsStrict(
  rawArgs: unknown,
): { readonly ok: true; readonly args: Record<string, unknown>; readonly serialized: string } | { readonly ok: false } {
  if (rawArgs === undefined || rawArgs === null) {
    return { ok: true, args: {}, serialized: '{}' };
  }
  if (typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    const args = rawArgs as Record<string, unknown>;
    return { ok: true, args, serialized: JSON.stringify(args) };
  }
  if (typeof rawArgs === 'string') {
    const trimmed = rawArgs.trim();
    if (!trimmed) {
      return { ok: true, args: {}, serialized: '{}' };
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ok: true, args: parsed as Record<string, unknown>, serialized: trimmed };
      }
    } catch {
      return { ok: false };
    }
  }
  return { ok: false };
}

function safeSliceText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  let end = Math.max(0, maxChars);
  if (end > 0 && end < text.length) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return text.slice(0, end);
}

function clipOutgoingMessage(text: string, maxChars: number = MAX_OUTGOING_MESSAGE_CHARS): string {
  if (text.length <= maxChars) return text;
  return `${safeSliceText(text, Math.max(0, maxChars - 1))}…`;
}

function measureUtf8Bytes(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length * 3;
}

export function trimConversationToPayloadBudget(
  conversation: readonly ProxyChatMessage[],
  tools: readonly unknown[],
  maxBytes: number = MAX_PROXY_REQUEST_BYTES,
  maxMessages: number = MAX_PROXY_MESSAGES,
): ProxyChatMessage[] {
  const estimate = (msgs: readonly ProxyChatMessage[]) =>
    measureUtf8Bytes(
      JSON.stringify({
        messages: msgs,
        tools,
        tool_choice: 'auto',
        temperature: 0.2,
        stream: true,
      }),
    );

  if (conversation.length === 0) return [];
  const cloned: ProxyChatMessage[] = conversation.map((m) => ({
    ...m,
    ...(typeof m.content === 'string' && m.content.length > MAX_OUTGOING_MESSAGE_CHARS
      ? { content: clipOutgoingMessage(m.content, MAX_OUTGOING_MESSAGE_CHARS) }
      : {}),
    ...(typeof m.reasoning_content === 'string' && m.reasoning_content.length > MAX_OUTGOING_MESSAGE_CHARS
      ? { reasoning_content: clipOutgoingMessage(m.reasoning_content, MAX_OUTGOING_MESSAGE_CHARS) }
      : {}),
  }));
  if (cloned.length <= maxMessages && estimate(cloned) <= maxBytes) {
    return cloned;
  }

  // Structural model: [system?, ...historyPairs, activeUser?, ...toolRoundGroups]
  // where each toolRoundGroup is atomic: [assistant(tool_calls), ...matching tool results].
  const hasSystem = cloned[0]?.role === 'system';
  const systemMsg: ProxyChatMessage | null = hasSystem ? cloned[0]! : null;
  const startIdx = hasSystem ? 1 : 0;
  let activeTurnStart = -1;
  for (let i = cloned.length - 1; i >= startIdx; i -= 1) {
    if (cloned[i]?.role === 'user') {
      activeTurnStart = i;
      break;
    }
  }

  const history: ProxyChatMessage[] =
    activeTurnStart >= 0 ? cloned.slice(startIdx, activeTurnStart) : [];
  let activeUserMsg: ProxyChatMessage | null =
    activeTurnStart >= 0 ? (cloned[activeTurnStart] ?? null) : null;
  const toolRoundGroups: ProxyChatMessage[][] = [];
  let cursor = activeTurnStart >= 0 ? activeTurnStart + 1 : startIdx;
  while (cursor < cloned.length) {
    const msg = cloned[cursor]!;
    if (msg.role === 'assistant') {
      const group: ProxyChatMessage[] = [msg];
      cursor += 1;
      while (cursor < cloned.length && cloned[cursor]?.role === 'tool') {
        group.push(cloned[cursor]!);
        cursor += 1;
      }
      toolRoundGroups.push(group);
    } else {
      // Unexpected standalone non-assistant trailing message
      toolRoundGroups.push([msg]);
      cursor += 1;
    }
  }

  const assemble = (): ProxyChatMessage[] => {
    const out: ProxyChatMessage[] = [];
    if (systemMsg) out.push(systemMsg);
    out.push(...history);
    if (activeUserMsg) out.push(activeUserMsg);
    for (const group of toolRoundGroups) {
      out.push(...group);
    }
    return out;
  };

  // Stage 1: Drop oldest prior history turns (keeping user-first alternation after system).
  while (
    history.length > 0 &&
    (assemble().length > maxMessages || estimate(assemble()) > maxBytes)
  ) {
    const dropCount =
      history.length >= 2 && history[0]?.role === 'user' && history[1]?.role === 'assistant' ? 2 : 1;
    history.splice(0, dropCount);
    while (history.length > 0 && history[0]?.role !== 'user') {
      history.shift();
    }
  }

  // Stage 2: Enforce maxMessages atomically by dropping oldest whole tool-round groups (never splitting assistant/tool pairs).
  while (toolRoundGroups.length > 0 && assemble().length > maxMessages) {
    toolRoundGroups.shift();
  }

  // Stage 3: Progressively compact reasoning_content (ALWAYS keeping the `reasoning_content` key on active-turn
  // assistant tool_calls messages for DeepSeek/Kimi thinking models!) and tool/content payloads down to 256 chars.
  for (const capChars of [8000, 4000, 2000, 1000, 512, 256]) {
    if (estimate(assemble()) <= maxBytes) break;
    for (const group of toolRoundGroups) {
      for (let i = 0; i < group.length && estimate(assemble()) > maxBytes; i += 1) {
        const m = group[i]!;
        if (typeof m.reasoning_content === 'string' && m.reasoning_content.length > capChars) {
          group[i] = { ...m, reasoning_content: clipOutgoingMessage(m.reasoning_content, capChars) };
        }
        if (typeof group[i]!.content === 'string' && group[i]!.content!.length > capChars) {
          group[i] = { ...group[i]!, content: clipOutgoingMessage(group[i]!.content!, capChars) };
        }
      }
    }
    if (activeUserMsg && typeof activeUserMsg.content === 'string' && activeUserMsg.content.length > capChars && estimate(assemble()) > maxBytes) {
      activeUserMsg = { ...activeUserMsg, content: clipOutgoingMessage(activeUserMsg.content, capChars) };
    }
  }

  // Stage 4: If still over UTF-8 budget, compact active-turn reasoning_content to "" (preserving key) and drop oldest whole tool groups atomically.
  if (estimate(assemble()) > maxBytes) {
    for (const group of toolRoundGroups) {
      for (let i = 0; i < group.length && estimate(assemble()) > maxBytes; i += 1) {
        const m = group[i]!;
        if (typeof m.reasoning_content === 'string' && m.reasoning_content.length > 0) {
          group[i] = { ...m, reasoning_content: '' };
        }
      }
    }
  }
  while (toolRoundGroups.length > 0 && estimate(assemble()) > maxBytes) {
    toolRoundGroups.shift();
  }

  // Final guard on single huge user prompt if still > maxBytes
  if (activeUserMsg && typeof activeUserMsg.content === 'string' && estimate(assemble()) > maxBytes) {
    let promptText = activeUserMsg.content;
    for (const capChars of [128, 64, 32]) {
      if (estimate(assemble()) <= maxBytes) break;
      promptText = clipOutgoingMessage(promptText, capChars);
      activeUserMsg = { ...activeUserMsg, content: promptText };
    }
  }

  return assemble();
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
    const rawContent =
      typeof m.content === 'string'
        ? m.content.replace(/[\u2060\u2061]/g, '').trim()
        : '';
    if (!rawContent) continue;
    const content = clipOutgoingMessage(rawContent);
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
    const boundedMessages = trimConversationToPayloadBudget(
      conversation,
      toolDefinitions,
      MAX_PROXY_REQUEST_BYTES,
      MAX_PROXY_MESSAGES,
    );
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
          messages: boundedMessages,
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
  let reasoningPhaseOpen = false;
  let accumulatedThinkingMs = 0;
  let thinkingPhaseStartMs: number | null = null;
  let writingNotified = false;

  const beginThinkingPhase = (anchorMs?: number) => {
    reasoningPhaseOpen = true;
    if (thinkingPhaseStartMs === null) {
      thinkingPhaseStartMs = typeof anchorMs === 'number' ? anchorMs : Date.now();
    }
  };

  const pauseThinkingPhase = () => {
    if (thinkingPhaseStartMs !== null) {
      accumulatedThinkingMs += Math.max(0, Date.now() - thinkingPhaseStartMs);
      thinkingPhaseStartMs = null;
    }
  };

  const endThinkingPhaseEvent = (): ChatStreamEvent | null => {
    pauseThinkingPhase();
    if (!sawAnyReasoning || !reasoningPhaseOpen) return null;
    reasoningPhaseOpen = false;
    return {
      type: 'reasoning-end',
      seconds: Math.max(1, Math.round(accumulatedThinkingMs / 1000)),
    };
  };

  const notifyWritingOnce = () => {
    if (writingNotified) return;
    writingNotified = true;
    onWriting?.();
  };

  let lastRoundProducedText = false;

  // Real server LLM (SSE streaming with JSON fallback) + in-browser V3-permission-enforced tool-calling loop.
  // Allows up to MAX_AI_TOOL_ROUNDS tool turns plus one guaranteed final synthesis turn with tool_choice: 'none'.
  for (let round = 0; round <= MAX_AI_TOOL_ROUNDS; round += 1) {
    const allowTools = round < MAX_AI_TOOL_ROUNDS;
    const roundRequestStartMs = Date.now();
    // On Round >= 1 of a reasoning turn, resume the live UI timer immediately during TTFT wait
    // so live ticking and settled thoughtFor stay 1:1 across multi-round tool turns.
    if (round > 0 && sawAnyReasoning) {
      beginThinkingPhase(roundRequestStartMs);
      yield { type: 'reasoning', delta: '' };
    }
    const res = await fetchProxyResponse(conversation, allowTools ? 'auto' : 'none');
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();

    let roundReasoning = '';
    let roundContent = '';
    let roundFinishReason = '';
    let rawToolCalls: ProxyToolCall[] = [];
    let streamedContentThisRound = false;
    lastRoundProducedText = false;

    if (contentType.includes('text/event-stream') && res.body) {
      const toolCallAcc = new Map<number, { id: string; name: string; arguments: string }>();
      const toolIdToSlot = new Map<string, number>();
      const upstreamIndexToSlot = new Map<number, number>();
      let roundReasoningPrefixInserted = false;
      let lastActiveSlot: number | null = null;

      const allocFreeSlot = (): number | null => {
        for (let s = 0; s < MAX_TOOL_CALLS_PER_TURN; s += 1) {
          if (!toolCallAcc.has(s)) return s;
        }
        return null;
      };

      const isCompleteArgs = (raw: string): boolean => {
        const t = raw.trim();
        if (!t.startsWith('{') || !t.endsWith('}')) return false;
        return parseToolCallArgumentsStrict(t).ok;
      };

      for await (const sseEvent of parseOpenAiSseStream(res.body, signal)) {
        if (sseEvent.error) {
          throw new Error(
            formatAiProxyError(
              { status: 502, code: sseEvent.error.code ?? 'UPSTREAM_ERROR' },
              getSnapshot().locale,
            ),
          );
        }

        const cleanReasoningDelta = sseEvent.reasoningDelta
          ? stripPiiSentinel(sseEvent.reasoningDelta)
          : '';
        if (cleanReasoningDelta) {
          // Anchor the first reasoning delta of this round to roundRequestStartMs so TTFT is included
          // and settled `thoughtFor` never rewinds backwards relative to the live UI timer.
          beginThinkingPhase(roundReasoning.length === 0 ? roundRequestStartMs : undefined);
          if (sawAnyReasoning && !roundReasoningPrefixInserted && roundReasoning.length === 0) {
            roundReasoningPrefixInserted = true;
            yield { type: 'reasoning', delta: '\n\n' };
          }
          sawAnyReasoning = true;
          roundReasoning += cleanReasoningDelta;
          yield {
            type: 'reasoning',
            delta: cleanReasoningDelta,
          };
        }

        if (sseEvent.toolCallDeltas && sseEvent.toolCallDeltas.length > 0) {
          pauseThinkingPhase();
          for (const tcDelta of sseEvent.toolCallDeltas) {
            let slotIndex: number | null = null;
            if (tcDelta.id) {
              const mappedById = toolIdToSlot.get(tcDelta.id);
              if (mappedById !== undefined) {
                if (mappedById < 0) {
                  lastActiveSlot = null;
                  continue;
                }
                slotIndex = mappedById;
                lastActiveSlot = slotIndex;
              } else {
                if (tcDelta.hasExplicitIndex) {
                  const mappedByIdx = upstreamIndexToSlot.get(tcDelta.index);
                  if (mappedByIdx !== undefined && mappedByIdx >= 0) {
                    const currentSlot = toolCallAcc.get(mappedByIdx);
                    if (currentSlot && currentSlot.id && currentSlot.id !== tcDelta.id) {
                      slotIndex = allocFreeSlot();
                    } else {
                      slotIndex = mappedByIdx;
                    }
                  } else if (
                    tcDelta.index >= 0 &&
                    tcDelta.index < MAX_TOOL_CALLS_PER_TURN &&
                    !toolCallAcc.has(tcDelta.index)
                  ) {
                    slotIndex = tcDelta.index;
                  } else {
                    slotIndex = allocFreeSlot();
                  }
                  upstreamIndexToSlot.set(tcDelta.index, slotIndex ?? -1);
                } else {
                  slotIndex = allocFreeSlot();
                }
                if (slotIndex !== null) {
                  toolIdToSlot.set(tcDelta.id, slotIndex);
                  lastActiveSlot = slotIndex;
                } else {
                  toolIdToSlot.set(tcDelta.id, -1);
                  lastActiveSlot = null;
                }
              }
            } else if (tcDelta.hasExplicitIndex) {
              const mappedByIdx = upstreamIndexToSlot.get(tcDelta.index);
              if (mappedByIdx !== undefined) {
                slotIndex = mappedByIdx >= 0 ? mappedByIdx : null;
              } else {
                if (
                  tcDelta.index >= 0 &&
                  tcDelta.index < MAX_TOOL_CALLS_PER_TURN &&
                  !toolCallAcc.has(tcDelta.index)
                ) {
                  slotIndex = tcDelta.index;
                } else {
                  slotIndex = allocFreeSlot();
                }
                upstreamIndexToSlot.set(tcDelta.index, slotIndex ?? -1);
              }
              lastActiveSlot = slotIndex;
            } else {
              if (lastActiveSlot === null) {
                if (toolCallAcc.size === 0 || tcDelta.name) {
                  slotIndex = allocFreeSlot();
                  lastActiveSlot = slotIndex;
                } else {
                  slotIndex = null;
                }
              } else {
                const existing = toolCallAcc.get(lastActiveSlot);
                if (
                  existing &&
                  existing.name &&
                  tcDelta.name &&
                  (existing.arguments.trim() === '' || isCompleteArgs(existing.arguments))
                ) {
                  slotIndex = allocFreeSlot();
                  lastActiveSlot = slotIndex;
                } else {
                  slotIndex = lastActiveSlot;
                }
              }
            }

            if (slotIndex === null || slotIndex < 0 || slotIndex >= MAX_TOOL_CALLS_PER_TURN) continue;
            const existing = toolCallAcc.get(slotIndex) ?? {
              id: '',
              name: '',
              arguments: '',
            };
            if (tcDelta.id) existing.id = tcDelta.id;
            if (tcDelta.name) existing.name += tcDelta.name;
            if (tcDelta.arguments) existing.arguments += tcDelta.arguments;
            toolCallAcc.set(slotIndex, existing);
          }
        }

        const cleanContentDelta = sseEvent.contentDelta
          ? stripPiiSentinel(sseEvent.contentDelta)
          : '';
        if (cleanContentDelta) {
          const endEv = endThinkingPhaseEvent();
          if (endEv) yield endEv;
          notifyWritingOnce();
          if (totalStreamedText.length > 0 && !streamedContentThisRound) {
            totalStreamedText += '\n\n';
            yield { type: 'text', delta: '\n\n' };
          }
          streamedContentThisRound = true;
          lastRoundProducedText = true;
          roundContent += cleanContentDelta;
          totalStreamedText += cleanContentDelta;
          yield { type: 'text', delta: cleanContentDelta };
        }

        if (sseEvent.finishReason) {
          roundFinishReason = sseEvent.finishReason;
        }
      }

      const sortedEntries = [...toolCallAcc.entries()].sort((a, b) => a[0] - b[0]);
      rawToolCalls = sortedEntries
        .filter(([, item]) => item.name.trim().length > 0)
        .slice(0, MAX_TOOL_CALLS_PER_TURN)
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
        typeof msg.reasoning_content === 'string'
          ? stripPiiSentinel(msg.reasoning_content).trim()
          : '';
      if (reasoning) {
        beginThinkingPhase(roundRequestStartMs);
        if (sawAnyReasoning) {
          yield { type: 'reasoning', delta: '\n\n' };
        }
        sawAnyReasoning = true;
        roundReasoning = reasoning;
        yield {
          type: 'reasoning',
          delta: reasoning,
        };
      }

      rawToolCalls = Array.isArray(msg.tool_calls)
        ? msg.tool_calls.slice(0, MAX_TOOL_CALLS_PER_TURN).map((tc, idx) => ({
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
      roundContent = typeof msg.content === 'string' ? stripPiiSentinel(msg.content).trim() : '';
    }

    // Never execute tool calls from a truncated `finish_reason === 'length'` round or with invalid/non-bi_* names/JSON.
    const validExecutableCalls: Array<{
      readonly call: ProxyToolCall;
      readonly parsedArgs: Record<string, unknown>;
    }> = [];
    if (allowTools && roundFinishReason !== 'length' && rawToolCalls.length > 0) {
      for (let idx = 0; idx < Math.min(rawToolCalls.length, MAX_TOOL_CALLS_PER_TURN); idx += 1) {
        const tc = rawToolCalls[idx]!;
        const fnName = tc.function?.name?.trim() || '';
        if (!ALLOWED_BI_TOOL_NAME_RE.test(fnName)) continue;
        const parsed = parseToolCallArgumentsStrict(tc.function?.arguments);
        if (!parsed.ok) continue;
        validExecutableCalls.push({
          call: {
            id: tc.id?.trim() || `bi-tool-${Date.now()}-${round}-${idx}`,
            type: 'function',
            function: {
              name: fnName,
              arguments: parsed.serialized,
            },
          },
          parsedArgs: parsed.args,
        });
      }
    }

    if (validExecutableCalls.length > 0) {
      const pauseEv = endThinkingPhaseEvent();
      if (pauseEv) yield pauseEv;
      const normalizedToolCalls = validExecutableCalls.map((entry) => entry.call);
      const clippedContent = roundContent ? clipOutgoingMessage(roundContent) : null;
      const clippedReasoning = roundReasoning.trim()
        ? clipOutgoingMessage(roundReasoning.trim())
        : sawAnyReasoning
          ? ''
          : undefined;

      // Preserve reasoning_content alongside tool_calls for thinking MaaS models (DeepSeek/Kimi/Qwen3).
      conversation.push({
        role: 'assistant',
        content: clippedContent,
        tool_calls: normalizedToolCalls,
        ...(clippedReasoning !== undefined ? { reasoning_content: clippedReasoning } : {}),
      });

      for (const { call: tc, parsedArgs } of validExecutableCalls) {
        const currentSnap = getSnapshot();
        const isZhNow = currentSnap.locale === 'zh';
        const fnName = tc.function.name;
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
      const endEv = endThinkingPhaseEvent();
      if (endEv) yield endEv;
      notifyWritingOnce();
      if (totalStreamedText.length > 0) {
        totalStreamedText += '\n\n';
        yield { type: 'text', delta: '\n\n' };
      }
      lastRoundProducedText = true;
      const chunkSize = 32;
      for (let i = 0; i < roundContent.length; i += chunkSize) {
        const chunk = roundContent.slice(i, i + chunkSize);
        totalStreamedText += chunk;
        yield { type: 'text', delta: chunk };
        if (streamChunkDelayMs > 0) {
          await sleep(streamChunkDelayMs, signal);
        }
      }
    }

    if (roundFinishReason === 'length') {
      const endEv = endThinkingPhaseEvent();
      if (endEv) yield endEv;
      notifyWritingOnce();
      lastRoundProducedText = true;
      const notice = formatLengthTruncationNotice(totalStreamedText, getSnapshot().locale);
      totalStreamedText += notice;
      yield { type: 'text', delta: notice };
    }
    break;
  }

  if (!totalStreamedText.trim() || !lastRoundProducedText) {
    throw new Error(
      formatAiProxyError({ status: 502, code: 'UPSTREAM_EMPTY' }, getSnapshot().locale),
    );
  }

  const endEv = endThinkingPhaseEvent();
  if (endEv) yield endEv;
}

interface OwnedChatSeed {
  readonly ownerUserId: string;
  readonly seedId?: string;
  readonly title?: string;
  readonly messages: AiChatMessage[];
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
    privacyMask,
    maskText,
    getDepartmentLabel,
  } = useI18n();

  // Sentinel-free render-time masker for Markdown/chat surfaces so U+2060 never corrupts line-1 GFM tables, headings, lists, or fences.
  const maskChatText = useCallback(
    (value: string) => maskFreeformText(value, privacyMask, false),
    [privacyMask],
  );

  const activeUserId = effectivePermissions.userId || 'anonymous';
  const activePermHash = effectivePermissions.permHash || undefined;
  const chatStorageKey = getAiChatStorageKey(effectivePermissions.userId);
  const [chatSessionKey, setChatSessionKey] = useState(0);
  const [ownedSeed, setOwnedSeed] = useState<OwnedChatSeed | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const activeRunSeqRef = useRef(0);
  const prevUserIdRef = useRef<string>(activeUserId);
  const prevPermHashRef = useRef<string | undefined>(activePermHash);
  const sessionIdRef = useRef<string>(`np_ai_${Math.random().toString(36).slice(2, 10)}`);

  // Detect synchronous persona or permission-hash transition during render BEFORE passing
  // any storageKey, initialMessages, or chartHistory into <AiChat>, preventing cross-persona contamination.
  const isPersonaTransition = prevUserIdRef.current !== activeUserId;
  const isPermHashRevocation =
    Boolean(prevPermHashRef.current) &&
    Boolean(activePermHash) &&
    prevPermHashRef.current !== activePermHash &&
    !isPersonaTransition;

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

  // Strict cross-persona V3 isolation & live V3 permission revocation handling.
  useEffect(() => {
    const userChanged = prevUserIdRef.current !== activeUserId;
    const permChanged =
      Boolean(prevPermHashRef.current) &&
      Boolean(activePermHash) &&
      prevPermHashRef.current !== activePermHash;
    prevUserIdRef.current = activeUserId;
    prevPermHashRef.current = activePermHash;
    if (!userChanged && !permChanged) return;

    activeRunSeqRef.current += 1;
    clearIdleTimer();
    setAiStatus('idle');
    clearActiveChartAiChat();
    setOwnedSeed(null);
    sessionIdRef.current = `np_ai_${Math.random().toString(36).slice(2, 10)}`;
    setChatSessionKey((k) => k + 1);
  }, [activeUserId, activePermHash, clearIdleTimer, setAiStatus, clearActiveChartAiChat]);

  // Abort active turns on any persona switch event, and purge persisted AI chats on "Reset Demo Data".
  useEffect(() => {
    const onPersonaEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ reset?: boolean }>).detail;
      activeRunSeqRef.current += 1;
      clearIdleTimer();
      setAiStatus('idle');
      setOwnedSeed(null);
      if (detail?.reset) {
        purgeAllPersistedAiChats();
      }
      setChatSessionKey((k) => k + 1);
    };
    window.addEventListener(SHOWCASE_PERSONA_EVENT, onPersonaEvent);
    return () => window.removeEventListener(SHOWCASE_PERSONA_EVENT, onPersonaEvent);
  }, [clearIdleTimer, setAiStatus]);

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
    setOwnedSeed({
      ownerUserId: activeUserId,
      messages: [{ role: 'user', content: pendingAiPrompt.text }],
    });
    setChatSessionKey((k) => k + 1);
    clearPendingAiPrompt();
  }, [pendingAiPrompt, activeUserId, clearPendingAiPrompt, clearActiveChartAiChat]);

  useEffect(() => {
    if (aiChartSyncSeq <= 0 || !activeAiChartSessionId) return;
    const session = aiChartSessions.find((item) => item.id === activeAiChartSessionId);
    if (!session) return;
    clearIdleTimer();
    setAiStatus('idle');
    setOwnedSeed({
      ownerUserId: activeUserId,
      seedId: session.id,
      title: session.title,
      messages: session.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    });
    setChatSessionKey((k) => k + 1);
    clearActiveChartAiChat();
  }, [aiChartSyncSeq, activeAiChartSessionId, aiChartSessions, activeUserId, clearIdleTimer, setAiStatus, clearActiveChartAiChat]);

  const chartHistory = useMemo<AiChatHistoryItem[]>(
    () =>
      isPersonaTransition || isPermHashRevocation
        ? []
        : aiChartSessions
            .filter((s) => s.id !== activeAiChartSessionId)
            .map((s) => ({
              id: s.id,
              title: s.title,
              group: locale === 'zh' ? '图表分析' : 'Chart Analysis',
              messages: s.messages.map((m) => ({
                role: m.role,
                content: m.content,
              })),
            })),
    [aiChartSessions, activeAiChartSessionId, locale, isPersonaTransition, isPermHashRevocation],
  );

  const effectiveSeed =
    !isPersonaTransition && !isPermHashRevocation && ownedSeed?.ownerUserId === activeUserId
      ? ownedSeed
      : null;

  const effectiveStorageKey =
    !isPersonaTransition && !isPermHashRevocation && Boolean(activePermHash)
      ? chatStorageKey
      : undefined;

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
          storageKey={effectiveStorageKey}
          storageScopeTag={activePermHash}
          purgeEventName="bi:cache-purge"
          initialChatId={effectiveSeed?.seedId}
          transformText={maskChatText}
          locale={locale}
          models={models}
          defaultModel="novapulse-maas-agent"
          respond={respond}
          initialMessages={effectiveSeed?.messages}
          title={effectiveSeed?.title}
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
            setOwnedSeed(null);
          }}
        />
      </div>
    </div>
  );
}
