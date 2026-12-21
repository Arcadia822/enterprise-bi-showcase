import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  Globe,
  LogOut,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  SunMoon,
} from 'lucide-react';
import {
  AgentAccessDialog as ShellAgentAccessDialog,
  StatusPageMenuEntry,
  buildAgentAccessPrompt,
  resolveAgentOrigin,
} from '@local-bi/app-shell/shell';
import { Kbd } from '@local-bi/ui-kit/arc/kbd/kbd.tsx';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import { useWorkbench } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';
import { translations } from '../../i18n/translations.ts';
import type { Appearance } from '@local-bi/ui-kit/theme/factory-themes';
import { PersonaSwitcher } from './PersonaSwitcher.tsx';
import styles from './SidebarFooter.module.css';

export { buildAgentAccessPrompt, resolveAgentOrigin };

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'CW';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function AgentAccessDialog({
  open,
  onOpenChange,
  locale,
  origin,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  locale: 'zh' | 'en';
  origin?: string;
}) {
  return (
    <ShellAgentAccessDialog
      open={open}
      onOpenChange={onOpenChange}
      locale={locale}
      origin={origin}
      brandName="NovaPulse BI"
      supportsWriteScope
      copy={translations[locale].agentDialog}
    />
  );
}

export function SidebarFooterCollapsed() {
  const { openSettings, authUser, effectivePermissions, route, navigate } = useWorkbench();
  const { locale, t } = useI18n();
  const [agentOpen, setAgentOpen] = useState(false);
  const label = `${t.sidebarMenu.settings} (⌘,)`;
  const agentLabel =
    locale === 'zh' ? '使用我的 Agent 访问 NovaPulse BI' : 'Use my Agent with NovaPulse BI';
  const isConfirmedAdmin =
    Boolean(authUser?.roles.includes('platform_admin')) &&
    effectivePermissions.isAdmin === true;

  return (
    <div className={styles.collapsedWrap}>
      <button
        type="button"
        className={styles.gearBtn}
        onClick={() => setAgentOpen(true)}
        aria-label={agentLabel}
        title={agentLabel}
        data-agent-access-banner=""
      >
        <Bot size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {isConfirmedAdmin && (
        <button
          type="button"
          className={styles.permissionsCollapsedBtn}
          data-testid="sidebar-permissions-nav-collapsed"
          data-active={route === 'permissions' ? 'true' : undefined}
          aria-current={route === 'permissions' ? 'page' : undefined}
          aria-label={t.nav.permissions}
          title={t.nav.permissions}
          onClick={() => navigate('permissions')}
        >
          <ShieldCheck size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className={styles.gearBtn}
        onClick={() => openSettings('account')}
        aria-label={label}
        title={label}
        data-settings-open=""
      >
        <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <AgentAccessDialog
        open={agentOpen}
        onOpenChange={setAgentOpen}
        locale={locale}
      />
    </div>
  );
}

export function SidebarFooter() {
  const {
    currentUser,
    authUser,
    effectivePermissions,
    route,
    appearance,
    setAppearance,
    openSettings,
    logout,
    signingOut,
    navigate,
  } = useWorkbench();
  const { locale, setLocale, t, privacyMask, maskName, maskEmail } = useI18n();
  const isConfirmedAdmin =
    Boolean(authUser?.roles.includes('platform_admin')) &&
    effectivePermissions.isAdmin === true;

  const [menuOpen, setMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [currentUser.avatarUrl]);

  const rawName = locale === 'zh' ? currentUser.nameZh : currentUser.nameEn;
  const displayName = maskName(rawName);
  const displayEmail = currentUser.email ? maskEmail(currentUser.email) : '';
  const initials = privacyMask ? '•' : getInitials(currentUser.nameEn);
  const showAvatarImg = !privacyMask && Boolean(currentUser.avatarUrl) && !avatarError;
  const settingsAria = `${t.sidebarMenu.settings} (⌘,)`;

  const appearanceOptions: Array<{
    id: Appearance;
    label: string;
    icon: typeof Sun;
  }> = [
    { id: 'light', label: t.sidebarMenu.light, icon: Sun },
    { id: 'dark', label: t.sidebarMenu.dark, icon: Moon },
    { id: 'system', label: t.sidebarMenu.system, icon: Monitor },
  ];

  return (
    <div className={styles.footerStack}>
      <PersonaSwitcher />

      {isConfirmedAdmin && (
        <button
          type="button"
          className={styles.permissionsNavBtn}
          data-testid="sidebar-permissions-nav"
          data-active={route === 'permissions' ? 'true' : undefined}
          aria-current={route === 'permissions' ? 'page' : undefined}
          onClick={() => navigate('permissions')}
        >
          <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>{t.nav.permissions}</span>
        </button>
      )}

      <div className={styles.footerRow}>
      <Popover
        open={menuOpen}
        onOpenChange={(next) => {
          setMenuOpen(next);
          if (!next) setLangMenuOpen(false);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={styles.userTrigger}
            aria-label={displayEmail ? `${displayName} · ${displayEmail}` : displayName}
            data-user-menu=""
          >
            <span className={styles.avatarMark} aria-hidden="true">
              {showAvatarImg ? (
                <img
                  src={currentUser.avatarUrl}
                  alt=""
                  className={styles.avatarImg}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                />
              ) : (
                initials
              )}
            </span>
            <span className={styles.userName}>{displayName}</span>
          </button>
        </PopoverTrigger>

        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          className={styles.menuPopover}
        >
          <ScrollArea
            axis="vertical"
            overscroll="contain"
            className={styles.menuScroll}
            viewportClassName={styles.menuScrollViewport}
          >
            <button
              type="button"
              className={styles.menuHeaderBtn}
              onClick={() => {
                setMenuOpen(false);
                openSettings('account');
              }}
            >
              <span
                className={`${styles.avatarMark} ${styles.avatarMarkLg}`}
                aria-hidden="true"
              >
                {showAvatarImg ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt=""
                    className={styles.avatarImg}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  initials
                )}
              </span>
              <span className={styles.menuHeaderText}>
                <span className={styles.menuHeaderNameRow}>
                  <span className={styles.menuHeaderName}>{displayName}</span>
                </span>
                {displayEmail && (
                  <span className={styles.menuHeaderDetail}>
                    {displayEmail}
                  </span>
                )}
              </span>
            </button>

            <div className={styles.separator} role="separator" />

            <button
              type="button"
              className={styles.menuItem}
              onClick={() => {
                setMenuOpen(false);
                openSettings('account');
              }}
            >
              <Settings
                size={15}
                strokeWidth={1.75}
                className={styles.menuItemIcon}
                aria-hidden="true"
              />
              <span className={styles.menuItemLabel}>{t.sidebarMenu.settings}</span>
              <Kbd size="sm" keys="mod+," className={styles.menuKbd} />
            </button>

            <div className={styles.separator} role="separator" />

            <div className={styles.appearanceRow}>
              <span className={styles.appearanceLeft}>
                <SunMoon
                  size={15}
                  strokeWidth={1.75}
                  className={styles.menuItemIcon}
                  aria-hidden="true"
                />
                <span>{t.sidebarMenu.appearance}</span>
              </span>
              <div
                className={styles.iconSwitcher}
                role="radiogroup"
                aria-label={t.sidebarMenu.appearance}
              >
                {appearanceOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = appearance === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={opt.label}
                      title={opt.label}
                      className={styles.iconSwitchBtn}
                      data-active={active ? 'true' : undefined}
                      onClick={() => setAppearance(opt.id)}
                    >
                      <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>

            <Popover open={langMenuOpen} onOpenChange={setLangMenuOpen}>
              <PopoverTrigger asChild>
                <button type="button" className={styles.menuItem}>
                  <Globe
                    size={15}
                    strokeWidth={1.75}
                    className={styles.menuItemIcon}
                    aria-hidden="true"
                  />
                  <span className={styles.menuItemLabel}>
                    {t.sidebarMenu.language}
                  </span>
                  <span className={styles.menuItemHint}>
                    {locale === 'zh' ? '中文' : 'EN'}
                  </span>
                  <ChevronRight
                    size={14}
                    strokeWidth={1.75}
                    className={styles.menuChevron}
                    aria-hidden="true"
                  />
                </button>
              </PopoverTrigger>
              <PopoverContent
                side="right"
                align="start"
                sideOffset={6}
                className={styles.subMenuPopover}
              >
                <div
                  className={styles.subMenuList}
                  role="menu"
                  aria-label={t.sidebarMenu.language}
                >
                  {(
                    [
                      { value: 'zh', label: '简体中文' },
                      { value: 'en', label: 'English' },
                    ] as const
                  ).map((item) => {
                    const active = locale === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={styles.menuItem}
                        onClick={() => {
                          setLocale(item.value);
                          setLangMenuOpen(false);
                        }}
                      >
                        <span className={styles.menuItemLabel}>{item.label}</span>
                        {active && (
                          <Check
                            size={14}
                            strokeWidth={2}
                            className={styles.subMenuCheck}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>

            <div className={styles.separator} role="separator" />

            <a
              className={styles.menuItem}
              href="https://"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
            >
              <BookOpen
                size={15}
                strokeWidth={1.75}
                className={styles.menuItemIcon}
                aria-hidden="true"
              />
              <span className={styles.menuItemLabel}>{t.sidebarMenu.docs}</span>
              <ArrowUpRight
                size={14}
                strokeWidth={1.75}
                className={styles.menuChevron}
                aria-hidden="true"
              />
            </a>

            <StatusPageMenuEntry
              locale={locale}
              onOpenStatus={() => navigate('status')}
              onAfterSelect={() => setMenuOpen(false)}
            />

            <div className={styles.separator} role="separator" />

            <button
              type="button"
              className={`${styles.menuItem} ${styles.signOutItem}`}
              disabled={signingOut}
              onClick={() => {
                if (signingOut) return;
                setMenuOpen(false);
                logout();
              }}
            >
              <LogOut
                size={15}
                strokeWidth={1.75}
                className={styles.signOutIcon}
                aria-hidden="true"
              />
              <span className={styles.menuItemLabel}>
                {signingOut ? t.sidebarMenu.signingOut : t.login.signOut}
              </span>
            </button>
          </ScrollArea>
        </PopoverContent>
      </Popover>

      <button
        type="button"
        className={styles.gearBtn}
        onClick={() => openSettings('account')}
        aria-label={settingsAria}
        title={settingsAria}
        data-settings-open=""
      >
        <Settings size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>
      </div>
      <AgentAccessDialog
        open={agentOpen}
        onOpenChange={setAgentOpen}
        locale={locale}
      />
    </div>
  );
}
