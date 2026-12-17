import type { BiDomainPlugin, Locale } from '@local-bi/contracts';
import { formatTaxonomyEnumLabel } from '../contracts/domain-taxonomy.ts';
import { NOVAPULSE_OBSERVABILITY_SPEC } from '../contracts/observability.ts';
import { novapulseShellConfig } from './App.tsx';

const NAV_LABELS: Record<string, { zh: string; en: string }> = {
  overview: { zh: '经营总览', en: 'Overview' },
  'overview-month': { zh: '当月概览', en: 'Month Overview' },
  'overview-today': { zh: '最新日动态', en: 'Latest Workday' },
  departments: { zh: '部门损益', en: 'Departments' },
  projects: { zh: '项目台账', en: 'Projects' },
  clients: { zh: '客户', en: 'Clients' },
  'dept-table': { zh: '部门数据表', en: 'Departments Table' },
  'people-table': { zh: '人员数据表', en: 'People Table' },
  'people-cost': { zh: '人员成本', en: 'People & Cost' },
  'manager-efficiency': { zh: '经理人效', en: 'Manager Efficiency' },
  activities: { zh: '动态', en: 'Activities' },
  pivot: { zh: '透视分析', en: 'Pivot' },
  funnel: { zh: '漏斗分析', en: 'Funnel Analysis' },
};

export const novapulseWebPlugin: BiDomainPlugin = {
  domainId: 'novapulse',
  storagePrefix: 'novapulse_bi',
  brand: {
    name: 'NovaPulse BI',
    shortName: 'NPB',
    defaultLocale: 'zh',
    disclaimer: {
      zh: '星澜经营驾驶舱（纯前端交互演示环境）：全部组织、人员、客户与财务数据均为 100% 虚构演示台账。',
      en: 'NovaPulse BI interactive showcase: all organizations, people, clients, and financial figures are 100% fictional demonstration data.',
    },
  },
  navigation: {
    defaultRoute: 'overview-today',
    items: Object.entries(NAV_LABELS).map(([id, label], index) => ({
      id,
      menuCode: id,
      label,
      order: index + 1,
    })),
  },
  search: {
    fieldAliases: {
      部门: 'attribution_dept',
      合同: 'contract_no',
      科目: 'cashflow_item',
      方向: 'direction',
    },
  },
  i18n: {
    formatEnumLabel: (group: string, code: string, locale: Locale) =>
      formatTaxonomyEnumLabel(group, code, locale),
  },
  sampleSummary: [
    {
      id: 'departments',
      label: { zh: '业务部门数', en: 'Departments' },
      value: '6',
      tone: 'neutral',
    },
    {
      id: 'projects',
      label: { zh: '演示项目数', en: 'Showcase Projects' },
      value: '45',
      tone: 'positive',
    },
    {
      id: 'clients',
      label: { zh: '虚构客户数', en: 'Fictional Clients' },
      value: '18',
      tone: 'neutral',
    },
  ],
  getPageTitle: ({ locale, routeId }) =>
    routeId === 'permissions'
      ? locale === 'zh'
        ? '权限管理'
        : 'Permissions'
      : (NAV_LABELS[routeId] ?? NAV_LABELS['overview-today'])[locale],
  shell: novapulseShellConfig,
  observability: NOVAPULSE_OBSERVABILITY_SPEC,
};
