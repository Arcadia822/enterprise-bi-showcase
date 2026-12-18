/**
 * Minimal Vercel Serverless Proxy for NovaPulse BI Showcase AI Assistant.
 *
 * Security & Compliance Guarantees:
 * - Reads FACTORY_API_KEY, FACTORY_API_BASE_URL, and AI_MODEL strictly from
 *   server environment variables (NEVER embedded in frontend bundle or Git).
 * - Supports optional sessionStorage BYOK fallback headers (x-byok-api-key,
 *   x-byok-base-url, x-byok-model) ONLY when server FACTORY_API_KEY is unset,
 *   with strict HTTPS + SSRF hostname/IP validation.
 * - Enforces sliding-window IP + session rate limiting (HTTP 429 + Retry-After).
 * - Fail-closed request validation & error redaction (NEVER leaks keys back).
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const DEFAULT_MODEL = 'deepseek-chat';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_CONTENT_CHARS = 8000;
const MAX_TOOLS = 20;
const UPSTREAM_TIMEOUT_MS = 25_000;
const DEFAULT_RATE_LIMIT_MAX = 20;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

const VALID_ROLES = new Set(['system', 'user', 'assistant', 'tool']);

export interface ChatCompletionMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string | null;
  readonly tool_call_id?: string;
  readonly name?: string;
  readonly tool_calls?: readonly unknown[];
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
}): SlidingWindowRateLimiter {
  const maxRequests = options?.maxRequests ?? DEFAULT_RATE_LIMIT_MAX;
  const windowMs = options?.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const buckets = new Map<string, number[]>();

  return {
    check(key: string, now: number = Date.now()): RateLimitDecision {
      const cutoff = now - windowMs;
      const existing = buckets.get(key) ?? [];
      const active = existing.filter((ts) => ts > cutoff);
      if (active.length >= maxRequests) {
        const oldest = active[0] ?? now;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        buckets.set(key, active);
        return { allowed: false, remaining: 0, retryAfterSeconds };
      }
      active.push(now);
      buckets.set(key, active);

      // Periodic cleanup to keep memory bounded
      if (buckets.size > 1000) {
        for (const [bucketKey, timestamps] of buckets.entries()) {
          if (timestamps.every((ts) => ts <= cutoff)) {
            buckets.delete(bucketKey);
          }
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
    },
  };
}

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(?:localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|198\.(?:1[89])\.\d+\.\d+|0\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[?::\]?|\[?::1\]?|\[?fc[0-9a-f]{2}:.*\]?|\[?fd[0-9a-f]{2}:.*\]?|\[?fe80:.*\]?|\[?::ffff:.*\]?)$/i;

// Reject any bare IPv4/IPv6/numeric IP literal for BYOK endpoints — public AI APIs use domain names.
const BARE_IP_LITERAL_RE =
  /^(?:\d{1,3}(?:\.\d{1,3}){3}|0x[0-9a-f]+|\d+|\[.*:.*\]|.*:.*)$/i;

export function isSafeByokBaseUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 256) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    if (parsed.search || parsed.hash) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (
      !host ||
      !host.includes('.') ||
      PRIVATE_OR_LOCAL_HOST_RE.test(host) ||
      BARE_IP_LITERAL_RE.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeUpstreamError(raw: string, secrets: readonly string[]): string {
  let clean = raw.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  clean = clean.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]');
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      clean = clean.split(secret).join('[REDACTED]');
    }
  }
  return clean.slice(0, 300);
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
  const vercelXff = getHeader(headers, 'x-vercel-forwarded-for');
  const realIp = getHeader(headers, 'x-real-ip');
  const xff = getHeader(headers, 'x-forwarded-for');
  const firstVercelIp = vercelXff ? vercelXff.split(',')[0]?.trim() ?? '' : '';
  const firstXffIp = xff ? xff.split(',')[0]?.trim() ?? '' : '';
  const ip = firstVercelIp || realIp || firstXffIp || remoteAddress || 'unknown';
  const session = getHeader(headers, 'x-showcase-session').slice(0, 64);
  return {
    ipKey: `ip:${ip}`,
    sessionKey: session ? `sess:${ip}|${session}` : null,
  };
}

function validateChatBody(raw: unknown): {
  readonly ok: true;
  readonly messages: readonly ChatCompletionMessage[];
  readonly tools?: readonly unknown[];
  readonly temperature?: number;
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
    if (m.content !== null && typeof m.content !== 'string') {
      return { ok: false, error: 'Message content must be a string or null' };
    }
    if (typeof m.content === 'string' && m.content.length > MAX_MESSAGE_CONTENT_CHARS) {
      return { ok: false, error: 'Message content exceeds maximum length' };
    }
    messages.push({
      role: m.role as ChatCompletionMessage['role'],
      content: m.content,
      ...(typeof m.tool_call_id === 'string' ? { tool_call_id: m.tool_call_id.slice(0, 128) } : {}),
      ...(typeof m.name === 'string' ? { name: m.name.slice(0, 64) } : {}),
      ...(Array.isArray(m.tool_calls) ? { tool_calls: m.tool_calls.slice(0, 10) } : {}),
    });
  }

  let tools: readonly unknown[] | undefined;
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools) || body.tools.length > MAX_TOOLS) {
      return { ok: false, error: `tools must be an array with at most ${MAX_TOOLS} entries` };
    }
    tools = body.tools;
  }

  const temperature =
    typeof body.temperature === 'number' && Number.isFinite(body.temperature)
      ? Math.min(1, Math.max(0, body.temperature))
      : 0.2;

  return { ok: true, messages, ...(tools ? { tools } : {}), temperature };
}

export interface AiChatHandlerRequest {
  readonly method: string;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly remoteAddress?: string;
  readonly body?: unknown;
  readonly rawBodyBytes?: number;
}

export interface AiChatHandlerResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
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

    const serverKey = (env.FACTORY_API_KEY ?? '').trim();
    const serverBaseUrl = (env.FACTORY_API_BASE_URL ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const serverModel = (env.AI_MODEL ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;

    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET') {
      return {
        status: 200,
        headers: baseHeaders,
        body: {
          ok: true,
          configured: serverKey.length > 0,
          model: serverKey.length > 0 ? serverModel : null,
          supportsByok: true,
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
        body: { ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds 64KB limit' },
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

    // Resolve credentials: server env takes priority; BYOK fallback only when server key is unset
    let activeKey = serverKey;
    let activeBaseUrl = serverBaseUrl;
    let activeModel = serverModel;
    let credentialSource: 'server' | 'byok' = 'server';

    if (!activeKey) {
      const byokKey = getHeader(req.headers, 'x-byok-api-key');
      const byokBase = getHeader(req.headers, 'x-byok-base-url');
      const byokModel = getHeader(req.headers, 'x-byok-model');
      if (!byokKey) {
        return {
          status: 503,
          headers: {
            ...baseHeaders,
            'X-RateLimit-Remaining': String(limitDecision.remaining),
          },
          body: {
            ok: false,
            code: 'AI_NOT_CONFIGURED',
            needsByok: true,
            message: 'Server AI environment is not configured. Provide a sessionStorage BYOK key or use the local MCP runner.',
          },
        };
      }
      if (byokBase) {
        if (!isSafeByokBaseUrl(byokBase)) {
          return {
            status: 400,
            headers: baseHeaders,
            body: {
              ok: false,
              code: 'INVALID_BYOK_BASE_URL',
              message: 'BYOK base URL must be a valid public HTTPS endpoint',
            },
          };
        }
        activeBaseUrl = byokBase.replace(/\/+$/, '');
      }
      activeKey = byokKey;
      if (byokModel && /^[A-Za-z0-9._:/-]{2,80}$/.test(byokModel)) {
        activeModel = byokModel;
      }
      credentialSource = 'byok';
    }

    const endpoint = activeBaseUrl.endsWith('/chat/completions')
      ? activeBaseUrl
      : `${activeBaseUrl}/chat/completions`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const upstreamRes = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeKey}`,
        },
        body: JSON.stringify({
          model: activeModel,
          messages: validated.messages,
          ...(validated.tools && validated.tools.length > 0
            ? { tools: validated.tools, tool_choice: 'auto' }
            : {}),
          temperature: validated.temperature,
          max_tokens: 1200,
        }),
        signal: controller.signal,
      });

      if (!upstreamRes.ok) {
        const safeErr =
          credentialSource === 'byok'
            ? `Upstream AI provider returned HTTP ${upstreamRes.status}`
            : sanitizeUpstreamError(
                await upstreamRes.text().catch(() => ''),
                [activeKey, serverKey],
              ) || `Upstream AI provider returned HTTP ${upstreamRes.status}`;
        return {
          status: upstreamRes.status === 401 || upstreamRes.status === 403 ? 502 : upstreamRes.status,
          headers: {
            ...baseHeaders,
            'X-RateLimit-Remaining': String(limitDecision.remaining),
          },
          body: {
            ok: false,
            code: 'UPSTREAM_ERROR',
            message: safeErr,
          },
        };
      }

      const data = (await upstreamRes.json()) as {
        choices?: Array<{
          message?: {
            role?: string;
            content?: string | null;
            tool_calls?: unknown[];
          };
          finish_reason?: string;
        }>;
        model?: string;
        usage?: Record<string, unknown>;
      };

      const choice = data.choices?.[0];
      if (!choice?.message) {
        return {
          status: 502,
          headers: baseHeaders,
          body: { ok: false, code: 'UPSTREAM_EMPTY', message: 'Upstream AI provider returned no message' },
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
          source: credentialSource,
          model: data.model ?? activeModel,
          finishReason: choice.finish_reason ?? 'stop',
          message: {
            role: 'assistant',
            content: choice.message.content ?? null,
            ...(Array.isArray(choice.message.tool_calls) && choice.message.tool_calls.length > 0
              ? { tool_calls: choice.message.tool_calls }
              : {}),
          },
          ...(data.usage ? { usage: data.usage } : {}),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upstream request failed';
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        status: isTimeout ? 504 : 502,
        headers: baseHeaders,
        body: {
          ok: false,
          code: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
          message:
            credentialSource === 'byok'
              ? isTimeout
                ? 'Upstream AI provider timed out'
                : 'Upstream AI request failed or redirect was rejected'
              : sanitizeUpstreamError(msg, [activeKey, serverKey]),
        },
      };
    } finally {
      clearTimeout(timeoutId);
    }
  };
}

async function readNodeRequestBody(req: IncomingMessage): Promise<{ raw: string; bytes: number }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES + 1024) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      resolve({ raw: Buffer.concat(chunks).toString('utf8'), bytes: total });
    });
    req.on('error', reject);
  });
}

const defaultHandler = createAiChatHandler();

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
): Promise<void> {
  let parsedBody: unknown = req.body;
  let rawBytes = 0;

  if (parsedBody === undefined && (req.method || '').toUpperCase() === 'POST') {
    try {
      const { raw, bytes } = await readNodeRequestBody(req);
      rawBytes = bytes;
      parsedBody = raw ? JSON.parse(raw) : undefined;
    } catch (err) {
      const isTooLarge = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE';
      res.statusCode = isTooLarge ? 413 : 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          ok: false,
          code: isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON',
          message: isTooLarge ? 'Request payload exceeds 64KB limit' : 'Request body is not valid JSON',
        }),
      );
      return;
    }
  } else if (parsedBody !== undefined) {
    rawBytes = Buffer.byteLength(typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody), 'utf8');
    if (typeof parsedBody === 'string') {
      try {
        parsedBody = JSON.parse(parsedBody);
      } catch {
        parsedBody = undefined;
      }
    }
  }

  const result = await defaultHandler({
    method: req.method || 'GET',
    headers: req.headers,
    remoteAddress: req.socket?.remoteAddress,
    body: parsedBody,
    rawBodyBytes: rawBytes,
  });

  res.statusCode = result.status;
  for (const [k, v] of Object.entries(result.headers)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(result.body));
}
