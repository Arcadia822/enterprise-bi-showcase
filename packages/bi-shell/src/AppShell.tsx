import { Suspense, lazy, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Eye, EyeOff, LayoutGrid, Loader2, ShieldAlert, Star } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import {
  resolveBrandName,
  type BiDomainPlugin,
  type BiShellRuntimeContext,
  type DomainNavItem,
  type DomainShellConfig,
  type DomainShellNotificationsConfig,
  type DomainShellRouteRenderContext,
  type EffectivePermissionsResponse,
  type Locale,
} from '@local-bi/contracts';
import { ArcProvider } from '@local-bi/ui-kit/arc/lib/arc-provider.tsx';
import {
  ScreenShell,
  ScreenShellMark,
  type ScreenShellHeader,
  type ScreenShellIcon,
  type ScreenShellNavItem,
  type ScreenShellSection,
} from '@local-bi/ui-kit/arc/screen-shell/screen-shell.tsx';
import { ToastStack, ToastStackProvider } from '@local-bi/ui-kit/arc/toast-stack/toast-stack.tsx';
import { Tooltip } from '@local-bi/ui-kit/arc/tooltip/tooltip.tsx';
import { AppShellProvider, useAppShell, useAppShellHeaderConfig } from './AppShellContext.tsx';
import { NotificationInboxBell } from './components/NotificationInboxBell.tsx';
import { AppSettingsModal } from './components/SettingsModal.tsx';
import {
  AppSidebarFooter,
  AppSidebarFooterCollapsed,
} from './components/AppSidebarFooter.tsx';
import { DomainPluginProvider } from './domain-context.tsx';
import { AppDeviceVerifyPage } from './pages/DeviceVerifyPage.tsx';
import { AppLoginPage } from './pages/LoginPage.tsx';
import { AppStatusPage } from './pages/StatusPage.tsx';
import { normalizeShellPath, resolveShellPostLoginPath } from './routing/route-state.ts';
import type { ShellFavoriteEntry } from './favorites/favorites-store.ts';
import styles from './AppShell.module.css';

const LazyAppPermissionsPage = lazy(() =>
  import('./pages/PermissionsPage.tsx').then((mod) => ({
    default: mod.AppPermissionsPage,
  })),
);

export type ShellEffectivePermissionsStatus = 'bypass' | 'loading' | 'loaded' | 'error';

export interface ShellEffectivePermissionsState {
  readonly status: ShellEffectivePermissionsStatus;
  readonly permissions: EffectivePermissionsResponse | null;
}

export function isUnrestrictedShellPermissions(
  permissions: EffectivePermissionsResponse | null | undefined,
): boolean {
  if (!permissions) return false;
  return permissions.isAdmin === true || permissions.allowedPages.includes('*');
}

export function filterNavItemsByAllowedPages(
  items: readonly DomainNavItem[],
  allowedPages: readonly string[] | null,
): readonly DomainNavItem[] {
  if (allowedPages === null || allowedPages.includes('*')) return items;
  const allowedSet = new Set(allowedPages);
  return items.filter(
    (item) => allowedSet.has(item.id) || (item.menuCode ? allowedSet.has(item.menuCode) : false),
  );
}

export function filterFavoritesByAllowedPages(
  favorites: readonly ShellFavoriteEntry[],
  allowedPages: readonly string[] | null,
  navItems: readonly DomainNavItem[],
): readonly ShellFavoriteEntry[] {
  if (allowedPages === null || allowedPages.includes('*')) return favorites;
  const allowedSet = new Set(allowedPages);
  const menuCodeById = new Map<string, string>();
  for (const item of navItems) {
    if (item.menuCode) {
      menuCodeById.set(item.id, item.menuCode);
    }
  }
  return favorites.filter((fav) => {
    const targetRoute =
      fav.route ??
      (fav.routeUrl
        ? normalizeShellPath(fav.routeUrl.split(/[?#]/)[0] ?? '').slice(1).split('/')[0]
        : undefined);
    if (!targetRoute) return false;
    if (targetRoute === 'permissions') return true;
    if (allowedSet.has(targetRoute)) return true;
    const menuCode = menuCodeById.get(targetRoute);
    return Boolean(menuCode && allowedSet.has(menuCode));
  });
}

export function isShellRouteAllowedByPages(
  routeId: string,
  navItems: readonly DomainNavItem[],
  allowedPages: readonly string[] | null,
  permissionsRouteEnabled: boolean,
): boolean {
  if (routeId === 'status' || routeId === 'login' || routeId === 'device') {
    return true;
  }
  if (routeId === 'permissions') {
    return permissionsRouteEnabled;
  }
  if (allowedPages === null || allowedPages.includes('*')) {
    return true;
  }
  const allowedSet = new Set(allowedPages);
  if (allowedSet.has(routeId)) {
    return true;
  }
  const matchedNav = navItems.find((item) => item.id === routeId);
  return Boolean(matchedNav?.menuCode && allowedSet.has(matchedNav.menuCode));
}

export function resolveFirstAllowedShellRoute(
  plugin: BiDomainPlugin,
  allowedPages: readonly string[],
  defaultLandingRoute?: string,
): string | null {
  const allowedSet = new Set(allowedPages);
  if (allowedSet.size === 0) {
    return null;
  }
  const routes = plugin.shell?.routes ?? [];
  const resolveRouteTarget = (pageId: string): string => {
    const cleanId = pageId.trim().replace(/^\/+/, '');
    const matchedRoute = routes.find((entry) => entry.id === cleanId);
    if (matchedRoute?.path) {
      return normalizeShellPath(matchedRoute.path);
    }
    return `/${cleanId}`;
  };

  if (allowedSet.has('*')) {
    const target = (defaultLandingRoute || plugin.navigation.defaultRoute || '').replace(/^\/+/, '');
    if (target) {
      return resolveRouteTarget(target);
    }
    const firstOrdered = [...plugin.navigation.items].sort((a, b) => a.order - b.order)[0];
    return firstOrdered ? resolveRouteTarget(firstOrdered.id) : null;
  }

  if (defaultLandingRoute) {
    const normalizedDefault = defaultLandingRoute.trim().replace(/^\/+/, '');
    if (normalizedDefault) {
      const navForDefault = plugin.navigation.items.find((item) => item.id === normalizedDefault);
      if (
        allowedSet.has(normalizedDefault) ||
        (navForDefault?.menuCode && allowedSet.has(navForDefault.menuCode))
      ) {
        return resolveRouteTarget(normalizedDefault);
      }
    }
  }

  const orderedNav = [...plugin.navigation.items].sort((a, b) => a.order - b.order);
  const firstAllowedNav = orderedNav.find(
    (item) => allowedSet.has(item.id) || (item.menuCode ? allowedSet.has(item.menuCode) : false),
  );
  if (firstAllowedNav) {
    return resolveRouteTarget(firstAllowedNav.id);
  }

  const firstRaw = allowedPages.find((entry) => entry.trim().length > 0 && entry !== '*');
  return firstRaw ? resolveRouteTarget(firstRaw.trim()) : null;
}

export function formatShellDocumentTitle(params: {
  readonly brandName: string;
  readonly pageTitle?: string;
  readonly routeId?: string;
  readonly locale?: Locale;
}): string {
  const brand = params.brandName.trim();
  const isZh = (params.locale ?? 'zh') === 'zh';
  if (params.routeId === 'login') {
    return brand;
  }
  if (params.routeId === 'status') {
    const statusLabel = isZh ? '服务状态' : 'System Status';
    return brand ? `${statusLabel} · ${brand}` : statusLabel;
  }
  if (params.routeId === 'device') {
    const deviceLabel = isZh ? '设备授权' : 'Device Authorization';
    return brand ? `${deviceLabel} · ${brand}` : deviceLabel;
  }
  const page = params.pageTitle?.trim() ?? '';
  if (page && brand && page !== brand) {
    return `${page} · ${brand}`;
  }
  return page || brand;
}

function buildEffectivePermissionsUrl(runtime: BiShellRuntimeContext): string {
  // runtime.fetchProtected already prepends runtime.apiBaseUrl for relative paths;
  // only prepend apiBaseUrl manually when falling back to raw fetchImpl.
  if (runtime.fetchProtected) {
    return '/api/permissions/effective';
  }
  const base = runtime.apiBaseUrl ? runtime.apiBaseUrl.trim().replace(/\/+$/, '') : '';
  return `${base === '/' ? '' : base}/api/permissions/effective`;
}

function useShellEffectivePermissions(
  runtime: BiShellRuntimeContext,
): ShellEffectivePermissionsState {
  const fetchClient = runtime.fetchProtected ?? runtime.fetchImpl;
  const isAuthenticated = runtime.authEnabled && runtime.authPhase === 'authenticated';
  const isRoleAdmin = Boolean(runtime.user?.roles.includes('platform_admin'));
  const currentUserId = runtime.user?.userId ?? null;
  const needsFetch = Boolean(
    isAuthenticated && !isRoleAdmin && fetchClient && typeof window !== 'undefined',
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [settled, setSettled] = useState<{
    readonly userId: string | null;
    readonly reloadTick: number;
    readonly status: 'loaded' | 'error';
    readonly permissions: EffectivePermissionsResponse | null;
  } | null>(null);

  useEffect(() => {
    if (!needsFetch) {
      setSettled(null);
    }
  }, [needsFetch]);

  useEffect(() => {
    const unregister = runtime.registerCachePurgeHook?.(() => {
      setSettled(null);
    });
    return () => {
      unregister?.();
    };
  }, [runtime]);

  useEffect(() => {
    if (typeof window === 'undefined' || !needsFetch) return;
    const onPolicyRevision = () => {
      setReloadTick((prev) => prev + 1);
    };
    window.addEventListener('bi:policy-revision', onPolicyRevision);
    return () => {
      window.removeEventListener('bi:policy-revision', onPolicyRevision);
    };
  }, [needsFetch]);

  const effectiveUrl = buildEffectivePermissionsUrl(runtime);

  useEffect(() => {
    if (!needsFetch || !fetchClient) {
      return;
    }
    let cancelled = false;
    void fetchClient(effectiveUrl, { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as EffectivePermissionsResponse;
      })
      .then((data) => {
        if (cancelled) return;
        if (data && Array.isArray(data.allowedPages)) {
          setSettled({
            userId: currentUserId,
            reloadTick,
            status: 'loaded',
            permissions: data,
          });
        } else {
          setSettled({
            userId: currentUserId,
            reloadTick,
            status: 'error',
            permissions: null,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSettled({
            userId: currentUserId,
            reloadTick,
            status: 'error',
            permissions: null,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserId, effectiveUrl, fetchClient, needsFetch, reloadTick]);

  // Synchronously derive loading state during render whenever authPhase transitions
  // to 'authenticated' or userId changes, preventing stale 'bypass' or cross-user frames.
  // For same-user policy-revision refreshes (reloadTick increments), keep the settled
  // permissions stale-while-revalidate so active domain pages stay mounted without data loss.
  if (!needsFetch) {
    return { status: 'bypass', permissions: null };
  }
  if (settled && settled.userId === currentUserId) {
    return { status: settled.status, permissions: settled.permissions };
  }
  return { status: 'loading', permissions: null };
}

function resolveNavIcon(icon: unknown): ScreenShellIcon {
  if (
    typeof icon === 'function' ||
    (typeof icon === 'object' && icon !== null && '$$typeof' in icon)
  ) {
    return icon as ScreenShellIcon;
  }
  return LayoutGrid;
}

function BuiltInPermissionsRouteView({
  runtime,
  privacyMask,
  effectiveAdminOverride,
  effectivePermissions,
}: {
  readonly runtime: BiShellRuntimeContext;
  readonly privacyMask: boolean;
  readonly effectiveAdminOverride?: boolean;
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
}) {
  const fetchClient = runtime.fetchProtected ?? runtime.fetchImpl;
  const roleAdmin = Boolean(
    effectiveAdminOverride || runtime.user?.roles.includes('platform_admin'),
  );
  const [effectiveAdmin, setEffectiveAdmin] = useState<boolean>(roleAdmin);

  useEffect(() => {
    setEffectiveAdmin(roleAdmin);
    if (
      roleAdmin ||
      effectiveAdminOverride !== undefined ||
      !fetchClient ||
      typeof window === 'undefined'
    ) {
      return;
    }
    let cancelled = false;
    const url = buildEffectivePermissionsUrl(runtime);
    void fetchClient(url, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { readonly isAdmin?: boolean } | null) => {
        if (!cancelled && data?.isAdmin === true) {
          setEffectiveAdmin(true);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [effectiveAdminOverride, fetchClient, roleAdmin, runtime.apiBaseUrl, runtime.user?.userId]);

  return (
    <Suspense
      fallback={
        <div className={styles.routeLoading} role="status" aria-live="polite">
          <Loader2 size={16} strokeWidth={2} aria-hidden="true" className="app-shell-spinner" />
        </div>
      }
    >
      <LazyAppPermissionsPage
        domainId={runtime.plugin.domainId}
        locale={runtime.locale}
        privacyMask={privacyMask}
        apiBaseUrl={runtime.apiBaseUrl}
        fetchProtected={fetchClient}
        authUser={runtime.user}
        authSession={runtime.session}
        isGuest={runtime.isGuest}
        isAdmin={effectiveAdmin}
        effectivePermissions={effectivePermissions}
        showBuiltInTabs
      />
    </Suspense>
  );
}

function NoPageAccessEmptyState({ locale }: { readonly locale: 'zh' | 'en' }) {
  const isZh = locale === 'zh';
  return (
    <div
      className={styles.noPageAccessState}
      role="status"
      aria-live="polite"
      data-testid="shell-no-page-access"
    >
      <div className={styles.noPageAccessIcon} aria-hidden="true">
        <ShieldAlert size={22} strokeWidth={1.75} />
      </div>
      <h2 className={styles.noPageAccessTitle}>
        {isZh ? '暂无页面访问权限' : 'No Page Access'}
      </h2>
      <p className={styles.noPageAccessDesc}>
        {isZh
          ? '当前账号尚未被授予可访问的业务页面，请联系管理员配置权限。'
          : 'Your account has not been granted access to any workspace pages yet. Please contact an administrator.'}
      </p>
    </div>
  );
}

function HookDrivenNotificationBell({
  useNotificationsHook,
  runtime,
  overrideNotifications,
  locale,
  onNavigate,
}: {
  readonly useNotificationsHook: (
    runtime: BiShellRuntimeContext,
  ) => DomainShellNotificationsConfig | null | undefined;
  readonly runtime: BiShellRuntimeContext;
  readonly overrideNotifications?: DomainShellNotificationsConfig | null;
  readonly locale: Locale;
  readonly onNavigate: (routeOrPath: string) => void;
}) {
  const hookValue = useNotificationsHook(runtime);
  const resolved = overrideNotifications !== undefined ? overrideNotifications : hookValue;
  return (
    <NotificationInboxBell
      notifications={resolved ?? null}
      locale={locale}
      onNavigate={onNavigate}
    />
  );
}

function hasDeviceUserCodeInSearch(search: string): boolean {
  const value = new URLSearchParams(search).get('user_code');
  return Boolean(value && value.trim().length > 0);
}

function DefaultAppShellFrame({
  fullBleed = false,
  headerDivider,
  allowedPages = null,
  permissionsLoading = false,
  isAdmin = true,
  aiEnabled = true,
  hideFavoriteAction = false,
  mobileBottomNav,
  children,
}: {
  readonly fullBleed?: boolean;
  readonly headerDivider?: boolean;
  readonly allowedPages?: readonly string[] | null;
  readonly permissionsLoading?: boolean;
  readonly isAdmin?: boolean;
  readonly aiEnabled?: boolean;
  readonly hideFavoriteAction?: boolean;
  readonly mobileBottomNav?: ReactNode;
  readonly children: ReactNode;
}) {
  const {
    plugin,
    runtime,
    shell,
    routeId,
    pathname,
    search,
    navigate,
    appearance,
    setAppearance,
    lightTheme,
    setLightTheme,
    darkTheme,
    setDarkTheme,
    contrast,
    setContrast,
    reduceMotion,
    setReduceMotion,
    resolvedTimezone,
    setTimezonePreference,
    settingsOpen,
    settingsSection,
    openSettings,
    closeSettings,
    setSettingsSection,
    favorites,
    toggleFavorite,
    isFavorited,
  } = useAppShell();
  const headerConfig = useAppShellHeaderConfig();

  const [collapsed, setCollapsed] = useState(false);
  const locale = runtime.locale;
  const isZh = locale === 'zh';
  const brandName = resolveBrandName(plugin.brand.name, locale);
  const brandMarkSeed = resolveBrandName(plugin.brand.name, plugin.brand.defaultLocale);
  const privacyMaskEnabled = shell?.features?.privacyMask === true;
  const effectivePrivacyMask = privacyMaskEnabled ? Boolean(runtime.privacyMask) : false;
  const hasNavPermissions = plugin.navigation.items.some((item) => item.id === 'permissions');
  const permissionsEntryEnabled =
    !hasNavPermissions && !permissionsLoading && shell?.features?.permissions !== false && isAdmin;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable = Boolean(
        typeof target?.closest === 'function' &&
          target.closest('input, textarea, select, [contenteditable]'),
      );
      if ((event.metaKey || event.ctrlKey) && event.key === ',') {
        event.preventDefault();
        openSettings('account');
        return;
      }
      if (
        privacyMaskEnabled &&
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'm' &&
        runtime.togglePrivacyMask
      ) {
        event.preventDefault();
        runtime.togglePrivacyMask();
        return;
      }
      if (!inEditable && !event.metaKey && !event.ctrlKey && !event.altKey && event.key === '[') {
        setCollapsed((v) => !v);
      }
    };
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSettings, privacyMaskEnabled, runtime.togglePrivacyMask]);

  const navItems = useMemo<ScreenShellNavItem[]>(() => {
    if (permissionsLoading) {
      return [];
    }
    return [...filterNavItemsByAllowedPages(plugin.navigation.items, allowedPages)]
      .sort((a, b) => a.order - b.order)
      .map((item) => ({
        id: item.id,
        label: item.label[locale],
        icon: resolveNavIcon(item.icon),
        testId: `sidebar-nav-${item.id}`,
      }));
  }, [allowedPages, locale, permissionsLoading, plugin.navigation.items]);

  const visibleFavorites = useMemo(
    () =>
      permissionsLoading
        ? []
        : filterFavoritesByAllowedPages(favorites, allowedPages, plugin.navigation.items),
    [allowedPages, favorites, permissionsLoading, plugin.navigation.items],
  );

  const sections = useMemo<ScreenShellSection[]>(
    () => [
      {
        id: 'favorites-section',
        label: isZh ? '收藏' : 'Favorites',
        collapsible: false,
        items: visibleFavorites.map((fav) => ({
          id: `fav:${fav.id}`,
          label: isZh ? fav.labelZh : fav.labelEn,
          testId: `sidebar-fav-${fav.id}`,
        })),
        content:
          visibleFavorites.length === 0 ? (
            <p className={styles.emptyFavorites} data-testid="sidebar-favorites-empty">
              {isZh ? '暂无收藏视图' : 'No pinned views yet'}
            </p>
          ) : undefined,
      },
    ],
    [isZh, visibleFavorites],
  );

  const pageTitle = hideFavoriteAction
    ? brandName
    : routeId === 'permissions' && !hasNavPermissions
      ? isZh
        ? '权限管理'
        : 'Permissions'
      : plugin.getPageTitle({ locale, routeId });
  const currentFavoriteId = `route:${routeId}`;
  const currentFavorited = isFavorited(currentFavoriteId);
  const currentNavItem = plugin.navigation.items.find((item) => item.id === routeId);

  const userDisplay = useMemo(
    () => ({
      displayName: runtime.user?.displayName ?? (isZh ? '访客' : 'Guest'),
      email: runtime.user?.email,
      department: runtime.user?.departmentName ?? runtime.user?.departmentId,
      avatarUrl: runtime.user?.avatarUrl,
    }),
    [isZh, runtime.user],
  );

  const brandMark = shell?.renderBrandLogo
    ? (shell.renderBrandLogo({ size: 22 }) as ReactNode)
    : <ScreenShellMark name={brandMarkSeed} size={22} />;

  const effectiveHeaderDivider =
    headerConfig?.divider !== undefined
      ? headerConfig.divider
      : headerDivider;

  const effectiveFullBleed =
    headerConfig?.fullBleed !== undefined
      ? headerConfig.fullBleed
      : fullBleed;

  const handleScreenShellNavigate = useCallback(
    (id: string) => {
      if (id.startsWith('fav:')) {
        const favId = id.slice(4);
        const found = visibleFavorites.find((item) => item.id === favId);
        if (found?.routeUrl) {
          navigate(found.routeUrl);
        } else if (found?.route) {
          navigate(found.route);
        }
        return;
      }
      navigate(id);
    },
    [navigate, visibleFavorites],
  );

  const staticNotifications =
    headerConfig?.notifications !== undefined
      ? headerConfig.notifications
      : shell?.notifications ?? null;

  const notificationBellNode = shell?.useNotifications ? (
    <HookDrivenNotificationBell
      useNotificationsHook={shell.useNotifications}
      runtime={runtime}
      overrideNotifications={headerConfig?.notifications}
      locale={locale}
      onNavigate={(target) => navigate(target)}
    />
  ) : staticNotifications ? (
    <NotificationInboxBell
      notifications={staticNotifications}
      locale={locale}
      onNavigate={(target) => navigate(target)}
    />
  ) : null;

  const shellSecondaryActions = (
    <>
      {headerConfig?.secondaryActions ?? null}
      {!hideFavoriteAction ? (
        <Tooltip
          content={
            currentFavorited
              ? isZh
                ? '取消收藏'
                : 'Remove favorite'
              : isZh
                ? '收藏当前视图'
                : 'Favorite current view'
          }
          side="bottom"
        >
          <button
            type="button"
            className={styles.headerIconBtn}
            data-testid="header-favorite-btn"
            data-active={currentFavorited ? 'true' : undefined}
            aria-pressed={currentFavorited}
            aria-label={isZh ? '收藏当前视图' : 'Favorite current view'}
            onClick={() =>
              toggleFavorite({
                id: currentFavoriteId,
                kind: 'view',
                labelZh: currentNavItem?.label.zh ?? pageTitle,
                labelEn: currentNavItem?.label.en ?? pageTitle,
                route: routeId,
                routeUrl: `${normalizeShellPath(pathname)}${search}`,
              })
            }
          >
            <Star
              size={15}
              strokeWidth={1.75}
              fill={currentFavorited ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
            <span className={styles.headerOverflowLabel}>
              {currentFavorited
                ? isZh
                  ? '取消收藏'
                  : 'Remove favorite'
                : isZh
                  ? '收藏当前视图'
                  : 'Favorite view'}
            </span>
          </button>
        </Tooltip>
      ) : null}
      {privacyMaskEnabled && runtime.togglePrivacyMask && (
        <Tooltip
          content={
            effectivePrivacyMask
              ? isZh
                ? '关闭隐私脱敏 (⌘⇧M)'
                : 'Disable privacy mask (⌘⇧M)'
              : isZh
                ? '开启隐私脱敏 (⌘⇧M)'
                : 'Enable privacy mask (⌘⇧M)'
          }
          side="bottom"
        >
          <button
            type="button"
            className={styles.headerIconBtn}
            data-active={effectivePrivacyMask ? 'true' : undefined}
            data-privacy-toggle=""
            aria-pressed={effectivePrivacyMask}
            aria-label={isZh ? '隐私脱敏' : 'Privacy mask'}
            onClick={runtime.togglePrivacyMask}
          >
            {effectivePrivacyMask ? (
              <EyeOff size={15} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Eye size={15} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span className={styles.headerOverflowLabel}>
              {effectivePrivacyMask
                ? isZh
                  ? '关闭隐私脱敏'
                  : 'Disable privacy mask'
                : isZh
                  ? '开启隐私脱敏'
                  : 'Enable privacy mask'}
            </span>
          </button>
        </Tooltip>
      )}
    </>
  );

  const screenHeader: ScreenShellHeader = {
    title: headerConfig?.title ?? pageTitle,
    titleTestId: headerConfig?.titleTestId,
    onBack: headerConfig?.onBack,
    backLabel: headerConfig?.backLabel,
    breadcrumbs: headerConfig?.breadcrumbs,
    breadcrumbAriaLabel: headerConfig?.breadcrumbAriaLabel,
    meta: headerConfig?.meta,
    actions: headerConfig?.actions ?? null,
    pinnedActions: notificationBellNode,
    secondaryActions: shellSecondaryActions,
    divider: effectiveHeaderDivider,
  };

  return (
    <div className={styles.shellRoot} data-domain-id={plugin.domainId}>
      <ScreenShell
        aria-label={brandName}
        locale={locale}
        variant="inset"
        padding="none"
        scroll={!effectiveFullBleed}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        workspace={{
          name: brandName,
          mark: brandMark,
        }}
        nav={navItems}
        sections={sections}
        activeId={routeId}
        onNavigate={handleScreenShellNavigate}
        search={false}
        header={screenHeader}
        mobileBottomNav={mobileBottomNav}
        sidebarFooter={
          <AppSidebarFooter
            brandName={brandName}
            locale={locale}
            onLocaleChange={runtime.setLocale}
            user={userDisplay}
            privacyMask={effectivePrivacyMask}
            appearance={appearance}
            onAppearanceChange={setAppearance}
            onOpenSettings={openSettings}
            onOpenPermissions={permissionsEntryEnabled ? () => navigate('/permissions') : undefined}
            permissionsActive={routeId === 'permissions'}
            onLogout={runtime.logout}
            signingOut={runtime.signingOut}
            authEnabled={runtime.authEnabled}
            docsUrl={shell?.docsUrl}
            statusPageUrl={shell?.statusPageUrl}
            onOpenStatus={() => navigate('/status')}
            supportsMcpWrite={shell?.supportsMcpWrite ?? true}
            aiEnabled={aiEnabled}
          />
        }
        sidebarFooterCollapsed={
          <AppSidebarFooterCollapsed
            brandName={brandName}
            locale={locale}
            onOpenSettings={openSettings}
            onOpenPermissions={permissionsEntryEnabled ? () => navigate('/permissions') : undefined}
            permissionsActive={routeId === 'permissions'}
            supportsMcpWrite={shell?.supportsMcpWrite ?? true}
            aiEnabled={aiEnabled}
          />
        }
      >
        <main
          className={styles.main}
          data-full-bleed={effectiveFullBleed ? 'true' : 'false'}
          data-content-layout={effectiveFullBleed ? 'full-bleed' : 'standard'}
        >
          {children}
        </main>
      </ScreenShell>

      <AppSettingsModal
        open={settingsOpen}
        onClose={closeSettings}
        section={settingsSection}
        onSectionChange={setSettingsSection}
        locale={locale}
        onLocaleChange={runtime.setLocale}
        user={userDisplay}
        privacyMask={effectivePrivacyMask}
        privacyMaskEnabled={privacyMaskEnabled}
        aiEnabled={aiEnabled}
        isAuthenticated={runtime.authPhase === 'authenticated'}
        apiBaseUrl={runtime.apiBaseUrl}
        fetchProtected={runtime.fetchProtected}
        fetchImpl={runtime.fetchImpl}
        onLogout={runtime.logout}
        appearance={appearance}
        onAppearanceChange={setAppearance}
        lightTheme={lightTheme}
        onLightThemeChange={setLightTheme}
        darkTheme={darkTheme}
        onDarkThemeChange={setDarkTheme}
        contrast={contrast}
        onContrastChange={setContrast}
        reduceMotion={reduceMotion}
        onReduceMotionChange={setReduceMotion}
        resolvedTimezone={resolvedTimezone}
        onTimezoneChange={setTimezonePreference}
      />
    </div>
  );
}

function DefaultSampleOverview() {
  const { plugin, runtime } = useAppShell();
  const locale = runtime.locale;

  return (
    <div className={styles.defaultOverview} data-testid="app-shell-default-overview">
      <div className={styles.summaryGrid}>
        {(plugin.sampleSummary ?? []).map((item) => (
          <div key={item.id} className={styles.statTile} data-bi-panel="true" data-tone={item.tone ?? 'neutral'}>
            <span className={styles.statLabel}>{item.label[locale]}</span>
            <span className={styles.statValue}>{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AppShellRouterView() {
  const {
    plugin,
    runtime,
    shell,
    pathname,
    search,
    routeId,
    navigate,
    resolvedScheme,
    setTheme,
    reduceMotion,
    rememberedAccount,
    clearRememberedAccount,
    openSettings,
  } = useAppShell();

  const locale = runtime.locale;
  const isZh = locale === 'zh';
  const brandName = resolveBrandName(plugin.brand.name, locale);
  const isAuthenticated = !runtime.authEnabled || runtime.authPhase === 'authenticated';
  const permissionsRouteEnabled = shell?.features?.permissions !== false;
  const aiEnabled = shell?.features?.aiEnabled ?? shell?.aiEnabled ?? true;
  const effectivePermsState = useShellEffectivePermissions(runtime);
  const enforcedAllowedPages = useMemo<readonly string[] | null>(() => {
    if (effectivePermsState.status === 'error') {
      return [];
    }
    if (
      effectivePermsState.status === 'loaded' &&
      effectivePermsState.permissions &&
      !isUnrestrictedShellPermissions(effectivePermsState.permissions)
    ) {
      return effectivePermsState.permissions.allowedPages;
    }
    return null;
  }, [effectivePermsState.permissions, effectivePermsState.status]);

  const resolvedRoleLandingRoute = useMemo<string | undefined>(() => {
    const custom = shell?.resolveRoleLandingRoute?.({
      runtime,
      permissions: effectivePermsState.permissions,
      allowedPages: enforcedAllowedPages,
    });
    if (typeof custom === 'string' && custom.trim().length > 0) {
      return custom.trim();
    }
    const permDefault = effectivePermsState.permissions?.defaultLandingRoute;
    return typeof permDefault === 'string' && permDefault.trim().length > 0
      ? permDefault.trim()
      : undefined;
  }, [effectivePermsState.permissions, enforcedAllowedPages, runtime, shell]);

  const firstAllowedRoute = useMemo(() => {
    if (enforcedAllowedPages !== null) {
      return resolveFirstAllowedShellRoute(plugin, enforcedAllowedPages, resolvedRoleLandingRoute);
    }
    if (resolvedRoleLandingRoute) {
      return resolveFirstAllowedShellRoute(plugin, ['*'], resolvedRoleLandingRoute);
    }
    return null;
  }, [enforcedAllowedPages, plugin, resolvedRoleLandingRoute]);

  const isBuiltInShellRoute =
    routeId === 'status' ||
    routeId === 'login' ||
    routeId === 'device' ||
    (routeId === 'permissions' && permissionsRouteEnabled);

  const isRouteAllowed = useMemo(
    () =>
      isShellRouteAllowedByPages(
        routeId,
        plugin.navigation.items,
        enforcedAllowedPages,
        permissionsRouteEnabled,
      ),
    [enforcedAllowedPages, permissionsRouteEnabled, plugin.navigation.items, routeId],
  );

  const allowedMobileNavItems = useMemo(
    () =>
      [...filterNavItemsByAllowedPages(plugin.navigation.items, enforcedAllowedPages)].sort(
        (a, b) => a.order - b.order,
      ),
    [enforcedAllowedPages, plugin.navigation.items],
  );

  // Dynamically sync browser document.title and <html lang> whenever locale, brandName, or route changes.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const hasNavPermissions = plugin.navigation.items.some((item) => item.id === 'permissions');
    const resolvedPageTitle =
      routeId === 'permissions' && !hasNavPermissions
        ? isZh
          ? '权限管理'
          : 'Permissions'
        : routeId === 'login' || routeId === 'status' || routeId === 'device'
          ? undefined
          : plugin.getPageTitle({ locale, routeId });
    document.title = formatShellDocumentTitle({
      brandName,
      pageTitle: resolvedPageTitle,
      routeId,
      locale,
    });
    if (document.documentElement) {
      document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    }
  }, [brandName, isZh, locale, plugin, routeId]);

  const hasDeviceCode = routeId === 'device' && hasDeviceUserCodeInSearch(search);
  const shouldRedirectEmptyDevice = Boolean(
    isAuthenticated &&
      routeId === 'device' &&
      (!aiEnabled || (!hasDeviceCode && shell?.redirectEmptyDeviceToSettings)),
  );
  const shouldAutoRedirectEmptyDevice = Boolean(
    shouldRedirectEmptyDevice && !shell?.renderWorkspaceShell,
  );

  useEffect(() => {
    if (!shouldAutoRedirectEmptyDevice) {
      return;
    }
    navigate(firstAllowedRoute ?? plugin.navigation.defaultRoute, { replace: true });
    if (aiEnabled) {
      openSettings('account');
    }
  }, [
    aiEnabled,
    firstAllowedRoute,
    navigate,
    openSettings,
    plugin.navigation.defaultRoute,
    shouldAutoRedirectEmptyDevice,
  ]);

  useEffect(() => {
    if (
      isAuthenticated &&
      routeId === 'login' &&
      !shell?.renderProviders &&
      effectivePermsState.status !== 'loading'
    ) {
      const target = resolveShellPostLoginPath(
        pathname,
        search,
        firstAllowedRoute ?? plugin.navigation.defaultRoute,
      );
      navigate(target, { replace: true });
    }
  }, [
    effectivePermsState.status,
    firstAllowedRoute,
    isAuthenticated,
    navigate,
    pathname,
    plugin.navigation.defaultRoute,
    routeId,
    search,
    shell?.renderProviders,
  ]);

  // Honor role-specific defaultLandingRoute when landing on `/`
  useEffect(() => {
    if (
      !isAuthenticated ||
      effectivePermsState.status === 'loading' ||
      normalizeShellPath(pathname) !== '/' ||
      !resolvedRoleLandingRoute ||
      !firstAllowedRoute
    ) {
      return;
    }
    const normalizedLanding = normalizeShellPath(firstAllowedRoute);
    if (normalizedLanding !== '/') {
      navigate(normalizedLanding, { replace: true });
    }
  }, [
    effectivePermsState.status,
    firstAllowedRoute,
    isAuthenticated,
    navigate,
    pathname,
    resolvedRoleLandingRoute,
  ]);

  useEffect(() => {
    if (
      !isAuthenticated ||
      isBuiltInShellRoute ||
      effectivePermsState.status === 'loading' ||
      enforcedAllowedPages === null ||
      isRouteAllowed
    ) {
      return;
    }
    if (firstAllowedRoute) {
      navigate(firstAllowedRoute, { replace: true });
    }
  }, [
    effectivePermsState.status,
    enforcedAllowedPages,
    firstAllowedRoute,
    isAuthenticated,
    isBuiltInShellRoute,
    isRouteAllowed,
    navigate,
  ]);

  const toastLabel = isZh ? '工作台提示' : 'Workspace notifications';

  if (routeId === 'status') {
    const statusNode = shell?.renderStatusPage ? (
      (shell.renderStatusPage({ runtime }) as ReactNode)
    ) : (
      <AppStatusPage
        plugin={plugin}
        locale={locale}
        onToggleLocale={runtime.toggleLocale}
        resolvedScheme={resolvedScheme}
        onSetTheme={setTheme}
        isAuthenticated={isAuthenticated}
        onBack={() =>
          navigate(isAuthenticated ? (firstAllowedRoute ?? plugin.navigation.defaultRoute) : '/login')
        }
        apiBaseUrl={runtime.apiBaseUrl}
        fetchProtected={runtime.fetchProtected}
        fetchImpl={runtime.fetchImpl}
        aiEnabled={aiEnabled}
        brandLogo={
          shell?.renderBrandLogo ? (shell.renderBrandLogo({ size: 24 }) as ReactNode) : undefined
        }
      />
    );
    return (
      <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
        {statusNode}
        <ToastStack position="bottom-center" label={toastLabel} />
      </MotionConfig>
    );
  }

  if (
    (runtime.authEnabled && runtime.authPhase === 'checking') ||
    (isAuthenticated && routeId === 'login')
  ) {
    return (
      <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
        <main role="status" aria-live="polite" className={styles.checkingScreen}>
          <Loader2
            size={16}
            strokeWidth={2}
            aria-hidden="true"
            className="app-shell-spinner"
          />
          <span>
            {runtime.authPhase === 'checking'
              ? isZh
                ? '正在验证登录状态...'
                : 'Verifying session...'
              : isZh
                ? '正在进入工作台...'
                : 'Redirecting to workbench...'}
          </span>
        </main>
        <ToastStack position="bottom-center" label={toastLabel} />
      </MotionConfig>
    );
  }

  if (runtime.authEnabled && !isAuthenticated) {
    const loginNode = shell?.renderLoginPage ? (
      (shell.renderLoginPage({ runtime }) as ReactNode)
    ) : (
      <AppLoginPage
        plugin={plugin}
        locale={locale}
        onToggleLocale={runtime.toggleLocale}
        resolvedScheme={resolvedScheme}
        onSetTheme={setTheme}
        authPhase={runtime.authPhase}
        providers={runtime.providers}
        loadingProviders={runtime.loadingProviders}
        providersError={runtime.providersError}
        notice={runtime.notice}
        postLoginPath={resolveShellPostLoginPath(pathname, search, '/')}
        apiBaseUrl={runtime.apiBaseUrl}
        fetchImpl={runtime.fetchImpl}
        onRetryProviders={runtime.retryProviders}
        onLoginWithProvider={runtime.loginWithProvider}
        allowGuestLogin={shell?.allowGuestLogin ?? false}
        onGuestLogin={runtime.loginAsGuest}
        rememberedAccount={rememberedAccount}
        onClearRememberedAccount={clearRememberedAccount}
        onOpenStatus={() => navigate('/status')}
        statusPageUrl={shell?.statusPageUrl}
        brandLogo={
          shell?.renderBrandLogo ? (shell.renderBrandLogo({ size: 32 }) as ReactNode) : undefined
        }
      />
    );
    return (
      <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
        {loginNode}
        <ToastStack position="bottom-center" label={toastLabel} />
      </MotionConfig>
    );
  }

  if (routeId === 'device' && !shouldRedirectEmptyDevice) {
    const deviceNode = shell?.renderDeviceVerifyPage ? (
      (shell.renderDeviceVerifyPage({ runtime }) as ReactNode)
    ) : (
      <AppDeviceVerifyPage
        plugin={plugin}
        locale={locale}
        onToggleLocale={runtime.toggleLocale}
        resolvedScheme={resolvedScheme}
        onSetTheme={setTheme}
        user={runtime.user}
        apiBaseUrl={runtime.apiBaseUrl}
        fetchImpl={runtime.fetchImpl}
        onBackToWorkbench={() => navigate(firstAllowedRoute ?? plugin.navigation.defaultRoute)}
        onMissingUserCode={
          shell?.redirectEmptyDeviceToSettings
            ? () => {
                navigate(firstAllowedRoute ?? plugin.navigation.defaultRoute, { replace: true });
                openSettings('account');
              }
            : undefined
        }
        brandLogo={
          shell?.renderBrandLogo ? (shell.renderBrandLogo({ size: 24 }) as ReactNode) : undefined
        }
      />
    );
    return (
      <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
        {deviceNode}
        <ToastStack position="bottom-center" label={toastLabel} />
      </MotionConfig>
    );
  }

  const routeCtx: DomainShellRouteRenderContext = {
    runtime,
    routeId,
    pathname,
    search,
    navigate: (target) => navigate(target),
  };

  const normalizedPath = normalizeShellPath(pathname);
  const matchedDescriptor =
    (shell?.routes ?? []).find(
      (entry) =>
        entry.id === routeId ||
        (entry.path !== undefined && normalizeShellPath(entry.path) === normalizedPath),
    ) ??
    (shell?.routes ?? []).find((entry) => {
      if (entry.path === undefined) return false;
      const normalizedEntryPath = normalizeShellPath(entry.path);
      return (
        normalizedEntryPath !== '/' && normalizedPath.startsWith(`${normalizedEntryPath}/`)
      );
    });

  const privacyMaskEnabled = shell?.features?.privacyMask === true;
  const effectiveIsAdmin = Boolean(
    !runtime.authEnabled ||
      runtime.user?.roles.includes('platform_admin') ||
      effectivePermsState.permissions?.isAdmin,
  );
  const waitingPermissionsGate =
    (!isBuiltInShellRoute || routeId === 'permissions') && effectivePermsState.status === 'loading';
  const pendingRootRedirect = Boolean(
    isAuthenticated &&
      effectivePermsState.status !== 'loading' &&
      normalizedPath === '/' &&
      resolvedRoleLandingRoute &&
      firstAllowedRoute &&
      normalizeShellPath(firstAllowedRoute) !== '/',
  );
  const blockedByPermissions = !isBuiltInShellRoute && enforcedAllowedPages !== null && !isRouteAllowed;
  const showNoPageAccessState = blockedByPermissions && firstAllowedRoute === null;

  const pageContent: ReactNode =
    waitingPermissionsGate || pendingRootRedirect || (blockedByPermissions && firstAllowedRoute !== null) ? (
      <div className={styles.routeLoading} role="status" aria-live="polite">
        <Loader2 size={16} strokeWidth={2} aria-hidden="true" className="app-shell-spinner" />
      </div>
    ) : showNoPageAccessState ? (
      <NoPageAccessEmptyState locale={locale} />
    ) : shell?.renderRoute ? (
      (shell.renderRoute(routeCtx) as ReactNode)
    ) : matchedDescriptor ? (
      (matchedDescriptor.render(routeCtx) as ReactNode)
    ) : routeId === 'permissions' && permissionsRouteEnabled ? (
      <BuiltInPermissionsRouteView
        runtime={runtime}
        privacyMask={privacyMaskEnabled ? Boolean(runtime.privacyMask) : false}
        effectiveAdminOverride={
          effectivePermsState.status === 'loaded' || effectivePermsState.status === 'error'
            ? effectiveIsAdmin
            : undefined
        }
        effectivePermissions={effectivePermsState.permissions}
      />
    ) : (
      <DefaultSampleOverview />
    );

  const isBuiltInPermissions =
    !shell?.renderRoute && !matchedDescriptor && routeId === 'permissions' && permissionsRouteEnabled;
  const routeFullBleed =
    waitingPermissionsGate || blockedByPermissions
      ? false
      : Boolean(
          matchedDescriptor?.fullBleed ||
            matchedDescriptor?.layout === 'inbox' ||
            matchedDescriptor?.layout === 'table' ||
            matchedDescriptor?.layout === 'detail' ||
            isBuiltInPermissions,
        );
  const routeHeaderDivider =
    waitingPermissionsGate || blockedByPermissions
      ? undefined
      : matchedDescriptor?.headerDivider !== undefined
        ? matchedDescriptor.headerDivider
        : matchedDescriptor?.layout === 'inbox'
          ? true
          : undefined;

  const mobileBottomNavNode =
    shell?.renderMobileBottomNav && !waitingPermissionsGate && !showNoPageAccessState
      ? (shell.renderMobileBottomNav({
          ...routeCtx,
          allowedPages: enforcedAllowedPages,
          navItems: allowedMobileNavItems,
          effectivePermissions: effectivePermsState.permissions,
          isAdmin: effectiveIsAdmin,
        }) as ReactNode)
      : undefined;

  const workspaceNode = shell?.renderWorkspaceShell ? (
    (shell.renderWorkspaceShell({ runtime, children: pageContent }) as ReactNode)
  ) : (
    <DefaultAppShellFrame
      fullBleed={routeFullBleed}
      headerDivider={routeHeaderDivider}
      allowedPages={enforcedAllowedPages}
      permissionsLoading={effectivePermsState.status === 'loading'}
      isAdmin={effectiveIsAdmin}
      aiEnabled={aiEnabled}
      hideFavoriteAction={showNoPageAccessState || waitingPermissionsGate || blockedByPermissions}
      mobileBottomNav={mobileBottomNavNode}
    >
      {pageContent}
    </DefaultAppShellFrame>
  );

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      {workspaceNode}
      {shell?.renderOverlays ? (shell.renderOverlays({ runtime }) as ReactNode) : null}
      <ToastStack position="bottom-center" label={toastLabel} />
    </MotionConfig>
  );
}

export interface AppShellHostProps {
  readonly plugin: BiDomainPlugin;
  readonly runtime: BiShellRuntimeContext;
  readonly shell?: DomainShellConfig;
}

export function AppShellHost({ plugin, runtime, shell }: AppShellHostProps) {
  const effectiveShell = shell ?? plugin.shell;
  const routerNode = <AppShellRouterView />;
  const body = effectiveShell?.renderProviders
    ? (effectiveShell.renderProviders({ runtime, children: routerNode }) as ReactNode)
    : routerNode;

  return (
    <DomainPluginProvider plugin={plugin}>
      <ArcProvider>
        <AppShellProvider plugin={plugin} runtime={runtime} shell={effectiveShell}>
          <ToastStackProvider duration={5500} limit={3}>
            {body}
          </ToastStackProvider>
        </AppShellProvider>
      </ArcProvider>
    </DomainPluginProvider>
  );
}
