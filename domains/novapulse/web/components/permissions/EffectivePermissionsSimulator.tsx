import { useMemo } from 'react';
import {
  EffectivePermissionsSimulator as AppEffectivePermissionsSimulator,
  evaluateSimulatorSampleRows,
  type EffectivePermissionsSimulatorProps,
  type EvaluateSimulatorSampleRowsInput,
  type SimulatorMember,
} from '@local-bi/app-shell/permissions-simulator';
import { PermissionsI18nProvider } from '@local-bi/app-shell/permissions';
import { useI18n } from '../../i18n/context.tsx';

export {
  evaluateSimulatorSampleRows,
  type EffectivePermissionsSimulatorProps,
  type EvaluateSimulatorSampleRowsInput,
  type SimulatorMember,
};

export function EffectivePermissionsSimulator(props: EffectivePermissionsSimulatorProps) {
  const { locale, t, privacyMask, maskName, maskEmail } = useI18n();
  const isZh = locale === 'zh';
  const pageLabelFallbacks = useMemo(
    () => ({ activities: isZh ? '动态' : 'Activities' }),
    [isZh],
  );
  return (
    <PermissionsI18nProvider
      locale={locale}
      privacyMask={privacyMask}
      maskName={maskName}
      maskEmail={maskEmail}
      copy={t.permissionsPage}
      pageLabelFallbacks={pageLabelFallbacks}
    >
      <AppEffectivePermissionsSimulator pageLabelFallbacks={pageLabelFallbacks} {...props} />
    </PermissionsI18nProvider>
  );
}
