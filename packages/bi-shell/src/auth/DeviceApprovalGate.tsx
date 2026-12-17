import type { AuthUserIdentity, BiDomainPlugin, Locale } from '@local-bi/contracts';
import { AppDeviceVerifyPage } from '../pages/DeviceVerifyPage.tsx';

export interface DeviceApprovalGateProps {
  readonly plugin: BiDomainPlugin;
  readonly locale: Locale;
  readonly onToggleLocale: () => void;
  readonly user: AuthUserIdentity | null;
  readonly apiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly initialUserCode?: string;
  readonly onBackToWorkbench?: () => void;
  readonly onNavigate?: (url: string) => void;
}

export function DeviceApprovalGate({
  plugin,
  locale,
  onToggleLocale,
  user,
  apiBaseUrl,
  fetchImpl,
  initialUserCode,
  onBackToWorkbench,
  onNavigate,
}: DeviceApprovalGateProps) {
  const handleBack = () => {
    if (onBackToWorkbench) {
      onBackToWorkbench();
      return;
    }
    if (onNavigate) {
      onNavigate('/');
      return;
    }
    if (typeof window !== 'undefined' && window.location) {
      window.location.assign('/');
    }
  };

  return (
    <AppDeviceVerifyPage
      plugin={plugin}
      locale={locale}
      onToggleLocale={onToggleLocale}
      user={user}
      apiBaseUrl={apiBaseUrl}
      fetchImpl={fetchImpl}
      initialUserCode={initialUserCode}
      onBackToWorkbench={handleBack}
    />
  );
}
