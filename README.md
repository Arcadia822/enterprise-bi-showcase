# NovaPulse BI · 星澜经营驾驶舱

A pure-frontend, zero-backend interactive enterprise BI showcase powered by **React 19 + DuckDB-WASM + Apache Parquet + In-Browser V3 RBAC/RLS Permissions Sandbox**.

All company identities, departments, personnel, clients, contracts, and financial figures are **100% fictional, deterministically generated demonstration data**.

## Highlights

- **Browser-First SPA + Minimal AI Proxy**: All BI analytics, DuckDB-WASM queries, and V3 RBAC/RLS permissions run entirely in the browser with static Parquet assets. The AI Assistant connects to a real OpenAI-compatible MaaS model via a single server-side Vercel Function (`api/ai/chat.ts`) configured strictly through server environment variables (`*_MAAS_BASE_URL` / `MAAS_BASE_URL` / `FACTORY_API_BASE_URL`, `*_MAAS_API_KEY` / `MAAS_API_KEY` / `FACTORY_API_KEY`, and `*_MAAS_MODEL` / `MAAS_MODEL` / `AI_MODEL`) — never exposed to the browser bundle and with zero client-side key overrides.
- **In-Browser Lakehouse Analytics (DuckDB-WASM)**: Loads real Apache Parquet slices from `public/showcase-data/` into DuckDB-WASM for instant multi-dimensional SQL aggregation, pivot exploration, drill-down search, and sales/delivery funnel analysis.
- **Interactive V3 Permissions & Row-Level Security Sandbox**:
  - Switch between **5 built-in personas** in one click from the sidebar or simulated login page:
    1. `超级管理员 · 林致远` (Full executive access + V3 Permissions Workbench)
    2. `亚太大区总监 · 苏明月` (Org-scoped to 亚太大区交付部)
    3. `项目交付经理 · 陈景行` (Org-scoped to 东南亚与中东方案部, labor cost restricted)
    4. `财务分析师 · 周安宁` (Group-wide collections, AR, budget & cashflow focus)
    5. `受限访客 · 顾晓禾` (Minimal read-only overview & activities scoped to 美洲行业部)
  - Edit roles, page visibility grants, and Tab-3 Row-Level Security (RLS) condition trees directly in `/permissions` — persisted in `localStorage` and compiled in real time via `@local-bi/platform-core/permissions`.
  - Click **「重置演示数据 / Reset Demo Data」** at any time to restore the default sandbox state.

## Quick Start

```bash
pnpm install
pnpm run dev
```

## Scripts

| Command | Description |
| --- | --- |
| `pnpm run dev` | Start Vite dev server |
| `pnpm run build` | Type-check and build pure static bundle to `apps/web/dist` |
| `pnpm run typecheck` | Run TypeScript checks across all workspace packages |
| `pnpm run test` | Run unit and sandbox integration tests |
| `pnpm run generate:data` | Deterministically regenerate Parquet files and manifest in `apps/web/public/showcase-data/` |
| `pnpm run lint:scrollbars` | Verify custom scrollbar CSS standard compliance |
| `pnpm run audit:anonymization` | Scan source files, Parquet lakehouse contents, and `dist/` artifacts for zero data leakage |

## Project Structure

```text
apps/web/                     Pure static Vite + React 19 SPA entry & DuckDB-WASM bundles
domains/novapulse/            NovaPulse BI domain views, selectors, taxonomy & permissions catalog
packages/analytics-core/      DuckDB-WASM worker engine, wave loader, query compiler & search DSL
packages/app-shell/           Application shell facade
packages/bi-shell/            Shell layout, auth/persona runtime & V3 Permissions Workbench UI
packages/contracts/           Shared TypeScript types & V3 RLS contracts
packages/platform-core/       Browser-safe V3 RLS compiler & permissions resolver
packages/ui-kit/              Design system, charts, tables, filter bars & dialogs
scripts/                      Deterministic Parquet generator, scrollbar linter & anonymization audit gate
```
