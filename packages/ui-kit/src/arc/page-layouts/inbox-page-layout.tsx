"use client";

import type { ReactNode, Ref } from "react";
import {
  MasterDetailItem,
  MasterDetailLayout,
  type MasterDetailLayoutVariant,
  type MasterDetailListWidth,
} from "../master-detail-layout/master-detail-layout.tsx";
import styles from "./inbox-page-layout.module.css";

export interface InboxPageLayoutProps {
  /** Optional single-line toolbar title (omit when AppShell header already displays the page title). */
  readonly title?: ReactNode;
  /** Optional Ghost NavTabs or filter controls placed on the left of the toolbar. */
  readonly tabs?: ReactNode;
  /** Optional right-aligned toolbar action buttons. */
  readonly actions?: ReactNode;
  /** Optional status/error banners displayed cleanly below the toolbar. */
  readonly banners?: ReactNode;
  /** Optional header inside the left list pane (e.g. search input or count). */
  readonly listHeader?: ReactNode;
  /** Selectable items rendered in the left list pane. */
  readonly list: ReactNode;
  /** Active item detail rendered in the right detail pane. */
  readonly detail: ReactNode;
  /** Optional empty state rendered when no detail is selected. */
  readonly detailEmpty?: ReactNode;
  /** MasterDetailLayout frame style (default: "flush"). */
  readonly variant?: MasterDetailLayoutVariant;
  /** MasterDetailLayout left pane width preset (default: "default"). */
  readonly listWidth?: MasterDetailListWidth;
  readonly listAriaLabel?: string;
  readonly detailAriaLabel?: string;
  readonly listViewportRef?: Ref<HTMLDivElement>;
  readonly detailViewportRef?: Ref<HTMLDivElement>;
  readonly className?: string;
  readonly detailViewportClassName?: string;
  readonly testId?: string;
  readonly listPaneTestId?: string;
  readonly listTestId?: string;
  readonly detailTestId?: string;
}

export function InboxPageLayout({
  title,
  tabs,
  actions,
  banners,
  listHeader,
  list,
  detail,
  detailEmpty,
  variant = "flush",
  listWidth = "default",
  listAriaLabel,
  detailAriaLabel,
  listViewportRef,
  detailViewportRef,
  className,
  detailViewportClassName,
  testId,
  listPaneTestId,
  listTestId,
  detailTestId,
}: InboxPageLayoutProps) {
  const showToolbar = Boolean(title || tabs || actions);
  const resolvedDetail = detail ?? detailEmpty ?? null;

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-layout="inbox"
      data-testid={testId}
    >
      {showToolbar ? (
        <div className={styles.toolbar} data-testid="inbox-page-toolbar">
          <div className={styles.toolbarLeft}>
            {title ? <h2 className={styles.toolbarTitle}>{title}</h2> : null}
            {tabs}
          </div>
          {actions ? <div className={styles.toolbarActions}>{actions}</div> : null}
        </div>
      ) : null}

      {banners ? <div className={styles.banners}>{banners}</div> : null}

      <div className={styles.body}>
        <MasterDetailLayout
          variant={variant}
          listWidth={listWidth}
          listHeader={listHeader}
          list={list}
          detail={
            resolvedDetail ? <div className={styles.detailInner}>{resolvedDetail}</div> : null
          }
          listAriaLabel={listAriaLabel}
          detailAriaLabel={detailAriaLabel}
          listViewportRef={listViewportRef}
          detailViewportRef={detailViewportRef}
          className={styles.masterDetail}
          detailViewportClassName={detailViewportClassName}
          listPaneTestId={listPaneTestId}
          listTestId={listTestId}
          detailTestId={detailTestId}
        />
      </div>
    </div>
  );
}

export { MasterDetailItem as InboxListItem };
export default InboxPageLayout;
