import {
  FEISHU_H5_EXPLICIT_LOGOUT_STORAGE_KEY,
  type ApiErrorEnvelope,
  type AuthFeishuH5LoginResponse,
  type BiShellNotice,
  type FeishuH5LoginFlow,
  type Locale,
} from '@local-bi/contracts';
import type { AuthClientOptions } from './auth-client.ts';
import {
  registerClientAuthHook,
  type ClientAuthProviderHook,
  type ClientSilentAuthContext,
  type ClientSilentAuthOutcome,
} from './client-auth-hooks.ts';

export const FEISHU_H5_CLIENT_AUTH_HOOK_ID = 'feishu-h5-silent-sso';

export interface FeishuH5ClientAuthHookOptions {
  readonly enabled?: boolean;
  readonly sdkUrl?: string;
  readonly timeoutMs?: number;
}

export { FEISHU_H5_EXPLICIT_LOGOUT_STORAGE_KEY };

export const DEFAULT_FEISHU_H5_SDK_URL =
  'https://lf-scm-cn.feishucdn.com/lark/op/h5-js-sdk-1.5.35.js';

export const DEFAULT_FEISHU_H5_SSO_TIMEOUT_MS = 6_000;

export const FEISHU_REQUEST_ACCESS_FALLBACK_ERRNO = 103;

const FEISHU_CLIENT_UA_RE = /Lark|Feishu/i;

export interface FeishuH5Sdk {
  readonly ready: (callback: () => void) => void;
  readonly error?: (callback: (err: unknown) => void) => void;
}

export interface FeishuTtAuthSuccessResult {
  readonly code?: string;
}

export interface FeishuTtAuthFailResult {
  readonly errno?: number | string;
  readonly errString?: string;
  readonly errMsg?: string;
}

export interface FeishuTtRequestAccessParams {
  readonly appID: string;
  readonly scopeList: readonly string[];
  readonly success?: (res: FeishuTtAuthSuccessResult) => void;
  readonly fail?: (err: FeishuTtAuthFailResult) => void;
}

export interface FeishuTtRequestAuthCodeParams {
  readonly appId: string;
  readonly success?: (res: FeishuTtAuthSuccessResult) => void;
  readonly fail?: (err: FeishuTtAuthFailResult) => void;
}

export interface FeishuTtApi {
  readonly requestAccess?: (params: FeishuTtRequestAccessParams) => void;
  readonly requestAuthCode?: (params: FeishuTtRequestAuthCodeParams) => void;
}

export interface FeishuH5WindowLike {
  readonly h5sdk?: FeishuH5Sdk;
  readonly tt?: FeishuTtApi;
  readonly navigator?: { readonly userAgent?: string };
  readonly document?: Document;
  readonly sessionStorage?: Storage;
}

export interface FeishuH5SsoOptions extends AuthClientOptions {
  readonly appId: string;
  readonly sdkUrl?: string;
  readonly timeoutMs?: number;
  readonly win?: FeishuH5WindowLike | null;
  readonly doc?: Document | null;
}

export type FeishuH5LoginResult =
  | {
      readonly ok: true;
      readonly data: AuthFeishuH5LoginResponse;
    }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code?: string;
      readonly message?: string;
    };

export type RequestFeishuH5AuthCodeResult =
  | {
      readonly ok: true;
      readonly code: string;
      readonly flow: FeishuH5LoginFlow;
    }
  | {
      readonly ok: false;
      readonly reason: 'timeout' | 'jssdk_error' | 'jssdk_unavailable';
      readonly message: string;
    };

export type FeishuH5SilentSsoOutcome =
  | {
      readonly status: 'success';
      readonly data: AuthFeishuH5LoginResponse;
      readonly flow: FeishuH5LoginFlow;
    }
  | {
      readonly status: 'not_allowed';
      readonly code: 'LOGIN_NOT_ALLOWED';
      readonly message?: string;
    }
  | {
      readonly status: 'timeout';
      readonly message: string;
    }
  | {
      readonly status: 'failed';
      readonly code?: string;
      readonly message: string;
    };

const attemptedWindows = new WeakSet<object>();

function resolveWindow(win?: FeishuH5WindowLike | null): FeishuH5WindowLike | null {
  if (win !== undefined) {
    return win;
  }
  if (typeof window !== 'undefined') {
    return window as unknown as FeishuH5WindowLike;
  }
  return null;
}

function resolveDocument(
  doc?: Document | null,
  win?: FeishuH5WindowLike | null,
): Document | null {
  if (doc !== undefined) {
    return doc;
  }
  if (win?.document) {
    return win.document;
  }
  if (typeof document !== 'undefined') {
    return document;
  }
  return null;
}

function resolveSessionStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
    if (typeof globalThis !== 'undefined' && 'sessionStorage' in globalThis && globalThis.sessionStorage) {
      return globalThis.sessionStorage;
    }
  } catch {}
  return null;
}

function resolveUserAgent(
  explicitUserAgent?: string,
  win?: FeishuH5WindowLike | null,
): string {
  if (typeof explicitUserAgent === 'string') {
    return explicitUserAgent;
  }
  if (typeof win?.navigator?.userAgent === 'string') {
    return win.navigator.userAgent;
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string') {
      return navigator.userAgent;
    }
  } catch {}
  return '';
}

function hasValidH5Sdk(win: FeishuH5WindowLike | null): win is FeishuH5WindowLike & { readonly h5sdk: FeishuH5Sdk } {
  return Boolean(win && win.h5sdk && typeof win.h5sdk.ready === 'function');
}

export function isFeishuClient(options?: {
  readonly userAgent?: string;
  readonly win?: FeishuH5WindowLike | null;
}): boolean {
  const win = resolveWindow(options?.win);
  if (win && win.h5sdk != null) {
    return true;
  }
  const ua = resolveUserAgent(options?.userAgent, win);
  return FEISHU_CLIENT_UA_RE.test(ua);
}

export function markFeishuH5ExplicitLogout(storage?: Storage | null): void {
  const store = resolveSessionStorage(storage);
  if (!store) {
    return;
  }
  try {
    store.setItem(FEISHU_H5_EXPLICIT_LOGOUT_STORAGE_KEY, '1');
  } catch {}
}

export function clearFeishuH5ExplicitLogout(storage?: Storage | null): void {
  const store = resolveSessionStorage(storage);
  if (!store) {
    return;
  }
  try {
    store.removeItem(FEISHU_H5_EXPLICIT_LOGOUT_STORAGE_KEY);
  } catch {}
}

export function hasFeishuH5ExplicitLogout(storage?: Storage | null): boolean {
  const store = resolveSessionStorage(storage);
  if (!store) {
    return false;
  }
  try {
    return store.getItem(FEISHU_H5_EXPLICIT_LOGOUT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function hasAttemptedFeishuH5SilentSso(win?: FeishuH5WindowLike | null): boolean {
  const target = resolveWindow(win);
  return Boolean(target && attemptedWindows.has(target));
}

export function markFeishuH5SilentSsoAttempted(win?: FeishuH5WindowLike | null): void {
  const target = resolveWindow(win);
  if (target) {
    attemptedWindows.add(target);
  }
}

export function resetFeishuH5SilentSsoAttempt(win?: FeishuH5WindowLike | null): void {
  const target = resolveWindow(win);
  if (target) {
    attemptedWindows.delete(target);
  }
}

function unrefTimer(timerId: ReturnType<typeof setTimeout>): void {
  if (typeof (timerId as { unref?: () => void })?.unref === 'function') {
    (timerId as { unref: () => void }).unref();
  }
}

function normalizeBaseUrl(apiBaseUrl?: string): string {
  if (!apiBaseUrl) {
    return '';
  }
  const trimmed = apiBaseUrl.trim().replace(/\/+$/, '');
  return trimmed === '/' ? '' : trimmed;
}

function resolveApiUrl(path: string, apiBaseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizeBaseUrl(apiBaseUrl)}${normalizedPath}`;
}

export function loadFeishuH5Sdk(options?: {
  readonly sdkUrl?: string;
  readonly timeoutMs?: number;
  readonly win?: FeishuH5WindowLike | null;
  readonly doc?: Document | null;
}): Promise<FeishuH5Sdk> {
  const win = resolveWindow(options?.win);
  if (hasValidH5Sdk(win)) {
    return Promise.resolve(win.h5sdk);
  }

  const doc = resolveDocument(options?.doc, win);
  if (!win || !doc || typeof doc.createElement !== 'function') {
    return Promise.reject(new Error('Document unavailable for Feishu H5 JSSDK injection'));
  }

  const sdkUrl = options?.sdkUrl?.trim() || DEFAULT_FEISHU_H5_SDK_URL;
  const timeoutMs = Math.max(1, options?.timeoutMs ?? DEFAULT_FEISHU_H5_SSO_TIMEOUT_MS);

  return new Promise<FeishuH5Sdk>((resolve, reject) => {
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const cleanup = (scriptEl?: HTMLScriptElement) => {
      if (timerId !== undefined) {
        globalThis.clearTimeout(timerId);
        timerId = undefined;
      }
      if (scriptEl) {
        try {
          scriptEl.removeEventListener?.('load', onLoad);
          scriptEl.removeEventListener?.('error', onError);
        } catch {}
        if (scriptEl.onload === onLoad) {
          scriptEl.onload = null;
        }
        if (scriptEl.onerror === onError) {
          scriptEl.onerror = null;
        }
      }
    };

    let existingScript = false;

    const fail = (err: Error, scriptEl?: HTMLScriptElement) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup(scriptEl);
      if (!existingScript && scriptEl?.parentNode) {
        try {
          scriptEl.parentNode.removeChild(scriptEl);
        } catch {}
      }
      reject(err);
    };

    const succeed = (sdk: FeishuH5Sdk, scriptEl?: HTMLScriptElement) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup(scriptEl);
      resolve(sdk);
    };

    let script: HTMLScriptElement | null = null;
    if (typeof doc.querySelector === 'function') {
      try {
        script = doc.querySelector('script[data-feishu-h5-sdk="true"]');
      } catch {
        script = null;
      }
    }
    existingScript = script !== null;

    const onLoad = () => {
      if (hasValidH5Sdk(win)) {
        succeed(win.h5sdk, script ?? undefined);
      } else {
        fail(new Error('Feishu H5 JSSDK loaded without window.h5sdk'), script ?? undefined);
      }
    };

    const onError = () => {
      fail(new Error('Failed to load Feishu H5 JSSDK script'), script ?? undefined);
    };

    timerId = globalThis.setTimeout(() => {
      fail(new Error('Timed out loading Feishu H5 JSSDK script'), script ?? undefined);
    }, timeoutMs);
    unrefTimer(timerId);

    if (!script) {
      script = doc.createElement('script');
      script.src = sdkUrl;
      script.async = true;
      script.setAttribute('data-feishu-h5-sdk', 'true');
    }

    if (typeof script.addEventListener === 'function') {
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
    }
    if (!existingScript) {
      script.onload = onLoad;
      script.onerror = onError;
      const mountTarget = doc.head ?? doc.body ?? doc.documentElement;
      if (!mountTarget || typeof mountTarget.appendChild !== 'function') {
        fail(new Error('No DOM mount target available for Feishu H5 JSSDK script'), script);
        return;
      }
      mountTarget.appendChild(script);
    }

    if (hasValidH5Sdk(win)) {
      succeed(win.h5sdk, script);
    }
  });
}

function isRequestAccessFallbackErrno(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const errno = (err as { readonly errno?: unknown }).errno;
  return errno === FEISHU_REQUEST_ACCESS_FALLBACK_ERRNO || Number(errno) === FEISHU_REQUEST_ACCESS_FALLBACK_ERRNO;
}

function extractTtErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const rec = err as { readonly errString?: unknown; readonly errMsg?: unknown; readonly message?: unknown };
    if (typeof rec.errString === 'string' && rec.errString.trim().length > 0) {
      return rec.errString.trim();
    }
    if (typeof rec.errMsg === 'string' && rec.errMsg.trim().length > 0) {
      return rec.errMsg.trim();
    }
    if (typeof rec.message === 'string' && rec.message.trim().length > 0) {
      return rec.message.trim();
    }
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  return fallback;
}

export function requestFeishuH5AuthCode(options: {
  readonly appId: string;
  readonly sdkUrl?: string;
  readonly timeoutMs?: number;
  readonly win?: FeishuH5WindowLike | null;
  readonly doc?: Document | null;
}): Promise<RequestFeishuH5AuthCodeResult> {
  const appId = options.appId.trim();
  if (!appId) {
    return Promise.resolve({
      ok: false,
      reason: 'jssdk_unavailable',
      message: 'Missing Feishu appId for H5 silent SSO',
    });
  }

  const win = resolveWindow(options.win);
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_FEISHU_H5_SSO_TIMEOUT_MS);

  return new Promise<RequestFeishuH5AuthCodeResult>((resolve) => {
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const finish = (result: RequestFeishuH5AuthCodeResult) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timerId !== undefined) {
        globalThis.clearTimeout(timerId);
        timerId = undefined;
      }
      resolve(result);
    };

    timerId = globalThis.setTimeout(() => {
      finish({
        ok: false,
        reason: 'timeout',
        message: `Feishu H5 silent SSO timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);
    unrefTimer(timerId);

    const invokeRequestAuthCode = (tt: FeishuTtApi) => {
      if (typeof tt.requestAuthCode !== 'function') {
        finish({
          ok: false,
          reason: 'jssdk_unavailable',
          message: 'Feishu JSSDK tt.requestAuthCode is unavailable',
        });
        return;
      }
      try {
        tt.requestAuthCode({
          appId,
          success: (res) => {
            const code = typeof res?.code === 'string' ? res.code.trim() : '';
            if (!code) {
              finish({
                ok: false,
                reason: 'jssdk_error',
                message: 'Feishu tt.requestAuthCode returned an empty code',
              });
              return;
            }
            finish({ ok: true, code, flow: 'requestAuthCode' });
          },
          fail: (err) => {
            finish({
              ok: false,
              reason: 'jssdk_error',
              message: extractTtErrorMessage(err, 'Feishu tt.requestAuthCode failed'),
            });
          },
        });
      } catch (err) {
        finish({
          ok: false,
          reason: 'jssdk_error',
          message: extractTtErrorMessage(err, 'Feishu tt.requestAuthCode threw an error'),
        });
      }
    };

    const runWithSdk = (h5sdk: FeishuH5Sdk) => {
      if (settled) {
        return;
      }
      let readyHandled = false;
      if (typeof h5sdk.error === 'function') {
        try {
          h5sdk.error((err) => {
            if (!readyHandled) {
              finish({
                ok: false,
                reason: 'jssdk_error',
                message: extractTtErrorMessage(err, 'Feishu H5 JSSDK reported an error'),
              });
            }
          });
        } catch {}
      }

      try {
        h5sdk.ready(() => {
          if (settled || readyHandled) {
            return;
          }
          readyHandled = true;
          const tt = win?.tt;
          if (!tt) {
            finish({
              ok: false,
              reason: 'jssdk_unavailable',
              message: 'Feishu JSSDK window.tt is unavailable',
            });
            return;
          }

          if (typeof tt.requestAccess === 'function') {
            try {
              tt.requestAccess({
                appID: appId,
                scopeList: [],
                success: (res) => {
                  const code = typeof res?.code === 'string' ? res.code.trim() : '';
                  if (!code) {
                    finish({
                      ok: false,
                      reason: 'jssdk_error',
                      message: 'Feishu tt.requestAccess returned an empty code',
                    });
                    return;
                  }
                  finish({ ok: true, code, flow: 'requestAccess' });
                },
                fail: (err) => {
                  if (isRequestAccessFallbackErrno(err)) {
                    invokeRequestAuthCode(tt);
                    return;
                  }
                  finish({
                    ok: false,
                    reason: 'jssdk_error',
                    message: extractTtErrorMessage(err, 'Feishu tt.requestAccess failed'),
                  });
                },
              });
            } catch (err) {
              if (isRequestAccessFallbackErrno(err)) {
                invokeRequestAuthCode(tt);
                return;
              }
              finish({
                ok: false,
                reason: 'jssdk_error',
                message: extractTtErrorMessage(err, 'Feishu tt.requestAccess threw an error'),
              });
            }
            return;
          }

          invokeRequestAuthCode(tt);
        });
      } catch (err) {
        finish({
          ok: false,
          reason: 'jssdk_error',
          message: extractTtErrorMessage(err, 'Feishu h5sdk.ready threw an error'),
        });
      }
    };

    loadFeishuH5Sdk({
      sdkUrl: options.sdkUrl,
      timeoutMs,
      win,
      doc: options.doc,
    }).then(
      (sdk) => {
        runWithSdk(sdk);
      },
      (err) => {
        const message = extractTtErrorMessage(err, 'Failed to load Feishu H5 JSSDK');
        const isTimeout = /timed out/i.test(message);
        finish({
          ok: false,
          reason: isTimeout ? 'timeout' : 'jssdk_error',
          message,
        });
      },
    );
  });
}

export async function loginWithFeishuH5Code(
  code: string,
  options?: AuthClientOptions & { readonly flow?: FeishuH5LoginFlow },
): Promise<FeishuH5LoginResult> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('Fetch implementation is not available in this environment');
  }
  const res = await fetchImpl(resolveApiUrl('/api/auth/feishu/h5-login', options?.apiBaseUrl), {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      code,
      ...(options?.flow ? { flow: options.flow } : {}),
    }),
  });

  let payload: AuthFeishuH5LoginResponse | ApiErrorEnvelope | null = null;
  try {
    payload = (await res.json()) as AuthFeishuH5LoginResponse | ApiErrorEnvelope;
  } catch {
    payload = null;
  }

  if (res.ok && payload && payload.ok === true) {
    return { ok: true, data: payload };
  }

  const errorPayload = payload && payload.ok === false ? payload : null;
  return {
    ok: false,
    status: res.status,
    ...(errorPayload?.code ? { code: errorPayload.code } : {}),
    ...(errorPayload?.message ? { message: errorPayload.message } : {}),
  };
}

export async function attemptFeishuH5SilentSso(
  options: FeishuH5SsoOptions,
): Promise<FeishuH5SilentSsoOutcome> {
  const codeResult = await requestFeishuH5AuthCode({
    appId: options.appId,
    sdkUrl: options.sdkUrl,
    timeoutMs: options.timeoutMs,
    win: options.win,
    doc: options.doc,
  });

  if (!codeResult.ok) {
    if (codeResult.reason === 'timeout') {
      return { status: 'timeout', message: codeResult.message };
    }
    return {
      status: 'failed',
      code: codeResult.reason,
      message: codeResult.message,
    };
  }

  try {
    const loginResult = await loginWithFeishuH5Code(codeResult.code, {
      apiBaseUrl: options.apiBaseUrl,
      fetchImpl: options.fetchImpl,
      flow: codeResult.flow,
    });
    if (loginResult.ok) {
      return {
        status: 'success',
        data: loginResult.data,
        flow: codeResult.flow,
      };
    }
    if (loginResult.status === 403 && loginResult.code === 'LOGIN_NOT_ALLOWED') {
      return {
        status: 'not_allowed',
        code: 'LOGIN_NOT_ALLOWED',
        ...(loginResult.message ? { message: loginResult.message } : {}),
      };
    }
    return {
      status: 'failed',
      ...(loginResult.code ? { code: loginResult.code } : {}),
      message: loginResult.message ?? `Feishu H5 login failed (HTTP ${loginResult.status})`,
    };
  } catch (err) {
    return {
      status: 'failed',
      message: extractTtErrorMessage(err, 'Feishu H5 login network error'),
    };
  }
}

function readFeishuRuntimeOverrides(
  ctx: ClientSilentAuthContext,
  defaults?: FeishuH5ClientAuthHookOptions,
): FeishuH5ClientAuthHookOptions {
  const runtimeRaw = ctx.providerHookOptions?.feishu;
  const runtimeEnabled =
    typeof runtimeRaw?.enabled === 'boolean' ? runtimeRaw.enabled : undefined;
  const runtimeSdkUrl =
    typeof runtimeRaw?.sdkUrl === 'string' && runtimeRaw.sdkUrl.trim().length > 0
      ? runtimeRaw.sdkUrl.trim()
      : undefined;
  const runtimeTimeoutMs =
    typeof runtimeRaw?.timeoutMs === 'number' &&
    Number.isFinite(runtimeRaw.timeoutMs) &&
    runtimeRaw.timeoutMs > 0
      ? runtimeRaw.timeoutMs
      : undefined;
  return {
    enabled: runtimeEnabled ?? defaults?.enabled ?? true,
    sdkUrl: runtimeSdkUrl ?? defaults?.sdkUrl,
    timeoutMs: runtimeTimeoutMs ?? defaults?.timeoutMs,
  };
}

export function createFeishuH5ClientAuthHook(
  options?: FeishuH5ClientAuthHookOptions,
): ClientAuthProviderHook {
  return {
    id: FEISHU_H5_CLIENT_AUTH_HOOK_ID,
    providerId: 'feishu',

    canAttemptSilentAuth(ctx: ClientSilentAuthContext): boolean {
      const effective = readFeishuRuntimeOverrides(ctx, options);
      if (effective.enabled === false) {
        return false;
      }
      const feishuAppId = ctx.providers.feishuAppId?.trim();
      return (
        ctx.providers.activeProvider === 'feishu' &&
        Boolean(feishuAppId) &&
        isFeishuClient() &&
        !hasAttemptedFeishuH5SilentSso() &&
        !hasFeishuH5ExplicitLogout() &&
        !ctx.hasInitialAuthError &&
        !ctx.isPublicPath
      );
    },

    async attemptSilentAuth(ctx: ClientSilentAuthContext): Promise<ClientSilentAuthOutcome> {
      const effective = readFeishuRuntimeOverrides(ctx, options);
      const feishuAppId = ctx.providers.feishuAppId?.trim();
      if (effective.enabled === false || !feishuAppId) {
        return { status: 'skipped' };
      }

      markFeishuH5SilentSsoAttempted();
      const ssoOutcome = await attemptFeishuH5SilentSso({
        appId: feishuAppId,
        apiBaseUrl: ctx.clientOptions.apiBaseUrl,
        fetchImpl: ctx.clientOptions.fetchImpl,
        sdkUrl: effective.sdkUrl,
        timeoutMs: effective.timeoutMs,
      });

      if (ssoOutcome.status === 'success') {
        clearFeishuH5ExplicitLogout();
        return {
          status: 'authenticated',
          user: ssoOutcome.data.user,
          ...(ssoOutcome.data.session ? { session: ssoOutcome.data.session } : {}),
          ...(ssoOutcome.data.accessToken ? { accessToken: ssoOutcome.data.accessToken } : {}),
          ...(ssoOutcome.data.tokenType ? { tokenType: ssoOutcome.data.tokenType } : {}),
          ...(ssoOutcome.data.expiresIn !== undefined
            ? { expiresIn: ssoOutcome.data.expiresIn }
            : {}),
          ...(ssoOutcome.data.securityEpoch !== undefined
            ? { securityEpoch: ssoOutcome.data.securityEpoch }
            : {}),
          ...(ssoOutcome.data.permHash ? { permHash: ssoOutcome.data.permHash } : {}),
          ...(ssoOutcome.data.policyRevision !== undefined
            ? { policyRevision: ssoOutcome.data.policyRevision }
            : {}),
        };
      }
      if (ssoOutcome.status === 'not_allowed') {
        return {
          status: 'not_allowed',
          code: 'LOGIN_NOT_ALLOWED',
          ...(ssoOutcome.message ? { message: ssoOutcome.message } : {}),
        };
      }
      if (ssoOutcome.status === 'timeout') {
        return {
          status: 'failed',
          noticeCode: 'feishu_h5_sso_timeout',
          message: ssoOutcome.message,
        };
      }
      return {
        status: 'failed',
        noticeCode: 'feishu_h5_sso_failed',
        message: ssoOutcome.message,
      };
    },

    onExplicitLogout(): void {
      markFeishuH5ExplicitLogout();
    },

    onBeforeManualLogin(): void {
      clearFeishuH5ExplicitLogout();
    },

    formatNotice(code: string, locale: Locale): BiShellNotice | null {
      const lower = code.toLowerCase();
      if (lower === 'feishu_h5_sso_timeout') {
        return {
          kind: 'auth_error',
          tone: 'warning',
          text:
            locale === 'zh'
              ? '飞书自动登录超时，请点击下方按钮使用飞书登录。'
              : 'Feishu silent sign-in timed out. Please sign in manually with Feishu below.',
          code: 'feishu_h5_sso_timeout',
        };
      }
      if (lower === 'feishu_h5_sso_failed') {
        return {
          kind: 'auth_error',
          tone: 'warning',
          text:
            locale === 'zh'
              ? '飞书自动登录未完成，请点击下方按钮使用飞书登录。'
              : 'Feishu silent sign-in could not be completed. Please sign in manually with Feishu below.',
          code: 'feishu_h5_sso_failed',
        };
      }
      return null;
    },
  };
}

export function registerFeishuH5ClientAuthHook(
  options?: FeishuH5ClientAuthHookOptions,
): () => void {
  return registerClientAuthHook(createFeishuH5ClientAuthHook(options));
}
