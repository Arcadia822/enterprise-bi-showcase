import type { AiChatAttachment, AiChatMessage, ChatSource, ChatTool } from "./chat-data";

/*
 * A conversation is a small tree. Each turn holds versions (an edit or a retry adds one), and each version points to the
 * turn that followed it, so switching back to an older version brings back the conversation that grew from it.
 */

export interface Reply {
  id: string;
  model: string;
  status: "thinking" | "streaming" | "done" | "stopped" | "error";
  /** Everything received so far. */
  text: string;
  /** Characters on screen; the reveal clock moves this forward in chunks. */
  shown: number;
  /** Chunk start offsets while text is still fading in. */
  marks?: number[];
  streamDone: boolean;
  reasoning: string;
  thoughtFor?: number;
  /** Ephemeral epoch ms timestamp while thinking is actively ticking; never persisted. */
  thinkingStartedAt?: number;
  tools: ChatTool[];
  sources: ChatSource[];
  error?: string;
  feedback: "up" | "down" | null;
}

export interface Version { id: string; prompt: string; attachments?: AiChatAttachment[]; reply: Reply; next: string | null }
export interface Turn { id: string; versions: Version[]; active: number }
export interface Thread { root: string | null; turns: Record<string, Turn> }
export interface Chat { id: string; title: string; group: string; thread: Thread }

export const emptyThread: Thread = { root: null, turns: {} };

export function newReply(id: string, model: string): Reply {
  return {
    id,
    model,
    status: "thinking",
    text: "",
    shown: 0,
    streamDone: false,
    reasoning: "",
    thinkingStartedAt: Date.now(),
    tools: [],
    sources: [],
    feedback: null,
  };
}

/** The visible path: each turn with its active version, in order. */
export function walk(thread: Thread) {
  const path: { turn: Turn; version: Version }[] = [];
  let id = thread.root;
  const seen = new Set<string>();
  while (id && thread.turns[id] && !seen.has(id)) {
    seen.add(id);
    const turn = thread.turns[id];
    const version = turn.versions[turn.active];
    path.push({ turn, version });
    id = version.next;
  }
  return path;
}

export function replyMessage(reply: Reply): AiChatMessage {
  return {
    id: reply.id, role: "assistant", content: reply.text.slice(0, reply.shown), model: reply.model, reasoning: reply.reasoning || undefined,
    thoughtFor: reply.thoughtFor, tools: reply.tools, sources: reply.sources,
    status: reply.status === "stopped" ? "stopped" : reply.status === "error" ? "error" : "done", error: reply.error,
  };
}

/** Messages on the visible path up to and including the prompt of `turnId`. */
export function messagesUpTo(thread: Thread, turnId: string): AiChatMessage[] {
  const messages: AiChatMessage[] = [];
  for (const { turn, version } of walk(thread)) {
    messages.push({ id: version.id, role: "user", content: version.prompt, attachments: version.attachments });
    if (turn.id === turnId) break;
    messages.push(replyMessage(version.reply));
  }
  return messages;
}

/** Builds a settled thread from flat messages. A trailing user message gets a pending reply. */
export function threadFrom(messages: AiChatMessage[], model: string, prefix: string): Thread {
  const turns: Record<string, Turn> = {};
  let root: string | null = null;
  let last: Version | null = null;
  let n = 0;
  for (const message of messages) {
    if (message.role === "user") {
      const id = `${prefix}-t${n}`;
      const version: Version = { id: `${prefix}-v${n}`, prompt: message.content, attachments: message.attachments, reply: newReply(`${prefix}-r${n}`, model), next: null };
      turns[id] = { id, versions: [version], active: 0 };
      if (last) last.next = id; else root = id;
      last = version;
      n += 1;
    } else if (last) {
      last.reply = {
        ...last.reply, id: message.id ?? last.reply.id, model: message.model ?? model, status: message.status ?? "done", text: message.content, shown: message.content.length,
        streamDone: true, reasoning: message.reasoning ?? "", thoughtFor: message.thoughtFor, tools: message.tools ?? [], sources: message.sources ?? [], error: message.error,
      };
    }
  }
  return { root, turns };
}

export function patchTurn(thread: Thread, turnId: string, fn: (turn: Turn) => Turn): Thread {
  const turn = thread.turns[turnId];
  return turn ? { ...thread, turns: { ...thread.turns, [turnId]: fn(turn) } } : thread;
}

export function patchReply(thread: Thread, turnId: string, versionId: string, fn: (reply: Reply) => Reply): Thread {
  return patchTurn(thread, turnId, turn => ({ ...turn, versions: turn.versions.map(version => version.id === versionId ? { ...version, reply: fn(version.reply) } : version) }));
}

/** Appends a turn after the last visible one. */
export function appendTurn(thread: Thread, turn: Turn): Thread {
  const turns = { ...thread.turns, [turn.id]: turn };
  const path = walk(thread);
  const last = path[path.length - 1];
  if (!last) return { root: turn.id, turns };
  const owner = turns[last.turn.id];
  turns[owner.id] = { ...owner, versions: owner.versions.map((version, index) => index === owner.active ? { ...version, next: turn.id } : version) };
  return { root: thread.root, turns };
}

export function upsertTool(tools: ChatTool[], tool: ChatTool) {
  return tools.some(item => item.id === tool.id) ? tools.map(item => item.id === tool.id ? { ...item, ...tool } : item) : [...tools, tool];
}

/* Persistence ----------------------------------------------------------------------------------------------------- */

export const AI_CHAT_PERSIST_VERSION = 1;
export const MAX_PERSISTED_CHATS = 20;
export const MAX_PERSISTED_TURNS_PER_CHAT = 40;
export const MAX_PERSISTED_VERSIONS_PER_TURN = 8;
export const MAX_PERSISTED_TEXT_CHARS = 32_000;
export const MAX_PERSISTED_STORAGE_BYTES = 512 * 1024;

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const VALID_TOOL_ICONS = new Set<NonNullable<ChatTool["icon"]>>(["search", "database", "code", "file"]);

export interface PersistedAiChatState {
  readonly version: typeof AI_CHAT_PERSIST_VERSION;
  readonly currentId: string;
  readonly chats: Chat[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function clipString(value: unknown, maxChars: number): string {
  if (typeof value !== "string") return "";
  return value.length > maxChars ? value.slice(0, maxChars) : value;
}

function sanitizeSource(raw: unknown): ChatSource | null {
  if (!isPlainRecord(raw)) return null;
  const title = clipString(raw.title, 256).trim();
  const url = clipString(raw.url, 1024).trim();
  if (!title || !url) return null;
  const snippet = typeof raw.snippet === "string" ? clipString(raw.snippet, 1024) : undefined;
  const color = typeof raw.color === "string" ? clipString(raw.color, 64) : undefined;
  return {
    title,
    url,
    ...(snippet ? { snippet } : {}),
    ...(color ? { color } : {}),
  };
}

function sanitizeTool(raw: unknown, idx: number): ChatTool | null {
  if (!isPlainRecord(raw)) return null;
  const id = clipString(raw.id, 128).trim() || `tool-${idx}`;
  const name = clipString(raw.name, 256).trim();
  if (!name) return null;
  const rawStatus = raw.status;
  // Never hydrate or persist transient "running" tools; settle them safely as interrupted errors.
  const status: ChatTool["status"] =
    rawStatus === "done" ? "done" : "error";
  const summary =
    typeof raw.summary === "string" && raw.summary.trim()
      ? clipString(raw.summary, 512)
      : rawStatus === "running"
        ? "Interrupted"
        : undefined;
  const activeName =
    typeof raw.activeName === "string" && raw.activeName.trim()
      ? clipString(raw.activeName, 256)
      : undefined;
  const input = Array.isArray(raw.input)
    ? raw.input
        .filter((line): line is string => typeof line === "string")
        .slice(0, 8)
        .map(line => clipString(line, 1024))
    : undefined;
  const output =
    typeof raw.output === "string" ? clipString(raw.output, 2048) : undefined;
  const sources = Array.isArray(raw.sources)
    ? raw.sources
        .slice(0, 12)
        .map(sanitizeSource)
        .filter((s): s is ChatSource => s !== null)
    : undefined;
  const icon =
    typeof raw.icon === "string" && VALID_TOOL_ICONS.has(raw.icon as NonNullable<ChatTool["icon"]>)
      ? (raw.icon as NonNullable<ChatTool["icon"]>)
      : undefined;
  const color = typeof raw.color === "string" ? clipString(raw.color, 64) : undefined;
  return {
    id,
    name,
    ...(activeName ? { activeName } : {}),
    status,
    ...(summary ? { summary } : {}),
    ...(input && input.length > 0 ? { input } : {}),
    ...(output ? { output } : {}),
    ...(sources && sources.length > 0 ? { sources } : {}),
    ...(icon ? { icon } : {}),
    ...(color ? { color } : {}),
  };
}

function sanitizeAttachments(raw: unknown): AiChatAttachment[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: AiChatAttachment[] = [];
  for (let i = 0; i < Math.min(raw.length, 8); i += 1) {
    const item = raw[i];
    if (!isPlainRecord(item)) continue;
    const id = clipString(item.id, 128).trim() || `att-${i}`;
    const name = clipString(item.name, 256).trim();
    const size = typeof item.size === "number" && Number.isFinite(item.size) && item.size >= 0 ? item.size : 0;
    if (!name) continue;
    const type = typeof item.type === "string" ? clipString(item.type, 128) : undefined;
    out.push({ id, name, size, ...(type ? { type } : {}) });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeReply(raw: unknown, fallbackId: string): Reply {
  const obj = isPlainRecord(raw) ? raw : {};
  const id = clipString(obj.id, 128).trim() || fallbackId;
  const model = clipString(obj.model, 128).trim();
  const text = clipString(obj.text, MAX_PERSISTED_TEXT_CHARS);
  const reasoning = clipString(obj.reasoning, MAX_PERSISTED_TEXT_CHARS);
  const rawStatus = obj.status;
  const rawStreamDone = obj.streamDone === true;

  // Strip transient thinking/streaming states on persist/hydrate so reloads never hang or auto-run.
  let status: Reply["status"];
  if (rawStatus === "done" || rawStatus === "stopped" || rawStatus === "error") {
    status = rawStatus;
  } else if (rawStreamDone && text.length > 0) {
    status = "done";
  } else {
    status = "stopped";
  }

  const thoughtFor =
    typeof obj.thoughtFor === "number" && Number.isFinite(obj.thoughtFor) && obj.thoughtFor > 0
      ? Math.min(3600, Math.round(obj.thoughtFor))
      : undefined;
  const tools = Array.isArray(obj.tools)
    ? obj.tools
        .slice(0, 24)
        .map((tool, idx) => sanitizeTool(tool, idx))
        .filter((tool): tool is ChatTool => tool !== null)
    : [];
  const sources = Array.isArray(obj.sources)
    ? obj.sources
        .slice(0, 24)
        .map(sanitizeSource)
        .filter((source): source is ChatSource => source !== null)
    : [];
  const error =
    status === "error" && typeof obj.error === "string" && obj.error.trim()
      ? clipString(obj.error, 1024)
      : undefined;
  const feedback: Reply["feedback"] =
    obj.feedback === "up" || obj.feedback === "down" ? obj.feedback : null;

  return {
    id,
    model,
    status,
    text,
    shown: text.length,
    streamDone: true,
    reasoning,
    ...(thoughtFor !== undefined ? { thoughtFor } : {}),
    tools,
    sources,
    ...(error ? { error } : {}),
    feedback,
  };
}

function sanitizeThread(raw: unknown): Thread {
  if (!isPlainRecord(raw)) return emptyThread;
  const rawTurns = isPlainRecord(raw.turns) ? raw.turns : null;
  const rawRoot = typeof raw.root === "string" && raw.root.trim() ? raw.root.trim() : null;
  if (!rawTurns || !rawRoot || FORBIDDEN_KEYS.has(rawRoot) || !Object.prototype.hasOwnProperty.call(rawTurns, rawRoot)) {
    return emptyThread;
  }

  // BFS from root to keep only reachable turns up to MAX_PERSISTED_TURNS_PER_CHAT and break cycles.
  const turns: Record<string, Turn> = {};
  const queue: string[] = [rawRoot];
  const visited = new Set<string>();

  while (queue.length > 0 && visited.size < MAX_PERSISTED_TURNS_PER_CHAT) {
    const turnId = queue.shift()!;
    if (visited.has(turnId) || FORBIDDEN_KEYS.has(turnId)) continue;
    if (!Object.prototype.hasOwnProperty.call(rawTurns, turnId)) continue;
    const rawTurn = rawTurns[turnId];
    if (!isPlainRecord(rawTurn) || !Array.isArray(rawTurn.versions) || rawTurn.versions.length === 0) continue;

    visited.add(turnId);
    const versions: Version[] = [];
    for (let vIdx = 0; vIdx < Math.min(rawTurn.versions.length, MAX_PERSISTED_VERSIONS_PER_TURN); vIdx += 1) {
      const rawVersion = rawTurn.versions[vIdx];
      if (!isPlainRecord(rawVersion)) continue;
      const versionId = clipString(rawVersion.id, 128).trim() || `${turnId}-v${vIdx}`;
      const prompt = clipString(rawVersion.prompt, MAX_PERSISTED_TEXT_CHARS);
      const attachments = sanitizeAttachments(rawVersion.attachments);
      const reply = sanitizeReply(rawVersion.reply, `${versionId}-r`);
      const nextCandidate =
        typeof rawVersion.next === "string" &&
        rawVersion.next.trim() &&
        !FORBIDDEN_KEYS.has(rawVersion.next.trim()) &&
        rawVersion.next.trim() !== turnId &&
        Object.prototype.hasOwnProperty.call(rawTurns, rawVersion.next.trim())
          ? rawVersion.next.trim()
          : null;
      versions.push({
        id: versionId,
        prompt,
        ...(attachments ? { attachments } : {}),
        reply,
        next: nextCandidate,
      });
      if (nextCandidate && !visited.has(nextCandidate)) {
        queue.push(nextCandidate);
      }
    }
    if (versions.length === 0) continue;
    const rawActive = typeof rawTurn.active === "number" && Number.isInteger(rawTurn.active) ? rawTurn.active : 0;
    const active = Math.max(0, Math.min(versions.length - 1, rawActive));
    turns[turnId] = { id: turnId, versions, active };
  }

  if (!Object.prototype.hasOwnProperty.call(turns, rawRoot)) {
    return emptyThread;
  }

  // Prune any `next` pointer referencing a turn dropped by cap/validation or creating a cycle along the chain.
  for (const turnId of Object.keys(turns)) {
    const turn = turns[turnId];
    turns[turnId] = {
      ...turn,
      versions: turn.versions.map(version => ({
        ...version,
        next: version.next && Object.prototype.hasOwnProperty.call(turns, version.next) ? version.next : null,
      })),
    };
  }

  return { root: rawRoot, turns };
}

function sanitizeChat(raw: unknown, idx: number): Chat | null {
  if (!isPlainRecord(raw)) return null;
  const id = clipString(raw.id, 128).trim() || `chat-${idx}`;
  if (FORBIDDEN_KEYS.has(id)) return null;
  const title = clipString(raw.title, 200);
  const group = clipString(raw.group, 64) || "Today";
  const thread = sanitizeThread(raw.thread);
  return { id, title, group, thread };
}

export function buildPersistedChatState(
  chats: readonly Chat[],
  currentId: string,
): PersistedAiChatState {
  const seenIds = new Set<string>();
  const sanitized: Chat[] = [];
  for (let i = 0; i < chats.length; i += 1) {
    const clean = sanitizeChat(chats[i], i);
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    sanitized.push(clean);
  }

  // Keep current chat + non-empty chats (plus at most one blank chat if it is current), capped to MAX_PERSISTED_CHATS.
  const filtered = sanitized.filter(
    chat => chat.id === currentId || chat.thread.root !== null || chat.title.trim().length > 0,
  );
  let capped = filtered.slice(0, MAX_PERSISTED_CHATS);
  if (currentId && !capped.some(chat => chat.id === currentId)) {
    const active = filtered.find(chat => chat.id === currentId);
    if (active) {
      capped = [active, ...capped.slice(0, Math.max(0, MAX_PERSISTED_CHATS - 1))];
    }
  }

  const effectiveCurrentId = capped.some(chat => chat.id === currentId)
    ? currentId
    : (capped[0]?.id ?? "");

  return {
    version: AI_CHAT_PERSIST_VERSION,
    currentId: effectiveCurrentId,
    chats: capped,
  };
}

export function parsePersistedChatState(raw: string | null | undefined): PersistedAiChatState | null {
  if (!raw || typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed) || parsed.version !== AI_CHAT_PERSIST_VERSION) return null;
  if (!Array.isArray(parsed.chats)) return null;
  const rawCurrentId = typeof parsed.currentId === "string" ? parsed.currentId : "";
  const state = buildPersistedChatState(parsed.chats as Chat[], rawCurrentId);
  if (state.chats.length === 0) return null;
  return state;
}

function getDefaultLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadPersistedChatState(
  storageKey: string,
  storage?: Pick<Storage, "getItem"> | null,
): PersistedAiChatState | null {
  const key = storageKey.trim();
  if (!key) return null;
  const target = storage === undefined ? getDefaultLocalStorage() : storage;
  if (!target) return null;
  try {
    return parsePersistedChatState(target.getItem(key));
  } catch {
    return null;
  }
}

export function savePersistedChatState(
  storageKey: string,
  chats: readonly Chat[],
  currentId: string,
  storage?: Pick<Storage, "setItem" | "removeItem"> | null,
): boolean {
  const key = storageKey.trim();
  if (!key) return false;
  const target = storage === undefined ? getDefaultLocalStorage() : storage;
  if (!target) return false;

  let state = buildPersistedChatState(chats, currentId);
  const hasRealContent = state.chats.some(
    chat => chat.thread.root !== null || chat.title.trim().length > 0,
  );
  if (!hasRealContent) {
    try {
      target.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  let serialized = JSON.stringify(state);
  // Progressively trim oldest non-current chats if payload exceeds MAX_PERSISTED_STORAGE_BYTES.
  while (serialized.length > MAX_PERSISTED_STORAGE_BYTES && state.chats.length > 1) {
    let dropIdx = state.chats.length - 1;
    if (state.chats[dropIdx]?.id === state.currentId) {
      dropIdx = state.chats.length - 2;
    }
    if (dropIdx < 0) break;
    const nextChats = state.chats.filter((_, idx) => idx !== dropIdx);
    state = { ...state, chats: nextChats };
    serialized = JSON.stringify(state);
  }

  if (serialized.length > MAX_PERSISTED_STORAGE_BYTES) {
    return false;
  }

  try {
    target.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}
