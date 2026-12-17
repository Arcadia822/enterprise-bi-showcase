import {
  RuleDataSourcesStudioTab as AppRuleDataSourcesStudioTab,
  type RuleDataSourcesStudioTabProps,
} from '@local-bi/app-shell/permissions-studio';
import { PermissionsI18nProvider } from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { RuleDataSourcesStudioTabProps };

export function RuleDataSourcesStudioTab(props: RuleDataSourcesStudioTabProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppRuleDataSourcesStudioTab {...props} />
    </PermissionsI18nProvider>
  );
}

export default RuleDataSourcesStudioTab;
