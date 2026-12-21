"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp, Check, CheckCheck, GitCommitHorizontal, ImageIcon, MessageSquare, Rocket, UserPlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Avatar } from "../../avatar/avatar";
import SegmentedControl from "../../segmented-control/segmented-control";
import { TextMorph } from "../../text-morph/text-morph";
import { motionTokens } from "../../lib/motion-tokens";
import { people, photo } from "../../lib/media";
import { activities, activityToday, incomingActivities } from "./activity-feed-data";
import type { Activity, ActivityDetail, ActivityType } from "./activity-feed-data";
import styles from "./activity-feed.module.css";

export type { Activity, ActivityDetail, ActivityType, DiffLine } from "./activity-feed-data";

export type ActivityRange = "today" | "week" | "month" | "all";

export interface ActivityFeedProps {
  /** Events, newest first. */
  items?: Activity[];
  /** Events that arrive while the feed is open. Pass [] to turn off simulation. */
  incoming?: Activity[];
  /** Milliseconds between simulated arrivals. */
  incomingInterval?: number;
  /** ISO date the day offsets count back from. */
  today?: string;
  /** How far back the feed reaches. */
  defaultRange?: ActivityRange;
  /** Called when events are marked read, with their ids. */
  onRead?: (ids: string[]) => void;
  title?: string;
  locale?: "zh" | "en";
  masked?: boolean;
  className?: string;
}

type Sweep = { delays: Record<string, number>; duration: number } | null;
type TypeFilter = "all" | Exclude<ActivityType, "member">;

const typeIcon: Record<ActivityType, LucideIcon> = {
  comment: MessageSquare,
  change: GitCommitHorizontal,
  deploy: Rocket,
  file: ImageIcon,
  member: UserPlus,
};
const rangeDays: Record<ActivityRange, number> = { today: 1, week: 7, month: 30, all: 99999 };
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sweepEase = motionTokens.ease.inOut;

function resolveActorName(item: Activity): string {
  if (item.actorName) return item.actorName;
  const found = people.find((entry) => entry.id === item.actor);
  return found?.name ?? item.actor;
}

function sweepTime(progress: number) {
  const [x1, y1, x2, y2] = sweepEase;
  const bez = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0,
    hi = 1;
  for (let step = 0; step < 24; step++) {
    const mid = (lo + hi) / 2;
    if (bez(mid, y1, y2) < progress) lo = mid;
    else hi = mid;
  }
  return bez((lo + hi) / 2, x1, x2);
}

function dayParts(today: string, offset: number, isZh: boolean) {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - offset);
  const short = isZh
    ? `${date.getUTCMonth() + 1}月${date.getUTCDate()}日`
    : `${MONTHS_EN[date.getUTCMonth()]} ${date.getUTCDate()}`;
  if (offset === 0) return { title: isZh ? "今天" : "Today", date: short };
  if (offset === 1) return { title: isZh ? "昨天" : "Yesterday", date: short };
  return { title: (isZh ? DAYS_ZH : DAYS_EN)[date.getUTCDay()], date: short };
}

function tone(item: Activity) {
  if (item.detail?.kind !== "deploy") return undefined;
  return item.detail.status === "failed" ? "danger" : "success";
}

function Detail({ detail, isZh }: { detail: ActivityDetail; isZh: boolean }) {
  if (detail.kind === "comment") return <blockquote className={styles.comment}>{detail.text}</blockquote>;
  if (detail.kind === "files") {
    return (
      <div className={styles.photos}>
        {detail.photos.map((id) => {
          const item = photo(id);
          return (
            <span key={id} className={styles.photo}>
              <img src={item.src} alt={item.alt} />
            </span>
          );
        })}
      </div>
    );
  }
  if (detail.kind === "diff") {
    return (
      <div className={styles.diff}>
        <div className={styles.diffHead}>
          <span>{detail.file}</span>
          <span>
            <span className={styles.plus}>+{detail.additions}</span>{" "}
            <span className={styles.minus}>−{detail.deletions}</span>
          </span>
        </div>
        <pre>
          {detail.lines.map((line, index) => (
            <span key={index} className={styles.diffLine} data-kind={line.kind}>
              <span aria-hidden="true">{line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}</span>
              {line.text}
              {"\n"}
            </span>
          ))}
        </pre>
      </div>
    );
  }
  return (
    <div className={styles.deploy}>
      <dl>
        <div>
          <dt>{isZh ? "状态" : "Status"}</dt>
          <dd>
            <span className={styles.state} data-state={detail.status}>
              {detail.status === "ready" ? (isZh ? "已完成" : "Ready") : isZh ? "预警" : "Alert"}
            </span>
          </dd>
        </div>
        <div>
          <dt>{isZh ? "编号" : "Ref"}</dt>
          <dd className={styles.mono}>{detail.commit}</dd>
        </div>
        <div>
          <dt>{isZh ? "日期 / 摘要" : "Summary"}</dt>
          <dd>{detail.duration}</dd>
        </div>
      </dl>
      {detail.log && <pre className={styles.log}>{detail.log.join("\n")}</pre>}
    </div>
  );
}

function Row({
  item,
  open,
  sweepDelay,
  onToggle,
  reduce,
  isZh,
  masked = false,
}: {
  item: Activity;
  open: boolean;
  sweepDelay?: number;
  onToggle: () => void;
  reduce: boolean;
  isZh: boolean;
  masked?: boolean;
}) {
  const actorName = resolveActorName(item);
  const Icon = typeIcon[item.type];
  const detailId = `${useId()}-detail`;
  const preview =
    item.detail?.kind === "comment"
      ? item.detail.text
      : item.detail?.kind === "deploy"
        ? item.detail.commit
        : item.detail?.kind === "diff"
          ? item.detail.file
          : undefined;
  const sentence = (
    <>
      <span className={styles.sentence}>
        <strong>{actorName}</strong> {item.action} <strong>{item.target}</strong>
      </span>
      <span className={styles.meta}>
        <span className={styles.metaProject}>{item.project}</span>
        {preview && !open && (
          <>
            <span className={styles.metaDot} aria-hidden="true">
              ·
            </span>
            <span>{preview}</span>
          </>
        )}
      </span>
    </>
  );
  const side = (
    <span className={styles.side}>
      <span className={styles.time}>{item.time}</span>
      <span className={styles.dotSlot} aria-hidden="true">
        <span className={styles.dot} />
      </span>
    </span>
  );
  const style = { "--sweep-delay": `${sweepDelay ?? 0}ms` } as CSSProperties;
  return (
    <motion.li
      layout={reduce ? false : "position"}
      className={styles.item}
      data-id={item.id}
      data-unread={item.unread}
      style={style}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={
        reduce
          ? { duration: motionTokens.duration.instant }
          : {
              layout: motionTokens.spring.smooth,
              y: motionTokens.spring.smooth,
              opacity: { duration: motionTokens.duration.standard },
            }
      }
    >
      <span className={styles.avatar}>
        <Avatar name={actorName} src={item.actorAvatarUrl} size="sm" masked={masked} />
        <span className={styles.badge} data-tone={tone(item)} aria-hidden="true">
          <Icon size={10} strokeWidth={2.25} />
        </span>
      </span>
      <div className={styles.body}>
        {item.detail ? (
          <button type="button" className={styles.head} aria-expanded={open} aria-controls={detailId} onClick={onToggle}>
            <span className={styles.headText}>{sentence}</span>
            {side}
          </button>
        ) : (
          <div className={styles.head}>
            <span className={styles.headText}>{sentence}</span>
            {side}
          </div>
        )}
        <AnimatePresence initial={false}>
          {open && item.detail && (
            <motion.div
              id={detailId}
              className={styles.detailWrap}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={
                reduce
                  ? { duration: 0 }
                  : { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.standard } }
              }
            >
              <div className={styles.detail}>
                <Detail detail={item.detail} isZh={isZh} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.li>
  );
}

export function ActivityFeed({
  items: initialItems = activities,
  incoming = incomingActivities,
  incomingInterval = 6000,
  today = activityToday,
  defaultRange = "week",
  onRead,
  title,
  locale = "zh",
  masked = false,
  className,
}: ActivityFeedProps) {
  const isZh = locale === "zh";
  const reduce = !!useReducedMotion();
  const [items, setItems] = useState<Activity[]>(initialItems);
  const [pending, setPending] = useState<Activity[]>(incoming.length > 0 ? [] : []);
  const [kind, setKind] = useState<TypeFilter>("all");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [sweep, setSweep] = useState<Sweep>(null);
  const [status, setStatus] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const timers = useRef(new Set<number>());

  useEffect(() => {
    setItems(initialItems);
    setExpanded([]);
    setKind("all");
  }, [initialItems]);

  const later = useCallback((run: () => void, ms: number) => {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      run();
    }, ms);
    timers.current.add(timer);
  }, []);
  useEffect(() => {
    const pendingTimers = timers.current;
    return () => pendingTimers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    if (!incoming.length) return;
    const ids = incoming.map((item, index) =>
      window.setTimeout(
        () => setPending((list) => (list.some((entry) => entry.id === item.id) ? list : [item, ...list])),
        incomingInterval * (index + 1) - 2000,
      ),
    );
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [incoming, incomingInterval]);

  const inRange = useMemo(() => items.filter((item) => item.day < rangeDays[defaultRange]), [items, defaultRange]);
  const visible = useMemo(() => (kind === "all" ? inRange : inRange.filter((item) => item.type === kind)), [inRange, kind]);
  const groups = useMemo(() => {
    const map = new Map<number, Activity[]>();
    for (const item of visible) map.set(item.day, [...(map.get(item.day) ?? []), item]);
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [visible]);

  const typeFilters = useMemo<{ value: TypeFilter; label: string }[]>(
    () => [
      { value: "all", label: isZh ? "全部" : "All" },
      { value: "deploy", label: isZh ? "事件/节点" : "Events" },
      { value: "change", label: isZh ? "变更" : "Changes" },
      { value: "comment", label: isZh ? "批注/预警" : "Notes" },
    ],
    [isZh],
  );

  const filterOptions = useMemo(
    () =>
      typeFilters.map((option) => {
        const count = option.value === "all" ? inRange.length : inRange.filter((item) => item.type === option.value).length;
        return { value: option.value, label: option.label, accessory: <span className={styles.count}>{count}</span> };
      }),
    [typeFilters, inRange],
  );
  const unread = items.filter((item) => item.unread).length;

  function toggle(item: Activity) {
    setExpanded((list) => (list.includes(item.id) ? list.filter((id) => id !== item.id) : [...list, item.id]));
    if (item.unread) {
      setItems((list) => list.map((entry) => (entry.id === item.id ? { ...entry, unread: false } : entry)));
      onRead?.([item.id]);
    }
  }

  function showPending() {
    if (!pending.length) return;
    const count = pending.length;
    setItems((list) => [...pending, ...list]);
    setPending([]);
    setKind("all");
    scroller.current?.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    setStatus(isZh ? `已显示 ${count} 条新动态` : `${count} new updates shown`);
  }

  function markAllRead() {
    const ids = items.filter((item) => item.unread).map((item) => item.id);
    if (!ids.length) return;
    const container = list.current;
    const box = scroller.current;
    const delays: Record<string, number> = {};
    let duration = 0;
    if (container && box && !reduce) {
      const top = box.scrollTop;
      const height = Math.min(container.scrollHeight - top, box.clientHeight);
      duration = Math.max(700, Math.min(1100, height * 1.6));
      const origin = container.getBoundingClientRect().top + top;
      container.querySelectorAll<HTMLElement>("[data-id]").forEach((node) => {
        const y = node.getBoundingClientRect().top - origin;
        delays[node.dataset.id!] = Math.round(sweepTime(Math.min(1, Math.max(0, y / height))) * duration);
      });
      line.current?.animate(
        [
          { transform: `translateY(${top}px)`, opacity: 0 },
          { opacity: 1, offset: 0.08 },
          { opacity: 1, offset: 0.88 },
          { transform: `translateY(${top + height}px)`, opacity: 0 },
        ],
        { duration, easing: `cubic-bezier(${sweepEase.join(",")})` },
      );
    }
    setSweep({ delays, duration });
    setItems((list) => list.map((item) => (item.unread ? { ...item, unread: false } : item)));
    onRead?.(ids);
    setStatus(isZh ? `已将 ${ids.length} 条动态标为已读` : `${ids.length} updates marked read`);
    later(() => setSweep(null), duration + 600);
  }

  return (
    <div className={`${styles.root} ${className ?? ""}`}>
      <div className={styles.frame} data-bi-panel="true">
        <header className={styles.header}>
          <div className={styles.titleRow}>
            <h2>{title ?? (isZh ? "动态记录" : "Activity")}</h2>
            <span className={styles.unread}>
              <span className={styles.inherit}>
                <AnimatedCounter value={unread} />
              </span>
              &nbsp;{isZh ? "条未读" : "unread"}
            </span>
          </div>
          <button type="button" className={styles.markAll} onClick={markAllRead} disabled={!unread}>
            {unread ? <CheckCheck size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
            <TextMorph>
              {unread ? (isZh ? "全部标为已读" : "Mark all read") : isZh ? "已全部已读" : "All caught up"}
            </TextMorph>
          </button>
        </header>

        <div className={styles.filters}>
          <SegmentedControl
            className={styles.segment}
            options={filterOptions}
            value={kind}
            onValueChange={(value) => setKind(value as TypeFilter)}
            label={isZh ? "按动态类型筛选" : "Filter by type"}
          />
        </div>

        <AnimatePresence initial={false}>
          {pending.length > 0 && (
            <motion.div
              key="incoming"
              className={styles.incoming}
              initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={
                reduce
                  ? { duration: motionTokens.duration.fast }
                  : { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.standard } }
              }
            >
              <div className={styles.incomingInner}>
                <button type="button" className={styles.pill} onClick={showPending}>
                  <span className={styles.stack} aria-hidden="true">
                    {pending.slice(0, 3).map((item) => (
                      <span key={item.id} className={styles.stackItem}>
                        <Avatar name={resolveActorName(item)} src={item.actorAvatarUrl} size="sm" masked={masked} />
                      </span>
                    ))}
                  </span>
                  <span className={styles.pillText}>
                    <span className={styles.inherit}>
                      <AnimatedCounter value={pending.length} />
                    </span>
                    &nbsp;{isZh ? "条新动态" : pending.length === 1 ? "new update" : "new updates"}
                  </span>
                  <ArrowUp size={14} aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className={styles.main}>
          <div ref={scroller} className={styles.scroller}>
            <div ref={list} className={styles.list} data-sweeping={sweep ? "" : undefined}>
              <div ref={line} className={styles.sweepLine} aria-hidden="true" />
              <AnimatePresence initial={false} mode="wait">
                <motion.div
                  key={kind}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={
                    reduce
                      ? { duration: motionTokens.duration.instant }
                      : { opacity: { duration: motionTokens.duration.fast }, y: motionTokens.spring.smooth }
                  }
                >
                  <AnimatePresence initial={false} mode="popLayout">
                    {groups.map(([day, entries]) => {
                      const parts = dayParts(today, day, isZh);
                      return (
                        <motion.section
                          key={day}
                          layout={reduce ? false : "position"}
                          className={styles.group}
                          aria-label={parts.title}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={
                            reduce
                              ? { duration: 0 }
                              : { layout: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.standard } }
                          }
                        >
                          <h3 className={styles.day}>
                            <span>{parts.title}</span>
                            <span className={styles.dayDate}>{parts.date}</span>
                          </h3>
                          <ol className={styles.items}>
                            <AnimatePresence initial={false} mode="popLayout">
                              {entries.map((item) => (
                                <Row
                                  key={item.id}
                                  item={item}
                                  open={expanded.includes(item.id)}
                                  sweepDelay={sweep?.delays[item.id]}
                                  onToggle={() => toggle(item)}
                                  reduce={reduce}
                                  isZh={isZh}
                                  masked={masked}
                                />
                              ))}
                            </AnimatePresence>
                          </ol>
                        </motion.section>
                      );
                    })}
                  </AnimatePresence>
                  {!groups.length && (
                    <div className={styles.empty}>
                      <p>{isZh ? "该筛选下暂无动态" : "Nothing of this type yet"}</p>
                      <button type="button" className={styles.emptyButton} onClick={() => setKind("all")}>
                        {isZh ? "查看全部动态" : "Show all activity"}
                      </button>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
      <p className={styles.srOnly} role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}

export default ActivityFeed;
