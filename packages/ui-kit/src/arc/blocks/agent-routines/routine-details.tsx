"use client";

import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CircleAlert, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "../../button/button.tsx";
import { TextShimmer } from "../../text-shimmer/text-shimmer.tsx";
import { RoutineComposer, type NewRoutineDraft } from "./routine-composer.tsx";
import { RoutineReport } from "./routine-report.tsx";
import { ScheduleEditor } from "./routine-schedule.tsx";
import { DestinationMark, Fade, ease, statusIcon, type LiveState } from "./routine-ui.tsx";
import {
  durationText,
  resolveDestinationLabel,
  resolveLabels,
  resolveModelMeta,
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

export interface RoutineDetailsProps {
  routine: Routine;
  live: LiveState;
  now: number;
  reduced: boolean;
  locale?: AgentRoutinesLocale;
  labels?: AgentRoutinesLabels;
  streaming: boolean;
  selectedRun?: RoutineRun | null;
  sourceCatalog?: readonly RoutineSourceOption[];
  destinationCatalog?: readonly RoutineDestinationOption[];
  modelCatalog?: readonly RoutineModelOption[];
  aiEnabled?: boolean;
  renderRunActions?: (routine: Routine, run: RoutineRun | null) => ReactNode;
  renderRunDetail?: (routine: Routine, run: RoutineRun) => ReactNode;
  onSelectRun?: (run: RoutineRun | null) => void;
  onStreamDone: () => void;
  onScheduleChange: (schedule: RoutineSchedule) => void;
  onEditSave?: (draft: NewRoutineDraft) => void;
  onDelete?: () => void;
}

export function RoutineDetails({
  routine,
  live,
  now,
  reduced,
  locale = "en",
  labels: labelsProp,
  streaming,
  selectedRun,
  sourceCatalog,
  destinationCatalog,
  modelCatalog,
  aiEnabled = true,
  renderRunActions,
  renderRunDetail,
  onSelectRun,
  onStreamDone,
  onScheduleChange,
  onEditSave,
  onDelete,
}: RoutineDetailsProps) {
  const labels = labelsProp ?? resolveLabels(locale);
  const id = useId();
  const [editing, setEditing] = useState(false);

  const running = live.status === "running";
  const latestRun = routine.history.at(-1) ?? null;
  const activeRun = !running && selectedRun ? selectedRun : latestRun;
  const isHistorical = Boolean(!running && selectedRun && latestRun && selectedRun.id !== latestRun.id);

  const activeReport = activeRun?.report ?? (!isHistorical ? routine.report : undefined);
  const failed = !running && (isHistorical ? activeRun?.status === "failed" : live.status === "failed" || activeRun?.status === "failed");
  const bodyKey = running
    ? "running"
    : failed
      ? "failed"
      : activeRun && renderRunDetail
        ? `custom-${activeRun.id}`
        : activeReport
          ? `report-${activeRun?.id ?? "latest"}`
          : "empty";
  const total = Math.max(1, live.steps.length);
  const ActiveIcon = activeRun ? statusIcon[activeRun.status] : null;
  const failedStep = !isHistorical && live.status === "failed" ? live.steps[live.step] : undefined;
  const modelMeta = resolveModelMeta(activeRun?.model || routine.model, modelCatalog);
  const destLabel = resolveDestinationLabel(routine.destination, destinationCatalog);

  return (
    <div className={styles.details} data-testid={`routine-details-${routine.id}`}>
      <section className={styles.section} aria-labelledby={`${id}-latest`}>
        <div className={styles.sectionHead}>
          <div className={styles.sectionHeadLeft}>
            <h4 id={`${id}-latest`} className={styles.sectionTitle}>
              {isHistorical ? labels.historicalRun : labels.latestRun}
            </h4>
            {isHistorical && onSelectRun ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-testid="routine-back-to-latest"
                onClick={() => onSelectRun(null)}
              >
                <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>{labels.backToLatest}</span>
              </Button>
            ) : null}
          </div>
          <div className={styles.metaSlot}>
            <Fade
              swapKey={running ? "running" : (activeRun?.id ?? "none")}
              reduced={reduced}
              className={styles.runMeta}
            >
              {running ? (
                <span className={styles.nums}>{labels.stepOf(live.step + 1, total)}</span>
              ) : activeRun && ActiveIcon ? (
                <>
                  <ActiveIcon
                    size={14}
                    strokeWidth={1.75}
                    className={styles.statusIcon}
                    data-status={activeRun.status}
                    aria-hidden="true"
                  />
                  <span className={styles.runMetaLabel}>
                    {labels.statusLabels[activeRun.status]}
                  </span>
                  <span>{runTimeText(activeRun.at, now, locale, labels)}</span>
                  {activeRun.durationMs != null ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className={styles.nums}>
                        {durationText(activeRun.durationMs, locale)}
                      </span>
                    </>
                  ) : null}
                  {aiEnabled ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{modelMeta.name}</span>
                    </>
                  ) : null}
                </>
              ) : (
                <span>{labels.noRunsYet}</span>
              )}
            </Fade>
            {!running && renderRunActions ? (
              <div className={styles.sectionActions}>{renderRunActions(routine, activeRun)}</div>
            ) : null}
          </div>
        </div>
        <div className={styles.latestBody}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={bodyKey}
              className={styles.latestPhase}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: reduced ? 0.12 : 0.16, ease } }}
              exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.1, ease } }}
            >
              {bodyKey === "running" ? (
                <ol className={styles.steps} aria-label={labels.running}>
                  {live.steps.map((step, index) => {
                    const state =
                      index < live.step ? "done" : index === live.step ? "active" : "pending";
                    return (
                      <li
                        key={step}
                        className={styles.step}
                        data-state={state}
                        aria-current={state === "active" ? "step" : undefined}
                      >
                        <span className={styles.stepIcon} aria-hidden="true">
                          {state === "done" ? (
                            <Check size={14} strokeWidth={2} />
                          ) : (
                            <span className={styles.stepDot} />
                          )}
                        </span>
                        <TextShimmer active={state === "active"}>{step}</TextShimmer>
                      </li>
                    );
                  })}
                </ol>
              ) : bodyKey === "failed" ? (
                <div className={styles.errorNote} role="alert">
                  <CircleAlert
                    size={14}
                    strokeWidth={1.75}
                    className={styles.statusIcon}
                    data-status="failed"
                    aria-hidden="true"
                  />
                  <div>
                    <p className={styles.errorTitle}>
                      {failedStep ? labels.failedStepTitle(failedStep) : labels.failedTitle}
                    </p>
                    <p className={styles.errorText}>
                      {activeRun?.error ?? live.error ?? activeRun?.summary ?? ""}{" "}
                      {labels.failedRetryHint}
                    </p>
                  </div>
                </div>
              ) : activeRun && renderRunDetail ? (
                renderRunDetail(routine, activeRun)
              ) : activeReport ? (
                <>
                  <RoutineReport
                    report={activeReport}
                    streaming={!isHistorical && !reduced && streaming}
                    streamKey={live.streamKey}
                    onDone={onStreamDone}
                  />
                  <p className={styles.postedTo}>
                    <DestinationMark destination={routine.destination} size={12} />
                    {activeRun?.status === "skipped" ? (
                      labels.nothingPosted
                    ) : routine.destination === "Direct message" ? (
                      labels.directMessageSent
                    ) : (
                      <>
                        {labels.postedToPrefix}{" "}
                        <span className={styles.reportToken}>{destLabel}</span>
                      </>
                    )}
                  </p>
                </>
              ) : (
                <p className={styles.emptyNote}>{labels.emptyRunNote}</p>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      {editing && onEditSave ? (
        <section className={styles.section} aria-label={labels.edit}>
          <RoutineComposer
            reduced={reduced}
            locale={locale}
            labels={labels}
            submitLabel={labels.saveChanges}
            sourceCatalog={sourceCatalog}
            destinationCatalog={destinationCatalog}
            modelCatalog={modelCatalog}
            aiEnabled={aiEnabled}
            initialDraft={{
              name: routine.name,
              instruction: routine.instruction,
              schedule: routine.schedule,
              sources: routine.sources,
              destination: routine.destination,
              model: routine.model,
            }}
            onCreate={(draft) => {
              setEditing(false);
              onEditSave(draft);
            }}
            onCancel={() => setEditing(false)}
          />
        </section>
      ) : (
        <>
          <section className={styles.section} aria-labelledby={`${id}-instructions`}>
            <div className={styles.sectionHead}>
              <h4 id={`${id}-instructions`} className={styles.sectionTitle}>
                {labels.instructions}
              </h4>
              <div className={styles.sectionActions}>
                {onEditSave ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid={`routine-edit-${routine.id}`}
                    onClick={() => setEditing(true)}
                  >
                    <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span>{labels.edit}</span>
                  </Button>
                ) : null}
                {onDelete ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid={`routine-delete-${routine.id}`}
                    className={styles.dangerText}
                    onClick={onDelete}
                  >
                    <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span>{labels.deleteRoutine}</span>
                  </Button>
                ) : null}
              </div>
            </div>
            <p className={styles.instruction}>{routine.instruction}</p>
          </section>

          <section className={styles.section} aria-labelledby={`${id}-schedule`}>
            <h4 id={`${id}-schedule`} className={styles.sectionTitle}>
              {labels.schedule}
            </h4>
            <ScheduleEditor
              idPrefix={id}
              value={routine.schedule}
              locale={locale}
              labels={labels}
              onChange={onScheduleChange}
              label={`${routine.name} ${labels.schedule}`}
            />
          </section>
        </>
      )}
    </div>
  );
}
