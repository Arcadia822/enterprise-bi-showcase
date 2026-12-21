"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import styles from "./nav-tabs.module.css";

export interface NavTabItem<T extends string = string> {
  readonly value: T;
  readonly label: ReactNode;
  readonly count?: number | string;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
  readonly testId?: string;
}

export interface NavTabsProps<T extends string = string> {
  readonly items: readonly NavTabItem<T>[];
  readonly value: T;
  readonly onValueChange: (next: T) => void;
  readonly ariaLabel?: string;
  readonly size?: "sm" | "md";
  readonly className?: string;
  readonly testId?: string;
}

export function NavTabs<T extends string = string>({
  items,
  value,
  onValueChange,
  ariaLabel,
  size = "md",
  className,
  testId,
}: NavTabsProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const enabledIndices = items
    .map((item, idx) => (item.disabled ? -1 : idx))
    .filter((idx) => idx >= 0);

  const activeEnabledIdx = items.findIndex((item) => !item.disabled && item.value === value);
  const tabStopIdx = activeEnabledIdx >= 0 ? activeEnabledIdx : (enabledIndices[0] ?? -1);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (enabledIndices.length === 0) return;
    const pos = enabledIndices.indexOf(currentIndex);
    if (pos < 0) return;
    let targetIdx: number | undefined;
    if (event.key === "ArrowRight") {
      targetIdx = enabledIndices[(pos + 1) % enabledIndices.length];
    } else if (event.key === "ArrowLeft") {
      targetIdx = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === "Home") {
      targetIdx = enabledIndices[0];
    } else if (event.key === "End") {
      targetIdx = enabledIndices[enabledIndices.length - 1];
    }
    if (targetIdx === undefined) return;
    event.preventDefault();
    const targetItem = items[targetIdx];
    if (targetItem) {
      onValueChange(targetItem.value);
      buttonRefs.current[targetIdx]?.focus();
    }
  };

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-size={size}
      data-value={value}
      data-testid={testId}
    >
      <div className={styles.list} role="tablist" aria-label={ariaLabel}>
        {items.map((item, index) => {
          const active = item.value === value;
          return (
            <button
              key={item.value}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={index === tabStopIdx ? 0 : -1}
              disabled={item.disabled}
              data-state={active ? "active" : "inactive"}
              data-active={active ? "true" : undefined}
              data-value={item.value}
              data-testid={item.testId}
              className={styles.tab}
              onClick={() => {
                if (!item.disabled && item.value !== value) {
                  onValueChange(item.value);
                }
              }}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              <span className={styles.label}>
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.count !== undefined ? (
                <span className={styles.count}>{item.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default NavTabs;
