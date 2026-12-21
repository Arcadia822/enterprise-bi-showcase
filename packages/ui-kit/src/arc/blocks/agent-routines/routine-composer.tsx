"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Clock } from "lucide-react";
import { Button } from "../../button/button.tsx";
import { Input } from "../../input/input.tsx";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "../../popover/popover.tsx";
import { TextShimmer } from "../../text-shimmer/text-shimmer.tsx";
import { ScheduleEditor } from "./routine-schedule.tsx";
import { AutoWidth, ConnectorMark, DestinationMark, Fade, ModelMark } from "./routine-ui.tsx";
import {
  connectorOrder,
  describeSchedule,
  destinationOptions,
  modelOrder,
  parseRoutineSentence,
  resolveDestinationLabel,
  resolveLabels,
  resolveModelMeta,
  resolveSourceLabel,
  type AgentRoutinesLabels,
  type AgentRoutinesLocale,
  type ConnectorId,
  type ParsedRoutine,
  type RoutineDestinationOption,
  type RoutineModelId,
  type RoutineModelOption,
  type RoutineSchedule,
  type RoutineSourceOption,
} from "./agent-routines-data.ts";
import styles from "./agent-routines.module.css";

export interface NewRoutineDraft {
  name: string;
  instruction: string;
  schedule: RoutineSchedule;
  sources: ConnectorId[];
  destination: string;
  model: RoutineModelId;
}

const defaultSchedule: RoutineSchedule = { frequency: "weekdays", time: "09:00" };
const defaultSourceChoices: ConnectorId[] = connectorOrder.filter((id) => id !== "slack");

function Chip({
  label,
  value,
  empty,
  popoverLabel,
  reduced,
  children,
}: {
  label: ReactNode;
  value: string;
  empty?: boolean;
  popoverLabel: string;
  reduced: boolean;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger
        className={styles.chip}
        data-empty={empty || undefined}
        aria-label={`${popoverLabel}: ${value}`}
      >
        <AutoWidth reduced={reduced}>
          <Fade swapKey={value} reduced={reduced} className={styles.chipValue}>
            {label}
          </Fade>
        </AutoWidth>
        <ChevronDown size={12} strokeWidth={1.75} className={styles.chipChevron} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent className={styles.chipPopover} aria-label={popoverLabel}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

export interface RoutineComposerProps {
  reduced: boolean;
  locale?: AgentRoutinesLocale;
  labels?: AgentRoutinesLabels;
  initialDraft?: Partial<NewRoutineDraft>;
  submitLabel?: string;
  sourceCatalog?: readonly RoutineSourceOption[];
  destinationCatalog?: readonly RoutineDestinationOption[];
  modelCatalog?: readonly RoutineModelOption[];
  aiEnabled?: boolean;
  onCreate: (draft: NewRoutineDraft) => void;
  onCancel: () => void;
}

export function RoutineComposer({
  reduced,
  locale = "en",
  labels: labelsProp,
  initialDraft,
  submitLabel,
  sourceCatalog,
  destinationCatalog,
  modelCatalog,
  aiEnabled = true,
  onCreate,
  onCancel,
}: RoutineComposerProps) {
  const labels = labelsProp ?? resolveLabels(locale);
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const sourceChoices: ConnectorId[] = sourceCatalog?.length
    ? sourceCatalog.map((item) => item.id)
    : defaultSourceChoices;
  const destinationsList: RoutineDestinationOption[] = destinationCatalog?.length
    ? [...destinationCatalog]
    : destinationOptions.map((item) => ({ id: item, label: item }));
  const modelsList: RoutineModelOption[] = modelCatalog?.length
    ? [...modelCatalog]
    : modelOrder.map((m) => resolveModelMeta(m));

  const defaultDestination = initialDraft?.destination ?? destinationsList[0]?.id ?? "workspace";
  const defaultModel = initialDraft?.model ?? modelsList[0]?.id ?? "auto";

  const [sentence, setSentence] = useState(initialDraft?.instruction ?? "");
  const [customName, setCustomName] = useState(initialDraft?.name ?? "");
  const [parsed, setParsed] = useState<{ sentence: string; result: ParsedRoutine } | null>(null);
  const [overrides, setOverrides] = useState<{
    schedule?: RoutineSchedule;
    sources?: ConnectorId[];
    destination?: string;
    model?: RoutineModelId;
  }>(() => ({
    ...(initialDraft?.schedule ? { schedule: initialDraft.schedule } : {}),
    ...(initialDraft?.sources ? { sources: [...initialDraft.sources] } : {}),
    ...(initialDraft?.destination ? { destination: initialDraft.destination } : {}),
    ...(initialDraft?.model ? { model: initialDraft.model } : {}),
  }));

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!sentence.trim()) return;
    const timer = window.setTimeout(
      () =>
        setParsed({
          sentence,
          result: parseRoutineSentence(sentence, {
            locale,
            sourceCatalog,
            defaultDestination,
          }),
        }),
      260,
    );
    return () => window.clearTimeout(timer);
  }, [defaultDestination, locale, sentence, sourceCatalog]);

  const hasText = sentence.trim().length > 0;
  const parsing = hasText && parsed?.sentence !== sentence;
  const result = hasText ? (parsed?.result ?? null) : null;
  const schedule = overrides.schedule ?? result?.schedule ?? defaultSchedule;
  const sources =
    overrides.sources ?? (result?.sources.length ? result.sources : sourceChoices.slice(0, 1));
  const destination = overrides.destination ?? result?.destination ?? defaultDestination;
  const model = overrides.model ?? defaultModel;
  const displayName =
    customName.trim() || result?.name || (locale === "zh" ? "新建报告任务" : "New routine");
  const scheduleKnown = Boolean(overrides.schedule || result || initialDraft?.schedule);

  const create = () => {
    if (!hasText) {
      inputRef.current?.focus();
      return;
    }
    const fresh =
      parsed?.sentence === sentence
        ? parsed.result
        : parseRoutineSentence(sentence, { locale, sourceCatalog, defaultDestination });
    const nextSources =
      overrides.sources ?? (fresh.sources.length ? fresh.sources : sourceChoices.slice(0, 1));
    if (!nextSources.length) return;
    onCreate({
      name: customName.trim() || fresh.name,
      instruction: sentence.trim(),
      schedule: overrides.schedule ?? fresh.schedule,
      sources: nextSources,
      destination: overrides.destination ?? fresh.destination,
      model,
    });
  };

  const sourceLabel = sources.length ? (
    <>
      {sources.slice(0, 3).map((source) => (
        <ConnectorMark key={source} id={source} size={12} sourceCatalog={sourceCatalog} />
      ))}
      <span>
        {sources.length > 2
          ? locale === "zh"
            ? `${sources.length} 个数据源`
            : `${sources.length} sources`
          : sources.map((source) => resolveSourceLabel(source, sourceCatalog)).join(", ")}
      </span>
    </>
  ) : (
    <span>{labels.chooseSources}</span>
  );

  const note = parsing
    ? "parsing"
    : hasText && !sources.length && !parsing
      ? "no-sources"
      : hasText
        ? "parsed"
        : "idle";

  const destLabel = resolveDestinationLabel(destination, destinationCatalog);
  const modelMeta = resolveModelMeta(model, modelCatalog);

  return (
    <form
      className={styles.composer}
      data-testid="routine-composer"
      onSubmit={(event) => {
        event.preventDefault();
        create();
      }}
    >
      <Input
        id={`${id}-name`}
        label={labels.composerNameLabel}
        value={customName}
        placeholder={labels.composerNamePlaceholder}
        autoComplete="off"
        onChange={(event) => setCustomName(event.target.value)}
      />

      <Input
        ref={inputRef}
        id={`${id}-sentence`}
        label={labels.composerLabel}
        value={sentence}
        placeholder={labels.composerPlaceholder}
        autoComplete="off"
        onChange={(event) => setSentence(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          }
        }}
      />

      <div className={styles.parsed}>
        <p className={styles.parsedName}>
          <Fade swapKey={displayName} reduced={reduced} className={styles.parsedNameText}>
            {displayName}
          </Fade>
        </p>
        <div className={styles.chips}>
          <span className={styles.chipWord}>{labels.composerRunsWord}</span>
          <Chip
            reduced={reduced}
            popoverLabel={labels.schedule}
            value={scheduleKnown ? describeSchedule(schedule, locale, labels) : labels.whenLabel}
            empty={!scheduleKnown}
            label={
              <>
                <Clock size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {scheduleKnown ? describeSchedule(schedule, locale, labels) : labels.whenLabel}
                </span>
              </>
            }
          >
            <ScheduleEditor
              idPrefix={`${id}-schedule`}
              value={schedule}
              locale={locale}
              labels={labels}
              onChange={(next) => setOverrides((current) => ({ ...current, schedule: next }))}
            />
          </Chip>

          <span className={styles.chipWord}>{labels.composerReadsWord}</span>
          <Chip
            reduced={reduced}
            popoverLabel={labels.sourcesLabel}
            value={
              sources.map((source) => resolveSourceLabel(source, sourceCatalog)).join(", ") ||
              labels.chooseSources
            }
            empty={!sources.length}
            label={sourceLabel}
          >
            <div className={styles.optionList} role="group" aria-label={labels.sourcesLabel}>
              {sourceChoices.map((source) => {
                const on = sources.includes(source);
                return (
                  <button
                    key={source}
                    type="button"
                    className={styles.option}
                    aria-pressed={on}
                    onClick={() =>
                      setOverrides((current) => ({
                        ...current,
                        sources: on
                          ? sources.filter((item) => item !== source)
                          : sourceChoices.filter((item) => item === source || sources.includes(item)),
                      }))
                    }
                  >
                    <ConnectorMark id={source} sourceCatalog={sourceCatalog} />
                    <span className={styles.optionText}>
                      {resolveSourceLabel(source, sourceCatalog)}
                    </span>
                    <Check size={14} strokeWidth={2} className={styles.optionCheck} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </Chip>

          <span className={styles.chipWord}>{labels.composerPostsWord}</span>
          <Chip
            reduced={reduced}
            popoverLabel={labels.destinationLabel}
            value={destLabel}
            label={
              <>
                <DestinationMark destination={destination} size={12} />
                <span>{destLabel}</span>
              </>
            }
          >
            <div className={styles.optionList} role="group" aria-label={labels.destinationLabel}>
              {destinationsList.map((option) => (
                <PopoverClose asChild key={option.id}>
                  <button
                    type="button"
                    className={styles.option}
                    aria-pressed={option.id === destination}
                    onClick={() =>
                      setOverrides((current) => ({ ...current, destination: option.id }))
                    }
                  >
                    <DestinationMark destination={option.id} />
                    <span className={styles.optionText}>{option.label}</span>
                    <Check size={14} strokeWidth={2} className={styles.optionCheck} aria-hidden="true" />
                  </button>
                </PopoverClose>
              ))}
            </div>
          </Chip>

          {aiEnabled ? (
            <>
              <span className={styles.chipWord}>{labels.composerModelWord}</span>
              <Chip
                reduced={reduced}
                popoverLabel={labels.modelLabel}
                value={modelMeta.short}
                label={
                  <>
                    <ModelMark id={model} size={12} modelOptions={modelCatalog} />
                    <span>{modelMeta.short}</span>
                  </>
                }
              >
                <div className={styles.optionList} role="group" aria-label={labels.modelLabel}>
                  {modelsList.map((option) => (
                    <PopoverClose asChild key={option.id}>
                      <button
                        type="button"
                        className={styles.option}
                        aria-pressed={option.id === model}
                        onClick={() => setOverrides((current) => ({ ...current, model: option.id }))}
                      >
                        <ModelMark id={option.id} modelOptions={modelCatalog} />
                        <span className={styles.optionText}>{option.name}</span>
                        <Check size={14} strokeWidth={2} className={styles.optionCheck} aria-hidden="true" />
                      </button>
                    </PopoverClose>
                  ))}
                </div>
              </Chip>
            </>
          ) : null}
        </div>
      </div>

      <div className={styles.composerFoot}>
        <p className={styles.composerNote} aria-live="polite">
          <Fade swapKey={note} reduced={reduced} className={styles.composerNoteText}>
            {note === "parsing" ? (
              <TextShimmer>{labels.parsingNote}</TextShimmer>
            ) : note === "no-sources" ? (
              labels.noSourcesNote
            ) : note === "parsed" ? (
              labels.parsedNote
            ) : (
              <>
                {labels.idleNotePrefix}{" "}
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => {
                    const example = labels.sentenceExamples[0] ?? labels.composerPlaceholder;
                    setSentence(example);
                    inputRef.current?.focus();
                  }}
                >
                  {labels.useExample}
                </button>
              </>
            )}
          </Fade>
        </p>
        <div className={styles.composerActions}>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {labels.cancel}
          </Button>
          <Button
            type="submit"
            size="sm"
            data-testid="routine-composer-submit"
            className={styles.accentButton}
            disabled={!hasText || (!parsing && !sources.length)}
          >
            {submitLabel ?? labels.addRoutine}
          </Button>
        </div>
      </div>
    </form>
  );
}
