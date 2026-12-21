import { useMemo } from 'react';
import {
  EntityDetailPageLayout as UiKitEntityDetailPageLayout,
  InboxListItem,
  InboxPageLayout as UiKitInboxPageLayout,
  type EntityDetailPageLayoutProps,
  type InboxPageLayoutProps as UiKitInboxPageLayoutProps,
} from '@local-bi/ui-kit/arc/page-layouts';
import {
  useAppShellHeader,
  useOptionalAppShell,
  type AppShellHeaderConfig,
} from '../../AppShellContext.tsx';

export interface ShellInboxPageLayoutProps extends UiKitInboxPageLayoutProps {
  /**
   * Whether the enclosing AppShell main header displays a bottom hairline divider above this Inbox layout.
   * Defaults to true (matching split-pane / inbox chrome standard).
   */
  readonly headerDivider?: boolean;
}

/**
 * Shell-connected InboxPageLayout: automatically enables the AppShell main header bottom divider
 * for split-pane inbox screens unless `headerDivider={false}` is passed.
 */
export function InboxPageLayout({
  headerDivider = true,
  ...rest
}: ShellInboxPageLayoutProps) {
  const headerConfig = useMemo<AppShellHeaderConfig>(
    () => ({ divider: headerDivider, fullBleed: true, priority: 0 }),
    [headerDivider],
  );
  useAppShellHeader(headerConfig);

  return <UiKitInboxPageLayout {...rest} />;
}

/**
 * Shell-connected EntityDetailPageLayout: hoists `breadcrumbs`, `onBack`, `backLabel`,
 * `breadcrumbAriaLabel`, and `actions` directly into AppShell's native single-line ScreenShell header,
 * eliminating duplicate two-line headers, and promotes AppShell content to full-bleed so detail
 * columns align cleanly at `--shell-pad-x` with full-height rail dividers and internal scrolling.
 * Falls back to UiKitEntityDetailPageLayout's single-line standalone bar outside DefaultAppShellFrame.
 */
export function EntityDetailPageLayout({
  breadcrumbs,
  onBack,
  backLabel,
  breadcrumbAriaLabel,
  actions,
  title,
  propertiesHeading,
  propertiesAriaLabel,
  headerHoisted: explicitHeaderHoisted,
  ...rest
}: EntityDetailPageLayoutProps) {
  const appShell = useOptionalAppShell();
  const isZh = (appShell?.runtime.locale ?? 'zh') === 'zh';
  const headerHoisted =
    explicitHeaderHoisted ?? Boolean(appShell && !appShell.shell?.renderWorkspaceShell);

  const resolvedBackLabel = backLabel ?? (isZh ? '返回' : 'Back');
  const resolvedBreadcrumbAriaLabel =
    breadcrumbAriaLabel ?? (isZh ? '面包屑导航' : 'Breadcrumb');
  const resolvedPropertiesAriaLabel =
    propertiesAriaLabel ??
    (typeof propertiesHeading === 'string'
      ? propertiesHeading
      : isZh
        ? '属性'
        : 'Properties');

  const headerConfig = useMemo<AppShellHeaderConfig | null>(() => {
    if (!headerHoisted) {
      return null;
    }
    const hasCrumbs = Boolean(breadcrumbs && breadcrumbs.length > 0);
    if (!hasCrumbs && !onBack && !actions) {
      return { fullBleed: true, priority: 10 };
    }
    let parentCrumbs: AppShellHeaderConfig['breadcrumbs'] =
      breadcrumbs && breadcrumbs.length > 1 ? breadcrumbs.slice(0, -1) : undefined;
    let headerTitle: AppShellHeaderConfig['title'];
    let headerTitleTestId: string | undefined;

    if (breadcrumbs && breadcrumbs.length > 1) {
      const currentCrumb = breadcrumbs[breadcrumbs.length - 1]!;
      headerTitle = currentCrumb.label;
      headerTitleTestId = currentCrumb.testId;
    } else if (breadcrumbs && breadcrumbs.length === 1) {
      const onlyCrumb = breadcrumbs[0]!;
      if (onlyCrumb.onSelect) {
        parentCrumbs = breadcrumbs;
        headerTitle = title;
      } else {
        headerTitle = onlyCrumb.label;
        headerTitleTestId = onlyCrumb.testId;
      }
    }

    const derivedOnBack =
      onBack ??
      (parentCrumbs
        ? [...parentCrumbs].reverse().find((crumb) => Boolean(crumb.onSelect))?.onSelect
        : undefined);

    return {
      title: headerTitle,
      titleTestId: headerTitleTestId,
      breadcrumbs: parentCrumbs,
      breadcrumbAriaLabel: resolvedBreadcrumbAriaLabel,
      onBack: derivedOnBack,
      backLabel: resolvedBackLabel,
      actions,
      fullBleed: true,
      priority: 10,
    };
  }, [
    actions,
    breadcrumbs,
    headerHoisted,
    onBack,
    resolvedBackLabel,
    resolvedBreadcrumbAriaLabel,
    title,
  ]);

  useAppShellHeader(headerConfig);

  return (
    <UiKitEntityDetailPageLayout
      title={title}
      breadcrumbs={breadcrumbs}
      onBack={onBack}
      backLabel={resolvedBackLabel}
      breadcrumbAriaLabel={resolvedBreadcrumbAriaLabel}
      actions={actions}
      propertiesHeading={propertiesHeading}
      propertiesAriaLabel={resolvedPropertiesAriaLabel}
      headerHoisted={headerHoisted}
      {...rest}
    />
  );
}

export { InboxListItem };
