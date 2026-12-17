import { AlertTriangle } from 'lucide-react';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Dialog, DialogContent } from '@local-bi/ui-kit/arc/dialog/dialog.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import styles from './PermissionsConfirmDialog.module.css';

export interface PermissionsConfirmDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly message: string;
  readonly impact?: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly confirming?: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => Promise<void> | void;
}

export function PermissionsConfirmDialog({
  open,
  title,
  message,
  impact,
  confirmLabel,
  cancelLabel,
  confirming = false,
  onCancel,
  onConfirm,
}: PermissionsConfirmDialogProps) {
  const { copy } = usePermissionsI18n();
  const tc = copy.confirmDialog;

  if (!open) return null;

  const resolvedCancel = cancelLabel ?? tc.cancelBtn;
  const resolvedConfirm = confirming ? tc.confirmingBtn : (confirmLabel ?? tc.confirmBtn);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !confirming) {
          onCancel();
        }
      }}
    >
      <DialogContent
        title={title}
        size="sm"
        closeLabel={resolvedCancel}
        data-testid="permissions-confirm-dialog"
      >
        <div className={styles.body}>
          <div className={styles.notice}>
            <span className={styles.iconWrap} aria-hidden="true">
              <AlertTriangle size={16} strokeWidth={1.85} />
            </span>
            <div className={styles.copy}>
              <p className={styles.message} data-testid="permissions-confirm-dialog-message">
                {message}
              </p>
              {impact ? <p className={styles.impact}>{impact}</p> : null}
            </div>
          </div>

          <footer className={styles.footer}>
            <Button
              variant="secondary"
              size="sm"
              data-testid="permissions-confirm-dialog-cancel"
              disabled={confirming}
              onClick={onCancel}
            >
              {resolvedCancel}
            </Button>
            <Button
              variant="danger"
              size="sm"
              data-testid="permissions-confirm-dialog-confirm"
              loading={confirming}
              disabled={confirming}
              onClick={() => void onConfirm()}
            >
              {resolvedConfirm}
            </Button>
          </footer>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default PermissionsConfirmDialog;
