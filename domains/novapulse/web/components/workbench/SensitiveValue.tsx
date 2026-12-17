import type { ReactNode } from 'react';
import { AnimatedCounter } from '@local-bi/ui-kit/arc/animated-counter/animated-counter.tsx';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { useOptionalWorkbench } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';
import { obfuscateNumber } from '../../lib/privacy-mask.ts';
import { optimizeFeishuAvatarUrl } from './AvatarUrl.ts';

export type SensitiveKind = 'money' | 'person' | 'project' | 'contract';

export function Sensitive({
  kind,
  className,
  title,
  children,
}: {
  kind: SensitiveKind;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const { privacyMask, maskTooltip } = useI18n();
  return (
    <span
      data-pii={privacyMask ? kind : undefined}
      className={className}
      title={title ? maskTooltip(title) : undefined}
    >
      {children}
    </span>
  );
}

export function Money({
  value,
  compact = true,
  signed = false,
  decimals = 0,
  animated = false,
  className,
}: {
  value: number;
  compact?: boolean;
  signed?: boolean;
  decimals?: number;
  animated?: boolean;
  className?: string;
}) {
  const { locale, privacyMask, formatCompactCurrency, formatCurrency } = useI18n();

  if (animated) {
    const sign = value < 0 ? '-' : signed && value > 0 ? '+' : '';
    const abs = Math.abs(value);
    let numVal = abs;
    let dec = 0;
    let suffix = '';
    if (locale === 'zh') {
      if (abs >= 1e8) {
        numVal = Number((abs / 1e8).toFixed(2));
        dec = 2;
        suffix = '亿';
      } else if (abs >= 1e4) {
        numVal = Number((abs / 1e4).toFixed(1));
        dec = 1;
        suffix = '万';
      } else {
        numVal = Math.round(abs);
      }
    } else if (abs >= 1e6) {
      numVal = Number((abs / 1e6).toFixed(2));
      dec = 2;
      suffix = 'M';
    } else if (abs >= 1e3) {
      numVal = Number((abs / 1e3).toFixed(1));
      dec = 1;
      suffix = 'k';
    } else {
      numVal = Math.round(abs);
    }

    const shownNum = privacyMask ? obfuscateNumber(numVal, dec) : numVal;
    return (
      <span data-pii={privacyMask ? 'money' : undefined} className={className}>
        <AnimatedCounter
          value={shownNum}
          decimals={dec}
          prefix={`${sign}¥`}
          suffix={suffix}
          animateOnView
        />
      </span>
    );
  }

  const text = compact
    ? formatCompactCurrency(value, { signed })
    : formatCurrency(value, { signed, decimals });

  return (
    <span data-pii={privacyMask ? 'money' : undefined} className={className}>
      {text}
    </span>
  );
}

export function PersonField({
  name,
  displayText,
  userId,
  showAvatar = true,
  avatarSize = 'sm',
  avatarClassName,
  className,
  fallback = '—',
}: {
  name: string | null | undefined;
  displayText?: string;
  userId?: string | null;
  showAvatar?: boolean;
  avatarSize?: 'sm' | 'md' | 'lg' | 'xl';
  avatarClassName?: string;
  className?: string;
  fallback?: string;
}) {
  const { privacyMask, maskName } = useI18n();
  const wb = useOptionalWorkbench();
  const rawName = name?.trim() ?? '';
  const raw = (displayText ?? name)?.trim() ?? '';
  if (!raw) {
    return <span className={className}>{fallback}</span>;
  }
  const shown = maskName(raw);
  if (!showAvatar) {
    return (
      <span data-pii={privacyMask ? 'person' : undefined} className={className}>
        {shown}
      </span>
    );
  }
  const resolved = wb?.resolveDirectoryUser({ userId, name: rawName || raw });
  const avatarSrc = optimizeFeishuAvatarUrl(
    resolved?.avatarUrl,
    avatarSize === 'xl' ? 240 : 72,
  );
  const compactAvatarStyle =
    avatarSize === 'sm' && !avatarClassName
      ? { width: 20, height: 20, fontSize: 10 }
      : undefined;
  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        minWidth: 0,
        maxWidth: '100%',
        verticalAlign: 'middle',
      }}
    >
      <Avatar
        name={rawName || raw}
        src={avatarSrc}
        masked={privacyMask}
        size={avatarSize}
        className={avatarClassName}
        style={compactAvatarStyle}
      />
      <span
        data-pii={privacyMask ? 'person' : undefined}
        style={{
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {shown}
      </span>
    </span>
  );
}

export function ProjectField({
  name,
  className,
  fallback = '—',
}: {
  name: string | null | undefined;
  className?: string;
  fallback?: string;
}) {
  const { privacyMask, maskProject } = useI18n();
  const shown = name ? maskProject(name) : fallback;
  return (
    <span data-pii={privacyMask && name ? 'project' : undefined} className={className}>
      {shown}
    </span>
  );
}

export function ContractField({
  code,
  className,
  fallback = '—',
}: {
  code: string | null | undefined;
  className?: string;
  fallback?: string;
}) {
  const { privacyMask, maskContract } = useI18n();
  const shown = code ? maskContract(code) : fallback;
  return (
    <span data-pii={privacyMask && code ? 'contract' : undefined} className={className}>
      {shown}
    </span>
  );
}
