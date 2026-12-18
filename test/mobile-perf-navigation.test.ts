import { describe, expect, test } from 'bun:test';
import { resolveVendorChunk } from '../apps/web/vite.config.ts';
import { createPreloadableRoute } from '../domains/novapulse/web/lib/route-preload.tsx';

describe('Mobile SPA Navigation & Chunk Consolidation Performance', () => {
  test('createPreloadableRoute deduplicates concurrent preloads and renders synchronously once resolved', async () => {
    let calls = 0;
    const DummyPage = () => null;
    let resolveGate!: (mod: { default: typeof DummyPage }) => void;
    const pending = new Promise<{ default: typeof DummyPage }>((resolve) => {
      resolveGate = resolve;
    });
    const route = createPreloadableRoute(() => {
      calls += 1;
      return pending;
    });

    expect(route.isLoaded()).toBe(false);
    const p1 = route.preload();
    const p2 = route.preload();
    const p3 = route.preload();
    expect(calls).toBe(1);
    expect(route.isLoaded()).toBe(false);

    resolveGate({ default: DummyPage });
    await Promise.all([p1, p2, p3]);
    expect(calls).toBe(1);
    expect(route.isLoaded()).toBe(true);

    // Once resolved, invoking Component returns the concrete component element (not React.lazy)
    const rendered = route.Component({});
    expect((rendered as { type?: unknown })?.type).toBe(DummyPage);

    // Subsequent preload reuses resolved component without re-invoking loader
    await route.preload();
    expect(calls).toBe(1);
  });

  test('createPreloadableRoute resets React.lazy wrapper after transient failure so subsequent renders recover', async () => {
    let attempts = 0;
    const RecoveredPage = () => null;
    const flaky = createPreloadableRoute(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('transient mobile network drop');
      }
      return { default: RecoveredPage };
    });

    // Capture initial React.lazy element before failure
    const lazyBeforeFail = (flaky.Component({}) as { type?: unknown })?.type;
    expect(lazyBeforeFail).toBeDefined();

    // First attempt fails -> must reset both inFlight and LazyFallback
    await expect(flaky.preload()).rejects.toThrow('transient mobile network drop');
    expect(flaky.isLoaded()).toBe(false);

    // Lazy wrapper must be replaced with a fresh React.lazy instance so React does not replay cached rejection
    const lazyAfterFail = (flaky.Component({}) as { type?: unknown })?.type;
    expect(lazyAfterFail).toBeDefined();
    expect(lazyAfterFail).not.toBe(lazyBeforeFail);

    // Second attempt succeeds and renders concrete component synchronously
    await flaky.preload();
    expect(attempts).toBe(2);
    expect(flaky.isLoaded()).toBe(true);
    expect((flaky.Component({}) as { type?: unknown })?.type).toBe(RecoveredPage);
  });

  test('createPreloadableRoute honors syncResolver immediately when a shared bundle is already in memory', () => {
    let loaderCalled = false;
    const SiblingPage = () => null;
    let sharedBundle: { readonly SiblingPage: typeof SiblingPage } | null = null;

    const siblingRoute = createPreloadableRoute(
      async () => {
        loaderCalled = true;
        return { default: SiblingPage };
      },
      () => sharedBundle?.SiblingPage ?? null,
    );

    expect(siblingRoute.isLoaded()).toBe(false);
    sharedBundle = { SiblingPage };
    expect(siblingRoute.isLoaded()).toBe(true);
    expect((siblingRoute.Component({}) as { type?: unknown })?.type).toBe(SiblingPage);
    expect(loaderCalled).toBe(false);
  });

  test('resolveVendorChunk keeps pages, workspace-pages-bundle, and DuckDB out of eager manual chunks', () => {
    expect(resolveVendorChunk('/repo/domains/novapulse/web/lib/workspace-pages-bundle.ts')).toBeUndefined();
    expect(resolveVendorChunk('/repo/domains/novapulse/web/pages/ProjectsPage.tsx')).toBeUndefined();
    expect(resolveVendorChunk('/repo/domains/novapulse/web/pages/TodayOverviewPage.tsx')).toBeUndefined();
    expect(resolveVendorChunk('/repo/domains/novapulse/web/pages/PermissionsPage.tsx')).toBeUndefined();
    expect(resolveVendorChunk('/repo/packages/bi-shell/src/pages/LoginPage.tsx')).toBeUndefined();
    expect(resolveVendorChunk('/repo/node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser.mjs')).toBeUndefined();
    expect(resolveVendorChunk('/repo/node_modules/apache-arrow/Arrow.dom.mjs')).toBeUndefined();
  });
});
