import type {
  DomainObservabilitySpec,
  PlatformStatusResponse,
} from '@local-bi/contracts';
import {
  AppStatusPage,
  formatHhmm,
  mapPlatformStatusToServices as mapPlatformStatusToServicesCore,
  resolveStatusApiUrl,
  sanitizeDisplaySnippet,
} from '@local-bi/app-shell/shell';
import { DEFAULT_FALLBACK_TIMEZONE } from '@local-bi/ui-kit/timezone';
import type { Service } from '@local-bi/ui-kit/arc/blocks/uptime-status/uptime-data.ts';
import { NOVAPULSE_OBSERVABILITY_SPEC } from '../../contracts/observability.ts';
import { FilterBar } from '../components/workbench/FilterBar.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import { NOVAPULSE_FALLBACK_PLUGIN, NovaPulseLogo } from './LoginPage.tsx';

export { formatHhmm, resolveStatusApiUrl, sanitizeDisplaySnippet };

export function mapPlatformStatusToServices(
  status: PlatformStatusResponse | null,
  fallbackSpec: DomainObservabilitySpec = NOVAPULSE_OBSERVABILITY_SPEC,
  timeZone: string = DEFAULT_FALLBACK_TIMEZONE,
): Service[] {
  return mapPlatformStatusToServicesCore(status, fallbackSpec, timeZone);
}

export interface StatusPageProps {
  initialStatus?: PlatformStatusResponse | null;
}

export function StatusPage({ initialStatus = null }: StatusPageProps) {
  const {
    isAuthenticated,
    navigate,
    resolvedScheme,
    setTheme,
    apiBaseUrl,
    fetchProtected,
  } = useWorkbench();
  const { locale, toggleLocale, t } = useI18n();

  return (
    <AppStatusPage
      plugin={{
        ...NOVAPULSE_FALLBACK_PLUGIN,
        observability: NOVAPULSE_OBSERVABILITY_SPEC,
      }}
      locale={locale}
      onToggleLocale={toggleLocale}
      resolvedScheme={resolvedScheme}
      onSetTheme={setTheme}
      isAuthenticated={isAuthenticated}
      onBack={() => navigate(isAuthenticated ? 'overview-today' : 'login')}
      apiBaseUrl={apiBaseUrl}
      fetchProtected={fetchProtected}
      initialStatus={initialStatus}
      observabilitySpec={NOVAPULSE_OBSERVABILITY_SPEC}
      brandLogo={<NovaPulseLogo size={24} />}
      builtWithLabel={t.login.builtWithFactory}
      renderAuditFilterBar={(control) => (
        <FilterBar flush sticky={false} primary={control} />
      )}
    />
  );
}

export default StatusPage;
