import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { MotionConfig, motion, useReducedMotion } from 'motion/react';
import type { BiShellRuntimeContext, DomainShellConfig } from '@local-bi/contracts';
import { AppShellHost } from '@local-bi/app-shell/shell';
import '@local-bi/app-shell/shell.css';
import { motionTokens } from '@local-bi/ui-kit/arc/lib/motion-tokens.ts';
import './novapulse.css';
import { NovaPulseAnalyticsProvider } from './analytics/novapulse-analytics-context.tsx';
import { PrivacyBlurGuard } from './components/workbench/PrivacyBlurGuard.tsx';
import { NovaPulseLogo, WorkbenchShell } from './components/workbench/WorkbenchShell.tsx';
import { WorkbenchProvider, useWorkbench } from './context/workbench-context.tsx';
import { I18nProvider, useI18n } from './i18n/context.tsx';
import type { RouteId } from './data/types.ts';
import { getFirstAllowedRoute, isPageAllowed } from './lib/permissions-scope.ts';
import {
  ActivitiesRoute,
  ClientDetailRoute,
  ClientsTableRoute,
  DepartmentDetailRoute,
  DepartmentTableRoute,
  DepartmentsRoute,
  FunnelRoute,
  ManagerEfficiencyRoute,
  MonthOverviewRoute,
  OverviewRoute,
  PeopleCostRoute,
  PeopleTableRoute,
  PermissionsRoute,
  PersonDetailRoute,
  PivotRoute,
  ProjectDetailRoute,
  ProjectsRoute,
  prefetchWorkspacePages,
} from './lib/route-preload.tsx';
import { TodayOverviewPage } from './pages/TodayOverviewPage.tsx';

const DrilldownModal = lazy(() =>
  import('./components/workbench/DrilldownModal.tsx').then((m) => ({
    default: m.DrilldownModal,
  })),
);

const DeviceVerifyPage = lazy(() =>
  import('./pages/DeviceVerifyPage.tsx').then((m) => ({ default: m.DeviceVerifyPage })),
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage.tsx').then((m) => ({ default: m.LoginPage })),
);
const StatusPage = lazy(() =>
  import('./pages/StatusPage.tsx').then((m) => ({ default: m.StatusPage })),
);

const ActivitiesPage = ActivitiesRoute.Component;
const ClientDetailPage = ClientDetailRoute.Component;
const ClientsTablePage = ClientsTableRoute.Component;
const DepartmentDetailPage = DepartmentDetailRoute.Component;
const DepartmentTablePage = DepartmentTableRoute.Component;
const DepartmentsPage = DepartmentsRoute.Component;
const FunnelPage = FunnelRoute.Component;
const ManagerEfficiencyPage = ManagerEfficiencyRoute.Component;
const MonthOverviewPage = MonthOverviewRoute.Component;
const OverviewPage = OverviewRoute.Component;
const PeopleCostPage = PeopleCostRoute.Component;
const PeopleTablePage = PeopleTableRoute.Component;
const PermissionsPage = PermissionsRoute.Component;
const PersonDetailPage = PersonDetailRoute.Component;
const PivotPage = PivotRoute.Component;
const ProjectDetailPage = ProjectDetailRoute.Component;
const ProjectsPage = ProjectsRoute.Component;
const enterEase = [...motionTokens.ease.enter] as [number, number, number, number];
const NON_FULL_BLEED_SLOT_MIN_HEIGHT =
  'calc(100dvh - var(--topbar-height, var(--control-height-lg, 44px)) - var(--space-8, 24px) - 16px)';
const PAGE_STATE_CONTAINER_STYLE = {
  flex: 1,
  width: '100%',
  height: '100%',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '10px',
  padding: '32px',
  color: 'var(--muted-foreground)',
  textAlign: 'center',
} as const;

function hasDeviceUserCodeInLocation(): boolean {
  if (typeof window === 'undefined' || !window.location) {
    return false;
  }
  const value = new URLSearchParams(window.location.search).get('user_code');
  return Boolean(value && value.trim().length > 0);
}

function RouteLoadingFallback({ fullScreen = false }: { fullScreen?: boolean }) {
  const { locale } = useI18n();
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="route-suspense-fallback"
      style={{
        ...(fullScreen
          ? {
              minHeight: '100dvh',
              height: '100dvh',
            }
          : {
              flex: 1,
              height: '100%',
              minHeight: 0,
            }),
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '10px',
        padding: '24px',
        background: fullScreen ? 'var(--background)' : 'transparent',
        color: 'var(--muted-foreground)',
        fontSize: 'var(--text-sm, 0.875rem)',
      }}
    >
      <Loader2
        size={16}
        strokeWidth={2}
        aria-hidden="true"
        className="cw-session-spinner"
      />
      <span>{locale === 'zh' ? '正在加载页面...' : 'Loading view...'}</span>
    </div>
  );
}

function NovaPulseRuntimeGuards({ children }: { children: ReactNode }) {
  const {
    route,
    isAuthenticated,
    effectivePermissions,
    effectivePermissionsReady,
    navigate,
    openSettings,
    reduceMotion,
  } = useWorkbench();

  const hasDeviceUserCode = route === 'device' && hasDeviceUserCodeInLocation();

  useEffect(() => {
    if (!isAuthenticated || route !== 'device' || hasDeviceUserCode) {
      return;
    }
    const targetRoute = effectivePermissionsReady
      ? getFirstAllowedRoute(effectivePermissions)
      : 'overview-today';
    navigate(targetRoute);
    openSettings('account');
  }, [
    effectivePermissions,
    effectivePermissionsReady,
    hasDeviceUserCode,
    isAuthenticated,
    navigate,
    openSettings,
    route,
  ]);

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <PrivacyBlurGuard />
      {children}
    </MotionConfig>
  );
}

function NovaPulseRouteView() {
  const {
    route,
    selectedProjectContract,
    selectedPersonKey,
    selectedDepartmentKey,
    selectedClientKey,
    authUser,
    effectivePermissions,
    effectivePermissionsReady,
    navigate,
    reduceMotion,
    datasetReady,
    dataLoading,
    dataError,
  } = useWorkbench();
  const { locale, t } = useI18n();
  const osReduced = useReducedMotion();
  const reduced = reduceMotion || osReduced;

  const renderPageByRoute = (targetRoute: RouteId) => {
    switch (targetRoute) {
      case 'overview-month':
        return <MonthOverviewPage />;
      case 'overview-today':
        return <TodayOverviewPage />;
      case 'projects':
        return <ProjectsPage />;
      case 'clients':
        return <ClientsTablePage />;
      case 'project-detail':
        return <ProjectDetailPage />;
      case 'person-detail':
        return <PersonDetailPage />;
      case 'department-detail':
        return <DepartmentDetailPage />;
      case 'client-detail':
        return <ClientDetailPage />;
      case 'activities':
        return <ActivitiesPage />;
      case 'departments':
        return <DepartmentsPage />;
      case 'dept-table':
        return <DepartmentTablePage />;
      case 'people-table':
        return <PeopleTablePage />;
      case 'people-cost':
        return <PeopleCostPage />;
      case 'manager-efficiency':
        return <ManagerEfficiencyPage />;
      case 'pivot':
        return <PivotPage />;
      case 'funnel':
        return <FunnelPage />;
      case 'overview':
      default:
        return <OverviewPage />;
    }
  };

  const isConfirmedAdmin =
    Boolean(authUser?.roles.includes('platform_admin')) &&
    effectivePermissions.isAdmin === true;

  const pageKey =
    route === 'project-detail'
      ? `project-detail:${selectedProjectContract ?? ''}`
      : route === 'person-detail'
        ? `person-detail:${selectedPersonKey ?? ''}`
        : route === 'department-detail'
          ? `department-detail:${selectedDepartmentKey ?? ''}`
          : route === 'client-detail'
            ? `client-detail:${selectedClientKey ?? ''}`
            : route;

  // Warm the consolidated workspace pages bundle in the background once initial data is ready
  // so every subsequent page switch is synchronous with zero Suspense spinner or network wait.
  useEffect(() => {
    if (!datasetReady || typeof window === 'undefined') {
      return undefined;
    }
    let idleId: number | null = null;
    let timerId: number | undefined;
    const runPrefetch = () => {
      void prefetchWorkspacePages();
    };
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(runPrefetch, { timeout: 300 });
    } else {
      timerId = window.setTimeout(runPrefetch, 80);
    }
    return () => {
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      window.clearTimeout(timerId);
    };
  }, [datasetReady]);

  const renderPage = () => {
    if (route === 'permissions') {
      if (!isConfirmedAdmin) {
        const fallbackRoute = getFirstAllowedRoute(effectivePermissions);
        return (
          <div
            role="status"
            data-testid="permissions-unauthorized-guard"
            style={PAGE_STATE_CONTAINER_STYLE}
          >
            <AlertTriangle size={20} strokeWidth={1.75} aria-hidden="true" />
            <div style={{ fontSize: 'var(--text-sm, 0.875rem)', fontWeight: 500, color: 'var(--foreground)' }}>
              {locale === 'zh' ? '仅系统管理员可访问权限管理' : 'Administrator access required'}
            </div>
            <button
              type="button"
              onClick={() => navigate(fallbackRoute)}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid var(--border)',
                background: 'var(--card)',
                color: 'var(--foreground)',
                cursor: 'pointer',
              }}
            >
              {locale === 'zh' ? '返回工作台' : 'Return to workspace'}
            </button>
          </div>
        );
      }
      return <PermissionsPage />;
    }

    if (!datasetReady && dataLoading) {
      return (
        <div
          role="status"
          aria-live="polite"
          data-testid="lakehouse-loading-state"
          style={PAGE_STATE_CONTAINER_STYLE}
        >
          <Loader2
            size={20}
            strokeWidth={1.75}
            aria-hidden="true"
            className="cw-session-spinner"
          />
          <div style={{ fontSize: 'var(--text-sm, 0.875rem)', fontWeight: 500, color: 'var(--foreground)' }}>
            {t.app.lakeLoadingTitle}
          </div>
          <div style={{ fontSize: 'var(--text-xs, 0.75rem)', maxWidth: '360px' }}>
            {t.app.lakeLoadingDesc}
          </div>
        </div>
      );
    }

    if (!datasetReady && dataError) {
      return (
        <div
          role="alert"
          data-testid="lakehouse-error-state"
          style={PAGE_STATE_CONTAINER_STYLE}
        >
          <AlertTriangle size={20} strokeWidth={1.75} aria-hidden="true" />
          <div style={{ fontSize: 'var(--text-sm, 0.875rem)', fontWeight: 500, color: 'var(--foreground)' }}>
            {t.app.lakeErrorTitle}
          </div>
          <div style={{ fontSize: 'var(--text-xs, 0.75rem)', maxWidth: '420px' }}>
            {dataError}
          </div>
        </div>
      );
    }

    const effectiveRoute =
      effectivePermissionsReady && !isPageAllowed(route, effectivePermissions)
        ? getFirstAllowedRoute(effectivePermissions)
        : route;

    return renderPageByRoute(effectiveRoute);
  };

  const isFullBleed =
    route === 'projects' ||
    route === 'clients' ||
    route === 'activities' ||
    route === 'dept-table' ||
    route === 'people-table' ||
    route === 'permissions';

  return (
    <motion.div
      key={pageKey}
      style={
        isFullBleed
          ? {
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              height: '100%',
              minHeight: 0,
              width: '100%',
            }
          : {
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              minHeight: NON_FULL_BLEED_SLOT_MIN_HEIGHT,
              width: '100%',
            }
      }
      initial={reduced ? false : { opacity: 0.92 }}
      animate={{ opacity: 1 }}
      transition={
        reduced
          ? { duration: 0 }
          : { duration: motionTokens.duration.instant, ease: enterEase }
      }
    >
      <Suspense fallback={<RouteLoadingFallback />}>
        {renderPage()}
      </Suspense>
    </motion.div>
  );
}

function LazyDrilldownOverlay() {
  const { activeDrilldown } = useWorkbench();
  if (!activeDrilldown) return null;
  return (
    <Suspense fallback={null}>
      <DrilldownModal />
    </Suspense>
  );
}

export const novapulseShellConfig: DomainShellConfig = {
  allowGuestLogin: false,
  supportsMcpWrite: false,
  redirectEmptyDeviceToSettings: true,
  manageAppearance: false,
  renderBrandLogo: ({ size }) => <NovaPulseLogo size={size} />,
  renderProviders: ({ runtime, children }) => (
    <I18nProvider
      locale={runtime.locale}
      onLocaleChange={runtime.setLocale}
      privacyMask={runtime.privacyMask}
      onPrivacyMaskChange={runtime.setPrivacyMask}
    >
      <NovaPulseAnalyticsProvider runtime={runtime}>
        <WorkbenchProvider runtime={runtime}>
          <NovaPulseRuntimeGuards>{children as ReactNode}</NovaPulseRuntimeGuards>
        </WorkbenchProvider>
      </NovaPulseAnalyticsProvider>
    </I18nProvider>
  ),
  renderLoginPage: () => (
    <Suspense fallback={<RouteLoadingFallback fullScreen />}>
      <LoginPage />
    </Suspense>
  ),
  renderDeviceVerifyPage: () => (
    <Suspense fallback={<RouteLoadingFallback fullScreen />}>
      <DeviceVerifyPage />
    </Suspense>
  ),
  renderStatusPage: () => (
    <Suspense fallback={<RouteLoadingFallback fullScreen />}>
      <StatusPage />
    </Suspense>
  ),
  renderWorkspaceShell: ({ children }) => (
    <WorkbenchShell>{children as ReactNode}</WorkbenchShell>
  ),
  renderRoute: () => <NovaPulseRouteView />,
  renderOverlays: () => <LazyDrilldownOverlay />,
};

export function NovaPulseWorkbenchApp({ runtime }: { runtime: BiShellRuntimeContext }) {
  return (
    <AppShellHost
      plugin={runtime.plugin}
      runtime={runtime}
      shell={novapulseShellConfig}
    />
  );
}

export default NovaPulseWorkbenchApp;
