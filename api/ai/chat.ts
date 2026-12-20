/**
 * Minimal Vercel Serverless Proxy for NovaPulse BI Showcase AI Assistant.
 *
 * Security & Compliance Guarantees:
 * - Reads MaaS / Factory AI credentials strictly from server environment variables
 *   (NEVER embedded in frontend bundle, NEVER overridable by client headers or body,
 *   and NEVER mixed across distinct provider families).
 * - Supports server-side `<PREFIX>_MAAS_*`, `MAAS_*`, and `FACTORY_API_*` / `AI_MODEL`
 *   environment variable naming without exposing internal brand names in public source.
 * - Enforces bounded sliding-window IP + session rate limiting (HTTP 429 + Retry-After).
 * - Fail-closed request & tool-allowlist validation, redirect blocking, and non-reflective
 *   error responses with strict secret redaction.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

const MAX_BODY_BYTES = 256 * 1024;
const MAX_MESSAGES = 96;
const MAX_MESSAGE_CONTENT_CHARS = 32_000;
const MAX_SSE_LINE_BUFFER_CHARS = 512 * 1024;
const MAX_SSE_EVENT_DATA_CHARS = 512 * 1024;
const MAX_SSE_DATA_LINES = 512;
const MAX_UPSTREAM_JSON_BYTES = 512 * 1024;
const MAX_TOOLS = 24;
const MAX_TOOL_DESCRIPTION_CHARS = 512;
const MAX_TOOL_PARAMS_JSON_CHARS = 4096;
const MAX_TOOL_CALLS_PER_MESSAGE = 12;
const UPSTREAM_TIMEOUT_MS = 55_000;
const UPSTREAM_MAX_TOKENS = 8192;
const DEFAULT_RATE_LIMIT_MAX = 20;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 2000;

const VALID_ROLES = new Set(['system', 'user', 'assistant', 'tool']);
const PUBLIC_ENV_PREFIX_RE = /^(?:VITE_|NEXT_PUBLIC_|PUBLIC_)/i;
const PREFIXED_MAAS_API_KEY_RE = /^([A-Z][A-Z0-9_]*)_MAAS_API_KEY$/;
const ALLOWED_TOOL_NAME_RE = /^bi_[a-z0-9_]{1,60}$/;

export interface NormalizedToolCall {
  readonly id: string;
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly arguments: string;
  };
}

export interface ValidatedToolDefinition {
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly description?: string;
    readonly parameters?: Readonly<Record<string, unknown>>;
  };
}

export interface ChatCompletionMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string | null;
  readonly tool_call_id?: string;
  readonly name?: string;
  readonly tool_calls?: readonly NormalizedToolCall[];
  readonly reasoning_content?: string;
}

export interface ServerAiConfig {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly model: string;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

export interface SlidingWindowRateLimiter {
  check(key: string, now?: number): RateLimitDecision;
  reset(): void;
}

export function createSlidingWindowRateLimiter(options?: {
  readonly maxRequests?: number;
  readonly windowMs?: number;
  readonly maxBuckets?: number;
}): SlidingWindowRateLimiter {
  const maxRequests = options?.maxRequests ?? DEFAULT_RATE_LIMIT_MAX;
  const windowMs = options?.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const maxBuckets = Math.max(16, options?.maxBuckets ?? MAX_RATE_LIMIT_BUCKETS);
  const buckets = new Map<string, number[]>();
  let lastSweepAt = 0;

  return {
    check(key: string, now: number = Date.now()): RateLimitDecision {
      const cutoff = now - windowMs;
      const existing = buckets.get(key) ?? [];
      const active = existing.filter((ts) => ts > cutoff);

      if (active.length >= maxRequests) {
        const oldest = active[0] ?? now;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        // Refresh insertion order so active hot keys stay at the tail
        buckets.delete(key);
        buckets.set(key, active);
        return { allowed: false, remaining: 0, retryAfterSeconds };
      }

      active.push(now);
      buckets.delete(key);
      buckets.set(key, active);

      // Bounded eviction: sweep expired keys at most once per window, then evict oldest FIFO entries
      if (buckets.size > maxBuckets) {
        if (now - lastSweepAt >= windowMs / 2) {
          lastSweepAt = now;
          for (const [bucketKey, timestamps] of buckets.entries()) {
            if (timestamps.every((ts) => ts <= cutoff)) {
              buckets.delete(bucketKey);
            }
          }
        }
        while (buckets.size > maxBuckets) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey === undefined) break;
          buckets.delete(oldestKey);
        }
      }

      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - active.length),
        retryAfterSeconds: 0,
      };
    },
    reset() {
      buckets.clear();
      lastSweepAt = 0;
    },
  };
}

function readTrimmedEnv(
  env: Record<string, string | undefined>,
  key: string,
): string {
  const val = env[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function normalizeServerBaseUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (trimmed.includes('?') || trimmed.includes('#')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.search || parsed.hash) return null;
    return trimmed.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function tryBuildConfig(
  rawApiKey: string,
  rawBaseUrl: string,
  rawModel: string,
): ServerAiConfig | null {
  const apiKey = rawApiKey.trim();
  const baseUrl = normalizeServerBaseUrl(rawBaseUrl);
  const model = rawModel.trim();
  if (!apiKey || !baseUrl || !model) {
    return null;
  }
  return { apiKey, baseUrl, model };
}

/**
 * Resolves server-only AI configuration strictly within cohesive provider families:
 *   1. Prefixed `<PREFIX>_MAAS_{API_KEY,BASE_URL,MODEL}` (alphabetical, skips incomplete prefixes)
 *   2. Generic `MAAS_{API_KEY,BASE_URL,MODEL}`
 *   3. Factory `FACTORY_API_KEY` + `FACTORY_API_BASE_URL` + `AI_MODEL`
 *
 * Never reads public frontend prefixes (`VITE_*`, `NEXT_PUBLIC_*`, `PUBLIC_*`) and
 * never mixes one provider family's API key with another provider family's base URL.
 */
export function resolveServerAiConfig(
  env: Record<string, string | undefined>,
): ServerAiConfig | null {
  // 1. Vendor-prefixed *_MAAS_* families (all 3 vars required from the SAME prefix)
  const prefixes = new Set<string>();
  for (const key of Object.keys(env).sort()) {
    if (PUBLIC_ENV_PREFIX_RE.test(key)) continue;
    const match = PREFIXED_MAAS_API_KEY_RE.exec(key);
    if (match?.[1]) {
      prefixes.add(match[1]);
    }
  }
  for (const prefix of prefixes) {
    const cfg = tryBuildConfig(
      readTrimmedEnv(env, `${prefix}_MAAS_API_KEY`),
      readTrimmedEnv(env, `${prefix}_MAAS_BASE_URL`),
      readTrimmedEnv(env, `${prefix}_MAAS_MODEL`),
    );
    if (cfg) return cfg;
  }

  // 2. Generic MAAS_* family
  const genericCfg = tryBuildConfig(
    readTrimmedEnv(env, 'MAAS_API_KEY'),
    readTrimmedEnv(env, 'MAAS_BASE_URL'),
    readTrimmedEnv(env, 'MAAS_MODEL'),
  );
  if (genericCfg) return genericCfg;

  // 3. Factory family
  const factoryCfg = tryBuildConfig(
    readTrimmedEnv(env, 'FACTORY_API_KEY'),
    readTrimmedEnv(env, 'FACTORY_API_BASE_URL'),
    readTrimmedEnv(env, 'AI_MODEL'),
  );
  if (factoryCfg) return factoryCfg;

  return null;
}

export function sanitizeUpstreamError(raw: string, secrets: readonly string[]): string {
  let clean = raw;
  // Redact exact, URL-encoded, and JSON-slash-escaped variants of configured secrets/URLs first
  for (const secret of secrets) {
    if (!secret || secret.length < 4) continue;
    const variants = new Set<string>([secret, secret.replace(/\//g, '\\/')]);
    try {
      variants.add(encodeURIComponent(secret));
    } catch {
      // ignore malformed surrogate encoding
    }
    for (const variant of variants) {
      if (variant.length >= 4) {
        clean = clean.split(variant).join('[REDACTED]');
      }
    }
  }

  // Redact Authorization headers with multi-word schemes (Bearer/Basic/Token/ApiKey ...)
  clean = clean.replace(
    /["']?authorization["']?\s*[:=]\s*["']?(?:(?:Bearer|Basic|Token|ApiKey)\s+)?[^"',;\r\n}]+["']?/gi,
    'Authorization: [REDACTED]',
  );
  // Redact standalone Bearer/Basic/Token credentials
  clean = clean.replace(/\b(Bearer|Basic)\s+[^\s"',;)}]+/gi, '$1 [REDACTED]');
  // Redact JSON-quoted or plain api_key / access_token / secret_key assignments
  clean = clean.replace(
    /["']?(?:api[_-]?key|access[_-]?token|secret[_-]?key|x-api-key)["']?\s*[:=]\s*["']?[^\s"',;)}]+["']?/gi,
    '[REDACTED]',
  );
  // Redact common sk- API tokens and URL basic auth credentials
  clean = clean.replace(/\bsk-[A-Za-z0-9_+=/:-]{8,}\b/gi, '[REDACTED]');
  clean = clean.replace(/:\/\/[^/\s@]+@/g, '://[REDACTED]@');
  return clean.replace(/\s+/g, ' ').trim().slice(0, 300);
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const raw = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(raw)) return (raw[0] ?? '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

function extractRateLimitKeys(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string,
): { readonly ipKey: string; readonly sessionKey: string | null } {
  // Trust platform-injected x-vercel-forwarded-for on Vercel; otherwise prefer unspoofable remoteAddress.
  const vercelXff = getHeader(headers, 'x-vercel-forwarded-for');
  const firstVercelIp = vercelXff ? vercelXff.split(',')[0]?.trim() ?? '' : '';
  const realIp = getHeader(headers, 'x-real-ip');
  const xff = getHeader(headers, 'x-forwarded-for');
  const firstXffIp = xff ? xff.split(',')[0]?.trim() ?? '' : '';
  const ip = firstVercelIp || remoteAddress || realIp || firstXffIp || 'unknown';
  const session = getHeader(headers, 'x-showcase-session').slice(0, 64);
  return {
    ipKey: `ip:${ip}`,
    sessionKey: session ? `sess:${ip}|${session}` : null,
  };
}

function normalizeIncomingToolCalls(rawToolCalls: unknown): readonly NormalizedToolCall[] | null {
  if (!Array.isArray(rawToolCalls)) return null;
  const out: NormalizedToolCall[] = [];
  for (let i = 0; i < Math.min(rawToolCalls.length, MAX_TOOL_CALLS_PER_MESSAGE); i += 1) {
    const entry = rawToolCalls[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return null;
    }
    const obj = entry as Record<string, unknown>;
    const fnObj =
      obj.function && typeof obj.function === 'object' && !Array.isArray(obj.function)
        ? (obj.function as Record<string, unknown>)
        : null;
    const name = typeof fnObj?.name === 'string' ? fnObj.name.trim() : '';
    if (!name || !ALLOWED_TOOL_NAME_RE.test(name)) return null;
    const rawArgs = fnObj?.arguments;
    const argsStr =
      typeof rawArgs === 'string'
        ? rawArgs.slice(0, MAX_MESSAGE_CONTENT_CHARS)
        : rawArgs !== undefined && rawArgs !== null
          ? JSON.stringify(rawArgs).slice(0, MAX_MESSAGE_CONTENT_CHARS)
          : '{}';
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 128)
        : `call_in_${i}`;
    out.push({
      id,
      type: 'function',
      function: { name, arguments: argsStr },
    });
  }
  return out;
}

function validateIncomingTools(rawTools: unknown): readonly ValidatedToolDefinition[] | null {
  if (!Array.isArray(rawTools) || rawTools.length > MAX_TOOLS) {
    return null;
  }
  const out: ValidatedToolDefinition[] = [];
  for (const entry of rawTools) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return null;
    }
    const obj = entry as Record<string, unknown>;
    // Strictly allow client-executed BI function declarations only; block provider built-in tools
    // (web_search, code_interpreter, builtin_function, etc.).
    if (obj.type !== 'function') {
      return null;
    }
    const fn =
      obj.function && typeof obj.function === 'object' && !Array.isArray(obj.function)
        ? (obj.function as Record<string, unknown>)
        : null;
    if (!fn) return null;
    const name = typeof fn.name === 'string' ? fn.name.trim() : '';
    if (!name || !ALLOWED_TOOL_NAME_RE.test(name)) {
      return null;
    }
    let description: string | undefined;
    if (fn.description !== undefined) {
      if (typeof fn.description !== 'string' || fn.description.length > MAX_TOOL_DESCRIPTION_CHARS) {
        return null;
      }
      description = fn.description;
    }
    let parameters: Readonly<Record<string, unknown>> | undefined;
    if (fn.parameters !== undefined) {
      if (!fn.parameters || typeof fn.parameters !== 'object' || Array.isArray(fn.parameters)) {
        return null;
      }
      const serialized = JSON.stringify(fn.parameters);
      if (serialized.length > MAX_TOOL_PARAMS_JSON_CHARS) {
        return null;
      }
      parameters = fn.parameters as Readonly<Record<string, unknown>>;
    }
    out.push({
      type: 'function',
      function: {
        name,
        ...(description !== undefined ? { description } : {}),
        ...(parameters !== undefined ? { parameters } : {}),
      },
    });
  }
  return out;
}

function validateChatBody(raw: unknown): {
  readonly ok: true;
  readonly messages: readonly ChatCompletionMessage[];
  readonly tools?: readonly ValidatedToolDefinition[];
  readonly toolChoice?: 'auto' | 'none';
  readonly temperature: number;
  readonly stream: boolean;
} | {
  readonly ok: false;
  readonly error: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Request body must be a JSON object' };
  }
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return { ok: false, error: 'messages must be a non-empty array' };
  }
  if (body.messages.length > MAX_MESSAGES) {
    return { ok: false, error: `messages exceeds maximum of ${MAX_MESSAGES}` };
  }
  const messages: ChatCompletionMessage[] = [];
  for (const entry of body.messages) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: 'Each message must be an object' };
    }
    const m = entry as Record<string, unknown>;
    if (typeof m.role !== 'string' || !VALID_ROLES.has(m.role)) {
      return { ok: false, error: 'Invalid message role' };
    }
    if (m.content !== null && m.content !== undefined && typeof m.content !== 'string') {
      return { ok: false, error: 'Message content must be a string or null' };
    }
    const content = typeof m.content === 'string' ? m.content : null;
    if (content !== null && content.length > MAX_MESSAGE_CONTENT_CHARS) {
      return { ok: false, error: 'Message content exceeds maximum length' };
    }
    let normalizedToolCalls: readonly NormalizedToolCall[] | undefined;
    if (m.tool_calls !== undefined) {
      if (m.role !== 'assistant') {
        return { ok: false, error: 'Only assistant messages may include tool_calls' };
      }
      const parsed = normalizeIncomingToolCalls(m.tool_calls);
      if (!parsed) {
        return { ok: false, error: 'Invalid tool_calls entry' };
      }
      if (parsed.length > 0) {
        normalizedToolCalls = parsed;
      }
    }
    let reasoningContent: string | undefined;
    if (m.reasoning_content !== undefined && m.reasoning_content !== null) {
      if (typeof m.reasoning_content !== 'string') {
        return { ok: false, error: 'reasoning_content must be a string' };
      }
      if (m.role === 'assistant') {
        reasoningContent = m.reasoning_content.slice(0, MAX_MESSAGE_CONTENT_CHARS);
      }
    }
    messages.push({
      role: m.role as ChatCompletionMessage['role'],
      content,
      ...(typeof m.tool_call_id === 'string' && m.tool_call_id.trim()
        ? { tool_call_id: m.tool_call_id.trim().slice(0, 128) }
        : {}),
      ...(typeof m.name === 'string' && m.name.trim()
        ? { name: m.name.trim().slice(0, 64) }
        : {}),
      ...(normalizedToolCalls ? { tool_calls: normalizedToolCalls } : {}),
      ...(reasoningContent !== undefined ? { reasoning_content: reasoningContent } : {}),
    });
  }

  let tools: readonly ValidatedToolDefinition[] | undefined;
  if (body.tools !== undefined) {
    const validatedTools = validateIncomingTools(body.tools);
    if (!validatedTools) {
      return { ok: false, error: 'tools must be an array of valid bi_* function definitions' };
    }
    if (validatedTools.length > 0) {
      tools = validatedTools;
    }
  }

  let toolChoice: 'auto' | 'none' | undefined;
  if (body.tool_choice !== undefined) {
    if (body.tool_choice !== 'auto' && body.tool_choice !== 'none') {
      return { ok: false, error: 'tool_choice must be "auto" or "none"' };
    }
    toolChoice = body.tool_choice;
  }

  const temperature =
    typeof body.temperature === 'number' && Number.isFinite(body.temperature)
      ? Math.min(1, Math.max(0, body.temperature))
      : 0.2;

  const stream = body.stream === true;

  return {
    ok: true,
    messages,
    ...(tools ? { tools } : {}),
    ...(toolChoice ? { toolChoice } : {}),
    temperature,
    stream,
  };
}

function extractMultipartContent(rawContent: unknown): {
  readonly text: string;
  readonly reasoning: string;
} {
  if (typeof rawContent === 'string') {
    return { text: rawContent, reasoning: '' };
  }
  if (Array.isArray(rawContent)) {
    const textParts: string[] = [];
    const reasoningParts: string[] = [];
    for (const part of rawContent) {
      if (typeof part === 'string') {
        textParts.push(part);
      } else if (part && typeof part === 'object') {
        const obj = part as Record<string, unknown>;
        const blockType = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
        const chunk =
          typeof obj.text === 'string'
            ? obj.text
            : typeof obj.content === 'string'
              ? obj.content
              : typeof obj.thinking === 'string'
                ? obj.thinking
                : '';
        if (!chunk) continue;
        if (blockType === 'thinking' || blockType === 'reasoning' || blockType === 'thought') {
          reasoningParts.push(chunk);
        } else {
          textParts.push(chunk);
        }
      }
    }
    return { text: textParts.join(''), reasoning: reasoningParts.join('') };
  }
  return { text: '', reasoning: '' };
}

function extractUpstreamToolCalls(message: Record<string, unknown>): readonly NormalizedToolCall[] {
  const out: NormalizedToolCall[] = [];
  const rawList = Array.isArray(message.tool_calls) ? message.tool_calls : [];

  for (let i = 0; i < Math.min(rawList.length, MAX_TOOL_CALLS_PER_MESSAGE); i += 1) {
    const entry = rawList[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const fnObj =
      obj.function && typeof obj.function === 'object' && !Array.isArray(obj.function)
        ? (obj.function as Record<string, unknown>)
        : obj;
    const name = typeof fnObj.name === 'string' ? fnObj.name.trim() : '';
    if (!name) continue;
    const rawArgs = fnObj.arguments;
    const argsStr =
      typeof rawArgs === 'string'
        ? rawArgs
        : rawArgs !== undefined && rawArgs !== null
          ? JSON.stringify(rawArgs)
          : '{}';
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 128)
        : `call_${i}_${Date.now().toString(36)}`;
    out.push({
      id,
      type: 'function',
      function: { name, arguments: argsStr },
    });
  }

  // Compatibility with legacy OpenAI / MaaS `function_call` single-object format
  if (
    out.length === 0 &&
    message.function_call &&
    typeof message.function_call === 'object' &&
    !Array.isArray(message.function_call)
  ) {
    const fc = message.function_call as Record<string, unknown>;
    const name = typeof fc.name === 'string' ? fc.name.trim() : '';
    if (name) {
      const rawArgs = fc.arguments;
      const argsStr =
        typeof rawArgs === 'string'
          ? rawArgs
          : rawArgs !== undefined && rawArgs !== null
            ? JSON.stringify(rawArgs)
            : '{}';
      out.push({
        id: `call_fn_0_${Date.now().toString(36)}`,
        type: 'function',
        function: { name, arguments: argsStr },
      });
    }
  }

  return out;
}

export function normalizeUpstreamChatPayload(
  rawData: unknown,
  fallbackModel: string,
): {
  readonly ok: true;
  readonly model: string;
  readonly finishReason: string;
  readonly message: {
    readonly role: 'assistant';
    readonly content: string | null;
    readonly tool_calls?: readonly NormalizedToolCall[];
    readonly reasoning_content?: string;
  };
  readonly usage?: Record<string, unknown>;
} | {
  readonly ok: false;
  readonly code: 'UPSTREAM_ERROR' | 'UPSTREAM_EMPTY';
  readonly rawMessage: string;
} {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return {
      ok: false,
      code: 'UPSTREAM_EMPTY',
      rawMessage: 'Upstream AI provider returned an invalid payload',
    };
  }
  const data = rawData as Record<string, unknown>;

  if (data.error) {
    const errObj =
      typeof data.error === 'object' && data.error !== null
        ? (data.error as Record<string, unknown>)
        : null;
    const msg =
      (typeof errObj?.message === 'string' && errObj.message) ||
      (typeof data.error === 'string' && data.error) ||
      'Upstream AI provider returned an error';
    return { ok: false, code: 'UPSTREAM_ERROR', rawMessage: msg };
  }

  const choices = Array.isArray(data.choices) ? data.choices : [];
  const choice =
    choices[0] && typeof choices[0] === 'object' && !Array.isArray(choices[0])
      ? (choices[0] as Record<string, unknown>)
      : null;

  if (!choice) {
    return {
      ok: false,
      code: 'UPSTREAM_EMPTY',
      rawMessage: 'Upstream AI provider returned no choices',
    };
  }

  const rawMsg =
    choice.message && typeof choice.message === 'object' && !Array.isArray(choice.message)
      ? (choice.message as Record<string, unknown>)
      : null;

  const extracted = rawMsg ? extractMultipartContent(rawMsg.content) : { text: '', reasoning: '' };
  const textFallback = typeof choice.text === 'string' ? choice.text : '';
  const refusalFallback =
    rawMsg && typeof rawMsg.refusal === 'string' && rawMsg.refusal.trim() ? rawMsg.refusal.trim() : '';
  const textContent = extracted.text || textFallback || refusalFallback;
  const trimmedText = textContent.trim();

  const directReasoning =
    rawMsg && typeof rawMsg.reasoning_content === 'string' && rawMsg.reasoning_content.trim()
      ? rawMsg.reasoning_content.trim()
      : '';
  const reasoningContent = directReasoning || extracted.reasoning.trim() || undefined;

  const toolCalls = rawMsg ? extractUpstreamToolCalls(rawMsg) : [];

  const model =
    typeof data.model === 'string' && data.model.trim() ? data.model.trim() : fallbackModel;
  const finishReason =
    typeof choice.finish_reason === 'string' && choice.finish_reason.trim()
      ? choice.finish_reason.trim()
      : toolCalls.length > 0
        ? 'tool_calls'
        : 'stop';

  if (!trimmedText && toolCalls.length === 0 && !(finishReason === 'length' && reasoningContent)) {
    return {
      ok: false,
      code: 'UPSTREAM_EMPTY',
      rawMessage: 'Upstream AI provider returned an empty response',
    };
  }
  const usage =
    data.usage && typeof data.usage === 'object' && !Array.isArray(data.usage)
      ? (data.usage as Record<string, unknown>)
      : undefined;

  return {
    ok: true,
    model,
    finishReason,
    message: {
      role: 'assistant',
      content: trimmedText ? textContent : null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
    },
    ...(usage ? { usage } : {}),
  };
}

export interface NormalizedSseToolCallDelta {
  readonly index?: number;
  readonly id?: string;
  readonly type?: 'function';
  readonly function?: {
    readonly name?: string;
    readonly arguments?: string;
  };
}

export interface NormalizedSseDelta {
  readonly content?: string;
  readonly reasoning_content?: string;
  readonly tool_calls?: readonly NormalizedSseToolCallDelta[];
}

export type NormalizedSseEvent =
  | { readonly kind: 'ignore' }
  | {
      readonly kind: 'chunk';
      readonly model: string;
      readonly delta: NormalizedSseDelta;
      readonly finish_reason: string | null;
    }
  | {
      readonly kind: 'error';
      readonly code: 'UPSTREAM_ERROR';
      readonly message: string;
    };

function extractDeltaToolCalls(rawDelta: Record<string, unknown>): readonly NormalizedSseToolCallDelta[] {
  const out: NormalizedSseToolCallDelta[] = [];
  const rawList = Array.isArray(rawDelta.tool_calls) ? rawDelta.tool_calls : [];

  for (let i = 0; i < Math.min(rawList.length, 64); i += 1) {
    const entry = rawList[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const hasExplicitIndex =
      typeof obj.index === 'number' && Number.isInteger(obj.index) && obj.index >= 0;
    const index = hasExplicitIndex ? (obj.index as number) : undefined;
    const id =
      typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 128) : undefined;
    const fnObj =
      obj.function && typeof obj.function === 'object' && !Array.isArray(obj.function)
        ? (obj.function as Record<string, unknown>)
        : null;
    const name = typeof fnObj?.name === 'string' && fnObj.name.length > 0 ? fnObj.name : undefined;
    const rawArgs = fnObj?.arguments;
    const argsStr =
      typeof rawArgs === 'string'
        ? rawArgs
        : rawArgs !== undefined && rawArgs !== null
          ? JSON.stringify(rawArgs)
          : undefined;
    if (!id && !name && argsStr === undefined) continue;
    out.push({
      ...(index !== undefined ? { index } : {}),
      ...(id ? { id } : {}),
      type: 'function',
      ...(name !== undefined || argsStr !== undefined
        ? {
            function: {
              ...(name !== undefined ? { name } : {}),
              ...(argsStr !== undefined ? { arguments: argsStr } : {}),
            },
          }
        : {}),
    });
  }

  if (
    out.length === 0 &&
    rawDelta.function_call &&
    typeof rawDelta.function_call === 'object' &&
    !Array.isArray(rawDelta.function_call)
  ) {
    const fc = rawDelta.function_call as Record<string, unknown>;
    const name = typeof fc.name === 'string' && fc.name.length > 0 ? fc.name : undefined;
    const rawArgs = fc.arguments;
    const argsStr =
      typeof rawArgs === 'string'
        ? rawArgs
        : rawArgs !== undefined && rawArgs !== null
          ? JSON.stringify(rawArgs)
          : undefined;
    if (name !== undefined || argsStr !== undefined) {
      out.push({
        index: 0,
        type: 'function',
        function: {
          ...(name !== undefined ? { name } : {}),
          ...(argsStr !== undefined ? { arguments: argsStr } : {}),
        },
      });
    }
  }

  return out;
}

export function normalizeUpstreamSseData(
  rawData: unknown,
  fallbackModel: string,
): NormalizedSseEvent {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return { kind: 'ignore' };
  }
  const data = rawData as Record<string, unknown>;
  if (data.error) {
    return {
      kind: 'error',
      code: 'UPSTREAM_ERROR',
      message: 'Upstream AI provider returned an error.',
    };
  }

  const choices = Array.isArray(data.choices) ? data.choices : [];
  const choice =
    choices[0] && typeof choices[0] === 'object' && !Array.isArray(choices[0])
      ? (choices[0] as Record<string, unknown>)
      : null;
  if (!choice) return { kind: 'ignore' };

  const rawDelta =
    choice.delta && typeof choice.delta === 'object' && !Array.isArray(choice.delta)
      ? (choice.delta as Record<string, unknown>)
      : choice.message && typeof choice.message === 'object' && !Array.isArray(choice.message)
        ? (choice.message as Record<string, unknown>)
        : null;

  const extracted = rawDelta ? extractMultipartContent(rawDelta.content) : { text: '', reasoning: '' };
  const textFallback = typeof choice.text === 'string' ? choice.text : '';
  const refusalFallback =
    rawDelta && typeof rawDelta.refusal === 'string' ? rawDelta.refusal : '';
  const content = extracted.text || textFallback || refusalFallback;

  const directReasoning =
    rawDelta && typeof rawDelta.reasoning_content === 'string'
      ? rawDelta.reasoning_content
      : rawDelta && typeof rawDelta.reasoning === 'string'
        ? rawDelta.reasoning
        : '';
  const reasoning = directReasoning || extracted.reasoning;

  const toolCalls = rawDelta ? extractDeltaToolCalls(rawDelta) : [];
  const finishReason =
    typeof choice.finish_reason === 'string' && choice.finish_reason.trim()
      ? choice.finish_reason.trim()
      : null;

  if (!content && !reasoning && toolCalls.length === 0 && !finishReason) {
    return { kind: 'ignore' };
  }

  const model =
    typeof data.model === 'string' && data.model.trim() ? data.model.trim() : fallbackModel;

  return {
    kind: 'chunk',
    model,
    delta: {
      ...(reasoning ? { reasoning_content: reasoning } : {}),
      ...(content ? { content } : {}),
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    },
    finish_reason: finishReason,
  };
}

function encodeSseChunk(payload: unknown): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(payload)}\n\n`);
}

function encodeSseDone(): Uint8Array {
  return new TextEncoder().encode('data: [DONE]\n\n');
}

export function createNormalizedSseStream(
  upstreamBody: ReadableStream<Uint8Array>,
  options: {
    readonly fallbackModel: string;
    readonly isClientAborted?: () => boolean;
    readonly onComplete?: () => void;
  },
): ReadableStream<Uint8Array> {
  const { fallbackModel, isClientAborted, onComplete } = options;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let completed = false;
  const finishOnce = () => {
    if (completed) return;
    completed = true;
    onComplete?.();
  };

  const decoder = new TextDecoder();
  let lineBuffer = '';
  let dataLines: string[] = [];
  let dataChars = 0;
  let sawFinishReason = false;
  let sawAnyPayload = false;
  let sawToolCalls = false;
  let lastModel = fallbackModel;
  let doneSent = false;
  let streamClosed = false;
  const toolSlotState = new Map<number, { id: string; name: string; arguments: string }>();
  const toolIdToSlot = new Map<string, number>();
  const upstreamIndexToSlot = new Map<number, number>();
  let lastActiveToolSlot: number | null = null;

  const allocFreeToolSlot = (): number | null => {
    for (let s = 0; s < MAX_TOOL_CALLS_PER_MESSAGE; s += 1) {
      if (!toolSlotState.has(s)) return s;
    }
    return null;
  };

  const isCompleteJsonArgs = (raw: string): boolean => {
    const t = raw.trim();
    if (!t.startsWith('{') || !t.endsWith('}')) return false;
    try {
      const parsed = JSON.parse(t);
      return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
    } catch {
      return false;
    }
  };

  const assignStableToolSlots = (
    toolCalls: readonly NormalizedSseToolCallDelta[],
  ): readonly NormalizedSseToolCallDelta[] => {
    const out: NormalizedSseToolCallDelta[] = [];
    for (const tc of toolCalls) {
      let slot: number | null = null;
      const incomingName = tc.function?.name;
      const incomingArgs = tc.function?.arguments;

      if (tc.id) {
        const mappedById = toolIdToSlot.get(tc.id);
        if (mappedById !== undefined) {
          if (mappedById < 0) {
            lastActiveToolSlot = null;
            continue;
          }
          slot = mappedById;
          lastActiveToolSlot = slot;
        } else {
          if (tc.index !== undefined) {
            const mappedByIdx = upstreamIndexToSlot.get(tc.index);
            if (mappedByIdx !== undefined && mappedByIdx >= 0) {
              const existing = toolSlotState.get(mappedByIdx);
              if (existing && existing.id && existing.id !== tc.id) {
                slot = allocFreeToolSlot();
              } else {
                slot = mappedByIdx;
              }
            } else if (
              tc.index >= 0 &&
              tc.index < MAX_TOOL_CALLS_PER_MESSAGE &&
              !toolSlotState.has(tc.index)
            ) {
              slot = tc.index;
            } else {
              slot = allocFreeToolSlot();
            }
            upstreamIndexToSlot.set(tc.index, slot ?? -1);
          } else {
            slot = allocFreeToolSlot();
          }
          if (slot !== null) {
            toolIdToSlot.set(tc.id, slot);
            lastActiveToolSlot = slot;
          } else {
            toolIdToSlot.set(tc.id, -1);
            lastActiveToolSlot = null;
          }
        }
      } else if (tc.index !== undefined) {
        const mappedByIdx = upstreamIndexToSlot.get(tc.index);
        if (mappedByIdx !== undefined) {
          slot = mappedByIdx >= 0 ? mappedByIdx : null;
        } else {
          if (
            tc.index >= 0 &&
            tc.index < MAX_TOOL_CALLS_PER_MESSAGE &&
            !toolSlotState.has(tc.index)
          ) {
            slot = tc.index;
          } else {
            slot = allocFreeToolSlot();
          }
          upstreamIndexToSlot.set(tc.index, slot ?? -1);
        }
        lastActiveToolSlot = slot;
      } else {
        if (lastActiveToolSlot === null) {
          if (toolSlotState.size === 0 || incomingName) {
            slot = allocFreeToolSlot();
            lastActiveToolSlot = slot;
          } else {
            slot = null;
          }
        } else {
          const existing = toolSlotState.get(lastActiveToolSlot);
          if (
            existing &&
            existing.name &&
            incomingName &&
            (existing.arguments.trim() === '' || isCompleteJsonArgs(existing.arguments))
          ) {
            slot = allocFreeToolSlot();
            lastActiveToolSlot = slot;
          } else {
            slot = lastActiveToolSlot;
          }
        }
      }

      if (slot === null || slot < 0 || slot >= MAX_TOOL_CALLS_PER_MESSAGE) continue;
      const state = toolSlotState.get(slot) ?? { id: '', name: '', arguments: '' };
      if (tc.id) state.id = tc.id;
      if (incomingName) state.name += incomingName;
      if (incomingArgs) state.arguments += incomingArgs;
      toolSlotState.set(slot, state);
      out.push({ ...tc, index: slot });
    }
    return out;
  };

  const closeStream = (streamController: ReadableStreamDefaultController<Uint8Array>) => {
    if (streamClosed) return;
    streamClosed = true;
    try {
      streamController.close();
    } catch {
      // ignore if already closed
    }
    finishOnce();
  };

  const emitErrorAndClose = (
    streamController: ReadableStreamDefaultController<Uint8Array>,
    code: string,
    message: string,
  ) => {
    if (!doneSent && !streamClosed) {
      streamController.enqueue(encodeSseChunk({ error: { code, message } }));
      streamController.enqueue(encodeSseDone());
      doneSent = true;
    }
    if (reader) {
      void reader.cancel().catch(() => {});
    }
    closeStream(streamController);
  };

  return new ReadableStream<Uint8Array>({
    start() {
      reader = upstreamBody.getReader();
    },
    async pull(streamController) {
      if (streamClosed || !reader) {
        closeStream(streamController);
        return;
      }

      const emitDataBlock = (rawBlock: string): boolean => {
        const trimmed = rawBlock.trim();
        if (!trimmed) return false;
        if (trimmed === '[DONE]') {
          if (!sawFinishReason && sawAnyPayload) {
            streamController.enqueue(
              encodeSseChunk({
                model: lastModel,
                choices: [
                  {
                    index: 0,
                    delta: {},
                    finish_reason: sawToolCalls ? 'tool_calls' : 'stop',
                  },
                ],
              }),
            );
            sawFinishReason = true;
          }
          if (!doneSent) {
            streamController.enqueue(encodeSseDone());
            doneSent = true;
          }
          return true;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          return false;
        }

        const event = normalizeUpstreamSseData(parsed, fallbackModel);
        if (event.kind === 'ignore') return false;
        if (event.kind === 'error') {
          streamController.enqueue(
            encodeSseChunk({
              error: { code: event.code, message: event.message },
            }),
          );
          if (!doneSent) {
            streamController.enqueue(encodeSseDone());
            doneSent = true;
          }
          return true;
        }

        lastModel = event.model;
        if (event.delta.content || event.delta.reasoning_content || event.delta.tool_calls?.length) {
          sawAnyPayload = true;
        }
        if (event.delta.tool_calls?.length) {
          sawToolCalls = true;
        }
        if (event.finish_reason) {
          sawFinishReason = true;
        }

        const normalizedToolCalls = event.delta.tool_calls?.length
          ? assignStableToolSlots(event.delta.tool_calls)
          : undefined;
        const outgoingDelta: NormalizedSseDelta =
          normalizedToolCalls && normalizedToolCalls.length > 0
            ? { ...event.delta, tool_calls: normalizedToolCalls }
            : {
                ...(event.delta.reasoning_content
                  ? { reasoning_content: event.delta.reasoning_content }
                  : {}),
                ...(event.delta.content ? { content: event.delta.content } : {}),
              };

        streamController.enqueue(
          encodeSseChunk({
            model: event.model,
            choices: [
              {
                index: 0,
                delta: outgoingDelta,
                finish_reason: event.finish_reason,
              },
            ],
          }),
        );
        return false;
      };

      const flushDataLines = (): boolean => {
        if (dataLines.length === 0) return false;
        const block = dataLines.join('\n');
        dataLines = [];
        dataChars = 0;
        return emitDataBlock(block);
      };

      const processLine = (rawLine: string): 'done' | 'overflow' | 'continue' => {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if (line === '') {
          return flushDataLines() ? 'done' : 'continue';
        }
        if (line.startsWith(':')) {
          return 'continue';
        }
        if (line.startsWith('data:')) {
          const payload = line.slice(5).startsWith(' ') ? line.slice(6) : line.slice(5);
          // Support non-standard proxies that omit blank lines between complete JSON data events
          // without O(N^2) JSON.parse calls on every line: only probe when previous line ends with '}' or '[DONE]'.
          if (dataLines.length > 0) {
            const lastTrimmed = dataLines[dataLines.length - 1]?.trimEnd() ?? '';
            if (lastTrimmed === '[DONE]' || lastTrimmed.endsWith('}')) {
              const candidate = dataLines.join('\n').trim();
              if (candidate === '[DONE]') {
                if (flushDataLines()) return 'done';
              } else {
                try {
                  JSON.parse(candidate);
                  if (flushDataLines()) return 'done';
                } catch {
                  // Multi-line JSON data block still accumulating.
                }
              }
            }
          }
          if (
            dataLines.length + 1 > MAX_SSE_DATA_LINES ||
            dataChars + payload.length > MAX_SSE_EVENT_DATA_CHARS
          ) {
            return 'overflow';
          }
          dataLines.push(payload);
          dataChars += payload.length;
        }
        return 'continue';
      };

      try {
        while (!streamClosed) {
          const { done, value } = await reader.read();
          if (done) {
            lineBuffer += decoder.decode();
            if (lineBuffer.length > MAX_SSE_LINE_BUFFER_CHARS) {
              emitErrorAndClose(
                streamController,
                'UPSTREAM_ERROR',
                'Upstream AI stream exceeded maximum event size.',
              );
              return;
            }
            if (lineBuffer.length > 0) {
              const status = processLine(lineBuffer);
              lineBuffer = '';
              if (status === 'overflow') {
                emitErrorAndClose(
                  streamController,
                  'UPSTREAM_ERROR',
                  'Upstream AI stream exceeded maximum event size.',
                );
                return;
              }
              if (status === 'done') {
                closeStream(streamController);
                return;
              }
            }
            flushDataLines();

            if (!sawFinishReason && sawAnyPayload) {
              streamController.enqueue(
                encodeSseChunk({
                  model: lastModel,
                  choices: [
                    {
                      index: 0,
                      delta: {},
                      finish_reason: sawToolCalls ? 'tool_calls' : 'stop',
                    },
                  ],
                }),
              );
            }
            if (!doneSent) {
              streamController.enqueue(encodeSseDone());
              doneSent = true;
            }
            closeStream(streamController);
            return;
          }

          lineBuffer += decoder.decode(value, { stream: true });
          if (lineBuffer.length > MAX_SSE_LINE_BUFFER_CHARS) {
            emitErrorAndClose(
              streamController,
              'UPSTREAM_ERROR',
              'Upstream AI stream exceeded maximum line size.',
            );
            return;
          }

          let emittedThisPull = false;
          let newlineIdx = lineBuffer.indexOf('\n');
          while (newlineIdx !== -1) {
            const line = lineBuffer.slice(0, newlineIdx);
            lineBuffer = lineBuffer.slice(newlineIdx + 1);
            const beforeSize = streamController.desiredSize;
            const status = processLine(line);
            if (status === 'overflow') {
              emitErrorAndClose(
                streamController,
                'UPSTREAM_ERROR',
                'Upstream AI stream exceeded maximum event size.',
              );
              return;
            }
            if (status === 'done') {
              void reader.cancel().catch(() => {});
              closeStream(streamController);
              return;
            }
            if (beforeSize !== null && streamController.desiredSize !== null && streamController.desiredSize < beforeSize) {
              emittedThisPull = true;
            }
            newlineIdx = lineBuffer.indexOf('\n');
          }
          // Yield to downstream consumer after enqueueing data so backpressure is respected.
          if (emittedThisPull) {
            return;
          }
        }
      } catch (err) {
        if (!isClientAborted?.() && !doneSent && !streamClosed) {
          const isTimeout = err instanceof Error && err.name === 'AbortError';
          streamController.enqueue(
            encodeSseChunk({
              error: {
                code: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
                message: isTimeout
                  ? 'Upstream AI provider timed out.'
                  : 'Upstream AI stream interrupted.',
              },
            }),
          );
          streamController.enqueue(encodeSseDone());
          doneSent = true;
        }
        closeStream(streamController);
      }
    },
    async cancel() {
      streamClosed = true;
      finishOnce();
      if (reader) {
        try {
          await reader.cancel();
        } catch {
          // ignore cancel errors
        }
      }
    },
  });
}

async function readBoundedUpstreamJson(res: Response, maxBytes: number): Promise<unknown> {
  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('UPSTREAM_TOO_LARGE');
    }
    return JSON.parse(text);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('UPSTREAM_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  return JSON.parse(merged.toString('utf8'));
}

function createBufferedSseStream(
  normalized: Extract<ReturnType<typeof normalizeUpstreamChatPayload>, { ok: true }>,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (normalized.message.reasoning_content) {
        controller.enqueue(
          encodeSseChunk({
            model: normalized.model,
            choices: [
              {
                index: 0,
                delta: { reasoning_content: normalized.message.reasoning_content },
                finish_reason: null,
              },
            ],
          }),
        );
      }
      if (normalized.message.tool_calls && normalized.message.tool_calls.length > 0) {
        controller.enqueue(
          encodeSseChunk({
            model: normalized.model,
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: normalized.message.tool_calls.map((tc, index) => ({
                    index,
                    id: tc.id,
                    type: 'function',
                    function: { name: tc.function.name, arguments: tc.function.arguments },
                  })),
                },
                finish_reason: null,
              },
            ],
          }),
        );
      }
      if (normalized.message.content) {
        controller.enqueue(
          encodeSseChunk({
            model: normalized.model,
            choices: [
              {
                index: 0,
                delta: { content: normalized.message.content },
                finish_reason: null,
              },
            ],
          }),
        );
      }
      controller.enqueue(
        encodeSseChunk({
          model: normalized.model,
          choices: [
            {
              index: 0,
              delta: {},
              finish_reason: normalized.finishReason,
            },
          ],
        }),
      );
      controller.enqueue(encodeSseDone());
      controller.close();
    },
  });
}

export interface AiChatHandlerRequest {
  readonly method: string;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly remoteAddress?: string;
  readonly body?: unknown;
  readonly rawBodyBytes?: number;
  readonly signal?: AbortSignal;
}

export interface AiChatHandlerResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
  readonly sseStream?: ReadableStream<Uint8Array>;
}

export interface AiChatHandlerDeps {
  readonly env?: Record<string, string | undefined>;
  readonly fetchImpl?: typeof fetch;
  readonly rateLimiter?: SlidingWindowRateLimiter;
}

const defaultRateLimiter = createSlidingWindowRateLimiter();

export function createAiChatHandler(deps?: AiChatHandlerDeps) {
  const env = deps?.env ?? process.env;
  const fetchImpl = deps?.fetchImpl ?? globalThis.fetch;
  const rateLimiter = deps?.rateLimiter ?? defaultRateLimiter;

  return async function handleAiChat(req: AiChatHandlerRequest): Promise<AiChatHandlerResponse> {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };

    const serverConfig = resolveServerAiConfig(env);
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET') {
      return {
        status: 200,
        headers: baseHeaders,
        body: {
          ok: true,
          configured: serverConfig !== null,
          model: serverConfig ? serverConfig.model : null,
        },
      };
    }

    if (method !== 'POST') {
      return {
        status: 405,
        headers: { ...baseHeaders, Allow: 'GET, POST' },
        body: { ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST /api/ai/chat' },
      };
    }

    if (typeof req.rawBodyBytes === 'number' && req.rawBodyBytes > MAX_BODY_BYTES) {
      return {
        status: 413,
        headers: baseHeaders,
        body: { ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds 256KB limit' },
      };
    }

    // Sliding-window rate limiting: enforce IP bucket independently so rotating
    // x-showcase-session cannot bypass IP quota, plus optional per-session bucket.
    const { ipKey, sessionKey } = extractRateLimitKeys(req.headers, req.remoteAddress);
    const ipDecision = rateLimiter.check(ipKey);
    const sessionDecision =
      ipDecision.allowed && sessionKey ? rateLimiter.check(sessionKey) : null;
    const limitDecision =
      !ipDecision.allowed
        ? ipDecision
        : sessionDecision && !sessionDecision.allowed
          ? sessionDecision
          : {
              allowed: true,
              remaining: sessionDecision
                ? Math.min(ipDecision.remaining, sessionDecision.remaining)
                : ipDecision.remaining,
              retryAfterSeconds: 0,
            };
    if (!limitDecision.allowed) {
      return {
        status: 429,
        headers: {
          ...baseHeaders,
          'Retry-After': String(limitDecision.retryAfterSeconds),
          'X-RateLimit-Remaining': '0',
        },
        body: {
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Too many AI requests. Please retry shortly.',
          retryAfterSeconds: limitDecision.retryAfterSeconds,
        },
      };
    }

    const validated = validateChatBody(req.body);
    if (!validated.ok) {
      return {
        status: 400,
        headers: {
          ...baseHeaders,
          'X-RateLimit-Remaining': String(limitDecision.remaining),
        },
        body: { ok: false, code: 'INVALID_REQUEST', message: validated.error },
      };
    }

    // Strictly server-configured credentials only; client headers/body can NEVER override.
    if (!serverConfig) {
      return {
        status: 503,
        headers: {
          ...baseHeaders,
          'X-RateLimit-Remaining': String(limitDecision.remaining),
        },
        body: {
          ok: false,
          code: 'AI_NOT_CONFIGURED',
          message: 'Server AI environment is not configured.',
        },
      };
    }

    const endpoint = serverConfig.baseUrl.endsWith('/chat/completions')
      ? serverConfig.baseUrl
      : `${serverConfig.baseUrl}/chat/completions`;

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, UPSTREAM_TIMEOUT_MS);
    const onClientAbort = () => controller.abort();
    if (req.signal) {
      if (req.signal.aborted) {
        controller.abort();
      } else {
        req.signal.addEventListener('abort', onClientAbort, { once: true });
      }
    }
    let keepTimeoutForStream = false;
    const cleanupLifecycle = () => {
      clearTimeout(timeoutId);
      req.signal?.removeEventListener('abort', onClientAbort);
    };

    try {
      const upstreamRes = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(validated.stream ? { Accept: 'text/event-stream' } : {}),
          Authorization: `Bearer ${serverConfig.apiKey}`,
        },
        body: JSON.stringify({
          model: serverConfig.model,
          messages: validated.messages,
          ...(validated.tools && validated.tools.length > 0
            ? { tools: validated.tools, tool_choice: validated.toolChoice ?? 'auto' }
            : {}),
          temperature: validated.temperature,
          max_tokens: UPSTREAM_MAX_TOKENS,
          stream: validated.stream,
        }),
        signal: controller.signal,
      });

      if (!upstreamRes.ok) {
        // Never buffer unbounded upstream error bodies or reflect raw provider internals/hostnames.
        void upstreamRes.body?.cancel().catch(() => {});

        if (upstreamRes.status === 429) {
          const retryRaw = upstreamRes.headers.get('retry-after');
          const parsedRetry = retryRaw ? Number.parseInt(retryRaw, 10) : NaN;
          const retryAfterSeconds =
            Number.isFinite(parsedRetry) && parsedRetry > 0 ? Math.min(parsedRetry, 300) : 15;
          return {
            status: 429,
            headers: {
              ...baseHeaders,
              'Retry-After': String(retryAfterSeconds),
              'X-RateLimit-Remaining': String(limitDecision.remaining),
            },
            body: {
              ok: false,
              code: 'UPSTREAM_RATE_LIMITED',
              message: 'Upstream AI provider is rate-limited. Please retry shortly.',
              retryAfterSeconds,
            },
          };
        }

        if (upstreamRes.status === 401 || upstreamRes.status === 403) {
          return {
            status: 502,
            headers: {
              ...baseHeaders,
              'X-RateLimit-Remaining': String(limitDecision.remaining),
            },
            body: {
              ok: false,
              code: 'UPSTREAM_AUTH_ERROR',
              message: 'Upstream AI provider rejected server credentials.',
            },
          };
        }

        return {
          status: 502,
          headers: {
            ...baseHeaders,
            'X-RateLimit-Remaining': String(limitDecision.remaining),
          },
          body: {
            ok: false,
            code: 'UPSTREAM_ERROR',
            message: `Upstream AI provider returned HTTP ${upstreamRes.status}.`,
          },
        };
      }

      if (validated.stream) {
        const sseHeaders: Record<string, string> = {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff',
          'X-RateLimit-Remaining': String(limitDecision.remaining),
        };
        const upstreamCt = (upstreamRes.headers.get('content-type') ?? '').toLowerCase();

        // Fallback when upstream returns JSON despite stream: true
        if (upstreamCt.includes('application/json') && !upstreamCt.includes('text/event-stream')) {
          let rawJson: unknown;
          try {
            rawJson = await readBoundedUpstreamJson(upstreamRes, MAX_UPSTREAM_JSON_BYTES);
          } catch {
            return {
              status: 502,
              headers: {
                ...baseHeaders,
                'X-RateLimit-Remaining': String(limitDecision.remaining),
              },
              body: {
                ok: false,
                code: 'UPSTREAM_INVALID_JSON',
                message: 'Upstream AI provider returned non-JSON response.',
              },
            };
          }
          const normalized = normalizeUpstreamChatPayload(rawJson, serverConfig.model);
          if (!normalized.ok) {
            return {
              status: 502,
              headers: {
                ...baseHeaders,
                'X-RateLimit-Remaining': String(limitDecision.remaining),
              },
              body: {
                ok: false,
                code: normalized.code,
                message:
                  normalized.code === 'UPSTREAM_EMPTY'
                    ? 'Upstream AI provider returned an empty response.'
                    : 'Upstream AI provider returned an error.',
              },
            };
          }
          return {
            status: 200,
            headers: sseHeaders,
            body: {},
            sseStream: createBufferedSseStream(normalized),
          };
        }

        if (!upstreamRes.body) {
          return {
            status: 502,
            headers: {
              ...baseHeaders,
              'X-RateLimit-Remaining': String(limitDecision.remaining),
            },
            body: {
              ok: false,
              code: 'UPSTREAM_EMPTY',
              message: 'Upstream AI provider returned an empty stream.',
            },
          };
        }

        keepTimeoutForStream = true;
        const sseStream = createNormalizedSseStream(upstreamRes.body, {
          fallbackModel: serverConfig.model,
          isClientAborted: () => Boolean(req.signal?.aborted) && !timedOut,
          onComplete: cleanupLifecycle,
        });
        return {
          status: 200,
          headers: sseHeaders,
          body: {},
          sseStream,
        };
      }

      let rawJson: unknown;
      try {
        rawJson = await readBoundedUpstreamJson(upstreamRes, MAX_UPSTREAM_JSON_BYTES);
      } catch {
        return {
          status: 502,
          headers: {
            ...baseHeaders,
            'X-RateLimit-Remaining': String(limitDecision.remaining),
          },
          body: {
            ok: false,
            code: 'UPSTREAM_INVALID_JSON',
            message: 'Upstream AI provider returned non-JSON response.',
          },
        };
      }

      const normalized = normalizeUpstreamChatPayload(rawJson, serverConfig.model);
      if (!normalized.ok) {
        return {
          status: 502,
          headers: {
            ...baseHeaders,
            'X-RateLimit-Remaining': String(limitDecision.remaining),
          },
          body: {
            ok: false,
            code: normalized.code,
            message:
              normalized.code === 'UPSTREAM_EMPTY'
                ? 'Upstream AI provider returned an empty response.'
                : 'Upstream AI provider returned an error.',
          },
        };
      }

      return {
        status: 200,
        headers: {
          ...baseHeaders,
          'X-RateLimit-Remaining': String(limitDecision.remaining),
        },
        body: {
          ok: true,
          source: 'server',
          model: normalized.model,
          finishReason: normalized.finishReason,
          message: normalized.message,
          ...(normalized.usage ? { usage: normalized.usage } : {}),
        },
      };
    } catch (err) {
      // Never reflect raw network/DNS/TLS errors (may contain internal hostnames or IPs).
      const isTimeout = timedOut || (err instanceof Error && err.name === 'AbortError');
      return {
        status: isTimeout ? 504 : 502,
        headers: {
          ...baseHeaders,
          'X-RateLimit-Remaining': String(limitDecision.remaining),
        },
        body: {
          ok: false,
          code: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
          message: isTimeout ? 'Upstream AI provider timed out.' : 'Upstream AI request failed.',
        },
      };
    } finally {
      if (!keepTimeoutForStream) {
        cleanupLifecycle();
      }
    }
  };
}

async function readNodeRequestBody(req: IncomingMessage): Promise<{ raw: string; bytes: number }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
    };

    const onData = (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        cleanup();
        req.pause();
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ raw: Buffer.concat(chunks).toString('utf8'), bytes: total });
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

function sendJsonError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify({ ok: false, code, message }));
}

const defaultHandler = createAiChatHandler();

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();

  // Fail closed on oversized Content-Length BEFORE touching req.body or buffering stream.
  const contentLengthHeader = getHeader(req.headers, 'content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_BYTES) {
      sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds 256KB limit');
      return;
    }
  }

  let parsedBody: unknown = undefined;
  let rawBytes = 0;

  if (method === 'POST') {
    // On Vercel's Node runtime, req.body is a lazy getter that may throw synchronously on invalid JSON.
    let preParsedBody: unknown = undefined;
    try {
      preParsedBody = req.body;
    } catch {
      sendJsonError(res, 400, 'INVALID_JSON', 'Request body is not valid JSON');
      return;
    }

    if (preParsedBody === undefined) {
      try {
        const { raw, bytes } = await readNodeRequestBody(req);
        rawBytes = bytes;
        parsedBody = raw ? JSON.parse(raw) : undefined;
      } catch (err) {
        const isTooLarge = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE';
        sendJsonError(
          res,
          isTooLarge ? 413 : 400,
          isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON',
          isTooLarge ? 'Request payload exceeds 256KB limit' : 'Request body is not valid JSON',
        );
        return;
      }
    } else if (Buffer.isBuffer(preParsedBody) || preParsedBody instanceof Uint8Array) {
      rawBytes = preParsedBody.byteLength;
      if (rawBytes > MAX_BODY_BYTES) {
        sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds 256KB limit');
        return;
      }
      try {
        const text = Buffer.from(preParsedBody).toString('utf8');
        parsedBody = text ? JSON.parse(text) : undefined;
      } catch {
        sendJsonError(res, 400, 'INVALID_JSON', 'Request body is not valid JSON');
        return;
      }
    } else if (typeof preParsedBody === 'string') {
      rawBytes = Buffer.byteLength(preParsedBody, 'utf8');
      if (rawBytes > MAX_BODY_BYTES) {
        sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds 256KB limit');
        return;
      }
      try {
        parsedBody = preParsedBody ? JSON.parse(preParsedBody) : undefined;
      } catch {
        sendJsonError(res, 400, 'INVALID_JSON', 'Request body is not valid JSON');
        return;
      }
    } else {
      const serialized = JSON.stringify(preParsedBody);
      rawBytes = Buffer.byteLength(serialized ?? '', 'utf8');
      if (rawBytes > MAX_BODY_BYTES) {
        sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds 256KB limit');
        return;
      }
      parsedBody = preParsedBody;
    }
  }

  const abortController = new AbortController();
  const onResClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  if (typeof res.on === 'function') {
    res.on('close', onResClose);
  }

  try {
    const result = await defaultHandler({
      method,
      headers: req.headers,
      remoteAddress: req.socket?.remoteAddress,
      body: parsedBody,
      rawBodyBytes: rawBytes,
      signal: abortController.signal,
    });

    res.statusCode = result.status;
    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }

    if (result.sseStream) {
      if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
      }
      const reader = result.sseStream.getReader();
      let streamDone = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            streamDone = true;
            break;
          }
          if (res.destroyed || res.writableEnded) {
            abortController.abort();
            break;
          }
          const ok = res.write(value);
          if (ok === false && typeof res.once === 'function') {
            await new Promise<void>((resolve) => {
              const finish = () => {
                res.removeListener?.('drain', finish);
                res.removeListener?.('close', finish);
                res.removeListener?.('error', finish);
                resolve();
              };
              res.once('drain', finish);
              res.once('close', finish);
              res.once('error', finish);
            });
          }
        }
      } catch {
        abortController.abort();
      } finally {
        if (!streamDone) {
          abortController.abort();
          try {
            await reader.cancel();
          } catch {
            // ignore cancel errors
          }
        }
        reader.releaseLock();
        if (!res.writableEnded) {
          res.end();
        }
      }
      return;
    }

    res.end(JSON.stringify(result.body));
  } finally {
    if (typeof res.removeListener === 'function') {
      res.removeListener('close', onResClose);
    }
  }
}
