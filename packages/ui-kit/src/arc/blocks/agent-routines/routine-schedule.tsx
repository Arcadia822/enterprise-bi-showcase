"use client";

import SegmentedControl from "../../segmented-control/segmented-control.tsx";
import { Select } from "../../select/select.tsx";
import { Input } from "../../input/input.tsx";
import {
  cronFor,
  describeSchedule,
  resolveLabels,
  splitTime,
  timeValue,
  type AgentRoutinesLabels,
  type AgentRoutinesLocale,
  type RoutineFrequency,
  type RoutineSchedule,
} from "./agent-routines-data.ts";
import styles from "./agent-routines.module.css";

const minuteOptions = ["00", "15", "30", "45"];

export interface ScheduleEditorProps {
  value: RoutineSchedule;
  onChange: (next: RoutineSchedule) => void;
  idPrefix: string;
  label?: string;
  locale?: AgentRoutinesLocale;
  labels?: AgentRoutinesLabels;
}

export function ScheduleEditor({
  value,
  onChange,
  idPrefix,
  label,
  locale = "en",
  labels: labelsProp,
}: ScheduleEditorProps) {
  const labels = labelsProp ?? resolveLabels(locale);
  const { hours, minutes } = splitTime(value.time);
  const minuteValue = String(minutes).padStart(2, "0");
  const minuteList = minuteOptions.includes(minuteValue)
    ? minuteOptions
    : [...minuteOptions, minuteValue].sort();

  const frequencyOptions: { value: RoutineFrequency; label: string }[] = [
    { value: "hourly", label: labels.frequencyLabels.hourly },
    { value: "daily", label: labels.frequencyLabels.daily },
    { value: "weekdays", label: labels.frequencyLabels.weekdays },
    { value: "weekly", label: labels.frequencyLabels.weekly },
  ];

  const dayOptions = [1, 2, 3, 4, 5, 6, 0].map((dayIndex) => ({
    value: String(dayIndex),
    label: labels.dayNames[dayIndex] ?? String(dayIndex),
  }));

  return (
    <fieldset className={styles.schedule}>
      <legend className={styles.srOnly}>{label ?? labels.schedule}</legend>
      <div className={styles.scheduleRow}>
        <SegmentedControl
          label={labels.frequencyLabel}
          options={frequencyOptions}
          value={value.frequency}
          className={styles.frequency}
          onValueChange={(next) =>
            onChange({
              ...value,
              frequency: next as RoutineFrequency,
              day: next === "weekly" ? (value.day ?? 5) : value.day,
            })
          }
        />
        <div className={styles.scheduleFields}>
          {value.frequency === "weekly" ? (
            <div className={styles.dayField}>
              <Select
                label={labels.dayLabel}
                value={String(value.day ?? 5)}
                onValueChange={(next) => onChange({ ...value, day: Number(next) })}
                options={dayOptions}
              />
            </div>
          ) : null}
          {value.frequency === "hourly" ? (
            <div className={styles.timeField}>
              <Select
                label={labels.minuteLabel}
                value={minuteValue}
                onValueChange={(next) => onChange({ ...value, time: timeValue(hours, Number(next)) })}
                options={minuteList.map((minute) => ({ value: minute, label: `:${minute}` }))}
              />
            </div>
          ) : (
            <div className={styles.timeField}>
              <Input
                id={`${idPrefix}-time`}
                label={labels.timeLabel}
                type="time"
                value={timeValue(hours, minutes)}
                required
                onChange={(event) => {
                  if (event.target.value) onChange({ ...value, time: event.target.value });
                }}
              />
            </div>
          )}
        </div>
      </div>
      <p className={styles.cronLine}>
        <span>{describeSchedule(value, locale, labels)}</span>
        <span aria-hidden="true">·</span>
        <span>
          {labels.cronLabel} <code className={styles.cron}>{cronFor(value)}</code>
        </span>
      </p>
    </fieldset>
  );
}

export { ScheduleEditor as RoutineScheduleEditor };
