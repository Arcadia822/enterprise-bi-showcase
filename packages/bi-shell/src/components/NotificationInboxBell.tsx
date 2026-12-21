import { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import type {
  DomainShellNotificationsConfig,
  Locale,
  ShellNotificationItem,
} from '@local-bi/contracts';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import styles from './NotificationInboxBell.module.css';

export interface NotificationInboxBellProps {
  readonly notifications?: DomainShellNotificationsConfig | null;
  readonly locale: Locale;
  readonly onNavigate?: (routeOrPath: string) => void;
}

function resolveSafeNotificationHref(rawHref: string | undefined): {
  readonly kind: 'relative' | 'external';
  readonly url: string;
} | null {
  if (!rawHref || typeof rawHref !== 'string') return null;
  const trimmed = rawHref.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { kind: 'relative', url: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { kind: 'external', url: parsed.toString() };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Lightweight optional In-App Notification / Todo Inbox Bell SPI rendered in AppShell header.
 * Renders nothing when `notifications` is omitted or null.
 */
export function NotificationInboxBell({
  notifications,
  locale,
  onNavigate,
}: NotificationInboxBellProps) {
  const [open, setOpen] = useState(false);

  if (!notifications) {
    return null;
  }

  const isZh = locale === 'zh';
  const items = notifications.items ?? [];
  const computedUnread =
    typeof notifications.unreadCount === 'number'
      ? Math.max(0, notifications.unreadCount)
      : items.filter((item) => item.read !== true).length;
  const badgeText = computedUnread > 99 ? '99+' : String(computedUnread);
  const bellLabel = isZh
    ? computedUnread > 0
      ? `消息通知（${computedUnread} 条未读）`
      : '消息通知'
    : computedUnread > 0
      ? `Notifications (${computedUnread} unread)`
      : 'Notifications';
  const emptyText =
    notifications.emptyLabel?.[locale] ?? (isZh ? '暂无通知消息' : 'No notifications');
  const viewAllText =
    notifications.viewAllLabel?.[locale] ?? (isZh ? '查看全部' : 'View all');

  const handleSelectItem = (item: ShellNotificationItem) => {
    setOpen(false);
    if (notifications.onSelectNotification) {
      notifications.onSelectNotification(item);
      return;
    }
    if (item.route && onNavigate) {
      onNavigate(item.route);
      return;
    }
    const safeHref = resolveSafeNotificationHref(item.href);
    if (safeHref?.kind === 'relative' && onNavigate) {
      onNavigate(safeHref.url);
    } else if (safeHref?.kind === 'external' && typeof window !== 'undefined') {
      window.open(safeHref.url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.bellBtn}
          aria-label={bellLabel}
          title={bellLabel}
          data-testid="shell-notification-bell"
          data-has-unread={computedUnread > 0 ? 'true' : undefined}
        >
          <Bell size={15} strokeWidth={1.75} aria-hidden="true" />
          {computedUnread > 0 ? (
            <span
              className={styles.unreadBadge}
              data-testid="shell-notification-unread-badge"
              aria-hidden="true"
            >
              {badgeText}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className={styles.popover}
        data-testid="shell-notification-popover"
      >
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.title}>{isZh ? '通知中心' : 'Notifications'}</span>
            {computedUnread > 0 ? (
              <span className={styles.headerCount}>{computedUnread}</span>
            ) : null}
          </div>
          {notifications.onMarkAllRead && computedUnread > 0 ? (
            <button
              type="button"
              className={styles.markAllBtn}
              data-testid="shell-notification-mark-all-read"
              onClick={() => {
                void notifications.onMarkAllRead?.();
              }}
            >
              <CheckCheck size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>{isZh ? '全部已读' : 'Mark all read'}</span>
            </button>
          ) : null}
        </div>

        <ScrollArea axis="vertical" overscroll="contain" className={styles.listScroll}>
          {notifications.loading && items.length === 0 ? (
            <div className={styles.emptyState} role="status">
              {isZh ? '正在加载通知…' : 'Loading notifications…'}
            </div>
          ) : items.length === 0 ? (
            <div className={styles.emptyState} data-testid="shell-notification-empty">
              {emptyText}
            </div>
          ) : (
            <div className={styles.list} role="list">
              {items.map((item) => {
                const unread = item.read !== true;
                return (
                  <div key={item.id} role="listitem" className={styles.listItem}>
                    <button
                      type="button"
                      className={styles.item}
                      data-unread={unread ? 'true' : undefined}
                      data-tone={item.tone ?? 'info'}
                      data-testid={`shell-notification-item-${item.id}`}
                      onClick={() => handleSelectItem(item)}
                    >
                      <span
                        className={styles.itemDot}
                        data-visible={unread ? 'true' : 'false'}
                        data-tone={item.tone ?? 'info'}
                        aria-hidden="true"
                      />
                      <span className={styles.itemBody}>
                        <span className={styles.itemTitleRow}>
                          <span className={styles.itemTitle}>{item.title}</span>
                          {item.timestamp ? (
                            <span className={styles.itemTime}>{item.timestamp}</span>
                          ) : null}
                        </span>
                        {item.category ? (
                          <span
                            className={styles.itemCategory}
                            data-testid={`shell-notification-category-${item.id}`}
                          >
                            {item.category}
                          </span>
                        ) : null}
                        {item.description ? (
                          <span className={styles.itemDesc}>{item.description}</span>
                        ) : null}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>

        {notifications.onViewAll ? (
          <div className={styles.footer}>
            <button
              type="button"
              className={styles.viewAllBtn}
              data-testid="shell-notification-view-all"
              onClick={() => {
                setOpen(false);
                notifications.onViewAll?.();
              }}
            >
              {viewAllText}
            </button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export default NotificationInboxBell;
