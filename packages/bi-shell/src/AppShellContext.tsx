import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  BiDomainPlugin,
  BiShellRuntimeContext,
  DomainShellConfig,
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
  const navMatch = plugin.navigation.items.find((item) => item.id === trimmed);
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
    }),
    [
      agentDialogOpen,
      appearanceCtrl,
      clearRememberedAccount,
      closeSettings,
      favorites,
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
