import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  BI_PANEL_ATTR,
  BI_PANEL_SURFACE_CLASS,
  DashboardPanel,
  PanelSurface,
  ScrollArea,
} from '../packages/ui-kit/src/index.ts';
import { MetricCard } from '../packages/ui-kit/src/arc/metric-card/metric-card.tsx';
import { SortableDataTable } from '../packages/ui-kit/src/arc/sortable-data-table/sortable-data-table.tsx';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const UI_KIT_SRC = path.join(REPO_ROOT, 'packages/ui-kit/src');
const BI_SHELL_SRC = path.join(REPO_ROOT, 'packages/bi-shell/src');
const DOMAIN_WEB_SRC = path.join(REPO_ROOT, 'domains/novapulse/web');

const uiKitRequire = createRequire(path.join(REPO_ROOT, 'packages/ui-kit/package.json'));
const React = uiKitRequire('react') as {
  createElement: (
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ) => unknown;
  act: (fn: () => void) => void;
};
const ReactDOMClient = uiKitRequire('react-dom/client') as {
  createRoot: (container: unknown) => { render: (el: unknown) => void; unmount: () => void };
};
const ReactDOMServer = uiKitRequire('react-dom/server') as {
  renderToStaticMarkup: (element: unknown) => string;
};
const { act } = React;
const { createRoot } = ReactDOMClient;
const { renderToStaticMarkup } = ReactDOMServer;

function readRel(base: string, relPath: string): string {
  return fs.readFileSync(path.join(base, relPath), 'utf-8');
}

function countScrollAreaTags(source: string): { total: number; withContain: number } {
  const tags = source.match(/<ScrollArea\b[\s\S]*?>/g) ?? [];
  const withContain = tags.filter((tag) => /\boverscroll="contain"/.test(tag)).length;
  return { total: tags.length, withContain };
}

interface MiniDomHarness {
  rootContainer: FakeDomElement;
  triggerResize: () => void;
  cleanup: () => void;
}

class FakeDomNode {
  nodeType: number;
  children: FakeDomNode[] = [];
  parentNode: FakeDomNode | null = null;
  ownerDocument: unknown = null;

  constructor(nodeType: number) {
    this.nodeType = nodeType;
  }

  get childNodes() {
    return this.children;
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  get lastChild() {
    return this.children[this.children.length - 1] ?? null;
  }
  get nextSibling(): FakeDomNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 ? (this.parentNode.children[idx + 1] ?? null) : null;
  }
  appendChild(child: FakeDomNode) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child: FakeDomNode, before: FakeDomNode | null) {
    if (!before) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const idx = this.children.indexOf(before);
    child.parentNode = this;
    if (idx === -1) this.children.push(child);
    else this.children.splice(idx, 0, child);
    return child;
  }
  removeChild(child: FakeDomNode) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
}

class FakeDomText extends FakeDomNode {
  data: string;
  constructor(text: string) {
    super(3);
    this.data = text;
  }
  get nodeValue() {
    return this.data;
  }
  set nodeValue(v: string) {
    this.data = String(v);
  }
  get textContent() {
    return this.data;
  }
  set textContent(v: string) {
    this.data = String(v);
  }
}

class FakeDomElement extends FakeDomNode {
  tagName: string;
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  listeners = new Map<string, Set<() => void>>();
  scrollHeight = 200;
  clientHeight = 200;
  scrollWidth = 200;
  clientWidth = 200;
  scrollTop = 0;
  scrollLeft = 0;

  constructor(tagName: string) {
    super(1);
    this.tagName = tagName.toUpperCase();
  }
  get nodeName() {
    return this.tagName;
  }
  get className() {
    return this.attributes.get('class') ?? '';
  }
  set className(v: string) {
    this.attributes.set('class', String(v));
  }
  get textContent(): string {
    return this.children
      .map((c) => (c instanceof FakeDomText ? c.data : (c as FakeDomElement).textContent))
      .join('');
  }
  set textContent(v: string) {
    this.children = v ? [new FakeDomText(String(v))] : [];
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  addEventListener(type: string, listener: () => void) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  dispatchSimpleEvent(type: string) {
    for (const fn of this.listeners.get(type) ?? []) {
      fn();
    }
  }
}

function setupMiniDom(): MiniDomHarness {
  const prevKeys = [
    'window',
    'document',
    'HTMLElement',
    'HTMLIFrameElement',
    'SVGElement',
    'Element',
    'Node',
    'ResizeObserver',
    'MutationObserver',
    'getComputedStyle',
    'IS_REACT_ACT_ENVIRONMENT',
  ] as const;
  const saved = new Map<string, unknown>();
  for (const key of prevKeys) {
    if (key in globalThis) saved.set(key, (globalThis as Record<string, unknown>)[key]);
  }

  const resizeCallbacks = new Set<() => void>();

  const fakeDoc: Record<string, unknown> = {
    nodeType: 9,
    hidden: false,
    defaultView: null,
    documentElement: new FakeDomElement('html'),
    body: new FakeDomElement('body'),
    createElement(tag: string) {
      const el = new FakeDomElement(tag);
      el.ownerDocument = fakeDoc;
      return el;
    },
    createElementNS(_ns: string, tag: string) {
      const el = new FakeDomElement(tag);
      el.ownerDocument = fakeDoc;
      return el;
    },
    createTextNode(text: string) {
      const node = new FakeDomText(text);
      node.ownerDocument = fakeDoc;
      return node;
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const rootContainer = (fakeDoc.createElement as (tag: string) => FakeDomElement)('div');
  (fakeDoc.body as FakeDomElement).appendChild(rootContainer);

  const fakeWin = {
    document: fakeDoc,
    HTMLElement: FakeDomElement,
    HTMLIFrameElement: FakeDomElement,
    SVGElement: FakeDomElement,
    Element: FakeDomElement,
    Node: FakeDomNode,
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  fakeDoc.defaultView = fakeWin;

  class FakeResizeObserver {
    private cb: () => void;
    constructor(cb: () => void) {
      this.cb = cb;
      resizeCallbacks.add(cb);
    }
    observe() {
      resizeCallbacks.add(this.cb);
    }
    disconnect() {
      resizeCallbacks.delete(this.cb);
    }
  }

  class FakeMutationObserver {
    observe() {}
    disconnect() {}
  }

  Object.assign(globalThis, {
    window: fakeWin,
    document: fakeDoc,
    HTMLElement: FakeDomElement,
    HTMLIFrameElement: FakeDomElement,
    SVGElement: FakeDomElement,
    Element: FakeDomElement,
    Node: FakeDomNode,
    ResizeObserver: FakeResizeObserver,
    MutationObserver: FakeMutationObserver,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  return {
    rootContainer,
    triggerResize: () => {
      for (const cb of [...resizeCallbacks]) cb();
    },
    cleanup: () => {
      for (const key of prevKeys) {
        if (saved.has(key)) (globalThis as Record<string, unknown>)[key] = saved.get(key);
        else delete (globalThis as Record<string, unknown>)[key];
      }
    },
  };
}

describe('BASE-PANEL-HOVER-SCROLL: Scroll chaining, unified Base panel hover & SettingsModal split layout', () => {
  test('1. ScrollArea defaults to non-modal scroll chaining (overscroll="auto"), preserves managed attributes, and supports contain/none/panel & opt-out', () => {
    const defaultHtml = renderToStaticMarkup(
      React.createElement(
        ScrollArea,
        {
          axis: 'vertical',
          'data-testid': 'panel-scroll',
          'data-overscroll': 'bogus',
          'data-scrollable': 'bogus',
        },
        React.createElement('div', null, 'Panel body'),
      ),
    );
    expect(defaultHtml).toMatch(/data-scroll-area=""/);
    expect(defaultHtml).toMatch(/data-axis="vertical"/);
    expect(defaultHtml).toMatch(/data-overscroll="auto"/);
    expect(defaultHtml).toMatch(/data-scrollable="false"/);
    expect(defaultHtml).toMatch(/data-scrollable-y="false"/);
    expect(defaultHtml).toMatch(/data-scrollable-x="false"/);
    expect(defaultHtml).not.toMatch(/data-bi-panel=/);

    const modalHtml = renderToStaticMarkup(
      React.createElement(
        ScrollArea,
        { axis: 'vertical', overscroll: 'contain' },
        React.createElement('div', null, 'Modal body'),
      ),
    );
    expect(modalHtml).toMatch(/data-overscroll="contain"/);

    const panelScrollHtml = renderToStaticMarkup(
      React.createElement(
        ScrollArea,
        { axis: 'vertical', surface: 'panel' },
        React.createElement('div', null, 'Interactive panel scroll'),
      ),
    );
    expect(panelScrollHtml).toMatch(/data-bi-panel="true"/);
    expect(panelScrollHtml).toMatch(/bi-panel-surface/);
    expect(panelScrollHtml).toMatch(/data-overscroll="auto"/);

    const optOutPanelScrollHtml = renderToStaticMarkup(
      React.createElement(
        ScrollArea,
        { axis: 'vertical', surface: 'panel', 'data-bi-panel': false },
        React.createElement('div', null, 'Opt-out panel scroll'),
      ),
    );
    expect(optOutPanelScrollHtml).toMatch(/data-scroll-surface="panel"/);
    expect(optOutPanelScrollHtml).toMatch(/data-bi-panel="false"/);
    expect(optOutPanelScrollHtml).not.toMatch(/bi-panel-surface/);
  });

  test('2. scroll-area.module.css enforces vertical scroll chaining, horizontal swipe-back protection, overlay defense-in-depth, and monotonic thumb specificity', () => {
    const css = readRel(UI_KIT_SRC, 'arc/scroll-area/scroll-area.module.css');

    expect(css).toMatch(/^\.viewport\s*\{[^}]*overscroll-behavior:\s*auto;/m);
    expect(css).not.toMatch(/^\.viewport\s*\{[^}]*overscroll-behavior:\s*contain;/m);

    expect(css).toMatch(
      /\.root\[data-axis="horizontal"\]\s*>\s*\.viewport,\s*\.root\[data-axis="both"\]\s*>\s*\.viewport\s*\{\s*overscroll-behavior-x:\s*contain;\s*overscroll-behavior-y:\s*auto;\s*\}/,
    );

    const horizIdx = css.indexOf('.root[data-axis="horizontal"] > .viewport');
    const containIdx = css.indexOf('.root[data-overscroll="contain"] > .viewport');
    const noneIdx = css.indexOf('.root[data-overscroll="none"] > .viewport');
    expect(horizIdx).toBeGreaterThan(0);
    expect(containIdx).toBeGreaterThan(horizIdx);
    expect(noneIdx).toBeGreaterThan(containIdx);

    for (const overlaySelector of [
      ':global([role="dialog"])',
      ':global([role="alertdialog"])',
      ':global([aria-modal="true"])',
      ':global([data-radix-popper-content-wrapper])',
      ':global([data-arc-floating-layer="true"])',
      ':global([data-floating-layer="true"])',
      ':global([data-sheet])',
      ':global([data-overlay-scroll-trap="true"])',
    ]) {
      expect(css).toContain(overlaySelector);
    }

    const peekIdx = css.indexOf(':where(.root[data-scrollable="true"]):hover > .thumb');
    const visibleIdx = css.indexOf('.root > .thumb[data-visible="true"]');
    const thumbHoverIdx = css.indexOf('.root > .thumb:hover');
    const draggingIdx = css.indexOf('.root > .thumb[data-dragging="true"]');
    expect(peekIdx).toBeGreaterThan(0);
    expect(visibleIdx).toBeGreaterThan(peekIdx);
    expect(thumbHoverIdx).toBeGreaterThan(visibleIdx);
    expect(draggingIdx).toBeGreaterThan(thumbHoverIdx);

    expect(css).toContain(':global(:where(:root[data-contrast="high"])) .root > .thumb[data-dragging="true"]');
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(css).toMatch(/:global\(:root\[data-reduce-motion="true"\]\)\s+\.thumb/);
  });

  test('3. Modal / Dialog / Popover / Drawer / Sheet overlays trap overscroll, while non-modal inline blocks allow vertical scroll chaining', () => {
    const overlayCssChecks: ReadonlyArray<readonly [string, RegExp]> = [
      ['arc/dialog/dialog.module.css', /\.body\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/popover/popover.module.css', /\.content\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/dropdown-menu/dropdown-menu.module.css', /\.menu\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/select/select.module.css', /\.content\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/date-picker/date-picker.module.css', /\.popover\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/date-range-picker/date-range-picker.module.css', /\.panel\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/hover-card/hover-card.module.css', /\.card\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/lightbox-gallery/lightbox-gallery.module.css', /\.overlay\s*\{[^}]*overscroll-behavior:\s*contain;/],
      ['arc/screen-shell/screen-shell.module.css', /\.panel\[data-sheet\]\s+\.panelInner\s*\{[^}]*overscroll-behavior:\s*contain;/],
    ];
    for (const [relPath, pattern] of overlayCssChecks) {
      expect(readRel(UI_KIT_SRC, relPath)).toMatch(pattern);
    }

    const pureOverlayUiKit: ReadonlyArray<readonly [string, number]> = [
      ['arc/command-palette/command-palette.tsx', 1],
      ['arc/select/select.tsx', 1],
      ['arc/date-picker/date-picker.tsx', 2],
      ['arc/drilldown-modal/drilldown-modal.tsx', 3],
      ['arc/filter-toolbar/filter-toolbar.tsx', 1],
    ];
    for (const [relPath, expectedCount] of pureOverlayUiKit) {
      const counts = countScrollAreaTags(readRel(UI_KIT_SRC, relPath));
      expect(counts.total).toBe(expectedCount);
      expect(counts.withContain).toBe(counts.total);
    }

    const pureOverlayBiShell: ReadonlyArray<readonly [string, number]> = [
      ['components/SettingsModal.tsx', 4],
      ['components/NotificationInboxBell.tsx', 1],
      ['components/workbench/DisplayMenu.tsx', 3],
      ['components/workbench/FilterBar.tsx', 2],
      ['components/AppSidebarFooter.tsx', 1],
      ['components/permissions/LoginAuthOrgModal.tsx', 2],
      ['pages/ReportsPage.tsx', 1],
    ];
    for (const [relPath, expectedCount] of pureOverlayBiShell) {
      const counts = countScrollAreaTags(readRel(BI_SHELL_SRC, relPath));
      expect(counts.total).toBe(expectedCount);
      expect(counts.withContain).toBe(counts.total);
    }

    const pivotCounts = countScrollAreaTags(readRel(UI_KIT_SRC, 'arc/blocks/pivot-builder/pivot-builder.tsx'));
    expect(pivotCounts.total).toBe(3);
    expect(pivotCounts.withContain).toBe(1);

    const rolesCounts = countScrollAreaTags(readRel(BI_SHELL_SRC, 'components/permissions/RolesManagementPanel.tsx'));
    expect(rolesCounts.total).toBe(2);
    expect(rolesCounts.withContain).toBe(1);

    const enumMenuTsx = readRel(BI_SHELL_SRC, 'components/workbench/EnumMultiSelectMenu.tsx');
    expect(enumMenuTsx).toMatch(/overscroll\s*=\s*'contain'/);
    expect(enumMenuTsx).toMatch(/<ScrollArea[^>]*overscroll=\{overscroll\}/);
    const rulePagesTabTsx = readRel(BI_SHELL_SRC, 'components/permissions/RulePagesStudioTab.tsx');
    expect((rulePagesTabTsx.match(/overscroll="auto"/g) ?? []).length).toBe(2);

    expect(readRel(UI_KIT_SRC, 'arc/blocks/activity-feed/activity-feed.module.css')).toMatch(
      /\.scroller\s*\{[^}]*overscroll-behavior:\s*auto;/,
    );
    expect(readRel(UI_KIT_SRC, 'arc/blocks/pivot-builder/pivot-builder.module.css')).toMatch(
      /\.scroll\s*\{[^}]*overscroll-behavior-x:\s*contain;\s*overscroll-behavior-y:\s*auto;/,
    );
    expect(readRel(UI_KIT_SRC, 'arc/blocks/ai-chat/chat.module.css')).toMatch(
      /\.scroller\s*\{[^}]*overscroll-behavior:\s*auto;/,
    );
    expect(readRel(UI_KIT_SRC, 'arc/blocks/ai-chat/chat.module.css')).toMatch(
      /\.menu\s*\{[^}]*overscroll-behavior:\s*contain;/,
    );
  });

  test('4. PanelSurface / DashboardPanel and Base panel primitives emit data-bi-panel cleanly', () => {
    expect(BI_PANEL_SURFACE_CLASS).toBe('bi-panel-surface');
    expect(BI_PANEL_ATTR).toBe('data-bi-panel');
    expect(DashboardPanel).toBe(PanelSurface);

    const panelHtml = renderToStaticMarkup(
      React.createElement(
        PanelSurface,
        { as: 'article', padding: 'sm', 'data-testid': 'kpi-panel' },
        React.createElement('p', null, 'KPI content'),
      ),
    );
    expect(panelHtml).toMatch(/^<article\b/);
    expect(panelHtml).toMatch(/class="[^"]*bi-panel-surface[^"]*"/);
    expect(panelHtml).toMatch(/data-bi-panel="true"/);
    expect(panelHtml).toMatch(/data-panel-padding="sm"/);

    const staticPanelHtml = renderToStaticMarkup(
      React.createElement(PanelSurface, { interactive: false }, 'Static panel'),
    );
    expect(staticPanelHtml).toMatch(/data-bi-panel="false"/);
    expect(staticPanelHtml).not.toMatch(/bi-panel-surface/);

    const metricHtml = renderToStaticMarkup(
      React.createElement(MetricCard, {
        label: 'Active Users',
        value: 1280,
        context: 'Last 30 days',
      }),
    );
    expect(metricHtml).toMatch(/data-bi-panel="true"/);

    const tableHtml = renderToStaticMarkup(
      React.createElement(SortableDataTable<{ id: string; name: string }>, {
        rows: [{ id: '1', name: 'Alpha' }],
        columns: [{ key: 'name', label: 'Name' }],
        rowKey: 'id',
      }),
    );
    expect(tableHtml).toMatch(/data-bi-panel="auto-nested"/);

    for (const relPath of [
      'arc/blocks/mrr-waterfall/mrr-waterfall.tsx',
      'arc/blocks/budget-variance/budget-variance.tsx',
      'arc/blocks/small-multiples/small-multiples.tsx',
      'arc/blocks/kpi-drilldown/kpi-drilldown.tsx',
      'arc/blocks/revenue-globe/revenue-globe.tsx',
      'arc/blocks/office-map/office-map.tsx',
      'arc/blocks/activity-feed/activity-feed.tsx',
      'arc/blocks/uptime-status/uptime-status.tsx',
      'arc/blocks/pivot-builder/pivot-builder.tsx',
    ]) {
      expect(readRel(UI_KIT_SRC, relPath)).toMatch(/data-bi-panel="true"/);
    }

    const biShellLayouts = readRel(BI_SHELL_SRC, 'layouts.ts');
    expect(biShellLayouts).toContain('DashboardPanel');
    expect(biShellLayouts).toContain('PanelSurface');
    expect(biShellLayouts).toContain('BI_PANEL_SURFACE_CLASS');
  });

  test('5. foundation.css and factory-themes.css define opt-out-safe panel hover contract with zero layout shift', () => {
    const foundationCss = readRel(UI_KIT_SRC, 'arc/foundation.css');
    const factoryThemesCss = readRel(UI_KIT_SRC, 'theme/factory-themes.css');

    for (const token of [
      '--panel-hover-border',
      '--panel-hover-ring',
      '--panel-hover-elevation',
      '--panel-hover-shadow',
      '--panel-scroll-hover-border',
      '--panel-scroll-hover-ring',
      '--panel-scroll-hover-shadow',
      '--panel-transition',
    ]) {
      expect(foundationCss).toContain(`${token}:`);
    }

    expect(foundationCss).toContain('box-shadow: 0 0 0 1px var(--panel-hover-ring), var(--panel-hover-elevation);');
    expect(foundationCss).toContain(
      'box-shadow: 0 0 0 2px var(--panel-scroll-hover-ring), var(--panel-hover-elevation);',
    );
    expect(factoryThemesCss).toContain(
      ':root[data-palette="midnight"]:not([data-theme="light"])[data-contrast="high"]',
    );

    const panelSection = foundationCss.slice(
      foundationCss.indexOf('Unified Base Dashboard Panel Hover'),
    );
    expect(panelSection).not.toMatch(/\btransform\s*:/);
  });

  test('6. Runtime ScrollArea + ScrollThumb lifecycle updates data-scrollable and clears data-scroll-focus cleanly', () => {
    const harness = setupMiniDom();
    const root = createRoot(harness.rootContainer);
    try {
      const viewportBox: { current: FakeDomElement | null } = { current: null };
      const captureViewport = (el: HTMLDivElement | null) => {
        viewportBox.current = el as unknown as FakeDomElement | null;
      };

      act(() => {
        root.render(
          React.createElement(
            ScrollArea,
            { axis: 'vertical', viewportRef: captureViewport },
            React.createElement('div', null, 'Tall content'),
          ),
        );
      });

      const scrollRoot = harness.rootContainer.children[0] as FakeDomElement;
      const viewportEl = viewportBox.current!;
      expect(scrollRoot.getAttribute('data-scrollable')).toBe('false');

      viewportEl.clientHeight = 160;
      viewportEl.scrollHeight = 480;
      act(() => {
        harness.triggerResize();
      });
      expect(scrollRoot.getAttribute('data-scrollable')).toBe('true');
      expect(scrollRoot.getAttribute('data-scrollable-y')).toBe('true');

      viewportEl.scrollTop = 60;
      act(() => {
        viewportEl.dispatchSimpleEvent('scroll');
      });
      expect(scrollRoot.getAttribute('data-scroll-focus')).toBe('true');

      viewportEl.scrollHeight = 160;
      act(() => {
        harness.triggerResize();
      });
      expect(scrollRoot.getAttribute('data-scrollable')).toBe('false');
      expect(scrollRoot.getAttribute('data-scroll-focus')).toBeNull();
    } finally {
      act(() => {
        root.unmount();
      });
      harness.cleanup();
    }
  });

  test('7. NovaPulse domain panels adopt Base hover, unclipped plain grid slots, overlay overscroll traps, and SettingsModal split layout', () => {
    const gridCss = readRel(DOMAIN_WEB_SRC, 'components/workbench/DashboardGrid.module.css');
    expect(gridCss).toMatch(/\.panel\[data-surface='card'\]\s*\{[^}]*overflow:\s*clip;/);
    expect(gridCss).toMatch(/\.panel\[data-surface='plain'\]\s*\{[^}]*overflow:\s*visible;/);

    const todayTsx = readRel(DOMAIN_WEB_SRC, 'pages/TodayOverviewPage.tsx');
    expect((todayTsx.match(/data-bi-panel="true"/g) ?? []).length).toBeGreaterThanOrEqual(4);
    const todayCss = readRel(DOMAIN_WEB_SRC, 'pages/TodayOverviewPage.module.css');
    expect(todayCss).not.toMatch(/\.kpiCard:hover\s*\{[^}]*border-color:/);

    const projectDetailTsx = readRel(DOMAIN_WEB_SRC, 'pages/ProjectDetailPage.tsx');
    expect(projectDetailTsx).toContain('<div className={styles.costBlock} data-bi-panel="true">');
    expect(projectDetailTsx).toContain('<div className={styles.ledgerFrame} data-bi-panel="true">');

    const deptDetailTsx = readRel(DOMAIN_WEB_SRC, 'pages/DepartmentDetailPage.tsx');
    expect(deptDetailTsx).toContain('<div className={styles.chartBlock} data-bi-panel="true">');
    expect(deptDetailTsx).toContain('<div className={styles.costBlock} data-bi-panel="true">');

    const personDetailTsx = readRel(DOMAIN_WEB_SRC, 'pages/PersonDetailPage.tsx');
    expect(personDetailTsx).toContain('<div className={styles.costBlock} data-bi-panel="true">');
    expect(personDetailTsx).toContain('<div className={styles.chartBlock} data-bi-panel="true">');

    const funnelTsx = readRel(DOMAIN_WEB_SRC, 'pages/FunnelPage.tsx');
    expect(funnelTsx).toContain('data-bi-panel="true" data-testid="funnel-stages-card"');
    expect(funnelTsx).toContain('<ScrollArea axis="vertical" overscroll="contain" className={styles.settingsScroll}>');

    expect(readRel(DOMAIN_WEB_SRC, 'components/workbench/ChartAiInsight.tsx')).toContain(
      '<ScrollArea axis="vertical" overscroll="contain" className={styles.modalScroll}>',
    );
    expect(readRel(DOMAIN_WEB_SRC, 'components/workbench/SidebarFooter.tsx')).toMatch(
      /<ScrollArea[\s\S]*?overscroll="contain"[\s\S]*?className=\{styles\.menuScroll\}/,
    );
    expect(
      (readRel(DOMAIN_WEB_SRC, 'pages/ProjectsPage.tsx').match(
        /<ScrollArea axis="vertical" overscroll="contain" className=\{styles\.milestonePopScroll\}>/g,
      ) ?? []).length,
    ).toBe(2);

    // SettingsModal horizontal two-column split layout contract from Base
    const settingsCss = readRel(BI_SHELL_SRC, 'components/SettingsModal.module.css');
    expect(settingsCss).toContain('.content[data-flush="true"] > .dialogBody.dialogBody');
    expect(settingsCss).toContain('.splitLayout');
    expect(settingsCss).toMatch(/\.splitLayout\s*\{[^}]*flex-direction:\s*row;/);
    const settingsTsx = readRel(BI_SHELL_SRC, 'components/SettingsModal.tsx');
    expect(settingsTsx).toContain('styles.splitLayout');
  });
});
