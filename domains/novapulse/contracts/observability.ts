import type { DomainObservabilitySpec } from '@local-bi/contracts';

export const NOVAPULSE_OBSERVABILITY_SPEC = {
  schemaVersion: 1,
  services: [
    {
      id: 'bi-web',
      nameZh: '星澜经营驾驶舱（NovaPulse BI）',
      nameEn: 'NovaPulse BI Workbench',
      detailZh: '纯前端经营总览、多维台账与可视化报表',
      detailEn: 'Static SPA · Executive Analytics Workbench',
      signalSource: 'api',
    },
    {
      id: 'parquet-lakehouse',
      nameZh: '浏览器内 DuckDB-WASM 湖仓引擎',
      nameEn: 'In-Browser DuckDB-WASM Lakehouse',
      detailZh: '静态 Apache Parquet 切片加载与本地 SQL 聚合',
      detailEn: 'Static Apache Parquet slices & in-browser SQL',
      signalSource: 'batch',
    },
    {
      id: 'cashflow-engine',
      nameZh: '现金流核算视图',
      nameEn: 'Cashflow Calculation Engine',
      detailZh: '经营净现金流汇总与不可变演示快照版本',
      detailEn: 'Net cashflow & immutable showcase snapshot',
      signalSource: 'release',
    },
    {
      id: 'v3-rls-sandbox',
      nameZh: 'V3 权限沙盒与行级安全编译',
      nameEn: 'V3 Permissions & RLS Sandbox',
      detailZh: '支持页面可见性、角色分配与行级条件树实时生效',
      detailEn: 'Live roles, page grants & row-level condition trees',
      signalSource: 'auth',
    },
  ],
  metricExplanations: [
    {
      id: 'static-lakehouse',
      titleZh: '纯静态 Apache Parquet 湖仓与 DuckDB-WASM 查询',
      titleEn: 'Static Apache Parquet Lakehouse & DuckDB-WASM',
      descriptionZh:
        '全部展示数据以脱敏后的确定性虚拟台账打包为静态 Parquet 文件，浏览器端通过 DuckDB-WASM 实时编译并执行多维汇总、透视与漏斗查询，零后端依赖。',
      descriptionEn:
        'All showcase datasets are deterministically generated fictional ledgers stored as static Parquet files and queried directly in-browser via DuckDB-WASM with zero backend dependencies.',
      thresholdLabelZh: '纯静态 · 零后端',
      thresholdLabelEn: 'Static · Zero Backend',
    },
    {
      id: 'v3-permissions',
      titleZh: 'V3 权限引擎与实时角色切换沙盒',
      titleEn: 'V3 Permissions Engine & Live Persona Sandbox',
      descriptionZh:
        '支持在浏览器内实时编辑角色、页面授权与数据源行级规则（localStorage 持久化），切换不同角色身份后立即生效并支持一键重置默认演示数据。',
      descriptionEn:
        'Edit roles, page grants, and row-level data source policies directly in-browser (persisted in localStorage) with instant effect across persona switches and one-click reset.',
      thresholdLabelZh: '实时编译 · 一键重置',
      thresholdLabelEn: 'Live Compile · One-Click Reset',
    },
  ],
  alertThresholds: {
    rollbackSlaMs: 1000,
    batchWindow: '19:00',
    gate3MaxDropRatio: 0.2,
    gate3MaxSpikeMultiplier: 3.0,
    gate4MinMappingRate: 0.99,
    gate5MaxTolerance: 0.01,
    killSwitchSlaMinutes: 15,
  },
} satisfies DomainObservabilitySpec;
