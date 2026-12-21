import { useMemo, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { ScrollArea, type ScrollOverscrollBehavior } from '@local-bi/ui-kit/arc/scroll-area';
import { SearchField } from '@local-bi/ui-kit/arc/search-field/search-field.tsx';
import styles from './EnumMultiSelectMenu.module.css';

export interface EnumMultiSelectOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
  readonly searchText?: string;
  readonly count?: number;
  readonly icon?: ReactNode;
  readonly avatar?: {
    readonly name: string;
    readonly src?: string;
  };
  readonly disabled?: boolean;
}

export interface EnumMultiSelectMenuProps {
  readonly options: readonly EnumMultiSelectOption[];
  readonly selectedValues: readonly string[];
  readonly onToggle: (value: string, nextChecked: boolean) => void;
  readonly ariaLabel?: string;
  readonly disabled?: boolean;
  readonly masked?: boolean;
  readonly searchThreshold?: number;
  readonly searchPlaceholder?: string;
  readonly searchInputName?: string;
  readonly emptyText?: string;
  readonly header?: ReactNode;
  readonly hint?: ReactNode;
  readonly error?: ReactNode;
  readonly footer?: ReactNode;
  readonly optionTestIdPrefix?: string;
  readonly overscroll?: ScrollOverscrollBehavior;
  readonly scrollClassName?: string;
  readonly listClassName?: string;
  readonly className?: string;
  readonly testId?: string;
}

export function EnumCheckboxIndicator({ checked }: { readonly checked: boolean }) {
  return (
    <span
      className={styles.checkboxBox}
      data-checked={checked ? 'true' : undefined}
      aria-hidden="true"
    >
      {checked ? <Check size={11} strokeWidth={2.5} /> : null}
    </span>
  );
}

export function EnumMultiSelectMenu({
  options,
  selectedValues,
  onToggle,
  ariaLabel,
  disabled = false,
  masked = false,
  searchThreshold = 10,
  searchPlaceholder = 'Search…',
  searchInputName = 'enum-multiselect-search',
  emptyText = 'No matches',
  header,
  hint,
  error,
  footer,
  optionTestIdPrefix,
  overscroll = 'contain',
  scrollClassName,
  listClassName,
  className,
  testId,
}: EnumMultiSelectMenuProps) {
  const [query, setQuery] = useState('');
  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);
  const showSearch = options.length > searchThreshold;

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      if (opt.label.toLowerCase().includes(q)) return true;
      if (opt.description && opt.description.toLowerCase().includes(q)) return true;
      if (opt.searchText && opt.searchText.toLowerCase().includes(q)) return true;
      return !masked && opt.value.toLowerCase().includes(q);
    });
  }, [masked, options, query]);

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(' ')}
      data-testid={testId}
      data-enum-multiselect="true"
    >
      {header && <div className={styles.header}>{header}</div>}
      {hint && <p className={styles.hint}>{hint}</p>}

      {showSearch && (
        <div className={styles.searchWrap}>
          <SearchField
            label={searchPlaceholder}
            name={searchInputName}
            spellCheck={false}
            value={query}
            onValueChange={setQuery}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
        </div>
      )}

      {visibleOptions.length === 0 ? (
        <p className={styles.emptyText}>{emptyText}</p>
      ) : (
        <ScrollArea
          axis="vertical"
          overscroll={overscroll}
          className={[styles.menuScroll, scrollClassName].filter(Boolean).join(' ')}
        >
          <div
            className={[styles.menuList, listClassName].filter(Boolean).join(' ')}
            role="group"
            aria-label={ariaLabel}
          >
            {visibleOptions.map((opt) => {
              const checked = selectedSet.has(opt.value);
              const isItemDisabled = Boolean(disabled || opt.disabled);
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={checked}
                  disabled={isItemDisabled}
                  className={styles.menuItem}
                  data-active={checked ? 'true' : undefined}
                  data-disabled={isItemDisabled ? 'true' : undefined}
                  data-enum-option={opt.value}
                  data-testid={
                    optionTestIdPrefix ? `${optionTestIdPrefix}-${opt.value}` : undefined
                  }
                  onClick={() => {
                    if (isItemDisabled) return;
                    onToggle(opt.value, !checked);
                  }}
                >
                  <span className={styles.menuItemLeft}>
                    <EnumCheckboxIndicator checked={checked} />
                    {opt.avatar && (
                      <Avatar
                        name={opt.avatar.name}
                        src={opt.avatar.src}
                        masked={masked}
                        size="sm"
                        className={styles.miniAvatar}
                      />
                    )}
                    {opt.icon}
                    {opt.description ? (
                      <span className={styles.menuItemText}>
                        <span className={styles.menuItemLabel}>{opt.label}</span>
                        <span className={styles.menuItemDesc}>{opt.description}</span>
                      </span>
                    ) : (
                      <span className={styles.menuItemLabel}>{opt.label}</span>
                    )}
                  </span>
                  {opt.count !== undefined && (
                    <span className={styles.menuItemRight}>
                      <span>{opt.count}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </ScrollArea>
      )}

      {error && <div className={styles.errorWrap}>{error}</div>}
      {footer && <div className={styles.footer}>{footer}</div>}
    </div>
  );
}

export { styles as enumMultiSelectMenuStyles };
export default EnumMultiSelectMenu;
