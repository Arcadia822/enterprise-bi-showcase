import type { Locale } from '@local-bi/contracts';

export interface PermissionsPageCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly loading: string;
  readonly loadError: string;
  readonly retry: string;
  readonly save: string;
  readonly saving: string;
  readonly savedToast: string;
  readonly saveFailedToast: string;
  readonly revisionBadge: string;
  readonly tabs: {
    readonly allowlist: string;
    readonly roles: string;
    readonly rules: string;
    readonly preview: string;
  };
  readonly rolesTab: {
    readonly caption: string;
    readonly countSuffix: string;
    readonly colRole: string;
    readonly colMembers: string;
    readonly createBtn: string;
    readonly builtinBadge: string;
    readonly envLockedBadge: string;
    readonly customBadge: string;
    readonly editBtn: string;
    readonly deleteBtn: string;
    readonly deleting: string;
    readonly defaultFallbackNote: string;
    readonly noMembersAssigned: string;
    readonly membersCountUnit: string;
    readonly createModalTitle: string;
    readonly editModalTitle: string;
    readonly roleNameLabel: string;
    readonly roleNamePlaceholder: string;
    readonly roleDescLabel: string;
    readonly roleDescPlaceholder: string;
    readonly roleNameRequired: string;
    readonly createSuccessToast: string;
    readonly updateSuccessToast: string;
    readonly deleteSuccessToast: string;
    readonly deleteFailedToast: string;
    readonly membersModalTitle: string;
    readonly userOnlyNotice: string;
    readonly allDeptsFilter: string;
    readonly deptFilterLabel: string;
    readonly selectedSummary: string;
    readonly saveBtn: string;
    readonly savingBtn: string;
    readonly cancelBtn: string;
  };
  readonly allowlist: {
    readonly addLoginAuthBtn: string;
    readonly addAuthTitle: string;
    readonly modalSearchPlaceholder: string;
    readonly modalSearchDeptsLabel: string;
    readonly modalSearchMembersLabel: string;
    readonly orgRootLabel: string;
    readonly modalSubDept: string;
    readonly modalCancel: string;
    readonly modalConfirm: string;
    readonly authorizedDeptsLabel: string;
    readonly memberDeptDerivedBadge: string;
    readonly superAdminBadge: string;
    readonly adminRoleBadge: string;
    readonly envLockedBadge: string;
    readonly defaultRoleBadge: string;
    readonly noRoleBadge: string;
    readonly memberRolesEmptyHint: string;
    readonly memberRolesSavedToast: string;
    readonly memberRolesSaveFailedToast: string;
    readonly authorizedMembersTitle: string;
    readonly authorizedEmptyTitle: string;
    readonly authorizedEmptyDesc: string;
    readonly searchPlaceholder: string;
    readonly searchClearLabel: string;
    readonly searchEmptyTitle: string;
    readonly searchEmptyDesc: string;
    readonly colMember: string;
    readonly colOrg: string;
    readonly colRole: string;
    readonly colActions: string;
    readonly unassignedOrg: string;
    readonly selectAllLabel: string;
    readonly selectMemberLabel: string;
    readonly roleTriggerAriaLabel: string;
    readonly roleSaving: string;
    readonly deptLockedRemoveHint: string;
    readonly batchAssignRolesBtn: string;
    readonly batchRemoveAuthBtn: string;
    readonly batchClearSelectionBtn: string;
    readonly batchRolesApplyBtn: string;
    readonly batchRolesHint: string;
    readonly batchRolesSavedToast: string;
    readonly batchRemoveSuccessToast: string;
    readonly removeGrant: string;
    readonly noOrgItems: string;
    readonly noMembersMatch: string;
    readonly selectedCount: string;
  };
  readonly confirmDialog: {
    readonly cancelBtn: string;
    readonly confirmBtn: string;
    readonly confirmingBtn: string;
    readonly removeMemberTitle: string;
    readonly removeMemberImpact: string;
    readonly batchRemoveMembersTitle: string;
    readonly batchRemoveMembersImpact: string;
    readonly removeDeptTitle: string;
    readonly removeDeptImpact: string;
    readonly deleteRoleTitle: string;
    readonly deleteRoleImpact: string;
    readonly deleteRuleTitle: string;
    readonly deleteRuleImpact: string;
  };
  readonly pagesVars: {
    readonly targetLabel: string;
    readonly targetDefault: string;
    readonly targetDept: string;
    readonly targetUser: string;
    readonly selectDept: string;
    readonly selectUserPlaceholder: string;
    readonly customRuleBadge: string;
    readonly inheritedBadge: string;
    readonly resetRule: string;
    readonly pagesTitle: string;
    readonly pagesDesc: string;
    readonly selectAllPages: string;
    readonly alwaysVisibleBadge: string;
    readonly groups: {
      readonly overview: string;
      readonly core: string;
      readonly analytics: string;
      readonly detail: string;
    };
    readonly variablesTitle: string;
    readonly variablesDesc: string;
    readonly variableModeLabel: string;
    readonly modeAll: string;
    readonly modeOrgBound: string;
    readonly modeManual: string;
    readonly allowUnfilteredAllLabel: string;
    readonly allowUnfilteredAllDesc: string;
    readonly manualDeptsLabel: string;
    readonly orgBindingModeLabel: string;
    readonly orgBindingModes: {
      readonly l1: string;
      readonly l2: string;
      readonly self_and_descendants: string;
      readonly ancestors_self_and_descendants: string;
    };
    readonly orgBindingModeShort: {
      readonly l1: string;
      readonly l2: string;
      readonly self_and_descendants: string;
      readonly ancestors_self_and_descendants: string;
    };
  };
  readonly dataSources: {
    readonly caption: string;
    readonly modeAll: string;
    readonly modeOrgBound: string;
    readonly modeManual: string;
    readonly modeExpression: string;
    readonly modeDenied: string;
    readonly manualDeptsLabel: string;
    readonly expressionBuilder: {
      readonly combinatorLabel: string;
      readonly combinatorAll: string;
      readonly combinatorAny: string;
      readonly fieldLabel: string;
      readonly operatorLabel: string;
      readonly sourceLabel: string;
      readonly sourceUserAttr: string;
      readonly sourceLiteral: string;
      readonly userAttrLabel: string;
      readonly literalLabel: string;
      readonly literalPlaceholder: string;
      readonly literalListPlaceholder: string;
      readonly numberPlaceholder: string;
      readonly datePlaceholder: string;
      readonly booleanPlaceholder: string;
      readonly booleanTrue: string;
      readonly booleanFalse: string;
      readonly noValueRequired: string;
      readonly selectNodePlaceholder: string;
      readonly selectEnumPlaceholder: string;
      readonly addConditionBtn: string;
      readonly removeConditionBtn: string;
      readonly operators: {
        readonly eq: string;
        readonly neq: string;
        readonly in: string;
        readonly not_in: string;
        readonly contains: string;
        readonly not_contains: string;
        readonly gt: string;
        readonly gte: string;
        readonly lt: string;
        readonly lte: string;
        readonly is_empty: string;
        readonly is_not_empty: string;
        readonly org_subtree_of: string;
        readonly equals_user_l1: string;
        readonly equals_user_l2: string;
        readonly is_current_user: string;
        readonly org_matches_user: string;
        readonly org_exact: string;
        readonly org_self_and_descendants: string;
        readonly org_self_and_ancestors: string;
        readonly org_ancestors_self_and_descendants: string;
      };
    };
  };
  readonly rules: {
    readonly newRuleBtn: string;
    readonly editRuleBtn: string;
    readonly deleteRuleBtn: string;
    readonly deleting: string;
    readonly createdToast: string;
    readonly updatedToast: string;
    readonly toggledToast: string;
    readonly deletedToast: string;
    readonly deleteFailedToast: string;
    readonly colName: string;
    readonly colScope: string;
    readonly colSummary: string;
    readonly colStatus: string;
    readonly colActions: string;
    readonly defaultTargetName: string;
    readonly defaultTargetSub: string;
    readonly enabledLabel: string;
    readonly disabledLabel: string;
    readonly pagesUnit: string;
    readonly scopedVarsUnit: string;
    readonly dataSourcesUnit: string;
    readonly pagesBadgeUnit: string;
    readonly dataSourcesBadgeUnit: string;
    readonly deniedBadge: string;
    readonly allDataSourcesDenied: string;
    readonly emptyRulesTitle: string;
    readonly emptyRulesDesc: string;
    readonly emptyScopeSummary: string;
  };
  readonly ruleStudio: {
    readonly backToList: string;
    readonly createTitle: string;
    readonly editTitle: string;
    readonly nameLabel: string;
    readonly namePlaceholder: string;
    readonly descLabel: string;
    readonly descPlaceholder: string;
    readonly enabledLabel: string;
    readonly cancelBtn: string;
    readonly saveBtn: string;
    readonly savingBtn: string;
    readonly tabs: {
      readonly scope: string;
      readonly pages: string;
      readonly dataSources: string;
    };
    readonly validation: {
      readonly nameRequired: string;
      readonly scopeRequired: string;
      readonly manualVarRequired: string;
      readonly dsManualRequired: string;
      readonly dsExpressionInvalid: string;
    };
    readonly scope: {
      readonly title: string;
      readonly subtitle: string;
      readonly combinatorAnd: string;
      readonly combinatorOr: string;
      readonly addConditionBtn: string;
      readonly addGroupBtn: string;
      readonly removeConditionLabel: string;
      readonly removeGroupLabel: string;
      readonly maxDepthHint: string;
      readonly dimRole: string;
      readonly dimUser: string;
      readonly dimOrgUnit: string;
      readonly opIn: string;
      readonly opNotIn: string;
      readonly selectRolesPlaceholder: string;
      readonly selectUsersPlaceholder: string;
      readonly selectOrgsPlaceholder: string;
      readonly searchUsersPlaceholder: string;
      readonly searchOrgsPlaceholder: string;
      readonly noUsersMatch: string;
      readonly noOrgsMatch: string;
      readonly matchedPreviewPrefix: string;
      readonly matchedPreviewUnit: string;
      readonly emptyConditionsPrompt: string;
      readonly groupPrefix: string;
    };
    readonly pages: {
      readonly treeTitle: string;
      readonly selectAll: string;
      readonly clearAll: string;
      readonly defaultBasePageBadge: string;
      readonly activitiesNoticeTitle: string;
      readonly activitiesNoticeDesc: string;
      readonly derivedFootnote: string;
      readonly derivedBadgePrefix: string;
      readonly uncheckedPromptTitle: string;
      readonly uncheckedPromptDesc: string;
      readonly enablePageBtn: string;
      readonly grantedBadge: string;
      readonly notGrantedBadge: string;
      readonly variablesHeading: string;
      readonly variablesSubtitle: string;
      readonly noVariablesForPage: string;
      readonly modeAll: string;
      readonly modeDynamic: string;
      readonly modeManual: string;
      readonly dynamicBindingLabel: string;
      readonly dynamicBindings: {
        readonly 'user.l1Dept': string;
        readonly 'user.l2Dept': string;
        readonly 'user.orgSubtree': string;
        readonly 'user.orgAncestorsAndSubtree': string;
        readonly 'user.self': string;
        readonly 'user.email': string;
        readonly 'user.region': string;
      };
      readonly allowUnfilteredAllLabel: string;
      readonly allowUnfilteredAllDesc: string;
      readonly manualOrgLabel: string;
      readonly manualEnumLabel: string;
      readonly manualUserLabel: string;
      readonly manualUserSearchPlaceholder: string;
      readonly scopedBadge: string;
      readonly orgHierarchyBadge: string;
      readonly noVariablesTag: string;
      readonly dynamicOrgModes: {
        readonly self_and_descendants: string;
        readonly ancestors_self_and_descendants: string;
      };
      readonly globalVariantsHeading: string;
      readonly globalVariantsAppliedPrefix: string;
      readonly globalVariantsAppliedSuffix: string;
      readonly variantInheritBadge: string;
      readonly variantOverrideBadge: string;
      readonly switchToOverrideBtn: string;
      readonly resetToInheritBtn: string;
    };
    readonly dataSources: {
      readonly caption: string;
      readonly modeAll: string;
      readonly modeOrgBound: string;
      readonly modeManual: string;
      readonly modeExpression: string;
      readonly modeDenied: string;
      readonly orgBindingLabel: string;
      readonly manualNodesLabel: string;
      readonly deniedHint: string;
      readonly accessLabel: string;
      readonly recordPermissionsTitle: string;
      readonly recordActionsTitle: string;
      readonly actionCreate: string;
      readonly actionUpdate: string;
      readonly actionDelete: string;
      readonly recordScopeTitle: string;
      readonly scopeAll: string;
      readonly scopeRelatedToMe: string;
      readonly scopeConditions: string;
      readonly relatedToMeAddField: string;
      readonly relatedMatchPrefix: string;
      readonly relatedCombinatorOr: string;
      readonly relatedCombinatorAnd: string;
      readonly currentVisitorPill: string;
      readonly matchVisitorOrg: string;
      readonly filterCardTitle: string;
      readonly satisfyPrefix: string;
      readonly combinatorAnd: string;
      readonly combinatorOr: string;
      readonly addConditionBtn: string;
      readonly addConditionGroupBtn: string;
      readonly disabledPrompt: string;
      readonly enableAccessBtn: string;
      readonly orgTreeModes: {
        readonly exact: string;
        readonly self_and_descendants: string;
        readonly self_and_ancestors: string;
        readonly ancestors_self_and_descendants: string;
      };
      readonly conditionOrgModes: {
        readonly exact: string;
        readonly self_and_descendants: string;
      };
    };
  };
  readonly simulator: {
    readonly searchMemberPlaceholder: string;
    readonly allDeptsFilter: string;
    readonly deptFilterLabel: string;
    readonly memberListEmpty: string;
    readonly noAuthorizedMembers: string;
    readonly noAuthorizedMembersDesc: string;
    readonly selectMemberPrompt: string;
    readonly loadingPreview: string;
    readonly previewError: string;
    readonly retryPreview: string;
    readonly adminBadge: string;
    readonly adminGlobalInvariantTitle: string;
    readonly adminGlobalInvariantDesc: string;
    readonly adminRulesBypassNote: string;
    readonly loginAllowedBadge: string;
    readonly loginDeniedBadge: string;
    readonly assignedRolesLabel: string;
    readonly matchedRulesLabel: string;
    readonly noMatchedRules: string;
    readonly defaultFallbackBadge: string;
    readonly noRoleBadge: string;
    readonly pagesSectionTitle: string;
    readonly hiddenPagesTitle: string;
    readonly hiddenPageEmptyVarsReason: string;
    readonly dsActionsLabel: string;
    readonly dsActionRead: string;
    readonly variablesSectionTitle: string;
    readonly pageVariablesSectionTitle: string;
    readonly variantSourceGlobalInherit: string;
    readonly variantSourcePageOverride: string;
    readonly variantSourceMixed: string;
    readonly relatedCombinatorOrBadge: string;
    readonly relatedCombinatorAndBadge: string;
    readonly dataSourcesSectionTitle: string;
    readonly allPagesAllowed: string;
    readonly allDeptsAllowed: string;
    readonly noDeptsAllowed: string;
    readonly allowUnfilteredYes: string;
    readonly allowUnfilteredNo: string;
    readonly dsAllowedBadge: string;
    readonly dsDeniedBadge: string;
    readonly resolvedExpressionsLabel: string;
    readonly varModeAllShort: string;
    readonly varModeDynamicShort: string;
    readonly varModeOrgBoundShort: string;
    readonly varModeManualShort: string;
    readonly dsModeAllShort: string;
    readonly dsModeOrgBoundShort: string;
    readonly dsModeManualShort: string;
    readonly dsModeExpressionShort: string;
    readonly dsModeDeniedShort: string;
    readonly scopeKindAll: string;
    readonly scopeKindRelatedToMe: string;
    readonly scopeKindConditions: string;
    readonly attributionAdminBypass: string;
    readonly attributionGuestBypass: string;
    readonly attributionUserOverride: string;
    readonly attributionDeptRulePrefix: string;
    readonly attributionDeptRuleSuffix: string;
    readonly attributionRolePrefix: string;
    readonly attributionRoleSuffix: string;
    readonly attributionRoleUnionPrefix: string;
    readonly attributionPolicyRulePrefix: string;
    readonly attributionPolicyRuleUnionPrefix: string;
    readonly attributionDefaultPolicy: string;
    readonly attributionImplicitDefault: string;
  };
}

export const DEFAULT_PERMISSIONS_PAGE_COPY_ZH: PermissionsPageCopy = {
  title: '权限管理',
  subtitle: '配置平台登录授权、角色定义，以及基于多维生效范围的页面与明细数据权限规则',
  loading: '正在加载权限配置…',
  loadError: '无法加载权限配置，请稍后重试',
  retry: '重新加载',
  save: '保存配置',
  saving: '正在保存…',
  savedToast: '权限配置已保存并立即生效',
  saveFailedToast: '保存失败，请检查配置后重试',
  revisionBadge: '策略版本',
  tabs: {
    allowlist: '人员授权',
    roles: '角色管理',
    rules: '权限规则',
    preview: '权限预览',
  },
  rolesTab: {
    caption: '通过角色统一编排页面与数据权限；同一成员可同时属于多个角色，最终生效权限取各角色并集。',
    countSuffix: '个角色',
    colRole: '角色',
    colMembers: '关联成员',
    createBtn: '新建角色',
    builtinBadge: '内置',
    envLockedBadge: '环境变量锁定',
    customBadge: '自定义角色',
    editBtn: '编辑',
    deleteBtn: '删除',
    deleting: '删除中…',
    defaultFallbackNote: '未分配自定义角色时生效',
    noMembersAssigned: '暂无分配成员',
    membersCountUnit: '名成员',
    createModalTitle: '新建角色',
    editModalTitle: '编辑角色',
    roleNameLabel: '角色名称',
    roleNamePlaceholder: '例如：区域数据分析师',
    roleDescLabel: '角色说明',
    roleDescPlaceholder: '描述该角色的职责范围或适用岗位（选填）',
    roleNameRequired: '请输入角色名称',
    createSuccessToast: '角色已创建',
    updateSuccessToast: '角色已更新',
    deleteSuccessToast: '角色已删除',
    deleteFailedToast: '删除角色失败，请重试',
    membersModalTitle: '分配角色成员',
    userOnlyNotice: '仅支持给具体成员分配角色，不支持给组织架构/部门分配角色',
    allDeptsFilter: '全部部门',
    deptFilterLabel: '按部门筛选成员',
    selectedSummary: '已选成员',
    saveBtn: '保存',
    savingBtn: '保存中…',
    cancelBtn: '取消',
  },
  allowlist: {
    addLoginAuthBtn: '添加登录授权',
    addAuthTitle: '添加登录授权',
    modalSearchPlaceholder: '搜索用户或部门…',
    modalSearchDeptsLabel: '部门',
    modalSearchMembersLabel: '成员',
    orgRootLabel: '组织架构',
    modalSubDept: '下级',
    modalCancel: '取消',
    modalConfirm: '确认',
    authorizedDeptsLabel: '已授权整部门',
    memberDeptDerivedBadge: '部门继承',
    superAdminBadge: '超级管理员',
    adminRoleBadge: '管理员',
    envLockedBadge: '环境变量锁定',
    defaultRoleBadge: '成员',
    noRoleBadge: '无角色',
    memberRolesEmptyHint: '暂无自定义角色，请先在「角色管理」标签页新建角色。',
    memberRolesSavedToast: '成员角色已更新',
    memberRolesSaveFailedToast: '更新成员角色失败，请重试',
    authorizedMembersTitle: '已授权成员',
    authorizedEmptyTitle: '暂未配置允许登录的部门或成员',
    authorizedEmptyDesc: '点击“添加登录授权”从组织架构中选择允许登录的部门或成员',
    searchPlaceholder: '搜索成员姓名、组织架构、角色或职位…',
    searchClearLabel: '清空搜索',
    searchEmptyTitle: '未找到匹配的已授权成员',
    searchEmptyDesc: '请尝试调整搜索关键词或清空搜索条件',
    colMember: '成员',
    colOrg: '组织架构',
    colRole: '角色',
    colActions: '操作',
    unassignedOrg: '未分配部门',
    selectAllLabel: '全选当前成员',
    selectMemberLabel: '选择成员',
    roleTriggerAriaLabel: '修改成员角色',
    roleSaving: '保存中…',
    deptLockedRemoveHint: '来自整部门授权，不可单独移除',
    batchAssignRolesBtn: '批量分配角色',
    batchRemoveAuthBtn: '批量移除授权',
    batchClearSelectionBtn: '清空选择',
    batchRolesApplyBtn: '应用到所选成员',
    batchRolesHint: '将替换所选非管理员成员的角色',
    batchRolesSavedToast: '批量角色分配已保存',
    batchRemoveSuccessToast: '已批量移除所选成员的直接登录授权',
    removeGrant: '移除授权',
    noOrgItems: '当前层级暂无子部门或成员',
    noMembersMatch: '未找到匹配的组织成员或部门',
    selectedCount: '已选',
  },
  confirmDialog: {
    cancelBtn: '取消',
    confirmBtn: '确认移除',
    confirmingBtn: '处理中…',
    removeMemberTitle: '移除成员登录授权',
    removeMemberImpact: '移除后，除非该成员所属部门仍在授权范围内，否则其将无法登录工作台。',
    batchRemoveMembersTitle: '批量移除成员登录授权',
    batchRemoveMembersImpact: '移除后，所选直接授权成员除非仍属于已授权整部门，否则将无法登录工作台。',
    removeDeptTitle: '移除部门登录授权',
    removeDeptImpact: '移除后，该部门及其下属部门成员将不再通过此部门授权自动获得登录权限。',
    deleteRoleTitle: '删除自定义角色',
    deleteRoleImpact: '删除后，该角色的页面与数据权限规则及成员角色关联将被清除，相关成员将回退至其余已分配角色或成员角色。',
    deleteRuleTitle: '删除权限规则',
    deleteRuleImpact: '删除后，该规则授予的页面与明细数据权限将立即撤销，命中其他规则的成员仍保留其余规则的并集权限。',
  },
  pagesVars: {
    targetLabel: '配置生效对象',
    targetDefault: '全局默认',
    targetDept: '按部门',
    targetUser: '按成员',
    selectDept: '选择部门',
    selectUserPlaceholder: '搜索成员姓名或邮箱…',
    customRuleBadge: '已单独配置',
    inheritedBadge: '继承全局',
    resetRule: '恢复继承全局',
    pagesTitle: '可见页面',
    pagesDesc: '控制该对象在工作台侧边栏、命令面板与路由中可访问的页面范围',
    selectAllPages: '全选页面',
    alwaysVisibleBadge: '全员默认可见',
    groups: {
      overview: '总览视图',
      core: '核心业务',
      analytics: '专项分析',
      detail: '实体详情',
    },
    variablesTitle: '页面顶部部门筛选范围',
    variablesDesc: '控制页面顶部与筛选栏可选的业务部门及子部门范围',
    variableModeLabel: '筛选维度派生方式',
    modeAll: '全部',
    modeOrgBound: '绑定组织架构自动派生',
    modeManual: '手动勾选维度',
    allowUnfilteredAllLabel: '允许查看不筛选总览（全部）',
    allowUnfilteredAllDesc: '关闭后将隐藏筛选栏中的“全部”选项，并默认定位至首个授权部门',
    manualDeptsLabel: '勾选允许筛选的组织架构节点',
    orgBindingModeLabel: '动态关联层级',
    orgBindingModes: {
      l1: '用户所属一级部门',
      l2: '用户所属二级部门',
      self_and_descendants: '本级部门及所有下级',
      ancestors_self_and_descendants: '所属部门、所有上级及下级',
    },
    orgBindingModeShort: {
      l1: '一级部门',
      l2: '二级部门',
      self_and_descendants: '本级及下级',
      ancestors_self_and_descendants: '上级、本级及下级',
    },
  },
  dataSources: {
    caption: '数据源权限仅控制底层明细数据行与穿透下钻列表的可见范围，不会隐藏工作台页面，也不会限制页面顶部的部门筛选器。',
    modeAll: '全部明细',
    modeOrgBound: '跟随用户组织架构',
    modeManual: '手动勾选组织节点',
    modeExpression: '字段表达式条件',
    modeDenied: '禁止查看明细',
    manualDeptsLabel: '允许查看明细的组织架构节点',
    expressionBuilder: {
      combinatorLabel: '条件组合方式',
      combinatorAll: '且',
      combinatorAny: '或',
      fieldLabel: '数据字段',
      operatorLabel: '操作符',
      sourceLabel: '值来源',
      sourceUserAttr: '用户属性',
      sourceLiteral: '固定值',
      userAttrLabel: '用户属性',
      literalLabel: '固定值',
      literalPlaceholder: '输入匹配值…',
      literalListPlaceholder: '多个值用英文逗号分隔…',
      numberPlaceholder: '输入数值…',
      datePlaceholder: '选择日期…',
      booleanPlaceholder: '选择布尔值…',
      booleanTrue: '是',
      booleanFalse: '否',
      noValueRequired: '无需填写值',
      selectNodePlaceholder: '选择组织节点…',
      selectEnumPlaceholder: '选择枚举值…',
      addConditionBtn: '添加条件',
      removeConditionBtn: '移除',
      operators: {
        eq: '等于',
        neq: '不等于',
        in: '属于',
        not_in: '不属于',
        contains: '包含',
        not_contains: '不包含',
        gt: '大于',
        gte: '大于等于',
        lt: '小于',
        lte: '小于等于',
        is_empty: '为空',
        is_not_empty: '不为空',
        org_subtree_of: '属于组织子树',
        equals_user_l1: '等于用户所属一级组织',
        equals_user_l2: '等于用户所属二级组织',
        is_current_user: '是访问者本人',
        org_matches_user: '匹配访问者组织',
        org_exact: '指定组织',
        org_self_and_descendants: '指定组织及所有下级组织',
        org_self_and_ancestors: '指定组织及所有上级组织',
        org_ancestors_self_and_descendants: '指定组织及所有上下级组织',
      },
    },
  },
  rules: {
    newRuleBtn: '新建规则',
    editRuleBtn: '编辑',
    deleteRuleBtn: '删除',
    deleting: '删除中…',
    createdToast: '权限规则已创建并立即生效',
    updatedToast: '权限规则已更新并立即生效',
    toggledToast: '规则启用状态已更新',
    deletedToast: '规则已删除并立即生效',
    deleteFailedToast: '删除规则失败，请稍后重试',
    colName: '规则名称',
    colScope: '生效范围',
    colSummary: '权限摘要',
    colStatus: '状态',
    colActions: '操作',
    defaultTargetName: '成员',
    defaultTargetSub: '内置默认角色',
    enabledLabel: '已启用',
    disabledLabel: '已停用',
    pagesUnit: '个页面',
    scopedVarsUnit: '页含专属变量',
    dataSourcesUnit: '个明细数据源',
    pagesBadgeUnit: '页',
    dataSourcesBadgeUnit: '数据源',
    deniedBadge: '无数据权限',
    allDataSourcesDenied: '明细数据默认拒绝',
    emptyRulesTitle: '暂无权限规则',
    emptyRulesDesc: '点击“新建规则”按角色、用户或组织架构组合配置页面与明细数据访问权限。',
    emptyScopeSummary: '未配置生效范围',
  },
  ruleStudio: {
    backToList: '返回规则列表',
    createTitle: '新建权限规则',
    editTitle: '编辑权限规则',
    nameLabel: '规则名称',
    namePlaceholder: '例如：区域分析全量访问权限',
    descLabel: '规则说明',
    descPlaceholder: '描述该规则的业务适用场景（选填）',
    enabledLabel: '启用规则',
    cancelBtn: '取消',
    saveBtn: '保存规则',
    savingBtn: '保存中…',
    tabs: {
      scope: '生效范围',
      pages: '页面权限',
      dataSources: '数据权限',
    },
    validation: {
      nameRequired: '请输入规则名称',
      scopeRequired: '请至少配置 1 条完整的生效范围条件（每条条件需选择至少 1 个值，且不可存在空条件组）',
      manualVarRequired: '页面变量的“手动”模式请至少选择 1 个允许的值',
      dsManualRequired: '数据源的“手动节点”模式请至少选择 1 个组织架构节点',
      dsExpressionInvalid: '请完善数据源字段表达式条件并确保所有固定值非空',
    },
    scope: {
      title: '多维生效范围',
      subtitle: '支持按角色、指定用户与组织架构组合 AND / OR 嵌套条件；内置「成员」角色与自定义角色平级。',
      combinatorAnd: '且',
      combinatorOr: '或',
      addConditionBtn: '添加条件',
      addGroupBtn: '添加嵌套条件组',
      removeConditionLabel: '移除条件',
      removeGroupLabel: '移除条件组',
      maxDepthHint: '最多支持 3 层条件嵌套',
      dimRole: '角色',
      dimUser: '用户',
      dimOrgUnit: '组织架构',
      opIn: '属于',
      opNotIn: '不属于',
      selectRolesPlaceholder: '选择角色…',
      selectUsersPlaceholder: '选择用户…',
      selectOrgsPlaceholder: '选择组织架构节点…',
      searchUsersPlaceholder: '搜索成员姓名、邮箱或部门…',
      searchOrgsPlaceholder: '搜索组织名称…',
      noUsersMatch: '未找到匹配的成员',
      noOrgsMatch: '未找到匹配的组织架构节点',
      matchedPreviewPrefix: '预计命中已授权成员',
      matchedPreviewUnit: '人',
      emptyConditionsPrompt: '当前条件组为空（将不命中任何成员），请添加至少 1 条条件。',
      groupPrefix: '嵌套条件组',
    },
    pages: {
      treeTitle: '侧边栏页面目录',
      selectAll: '全选',
      clearAll: '清空',
      defaultBasePageBadge: '默认基础页',
      activitiesNoticeTitle: '默认基础页面（不可配置）',
      activitiesNoticeDesc: '默认基础落地页始终对所有已授权成员开放，无需勾选也不支持页面级变量裁剪。',
      derivedFootnote: '明细详情页随对应主页面权限自动派生，并继承主页面的变量范围。',
      derivedBadgePrefix: '自动派生',
      uncheckedPromptTitle: '当前页面未在此规则中授权',
      uncheckedPromptDesc: '勾选左侧复选框或点击下方按钮启用后，即可为该页面单独配置互不干扰的变量筛选范围。',
      enablePageBtn: '启用此页面',
      grantedBadge: '已授权',
      notGrantedBadge: '未授权',
      variablesHeading: '页面专属变量范围',
      variablesSubtitle: '以下变量配置仅作用于当前页面，与其他页面完全隔离、互不影响。',
      noVariablesForPage: '当前页面没有可配置的筛选变量。',
      modeAll: '不限',
      modeDynamic: '动态',
      modeManual: '手动',
      dynamicBindingLabel: '动态绑定属性',
      dynamicBindings: {
        'user.l1Dept': '用户所属一级部门',
        'user.l2Dept': '用户所属二级部门',
        'user.orgSubtree': '用户所属组织及下级',
        'user.orgAncestorsAndSubtree': '用户所属部门、所有上级及下级',
        'user.self': '当前登录人本人',
        'user.email': '当前登录人邮箱',
        'user.region': '用户所属业务区域',
      },
      allowUnfilteredAllLabel: '允许查看不筛选“全部”',
      allowUnfilteredAllDesc: '开启后保留页面筛选栏的“全部”选项；关闭后强制收敛至授权范围。',
      manualOrgLabel: '允许的组织架构节点',
      manualEnumLabel: '允许的枚举选项',
      manualUserLabel: '允许的负责人 / 成员',
      manualUserSearchPlaceholder: '搜索成员姓名或部门…',
      scopedBadge: '已限变量',
      orgHierarchyBadge: '组织架构',
      noVariablesTag: '无注册筛选变量',
      dynamicOrgModes: {
        self_and_descendants: '所属组织节点及下级',
        ancestors_self_and_descendants: '上级、自身及下级',
      },
      globalVariantsHeading: '全局共享变量（Variant）权限',
      globalVariantsAppliedPrefix: '作用于',
      globalVariantsAppliedSuffix: '个页面',
      variantInheritBadge: '继承全局',
      variantOverrideBadge: '本页覆盖',
      switchToOverrideBtn: '本页覆盖（Override）',
      resetToInheritBtn: '恢复继承全局',
    },
    dataSources: {
      caption: '明细数据源权限独立于页面权限，仅控制底层明细数据行与穿透下钻列表；未配置的数据源默认禁止访问。',
      modeAll: '全部明细',
      modeOrgBound: '跟随组织',
      modeManual: '手动节点',
      modeExpression: '字段表达式',
      modeDenied: '禁止访问',
      orgBindingLabel: '动态关联层级',
      manualNodesLabel: '允许查看明细的组织架构节点',
      deniedHint: '本规则不授予该数据源的明细行访问权限（若成员命中其他规则，将按多规则并集生效）。',
      accessLabel: '是否允许访问',
      recordPermissionsTitle: '记录权限',
      recordActionsTitle: '可对记录进行的操作',
      actionCreate: '可新增记录',
      actionUpdate: '可编辑记录',
      actionDelete: '可删除记录',
      recordScopeTitle: '可阅读的记录范围',
      scopeAll: '全部可读',
      scopeRelatedToMe: '与成员本人相关',
      scopeConditions: '满足特定条件',
      relatedToMeAddField: '添加关联字段',
      relatedMatchPrefix: '满足以下',
      relatedCombinatorOr: '任一条件 (或)',
      relatedCombinatorAnd: '全部条件 (且)',
      currentVisitorPill: '访问者本人',
      matchVisitorOrg: '匹配访问者组织',
      filterCardTitle: '设置筛选条件',
      satisfyPrefix: '条件关系',
      combinatorAnd: '且',
      combinatorOr: '或',
      addConditionBtn: '添加条件',
      addConditionGroupBtn: '添加条件组',
      disabledPrompt: '未开启此数据源访问权限',
      enableAccessBtn: '开启访问',
      orgTreeModes: {
        exact: '节点一致',
        self_and_descendants: '节点一致及下级',
        self_and_ancestors: '节点一致及上级',
        ancestors_self_and_descendants: '节点一致、上级及下级',
      },
      conditionOrgModes: {
        exact: '精确匹配',
        self_and_descendants: '包含',
      },
    },
  },
  simulator: {
    searchMemberPlaceholder: '搜索成员姓名、部门或邮箱…',
    allDeptsFilter: '全部部门',
    deptFilterLabel: '按部门浏览',
    memberListEmpty: '暂无可预览的匹配成员',
    noAuthorizedMembers: '暂无已授权登录的成员',
    noAuthorizedMembersDesc: '请先在「人员授权」标签页添加可登录的部门或成员，然后再在此预览生效权限。',
    selectMemberPrompt: '请从左侧选择一名成员以预览其合并后的最终生效权限',
    loadingPreview: '正在计算生效权限…',
    previewError: '无法计算该成员的生效权限',
    retryPreview: '重新计算',
    adminBadge: '系统管理员',
    adminGlobalInvariantTitle: '管理员全局无限制权限（不受权限规则约束）',
    adminGlobalInvariantDesc: '始终拥有全部页面访问权限与全部数据源的完整权限（所有行、列及共享视图），任何权限规则均不会对其生效。',
    adminRulesBypassNote: '管理员全局放行，不受权限规则影响',
    loginAllowedBadge: '允许登录',
    loginDeniedBadge: '未授权登录',
    assignedRolesLabel: '已分配角色',
    matchedRulesLabel: '命中规则',
    noMatchedRules: '未命中任何启用规则',
    defaultFallbackBadge: '成员',
    noRoleBadge: '无角色',
    pagesSectionTitle: '可见页面权限',
    hiddenPagesTitle: '已自动隐藏页面（变量无可见值）',
    hiddenPageEmptyVarsReason: '变量无可见值',
    dsActionsLabel: '操作权限',
    dsActionRead: '查看',
    variablesSectionTitle: '组织架构变量与筛选范围',
    pageVariablesSectionTitle: '各页面专属变量生效范围',
    variantSourceGlobalInherit: '继承全局',
    variantSourcePageOverride: '本页覆盖',
    variantSourceMixed: '全局 + 本页覆盖',
    relatedCombinatorOrBadge: '任一（或）',
    relatedCombinatorAndBadge: '全部（且）',
    dataSourcesSectionTitle: '明细数据源访问权限',
    allPagesAllowed: '全部页面',
    allDeptsAllowed: '不限（全部组织节点）',
    noDeptsAllowed: '无可用范围',
    allowUnfilteredYes: '允许不筛选“全部”',
    allowUnfilteredNo: '禁止不筛选“全部”',
    dsAllowedBadge: '允许访问',
    dsDeniedBadge: '拒绝访问',
    resolvedExpressionsLabel: '生效表达式',
    varModeAllShort: '不限',
    varModeDynamicShort: '动态',
    varModeOrgBoundShort: '跟随组织架构',
    varModeManualShort: '手动指定',
    dsModeAllShort: '全部明细',
    dsModeOrgBoundShort: '跟随用户组织架构',
    dsModeManualShort: '手动勾选组织节点',
    dsModeExpressionShort: '字段表达式条件',
    dsModeDeniedShort: '禁止查看明细',
    scopeKindAll: '全部可读',
    scopeKindRelatedToMe: '与成员本人相关',
    scopeKindConditions: '满足特定条件',
    attributionAdminBypass: '系统管理员全量放行',
    attributionGuestBypass: '访客模式全量放行',
    attributionUserOverride: '命中个人规则覆盖',
    attributionDeptRulePrefix: '继承自 ',
    attributionDeptRuleSuffix: ' 部门规则',
    attributionRolePrefix: '命中角色：',
    attributionRoleSuffix: '',
    attributionRoleUnionPrefix: '多角色并集：',
    attributionPolicyRulePrefix: '命中规则：',
    attributionPolicyRuleUnionPrefix: '多规则并集：',
    attributionDefaultPolicy: '命中成员规则',
    attributionImplicitDefault: '系统默认规则',
  },
};

export const DEFAULT_PERMISSIONS_PAGE_COPY_EN: PermissionsPageCopy = {
  title: 'Permissions',
  subtitle: 'Manage login access, role definitions, and unified page & detail data permission rules',
  loading: 'Loading permissions configuration…',
  loadError: 'Failed to load permissions configuration',
  retry: 'Retry',
  save: 'Save changes',
  saving: 'Saving…',
  savedToast: 'Permissions saved and applied',
  saveFailedToast: 'Failed to save permissions configuration',
  revisionBadge: 'Policy rev',
  tabs: {
    allowlist: 'Member Access',
    roles: 'Roles',
    rules: 'Permission Rules',
    preview: 'Permission Preview',
  },
  rolesTab: {
    caption: 'Manage page and data access via roles. Members with multiple roles receive the union of all assigned role permissions.',
    countSuffix: 'roles',
    colRole: 'Role',
    colMembers: 'Members',
    createBtn: 'New Role',
    builtinBadge: 'Built-in',
    envLockedBadge: 'Env-protected',
    customBadge: 'Custom Role',
    editBtn: 'Edit',
    deleteBtn: 'Delete',
    deleting: 'Deleting…',
    defaultFallbackNote: 'Applies when no custom role is assigned',
    noMembersAssigned: 'No members assigned',
    membersCountUnit: 'members',
    createModalTitle: 'New Role',
    editModalTitle: 'Edit Role',
    roleNameLabel: 'Role Name',
    roleNamePlaceholder: 'e.g. Regional Analyst',
    roleDescLabel: 'Description',
    roleDescPlaceholder: 'Describe this role’s scope or responsibilities (optional)',
    roleNameRequired: 'Role name is required',
    createSuccessToast: 'Role created',
    updateSuccessToast: 'Role updated',
    deleteSuccessToast: 'Role deleted',
    deleteFailedToast: 'Failed to delete role, please retry',
    membersModalTitle: 'Assign Role Members',
    userOnlyNotice: 'Roles can only be assigned to individual members, not departments or org units',
    allDeptsFilter: 'All Departments',
    deptFilterLabel: 'Filter members by department',
    selectedSummary: 'Selected',
    saveBtn: 'Save',
    savingBtn: 'Saving…',
    cancelBtn: 'Cancel',
  },
  allowlist: {
    addLoginAuthBtn: 'Add Login Access',
    addAuthTitle: 'Add Login Access',
    modalSearchPlaceholder: 'Search users or departments…',
    modalSearchDeptsLabel: 'Departments',
    modalSearchMembersLabel: 'Members',
    orgRootLabel: 'Org Directory',
    modalSubDept: 'Sub-depts',
    modalCancel: 'Cancel',
    modalConfirm: 'Confirm',
    authorizedDeptsLabel: 'Authorized Departments',
    memberDeptDerivedBadge: 'Dept Inherited',
    superAdminBadge: 'Super Admin',
    adminRoleBadge: 'Admin',
    envLockedBadge: 'Env-protected',
    defaultRoleBadge: 'Member',
    noRoleBadge: 'No role',
    memberRolesEmptyHint: 'No custom roles yet. Create a role in the Roles tab first.',
    memberRolesSavedToast: 'Member roles updated',
    memberRolesSaveFailedToast: 'Failed to update member roles, please retry',
    authorizedMembersTitle: 'Authorized Members',
    authorizedEmptyTitle: 'No authorized departments or members yet',
    authorizedEmptyDesc: 'Click "Add Login Access" to select departments or members from the organization directory.',
    searchPlaceholder: 'Search by name, org path, role, or title…',
    searchClearLabel: 'Clear search',
    searchEmptyTitle: 'No matching authorized members',
    searchEmptyDesc: 'Try another keyword or clear your search filter.',
    colMember: 'Member',
    colOrg: 'Organization',
    colRole: 'Role',
    colActions: 'Actions',
    unassignedOrg: 'Unassigned',
    selectAllLabel: 'Select all members',
    selectMemberLabel: 'Select member',
    roleTriggerAriaLabel: 'Edit member roles',
    roleSaving: 'Saving…',
    deptLockedRemoveHint: 'Inherited via department grant',
    batchAssignRolesBtn: 'Batch Assign Roles',
    batchRemoveAuthBtn: 'Batch Revoke Access',
    batchClearSelectionBtn: 'Clear Selection',
    batchRolesApplyBtn: 'Apply to Selected',
    batchRolesHint: 'Replaces roles for selected non-admin members',
    batchRolesSavedToast: 'Batch role assignments saved',
    batchRemoveSuccessToast: 'Direct login access revoked for selected members',
    removeGrant: 'Revoke access',
    noOrgItems: 'No sub-departments or members at this level',
    noMembersMatch: 'No matching directory members or departments found',
    selectedCount: 'Selected',
  },
  confirmDialog: {
    cancelBtn: 'Cancel',
    confirmBtn: 'Confirm',
    confirmingBtn: 'Processing…',
    removeMemberTitle: 'Remove Member Login Access',
    removeMemberImpact: 'Once removed, this member will lose login access unless covered by an authorized department.',
    batchRemoveMembersTitle: 'Batch Remove Member Login Access',
    batchRemoveMembersImpact: 'Selected directly authorized members will lose login access unless covered by an authorized department.',
    removeDeptTitle: 'Remove Department Login Access',
    removeDeptImpact: 'Once removed, members in this department and its sub-departments will no longer inherit login access from this grant.',
    deleteRoleTitle: 'Delete Custom Role',
    deleteRoleImpact: 'Deleting this role removes its page/data rules and member assignments. Affected members fall back to remaining roles or the Member role.',
    deleteRuleTitle: 'Delete Permission Rule',
    deleteRuleImpact: 'Deleting this rule immediately revokes its page and detail data grants. Members matching other enabled rules keep their remaining union permissions.',
  },
  pagesVars: {
    targetLabel: 'Policy target',
    targetDefault: 'Global Default',
    targetDept: 'By Department',
    targetUser: 'By Member',
    selectDept: 'Select department',
    selectUserPlaceholder: 'Search member by name or email…',
    customRuleBadge: 'Custom rule',
    inheritedBadge: 'Inherited',
    resetRule: 'Reset to inherited',
    pagesTitle: 'Accessible Pages',
    pagesDesc: 'Controls which workspace pages appear in navigation, command search, and direct routes',
    selectAllPages: 'Select all pages',
    alwaysVisibleBadge: 'Always visible',
    groups: {
      overview: 'Overview',
      core: 'Core Workspace',
      analytics: 'Analytics',
      detail: 'Detail Pages',
    },
    variablesTitle: 'Header Filter Scope',
    variablesDesc: 'Controls which departments and sub-departments can be selected in page header filters',
    variableModeLabel: 'Filter dimension mode',
    modeAll: 'All',
    modeOrgBound: 'Auto-derived from organization',
    modeManual: 'Manual department selection',
    allowUnfilteredAllLabel: 'Allow unfiltered overview (All)',
    allowUnfilteredAllDesc: 'When off, hides "All" in page filters and defaults to the first allowed department',
    manualDeptsLabel: 'Allowed organization hierarchy nodes',
    orgBindingModeLabel: 'Org hierarchy depth',
    orgBindingModes: {
      l1: "User's L1 Department",
      l2: "User's L2 Department",
      self_and_descendants: 'Own Dept & Subtree',
      ancestors_self_and_descendants: 'Ancestors, Own & Subtree',
    },
    orgBindingModeShort: {
      l1: 'L1 Dept',
      l2: 'L2 Dept',
      self_and_descendants: 'Own & Subtree',
      ancestors_self_and_descendants: 'Ancestors & Subtree',
    },
  },
  dataSources: {
    caption: 'Data source permissions govern underlying detail rows and drilldown tables only. They do not hide pages or restrict page header filters.',
    modeAll: 'All Records',
    modeOrgBound: 'Follow User Org',
    modeManual: 'Manual Org Nodes',
    modeExpression: 'Field Expression',
    modeDenied: 'Denied',
    manualDeptsLabel: 'Allowed organization nodes for detail rows',
    expressionBuilder: {
      combinatorLabel: 'Condition Match',
      combinatorAll: 'AND',
      combinatorAny: 'OR',
      fieldLabel: 'Dataset Field',
      operatorLabel: 'Operator',
      sourceLabel: 'Value Source',
      sourceUserAttr: 'User Attribute',
      sourceLiteral: 'Literal Value',
      userAttrLabel: 'User Attribute',
      literalLabel: 'Literal Value',
      literalPlaceholder: 'Enter value…',
      literalListPlaceholder: 'Comma-separated values…',
      numberPlaceholder: 'Enter number…',
      datePlaceholder: 'Select date…',
      booleanPlaceholder: 'Select value…',
      booleanTrue: 'True',
      booleanFalse: 'False',
      noValueRequired: 'No value required',
      selectNodePlaceholder: 'Select org node…',
      selectEnumPlaceholder: 'Select option…',
      addConditionBtn: 'Add Condition',
      removeConditionBtn: 'Remove',
      operators: {
        eq: 'Equals',
        neq: 'Not equals',
        in: 'In',
        not_in: 'Not in',
        contains: 'Contains',
        not_contains: 'Does not contain',
        gt: 'Greater than',
        gte: 'Greater than or equal',
        lt: 'Less than',
        lte: 'Less than or equal',
        is_empty: 'Is empty',
        is_not_empty: 'Is not empty',
        org_subtree_of: 'Under org subtree',
        equals_user_l1: 'Equals user L1 org',
        equals_user_l2: 'Equals user L2 org',
        is_current_user: 'Current user',
        org_matches_user: 'Matches visitor org',
        org_exact: 'Specific orgs',
        org_self_and_descendants: 'Specific orgs & descendants',
        org_self_and_ancestors: 'Specific orgs & ancestors',
        org_ancestors_self_and_descendants: 'Specific orgs, ancestors & descendants',
      },
    },
  },
  rules: {
    newRuleBtn: 'New Rule',
    editRuleBtn: 'Edit',
    deleteRuleBtn: 'Delete',
    deleting: 'Deleting…',
    createdToast: 'Permission rule created and applied',
    updatedToast: 'Permission rule updated and applied',
    toggledToast: 'Rule status updated',
    deletedToast: 'Rule deleted and applied',
    deleteFailedToast: 'Failed to delete rule, please retry',
    colName: 'Rule',
    colScope: 'Target Scope',
    colSummary: 'Permission Summary',
    colStatus: 'Status',
    colActions: 'Actions',
    defaultTargetName: 'Member',
    defaultTargetSub: 'Built-in default role',
    enabledLabel: 'Enabled',
    disabledLabel: 'Disabled',
    pagesUnit: 'pages',
    scopedVarsUnit: 'scoped pages',
    dataSourcesUnit: 'data sources',
    pagesBadgeUnit: 'pages',
    dataSourcesBadgeUnit: 'data sources',
    deniedBadge: 'No data',
    allDataSourcesDenied: 'All detail sources denied',
    emptyRulesTitle: 'No permission rules yet',
    emptyRulesDesc: 'Click "New Rule" to configure page access, per-page variables, and detail data source rules.',
    emptyScopeSummary: 'No scope conditions',
  },
  ruleStudio: {
    backToList: 'Back to Rules',
    createTitle: 'New Permission Rule',
    editTitle: 'Edit Permission Rule',
    nameLabel: 'Rule Name',
    namePlaceholder: 'e.g. Regional Analytics Access',
    descLabel: 'Description',
    descPlaceholder: 'Describe when this rule applies (optional)',
    enabledLabel: 'Enabled',
    cancelBtn: 'Cancel',
    saveBtn: 'Save Rule',
    savingBtn: 'Saving…',
    tabs: {
      scope: 'Scope',
      pages: 'Page Access',
      dataSources: 'Data Access',
    },
    validation: {
      nameRequired: 'Rule name is required',
      scopeRequired: 'Configure at least 1 complete scope condition (every condition needs at least 1 value and no empty groups)',
      manualVarRequired: 'Select at least 1 allowed value for every manual page variable',
      dsManualRequired: 'Select at least 1 org node for every manual data source',
      dsExpressionInvalid: 'Complete all data source expression conditions with non-empty values',
    },
    scope: {
      title: 'Target Scope Conditions',
      subtitle: 'Combine role, user, and org unit conditions with nested AND / OR groups. Built-in Member is an equal peer to custom roles.',
      combinatorAnd: 'AND',
      combinatorOr: 'OR',
      addConditionBtn: 'Add Condition',
      addGroupBtn: 'Add Nested Group',
      removeConditionLabel: 'Remove condition',
      removeGroupLabel: 'Remove group',
      maxDepthHint: 'Maximum nesting depth (3) reached',
      dimRole: 'Role',
      dimUser: 'User',
      dimOrgUnit: 'Org Unit',
      opIn: 'is in',
      opNotIn: 'is not in',
      selectRolesPlaceholder: 'Select roles…',
      selectUsersPlaceholder: 'Select users…',
      selectOrgsPlaceholder: 'Select org nodes…',
      searchUsersPlaceholder: 'Search by name, email, or dept…',
      searchOrgsPlaceholder: 'Search organizations…',
      noUsersMatch: 'No matching members found',
      noOrgsMatch: 'No matching org nodes found',
      matchedPreviewPrefix: 'Estimated matched members',
      matchedPreviewUnit: '',
      emptyConditionsPrompt: 'This group has no conditions (matches nobody). Add at least 1 condition.',
      groupPrefix: 'Nested Group',
    },
    pages: {
      treeTitle: 'Sidebar Pages',
      selectAll: 'Select All',
      clearAll: 'Clear',
      defaultBasePageBadge: 'Base Page',
      activitiesNoticeTitle: 'Default Base Page (Locked)',
      activitiesNoticeDesc: 'The default landing page is always visible to authorized members without per-page variable overrides.',
      derivedFootnote: 'Detail pages are automatically derived from their parent pages and inherit parent variable scopes.',
      derivedBadgePrefix: 'Derives',
      uncheckedPromptTitle: 'Page not granted by this rule',
      uncheckedPromptDesc: 'Check the page on the left or enable it below to configure isolated per-page filter variable scopes.',
      enablePageBtn: 'Enable This Page',
      grantedBadge: 'Granted',
      notGrantedBadge: 'Not Granted',
      variablesHeading: 'Per-Page Variable Scope',
      variablesSubtitle: 'These variable settings apply exclusively to this page and stay isolated from other pages.',
      noVariablesForPage: 'This page has no configurable filter variables.',
      modeAll: 'All',
      modeDynamic: 'Dynamic',
      modeManual: 'Manual',
      dynamicBindingLabel: 'Dynamic User Binding',
      dynamicBindings: {
        'user.l1Dept': "User's L1 Department",
        'user.l2Dept': "User's L2 Department",
        'user.orgSubtree': "User's Dept & Subtree",
        'user.orgAncestorsAndSubtree': "User's Ancestors, Dept & Subtree",
        'user.self': 'Current Signed-in User',
        'user.email': 'Current User Email',
        'user.region': "User's Region",
      },
      allowUnfilteredAllLabel: 'Allow unfiltered "All"',
      allowUnfilteredAllDesc: 'When on, keeps "All" in page filters; when off, restricts views strictly to granted values.',
      manualOrgLabel: 'Allowed organization nodes',
      manualEnumLabel: 'Allowed options',
      manualUserLabel: 'Allowed owners / members',
      manualUserSearchPlaceholder: 'Search member name or dept…',
      scopedBadge: 'Scoped',
      orgHierarchyBadge: 'Org Hierarchy',
      noVariablesTag: 'No filter variables',
      dynamicOrgModes: {
        self_and_descendants: 'Self & descendants',
        ancestors_self_and_descendants: 'Ancestors, self & descendants',
      },
      globalVariantsHeading: 'Global Shared Variant Permissions',
      globalVariantsAppliedPrefix: 'Applies to',
      globalVariantsAppliedSuffix: 'pages',
      variantInheritBadge: 'Inherit Global',
      variantOverrideBadge: 'Page Override',
      switchToOverrideBtn: 'Override on Page',
      resetToInheritBtn: 'Reset to Inherit Global',
    },
    dataSources: {
      caption: 'Detail data source permissions are independent of page access and govern underlying detail rows & drilldown lists. Unconfigured sources default to Denied.',
      modeAll: 'All Records',
      modeOrgBound: 'Follow Org',
      modeManual: 'Manual Nodes',
      modeExpression: 'Expression',
      modeDenied: 'Denied',
      orgBindingLabel: 'Org Hierarchy Depth',
      manualNodesLabel: 'Allowed organization nodes for detail rows',
      deniedHint: 'This rule denies detail row access for this data source (union applies if another matched rule grants access).',
      accessLabel: 'Allow access',
      recordPermissionsTitle: 'Record permissions',
      recordActionsTitle: 'Allowed record actions',
      actionCreate: 'Create records',
      actionUpdate: 'Edit records',
      actionDelete: 'Delete records',
      recordScopeTitle: 'Readable record scope',
      scopeAll: 'All records',
      scopeRelatedToMe: 'Related to current member',
      scopeConditions: 'Matching specific conditions',
      relatedToMeAddField: 'Add field',
      relatedMatchPrefix: 'Match',
      relatedCombinatorOr: 'Any condition (OR)',
      relatedCombinatorAnd: 'All conditions (AND)',
      currentVisitorPill: 'Current visitor',
      matchVisitorOrg: 'Matches visitor org',
      filterCardTitle: 'Filter conditions',
      satisfyPrefix: 'Match',
      combinatorAnd: 'AND',
      combinatorOr: 'OR',
      addConditionBtn: 'Add condition',
      addConditionGroupBtn: 'Add condition group',
      disabledPrompt: 'Access disabled for this data source',
      enableAccessBtn: 'Enable access',
      orgTreeModes: {
        exact: 'Exact node',
        self_and_descendants: 'Node & descendants',
        self_and_ancestors: 'Node & ancestors',
        ancestors_self_and_descendants: 'Node, ancestors & descendants',
      },
      conditionOrgModes: {
        exact: 'Exact match',
        self_and_descendants: 'Includes descendants',
      },
    },
  },
  simulator: {
    searchMemberPlaceholder: 'Search member by name, department, or email…',
    allDeptsFilter: 'All Departments',
    deptFilterLabel: 'Browse by department',
    memberListEmpty: 'No matching members to preview',
    noAuthorizedMembers: 'No login-authorized members',
    noAuthorizedMembersDesc: 'Grant login access to departments or members in the Member Access tab to preview effective permissions.',
    selectMemberPrompt: 'Select a member on the left to inspect merged effective permissions',
    loadingPreview: 'Calculating effective permissions…',
    previewError: 'Failed to calculate effective permissions',
    retryPreview: 'Retry',
    adminBadge: 'System Admin',
    adminGlobalInvariantTitle: 'Unrestricted Global Admin Access (Unaffected by Permission Rules)',
    adminGlobalInvariantDesc: 'Always has full access to all pages and all data sources (all rows, columns, and shared variants), regardless of any permission rules.',
    adminRulesBypassNote: 'Admin bypass — unaffected by permission rules',
    loginAllowedBadge: 'Login Allowed',
    loginDeniedBadge: 'Not in Allowlist',
    assignedRolesLabel: 'Assigned Roles',
    matchedRulesLabel: 'Matched Rules',
    noMatchedRules: 'No enabled rules matched',
    defaultFallbackBadge: 'Member',
    noRoleBadge: 'No role',
    pagesSectionTitle: 'Visible Pages',
    hiddenPagesTitle: 'Auto-Hidden Pages (Empty Variables)',
    hiddenPageEmptyVarsReason: 'Empty variable values',
    dsActionsLabel: 'Actions',
    dsActionRead: 'Read',
    variablesSectionTitle: 'Org Hierarchy Variable Filter Scope',
    pageVariablesSectionTitle: 'Per-Page Effective Variable Scopes',
    variantSourceGlobalInherit: 'Inherited from global',
    variantSourcePageOverride: 'Page override',
    variantSourceMixed: 'Global + Page override',
    relatedCombinatorOrBadge: 'Any (OR)',
    relatedCombinatorAndBadge: 'All (AND)',
    dataSourcesSectionTitle: 'Detail Data Source Access',
    allPagesAllowed: 'All Pages',
    allDeptsAllowed: 'Unrestricted (All Org Nodes)',
    noDeptsAllowed: 'No Allowed Scope',
    allowUnfilteredYes: 'Unfiltered "All" Allowed',
    allowUnfilteredNo: 'Unfiltered "All" Hidden',
    dsAllowedBadge: 'Allowed',
    dsDeniedBadge: 'Denied',
    resolvedExpressionsLabel: 'Active Expressions',
    varModeAllShort: 'All',
    varModeDynamicShort: 'Dynamic',
    varModeOrgBoundShort: 'Follow User Org',
    varModeManualShort: 'Manual',
    dsModeAllShort: 'All Records',
    dsModeOrgBoundShort: 'Follow User Org',
    dsModeManualShort: 'Manual Org Nodes',
    dsModeExpressionShort: 'Field Expression',
    dsModeDeniedShort: 'Denied',
    scopeKindAll: 'All records',
    scopeKindRelatedToMe: 'Related to current member',
    scopeKindConditions: 'Matching specific conditions',
    attributionAdminBypass: 'Admin Full Access',
    attributionGuestBypass: 'Guest Full Access',
    attributionUserOverride: 'Matched User Override',
    attributionDeptRulePrefix: 'Inherited from ',
    attributionDeptRuleSuffix: ' Dept Rule',
    attributionRolePrefix: 'Role: ',
    attributionRoleSuffix: '',
    attributionRoleUnionPrefix: 'Role Union: ',
    attributionPolicyRulePrefix: 'Rule: ',
    attributionPolicyRuleUnionPrefix: 'Rule Union: ',
    attributionDefaultPolicy: 'Matched Member Rule',
    attributionImplicitDefault: 'System Implicit Default',
  },
};

export function getDefaultPermissionsPageCopy(locale: Locale): PermissionsPageCopy {
  return locale === 'zh' ? DEFAULT_PERMISSIONS_PAGE_COPY_ZH : DEFAULT_PERMISSIONS_PAGE_COPY_EN;
}

