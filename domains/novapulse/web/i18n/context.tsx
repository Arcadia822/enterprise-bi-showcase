import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DepartmentKey,
  Locale,
  ProjectStatusKey,
  RoleId,
  SpendCategoryKey,
} from '../data/types.ts';
import {
  maskEmail as maskEmailRaw,
  maskFreeformText,
  obfuscateContractNo,
  obfuscateMoney,
  obfuscatePersonName,
  obfuscateProjectName,
  scrubTooltipText,
} from '../lib/privacy-mask.ts';
import { translations, type TranslationBundle } from './translations.ts';

export const PRIVACY_MASK_STORAGE_KEY = 'novapulse_bi:privacy-mask-v1';

export interface DepartmentLabelEntry {
  readonly key: string;
  readonly labelZh: string;
  readonly labelEn: string;
}

export interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: TranslationBundle;
  privacyMask: boolean;
  setPrivacyMask: (next: boolean) => void;
  togglePrivacyMask: () => void;
  maskName: (name: string | null | undefined) => string;
  maskProject: (name: string | null | undefined) => string;
  maskContract: (code: string | null | undefined) => string;
  maskEmail: (email: string | null | undefined) => string;
  maskText: (text: string) => string;
  maskTooltip: (text: string | null | undefined) => string;
  formatCurrency: (value: number, options?: { signed?: boolean; decimals?: number }) => string;
  formatCompactCurrency: (value: number, options?: { signed?: boolean }) => string;
  formatDate: (isoDate: string) => string;
  formatMonth: (ym: string) => string;
  getCategoryLabel: (key: SpendCategoryKey) => string;
  getDepartmentLabel: (key: DepartmentKey | 'all') => string;
  registerDepartmentLabels: (entries: readonly DepartmentLabelEntry[]) => void;
  getProjectStatusLabel: (key: ProjectStatusKey) => string;
  getRoleLabel: (key: RoleId) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function loadInitialPrivacyMask(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PRIVACY_MASK_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function I18nProvider({
  children,
  locale: controlledLocale,
  onLocaleChange,
  defaultLocale = 'zh',
  privacyMask: controlledPrivacyMask,
  onPrivacyMaskChange,
  departments: initialDepartments,
}: {
  children?: React.ReactNode;
  locale?: Locale;
  onLocaleChange?: (next: Locale) => void;
  defaultLocale?: Locale;
  privacyMask?: boolean;
  onPrivacyMaskChange?: (next: boolean) => void;
  departments?: readonly DepartmentLabelEntry[];
}) {
  const [internalLocale, setInternalLocale] = useState<Locale>(controlledLocale ?? defaultLocale);
  const locale = controlledLocale ?? internalLocale;

  const [internalPrivacyMask, setInternalPrivacyMask] = useState<boolean>(loadInitialPrivacyMask);
  const privacyMask = controlledPrivacyMask ?? internalPrivacyMask;
  const prevMaskRef = useRef<boolean>(privacyMask);
  const pulseTimerRef = useRef<number | null>(null);

  const [dynamicDeptMap, setDynamicDeptMap] = useState<
    Readonly<Record<string, { zh: string; en: string }>>
  >(() => {
    if (!initialDepartments || initialDepartments.length === 0) return {};
    const out: Record<string, { zh: string; en: string }> = {};
    for (const d of initialDepartments) {
      if (d.key) {
        out[d.key] = { zh: d.labelZh || d.key, en: d.labelEn || d.labelZh || d.key };
      }
    }
    return out;
  });

  const registerDepartmentLabels = useCallback((entries: readonly DepartmentLabelEntry[]) => {
    setDynamicDeptMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const entry of entries) {
        if (!entry.key) continue;
        const zh = entry.labelZh || entry.key;
        const en = entry.labelEn || zh;
        const existing = next[entry.key];
        if (!existing || existing.zh !== zh || existing.en !== en) {
          next[entry.key] = { zh, en };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en-US';
    }
  }, [locale]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.dataset.privacyMask = privacyMask ? 'true' : 'false';

      if (privacyMask && !prevMaskRef.current) {
        root.dataset.privacyMasking = 'true';
        if (pulseTimerRef.current !== null) {
          window.clearTimeout(pulseTimerRef.current);
        }
        pulseTimerRef.current = window.setTimeout(() => {
          delete root.dataset.privacyMasking;
          pulseTimerRef.current = null;
        }, 420);
      } else if (!privacyMask) {
        delete root.dataset.privacyMasking;
      }
      prevMaskRef.current = privacyMask;
    }

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(PRIVACY_MASK_STORAGE_KEY, String(privacyMask));
      } catch {}
    }
  }, [privacyMask]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const setPrivacyMask = useCallback(
    (next: boolean) => {
      if (controlledPrivacyMask === undefined) {
        setInternalPrivacyMask(next);
      }
      onPrivacyMaskChange?.(next);
    },
    [controlledPrivacyMask, onPrivacyMaskChange],
  );

  const togglePrivacyMask = useCallback(() => {
    setPrivacyMask(!privacyMask);
  }, [privacyMask, setPrivacyMask]);

  const maskName = useCallback(
    (name: string | null | undefined) => obfuscatePersonName(name, privacyMask),
    [privacyMask],
  );

  const maskProject = useCallback(
    (name: string | null | undefined) => obfuscateProjectName(name, privacyMask),
    [privacyMask],
  );

  const maskContract = useCallback(
    (code: string | null | undefined) => obfuscateContractNo(code, privacyMask),
    [privacyMask],
  );

  const maskEmail = useCallback(
    (email: string | null | undefined) => maskEmailRaw(email, privacyMask),
    [privacyMask],
  );

  const maskText = useCallback(
    (text: string) => maskFreeformText(text, privacyMask),
    [privacyMask],
  );

  const maskTooltip = useCallback(
    (text: string | null | undefined) => scrubTooltipText(text, privacyMask),
    [privacyMask],
  );

  const setLocale = useCallback(
    (next: Locale) => {
      if (controlledLocale === undefined) {
        setInternalLocale(next);
      }
      onLocaleChange?.(next);
      if (typeof document !== 'undefined') {
        document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en-US';
      }
    },
    [controlledLocale, onLocaleChange],
  );

  const toggleLocale = useCallback(() => {
    setLocale(locale === 'zh' ? 'en' : 'zh');
  }, [locale, setLocale]);

  const formatCurrency = useCallback(
    (value: number, options?: { signed?: boolean; decimals?: number }) => {
      const decimals = options?.decimals ?? 0;
      const sign = value < 0 ? '-' : options?.signed && value > 0 ? '+' : '';
      const abs = Math.abs(value);
      const formatted = abs.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      const raw = `${sign}¥${formatted}`;
      return privacyMask ? obfuscateMoney(raw) : raw;
    },
    [locale, privacyMask],
  );

  const formatCompactCurrency = useCallback(
    (value: number, options?: { signed?: boolean }) => {
      const sign = value < 0 ? '-' : options?.signed && value > 0 ? '+' : '';
      const abs = Math.abs(value);
      let raw: string;
      if (locale === 'zh') {
        if (abs >= 1e8) raw = `${sign}¥${(abs / 1e8).toFixed(2)}亿`;
        else if (abs >= 1e4) raw = `${sign}¥${(abs / 1e4).toFixed(1)}万`;
        else raw = `${sign}¥${Math.round(abs).toLocaleString('zh-CN')}`;
      } else {
        if (abs >= 1e6) raw = `${sign}¥${(abs / 1e6).toFixed(2)}M`;
        else if (abs >= 1e3) raw = `${sign}¥${(abs / 1e3).toFixed(1)}k`;
        else raw = `${sign}¥${Math.round(abs).toLocaleString('en-US')}`;
      }
      return privacyMask ? obfuscateMoney(raw) : raw;
    },
    [locale, privacyMask],
  );

  const formatDate = useCallback(
    (isoDate: string) => {
      if (!isoDate || isoDate.length < 10) return isoDate || '-';
      const y = isoDate.slice(0, 4);
      const m = Number(isoDate.slice(5, 7));
      const d = Number(isoDate.slice(8, 10));
      if (Number.isNaN(m) || Number.isNaN(d)) return isoDate;
      if (locale === 'zh') {
        return `${y}年${m}月${d}日`;
      }
      return `${EN_MONTHS[m - 1] ?? m} ${d}, ${y}`;
    },
    [locale],
  );

  const formatMonth = useCallback(
    (ym: string) => {
      if (!ym || ym.length < 7) return ym;
      const y = ym.slice(0, 4);
      const m = Number(ym.slice(5, 7));
      if (Number.isNaN(m)) return ym;
      return locale === 'zh' ? `${y}年${m}月` : `${EN_MONTHS[m - 1] ?? m} ${y}`;
    },
    [locale],
  );

  const bundle = translations[locale];

  const getCategoryLabel = useCallback(
    (key: SpendCategoryKey) => bundle.categories[key] ?? key,
    [bundle],
  );

  const getDepartmentLabel = useCallback(
    (key: DepartmentKey | 'all') => {
      if (key === 'all') return bundle.app.allDepartments;
      if (key === 'rd_period_pool') {
        return locale === 'zh' ? '产研期间费用归集' : 'R&D Period Expense Pool';
      }
      const dyn = dynamicDeptMap[key];
      if (dyn) {
        return locale === 'en' ? dyn.en : dyn.zh;
      }
      return bundle.departments[key] ?? key;
    },
    [bundle, dynamicDeptMap, locale],
  );

  const getProjectStatusLabel = useCallback(
    (key: ProjectStatusKey) => bundle.projectStatuses[key] ?? key,
    [bundle],
  );

  const getRoleLabel = useCallback(
    (key: RoleId) => bundle.roles[key]?.label ?? key,
    [bundle],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t: bundle,
      privacyMask,
      setPrivacyMask,
      togglePrivacyMask,
      maskName,
      maskProject,
      maskContract,
      maskEmail,
      maskText,
      maskTooltip,
      formatCurrency,
      formatCompactCurrency,
      formatDate,
      formatMonth,
      getCategoryLabel,
      getDepartmentLabel,
      registerDepartmentLabels,
      getProjectStatusLabel,
      getRoleLabel,
    }),
    [
      locale,
      setLocale,
      toggleLocale,
      bundle,
      privacyMask,
      setPrivacyMask,
      togglePrivacyMask,
      maskName,
      maskProject,
      maskContract,
      maskEmail,
      maskText,
      maskTooltip,
      formatCurrency,
      formatCompactCurrency,
      formatDate,
      formatMonth,
      getCategoryLabel,
      getDepartmentLabel,
      registerDepartmentLabels,
      getProjectStatusLabel,
      getRoleLabel,
    ],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
