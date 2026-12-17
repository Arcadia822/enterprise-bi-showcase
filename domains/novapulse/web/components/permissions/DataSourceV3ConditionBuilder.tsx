import {
  DataSourceV3ConditionBuilder as AppDataSourceV3ConditionBuilder,
  type DataSourceV3ConditionBuilderProps,
} from '@local-bi/app-shell/permissions-studio';
import { PermissionsI18nProvider } from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { DataSourceV3ConditionBuilderProps };

export function DataSourceV3ConditionBuilder(props: DataSourceV3ConditionBuilderProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppDataSourceV3ConditionBuilder {...props} />
    </PermissionsI18nProvider>
  );
}
