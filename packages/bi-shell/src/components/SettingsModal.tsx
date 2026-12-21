import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  Globe,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  Sun,
  User,
  X,
} from 'lucide-react';
import type {
  AccountSessionItem,
  AccountSessionRevokeRequest,
  AccountSessionRevokeResponse,
  AccountSessionsResponse,
  Locale,
} from '@local-bi/contracts';
import { Dialog, DialogClose, DialogContent } from '@local-bi/ui-kit/arc/dialog/dialog.tsx';
import { Kbd } from '@local-bi/ui-kit/arc/kbd/kbd.tsx';
import { LocalizedTimestamp } from '@local-bi/ui-kit/arc/localized-timestamp';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { SearchField } from '@local-bi/ui-kit/arc/search-field/search-field.tsx';
import { Switch } from '@local-bi/ui-kit/arc/switch/switch.tsx';
import {
  DARK_THEME_CATALOG,
  LIGHT_THEME_CATALOG,
  paletteLabel,
  type Appearance,
  type ContrastMode,
  type DarkPaletteId,
  type LightPaletteId,
} from '@local-bi/ui-kit/theme/factory-themes';
import {
  buildStandardTimezoneCatalog,
  filterTimezoneCatalog,
  formatStandardTimezoneLabel,
  type TimezonePreference,
} from '@local-bi/ui-kit/timezone';
import styles from './SettingsModal.module.css';

export type SettingsSectionId = 'general' | 'account' | 'appearance' | 'shortcuts';

const SECTION_ORDER: readonly SettingsSectionId[] = [
  'general',
  'account',
  'appearance',
  'shortcuts',
];
const HIGHLIGHT_MS = 1600;

export interface SettingsShortcutEntry {
  readonly id: string;
  readonly label: string;
  readonly keys: string;
  readonly keywords?: string;
}

export interface SettingsShortcutGroup {
  readonly id: string;
  readonly heading: string;
  readonly items: readonly SettingsShortcutEntry[];
}

export interface SettingsUserDisplay {
  readonly displayName: string;
  readonly email?: string;
  readonly department?: string;
  readonly avatarUrl?: string;
  readonly initials?: string;
}

export interface SettingsModalCopy {
  readonly title: string;
  readonly close: string;
  readonly tabs: {
    readonly general: string;
    readonly account: string;
    readonly appearance: string;
    readonly shortcuts: string;
  };
  readonly appearanceLabels: {
    readonly system: string;
    readonly light: string;
    readonly dark: string;
  };
  readonly rows: {
    readonly searchSettings: string;
    readonly searchSettingsPlaceholder: string;
    readonly noMatchingSettings: string;
    readonly searchResultsLabel: string;
    readonly timezone: string;
    readonly timezoneSearchPlaceholder: string;
    readonly timezoneNoResults: string;
    readonly userName: string;
    readonly userEmail: string;
    readonly userDepartment: string;
    readonly language: string;
    readonly interfaceTheme: string;
    readonly interfaceThemeDesc: string;
    readonly lightTheme: string;
    readonly lightThemeDesc: string;
    readonly darkTheme: string;
    readonly darkThemeDesc: string;
    readonly contrastMode: string;
    readonly contrastModeDesc: string;
    readonly reduceMotion: string;
    readonly reduceMotionDesc: string;
  };
  readonly sessions: {
    readonly browserHeading: string;
    readonly browserEmpty: string;
    readonly browserFallback: string;
    readonly mcpHeading: string;
    readonly mcpEmpty: string;
    readonly mcpFallback: string;
    readonly currentTag: string;
    readonly signedInSuffix: string;
    readonly authorizedSuffix: string;
    readonly signOutCurrent: string;
    readonly removeBrowser: string;
    readonly revokeMcp: string;
    readonly loading: string;
    readonly loadError: string;
    readonly revokeError: string;
  };
}

function buildDefaultSettingsCopy(locale: Locale): SettingsModalCopy {
  if (locale === 'zh') {
    return {
      title: '设置',
      close: '关闭设置',
      tabs: {
        general: '通用',
        account: '账号',
        appearance: '外观',
        shortcuts: '快捷键',
      },
      appearanceLabels: {
        system: '跟随系统',
        light: '浅色',
        dark: '深色',
      },
      rows: {
        searchSettings: '搜索设置',
        searchSettingsPlaceholder: '搜索设置项…',
        noMatchingSettings: '未找到匹配的设置项',
        searchResultsLabel: '搜索结果',
        timezone: '时区',
        timezoneSearchPlaceholder: '搜索城市、时区或 UTC 偏移…',
        timezoneNoResults: '未找到匹配的时区',
        userName: '姓名',
        userEmail: '邮箱',
        userDepartment: '部门',
        language: '界面语言',
        interfaceTheme: '界面主题',
        interfaceThemeDesc: '选择跟随系统、浅色或深色外观模式',
        lightTheme: '浅色主题',
        lightThemeDesc: '在浅色外观下使用的配色主题',
        darkTheme: '深色主题',
        darkThemeDesc: '在深色外观下使用的配色主题',
        contrastMode: '高对比',
        contrastModeDesc: '增强边界与文字对比度以便清晰阅读',
        reduceMotion: '减弱动态效果',
        reduceMotionDesc: '减少界面过渡与微动效',
      },
      sessions: {
        browserHeading: '已登录的浏览器',
        browserEmpty: '暂无其他已登录的浏览器会话',
        browserFallback: '浏览器',
        mcpHeading: '已授权的 AI 助手',
        mcpEmpty: '暂无已授权的 AI 助手会话',
        mcpFallback: 'AI 助手',
        currentTag: '当前设备',
        signedInSuffix: '登录',
        authorizedSuffix: '授权',
        signOutCurrent: '退出登录',
        removeBrowser: '移除',
        revokeMcp: '断开授权',
        loading: '正在加载会话列表…',
        loadError: '加载会话列表失败，请稍后重试',
        revokeError: '操作失败，请稍后重试',
      },
    };
  }
  return {
    title: 'Settings',
    close: 'Close settings',
    tabs: {
      general: 'General',
      account: 'Account',
      appearance: 'Appearance',
      shortcuts: 'Shortcuts',
    },
    appearanceLabels: {
      system: 'System',
      light: 'Light',
      dark: 'Dark',
    },
    rows: {
      searchSettings: 'Search settings',
      searchSettingsPlaceholder: 'Search settings…',
      noMatchingSettings: 'No matching settings',
      searchResultsLabel: 'Search results',
      timezone: 'Timezone',
      timezoneSearchPlaceholder: 'Search city, timezone, or UTC offset…',
      timezoneNoResults: 'No matching timezones',
      userName: 'Name',
      userEmail: 'Email',
      userDepartment: 'Department',
      language: 'Language',
      interfaceTheme: 'Interface theme',
      interfaceThemeDesc: 'Choose system, light, or dark appearance',
      lightTheme: 'Light theme',
      lightThemeDesc: 'Palette used when appearance is light',
      darkTheme: 'Dark theme',
      darkThemeDesc: 'Palette used when appearance is dark',
      contrastMode: 'High contrast',
      contrastModeDesc: 'Increase border and text contrast for legibility',
      reduceMotion: 'Reduce motion',
      reduceMotionDesc: 'Minimize interface transitions and animations',
    },
    sessions: {
      browserHeading: 'Signed-in browsers',
      browserEmpty: 'No active browser sessions',
      browserFallback: 'Browser',
      mcpHeading: 'Authorized AI assistants',
      mcpEmpty: 'No authorized AI assistant sessions',
      mcpFallback: 'AI Assistant',
      currentTag: 'Current',
      signedInSuffix: 'Signed in',
      authorizedSuffix: 'Authorized',
      signOutCurrent: 'Sign out',
      removeBrowser: 'Remove',
      revokeMcp: 'Revoke',
      loading: 'Loading sessions…',
      loadError: 'Failed to load sessions. Please try again.',
      revokeError: 'Failed to update session. Please try again.',
    },
  };
}

function buildDefaultShortcutGroups(
  locale: Locale,
  privacyMaskEnabled = false,
): readonly SettingsShortcutGroup[] {
  const isZh = locale === 'zh';
  const items: SettingsShortcutEntry[] = [
    {
      id: 'setting-shortcut-command',
      label: isZh ? '命令面板 / 快速搜索' : 'Command palette / search',
      keys: 'mod+k',
      keywords: 'shortcut cmd k search 快捷键 搜索 命令',
    },
    {
      id: 'setting-shortcut-settings',
      label: isZh ? '打开设置' : 'Open settings',
      keys: 'mod+,',
      keywords: 'shortcut cmd comma settings 快捷键 设置',
    },
    {
      id: 'setting-shortcut-sidebar',
      label: isZh ? '收起 / 展开侧边栏' : 'Toggle sidebar',
      keys: '[',
      keywords: 'shortcut sidebar bracket 快捷键 侧边栏',
    },
    ...(privacyMaskEnabled
      ? [
          {
            id: 'setting-shortcut-mask',
            label: isZh ? '隐私脱敏开关' : 'Toggle privacy mask',
            keys: 'mod+shift+m',
            keywords: 'shortcut privacy mask hide 快捷键 打码 隐私',
          },
        ]
      : []),
    {
      id: 'setting-shortcut-close',
      label: isZh ? '关闭弹窗 / 抽屉' : 'Close dialog',
      keys: 'esc',
      keywords: 'shortcut esc escape close 快捷键 关闭',
    },
  ];
  return [
    {
      id: 'global',
      heading: isZh ? '全局快捷键' : 'Global',
      items,
    },
  ];
}

interface SearchableSettingItem {
  id: string;
  section: SettingsSectionId;
  label: string;
  keywords?: string;
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(needle.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className={styles.highlightMark}>
        {text.slice(idx, idx + needle.length)}
      </mark>
      {text.slice(idx + needle.length)}
    </>
  );
}

function resolveApiUrl(path: string, apiBaseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!apiBaseUrl) {
    return normalizedPath;
  }
  const trimmed = apiBaseUrl.trim().replace(/\/+$/, '');
  return trimmed === '/' ? normalizedPath : `${trimmed}${normalizedPath}`;
}

function deriveInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

function ThemeCatalogDropdown<T extends string>({
  label,
  value,
  catalog,
  onSelect,
}: {
  label: string;
  value: T;
  catalog: ReadonlyArray<{ id: T; label: string; swatch: string }>;
  onSelect: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = catalog.find((entry) => entry.id === value) ?? catalog[0]!;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.dropdownTrigger}
          aria-label={label}
        >
          <span className={styles.dropdownTriggerInner}>
            <span
              className={styles.swatchDot}
              style={{ background: current.swatch }}
              aria-hidden="true"
            />
            <span className={styles.dropdownTriggerLabel}>
              {current.label}
            </span>
          </span>
          <ChevronDown
            size={14}
            strokeWidth={1.75}
            className={styles.dropdownChevron}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className={styles.dropdownPopover}
      >
        <ScrollArea axis="vertical" overscroll="contain" className={styles.dropdownScroll}>
          <div
            className={styles.dropdownList}
            role="listbox"
            aria-label={label}
          >
            {catalog.map((entry) => {
              const active = entry.id === value;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={styles.dropdownItem}
                  data-active={active ? 'true' : undefined}
                  onClick={() => {
                    onSelect(entry.id);
                    setOpen(false);
                  }}
                >
                  <span
                    className={styles.swatchDot}
                    style={{ background: entry.swatch }}
                    aria-hidden="true"
                  />
                  <span className={styles.dropdownItemText}>{entry.label}</span>
                  {active && (
                    <Check
                      size={13}
                      strokeWidth={2}
                      className={styles.dropdownCheck}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}

export interface AppSettingsModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly section: SettingsSectionId;
  readonly onSectionChange: (section: SettingsSectionId) => void;
  readonly locale: Locale;
  readonly onLocaleChange: (next: Locale) => void;
  readonly user: SettingsUserDisplay;
  readonly privacyMask?: boolean;
  readonly privacyMaskEnabled?: boolean;
  /** Enable AI assistant / MCP session section. Set false for zero-residue no-AI applications. Default true. */
  readonly aiEnabled?: boolean;
  readonly isAuthenticated: boolean;
  readonly apiBaseUrl?: string;
  readonly fetchProtected?: typeof fetch;
  readonly fetchImpl?: typeof fetch;
  readonly onLogout: () => void | Promise<void>;
  readonly appearance: Appearance;
  readonly onAppearanceChange: (next: Appearance) => void;
  readonly lightTheme: LightPaletteId;
  readonly onLightThemeChange: (next: LightPaletteId) => void;
  readonly darkTheme: DarkPaletteId;
  readonly onDarkThemeChange: (next: DarkPaletteId) => void;
  readonly contrast: ContrastMode;
  readonly onContrastChange: (next: ContrastMode) => void;
  readonly reduceMotion: boolean;
  readonly onReduceMotionChange: (next: boolean) => void;
  readonly resolvedTimezone: string;
  readonly onTimezoneChange: (next: TimezonePreference) => void;
  readonly shortcutGroups?: readonly SettingsShortcutGroup[];
  readonly copy?: SettingsModalCopy;
}

export function AppSettingsModal({
  open,
  onClose,
  section,
  onSectionChange,
  locale,
  onLocaleChange,
  user,
  privacyMask = false,
  privacyMaskEnabled = false,
  aiEnabled = true,
  isAuthenticated,
  apiBaseUrl,
  fetchProtected,
  fetchImpl,
  onLogout,
  appearance,
  onAppearanceChange,
  lightTheme,
  onLightThemeChange,
  darkTheme,
  onDarkThemeChange,
  contrast,
  onContrastChange,
  reduceMotion,
  onReduceMotionChange,
  resolvedTimezone,
  onTimezoneChange,
  shortcutGroups,
  copy,
}: AppSettingsModalProps) {
  const c = useMemo(() => copy ?? buildDefaultSettingsCopy(locale), [copy, locale]);
  const resolvedShortcuts = useMemo(
    () => shortcutGroups ?? buildDefaultShortcutGroups(locale, privacyMaskEnabled),
    [locale, privacyMaskEnabled, shortcutGroups],
  );

  const [query, setQuery] = useState('');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [langOpen, setLangOpen] = useState(false);
  const [interfaceOpen, setInterfaceOpen] = useState(false);
  const [timezoneOpen, setTimezoneOpen] = useState(false);
  const [timezoneQuery, setTimezoneQuery] = useState('');
  const [avatarError, setAvatarError] = useState(false);
  const [sessions, setSessions] = useState<readonly AccountSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsLoadError, setSessionsLoadError] = useState(false);
  const [sessionsRevokeErrorKind, setSessionsRevokeErrorKind] = useState<'browser' | 'mcp' | null>(null);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);

  useEffect(() => {
    setAvatarError(false);
  }, [user.avatarUrl]);

  const activeSection: SettingsSectionId =
    section === 'general'
      ? 'general'
      : section === 'appearance'
        ? 'appearance'
        : section === 'shortcuts'
          ? 'shortcuts'
          : 'account';

  useEffect(() => {
    if (!open) {
      setQuery('');
      setHighlightedId(null);
      setLangOpen(false);
      setInterfaceOpen(false);
      setTimezoneOpen(false);
      setTimezoneQuery('');
      setSessionsRevokeErrorKind(null);
    }
  }, [open]);

  const requestSessionsApi = useCallback(
    async (path: string, init: RequestInit): Promise<Response | null> => {
      if (typeof fetchProtected === 'function') {
        return fetchProtected(path, {
          ...init,
          credentials: 'include',
          cache: 'no-store',
        });
      }
      const activeFetch = fetchImpl ?? globalThis.fetch;
      if (typeof activeFetch !== 'function') {
        return null;
      }
      return activeFetch(resolveApiUrl(path, apiBaseUrl), {
        ...init,
        credentials: 'include',
        cache: 'no-store',
      });
    },
    [apiBaseUrl, fetchImpl, fetchProtected],
  );

  useEffect(() => {
    if (!open || activeSection !== 'account' || !isAuthenticated) {
      return;
    }
    let cancelled = false;
    setSessionsLoading(true);
    setSessionsLoadError(false);
    setSessionsRevokeErrorKind(null);
    void (async () => {
      try {
        const res = await requestSessionsApi('/api/auth/sessions', { method: 'GET' });
        if (cancelled) return;
        if (!res || !res.ok) {
          setSessionsLoadError(true);
          setSessionsLoading(false);
          return;
        }
        const payload = (await res.json()) as Partial<AccountSessionsResponse>;
        if (cancelled) return;
        if (payload && payload.ok === true && Array.isArray(payload.sessions)) {
          setSessions(payload.sessions);
        } else {
          setSessionsLoadError(true);
        }
      } catch {
        if (!cancelled) {
          setSessionsLoadError(true);
        }
      } finally {
        if (!cancelled) {
          setSessionsLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSection, isAuthenticated, open, requestSessionsApi]);

  const handleRevokeSession = useCallback(
    async (sessionId: string, kind: 'browser' | 'mcp') => {
      if (revokingSessionId) {
        return;
      }
      setRevokingSessionId(sessionId);
      setSessionsRevokeErrorKind(null);
      try {
        const body: AccountSessionRevokeRequest = { sessionId };
        const res = await requestSessionsApi('/api/auth/sessions/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res) {
          setSessionsRevokeErrorKind(kind);
          return;
        }
        if (res.status === 404) {
          setSessions((prev) => prev.filter((item) => item.sessionId !== sessionId));
          return;
        }
        if (!res.ok) {
          setSessionsRevokeErrorKind(kind);
          return;
        }
        const payload = (await res.json()) as Partial<AccountSessionRevokeResponse>;
        if (payload.ok !== true) {
          setSessionsRevokeErrorKind(kind);
          return;
        }
        if (payload.revokedCurrent) {
          onClose();
          void onLogout();
          return;
        }
        setSessions((prev) => prev.filter((item) => item.sessionId !== sessionId));
      } catch {
        setSessionsRevokeErrorKind(kind);
      } finally {
        setRevokingSessionId(null);
      }
    },
    [onClose, onLogout, requestSessionsApi, revokingSessionId],
  );

  useEffect(() => {
    if (!open || !highlightedId) return;
    const frame = requestAnimationFrame(() => {
      document
        .getElementById(highlightedId)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    const timer = setTimeout(() => setHighlightedId(null), HIGHLIGHT_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [activeSection, highlightedId, open]);

  const sectionMeta = useMemo(
    () => ({
      general: { label: c.tabs.general, icon: Globe },
      account: { label: c.tabs.account, icon: User },
      appearance: { label: c.tabs.appearance, icon: Palette },
      shortcuts: { label: c.tabs.shortcuts, icon: Keyboard },
    }),
    [c.tabs.account, c.tabs.appearance, c.tabs.general, c.tabs.shortcuts],
  );

  const searchableItems = useMemo<SearchableSettingItem[]>(
    () => [
      {
        id: 'setting-timezone',
        section: 'general',
        label: c.rows.timezone,
        keywords:
          'timezone time zone iana utc shanghai tokyo london new york los angeles singapore 时区 时间 通用 general',
      },
      {
        id: 'setting-display-name',
        section: 'account',
        label: c.rows.userName,
        keywords: 'display name user username 姓名 用户名 账户',
      },
      {
        id: 'setting-email',
        section: 'account',
        label: c.rows.userEmail,
        keywords: 'email mail 邮箱',
      },
      {
        id: 'setting-department',
        section: 'account',
        label: c.rows.userDepartment,
        keywords: 'department org 部门',
      },
      {
        id: 'setting-language',
        section: 'appearance',
        label: c.rows.language,
        keywords: 'language zh en 中文 英文 语言',
      },
      {
        id: 'setting-interface-theme',
        section: 'appearance',
        label: c.rows.interfaceTheme,
        keywords: 'interface theme system light dark 外观 界面主题',
      },
      {
        id: 'setting-light-theme',
        section: 'appearance',
        label: c.rows.lightTheme,
        keywords: 'light theme paper nord vscode solarized 浅色主题',
      },
      {
        id: 'setting-dark-theme',
        section: 'appearance',
        label: c.rows.darkTheme,
        keywords: 'dark theme midnight dracula tokyo tokyo-night 深色主题',
      },
      {
        id: 'setting-contrast',
        section: 'appearance',
        label: c.rows.contrastMode,
        keywords: 'contrast high contrast border 高对比 高对比度 对比度 边框',
      },
      {
        id: 'setting-reduce-motion',
        section: 'appearance',
        label: c.rows.reduceMotion,
        keywords: 'reduce motion animation animations 动画 减弱 减少动画',
      },
      ...resolvedShortcuts.flatMap((group) =>
        group.items.map((item) => ({
          id: item.id,
          section: 'shortcuts' as const,
          label: item.label,
          keywords: item.keywords,
        })),
      ),
    ],
    [c.rows, resolvedShortcuts],
  );

  const needle = query.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!needle) return [];
    return searchableItems.filter(
      (item) =>
        item.label.toLowerCase().includes(needle) ||
        (item.keywords?.toLowerCase().includes(needle) ?? false),
    );
  }, [needle, searchableItems]);

  const hitSections = useMemo(
    () => SECTION_ORDER.filter((sec) => hits.some((hit) => hit.section === sec)),
    [hits],
  );

  const initials = privacyMask ? '•' : (user.initials ?? deriveInitials(user.displayName));
  const showAvatarImg = !privacyMask && Boolean(user.avatarUrl) && !avatarError;

  const interfaceOptions: Array<{
    id: Appearance;
    label: string;
    icon: typeof Monitor;
  }> = [
    { id: 'system', label: c.appearanceLabels.system, icon: Monitor },
    { id: 'light', label: c.appearanceLabels.light, icon: Sun },
    { id: 'dark', label: c.appearanceLabels.dark, icon: Moon },
  ];

  const activeInterface =
    interfaceOptions.find((opt) => opt.id === appearance) ?? interfaceOptions[0]!;
  const ActiveInterfaceIcon = activeInterface.icon;

  const timezoneTriggerLabel = useMemo(
    () => formatStandardTimezoneLabel(resolvedTimezone, locale),
    [locale, resolvedTimezone],
  );
  const timezoneCatalog = useMemo(
    () => (timezoneOpen ? buildStandardTimezoneCatalog({ locale }) : []),
    [locale, timezoneOpen],
  );
  const filteredTimezones = useMemo(
    () => filterTimezoneCatalog(timezoneCatalog, timezoneQuery),
    [timezoneCatalog, timezoneQuery],
  );
  const browserSessions = useMemo(
    () => sessions.filter((item) => item.kind === 'browser'),
    [sessions],
  );
  const mcpSessions = useMemo(
    () => sessions.filter((item) => item.kind === 'mcp'),
    [sessions],
  );

  const renderSessionGroup = (options: {
    id: string;
    kind: 'browser' | 'mcp';
    sectionTestId: string;
    listTestId: string;
    heading: string;
    emptyText: string;
    items: readonly AccountSessionItem[];
  }) => {
    const { id, kind, sectionTestId, listTestId, heading, emptyText, items } = options;
    const Icon = kind === 'mcp' ? Bot : Monitor;
    const timestampSuffix =
      kind === 'mcp' ? c.sessions.authorizedSuffix : c.sessions.signedInSuffix;

    return (
      <section
        id={id}
        className={styles.groupSection}
        data-testid={sectionTestId}
        aria-label={heading}
      >
        <h3 className={styles.groupHeading}>{heading}</h3>
        <div className={styles.group} data-testid={listTestId}>
          {sessionsLoading && sessions.length === 0 ? (
            <div className={styles.sessionStatusRow}>{c.sessions.loading}</div>
          ) : sessionsLoadError && sessions.length === 0 ? (
            <div className={styles.sessionStatusRow}>{c.sessions.loadError}</div>
          ) : items.length === 0 ? (
            <div className={styles.sessionStatusRow} data-testid={`${sectionTestId}-empty`}>
              {emptyText}
            </div>
          ) : (
            items.map((item) => {
              const trimmedLabel = item.label.trim();
              const displayLabel =
                kind === 'browser' &&
                (!trimmedLabel || trimmedLabel === '浏览器' || trimmedLabel === 'Browser')
                  ? c.sessions.browserFallback
                  : kind === 'mcp' &&
                      (!trimmedLabel || trimmedLabel === 'AI 助手' || trimmedLabel === 'AI Assistant')
                    ? c.sessions.mcpFallback
                    : trimmedLabel;
              const actionLabel =
                kind === 'mcp'
                  ? c.sessions.revokeMcp
                  : item.isCurrent
                    ? c.sessions.signOutCurrent
                    : c.sessions.removeBrowser;
              const busy = revokingSessionId === item.sessionId;
              return (
                <div
                  key={item.sessionId}
                  className={styles.sessionRow}
                  data-testid="settings-session-row"
                  data-session-kind={item.kind}
                  data-session-current={item.isCurrent ? 'true' : undefined}
                >
                  <span className={styles.sessionIcon} aria-hidden="true">
                    <Icon size={15} strokeWidth={1.75} />
                  </span>
                  <div className={styles.sessionInfo}>
                    <div className={styles.sessionLabelRow}>
                      <span className={styles.sessionLabel}>{displayLabel}</span>
                      {kind === 'browser' && item.isCurrent && (
                        <span className={styles.sessionCurrentTag}>
                          {c.sessions.currentTag}
                        </span>
                      )}
                    </div>
                    <span className={styles.sessionTime}>
                      {locale === 'zh' ? (
                        <>
                          <LocalizedTimestamp
                            value={item.createdAt}
                            variant="short-datetime"
                            locale={locale}
                          />{' '}
                          {timestampSuffix}
                        </>
                      ) : (
                        <>
                          {timestampSuffix}{' '}
                          <LocalizedTimestamp
                            value={item.createdAt}
                            variant="short-datetime"
                            locale={locale}
                          />
                        </>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.sessionActionBtn}
                    data-testid="settings-session-revoke-btn"
                    disabled={revokingSessionId !== null}
                    aria-busy={busy || undefined}
                    onClick={() => {
                      void handleRevokeSession(item.sessionId, kind);
                    }}
                  >
                    {actionLabel}
                  </button>
                </div>
              );
            })
          )}
        </div>
        {sessionsRevokeErrorKind === kind && (
          <p className={styles.sessionError} role="alert">
            {c.sessions.revokeError}
          </p>
        )}
      </section>
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        title={c.title}
        description={c.title}
        size="xl"
        flush
        hideHeader
        closeLabel={c.close}
        contentClassName={styles.content}
        bodyClassName={styles.dialogBody}
      >
        <div className={styles.splitLayout} data-testid="settings-modal-layout">
          <aside className={styles.rail} aria-label={c.title}>
          <button
            type="button"
            className={styles.accountHeaderBtn}
            onClick={() => onSectionChange('account')}
          >
            <span className={styles.railAvatar} aria-hidden="true">
              {showAvatarImg ? (
                <img
                  src={user.avatarUrl}
                  alt=""
                  className={styles.railAvatarImg}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                />
              ) : (
                initials
              )}
            </span>
            <span className={styles.accountMeta}>
              <span className={styles.accountNameRow}>
                <span className={styles.accountName}>{user.displayName}</span>
              </span>
              {user.email && <span className={styles.accountSub}>{user.email}</span>}
            </span>
          </button>

          <div className={styles.railSearchWrap}>
            <SearchField
              label={c.rows.searchSettings}
              name="settings-filter"
              value={query}
              onValueChange={setQuery}
              placeholder={c.rows.searchSettingsPlaceholder}
              aria-label={c.rows.searchSettings}
            />
          </div>

          <ScrollArea
            axis="vertical"
            overscroll="contain"
            className={styles.railScroll}
            viewportClassName={styles.railScrollViewport}
          >
            {needle === '' ? (
              <nav className={styles.navList} aria-label={c.title}>
                {SECTION_ORDER.map((id) => {
                  const entry = sectionMeta[id];
                  const Icon = entry.icon;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={styles.navBtn}
                      data-active={activeSection === id ? 'true' : undefined}
                      onClick={() => onSectionChange(id)}
                    >
                      <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>{entry.label}</span>
                    </button>
                  );
                })}
              </nav>
            ) : hits.length === 0 ? (
              <p className={styles.noResults}>{c.rows.noMatchingSettings}</p>
            ) : (
              <nav className={styles.navList} aria-label={c.rows.searchResultsLabel}>
                {hitSections.map((secId) => {
                  const entry = sectionMeta[secId];
                  const Icon = entry.icon;
                  return (
                    <Fragment key={secId}>
                      <button
                        type="button"
                        className={styles.navBtn}
                        onClick={() => onSectionChange(secId)}
                      >
                        <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                        <span>{entry.label}</span>
                      </button>
                      {hits
                        .filter((hit) => hit.section === secId)
                        .map((hit) => (
                          <button
                            key={hit.id}
                            type="button"
                            className={styles.navBtn}
                            data-inset="true"
                            data-active={
                              highlightedId === hit.id && activeSection === hit.section
                                ? 'true'
                                : undefined
                            }
                            onClick={() => {
                              onSectionChange(hit.section);
                              setHighlightedId(hit.id);
                            }}
                          >
                            <HighlightMatch text={hit.label} query={query} />
                          </button>
                        ))}
                    </Fragment>
                  );
                })}
              </nav>
            )}
          </ScrollArea>
        </aside>

        <div className={styles.panel}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>{sectionMeta[activeSection].label}</h2>
            <DialogClose asChild>
              <button
                type="button"
                className={styles.closeBtn}
                onClick={onClose}
                aria-label={c.close}
              >
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </DialogClose>
          </div>

          <ScrollArea
            axis="vertical"
            overscroll="contain"
            className={styles.panelScroll}
            viewportClassName={styles.panelBody}
          >
            {activeSection === 'general' && (
              <div className={styles.group}>
                <div
                  id="setting-timezone"
                  data-testid="setting-timezone"
                  className={styles.row}
                  data-highlighted={highlightedId === 'setting-timezone' ? 'true' : undefined}
                >
                  <div className={styles.rowCopy}>
                    <p className={styles.rowLabel}>{c.rows.timezone}</p>
                  </div>
                  <Popover
                    open={timezoneOpen}
                    onOpenChange={(next) => {
                      setTimezoneOpen(next);
                      if (!next) setTimezoneQuery('');
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={`${styles.dropdownTrigger} ${styles.timezoneTrigger}`}
                        data-testid="settings-timezone-trigger"
                        aria-label={c.rows.timezone}
                      >
                        <span className={`${styles.dropdownTriggerLabel} ${styles.timezoneLabelText}`}>
                          {timezoneTriggerLabel}
                        </span>
                        <ChevronDown
                          size={14}
                          strokeWidth={1.75}
                          className={styles.dropdownChevron}
                          aria-hidden="true"
                        />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      sideOffset={6}
                      className={`${styles.dropdownPopover} ${styles.timezonePopover}`}
                    >
                      <div className={styles.timezoneSearchWrap}>
                        <SearchField
                          label={c.rows.timezone}
                          name="settings-timezone-filter"
                          value={timezoneQuery}
                          onValueChange={setTimezoneQuery}
                          placeholder={c.rows.timezoneSearchPlaceholder}
                          aria-label={c.rows.timezoneSearchPlaceholder}
                          data-testid="settings-timezone-search"
                        />
                      </div>
                      <ScrollArea axis="vertical" overscroll="contain" className={styles.dropdownScroll}>
                        {filteredTimezones.length === 0 ? (
                          <div
                            className={styles.timezoneEmpty}
                            data-testid="settings-timezone-empty"
                          >
                            {c.rows.timezoneNoResults}
                          </div>
                        ) : (
                          <div
                            className={styles.dropdownList}
                            role="listbox"
                            aria-label={c.rows.timezone}
                          >
                            {filteredTimezones.map((opt) => {
                              const active = resolvedTimezone === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  className={styles.dropdownItem}
                                  data-testid={`timezone-option-${opt.id}`}
                                  data-active={active ? 'true' : undefined}
                                  onClick={() => {
                                    onTimezoneChange(opt.id);
                                    setTimezoneOpen(false);
                                    setTimezoneQuery('');
                                  }}
                                >
                                  <span
                                    className={`${styles.dropdownItemText} ${styles.timezoneLabelText}`}
                                  >
                                    {opt.label}
                                  </span>
                                  {active && (
                                    <Check
                                      size={13}
                                      strokeWidth={2}
                                      className={styles.dropdownCheck}
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </ScrollArea>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            )}

            {activeSection === 'account' && (
              <>
                <div className={styles.group}>
                  <div
                    id="setting-display-name"
                    className={styles.row}
                    data-highlighted={highlightedId === 'setting-display-name' ? 'true' : undefined}
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.userName}</p>
                    </div>
                    <span className={styles.readValueRow}>
                      <span className={styles.readValue}>{user.displayName}</span>
                    </span>
                  </div>

                  <div
                    id="setting-email"
                    className={styles.row}
                    data-highlighted={highlightedId === 'setting-email' ? 'true' : undefined}
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.userEmail}</p>
                    </div>
                    <span className={styles.readValue}>{user.email || '—'}</span>
                  </div>

                  <div
                    id="setting-department"
                    className={styles.row}
                    data-highlighted={highlightedId === 'setting-department' ? 'true' : undefined}
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.userDepartment}</p>
                    </div>
                    <span className={styles.readValue}>{user.department || '—'}</span>
                  </div>
                </div>

                {isAuthenticated && (
                  <>
                    {renderSessionGroup({
                      id: 'setting-browser-sessions',
                      kind: 'browser',
                      sectionTestId: 'settings-browser-sessions-section',
                      listTestId: 'settings-browser-sessions-list',
                      heading: c.sessions.browserHeading,
                      emptyText: c.sessions.browserEmpty,
                      items: browserSessions,
                    })}
                    {aiEnabled
                      ? renderSessionGroup({
                          id: 'setting-mcp-sessions',
                          kind: 'mcp',
                          sectionTestId: 'settings-mcp-sessions-section',
                          listTestId: 'settings-mcp-sessions-list',
                          heading: c.sessions.mcpHeading,
                          emptyText: c.sessions.mcpEmpty,
                          items: mcpSessions,
                        })
                      : null}
                  </>
                )}
              </>
            )}

            {activeSection === 'appearance' && (
              <>
                <div className={styles.group}>
                  <div
                    id="setting-language"
                    className={styles.row}
                    data-highlighted={highlightedId === 'setting-language' ? 'true' : undefined}
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.language}</p>
                    </div>
                    <Popover open={langOpen} onOpenChange={setLangOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className={styles.dropdownTrigger}
                          aria-label={c.rows.language}
                        >
                          <span className={styles.dropdownTriggerLabel}>
                            {locale === 'zh' ? '简体中文' : 'English'}
                          </span>
                          <ChevronDown
                            size={14}
                            strokeWidth={1.75}
                            className={styles.dropdownChevron}
                            aria-hidden="true"
                          />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        sideOffset={6}
                        className={styles.dropdownPopover}
                      >
                        <div
                          className={styles.dropdownList}
                          role="listbox"
                          aria-label={c.rows.language}
                        >
                          {(
                            [
                              { value: 'zh', label: '简体中文' },
                              { value: 'en', label: 'English' },
                            ] as const
                          ).map((opt) => {
                            const active = locale === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="option"
                                aria-selected={active}
                                className={styles.dropdownItem}
                                data-active={active ? 'true' : undefined}
                                onClick={() => {
                                  onLocaleChange(opt.value);
                                  setLangOpen(false);
                                }}
                              >
                                <span className={styles.dropdownItemText}>{opt.label}</span>
                                {active && (
                                  <Check
                                    size={13}
                                    strokeWidth={2}
                                    className={styles.dropdownCheck}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                <div className={styles.group}>
                  <div
                    id="setting-interface-theme"
                    className={styles.row}
                    data-highlighted={
                      highlightedId === 'setting-interface-theme' ? 'true' : undefined
                    }
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.interfaceTheme}</p>
                      <p className={styles.rowDesc}>{c.rows.interfaceThemeDesc}</p>
                    </div>
                    <Popover open={interfaceOpen} onOpenChange={setInterfaceOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className={styles.dropdownTrigger}
                          aria-label={c.rows.interfaceTheme}
                        >
                          <span className={styles.dropdownTriggerInner}>
                            <ActiveInterfaceIcon
                              size={14}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span className={styles.dropdownTriggerLabel}>
                              {activeInterface.label}
                            </span>
                          </span>
                          <ChevronDown
                            size={14}
                            strokeWidth={1.75}
                            className={styles.dropdownChevron}
                            aria-hidden="true"
                          />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        sideOffset={6}
                        className={styles.dropdownPopover}
                      >
                        <div
                          className={styles.dropdownList}
                          role="listbox"
                          aria-label={c.rows.interfaceTheme}
                        >
                          {interfaceOptions.map((opt) => {
                            const Icon = opt.icon;
                            const active = appearance === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="option"
                                aria-selected={active}
                                className={styles.dropdownItem}
                                data-active={active ? 'true' : undefined}
                                onClick={() => {
                                  onAppearanceChange(opt.id);
                                  setInterfaceOpen(false);
                                }}
                              >
                                <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                                <span className={styles.dropdownItemText}>{opt.label}</span>
                                {active && (
                                  <Check
                                    size={13}
                                    strokeWidth={2}
                                    className={styles.dropdownCheck}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  <div
                    id="setting-light-theme"
                    className={styles.row}
                    data-highlighted={highlightedId === 'setting-light-theme' ? 'true' : undefined}
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.lightTheme}</p>
                      <p className={styles.rowDesc}>{c.rows.lightThemeDesc}</p>
                    </div>
                    <ThemeCatalogDropdown<LightPaletteId>
                      label={`${c.rows.lightTheme} (${paletteLabel(lightTheme)})`}
                      value={lightTheme}
                      catalog={LIGHT_THEME_CATALOG}
                      onSelect={onLightThemeChange}
                    />
                  </div>

                  <div
                    id="setting-dark-theme"
                    className={styles.row}
                    data-highlighted={highlightedId === 'setting-dark-theme' ? 'true' : undefined}
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.darkTheme}</p>
                      <p className={styles.rowDesc}>{c.rows.darkThemeDesc}</p>
                    </div>
                    <ThemeCatalogDropdown<DarkPaletteId>
                      label={`${c.rows.darkTheme} (${paletteLabel(darkTheme)})`}
                      value={darkTheme}
                      catalog={DARK_THEME_CATALOG}
                      onSelect={onDarkThemeChange}
                    />
                  </div>

                  <div
                    id="setting-contrast"
                    className={styles.row}
                    data-highlighted={highlightedId === 'setting-contrast' ? 'true' : undefined}
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.contrastMode}</p>
                      <p className={styles.rowDesc}>{c.rows.contrastModeDesc}</p>
                    </div>
                    <Switch
                      checked={contrast === 'high'}
                      onCheckedChange={(checked) => onContrastChange(checked ? 'high' : 'default')}
                      aria-label={c.rows.contrastMode}
                    />
                  </div>

                  <div
                    id="setting-reduce-motion"
                    className={styles.row}
                    data-highlighted={
                      highlightedId === 'setting-reduce-motion' ? 'true' : undefined
                    }
                  >
                    <div className={styles.rowCopy}>
                      <p className={styles.rowLabel}>{c.rows.reduceMotion}</p>
                      <p className={styles.rowDesc}>{c.rows.reduceMotionDesc}</p>
                    </div>
                    <Switch
                      checked={reduceMotion}
                      onCheckedChange={onReduceMotionChange}
                      aria-label={c.rows.reduceMotion}
                    />
                  </div>
                </div>
              </>
            )}

            {activeSection === 'shortcuts' && (
              <>
                {resolvedShortcuts.map((group) => (
                  <div key={group.id} className={styles.groupSection}>
                    <h3 className={styles.groupHeading}>{group.heading}</h3>
                    <div className={styles.group}>
                      {group.items.map((item) => (
                        <div
                          key={item.id}
                          id={item.id}
                          className={styles.row}
                          data-highlighted={highlightedId === item.id ? 'true' : undefined}
                        >
                          <div className={styles.rowCopy}>
                            <p className={styles.rowLabel}>{item.label}</p>
                          </div>
                          <Kbd size="sm" keys={item.keys} />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </ScrollArea>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export { AppSettingsModal as SettingsModal };
export default AppSettingsModal;
