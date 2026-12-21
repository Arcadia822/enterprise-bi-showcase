import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  XCircle,
} from 'lucide-react';
import {
  resolveBrandName,
  type ApiErrorEnvelope,
  type AuthUserIdentity,
  type BiDomainPlugin,
  type DeviceVerifyDecisionRequest,
  type DeviceVerifyDecisionResponse,
  type DeviceVerifyLookupResponse,
  type Locale,
} from '@local-bi/contracts';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { ScreenShellMark } from '@local-bi/ui-kit/arc/screen-shell/screen-shell.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import type { ColorScheme } from '@local-bi/ui-kit/theme/factory-themes';
import { SHELL_NAVIGATE_EVENT } from '../routing/route-state.ts';
import styles from './DeviceVerifyPage.module.css';

type VerifyPhase = 'idle' | 'loading' | 'pending' | 'submitting' | 'approved' | 'denied' | 'error';

interface ApiErrorState {
  readonly status?: number;
  readonly code?: string;
}

type ApiResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ApiErrorState };

const CLIENT_LABELS: Readonly<Record<string, { readonly zh: string; readonly en: string }>> = {
  'claude-code': { zh: 'Claude Code', en: 'Claude Code' },
  'claude-code-mcp': { zh: 'Claude Code', en: 'Claude Code' },
  'claude-desktop': { zh: 'Claude Desktop', en: 'Claude Desktop' },
  'claude-desktop-mcp': { zh: 'Claude Desktop', en: 'Claude Desktop' },
  cursor: { zh: 'Cursor', en: 'Cursor' },
  'cursor-mcp': { zh: 'Cursor', en: 'Cursor' },
  workbuddy: { zh: 'Workbuddy', en: 'Workbuddy' },
  'workbuddy-mcp': { zh: 'Workbuddy', en: 'Workbuddy' },
  'bi-mcp-cli': { zh: 'AI 助手', en: 'AI Assistant' },
  'local-mcp-agent': { zh: 'AI 助手', en: 'AI Assistant' },
};

export function parseRequestedScopes(scope: string | null | undefined): string[] {
  if (!scope || typeof scope !== 'string') {
    return ['mcp:read'];
  }
  const tokens = Array.from(
    new Set(
      scope
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
  return tokens.length > 0 ? tokens : ['mcp:read'];
}

export function hasWriteScope(scope: string | null | undefined): boolean {
  return parseRequestedScopes(scope).some((token) => token.toLowerCase() === 'mcp:write');
}

function formatClientName(clientId: string | undefined, locale: Locale): string {
  const key = clientId?.trim().toLowerCase() ?? '';
  const match = CLIENT_LABELS[key];
  if (match) {
    return locale === 'zh' ? match.zh : match.en;
  }
  return locale === 'zh' ? 'AI 助手' : 'AI Assistant';
}

function resolveApiUrl(path: string, apiBaseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!apiBaseUrl) {
    return normalizedPath;
  }
  const trimmed = apiBaseUrl.trim().replace(/\/+$/, '');
  return trimmed === '/' ? normalizedPath : `${trimmed}${normalizedPath}`;
}

async function fetchDeviceApi<T extends { readonly ok: true }>(
  path: string,
  init: RequestInit,
  apiBaseUrl?: string,
  fetchImpl?: typeof fetch,
): Promise<ApiResult<T>> {
  const activeFetch = fetchImpl ?? globalThis.fetch;
  const res = await activeFetch(resolveApiUrl(path, apiBaseUrl), {
    ...init,
    credentials: 'include',
    cache: 'no-store',
  });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (
    res.ok &&
    payload &&
    typeof payload === 'object' &&
    'ok' in payload &&
    (payload as { ok: unknown }).ok === true
  ) {
    return { ok: true, data: payload as T };
  }
  const errObj =
    payload && typeof payload === 'object' && 'ok' in payload && (payload as { ok: unknown }).ok === false
      ? (payload as Partial<ApiErrorEnvelope>)
      : null;
  const rfcErr =
    payload && typeof payload === 'object' && 'error' in payload
      ? (payload as { error?: unknown })
      : null;
  return {
    ok: false,
    error: {
      status: res.status,
      code:
        errObj?.code ??
        (typeof rfcErr?.error === 'string' ? rfcErr.error : undefined),
    },
  };
}

export function formatDeviceUserCode(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  if (cleaned.length <= 4) {
    return cleaned;
  }
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}

function readUserCodeFromLocation(explicit?: string): string {
  if (explicit) {
    return formatDeviceUserCode(explicit);
  }
  if (typeof window === 'undefined' || !window.location) {
    return '';
  }
  const value = new URLSearchParams(window.location.search).get('user_code');
  return value ? formatDeviceUserCode(value) : '';
}

function formatErrorText(error: ApiErrorState, locale: Locale): string {
  const isZh = locale === 'zh';
  switch (error.code) {
    case 'DEVICE_CODE_NOT_FOUND':
      return isZh ? '未找到该登录确认请求，请重新发起。' : 'Request not found. Please start again.';
    case 'DEVICE_CODE_EXPIRED':
      return isZh ? '确认码已过期，请在工具中重新发起。' : 'This code has expired. Please start again.';
    case 'DEVICE_CODE_ALREADY_USED':
      return isZh ? '该请求已处理完成。' : 'This request has already been handled.';
    case 'KILL_SWITCH_ACTIVE':
    case 'MCP_DISABLED':
      return isZh ? '当前暂不支持外部工具登录。' : 'External tool sign-in is currently unavailable.';
    case 'AUTH_REQUIRED':
      return isZh ? '请先登录后重试。' : 'Please sign in and try again.';
    default:
      if (error.status === 410) {
        return isZh ? '确认码已过期，请在工具中重新发起。' : 'This code has expired. Please start again.';
      }
      if (error.status === 409) {
        return isZh ? '该请求已处理完成。' : 'This request has already been handled.';
      }
      return isZh ? '无法验证该请求，请稍后重试。' : 'Unable to verify this request. Try again.';
  }
}

export interface AppDeviceVerifyPageProps {
  readonly plugin: BiDomainPlugin;
  readonly locale: Locale;
  readonly onToggleLocale: () => void;
  readonly resolvedScheme?: ColorScheme;
  readonly onSetTheme?: (scheme: ColorScheme) => void;
  readonly user?: AuthUserIdentity | null;
  readonly fallbackDisplayName?: string;
  readonly apiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly initialUserCode?: string;
  readonly onBackToWorkbench: () => void;
  /** Optional handler invoked when /device is opened without ?user_code= (e.g. redirect to settings). */
  readonly onMissingUserCode?: () => void;
  readonly brandLogo?: ReactNode;
}

export function AppDeviceVerifyPage({
  plugin,
  locale,
  onToggleLocale,
  resolvedScheme = 'light',
  onSetTheme,
  user = null,
  fallbackDisplayName,
  apiBaseUrl,
  fetchImpl,
  initialUserCode,
  onBackToWorkbench,
  onMissingUserCode,
  brandLogo,
}: AppDeviceVerifyPageProps) {
  const isZh = locale === 'zh';

  const [userCode, setUserCode] = useState<string>(() => readUserCodeFromLocation(initialUserCode));
  const [manualInput, setManualInput] = useState<string>(() =>
    readUserCodeFromLocation(initialUserCode),
  );
  const [phase, setPhase] = useState<VerifyPhase>(() =>
    readUserCodeFromLocation(initialUserCode) ? 'loading' : 'idle',
  );
  const [lookupData, setLookupData] = useState<DeviceVerifyLookupResponse | null>(null);
  const [decisionData, setDecisionData] = useState<DeviceVerifyDecisionResponse | null>(null);
  const [apiError, setApiError] = useState<ApiErrorState | null>(null);
  const autoLookupCodeRef = useRef<string | null>(null);
  const redirectedRef = useRef(false);

  const runLookup = useCallback(
    async (formatted: string) => {
      if (formatted.replace(/-/g, '').length < 8) {
        setLookupData(null);
        setApiError({ code: 'DEVICE_CODE_NOT_FOUND' });
        setPhase('error');
        return;
      }
      setPhase('loading');
      setApiError(null);
      setDecisionData(null);

      try {
        const result = await fetchDeviceApi<DeviceVerifyLookupResponse>(
          `/api/auth/device/verify?user_code=${encodeURIComponent(formatted)}`,
          { method: 'GET' },
          apiBaseUrl,
          fetchImpl,
        );
        if (!result.ok) {
          setLookupData(null);
          setApiError(result.error);
          setPhase('error');
          return;
        }
        setLookupData(result.data);
        if (result.data.status === 'APPROVED') {
          setDecisionData({
            ok: true,
            userCode: result.data.userCode,
            status: 'APPROVED',
            clientId: result.data.clientId,
            scope: result.data.scope,
          });
          setPhase('approved');
        } else if (result.data.status === 'DENIED') {
          setDecisionData({
            ok: true,
            userCode: result.data.userCode,
            status: 'DENIED',
            clientId: result.data.clientId,
            scope: result.data.scope,
          });
          setPhase('denied');
        } else if (result.data.status === 'EXPIRED') {
          setApiError({ status: 410, code: 'DEVICE_CODE_EXPIRED' });
          setPhase('error');
        } else if (result.data.status === 'CONSUMED') {
          setApiError({ status: 409, code: 'DEVICE_CODE_ALREADY_USED' });
          setPhase('error');
        } else {
          setPhase('pending');
        }
      } catch {
        setLookupData(null);
        setApiError({});
        setPhase('error');
      }
    },
    [apiBaseUrl, fetchImpl],
  );

  useEffect(() => {
    const syncFromLocation = () => {
      const code = readUserCodeFromLocation(initialUserCode);
      setUserCode(code);
      if (code) {
        setManualInput(code);
      }
      if (!code) {
        if (onMissingUserCode) {
          if (!redirectedRef.current) {
            redirectedRef.current = true;
            onMissingUserCode();
          }
        } else {
          setPhase('idle');
        }
        return;
      }
      redirectedRef.current = false;
      if (autoLookupCodeRef.current !== code) {
        autoLookupCodeRef.current = code;
        void runLookup(code);
      }
    };
    syncFromLocation();
    if (typeof window === 'undefined') {
      return;
    }
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener(SHELL_NAVIGATE_EVENT, syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener(SHELL_NAVIGATE_EVENT, syncFromLocation);
    };
  }, [initialUserCode, onMissingUserCode, runLookup]);

  const handleManualSubmit = (event: FormEvent) => {
    event.preventDefault();
    const formatted = formatDeviceUserCode(manualInput);
    setManualInput(formatted);
    setUserCode(formatted);
    autoLookupCodeRef.current = formatted;
    void runLookup(formatted);
  };

  const handleDecision = async (decision: 'approve' | 'deny') => {
    if (!lookupData || phase === 'submitting') {
      return;
    }
    setPhase('submitting');
    setApiError(null);
    try {
      const body: DeviceVerifyDecisionRequest = {
        user_code: lookupData.userCode,
        decision,
      };
      const result = await fetchDeviceApi<DeviceVerifyDecisionResponse>(
        '/api/auth/device/verify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        apiBaseUrl,
        fetchImpl,
      );
      if (!result.ok) {
        setApiError(result.error);
        setPhase('error');
        return;
      }
      setDecisionData(result.data);
      setPhase(result.data.status === 'APPROVED' ? 'approved' : 'denied');
    } catch {
      setApiError({});
      setPhase('error');
    }
  };

  if (!userCode && onMissingUserCode) {
    return null;
  }

  const nextTheme: ColorScheme = resolvedScheme === 'dark' ? 'light' : 'dark';
  const accountDisplayName =
    user?.displayName ?? fallbackDisplayName ?? (isZh ? '当前用户' : 'Current user');
  const clientDisplayName = formatClientName(
    decisionData?.clientId ?? lookupData?.clientId,
    locale,
  );
  const displayCode = lookupData?.userCode ?? decisionData?.userCode ?? userCode;
  const activeScopeString = decisionData?.scope ?? lookupData?.scope ?? 'mcp:read';
  const requestedScopes = parseRequestedScopes(activeScopeString);
  const requestsWrite = hasWriteScope(activeScopeString);

  const brandName = resolveBrandName(plugin.brand.name, locale);
  const brandMarkSeed = resolveBrandName(plugin.brand.name, plugin.brand.defaultLocale);

  return (
    <ScrollArea
      axis="vertical"
      className={styles.page}
      viewportClassName={styles.pageViewport}
    >
      <div className={styles.inner}>
        <header className={styles.topBar}>
          <div className={styles.brandCluster}>
            {brandLogo ?? <ScreenShellMark name={brandMarkSeed} size={24} />}
            <span className={styles.brandName}>{brandName}</span>
          </div>

          <div className={styles.actions}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBackToWorkbench}
            >
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{isZh ? '返回工作台' : 'Back'}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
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
                className={styles.utilBtnIcon}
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
        </header>

        <main
          className={styles.card}
          data-testid="device-confirm-card"
          aria-label={isZh ? '确认登录请求' : 'Confirm sign-in'}
        >
          {phase === 'idle' ? (
            <div className={styles.stateBlock}>
              <h1 className={styles.title}>
                {isZh ? '确认设备访问授权' : 'Authorize Device Access'}
              </h1>
              <p className={styles.summary}>
                {isZh
                  ? '输入终端或本地 MCP 客户端展示的 8 位确认码以核对授权范围。'
                  : 'Enter the 8-character user code displayed by your local CLI or MCP client.'}
              </p>
              <form
                className={styles.manualForm}
                data-testid="device-code-form"
                onSubmit={handleManualSubmit}
              >
                <label htmlFor="app-device-user-code-input" className={styles.manualLabel}>
                  {isZh ? '设备确认码 (XXXX-XXXX)' : 'Device User Code (XXXX-XXXX)'}
                </label>
                <div className={styles.manualRow}>
                  <input
                    id="app-device-user-code-input"
                    type="text"
                    className={styles.manualInput}
                    value={manualInput}
                    onChange={(event) => setManualInput(formatDeviceUserCode(event.target.value))}
                    placeholder="ABCD-2345"
                    maxLength={9}
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                  <Button type="submit" variant="primary" size="md">
                    {isZh ? '查询' : 'Verify'}
                  </Button>
                </div>
              </form>
            </div>
          ) : phase === 'loading' ? (
            <div className={styles.loadingBlock} role="status" aria-live="polite">
              <Loader2 size={16} strokeWidth={2} className={styles.spinner} aria-hidden="true" />
              <span>{isZh ? '正在核对确认码…' : 'Checking code…'}</span>
            </div>
          ) : phase === 'error' && apiError ? (
            <div className={styles.stateBlock} role="alert">
              <XCircle size={22} strokeWidth={1.75} className={styles.dangerIcon} aria-hidden="true" />
              <h1 className={styles.title}>
                {isZh ? '无法完成确认' : 'Unable to confirm'}
              </h1>
              <p className={styles.summary}>{formatErrorText(apiError, locale)}</p>
              <div className={styles.actionRow}>
                {!onMissingUserCode && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    className={styles.actionBtn}
                    data-testid="device-retry-code-btn"
                    onClick={() => {
                      setApiError(null);
                      setLookupData(null);
                      autoLookupCodeRef.current = null;
                      setPhase('idle');
                    }}
                  >
                    {isZh ? '重新输入确认码' : 'Enter another code'}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className={styles.actionBtn}
                  onClick={onBackToWorkbench}
                >
                  {isZh ? '返回工作台' : 'Back to workbench'}
                </Button>
              </div>
            </div>
          ) : (phase === 'pending' || phase === 'submitting') && lookupData ? (
            <div className={styles.stateBlock}>
              <h1 className={styles.title}>
                {isZh
                  ? `允许 ${clientDisplayName} 访问？`
                  : `Allow ${clientDisplayName} to sign in?`}
              </h1>
              <p className={styles.summary}>
                {isZh
                  ? `将以 ${accountDisplayName} 的身份登录`
                  : `Signing in as ${accountDisplayName}`}
              </p>
              <div className={styles.codeBlock} data-testid="device-confirm-code">
                {displayCode}
              </div>

              <div
                className={styles.scopePanel}
                data-testid="device-scope-list"
                data-scopes={requestedScopes.join(' ')}
              >
                <div className={styles.scopeHeader}>
                  <span className={styles.scopeLabel}>
                    {isZh ? '请求权限范围' : 'Requested Scopes'}
                  </span>
                  {requestsWrite ? (
                    <Badge
                      size="sm"
                      tone="danger"
                      data-testid="device-scope-write-badge"
                    >
                      {isZh ? '包含写入权限' : 'Includes write access'}
                    </Badge>
                  ) : (
                    <Badge
                      size="sm"
                      tone="success"
                      data-testid="device-scope-readonly-badge"
                    >
                      {isZh ? '仅限只读' : 'Read-only'}
                    </Badge>
                  )}
                </div>
                {requestsWrite && (
                  <div className={styles.scopeBadges}>
                    {requestedScopes.map((scopeToken) => {
                      const isWriteToken = scopeToken.toLowerCase() === 'mcp:write';
                      return (
                        <Badge
                          key={scopeToken}
                          size="sm"
                          tone={isWriteToken ? 'danger' : 'info'}
                          data-scope={scopeToken}
                        >
                          <span className={styles.scopeCode}>{scopeToken}</span>
                        </Badge>
                      );
                    })}
                  </div>
                )}
              </div>

              {requestsWrite ? (
                <div
                  className={styles.scopeNotice}
                  data-severity="danger"
                  data-testid="device-write-scope-warning"
                  role="alert"
                >
                  <ShieldAlert size={16} strokeWidth={2} className={styles.scopeNoticeIcon} aria-hidden="true" />
                  <div className={styles.scopeNoticeCopy}>
                    <span className={styles.scopeNoticeTitle}>
                      {isZh ? '注意：此次授权包含写入权限 (mcp:write)' : 'Warning: Write access requested (mcp:write)'}
                    </span>
                    <span>
                      {isZh
                        ? '批准后，该客户端除读取数据外，还可代表您的账号执行受控写入操作（受当前角色与数据权限策略约束）。请仅在完全信任该客户端时批准。'
                        : 'Approving grants this client permission to execute controlled write mutations on your behalf (subject to your RBAC and data policies), in addition to read access. Only approve trusted clients.'}
                    </span>
                  </div>
                </div>
              ) : (
                <div
                  className={styles.scopeNotice}
                  data-testid="device-readonly-scope-notice"
                  role="status"
                >
                  <ShieldCheck size={15} strokeWidth={1.75} className={styles.scopeNoticeIcon} aria-hidden="true" />
                  <span>
                    {isZh
                      ? '本次授权仅限只读访问，数据可见范围与您本人当前账号权限一致，随时可在设置中吊销。'
                      : 'Read-only access matching your account permissions. You can revoke this device at any time in Settings.'}
                  </span>
                </div>
              )}

              <div className={styles.actionRow}>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className={styles.actionBtn}
                  data-testid="device-deny-btn"
                  disabled={phase === 'submitting'}
                  onClick={() => {
                    void handleDecision('deny');
                  }}
                >
                  {isZh ? '拒绝' : 'Deny'}
                </Button>
                <Button
                  type="button"
                  variant={requestsWrite ? 'danger' : 'primary'}
                  size="md"
                  className={styles.actionBtn}
                  data-testid="device-approve-btn"
                  loading={phase === 'submitting'}
                  onClick={() => {
                    void handleDecision('approve');
                  }}
                >
                  {requestsWrite
                    ? isZh
                      ? '允许读写访问'
                      : 'Approve read & write'
                    : isZh
                      ? '允许访问'
                      : 'Allow'}
                </Button>
              </div>
            </div>
          ) : phase === 'approved' && decisionData ? (
            <div className={styles.stateBlock} role="status" aria-live="polite">
              <CheckCircle2 size={24} strokeWidth={1.75} className={styles.successIcon} aria-hidden="true" />
              <h1 className={styles.title}>
                {isZh ? `已允许 ${clientDisplayName} 访问` : `${clientDisplayName} is signed in`}
              </h1>
              <p className={styles.summary}>
                {isZh
                  ? '可以关闭此页面，返回工具继续使用。'
                  : 'You can close this page and return to your tool.'}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={onBackToWorkbench}
              >
                {isZh ? '返回工作台' : 'Back to workbench'}
              </Button>
            </div>
          ) : phase === 'denied' && decisionData ? (
            <div className={styles.stateBlock} role="status" aria-live="polite">
              <XCircle size={24} strokeWidth={1.75} className={styles.mutedIcon} aria-hidden="true" />
              <h1 className={styles.title}>
                {isZh ? '已拒绝此次请求' : 'Request declined'}
              </h1>
              <p className={styles.summary}>
                {isZh
                  ? `未允许 ${clientDisplayName} 访问您的账户。`
                  : `${clientDisplayName} was not granted access.`}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={onBackToWorkbench}
              >
                {isZh ? '返回工作台' : 'Back to workbench'}
              </Button>
            </div>
          ) : null}
        </main>
      </div>
    </ScrollArea>
  );
}

export { AppDeviceVerifyPage as DeviceVerifyPage };
export default AppDeviceVerifyPage;
