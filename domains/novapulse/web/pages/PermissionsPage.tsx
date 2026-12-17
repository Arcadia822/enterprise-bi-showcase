import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import {
  AppPermissionsPage,
  clearPermissionsSwrCache,
  type PermissionsSwrCacheEntry,
} from '@local-bi/app-shell/permissions';
import { useWorkbench } from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import {
  SHOWCASE_PERSONA_EVENT,
  getShowcaseSandboxEngine,
} from '../showcase/sandbox-store.ts';

export { clearPermissionsSwrCache, type PermissionsSwrCacheEntry };

export function PermissionsPage() {
  const {
    permissionsTab,
    fetchProtected,
    apiBaseUrl,
    directoryUsers,
    effectivePermissions,
    isGuest,
    authUser,
    authSession,
    refreshEffectivePermissions,
    hydrateDirectoryUsersFromOrgSnapshot,
    retryAuthProviders,
  } = useWorkbench();
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  const isZh = locale === 'zh';
  const [resetSeq, setResetSeq] = useState(0);

  useEffect(() => {
    const onPersonaEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ readonly reset?: boolean }>).detail;
      if (detail?.reset) {
        setResetSeq((seq) => seq + 1);
      }
    };
    window.addEventListener(SHOWCASE_PERSONA_EVENT, onPersonaEvent);
    return () => {
      window.removeEventListener(SHOWCASE_PERSONA_EVENT, onPersonaEvent);
    };
  }, []);

  const isConfirmedAdmin =
    !isGuest &&
    Boolean(authUser?.roles.includes('platform_admin')) &&
    effectivePermissions.isAdmin === true;

  const pageLabelFallbacks = useMemo(
    () => ({
      activities: isZh ? '动态' : 'Activities',
    }),
    [isZh],
  );

  const handleResetDemo = () => {
    const engine = getShowcaseSandboxEngine();
    engine.resetDemoSandbox();
    clearPermissionsSwrCache();
    setResetSeq((seq) => seq + 1);
    void refreshEffectivePermissions();
    retryAuthProviders();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, width: '100%' }}>
      <div
        data-testid="permissions-sandbox-banner"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '8px 20px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--card)',
          fontSize: '12px',
          color: 'var(--muted-foreground)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" style={{ color: '#0284c7', flexShrink: 0 }} />
          <span>
            {isZh
              ? '浏览器内 V3 权限实时沙盒（localStorage 持久化）：修改角色、页面授权或 Tab-3 行级规则后立即生效，可随时切换角色验证。'
              : 'Live in-browser V3 permissions sandbox (localStorage): edits to roles, page grants, and Tab-3 RLS rules apply immediately across persona switches.'}
          </span>
        </div>
        <button
          type="button"
          data-testid="permissions-reset-demo-btn"
          onClick={handleResetDemo}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 10px',
            borderRadius: '6px',
            border: '1px solid var(--border)',
            background: 'var(--background)',
            color: 'var(--foreground)',
            fontSize: '12px',
            fontWeight: 500,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>{isZh ? '重置演示数据 / Reset Demo Data' : 'Reset Demo Data'}</span>
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <AppPermissionsPage
          key={`permissions-sandbox-${resetSeq}`}
          domainId="novapulse"
          activeTab={permissionsTab}
          showBuiltInTabs={false}
          locale={locale}
          privacyMask={privacyMask}
          maskName={maskName}
          maskEmail={maskEmail}
          copy={t.permissionsPage}
          pageLabelFallbacks={pageLabelFallbacks}
          apiBaseUrl={fetchProtected ? undefined : apiBaseUrl}
          fetchProtected={fetchProtected}
          authUser={authUser}
          authSession={authSession}
          isGuest={isGuest}
          isAdmin={isConfirmedAdmin}
          effectivePolicyRevision={effectivePermissions.policyRevision}
          directoryUsers={directoryUsers}
          onRefreshEffectivePermissions={refreshEffectivePermissions}
          onOrgSnapshotLoaded={hydrateDirectoryUsersFromOrgSnapshot}
        />
      </div>
    </div>
  );
}

export default PermissionsPage;
