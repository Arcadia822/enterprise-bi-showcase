"use client";

import {
  forwardRef,
  useId,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, ChevronDown, Play, Square } from "lucide-react";
import { Button } from "../../button/button.tsx";
import { Switch } from "../../switch/switch.tsx";
import { Tooltip } from "../../tooltip/tooltip.tsx";
import { TextShimmer } from "../../text-shimmer/text-shimmer.tsx";
import { RunTicks } from "./routine-ticks.tsx";
import { RoutineDetails } from "./routine-details.tsx";
import type { NewRoutineDraft } from "./routine-composer.tsx";
import {
  AutoWidth,
  Collapse,
  ConnectorMark,
  DestinationMark,
  Fade,
  ModelMark,
  ease,
  statusIcon,
  type LiveState,
} from "./routine-ui.tsx";
import {
  accentOf,
  countdownText,
  describeSchedule,
  nextRunAfter,
  resolveDestinationLabel,
  resolveLabels,
  resolveModelMeta,
  resolveSourceLabel,
  runTimeText,
  type AgentRoutinesLabels,
  type AgentRoutinesLocale,
  type Routine,
  type RoutineDestinationOption,
  type RoutineModelOption,
  type RoutineRun,
  type RoutineSchedule,
  type RoutineSourceOption,
} from "./agent-routines-data.ts";
import styles from "./agent-routines.module.css";

export interface RoutineItemProps {
  routine: Routine;
  live: LiveState;
  now: number | null;
  reduced: boolean;
  locale?: AgentRoutinesLocale;
  labels?: AgentRoutinesLabels;
  open: boolean;
  streaming: boolean;
  stepMs: number;
  selectedRun?: RoutineRun | null;
  sourceCatalog?: readonly RoutineSourceOption[];
  destinationCatalog?: readonly RoutineDestinationOption[];
  modelCatalog?: readonly RoutineModelOption[];
  aiEnabled?: boolean;
  renderRunActions?: (routine: Routine, run: RoutineRun | null) => ReactNode;
  renderRunDetail?: (routine: Routine, run: RoutineRun) => ReactNode;
  onSelectRun?: (run: RoutineRun | null) => void;
  onOpenChange: (open: boolean) => void;
  onRun: () => void;
  onStop: () => void;
  onToggle: (enabled: boolean) => void;
  onScheduleChange: (schedule: RoutineSchedule) => void;
  onEditSave?: (draft: NewRoutineDraft) => void;
  onDelete?: () => void;
  onStreamDone: () => void;
  onNavigate: (direction: -1 | 1 | "first" | "last") => void;
}

const lastRunTimeText = (
  at: Parameters<typeof runTimeText>[0],
  now: number,
  locale: AgentRoutinesLocale,
  labels: AgentRoutinesLabels,
) => {
  const formatted = runTimeText(at, now, locale, labels);
  return locale === "en"
    ? formatted.replace(/^(Today|Yesterday)/, (word) => word.toLowerCase())
    : formatted;
};

function RunLabel({
  running,
  reduced,
  labels,
}: {
  running: boolean;
  reduced: boolean;
  labels: AgentRoutinesLabels;
}) {
  const fade = { duration: reduced ? 0 : 0.16, ease };
  return (
    <span className={styles.runStack}>
      <motion.span
        className={styles.runLayer}
        aria-hidden={running || undefined}
        initial={false}
        animate={{ opacity: running ? 0 : 1 }}
        transition={fade}
      >
        <Play size={14} strokeWidth={1.75} className={styles.playIcon} aria-hidden="true" />
        <span className={styles.runText}>{labels.runNow}</span>
      </motion.span>
      <motion.span
        className={styles.runLayer}
        aria-hidden={!running || undefined}
        initial={false}
        animate={{ opacity: running ? 1 : 0 }}
        transition={fade}
      >
        <Square size={12} strokeWidth={2} aria-hidden="true" />
        <span className={styles.runText}>{labels.stop}</span>
      </motion.span>
    </span>
  );
}

export const RoutineItem = forwardRef<HTMLButtonElement, RoutineItemProps>(function RoutineItem(
  {
    routine,
    live,
    now,
    reduced,
    locale = "en",
    labels: labelsProp,
    open,
    streaming,
    stepMs,
    selectedRun,
    sourceCatalog,
    destinationCatalog,
    modelCatalog,
    aiEnabled = true,
    renderRunActions,
    renderRunDetail,
    onSelectRun,
    onOpenChange,
    onRun,
    onStop,
    onToggle,
    onScheduleChange,
    onEditSave,
    onDelete,
    onStreamDone,
    onNavigate,
  },
  ref,
) {
  const labels = labelsProp ?? resolveLabels(locale);
  const detailsId = useId();
  const running = live.status === "running";
  const model = resolveModelMeta(routine.model, modelCatalog);
  const last = routine.history.at(-1);
  const LastIcon = last ? statusIcon[last.status] : null;
  const clock = now ?? Date.now();
  const progress = running ? Math.min(1, (live.step + 1) / Math.max(1, live.steps.length)) : 0;
  const sources = routine.sources.length > 3 ? routine.sources.slice(0, 2) : routine.sources;
  const hidden = routine.sources.slice(sources.length);
  const destinationLabel = resolveDestinationLabel(routine.destination, destinationCatalog);
  const sourceNames = routine.sources.map((id) => resolveSourceLabel(id, sourceCatalog));

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const direction =
      event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowUp"
          ? -1
          : event.key === "Home"
            ? "first"
            : event.key === "End"
              ? "last"
              : null;
    if (direction === null) return;
    event.preventDefault();
    onNavigate(direction);
  };

  const onHeadClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-row-control]") || target.closest("button")) return;
    if (window.getSelection()?.toString()) return;
    onOpenChange(!open);
  };

  const status = running ? "running" : routine.enabled ? "next" : "paused";
  const scheduleDesc = describeSchedule(routine.schedule, locale, labels);

  return (
    <div
      className={styles.itemInner}
      data-testid={`routine-item-${routine.id}`}
      data-open={open || undefined}
      data-enabled={routine.enabled || undefined}
      data-running={running || undefined}
      style={{ "--routine-accent": `var(--series-${accentOf(routine)})` } as CSSProperties}
    >
      <div className={styles.head} onClick={onHeadClick}>
        <div className={styles.line}>
          <h3 className={styles.nameHeading}>
            <button
              ref={ref}
              type="button"
              className={styles.name}
              data-testid={`routine-toggle-open-${routine.id}`}
              aria-expanded={open}
              aria-controls={open ? detailsId : undefined}
              onClick={() => onOpenChange(!open)}
              onKeyDown={onKeyDown}
            >
              <span className={styles.nameText}>{routine.name}</span>
              <ChevronDown
                size={14}
                strokeWidth={1.75}
                className={styles.chevron}
                aria-hidden="true"
              />
            </button>
          </h3>
          <div className={styles.controls} data-row-control>
            <span className={styles.runSlot}>
              <Button
                size="sm"
                variant="ghost"
                data-testid={`routine-run-${routine.id}`}
                className={styles.runButton}
                onClick={running ? onStop : onRun}
                aria-label={running ? `${labels.stop} ${routine.name}` : `${labels.runNow} ${routine.name}`}
              >
                <RunLabel running={running} reduced={reduced} labels={labels} />
              </Button>
            </span>
            <Switch
              className={styles.switch}
              checked={routine.enabled}
              onCheckedChange={onToggle}
              aria-label={`${routine.name} ${labels.schedule}`}
            />
          </div>
        </div>

        <div className={styles.line}>
          <p className={styles.when}>
            <AutoWidth reduced={reduced} className={styles.scheduleText}>
              <Fade swapKey={scheduleDesc} reduced={reduced}>
                {scheduleDesc}
              </Fade>
            </AutoWidth>
            <span className={styles.dot} aria-hidden="true">
              ·
            </span>
            <span className={styles.statusSlot}>
              <Fade swapKey={status} reduced={reduced} className={styles.statusPhase}>
                {status === "running" ? (
                  <>
                    <TextShimmer className={styles.runningWord}>{labels.running}</TextShimmer>
                    <span className={styles.dot} aria-hidden="true">
                      ·
                    </span>
                    <span className={styles.stepSlot}>
                      <Fade swapKey={`step-${live.step}`} reduced={reduced} className={styles.stepText}>
                        {live.steps[live.step] ?? labels.starting}
                      </Fade>
                    </span>
                  </>
                ) : status === "paused" ? (
                  labels.paused
                ) : now === null ? (
                  labels.nextRunSoon
                ) : (
                  <span>
                    {labels.nextRunIn(
                      countdownText(nextRunAfter(routine.schedule, now) - now, locale),
                    )}
                  </span>
                )}
              </Fade>
            </span>
          </p>
          <p className={styles.lastRun}>
            <Fade swapKey={last?.id ?? "none"} reduced={reduced} className={styles.lastRunPhase}>
              {last && LastIcon ? (
                <>
                  <LastIcon
                    size={14}
                    strokeWidth={1.75}
                    className={styles.statusIcon}
                    data-status={last.status}
                    aria-hidden="true"
                  />
                  <span className={styles.srOnly}>{labels.statusLabels[last.status]}, </span>
                  <span>{labels.lastRun(lastRunTimeText(last.at, clock, locale, labels))}</span>
                </>
              ) : (
                <span>{labels.noRunsYet}</span>
              )}
            </Fade>
          </p>
        </div>

        <div className={styles.line}>
          <div className={styles.meta}>
            <span className={styles.srOnly}>
              {sourceNames.join(", ") || labels.sourcesLabel} → {destinationLabel}
              {aiEnabled ? ` · ${model.name}` : ""}
            </span>
            <span className={styles.sources} aria-hidden="true">
              {sources.map((id) => {
                const label = resolveSourceLabel(id, sourceCatalog);
                return (
                  <Tooltip key={id} content={label}>
                    <span className={styles.sourcePill}>
                      <ConnectorMark id={id} size={13} sourceCatalog={sourceCatalog} />
                      <span>{label}</span>
                    </span>
                  </Tooltip>
                );
              })}
              {hidden.length ? (
                <Tooltip
                  content={hidden.map((id) => resolveSourceLabel(id, sourceCatalog)).join(", ")}
                >
                  <span className={styles.more}>+{hidden.length}</span>
                </Tooltip>
              ) : null}
            </span>
            <ArrowRight size={12} strokeWidth={1.75} className={styles.metaArrow} aria-hidden="true" />
            <Tooltip content={destinationLabel}>
              <span className={styles.destination} aria-hidden="true">
                <DestinationMark destination={routine.destination} size={12} />
                <span className={styles.destinationText}>{destinationLabel}</span>
              </span>
            </Tooltip>
            {aiEnabled ? (
              <>
                <span className={styles.metaDivider} aria-hidden="true" />
                <Tooltip content={model.name}>
                  <span className={styles.sourcePill} aria-hidden="true">
                    <ModelMark id={routine.model} size={13} modelOptions={modelCatalog} />
                    <span className={styles.modelLabel}>{model.short}</span>
                  </span>
                </Tooltip>
              </>
            ) : null}
          </div>
          <div className={styles.ticksSlot} data-row-control>
            <RunTicks
              runs={routine.history}
              now={clock}
              reduced={reduced}
              routineName={routine.name}
              locale={locale}
              labels={labels}
              selectedRunId={selectedRun?.id ?? null}
              onSelectRun={(run) => {
                if (!open) onOpenChange(true);
                onSelectRun?.(run);
              }}
            />
          </div>
        </div>

        <AnimatePresence>
          {running ? (
            <motion.span
              key="progress"
              className={styles.progress}
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.16 } }}
              exit={{
                opacity: 0,
                transition: { duration: reduced ? 0 : 0.24, delay: reduced ? 0 : 0.12, ease },
              }}
            >
              <motion.span
                className={styles.progressFill}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: progress }}
                transition={reduced ? { duration: 0 } : { duration: stepMs / 1000, ease: "linear" }}
              />
            </motion.span>
          ) : null}
        </AnimatePresence>
      </div>

      <Collapse open={open} reduced={reduced} id={detailsId}>
        <RoutineDetails
          routine={routine}
          live={live}
          now={clock}
          reduced={reduced}
          locale={locale}
          labels={labels}
          streaming={streaming}
          selectedRun={selectedRun}
          sourceCatalog={sourceCatalog}
          destinationCatalog={destinationCatalog}
          modelCatalog={modelCatalog}
          aiEnabled={aiEnabled}
          renderRunActions={renderRunActions}
          renderRunDetail={renderRunDetail}
          onSelectRun={onSelectRun}
          onStreamDone={onStreamDone}
          onScheduleChange={onScheduleChange}
          onEditSave={onEditSave}
          onDelete={onDelete}
        />
      </Collapse>
    </div>
  );
});
