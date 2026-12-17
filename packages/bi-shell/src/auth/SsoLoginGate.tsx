import type {
  AuthProvidersResponse,
  BiDomainPlugin,
  BiShellLoginOptions,
  BiShellNotice,
  Locale,
} from '@local-bi/contracts';
import { buildSsoLoginUrl } from './auth-client.ts';
import type { ClientAuthProviderHook } from './client-auth-hooks.ts';
import { AppLoginPage } from '../pages/LoginPage.tsx';

export interface AuthNotice {
  readonly tone: 'info' | 'warning' | 'danger';
  readonly text: string;
}

export interface SsoLoginGateProps {
  readonly plugin: BiDomainPlugin;
  readonly locale: Locale;
  readonly onToggleLocale: () => void;
  readonly providers: AuthProvidersResponse | null;
  readonly loadingProviders?: boolean;
  readonly providersError?: string | null;
  readonly onRetryProviders?: () => void;
  readonly notice?: AuthNotice | null;
  readonly apiBaseUrl?: string;
  readonly returnTo?: string;
  readonly onNavigate?: (url: string) => void;
  readonly clientAuthHooks?: readonly ClientAuthProviderHook[];
}

function navigateBrowser(url: string, onNavigate?: (targetUrl: string) => void): void {
  if (onNavigate) {
    onNavigate(url);
    return;
  }
  if (typeof window !== 'undefined' && window.location) {
    window.location.assign(url);
  }
}

export function SsoLoginGate({
  plugin,
  locale,
  onToggleLocale,
  providers,
  loadingProviders = false,
  providersError = null,
  onRetryProviders,
  notice = null,
  apiBaseUrl,
  returnTo = '/',
  onNavigate,
  clientAuthHooks,
}: SsoLoginGateProps) {
  const mappedNotice: BiShellNotice | null = notice
    ? {
        kind: notice.tone === 'danger' ? 'auth_error' : 'signed_out',
        tone: notice.tone,
        text: notice.text,
      }
    : null;

  const handleLoginWithProvider = (opts?: BiShellLoginOptions) => {
    const provider = opts?.provider ?? providers?.activeProvider;
    if (!provider) {
      return;
    }
    const url = buildSsoLoginUrl({
      provider,
      apiBaseUrl,
      personaId: opts?.personaId,
      prompt: opts?.prompt,
      returnTo: opts?.returnTo ?? returnTo,
    });
    navigateBrowser(url, onNavigate);
  };

  return (
    <AppLoginPage
      plugin={plugin}
      locale={locale}
      onToggleLocale={onToggleLocale}
      providers={providers}
      loadingProviders={loadingProviders}
      providersError={providersError}
      onRetryProviders={onRetryProviders}
      notice={mappedNotice}
      apiBaseUrl={apiBaseUrl}
      postLoginPath={returnTo}
      onLoginWithProvider={handleLoginWithProvider}
      clientAuthHooks={clientAuthHooks}
      allowGuestLogin={false}
      useMockPostLogin={false}
      copy={{
        subtitle:
          locale === 'zh'
            ? '企业数据工作台单点登录'
            : 'Single Sign-On to Analytics Workspace',
      }}
    />
  );
}
