import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  ApiErrorEnvelope,
  AuthMockLoginResponse,
  AuthProvidersResponse,
  AuthRefreshResponse,
  AuthSessionView,
  AuthUserIdentity,
  BiDomainPlugin,
  BiShellAuthPhase,
  BiShellLoginOptions,
  BiShellNotice,
  BiShellRuntimeContext,
  Locale,
} from '@local-bi/contracts';
import {
  DEFAULT_INDEXEDDB_CACHE_NAME,
  HeartbeatGuard,
  QueryCoordinator,
  createCrossTabPurgeChannel,
} from '@local-bi/analytics-core';
import { AppShellHost } from './AppShell.tsx';
import {
  DEFAULT_PRESERVED_LOCAL_KEYS,
  REMEMBERED_ACCOUNT_STORAGE_KEY,
  buildSsoLoginUrl,
  createSingleFlightRefresher,
  fetchAuthProviders,
  fetchCurrentSession,
  fetchHeartbeatWithSilentRefresh,
  isExplicitPurgePayload,
  isPolicyRevisionStalePayload,
  logoutSession,
  purgeLocalAuthAndDataCaches,
  refreshAccessToken,
  sanitizeClientReturnTo,
  type AuthClientOptions,
  type RefreshAccessTokenResult,
  type SingleFlightRefresher,
} from './auth/auth-client.ts';
import {
  getRegisteredClientAuthHooks,
  type ClientAuthProviderHook,
  type ClientSilentAuthContext,
} from './auth/client-auth-hooks.ts';
import { DomainPluginProvider } from './domain-context.tsx';
import { createDomainStorage } from './storage.ts';

export interface FeishuH5SsoConfig {
  readonly enabled?: boolean;
  readonly sdkUrl?: string;
  readonly timeoutMs?: number;
}

export interface BiShellAuthConfig {
  readonly enabled?: boolean;
  readonly apiBaseUrl?: string;
  readonly heartbeatIntervalMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly onClearCaches?: () => Promise<void> | void;
  readonly onNavigate?: (url: string) => void;
  /** Pluggable client auth provider hooks (e.g. mobile/H5 JSSDK silent SSO). */
  readonly clientAuthHooks?: readonly ClientAuthProviderHook[];
  /** Optional per-provider configuration passed to matching client auth hooks. */
  readonly providerHookOptions?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** @deprecated Pass `providerHookOptions: { feishu: ... }` and register the Feishu H5 hook. */
  readonly feishuH5Sso?: FeishuH5SsoConfig;
}

export interface BiShellAppProps {
  readonly plugin: BiDomainPlugin;
  readonly auth?: BiShellAuthConfig;
}

type NoticeState =
  | { readonly kind: 'purged' }
  | { readonly kind: 'expired' }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'auth_error'; readonly code: string };

type SilentRefreshOutcome =
  | { readonly kind: 'ok'; readonly data: AuthRefreshResponse }
  | { readonly kind: 'purged' }
  | { readonly kind: 'expired' }
  | { readonly kind: 'transient_error' }
  | { readonly kind: 'aborted' };

interface AuthBaseline {
  readonly securityEpoch?: number | null;
  readonly permHash?: string | null;
  readonly policyRevision?: number | null;
}

function isPolicyRevisionAdvance(baseline: AuthBaseline, candidate: AuthBaseline): boolean {
  const epochStable =
    baseline.securityEpoch == null ||
    candidate.securityEpoch == null ||
    candidate.securityEpoch === baseline.securityEpoch;
  if (!epochStable || typeof candidate.policyRevision !== 'number') {
    return false;
  }
  if (typeof baseline.policyRevision === 'number') {
    return candidate.policyRevision > baseline.policyRevision;
  }
  // If baseline policyRevision was omitted during initial boot, a positive revision > 1
  // with an unchanged securityEpoch represents a legitimate policy hot-reload rather than drift.
  return candidate.policyRevision > 1;
}

function hasBaselineDrift(baseline: AuthBaseline, candidate: AuthBaseline): boolean {
  const epochDrifted =
    baseline.securityEpoch != null &&
    candidate.securityEpoch != null &&
    candidate.securityEpoch !== baseline.securityEpoch;
  if (epochDrifted) {
    return true;
  }
  const permDrifted =
    baseline.permHash != null &&
    candidate.permHash != null &&
    candidate.permHash !== baseline.permHash;
  if (!permDrifted) {
    return false;
  }
  return !isPolicyRevisionAdvance(baseline, candidate);
}

function dispatchPolicyRevisionEvent(permHash: string, policyRevision: number): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.dispatchEvent(
    new CustomEvent('bi:policy-revision', {
      detail: { permHash, policyRevision },
    }),
  );
}

const DEFAULT_HEARTBEAT_INTERVAL_MS = 120_000;

const SHELL_COPY = {
  zh: {
    checkingTitle: '正在验证登录状态...',
    providersError: '无法加载身份认证配置，请检查后端服务状态。',
    sessionPurged: '会话已失效或权限已变更，本地缓存已清理，请重新登录。',
    sessionExpired: '登录状态已过期，请重新登录。',
    signedOut: '您已安全退出登录。',
    authErrorPrefix: '单点登录未完成：',
    signOut: '退出登录',
    signingOut: '正在退出...',
    demoUser: '合成身份',
    adminRole: '管理员',
    memberRole: '成员',
    switchLocale: 'Switch to English',
  },
  en: {
    checkingTitle: 'Verifying session...',
    providersError: 'Failed to load authentication providers. Check API availability.',
    sessionPurged: 'Session was revoked or permissions changed. Local caches were cleared; please sign in again.',
    sessionExpired: 'Your session expired. Please sign in again.',
    signedOut: 'You have signed out safely.',
    authErrorPrefix: 'Single sign-on did not complete: ',
    signOut: 'Sign out',
    signingOut: 'Signing out...',
    demoUser: 'Demo',
    adminRole: 'Admin',
    memberRole: 'Member',
    switchLocale: '切换中文',
  },
} as const;

function isCurrentPathPublicStatus(): boolean {
  if (typeof window === 'undefined' || !window.location?.pathname) {
    return false;
  }
  return window.location.pathname.replace(/\/+$/, '') === '/status';
}

function readInitialAuthError(): NoticeState | null {
  if (typeof window === 'undefined' || !window.location) {
    return null;
  }
  const params = new URLSearchParams(window.location.search);
  const rawAuthError = params.get('auth_error');
  const rawError = params.get('error');
  const rawCode =
    rawAuthError ||
    (rawError === 'not_in_allowlist' || rawError === 'login_not_allowed'
      ? 'login_not_allowed'
      : null);
  if (!rawCode) {
    return null;
  }
  const sanitized = rawCode.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!sanitized) {
    return null;
  }
  const lower = sanitized.toLowerCase();
  if (lower === 'not_in_allowlist' || lower === 'login_not_allowed') {
    return { kind: 'auth_error', code: 'login_not_allowed' };
  }
  return { kind: 'auth_error', code: sanitized };
}

export function resolveReturnToFromLocation(locationLike: {
  readonly href: string;
}): string {
  const url = new URL(locationLike.href);
  if (url.pathname.replace(/\/+$/, '') === '/login') {
    const rawReturnTo = url.searchParams.get('returnTo');
    if (rawReturnTo) {
      const sanitized = sanitizeClientReturnTo(rawReturnTo);
      if (sanitized !== '/login') {
        return sanitized;
      }
    }
    return '/';
  }
  url.searchParams.delete('auth_error');
  const errParam = url.searchParams.get('error');
  if (errParam === 'not_in_allowlist' || errParam === 'login_not_allowed') {
    url.searchParams.delete('error');
  }
  const qs = url.searchParams.toString();
  const candidate = `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`;
  return sanitizeClientReturnTo(candidate);
}

function resolveCurrentReturnTo(): string {
  if (typeof window === 'undefined' || !window.location) {
    return '/';
  }
  return resolveReturnToFromLocation(window.location);
}

function createAbortError(message: string): Error {
  if (typeof DOMException === 'function') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function normalizeBaseUrl(apiBaseUrl?: string): string {
  if (!apiBaseUrl) {
    return '';
  }
  const trimmed = apiBaseUrl.trim().replace(/\/+$/, '');
  return trimmed === '/' ? '' : trimmed;
}

function resolveProtectedRequestTarget(
  input: RequestInfo | URL,
  apiBaseUrl?: string,
): { readonly target: RequestInfo | URL; readonly rawUrl: string } {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : typeof input === 'object' && input !== null && 'url' in input && typeof input.url === 'string'
          ? input.url
          : '';

  if (!rawUrl || /[\u0000-\u001f\u007f]/.test(rawUrl)) {
    throw createAbortError('Protected request blocked: invalid URL');
  }
  const trimmedRaw = rawUrl.trim();
  if (trimmedRaw.startsWith('//') || trimmedRaw.startsWith('/\\') || trimmedRaw.includes('\\')) {
    throw createAbortError('Protected request blocked: disallowed URL form');
  }

  const fallbackOrigin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
      ? window.location.origin
      : 'http://localhost.invalid';

  const normalizedApiBase = normalizeBaseUrl(apiBaseUrl);
  let baseUrl: URL;
  try {
    baseUrl = normalizedApiBase ? new URL(normalizedApiBase, fallbackOrigin) : new URL(fallbackOrigin);
  } catch {
    throw createAbortError('Protected request blocked: invalid API base URL');
  }

  let resolved: URL;
  try {
    resolved = new URL(trimmedRaw, baseUrl);
  } catch {
    throw createAbortError('Protected request blocked: malformed URL');
  }

  if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
    throw createAbortError('Protected request blocked: unsupported protocol');
  }
  if (resolved.username || resolved.password) {
    throw createAbortError('Protected request blocked: embedded credentials disallowed');
  }
  if (resolved.origin !== baseUrl.origin) {
    throw createAbortError('Protected request blocked: cross-origin target disallowed');
  }

  if (typeof input === 'string') {
    if (trimmedRaw.startsWith('/')) {
      return {
        target: normalizedApiBase ? `${normalizedApiBase}${trimmedRaw}` : trimmedRaw,
        rawUrl: trimmedRaw,
      };
    }
    return { target: resolved.href, rawUrl: trimmedRaw };
  }

  if (input instanceof URL) {
    return { target: resolved, rawUrl: trimmedRaw };
  }

  return { target: input, rawUrl: trimmedRaw };
}

function raceFetchWithAbort(
  fetchPromise: Promise<Response>,
  signal: AbortSignal | null,
): Promise<Response> {
  if (!signal) {
    return fetchPromise;
  }
  if (signal.aborted) {
    fetchPromise.catch(() => undefined);
    return Promise.reject(signal.reason ?? createAbortError('Session aborted'));
  }
  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) {
        return;
      }
      settled = true;
      fetchPromise.catch(() => undefined);
      reject(signal.reason ?? createAbortError('Session aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    fetchPromise.then(
      (res) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function formatNotice(
  notice: NoticeState | null,
  locale: Locale,
  hooks: readonly ClientAuthProviderHook[],
): BiShellNotice | null {
  if (!notice) {
    return null;
  }
  const t = SHELL_COPY[locale];
  switch (notice.kind) {
    case 'purged':
      return { kind: 'purged', tone: 'warning', text: t.sessionPurged };
    case 'expired':
      return { kind: 'expired', tone: 'warning', text: t.sessionExpired };
    case 'signed_out':
      return { kind: 'signed_out', tone: 'info', text: t.signedOut };
    case 'auth_error': {
      const lower = notice.code.toLowerCase();
      if (lower === 'login_not_allowed' || lower === 'not_in_allowlist') {
        return {
          kind: 'auth_error',
          tone: 'danger',
          text:
            locale === 'zh'
              ? '当前账号不在平台登录白名单内，请联系管理员开通访问权限'
              : 'Your account is not in the platform login allowlist. Please contact an administrator for access.',
          code: 'login_not_allowed',
        };
      }
      for (const hook of hooks) {
        const formatted = hook.formatNotice?.(notice.code, locale);
        if (formatted) {
          return formatted;
        }
      }
      return {
        kind: 'auth_error',
        tone: 'danger',
        text: `${t.authErrorPrefix}${notice.code}`,
        code: notice.code,
      };
    }
  }
}

export function BiShellApp({ plugin, auth }: BiShellAppProps) {
  const authEnabled = auth?.enabled ?? true;
  const heartbeatIntervalMs = auth?.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  const clientOptions = useMemo<AuthClientOptions>(
    () => ({
      apiBaseUrl: auth?.apiBaseUrl,
      fetchImpl: auth?.fetchImpl,
    }),
    [auth?.apiBaseUrl, auth?.fetchImpl],
  );

  const storage = useMemo(() => createDomainStorage(plugin.storagePrefix), [plugin.storagePrefix]);
  const coordinatorRef = useRef<QueryCoordinator>(new QueryCoordinator());
  const accessTokenRef = useRef<string | null>(null);
  const onClearCachesRef = useRef(auth?.onClearCaches);
  onClearCachesRef.current = auth?.onClearCaches;
  const onNavigateRef = useRef(auth?.onNavigate);
  onNavigateRef.current = auth?.onNavigate;
  const signingOutRef = useRef(false);
  const mountedRef = useRef(true);
  const bootstrapSeqRef = useRef(0);
  const sessionAbortControllerRef = useRef<AbortController | null>(null);
  const protectedDataBlockedRef = useRef<boolean>(authEnabled);
  const authBaselineRef = useRef<AuthBaseline>({});
  const heartbeatGuardRef = useRef<HeartbeatGuard | null>(null);
  const inFlightPurgeRef = useRef<Promise<void> | null>(null);
  const purgeHooksRef = useRef<Set<() => Promise<void> | void>>(new Set());
  const purgeChannelRef = useRef<ReturnType<typeof createCrossTabPurgeChannel> | null>(null);
  const purgeBroadcastedRef = useRef(false);
  const skipInitialHeartbeatRef = useRef(false);
  const providersLoadedRef = useRef(false);
  const providersInFlightRef = useRef<Promise<AuthProvidersResponse | null> | null>(null);
  const silentSsoAttemptedRef = useRef(false);
  const explicitClientAuthHooks = auth?.clientAuthHooks;
  const providerHookOptions = useMemo<
    Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined
  >(() => {
    const base = auth?.providerHookOptions;
    const legacyFeishu = auth?.feishuH5Sso;
    if (!base && !legacyFeishu) {
      return undefined;
    }
    return {
      ...(base ?? {}),
      ...(legacyFeishu
        ? {
            feishu: {
              ...(base?.feishu ?? {}),
              ...(legacyFeishu.enabled !== undefined ? { enabled: legacyFeishu.enabled } : {}),
              ...(legacyFeishu.sdkUrl !== undefined ? { sdkUrl: legacyFeishu.sdkUrl } : {}),
              ...(legacyFeishu.timeoutMs !== undefined
                ? { timeoutMs: legacyFeishu.timeoutMs }
                : {}),
            },
          }
        : {}),
    };
  }, [auth?.providerHookOptions, auth?.feishuH5Sso]);
  const resolveActiveClientAuthHooks = useCallback(
    (): readonly ClientAuthProviderHook[] =>
      explicitClientAuthHooks ?? getRegisteredClientAuthHooks(),
    [explicitClientAuthHooks],
  );
  const singleFlightRefresherRef = useRef<{
    options: AuthClientOptions;
    refresher: SingleFlightRefresher;
  } | null>(null);

  const getSingleFlightRefresher = useCallback((): SingleFlightRefresher => {
    const current = singleFlightRefresherRef.current;
    if (current && current.options === clientOptions) {
      return current.refresher;
    }
    current?.refresher.reset();
    const refresher = createSingleFlightRefresher(clientOptions);
    singleFlightRefresherRef.current = { options: clientOptions, refresher };
    return refresher;
  }, [clientOptions]);

  useEffect(() => {
    return () => {
      singleFlightRefresherRef.current?.refresher.reset();
    };
  }, [clientOptions]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionAbortControllerRef.current?.abort(createAbortError('Session unmounted'));
    };
  }, []);

  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = storage.get('locale');
    return saved === 'en' || saved === 'zh' ? saved : plugin.brand.defaultLocale;
  });
  const [privacyMask, setPrivacyMaskState] = useState<boolean>(() => {
    const saved = storage.get('privacyMask') ?? storage.get('privacy-mask-v1');
    return saved === 'true';
  });

  const [authPhase, setAuthPhase] = useState<BiShellAuthPhase>(
    authEnabled ? 'checking' : 'authenticated',
  );
  const authPhaseRef = useRef<BiShellAuthPhase>(authPhase);
  authPhaseRef.current = authPhase;

  const [currentUser, setCurrentUser] = useState<AuthUserIdentity | null>(null);
  const [currentSession, setCurrentSession] = useState<AuthSessionView | null>(null);
  const [providers, setProviders] = useState<AuthProvidersResponse | null>(null);
  const [loadingProviders, setLoadingProviders] = useState<boolean>(authEnabled);
  const [providersLoadFailed, setProvidersLoadFailed] = useState<boolean>(false);
  const [noticeState, setNoticeState] = useState<NoticeState | null>(() =>
    authEnabled ? readInitialAuthError() : null,
  );
  const [signingOut, setSigningOut] = useState<boolean>(false);

  const registerCachePurgeHook = useCallback((hook: () => Promise<void> | void) => {
    purgeHooksRef.current.add(hook);
    return () => {
      purgeHooksRef.current.delete(hook);
    };
  }, []);

  const broadcastPurgeSignal = useCallback(
    (reason: string) => {
      const activeChannel = purgeChannelRef.current;
      if (activeChannel) {
        activeChannel.broadcastPurge(reason);
        return;
      }
      const channel = createCrossTabPurgeChannel(`bi_purge:${plugin.storagePrefix}`);
      try {
        channel.broadcastPurge(reason);
      } finally {
        channel.close();
      }
    },
    [plugin.storagePrefix],
  );

  const clearAllCaches = useCallback(
    async (options?: { readonly preserveRememberedAccount?: boolean }) => {
      if (inFlightPurgeRef.current) {
        await inFlightPurgeRef.current;
        if (!options?.preserveRememberedAccount) {
          storage.remove(REMEMBERED_ACCOUNT_STORAGE_KEY);
        }
        return;
      }
      const invokePurgeHook = (hook: () => Promise<void> | void): Promise<void> => {
        try {
          return Promise.resolve(hook());
        } catch (err) {
          return Promise.reject(err);
        }
      };
      const preserveLocalKeys: string[] = [
        ...DEFAULT_PRESERVED_LOCAL_KEYS,
        'privacyMask',
        'privacy-mask-v1',
        ...(options?.preserveRememberedAccount ? [REMEMBERED_ACCOUNT_STORAGE_KEY] : []),
      ];
      const purgeTask = purgeLocalAuthAndDataCaches(plugin.storagePrefix, {
        preserveLocalKeys,
        knownIndexedDbNames: [DEFAULT_INDEXEDDB_CACHE_NAME],
        clearCaches: async () => {
          coordinatorRef.current.invalidate();
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new Event('bi:cache-purge'));
          }
          const hooks = Array.from(purgeHooksRef.current);
          await Promise.allSettled(hooks.map(invokePurgeHook));
          await onClearCachesRef.current?.();
        },
      }).finally(() => {
        if (inFlightPurgeRef.current === purgeTask) {
          inFlightPurgeRef.current = null;
        }
      });
      inFlightPurgeRef.current = purgeTask;
      await purgeTask;
    },
    [plugin.storagePrefix, storage],
  );

  const abortActiveSession = useCallback((reasonMessage: string) => {
    protectedDataBlockedRef.current = true;
    accessTokenRef.current = null;
    authBaselineRef.current = {};
    heartbeatGuardRef.current = null;
    singleFlightRefresherRef.current?.refresher.reset();
    coordinatorRef.current.invalidate();
    const controller = sessionAbortControllerRef.current;
    if (controller && !controller.signal.aborted) {
      controller.abort(createAbortError(reasonMessage));
    }
  }, []);

  const syncPolicyBaseline = useCallback(
    (
      permHash: string,
      policyRevision: number,
      options?: { readonly emitEvent?: boolean },
    ): boolean => {
      if (
        typeof permHash !== 'string' ||
        permHash.length === 0 ||
        typeof policyRevision !== 'number' ||
        !Number.isFinite(policyRevision) ||
        policyRevision < 1
      ) {
        return false;
      }
      if (protectedDataBlockedRef.current || authPhaseRef.current !== 'authenticated') {
        return false;
      }
      const current = authBaselineRef.current;
      const currentRev =
        typeof current.policyRevision === 'number' ? current.policyRevision : null;
      if (currentRev !== null && policyRevision < currentRev) {
        return false;
      }
      const advanced =
        currentRev === null ? policyRevision > 1 : policyRevision > currentRev;
      if (advanced) {
        authBaselineRef.current = {
          securityEpoch: current.securityEpoch ?? null,
          permHash,
          policyRevision,
        };
        heartbeatGuardRef.current?.syncPolicyRevision(permHash);
        if (options?.emitEvent !== false) {
          dispatchPolicyRevisionEvent(permHash, policyRevision);
        }
        return true;
      }
      if (
        currentRev === null &&
        (current.permHash == null || current.permHash === permHash)
      ) {
        authBaselineRef.current = {
          securityEpoch: current.securityEpoch ?? null,
          permHash,
          policyRevision,
        };
      }
      return false;
    },
    [],
  );

  const syncPolicyRevision = useCallback(
    (permHash: string, policyRevision: number) => {
      syncPolicyBaseline(permHash, policyRevision, { emitEvent: false });
    },
    [syncPolicyBaseline],
  );

  const handleRevokeOrPurge = useCallback(
    async (
      kind: 'purged' | 'expired',
      isCancelled?: () => boolean,
      options?: { readonly fromCrossTab?: boolean },
    ) => {
      if (isCancelled?.()) {
        return;
      }
      abortActiveSession(kind === 'purged' ? 'Session purged' : 'Session expired');
      if (kind === 'purged') {
        storage.remove(REMEMBERED_ACCOUNT_STORAGE_KEY);
      }
      if (mountedRef.current) {
        authPhaseRef.current = 'unauthenticated';
        setCurrentUser(null);
        setCurrentSession(null);
        setNoticeState({ kind });
        setAuthPhase('unauthenticated');
      }
      if (kind === 'purged' && !options?.fromCrossTab && !purgeBroadcastedRef.current) {
        purgeBroadcastedRef.current = true;
        broadcastPurgeSignal('session_purged');
      }
      await clearAllCaches({ preserveRememberedAccount: kind === 'expired' });
    },
    [abortActiveSession, broadcastPurgeSignal, clearAllCaches, storage],
  );

  const handleLoginNotAllowed = useCallback(
    async (isCancelled?: () => boolean) => {
      if (isCancelled?.()) {
        return;
      }
      abortActiveSession('Login not allowed');
      storage.remove(REMEMBERED_ACCOUNT_STORAGE_KEY);
      if (mountedRef.current) {
        authPhaseRef.current = 'unauthenticated';
        setCurrentUser(null);
        setCurrentSession(null);
        setNoticeState({ kind: 'auth_error', code: 'login_not_allowed' });
        setAuthPhase('unauthenticated');
      }
      if (!purgeBroadcastedRef.current) {
        purgeBroadcastedRef.current = true;
        broadcastPurgeSignal('login_not_allowed');
      }
      await clearAllCaches({ preserveRememberedAccount: false });
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState(null, '', '/login?auth_error=login_not_allowed');
        window.dispatchEvent(new Event('workbench:navigate'));
      }
    },
    [abortActiveSession, broadcastPurgeSignal, clearAllCaches, storage],
  );

  const enterAuthenticatedSession = useCallback((data: AuthMockLoginResponse) => {
    singleFlightRefresherRef.current?.refresher.reset();
    accessTokenRef.current = data.accessToken;
    const nextPermHash = data.permHash ?? data.session.permHash;
    authBaselineRef.current = {
      securityEpoch: data.securityEpoch ?? data.session.securityEpoch,
      permHash: nextPermHash,
      policyRevision: data.policyRevision ?? null,
    };
    if (nextPermHash) {
      heartbeatGuardRef.current?.syncPolicyRevision(nextPermHash);
    }
    sessionAbortControllerRef.current?.abort('Session replaced');
    sessionAbortControllerRef.current = new AbortController();
    protectedDataBlockedRef.current = false;
    purgeBroadcastedRef.current = false;
    authPhaseRef.current = 'authenticated';
    setCurrentUser(data.user);
    setCurrentSession(data.session);
    setNoticeState(null);
    setAuthPhase('authenticated');
  }, []);

  const loadAuthProviders = useCallback(async (): Promise<AuthProvidersResponse | null> => {
    if (providersInFlightRef.current) {
      return providersInFlightRef.current;
    }
    setLoadingProviders(true);
    setProvidersLoadFailed(false);
    const task = fetchAuthProviders(clientOptions)
      .then((res) => {
        if (mountedRef.current) {
          providersLoadedRef.current = true;
          setProviders(res);
          setProvidersLoadFailed(false);
          setLoadingProviders(false);
        }
        return res;
      })
      .catch(() => {
        if (mountedRef.current) {
          setProviders(null);
          setProvidersLoadFailed(true);
          setLoadingProviders(false);
        }
        return null;
      })
      .finally(() => {
        if (providersInFlightRef.current === task) {
          providersInFlightRef.current = null;
        }
      });
    providersInFlightRef.current = task;
    return task;
  }, [clientOptions]);

  useEffect(() => {
    providersLoadedRef.current = false;
    providersInFlightRef.current = null;
  }, [clientOptions]);

  const hydrateAuthenticatedSession = useCallback(
    async (
      sessionOutcome: Extract<Awaited<ReturnType<typeof fetchCurrentSession>>, { readonly authenticated: true }>,
      isStale: () => boolean,
    ): Promise<boolean> => {
      setLoadingProviders(false);
      setProvidersLoadFailed(false);

      if (sessionOutcome.accessToken) {
        singleFlightRefresherRef.current?.refresher.reset();
        accessTokenRef.current = sessionOutcome.accessToken;
        authBaselineRef.current = {
          securityEpoch: sessionOutcome.session.securityEpoch,
          permHash: sessionOutcome.session.permHash,
          policyRevision: sessionOutcome.policyRevision ?? null,
        };
        if (sessionOutcome.session.permHash) {
          heartbeatGuardRef.current?.syncPolicyRevision(sessionOutcome.session.permHash);
        }
        sessionAbortControllerRef.current?.abort('Session replaced');
        sessionAbortControllerRef.current = new AbortController();
        protectedDataBlockedRef.current = false;
        purgeBroadcastedRef.current = false;
        skipInitialHeartbeatRef.current = true;
        authPhaseRef.current = 'authenticated';
        setCurrentUser(sessionOutcome.user);
        setCurrentSession(sessionOutcome.session);
        setNoticeState(null);
        setAuthPhase('authenticated');
        return true;
      }

      const refresh = await refreshAccessToken(clientOptions);
      if (isStale()) {
        return true;
      }
      if (refresh.ok) {
        singleFlightRefresherRef.current?.refresher.reset();
        accessTokenRef.current = refresh.data.accessToken;
        const nextPermHash = refresh.data.permHash ?? sessionOutcome.session.permHash;
        authBaselineRef.current = {
          securityEpoch: refresh.data.securityEpoch ?? sessionOutcome.session.securityEpoch,
          permHash: nextPermHash,
          policyRevision: refresh.data.policyRevision ?? sessionOutcome.policyRevision ?? null,
        };
        if (nextPermHash) {
          heartbeatGuardRef.current?.syncPolicyRevision(nextPermHash);
        }
        sessionAbortControllerRef.current?.abort('Session replaced');
        sessionAbortControllerRef.current = new AbortController();
        protectedDataBlockedRef.current = false;
        purgeBroadcastedRef.current = false;
        skipInitialHeartbeatRef.current = false;
        authPhaseRef.current = 'authenticated';
        setCurrentUser(refresh.data.user);
        setCurrentSession({
          ...sessionOutcome.session,
          securityEpoch: refresh.data.securityEpoch ?? sessionOutcome.session.securityEpoch,
          permHash: nextPermHash,
        });
        setNoticeState(null);
        setAuthPhase('authenticated');
        return true;
      }
      if (refresh.purged) {
        if (refresh.code === 'LOGIN_NOT_ALLOWED') {
          await handleLoginNotAllowed(isStale);
        } else {
          await handleRevokeOrPurge('purged', isStale);
        }
        void loadAuthProviders();
        return true;
      }
      return false;
    },
    [clientOptions, handleLoginNotAllowed, handleRevokeOrPurge, loadAuthProviders],
  );

  const bootstrapAuth = useCallback(async () => {
    if (!authEnabled) {
      return;
    }
    const seq = ++bootstrapSeqRef.current;
    const isStale = () => !mountedRef.current || bootstrapSeqRef.current !== seq;

    let sessionOutcome: Awaited<ReturnType<typeof fetchCurrentSession>> | null = null;
    try {
      sessionOutcome = await fetchCurrentSession(clientOptions);
    } catch {
      sessionOutcome = null;
    }
    if (isStale()) {
      return;
    }

    if (sessionOutcome) {
      if (sessionOutcome.authenticated) {
        const handled = await hydrateAuthenticatedSession(sessionOutcome, isStale);
        if (handled || isStale()) {
          return;
        }
      } else if (sessionOutcome.purged) {
        if (sessionOutcome.code === 'LOGIN_NOT_ALLOWED') {
          await handleLoginNotAllowed(isStale);
        } else {
          await handleRevokeOrPurge('purged', isStale);
        }
        void loadAuthProviders();
        return;
      }
    }

    const loadedProviders = await loadAuthProviders();
    if (isStale()) {
      return;
    }

    if (loadedProviders && !silentSsoAttemptedRef.current) {
      const hookCtx: ClientSilentAuthContext = {
        providers: loadedProviders,
        clientOptions,
        hasInitialAuthError: Boolean(readInitialAuthError()),
        isPublicPath: isCurrentPathPublicStatus(),
        ...(providerHookOptions ? { providerHookOptions } : {}),
      };
      const matchingHooks = resolveActiveClientAuthHooks().filter(
        (hook) =>
          hook.providerId === loadedProviders.activeProvider &&
          typeof hook.attemptSilentAuth === 'function',
      );
      for (const hook of matchingHooks) {
        const eligible = hook.canAttemptSilentAuth ? hook.canAttemptSilentAuth(hookCtx) : true;
        if (!eligible) {
          continue;
        }
        silentSsoAttemptedRef.current = true;
        const ssoOutcome = await hook.attemptSilentAuth!(hookCtx);
        if (isStale()) {
          return;
        }
        if (ssoOutcome.status === 'skipped') {
          continue;
        }
        if (ssoOutcome.status === 'authenticated') {
          let postLoginSession: Awaited<ReturnType<typeof fetchCurrentSession>> | null = null;
          try {
            postLoginSession = await fetchCurrentSession(clientOptions);
          } catch {
            postLoginSession = null;
          }
          if (isStale()) {
            return;
          }
          if (postLoginSession?.authenticated) {
            const handled = await hydrateAuthenticatedSession(postLoginSession, isStale);
            if (handled || isStale()) {
              return;
            }
          } else if (ssoOutcome.session && ssoOutcome.accessToken) {
            enterAuthenticatedSession({
              ok: true,
              user: ssoOutcome.user,
              session: ssoOutcome.session,
              accessToken: ssoOutcome.accessToken,
              tokenType: ssoOutcome.tokenType ?? 'Bearer',
              expiresIn: ssoOutcome.expiresIn ?? 300,
              securityEpoch: ssoOutcome.securityEpoch ?? ssoOutcome.session.securityEpoch,
              permHash: ssoOutcome.permHash ?? ssoOutcome.session.permHash,
              ...(typeof ssoOutcome.policyRevision === 'number'
                ? { policyRevision: ssoOutcome.policyRevision }
                : {}),
              returnTo: resolveCurrentReturnTo(),
            });
            return;
          } else {
            setNoticeState({ kind: 'auth_error', code: 'silent_sso_failed' });
          }
        } else if (ssoOutcome.status === 'not_allowed') {
          await handleLoginNotAllowed(isStale);
          return;
        } else if (ssoOutcome.status === 'failed') {
          setNoticeState({ kind: 'auth_error', code: ssoOutcome.noticeCode });
        }
        break;
      }
    }

    if (!isStale()) {
      abortActiveSession('Session unauthenticated');
      authPhaseRef.current = 'unauthenticated';
      setCurrentUser(null);
      setCurrentSession(null);
      setAuthPhase('unauthenticated');
    }
  }, [
    abortActiveSession,
    authEnabled,
    clientOptions,
    enterAuthenticatedSession,
    handleLoginNotAllowed,
    handleRevokeOrPurge,
    hydrateAuthenticatedSession,
    loadAuthProviders,
    providerHookOptions,
    resolveActiveClientAuthHooks,
  ]);

  useEffect(() => {
    if (!authEnabled || authPhase !== 'unauthenticated') {
      return;
    }
    if (!providersLoadedRef.current && !providersInFlightRef.current && !providersLoadFailed) {
      void loadAuthProviders();
    }
  }, [authEnabled, authPhase, loadAuthProviders, providersLoadFailed]);

  useEffect(() => {
    if (!authEnabled) {
      if (!sessionAbortControllerRef.current || sessionAbortControllerRef.current.signal.aborted) {
        sessionAbortControllerRef.current = new AbortController();
      }
      protectedDataBlockedRef.current = false;
      purgeBroadcastedRef.current = false;
      authPhaseRef.current = 'authenticated';
      setAuthPhase('authenticated');
      return;
    }
    void bootstrapAuth();
    return () => {
      bootstrapSeqRef.current += 1;
    };
  }, [authEnabled, bootstrapAuth]);

  const isSessionInvalid = useCallback(
    (expectedController: AbortController | null): boolean =>
      !mountedRef.current ||
      protectedDataBlockedRef.current ||
      authPhaseRef.current !== 'authenticated' ||
      sessionAbortControllerRef.current !== expectedController ||
      Boolean(expectedController?.signal.aborted),
    [],
  );

  useEffect(() => {
    if (!authEnabled || authPhase !== 'authenticated') {
      return;
    }
    let cancelled = false;
    let inFlight = false;

    const guard = new HeartbeatGuard(async () => {
      await handleRevokeOrPurge(
        'purged',
        () => cancelled || !mountedRef.current || protectedDataBlockedRef.current,
      );
    }, authBaselineRef.current);
    heartbeatGuardRef.current = guard;

    const runHeartbeat = async () => {
      const activeController = sessionAbortControllerRef.current;
      if (cancelled || inFlight || isSessionInvalid(activeController)) {
        return;
      }
      inFlight = true;
      let captured403Code: string | null = null;
      let capturedPolicyRevision: number | null = null;
      const baseFetch = clientOptions.fetchImpl ?? globalThis.fetch;
      const inspectingFetch: typeof fetch = async (input, init) => {
        const resp = await baseFetch(input, init);
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (urlStr.includes('/api/auth/heartbeat') && typeof resp.clone === 'function') {
          try {
            const cloned = resp.clone();
            const json = (await cloned.json()) as {
              code?: unknown;
              policyRevision?: unknown;
            } | null;
            if (resp.status === 403 && json && typeof json.code === 'string') {
              captured403Code = json.code;
            }
            if (resp.ok && json && typeof json.policyRevision === 'number') {
              capturedPolicyRevision = json.policyRevision;
            }
          } catch {}
        }
        return resp;
      };
      try {
        const outcome = await fetchHeartbeatWithSilentRefresh(accessTokenRef.current, {
          ...clientOptions,
          fetchImpl: inspectingFetch,
          refreshToken: () => getSingleFlightRefresher().refresh(),
        });
        if (cancelled || isSessionInvalid(activeController)) {
          return;
        }
        const isHeartbeatAborted = () => cancelled || isSessionInvalid(activeController);
        if (outcome.kind === 'transient_error') {
          return;
        }
        if (outcome.kind === 'purged') {
          await handleRevokeOrPurge('purged', isHeartbeatAborted);
          return;
        }
        if (outcome.kind === 'expired') {
          await handleRevokeOrPurge('expired', isHeartbeatAborted);
          return;
        }
        if (outcome.refreshed) {
          const refreshedCandidate: AuthBaseline = {
            securityEpoch: outcome.refreshed.securityEpoch,
            permHash: outcome.refreshed.permHash,
            policyRevision: outcome.refreshed.policyRevision ?? null,
          };
          const currentBaselineRev =
            typeof authBaselineRef.current.policyRevision === 'number'
              ? authBaselineRef.current.policyRevision
              : null;
          const isStaleRefreshRevision =
            (authBaselineRef.current.securityEpoch == null ||
              refreshedCandidate.securityEpoch === authBaselineRef.current.securityEpoch) &&
            currentBaselineRev !== null &&
            typeof refreshedCandidate.policyRevision === 'number' &&
            refreshedCandidate.policyRevision < currentBaselineRev;

          if (!isStaleRefreshRevision) {
            if (hasBaselineDrift(authBaselineRef.current, refreshedCandidate)) {
              await handleRevokeOrPurge('purged', isHeartbeatAborted);
              return;
            }
            if (
              typeof refreshedCandidate.policyRevision === 'number' &&
              (isPolicyRevisionAdvance(authBaselineRef.current, refreshedCandidate) ||
                authBaselineRef.current.policyRevision == null)
            ) {
              syncPolicyBaseline(
                outcome.refreshed.permHash,
                refreshedCandidate.policyRevision,
                { emitEvent: true },
              );
            }
          }
          accessTokenRef.current = outcome.refreshed.accessToken;
          setCurrentUser(outcome.refreshed.user);
        }
        const res = outcome.result;
        if (res.httpStatus === 403 && !res.payload) {
          if (captured403Code === 'LOGIN_NOT_ALLOWED') {
            await handleLoginNotAllowed(isHeartbeatAborted);
          } else {
            await handleRevokeOrPurge('purged', isHeartbeatAborted);
          }
          return;
        }
        if (res.payload) {
          const payloadPolicyRev = res.payload.policyRevision ?? capturedPolicyRevision;
          const payloadCandidate: AuthBaseline = {
            securityEpoch: res.payload.securityEpoch,
            permHash: res.payload.permHash,
            policyRevision: payloadPolicyRev ?? null,
          };
          const currentRev =
            typeof authBaselineRef.current.policyRevision === 'number'
              ? authBaselineRef.current.policyRevision
              : null;
          if (
            res.payload.ok === true &&
            res.payload.status === 'active' &&
            res.payload.action !== 'PURGE_LOCAL_CACHE' &&
            (authBaselineRef.current.securityEpoch == null ||
              res.payload.securityEpoch === authBaselineRef.current.securityEpoch) &&
            currentRev !== null &&
            typeof payloadPolicyRev === 'number' &&
            payloadPolicyRev < currentRev
          ) {
            return;
          }
          const canHotReloadPolicy =
            res.payload.ok === true &&
            res.payload.status === 'active' &&
            res.payload.action !== 'PURGE_LOCAL_CACHE' &&
            isPolicyRevisionAdvance(authBaselineRef.current, payloadCandidate);

          if (canHotReloadPolicy) {
            guard.syncPolicyRevision(res.payload.permHash);
          }

          const decision = await guard.evaluate(res.payload);
          if (decision === 'ok' && !cancelled && !isSessionInvalid(activeController)) {
            const latestRev =
              typeof authBaselineRef.current.policyRevision === 'number'
                ? authBaselineRef.current.policyRevision
                : null;
            const nextPolicyRev =
              typeof payloadPolicyRev === 'number'
                ? latestRev !== null
                  ? Math.max(latestRev, payloadPolicyRev)
                  : payloadPolicyRev
                : latestRev;
            if (latestRev === null || payloadPolicyRev === null || payloadPolicyRev >= latestRev) {
              authBaselineRef.current = {
                securityEpoch: res.payload.securityEpoch,
                permHash: res.payload.permHash,
                policyRevision: nextPolicyRev,
              };
            }
            if (canHotReloadPolicy && typeof payloadPolicyRev === 'number') {
              if (!outcome.refreshed) {
                try {
                  const roleSyncRefresh = await getSingleFlightRefresher().refresh();
                  if (!cancelled && !isSessionInvalid(activeController)) {
                    if (roleSyncRefresh.ok) {
                      const roleSyncRev = roleSyncRefresh.data.policyRevision ?? null;
                      const roleSyncCandidate: AuthBaseline = {
                        securityEpoch: roleSyncRefresh.data.securityEpoch,
                        permHash: roleSyncRefresh.data.permHash,
                        policyRevision: roleSyncRev,
                      };
                      if (!hasBaselineDrift(authBaselineRef.current, roleSyncCandidate)) {
                        accessTokenRef.current = roleSyncRefresh.data.accessToken;
                        setCurrentUser(roleSyncRefresh.data.user);
                        if (
                          typeof roleSyncRev === 'number' &&
                          isPolicyRevisionAdvance(authBaselineRef.current, roleSyncCandidate)
                        ) {
                          syncPolicyBaseline(roleSyncRefresh.data.permHash, roleSyncRev, {
                            emitEvent: false,
                          });
                        }
                      }
                    } else if (roleSyncRefresh.purged) {
                      await handleRevokeOrPurge('purged', isHeartbeatAborted);
                      return;
                    }
                  }
                } catch {}
              }
              if (!cancelled && !isSessionInvalid(activeController)) {
                dispatchPolicyRevisionEvent(res.payload.permHash, payloadPolicyRev);
              }
            }
          }
        }
      } catch {
      } finally {
        inFlight = false;
      }
    };

    if (skipInitialHeartbeatRef.current) {
      skipInitialHeartbeatRef.current = false;
    } else {
      void runHeartbeat();
    }

    const timerId = globalThis.setInterval(() => {
      void runHeartbeat();
    }, heartbeatIntervalMs);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void runHeartbeat();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      cancelled = true;
      if (heartbeatGuardRef.current === guard) {
        heartbeatGuardRef.current = null;
      }
      globalThis.clearInterval(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [
    authEnabled,
    authPhase,
    clientOptions,
    getSingleFlightRefresher,
    handleLoginNotAllowed,
    handleRevokeOrPurge,
    heartbeatIntervalMs,
    isSessionInvalid,
    syncPolicyBaseline,
  ]);

  useEffect(() => {
    if (!authEnabled || authPhase !== 'authenticated') {
      return;
    }
    let cancelled = false;
    const channel = createCrossTabPurgeChannel(`bi_purge:${plugin.storagePrefix}`);
    purgeChannelRef.current = channel;

    const unsubscribe = channel.subscribe((msg) => {
      if (cancelled || msg.type !== 'PURGE_LOCAL_CACHE') {
        return;
      }
      if (authPhaseRef.current !== 'authenticated') {
        return;
      }
      if (msg.reason === 'logout') {
        silentSsoAttemptedRef.current = true;
        for (const hook of resolveActiveClientAuthHooks()) {
          hook.onExplicitLogout?.();
        }
        abortActiveSession('Session signed out');
        if (mountedRef.current) {
          authPhaseRef.current = 'unauthenticated';
          setCurrentUser(null);
          setCurrentSession(null);
          setNoticeState({ kind: 'signed_out' });
          setAuthPhase('unauthenticated');
        }
        void clearAllCaches({ preserveRememberedAccount: true });
        return;
      }
      void handleRevokeOrPurge('purged', () => cancelled, { fromCrossTab: true });
    });

    return () => {
      cancelled = true;
      unsubscribe();
      channel.close();
      if (purgeChannelRef.current === channel) {
        purgeChannelRef.current = null;
      }
    };
  }, [
    abortActiveSession,
    authEnabled,
    authPhase,
    clearAllCaches,
    handleRevokeOrPurge,
    plugin.storagePrefix,
    resolveActiveClientAuthHooks,
  ]);

  const setLocale = useCallback(
    (next: Locale) => {
      storage.set('locale', next);
      setLocaleState(next);
    },
    [storage],
  );

  const toggleLocale = useCallback(() => {
    const next: Locale = locale === 'zh' ? 'en' : 'zh';
    setLocale(next);
  }, [locale, setLocale]);

  const setPrivacyMask = useCallback(
    (next: boolean) => {
      storage.set('privacyMask', String(next));
      setPrivacyMaskState(next);
    },
    [storage],
  );

  const togglePrivacyMask = useCallback(() => {
    setPrivacyMaskState((prev) => {
      const next = !prev;
      storage.set('privacyMask', String(next));
      return next;
    });
  }, [storage]);

  const handleRetryProviders = useCallback(() => {
    void bootstrapAuth();
  }, [bootstrapAuth]);

  const loginWithProvider = useCallback(
    (opts?: BiShellLoginOptions) => {
      const provider =
        opts?.provider ?? providers?.activeProvider ?? currentSession?.providerId ?? 'oidc';
      for (const hook of resolveActiveClientAuthHooks()) {
        if (hook.providerId === provider) {
          hook.onBeforeManualLogin?.();
        }
      }
      const url = buildSsoLoginUrl({
        provider,
        apiBaseUrl: auth?.apiBaseUrl,
        personaId: opts?.personaId,
        prompt: opts?.prompt,
        returnTo: opts?.returnTo ?? resolveCurrentReturnTo(),
      });
      if (onNavigateRef.current) {
        onNavigateRef.current(url);
        return;
      }
      if (typeof window !== 'undefined' && window.location) {
        window.location.assign(url);
      }
    },
    [
      auth?.apiBaseUrl,
      currentSession?.providerId,
      providers?.activeProvider,
      resolveActiveClientAuthHooks,
    ],
  );

  const handleLogout = useCallback(async () => {
    if (signingOutRef.current) {
      return;
    }
    signingOutRef.current = true;
    silentSsoAttemptedRef.current = true;
    for (const hook of resolveActiveClientAuthHooks()) {
      hook.onExplicitLogout?.();
    }
    setSigningOut(true);
    const tokenToRevoke = accessTokenRef.current;
    abortActiveSession('Session signed out');
    if (mountedRef.current) {
      authPhaseRef.current = 'unauthenticated';
      setCurrentUser(null);
      setCurrentSession(null);
      setNoticeState({ kind: 'signed_out' });
      setAuthPhase('unauthenticated');
    }
    if (!purgeBroadcastedRef.current) {
      purgeBroadcastedRef.current = true;
      broadcastPurgeSignal('logout');
    }
    try {
      await logoutSession(tokenToRevoke, clientOptions);
    } catch {
    } finally {
      await clearAllCaches({ preserveRememberedAccount: true });
      for (const hook of resolveActiveClientAuthHooks()) {
        hook.onExplicitLogout?.();
      }
      signingOutRef.current = false;
      if (mountedRef.current) {
        setSigningOut(false);
      }
    }
  }, [
    abortActiveSession,
    broadcastPurgeSignal,
    clearAllCaches,
    clientOptions,
    resolveActiveClientAuthHooks,
  ]);

  const getAccessToken = useCallback(() => accessTokenRef.current, []);

  const getSessionAbortSignal = useCallback(() => {
    if (
      !authEnabled &&
      !protectedDataBlockedRef.current &&
      authPhaseRef.current === 'authenticated' &&
      (!sessionAbortControllerRef.current || sessionAbortControllerRef.current.signal.aborted)
    ) {
      sessionAbortControllerRef.current = new AbortController();
    }
    return sessionAbortControllerRef.current?.signal ?? null;
  }, [authEnabled]);

  const performSilentRefresh = useCallback(async (): Promise<SilentRefreshOutcome> => {
    const activeController = sessionAbortControllerRef.current;
    if (isSessionInvalid(activeController)) {
      return { kind: 'aborted' };
    }

    const refresher = getSingleFlightRefresher();
    let refresh: RefreshAccessTokenResult;
    try {
      refresh = await refresher.refresh();
    } catch {
      return isSessionInvalid(activeController)
        ? { kind: 'aborted' }
        : { kind: 'transient_error' };
    }

    if (isSessionInvalid(activeController)) {
      return { kind: 'aborted' };
    }

    if (!refresh.ok) {
      if (refresh.purged) {
        await handleRevokeOrPurge('purged');
        return { kind: 'purged' };
      }
      if (refresh.status === 401) {
        await handleRevokeOrPurge('expired');
        return { kind: 'expired' };
      }
      return { kind: 'transient_error' };
    }

    const refreshedCandidate: AuthBaseline = {
      securityEpoch: refresh.data.securityEpoch,
      permHash: refresh.data.permHash,
      policyRevision: refresh.data.policyRevision ?? null,
    };
    const currentRev =
      typeof authBaselineRef.current.policyRevision === 'number'
        ? authBaselineRef.current.policyRevision
        : null;
    const isStaleRefreshRevision =
      (authBaselineRef.current.securityEpoch == null ||
        refreshedCandidate.securityEpoch === authBaselineRef.current.securityEpoch) &&
      currentRev !== null &&
      typeof refreshedCandidate.policyRevision === 'number' &&
      refreshedCandidate.policyRevision < currentRev;

    if (!isStaleRefreshRevision) {
      if (hasBaselineDrift(authBaselineRef.current, refreshedCandidate)) {
        await handleRevokeOrPurge('purged');
        return { kind: 'purged' };
      }
      if (
        typeof refreshedCandidate.policyRevision === 'number' &&
        (isPolicyRevisionAdvance(authBaselineRef.current, refreshedCandidate) ||
          authBaselineRef.current.policyRevision == null)
      ) {
        syncPolicyBaseline(refresh.data.permHash, refreshedCandidate.policyRevision, {
          emitEvent: true,
        });
      }
    }

    accessTokenRef.current = refresh.data.accessToken;
    setCurrentUser(refresh.data.user);
    return { kind: 'ok', data: refresh.data };
  }, [getSingleFlightRefresher, handleRevokeOrPurge, isSessionInvalid, syncPolicyBaseline]);

  const inspectProtectedResponse = useCallback(
    async (res: Response): Promise<void> => {
      if (res.status !== 403 && res.status !== 409) {
        return;
      }
      let payload: Partial<ApiErrorEnvelope> | null = null;
      try {
        const cloned = typeof res.clone === 'function' ? res.clone() : null;
        if (cloned) {
          payload = (await cloned.json()) as Partial<ApiErrorEnvelope>;
        }
      } catch {
        payload = null;
      }
      if (res.status === 409) {
        if (
          isPolicyRevisionStalePayload(payload) &&
          typeof payload?.permHash === 'string' &&
          typeof payload?.policyRevision === 'number'
        ) {
          syncPolicyBaseline(payload.permHash, payload.policyRevision, { emitEvent: false });
          const refreshOutcome = await performSilentRefresh();
          if (refreshOutcome.kind === 'purged' || refreshOutcome.kind === 'expired') {
            return;
          }
          dispatchPolicyRevisionEvent(payload.permHash, payload.policyRevision);
        }
        return;
      }
      if (isExplicitPurgePayload(payload)) {
        if (payload?.code === 'LOGIN_NOT_ALLOWED') {
          await handleLoginNotAllowed();
        } else {
          await handleRevokeOrPurge('purged');
        }
      }
    },
    [
      dispatchPolicyRevisionEvent,
      handleLoginNotAllowed,
      handleRevokeOrPurge,
      performSilentRefresh,
      syncPolicyBaseline,
    ],
  );

  const fetchProtected = useCallback<typeof fetch>(
    async (input, init) => {
      const sessionSignal = getSessionAbortSignal();
      if (protectedDataBlockedRef.current || authPhaseRef.current !== 'authenticated') {
        throw createAbortError('Protected request blocked: session is not authenticated');
      }
      if (sessionSignal?.aborted) {
        throw sessionSignal.reason ?? createAbortError('Protected request blocked: session aborted');
      }
      const callerSignal = init?.signal;
      if (callerSignal?.aborted) {
        throw callerSignal.reason ?? createAbortError('Request aborted by caller');
      }
      const fetchImpl = clientOptions.fetchImpl ?? globalThis.fetch;
      if (typeof fetchImpl !== 'function') {
        throw new Error('Fetch implementation is not available in this environment');
      }

      const { target: requestUrl } = resolveProtectedRequestTarget(input, clientOptions.apiBaseUrl);
      let retryTarget: RequestInfo | URL | null = requestUrl;
      if (typeof Request !== 'undefined' && requestUrl instanceof Request) {
        try {
          retryTarget = requestUrl.clone();
        } catch {
          retryTarget = null;
        }
      }

      let effectiveSignal: AbortSignal | undefined = sessionSignal ?? undefined;
      let detachCombined: (() => void) | undefined;

      if (sessionSignal && callerSignal) {
        const combined = new AbortController();
        const onSessionAbort = () =>
          combined.abort(sessionSignal.reason ?? createAbortError('Session aborted'));
        const onCallerAbort = () =>
          combined.abort(callerSignal.reason ?? createAbortError('Request aborted'));
        sessionSignal.addEventListener('abort', onSessionAbort, { once: true });
        callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        effectiveSignal = combined.signal;
        detachCombined = () => {
          sessionSignal.removeEventListener('abort', onSessionAbort);
          callerSignal.removeEventListener('abort', onCallerAbort);
        };
      } else if (callerSignal) {
        effectiveSignal = callerSignal;
      }

      const baseHeaders =
        init?.headers ??
        (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined);
      const headers = new Headers(baseHeaders);
      const hasCallerAuthHeader = headers.has('Authorization');
      if (accessTokenRef.current && !hasCallerAuthHeader) {
        headers.set('Authorization', `Bearer ${accessTokenRef.current}`);
      }

      try {
        const fetchPromise = fetchImpl(requestUrl, {
          ...init,
          headers,
          credentials: init?.credentials ?? 'include',
          signal: effectiveSignal,
        });
        const res = await raceFetchWithAbort(fetchPromise, effectiveSignal ?? null);
        if (protectedDataBlockedRef.current || sessionSignal?.aborted) {
          throw sessionSignal?.reason ?? createAbortError('Protected request aborted after purge');
        }
        if (res.status === 401 && authEnabled && !hasCallerAuthHeader) {
          const refreshOutcome = await performSilentRefresh();
          if (callerSignal?.aborted) {
            throw callerSignal.reason ?? createAbortError('Request aborted by caller');
          }
          if (refreshOutcome.kind === 'aborted') {
            throw (
              sessionSignal?.reason ?? createAbortError('Protected request aborted during refresh')
            );
          }
          if (
            refreshOutcome.kind === 'purged' ||
            refreshOutcome.kind === 'expired' ||
            refreshOutcome.kind === 'transient_error' ||
            !retryTarget
          ) {
            return res;
          }
          if (protectedDataBlockedRef.current || sessionSignal?.aborted) {
            throw (
              sessionSignal?.reason ?? createAbortError('Protected request aborted after refresh')
            );
          }
          const retryHeaders = new Headers(baseHeaders);
          retryHeaders.set('Authorization', `Bearer ${refreshOutcome.data.accessToken}`);
          const retryPromise = fetchImpl(retryTarget, {
            ...init,
            headers: retryHeaders,
            credentials: init?.credentials ?? 'include',
            signal: effectiveSignal,
          });
          const retriedRes = await raceFetchWithAbort(retryPromise, effectiveSignal ?? null);
          if (protectedDataBlockedRef.current || sessionSignal?.aborted) {
            throw (
              sessionSignal?.reason ?? createAbortError('Protected request aborted after purge')
            );
          }
          await inspectProtectedResponse(retriedRes);
          return retriedRes;
        }
        await inspectProtectedResponse(res);
        return res;
      } finally {
        detachCombined?.();
      }
    },
    [
      authEnabled,
      clientOptions.apiBaseUrl,
      clientOptions.fetchImpl,
      getSessionAbortSignal,
      inspectProtectedResponse,
      performSilentRefresh,
    ],
  );

  const copy = SHELL_COPY[locale];
  const providersError = providersLoadFailed ? copy.providersError : null;
  const notice = formatNotice(noticeState, locale, resolveActiveClientAuthHooks());

  const runtime = useMemo<BiShellRuntimeContext>(
    () => ({
      plugin,
      authEnabled,
      authPhase,
      user: currentUser,
      session: currentSession,
      providers,
      guestEnabled: false,
      isGuest: false,
      loadingProviders,
      providersError,
      notice,
      signingOut,
      locale,
      setLocale,
      toggleLocale,
      privacyMask,
      setPrivacyMask,
      togglePrivacyMask,
      retryProviders: handleRetryProviders,
      loginWithProvider,
      logout: handleLogout,
      getAccessToken,
      getSessionAbortSignal,
      fetchProtected,
      fetchImpl: auth?.fetchImpl,
      registerCachePurgeHook,
      syncPolicyRevision,
      apiBaseUrl: auth?.apiBaseUrl,
      storage,
    }),
    [
      plugin,
      authEnabled,
      authPhase,
      currentUser,
      currentSession,
      providers,
      loadingProviders,
      providersError,
      notice,
      signingOut,
      locale,
      setLocale,
      toggleLocale,
      privacyMask,
      setPrivacyMask,
      togglePrivacyMask,
      handleRetryProviders,
      loginWithProvider,
      handleLogout,
      getAccessToken,
      getSessionAbortSignal,
      fetchProtected,
      auth?.fetchImpl,
      registerCachePurgeHook,
      syncPolicyRevision,
      auth?.apiBaseUrl,
      storage,
    ],
  );

  if (plugin.renderApp) {
    return (
      <DomainPluginProvider plugin={plugin}>
        {plugin.renderApp(runtime) as ReactNode}
      </DomainPluginProvider>
    );
  }

  return <AppShellHost plugin={plugin} runtime={runtime} />;
}

export const AppShell = BiShellApp;
export type AppShellProps = BiShellAppProps;
export type AppShellAuthConfig = BiShellAuthConfig;
