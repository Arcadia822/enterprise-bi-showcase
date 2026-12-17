import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { BiShellStorage } from '@local-bi/contracts';
import {
  DEFAULT_APPEARANCE_PREFERENCES,
  isAppearance,
  isDarkPalette,
  isLightPalette,
  normalizeContrastMode,
  resolvePalette,
  resolveScheme,
  type Appearance,
  type AppearancePreferences,
  type ColorScheme,
  type ContrastMode,
  type DarkPaletteId,
  type LightPaletteId,
  type PaletteId,
} from '@local-bi/ui-kit/theme/factory-themes';
import {
  AUTO_TIMEZONE_PREFERENCE,
  isValidIanaTimezone,
  resolveEffectiveTimezone,
  type TimezonePreference,
} from '@local-bi/ui-kit/timezone';

export const APPEARANCE_STORAGE_KEY = 'appearance-v3';
export const TIMEZONE_STORAGE_KEY = 'timezone-v1';

export function readAppearancePreferences(storage: BiShellStorage): AppearancePreferences {
  try {
    const raw = storage.get(APPEARANCE_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_APPEARANCE_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<Record<keyof AppearancePreferences, unknown>>;
    return {
      appearance: isAppearance(parsed.appearance)
        ? parsed.appearance
        : DEFAULT_APPEARANCE_PREFERENCES.appearance,
      contrast: normalizeContrastMode(parsed.contrast),
      lightTheme: isLightPalette(parsed.lightTheme)
        ? parsed.lightTheme
        : DEFAULT_APPEARANCE_PREFERENCES.lightTheme,
      darkTheme: isDarkPalette(parsed.darkTheme)
        ? parsed.darkTheme
        : DEFAULT_APPEARANCE_PREFERENCES.darkTheme,
      reduceMotion:
        typeof parsed.reduceMotion === 'boolean'
          ? parsed.reduceMotion
          : DEFAULT_APPEARANCE_PREFERENCES.reduceMotion,
    };
  } catch {
    return DEFAULT_APPEARANCE_PREFERENCES;
  }
}

export function saveAppearancePreferences(
  storage: BiShellStorage,
  prefs: AppearancePreferences,
): void {
  try {
    storage.set(APPEARANCE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

export function readTimezonePreference(storage: BiShellStorage): TimezonePreference {
  try {
    const raw = storage.get(TIMEZONE_STORAGE_KEY)?.trim();
    if (!raw || raw === AUTO_TIMEZONE_PREFERENCE) {
      return AUTO_TIMEZONE_PREFERENCE;
    }
    return isValidIanaTimezone(raw) ? raw : AUTO_TIMEZONE_PREFERENCE;
  } catch {
    return AUTO_TIMEZONE_PREFERENCE;
  }
}

export function saveTimezonePreference(
  storage: BiShellStorage,
  next: TimezonePreference,
): void {
  try {
    storage.set(TIMEZONE_STORAGE_KEY, next);
  } catch {}
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export interface ShellAppearanceController {
  readonly appearance: Appearance;
  readonly setAppearance: (next: Appearance) => void;
  readonly lightTheme: LightPaletteId;
  readonly setLightTheme: (next: LightPaletteId) => void;
  readonly darkTheme: DarkPaletteId;
  readonly setDarkTheme: (next: DarkPaletteId) => void;
  readonly contrast: ContrastMode;
  readonly setContrast: (next: ContrastMode) => void;
  readonly reduceMotion: boolean;
  readonly setReduceMotion: (next: boolean) => void;
  readonly resolvedScheme: ColorScheme;
  readonly resolvedPalette: PaletteId;
  readonly setTheme: (scheme: ColorScheme) => void;
  readonly timezonePreference: TimezonePreference;
  readonly resolvedTimezone: string;
  readonly setTimezonePreference: (next: TimezonePreference) => void;
}

export function useShellAppearance(
  storage: BiShellStorage,
  options?: { readonly syncDocument?: boolean },
): ShellAppearanceController {
  const syncDocument = options?.syncDocument !== false;
  const [prefs, setPrefs] = useState<AppearancePreferences>(() =>
    readAppearancePreferences(storage),
  );
  const [prefersDark, setPrefersDark] = useState<boolean>(() => getSystemPrefersDark());
  const [timezonePreference, setTimezonePreferenceState] = useState<TimezonePreference>(() =>
    readTimezonePreference(storage),
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersDark(event.matches);
    };
    setPrefersDark(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  const updatePrefs = useCallback(
    (updater: (prev: AppearancePreferences) => AppearancePreferences) => {
      setPrefs((prev) => {
        const next = updater(prev);
        saveAppearancePreferences(storage, next);
        return next;
      });
    },
    [storage],
  );

  const setAppearance = useCallback(
    (next: Appearance) => updatePrefs((prev) => ({ ...prev, appearance: next })),
    [updatePrefs],
  );
  const setLightTheme = useCallback(
    (next: LightPaletteId) => updatePrefs((prev) => ({ ...prev, lightTheme: next })),
    [updatePrefs],
  );
  const setDarkTheme = useCallback(
    (next: DarkPaletteId) => updatePrefs((prev) => ({ ...prev, darkTheme: next })),
    [updatePrefs],
  );
  const setContrast = useCallback(
    (next: ContrastMode) => updatePrefs((prev) => ({ ...prev, contrast: next })),
    [updatePrefs],
  );
  const setReduceMotion = useCallback(
    (next: boolean) => updatePrefs((prev) => ({ ...prev, reduceMotion: next })),
    [updatePrefs],
  );
  const setTheme = useCallback(
    (scheme: ColorScheme) => updatePrefs((prev) => ({ ...prev, appearance: scheme })),
    [updatePrefs],
  );

  const setTimezonePreference = useCallback(
    (next: TimezonePreference) => {
      const normalized =
        next === AUTO_TIMEZONE_PREFERENCE || isValidIanaTimezone(next)
          ? next
          : AUTO_TIMEZONE_PREFERENCE;
      saveTimezonePreference(storage, normalized);
      setTimezonePreferenceState(normalized);
    },
    [storage],
  );

  const resolvedScheme = resolveScheme(prefs.appearance, prefersDark);
  const resolvedPalette = resolvePalette(prefs, prefersDark);
  const resolvedTimezone = resolveEffectiveTimezone(timezonePreference);

  const useIsoLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect;
  useIsoLayoutEffect(() => {
    if (!syncDocument || typeof document === 'undefined' || !document.documentElement) {
      return;
    }
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedScheme);
    root.setAttribute('data-palette', resolvedPalette);
    if (prefs.contrast === 'high') {
      root.setAttribute('data-contrast', 'high');
    } else {
      root.removeAttribute('data-contrast');
    }
    if (prefs.reduceMotion) {
      root.setAttribute('data-reduce-motion', 'true');
    } else {
      root.removeAttribute('data-reduce-motion');
    }
  }, [prefs.contrast, prefs.reduceMotion, resolvedPalette, resolvedScheme, syncDocument]);

  return {
    appearance: prefs.appearance,
    setAppearance,
    lightTheme: prefs.lightTheme,
    setLightTheme,
    darkTheme: prefs.darkTheme,
    setDarkTheme,
    contrast: prefs.contrast,
    setContrast,
    reduceMotion: prefs.reduceMotion,
    setReduceMotion,
    resolvedScheme,
    resolvedPalette,
    setTheme,
    timezonePreference,
    resolvedTimezone,
    setTimezonePreference,
  };
}
