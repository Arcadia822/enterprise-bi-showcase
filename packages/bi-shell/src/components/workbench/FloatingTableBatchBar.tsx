import type { ReactNode } from 'react';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import styles from './FloatingTableBatchBar.module.css';

export interface FloatingTableBatchBarProps {
  readonly open: boolean;
  readonly countLabel: string;
  readonly hint?: string;
  readonly ariaLabel: string;
  readonly actions?: ReactNode;
  readonly clearLabel?: string;
  readonly onClear?: () => void;
  readonly clearDisabled?: boolean;
  readonly testId?: string;
  readonly countTestId?: string;
  readonly hintTestId?: string;
  readonly clearTestId?: string;
  readonly className?: string;
}

export function FloatingTableBatchBar({
  open,
  countLabel,
  hint,
  ariaLabel,
  actions,
  clearLabel,
  onClear,
  clearDisabled = false,
  testId = 'floating-table-batch-bar',
  countTestId = 'batch-selected-count',
  hintTestId = 'batch-selection-hint',
  clearTestId = 'batch-clear-selection-btn',
  className,
}: FloatingTableBatchBarProps) {
  if (!open) return null;

  return (
    <div
      className={[styles.floatingBar, className].filter(Boolean).join(' ')}
      role="region"
      aria-label={ariaLabel}
      data-testid={testId}
      data-floating-batch-bar="true"
    >
      <div className={styles.summary}>
        <span className={styles.count} data-testid={countTestId}>
          {countLabel}
        </span>
        {hint && (
          <span className={styles.hint} data-testid={hintTestId}>
            {hint}
          </span>
        )}
      </div>

      {(actions || onClear) && (
        <>
          <span className={styles.divider} aria-hidden="true" />
          <div className={styles.actions}>
            {actions}
            {onClear && clearLabel && (
              <Button
                variant="ghost"
                size="sm"
                data-testid={clearTestId}
                disabled={clearDisabled}
                onClick={onClear}
              >
                {clearLabel}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default FloatingTableBatchBar;
