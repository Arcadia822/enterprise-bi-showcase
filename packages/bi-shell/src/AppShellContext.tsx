import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import type {
  BiDomainPlugin,
  BiShellRuntimeContext,
  DomainShellConfig,
  DomainShellNotificationsConfig,
} from '@local-bi/contracts';
import { TimezoneProvider } from '@local-bi/ui-kit/arc/localized-timestamp';
import {
  buildRememberedAccountProfile,
  clearRememberedAccount as clearRememberedAccountFromStorage,
  readRememberedAccount,
  saveRememberedAccount,
  type RememberedAccountProfile,
} from './auth/remembered-account.ts';
import {
  createDomainFavoritesClient,
  type ShellFavoriteEntry,
} from './favorites/favorites-store.ts';
import {
  useShellAppearance,
  type ShellAppearanceController,
} from './preferences/appearance-manager.ts';
import {
  navigateShellHistory,
  normalizeSafeRelativeUrl,
  normalizeShellPath,
  subscribeShellNavigation,
} from './routing/route-state.ts';
import type { SettingsSectionId } from './components/SettingsModal.tsx';

export interface AppShellBreadcrumbItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly onSelect?: () => void;
  readonly testId?: string;
}

export interface AppShellHeaderConfig {
  /** Override single-line header title (defaults to plugin.getPageTitle). */
  readonly title?: ReactNode;
  readonly titleTestId?: string;
  /** Optional back button rendered before breadcrumbs in the single-line header. */
  readonly onBack?: () => void;
  readonly backLabel?: string;
  /** Parent breadcrumb trail rendered natively inside ScreenShell's single-line header. */
  readonly breadcrumbs?: readonly AppShellBreadcrumbItem[];
  readonly breadcrumbAriaLabel?: string;
  /** Optional quiet metadata rendered beside the title. */
  readonly meta?: ReactNode;
  /** Optional right-aligned page actions rendered in the AppShell header before shell controls. */
  readonly actions?: ReactNode;
  /** Optional secondary actions that stay inline on desktop and overflow into a `...` menu on phone (<640px). */
  readonly secondaryActions?: ReactNode;
  /** Optional page-scoped in-app notification inbox bell config overriding shell.notifications. */
  readonly notifications?: DomainShellNotificationsConfig | null;
  /** Optional explicit override for the AppShell header bottom divider (default false; true for inbox). */
  readonly divider?: boolean;
  /** Optional explicit override promoting the AppShell content region to full-bleed (padding: 0, height: 100%). */
  readonly fullBleed?: boolean;
  /**
   * Deterministic merge precedence when nested layouts both register header config
   * (container layouts use 0; detail/page overrides default to 10 so child overrides
   * always win over parent container layouts regardless of mount order).
   */
  readonly priority?: number;
}

interface HeaderOverrideEntry {
  readonly ownerId: string;
  readonly config: AppShellHeaderConfig;
}

export function mergeAppShellHeaderConfigs(
  entries: readonly HeaderOverrideEntry[],
): AppShellHeaderConfig | null {
  if (entries.length === 0) {
    return null;
  }
  const ordered = entries
    .map((entry, index) => ({
      entry,
      index,
      priority: entry.config.priority ?? 10,
    }))
    .sort((a, b) => a.priority - b.priority || a.index - b.index);

  const merged: {
    title?: ReactNode;
    titleTestId?: string;
    onBack?: () => void;
    backLabel?: string;
    breadcrumbs?: readonly AppShellBreadcrumbItem[];
    breadcrumbAriaLabel?: string;
    meta?: ReactNode;
    actions?: ReactNode;
    secondaryActions?: ReactNode;
    notifications?: DomainShellNotificationsConfig | null;
    divider?: boolean;
    fullBleed?: boolean;
  } = {};
  for (const { entry: { config } } of ordered) {
    if (config.title !== undefined) merged.title = config.title;
    if (config.titleTestId !== undefined) merged.titleTestId = config.titleTestId;
    if (config.onBack !== undefined) merged.onBack = config.onBack;
    if (config.backLabel !== undefined) merged.backLabel = config.backLabel;
    if (config.breadcrumbs !== undefined) merged.breadcrumbs = config.breadcrumbs;
    if (config.breadcrumbAriaLabel !== undefined) {
      merged.breadcrumbAriaLabel = config.breadcrumbAriaLabel;
    }
    if (config.meta !== undefined) merged.meta = config.meta;
    if (config.actions !== undefined) merged.actions = config.actions;
    if (config.secondaryActions !== undefined) merged.secondaryActions = config.secondaryActions;
    if (config.notifications !== undefined) merged.notifications = config.notifications;
    if (config.divider !== undefined) merged.divider = config.divider;
    if (config.fullBleed !== undefined) merged.fullBleed = config.fullBleed;
  }
  return merged;
}

const MAX_HEADER_NODE_DEPTH = 12;

function areReactNodesStructurallyEqual(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (depth > MAX_HEADER_NODE_DEPTH) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!areReactNodesStructurallyEqual(a[i], b[i], depth + 1)) return false;
    }
    return true;
  }
  if (isValidElement(a) && isValidElement(b)) {
    if (a.type !== b.type || a.key !== b.key) return false;
    const propsA = (a.props ?? {}) as Record<string, unknown>;
    const propsB = (b.props ?? {}) as Record<string, unknown>;
    const keysA = Object.keys(propsA);
    const keysB = Object.keys(propsB);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!(key in propsB)) return false;
      if (!areReactNodesStructurallyEqual(propsA[key], propsB[key], depth + 1)) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function areBreadcrumbsEqual(
  a?: readonly AppShellBreadcrumbItem[],
  b?: readonly AppShellBreadcrumbItem[],
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i]!;
    const right = b[i]!;
    if (
      left.id !== right.id ||
      !areReactNodesStructurallyEqual(left.label, right.label) ||
      !Object.is(left.onSelect, right.onSelect) ||
      left.testId !== right.testId
    ) {
      return false;
    }
  }
  return true;
}

function areHeaderConfigsEqual(
  a: AppShellHeaderConfig | null,
  b: AppShellHeaderConfig | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    areReactNodesStructurallyEqual(a.title, b.title) &&
    a.titleTestId === b.titleTestId &&
    Object.is(a.onBack, b.onBack) &&
    a.backLabel === b.backLabel &&
    a.breadcrumbAriaLabel === b.breadcrumbAriaLabel &&
    areReactNodesStructurallyEqual(a.meta, b.meta) &&
    areReactNodesStructurallyEqual(a.actions, b.actions) &&
    areReactNodesStructurallyEqual(a.secondaryActions, b.secondaryActions) &&
    Object.is(a.notifications, b.notifications) &&
    a.divider === b.divider &&
    a.fullBleed === b.fullBleed &&
    a.priority === b.priority &&
    areBreadcrumbsEqual(a.breadcrumbs, b.breadcrumbs)
  );
}

export class AppShellHeaderStore {
  private entries: HeaderOverrideEntry[] = [];
  private snapshot: AppShellHeaderConfig | null = null;
  private listeners = new Set<() => void>();

  readonly getSnapshot = (): AppShellHeaderConfig | null => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly setOverride = (ownerId: string, config: AppShellHeaderConfig | null): void => {
    let nextEntries: HeaderOverrideEntry[];
    if (config === null) {
      if (!this.entries.some((entry) => entry.ownerId === ownerId)) {
        return;
      }
      nextEntries = this.entries.filter((entry) => entry.ownerId !== ownerId);
    } else {
      const existingIdx = this.entries.findIndex((entry) => entry.ownerId === ownerId);
      if (existingIdx >= 0) {
        if (areHeaderConfigsEqual(this.entries[existingIdx]!.config, config)) {
          return;
        }
        nextEntries = [...this.entries];
        nextEntries[existingIdx] = { ownerId, config };
      } else {
        nextEntries = [...this.entries, { ownerId, config }];
      }
    }
    this.entries = nextEntries;
    const nextSnapshot = mergeAppShellHeaderConfigs(nextEntries);
    if (areHeaderConfigsEqual(this.snapshot, nextSnapshot)) {
      return;
    }
    this.snapshot = nextSnapshot;
    for (const listener of this.listeners) {
      listener();
    }
  };
}

export interface AppShellContextValue extends ShellAppearanceController {
  readonly plugin: BiDomainPlugin;
  readonly runtime: BiShellRuntimeContext;
  readonly shell?: DomainShellConfig;
  readonly pathname: string;
  readonly search: string;
  readonly routeId: string;
  readonly navigate: (routeOrPath: string, options?: { readonly replace?: boolean }) => void;
  readonly settingsOpen: boolean;
  readonly settingsSection: SettingsSectionId;
  readonly openSettings: (section?: SettingsSectionId) => void;
  readonly closeSettings: () => void;
  readonly setSettingsSection: (section: SettingsSectionId) => void;
  readonly agentDialogOpen: boolean;
  readonly setAgentDialogOpen: (open: boolean) => void;
  readonly rememberedAccount: RememberedAccountProfile | null;
  readonly clearRememberedAccount: () => void;
  readonly favorites: readonly ShellFavoriteEntry[];
  readonly toggleFavorite: (entry: ShellFavoriteEntry) => void;
  readonly isFavorited: (favoriteId: string) => boolean;
  /** Subscribe to page-level single-line header overrides without re-rendering AppShellProvider. */
  readonly subscribeHeaderConfig: (listener: () => void) => () => void;
  readonly getHeaderConfigSnapshot: () => AppShellHeaderConfig | null;
  /** Register or update a page-scoped header override keyed by ownerId (safe across route transitions). */
  readonly setHeaderOverride: (ownerId: string, config: AppShellHeaderConfig | null) => void;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

function readWindowLocation(): { readonly pathname: string; readonly search: string } {
  if (typeof window === 'undefined' || !window.location) {
    return { pathname: '/', search: '' };
  }
  return {
    pathname: normalizeShellPath(window.location.pathname || '/'),
    search: window.location.search || '',
  };
}

function resolveRouteIdFromPath(pathname: string, plugin: BiDomainPlugin): string {
  const clean = normalizeShellPath(pathname);
  if (clean === '/status') return 'status';
  if (clean === '/login') return 'login';
  if (clean === '/device') return 'device';
  if (clean === '/') return plugin.navigation.defaultRoute;

  const trimmed = clean.slice(1);
  const declaredRoutes = plugin.shell?.routes ?? [];
  for (const route of declaredRoutes) {
    if (route.path && normalizeShellPath(route.path) === clean) {
      return route.id;
    }
    if (route.id === trimmed) {
      return route.id;
    }
  }
  for (const route of declaredRoutes) {
    if (route.path) {
      const normalizedRoutePath = normalizeShellPath(route.path);
      if (normalizedRoutePath !== '/' && clean.startsWith(`${normalizedRoutePath}/`)) {
        return route.id;
      }
    }
    if (trimmed.startsWith(`${route.id}/`)) {
      return route.id;
    }
  }
  const navMatch = plugin.navigation.items.find(
    (item) => item.id === trimmed || trimmed.startsWith(`${item.id}/`),
  );
  if (navMatch) {
    return navMatch.id;
  }
  return trimmed || plugin.navigation.defaultRoute;
}

export interface AppShellProviderProps {
  readonly plugin: BiDomainPlugin;
  readonly runtime: BiShellRuntimeContext;
  readonly shell?: DomainShellConfig;
  readonly children: ReactNode;
}

export function AppShellProvider({
  plugin,
  runtime,
  shell,
  children,
}: AppShellProviderProps) {
  const manageAppearance = shell?.manageAppearance !== false;
  const appearanceCtrl = useShellAppearance(runtime.storage, {
    syncDocument: manageAppearance,
  });

  const [loc, setLoc] = useState<{ readonly pathname: string; readonly search: string }>(() =>
    readWindowLocation(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('account');
  const [agentDialogOpen, setAgentDialogOpen] = useState(false);
  const [rememberedAccount, setRememberedAccount] = useState<RememberedAccountProfile | null>(() =>
    readRememberedAccount(runtime.storage),
  );
  const [favorites, setFavorites] = useState<readonly ShellFavoriteEntry[]>([]);
  const favoritesRef = useRef<readonly ShellFavoriteEntry[]>(favorites);
  favoritesRef.current = favorites;
  const headerStoreRef = useRef<AppShellHeaderStore | null>(null);
  if (!headerStoreRef.current) {
    headerStoreRef.current = new AppShellHeaderStore();
  }
  const headerStore = headerStoreRef.current;

  useEffect(() => {
    setLoc(readWindowLocation());
    return subscribeShellNavigation(() => {
      setLoc(readWindowLocation());
    });
  }, []);

  useEffect(() => {
    if (runtime.authPhase !== 'authenticated' || !runtime.user) {
      return;
    }
    const providerId =
      runtime.session?.providerId ??
      runtime.providers?.activeProvider ??
      runtime.user.externalProvider;
    const profile = buildRememberedAccountProfile(runtime.user, providerId);
    if (profile) {
      saveRememberedAccount(runtime.storage, profile);
      setRememberedAccount(profile);
    }
  }, [
    runtime.authPhase,
    runtime.providers?.activeProvider,
    runtime.session?.providerId,
    runtime.storage,
    runtime.user,
  ]);

  const favoritesClient = useMemo(
    () =>
      createDomainFavoritesClient({
        domainId: plugin.domainId,
        clientOptions: {
          apiBaseUrl: runtime.apiBaseUrl,
          fetchImpl: runtime.fetchProtected ?? runtime.fetchImpl,
        },
        strictDomainMatch: false,
      }),
    [plugin.domainId, runtime.apiBaseUrl, runtime.fetchImpl, runtime.fetchProtected],
  );

  useEffect(() => {
    const unregister = runtime.registerCachePurgeHook?.(() => {
      favoritesRef.current = [];
      setFavorites([]);
      setSettingsOpen(false);
      setAgentDialogOpen(false);
    });
    return () => {
      unregister?.();
    };
  }, [runtime]);

  useEffect(() => {
    if (runtime.authEnabled && (runtime.authPhase !== 'authenticated' || !runtime.user)) {
      favoritesRef.current = [];
      setFavorites([]);
      setSettingsOpen(false);
      setAgentDialogOpen(false);
      return;
    }
    if (
      shell?.renderWorkspaceShell ||
      !runtime.authEnabled ||
      runtime.authPhase !== 'authenticated' ||
      !runtime.user
    ) {
      return;
    }
    let cancelled = false;
    favoritesRef.current = [];
    setFavorites([]);
    void favoritesClient
      .list()
      .then((items) => {
        if (!cancelled) {
          favoritesRef.current = items;
          setFavorites(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          favoritesRef.current = [];
          setFavorites([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    favoritesClient,
    runtime.authEnabled,
    runtime.authPhase,
    runtime.user?.userId,
    shell?.renderWorkspaceShell,
  ]);

  const routeId = useMemo(
    () => resolveRouteIdFromPath(loc.pathname, plugin),
    [loc.pathname, plugin],
  );

  const navigate = useCallback(
    (routeOrPath: string, options?: { readonly replace?: boolean }) => {
      const trimmed = routeOrPath.trim();
      if (!trimmed) return;
      const safeUrl = normalizeSafeRelativeUrl(trimmed.startsWith('/') ? trimmed : `/${trimmed}`);
      if (!safeUrl) return;
      if (navigateShellHistory(safeUrl, options)) {
        setLoc(readWindowLocation());
      } else {
        const parsed = new URL(safeUrl, 'https://shell.local');
        setLoc({
          pathname: normalizeShellPath(parsed.pathname),
          search: parsed.search,
        });
      }
    },
    [],
  );

  const openSettings = useCallback((section: SettingsSectionId = 'account') => {
    setSettingsSection(section);
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const clearRememberedAccount = useCallback(() => {
    clearRememberedAccountFromStorage(runtime.storage);
    setRememberedAccount(null);
  }, [runtime.storage]);

  const toggleFavorite = useCallback(
    (entry: ShellFavoriteEntry) => {
      const prev = favoritesRef.current;
      const exists = prev.some((item) => item.id === entry.id);
      const next = exists ? prev.filter((item) => item.id !== entry.id) : [...prev, entry];
      favoritesRef.current = next;
      setFavorites(next);
      if (runtime.user) {
        if (exists) {
          void favoritesClient.remove(runtime.user.userId, entry.id).catch(() => {});
        } else {
          void favoritesClient.upsert(runtime.user.userId, entry, next.length - 1).catch(() => {});
        }
      }
    },
    [favoritesClient, runtime.user],
  );

  const isFavorited = useCallback(
    (favoriteId: string) => favorites.some((item) => item.id === favoriteId),
    [favorites],
  );

  const value = useMemo<AppShellContextValue>(
    () => ({
      ...appearanceCtrl,
      plugin,
      runtime,
      shell,
      pathname: loc.pathname,
      search: loc.search,
      routeId,
      navigate,
      settingsOpen,
      settingsSection,
      openSettings,
      closeSettings,
      setSettingsSection,
      agentDialogOpen,
      setAgentDialogOpen,
      rememberedAccount,
      clearRememberedAccount,
      favorites,
      toggleFavorite,
      isFavorited,
      subscribeHeaderConfig: headerStore.subscribe,
      getHeaderConfigSnapshot: headerStore.getSnapshot,
      setHeaderOverride: headerStore.setOverride,
    }),
    [
      agentDialogOpen,
      appearanceCtrl,
      clearRememberedAccount,
      closeSettings,
      favorites,
      headerStore,
      isFavorited,
      loc.pathname,
      loc.search,
      navigate,
      openSettings,
      plugin,
      rememberedAccount,
      routeId,
      runtime,
      settingsOpen,
      settingsSection,
      shell,
      toggleFavorite,
    ],
  );

  const content = manageAppearance ? (
    <TimezoneProvider
      preference={appearanceCtrl.timezonePreference}
      onPreferenceChange={appearanceCtrl.setTimezonePreference}
    >
      {children}
    </TimezoneProvider>
  ) : (
    children
  );

  return <AppShellContext.Provider value={value}>{content}</AppShellContext.Provider>;
}

export function useAppShell(): AppShellContextValue {
  const ctx = useContext(AppShellContext);
  if (!ctx) {
    throw new Error('useAppShell must be rendered inside AppShellProvider');
  }
  return ctx;
}

export function useOptionalAppShell(): AppShellContextValue | null {
  return useContext(AppShellContext);
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const NOOP_SUBSCRIBE = () => () => {};
const NULL_SNAPSHOT = () => null;

/** Subscribe to the active AppShell single-line header override without re-rendering AppShellProvider. */
export function useAppShellHeaderConfig(): AppShellHeaderConfig | null {
  const shell = useOptionalAppShell();
  return useSyncExternalStore(
    shell ? shell.subscribeHeaderConfig : NOOP_SUBSCRIBE,
    shell ? shell.getHeaderConfigSnapshot : NULL_SNAPSHOT,
    NULL_SNAPSHOT,
  );
}

type AnyNodeFn = (...args: unknown[]) => unknown;

function stabilizeReactNodeCallbacks(
  node: ReactNode,
  path: string,
  nextFns: Map<string, AnyNodeFn>,
  getStableFn: (fnPath: string) => AnyNodeFn,
  depth = 0,
): ReactNode {
  if (depth > MAX_HEADER_NODE_DEPTH || node == null || typeof node !== 'object') {
    return node;
  }
  if (Array.isArray(node)) {
    let changed = false;
    const mapped = node.map((item, idx) => {
      const nextItem = stabilizeReactNodeCallbacks(
        item as ReactNode,
        `${path}[${idx}]`,
        nextFns,
        getStableFn,
        depth + 1,
      );
      if (nextItem !== item) changed = true;
      return nextItem;
    });
    return changed ? mapped : node;
  }
  if (!isValidElement(node)) {
    return node;
  }
  const el = node as ReactElement<Record<string, unknown>>;
  const props = el.props ?? {};
  let changed = false;
  const nextProps: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    const val = props[key];
    if (typeof val === 'function') {
      const fnPath = `${path}.${key}`;
      nextFns.set(fnPath, val as AnyNodeFn);
      const stable = getStableFn(fnPath);
      nextProps[key] = stable;
      if (stable !== val) changed = true;
    } else if (val !== null && typeof val === 'object' && (isValidElement(val) || Array.isArray(val))) {
      const nextVal = stabilizeReactNodeCallbacks(
        val as ReactNode,
        `${path}.${key}`,
        nextFns,
        getStableFn,
        depth + 1,
      );
      if (nextVal !== val) {
        nextProps[key] = nextVal;
        changed = true;
      }
    }
  }
  return changed ? cloneElement(el, nextProps) : el;
}

/**
 * Declaratively push single-line header breadcrumbs, back navigation, right actions, or divider state
 * into the enclosing AppShell header. Automatically cleans up on unmount without clobbering sibling pages.
 */
export function useAppShellHeader(config: AppShellHeaderConfig | null): void {
  const shell = useOptionalAppShell();
  const ownerId = useId();
  const setHeaderOverride = shell?.setHeaderOverride;
  const latestConfigRef = useRef<AppShellHeaderConfig | null>(config);
  latestConfigRef.current = config;

  const latestNodeFnsRef = useRef<Map<string, AnyNodeFn>>(new Map());
  const stableNodeFnsRef = useRef<Map<string, AnyNodeFn>>(new Map());
  const getStableNodeFn = useCallback((fnPath: string): AnyNodeFn => {
    let wrapper = stableNodeFnsRef.current.get(fnPath);
    if (!wrapper) {
      wrapper = (...args: unknown[]) => latestNodeFnsRef.current.get(fnPath)?.(...args);
      stableNodeFnsRef.current.set(fnPath, wrapper);
    }
    return wrapper;
  }, []);

  const stableOnBack = useCallback(() => {
    latestConfigRef.current?.onBack?.();
  }, []);

  const crumbHandlersRef = useRef<Map<number, () => void>>(new Map());
  const getStableCrumbHandler = useCallback((idx: number) => {
    let handler = crumbHandlersRef.current.get(idx);
    if (!handler) {
      handler = () => {
        latestConfigRef.current?.breadcrumbs?.[idx]?.onSelect?.();
      };
      crumbHandlersRef.current.set(idx, handler);
    }
    return handler;
  }, []);

  // Synchronously refresh ref-delegated JSX callback targets every render so hoisted buttons
  // always invoke the latest closure without triggering redundant header store notifications.
  const nextNodeFns = new Map<string, AnyNodeFn>();
  const stabilizedConfig: AppShellHeaderConfig | null =
    config === null
      ? null
      : {
          ...config,
          title: stabilizeReactNodeCallbacks(config.title, 'title', nextNodeFns, getStableNodeFn),
          meta: stabilizeReactNodeCallbacks(config.meta, 'meta', nextNodeFns, getStableNodeFn),
          actions: stabilizeReactNodeCallbacks(
            config.actions,
            'actions',
            nextNodeFns,
            getStableNodeFn,
          ),
          secondaryActions: stabilizeReactNodeCallbacks(
            config.secondaryActions,
            'secondaryActions',
            nextNodeFns,
            getStableNodeFn,
          ),
          onBack: config.onBack ? stableOnBack : undefined,
          breadcrumbs: config.breadcrumbs?.map((crumb, idx) => ({
            ...crumb,
            label: stabilizeReactNodeCallbacks(
              crumb.label,
              `crumbs[${idx}].label`,
              nextNodeFns,
              getStableNodeFn,
            ),
            onSelect: crumb.onSelect ? getStableCrumbHandler(idx) : undefined,
          })),
        };
  latestNodeFnsRef.current = nextNodeFns;

  useIsoLayoutEffect(() => {
    if (!setHeaderOverride) return;
    setHeaderOverride(ownerId, stabilizedConfig);
  }, [ownerId, setHeaderOverride, stabilizedConfig]);

  useIsoLayoutEffect(() => {
    if (!setHeaderOverride) return;
    return () => {
      setHeaderOverride(ownerId, null);
    };
  }, [ownerId, setHeaderOverride]);
}
