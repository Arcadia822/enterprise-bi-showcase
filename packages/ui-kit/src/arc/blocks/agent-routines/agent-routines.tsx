"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotionConfig } from "motion/react";
import { CalendarClock, Plus } from "lucide-react";
import { Button } from "../../button/button.tsx";
import { RoutineItem } from "./routine-item.tsx";
import { RoutineComposer, type NewRoutineDraft } from "./routine-composer.tsx";
import { Collapse, ease, idleState, smooth, type LiveState } from "./routine-ui.tsx";
import {
  createSampleRoutines,
  demoNow,
  describeSchedule,
  nextRunAfter,
  resolveLabels,
  scriptedRun,
  type AgentRoutinesLabels,
  type AgentRoutinesLocale,
  type Routine,
  type RoutineDestinationOption,
  type RoutineModelOption,
  type RoutineRun,
  type RoutineRunResult,
  type RoutineSchedule,
  type RoutineSourceOption,
} from "./agent-routines-data.ts";
import styles from "./agent-routines.module.css";

export type {
  AgentRoutinesLabels,
  AgentRoutinesLocale,
  ConnectorId,
  Routine,
  RoutineDestinationOption,
  RoutineFrequency,
  RoutineModelId,
  RoutineModelOption,
  RoutineRun,
  RoutineRunResult,
  RoutineSchedule,
  RoutineSourceOption,
  RunStatus,
} from "./agent-routines-data.ts";
export type { NewRoutineDraft } from "./routine-composer.tsx";
export { RoutineTicks, RunTicks, TICK_COUNT, TICKS_WIDTH, type RunTicksProps } from "./routine-ticks.tsx";
export { RoutineComposer, type RoutineComposerProps } from "./routine-composer.tsx";
export { RoutineScheduleEditor, ScheduleEditor, type ScheduleEditorProps } from "./routine-schedule.tsx";
export { RoutineReport, type RoutineReportProps } from "./routine-report.tsx";

export interface AgentRoutinesProps {
  routines?: Routine[];
  onRun?: (routine: Routine) => Promise<RoutineRunResult> | RoutineRunResult | void;
  onToggle?: (id: string, enabled: boolean) => void;
  onSave?: (routine: Routine, meta: { created: boolean }) => void;
  onDelete?: (routine: Routine) => void;
  onSelectRun?: (routine: Routine, run: RoutineRun | null) => void;
  selectedRunByRoutineId?: Readonly<Record<string, string | null | undefined>>;
  now?: number | Date;
  defaultOpenId?: string | null;
  openId?: string | null;
  onOpenIdChange?: (id: string | null) => void;
  title?: string;
  locale?: AgentRoutinesLocale;
  labels?: Partial<AgentRoutinesLabels>;
  sourceCatalog?: readonly RoutineSourceOption[];
  destinationCatalog?: readonly RoutineDestinationOption[];
  modelCatalog?: readonly RoutineModelOption[];
  /** Enable AI model selector/badges & Sparkles icons. Set false for zero-residue no-AI deployments. Default true. */
  aiEnabled?: boolean;
  renderRunActions?: (routine: Routine, run: RoutineRun | null) => ReactNode;
  renderRunDetail?: (routine: Routine, run: RoutineRun) => ReactNode;
  autoRunOnDue?: boolean;
  fullWidth?: boolean;
  className?: string;
}

const STEP_MS = 480;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(new DOMException("Stopped", "AbortError"));
      },
      { once: true },
    );
  });

const isPromise = <T,>(value: unknown): value is Promise<T> =>
  typeof (value as Promise<T> | undefined)?.then === "function";

function useClock(mode: "demo" | "live", controlled?: number) {
  const [now, setNow] = useState<number | null>(
    () => controlled ?? (mode === "demo" ? demoNow() : Date.now()),
  );
  useEffect(() => {
    if (controlled !== undefined) return;
    const origin = mode === "demo" ? demoNow() : 0;
    const started = Date.now();
    const read = () => (mode === "demo" ? origin + (Date.now() - started) : Date.now());
    const timer = window.setInterval(() => setNow(read()), 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [mode, controlled]);
  return controlled ?? now;
}

export function AgentRoutines({
  routines: routinesProp,
  onRun,
  onToggle,
  onSave,
  onDelete,
  onSelectRun,
  selectedRunByRoutineId,
  now: nowProp,
  defaultOpenId = null,
  openId: openIdProp,
  onOpenIdChange,
  title,
  locale = "en",
  labels: labelsOverrides,
  sourceCatalog,
  destinationCatalog,
  modelCatalog,
  aiEnabled = true,
  renderRunActions,
  renderRunDetail,
  autoRunOnDue = false,
  fullWidth = false,
  className,
}: AgentRoutinesProps) {
  const reduced = Boolean(useReducedMotionConfig());
  const labels = resolveLabels(locale, labelsOverrides, { aiEnabled });
  const resolvedTitle = title ?? labels.title;
  const composerId = useId();

  const [routines, setRoutines] = useState<Routine[]>(() => routinesProp ?? createSampleRoutines());
  const [sourceProp, setSourceProp] = useState(routinesProp);
  if (routinesProp !== sourceProp) {
    setSourceProp(routinesProp);
    if (routinesProp) setRoutines(routinesProp);
  }
  const now = useClock(
    routinesProp ? "live" : "demo",
    nowProp === undefined ? undefined : nowProp instanceof Date ? nowProp.getTime() : nowProp,
  );

  const [live, setLive] = useState<Record<string, LiveState>>({});
  const [streaming, setStreaming] = useState<Record<string, boolean>>({});
  const [uncontrolledOpenId, setUncontrolledOpenId] = useState<string | null>(defaultOpenId);
  const openId = openIdProp !== undefined ? openIdProp : uncontrolledOpenId;
  const setOpenId = useCallback(
    (next: string | null) => {
      if (openIdProp === undefined) setUncontrolledOpenId(next);
      onOpenIdChange?.(next);
    },
    [onOpenIdChange, openIdProp],
  );

  const [internalSelectedRuns, setInternalSelectedRuns] = useState<Record<string, string | null>>({});
  const [composerOpen, setComposerOpen] = useState(false);
  const [message, setMessage] = useState("");

  const nameRefs = useRef(new Map<string, HTMLButtonElement>());
  const newButton = useRef<HTMLButtonElement>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const routinesRef = useRef(routines);
  const liveRef = useRef(live);
  const openRef = useRef(openId);
  const clockRef = useRef(now);
  useEffect(() => {
    routinesRef.current = routines;
    liveRef.current = live;
    openRef.current = openId;
    clockRef.current = now;
  });

  const enabledCount = routines.filter((routine) => routine.enabled).length;

  const setLiveFor = useCallback((id: string, patch: Partial<LiveState>) => {
    setLive((current) => ({ ...current, [id]: { ...(current[id] ?? idleState), ...patch } }));
  }, []);

  const updateRoutine = useCallback(
    (id: string, patch: Partial<Routine> | ((routine: Routine) => Partial<Routine>)) => {
      setRoutines((current) =>
        current.map((routine) =>
          routine.id === id
            ? { ...routine, ...(typeof patch === "function" ? patch(routine) : patch) }
            : routine,
        ),
      );
    },
    [],
  );

  const startRun = useCallback(
    async (id: string, trigger: "manual" | "schedule") => {
      const routine = routinesRef.current.find((item) => item.id === id);
      if (!routine || controllers.current.has(id)) return;
      const attempts = liveRef.current[id]?.attempts ?? 0;
      const steps = routine.steps?.length ? routine.steps : labels.defaultSteps(routine.destination);
      const controller = new AbortController();
      controllers.current.set(id, controller);
      const startedAt = clockRef.current ?? Date.now();
      const realStart = Date.now();
      setLiveFor(id, {
        status: "running",
        step: 0,
        steps,
        error: undefined,
        attempts: attempts + 1,
      });
      setStreaming((current) => ({ ...current, [id]: false }));
      setInternalSelectedRuns((current) => ({ ...current, [id]: null }));

      const returned = onRun?.(routine);
      const external = returned && typeof returned === "object" ? returned : null;
      const simulated = external ? null : scriptedRun(routine, attempts, startedAt);
      setMessage(`${routine.name} (${trigger})`);

      const finish = (run: RoutineRun, report: string | undefined, error?: string) => {
        controllers.current.delete(id);
        updateRoutine(id, (current) => ({
          history: current.history.some((h) => h.id === run.id)
            ? current.history
            : [...current.history, run],
          report: report ?? run.report ?? current.report,
        }));
        if (run.status === "failed") {
          setLiveFor(id, { status: "failed", error });
          setMessage(`${routine.name}: ${error ?? run.summary}`);
          return;
        }
        setLiveFor(id, {
          status: "idle",
          error: undefined,
          streamKey: (liveRef.current[id]?.streamKey ?? 0) + 1,
        });
        if ((report ?? run.report) && openRef.current === id) {
          setStreaming((current) => ({ ...current, [id]: true }));
        }
        setMessage(`${routine.name}: ${run.summary}`);
      };

      try {
        if (external) {
          const resultPromise = isPromise<RoutineRunResult>(external)
            ? external
            : Promise.resolve(external as RoutineRunResult);
          const stepController = new AbortController();
          const onOuterAbort = () => stepController.abort();
          controller.signal.addEventListener("abort", onOuterAbort, { once: true });
          const stepAdvance = (async () => {
            for (let step = 0; step < steps.length - 1; step += 1) {
              if (stepController.signal.aborted) break;
              setLiveFor(id, { step });
              try {
                await sleep(STEP_MS, stepController.signal);
              } catch {
                break;
              }
            }
            if (!stepController.signal.aborted) {
              setLiveFor(id, { step: steps.length - 1 });
            }
          })();
          let result: RoutineRunResult;
          try {
            result = await resultPromise;
          } finally {
            stepController.abort();
            controller.signal.removeEventListener("abort", onOuterAbort);
            await stepAdvance.catch(() => undefined);
          }
          if (controller.signal.aborted) return;
          finish(
            result.run,
            result.report,
            result.run.status === "failed" ? (result.run.error ?? result.run.summary) : undefined,
          );
          return;
        }

        for (let step = 0; step < steps.length; step += 1) {
          setLiveFor(id, { step });
          if (simulated?.failAt === step) {
            await sleep(STEP_MS, controller.signal);
            finish(
              {
                id: `${id}-${Date.now()}`,
                status: "failed",
                at: startedAt,
                durationMs: Date.now() - realStart,
                summary: simulated.summary,
                error: simulated.error,
              },
              undefined,
              simulated.error,
            );
            return;
          }
          await sleep(STEP_MS, controller.signal);
        }
        if (!simulated) return;
        finish(
          {
            id: `${id}-${Date.now()}`,
            status: simulated.status,
            at: startedAt,
            durationMs: Date.now() - realStart,
            summary: simulated.summary,
            report: simulated.report,
          },
          simulated.report,
        );
      } catch (error) {
        if ((error as DOMException)?.name === "AbortError") return;
        const text = error instanceof Error ? error.message : labels.failedTitle;
        finish(
          {
            id: `${id}-${Date.now()}`,
            status: "failed",
            at: startedAt,
            durationMs: Date.now() - realStart,
            summary: text,
            error: text,
          },
          undefined,
          text,
        );
      }
    },
    [labels, onRun, setLiveFor, updateRoutine],
  );

  const stopRun = useCallback(
    (id: string) => {
      controllers.current.get(id)?.abort();
      controllers.current.delete(id);
      setLiveFor(id, { status: "idle" });
      const routine = routinesRef.current.find((item) => item.id === id);
      if (routine) setMessage(`${routine.name}: ${labels.stop}`);
    },
    [labels.stop, setLiveFor],
  );

  useEffect(() => {
    const running = controllers.current;
    return () => {
      running.forEach((controller) => controller.abort());
    };
  }, []);

  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (!autoRunOnDue || now === null) return;
    const previous = lastTick.current;
    lastTick.current = now;
    if (previous === null || now - previous > 5 * 60_000 || now <= previous) return;
    routinesRef.current.forEach((routine) => {
      if (routine.enabled && nextRunAfter(routine.schedule, previous) <= now) {
        void startRun(routine.id, "schedule");
      }
    });
  }, [autoRunOnDue, now, startRun]);

  const navigate = (from: string, direction: -1 | 1 | "first" | "last") => {
    const index = routines.findIndex((routine) => routine.id === from);
    const target =
      direction === "first"
        ? 0
        : direction === "last"
          ? routines.length - 1
          : Math.min(routines.length - 1, Math.max(0, index + direction));
    const id = routines[target]?.id;
    if (id) nameRefs.current.get(id)?.focus();
  };

  const toggle = (routine: Routine, enabled: boolean) => {
    const prev = routinesRef.current;
    updateRoutine(routine.id, { enabled });
    const res = onToggle?.(routine.id, enabled);
    if (isPromise<void>(res)) {
      res.catch(() => {
        setRoutines(prev);
      });
    }
    setMessage(
      enabled
        ? `${routine.name}: ${describeSchedule(routine.schedule, locale, labels)}`
        : `${routine.name}: ${labels.paused}`,
    );
  };

  const changeSchedule = (routine: Routine, schedule: RoutineSchedule) => {
    const prev = routinesRef.current;
    updateRoutine(routine.id, { schedule });
    const res = onSave?.({ ...routine, schedule }, { created: false });
    if (isPromise<void>(res)) {
      res.catch(() => {
        setRoutines(prev);
      });
    }
    setMessage(`${routine.name}: ${describeSchedule(schedule, locale, labels)}`);
  };

  const saveEdit = (routine: Routine, draft: NewRoutineDraft) => {
    const prev = routinesRef.current;
    const updated: Routine = {
      ...routine,
      name: draft.name,
      instruction: draft.instruction,
      schedule: draft.schedule,
      sources: draft.sources,
      destination: draft.destination,
      model: draft.model,
    };
    updateRoutine(routine.id, updated);
    const res = onSave?.(updated, { created: false });
    if (isPromise<void>(res)) {
      res.catch(() => {
        setRoutines(prev);
      });
    }
    setMessage(`${updated.name}: ${labels.saveChanges}`);
  };

  const create = (draft: NewRoutineDraft) => {
    const prev = routinesRef.current;
    let routineId = `rtn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    for (let n = 2; routines.some((routine) => routine.id === routineId); n += 1) {
      routineId = `rtn_${Date.now().toString(36)}_${n}`;
    }
    const routine: Routine = {
      id: routineId,
      ...draft,
      enabled: true,
      history: [],
      steps: labels.defaultSteps(draft.destination),
      accent: ((routines.length % 4) + 1) as Routine["accent"],
    };
    setRoutines((current) => [routine, ...current]);
    setComposerOpen(false);
    const res = onSave?.(routine, { created: true });
    if (isPromise<void>(res)) {
      res.catch(() => {
        setRoutines(prev);
      });
    }
    setMessage(`${routine.name}: ${describeSchedule(routine.schedule, locale, labels)}`);
    window.setTimeout(() => nameRefs.current.get(routine.id)?.focus({ preventScroll: true }), 80);
  };

  const closeComposer = () => {
    setComposerOpen(false);
    newButton.current?.focus({ preventScroll: true });
  };

  return (
    <section
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-full-width={fullWidth ? "true" : undefined}
      data-testid="agent-routines-block"
      aria-label={resolvedTitle}
    >
      <header className={styles.header}>
        <div className={styles.headerText}>
          <h2 className={styles.title}>{resolvedTitle}</h2>
          <p className={styles.subtitle}>
            {routines.length
              ? labels.subtitleActive(enabledCount, routines.length)
              : labels.subtitleEmpty}
          </p>
        </div>
        <Button
          ref={newButton}
          size="sm"
          variant="secondary"
          data-testid="agent-routines-new-btn"
          className={styles.newButton}
          aria-expanded={composerOpen}
          aria-controls={composerOpen ? composerId : undefined}
          onClick={() => setComposerOpen((open) => !open)}
        >
          <Plus size={14} strokeWidth={1.75} className={styles.plusIcon} aria-hidden="true" />
          {labels.newRoutine}
        </Button>
      </header>

      <Collapse open={composerOpen} reduced={reduced} id={composerId}>
        <div className={styles.composerWrap}>
          <RoutineComposer
            reduced={reduced}
            locale={locale}
            labels={labels}
            sourceCatalog={sourceCatalog}
            destinationCatalog={destinationCatalog}
            modelCatalog={modelCatalog}
            aiEnabled={aiEnabled}
            onCreate={create}
            onCancel={closeComposer}
          />
        </div>
      </Collapse>

      {routines.length ? (
        <ul className={styles.list} aria-label={resolvedTitle}>
          <AnimatePresence initial={false}>
            {routines.map((routine) => {
              const controlledSelectedId = selectedRunByRoutineId?.[routine.id];
              const selectedRunId =
                controlledSelectedId !== undefined
                  ? controlledSelectedId
                  : (internalSelectedRuns[routine.id] ?? null);
              const selectedRun = selectedRunId
                ? (routine.history.find((run) => run.id === selectedRunId) ?? null)
                : null;
              return (
                <motion.li
                  key={routine.id}
                  className={styles.item}
                  data-open={openId === routine.id || undefined}
                  initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={
                    reduced
                      ? { duration: 0.12 }
                      : { height: smooth, opacity: { duration: 0.2, ease } }
                  }
                >
                  <RoutineItem
                    ref={(node) => {
                      if (node) nameRefs.current.set(routine.id, node);
                      else nameRefs.current.delete(routine.id);
                    }}
                    routine={routine}
                    live={live[routine.id] ?? idleState}
                    now={now}
                    reduced={reduced}
                    locale={locale}
                    labels={labels}
                    stepMs={STEP_MS}
                    open={openId === routine.id}
                    streaming={Boolean(streaming[routine.id])}
                    selectedRun={selectedRun}
                    sourceCatalog={sourceCatalog}
                    destinationCatalog={destinationCatalog}
                    modelCatalog={modelCatalog}
                    aiEnabled={aiEnabled}
                    renderRunActions={renderRunActions}
                    renderRunDetail={renderRunDetail}
                    onSelectRun={(run) => {
                      setInternalSelectedRuns((current) => ({
                        ...current,
                        [routine.id]: run?.id ?? null,
                      }));
                      onSelectRun?.(routine, run);
                    }}
                    onOpenChange={(open) => setOpenId(open ? routine.id : null)}
                    onRun={() => void startRun(routine.id, "manual")}
                    onStop={() => stopRun(routine.id)}
                    onToggle={(enabled) => toggle(routine, enabled)}
                    onScheduleChange={(schedule) => changeSchedule(routine, schedule)}
                    onEditSave={onSave ? (draft) => saveEdit(routine, draft) : undefined}
                    onDelete={
                      onDelete
                        ? () => {
                            const prev = routinesRef.current;
                            const prevOpenId = openId;
                            setRoutines((current) => current.filter((item) => item.id !== routine.id));
                            if (openId === routine.id) setOpenId(null);
                            const res = onDelete(routine);
                            if (isPromise<void>(res)) {
                              res.catch(() => {
                                setRoutines(prev);
                                if (prevOpenId === routine.id) setOpenId(prevOpenId);
                              });
                            }
                          }
                        : undefined
                    }
                    onStreamDone={() => setStreaming((current) => ({ ...current, [routine.id]: false }))}
                    onNavigate={(direction) => navigate(routine.id, direction)}
                  />
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      ) : (
        <div className={styles.empty} data-testid="agent-routines-empty">
          <CalendarClock size={20} strokeWidth={1.75} className={styles.emptyIcon} aria-hidden="true" />
          <p className={styles.emptyTitle}>{labels.emptyTitle}</p>
          <p className={styles.emptyText}>{labels.emptyText}</p>
        </div>
      )}

      <p className={styles.srOnly} role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}

export default AgentRoutines;
