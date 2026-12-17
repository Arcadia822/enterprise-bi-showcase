import { useMemo } from 'react';
import {
  AppSettingsModal,
  type SettingsShortcutGroup,
} from '@local-bi/app-shell/shell';
import { AI_FEATURES_ENABLED } from '../../config/feature-flags.ts';
import { useWorkbench } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'CW';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function SettingsModal() {
  const {
    settingsOpen,
    settingsSection,
    setSettingsSection,
    closeSettings,
    currentUser,
    isAuthenticated,
    apiBaseUrl,
    fetchProtected,
    fetchImpl,
    logout,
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
  } = useWorkbench();
  const { locale, setLocale, t, privacyMask, maskName, maskEmail } = useI18n();

  const rawDisplayName = locale === 'zh' ? currentUser.nameZh : currentUser.nameEn;
  const displayName = maskName(rawDisplayName);
  const displayEmail = currentUser.email ? maskEmail(currentUser.email) : '';
  const displayDept = locale === 'zh' ? currentUser.departmentZh : currentUser.departmentEn;
  const initials = privacyMask ? '•' : getInitials(currentUser.nameEn);

  const shortcutGroups = useMemo<readonly SettingsShortcutGroup[]>(
    () => [
      {
        id: 'global',
        heading: t.settingsModal.shortcuts.global,
        items: [
          {
            id: 'setting-shortcut-command',
            label: t.settingsModal.shortcuts.commandSearch,
            keys: 'mod+k',
            keywords: 'shortcut cmd k search 快捷键 搜索 命令',
          },
          ...(AI_FEATURES_ENABLED
            ? [
                {
                  id: 'setting-shortcut-ai',
                  label: t.settingsModal.shortcuts.toggleAi,
                  keys: 'mod+j',
                  keywords: 'shortcut cmd j ai assistant 快捷键 助手',
                },
              ]
            : []),
          {
            id: 'setting-shortcut-settings',
            label: t.settingsModal.shortcuts.openSettings,
            keys: 'mod+,',
            keywords: 'shortcut cmd comma settings 快捷键 设置',
          },
          {
            id: 'setting-shortcut-sidebar',
            label: t.settingsModal.shortcuts.toggleSidebar,
            keys: '[',
            keywords: 'shortcut sidebar bracket 快捷键 侧边栏',
          },
          {
            id: 'setting-shortcut-mask',
            label: t.settingsModal.rows.privacyMaskShortcut,
            keys: 'mod+shift+m',
            keywords: 'shortcut privacy mask hide 快捷键 打码 隐私',
          },
          {
            id: 'setting-shortcut-close',
            label: t.settingsModal.shortcuts.closeDialog,
            keys: 'esc',
            keywords: 'shortcut esc escape close 快捷键 关闭',
          },
        ],
      },
      {
        id: 'detail',
        heading: t.settingsModal.shortcuts.detail,
        items: [
          {
            id: 'setting-shortcut-prev',
            label: t.settingsModal.shortcuts.prevRecord,
            keys: 'up',
            keywords: 'shortcut detail prev up arrow 快捷键 上一项',
          },
          {
            id: 'setting-shortcut-next',
            label: t.settingsModal.shortcuts.nextRecord,
            keys: 'down',
            keywords: 'shortcut detail next down arrow 快捷键 下一项',
          },
          {
            id: 'setting-shortcut-fav',
            label: t.settingsModal.shortcuts.toggleFavorite,
            keys: 'f',
            keywords: 'shortcut detail favorite f 快捷键 收藏',
          },
        ],
      },
      ...(AI_FEATURES_ENABLED
        ? [
            {
              id: 'ai',
              heading: t.settingsModal.shortcuts.ai,
              items: [
                {
                  id: 'setting-shortcut-send',
                  label: t.settingsModal.shortcuts.sendMessage,
                  keys: 'enter',
                  keywords: 'shortcut ai send enter 快捷键 发送',
                },
                {
                  id: 'setting-shortcut-newline',
                  label: t.settingsModal.shortcuts.newLine,
                  keys: 'shift+enter',
                  keywords: 'shortcut ai shift enter newline 快捷键 换行',
                },
                {
                  id: 'setting-shortcut-stop',
                  label: t.settingsModal.shortcuts.stopReply,
                  keys: 'esc',
                  keywords: 'shortcut ai esc stop 快捷键 中断',
                },
              ],
            },
          ]
        : []),
    ],
    [t.settingsModal.rows.privacyMaskShortcut, t.settingsModal.shortcuts],
  );

  return (
    <AppSettingsModal
      open={settingsOpen}
      onClose={closeSettings}
      section={settingsSection}
      onSectionChange={setSettingsSection}
      locale={locale}
      onLocaleChange={setLocale}
      user={{
        displayName,
        email: displayEmail,
        department: displayDept,
        avatarUrl: currentUser.avatarUrl,
        initials,
      }}
      privacyMask={privacyMask}
      isAuthenticated={isAuthenticated}
      apiBaseUrl={apiBaseUrl}
      fetchProtected={fetchProtected}
      fetchImpl={fetchImpl}
      onLogout={logout}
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
      shortcutGroups={shortcutGroups}
      copy={{
        title: t.settingsModal.title,
        close: t.settingsModal.close,
        tabs: t.settingsModal.tabs,
        appearanceLabels: {
          system: t.sidebarMenu.system,
          light: t.sidebarMenu.light,
          dark: t.sidebarMenu.dark,
        },
        rows: t.settingsModal.rows,
        sessions: t.settingsModal.sessions,
      }}
    />
  );
}
