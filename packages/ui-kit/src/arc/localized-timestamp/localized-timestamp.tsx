"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  AUTO_TIMEZONE_PREFERENCE,
  formatTimestampInTimezone,
  isValidIanaTimezone,
  parseTimestampDate,
  resolveBrowserTimezone,
  resolveEffectiveTimezone,
  type TimestampFormatVariant,
  type TimezonePreference,
} from '../../lib/timezone.ts';

export interface TimezoneContextValue {
  readonly preference: TimezonePreference;
  readonly timeZone: string;
  readonly browserTimeZone: string;
  readonly setPreference?: (next: TimezonePreference) => void;
}

export const TimezoneContext = createContext<TimezoneContextValue | null>(null);

export interface TimezoneProviderProps {
  readonly children: ReactNode;
  readonly preference?: TimezonePreference;
  readonly defaultPreference?: TimezonePreference;
  readonly onPreferenceChange?: (next: TimezonePreference) => void;
  readonly browserTimeZone?: string;
}

export function TimezoneProvider({
  children,
  preference,
  defaultPreference = AUTO_TIMEZONE_PREFERENCE,
  onPreferenceChange,
  browserTimeZone,
}: TimezoneProviderProps) {
  const [internalPreference, setInternalPreference] = useState<TimezonePreference>(defaultPreference);
  const activePreference = preference ?? internalPreference;

  const resolvedBrowserTimeZone = useMemo(
    () => (isValidIanaTimezone(browserTimeZone) ? browserTimeZone : resolveBrowserTimezone()),
    [browserTimeZone],
  );

  const activeTimeZone = useMemo(
    () => resolveEffectiveTimezone(activePreference, resolvedBrowserTimeZone),
    [activePreference, resolvedBrowserTimeZone],
  );

  const setPreference = useCallback(
    (next: TimezonePreference) => {
      if (preference === undefined) {
        setInternalPreference(next);
      }
      onPreferenceChange?.(next);
    },
    [onPreferenceChange, preference],
  );

  const value = useMemo<TimezoneContextValue>(
    () => ({
      preference: activePreference,
      timeZone: activeTimeZone,
      browserTimeZone: resolvedBrowserTimeZone,
      setPreference,
    }),
    [activePreference, activeTimeZone, resolvedBrowserTimeZone, setPreference],
  );

  return <TimezoneContext.Provider value={value}>{children}</TimezoneContext.Provider>;
}

export function useTimezone(): TimezoneContextValue {
  const ctx = useContext(TimezoneContext);
  if (ctx) return ctx;
  const browserTimeZone = resolveBrowserTimezone();
  return {
    preference: AUTO_TIMEZONE_PREFERENCE,
    timeZone: browserTimeZone,
    browserTimeZone,
  };
}

export interface LocalizedTimestampProps {
  readonly value: string | number | Date | null | undefined;
  readonly variant?: TimestampFormatVariant;
  readonly locale?: 'zh' | 'en';
  readonly timeZone?: string;
  readonly includeOffset?: boolean;
  readonly fallback?: string;
  readonly className?: string;
  readonly 'data-testid'?: string;
  readonly title?: string;
}

export function LocalizedTimestamp({
  value,
  variant = 'datetime',
  locale = 'zh',
  timeZone,
  includeOffset = false,
  fallback = '—',
  className,
  'data-testid': testId,
  title,
}: LocalizedTimestampProps) {
  const tzContext = useTimezone();
  const activeTz = resolveEffectiveTimezone(timeZone ?? tzContext.timeZone, tzContext.browserTimeZone);
  const date = parseTimestampDate(value);

  if (!date) {
    return (
      <span data-timezone={activeTz} data-testid={testId} className={className}>
        {fallback}
      </span>
    );
  }

  const formatted = formatTimestampInTimezone(date, {
    locale,
    timeZone: activeTz,
    variant,
    includeOffset,
    fallback,
  });

  return (
    <time
      dateTime={date.toISOString()}
      title={title ?? `${formatted} · ${activeTz}`}
      data-timezone={activeTz}
      data-testid={testId}
      className={className}
    >
      {formatted}
    </time>
  );
}

export default LocalizedTimestamp;
