"use client";

import { useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Tooltip } from "../../tooltip/tooltip.tsx";
import { slide, statusIcon } from "./routine-ui.tsx";
import {
  durationText,
  resolveLabels,
  runTimeText,
  type AgentRoutinesLabels,
  type AgentRoutinesLocale,
  type RoutineRun,
  type RunStatus,
} from "./agent-routines-data.ts";
import styles from "./agent-routines.module.css";

export const TICK_COUNT = 14;
const TICK = 4;
const GAP = 3;
const STEP = TICK + GAP;
export const TICKS_WIDTH = TICK_COUNT * STEP - GAP;

export interface RunTicksProps {
  runs: RoutineRun[];
  now: number;
  reduced: boolean;
  routineName: string;
  locale?: AgentRoutinesLocale;
  labels?: AgentRoutinesLabels;
  selectedRunId?: string | null;
  onSelectRun?: (run: RoutineRun) => void;
}

export function RunTicks({
  runs,
  now,
  reduced,
  routineName,
  locale = "en",
  labels: labelsProp,
  selectedRunId,
  onSelectRun,
}: RunTicksProps) {
  const labels = labelsProp ?? resolveLabels(locale);
  const shown = runs.slice(-TICK_COUNT);
  const offset = TICK_COUNT - shown.length;
  const [active, setActive] = useState<string | null>(null);
  const activeIndex = shown.findIndex((run) => run.id === active);
  const focusIndex = activeIndex === -1 ? shown.length - 1 : activeIndex;
  const counts = shown.reduce(
    (sum, run) => ({ ...sum, [run.status]: sum[run.status] + 1 }),
    { success: 0, failed: 0, skipped: 0 } as Record<RunStatus, number>,
  );
  const summary = shown.length
    ? locale === "zh"
      ? `${routineName}，最近 ${shown.length} 次运行：成功 ${counts.success}，失败 ${counts.failed}，跳过 ${counts.skipped}`
      : `${routineName}, last ${shown.length} runs: ${counts.success} succeeded, ${counts.failed} failed, ${counts.skipped} skipped`
    : `${routineName}: ${labels.noRunsYet}`;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, run: RoutineRun) => {
    if (event.key === "Enter" || event.key === " ") {
      if (onSelectRun) {
        event.preventDefault();
        onSelectRun(run);
      }
      return;
    }
    const last = shown.length - 1;
    const next =
      event.key === "ArrowRight"
        ? Math.min(last, focusIndex + 1)
        : event.key === "ArrowLeft"
          ? Math.max(0, focusIndex - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : -1;
    if (next < 0 || !shown[next]) return;
    event.preventDefault();
    setActive(shown[next].id);
    event.currentTarget
      .closest(`.${styles.ticks}`)
      ?.querySelector<HTMLElement>(`[data-run="${CSS.escape(shown[next].id)}"]`)
      ?.focus();
  };

  return (
    <div
      className={styles.ticks}
      role="group"
      aria-label={summary}
      data-testid="routine-ticks"
      style={{ width: TICKS_WIDTH }}
    >
      {Array.from({ length: offset }, (_, index) => (
        <span
          key={`empty-${index}`}
          className={styles.tickSlot}
          style={{ transform: `translateX(${index * STEP}px)` }}
          aria-hidden="true"
        >
          <span className={styles.tick} data-status="empty" />
        </span>
      ))}
      <AnimatePresence initial={false}>
        {shown.map((run, index) => {
          const slot = offset + index;
          const Icon = statusIcon[run.status];
          const time = runTimeText(run.at, now, locale, labels);
          const duration = durationText(run.durationMs, locale);
          const isSelected = selectedRunId === run.id;
          return (
            <motion.span
              key={run.id}
              className={styles.tickSlot}
              initial={reduced ? { x: slot * STEP, opacity: 0 } : { x: (slot + 1) * STEP, opacity: 0 }}
              animate={{ x: slot * STEP, opacity: 1 }}
              exit={
                reduced
                  ? { opacity: 0, transition: { duration: 0 } }
                  : { x: (slot - 1) * STEP, opacity: 0, transition: slide }
              }
              transition={reduced ? { duration: 0 } : slide}
            >
              <Tooltip
                content={
                  <span className={styles.runTip}>
                    <span className={styles.runTipHead} data-status={run.status}>
                      <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                      {labels.statusLabels[run.status]}
                      <span className={styles.runTipMeta}>
                        {time}
                        {duration ? ` · ${duration}` : ""}
                      </span>
                    </span>
                    <span className={styles.runTipText}>{run.summary}</span>
                  </span>
                }
              >
                <button
                  type="button"
                  className={styles.tick}
                  data-status={run.status}
                  data-run={run.id}
                  data-selected={isSelected ? "true" : undefined}
                  data-testid={`routine-tick-${run.id}`}
                  aria-pressed={onSelectRun ? isSelected : undefined}
                  tabIndex={index === focusIndex ? 0 : -1}
                  aria-label={`${labels.statusLabels[run.status]}, ${time}${duration ? `, ${duration}` : ""}: ${run.summary}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setActive(run.id);
                    onSelectRun?.(run);
                  }}
                  onKeyDown={(event) => onKeyDown(event, run)}
                  onFocus={() => setActive(run.id)}
                />
              </Tooltip>
            </motion.span>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export { RunTicks as RoutineTicks };
