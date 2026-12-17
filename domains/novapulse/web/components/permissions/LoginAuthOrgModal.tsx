import {
  LoginAuthOrgModal as AppLoginAuthOrgModal,
  type LoginAuthOrgModalProps,
} from '@local-bi/app-shell/permissions-org-modal';
import { PermissionsI18nProvider } from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { LoginAuthOrgModalProps };

export function LoginAuthOrgModal(props: LoginAuthOrgModalProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppLoginAuthOrgModal {...props} />
    </PermissionsI18nProvider>
  );
}
