import {
  PermissionsI18nProvider,
  RolesManagementPanel as AppRolesManagementPanel,
  type RolesManagementPanelProps,
} from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { RolesManagementPanelProps };

export function RolesManagementPanel(props: RolesManagementPanelProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppRolesManagementPanel {...props} />
    </PermissionsI18nProvider>
  );
}
