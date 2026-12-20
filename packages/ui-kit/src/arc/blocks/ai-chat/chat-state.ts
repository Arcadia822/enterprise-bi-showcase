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
  /** Ephemeral active-thinking flag & epoch ms timestamp while thinking ticks; never persisted. */
  thinkingActive?: boolean;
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
    thinkingActive: true,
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
        streamDone: true, thinkingActive: false, thinkingStartedAt: undefined, reasoning: message.reasoning ?? "", thoughtFor: message.thoughtFor, tools: message.tools ?? [], sources: message.sources ?? [], error: message.error,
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
  readonly scopeTag?: string;
  readonly chats: Chat[];
}

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function safeSlice(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  let end = Math.max(0, maxChars);
  // Avoid splitting a UTF-16 surrogate pair at the slice boundary.
  if (end > 0 && end < value.length) {
    const code = value.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return value.slice(0, end);
}

function clipString(value: unknown, maxChars: number): string {
  if (typeof value !== "string") return "";
  return safeSlice(value, maxChars);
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

  // First walk the active chain from root (breaking cycles) so when a thread exceeds
  // MAX_PERSISTED_TURNS_PER_CHAT we keep the NEWEST turns rather than dropping recent history.
  const activeChain: string[] = [];
  const activeSeen = new Set<string>();
  let cursor: string | null = rawRoot;
  while (cursor && !activeSeen.has(cursor) && !FORBIDDEN_KEYS.has(cursor)) {
    if (!Object.prototype.hasOwnProperty.call(rawTurns, cursor)) break;
    const rawTurn: unknown = rawTurns[cursor];
    if (!isPlainRecord(rawTurn) || !Array.isArray(rawTurn.versions) || rawTurn.versions.length === 0) break;
    activeSeen.add(cursor);
    activeChain.push(cursor);
    const rawActive =
      typeof rawTurn.active === "number" && Number.isInteger(rawTurn.active)
        ? Math.max(0, Math.min(rawTurn.versions.length - 1, rawTurn.active))
        : 0;
    const activeVer: unknown = rawTurn.versions[rawActive];
    const nextId: string | null =
      isPlainRecord(activeVer) && typeof activeVer.next === "string" && activeVer.next.trim()
        ? activeVer.next.trim()
        : null;
    cursor = nextId && nextId !== cursor ? nextId : null;
  }

  if (activeChain.length === 0) return emptyThread;
  const keptActiveChain = activeChain.slice(-MAX_PERSISTED_TURNS_PER_CHAT);
  const effectiveRoot = keptActiveChain[0];

  // Seed BFS from kept newest active turns first so active conversation history is always prioritized.
  const turns: Record<string, Turn> = {};
  const queue: string[] = [...keptActiveChain];
  const visited = new Set<string>();

  while (queue.length > 0 && visited.size < MAX_PERSISTED_TURNS_PER_CHAT) {
    const turnId = queue.shift()!;
    if (visited.has(turnId) || FORBIDDEN_KEYS.has(turnId)) continue;
    if (!Object.prototype.hasOwnProperty.call(rawTurns, turnId)) continue;
    const rawTurn = rawTurns[turnId];
    if (!isPlainRecord(rawTurn) || !Array.isArray(rawTurn.versions) || rawTurn.versions.length === 0) continue;

    visited.add(turnId);
    const rawActiveIdx =
      typeof rawTurn.active === "number" && Number.isInteger(rawTurn.active)
        ? Math.max(0, Math.min(rawTurn.versions.length - 1, rawTurn.active))
        : 0;

    // Keep up to MAX_PERSISTED_VERSIONS_PER_TURN newest versions while ALWAYS retaining rawActiveIdx.
    const selectedIndices: number[] = [];
    if (rawTurn.versions.length <= MAX_PERSISTED_VERSIONS_PER_TURN) {
      for (let i = 0; i < rawTurn.versions.length; i += 1) selectedIndices.push(i);
    } else {
      const start = Math.max(0, rawTurn.versions.length - MAX_PERSISTED_VERSIONS_PER_TURN);
      for (let i = start; i < rawTurn.versions.length; i += 1) selectedIndices.push(i);
      if (!selectedIndices.includes(rawActiveIdx)) {
        selectedIndices[0] = rawActiveIdx;
        selectedIndices.sort((a, b) => a - b);
      }
    }

    const versions: Version[] = [];
    let mappedActive = 0;
    for (const vIdx of selectedIndices) {
      const rawVersion = rawTurn.versions[vIdx];
      if (!isPlainRecord(rawVersion)) continue;
      if (vIdx === rawActiveIdx) {
        mappedActive = versions.length;
      }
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
    const active = Math.max(0, Math.min(versions.length - 1, mappedActive));
    turns[turnId] = { id: turnId, versions, active };
  }

  if (!Object.prototype.hasOwnProperty.call(turns, effectiveRoot)) {
    return emptyThread;
  }

  // Prune any `next` pointer referencing a turn dropped by cap/validation.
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

  return { root: effectiveRoot, turns };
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
  scopeTag?: string,
): PersistedAiChatState {
  // Pre-slice raw chat list before deep sanitization so oversized inputs stay O(MAX_PERSISTED_CHATS).
  const preselected: unknown[] = [];
  const seenRawIds = new Set<string>();
  const addCandidate = (entry: unknown) => {
    if (!isPlainRecord(entry)) return;
    const rawId = typeof entry.id === "string" ? entry.id.trim() : "";
    if (rawId && (FORBIDDEN_KEYS.has(rawId) || seenRawIds.has(rawId))) return;
    if (rawId) seenRawIds.add(rawId);
    preselected.push(entry);
  };
  if (currentId) {
    const activeRaw = chats.find(c => isPlainRecord(c) && c.id === currentId);
    if (activeRaw) addCandidate(activeRaw);
  }
  for (const entry of chats) {
    if (preselected.length >= MAX_PERSISTED_CHATS * 2) break;
    addCandidate(entry);
  }

  const seenIds = new Set<string>();
  const sanitized: Chat[] = [];
  for (let i = 0; i < preselected.length; i += 1) {
    const clean = sanitizeChat(preselected[i], i);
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

  const cleanScopeTag = typeof scopeTag === "string" && scopeTag.trim() ? clipString(scopeTag.trim(), 128) : undefined;

  return {
    version: AI_CHAT_PERSIST_VERSION,
    currentId: effectiveCurrentId,
    ...(cleanScopeTag ? { scopeTag: cleanScopeTag } : {}),
    chats: capped,
  };
}

function dropOldestTurnFromChat(chat: Chat): Chat | null {
  const rootId = chat.thread.root;
  if (!rootId) return null;
  const rootTurn = chat.thread.turns[rootId];
  if (!rootTurn) return null;
  const activeVersion = rootTurn.versions[rootTurn.active] ?? rootTurn.versions[0];
  const nextRoot = activeVersion?.next ?? null;
  if (!nextRoot || !Object.prototype.hasOwnProperty.call(chat.thread.turns, nextRoot)) {
    return null;
  }
  const nextTurns = { ...chat.thread.turns };
  delete nextTurns[rootId];
  return {
    ...chat,
    thread: sanitizeThread({ root: nextRoot, turns: nextTurns }),
  };
}

export function parsePersistedChatState(
  raw: string | null | undefined,
  expectedScopeTag?: string,
): PersistedAiChatState | null {
  if (!raw || typeof raw !== "string") return null;
  if (raw.length > MAX_PERSISTED_STORAGE_BYTES * 2) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed) || parsed.version !== AI_CHAT_PERSIST_VERSION) return null;
  if (!Array.isArray(parsed.chats)) return null;
  const storedScopeTag =
    typeof parsed.scopeTag === "string" && parsed.scopeTag.trim() ? parsed.scopeTag.trim() : undefined;
  if (expectedScopeTag && storedScopeTag !== expectedScopeTag) {
    return null;
  }
  const rawCurrentId = typeof parsed.currentId === "string" ? parsed.currentId : "";
  const state = buildPersistedChatState(parsed.chats as Chat[], rawCurrentId, storedScopeTag);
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
  storage?: Pick<Storage, "getItem" | "removeItem"> | null,
  expectedScopeTag?: string,
): PersistedAiChatState | null {
  const key = storageKey.trim();
  if (!key) return null;
  const target = storage === undefined ? getDefaultLocalStorage() : storage;
  if (!target) return null;
  try {
    const raw = target.getItem(key);
    if (!raw) return null;
    const parsed = parsePersistedChatState(raw, expectedScopeTag);
    if (!parsed && expectedScopeTag && typeof target.removeItem === "function") {
      // Proactively purge invalidated permission-scope state so stale restricted replies never linger.
      target.removeItem(key);
    }
    return parsed;
  } catch {
    return null;
  }
}

export function purgePersistedChatsByPrefix(
  prefix: string,
  storage?: Pick<Storage, "length" | "key" | "removeItem"> | null,
): void {
  const cleanPrefix = prefix.trim();
  if (!cleanPrefix) return;
  const target = storage === undefined ? getDefaultLocalStorage() : storage;
  if (!target) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < target.length; i += 1) {
      const k = target.key(i);
      if (k && k.startsWith(cleanPrefix)) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      target.removeItem(k);
    }
  } catch {
    // ignore storage access errors
  }
}

export function savePersistedChatState(
  storageKey: string,
  chats: readonly Chat[],
  currentId: string,
  storage?: Pick<Storage, "setItem" | "removeItem"> | null,
  scopeTag?: string,
): boolean {
  const key = storageKey.trim();
  if (!key) return false;
  const target = storage === undefined ? getDefaultLocalStorage() : storage;
  if (!target) return false;

  let state = buildPersistedChatState(chats, currentId, scopeTag);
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
  // Progressively trim oldest non-current chats if UTF-8 payload exceeds MAX_PERSISTED_STORAGE_BYTES.
  while (utf8ByteLength(serialized) > MAX_PERSISTED_STORAGE_BYTES && state.chats.length > 1) {
    let dropIdx = state.chats.length - 1;
    if (state.chats[dropIdx]?.id === state.currentId) {
      dropIdx = state.chats.length - 2;
    }
    if (dropIdx < 0) break;
    const nextChats = state.chats.filter((_, idx) => idx !== dropIdx);
    state = { ...state, chats: nextChats };
    serialized = JSON.stringify(state);
  }

  // If the single active chat still exceeds MAX_PERSISTED_STORAGE_BYTES, prune non-active retry versions FIRST
  // before dropping active conversation turns so prior turns survive when a turn has many large retries.
  if (utf8ByteLength(serialized) > MAX_PERSISTED_STORAGE_BYTES && state.chats.length === 1) {
    const only = state.chats[0];
    const prunedTurns: Record<string, Turn> = {};
    let prunedAny = false;
    for (const [turnId, turn] of Object.entries(only.thread.turns)) {
      if (turn.versions.length > 1) {
        const activeVer = turn.versions[turn.active] ?? turn.versions[0];
        prunedTurns[turnId] = { ...turn, versions: [activeVer], active: 0 };
        prunedAny = true;
      } else {
        prunedTurns[turnId] = turn;
      }
    }
    if (prunedAny) {
      state = { ...state, chats: [{ ...only, thread: sanitizeThread({ root: only.thread.root, turns: prunedTurns }) }] };
      serialized = JSON.stringify(state);
    }
  }

  // If still over budget after pruning inactive versions, drop oldest turns one by one so persistence never stalls.
  while (utf8ByteLength(serialized) > MAX_PERSISTED_STORAGE_BYTES && state.chats.length === 1) {
    const trimmed = dropOldestTurnFromChat(state.chats[0]);
    if (!trimmed) break;
    state = { ...state, chats: [trimmed] };
    serialized = JSON.stringify(state);
  }

  if (utf8ByteLength(serialized) > MAX_PERSISTED_STORAGE_BYTES) {
    return false;
  }

  try {
    target.setItem(key, serialized);
    return true;
  } catch {
    // On QuotaExceededError, try compacting to just the active chat (trimming old turns if needed).
    if (state.chats.length > 1) {
      const activeOnly = state.chats.find(c => c.id === state.currentId) ?? state.chats[0];
      if (activeOnly) {
        try {
          target.setItem(key, JSON.stringify({ ...state, chats: [activeOnly] }));
          return true;
        } catch {
          return false;
        }
      }
    }
    return false;
  }
}
