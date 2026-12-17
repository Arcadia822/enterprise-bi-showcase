import type {
  DataSourceConditionOperatorV3,
  DataSourceExpressionOperator,
  DomainPermissionDataSourceFieldMeta,
  DomainPermissionDataSourceMeta,
  DomainPermissionDeptMeta,
  DomainPermissionOrgHierarchyNode,
  DomainPermissionPageMeta,
  DomainPermissionsCatalog,
  DomainPermissionSidebarGroupMeta,
  DomainPermissionSidebarParentMeta,
  DomainPermissionUserAttributeMeta,
  DomainPermissionVariableMeta,
  OrgTreeMatchMode,
  PageVariableHeaderBinding,
} from '@local-bi/contracts';
import {
  NOVAPULSE_BUDGET_REVIEW_STATUSES,
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_CASHFLOW_ITEMS,
  NOVAPULSE_COLLECTION_STATUSES,
  NOVAPULSE_CONTRACT_STATUSES,
  NOVAPULSE_DEPT_REGIONS,
  NOVAPULSE_EXPENSE_APPROVAL_STATUSES,
  NOVAPULSE_EXPENSE_CATEGORIES,
  NOVAPULSE_L2_DEPARTMENTS,
  NOVAPULSE_L3_DEPARTMENTS,
  NOVAPULSE_OPPORTUNITY_STATUSES,
  NOVAPULSE_OUTFLOW_BUCKETS,
  NOVAPULSE_PROJECT_STATES,
  NOVAPULSE_RD_SOURCE_ORG,
  NOVAPULSE_REGIONS,
  NOVAPULSE_RISK_LEVELS,
} from './domain-taxonomy.ts';

export const NOVAPULSE_DATA_SOURCE_KEYS = [
  'contracts',
  'collections',
  'expenses',
  'budget_reviews',
  'labor_cost',
  'period_expenses',
] as const;

export type NovaPulseDataSourceKey = (typeof NOVAPULSE_DATA_SOURCE_KEYS)[number];

function dedupAliases(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const trimmed = val.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export const NOVAPULSE_PERMISSION_SIDEBAR_GROUPS: readonly DomainPermissionSidebarGroupMeta[] = [
  {
    id: 'base',
    label: { zh: '基础页面', en: 'Base' },
    ungrouped: true,
  },
  {
    id: 'dashboards',
    label: { zh: '仪表盘', en: 'Dashboards' },
  },
  {
    id: 'tables',
    label: { zh: '数据表', en: 'Data Tables' },
  },
  {
    id: 'tools',
    label: { zh: '工具', en: 'Tools' },
  },
];

export const NOVAPULSE_PERMISSION_SIDEBAR_PARENTS: readonly DomainPermissionSidebarParentMeta[] = [
  {
    id: 'overview-group',
    sidebarGroup: 'base',
    label: { zh: '概览', en: 'Overview' },
  },
];

const ORG_DEPT_HEADER_BINDING: PageVariableHeaderBinding = {
  variableKey: 'org_dept',
  slot: 'primary',
  controlType: 'segmented',
  paramKey: 'departmentScope',
  requiredForVisibility: true,
};

export const NOVAPULSE_PERMISSION_PAGES: readonly DomainPermissionPageMeta[] = [
  {
    id: 'overview-today',
    group: 'overview',
    sidebarGroup: 'base',
    parentNodeId: 'overview-group',
    label: { zh: '今日概览', en: 'Today Overview' },
    shortLabel: { zh: '今日', en: 'Today' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'overview-month',
    group: 'overview',
    sidebarGroup: 'base',
    parentNodeId: 'overview-group',
    label: { zh: '本月概览', en: 'Month Overview' },
    shortLabel: { zh: '本月', en: 'Month' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'overview',
    group: 'overview',
    sidebarGroup: 'base',
    parentNodeId: 'overview-group',
    label: { zh: '全年概览', en: 'Annual Overview' },
    shortLabel: { zh: '全年', en: 'Full Year' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'departments',
    group: 'core',
    sidebarGroup: 'dashboards',
    label: { zh: '部门', en: 'Departments' },
    shortLabel: { zh: '部门', en: 'Departments' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'people-cost',
    group: 'analytics',
    sidebarGroup: 'dashboards',
    label: { zh: '人员成本', en: 'People & Cost' },
    shortLabel: { zh: '人员成本', en: 'People & Cost' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'manager-efficiency',
    group: 'analytics',
    sidebarGroup: 'dashboards',
    label: { zh: '经理人效', en: 'Manager Efficiency' },
    shortLabel: { zh: '经理人效', en: 'Manager Efficiency' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'projects',
    group: 'core',
    sidebarGroup: 'tables',
    label: { zh: '项目', en: 'Projects' },
    shortLabel: { zh: '项目', en: 'Projects' },
    supportsVariableFilter: false,
    variableKeys: [],
    headerBindings: [],
  },
  {
    id: 'clients',
    group: 'core',
    sidebarGroup: 'tables',
    label: { zh: '客户', en: 'Clients' },
    shortLabel: { zh: '客户', en: 'Clients' },
    supportsVariableFilter: false,
    variableKeys: [],
    headerBindings: [],
  },
  {
    id: 'dept-table',
    group: 'core',
    sidebarGroup: 'tables',
    label: { zh: '部门数据表', en: 'Departments Table' },
    shortLabel: { zh: '部门', en: 'Departments' },
    supportsVariableFilter: false,
    variableKeys: [],
    headerBindings: [],
  },
  {
    id: 'people-table',
    group: 'core',
    sidebarGroup: 'tables',
    label: { zh: '人员数据表', en: 'People Table' },
    shortLabel: { zh: '人员', en: 'People' },
    supportsVariableFilter: false,
    variableKeys: [],
    headerBindings: [],
  },
  {
    id: 'pivot',
    group: 'analytics',
    sidebarGroup: 'tools',
    label: { zh: '透视分析', en: 'Pivot Analysis' },
    shortLabel: { zh: '透视分析', en: 'Pivot Analysis' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'funnel',
    group: 'analytics',
    sidebarGroup: 'tools',
    label: { zh: '漏斗分析', en: 'Funnel Analysis' },
    shortLabel: { zh: '漏斗分析', en: 'Funnel Analysis' },
    supportsVariableFilter: true,
    variableKeys: ['org_dept'],
    headerBindings: [ORG_DEPT_HEADER_BINDING],
  },
  {
    id: 'project-detail',
    group: 'detail',
    derivedFromPages: ['projects', 'funnel'],
    label: { zh: '项目详情', en: 'Project Detail' },
  },
  {
    id: 'person-detail',
    group: 'detail',
    derivedFromPages: ['people-cost', 'manager-efficiency', 'people-table'],
    label: { zh: '人员详情', en: 'Person Detail' },
  },
  {
    id: 'department-detail',
    group: 'detail',
    derivedFromPages: ['departments', 'dept-table', 'funnel'],
    label: { zh: '部门详情', en: 'Department Detail' },
  },
  {
    id: 'client-detail',
    group: 'detail',
    derivedFromPages: ['clients'],
    label: { zh: '客户详情', en: 'Client Detail' },
  },
];

const L1_LABEL_BY_KEY = new Map<string, { readonly zh: string; readonly en: string }>([
  ...NOVAPULSE_BUSINESS_UNITS.map(
    (bu) => [bu.key, { zh: bu.labelZh, en: bu.labelEn }] as const,
  ),
  [
    NOVAPULSE_RD_SOURCE_ORG.key,
    { zh: NOVAPULSE_RD_SOURCE_ORG.labelZh, en: NOVAPULSE_RD_SOURCE_ORG.labelEn },
  ],
]);

function buildL2Aliases(l2: (typeof NOVAPULSE_L2_DEPARTMENTS)[number]): string[] {
  const l1Label = L1_LABEL_BY_KEY.get(l2.l1Key);
  const extraAliases: string[] = [];
  if (l1Label) {
    extraAliases.push(`${l1Label.zh} - ${l2.labelZh}`, `${l1Label.en} - ${l2.labelEn}`);
  }
  return dedupAliases([
    `${l2.l1Key}::${l2.labelZh}`,
    l2.key,
    l2.canonicalId,
    l2.labelZh,
    l2.labelEn,
    ...l2.sourceAliases,
    ...extraAliases,
  ]);
}

const L2_BY_KEY = new Map<string, (typeof NOVAPULSE_L2_DEPARTMENTS)[number]>(
  NOVAPULSE_L2_DEPARTMENTS.map((l2) => [l2.key, l2]),
);

function buildL3Aliases(l3: (typeof NOVAPULSE_L3_DEPARTMENTS)[number]): string[] {
  const l1Label = L1_LABEL_BY_KEY.get(l3.l1Key);
  const l2 = L2_BY_KEY.get(l3.l2Key);
  const l2LabelZh = l2?.labelZh ?? l3.l2Key;
  const l2LabelEn = l2?.labelEn ?? l3.l2Key;
  const extraAliases: string[] = [];
  if (l1Label) {
    extraAliases.push(
      `${l1Label.zh} - ${l2LabelZh} - ${l3.labelZh}`,
      `${l1Label.en} - ${l2LabelEn} - ${l3.labelEn}`,
      `${l1Label.zh} / ${l2LabelZh} / ${l3.labelZh}`,
    );
  }
  return dedupAliases([
    `${l3.l1Key}::${l2LabelZh}::${l3.labelZh}`,
    `l3:${l3.l1Key}:${l2LabelZh}:${l3.labelZh}`,
    l3.key,
    l3.canonicalId,
    l3.labelZh,
    l3.labelEn,
    ...l3.sourceAliases,
    ...extraAliases,
  ]);
}

export const NOVAPULSE_PERMISSION_DEPARTMENTS: readonly DomainPermissionDeptMeta[] = [
  ...NOVAPULSE_BUSINESS_UNITS.map(
    (bu): DomainPermissionDeptMeta => ({
      key: bu.key,
      canonicalId: bu.canonicalId,
      label: { zh: bu.labelZh, en: bu.labelEn },
      level: 1,
      aliases: dedupAliases([
        bu.key,
        bu.canonicalId,
        bu.sandboxDeptId,
        bu.labelZh,
        bu.labelEn,
        bu.sandboxLabelZh,
        bu.sandboxLabelEn,
        ...bu.sourceAliases,
      ]),
    }),
  ),
  {
    key: NOVAPULSE_RD_SOURCE_ORG.key,
    canonicalId: NOVAPULSE_RD_SOURCE_ORG.canonicalId,
    label: { zh: NOVAPULSE_RD_SOURCE_ORG.labelZh, en: NOVAPULSE_RD_SOURCE_ORG.labelEn },
    level: 1,
    aliases: dedupAliases([
      NOVAPULSE_RD_SOURCE_ORG.key,
      NOVAPULSE_RD_SOURCE_ORG.canonicalId,
      NOVAPULSE_RD_SOURCE_ORG.sandboxDeptId,
      NOVAPULSE_RD_SOURCE_ORG.labelZh,
      NOVAPULSE_RD_SOURCE_ORG.labelEn,
      NOVAPULSE_RD_SOURCE_ORG.sandboxLabelZh,
      NOVAPULSE_RD_SOURCE_ORG.sandboxLabelEn,
      ...NOVAPULSE_RD_SOURCE_ORG.sourceAliases,
    ]),
  },
  ...NOVAPULSE_L2_DEPARTMENTS.map(
    (l2): DomainPermissionDeptMeta => ({
      key: `${l2.l1Key}::${l2.labelZh}`,
      canonicalId: l2.canonicalId,
      label: { zh: l2.labelZh, en: l2.labelEn },
      level: 2,
      parentKey: l2.l1Key,
      aliases: buildL2Aliases(l2),
    }),
  ),
  ...NOVAPULSE_L3_DEPARTMENTS.map((l3): DomainPermissionDeptMeta => {
    const l2 = L2_BY_KEY.get(l3.l2Key);
    const l2LabelZh = l2?.labelZh ?? l3.l2Key;
    return {
      key: `${l3.l1Key}::${l2LabelZh}::${l3.labelZh}`,
      canonicalId: l3.canonicalId,
      label: { zh: l3.labelZh, en: l3.labelEn },
      level: 3,
      parentKey: `${l3.l1Key}::${l2LabelZh}`,
      aliases: buildL3Aliases(l3),
    };
  }),
];

export const NOVAPULSE_PERMISSION_ORG_NODES: readonly DomainPermissionOrgHierarchyNode[] = [
  ...NOVAPULSE_BUSINESS_UNITS.map(
    (bu): DomainPermissionOrgHierarchyNode => ({
      key: bu.key,
      canonicalId: bu.canonicalId,
      label: { zh: bu.labelZh, en: bu.labelEn },
      level: 1,
      aliases: dedupAliases([
        bu.key,
        bu.canonicalId,
        bu.sandboxDeptId,
        bu.labelZh,
        bu.labelEn,
        bu.sandboxLabelZh,
        bu.sandboxLabelEn,
        ...bu.sourceAliases,
      ]),
    }),
  ),
  {
    key: NOVAPULSE_RD_SOURCE_ORG.key,
    canonicalId: NOVAPULSE_RD_SOURCE_ORG.canonicalId,
    label: { zh: NOVAPULSE_RD_SOURCE_ORG.labelZh, en: NOVAPULSE_RD_SOURCE_ORG.labelEn },
    level: 1,
    aliases: dedupAliases([
      NOVAPULSE_RD_SOURCE_ORG.key,
      NOVAPULSE_RD_SOURCE_ORG.canonicalId,
      NOVAPULSE_RD_SOURCE_ORG.sandboxDeptId,
      NOVAPULSE_RD_SOURCE_ORG.labelZh,
      NOVAPULSE_RD_SOURCE_ORG.labelEn,
      NOVAPULSE_RD_SOURCE_ORG.sandboxLabelZh,
      NOVAPULSE_RD_SOURCE_ORG.sandboxLabelEn,
      ...NOVAPULSE_RD_SOURCE_ORG.sourceAliases,
    ]),
  },
  ...NOVAPULSE_L2_DEPARTMENTS.map((l2): DomainPermissionOrgHierarchyNode => {
    const l1Label = L1_LABEL_BY_KEY.get(l2.l1Key);
    return {
      key: `${l2.l1Key}::${l2.labelZh}`,
      canonicalId: l2.canonicalId,
      label: { zh: l2.labelZh, en: l2.labelEn },
      fullLabel: l1Label
        ? { zh: `${l1Label.zh} - ${l2.labelZh}`, en: `${l1Label.en} - ${l2.labelEn}` }
        : { zh: l2.labelZh, en: l2.labelEn },
      level: 2,
      parentKey: l2.l1Key,
      aliases: buildL2Aliases(l2),
    };
  }),
  ...NOVAPULSE_L3_DEPARTMENTS.map((l3): DomainPermissionOrgHierarchyNode => {
    const l1Label = L1_LABEL_BY_KEY.get(l3.l1Key);
    const l2 = L2_BY_KEY.get(l3.l2Key);
    const l2LabelZh = l2?.labelZh ?? l3.l2Key;
    const l2LabelEn = l2?.labelEn ?? l3.l2Key;
    return {
      key: `${l3.l1Key}::${l2LabelZh}::${l3.labelZh}`,
      canonicalId: l3.canonicalId,
      label: { zh: l3.labelZh, en: l3.labelEn },
      fullLabel: l1Label
        ? {
            zh: `${l1Label.zh} - ${l2LabelZh} - ${l3.labelZh}`,
            en: `${l1Label.en} - ${l2LabelEn} - ${l3.labelEn}`,
          }
        : { zh: `${l2LabelZh} - ${l3.labelZh}`, en: `${l2LabelEn} - ${l3.labelEn}` },
      level: 3,
      parentKey: `${l3.l1Key}::${l2LabelZh}`,
      aliases: buildL3Aliases(l3),
    };
  }),
];

export const NOVAPULSE_PERMISSION_VARIABLES: readonly DomainPermissionVariableMeta[] = [
  {
    key: 'org_dept',
    kind: 'org_hierarchy',
    label: { zh: '业务部门', en: 'Department' },
    description: {
      zh: '按任意层级组织架构控制当前页面顶部筛选器与可见数据范围',
      en: 'Controls Custom Header department filter and visible data scope across arbitrary org hierarchy depth',
    },
    defaultHeaderBinding: {
      slot: 'primary',
      controlType: 'segmented',
      paramKey: 'departmentScope',
      requiredForVisibility: true,
    },
    supportedOrgModes: ['self_and_descendants', 'ancestors_self_and_descendants'],
    supportedDynamicBindings: ['user.orgSubtree', 'user.orgAncestorsAndSubtree'],
    nodes: NOVAPULSE_PERMISSION_ORG_NODES,
  },
];

export const NOVAPULSE_DATA_SOURCE_USER_ATTRIBUTES: readonly DomainPermissionUserAttributeMeta[] = [
  {
    key: 'user.userId',
    label: { zh: '用户 ID', en: 'User ID' },
    valueType: 'scalar',
  },
  {
    key: 'user.openId',
    label: { zh: '成员账号 ID', en: 'Account ID' },
    valueType: 'scalar',
  },
  {
    key: 'user.email',
    label: { zh: '用户邮箱', en: 'User Email' },
    valueType: 'scalar',
  },
  {
    key: 'user.name',
    label: { zh: '用户姓名', en: 'User Name' },
    valueType: 'scalar',
  },
  {
    key: 'user.orgSubtree',
    label: { zh: '所属组织及下级', en: 'User Org & Subtree' },
    valueType: 'org_hierarchy',
  },
];

const V3_ORG_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'org_matches_user',
  'org_exact',
  'org_self_and_descendants',
];

const V3_ORG_TREE_MODES: readonly OrgTreeMatchMode[] = [
  'exact',
  'self_and_descendants',
  'self_and_ancestors',
  'ancestors_self_and_descendants',
];

const V3_USER_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'is_current_user',
  'eq',
  'neq',
  'in',
  'not_in',
];

const V3_ENUM_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'eq',
  'in',
  'neq',
  'not_in',
  'is_empty',
  'is_not_empty',
];

const V3_ENUM_WITH_CONTAINS_OPERATORS: readonly (
  | DataSourceExpressionOperator
  | DataSourceConditionOperatorV3
)[] = ['eq', 'in', 'neq', 'not_in', 'contains', 'not_contains', 'is_empty', 'is_not_empty'];

const V3_STRING_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'eq',
  'neq',
  'in',
  'not_in',
  'contains',
  'not_contains',
  'is_empty',
  'is_not_empty',
];

const V3_MONTH_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'eq',
  'neq',
  'in',
  'not_in',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'not_contains',
  'is_empty',
  'is_not_empty',
];

const V3_NUMBER_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_empty',
  'is_not_empty',
];

const V3_DATE_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_empty',
  'is_not_empty',
];

const V3_BOOLEAN_OPERATORS: readonly (DataSourceExpressionOperator | DataSourceConditionOperatorV3)[] = [
  'eq',
  'neq',
  'is_empty',
  'is_not_empty',
];

const DEPT_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'dept',
  legacyKeys: ['l2_dept'],
  label: { zh: '组织', en: 'Organization' },
  type: 'org_hierarchy',
  operators: V3_ORG_OPERATORS,
  supportedOrgTreeModes: V3_ORG_TREE_MODES,
};

const ACCOUNT_MANAGER_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'account_manager_id',
  label: { zh: '客户经理', en: 'Account Manager' },
  type: 'user_id',
  operators: V3_USER_OPERATORS,
};

const PM_USER_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'pm_user_id',
  label: { zh: '项目经理', en: 'Project Manager' },
  type: 'user_id',
  operators: V3_USER_OPERATORS,
};

const OWNER_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'owner',
  label: { zh: '负责人', en: 'Owner' },
  type: 'user_id',
  operators: V3_USER_OPERATORS,
};

const REVIEWER_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'reviewer_id',
  label: { zh: '评审人', en: 'Reviewer' },
  type: 'user_id',
  operators: V3_USER_OPERATORS,
};

const REGION_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'region',
  label: { zh: '区域', en: 'Region' },
  type: 'enum',
  enumOptions: NOVAPULSE_REGIONS.map((r) => ({
    value: r.key,
    label: { zh: r.labelZh, en: r.labelEn },
  })),
  operators: V3_ENUM_WITH_CONTAINS_OPERATORS,
};

const CITY_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'city',
  label: { zh: '城市', en: 'City' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const CONTRACT_STATUS_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'contract_status',
  label: { zh: '合同状态', en: 'Contract Status' },
  type: 'enum',
  enumOptions: NOVAPULSE_CONTRACT_STATUSES.map((s) => ({
    value: s.key,
    label: { zh: s.labelZh, en: s.labelEn },
  })),
  operators: V3_ENUM_WITH_CONTAINS_OPERATORS,
};

const PROJECT_STAGE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'stage',
  label: { zh: '项目阶段', en: 'Project Stage' },
  type: 'enum',
  enumOptions: NOVAPULSE_PROJECT_STATES.map((s) => ({
    value: s.key,
    label: { zh: s.labelZh, en: s.labelEn },
  })),
  operators: V3_ENUM_WITH_CONTAINS_OPERATORS,
};

const OPPORTUNITY_STATUS_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'opportunity_status',
  label: { zh: '商机状态', en: 'Opportunity Status' },
  type: 'enum',
  enumOptions: NOVAPULSE_OPPORTUNITY_STATUSES.map((s) => ({
    value: s.key,
    label: { zh: s.labelZh, en: s.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const BUDGET_REVIEW_STATUS_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'budget_review_status',
  label: { zh: '评审结论', en: 'Review Status' },
  type: 'enum',
  enumOptions: NOVAPULSE_BUDGET_REVIEW_STATUSES.map((s) => ({
    value: s.key,
    label: { zh: s.labelZh, en: s.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const COLLECTION_STATUS_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'collection_status',
  label: { zh: '回款状态', en: 'Collection Status' },
  type: 'enum',
  enumOptions: NOVAPULSE_COLLECTION_STATUSES.map((s) => ({
    value: s.key,
    label: { zh: s.labelZh, en: s.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const RISK_LEVEL_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'risk_level',
  label: { zh: '风险等级', en: 'Risk Level' },
  type: 'enum',
  enumOptions: NOVAPULSE_RISK_LEVELS.map((r) => ({
    value: r.key,
    label: { zh: r.labelZh, en: r.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const EXPENSE_CATEGORY_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'expense_category',
  label: { zh: '支出大类', en: 'Expense Category' },
  type: 'enum',
  enumOptions: NOVAPULSE_EXPENSE_CATEGORIES.map((c) => ({
    value: c.key,
    label: { zh: c.labelZh, en: c.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const INFLOW_CASHFLOW_ITEM_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'cashflow_item',
  label: { zh: '回款科目', en: 'Collection Item' },
  type: 'enum',
  enumOptions: NOVAPULSE_CASHFLOW_ITEMS.filter((i) => i.direction === 'INFLOW').map((i) => ({
    value: i.code,
    label: { zh: i.labelZh, en: i.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const OUTFLOW_CASHFLOW_ITEM_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'cashflow_item',
  label: { zh: '支出科目', en: 'Expense Item' },
  type: 'enum',
  enumOptions: NOVAPULSE_CASHFLOW_ITEMS.filter((i) => i.direction === 'OUTFLOW').map((i) => ({
    value: i.code,
    label: { zh: i.labelZh, en: i.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const OUTFLOW_BUCKET_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'outflow_bucket',
  label: { zh: '支出分桶', en: 'Outflow Bucket' },
  type: 'enum',
  enumOptions: NOVAPULSE_OUTFLOW_BUCKETS.map((b) => ({
    value: b.code,
    label: { zh: b.labelZh, en: b.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const APPROVAL_STATUS_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'approval_status',
  label: { zh: '审批状态', en: 'Approval Status' },
  type: 'enum',
  enumOptions: NOVAPULSE_EXPENSE_APPROVAL_STATUSES.map((s) => ({
    value: s.key,
    label: { zh: s.labelZh, en: s.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const DEPT_REGION_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'dept_region',
  label: { zh: '人员大区', en: 'Staff Region' },
  type: 'enum',
  enumOptions: NOVAPULSE_DEPT_REGIONS.map((r) => ({
    value: r.key,
    label: { zh: r.labelZh, en: r.labelEn },
  })),
  operators: V3_ENUM_OPERATORS,
};

const PERIOD_RULE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'period_rule',
  label: { zh: '归集规则', en: 'Allocation Rule' },
  type: 'enum',
  enumOptions: [
    { value: 'RULE_OPPORTUNITY', label: { zh: '商机阶段归集', en: 'Opportunity Rule' } },
    { value: 'RULE_CONTRACT', label: { zh: '合同归档前归集', en: 'Pre-Archive Contract Rule' } },
    { value: 'NONE', label: { zh: '无归集规则', en: 'None' } },
  ],
  operators: V3_ENUM_OPERATORS,
};

const PROJECT_ID_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'project_id',
  label: { zh: '项目编号', en: 'Project ID' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const CONTRACT_NO_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'contract_no',
  label: { zh: '合同编号', en: 'Contract No.' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const VOUCHER_NO_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'voucher_no',
  label: { zh: '单据编号', en: 'Document No.' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const PROJECT_NAME_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'project_name',
  label: { zh: '项目名称', en: 'Project Name' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const CLIENT_NAME_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'client_name',
  label: { zh: '客户名称', en: 'Client Name' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const TAGS_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'tags',
  label: { zh: '项目标签', en: 'Project Tags' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const CURRENT_MILESTONE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'current_milestone',
  label: { zh: '当前里程碑', en: 'Current Milestone' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const NOTE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'note',
  label: { zh: '回款说明', en: 'Collection Note' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const REMARK_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'remark',
  label: { zh: '事由说明', en: 'Remark' },
  type: 'string',
  operators: V3_STRING_OPERATORS,
};

const CONTRACT_AMOUNT_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'contract_amount',
  label: { zh: '合同金额', en: 'Contract Amount' },
  type: 'number',
  operators: V3_NUMBER_OPERATORS,
};

const APPROVED_BUDGET_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'approved_budget',
  label: { zh: '核定预算', en: 'Approved Budget' },
  type: 'number',
  operators: V3_NUMBER_OPERATORS,
};

const COLLECTION_AMOUNT_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'amount',
  label: { zh: '回款金额', en: 'Collection Amount' },
  type: 'number',
  operators: V3_NUMBER_OPERATORS,
};

const EXPENSE_AMOUNT_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'amount',
  label: { zh: '支出金额', en: 'Expense Amount' },
  type: 'number',
  operators: V3_NUMBER_OPERATORS,
};

const LABOR_AMOUNT_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'amount',
  label: { zh: '用工金额', en: 'Labor Cost Amount' },
  type: 'number',
  operators: V3_NUMBER_OPERATORS,
};

const PERIOD_AMOUNT_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'amount',
  label: { zh: '期间费用金额', en: 'Period Expense Amount' },
  type: 'number',
  operators: V3_NUMBER_OPERATORS,
};

const ENTRY_DATE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'entry_date',
  label: { zh: '入场日期', en: 'Entry Date' },
  type: 'date',
  operators: V3_DATE_OPERATORS,
};

const CONTRACT_ARCHIVED_DATE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'contract_archived_date',
  label: { zh: '合同归档日期', en: 'Contract Archived Date' },
  type: 'date',
  operators: V3_DATE_OPERATORS,
};

const LATEST_MILESTONE_DATE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'latest_milestone_date',
  label: { zh: '最近里程碑日期', en: 'Latest Milestone Date' },
  type: 'date',
  operators: V3_DATE_OPERATORS,
};

const ACCEPTANCE_DATE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'acceptance_date',
  label: { zh: '预计验收日期', en: 'Acceptance Date' },
  type: 'date',
  operators: V3_DATE_OPERATORS,
};

const BIZ_DATE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'biz_date',
  label: { zh: '业务日期', en: 'Business Date' },
  type: 'date',
  operators: V3_DATE_OPERATORS,
};

const EXPECTED_COLLECTION_DATE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'expected_collection_date',
  label: { zh: '预计回款日期', en: 'Expected Collection Date' },
  type: 'date',
  operators: V3_DATE_OPERATORS,
};

const REVIEWED_DATE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'reviewed_date',
  label: { zh: '评审日期', en: 'Reviewed Date' },
  type: 'date',
  operators: V3_DATE_OPERATORS,
};

const BIZ_MONTH_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'biz_month',
  label: { zh: '业务月份', en: 'Business Month' },
  type: 'string',
  operators: V3_MONTH_OPERATORS,
};

const IS_EARLY_ENTRY_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'is_early_entry',
  label: { zh: '提前入场', en: 'Early Entry' },
  type: 'boolean',
  operators: V3_BOOLEAN_OPERATORS,
};

const IS_ACTIVE_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'is_active',
  label: { zh: '活跃项目', en: 'Active Project' },
  type: 'boolean',
  operators: V3_BOOLEAN_OPERATORS,
};

const IS_COMPLETED_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'is_completed',
  label: { zh: '已完成', en: 'Completed' },
  type: 'boolean',
  operators: V3_BOOLEAN_OPERATORS,
};

const IS_AT_RISK_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'is_at_risk',
  label: { zh: '风险项目', en: 'At Risk' },
  type: 'boolean',
  operators: V3_BOOLEAN_OPERATORS,
};

const INCLUDED_IN_NET_CASHFLOW_FIELD_META: DomainPermissionDataSourceFieldMeta = {
  key: 'included_in_net_cashflow',
  label: { zh: '计入净现金流', en: 'Included in Net Cashflow' },
  type: 'boolean',
  operators: V3_BOOLEAN_OPERATORS,
};

export const NOVAPULSE_PERMISSION_DATA_SOURCES: readonly DomainPermissionDataSourceMeta[] = [
  {
    key: 'contracts',
    label: { zh: '项目与合同明细', en: 'Projects & Contracts' },
    description: {
      zh: '控制项目台账、合同金额及合同关联明细行',
      en: 'Controls project ledger, contract amounts, and contract detail rows',
    },
    supportedActions: ['read'],
    targetKinds: ['project_board_row'],
    sliceNames: ['projects', 'project_board', 'calendar_milestones', 'contracts'],
    fields: [
      DEPT_FIELD_META,
      ACCOUNT_MANAGER_FIELD_META,
      PM_USER_FIELD_META,
      REGION_FIELD_META,
      CITY_FIELD_META,
      CONTRACT_STATUS_FIELD_META,
      PROJECT_STAGE_FIELD_META,
      OPPORTUNITY_STATUS_FIELD_META,
      BUDGET_REVIEW_STATUS_FIELD_META,
      PROJECT_ID_FIELD_META,
      CONTRACT_NO_FIELD_META,
      PROJECT_NAME_FIELD_META,
      CLIENT_NAME_FIELD_META,
      TAGS_FIELD_META,
      CURRENT_MILESTONE_FIELD_META,
      CONTRACT_AMOUNT_FIELD_META,
      APPROVED_BUDGET_FIELD_META,
      ENTRY_DATE_FIELD_META,
      CONTRACT_ARCHIVED_DATE_FIELD_META,
      LATEST_MILESTONE_DATE_FIELD_META,
      ACCEPTANCE_DATE_FIELD_META,
      IS_EARLY_ENTRY_FIELD_META,
      IS_ACTIVE_FIELD_META,
      IS_COMPLETED_FIELD_META,
      IS_AT_RISK_FIELD_META,
    ],
  },
  {
    key: 'collections',
    label: { zh: '回款明细', en: 'Collections Detail' },
    description: {
      zh: '控制实际回款与应收单据明细行',
      en: 'Controls actual collection and receivable record rows',
    },
    supportedActions: ['read'],
    fields: [
      DEPT_FIELD_META,
      ACCOUNT_MANAGER_FIELD_META,
      OWNER_FIELD_META,
      REGION_FIELD_META,
      CITY_FIELD_META,
      COLLECTION_STATUS_FIELD_META,
      INFLOW_CASHFLOW_ITEM_FIELD_META,
      RISK_LEVEL_FIELD_META,
      VOUCHER_NO_FIELD_META,
      CONTRACT_NO_FIELD_META,
      PROJECT_NAME_FIELD_META,
      CLIENT_NAME_FIELD_META,
      NOTE_FIELD_META,
      COLLECTION_AMOUNT_FIELD_META,
      BIZ_DATE_FIELD_META,
      BIZ_MONTH_FIELD_META,
      EXPECTED_COLLECTION_DATE_FIELD_META,
      INCLUDED_IN_NET_CASHFLOW_FIELD_META,
    ],
  },
  {
    key: 'expenses',
    label: { zh: '一般支出明细', en: 'Operating Expenses' },
    description: {
      zh: '控制报销、采购、外包等项目运营支出明细行',
      en: 'Controls reimbursement, procurement, and outsourcing expense rows',
    },
    supportedActions: ['read'],
    fields: [
      DEPT_FIELD_META,
      OWNER_FIELD_META,
      REGION_FIELD_META,
      CITY_FIELD_META,
      DEPT_REGION_FIELD_META,
      EXPENSE_CATEGORY_FIELD_META,
      OUTFLOW_CASHFLOW_ITEM_FIELD_META,
      OUTFLOW_BUCKET_FIELD_META,
      APPROVAL_STATUS_FIELD_META,
      OPPORTUNITY_STATUS_FIELD_META,
      VOUCHER_NO_FIELD_META,
      CONTRACT_NO_FIELD_META,
      REMARK_FIELD_META,
      EXPENSE_AMOUNT_FIELD_META,
      BIZ_DATE_FIELD_META,
      BIZ_MONTH_FIELD_META,
      CONTRACT_ARCHIVED_DATE_FIELD_META,
      IS_EARLY_ENTRY_FIELD_META,
      INCLUDED_IN_NET_CASHFLOW_FIELD_META,
    ],
  },
  {
    key: 'budget_reviews',
    label: { zh: '预算评审', en: 'Budget Reviews' },
    description: {
      zh: '控制立项预算评审结论与核定预算明细',
      en: 'Controls project budget review outcomes and approved budget details',
    },
    supportedActions: ['read'],
    sliceNames: ['budget_reviews'],
    fields: [
      DEPT_FIELD_META,
      REVIEWER_FIELD_META,
      OWNER_FIELD_META,
      BUDGET_REVIEW_STATUS_FIELD_META,
      REGION_FIELD_META,
      CITY_FIELD_META,
      PROJECT_ID_FIELD_META,
      CONTRACT_NO_FIELD_META,
      PROJECT_NAME_FIELD_META,
      APPROVED_BUDGET_FIELD_META,
      REVIEWED_DATE_FIELD_META,
    ],
  },
  {
    key: 'labor_cost',
    label: { zh: '用工薪酬明细', en: 'Labor Cost Detail' },
    description: {
      zh: '控制人员薪酬与用工成本明细记录',
      en: 'Controls personnel compensation and labor cost detail rows',
    },
    supportedActions: ['read'],
    fields: [
      DEPT_FIELD_META,
      OWNER_FIELD_META,
      REGION_FIELD_META,
      CITY_FIELD_META,
      DEPT_REGION_FIELD_META,
      APPROVAL_STATUS_FIELD_META,
      VOUCHER_NO_FIELD_META,
      CONTRACT_NO_FIELD_META,
      REMARK_FIELD_META,
      LABOR_AMOUNT_FIELD_META,
      BIZ_DATE_FIELD_META,
      BIZ_MONTH_FIELD_META,
    ],
  },
  {
    key: 'period_expenses',
    label: { zh: '期间费用归集', en: 'Period Expenses' },
    description: {
      zh: '控制立项前研发及期间费用归集明细记录',
      en: 'Controls pre-contract R&D and period expense allocation detail rows',
    },
    supportedActions: ['read'],
    fields: [
      DEPT_FIELD_META,
      OWNER_FIELD_META,
      REGION_FIELD_META,
      CITY_FIELD_META,
      DEPT_REGION_FIELD_META,
      EXPENSE_CATEGORY_FIELD_META,
      OUTFLOW_CASHFLOW_ITEM_FIELD_META,
      OUTFLOW_BUCKET_FIELD_META,
      PERIOD_RULE_FIELD_META,
      APPROVAL_STATUS_FIELD_META,
      OPPORTUNITY_STATUS_FIELD_META,
      VOUCHER_NO_FIELD_META,
      CONTRACT_NO_FIELD_META,
      REMARK_FIELD_META,
      PERIOD_AMOUNT_FIELD_META,
      BIZ_DATE_FIELD_META,
      BIZ_MONTH_FIELD_META,
    ],
  },
];

export const NOVAPULSE_PERMISSIONS_CATALOG: DomainPermissionsCatalog = {
  pages: NOVAPULSE_PERMISSION_PAGES,
  sidebarGroups: NOVAPULSE_PERMISSION_SIDEBAR_GROUPS,
  sidebarParents: NOVAPULSE_PERMISSION_SIDEBAR_PARENTS,
  departmentOptions: NOVAPULSE_PERMISSION_DEPARTMENTS,
  dataSources: NOVAPULSE_PERMISSION_DATA_SOURCES,
  variables: NOVAPULSE_PERMISSION_VARIABLES,
  dataSourceUserAttributes: NOVAPULSE_DATA_SOURCE_USER_ATTRIBUTES,
  defaultLandingRoute: 'activities',
  defaultDataSourceActions: ['read'],
  capabilities: {
    readOnly: true,
    supportedActions: ['read'],
  },
};

const PERIOD_RULE_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['RULE_OPPORTUNITY', 'opportunity', '商机阶段归集', 'Opportunity Rule'],
  ['RULE_CONTRACT', 'contract', '合同归档前归集', 'Pre-Archive Contract Rule'],
  ['NONE', 'none', '无归集规则', 'None'],
];

const NOVAPULSE_ENUM_ALIAS_GROUPS_BY_FIELD: Readonly<Record<string, readonly (readonly string[])[]>> =
  {
    region: NOVAPULSE_REGIONS.map((r) =>
      dedupAliases([r.key, r.code, r.labelZh, r.labelEn, ...r.sourceAliases]),
    ),
    contract_status: NOVAPULSE_CONTRACT_STATUSES.map((s) =>
      dedupAliases([s.key, s.code, s.labelZh, s.labelEn, ...s.sourceAliases]),
    ),
    stage: NOVAPULSE_PROJECT_STATES.map((s) =>
      dedupAliases([s.key, s.code, s.labelZh, s.labelEn, ...s.sourceAliases]),
    ),
    opportunity_status: NOVAPULSE_OPPORTUNITY_STATUSES.map((s) =>
      dedupAliases([s.key, s.code, s.labelZh, s.labelEn, ...s.sourceAliases]),
    ),
    budget_review_status: NOVAPULSE_BUDGET_REVIEW_STATUSES.map((s) =>
      dedupAliases([s.key, s.code, s.labelZh, s.labelEn, ...s.sourceAliases]),
    ),
    collection_status: NOVAPULSE_COLLECTION_STATUSES.map((s) =>
      dedupAliases([s.key, s.code, s.labelZh, s.labelEn, ...s.sourceAliases]),
    ),
    risk_level: NOVAPULSE_RISK_LEVELS.map((r) =>
      dedupAliases([r.key, r.code, r.labelZh, r.labelEn, ...r.sourceAliases]),
    ),
    expense_category: NOVAPULSE_EXPENSE_CATEGORIES.map((c) =>
      dedupAliases([c.key, c.code, c.labelZh, c.labelEn, ...c.sourceAliases]),
    ),
    cashflow_item: NOVAPULSE_CASHFLOW_ITEMS.map((i) =>
      dedupAliases([
        i.code,
        i.webCategoryKey,
        i.labelZh,
        i.labelEn,
        i.shortLabelZh,
        i.shortLabelEn,
        ...i.sourceAliases,
      ]),
    ),
    outflow_bucket: NOVAPULSE_OUTFLOW_BUCKETS.map((b) =>
      dedupAliases([b.code, b.summaryColumnZh, b.labelZh, b.labelEn]),
    ),
    approval_status: NOVAPULSE_EXPENSE_APPROVAL_STATUSES.map((s) =>
      dedupAliases([s.key, s.code, s.labelZh, s.labelEn, ...s.sourceAliases]),
    ),
    dept_region: NOVAPULSE_DEPT_REGIONS.map((r) =>
      dedupAliases([r.key, r.code, r.labelZh, r.labelEn, ...r.sourceAliases]),
    ),
    period_rule: PERIOD_RULE_ALIAS_GROUPS,
  };

export function isNovaPulseEnumField(field: string): boolean {
  return Object.prototype.hasOwnProperty.call(NOVAPULSE_ENUM_ALIAS_GROUPS_BY_FIELD, field);
}

/**
 * Expands raw NovaPulse enum values (from either rule targets or row cells) into all
 * canonical taxonomy aliases (key, code, Zh/En labels, sourceAliases) so SQL WHERE and
 * JS row-level evaluation share 100% identical enum alias semantics.
 */
export function expandNovaPulseEnumFieldValues(
  field: string,
  values: readonly (string | null | undefined)[],
): string[] {
  const groups = NOVAPULSE_ENUM_ALIAS_GROUPS_BY_FIELD[field];
  const out = new Set<string>();
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    out.add(trimmed);
    if (!groups) continue;
    const lower = trimmed.toLowerCase();
    for (const group of groups) {
      if (group.some((tok) => tok.toLowerCase() === lower)) {
        for (const tok of group) {
          out.add(tok);
        }
      }
    }
  }
  return Array.from(out);
}

/**
 * Expands `contains` / `not_contains` substrings for NovaPulse enum fields so a rule
 * matching a localized label substring also matches stored canonical codes (and vice versa).
 */
export function expandNovaPulseEnumContainsAliases(
  field: string,
  substringsLower: readonly string[],
): string[] {
  const groups = NOVAPULSE_ENUM_ALIAS_GROUPS_BY_FIELD[field];
  if (!groups || substringsLower.length === 0) {
    return [];
  }
  const out = new Set<string>();
  for (const group of groups) {
    const groupLower = group.map((t) => t.toLowerCase());
    if (groupLower.some((t) => substringsLower.some((sub) => t.includes(sub)))) {
      for (const t of groupLower) {
        out.add(t);
      }
    }
  }
  return Array.from(out);
}
