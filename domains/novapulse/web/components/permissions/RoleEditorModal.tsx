import {
  PermissionsI18nProvider,
  RoleEditorModal as AppRoleEditorModal,
  type RoleEditorModalProps,
} from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { RoleEditorModalProps };

export function RoleEditorModal(props: RoleEditorModalProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppRoleEditorModal {...props} />
    </PermissionsI18nProvider>
  );
}
