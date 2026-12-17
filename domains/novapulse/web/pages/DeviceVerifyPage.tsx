import { useCallback } from 'react';
import { AppDeviceVerifyPage } from '@local-bi/app-shell/shell';
import { useWorkbench } from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import { getFirstAllowedRoute } from '../lib/permissions-scope.ts';
import { NOVAPULSE_FALLBACK_PLUGIN, NovaPulseLogo } from './LoginPage.tsx';

export function DeviceVerifyPage() {
  const {
    authUser,
    effectivePermissions,
    effectivePermissionsReady,
    currentUser,
    apiBaseUrl,
    fetchImpl,
    navigate,
    openSettings,
    resolvedScheme,
    setTheme,
  } = useWorkbench();
  const { locale, toggleLocale } = useI18n();

  const handleMissingUserCode = useCallback(() => {
    const fallbackRoute = effectivePermissionsReady
      ? getFirstAllowedRoute(effectivePermissions)
      : 'overview-today';
    navigate(fallbackRoute);
    openSettings('account');
  }, [effectivePermissions, effectivePermissionsReady, navigate, openSettings]);

  const handleBack = useCallback(() => {
    navigate('overview-today');
  }, [navigate]);

  return (
    <AppDeviceVerifyPage
      plugin={NOVAPULSE_FALLBACK_PLUGIN}
      locale={locale}
      onToggleLocale={toggleLocale}
      resolvedScheme={resolvedScheme}
      onSetTheme={setTheme}
      user={authUser}
      fallbackDisplayName={locale === 'zh' ? currentUser.nameZh : currentUser.nameEn}
      apiBaseUrl={apiBaseUrl}
      fetchImpl={fetchImpl}
      onBackToWorkbench={handleBack}
      onMissingUserCode={handleMissingUserCode}
      brandLogo={<NovaPulseLogo size={24} />}
    />
  );
}

export default DeviceVerifyPage;
