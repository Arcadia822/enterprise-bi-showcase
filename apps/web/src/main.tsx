import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/geist';
import '@local-bi/app-shell/shell.css';
import { registerDefaultDuckDbBundles } from '@local-bi/analytics-core';
import { AppShell } from '@local-bi/app-shell/shell';
import { installShowcaseMockApi } from '../../../domains/novapulse/web/showcase/mock-api.ts';
import { getShowcaseSandboxEngine } from '../../../domains/novapulse/web/showcase/sandbox-store.ts';
import { activeDomainId, resolveDomainPlugin } from './domain-registry.ts';
import { LOCAL_DUCKDB_BUNDLES } from './duckdb-bundles.ts';

const showcaseFetch = installShowcaseMockApi();
registerDefaultDuckDbBundles(LOCAL_DUCKDB_BUNDLES);

// Start loading static showcase JSON payloads (manifest, directory, bootstrap) immediately in
// parallel with React boot so auth & data hydration avoid a multi-hop sequential waterfall.
void getShowcaseSandboxEngine().ensureLoaded().catch(() => undefined);
const activeDomain =
  (typeof import.meta.env.VITE_BI_DOMAIN === 'string'
    ? import.meta.env.VITE_BI_DOMAIN.trim()
    : '') || activeDomainId;
const plugin = resolveDomainPlugin(activeDomain);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppShell
      plugin={plugin}
      auth={{
        enabled: true,
        fetchImpl: showcaseFetch,
        heartbeatIntervalMs: 300_000,
      }}
    />
  </StrictMode>,
);
