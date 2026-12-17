"use client";

import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { ScrollArea } from "../scroll-area";
import styles from "./master-detail-layout.module.css";

export type MasterDetailLayoutVariant = "flush" | "framed";
export type MasterDetailListWidth = "compact" | "default" | "wide";

export interface MasterDetailLayoutProps {
  readonly list: ReactNode;
  readonly detail: ReactNode;
  readonly listHeader?: ReactNode;
  readonly variant?: MasterDetailLayoutVariant;
  readonly listWidth?: MasterDetailListWidth;
  readonly listAriaLabel?: string;
  readonly detailAriaLabel?: string;
  readonly listViewportRef?: Ref<HTMLDivElement>;
  readonly detailViewportRef?: Ref<HTMLDivElement>;
  readonly testId?: string;
  readonly listPaneTestId?: string;
  readonly listTestId?: string;
  readonly detailTestId?: string;
  readonly className?: string;
  readonly listPaneClassName?: string;
  readonly listInnerClassName?: string;
  readonly detailPaneClassName?: string;
  readonly detailViewportClassName?: string;
}

export interface MasterDetailItemProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  readonly selected?: boolean;
  readonly align?: "start" | "center";
  readonly children?: ReactNode;
}

export function MasterDetailLayout({
  list,
  detail,
  listHeader,
  variant = "flush",
  listWidth = "default",
  listAriaLabel,
  detailAriaLabel,
  listViewportRef,
  detailViewportRef,
  testId,
  listPaneTestId,
  listTestId,
  detailTestId,
  className,
  listPaneClassName,
  listInnerClassName,
  detailPaneClassName,
  detailViewportClassName,
}: MasterDetailLayoutProps) {
  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-variant={variant}
      data-list-width={listWidth !== "default" ? listWidth : undefined}
      data-testid={testId}
    >
      <aside
        className={[styles.listPane, listPaneClassName].filter(Boolean).join(" ")}
        aria-label={listAriaLabel}
        data-testid={listPaneTestId}
      >
        {listHeader ? <div className={styles.listHeader}>{listHeader}</div> : null}
        <ScrollArea
          axis="vertical"
          className={styles.listScroll}
          viewportRef={listViewportRef}
          data-testid={listTestId}
        >
          <div className={[styles.listInner, listInnerClassName].filter(Boolean).join(" ")}>
            {list}
          </div>
        </ScrollArea>
      </aside>

      <section
        className={[styles.detailPane, detailPaneClassName].filter(Boolean).join(" ")}
        aria-label={detailAriaLabel}
        data-testid={detailTestId}
      >
        <ScrollArea
          axis="vertical"
          className={styles.detailScroll}
          viewportClassName={[styles.detailViewport, detailViewportClassName]
            .filter(Boolean)
            .join(" ")}
          viewportRef={detailViewportRef}
        >
          {detail}
        </ScrollArea>
      </section>
    </div>
  );
}

export const MasterDetailItem = forwardRef<HTMLButtonElement, MasterDetailItemProps>(
  function MasterDetailItem(
    { selected = false, align = "start", className, children, ...rest },
    forwardedRef,
  ) {
    return (
      <button
        ref={forwardedRef}
        type="button"
        className={[styles.item, className].filter(Boolean).join(" ")}
        data-selected={selected ? "true" : undefined}
        data-align={align === "center" ? "center" : undefined}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

export default MasterDetailLayout;
