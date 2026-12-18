import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Box,
  Building2,
  ChevronDown,
  ChevronUp,
  Contact,
  Database,
  Eye,
  EyeOff,
  Filter,
  Gauge,
  Globe,
  Grid2x2,
  Kanban,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Table2,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AiMascot } from '@local-bi/ui-kit/arc/ai-mascot/ai-mascot.tsx';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import type { CommandItem } from '@local-bi/ui-kit/arc/command-palette/command-palette.tsx';
import { Dialog, DialogContent } from '@local-bi/ui-kit/arc/dialog/dialog.tsx';
import {
  ScreenShell,
  ScreenShellMenuButton,
  type ScreenShellIcon,
  type ScreenShellNavItem,
  type ScreenShellSection,
} from '@local-bi/ui-kit/arc/screen-shell/screen-shell.tsx';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { TextMorph } from '@local-bi/ui-kit/arc/text-morph/text-morph.tsx';
import { Tooltip } from '@local-bi/ui-kit/arc/tooltip/tooltip.tsx';
import { AI_FEATURES_ENABLED } from '../../config/feature-flags.ts';
import {
  FAVORITABLE_VIEW_ROUTE_META,
  computeVisibleEntityLists,
  filterVisibleFavorites,
  isFavoritableViewRoute,
  useWorkbench,
  type CustomViewRouteId,
  type FavoriteViewMode,
  type FavoriteViewRouteId,
  type FilterVisibleFavoritesInput,
  type VisibleEntityLists,
} from '../../context/workbench-context.tsx';
import {
  getAllClientKeys,
  getAllDepartmentDetailKeys,
  getAllPersonKeys,
  getAvailableL2Departments,
  getDepartmentSummaries,
  getPersonDetail,
  makeL2DepartmentKey,
  resolveClientHeaderMeta,
  resolveDepartmentHeaderMeta,
} from '../../data/selectors.ts';
import type { RouteId } from '../../data/types.ts';
import { useI18n } from '../../i18n/context.tsx';
import {
  isL2SubDeptAllowed,
  isPageAllowed,
  parseVariableScope,
} from '../../lib/permissions-scope.ts';
import { parseRoutePathname } from '../../lib/route-state.ts';
import {
  PERMISSIONS_TABS,
  parsePermissionsTabParam,
  type PermissionsTabId,
} from '../../lib/permissions-tabs.ts';
import { prefetchWorkspacePages } from '../../lib/route-preload.tsx';
import { SidebarFooter, SidebarFooterCollapsed } from './SidebarFooter.tsx';
import styles from './WorkbenchShell.module.css';

const AiAssistantPanel = lazy(() =>
  import('./AiAssistantPanel.tsx').then((m) => ({ default: m.AiAssistantPanel })),
);
const SettingsModal = lazy(() =>
  import('./SettingsModal.tsx').then((m) => ({ default: m.SettingsModal })),
);
const CommandPalette = lazy(() =>
  import('@local-bi/ui-kit/arc/command-palette/command-palette.tsx').then((m) => ({
    default: m.CommandPalette,
  })),
);

export {
  computeVisibleEntityLists,
  filterVisibleFavorites,
  type FilterVisibleFavoritesInput,
  type VisibleEntityLists,
};

const FavProjectIcon: ScreenShellIcon = ({ className }) => (
  <Box size={14} strokeWidth={1.75} className={className} aria-hidden="true" />
);

const FavPersonIcon: ScreenShellIcon = ({ className }) => (
  <User size={14} strokeWidth={1.75} className={className} aria-hidden="true" />
);

const FavDepartmentIcon: ScreenShellIcon = ({ className }) => (
  <Building2 size={14} strokeWidth={1.75} className={className} aria-hidden="true" />
);

const FavViewIcon: ScreenShellIcon = ({ className }) => (
  <Kanban size={14} strokeWidth={1.75} className={className} aria-hidden="true" />
);

export function NovaPulseLogo({ size = 22 }: { size?: number }) {
  const gradId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={styles.brandMark}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="var(--foreground)" />
      <path
        d="M12 4.4L14.2 9.8L19.6 12L14.2 14.2L12 19.6L9.8 14.2L4.4 12L9.8 9.8L12 4.4Z"
        fill={`url(#${gradId})`}
      />
      <circle cx="12" cy="12" r="2.1" fill="var(--background)" />
    </svg>
  );
}

export function WorkbenchShell({ children }: { children: ReactNode }) {
  const {
    route,
    locationSearch,
    currentRouteUrl,
    navigate,
    permissionsTab,
    setPermissionsTab,
    openPermissionsTab,
    selectedProjectContract,
    projectDetailTab,
    setProjectDetailTab,
    openProjectDetail,
    closeProjectDetail,
    selectedPersonKey,
    personDetailReturnRoute,
    openPersonDetail,
    closePersonDetail,
    selectedDepartmentKey,
    departmentDetailReturnRoute,
    openDepartmentDetail,
    closeDepartmentDetail,
    selectedClientKey,
    openClientDetail,
    closeClientDetail,
    role,
    dataset,
    getDepartmentLabel,
    setIncludePeriodExpense,
    resolvedScheme,
    setTheme,
    aiOpen,
    setAiOpen,
    aiStatus,
    settingsOpen,
    openSettings,
    activeDrilldown,
    favorites,
    toggleFavoriteProject,
    toggleFavoritePerson,
    toggleFavoriteDepartment,
    toggleFavoriteClient,
    toggleFavoriteView,
    isRouteUrlFavorited,
    openFavorite,
    projectsViewMode,
    projectsQuickFilter,
    savedViews,
    activeSavedViewId,
    selectSavedView,
    deleteCustomView,
    openDrilldown,
    resolveDirectoryUser,
    authUser,
    effectivePermissions,
  } = useWorkbench();
  const {
    locale,
    toggleLocale,
    t,
    privacyMask,
    togglePrivacyMask,
    maskName,
    maskProject,
    maskContract,
    maskTooltip,
  } = useI18n();

  const isOverviewRoute =
    route === 'overview' ||
    route === 'overview-month' ||
    route === 'overview-today';

  const isConfirmedAdmin =
    Boolean(authUser?.roles.includes('platform_admin')) &&
    effectivePermissions.isAdmin === true;

  const variableScope = useMemo(
    () => parseVariableScope(effectivePermissions),
    [effectivePermissions],
  );

  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable = Boolean(
        typeof target?.closest === 'function' &&
          target.closest('input, textarea, select, [contenteditable]'),
      );

      if (AI_FEATURES_ENABLED && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setAiOpen(!aiOpen);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'm') {
        event.preventDefault();
        togglePrivacyMask();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key === ',') {
        event.preventDefault();
        openSettings('account');
        return;
      }

      if (
        !inEditable &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key === '['
      ) {
        setCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aiOpen, openSettings, setAiOpen, togglePrivacyMask]);

  const deptSummaries = useMemo(() => getDepartmentSummaries(role, undefined, dataset), [dataset, role]);
  const l2Departments = useMemo(() => {
    const seen = new Set<string>();
    const combined: Array<{ id: string; name: string; departmentKey: string; count: number }> = [];
    for (const d of deptSummaries) {
      for (const item of getAvailableL2Departments(dataset, d.departmentKey)) {
        const key = makeL2DepartmentKey(item.name, item.departmentKey);
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(item);
      }
    }
    for (const item of getAvailableL2Departments(dataset)) {
      const key = makeL2DepartmentKey(item.name, item.departmentKey);
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(item);
    }
    return combined;
  }, [dataset, deptSummaries]);
  const allDepartmentKeys = useMemo(() => getAllDepartmentDetailKeys(dataset), [dataset]);
  const allClientKeys = useMemo(() => getAllClientKeys(dataset), [dataset]);
  const allPersonKeys = useMemo(() => getAllPersonKeys(dataset), [dataset]);

  const visibleEntities = useMemo(
    () =>
      computeVisibleEntityLists({
        dataset,
        allClientKeys,
        allPersonKeys,
        allDepartmentKeys,
        effectivePermissions,
        variableScope,
      }),
    [
      allClientKeys,
      allDepartmentKeys,
      allPersonKeys,
      dataset,
      effectivePermissions,
      variableScope,
    ],
  );

  const visibleClientKeySet = useMemo(
    () => new Set(visibleEntities.visibleClientKeys),
    [visibleEntities.visibleClientKeys],
  );

  const visibleFavorites = useMemo(
    () =>
      filterVisibleFavorites({
        favorites,
        effectivePermissions,
        visibleProjectContracts: visibleEntities.visibleProjectContracts,
        visiblePersonKeys: visibleEntities.visiblePersonKeySet,
        visibleDepartmentKeys: visibleEntities.visibleDepartmentKeySet,
        visibleClientKeys: visibleClientKeySet,
      }),
    [
      effectivePermissions,
      favorites,
      visibleClientKeySet,
      visibleEntities.visibleDepartmentKeySet,
      visibleEntities.visiblePersonKeySet,
      visibleEntities.visibleProjectContracts,
    ],
  );

  const overviewTargetRoute = useMemo<RouteId | null>(() => {
    for (const candidate of ['overview-today', 'overview-month', 'overview'] as const) {
      if (isPageAllowed(candidate, effectivePermissions)) {
        return candidate;
      }
    }
    return null;
  }, [effectivePermissions]);

  const topNavItems = useMemo<ScreenShellNavItem[]>(() => {
    const items: ScreenShellNavItem[] = [];
    if (overviewTargetRoute) {
      items.push({
        id: overviewTargetRoute,
        label: t.topNav.overview,
        icon: Gauge,
        testId: 'sidebar-nav-overview',
      });
    }
    items.push({
      id: 'sidebar-search',
      label: t.topNav.search,
      icon: Search,
      shortcut: '⌘K',
      keyShortcuts: 'Meta+K Control+K',
      testId: 'sidebar-search-trigger',
      onSelect: () => setPaletteOpen(true),
    });
    if (isPageAllowed('activities', effectivePermissions)) {
      items.push({
        id: 'activities',
        label: t.topNav.activities,
        icon: Activity,
        testId: 'sidebar-nav-activities',
      });
    }
    return items;
  }, [effectivePermissions, overviewTargetRoute, t.topNav.activities, t.topNav.overview, t.topNav.search]);

  const sidebarSections = useMemo<ScreenShellSection[]>(() => {
    const dashboardItems: ScreenShellNavItem[] = [
      {
        id: 'departments',
        label: t.topNav.departments,
        icon: Building2,
        testId: 'sidebar-nav-departments',
      },
      {
        id: 'people-cost',
        label: locale === 'zh' ? '人员成本' : t.nav['people-cost'],
        icon: Users,
        testId: 'sidebar-nav-people-cost',
      },
      {
        id: 'manager-efficiency',
        label: t.nav['manager-efficiency'],
        icon: UserCheck,
        testId: 'sidebar-nav-manager-efficiency',
      },
    ].filter((item) => isPageAllowed(item.id as RouteId, effectivePermissions));

    const tableItems: ScreenShellNavItem[] = [
      {
        id: 'projects',
        label: t.topNav.projects,
        icon: Box,
        testId: 'sidebar-nav-projects',
      },
      {
        id: 'clients',
        label: t.topNav.clients,
        icon: Building2,
        testId: 'sidebar-nav-clients',
      },
      {
        id: 'dept-table',
        label: t.topNav.deptTable,
        icon: Table2,
        testId: 'sidebar-nav-dept-table',
      },
      {
        id: 'people-table',
        label: t.topNav.peopleTable,
        icon: Contact,
        testId: 'sidebar-nav-people-table',
      },
    ].filter((item) => isPageAllowed(item.id as RouteId, effectivePermissions));

    const toolItems: ScreenShellNavItem[] = [
      {
        id: 'pivot',
        label: t.nav.pivot,
        icon: Grid2x2,
        testId: 'sidebar-nav-pivot',
      },
      {
        id: 'funnel',
        label: t.nav.funnel,
        icon: Filter,
        testId: 'sidebar-nav-funnel',
      },
    ].filter((item) => isPageAllowed(item.id as RouteId, effectivePermissions));

    const sections: ScreenShellSection[] = [];
    if (dashboardItems.length > 0) {
      sections.push({
        id: 'dashboards-section',
        label: t.app.dashboardsSection,
        collapsible: false,
        items: dashboardItems,
      });
    }
    if (tableItems.length > 0) {
      sections.push({
        id: 'tables-section',
        label: t.app.tablesSection,
        collapsible: false,
        items: tableItems,
      });
    }
    if (toolItems.length > 0) {
      sections.push({
        id: 'tools-section',
        label: t.app.toolsSection,
        collapsible: false,
        items: toolItems,
      });
    }
    sections.push({
      id: 'favorites-section',
      label: t.app.favoritesSection,
      collapsible: false,
      items: visibleFavorites.map((fav) => {
        let baseLabel = locale === 'zh' ? fav.labelZh : fav.labelEn;
        if (
          fav.kind === 'view' &&
          fav.routeUrl &&
          effectivePermissions &&
          !effectivePermissions.isAdmin &&
          !effectivePermissions.isGuest
        ) {
          const qIdx = fav.routeUrl.indexOf('?');
          if (qIdx >= 0) {
            const favParams = new URLSearchParams(fav.routeUrl.slice(qIdx));
            const favBu = favParams.get('bu')?.trim();
            if (favBu && favBu !== 'all') {
              const favRoute =
                fav.route ??
                parseRoutePathname(fav.routeUrl.slice(0, qIdx), fav.routeUrl.slice(qIdx)).route;
              const allowedScope = parseVariableScope(
                effectivePermissions,
                favRoute,
              );
              if (!allowedScope.isWildcard && !allowedScope.allowedL1Set.has(favBu)) {
                const revokedLabel = getDepartmentLabel(favBu);
                baseLabel = baseLabel
                  .replace(` · ${revokedLabel}`, '')
                  .replace(`${revokedLabel} / `, '')
                  .replace(` / ${revokedLabel}`, '')
                  .trim();
              }
            }
          }
        }
        return {
          id: `fav:${fav.id}`,
          testId: `sidebar-fav-${fav.id}`,
          label:
            fav.kind === 'person'
              ? maskName(baseLabel)
              : fav.kind === 'project' || fav.kind === 'client'
                ? maskProject(baseLabel)
                : baseLabel,
          icon:
            fav.kind === 'view'
              ? FavViewIcon
              : fav.kind === 'person'
                ? FavPersonIcon
                : fav.kind === 'department' || fav.kind === 'client'
                  ? FavDepartmentIcon
                  : FavProjectIcon,
        };
      }),
      content:
        visibleFavorites.length === 0 ? (
          <p className={styles.emptyFavorites} data-testid="sidebar-favorites-empty">
            {t.favorites.empty}
          </p>
        ) : undefined,
    });
    return sections;
  }, [
    effectivePermissions,
    getDepartmentLabel,
    locale,
    maskName,
    maskProject,
    t.app.dashboardsSection,
    t.app.favoritesSection,
    t.app.tablesSection,
    t.app.toolsSection,
    t.favorites.empty,
    t.nav,
    t.topNav.clients,
    t.topNav.departments,
    t.topNav.deptTable,
    t.topNav.peopleTable,
    t.topNav.projects,
    visibleFavorites,
  ]);

  const activeNavId = useMemo(() => {
    if (isOverviewRoute) return overviewTargetRoute ?? 'overview-today';
    if (route === 'project-detail') return 'projects';
    if (route === 'person-detail') return personDetailReturnRoute;
    if (route === 'department-detail') {
      if (departmentDetailReturnRoute === 'dept-table') return 'dept-table';
      if (departmentDetailReturnRoute === 'funnel') return 'funnel';
      return 'departments';
    }
    if (route === 'client-detail') return 'clients';
    return route;
  }, [departmentDetailReturnRoute, isOverviewRoute, overviewTargetRoute, personDetailReturnRoute, route]);

  const handleShellNavigate = useCallback(
    (id: string) => {
      if (id.startsWith('fav:')) {
        const favId = id.slice(4);
        const found = visibleFavorites.find((f) => f.id === favId);
        if (found) {
          openFavorite(found);
        }
        return;
      }
      navigate(id as RouteId);
    },
    [navigate, openFavorite, visibleFavorites],
  );

  const { commandItems, curatedCommandItems } = useMemo<{
    commandItems: CommandItem[];
    curatedCommandItems: CommandItem[];
  }>(() => {
    if (!paletteOpen) {
      return { commandItems: [], curatedCommandItems: [] };
    }
    const quickNavGroup = locale === 'zh' ? '快捷导航' : 'Quick Navigation';
    const pagesGroup = locale === 'zh' ? '工作台页面' : 'Pages';
    const deptsGroup = locale === 'zh' ? '业务部门' : 'Departments';
    const clientsGroup = locale === 'zh' ? '客户' : 'Clients';
    const projGroup = locale === 'zh' ? '项目与合同' : 'Projects & Contracts';
    const peopleGroup = locale === 'zh' ? '客户经理' : 'Account Managers';
    const actionsGroup = locale === 'zh' ? '快捷操作' : 'Quick Actions';
    const pageTag = locale === 'zh' ? '页面' : 'Page';
    const subPageTag = locale === 'zh' ? '子页面' : 'Subpage';
    const deptTag = locale === 'zh' ? '部门' : 'Dept';
    const subDeptTag = locale === 'zh' ? '二级部门' : 'Sub-Dept';
    const clientTag = locale === 'zh' ? '客户' : 'Client';
    const projTag = locale === 'zh' ? '项目' : 'Project';
    const personTag = locale === 'zh' ? '人员' : 'Person';
    const actionTag = locale === 'zh' ? '操作' : 'Action';

    const visibleDeptSummaries = variableScope.isWildcard
      ? deptSummaries
      : deptSummaries.filter((d) => variableScope.allowedL1Set.has(String(d.departmentKey)));
    const l1DeptKeySet = new Set(visibleDeptSummaries.map((d) => String(d.departmentKey)));
    const l2DeptItems: CommandItem[] = l2Departments
      .filter((l2) => {
        const l2Key = makeL2DepartmentKey(l2.name, l2.departmentKey);
        if (l1DeptKeySet.has(l2Key) || l1DeptKeySet.has(l2.name)) return false;
        return isL2SubDeptAllowed(l2.name, l2.departmentKey, effectivePermissions);
      })
      .map((l2) => {
        const l2Key = makeL2DepartmentKey(l2.name, l2.departmentKey);
        const parentLabel =
          l2.departmentKey && l2.departmentKey !== 'all'
            ? getDepartmentLabel(l2.departmentKey)
            : '';
        return {
          id: `dept:${l2Key}`,
          label: l2.name,
          group: deptsGroup,
          tag: subDeptTag,
          icon: <Building2 size={16} strokeWidth={1.75} />,
          keywords: [
            l2.name,
            l2.id,
            l2.departmentKey,
            parentLabel,
            '二级部门',
            'Sub-Department',
          ].filter(Boolean),
        };
      });

    const rawPageItems: Array<{ route: RouteId; item: CommandItem }> = [
      {
        route: 'overview-today',
        item: {
          id: 'page:overview-today',
          label: t.nav['overview-today'],
          group: pagesGroup,
          tag: subPageTag,
          icon: <Gauge size={16} strokeWidth={1.75} />,
          keywords: ['overview', 'today', 'daily', '今日概览', '今日', '当日', '流水', '概览'],
        },
      },
      {
        route: 'overview-month',
        item: {
          id: 'page:overview-month',
          label: t.nav['overview-month'],
          group: pagesGroup,
          tag: subPageTag,
          icon: <Gauge size={16} strokeWidth={1.75} />,
          keywords: ['overview', 'month', 'mtd', '本月概览', '本月', '月度', '概览'],
        },
      },
      {
        route: 'overview',
        item: {
          id: 'page:overview',
          label: t.nav.overview,
          group: pagesGroup,
          tag: subPageTag,
          icon: <Gauge size={16} strokeWidth={1.75} />,
          keywords: ['overview', 'annual', 'year', 'full year', 'global', 'ytd', '全年概览', '全年', '年度', '趋势', '概览'],
        },
      },
      {
        route: 'activities',
        item: {
          id: 'page:activities',
          label: t.topNav.activities,
          group: pagesGroup,
          tag: pageTag,
          icon: <Activity size={16} strokeWidth={1.75} />,
          keywords: ['activities', 'calendar', '动态', '活动', '日历', '流水', '里程碑'],
        },
      },
      {
        route: 'projects',
        item: {
          id: 'page:projects',
          label: t.topNav.projects,
          group: pagesGroup,
          tag: pageTag,
          icon: <Box size={16} strokeWidth={1.75} />,
          keywords: ['projects', '项目', '项目台账', 'kanban', 'timeline', '看板', '时间轴', '垫资'],
        },
      },
      {
        route: 'clients',
        item: {
          id: 'page:clients',
          label: t.topNav.clients,
          group: pagesGroup,
          tag: pageTag,
          icon: <Building2 size={16} strokeWidth={1.75} />,
          keywords: ['clients', 'customers', 'table', '客户', '客户台账', '客户数据表', '数据表'],
        },
      },
      {
        route: 'dept-table',
        item: {
          id: 'page:dept-table',
          label: t.nav['dept-table'],
          group: pagesGroup,
          tag: pageTag,
          icon: <Table2 size={16} strokeWidth={1.75} />,
          keywords: ['dept-table', 'departments', 'table', '部门', '数据表', '二级部门'],
        },
      },
      {
        route: 'people-table',
        item: {
          id: 'page:people-table',
          label: t.nav['people-table'],
          group: pagesGroup,
          tag: pageTag,
          icon: <Contact size={16} strokeWidth={1.75} />,
          keywords: ['people-table', 'people', 'staff', 'table', '人员', '员工', '花名册', '数据表'],
        },
      },
      {
        route: 'departments',
        item: {
          id: 'page:departments',
          label: t.topNav.departments,
          group: pagesGroup,
          tag: pageTag,
          icon: <Building2 size={16} strokeWidth={1.75} />,
          keywords: ['departments', '部门', '期间费用', '成本'],
        },
      },
      {
        route: 'people-cost',
        item: {
          id: 'page:people-cost',
          label: locale === 'zh' ? '人员成本' : t.nav['people-cost'],
          group: pagesGroup,
          tag: pageTag,
          icon: <Users size={16} strokeWidth={1.75} />,
          keywords: ['people', 'labor', 'travel', '人员', '人力', '差旅', '报销', '工时'],
        },
      },
      {
        route: 'manager-efficiency',
        item: {
          id: 'page:manager-efficiency',
          label: t.nav['manager-efficiency'],
          group: pagesGroup,
          tag: pageTag,
          icon: <UserCheck size={16} strokeWidth={1.75} />,
          keywords: ['manager', 'efficiency', 'pm', 'am', '人效', '客户经理', '交付经理'],
        },
      },
      {
        route: 'pivot',
        item: {
          id: 'page:pivot',
          label: t.nav.pivot,
          group: pagesGroup,
          tag: pageTag,
          icon: <Grid2x2 size={16} strokeWidth={1.75} />,
          keywords: ['pivot', '透视', '分析', '矩阵', 'analysis'],
        },
      },
      {
        route: 'funnel',
        item: {
          id: 'page:funnel',
          label: t.nav.funnel,
          group: pagesGroup,
          tag: pageTag,
          icon: <Filter size={16} strokeWidth={1.75} />,
          keywords: ['funnel', 'conversion', '漏斗', '转化', '分析', 'pipeline'],
        },
      },
      ...(isConfirmedAdmin
        ? [
            {
              route: 'permissions' as RouteId,
              item: {
                id: 'page:permissions',
                label: t.nav.permissions,
                group: pagesGroup,
                tag: pageTag,
                icon: <ShieldCheck size={16} strokeWidth={1.75} />,
                keywords: ['permissions', 'admin', '权限管理', '权限'],
              },
            },
          ]
        : []),
    ];

    const allowedPageEntries = rawPageItems.filter((entry) =>
      isPageAllowed(entry.route, effectivePermissions),
    );
    const allowedPageByRoute = new Map<RouteId, CommandItem>(
      allowedPageEntries.map((entry) => [entry.route, entry.item]),
    );
    const permissionSubPageItems: CommandItem[] =
      isConfirmedAdmin && isPageAllowed('permissions', effectivePermissions)
        ? [
            {
              id: 'perm-tab:members',
              label: t.permissionsPage.tabs.allowlist,
              group: pagesGroup,
              tag: subPageTag,
              icon: <ShieldCheck size={16} strokeWidth={1.75} />,
              keywords: ['permissions', 'members', 'member access', 'allowlist', 'login', '人员授权', '成员授权', '登录授权', '白名单', '权限', '权限管理'],
            },
            {
              id: 'perm-tab:roles',
              label: t.permissionsPage.tabs.roles,
              group: pagesGroup,
              tag: subPageTag,
              icon: <ShieldCheck size={16} strokeWidth={1.75} />,
              keywords: ['permissions', 'roles', 'role management', '角色管理', '角色', '自定义角色', '权限', '权限管理'],
            },
            {
              id: 'perm-tab:rules',
              label: t.permissionsPage.tabs.rules,
              group: pagesGroup,
              tag: subPageTag,
              icon: <ShieldCheck size={16} strokeWidth={1.75} />,
              keywords: ['permissions', 'rules', 'policy', 'permission rules', '权限规则', '规则', '页面权限', '数据权限', '权限', '权限管理'],
            },
            {
              id: 'perm-tab:preview',
              label: t.permissionsPage.tabs.preview,
              group: pagesGroup,
              tag: subPageTag,
              icon: <ShieldCheck size={16} strokeWidth={1.75} />,
              keywords: ['permissions', 'preview', 'simulator', 'effective', 'permission preview', '权限预览', '生效权限', '权限模拟', '预览', '权限', '权限管理'],
            },
          ]
        : [];
    const pageItems = [...allowedPageEntries.map((entry) => entry.item), ...permissionSubPageItems];

    const curatedItems: CommandItem[] = [];
    if (overviewTargetRoute) {
      curatedItems.push({
        id: 'page-root:overview',
        label: t.topNav.overview,
        group: quickNavGroup,
        tag: pageTag,
        icon: <Gauge size={16} strokeWidth={1.75} />,
      });
    }
    const topLevelRoutes: readonly RouteId[] = [
      'activities',
      'departments',
      'people-cost',
      'manager-efficiency',
      'projects',
      'clients',
      'dept-table',
      'people-table',
      'pivot',
      'funnel',
      ...(isConfirmedAdmin ? (['permissions'] as const) : []),
    ];
    for (const candidateRoute of topLevelRoutes) {
      const matched = allowedPageByRoute.get(candidateRoute);
      if (!matched) continue;
      curatedItems.push({ ...matched, group: quickNavGroup });
    }

    const allowDeptDetail = isPageAllowed('department-detail', effectivePermissions);
    const allowClientDetail = isPageAllowed('client-detail', effectivePermissions);
    const allowProjectDetail = isPageAllowed('project-detail', effectivePermissions);
    const allowPersonDetail = isPageAllowed('person-detail', effectivePermissions);

    const {
      visibleProjects,
      visibleRecords,
      visibleClientKeys,
      visiblePersonKeys,
    } = visibleEntities;
    const cmdPersonDataset = {
      ...dataset,
      records: visibleRecords,
      projects: visibleProjects,
    };

    const allItems: CommandItem[] = [
      ...pageItems,
      ...(allowDeptDetail
        ? [
            ...visibleDeptSummaries.map((d) => ({
              id: `dept:${d.departmentKey}`,
              label: locale === 'zh' ? d.nameZh : d.nameEn,
              group: deptsGroup,
              tag: deptTag,
              icon: <Building2 size={16} strokeWidth={1.75} />,
              keywords: [d.nameZh, d.nameEn, d.departmentKey],
            })),
            ...l2DeptItems,
          ]
        : []),
      ...(allowClientDetail
        ? visibleClientKeys.map((clientKey) => ({
            id: `client:${clientKey}`,
            label: maskProject(clientKey),
            group: clientsGroup,
            tag: clientTag,
            icon: <Building2 size={16} strokeWidth={1.75} />,
            keywords: privacyMask ? [] : [clientKey],
          }))
        : []),
      ...(allowProjectDetail
        ? visibleProjects.map((p) => ({
            id: `proj:${p.contractNo}`,
            label: `${maskContract(p.contractNo)} · ${maskProject(p.name)}`,
            group: projGroup,
            tag: projTag,
            icon: <Box size={16} strokeWidth={1.75} />,
            keywords: privacyMask
              ? [p.statusLabelZh]
              : [p.contractNo, p.name, p.client, p.pm, p.salesOwner, p.statusLabelZh],
          }))
        : []),
      ...(allowPersonDetail
        ? visiblePersonKeys.map((personKey) => {
            const detail = getPersonDetail(personKey, cmdPersonDataset);
            const deptLabel = detail ? getDepartmentLabel(detail.departmentKey) : '';
            const displayName = detail?.displayName ?? personKey;
            const resolved = resolveDirectoryUser({ userId: detail?.userId, name: displayName });
            return {
              id: `person:${personKey}`,
              label: maskName(displayName),
              group: peopleGroup,
              tag: personTag,
              icon: (
                <Avatar
                  name={displayName}
                  src={resolved?.avatarUrl}
                  masked={privacyMask}
                  size="sm"
                  style={{ width: 20, height: 20, fontSize: 10 }}
                />
              ),
              keywords: privacyMask
                ? [deptLabel].filter(Boolean)
                : [
                    personKey,
                    detail?.displayName ?? '',
                    detail?.costCenter ?? '',
                    deptLabel,
                  ].filter(Boolean),
            };
          })
        : []),
      {
        id: 'cmd:drill-latest',
        label:
          locale === 'zh'
            ? `查看最新一日（${dataset.meta.latestBusinessDay || '最新'}）全部流水`
            : `Inspect latest day (${dataset.meta.latestBusinessDay || 'latest'}) ledger`,
        group: actionsGroup,
        tag: actionTag,
        icon: <Database size={16} strokeWidth={1.75} />,
        keywords: ['latest', '最新', '流水'],
      },
      ...(isPageAllowed('departments', effectivePermissions)
        ? [
            {
              id: 'cmd:drill-period',
              label: (() => {
                const count = visibleRecords.filter((r) => r.isPeriodExpense).length;
                return locale === 'zh'
                  ? `审计 ${count} 条集团承担期间费用`
                  : `Audit ${count} Group-absorbed period expenses`;
              })(),
              group: actionsGroup,
              tag: actionTag,
              icon: <ShieldCheck size={16} strokeWidth={1.75} />,
              keywords: ['期间费用', 'period', '产研'],
            },
          ]
        : []),
      ...(isPageAllowed('projects', effectivePermissions)
        ? [
            {
              id: 'cmd:drill-intransit',
              label: locale === 'zh' ? '查看高风险在途回款节点' : 'Inspect high-risk in-transit AR',
              group: actionsGroup,
              tag: actionTag,
              icon: <AlertTriangle size={16} strokeWidth={1.75} />,
              keywords: ['在途', 'ar', 'risk', '高风险'],
            },
          ]
        : []),
      ...(AI_FEATURES_ENABLED
        ? [
            {
              id: 'cmd:toggle-ai',
              label: locale === 'zh' ? '打开 / 关闭右侧 AI 助手' : 'Toggle right-side AI Assistant',
              shortcut: '⌘J',
              group: actionsGroup,
              icon: <Sparkles size={16} strokeWidth={1.75} />,
              keywords: ['ai', 'assistant', '助手', 'copilot'],
            },
          ]
        : []),
      {
        id: 'cmd:open-settings',
        label: locale === 'zh' ? '打开工作台设置' : 'Open workbench settings',
        shortcut: '⌘,',
        group: actionsGroup,
        icon: <Settings size={16} strokeWidth={1.75} />,
        keywords: ['settings', 'appearance', 'theme', '设置', '外观', '主题'],
      },
      {
        id: 'cmd:toggle-lang',
        label: locale === 'zh' ? '切换界面语言（中文 / English）' : 'Switch language (中文 / English)',
        group: actionsGroup,
        tag: actionTag,
        icon: <Globe size={16} strokeWidth={1.75} />,
        keywords: ['language', 'i18n', '英文', '中文', 'english'],
      },
      {
        id: 'cmd:toggle-theme',
        label: locale === 'zh' ? '切换深浅色主题' : 'Toggle light / dark theme',
        group: actionsGroup,
        tag: actionTag,
        icon: resolvedScheme === 'dark' ? <Sun size={16} strokeWidth={1.75} /> : <Moon size={16} strokeWidth={1.75} />,
        keywords: ['theme', 'dark', 'light', '主题', '暗黑'],
      },
    ];

    return { commandItems: allItems, curatedCommandItems: curatedItems };
  }, [
    dataset,
    deptSummaries,
    effectivePermissions,
    getDepartmentLabel,
    isConfirmedAdmin,
    l2Departments,
    locale,
    maskContract,
    maskName,
    maskProject,
    paletteOpen,
    overviewTargetRoute,
    privacyMask,
    resolvedScheme,
    resolveDirectoryUser,
    t.nav,
    t.permissionsPage.tabs,
    t.topNav,
    variableScope,
    visibleEntities,
  ]);

  const handleCommandSelect = useCallback(
    (item: CommandItem) => {
      setPaletteOpen(false);
      if (item.id === 'page-root:overview') {
        if (overviewTargetRoute) {
          navigate(overviewTargetRoute);
        }
      } else if (item.id.startsWith('perm-tab:')) {
        openPermissionsTab(parsePermissionsTabParam(item.id.slice(9)));
      } else if (item.id.startsWith('page:')) {
        navigate(item.id.slice(5) as RouteId);
      } else if (item.id.startsWith('dept:')) {
        openDepartmentDetail(item.id.slice(5));
      } else if (item.id.startsWith('client:')) {
        openClientDetail(item.id.slice(7));
      } else if (item.id.startsWith('proj:')) {
        openProjectDetail(item.id.slice(5));
      } else if (item.id.startsWith('person:')) {
        openPersonDetail(item.id.slice(7));
      } else if (item.id === 'cmd:drill-latest') {
        const latestDay = dataset.meta.latestBusinessDay;
        openDrilldown({
          titleZh: `${latestDay || '最新业务日'} 当日现金流明细`,
          titleEn: `${latestDay || 'Latest Day'} Daily Cashflow Records`,
          filters: { date: latestDay || undefined },
        });
      } else if (item.id === 'cmd:drill-period') {
        setIncludePeriodExpense(true);
        navigate('departments');
      } else if (item.id === 'cmd:drill-intransit') {
        navigate('projects');
      } else if (item.id === 'cmd:toggle-ai') {
        if (AI_FEATURES_ENABLED) {
          setAiOpen(!aiOpen);
        }
      } else if (item.id === 'cmd:open-settings') {
        openSettings('account');
      } else if (item.id === 'cmd:toggle-lang') {
        toggleLocale();
      } else if (item.id === 'cmd:toggle-theme') {
        setTheme(resolvedScheme === 'dark' ? 'light' : 'dark');
      }
    },
    [
      aiOpen,
      dataset.meta.latestBusinessDay,
      navigate,
      openClientDetail,
      openDepartmentDetail,
      openDrilldown,
      openPermissionsTab,
      openPersonDetail,
      openProjectDetail,
      openSettings,
      overviewTargetRoute,
      resolvedScheme,
      setAiOpen,
      setIncludePeriodExpense,
      setTheme,
      toggleLocale,
    ],
  );

  const activeProject = useMemo(() => {
    if (route !== 'project-detail' || !selectedProjectContract) return null;
    return dataset.projects.find((p) => p.contractNo === selectedProjectContract) ?? null;
  }, [dataset.projects, route, selectedProjectContract]);

  const activePerson = useMemo(() => {
    if (route !== 'person-detail' || !selectedPersonKey) return null;
    return getPersonDetail(selectedPersonKey, dataset);
  }, [dataset, route, selectedPersonKey]);

  const activeDepartment = useMemo(() => {
    if (route !== 'department-detail' || !selectedDepartmentKey) return null;
    return resolveDepartmentHeaderMeta(selectedDepartmentKey, dataset);
  }, [dataset, route, selectedDepartmentKey]);

  const activeClient = useMemo(() => {
    if (route !== 'client-detail' || !selectedClientKey) return null;
    return resolveClientHeaderMeta(selectedClientKey, dataset);
  }, [dataset, route, selectedClientKey]);

  const projectIndex = useMemo(
    () =>
      activeProject
        ? visibleEntities.visibleProjects.findIndex(
            (p) => p.contractNo === activeProject.contractNo,
          )
        : -1,
    [activeProject, visibleEntities.visibleProjects],
  );
  const prevProject =
    projectIndex > 0 ? visibleEntities.visibleProjects[projectIndex - 1] : null;
  const nextProject =
    projectIndex >= 0 && projectIndex < visibleEntities.visibleProjects.length - 1
      ? visibleEntities.visibleProjects[projectIndex + 1]
      : null;

  const personIndex = useMemo(
    () =>
      activePerson ? visibleEntities.visiblePersonKeys.indexOf(activePerson.key) : -1,
    [activePerson, visibleEntities.visiblePersonKeys],
  );
  const prevPersonKey =
    personIndex > 0 ? visibleEntities.visiblePersonKeys[personIndex - 1] : null;
  const nextPersonKey =
    personIndex >= 0 && personIndex < visibleEntities.visiblePersonKeys.length - 1
      ? visibleEntities.visiblePersonKeys[personIndex + 1]
      : null;

  const deptIndex = useMemo(
    () =>
      activeDepartment
        ? visibleEntities.visibleDepartmentKeys.indexOf(activeDepartment.key)
        : -1,
    [activeDepartment, visibleEntities.visibleDepartmentKeys],
  );
  const prevDepartmentKey =
    deptIndex > 0 ? visibleEntities.visibleDepartmentKeys[deptIndex - 1] : null;
  const nextDepartmentKey =
    deptIndex >= 0 && deptIndex < visibleEntities.visibleDepartmentKeys.length - 1
      ? visibleEntities.visibleDepartmentKeys[deptIndex + 1]
      : null;

  const clientIndex = useMemo(
    () =>
      activeClient
        ? visibleEntities.visibleClientKeys.indexOf(activeClient.clientKey)
        : -1,
    [activeClient, visibleEntities.visibleClientKeys],
  );
  const prevClientKey =
    clientIndex > 0 ? visibleEntities.visibleClientKeys[clientIndex - 1] : null;
  const nextClientKey =
    clientIndex >= 0 && clientIndex < visibleEntities.visibleClientKeys.length - 1
      ? visibleEntities.visibleClientKeys[clientIndex + 1]
      : null;

  useEffect(() => {
    if (
      route !== 'project-detail' &&
      route !== 'person-detail' &&
      route !== 'department-detail' &&
      route !== 'client-detail'
    ) {
      return;
    }
    const onDetailKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (paletteOpen || settingsOpen || activeDrilldown) return;
      const target = event.target as HTMLElement | null;
      if (
        typeof target?.closest === 'function' &&
        target.closest('input, textarea, select, [contenteditable]')
      ) {
        return;
      }

      if (event.key === 'ArrowUp') {
        if (route === 'project-detail' && prevProject) {
          event.preventDefault();
          openProjectDetail(prevProject.contractNo, projectDetailTab);
        } else if (route === 'person-detail' && prevPersonKey) {
          event.preventDefault();
          openPersonDetail(prevPersonKey, personDetailReturnRoute);
        } else if (route === 'department-detail' && prevDepartmentKey) {
          event.preventDefault();
          openDepartmentDetail(prevDepartmentKey, departmentDetailReturnRoute);
        } else if (route === 'client-detail' && prevClientKey) {
          event.preventDefault();
          openClientDetail(prevClientKey);
        }
      } else if (event.key === 'ArrowDown') {
        if (route === 'project-detail' && nextProject) {
          event.preventDefault();
          openProjectDetail(nextProject.contractNo, projectDetailTab);
        } else if (route === 'person-detail' && nextPersonKey) {
          event.preventDefault();
          openPersonDetail(nextPersonKey, personDetailReturnRoute);
        } else if (route === 'department-detail' && nextDepartmentKey) {
          event.preventDefault();
          openDepartmentDetail(nextDepartmentKey, departmentDetailReturnRoute);
        } else if (route === 'client-detail' && nextClientKey) {
          event.preventDefault();
          openClientDetail(nextClientKey);
        }
      }
    };
    window.addEventListener('keydown', onDetailKeyDown);
    return () => window.removeEventListener('keydown', onDetailKeyDown);
  }, [
    activeDrilldown,
    departmentDetailReturnRoute,
    nextClientKey,
    nextDepartmentKey,
    nextPersonKey,
    nextProject,
    openClientDetail,
    openDepartmentDetail,
    openPersonDetail,
    openProjectDetail,
    paletteOpen,
    personDetailReturnRoute,
    prevClientKey,
    prevDepartmentKey,
    prevPersonKey,
    prevProject,
    projectDetailTab,
    route,
    settingsOpen,
  ]);

  const isProjectsRoute = route === 'projects';
  // Keep all /permissions tabs on the same ScreenShell scroll=false host so switching
  // between Tab 1 (full-bleed Bitable) and Tab 2/3 never unmounts/re-fetches PermissionsPage.
  const isFullBleedRoute =
    isProjectsRoute ||
    route === 'clients' ||
    route === 'activities' ||
    route === 'dept-table' ||
    route === 'people-table' ||
    route === 'pivot' ||
    route === 'permissions';

  const customRoute: CustomViewRouteId | null =
    route === 'projects' ||
    route === 'departments' ||
    route === 'dept-table' ||
    route === 'people-table' ||
    route === 'people-cost' ||
    route === 'manager-efficiency'
      ? route
      : null;

  const routeSavedViews = useMemo(
    () =>
      customRoute
        ? savedViews.filter((v) => v.route === customRoute)
        : [],
    [customRoute, savedViews],
  );

  const currentSavedViewId = customRoute ? activeSavedViewId(customRoute) : null;
  const activeSavedView = useMemo(
    () =>
      currentSavedViewId
        ? routeSavedViews.find((v) => v.id === currentSavedViewId) ?? null
        : null,
    [currentSavedViewId, routeSavedViews],
  );

  const rawHeaderTitle = useMemo(() => {
    if (isOverviewRoute) return t.topNav.overview;
    if (route === 'project-detail') {
      return activeProject?.name ?? selectedProjectContract ?? t.nav['project-detail'];
    }
    if (route === 'person-detail') {
      return activePerson?.displayName ?? selectedPersonKey ?? t.nav['person-detail'];
    }
    if (route === 'department-detail') {
      return (
        (locale === 'en' ? activeDepartment?.nameEn : activeDepartment?.nameZh) ??
        selectedDepartmentKey ??
        t.nav['department-detail']
      );
    }
    if (route === 'client-detail') {
      return activeClient?.clientName ?? selectedClientKey ?? t.nav['client-detail'];
    }
    if (isProjectsRoute) return t.topNav.projects;
    if (route === 'clients') return t.topNav.clients;
    if (route === 'activities') return t.topNav.activities;
    if (route === 'people-cost') {
      return locale === 'zh' ? '人员成本' : t.nav['people-cost'];
    }
    return t.nav[route];
  }, [
    activeClient,
    activeDepartment,
    activePerson,
    activeProject,
    isOverviewRoute,
    isProjectsRoute,
    locale,
    route,
    selectedClientKey,
    selectedDepartmentKey,
    selectedPersonKey,
    selectedProjectContract,
    t.nav,
    t.topNav.activities,
    t.topNav.clients,
    t.topNav.overview,
    t.topNav.projects,
  ]);

  const headerTitle = useMemo(() => {
    if (route === 'project-detail' || route === 'client-detail') {
      return maskProject(rawHeaderTitle);
    }
    if (route === 'person-detail') {
      return maskName(rawHeaderTitle);
    }
    return rawHeaderTitle;
  }, [maskName, maskProject, rawHeaderTitle, route]);

  const favoriteViewRoute: FavoriteViewRouteId | null = isFavoritableViewRoute(route)
    ? route
    : null;

  const headerViewFavorited = useMemo(() => {
    if (!favoriteViewRoute) return false;
    return isRouteUrlFavorited(currentRouteUrl);
  }, [currentRouteUrl, favoriteViewRoute, isRouteUrlFavorited]);

  const handleToggleHeaderViewFavorite = useCallback(() => {
    if (!favoriteViewRoute) return;
    const params = new URLSearchParams(locationSearch);
    const buParam = params.get('bu')?.trim();
    const buSuffix = buParam && buParam !== 'all' ? getDepartmentLabel(buParam) : '';
    const hasQuery = currentRouteUrl.includes('?');

    if (customRoute && activeSavedView) {
      toggleFavoriteView({
        id: !hasQuery ? `view:${activeSavedView.id}` : undefined,
        route: customRoute,
        routeUrl: currentRouteUrl,
        savedViewId: activeSavedView.id,
        labelZh: buSuffix ? `${activeSavedView.name} · ${buSuffix}` : activeSavedView.name,
        labelEn: buSuffix
          ? `${activeSavedView.nameEn ?? activeSavedView.name} · ${buSuffix}`
          : (activeSavedView.nameEn ?? activeSavedView.name),
        viewMode:
          activeSavedView.viewMode ??
          (customRoute === 'projects' ? projectsViewMode : undefined),
        quickFilter:
          activeSavedView.quickFilter ??
          (customRoute === 'projects' ? projectsQuickFilter : undefined),
      });
      return;
    }
    if (favoriteViewRoute === 'projects') {
      const modeLabels: Record<FavoriteViewMode, { zh: string; en: string }> = {
        table: { zh: '项目表格', en: 'Projects Table' },
        kanban: { zh: '项目看板', en: 'Projects Kanban' },
        timeline: { zh: '项目甘特图', en: 'Projects Gantt' },
        calendar: { zh: '项目日历', en: 'Projects Calendar' },
        list: { zh: '项目列表', en: 'Projects List' },
      };
      const label = modeLabels[projectsViewMode] ?? modeLabels.table;
      const isDefaultProjectsView =
        !hasQuery && projectsViewMode === 'table' && projectsQuickFilter === 'all';
      toggleFavoriteView({
        id: isDefaultProjectsView ? 'view:route:projects' : undefined,
        route: 'projects',
        routeUrl: currentRouteUrl,
        labelZh: label.zh,
        labelEn: label.en,
        viewMode: projectsViewMode,
        quickFilter: projectsQuickFilter,
      });
      return;
    }
    const meta = FAVORITABLE_VIEW_ROUTE_META[favoriteViewRoute];
    const tabParam = params.get('tab')?.trim();
    const tableParam = params.get('table')?.trim();
    const suffixParts = [buSuffix, tableParam, tabParam].filter(Boolean);
    const suffix = suffixParts.length > 0 ? ` · ${suffixParts.join(' / ')}` : '';
    toggleFavoriteView({
      id: !hasQuery ? `view:route:${favoriteViewRoute}` : undefined,
      route: favoriteViewRoute,
      routeUrl: currentRouteUrl,
      labelZh: `${meta.labelZh}${suffix}`,
      labelEn: `${meta.labelEn}${suffix}`,
    });
  }, [
    activeSavedView,
    currentRouteUrl,
    customRoute,
    favoriteViewRoute,
    getDepartmentLabel,
    locationSearch,
    projectsQuickFilter,
    projectsViewMode,
    toggleFavoriteView,
  ]);

  const showHeaderViewFavorite = favoriteViewRoute !== null;

  useEffect(() => {
    const canFavoriteDetail =
      (route === 'project-detail' && Boolean(activeProject)) ||
      (route === 'person-detail' && Boolean(activePerson)) ||
      (route === 'department-detail' && Boolean(activeDepartment)) ||
      (route === 'client-detail' && Boolean(activeClient));
    if (!showHeaderViewFavorite && !canFavoriteDetail) {
      return;
    }
    const onFavoriteKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) {
        return;
      }
      if (paletteOpen || settingsOpen || activeDrilldown) return;
      const target = event.target as HTMLElement | null;
      if (
        typeof target?.closest === 'function' &&
        target.closest('input, textarea, select, [contenteditable]')
      ) {
        return;
      }
      if (event.key.toLowerCase() !== 'f') return;

      if (route === 'project-detail' && activeProject) {
        event.preventDefault();
        toggleFavoriteProject({
          contractNo: activeProject.contractNo,
          name: activeProject.name,
          routeUrl: currentRouteUrl,
        });
      } else if (route === 'person-detail' && activePerson) {
        event.preventDefault();
        toggleFavoritePerson({
          key: activePerson.key,
          name: activePerson.displayName,
          routeUrl: currentRouteUrl,
        });
      } else if (route === 'department-detail' && activeDepartment) {
        event.preventDefault();
        toggleFavoriteDepartment({
          key: activeDepartment.key,
          name: activeDepartment.nameZh,
          nameEn: activeDepartment.nameEn,
          routeUrl: currentRouteUrl,
        });
      } else if (route === 'client-detail' && activeClient) {
        event.preventDefault();
        toggleFavoriteClient({
          key: activeClient.clientKey,
          name: activeClient.clientName,
          routeUrl: currentRouteUrl,
        });
      } else if (showHeaderViewFavorite) {
        event.preventDefault();
        handleToggleHeaderViewFavorite();
      }
    };
    window.addEventListener('keydown', onFavoriteKeyDown);
    return () => window.removeEventListener('keydown', onFavoriteKeyDown);
  }, [
    activeClient,
    activeDepartment,
    activeDrilldown,
    activePerson,
    activeProject,
    currentRouteUrl,
    handleToggleHeaderViewFavorite,
    paletteOpen,
    route,
    settingsOpen,
    showHeaderViewFavorite,
    toggleFavoriteClient,
    toggleFavoriteDepartment,
    toggleFavoritePerson,
    toggleFavoriteProject,
  ]);

  const projectFavorited = activeProject
    ? isRouteUrlFavorited(currentRouteUrl)
    : false;
  const personFavorited = activePerson
    ? isRouteUrlFavorited(currentRouteUrl)
    : false;
  const departmentFavorited = activeDepartment
    ? isRouteUrlFavorited(currentRouteUrl)
    : false;
  const clientFavorited = activeClient
    ? isRouteUrlFavorited(currentRouteUrl)
    : false;
  const getReturnRouteLabel = (ret: RouteId): string => {
    if (ret === 'departments') return t.topNav.departments;
    if (ret === 'projects') return t.topNav.projects;
    if (ret === 'clients') return t.topNav.clients;
    if (ret === 'activities') return t.topNav.activities;
    if (ret === 'dept-table') return t.nav['dept-table'];
    if (ret === 'people-table') return t.nav['people-table'];
    if (ret === 'people-cost') return locale === 'zh' ? '人员成本' : t.nav['people-cost'];
    return t.nav[ret];
  };
  const personParentLabel = getReturnRouteLabel(personDetailReturnRoute);
  const deptParentLabel = getReturnRouteLabel(departmentDetailReturnRoute);
  const clientParentLabel = t.topNav.clients;

  const customHeader = (
    <header
      className={styles.header}
      onPointerEnter={() => void prefetchWorkspacePages()}
      onTouchStart={() => void prefetchWorkspacePages()}
    >
      <div className={styles.headerRow}>
        <div className={styles.headerLeft}>
          <div className={styles.titleGroup}>
            <ScreenShellMenuButton />
            {route === 'project-detail' && (
              <>
                <button
                  type="button"
                  className={styles.detailBackBtn}
                  onClick={closeProjectDetail}
                  aria-label={t.detailActions.backToList}
                  title={t.detailActions.backToList}
                >
                  <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.crumbBtn}
                  onClick={closeProjectDetail}
                >
                  {t.topNav.projects}
                </button>
                <span className={styles.crumbSep} aria-hidden="true">
                  /
                </span>
              </>
            )}
            {route === 'person-detail' && (
              <>
                <button
                  type="button"
                  className={styles.detailBackBtn}
                  onClick={closePersonDetail}
                  aria-label={t.detailActions.backToList}
                  title={t.detailActions.backToList}
                >
                  <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.crumbBtn}
                  onClick={closePersonDetail}
                >
                  {personParentLabel}
                </button>
                <span className={styles.crumbSep} aria-hidden="true">
                  /
                </span>
              </>
            )}
            {route === 'department-detail' && (
              <>
                <button
                  type="button"
                  className={styles.detailBackBtn}
                  onClick={closeDepartmentDetail}
                  aria-label={t.detailActions.backToList}
                  title={t.detailActions.backToList}
                >
                  <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.crumbBtn}
                  onClick={closeDepartmentDetail}
                >
                  {deptParentLabel}
                </button>
                <span className={styles.crumbSep} aria-hidden="true">
                  /
                </span>
              </>
            )}
            {route === 'client-detail' && (
              <>
                <button
                  type="button"
                  className={styles.detailBackBtn}
                  data-testid="client-detail-back-btn"
                  onClick={closeClientDetail}
                  aria-label={t.detailActions.backToList}
                  title={t.detailActions.backToList}
                >
                  <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.crumbBtn}
                  data-testid="client-detail-parent-crumb"
                  onClick={closeClientDetail}
                >
                  {clientParentLabel}
                </button>
                <span className={styles.crumbSep} aria-hidden="true">
                  /
                </span>
              </>
            )}
            <h1 className={styles.title} title={maskTooltip(rawHeaderTitle)}>
              <TextMorph>{headerTitle}</TextMorph>
            </h1>
          </div>

          {isOverviewRoute && (
            <SegmentedControl
              className={styles.headerSeg}
              testId="overview-header-switcher"
              label={t.topNav.overview}
              value={route}
              onValueChange={(next) => navigate(next as RouteId)}
              options={(
                [
                  { value: 'overview-today', label: t.overviewTabs.today },
                  { value: 'overview-month', label: t.overviewTabs.month },
                  { value: 'overview', label: t.overviewTabs.fullYear },
                ] as const
              ).filter((tab) => isPageAllowed(tab.value, effectivePermissions))}
            />
          )}

          {route === 'permissions' && isConfirmedAdmin && (
            <SegmentedControl
              className={styles.headerSeg}
              testId="permissions-header-switcher"
              label={t.permissionsPage.title}
              value={permissionsTab}
              onValueChange={(next) => setPermissionsTab(next as PermissionsTabId)}
              options={PERMISSIONS_TABS.map((tab) => ({
                value: tab.id,
                label: t.permissionsPage.tabs[tab.labelKey],
                testId: tab.testId,
              }))}
            />
          )}

          {isOverviewRoute && customRoute && routeSavedViews.length >= 1 && (
            <span className={styles.headerDivider} aria-hidden="true" />
          )}

          {customRoute && routeSavedViews.length >= 1 && (
            <div
              className={styles.savedViewsBar}
              role="group"
              aria-label={t.filterBar.saveView}
            >
              <div
                className={styles.savedViewPill}
                data-active={currentSavedViewId === null ? 'true' : undefined}
              >
                <button
                  type="button"
                  className={styles.savedViewSelectBtn}
                  aria-pressed={currentSavedViewId === null}
                  onClick={() => selectSavedView(customRoute, null)}
                >
                  {t.filterBar.defaultView}
                </button>
              </div>
              {routeSavedViews.map((view) => {
                const active = currentSavedViewId === view.id;
                const viewLabel =
                  locale === 'en' && view.nameEn ? view.nameEn : view.name;
                return (
                  <div
                    key={view.id}
                    className={styles.savedViewPill}
                    data-active={active ? 'true' : undefined}
                  >
                    <button
                      type="button"
                      className={styles.savedViewSelectBtn}
                      aria-pressed={active}
                      onClick={() => selectSavedView(customRoute, view.id)}
                    >
                      {viewLabel}
                    </button>
                    {!view.builtIn && (
                      <button
                        type="button"
                        className={styles.savedViewDelete}
                        aria-label={`${t.filterBar.deleteView} · ${viewLabel}`}
                        title={t.filterBar.deleteView}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCustomView(view.id);
                        }}
                      >
                        <X size={11} strokeWidth={2} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className={styles.headerActions}>
          {showHeaderViewFavorite && (
            <Tooltip
              content={`${
                headerViewFavorited
                  ? t.favorites.removeView
                  : t.favorites.addView
              } (F)`}
              side="bottom"
            >
              <button
                type="button"
                className={styles.detailIconBtn}
                data-testid="header-view-favorite-btn"
                data-favorited={headerViewFavorited ? 'true' : undefined}
                aria-pressed={headerViewFavorited}
                aria-label={`${
                  headerViewFavorited
                    ? t.favorites.removeView
                    : t.favorites.addView
                } (F)`}
                onClick={handleToggleHeaderViewFavorite}
              >
                <Star
                  size={15}
                  strokeWidth={1.75}
                  fill={headerViewFavorited ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>
            </Tooltip>
          )}

          {route === 'project-detail' && activeProject && (
            <>
              <Tooltip content={`${t.detailActions.prevItem} (↑)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!prevProject}
                  onClick={() =>
                    prevProject &&
                    openProjectDetail(prevProject.contractNo, projectDetailTab)
                  }
                  aria-label={`${t.detailActions.prevItem} (↑)`}
                >
                  <ChevronUp size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              {projectIndex >= 0 && (
                <span className={styles.detailCounter}>
                  {`${projectIndex + 1}/${visibleEntities.visibleProjects.length}`}
                </span>
              )}
              <Tooltip content={`${t.detailActions.nextItem} (↓)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!nextProject}
                  onClick={() =>
                    nextProject &&
                    openProjectDetail(nextProject.contractNo, projectDetailTab)
                  }
                  aria-label={`${t.detailActions.nextItem} (↓)`}
                >
                  <ChevronDown size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip
                content={`${
                  projectFavorited
                    ? t.detailActions.unfavorite
                    : t.detailActions.favorite
                } (F)`}
                side="bottom"
              >
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  data-testid="header-project-favorite-btn"
                  data-favorited={projectFavorited ? 'true' : undefined}
                  aria-pressed={projectFavorited}
                  aria-label={`${
                    projectFavorited
                      ? t.detailActions.unfavorite
                      : t.detailActions.favorite
                  } (F)`}
                  onClick={() =>
                    toggleFavoriteProject({
                      contractNo: activeProject.contractNo,
                      name: activeProject.name,
                      routeUrl: currentRouteUrl,
                    })
                  }
                >
                  <Star
                    size={15}
                    strokeWidth={1.75}
                    fill={projectFavorited ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                </button>
              </Tooltip>
            </>
          )}

          {route === 'person-detail' && activePerson && (
            <>
              <Tooltip content={`${t.detailActions.prevItem} (↑)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!prevPersonKey}
                  onClick={() =>
                    prevPersonKey &&
                    openPersonDetail(prevPersonKey, personDetailReturnRoute)
                  }
                  aria-label={`${t.detailActions.prevItem} (↑)`}
                >
                  <ChevronUp size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              {personIndex >= 0 && (
                <span className={styles.detailCounter}>
                  {`${personIndex + 1}/${visibleEntities.visiblePersonKeys.length}`}
                </span>
              )}
              <Tooltip content={`${t.detailActions.nextItem} (↓)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!nextPersonKey}
                  onClick={() =>
                    nextPersonKey &&
                    openPersonDetail(nextPersonKey, personDetailReturnRoute)
                  }
                  aria-label={`${t.detailActions.nextItem} (↓)`}
                >
                  <ChevronDown size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip
                content={`${
                  personFavorited
                    ? t.detailActions.unfavorite
                    : t.detailActions.favorite
                } (F)`}
                side="bottom"
              >
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  data-testid="header-person-favorite-btn"
                  data-favorited={personFavorited ? 'true' : undefined}
                  aria-pressed={personFavorited}
                  aria-label={`${
                    personFavorited
                      ? t.detailActions.unfavorite
                      : t.detailActions.favorite
                  } (F)`}
                  onClick={() =>
                    toggleFavoritePerson({
                      key: activePerson.key,
                      name: activePerson.displayName,
                      routeUrl: currentRouteUrl,
                    })
                  }
                >
                  <Star
                    size={15}
                    strokeWidth={1.75}
                    fill={personFavorited ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                </button>
              </Tooltip>
            </>
          )}

          {route === 'department-detail' && activeDepartment && (
            <>
              <Tooltip content={`${t.detailActions.prevItem} (↑)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!prevDepartmentKey}
                  onClick={() =>
                    prevDepartmentKey &&
                    openDepartmentDetail(prevDepartmentKey, departmentDetailReturnRoute)
                  }
                  aria-label={`${t.detailActions.prevItem} (↑)`}
                >
                  <ChevronUp size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              {deptIndex >= 0 && (
                <span className={styles.detailCounter}>
                  {`${deptIndex + 1}/${visibleEntities.visibleDepartmentKeys.length}`}
                </span>
              )}
              <Tooltip content={`${t.detailActions.nextItem} (↓)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!nextDepartmentKey}
                  onClick={() =>
                    nextDepartmentKey &&
                    openDepartmentDetail(nextDepartmentKey, departmentDetailReturnRoute)
                  }
                  aria-label={`${t.detailActions.nextItem} (↓)`}
                >
                  <ChevronDown size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip
                content={`${
                  departmentFavorited
                    ? t.detailActions.unfavorite
                    : t.detailActions.favorite
                } (F)`}
                side="bottom"
              >
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  data-testid="header-department-favorite-btn"
                  data-favorited={departmentFavorited ? 'true' : undefined}
                  aria-pressed={departmentFavorited}
                  aria-label={`${
                    departmentFavorited
                      ? t.detailActions.unfavorite
                      : t.detailActions.favorite
                  } (F)`}
                  onClick={() =>
                    toggleFavoriteDepartment({
                      key: activeDepartment.key,
                      name: activeDepartment.nameZh,
                      nameEn: activeDepartment.nameEn,
                      routeUrl: currentRouteUrl,
                    })
                  }
                >
                  <Star
                    size={15}
                    strokeWidth={1.75}
                    fill={departmentFavorited ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                </button>
              </Tooltip>
            </>
          )}

          {route === 'client-detail' && activeClient && (
            <>
              <Tooltip content={`${t.detailActions.prevItem} (↑)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!prevClientKey}
                  onClick={() => prevClientKey && openClientDetail(prevClientKey)}
                  aria-label={`${t.detailActions.prevItem} (↑)`}
                >
                  <ChevronUp size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              {clientIndex >= 0 && (
                <span className={styles.detailCounter}>
                  {`${clientIndex + 1}/${visibleEntities.visibleClientKeys.length}`}
                </span>
              )}
              <Tooltip content={`${t.detailActions.nextItem} (↓)`} side="bottom">
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  disabled={!nextClientKey}
                  onClick={() => nextClientKey && openClientDetail(nextClientKey)}
                  aria-label={`${t.detailActions.nextItem} (↓)`}
                >
                  <ChevronDown size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip
                content={`${
                  clientFavorited
                    ? t.detailActions.unfavorite
                    : t.detailActions.favorite
                } (F)`}
                side="bottom"
              >
                <button
                  type="button"
                  className={styles.detailIconBtn}
                  data-testid="header-client-favorite-btn"
                  data-favorited={clientFavorited ? 'true' : undefined}
                  aria-pressed={clientFavorited}
                  aria-label={`${
                    clientFavorited
                      ? t.detailActions.unfavorite
                      : t.detailActions.favorite
                  } (F)`}
                  onClick={() =>
                    toggleFavoriteClient({
                      key: activeClient.clientKey,
                      name: activeClient.clientName,
                      routeUrl: currentRouteUrl,
                    })
                  }
                >
                  <Star
                    size={15}
                    strokeWidth={1.75}
                    fill={clientFavorited ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                </button>
              </Tooltip>
            </>
          )}

          <Tooltip
            content={`${privacyMask ? t.privacy.privacyMaskOn : t.privacy.privacyMaskLabel} (⌘⇧M)`}
            side="bottom"
          >
            <button
              type="button"
              className={styles.detailIconBtn}
              data-active={privacyMask ? 'true' : undefined}
              data-privacy-toggle=""
              aria-pressed={privacyMask}
              aria-label={`${privacyMask ? t.privacy.privacyMaskOn : t.privacy.privacyMaskLabel} (⌘⇧M)`}
              onClick={togglePrivacyMask}
            >
              {privacyMask ? (
                <EyeOff size={15} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Eye size={15} strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </Tooltip>

          {AI_FEATURES_ENABLED ? (
            !aiOpen && (
              <Tooltip content={`${t.app.aiTrigger} (⌘J)`} side="bottom">
                <button
                  type="button"
                  className={styles.aiTriggerBtn}
                  aria-label={`${t.app.aiTrigger} (⌘J)`}
                  onClick={() => setAiOpen(true)}
                >
                  <AiMascot
                    size={22}
                    status={aiStatus}
                    tone="ink"
                    followPointer="page"
                    companion={false}
                    decorative
                  />
                </button>
              </Tooltip>
            )
          ) : (
            <Tooltip
              content={locale === 'zh' ? 'AI 助手（暂未启用）' : 'AI Assistant (Disabled)'}
              side="bottom"
            >
              <span
                className={styles.disabledTooltipWrap}
                tabIndex={0}
              >
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  data-ai-disabled="true"
                  className={styles.aiTriggerBtn}
                  aria-label={locale === 'zh' ? 'AI 助手（暂未启用）' : 'AI Assistant (Disabled)'}
                >
                  <AiMascot
                    size={22}
                    status="idle"
                    tone="ink"
                    followPointer={false}
                    companion={false}
                    decorative
                  />
                </button>
              </span>
            </Tooltip>
          )}
        </div>
      </div>
    </header>
  );

  return (
    <div className={styles.shellRoot}>
      <ScreenShell
        aria-label={t.app.brandName}
        locale={locale}
        variant="inset"
        padding={isFullBleedRoute ? 'none' : undefined}
        scroll={!isFullBleedRoute}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        workspace={{
          name: t.app.brandName,
          mark: <NovaPulseLogo size={22} />,
        }}
        nav={topNavItems}
        sections={sidebarSections}
        activeId={activeNavId}
        onNavigate={handleShellNavigate}
        search={false}
        sidebarFooter={<SidebarFooter />}
        sidebarFooterCollapsed={<SidebarFooterCollapsed />}
        header={customHeader}
        rightPanel={
          AI_FEATURES_ENABLED
            ? {
                content: aiOpen ? (
                  <Suspense fallback={null}>
                    <AiAssistantPanel />
                  </Suspense>
                ) : null,
                label: t.app.aiTitle,
                open: aiOpen,
                onOpenChange: setAiOpen,
                toggle: false,
                sheetClose: false,
                resizable: true,
                defaultWidth: 380,
                minWidth: 320,
                maxWidth: 560,
              }
            : undefined
        }
      >
        <main
          className={styles.main}
          data-full-bleed={isFullBleedRoute ? 'true' : undefined}
        >
          {children}
        </main>
      </ScreenShell>

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal />
        </Suspense>
      )}

      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent
          title={t.app.searchPlaceholder}
          size="md"
          flush
          hideHeader
          overlayClassName={styles.searchDialogOverlay}
          contentClassName={styles.searchDialog}
        >
          {paletteOpen && (
            <Suspense fallback={null}>
              <CommandPalette
                items={commandItems}
                emptyQueryItems={curatedCommandItems}
                emptyQueryHint={
                  locale === 'zh'
                    ? '输入关键词搜索全部数据与快捷命令'
                    : 'Type to search across all workspace data and commands'
                }
                maxResultsPerGroup={6}
                maxResultsTotal={24}
                placeholder={t.app.searchPlaceholder}
                label={t.app.searchPlaceholder}
                autoFocus
                onSelect={handleCommandSelect}
                onClose={() => setPaletteOpen(false)}
              />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
