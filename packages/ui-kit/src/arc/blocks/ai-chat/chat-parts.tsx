"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, KeyboardEvent, ReactNode, RefObject } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Copy, Database, FileText, Globe, LoaderCircle, Paperclip, Search, Square, SquareTerminal, X } from "lucide-react";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { Tooltip } from "../../tooltip/tooltip";
import { ScrollThumb } from "../../scroll-area";
import type { AiChatAttachment, ChatModel, ChatSource, ChatTool } from "./chat-data";
import { domainOf, safeHref } from "./chat-markdown";
import styles from "./chat.module.css";
import { writeClipboard } from "../../lib/use-copy-feedback";
import { motionTokens } from "../../lib/motion-tokens";

type Bezier = [number, number, number, number];
const EASE: Bezier = [...motionTokens.ease.standard];
/** Critically damped: sizes and folds settle without overshoot. */
export const SETTLE = { ...motionTokens.spring.snappy } as const;
export const FOLD = { ...motionTokens.spring.smooth } as const;

const subscribe = () => () => {};
/** Reduced motion, false during server render so markup matches. */
export function useReduced() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

export const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(" ");

/* Swaps ------------------------------------------------------------------------------------------------------------ */

/**
 * One minimal crossfade for a label: the old one fades out in 100ms while the new one fades in over 160ms from 2px
 * below. The box follows the measured width on a critically damped spring, so neighbours glide instead of jumping.
 */
export function Swap({ swapKey, children, reduced, className }: { swapKey: string; children: ReactNode; reduced: boolean; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const rest = useRef(0);
  const previous = useRef(swapKey);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node || previous.current === swapKey) return;
    previous.current = swapKey;
    const from = node.style.width ? node.getBoundingClientRect().width : rest.current;
    node.style.width = "";
    const to = node.getBoundingClientRect().width;
    if (reduced || !from || Math.abs(from - to) < 1) return;
    const controls = animate(node, { width: [from, to] }, { ...SETTLE, onComplete: () => { node.style.width = ""; } });
    return () => controls.stop();
  }, [swapKey, reduced]);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (!node.style.width) rest.current = node.getBoundingClientRect().width; });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <span ref={box} className={cx(styles.swap, className)}>
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={swapKey} className={styles.swapItem}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant, ease: EASE } }}
        transition={{ duration: reduced ? 0 : motionTokens.duration.fast, ease: EASE }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

/** Icons trade places in a fixed cell with a plain crossfade. */
export function IconSwap({ swapKey, children, reduced, className }: { swapKey: string; children: ReactNode; reduced: boolean; className?: string }) {
  return <span className={cx(styles.iconCell, className)} aria-hidden="true">
    <AnimatePresence initial={false}>
      <motion.span key={swapKey} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant } }}
        transition={{ duration: reduced ? 0 : motionTokens.duration.fast, ease: EASE }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

/** When `key` changes, the element's height glides from the old size to the new one instead of jumping. */
export function useHeightFlip(ref: RefObject<HTMLElement | null>, key: string, reduced: boolean) {
  const rest = useRef(0);
  const previous = useRef(key);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (!node.style.height) rest.current = node.getBoundingClientRect().height; });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || previous.current === key) return;
    previous.current = key;
    const from = node.style.height ? node.getBoundingClientRect().height : rest.current;
    node.style.height = "";
    const to = node.getBoundingClientRect().height;
    if (reduced || !from || Math.abs(from - to) < 2) return;
    node.style.overflow = "clip";
    const controls = animate(node, { height: [from, to] }, { ...SETTLE, onComplete: () => { node.style.height = ""; node.style.overflow = ""; } });
    return () => controls.stop();
  }, [key, reduced, ref]);
}

/* Marks -------------------------------------------------------------------------------------------------------- */

export function ModelMark({ model, className }: { model: ChatModel; className?: string }) {
  const Mark = model.mark;
  if (!Mark) return null;
  return <Mark className={cx(styles.mark, className)} style={model.color ? { color: model.color } : undefined} aria-hidden="true" title="" />;
}

function SourceMark({ source }: { source: ChatSource }) {
  const Mark = source.mark;
  return Mark ? <Mark className={styles.mark} style={source.color ? { color: source.color } : undefined} aria-hidden="true" title="" /> : <Globe className={styles.mark} size={14} strokeWidth={1.75} aria-hidden="true" />;
}

/* Model menu ------------------------------------------------------------------------------------------------------ */

export function ModelMenu({ models, value, onChange, reduced, locale = "en" }: { models: ChatModel[]; value: ChatModel; onChange: (id: string) => void; reduced: boolean; locale?: "zh" | "en" }) {
  return <Menu.Root modal={false}>
    <Menu.Trigger className={styles.modelChip} aria-label={locale === "zh" ? `模型：${value.name}` : `Model: ${value.name}`}>
      <Swap swapKey={value.id} reduced={reduced}><ModelMark model={value} /><span className={styles.modelName}>{value.name}</span></Swap>
      <ChevronDown className={styles.chipChevron} size={14} strokeWidth={1.75} aria-hidden="true" />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className={styles.menu} align="end" sideOffset={6} collisionPadding={12} loop>
        <Menu.RadioGroup value={value.id} onValueChange={onChange}>
          {models.map(model => <Menu.RadioItem key={model.id} value={model.id} className={styles.menuItem}>
            <ModelMark model={model} />
            <span className={styles.menuName}>{model.name}</span>
            {model.note && <span className={styles.menuNote}>{model.note}</span>}
            <span className={styles.menuCheck}><Menu.ItemIndicator><Check size={15} strokeWidth={1.75} aria-hidden="true" /></Menu.ItemIndicator></span>
          </Menu.RadioItem>)}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}

/* Small buttons --------------------------------------------------------------------------------------------------- */

export function ActionButton({ label, onClick, children, pressed, disabled, className }: { label: string; onClick: () => void; children: ReactNode; pressed?: boolean; disabled?: boolean; className?: string }) {
  return <Tooltip content={label} side="bottom">
    <button type="button" className={cx(styles.action, className)} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</button>
  </Tooltip>;
}

/** Copies text and crossfades its icon to a check. The parent announces the result. */
export function CopyAction({ text, label, locale = "en", reduced, onCopied }: { text: string; label?: string; locale?: "zh" | "en"; reduced: boolean; onCopied: (ok: boolean) => void }) {
  const effectiveLabel = label ?? (locale === "zh" ? "复制" : "Copy");
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    let ok = true;
    try { await writeClipboard(text); } catch { ok = false; }
    setState(ok ? "copied" : "error");
    onCopied(ok);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 1600);
  }
  return <ActionButton label={effectiveLabel} onClick={() => void copy()} className={styles.copyAction}>
    <IconSwap swapKey={state} reduced={reduced} className={styles.copyIcon} >
      <span data-state={state}>{state === "copied" ? <Check size={16} strokeWidth={1.75} /> : state === "error" ? <CircleAlert size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />}</span>
    </IconSwap>
  </ActionButton>;
}

/* Reasoning ------------------------------------------------------------------------------------------------------- */

export function formatThinkingLabel(locale: "zh" | "en", elapsedSeconds: number): string {
  const isZh = locale === "zh";
  const whole = Math.max(0, Math.floor(elapsedSeconds));
  if (whole >= 1) {
    return isZh ? `正在思考 · ${whole} 秒` : `Thinking · ${whole}s`;
  }
  return isZh ? "正在思考" : "Thinking";
}

export function formatThoughtForLabel(locale: "zh" | "en", thoughtFor: number): string {
  const isZh = locale === "zh";
  const whole = Math.max(1, Math.round(thoughtFor));
  return isZh ? `已思考 ${whole} 秒` : `Thought for ${whole}s`;
}

export function ReplyHead({
  model,
  reasoning,
  thinking,
  thoughtFor,
  thinkingStartedAt,
  reduced,
  locale = "en",
}: {
  model: ChatModel;
  reasoning: string;
  thinking: boolean;
  thoughtFor?: number;
  thinkingStartedAt?: number;
  reduced: boolean;
  locale?: "zh" | "en";
}) {
  const [open, setOpen] = useState(false);
  const fallbackStartRef = useRef<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() =>
    thinking && typeof thinkingStartedAt === "number"
      ? Math.max(0, Math.floor((Date.now() - thinkingStartedAt) / 1000))
      : 0,
  );
  const panelId = useId();
  const isZh = locale === "zh";

  useEffect(() => {
    if (!thinking) {
      fallbackStartRef.current = null;
      return;
    }
    const origin =
      typeof thinkingStartedAt === "number"
        ? thinkingStartedAt
        : (fallbackStartRef.current ??= Date.now());
    const update = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - origin) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [thinking, thinkingStartedAt]);

  const baseThinkingText = isZh ? "正在思考" : "Thinking";
  const thinkingTimerSuffix =
    elapsedSeconds >= 1 ? (isZh ? ` · ${elapsedSeconds} 秒` : ` · ${elapsedSeconds}s`) : "";
  const thinkingText = formatThinkingLabel(locale, elapsedSeconds);
  const label = thinking
    ? thinkingText
    : thoughtFor
      ? formatThoughtForLabel(locale, thoughtFor)
      : reasoning
        ? (isZh ? "已完成思考" : "Thought briefly")
        : model.name;
  const foldable = Boolean(reasoning);
  return <div className={styles.reasoning} data-no-mark={!model.mark ? "true" : undefined}>
    <div className={styles.replyHead}>
      {model.mark && <Tooltip content={model.name}><span className={styles.replyMark}><ModelMark model={model} /></span></Tooltip>}
      <button type="button" className={styles.thoughtButton} data-testid="reply-thought-head" aria-expanded={foldable ? open : undefined} aria-controls={open ? panelId : undefined} disabled={!foldable} onClick={() => setOpen(!open)}>
        <Swap swapKey={thinking ? "thinking" : label} reduced={reduced}>
          {thinking ? (
            <span className={styles.thinkingInline}>
              <TextShimmer>{baseThinkingText}</TextShimmer>
              {thinkingTimerSuffix && <span className={styles.thinkingTimer}>{thinkingTimerSuffix}</span>}
            </span>
          ) : label}
        </Swap>
        <ChevronRight className={styles.thoughtChevron} data-open={open || undefined} data-hidden={!foldable || undefined} size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
    <AnimatePresence initial={false}>
      {open && reasoning && <motion.div key="thoughts" id={panelId} className={styles.clip}
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : { height: FOLD, opacity: { duration: motionTokens.duration.fast, ease: EASE } }}>
        <p className={styles.thoughtText}>{reasoning}</p>
      </motion.div>}
    </AnimatePresence>
  </div>;
}

/* Tools ----------------------------------------------------------------------------------------------------------- */

const TOOL_ICON = { search: Search, database: Database, code: SquareTerminal, file: FileText };

function uniqueMarks(sources: ChatSource[]) {
  const seen = new Set<string>();
  return sources.filter(source => { const key = domainOf(source.url); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 3);
}

function ToolChip({ tool, open, onToggle, detailId, reduced, transformText }: { tool: ChatTool; open: boolean; onToggle: () => void; detailId: string; reduced: boolean; transformText?: (value: string) => string }) {
  const running = tool.status === "running";
  const Icon = TOOL_ICON[tool.icon ?? "search"];
  const Mark = tool.mark;
  const hasDetail = !running && !!(tool.input?.length || tool.sources?.length || tool.output);
  const fmt = (value: string) => (transformText ? transformText(value) : value);
  return <button type="button" className={styles.toolChip} data-status={tool.status} aria-expanded={hasDetail ? open : undefined} aria-controls={open ? detailId : undefined} disabled={!hasDetail} onClick={onToggle}>
    <IconSwap swapKey={tool.status} reduced={reduced} className={styles.toolIcon}>
      {running ? <LoaderCircle className={styles.spin} size={14} strokeWidth={1.75} /> : tool.status === "error" ? <CircleAlert size={14} strokeWidth={1.75} /> : Mark ? <Mark className={styles.mark} style={tool.color ? { color: tool.color } : undefined} title="" /> : <Icon size={14} strokeWidth={1.75} />}
    </IconSwap>
    <Swap swapKey={running ? "running" : `${tool.status}-${tool.name}`} reduced={reduced}>
      {running ? <TextShimmer>{fmt(tool.activeName ?? tool.name)}</TextShimmer> : <>
        <span className={styles.toolName}>{fmt(tool.name)}</span>
        {tool.sources && tool.sources.length > 0 && <span className={styles.toolMarks}>{uniqueMarks(tool.sources).map(source => <SourceMark key={source.url} source={source} />)}</span>}
        {tool.summary && <span className={styles.toolSummary}>{fmt(tool.summary)}</span>}
      </>}
    </Swap>
  </button>;
}

function ToolDetail({ tool, locale = "en", transformText }: { tool: ChatTool; locale?: "zh" | "en"; transformText?: (value: string) => string }) {
  const isZh = locale === "zh";
  const query = tool.icon === "database" || tool.icon === "code";
  const fmt = (value: string) => (transformText ? transformText(value) : value);
  return <div className={styles.toolDetail}>
    {query ? <>
      {tool.input?.map(line => <pre key={line} className={styles.toolCode}>{fmt(line)}</pre>)}
      {tool.output && <p className={styles.toolOutput}><span>{isZh ? "结果" : "Result"}</span><span className={styles.toolOutputValue}>{fmt(tool.output)}</span></p>}
    </> : <>
      {tool.input && tool.input.length > 0 && <ul className={styles.queries} aria-label={isZh ? "检索记录" : "Searches"}>
        {tool.input.map(line => <li key={line}><Search size={13} strokeWidth={1.75} aria-hidden="true" />{fmt(line)}</li>)}
      </ul>}
      {tool.sources && tool.sources.length > 0 && <ol className={styles.sourceList} aria-label={isZh ? "参考来源" : "Sources"}>
        {tool.sources.map((source, index) => {
          const href = safeHref(source.url);
          const rowContent = <>
            <SourceMark source={source} />
            <span className={styles.sourceRowTitle}>{fmt(source.title)}</span>
            <span className={styles.sourceRowDomain}>{domainOf(source.url)}</span>
          </>;
          return <li key={source.url + index}>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className={styles.sourceRow}>{rowContent}</a>
            ) : (
              <span className={styles.sourceRow}>{rowContent}</span>
            )}
          </li>;
        })}
      </ol>}
    </>}
  </div>;
}

export function Tools({ tools, reduced, locale = "en", transformText }: { tools: ChatTool[]; reduced: boolean; locale?: "zh" | "en"; transformText?: (value: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const detailId = useId();
  const detail = tools.find(tool => tool.id === open && tool.status !== "running");
  return <div className={styles.tools}>
    <div className={styles.toolRow}>
      {tools.map(tool => <ToolChip key={tool.id} tool={tool} open={open === tool.id} detailId={detailId} reduced={reduced} transformText={transformText} onToggle={() => setOpen(open === tool.id ? null : tool.id)} />)}
    </div>
    <AnimatePresence initial={false}>
      {detail && <motion.div key="detail" id={detailId} className={styles.clip}
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : { height: FOLD, opacity: { duration: motionTokens.duration.fast, ease: EASE } }}>
        <ToolDetail tool={detail} locale={locale} transformText={transformText} />
      </motion.div>}
    </AnimatePresence>
  </div>;
}

/* Versions -------------------------------------------------------------------------------------------------------- */

export function VersionSwitch({ index, total, onChange, disabled, locale = "en" }: { index: number; total: number; onChange: (next: number) => void; disabled?: boolean; locale?: "zh" | "en" }) {
  const isZh = locale === "zh";
  return <div className={styles.versions} role="group" aria-label={isZh ? `第 ${index + 1} 版，共 ${total} 版` : `Version ${index + 1} of ${total}`}>
    <button type="button" className={styles.versionButton} aria-label={isZh ? "上一版本" : "Previous version"} disabled={disabled || index === 0} onClick={() => onChange(index - 1)}><ChevronLeft size={15} strokeWidth={1.75} aria-hidden="true" /></button>
    <span className={styles.versionCount} aria-hidden="true">{index + 1} / {total}</span>
    <button type="button" className={styles.versionButton} aria-label={isZh ? "下一版本" : "Next version"} disabled={disabled || index === total - 1} onClick={() => onChange(index + 1)}><ChevronRight size={15} strokeWidth={1.75} aria-hidden="true" /></button>
  </div>;
}

/* Composer -------------------------------------------------------------------------------------------------------- */

const LINE = 24, PADDING = 12, MAX_LINES = 5, MAX_HEIGHT = LINE * MAX_LINES + PADDING;
const formatSize = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  busy: boolean;
  placeholder: string;
  attachments: AiChatAttachment[];
  onAttach: (files: File[]) => void;
  onRemove: (id: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  reduced: boolean;
  locale?: "zh" | "en";
}

export function Composer({ value, onChange, onSubmit, onStop, busy, placeholder, attachments, onAttach, onRemove, inputRef, reduced, locale = "en" }: ComposerProps) {
  const isZh = locale === "zh";
  const fileRef = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [measuredHeight, setMeasuredHeight] = useState(LINE + PADDING);
  // A hidden twin measures the text, and the field glides to that height instead of jumping a line at a time.
  useLayoutEffect(() => {
    const node = mirror.current;
    if (!node) return;
    setMeasuredHeight(node.offsetHeight);
  }, [value]);
  useEffect(() => {
    const node = mirror.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setMeasuredHeight(node.offsetHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const height = Math.min(measuredHeight, MAX_HEIGHT);
  const isOverflow = measuredHeight > MAX_HEIGHT;
  const canSend = !!value.trim() || attachments.length > 0;
  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) onStop(); else if (canSend) onSubmit();
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (!busy) submit(); }
    if (event.key === "Escape" && busy) { event.preventDefault(); onStop(); }
  }
  return <form className={styles.composer} onSubmit={submit}>
    <AnimatePresence initial={false}>
      {attachments.length > 0 && <motion.div key="files" className={styles.clip} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : { height: SETTLE, opacity: { duration: motionTokens.duration.fast, ease: EASE } }}>
        <ul className={styles.attachRow} aria-label={isZh ? "附件" : "Attachments"}>
          {attachments.map(file => <li key={file.id} className={styles.attachChip}>
            <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.attachName}>{file.name}</span>
            <span className={styles.attachSize}>{formatSize(file.size)}</span>
            <button type="button" className={styles.attachRemove} aria-label={isZh ? `移除 ${file.name}` : `Remove ${file.name}`} onClick={() => onRemove(file.id)}><X size={13} strokeWidth={1.75} aria-hidden="true" /></button>
          </li>)}
        </ul>
      </motion.div>}
    </AnimatePresence>
    <div className={styles.composerRow}>
      <Tooltip content={isZh ? "添加附件" : "Attach files"}>
        <button type="button" className={styles.roundButton} aria-label={isZh ? "添加附件" : "Attach files"} onClick={() => fileRef.current?.click()}><Paperclip size={18} strokeWidth={1.75} aria-hidden="true" /></button>
      </Tooltip>
      <input ref={fileRef} type="file" multiple hidden tabIndex={-1} onChange={event => { const files = Array.from(event.target.files ?? []); if (files.length) onAttach(files); event.target.value = ""; }} />
      <div className={styles.field} style={{ height }}>
        <div ref={mirror} className={styles.mirror} aria-hidden="true">{value.length > 0 ? `${value}\u200b` : "\u200b"}</div>
        {value.length === 0 && placeholder && (
          <span className={styles.placeholder} aria-hidden="true">{placeholder}</span>
        )}
        <textarea ref={inputRef} className={styles.input} value={value} rows={1} data-overflow={isOverflow ? "true" : undefined} aria-label={placeholder || (isZh ? "输入消息" : "Message")}
          autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true" data-form-type="other"
          onChange={event => onChange(event.target.value)} onKeyDown={onKeyDown} />
        {isOverflow && <ScrollThumb scroller={inputRef} axis="vertical" />}
      </div>
      <button type="submit" className={styles.send} data-busy={busy || undefined} aria-label={busy ? (isZh ? "停止生成" : "Stop reply") : (isZh ? "发送消息" : "Send message")} disabled={!busy && !canSend}>
        <IconSwap swapKey={busy ? "stop" : "send"} reduced={reduced}>{busy ? <Square size={13} strokeWidth={0} fill="currentColor" /> : <ArrowUp size={18} strokeWidth={2} />}</IconSwap>
      </button>
    </div>
  </form>;
}
