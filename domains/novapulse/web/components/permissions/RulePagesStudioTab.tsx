import {
  RulePagesStudioTab as AppRulePagesStudioTab,
  type RulePagesStudioTabProps,
} from '@local-bi/app-shell/permissions-studio';
import { PermissionsI18nProvider } from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { RulePagesStudioTabProps };

export function RulePagesStudioTab(props: RulePagesStudioTabProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppRulePagesStudioTab {...props} />
    </PermissionsI18nProvider>
  );
}

export default RulePagesStudioTab;
