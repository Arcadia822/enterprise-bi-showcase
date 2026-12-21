"use client";

import { Fragment, type ReactNode } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { ScrollArea } from "../scroll-area/scroll-area.tsx";
import styles from "./entity-detail-page-layout.module.css";

export interface EntityBreadcrumbItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly onSelect?: () => void;
  readonly testId?: string;
}

export interface EntityPropertyItem {
  readonly key: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly testId?: string;
}

export interface EntityDetailPageLayoutProps {
  /**
   * Breadcrumb trail hoisted into the AppShell single-line header when rendered via @local-bi/app-shell/layouts.
   * EntityDetailPageLayout itself never renders a duplicate second header bar inside the page body.
   */
  readonly breadcrumbs?: readonly EntityBreadcrumbItem[];
  /** Optional back handler hoisted into the AppShell single-line header. */
  readonly onBack?: () => void;
  readonly backLabel?: string;
  readonly breadcrumbAriaLabel?: string;
  /** Single-line entity title displayed at the top of the left main column. */
  readonly title: ReactNode;
  /** Optional inline badges rendered next to the single-line entity title. */
  readonly badges?: ReactNode;
  /** Optional right-aligned actions hoisted into the AppShell single-line header (or rendered inline if inlineActions is set). */
  readonly actions?: ReactNode;
  /** Optional secondary actions kept inline next to the entity title inside the left main column. */
  readonly inlineActions?: ReactNode;
  /** Optional status/error banners displayed cleanly at the top of the detail body. */
  readonly banners?: ReactNode;
  /** Primary left column content. */
  readonly children: ReactNode;
  /** Optional heading for the right properties rail. */
  readonly propertiesHeading?: ReactNode;
  readonly propertiesAriaLabel?: string;
  /** Declarative key-value property rows rendered in the right rail. */
  readonly properties?: readonly EntityPropertyItem[];
  /** Optional additional or custom content rendered in the right rail. */
  readonly propertiesRailExtra?: ReactNode;
  /** Optional mobile (<640px) top summary card rendered above the detail body on narrow screens. */
  readonly mobileSummaryCard?: ReactNode;
  /** Optional sticky bottom action bar pinned outside the scrollable body for single-thumb mobile actions. */
  readonly stickyFooterActions?: ReactNode;
  /**
   * When true, `breadcrumbs`, `onBack`, and `actions` are hoisted into the enclosing AppShell
   * single-line header (set automatically by `@local-bi/app-shell/layouts`). When false/omitted
   * (standalone `@local-bi/ui-kit` usage), a fallback single-line header renders if any of those
   * props are provided so controls are never silently dropped.
   */
  readonly headerHoisted?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

export function EntityDetailPageLayout({
  breadcrumbs,
  onBack,
  backLabel = "Back",
  breadcrumbAriaLabel = "Breadcrumb",
  title,
  badges,
  actions,
  inlineActions,
  banners,
  children,
  propertiesHeading,
  propertiesAriaLabel,
  properties,
  propertiesRailExtra,
  mobileSummaryCard,
  stickyFooterActions,
  headerHoisted = false,
  className,
  testId,
}: EntityDetailPageLayoutProps) {
  const showStandaloneHeader =
    !headerHoisted &&
    Boolean(onBack || (breadcrumbs && breadcrumbs.length > 0) || actions);

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-layout="entity-detail"
      data-header-hoisted={headerHoisted ? "true" : "false"}
      data-testid={testId}
    >
      {showStandaloneHeader ? (
        <header
          className={styles.standaloneHeader}
          data-testid="entity-detail-standalone-header"
        >
          <div className={styles.standaloneLeft}>
            {onBack ? (
              <button
                type="button"
                className={styles.standaloneBackBtn}
                onClick={onBack}
                aria-label={backLabel}
                data-testid="entity-detail-standalone-back"
              >
                <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
            {breadcrumbs && breadcrumbs.length > 0 ? (
              <nav
                className={styles.standaloneBreadcrumbs}
                aria-label={breadcrumbAriaLabel}
              >
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  const isClickable = Boolean(crumb.onSelect && (!isLast || breadcrumbs.length === 1));
                  return (
                    <Fragment key={crumb.id}>
                      {idx > 0 ? (
                        <ChevronRight
                          size={13}
                          strokeWidth={1.75}
                          className={styles.standaloneSeparator}
                          aria-hidden="true"
                        />
                      ) : null}
                      {isClickable ? (
                        <button
                          type="button"
                          className={styles.standaloneCrumbBtn}
                          onClick={crumb.onSelect}
                          data-testid={crumb.testId}
                        >
                          {crumb.label}
                        </button>
                      ) : (
                        <span
                          className={
                            isLast
                              ? styles.standaloneCrumbCurrent
                              : styles.standaloneCrumbText
                          }
                          aria-current={isLast ? "page" : undefined}
                          data-testid={crumb.testId}
                        >
                          {crumb.label}
                        </span>
                      )}
                    </Fragment>
                  );
                })}
              </nav>
            ) : null}
          </div>
          {actions ? <div className={styles.standaloneActions}>{actions}</div> : null}
        </header>
      ) : null}

      <ScrollArea axis="vertical" className={styles.scrollWrap}>
        <div className={styles.scrollInner}>
          {banners ? <div className={styles.banners}>{banners}</div> : null}
          {mobileSummaryCard ? (
            <div
              className={styles.mobileSummaryCard}
              data-testid="entity-detail-mobile-summary"
            >
              {mobileSummaryCard}
            </div>
          ) : null}

          <div className={styles.body}>
            <div className={styles.mainColumn} data-testid="entity-detail-main">
              <div className={styles.entityHeader}>
                <div className={styles.entityTitleGroup}>
                  <h2 className={styles.entityTitle}>{title}</h2>
                  {badges}
                </div>
                {inlineActions ? (
                  <div className={styles.inlineActions}>{inlineActions}</div>
                ) : null}
              </div>
              {children}
            </div>

            <aside
              className={styles.propertiesRail}
              data-testid="entity-detail-properties-rail"
              aria-label={
                propertiesAriaLabel ??
                (typeof propertiesHeading === "string" ? propertiesHeading : "Properties")
              }
            >
              {propertiesHeading ? (
                <h3 className={styles.railHeading}>{propertiesHeading}</h3>
              ) : null}
              {properties && properties.length > 0 ? (
                <dl className={styles.propertyList}>
                  {properties.map((prop) => (
                    <div key={prop.key} className={styles.propertyRow} data-testid={prop.testId}>
                      <dt className={styles.propertyLabel}>{prop.label}</dt>
                      <dd className={styles.propertyValue}>{prop.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {propertiesRailExtra}
            </aside>
          </div>
        </div>
      </ScrollArea>

      {stickyFooterActions ? (
        <div
          className={styles.stickyFooter}
          data-testid="entity-detail-sticky-footer"
        >
          {stickyFooterActions}
        </div>
      ) : null}
    </div>
  );
}

export default EntityDetailPageLayout;
