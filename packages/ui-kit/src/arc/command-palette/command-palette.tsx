"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import type { Transition, ValueAnimationTransition } from "motion/react";
import { Command as CommandIcon, Search, X } from "lucide-react";
import { motionTokens } from "../lib/motion-tokens";
import { ScrollArea } from "../scroll-area";
import styles from "./command-palette.module.css";

export interface CommandItem {
  id: string;
  label: string;
  description?: string;
  group?: string;
  keywords?: string[];
  icon?: ReactNode;
  shortcut?: string;
  tag?: string;
}

export interface CommandPaletteProps {
  items: CommandItem[];
  emptyQueryItems?: CommandItem[];
  emptyQueryHint?: string;
  maxResultsPerGroup?: number;
  maxResultsTotal?: number;
  placeholder?: string;
  onSelect?: (item: CommandItem) => void;
  onClose?: () => void;
  label?: string;
  autoFocus?: boolean;
}

const enter: Transition = { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] };
const leave: Transition = { duration: motionTokens.duration.instant, ease: [...motionTokens.ease.standard] };
const CJK_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

type Range = [start: number, end: number];
interface Ranked { item: CommandItem; score: number; ranges: Range[]; order: number }

function hasCjk(text: string): boolean {
  return CJK_RE.test(text);
}

function wordStart(text: string, word: string): number {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(at - 1))) return at;
  }
  return -1;
}

function subsequence(text: string, word: string): Range[] | null {
  if (word.length < 2) return null;
  for (let start = text.indexOf(word.charAt(0)); start !== -1; start = text.indexOf(word.charAt(0), start + 1)) {
    if (start > 0 && /[\p{L}\p{N}]/u.test(text.charAt(start - 1))) continue;
    const ranges: Range[] = [[start, start + 1]];
    let at = start;
    for (let i = 1; i < word.length && at !== -1; i++) {
      at = text.indexOf(word.charAt(i), at + 1);
      if (at === -1) break;
      const last = ranges[ranges.length - 1];
      if (last && last[1] === at) last[1] = at + 1; else ranges.push([at, at + 1]);
    }
    if (at !== -1 && at - start < word.length * 3) return ranges;
  }
  return null;
}

function scoreWord(item: CommandItem, label: string, word: string): { score: number; ranges: Range[] } | null {
  const allowSubstring = word.length >= 2 || hasCjk(word);
  const inLabel = wordStart(label, word);
  if (inLabel === 0) return { score: 100, ranges: [[0, word.length]] };
  if (inLabel > 0) return { score: 80, ranges: [[inLabel, inLabel + word.length]] };
  const inside = allowSubstring ? label.indexOf(word) : -1;
  if (inside > 0) return { score: 50, ranges: [[inside, inside + word.length]] };
  if (item.keywords?.length) {
    let bestKeywordScore = 0;
    for (const rawKeyword of item.keywords) {
      const keyword = rawKeyword.toLowerCase();
      if (!keyword) continue;
      if (wordStart(keyword, word) !== -1) {
        bestKeywordScore = Math.max(bestKeywordScore, 40);
        break;
      }
      if (allowSubstring && keyword.includes(word)) {
        bestKeywordScore = Math.max(bestKeywordScore, 30);
      } else if (subsequence(keyword, word)) {
        bestKeywordScore = Math.max(bestKeywordScore, 15);
      }
    }
    if (bestKeywordScore > 0) return { score: bestKeywordScore, ranges: [] };
  }
  const loose = subsequence(label, word);
  return loose ? { score: 10, ranges: loose } : null;
}

function rank(items: CommandItem[], query: string): Ranked[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items.map((item, order) => ({ item, score: 0, ranges: [], order }));
  const ranked: Ranked[] = [];
  items.forEach((item, order) => {
    const label = item.label.toLowerCase();
    let score = 0;
    const ranges: Range[] = [];
    for (const word of words) {
      const match = scoreWord(item, label, word);
      if (!match) return;
      score += match.score;
      ranges.push(...match.ranges);
    }
    ranked.push({ item, score, ranges, order });
  });
  return ranked.sort((a, b) => b.score - a.score || a.order - b.order);
}

function Highlighted({ text, ranges }: { text: string; ranges: Range[] }) {
  if (!ranges.length) return text;
  const marked = new Array<boolean>(text.length).fill(false);
  for (const [start, end] of ranges) for (let i = start; i < end; i++) marked[i] = true;
  const parts: ReactNode[] = [];
  for (let i = 0; i < text.length;) {
    let end = i;
    while (end < text.length && marked[end] === marked[i]) end++;
    parts.push(marked[i] ? <mark key={i} className={styles.matchText}>{text.slice(i, end)}</mark> : text.slice(i, end));
    i = end;
  }
  return parts;
}

const keysOf = (shortcut: string) => shortcut.split(/\s+|\+(?=.)/).filter(Boolean);

export function CommandPalette({
  items,
  emptyQueryItems,
  emptyQueryHint,
  maxResultsPerGroup,
  maxResultsTotal,
  placeholder = "Search commands",
  onSelect,
  onClose,
  label = "Command palette",
  autoFocus = false,
}: CommandPaletteProps) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [listHeight, setListHeight] = useState<number | "auto">("auto");
  const reduced = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastPointer = useRef({ x: -1, y: -1 });
  const highlightShown = useRef(false);
  const keyboardMove = useRef(false);
  const highlightY = useMotionValue(0);
  const highlightHeight = useMotionValue(0);
  const highlightOpacity = useMotionValue(0);
  const trimmedQuery = query.trim();

  const { groupedItems, filtered, rangesById } = useMemo(() => {
    const source = !trimmedQuery && emptyQueryItems ? emptyQueryItems : items;
    const rankedEntries = trimmedQuery
      ? rank(source, trimmedQuery)
      : source.map((item, order) => ({ item, score: 0, ranges: [] as Range[], order }));
    const grouped = new Map<string, Ranked[]>();
    const perGroupLimit =
      trimmedQuery && typeof maxResultsPerGroup === "number" && maxResultsPerGroup > 0
        ? maxResultsPerGroup
        : Infinity;
    const totalLimit =
      trimmedQuery && typeof maxResultsTotal === "number" && maxResultsTotal > 0
        ? maxResultsTotal
        : Infinity;
    for (const entry of rankedEntries) {
      const group = entry.item.group ?? "Actions";
      const bucket = grouped.get(group) ?? [];
      if (bucket.length >= perGroupLimit) continue;
      bucket.push(entry);
      grouped.set(group, bucket);
    }
    const flat: CommandItem[] = [];
    const nextRanges = new Map<string, Range[]>();
    const groups: Array<readonly [string, Array<{ item: CommandItem; index: number }>]> = [];
    for (const [group, entries] of grouped.entries()) {
      const kept: Array<{ item: CommandItem; index: number }> = [];
      for (const entry of entries) {
        if (flat.length >= totalLimit) break;
        const index = flat.push(entry.item) - 1;
        nextRanges.set(entry.item.id, entry.ranges);
        kept.push({ item: entry.item, index });
      }
      if (kept.length > 0) {
        groups.push([group, kept] as const);
      }
      if (flat.length >= totalLimit) break;
    }
    return { groupedItems: groups, filtered: flat, rangesById: nextRanges };
  }, [emptyQueryItems, items, maxResultsPerGroup, maxResultsTotal, trimmedQuery]);
  const safeActiveIndex = filtered.length ? Math.min(activeIndex ?? 0, filtered.length - 1) : -1;
  const activeId = filtered[safeActiveIndex]?.id;

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    const focusShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", focusShortcut);
    return () => document.removeEventListener("keydown", focusShortcut);
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollAreaRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(([entry]) => setListHeight(Math.round(entry?.borderBoxSize?.[0]?.blockSize ?? scroller.offsetHeight)));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const node = activeId ? document.getElementById(`${inputId}-${activeId}`) : null;
    if (!node) {
      highlightShown.current = false;
      animate(highlightOpacity, 0, { duration: reduced ? 0 : motionTokens.duration.instant });
      return;
    }
    const move: ValueAnimationTransition<number> = !highlightShown.current || reduced || keyboardMove.current ? { duration: 0 } : motionTokens.spring.snappy;
    let top = 0;
    for (let element: HTMLElement | null = node; element && element !== listRef.current; element = element.offsetParent as HTMLElement | null) top += element.offsetTop + (element === node ? 0 : element.clientTop);
    animate(highlightY, top, move);
    animate(highlightHeight, node.offsetHeight, move);
    animate(highlightOpacity, 1, { duration: reduced ? 0 : motionTokens.duration.instant });
    highlightShown.current = true;
  }, [activeId, filtered, inputId, reduced, highlightY, highlightHeight, highlightOpacity]);

  useEffect(() => {
    if (!activeId) return;
    document.getElementById(`${inputId}-${activeId}`)?.scrollIntoView({ block: "nearest" });
  }, [activeId, inputId]);

  function choose(item: CommandItem) {
    onSelect?.(item);
    setQuery("");
    setActiveIndex(null);
    inputRef.current?.focus();
  }

  function closePalette() {
    setQuery("");
    setActiveIndex(null);
    onClose?.();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) keyboardMove.current = true;
    if (event.key === "ArrowDown") { event.preventDefault(); setActiveIndex(Math.min(safeActiveIndex + 1, Math.max(filtered.length - 1, 0))); }
    if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex(Math.max(safeActiveIndex - 1, 0)); }
    if (event.key === "Home") { event.preventDefault(); setActiveIndex(0); }
    if (event.key === "End") { event.preventDefault(); setActiveIndex(Math.max(filtered.length - 1, 0)); }
    const target = filtered[safeActiveIndex];
    if (event.key === "Enter" && target) { event.preventDefault(); choose(target); }
    if (event.key === "Escape") {
      event.preventDefault();
      if (query) { setQuery(""); setActiveIndex(null); }
      else closePalette();
    }
  }

  return <motion.div className={styles.palette} data-command-palette="" initial={reduced ? false : { opacity: 0, y: 6, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={reduced ? { duration: 0 } : { default: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.enter] } }}>
    <div className={styles.searchRow}>
      <span className={styles.searchIcon}><Search width={18} height={18} strokeWidth={1.75} aria-hidden="true"/></span>
      <label className={styles.visuallyHidden} htmlFor={inputId}>{label}</label>
      <input ref={inputRef} id={inputId} role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls={`${inputId}-results`} aria-activedescendant={activeId ? `${inputId}-${activeId}` : undefined} value={query} onChange={event => { setQuery(event.target.value); setActiveIndex(null); }} onKeyDown={handleKeyDown} placeholder={placeholder} autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true" data-form-type="other"/>
      <AnimatePresence mode="popLayout" initial={false}>
        {query ? <motion.button key="clear" className={styles.clearButton} type="button" aria-label="Clear search" onClick={() => { setQuery(""); setActiveIndex(null); inputRef.current?.focus(); }} initial={reduced ? false : { opacity: 0, scale: .7, filter: `blur(${motionTokens.blur.subtle}px)` }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: .7, filter: `blur(${motionTokens.blur.subtle}px)`, transition: leave }} transition={reduced ? { duration: 0 } : { default: motionTokens.spring.snappy, opacity: { duration: motionTokens.duration.instant } }}><X width={15} height={15} aria-hidden="true"/></motion.button> : null}
      </AnimatePresence>
      {onClose ? <button className={styles.closeButton} type="button" aria-label="Close command palette" onClick={closePalette}>Esc</button> : null}
      <kbd className={styles.commandKey}>⌘ K</kbd>
    </div>
    <motion.div className={styles.resultsFrame} initial={false} animate={{ height: listHeight }} transition={reduced ? { duration: 0 } : motionTokens.spring.smooth}>
      <ScrollArea ref={scrollAreaRef} axis="vertical" overscroll="contain" className={styles.resultsScroll} viewportClassName={styles.resultsViewport}>
        <div ref={listRef} id={`${inputId}-results`} className={styles.results} role="listbox" aria-label="Command results">
          <motion.span className={styles.highlight} style={{ y: highlightY, height: highlightHeight, opacity: highlightOpacity }} aria-hidden="true"/>
          {filtered.length ? (
            <div key="results">
              {groupedItems.map(([group, entries]) => (
                <div className={styles.group} role="group" aria-label={group} key={group}>
                  <span className={styles.groupHeading} aria-hidden="true">{group}</span>
                  {entries.map(({ item, index }) => (
                    <button
                      key={item.id}
                      id={`${inputId}-${item.id}`}
                      className={`${styles.result} ${index === safeActiveIndex ? styles.activeResult : ""}`}
                      type="button"
                      role="option"
                      aria-selected={index === safeActiveIndex}
                      onClick={() => choose(item)}
                      onPointerMove={event => {
                        if (event.clientX === lastPointer.current.x && event.clientY === lastPointer.current.y) return;
                        lastPointer.current = { x: event.clientX, y: event.clientY };
                        keyboardMove.current = false;
                        if (index !== safeActiveIndex) setActiveIndex(index);
                      }}
                    >
                      <span className={styles.itemIcon} aria-hidden="true">{item.icon ?? <CommandIcon width={16} height={16}/>}</span>
                      <span className={styles.resultLabel}><Highlighted text={item.label} ranges={rangesById.get(item.id) ?? []}/></span>
                      {item.shortcut ? (
                        <span className={styles.shortcut}>{keysOf(item.shortcut).map((key, i) => <kbd key={i}>{key}</kbd>)}</span>
                      ) : item.tag ? (
                        <span className={styles.resultTag}>{item.tag}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : trimmedQuery ? (
            <motion.div key="empty" className={styles.empty} initial={reduced ? false : { opacity: 0, y: 6, filter: `blur(${motionTokens.blur.subtle}px)` }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={enter}>
              <span><Search width={20} height={20} aria-hidden="true"/></span>
              <strong>No results for “{trimmedQuery}”</strong>
              <small>Try a different word or clear the search.</small>
            </motion.div>
          ) : emptyQueryHint ? (
            <motion.div key="idle" className={styles.empty} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={enter}>
              <span><Search width={20} height={20} aria-hidden="true"/></span>
              <small>{emptyQueryHint}</small>
            </motion.div>
          ) : null}
        </div>
      </ScrollArea>
    </motion.div>
    {!trimmedQuery && filtered.length > 0 && emptyQueryHint ? (
      <div className={styles.hintBar} data-palette-hint="">{emptyQueryHint}</div>
    ) : null}
    <span className={styles.visuallyHidden} role="status" aria-live="polite">{trimmedQuery ? filtered.length ? `${filtered.length} ${filtered.length === 1 ? "result" : "results"}` : "No results" : ""}</span>
  </motion.div>;
}

export default CommandPalette;
