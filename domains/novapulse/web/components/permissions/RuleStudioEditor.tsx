import {
  RuleStudioEditor as AppRuleStudioEditor,
  type RuleStudioEditorProps,
} from '@local-bi/app-shell/permissions-studio';
import { PermissionsI18nProvider } from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export type { RuleStudioEditorProps };

export function RuleStudioEditor(props: RuleStudioEditorProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
    >
      <AppRuleStudioEditor {...props} />
    </PermissionsI18nProvider>
  );
}

export default RuleStudioEditor;
