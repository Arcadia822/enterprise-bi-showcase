import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Locale } from '@local-bi/contracts';
import { useOptionalAppShell } from '../../AppShellContext.tsx';
import { maskSensitiveEmail, maskSensitiveName } from '../../privacy.ts';
import {
  DEFAULT_PERMISSIONS_PAGE_COPY_EN,
  DEFAULT_PERMISSIONS_PAGE_COPY_ZH,
  getDefaultPermissionsPageCopy,
  type PermissionsPageCopy,
} from './permissions-i18n-defaults.ts';

export {
  DEFAULT_PERMISSIONS_PAGE_COPY_EN,
  DEFAULT_PERMISSIONS_PAGE_COPY_ZH,
  getDefaultPermissionsPageCopy,
  type PermissionsPageCopy,
};

export interface PermissionsI18nContextValue {
  readonly locale: Locale;
  readonly privacyMask: boolean;
  readonly maskName: (name: string) => string;
  readonly maskEmail: (email: string) => string;
  readonly copy: PermissionsPageCopy;
  readonly pageLabelFallbacks?: Readonly<Record<string, string>>;
}

const PermissionsI18nContext = createContext<PermissionsI18nContextValue | null>(null);

export interface PermissionsI18nProviderProps {
  readonly locale?: Locale;
  readonly privacyMask?: boolean;
  readonly maskName?: (name: string) => string;
  readonly maskEmail?: (email: string) => string;
  readonly copy?: PermissionsPageCopy;
  readonly pageLabelFallbacks?: Readonly<Record<string, string>>;
  readonly children: ReactNode;
}

export function PermissionsI18nProvider({
  locale: localeProp,
  privacyMask: privacyMaskProp,
  maskName: maskNameProp,
  maskEmail: maskEmailProp,
  copy: copyProp,
  pageLabelFallbacks,
  children,
}: PermissionsI18nProviderProps) {
  const appShell = useOptionalAppShell();
  const locale: Locale = localeProp ?? appShell?.runtime.locale ?? 'zh';
  const privacyMask = privacyMaskProp ?? Boolean(appShell?.runtime.privacyMask);
  const copy = copyProp ?? getDefaultPermissionsPageCopy(locale);

  const value = useMemo<PermissionsI18nContextValue>(
    () => ({
      locale,
      privacyMask,
      maskName: maskNameProp ?? ((name: string) => (privacyMask ? maskSensitiveName(name) : name)),
      maskEmail: maskEmailProp ?? ((email: string) => maskSensitiveEmail(email, privacyMask)),
      copy,
      pageLabelFallbacks,
    }),
    [copy, locale, maskEmailProp, maskNameProp, pageLabelFallbacks, privacyMask],
  );

  return (
    <PermissionsI18nContext.Provider value={value}>
      {children}
    </PermissionsI18nContext.Provider>
  );
}

export function usePermissionsI18n(): PermissionsI18nContextValue {
  const ctx = useContext(PermissionsI18nContext);
  const appShell = useOptionalAppShell();
  if (ctx) {
    return ctx;
  }
  const locale: Locale = appShell?.runtime.locale ?? 'zh';
  const privacyMask = Boolean(appShell?.runtime.privacyMask);
  return {
    locale,
    privacyMask,
    maskName: (name: string) => (privacyMask ? maskSensitiveName(name) : name),
    maskEmail: (email: string) => maskSensitiveEmail(email, privacyMask),
    copy: getDefaultPermissionsPageCopy(locale),
  };
}
