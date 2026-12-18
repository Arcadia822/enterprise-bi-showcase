import { lazy, type ComponentType, type FunctionComponent } from 'react';
import type * as WorkspaceBundleExports from './workspace-pages-bundle.ts';

type EmptyProps = Record<string, never>;
type PageLoader = () => Promise<{ default: ComponentType<EmptyProps> }>;
type WorkspaceBundleModule = typeof WorkspaceBundleExports;
type WorkspaceBundleKey = keyof WorkspaceBundleModule;

export interface PreloadableRouteComponent {
  readonly Component: FunctionComponent<EmptyProps>;
  readonly preload: () => Promise<void>;
  readonly isLoaded: () => boolean;
}

/**
 * Wraps a dynamically imported route component so that once resolved,
 * subsequent renders bypass React.lazy's async suspension completely and
 * render synchronously on the very first frame (zero Suspense fallback flash).
 * Transient import failures reset both the in-flight promise and the lazy
 * wrapper so subsequent render/preload attempts recover cleanly.
 */
export function createPreloadableRoute(
  loader: PageLoader,
  syncResolver?: () => ComponentType<EmptyProps> | null,
): PreloadableRouteComponent {
  let resolved: ComponentType<EmptyProps> | null = null;
  let inFlight: Promise<{ default: ComponentType<EmptyProps> }> | null = null;
  let LazyFallback = lazy(() => loadOnce());

  const loadOnce = (): Promise<{ default: ComponentType<EmptyProps> }> => {
    const syncHit = resolved ?? syncResolver?.() ?? null;
    if (syncHit) {
      resolved = syncHit;
      return Promise.resolve({ default: syncHit });
    }
    if (!inFlight) {
      inFlight = loader()
        .then((mod) => {
          resolved = mod.default;
          return mod;
        })
        .catch((err) => {
          inFlight = null;
          LazyFallback = lazy(() => loadOnce());
          throw err;
        });
    }
    return inFlight;
  };

  function PreloadableRoute(props: EmptyProps) {
    const Ready = resolved ?? syncResolver?.() ?? null;
    if (Ready) {
      resolved = Ready;
      return <Ready {...props} />;
    }
    const ActiveLazy = LazyFallback;
    return <ActiveLazy {...props} />;
  }

  return {
    Component: PreloadableRoute,
    preload: () => loadOnce().then(() => undefined),
    isLoaded: () => (resolved ?? syncResolver?.() ?? null) !== null,
  };
}

let workspaceBundleInFlight: Promise<WorkspaceBundleModule> | null = null;
let workspaceBundleResolved: WorkspaceBundleModule | null = null;

function loadWorkspaceBundle(): Promise<WorkspaceBundleModule> {
  if (workspaceBundleResolved) {
    return Promise.resolve(workspaceBundleResolved);
  }
  if (!workspaceBundleInFlight) {
    workspaceBundleInFlight = import('./workspace-pages-bundle.ts')
      .then((mod) => {
        workspaceBundleResolved = mod;
        return mod;
      })
      .catch((err) => {
        workspaceBundleInFlight = null;
        throw err;
      });
  }
  return workspaceBundleInFlight;
}

function createWorkspaceBundleRoute(key: WorkspaceBundleKey): PreloadableRouteComponent {
  return createPreloadableRoute(
    () => loadWorkspaceBundle().then((mod) => ({ default: mod[key] })),
    () => (workspaceBundleResolved ? workspaceBundleResolved[key] : null),
  );
}

export const ActivitiesRoute = createWorkspaceBundleRoute('ActivitiesPage');
export const ClientDetailRoute = createWorkspaceBundleRoute('ClientDetailPage');
export const ClientsTableRoute = createWorkspaceBundleRoute('ClientsTablePage');
export const DepartmentDetailRoute = createWorkspaceBundleRoute('DepartmentDetailPage');
export const DepartmentTableRoute = createWorkspaceBundleRoute('DepartmentTablePage');
export const DepartmentsRoute = createWorkspaceBundleRoute('DepartmentsPage');
export const FunnelRoute = createWorkspaceBundleRoute('FunnelPage');
export const ManagerEfficiencyRoute = createWorkspaceBundleRoute('ManagerEfficiencyPage');
export const MonthOverviewRoute = createWorkspaceBundleRoute('MonthOverviewPage');
export const OverviewRoute = createWorkspaceBundleRoute('OverviewPage');
export const PeopleCostRoute = createWorkspaceBundleRoute('PeopleCostPage');
export const PeopleTableRoute = createWorkspaceBundleRoute('PeopleTablePage');
export const PersonDetailRoute = createWorkspaceBundleRoute('PersonDetailPage');
export const PivotRoute = createWorkspaceBundleRoute('PivotPage');
export const ProjectDetailRoute = createWorkspaceBundleRoute('ProjectDetailPage');
export const ProjectsRoute = createWorkspaceBundleRoute('ProjectsPage');

export const PermissionsRoute = createPreloadableRoute(() =>
  import('../pages/PermissionsPage.tsx').then((m) => ({ default: m.PermissionsPage })),
);

/**
 * Prefetches the single consolidated workspace-pages async chunk once in the
 * background after first paint, resolving `workspaceBundleResolved` so every
 * workspace route renders synchronously on switch with 0 HTTP requests.
 */
export function prefetchWorkspacePages(): Promise<void> {
  return loadWorkspaceBundle()
    .then(() => undefined)
    .catch(() => undefined);
}
