import {
  AuthorizedMembersTable as AppAuthorizedMembersTable,
  PermissionsI18nProvider,
  type AuthorizedMembersTableProps,
} from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { AuthorizedMembersTableProps };

export function AuthorizedMembersTable(props: AuthorizedMembersTableProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppAuthorizedMembersTable {...props} />
    </PermissionsI18nProvider>
  );
}
