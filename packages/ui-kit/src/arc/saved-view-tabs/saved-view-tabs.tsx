import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { GripVertical, X } from 'lucide-react';
import styles from './saved-view-tabs.module.css';

export interface SavedViewBuiltInItem {
  readonly id: string;
  readonly label: string;
}

export interface SavedViewCustomItem {
  readonly id: string;
  readonly label: string;
  readonly isDirty?: boolean;
}

export interface SavedViewTabsProps {
  readonly ariaLabel: string;
  readonly builtInViews: readonly SavedViewBuiltInItem[];
  readonly customViews: readonly SavedViewCustomItem[];
  readonly activeViewId: string | null;
  readonly onSelectBuiltIn: (id: string) => void;
  readonly onSelectCustom: (id: string) => void;
  readonly onDeleteCustom?: (id: string) => void;
  readonly onReorderCustom?: (orderedIds: readonly string[]) => void;
  readonly deleteLabel?: (name: string) => string;
  readonly dragHandleLabel?: (name: string) => string;
  readonly testIdPrefix?: string;
  readonly rowTestId?: string;
  readonly actions?: ReactNode;
  readonly className?: string;
}

export function reorderSavedViewIds(
  ids: readonly string[],
  sourceId: string,
  targetId: string,
): string[] {
  if (!sourceId || !targetId || sourceId === targetId) {
    return [...ids];
  }
  const fromIdx = ids.indexOf(sourceId);
  const toIdx = ids.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1) {
    return [...ids];
  }
  const next = [...ids];
  const [moved] = next.splice(fromIdx, 1);
  if (moved === undefined) {
    return [...ids];
  }
  next.splice(toIdx, 0, moved);
  return next;
}

export function SavedViewTabs({
  ariaLabel,
  builtInViews,
  customViews,
  activeViewId,
  onSelectBuiltIn,
  onSelectCustom,
  onDeleteCustom,
  onReorderCustom,
  deleteLabel,
  dragHandleLabel,
  testIdPrefix = 'saved-view',
  rowTestId,
  actions,
  className,
}: SavedViewTabsProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);

  const canReorder = Boolean(onReorderCustom);
  const canDelete = Boolean(onDeleteCustom);
  const customIds = customViews.map((view) => view.id);

  const handleDragStart = (viewId: string, e: DragEvent<HTMLSpanElement>) => {
    if (!canReorder) {
      e.preventDefault();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && typeof target.closest === 'function' && target.closest('[data-saved-view-delete="true"]')) {
      e.preventDefault();
      return;
    }
    draggingIdRef.current = viewId;
    setDraggingId(viewId);
    e.dataTransfer?.setData('text/plain', viewId);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
    }
  };

  const handleDragOver = (viewId: string, e: DragEvent<HTMLSpanElement>) => {
    if (!canReorder || draggingIdRef.current === null) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'move';
    }
    if (dropTargetId !== viewId) {
      setDropTargetId(viewId);
    }
  };

  const handleDragLeave = (viewId: string, e: DragEvent<HTMLSpanElement>) => {
    if (dropTargetId !== viewId) return;
    const related = e.relatedTarget as Node | null;
    if (related && typeof e.currentTarget.contains === 'function' && e.currentTarget.contains(related)) {
      return;
    }
    setDropTargetId(null);
  };

  const handleDrop = (targetViewId: string, e: DragEvent<HTMLSpanElement>) => {
    if (!canReorder || !onReorderCustom || draggingIdRef.current === null) return;
    e.preventDefault();
    const sourceId = draggingIdRef.current ?? draggingId ?? e.dataTransfer?.getData('text/plain') ?? '';
    draggingIdRef.current = null;
    setDraggingId(null);
    setDropTargetId(null);
    if (!sourceId || sourceId === targetViewId) {
      return;
    }
    const nextIds = reorderSavedViewIds(customIds, sourceId, targetViewId);
    const changed = nextIds.some((id, idx) => id !== customIds[idx]);
    if (changed) {
      onReorderCustom(nextIds);
    }
  };

  const handleDragEnd = () => {
    draggingIdRef.current = null;
    setDraggingId(null);
    setDropTargetId(null);
  };

  return (
    <div
      className={className ? `${styles.row} ${className}` : styles.row}
      data-testid={rowTestId}
    >
      <div className={styles.list} role="group" aria-label={ariaLabel}>
        {builtInViews.map((preset) => {
          const isActive = activeViewId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              draggable={false}
              className={styles.builtInBtn}
              data-testid={`${testIdPrefix}-${preset.id}`}
              data-built-in="true"
              data-active={isActive ? 'true' : undefined}
              aria-pressed={isActive}
              onClick={() => onSelectBuiltIn(preset.id)}
            >
              {preset.label}
            </button>
          );
        })}

        {customViews.map((view) => {
          const isActive = activeViewId === view.id;
          const isDragging = draggingId === view.id;
          const isDropTarget = dropTargetId === view.id && draggingId !== view.id;
          const resolvedDeleteLabel = deleteLabel ? deleteLabel(view.label) : `Delete ${view.label}`;
          const resolvedDragLabel = dragHandleLabel
            ? dragHandleLabel(view.label)
            : `Drag to reorder ${view.label}`;

          return (
            <span
              key={view.id}
              className={styles.customPill}
              draggable={canReorder}
              data-testid={`${testIdPrefix}-pill-${view.id}`}
              data-custom-view-id={view.id}
              data-active={isActive ? 'true' : undefined}
              data-has-drag={canReorder ? 'true' : undefined}
              data-has-delete={canDelete ? 'true' : undefined}
              data-dragging={isDragging ? 'true' : undefined}
              data-drop-target={isDropTarget ? 'true' : undefined}
              onDragStart={(e) => handleDragStart(view.id, e)}
              onDragOver={(e) => handleDragOver(view.id, e)}
              onDragLeave={(e) => handleDragLeave(view.id, e)}
              onDrop={(e) => handleDrop(view.id, e)}
              onDragEnd={handleDragEnd}
            >
              {canReorder ? (
                <span
                  className={styles.dragHandle}
                  data-testid={`${testIdPrefix}-drag-${view.id}`}
                  title={resolvedDragLabel}
                  aria-hidden="true"
                >
                  <GripVertical size={12} strokeWidth={1.75} />
                </span>
              ) : null}

              <button
                type="button"
                className={styles.customSelect}
                data-testid={`${testIdPrefix}-${view.id}`}
                data-custom="true"
                data-active={isActive ? 'true' : undefined}
                aria-pressed={isActive}
                onClick={() => onSelectCustom(view.id)}
              >
                <span>{view.label}</span>
                {view.isDirty ? (
                  <span className={styles.dirtyIndicator} aria-hidden="true">
                    •
                  </span>
                ) : null}
              </button>

              {canDelete ? (
                <button
                  type="button"
                  className={styles.deleteBtn}
                  data-saved-view-delete="true"
                  data-testid={`${testIdPrefix}-delete-${view.id}`}
                  aria-label={resolvedDeleteLabel}
                  title={resolvedDeleteLabel}
                  onClick={() => onDeleteCustom?.(view.id)}
                >
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
            </span>
          );
        })}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  );
}

export default SavedViewTabs;
