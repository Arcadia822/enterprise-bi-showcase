import {
  RuleScopeBuilder as AppRuleScopeBuilder,
  type RuleScopeBuilderProps,
} from '@local-bi/app-shell/permissions-studio';
import { PermissionsI18nProvider } from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { RuleScopeBuilderProps };

export function RuleScopeBuilder(props: RuleScopeBuilderProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppRuleScopeBuilder {...props} />
    </PermissionsI18nProvider>
  );
}
