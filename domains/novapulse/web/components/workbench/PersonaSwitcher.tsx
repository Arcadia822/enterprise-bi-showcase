import { useState } from 'react';
import { Check, ChevronDown, RotateCcw, Users } from 'lucide-react';
import { clearPermissionsSwrCache } from '@local-bi/app-shell/permissions';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { useWorkbench } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';
import {
  SHOWCASE_PERSONAS,
  getShowcaseSandboxEngine,
} from '../../showcase/sandbox-store.ts';
import styles from './PersonaSwitcher.module.css';

export function PersonaSwitcher({
  compact = false,
}: {
  readonly compact?: boolean;
}) {
  const { authUser, route, retryAuthProviders, navigate } = useWorkbench();
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  const isZh = locale === 'zh';

  const activeUserId = authUser?.userId ?? 'np_u01';
  const activePersona =
    SHOWCASE_PERSONAS.find((p) => p.userId === activeUserId) ?? SHOWCASE_PERSONAS[0]!;

  const handleSelectPersona = (personaId: string) => {
    setOpen(false);
    if (personaId === activeUserId) return;
    const engine = getShowcaseSandboxEngine();
    engine.switchPersona(personaId);
    clearPermissionsSwrCache();
    retryAuthProviders();
    if (route === 'permissions' && personaId !== 'np_u01') {
      navigate('overview-today');
    }
  };

  const handleResetDemo = () => {
    setOpen(false);
    const engine = getShowcaseSandboxEngine();
    engine.resetDemoSandbox();
    clearPermissionsSwrCache();
    retryAuthProviders();
    navigate('overview-today');
  };

  const activeLabel = isZh
    ? `${activePersona.badgeZh} · ${activePersona.nameZh}`
    : `${activePersona.badgeEn} · ${activePersona.nameEn}`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {compact ? (
          <button
            type="button"
            className={styles.triggerCompact}
            data-testid="header-persona-switcher"
            aria-label={isZh ? '切换演示角色' : 'Switch demo persona'}
          >
            <span
              className={`${styles.statusDot} ${activePersona.isAdmin ? '' : styles.statusDotScoped}`}
              aria-hidden="true"
            />
            <span>{activeLabel}</span>
            <ChevronDown size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className={styles.triggerCard}
            data-testid="sidebar-persona-switcher"
            aria-label={isZh ? '一键切换演示身份' : 'Switch demo persona'}
          >
            <span className={styles.triggerCardText}>
              <span className={styles.triggerCardTitle}>{activeLabel}</span>
              <span className={styles.triggerCardSub}>
                {isZh ? '点击一键切换 5 种权限视角' : 'Switch 5 live RBAC/RLS personas'}
              </span>
            </span>
            <Users size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </PopoverTrigger>

      <PopoverContent
        side={compact ? 'bottom' : 'top'}
        align={compact ? 'end' : 'start'}
        sideOffset={8}
        className={styles.popover}
        data-testid="persona-switcher-popover"
      >
        <div className={styles.popoverHeader}>
          <span className={styles.popoverTitle}>
            {isZh ? 'V3 权限沙盒 · 切换身份' : 'V3 Sandbox · Switch Persona'}
          </span>
          <span className={styles.popoverHint}>
            {isZh ? '实时生效' : 'Live RLS'}
          </span>
        </div>

        <div className={styles.personaList} role="menu">
          {SHOWCASE_PERSONAS.map((persona) => {
            const isActive = persona.userId === activeUserId;
            return (
              <button
                key={persona.personaId}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                data-active={isActive ? 'true' : undefined}
                data-testid={`persona-option-${persona.personaId}`}
                className={styles.personaItem}
                onClick={() => handleSelectPersona(persona.personaId)}
              >
                <div className={styles.personaInfo}>
                  <div className={styles.personaNameRow}>
                    <span className={styles.personaName}>
                      {isZh ? persona.nameZh : persona.nameEn}
                    </span>
                    <span
                      className={`${styles.personaBadge} ${
                        persona.isAdmin ? styles.personaBadgeAdmin : ''
                      }`}
                    >
                      {isZh ? persona.badgeZh : persona.badgeEn}
                    </span>
                  </div>
                  <span className={styles.personaDesc}>
                    {isZh ? persona.descZh : persona.descEn}
                  </span>
                </div>
                {isActive && (
                  <Check size={14} strokeWidth={2} className={styles.checkIcon} aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        <div className={styles.popoverFooter}>
          <button
            type="button"
            className={styles.resetBtn}
            data-testid="reset-demo-data-btn"
            onClick={handleResetDemo}
          >
            <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>{isZh ? '重置演示数据 / Reset Demo Data' : 'Reset Demo Data'}</span>
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
