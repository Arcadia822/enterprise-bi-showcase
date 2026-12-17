import { useId } from 'react';
import type { BiDomainPlugin } from '@local-bi/contracts';
import {
  AppLoginPage,
  buildProviderLoginOptions,
} from '@local-bi/app-shell/shell';
import { useWorkbench } from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';

export { buildProviderLoginOptions };

export const NOVAPULSE_FALLBACK_PLUGIN: BiDomainPlugin = {
  domainId: 'novapulse',
  storagePrefix: 'novapulse_bi',
  brand: { name: 'NovaPulse BI', shortName: 'NPB', defaultLocale: 'zh' },
  navigation: {
    defaultRoute: 'overview-today',
    items: [],
  },
  getPageTitle: () => 'NovaPulse BI',
};

export function NovaPulseLogo({ size = 32 }: { size?: number }) {
  const gradId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="var(--foreground)" />
      <path
        d="M12 4.4L14.2 9.8L19.6 12L14.2 14.2L12 19.6L9.8 14.2L4.4 12L9.8 9.8L12 4.4Z"
        fill={`url(#${gradId})`}
      />
      <circle cx="12" cy="12" r="2.1" fill="var(--background)" />
    </svg>
  );
}

export function LoginPage() {
  const {
    authPhase,
    authProviders,
    loadingAuthProviders,
    authProvidersError,
    authNotice,
    postLoginPath,
    apiBaseUrl,
    fetchImpl,
    retryAuthProviders,
    loginWithProvider,
    rememberedAccount,
    clearRememberedAccount,
    navigate,
    resolvedScheme,
    setTheme,
  } = useWorkbench();
  const { locale, toggleLocale, t } = useI18n();

  return (
    <AppLoginPage
      plugin={NOVAPULSE_FALLBACK_PLUGIN}
      locale={locale}
      onToggleLocale={toggleLocale}
      resolvedScheme={resolvedScheme}
      onSetTheme={setTheme}
      authPhase={authPhase}
      providers={authProviders}
      loadingProviders={loadingAuthProviders}
      providersError={authProvidersError}
      notice={authNotice}
      postLoginPath={postLoginPath}
      apiBaseUrl={apiBaseUrl}
      fetchImpl={fetchImpl}
      onRetryProviders={retryAuthProviders}
      onLoginWithProvider={loginWithProvider}
      allowGuestLogin={false}
      rememberedAccount={null}
      onClearRememberedAccount={clearRememberedAccount}
      onOpenStatus={() => navigate('status')}
      brandLogo={<NovaPulseLogo size={32} />}
      copy={{
        title: locale === 'zh' ? '星澜经营驾驶舱 · NovaPulse BI' : 'NovaPulse BI Showcase',
        ssoButton: locale === 'zh' ? '进入演示工作台' : 'Enter Showcase Workspace',
        ssoRedirecting: t.login.ssoRedirecting,
        continueAsPrefix: t.login.continueAsPrefix,
        continueAsSuffix: t.login.continueAsSuffix,
        switchAccount: t.login.switchAccount,
        removeAccount: t.login.removeAccount,
        backToRemembered: t.login.backToRemembered,
        builtWithLabel:
          locale === 'zh'
            ? 'NovaPulse BI · 纯前端脱敏演示沙盒'
            : 'NovaPulse BI · Pure Static Showcase Sandbox',
        statusPageLabel: t.login.statusPage,
      }}
    />
  );
}

export default LoginPage;
