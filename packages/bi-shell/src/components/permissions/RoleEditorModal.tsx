import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { PermissionRoleDefinition } from '@local-bi/contracts';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Input } from '@local-bi/ui-kit/arc/input/input.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import styles from './RoleEditorModal.module.css';

export interface RoleEditorModalProps {
  readonly open: boolean;
  readonly mode: 'create' | 'edit';
  readonly role?: PermissionRoleDefinition | null;
  readonly onClose: () => void;
  readonly onSubmit: (input: {
    readonly name: string;
    readonly description?: string;
  }) => Promise<{ readonly ok: boolean; readonly error?: string }>;
}

export function RoleEditorModal({
  open,
  mode,
  role,
  onClose,
  onSubmit,
}: RoleEditorModalProps) {
  const { copy } = usePermissionsI18n();
  const tr = copy.rolesTab;

  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const savingRef = useRef(false);

  useEffect(() => {
    const justOpened = !wasOpenRef.current && open;
    wasOpenRef.current = open;
    if (!justOpened) return;

    setName(mode === 'edit' && role ? role.name : '');
    setSaving(false);
    savingRef.current = false;
    setErrorMessage(null);
  }, [open, mode, role]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingRef.current) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = async () => {
    if (savingRef.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage(tr.roleNameRequired);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setErrorMessage(null);
    try {
      const result = await onSubmit({
        name: trimmedName,
      });
      if (result.ok) {
        onClose();
      } else {
        setErrorMessage(result.error || copy.saveFailedToast);
      }
    } catch {
      setErrorMessage(copy.saveFailedToast);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      data-testid="role-editor-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="role-editor-modal-title"
        data-testid="role-editor-modal"
      >
        <header className={styles.header}>
          <h3 id="role-editor-modal-title" className={styles.title}>
            {mode === 'create' ? tr.createModalTitle : tr.editModalTitle}
          </h3>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label={tr.cancelBtn}
            data-testid="role-editor-close"
            disabled={saving}
            onClick={onClose}
          >
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.body}>
          <Input
            label={tr.roleNameLabel}
            placeholder={tr.roleNamePlaceholder}
            data-testid="role-editor-name"
            value={name}
            disabled={saving}
            onChange={(e) => {
              setName(e.target.value);
              setErrorMessage(null);
            }}
          />

          {errorMessage && (
            <p className={styles.errorMsg} role="alert" data-testid="role-editor-error">
              {errorMessage}
            </p>
          )}
        </div>

        <footer className={styles.footer}>
          <Button
            variant="secondary"
            size="sm"
            data-testid="role-editor-cancel-btn"
            disabled={saving}
            onClick={onClose}
          >
            {tr.cancelBtn}
          </Button>
          <Button
            variant="primary"
            size="sm"
            className={styles.saveBtn}
            data-testid="role-editor-save-btn"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? tr.savingBtn : tr.saveBtn}
          </Button>
        </footer>
      </div>
    </div>
  );
}

export default RoleEditorModal;
