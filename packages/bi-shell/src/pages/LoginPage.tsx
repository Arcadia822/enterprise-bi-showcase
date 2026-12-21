import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { KeyRound, Loader2, Moon, Sun, UserRound, UserRoundX } from 'lucide-react';
import {
  resolveBrandName,
  type AuthProviderId,
  type AuthProvidersResponse,
  type BiDomainPlugin,
  type BiShellAuthPhase,
  type BiShellGuestLoginResult,
  type BiShellLoginOptions,
  type BiShellNotice,
  type Locale,
  type MockPersonaRoleTone,
  type MockPersonaSummary,
} from '@local-bi/contracts';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { ScreenShellMark } from '@local-bi/ui-kit/arc/screen-shell/screen-shell.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import type { ColorScheme } from '@local-bi/ui-kit/theme/factory-themes';
import {
  getRegisteredClientAuthHooks,
  type ClientAuthProviderHook,
} from '../auth/client-auth-hooks.ts';
import type { RememberedAccountProfile } from '../auth/remembered-account.ts';
import { resolveConfiguredStatusPageUrl } from '../components/AppSidebarFooter.tsx';
import styles from './LoginPage.module.css';

type SsoPhase = 'idle' | 'redirecting';

function FeishuWingMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="1.7 1.4 13.2 13.2"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8.5611 8.26287L8.59322 8.23075C8.6141 8.20988 8.63658 8.18739 8.65906 8.16652L8.70402 8.12316L8.8373 7.99148L9.02037 7.81324L9.17613 7.65908L9.32226 7.51456L9.47481 7.36361L9.61452 7.22551L9.81043 7.03281C9.84737 6.99588 9.8859 6.96055 9.92444 6.92522C9.9951 6.86099 10.069 6.79836 10.1428 6.73734C10.2119 6.68274 10.2825 6.62975 10.3548 6.57836C10.456 6.5061 10.5603 6.44026 10.6663 6.37603C10.7707 6.31501 10.8783 6.2572 10.9875 6.2026C11.0903 6.15282 11.1963 6.10625 11.3038 6.0645C11.3633 6.04041 11.4243 6.01954 11.4853 5.99866C11.5158 5.98903 11.5463 5.97779 11.5784 5.96815C11.3071 4.90028 10.8109 3.90468 10.122 3.04556C9.98868 2.88016 9.78634 2.78381 9.57438 2.78381H3.94598C3.88817 2.78381 3.84 2.83038 3.84 2.8898C3.84 2.92352 3.85605 2.95403 3.88335 2.97491C5.80391 4.38321 7.39689 6.19297 8.54826 8.27732L8.5611 8.26287Z"
        fill="#00D6B9"
      />
      <path
        d="M6.32424 13.2168C9.23077 13.2168 11.7631 11.6126 13.0831 9.24238C13.1297 9.15887 13.1747 9.07537 13.218 8.99026C13.1522 9.11712 13.0783 9.23917 12.9964 9.35478C12.9675 9.39493 12.9386 9.43508 12.9081 9.47522C12.8696 9.525 12.831 9.57157 12.7909 9.61814C12.7588 9.65507 12.7266 9.6904 12.6929 9.72573C12.6255 9.79638 12.5548 9.86383 12.4809 9.92646C12.4392 9.96178 12.3991 9.99551 12.3557 10.0276C12.3059 10.0662 12.2545 10.1031 12.2031 10.1368C12.171 10.1593 12.1373 10.1802 12.1036 10.2011C12.0699 10.2219 12.0345 10.2428 11.9976 10.2637C11.9253 10.3038 11.8499 10.3424 11.7744 10.3761C11.7085 10.405 11.6411 10.4323 11.5737 10.458C11.4998 10.4853 11.4259 10.5094 11.3488 10.5302C11.2348 10.5624 11.1208 10.5864 11.0036 10.6041C10.9201 10.617 10.8334 10.6266 10.7483 10.633C10.6583 10.6394 10.5668 10.641 10.4753 10.641C10.3741 10.6394 10.2729 10.633 10.1702 10.6218C10.0947 10.6137 10.0192 10.6025 9.94375 10.5897C9.87791 10.5784 9.81208 10.564 9.74624 10.5479C9.71091 10.5399 9.67719 10.5302 9.64186 10.5206C9.54551 10.4949 9.44916 10.4676 9.35281 10.4403C9.30464 10.4259 9.25646 10.413 9.20989 10.3986C9.13763 10.3777 9.06698 10.3552 8.99632 10.3327C8.93851 10.3151 8.8807 10.2958 8.82289 10.2765C8.76829 10.2589 8.71209 10.2412 8.65749 10.2219L8.54508 10.1834C8.50012 10.1673 8.45355 10.1513 8.40859 10.1352L8.31224 10.0999C8.24801 10.0774 8.18378 10.0533 8.12115 10.0292C8.08421 10.0148 8.04728 10.0019 8.01035 9.98748C7.96057 9.96821 7.91239 9.94894 7.86261 9.92967C7.81123 9.90879 7.75823 9.88792 7.70685 9.86704L7.60568 9.82529L7.48043 9.7739L7.38408 9.73376L7.28452 9.6904L7.1978 9.65186L7.11912 9.61653L7.03883 9.5796L6.95693 9.54106L6.85255 9.49288L6.74336 9.4415C6.70482 9.42223 6.66628 9.40456 6.62774 9.38529L6.52978 9.33712C4.80192 8.4748 3.24267 7.31218 1.92269 5.90227C1.88254 5.86052 1.8167 5.85731 1.77335 5.89746C1.75247 5.91673 1.73962 5.94563 1.73962 5.97454L1.74284 10.9413V11.3444C1.74284 11.5788 1.85845 11.7972 2.05276 11.9273C3.31654 12.772 4.80353 13.22 6.32424 13.2168Z"
        fill="#3370FF"
      />
      <path
        d="M14.8656 6.21539C13.8844 5.73525 12.7619 5.63248 11.7101 5.92795C11.6652 5.94079 11.6218 5.95364 11.5784 5.96649C11.5479 5.97612 11.5174 5.98576 11.4853 5.997C11.4243 6.01787 11.3633 6.04036 11.3039 6.06284C11.1963 6.10459 11.0919 6.15116 10.9875 6.20094C10.8783 6.25393 10.7707 6.31174 10.6663 6.37276C10.5588 6.43539 10.456 6.50283 10.3548 6.57509C10.2825 6.62648 10.2119 6.67947 10.1428 6.73407C10.0674 6.79509 9.99511 6.85611 9.92445 6.92195C9.88591 6.95728 9.84898 6.99261 9.81044 7.02954L9.61453 7.22224L9.47482 7.36034L9.32227 7.51129L9.17614 7.65581L9.02038 7.80997L8.83892 7.98982L8.70564 8.1215L8.66067 8.16485C8.6398 8.18573 8.61732 8.20821 8.59483 8.22909L8.56272 8.2612L8.51294 8.30777C8.49367 8.32544 8.476 8.34149 8.45673 8.35916C7.97338 8.80397 7.43383 9.18455 6.85413 9.49447L6.9585 9.54265L7.0404 9.58119L7.12069 9.61812L7.19938 9.65345L7.28609 9.69199L7.38565 9.73534L7.482 9.77549L7.60725 9.82688L7.70842 9.86863C7.75981 9.8895 7.8128 9.91038 7.86419 9.93125C7.91236 9.95052 7.96214 9.9698 8.01192 9.98907C8.04886 10.0035 8.08579 10.0164 8.12272 10.0308C8.18696 10.0549 8.25119 10.0774 8.31382 10.1015L8.41016 10.1368C8.45513 10.1529 8.50009 10.1689 8.54666 10.185L8.65907 10.2235C8.71366 10.2412 8.76826 10.2604 8.82447 10.2781C8.88228 10.2974 8.94008 10.315 8.99789 10.3343C9.06855 10.3568 9.14081 10.3777 9.21147 10.4002C9.25964 10.4146 9.30782 10.4291 9.35439 10.4419C9.45073 10.4692 9.54708 10.4965 9.64343 10.5222C9.67876 10.5318 9.71248 10.5399 9.74781 10.5495C9.81365 10.5656 9.87949 10.5784 9.94533 10.5912C10.0208 10.6041 10.0963 10.6153 10.1717 10.6234C10.2745 10.6346 10.3757 10.641 10.4769 10.6426C10.5684 10.6442 10.6599 10.641 10.7498 10.6346C10.8366 10.6282 10.9217 10.6185 11.0052 10.6057C11.1208 10.588 11.2364 10.5623 11.3504 10.5318C11.4259 10.511 11.5014 10.4869 11.5752 10.4596C11.6427 10.4355 11.7101 10.4082 11.776 10.3777C11.8514 10.344 11.9269 10.3054 11.9992 10.2653C12.0345 10.246 12.0698 10.2251 12.1052 10.2026C12.1405 10.1818 12.1726 10.1593 12.2047 10.1384C12.2561 10.1031 12.3075 10.0677 12.3573 10.0292C12.4006 9.99709 12.4424 9.96337 12.4825 9.92804C12.5548 9.86542 12.6254 9.79797 12.6929 9.72732C12.7266 9.69199 12.7587 9.65666 12.7908 9.61973C12.831 9.57316 12.8711 9.52498 12.9081 9.47681C12.9386 9.43827 12.9675 9.39812 12.9964 9.35637C13.0767 9.24075 13.1505 9.12032 13.2164 8.99506L13.2919 8.84572L13.9631 7.50807L13.9711 7.49202C14.1927 7.01348 14.4946 6.58312 14.8656 6.21539Z"
        fill="#133C9A"
      />
    </svg>
  );
}

function ProviderIcon({ providerId, size = 16 }: { providerId?: AuthProviderId; size?: number }) {
  if (providerId === 'feishu') {
    return <FeishuWingMark size={size} />;
  }
  return <KeyRound size={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function buildProviderLoginOptions(params: {
  activeProvider?: AuthProviderId;
  selectedPersonaId: string;
  postLoginPath: string;
  prompt?: 'consent' | 'login' | 'select_account';
}): BiShellLoginOptions | null {
  const { activeProvider, selectedPersonaId, postLoginPath, prompt } = params;
  if (!activeProvider) return null;
  if (activeProvider === 'mock') {
    if (!selectedPersonaId) return null;
    return {
      provider: 'mock',
      personaId: selectedPersonaId,
      returnTo: postLoginPath,
    };
  }
  return {
    provider: activeProvider,
    returnTo: postLoginPath,
    ...(prompt ? { prompt } : {}),
  };
}

function resolveAccountInitials(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0]!)[0] ?? '';
    const second = Array.from(parts[1]!)[0] ?? '';
    return `${first}${second}`.toUpperCase() || '?';
  }
  return (Array.from(trimmed)[0] ?? '?').toUpperCase();
}

export interface ResolvedPersonaRoleBadge {
  readonly label: string;
  readonly tone: MockPersonaRoleTone;
}

const VALID_PERSONA_ROLE_TONES = new Set<MockPersonaRoleTone>([
  'neutral',
  'info',
  'warning',
  'danger',
  'success',
  'accent',
]);

function sanitizePersonaRoleText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function formatFallbackRoleCode(code: string, locale: Locale): string {
  const cleaned = sanitizePersonaRoleText(code);
  if (!cleaned) return '';
  const normalized = cleaned.toLowerCase();
  const isZh = locale === 'zh';
  if (normalized === 'platform_admin' || normalized === 'admin') {
    return isZh ? '管理员' : 'Admin';
  }
  if (normalized === 'platform_user' || normalized === 'member' || normalized === 'user') {
    return isZh ? '成员' : 'Member';
  }
  return normalized
    .replace(/[_-]+/g, ' ')
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

export function resolvePersonaRoleBadge(
  persona: Partial<Pick<MockPersonaSummary, 'role' | 'roleLabel' | 'roleTone' | 'roles'>> | null | undefined,
  locale: Locale,
): ResolvedPersonaRoleBadge | null {
  if (!persona || typeof persona !== 'object') {
    return null;
  }
  const cleanRoles = Array.isArray(persona.roles)
    ? persona.roles.map(sanitizePersonaRoleText).filter(Boolean)
    : [];
  const cleanRole = sanitizePersonaRoleText(persona.role);
  const hasPlatformAdmin = cleanRoles.some((r) => r.toLowerCase() === 'platform_admin');
  const isAdmin = hasPlatformAdmin || cleanRole.toLowerCase() === 'platform_admin';
  const defaultTone: MockPersonaRoleTone = isAdmin ? 'accent' : 'neutral';
  const tone: MockPersonaRoleTone =
    typeof persona.roleTone === 'string' &&
    VALID_PERSONA_ROLE_TONES.has(persona.roleTone as MockPersonaRoleTone)
      ? (persona.roleTone as MockPersonaRoleTone)
      : defaultTone;

  if (persona.roleLabel !== undefined && persona.roleLabel !== null) {
    let label = '';
    if (typeof persona.roleLabel === 'string') {
      label = sanitizePersonaRoleText(persona.roleLabel);
    } else if (typeof persona.roleLabel === 'object') {
      const zh = sanitizePersonaRoleText((persona.roleLabel as { zh?: unknown }).zh);
      const en = sanitizePersonaRoleText((persona.roleLabel as { en?: unknown }).en);
      label = locale === 'zh' ? zh || en : en || zh;
    }
    if (label) {
      return { label, tone };
    }
  }

  if (cleanRole.length > 0) {
    const label = formatFallbackRoleCode(cleanRole, locale);
    if (label) {
      return { label, tone };
    }
  }

  if (hasPlatformAdmin) {
    return { label: locale === 'zh' ? '管理员' : 'Admin', tone };
  }

  for (const roleItem of cleanRoles) {
    const label = formatFallbackRoleCode(roleItem, locale);
    if (label) {
      return { label, tone };
    }
  }

  return null;
}

const ALLOWLIST_DENIED_COPY = {
  zh: '当前账号不在平台登录白名单内，请联系管理员开通访问权限',
  en: 'Your account is not in the platform login allowlist. Please contact an administrator for access.',
} as const;

function isAllowlistDeniedCode(code?: string | null): boolean {
  if (!code) return false;
  const lower = code.trim().toLowerCase();
  return lower === 'login_not_allowed' || lower === 'not_in_allowlist';
}

function readUrlAllowlistError(): boolean {
  if (typeof window === 'undefined' || !window.location?.search) {
    return false;
  }
  const params = new URLSearchParams(window.location.search);
  return (
    isAllowlistDeniedCode(params.get('auth_error')) ||
    isAllowlistDeniedCode(params.get('error'))
  );
}

export interface LoginPageCopy {
  readonly title?: string;
  readonly subtitle?: string;
  readonly ssoButton?: string;
  readonly ssoRedirecting?: string;
  readonly continueAsPrefix?: string;
  readonly continueAsSuffix?: string;
  readonly switchAccount?: string;
  readonly removeAccount?: string;
  readonly backToRemembered?: string;
  readonly guestButton?: string;
  readonly builtWithLabel?: string;
  readonly statusPageLabel?: string;
}

export interface AppLoginPageProps {
  readonly plugin: BiDomainPlugin;
  readonly locale: Locale;
  readonly onToggleLocale: () => void;
  readonly resolvedScheme?: ColorScheme;
  readonly onSetTheme?: (scheme: ColorScheme) => void;
  readonly authPhase?: BiShellAuthPhase;
  readonly providers: AuthProvidersResponse | null;
  readonly loadingProviders?: boolean;
  readonly providersError?: string | null;
  readonly notice?: BiShellNotice | null;
  readonly postLoginPath?: string;
  readonly apiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly onRetryProviders?: () => void;
  readonly onLoginWithProvider: (options?: BiShellLoginOptions) => void;
  readonly allowGuestLogin?: boolean;
  readonly onGuestLogin?: (returnTo?: string) => Promise<BiShellGuestLoginResult>;
  readonly rememberedAccount?: RememberedAccountProfile | null;
  readonly onClearRememberedAccount?: () => void;
  readonly onOpenStatus?: () => void;
  readonly statusPageUrl?: string | null;
  readonly statusPageEnvRecord?: Readonly<Record<string, unknown>>;
  readonly brandLogo?: ReactNode;
  readonly copy?: LoginPageCopy;
  readonly clientAuthHooks?: readonly ClientAuthProviderHook[];
  readonly useMockPostLogin?: boolean;
}

export function AppLoginPage({
  plugin,
  locale,
  onToggleLocale,
  resolvedScheme = 'light',
  onSetTheme,
  authPhase = 'unauthenticated',
  providers,
  loadingProviders = false,
  providersError = null,
  notice = null,
  postLoginPath = '/',
  apiBaseUrl,
  fetchImpl,
  onRetryProviders,
  onLoginWithProvider,
  allowGuestLogin = false,
  onGuestLogin,
  rememberedAccount = null,
  onClearRememberedAccount,
  onOpenStatus,
  statusPageUrl,
  statusPageEnvRecord,
  brandLogo,
  copy,
  clientAuthHooks,
  useMockPostLogin = true,
}: AppLoginPageProps) {
  const [ssoPhase, setSsoPhase] = useState<SsoPhase>('idle');
  const [guestPending, setGuestPending] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [pickingAnotherAccount, setPickingAnotherAccount] = useState<boolean>(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState<boolean>(false);
  const [failedPersonaAvatars, setFailedPersonaAvatars] = useState<Readonly<Record<string, boolean>>>({});

  const mockPersonas = useMemo(() => providers?.mockPersonas ?? [], [providers?.mockPersonas]);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>('');
  const activePersonaId = mockPersonas.some((p) => p.personaId === selectedPersonaId)
    ? selectedPersonaId
    : (mockPersonas[0]?.personaId ?? '');

  const activeProvider = providers?.activeProvider;
  const isCheckingSession = authPhase === 'checking' || loadingProviders;
  const busy = ssoPhase !== 'idle' || guestPending || isCheckingSession;
  const isMock = activeProvider === 'mock';
  const showMockPersonaLogin = isMock && providers?.supportsMockLogin !== false;
  const showPrimarySso = !isMock || showMockPersonaLogin;
  const canSubmitMock = !showMockPersonaLogin || Boolean(activePersonaId);
  const showGuestAction =
    allowGuestLogin === true &&
    providers?.guestEnabled === true &&
    typeof onGuestLogin === 'function';

  const usableRememberedAccount = useMemo(() => {
    if (!rememberedAccount || !activeProvider) {
      return null;
    }
    if (rememberedAccount.providerId !== activeProvider) {
      return null;
    }
    if (activeProvider === 'mock') {
      if (!showMockPersonaLogin || !rememberedAccount.personaId) {
        return null;
      }
      if (!mockPersonas.some((p) => p.personaId === rememberedAccount.personaId)) {
        return null;
      }
    }
    return rememberedAccount;
  }, [activeProvider, mockPersonas, rememberedAccount, showMockPersonaLogin]);

  useEffect(() => {
    setAvatarLoadFailed(false);
    if (!usableRememberedAccount) {
      setPickingAnotherAccount(false);
    }
  }, [usableRememberedAccount?.avatarUrl, usableRememberedAccount?.displayName, usableRememberedAccount]);

  const showRememberedCard = Boolean(usableRememberedAccount) && !pickingAnotherAccount;

  const isZh = locale === 'zh';
  const brandName = resolveBrandName(plugin.brand.name, locale);
  const brandMarkSeed = resolveBrandName(plugin.brand.name, plugin.brand.defaultLocale);
  const title = copy?.title ?? brandName;
  const continueAsPrefix = copy?.continueAsPrefix ?? (isZh ? '以 ' : 'Continue as ');
  const continueAsSuffix = copy?.continueAsSuffix ?? (isZh ? ' 继续' : '');
  const switchAccountLabel = copy?.switchAccount ?? (isZh ? '切换其他账号' : 'Use another account');
  const removeAccountLabel = copy?.removeAccount ?? (isZh ? '移除记录' : 'Remove');
  const backToRememberedLabel =
    copy?.backToRemembered ?? (isZh ? '返回已记住账号' : 'Back to remembered account');
  const ssoRedirectingLabel =
    copy?.ssoRedirecting ?? (isZh ? '正在跳转至单点登录…' : 'Redirecting to SSO…');
  const statusPageLabel = copy?.statusPageLabel ?? (isZh ? '服务状态' : 'System Status');
  const builtWithLabel =
    copy?.builtWithLabel ?? plugin.shell?.builtWithLabel?.[locale] ?? null;

  const resolvePrimarySsoButtonLabel = (): string => {
    if (isMock) {
      return copy?.ssoButton ?? (isZh ? '登录' : 'Sign in');
    }
    if (activeProvider === 'feishu') {
      return copy?.ssoButton ?? (isZh ? '使用飞书账号登录' : 'Sign in with Feishu');
    }
    if (providers?.providerDisplayName) {
      return isZh
        ? `使用 ${providers.providerDisplayName} 登录`
        : `Sign in with ${providers.providerDisplayName}`;
    }
    return copy?.ssoButton ?? (isZh ? '使用单点登录' : 'Sign in with SSO');
  };

  const handleLoginTrigger = async (overrides?: {
    readonly personaId?: string;
    readonly prompt?: 'consent' | 'login' | 'select_account';
  }) => {
    if (busy) return;
    const loginOptions = buildProviderLoginOptions({
      activeProvider,
      selectedPersonaId: overrides?.personaId ?? activePersonaId,
      postLoginPath,
      prompt: overrides?.prompt,
    });
    if (!loginOptions) return;

    const hooks = clientAuthHooks ?? getRegisteredClientAuthHooks(loginOptions.provider);
    for (const hook of hooks) {
      if (hook.providerId === loginOptions.provider) {
        hook.onBeforeManualLogin?.();
      }
    }

    setLoginError(null);
    setSsoPhase('redirecting');

    const mockFetch =
      fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
    if (useMockPostLogin && loginOptions.provider === 'mock' && mockFetch) {
      const normalizedBase = apiBaseUrl ? apiBaseUrl.trim().replace(/\/+$/, '') : '';
      const endpoint = `${normalizedBase === '/' ? '' : normalizedBase}/api/auth/mock/login`;
      try {
        const res = await mockFetch(endpoint, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            personaId: loginOptions.personaId,
            returnTo: loginOptions.returnTo ?? postLoginPath,
          }),
        });
        if (res.ok) {
          onRetryProviders?.();
          return;
        }
        let payload: { code?: string } | null = null;
        try {
          payload = (await res.json()) as { code?: string } | null;
        } catch {
          payload = null;
        }
        setSsoPhase('idle');
        if (res.status === 403 && isAllowlistDeniedCode(payload?.code)) {
          setLoginError(ALLOWLIST_DENIED_COPY[locale]);
          return;
        }
        setLoginError(
          isZh
            ? '登录请求未完成，请稍后重试。'
            : 'Sign-in could not be completed. Please try again.',
        );
        return;
      } catch {
        setSsoPhase('idle');
        setLoginError(
          isZh ? '网络异常，请稍后重试。' : 'Network error. Please try again.',
        );
        return;
      }
    }

    onLoginWithProvider(loginOptions);
  };

  const handleGuestLogin = async () => {
    if (busy || !onGuestLogin) return;
    setLoginError(null);
    setGuestPending(true);
    try {
      const result = await onGuestLogin(postLoginPath);
      if (!result.ok) {
        setLoginError(
          result.message ||
            (isZh
              ? '访客登录暂不可用，请使用企业账号登录。'
              : 'Guest sign-in is currently unavailable. Please sign in with SSO.'),
        );
      }
    } catch {
      setLoginError(isZh ? '网络异常，请稍后重试。' : 'Network error. Please try again.');
    } finally {
      setGuestPending(false);
    }
  };

  const handleSwitchAccount = () => {
    if (busy) return;
    setLoginError(null);
    if (isMock) {
      setPickingAnotherAccount(true);
      return;
    }
    void handleLoginTrigger({ prompt: 'consent' });
  };

  const handleRemoveRememberedAccount = () => {
    if (busy) return;
    setLoginError(null);
    setPickingAnotherAccount(false);
    onClearRememberedAccount?.();
  };

  const nextTheme: ColorScheme = resolvedScheme === 'dark' ? 'light' : 'dark';
  const resolvedAuthNotice = useMemo(() => {
    if (notice) {
      if (isAllowlistDeniedCode(notice.code)) {
        return {
          ...notice,
          tone: 'danger' as const,
          text: ALLOWLIST_DENIED_COPY[locale],
        };
      }
      if (notice.code) {
        const hooks = clientAuthHooks ?? getRegisteredClientAuthHooks();
        for (const hook of hooks) {
          const formatted = hook.formatNotice?.(notice.code, locale);
          if (formatted) {
            return formatted;
          }
        }
      }
      return notice;
    }
    if (readUrlAllowlistError()) {
      return {
        kind: 'auth_error' as const,
        tone: 'danger' as const,
        text: ALLOWLIST_DENIED_COPY[locale],
      };
    }
    return null;
  }, [clientAuthHooks, locale, notice]);

  return (
    <div className={styles.page}>
      <div className={styles.topActions}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={styles.utilBtn}
          aria-label={isZh ? 'Switch to English' : '切换至简体中文'}
          onClick={onToggleLocale}
        >
          {isZh ? 'EN' : '中文'}
        </Button>
        {onSetTheme && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`${styles.utilBtn} ${styles.utilBtnIcon}`}
            aria-label={
              nextTheme === 'dark'
                ? isZh
                  ? '切换至深色模式'
                  : 'Switch to dark mode'
                : isZh
                  ? '切换至浅色模式'
                  : 'Switch to light mode'
            }
            onClick={() => onSetTheme(nextTheme)}
          >
            {resolvedScheme === 'dark' ? (
              <Sun size={15} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Moon size={15} strokeWidth={1.75} aria-hidden="true" />
            )}
          </Button>
        )}
      </div>

      <section className={styles.authPanel} aria-label={title}>
        <header className={styles.brandHeader}>
          {brandLogo ?? <ScreenShellMark name={brandMarkSeed} size={32} />}
          <h1 className={styles.title}>{title}</h1>
          {copy?.subtitle ? <p className={styles.subtitle}>{copy.subtitle}</p> : null}
        </header>

        <div className={styles.unifiedBody}>
          {resolvedAuthNotice && (
            <div
              className={styles.noticeBanner}
              data-tone={resolvedAuthNotice.tone}
              role="status"
              aria-live="polite"
            >
              <span>{resolvedAuthNotice.text}</span>
            </div>
          )}

          {providersError && (
            <div className={styles.noticeBanner} data-tone="danger" role="alert">
              <span>{providersError}</span>
              {onRetryProviders && (
                <div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onRetryProviders}
                  >
                    {isZh ? '重新加载认证配置' : 'Retry loading providers'}
                  </Button>
                </div>
              )}
            </div>
          )}

          {isCheckingSession && (
            <div className={styles.statusLine} role="status" aria-live="polite">
              <Loader2 size={14} strokeWidth={2} className={styles.spinner} aria-hidden="true" />
              <span>
                {loadingProviders
                  ? isZh
                    ? '正在检测身份认证方式…'
                    : 'Checking identity providers…'
                  : isZh
                    ? '正在验证登录状态…'
                    : 'Verifying session…'}
              </span>
            </div>
          )}

          {!isCheckingSession && activeProvider && (
            <>
              {showRememberedCard && usableRememberedAccount ? (
                <div className={styles.rememberedSection} data-testid="remembered-account-card">
                  <button
                    type="button"
                    className={styles.rememberedContinueBtn}
                    data-testid="remembered-account-continue"
                    disabled={busy}
                    onClick={() => {
                      void handleLoginTrigger({
                        ...(usableRememberedAccount.personaId
                          ? { personaId: usableRememberedAccount.personaId }
                          : {}),
                      });
                    }}
                  >
                    <span className={styles.accountAvatarWrap} aria-hidden="true">
                      {usableRememberedAccount.avatarUrl && !avatarLoadFailed ? (
                        <img
                          src={usableRememberedAccount.avatarUrl}
                          alt=""
                          className={styles.accountAvatarImg}
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarLoadFailed(true)}
                        />
                      ) : (
                        <span className={styles.accountAvatarFallback}>
                          {resolveAccountInitials(usableRememberedAccount.displayName)}
                        </span>
                      )}
                    </span>
                    <span className={styles.rememberedIdentity}>
                      <span className={styles.rememberedPrimaryRow}>
                        <span className={styles.rememberedPrimaryText}>
                          {`${continueAsPrefix}${usableRememberedAccount.displayName}${continueAsSuffix}`}
                        </span>
                        {(() => {
                          if (!usableRememberedAccount.personaId) return null;
                          const matchedPersona = mockPersonas.find(
                            (p) => p.personaId === usableRememberedAccount.personaId,
                          );
                          const badge = matchedPersona
                            ? resolvePersonaRoleBadge(matchedPersona, locale)
                            : null;
                          if (!badge) return null;
                          return (
                            <span
                              className={styles.personaRoleBadge}
                              data-tone={badge.tone}
                              data-testid="remembered-account-role-badge"
                            >
                              {badge.label}
                            </span>
                          );
                        })()}
                      </span>
                      {usableRememberedAccount.email && (
                        <span className={styles.rememberedEmail}>
                          {usableRememberedAccount.email}
                        </span>
                      )}
                    </span>
                    <span className={styles.rememberedProviderMark} aria-hidden="true">
                      {ssoPhase === 'redirecting' ? (
                        <Loader2 size={16} strokeWidth={2} className={styles.spinner} />
                      ) : (
                        <ProviderIcon providerId={activeProvider} size={18} />
                      )}
                    </span>
                  </button>

                  <div className={styles.rememberedActions}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className={styles.rememberedActionBtn}
                      data-testid="remembered-account-switch"
                      disabled={busy}
                      onClick={handleSwitchAccount}
                    >
                      <span>{switchAccountLabel}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className={styles.rememberedRemoveBtn}
                      data-testid="remembered-account-remove"
                      disabled={busy}
                      onClick={handleRemoveRememberedAccount}
                    >
                      <UserRoundX size={13} strokeWidth={1.75} aria-hidden="true" />
                      <span>{removeAccountLabel}</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {showMockPersonaLogin && (
                    <div className={styles.personaSection}>
                      <div className={styles.personaHeader}>
                        <p className={styles.personaLabel}>
                          {isZh ? '选择账号' : 'Select an account'}
                        </p>
                      </div>

                      {mockPersonas.length === 0 ? (
                        <div className={styles.noticeBanner} data-tone="warning">
                          <span>
                            {isZh ? '暂无可用账号。' : 'No accounts available.'}
                          </span>
                        </div>
                      ) : (
                        <ScrollArea
                          axis="vertical"
                          className={styles.personaList}
                          viewportClassName={styles.personaListViewport}
                          role="radiogroup"
                          aria-label={isZh ? '选择账号' : 'Select an account'}
                        >
                          {mockPersonas.map((persona) => {
                            const selected = persona.personaId === activePersonaId;
                            const showPersonaAvatar =
                              Boolean(persona.avatarUrl) &&
                              !failedPersonaAvatars[persona.personaId];
                            const roleBadge = resolvePersonaRoleBadge(persona, locale);
                            return (
                              <button
                                key={persona.personaId}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                data-selected={selected ? 'true' : undefined}
                                data-testid={`login-persona-${persona.personaId}`}
                                className={styles.personaOption}
                                disabled={busy}
                                onClick={() => setSelectedPersonaId(persona.personaId)}
                              >
                                <span className={styles.personaAvatarWrap} aria-hidden="true">
                                  {showPersonaAvatar ? (
                                    <img
                                      src={persona.avatarUrl}
                                      alt=""
                                      className={styles.accountAvatarImg}
                                      referrerPolicy="no-referrer"
                                      onError={() =>
                                        setFailedPersonaAvatars((prev) => ({
                                          ...prev,
                                          [persona.personaId]: true,
                                        }))
                                      }
                                    />
                                  ) : (
                                    <span className={styles.accountAvatarFallback}>
                                      {resolveAccountInitials(persona.displayName)}
                                    </span>
                                  )}
                                </span>
                                <span className={styles.personaName}>{persona.displayName}</span>
                                {roleBadge ? (
                                  <span
                                    className={styles.personaRoleBadge}
                                    data-tone={roleBadge.tone}
                                    data-testid={`login-persona-role-${persona.personaId}`}
                                  >
                                    {roleBadge.label}
                                  </span>
                                ) : null}
                              </button>
                            );
                          })}
                        </ScrollArea>
                      )}
                    </div>
                  )}

                  <div className={styles.actionStack}>
                    {showPrimarySso && (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        className={`${styles.fullBtn} ${styles.ssoBtn}`}
                        data-testid="login-primary-sso-btn"
                        disabled={busy || !canSubmitMock}
                        onClick={() => {
                          void handleLoginTrigger();
                        }}
                      >
                        <ProviderIcon providerId={activeProvider} size={16} />
                        <span>{resolvePrimarySsoButtonLabel()}</span>
                      </Button>
                    )}

                    {showGuestAction && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        className={`${styles.fullBtn} ${styles.ssoBtn}`}
                        data-testid="guest-login-btn"
                        disabled={busy}
                        loading={guestPending}
                        onClick={() => {
                          void handleGuestLogin();
                        }}
                      >
                        <UserRound size={15} strokeWidth={1.75} aria-hidden="true" />
                        <span>
                          {copy?.guestButton ?? (isZh ? '访客直接进入' : 'Continue as Guest')}
                        </span>
                      </Button>
                    )}

                    {usableRememberedAccount && pickingAnotherAccount && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className={styles.fullBtn}
                        data-testid="remembered-account-back"
                        disabled={busy}
                        onClick={() => setPickingAnotherAccount(false)}
                      >
                        <span>{backToRememberedLabel}</span>
                      </Button>
                    )}
                  </div>
                </>
              )}

              {loginError && (
                <div className={styles.noticeBanner} data-tone="danger" role="alert">
                  <span>{loginError}</span>
                </div>
              )}

              {ssoPhase === 'redirecting' && (
                <div className={styles.statusLine} role="status" aria-live="polite">
                  <Loader2 size={14} strokeWidth={2} className={styles.spinner} aria-hidden="true" />
                  <span>{ssoRedirectingLabel}</span>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {(() => {
        const externalStatusUrl = resolveConfiguredStatusPageUrl(
          statusPageUrl,
          statusPageEnvRecord,
        );
        const hasStatus = Boolean(externalStatusUrl || onOpenStatus);
        if (!builtWithLabel && !hasStatus) return null;
        return (
          <footer className={styles.pageFooter}>
            {builtWithLabel ? <span>{builtWithLabel}</span> : null}
            {builtWithLabel && hasStatus ? (
              <span className={styles.footerDot} aria-hidden="true">·</span>
            ) : null}
            {externalStatusUrl ? (
              <a
                href={externalStatusUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.statusLink}
                data-testid="login-status-page-link"
                data-status-link-mode="external"
              >
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{statusPageLabel}</span>
              </a>
            ) : onOpenStatus ? (
              <a
                href="/status"
                className={styles.statusLink}
                data-testid="login-status-page-link"
                data-status-link-mode="in-app"
                onClick={(event) => {
                  event.preventDefault();
                  onOpenStatus();
                }}
              >
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{statusPageLabel}</span>
              </a>
            ) : null}
          </footer>
        );
      })()}
    </div>
  );
}

export { AppLoginPage as LoginPage };
export default AppLoginPage;
