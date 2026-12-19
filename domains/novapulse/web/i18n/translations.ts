import {
  NOVAPULSE_CASHFLOW_ITEMS,
  NOVAPULSE_PROJECT_STATE_BY_KEY,
  type NovaPulseCanonicalWebCategoryKey,
  type NovaPulseLegacyWebCategoryKey,
} from '../../contracts/domain-taxonomy.ts';
import type {
  CalendarEventType,
  CashflowDirection,
  CollectionRiskKey,
  FeishuProjectStatusKey,
  Locale,
  ProjectStatusKey,
  RoleId,
  RouteId,
  SpendCategoryKey,
  TimeRangeId,
} from '../data/types.ts';

const LEGACY_CATEGORY_I18N: Record<NovaPulseLegacyWebCategoryKey, { zh: string; en: string }> = {
  severance: { zh: '离职补偿金', en: 'Severance' },
  procurement_03: { zh: '服务外采03', en: 'Service Outsource 03' },
  channel_outsource: { zh: '外包工时', en: 'Outsource Hours' },
};

function buildCategoryLabels(locale: Locale): Record<SpendCategoryKey, string> {
  const canonical = Object.fromEntries(
    NOVAPULSE_CASHFLOW_ITEMS.map((item) => [
      item.webCategoryKey,
      locale === 'en' ? item.labelEn : item.labelZh,
    ]),
  ) as Record<NovaPulseCanonicalWebCategoryKey, string>;
  return {
    ...canonical,
    labor: locale === 'en' ? 'Labor Cost' : '用工成本',
    severance: LEGACY_CATEGORY_I18N.severance[locale],
    procurement_03: LEGACY_CATEGORY_I18N.procurement_03[locale],
    channel_outsource: LEGACY_CATEGORY_I18N.channel_outsource[locale],
  };
}

function buildFeishuStatusLabels(locale: Locale): Record<FeishuProjectStatusKey, string> {
  return Object.fromEntries(
    Object.entries(NOVAPULSE_PROJECT_STATE_BY_KEY).map(([k, s]) => [
      k,
      locale === 'en' ? s.labelEn : s.labelZh,
    ]),
  ) as Record<FeishuProjectStatusKey, string>;
}

export interface TranslationBundle {
  app: {
    brandName: string;
    brandSubtitle: string;
    searchPlaceholder: string;
    aiTrigger: string;
    aiTitle: string;
    dataReadyBadge: string;
    cadenceTitle: string;
    cadence1700: string;
    cadence1830: string;
    cadence2000: string;
    cadenceFallback: string;
    realDataBadge: string;
    simulatedDataBadge: string;
    readOnlyBadge: string;
    allDepartments: string;
    exportPreview: string;
    lightMode: string;
    darkMode: string;
    accentColor: string;
    languageLabel: string;
    rolePerspective: string;
    keyDepartments: string;
    flaggedProjects: string;
    sidebarProgressTitle: string;
    sidebarProgressHint: string;
    analysisSection: string;
    dashboardsSection: string;
    tablesSection: string;
    toolsSection: string;
    favoritesSection: string;
    switchToToday: string;
    lakeLoadingTitle: string;
    lakeLoadingDesc: string;
    lakeErrorTitle: string;
    lakeEmptyTitle: string;
  };
  topNav: {
    overview: string;
    search: string;
    todayOverview: string;
    monthOverview: string;
    yearOverview: string;
    projects: string;
    clients: string;
    departments: string;
    deptTable: string;
    peopleTable: string;
    activities: string;
  };
  overviewTabs: {
    today: string;
    month: string;
    fullYear: string;
  };
  favorites: {
    sectionTitle: string;
    empty: string;
    addProject: string;
    removeProject: string;
    addDepartment: string;
    removeDepartment: string;
    addView: string;
    removeView: string;
    favorited: string;
    unfavorite: string;
    resetDefaults: string;
    riskKanbanView: string;
  };
  sidebarMenu: {
    settings: string;
    appearance: string;
    theme: string;
    language: string;
    role: string;
    docs: string;
    light: string;
    dark: string;
    system: string;
    contrast: string;
    contrastDefault: string;
    contrastHigh: string;
    paletteFamily: string;
    interfaceTheme: string;
    lightTheme: string;
    darkTheme: string;
    privacyMaskLabel: string;
    privacyMaskOn: string;
    privacyMaskOff: string;
    signingOut: string;
  };
  agentDialog: {
    title: string;
    heroTitle: string;
    heroLead: string;
    values: readonly [
      { title: string; desc: string },
      { title: string; desc: string },
      { title: string; desc: string },
    ];
    promptInstruction: string;
    copyPrompt: string;
    copied: string;
  };
  filterBar: {
    filter: string;
    include: string;
    exclude: string;
    clearAll: string;
    selectedCount: string;
    addFilter: string;
    noMatches: string;
    saveView: string;
    viewNamePlaceholder: string;
    defaultView: string;
    save: string;
    deleteView: string;
    resetView: string;
    createViewConfirm: string;
    overwriteViewConfirm: string;
    builtInNameLocked: string;
    overwriteHint: string;
    searchOptions: string;
    searchPlaceholder: string;
  };
  displayMenu: {
    trigger: string;
    layout: string;
    fields: string;
    showAllFields: string;
    viewSettings: string;
    density: string;
    densityCompact: string;
    densityStandard: string;
    densityComfortable: string;
    gridlines: string;
    groupBy: string;
    groupNone: string;
    sortBy: string;
    sortAsc: string;
    sortDesc: string;
    columns: string;
    reset: string;
    showAllStatuses: string;
    timelineRange: string;
    tableSettingsTitle: string;
    listSettingsTitle: string;
    kanbanSettingsTitle: string;
    timelineSettingsTitle: string;
    calendarSettingsTitle: string;
    summaryBar: string;
    summaryMetrics: string;
    kanbanGroupField: string;
    kanbanWipLimit: string;
    kanbanWipUnlimited: string;
    kanbanSummaryFields: string;
    timelineFirstColumnField: string;
    timelineStartField: string;
    timelineEndField: string;
    timelineNoEndDate: string;
    timelineScale: string;
    timelineScaleWeek: string;
    timelineScaleMonth: string;
    timelineScaleQuarter: string;
    timelineGroupField: string;
    calendarDateField: string;
    calendarDisplay: string;
    calendarMonth: string;
    calendarAgenda: string;
    calendarWeekStartsOn: string;
    weekMonday: string;
    weekSunday: string;
  };
  settingsModal: {
    title: string;
    close: string;
    tabs: {
      general: string;
      account: string;
      appearance: string;
      shortcuts: string;
      preferences: string;
      docs: string;
    };
    shortcuts: {
      global: string;
      detail: string;
      ai: string;
      commandSearch: string;
      toggleAi: string;
      openSettings: string;
      toggleSidebar: string;
      closeDialog: string;
      prevRecord: string;
      nextRecord: string;
      toggleFavorite: string;
      sendMessage: string;
      newLine: string;
      stopReply: string;
    };
    rows: {
      userName: string;
      userEmail: string;
      userDepartment: string;
      timezone: string;
      timezoneSearchPlaceholder: string;
      timezoneNoResults: string;
      interfaceTheme: string;
      interfaceThemeDesc: string;
      lightThemeDesc: string;
      darkThemeDesc: string;
      currentRole: string;
      currentRoleDesc: string;
      departmentScope: string;
      departmentScopeDesc: string;
      appearanceMode: string;
      appearanceModeDesc: string;
      themeFamily: string;
      themeFamilyDesc: string;
      lightTheme: string;
      darkTheme: string;
      contrastMode: string;
      contrastModeDesc: string;
      contrastDefault: string;
      contrastHigh: string;
      reduceMotion: string;
      reduceMotionDesc: string;
      language: string;
      languageDesc: string;
      includePeriodExpense: string;
      includePeriodExpenseDesc: string;
      defaultTimeRange: string;
      favoritesCount: string;
      resetFavorites: string;
      docsTitle: string;
      docsCadence: string;
      docsOperatingRule: string;
      docsPeriodExpenseRule: string;
      docsDrilldownRule: string;
      searchSettings: string;
      searchSettingsPlaceholder: string;
      noMatchingSettings: string;
      searchResultsLabel: string;
      privacyMaskShortcut: string;
    };
    sessions: {
      browserHeading: string;
      mcpHeading: string;
      currentTag: string;
      browserFallback: string;
      mcpFallback: string;
      signedInSuffix: string;
      authorizedSuffix: string;
      revokeMcp: string;
      removeBrowser: string;
      signOutCurrent: string;
      loading: string;
      browserEmpty: string;
      mcpEmpty: string;
      loadError: string;
      revokeError: string;
    };
  };
  nav: Record<RouteId, string>;
  roles: Record<RoleId, { label: string; desc: string }>;
  timeRanges: Record<TimeRangeId, string>;
  departments: Record<string, string>;
  categories: Record<SpendCategoryKey, string>;
  directions: Record<CashflowDirection | 'all', string>;
  projectStatuses: Record<ProjectStatusKey, string>;
  feishuProjectStatuses: Record<FeishuProjectStatusKey, string>;
  risks: Record<CollectionRiskKey, string>;
  calendarTypes: Record<CalendarEventType, string>;
  kpi: {
    ytdCollection: string;
    ytdSpend: string;
    netCashflow: string;
    inTransitCollection: string;
    periodExpenseExcluded: string;
    advanceGap: string;
    budgetBurn: string;
    dailyLaborForecast: string;
    contractValue: string;
    pendingReviews: string;
    clickToDrilldown: string;
  };
  overview: {
    title: string;
    globalTitle: string;
    monthTitle: string;
    todayTitle: string;
    vsPriorMonth: string;
    vs30DayAvg: string;
    dailyAverage30d: string;
    cumulativeCurveTitle: string;
    todayTransactionsTitle: string;
    monthlyTrendTitle: string;
    monthlyTrendSubtitle: string;
    waterfallTitle: string;
    waterfallSubtitle: string;
    spendMixTitle: string;
    spendMixSubtitle: string;
    riskProjectsTitle: string;
    riskProjectsSubtitle: string;
    selfFunding: string;
    advancingCash: string;
    financeTimingNote: string;
  };
  departmentsPage: {
    title: string;
    comparisonTitle: string;
    periodExpenseToggle: string;
    periodExpenseExplain: string;
    matrixTitle: string;
    directPayTitle: string;
    accountManagerTitle: string;
    accountManagerSubtitle: string;
    ledgerPreviewTitle: string;
    expandFullDrilldown: string;
    clients: string;
    invoicedAr: string;
    bidPipeline: string;
    travelDays: string;
    costCategoryChartTitle: string;
    costBucketChartTitle: string;
    monthlySpendTrendTitle: string;
    laborBucket: string;
    directProjectBucket: string;
    reimbursementBucket: string;
  };
  peopleCostPage: {
    title: string;
    totalPeopleCost: string;
    laborCost: string;
    rdManhourCost: string;
    directTravelCost: string;
    employeeReimbCost: string;
    periodExpenseExcluded: string;
    byPersonTab: string;
    byDepartmentTab: string;
    byCategoryTab: string;
    byMonthTab: string;
    byProjectTab: string;
    personColumn: string;
    costCenterColumn: string;
    projectCountColumn: string;
    topProjectColumn: string;
    txCountColumn: string;
  };
  managerEfficiencyPage: {
    title: string;
    accountManagersTab: string;
    projectManagersTab: string;
    revenueTarget: string;
    targetCoverage: string;
    arPerClient: string;
    arPerTravelDay: string;
    avgMonthlyTravel: string;
    peakTravel: string;
    projectCount: string;
    activeProjects: string;
    collectionRate: string;
    avgBudgetBurn: string;
    netAdvanceGap: string;
    pendingReviews: string;
  };
  projectDetailPage: {
    tabLedger: string;
    tabBudget: string;
    tabActivity: string;
    backToProjects: string;
    notFoundTitle: string;
    notFoundAction: string;
    overviewTab: string;
    timelineTab: string;
    transactionsTab: string;
    reviewsTab: string;
    collectionProgress: string;
    budgetBurn: string;
    advanceGap: string;
    financialTimeline: string;
    milestoneTimeline: string;
    linkedReviews: string;
    pmPortfolioPeer: string;
    transactionMix: string;
    latestDayLedger: string;
    allProjectRecords: string;
    contractStatus: string;
    productType: string;
    salesOwner: string;
    deliveryPm: string;
    kickoffDate: string;
    acceptanceDate: string;
    archiveDate: string;
  };
  detailActions: {
    backToList: string;
    prevItem: string;
    nextItem: string;
    favorite: string;
    unfavorite: string;
  };
  personDetailPage: {
    backToPeople: string;
    backToManagers: string;
    backToPeopleTable: string;
    notFoundTitle: string;
    notFoundAction: string;
    overviewTab: string;
    projectsTab: string;
    recordsTab: string;
    peersTab: string;
    totalCost: string;
    laborAndRdCost: string;
    travelAndReimbCost: string;
    managedPortfolio: string;
    collectionProgress: string;
    avgBudgetBurn: string;
    riskProjects: string;
    monthlyCostTrend: string;
    costBreakdownTitle: string;
    laborLabel: string;
    rdManhourLabel: string;
    travelLabel: string;
    reimbLabel: string;
    allocatedProjectsTitle: string;
    recentRecordsTitle: string;
    peerPeopleTitle: string;
    accountManagerSummary: string;
    travelDaysLabel: string;
    invoicedArLabel: string;
    collectionRateLabel: string;
    pendingContractLabel: string;
    costCenterLabel: string;
    departmentLabel: string;
    rolesLabel: string;
    noProjectsEmpty: string;
    noRecordsEmpty: string;
    roleTags: {
      delivery_pm: string;
      account_manager: string;
      rd_staff: string;
      staff: string;
    };
    projectRoles: {
      pm: string;
      sales: string;
      contributor: string;
    };
  };
  departmentDetailPage: {
    backToDepartments: string;
    notFoundTitle: string;
    notFoundAction: string;
    tabs: {
      overview: string;
      projects: string;
      members: string;
      records: string;
    };
    kpis: {
      inflow: string;
      spend: string;
      netCashflow: string;
      periodExpense: string;
      inTransit: string;
      projectCount: string;
      memberCount: string;
      txCount: string;
    };
    orgHierarchyTitle: string;
    parentDeptLabel: string;
    childDeptsLabel: string;
    siblingDeptsLabel: string;
    parentOrgLabel: string;
    costCenterAttrsTitle: string;
    costCenterCodeLabel: string;
    dataOriginLabel: string;
    departmentLevelLabel: string;
    levelPrimary: string;
    levelSub: string;
    monthlyTrendTitle: string;
    spendMixTitle: string;
    leadersTitle: string;
    accountManagersLabel: string;
    deliveryPmsLabel: string;
    managedContractLabel: string;
    projectsTitle: string;
    membersTitle: string;
    recordsTitle: string;
    memberCostLabel: string;
    memberProjectsLabel: string;
    noChildDeptsEmpty: string;
    noProjectsEmpty: string;
    noMembersEmpty: string;
    noLeadersEmpty: string;
    noRecordsEmpty: string;
  };
  clientDetailPage: {
    backToProjects: string;
    notFoundTitle: string;
    notFoundAction: string;
    tabs: {
      projects: string;
      collections: string;
    };
    kpis: {
      contractTotal: string;
      collected: string;
      ar: string;
      collectionRate: string;
      inTransit: string;
      actualSpend: string;
      advanceGap: string;
      projectCount: string;
      activeProjects: string;
      riskProjects: string;
    };
    clientAttrsTitle: string;
    regionLabel: string;
    cityLabel: string;
    unassignedLabel: string;
    firstProjectDateLabel: string;
    latestActivityDateLabel: string;
    departmentsLabel: string;
    cooperationSummaryTitle: string;
    teamTitle: string;
    accountManagersLabel: string;
    deliveryPmsLabel: string;
    projectsTitle: string;
    collectionsTitle: string;
    noProjectsEmpty: string;
    noCollectionsEmpty: string;
    noTeamEmpty: string;
  };
  projectsPage: {
    title: string;
    tableView: string;
    kanbanView: string;
    ganttView: string;
    timelineView: string;
    calendarView: string;
    listView: string;
    budgetReviewQueue: string;
    estimatedDateBadge: string;
    reviewPendingBadge: string;
    overBudgetBadge: string;
    viewTransactions: string;
    contractAmount: string;
    collected: string;
    spend: string;
    inTransit: string;
    milestone: string;
    manDays: string;
    grossProfit: string;
    milestoneKickoff: string;
    milestoneCollected: string;
    milestonePlannedAr: string;
    milestoneDelivery: string;
    milestoneAcceptance: string;
    milestoneStatusDone: string;
    milestoneStatusPlanned: string;
    milestoneStatusRisk: string;
    milestoneStatusOverdue: string;
  };
  calendarPage: {
    title: string;
    todayLabel: string;
    eventLegend: string;
    dayDetailTitle: string;
    noEventsDay: string;
    openDayRecords: string;
    decRiskSummary: string;
  };
  drilldown: {
    titleDefault: string;
    recordsCount: string;
    totalAmount: string;
    searchPlaceholder: string;
    includePeriodExpense: string;
    resetFilters: string;
    noRecords: string;
    sourceId: string;
    contractNo: string;
    periodExpense: string;
    sourceTable: string;
    queryFailed: string;
    queryRunning: string;
    exportCsv: string;
    askAi: string;
    directionLabel: string;
    allCategories: string;
    highRiskOnly: string;
    allLatestRows: string;
    rowsUnit: string;
    showAll: string;
    columns: {
      date: string;
      department: string;
      category: string;
      subCategory: string;
      project: string;
      counterparty: string;
      owner: string;
      amount: string;
      status: string;
    };
    statuses: Record<string, string>;
  };
  privacy: {
    privacyMaskLabel: string;
    privacyMaskDesc: string;
    privacyMaskOn: string;
    privacyMaskOff: string;
  };
  ai: {
    placeholder: string;
    send: string;
    thinking: string;
    contextChip: string;
    openRecordsBtn: string;
    jumpViewBtn: string;
    simulatorTitle: string;
    simulatorContract: string;
    simulatorExtraSpend: string;
    simulatorRun: string;
    suggestions: Record<RouteId, string[]>;
  };
  calendarActivities: {
    all: string;
    receipts: string;
    spend: string;
    milestones: string;
    selectedDay: string;
    fullMonth: string;
    noActivities: string;
    daySummary: string;
    activitiesCount: string;
  };
  login: {
    title: string;
    tabSso: string;
    tabQr: string;
    ssoButton: string;
    ssoRedirecting: string;
    ssoVerifying: string;
    qrHint: string;
    qrSimulate: string;
    qrScanned: string;
    qrRefresh: string;
    signOut: string;
    onlyFeishuNote: string;
    builtWithFactory: string;
    statusPage: string;
    continueAsPrefix: string;
    continueAsSuffix: string;
    switchAccount: string;
    removeAccount: string;
    backToRemembered: string;
  };
  permissionsPage: {
    title: string;
    subtitle: string;
    loading: string;
    loadError: string;
    retry: string;
    save: string;
    saving: string;
    savedToast: string;
    saveFailedToast: string;
    revisionBadge: string;
    tabs: {
      allowlist: string;
      roles: string;
      rules: string;
      preview: string;
    };
    rolesTab: {
      caption: string;
      countSuffix: string;
      colRole: string;
      colMembers: string;
      createBtn: string;
      builtinBadge: string;
      envLockedBadge: string;
      customBadge: string;
      editBtn: string;
      deleteBtn: string;
      deleting: string;
      defaultFallbackNote: string;
      noMembersAssigned: string;
      membersCountUnit: string;
      createModalTitle: string;
      editModalTitle: string;
      roleNameLabel: string;
      roleNamePlaceholder: string;
      roleDescLabel: string;
      roleDescPlaceholder: string;
      roleNameRequired: string;
      createSuccessToast: string;
      updateSuccessToast: string;
      deleteSuccessToast: string;
      deleteFailedToast: string;
      membersModalTitle: string;
      userOnlyNotice: string;
      allDeptsFilter: string;
      deptFilterLabel: string;
      selectedSummary: string;
      saveBtn: string;
      savingBtn: string;
      cancelBtn: string;
    };
    allowlist: {
      addLoginAuthBtn: string;
      addAuthTitle: string;
      modalSearchPlaceholder: string;
      modalSearchDeptsLabel: string;
      modalSearchMembersLabel: string;
      orgRootLabel: string;
      modalSubDept: string;
      modalCancel: string;
      modalConfirm: string;
      authorizedDeptsLabel: string;
      memberDeptDerivedBadge: string;
      superAdminBadge: string;
      adminRoleBadge: string;
      envLockedBadge: string;
      defaultRoleBadge: string;
      noRoleBadge: string;
      memberRolesEmptyHint: string;
      memberRolesSavedToast: string;
      memberRolesSaveFailedToast: string;
      authorizedMembersTitle: string;
      authorizedEmptyTitle: string;
      authorizedEmptyDesc: string;
      searchPlaceholder: string;
      searchClearLabel: string;
      searchEmptyTitle: string;
      searchEmptyDesc: string;
      colMember: string;
      colOrg: string;
      colRole: string;
      colActions: string;
      unassignedOrg: string;
      selectAllLabel: string;
      selectMemberLabel: string;
      roleTriggerAriaLabel: string;
      roleSaving: string;
      deptLockedRemoveHint: string;
      batchAssignRolesBtn: string;
      batchRemoveAuthBtn: string;
      batchClearSelectionBtn: string;
      batchRolesApplyBtn: string;
      batchRolesHint: string;
      batchRolesSavedToast: string;
      batchRemoveSuccessToast: string;
      removeGrant: string;
      noOrgItems: string;
      noMembersMatch: string;
      selectedCount: string;
    };
    confirmDialog: {
      cancelBtn: string;
      confirmBtn: string;
      confirmingBtn: string;
      removeMemberTitle: string;
      removeMemberImpact: string;
      batchRemoveMembersTitle: string;
      batchRemoveMembersImpact: string;
      removeDeptTitle: string;
      removeDeptImpact: string;
      deleteRoleTitle: string;
      deleteRoleImpact: string;
      deleteRuleTitle: string;
      deleteRuleImpact: string;
    };
    pagesVars: {
      targetLabel: string;
      targetDefault: string;
      targetDept: string;
      targetUser: string;
      selectDept: string;
      selectUserPlaceholder: string;
      customRuleBadge: string;
      inheritedBadge: string;
      resetRule: string;
      pagesTitle: string;
      pagesDesc: string;
      selectAllPages: string;
      alwaysVisibleBadge: string;
      groups: {
        overview: string;
        core: string;
        analytics: string;
        detail: string;
      };
      variablesTitle: string;
      variablesDesc: string;
      variableModeLabel: string;
      modeAll: string;
      modeOrgBound: string;
      modeManual: string;
      allowUnfilteredAllLabel: string;
      allowUnfilteredAllDesc: string;
      manualDeptsLabel: string;
      orgBindingModeLabel: string;
      orgBindingModes: {
        l1: string;
        l2: string;
        self_and_descendants: string;
        ancestors_self_and_descendants: string;
      };
      orgBindingModeShort: {
        l1: string;
        l2: string;
        self_and_descendants: string;
        ancestors_self_and_descendants: string;
      };
    };
    dataSources: {
      caption: string;
      modeAll: string;
      modeOrgBound: string;
      modeManual: string;
      modeExpression: string;
      modeDenied: string;
      manualDeptsLabel: string;
      expressionBuilder: {
        combinatorLabel: string;
        combinatorAll: string;
        combinatorAny: string;
        fieldLabel: string;
        operatorLabel: string;
        sourceLabel: string;
        sourceUserAttr: string;
        sourceLiteral: string;
        userAttrLabel: string;
        literalLabel: string;
        literalPlaceholder: string;
        literalListPlaceholder: string;
        numberPlaceholder: string;
        datePlaceholder: string;
        booleanPlaceholder: string;
        booleanTrue: string;
        booleanFalse: string;
        noValueRequired: string;
        selectNodePlaceholder: string;
        selectEnumPlaceholder: string;
        addConditionBtn: string;
        removeConditionBtn: string;
        operators: {
          eq: string;
          neq: string;
          in: string;
          not_in: string;
          contains: string;
          not_contains: string;
          gt: string;
          gte: string;
          lt: string;
          lte: string;
          is_empty: string;
          is_not_empty: string;
          org_subtree_of: string;
          equals_user_l1: string;
          equals_user_l2: string;
          is_current_user: string;
          org_matches_user: string;
          org_exact: string;
          org_self_and_descendants: string;
          org_self_and_ancestors: string;
          org_ancestors_self_and_descendants: string;
        };
      };
    };
    rules: {
      newRuleBtn: string;
      editRuleBtn: string;
      deleteRuleBtn: string;
      deleting: string;
      createdToast: string;
      updatedToast: string;
      toggledToast: string;
      deletedToast: string;
      deleteFailedToast: string;
      colName: string;
      colScope: string;
      colSummary: string;
      colStatus: string;
      colActions: string;
      defaultTargetName: string;
      defaultTargetSub: string;
      enabledLabel: string;
      disabledLabel: string;
      pagesUnit: string;
      scopedVarsUnit: string;
      dataSourcesUnit: string;
      pagesBadgeUnit: string;
      dataSourcesBadgeUnit: string;
      deniedBadge: string;
      allDataSourcesDenied: string;
      emptyRulesTitle: string;
      emptyRulesDesc: string;
      emptyScopeSummary: string;
    };
    ruleStudio: {
      backToList: string;
      createTitle: string;
      editTitle: string;
      nameLabel: string;
      namePlaceholder: string;
      descLabel: string;
      descPlaceholder: string;
      enabledLabel: string;
      cancelBtn: string;
      saveBtn: string;
      savingBtn: string;
      tabs: {
        scope: string;
        pages: string;
        dataSources: string;
      };
      validation: {
        nameRequired: string;
        scopeRequired: string;
        manualVarRequired: string;
        dsManualRequired: string;
        dsExpressionInvalid: string;
      };
      scope: {
        title: string;
        subtitle: string;
        combinatorAnd: string;
        combinatorOr: string;
        addConditionBtn: string;
        addGroupBtn: string;
        removeConditionLabel: string;
        removeGroupLabel: string;
        maxDepthHint: string;
        dimRole: string;
        dimUser: string;
        dimOrgUnit: string;
        opIn: string;
        opNotIn: string;
        selectRolesPlaceholder: string;
        selectUsersPlaceholder: string;
        selectOrgsPlaceholder: string;
        searchUsersPlaceholder: string;
        searchOrgsPlaceholder: string;
        noUsersMatch: string;
        noOrgsMatch: string;
        matchedPreviewPrefix: string;
        matchedPreviewUnit: string;
        emptyConditionsPrompt: string;
        groupPrefix: string;
      };
      pages: {
        treeTitle: string;
        selectAll: string;
        clearAll: string;
        defaultBasePageBadge: string;
        activitiesNoticeTitle: string;
        activitiesNoticeDesc: string;
        derivedFootnote: string;
        derivedBadgePrefix: string;
        uncheckedPromptTitle: string;
        uncheckedPromptDesc: string;
        enablePageBtn: string;
        grantedBadge: string;
        notGrantedBadge: string;
        variablesHeading: string;
        variablesSubtitle: string;
        noVariablesForPage: string;
        modeAll: string;
        modeDynamic: string;
        modeManual: string;
        dynamicBindingLabel: string;
        dynamicBindings: {
          'user.l1Dept': string;
          'user.l2Dept': string;
          'user.orgSubtree': string;
          'user.orgAncestorsAndSubtree': string;
          'user.self': string;
          'user.email': string;
          'user.region': string;
        };
        allowUnfilteredAllLabel: string;
        allowUnfilteredAllDesc: string;
        manualOrgLabel: string;
        manualEnumLabel: string;
        manualUserLabel: string;
        manualUserSearchPlaceholder: string;
        scopedBadge: string;
        orgHierarchyBadge: string;
        noVariablesTag: string;
        dynamicOrgModes: {
          self_and_descendants: string;
          ancestors_self_and_descendants: string;
        };
        globalVariantsHeading: string;
        globalVariantsAppliedPrefix: string;
        globalVariantsAppliedSuffix: string;
        variantInheritBadge: string;
        variantOverrideBadge: string;
        switchToOverrideBtn: string;
        resetToInheritBtn: string;
      };
      dataSources: {
        caption: string;
        modeAll: string;
        modeOrgBound: string;
        modeManual: string;
        modeExpression: string;
        modeDenied: string;
        orgBindingLabel: string;
        manualNodesLabel: string;
        deniedHint: string;
        accessLabel: string;
        recordPermissionsTitle: string;
        recordActionsTitle: string;
        actionCreate: string;
        actionUpdate: string;
        actionDelete: string;
        recordScopeTitle: string;
        scopeAll: string;
        scopeRelatedToMe: string;
        scopeConditions: string;
        relatedToMeAddField: string;
        relatedMatchPrefix: string;
        relatedCombinatorOr: string;
        relatedCombinatorAnd: string;
        currentVisitorPill: string;
        matchVisitorOrg: string;
        filterCardTitle: string;
        satisfyPrefix: string;
        combinatorAnd: string;
        combinatorOr: string;
        addConditionBtn: string;
        addConditionGroupBtn: string;
        disabledPrompt: string;
        enableAccessBtn: string;
        orgTreeModes: {
          exact: string;
          self_and_descendants: string;
          self_and_ancestors: string;
          ancestors_self_and_descendants: string;
        };
        conditionOrgModes: {
          exact: string;
          self_and_descendants: string;
        };
      };
    };
    simulator: {
      searchMemberPlaceholder: string;
      allDeptsFilter: string;
      deptFilterLabel: string;
      memberListEmpty: string;
      noAuthorizedMembers: string;
      noAuthorizedMembersDesc: string;
      selectMemberPrompt: string;
      loadingPreview: string;
      previewError: string;
      retryPreview: string;
      adminBadge: string;
      adminGlobalInvariantTitle: string;
      adminGlobalInvariantDesc: string;
      adminRulesBypassNote: string;
      loginAllowedBadge: string;
      loginDeniedBadge: string;
      assignedRolesLabel: string;
      matchedRulesLabel: string;
      noMatchedRules: string;
      defaultFallbackBadge: string;
      noRoleBadge: string;
      pagesSectionTitle: string;
      hiddenPagesTitle: string;
      hiddenPageEmptyVarsReason: string;
      dsActionsLabel: string;
      dsActionRead: string;
      variablesSectionTitle: string;
      pageVariablesSectionTitle: string;
      variantSourceGlobalInherit: string;
      variantSourcePageOverride: string;
      variantSourceMixed: string;
      relatedCombinatorOrBadge: string;
      relatedCombinatorAndBadge: string;
      dataSourcesSectionTitle: string;
      allPagesAllowed: string;
      allDeptsAllowed: string;
      noDeptsAllowed: string;
      allowUnfilteredYes: string;
      allowUnfilteredNo: string;
      dsAllowedBadge: string;
      dsDeniedBadge: string;
      resolvedExpressionsLabel: string;
      varModeAllShort: string;
      varModeDynamicShort: string;
      varModeOrgBoundShort: string;
      varModeManualShort: string;
      dsModeAllShort: string;
      dsModeOrgBoundShort: string;
      dsModeManualShort: string;
      dsModeExpressionShort: string;
      dsModeDeniedShort: string;
      scopeKindAll: string;
      scopeKindRelatedToMe: string;
      scopeKindConditions: string;
      attributionAdminBypass: string;
      attributionGuestBypass: string;
      attributionUserOverride: string;
      attributionDeptRulePrefix: string;
      attributionDeptRuleSuffix: string;
      attributionRolePrefix: string;
      attributionRoleSuffix: string;
      attributionRoleUnionPrefix: string;
      attributionPolicyRulePrefix: string;
      attributionPolicyRuleUnionPrefix: string;
      attributionDefaultPolicy: string;
      attributionImplicitDefault: string;
    };
  };
  funnel: {
    title: string;
    subtitle: string;
    metricCount: string;
    metricAmount: string;
    kpiTopStage: string;
    kpiFinalStage: string;
    kpiOverallRate: string;
    kpiCollectionRealization: string;
    kpiBottleneck: string;
    stageStepRate: string;
    stageOverallRate: string;
    stageDropOff: string;
    stageCountUnit: string;
    funnelChartTitle: string;
    funnelChartSubtitle: string;
    deptCompareTitle: string;
    deptCompareSubtitle: string;
    drilldownTitle: string;
    drilldownHint: string;
    drilldownEmpty: string;
    colDepartment: string;
    colOverallRate: string;
    colCollectionRate: string;
    colContract: string;
    colProject: string;
    colClient: string;
    colStatus: string;
    colAmount: string;
    colDate: string;
    colOwner: string;
    openProjectDetail: string;
    openDepartmentDetail: string;
    dataSourceDeniedBadge: string;
    emptyTitle: string;
    emptyDesc: string;
    allStagesHint: string;
  };
  funnelPage: {
    tableLabel: string;
    presetsLabel: string;
    customViewsLabel: string;
    saveView: string;
    updateView: string;
    deleteView: string;
    resetToDefault: string;
    viewNamePlaceholder: string;
    confirmSave: string;
    cancel: string;
    configuratorToggle: string;
    entityKeyLabel: string;
    countModeLabel: string;
    countModeDistinct: string;
    countModeRows: string;
    valueFieldLabel: string;
    countOnlyOption: string;
    valueAggLabel: string;
    valueAggSum: string;
    valueAggAvg: string;
    valueAggNone: string;
    progressionModeLabel: string;
    progressionIndependent: string;
    progressionCumulative: string;
    breakdownDimensionLabel: string;
    noBreakdown: string;
    stagesTitle: string;
    addStage: string;
    removeStage: string;
    moveStageUp: string;
    moveStageDown: string;
    generateStagesFromDim: string;
    selectDimensionPlaceholder: string;
    stageLabelPlaceholder: string;
    stageConditionsLabel: string;
    allRecordsLabel: string;
    resetTableDefault: string;
    breakdownTitle: string;
    breakdownSubtitle: string;
    drilldownColumnsAuto: string;
    noNumericValueHint: string;
    settingsToggle: string;
    stageFieldLabel: string;
    aggregationLabel: string;
    aggCount: string;
    aggSum: string;
    aggAvg: string;
    statFieldLabel: string;
    conversionModeLabel: string;
    conversionCumulative: string;
    conversionIndependent: string;
    groupBreakdownLabel: string;
    groupBreakdownNone: string;
    stageOrderLabel: string;
    stageVisibleToggle: string;
    stepRateLabel: string;
    overallRateLabel: string;
    modalCloseLabel: string;
    modalSearchPlaceholder: string;
    clickStageHint: string;
    viewModeLabel: string;
    viewTotal: string;
    viewSplit: string;
  };
  pivotPage: {
    tableSelectorLabel: string;
    viewsLabel: string;
    filterPlaceholder: string;
    clearFilters: string;
    saveView: string;
    updateView: string;
    deleteView: string;
    viewNamePlaceholder: string;
    confirmSave: string;
    cancel: string;
  };
}

export const translations: Record<Locale, TranslationBundle> = {
  zh: {
    app: {
      brandName: '星澜经营驾驶舱',
      brandSubtitle: 'NovaPulse BI',
      searchPlaceholder: '搜索项目、合同、部门或命令...',
      aiTrigger: 'AI 助手',
      aiTitle: 'NovaPulse BI AI',
      dataReadyBadge: '实时数据湖已就绪',
      cadenceTitle: '每日数据同步节拍',
      cadence1700: '19:00 前完成多源检查与拉取对齐（多维表 / CRM / 薪福通）',
      cadence1830: '19:00 整批校验并原子切换至生产只读快照',
      cadence2000: '19:00 快照校验完成后自动刷新湖仓只读工作台视图',
      cadenceFallback: '若对账异常自动沿用昨日数据，并在 30 分钟应急窗口唤醒运维 Agent',
      realDataBadge: '真实数据',
      simulatedDataBadge: '沙盒数据',
      readOnlyBadge: '只读视角',
      allDepartments: '全公司汇总',
      exportPreview: '导出预览',
      lightMode: '浅色模式',
      darkMode: '深色模式',
      accentColor: '主题强调色',
      languageLabel: '界面语言',
      rolePerspective: '权限视角',
      keyDepartments: '重点部门',
      flaggedProjects: '高垫资预警项目',
      sidebarProgressTitle: '在途回款转化',
      sidebarProgressHint: '已回款与在途回款实时跟踪',
      analysisSection: '分析',
      dashboardsSection: '仪表盘',
      tablesSection: '数据表',
      toolsSection: '工具',
      favoritesSection: '收藏',
      switchToToday: '切换至最新业务日',
      lakeLoadingTitle: '正在加载企业数据湖…',
      lakeLoadingDesc: '正在校验访问授权并载入最新指标快照，请稍候。',
      lakeErrorTitle: '数据加载异常',
      lakeEmptyTitle: '暂无符合权限范围的业务数据',
    },
    topNav: {
      overview: '概览',
      search: '搜索',
      todayOverview: '今日概览',
      monthOverview: '本月概览',
      yearOverview: '全年概览',
      projects: '项目',
      clients: '客户',
      departments: '部门',
      deptTable: '部门',
      peopleTable: '人员',
      activities: '动态',
    },
    overviewTabs: {
      today: '今日',
      month: '本月',
      fullYear: '全年',
    },
    favorites: {
      sectionTitle: '收藏',
      empty: '暂无收藏项目或视图',
      addProject: '收藏项目',
      removeProject: '取消收藏',
      addDepartment: '收藏部门',
      removeDepartment: '取消收藏部门',
      addView: '收藏视图',
      removeView: '取消收藏视图',
      favorited: '已收藏',
      unfavorite: '移出收藏',
      resetDefaults: '恢复默认收藏',
      riskKanbanView: '风险项目看板',
    },
    sidebarMenu: {
      settings: '设置',
      appearance: '外观',
      theme: '主题',
      language: '语言',
      role: '角色',
      docs: '文档',
      light: '浅色',
      dark: '深色',
      system: '跟随系统',
      contrast: '高对比',
      contrastDefault: '标准',
      contrastHigh: '高对比',
      paletteFamily: '主题色系',
      interfaceTheme: '界面主题',
      lightTheme: '浅色主题',
      darkTheme: '深色主题',
      privacyMaskLabel: '敏感信息脱敏',
      privacyMaskOn: '已开启',
      privacyMaskOff: '已关闭',
      signingOut: '正在退出…',
    },
    agentDialog: {
      title: '连接我的 Agent',
      heroTitle: '让你的 AI 助手直接读懂你的经营数据',
      heroLead: '无需导出表格，在日常对话中直接获取实时经营指标与项目进展。',
      values: [
        {
          title: '一句话查数看看板',
          desc: '直接问现金流、项目进度、部门成本与漏斗转化，免去翻表。',
        },
        {
          title: '与看板 100% 同源口径',
          desc: '不自己估算汇总，直接获取权威业务数据。',
        },
        {
          title: '本人权限、全程只读',
          desc: '只读不改数，权限范围与你在网页端完全一致。',
        },
      ],
      promptInstruction: '复制下面这句话发给你的 Agent 即可自动接入',
      copyPrompt: '复制提示词',
      copied: '已复制',
    },
    filterBar: {
      filter: '筛选',
      include: '包含',
      exclude: '排除',
      clearAll: '清除全部',
      selectedCount: '项',
      addFilter: '添加筛选',
      noMatches: '无匹配项',
      saveView: '保存视图',
      viewNamePlaceholder: '输入视图名称',
      defaultView: '默认视图',
      save: '保存',
      deleteView: '删除视图',
      resetView: '复位',
      createViewConfirm: '新建视图',
      overwriteViewConfirm: '覆盖视图',
      builtInNameLocked: '内置视图不可覆盖，请输入新名称',
      overwriteHint: '名称与已有自定义视图一致，确认后将覆盖更新',
      searchOptions: '搜索选项...',
      searchPlaceholder: '搜索关键词',
    },
    displayMenu: {
      trigger: '显示',
      layout: '布局',
      fields: '字段',
      showAllFields: '全部显示',
      viewSettings: '视图设置',
      density: '行高',
      densityCompact: '紧凑',
      densityStandard: '标准',
      densityComfortable: '舒适',
      gridlines: '网格线',
      groupBy: '分组',
      groupNone: '不分组',
      sortBy: '排序',
      sortAsc: '升序',
      sortDesc: '降序',
      columns: '显示列',
      reset: '重置显示',
      showAllStatuses: '显示全部项目阶段',
      timelineRange: '时间范围',
      tableSettingsTitle: '表格设置',
      listSettingsTitle: '列表设置',
      kanbanSettingsTitle: '看板设置',
      timelineSettingsTitle: '甘特图设置',
      calendarSettingsTitle: '日历设置',
      summaryBar: '汇总栏',
      summaryMetrics: '汇总指标',
      kanbanGroupField: '分栏字段',
      kanbanWipLimit: 'WIP 上限',
      kanbanWipUnlimited: '不限',
      kanbanSummaryFields: '卡片摘要字段',
      timelineFirstColumnField: '第一列字段',
      timelineStartField: '开始日期',
      timelineEndField: '结束日期',
      timelineNoEndDate: '无结束日期',
      timelineScale: '时间刻度',
      timelineScaleWeek: '周',
      timelineScaleMonth: '月',
      timelineScaleQuarter: '季',
      timelineGroupField: '泳道分组',
      calendarDateField: '日期依据',
      calendarDisplay: '显示模式',
      calendarMonth: '月历',
      calendarAgenda: '日程',
      calendarWeekStartsOn: '每周起始',
      weekMonday: '周一',
      weekSunday: '周日',
    },
    settingsModal: {
      title: '设置',
      close: '关闭设置',
      tabs: {
        general: '通用',
        account: '账户',
        appearance: '外观',
        shortcuts: '快捷键',
        preferences: '偏好设置',
        docs: '口径文档',
      },
      shortcuts: {
        global: '全局',
        detail: '详情页',
        ai: 'AI 助手',
        commandSearch: '命令面板与全局搜索',
        toggleAi: '打开或收起 AI 助手',
        openSettings: '打开系统设置',
        toggleSidebar: '折叠或展开侧边栏',
        closeDialog: '关闭弹窗或面板',
        prevRecord: '切换至上一条记录',
        nextRecord: '切换至下一条记录',
        toggleFavorite: '收藏或取消收藏当前视图或记录',
        sendMessage: '发送提问消息',
        newLine: '输入框换行',
        stopReply: '中断生成或关闭抽屉',
      },
      rows: {
        userName: '姓名',
        userEmail: '邮箱',
        userDepartment: '所属部门',
        timezone: '时区',
        timezoneSearchPlaceholder: '搜索时区、城市或 UTC 偏移…',
        timezoneNoResults: '未找到匹配时区',
        interfaceTheme: '界面主题',
        interfaceThemeDesc: '选择浅色、深色或跟随系统',
        lightThemeDesc: '浅色模式下使用的配色主题',
        darkThemeDesc: '深色模式下使用的配色主题',
        currentRole: '当前权限视角',
        currentRoleDesc: '根据企业组织架构与行级策略自动授权',
        departmentScope: '默认部门范围',
        departmentScopeDesc: '控制总览与报表默认聚焦的业务单元',
        appearanceMode: '外观模式',
        appearanceModeDesc: '在浅色、深色或跟随系统间切换',
        themeFamily: '主题配色',
        themeFamilyDesc: 'Factory 配对浅色与深色工作台色板',
        lightTheme: '浅色主题',
        darkTheme: '深色主题',
        contrastMode: '高对比',
        contrastModeDesc: '增强面板、表格与控件边框轮廓，保持克制的高反差层次',
        contrastDefault: '标准',
        contrastHigh: '高对比',
        reduceMotion: '减少动画',
        reduceMotionDesc: '关闭炫目动效与弹性过渡，仅保留基础交互反馈',
        language: '语言',
        languageDesc: '选择工作台界面显示语言',
        includePeriodExpense: '默认纳入集团期间费用',
        includePeriodExpenseDesc: '审计模式：展示商机阶段与归档前产研期间费用',
        defaultTimeRange: '默认统计周期',
        favoritesCount: '已收藏条目',
        resetFavorites: '恢复默认收藏',
        docsTitle: '运营口径与出报规范',
        docsCadence: '每日 19:00（Asia/Shanghai）数据湖就绪并同步定向推送',
        docsOperatingRule: '运营口径按审批与到账时点计量，早于财务会计确认，仅用于经营监控',
        docsPeriodExpenseRule: '商机阶段及非提前入场的归档前产研支出自动归入集团期间费用',
        docsDrilldownRule: '汇总指标与授权明细均直连生产数据湖并受行级策略实时校验',
        searchSettings: '搜索设置',
        searchSettingsPlaceholder: '搜索设置...',
        noMatchingSettings: '未找到匹配设置项',
        searchResultsLabel: '设置搜索结果',
        privacyMaskShortcut: '敏感信息打码',
      },
      sessions: {
        browserHeading: '浏览器登录',
        mcpHeading: 'AI 助手授权（MCP）',
        currentTag: '当前',
        browserFallback: '浏览器',
        mcpFallback: 'AI 助手',
        signedInSuffix: '登录',
        authorizedSuffix: '授权',
        revokeMcp: '取消授权',
        removeBrowser: '移除',
        signOutCurrent: '退出',
        loading: '加载中…',
        browserEmpty: '暂无已登录浏览器',
        mcpEmpty: '暂无已授权的 AI 助手',
        loadError: '暂时无法加载会话列表',
        revokeError: '操作未成功，请重试',
      },
    },
    nav: {
      overview: '全年概览',
      'overview-month': '本月概览',
      'overview-today': '今日概览',
      activities: '日历动态',
      departments: '部门',
      projects: '项目',
      clients: '客户',
      'dept-table': '部门数据表',
      'people-table': '人员数据表',
      pivot: '透视分析',
      funnel: '漏斗分析',
      'people-cost': '人力与差旅成本',
      'manager-efficiency': '经理人效',
      'project-detail': '项目详情',
      'person-detail': '人员详情',
      'department-detail': '部门详情',
      'client-detail': '客户详情',
      permissions: '权限管理',
      login: '登录',
      status: '服务状态',
      device: '设备授权',
    },
    roles: {
      ops_admin: {
        label: '运营管理员',
        desc: '全量授权部门、期间费用审计与经营调度分析',
      },
      dept_head: {
        label: '部门负责人',
        desc: '按授权业务部门查看看板与明细下钻',
      },
      executive: {
        label: '管理视角（只读）',
        desc: '全公司只读看数：跨部门经营对比与垫资敞口监控',
      },
    },
    timeRanges: {
      today: '最新业务日',
      mtd: '当月累计 (MTD)',
      q4: '本季度 (Q4)',
      ytd: '本年至今 (YTD)',
    },
    departments: {
      all: '全公司汇总',
    },
    categories: buildCategoryLabels('zh'),
    directions: {
      all: '全部流向',
      inflow: '回款流入',
      outflow: '支出占用',
      in_transit: '在途储备',
    },
    projectStatuses: {
      not_started: '未启动',
      in_progress: '交付中',
      ongoing_service: '持续服务',
      on_hold: '已搁置',
      terminated: '已终止',
    },
    feishuProjectStatuses: buildFeishuStatusLabels('zh'),
    risks: {
      none: '无风险',
      watch: '关注',
      high: '高风险',
    },
    calendarTypes: {
      collection_actual: '回款到账',
      collection_due: '预计回款节点',
      spend_major: '大额支出/税费',
      project_milestone: '项目里程碑',
      budget_review: '预算评审',
      pipeline_sla: '数据同步节拍',
    },
    kpi: {
      ytdCollection: '累计实际回款',
      ytdSpend: '累计支出占用',
      netCashflow: '运营净现金流',
      inTransitCollection: '在途/储备回款',
      periodExpenseExcluded: '已剔除集团期间费用',
      advanceGap: '垫资缺口',
      budgetBurn: '预算消耗率',
      dailyLaborForecast: '日均用工成本',
      contractValue: '合同总额',
      pendingReviews: '预算评审记录',
      clickToDrilldown: '点击任意数据点查看明细',
    },
    overview: {
      title: '运营现金流总览',
      globalTitle: '全年概览',
      monthTitle: '本月概览',
      todayTitle: '今日概览',
      vsPriorMonth: '较上月',
      vs30DayAvg: '较月度日均',
      dailyAverage30d: '月度日均',
      cumulativeCurveTitle: '累计净现金流曲线',
      todayTransactionsTitle: '最新业务日流水明细',
      monthlyTrendTitle: '月度回款与支出占用趋势',
      monthlyTrendSubtitle: '点击任意月份柱条或曲线节点，弹窗下钻该周期流水明细',
      waterfallTitle: '运营净现金流构成桥（Waterfall）',
      waterfallSubtitle: '回款合计 − 各分项支出占用 = 运营净现金流，点击任意分项下钻',
      spendMixTitle: '支出占用结构分布',
      spendMixSubtitle: '按 17 项运营口径归集（自动剔除产研集团期间费用）',
      riskProjectsTitle: '重点垫资项目排行（按垫资缺口）',
      riskProjectsSubtitle: '垫资缺口 = 合同累计支出占用 − 累计实际回款，点击行查看合同流水',
      selfFunding: '正向造血',
      advancingCash: '垫资运行',
      financeTimingNote: '运营口径按审批/到账业务时点计量，早于财务会计确认，仅用于经营管理监控，不用于财务报告。',
    },
    departmentsPage: {
      title: '部门现金流与客户经理看板',
      comparisonTitle: '跨部门运营现金流对比',
      periodExpenseToggle: '纳入审计：显示集团承担期间费用',
      periodExpenseExplain: '产研集团商机阶段或合同归档前（非提前入场）支出自动判为集团期间费用，不计入业务部门支出占用。',
      matrixTitle: '月度支出分项矩阵',
      directPayTitle: '美团/慧通直付差旅构成',
      accountManagerTitle: '客户经理效能指标',
      accountManagerSubtitle: '涵盖在管项目、签约规模、回款、支出与净贡献指标（点击成员下钻详情）',
      ledgerPreviewTitle: '部门原始支出与回款台账预览',
      expandFullDrilldown: '打开全量明细弹窗',
      clients: '在管项目',
      invoicedAr: '累计回款',
      bidPipeline: '签约总额',
      travelDays: '高风险项目',
      costCategoryChartTitle: '部门支出分类分布',
      costBucketChartTitle: '人力 / 项目直付 / 报销差旅对比',
      monthlySpendTrendTitle: '部门月度支出占用趋势',
      laborBucket: '人力与工时',
      directProjectBucket: '项目直付/采购/税费',
      reimbursementBucket: '差旅与报销',
    },
    peopleCostPage: {
      title: '人力与差旅成本分析',
      totalPeopleCost: '人力与差旅合计',
      laborCost: '用工成本',
      rdManhourCost: '产研工时成本',
      directTravelCost: '直付差旅',
      employeeReimbCost: '员工报销',
      periodExpenseExcluded: '已剔除期间费用',
      byPersonTab: '按人员',
      byDepartmentTab: '按部门',
      byCategoryTab: '按成本类别',
      byMonthTab: '按月份',
      byProjectTab: '按项目归集',
      personColumn: '人员 / 成本中心',
      costCenterColumn: '归属成本中心',
      projectCountColumn: '关联项目数',
      topProjectColumn: '主要关联项目',
      txCountColumn: '笔数',
    },
    managerEfficiencyPage: {
      title: '客户经理与交付经理人效',
      accountManagersTab: '客户经理（签约与净贡献）',
      projectManagersTab: '交付经理（PM 交付）',
      revenueTarget: '签约总额',
      targetCoverage: '回款 / 签约比',
      arPerClient: '单项目回款',
      arPerTravelDay: '净贡献率',
      avgMonthlyTravel: '月均回款',
      peakTravel: '净贡献',
      projectCount: '在管项目数',
      activeProjects: '在手活跃项目',
      collectionRate: '合同回款率',
      avgBudgetBurn: '平均预算消耗',
      netAdvanceGap: '净垫资敞口',
      pendingReviews: '预算评审数',
    },
    projectDetailPage: {
      tabLedger: '收支流水',
      tabBudget: '预算评审',
      tabActivity: '节点动态',
      backToProjects: '返回项目列表',
      notFoundTitle: '未找到对应合同项目',
      notFoundAction: '返回项目台账',
      overviewTab: '经营概览',
      timelineTab: '资金与里程碑时间线',
      transactionsTab: '关联收支汇总',
      reviewsTab: '预算评审与同 PM 项目',
      collectionProgress: '回款进度',
      budgetBurn: '预算消耗',
      advanceGap: '垫资缺口',
      financialTimeline: '月度收支与累计净现金流',
      milestoneTimeline: '项目里程碑与关键节点',
      linkedReviews: '关联预算评审单',
      pmPortfolioPeer: '同交付经理关联项目',
      transactionMix: '收支分类汇总',
      latestDayLedger: '最新业务日明细',
      allProjectRecords: '项目全周期明细',
      contractStatus: '合同状态',
      productType: '商机状态',
      salesOwner: '客户经理',
      deliveryPm: '交付经理 / PM',
      kickoffDate: '入场时间',
      acceptanceDate: '验收时间',
      archiveDate: '归档时间',
    },
    detailActions: {
      backToList: '返回列表',
      prevItem: '上一项',
      nextItem: '下一项',
      favorite: '收藏',
      unfavorite: '取消收藏',
    },
    personDetailPage: {
      backToPeople: '返回人力与差旅成本',
      backToManagers: '返回经理人效',
      backToPeopleTable: '返回人员数据表',
      notFoundTitle: '未找到对应人员记录',
      notFoundAction: '返回人力与差旅成本',
      overviewTab: '成本与人效概览',
      projectsTab: '关联项目组合',
      recordsTab: '费用与工时流水',
      peersTab: '同部门成员对比',
      totalCost: '累计投入成本',
      laborAndRdCost: '人力与产研工时',
      travelAndReimbCost: '差旅与日常报销',
      managedPortfolio: '负责合同规模',
      collectionProgress: '负责项目回款率',
      avgBudgetBurn: '平均预算消耗',
      riskProjects: '风险关注项目',
      monthlyCostTrend: '月度投入成本结构趋势',
      costBreakdownTitle: '成本构成拆解',
      laborLabel: '薪酬人力',
      rdManhourLabel: '产研工时',
      travelLabel: '差旅交通',
      reimbLabel: '报销费用',
      allocatedProjectsTitle: '参与与负责项目',
      recentRecordsTitle: '关联流水明细',
      peerPeopleTitle: '同部门/同序列同事',
      accountManagerSummary: '客户经理经营指标',
      travelDaysLabel: '高风险项目数',
      invoicedArLabel: '累计回款',
      collectionRateLabel: '净贡献',
      pendingContractLabel: '累计支出',
      costCenterLabel: '成本中心',
      departmentLabel: '组织',
      rolesLabel: '岗位角色',
      noProjectsEmpty: '暂无直接挂靠的合同项目记录',
      noRecordsEmpty: '暂无人员关联成本流水记录',
      roleTags: {
        delivery_pm: '交付经理',
        account_manager: '客户经理',
        rd_staff: '产研人员',
        staff: '成员',
      },
      projectRoles: {
        pm: '交付 PM',
        sales: '销售负责人',
        contributor: '投入成员',
      },
    },
    departmentDetailPage: {
      backToDepartments: '返回部门看板',
      notFoundTitle: '未找到对应部门信息',
      notFoundAction: '返回部门看板',
      tabs: {
        overview: '成本与趋势',
        projects: '归属项目',
        members: '部门成员',
        records: '收支流水',
      },
      kpis: {
        inflow: '累计回款',
        spend: '累计支出占用',
        netCashflow: '运营净现金流',
        periodExpense: '期间费用',
        inTransit: '在途回款',
        projectCount: '归属项目数',
        memberCount: '部门成员数',
        txCount: '收支笔数',
      },
      orgHierarchyTitle: '组织层级关系',
      parentDeptLabel: '上级部门',
      childDeptsLabel: '下级业务单元',
      siblingDeptsLabel: '同级业务单元',
      parentOrgLabel: '所属组织',
      costCenterAttrsTitle: '成本中心属性',
      costCenterCodeLabel: '成本中心编码',
      dataOriginLabel: '数据来源',
      departmentLevelLabel: '部门层级',
      levelPrimary: '一级部门',
      levelSub: '二级部门',
      monthlyTrendTitle: '月度回款与支出趋势',
      spendMixTitle: '支出结构分布',
      leadersTitle: '部门核心负责人',
      accountManagersLabel: '客户经理',
      deliveryPmsLabel: '交付经理',
      managedContractLabel: '在管合同规模',
      projectsTitle: '归属项目清单',
      membersTitle: '部门成员与投入',
      recordsTitle: '部门收支流水',
      memberCostLabel: '累计人员投入',
      memberProjectsLabel: '参与项目数',
      noChildDeptsEmpty: '暂无细分下级部门',
      noProjectsEmpty: '暂无归属合同项目',
      noMembersEmpty: '暂无部门成员记录',
      noLeadersEmpty: '暂无负责人分配记录',
      noRecordsEmpty: '暂无部门收支流水明细',
    },
    clientDetailPage: {
      backToProjects: '返回客户',
      notFoundTitle: '未找到对应客户档案',
      notFoundAction: '返回客户',
      tabs: {
        projects: '合作项目',
        collections: '回款流水',
      },
      kpis: {
        contractTotal: '签约合同总额',
        collected: '累计已回款',
        ar: '待收账款余额',
        collectionRate: '综合回款率',
        inTransit: '在途回款',
        actualSpend: '累计成本占用',
        advanceGap: '净垫资缺口',
        projectCount: '合作项目总数',
        activeProjects: '在手活跃项目',
        riskProjects: '风险关注项目',
      },
      clientAttrsTitle: '客户属性',
      regionLabel: '所属区域',
      cityLabel: '所在城市',
      unassignedLabel: '未标注',
      firstProjectDateLabel: '首次合作日期',
      latestActivityDateLabel: '最近往来日期',
      departmentsLabel: '合作业务部门',
      cooperationSummaryTitle: '合作概况',
      teamTitle: '客户服务团队',
      accountManagersLabel: '负责客户经理',
      deliveryPmsLabel: '负责交付经理',
      projectsTitle: '合作项目明细',
      collectionsTitle: '客户回款与在途流水',
      noProjectsEmpty: '暂无关联合作项目',
      noCollectionsEmpty: '暂无回款及在途流水记录',
      noTeamEmpty: '暂无对接负责人信息',
    },
    projectsPage: {
      title: '项目现金流与里程碑跟踪',
      tableView: '表格',
      kanbanView: '看板',
      ganttView: '甘特时间轴',
      timelineView: '甘特图',
      calendarView: '日历',
      listView: '列表',
      budgetReviewQueue: '项目预算评审记录',
      estimatedDateBadge: '推算排期',
      reviewPendingBadge: '预算评审中',
      overBudgetBadge: '超预算预警',
      viewTransactions: '查看合同流水',
      contractAmount: '合同额',
      collected: '已回款',
      spend: '已占用',
      inTransit: '在途',
      milestone: '最近里程碑',
      manDays: '核定预算',
      grossProfit: '评审日期',
      milestoneKickoff: '入场',
      milestoneCollected: '已回款',
      milestonePlannedAr: '在途回款',
      milestoneDelivery: '交付节点',
      milestoneAcceptance: '验收',
      milestoneStatusDone: '已完成',
      milestoneStatusPlanned: '计划中',
      milestoneStatusRisk: '高风险',
      milestoneStatusOverdue: '已逾期',
    },
    calendarPage: {
      title: '资金与项目节点日历',
      todayLabel: '数据基准日',
      eventLegend: '节点类型筛选',
      dayDetailTitle: '当日节点与资金流水',
      noEventsDay: '该日期暂无关键回款、采购或里程碑节点',
      openDayRecords: '查看当日全量明细',
      decRiskSummary: '在途回款节点提醒（待转化在途回款）',
    },
    drilldown: {
      titleDefault: '运营现金流明细下钻',
      recordsCount: '条记录',
      totalAmount: '筛选合计',
      searchPlaceholder: '搜索项目名、合同号、客户/供应商、人员、备注...',
      includePeriodExpense: '包含集团期间费用',
      resetFilters: '重置筛选',
      noRecords: '当前筛选条件下无匹配明细记录',
      sourceId: '单据编号',
      contractNo: '合同编号',
      periodExpense: '期间费用',
      sourceTable: '来源表',
      queryFailed: '搜索语法或查询条件无效',
      queryRunning: '正在检索明细…',
      exportCsv: '导出 CSV',
      askAi: 'AI 解读',
      directionLabel: '收支方向',
      allCategories: '全部收支项',
      highRiskOnly: '仅看高风险',
      allLatestRows: '全部记录',
      rowsUnit: '条',
      showAll: '显示全部',
      columns: {
        date: '业务日期',
        department: '组织',
        category: '现金流项',
        subCategory: '细分类型',
        project: '项目 / 合同号',
        counterparty: '客户 / 供应商',
        owner: '经办 / 负责人',
        amount: '金额 (CNY)',
        status: '状态',
      },
      statuses: {
        approved: '审批通过',
        received: '已回款',
        in_transit: '在途回款',
        high_risk: '高风险在途',
        period_expense: '集团期间费用',
        refund: '退改红冲',
        已回款: '已回款',
        实际回款: '已回款',
        年内计划: '年内计划',
        在途回款: '在途回款',
        已通过: '已通过',
        审批中: '审批中',
        已作废: '已作废',
      },
    },
    privacy: {
      privacyMaskLabel: '敏感信息脱敏',
      privacyMaskDesc: '对金额、人员姓名、邮箱、客户及合同号进行脱敏保护（⌘⇧M）',
      privacyMaskOn: '已开启脱敏',
      privacyMaskOff: '未脱敏',
    },
    ai: {
      placeholder: '询问现金流异动、期间费用、垫资测算或日报草稿...',
      send: '发送',
      thinking: '正在检索运营现金流明细...',
      contextChip: '当前上下文',
      openRecordsBtn: '弹窗查看对应明细',
      jumpViewBtn: '跳转页面',
      simulatorTitle: '新签合同垫资审批测算',
      simulatorContract: '选择合同项目',
      simulatorExtraSpend: '拟新增采购/垫资金额 (CNY)',
      simulatorRun: '执行垫资测算',
      suggestions: {
        overview: [
          '汇总全球项目区域与主要城市的收入、支出及净现金流表现',
          '解释各月度支出波动与峰值原因',
          '列出当前垫资缺口最大的前 3 个项目',
        ],
        'overview-month': [
          '对比当月累计与上月回款支出变化',
          '汇总当前在途回款转化与待催收重点合同',
          '排查当月被剔除的集团期间费用条目',
        ],
        'overview-today': [
          '拆解最新业务日到账回款与支出明细',
          '对比最新业务日现金流与月度日均水平',
          '排查最新业务日被剔除的集团期间费用条目',
        ],
        activities: [
          '汇总最新业务日的到账回款与大额支出动态',
          '盘点近期重点项目里程碑与预算评审进展',
          '盘点高风险在途回款节点与到期分布',
          '说明每日 19:00 湖仓同步异常自动沿用昨日快照机制',
        ],
        departments: [
          '哪些产研费用被判定为期间费用不计入业务部门？',
          '对比各业务部门回款、支出与净现金流表现',
          '汇总当前客户经理签约与净贡献指标',
        ],
        projects: [
          '列出当前垫资缺口最大的前 3 个项目',
          '盘点处于评审中的项目预算评审记录',
          '汇总在途回款金额最高的合同项目',
        ],
        clients: [
          '列出签约合同总额最高的重点客户与回款进度',
          '排查存在风险项目或回款率偏低的客户列表',
          '汇总各业务部门客户的在途回款分布',
        ],
        'dept-table': [
          '对比各一级与二级部门合同规模与回款进度',
          '排查净现金流承压或预算消耗率偏高的部门',
          '汇总各部门在途应收与项目分布',
        ],
        'people-table': [
          '汇总全员人力成本与关联项目合同贡献排名',
          '对比各部门成员投入成本与负责项目数量',
          '定位参与项目最多的核心交付与客户经理',
        ],
        pivot: [
          '按「部门 × 费用分类」对比支出占用热点',
          '按「项目 × 收支方向」定位净现金流负向缺口最大的合同',
          '按「月份」查看回款与支出结构变化',
        ],
        funnel: [
          '定位预算立项到实际回款各阶段流失最严重的瓶颈环节',
          '对比各业务部门签约到实际回款的转化率差异',
          '排查已签约未进入活跃交付或未形成回款计划的合同项目',
        ],
        'people-cost': [
          '对比用工成本、产研工时、直付差旅与员工报销占比',
          '列出差旅及报销投入最高的 Top 5 人员',
          '哪些产研工时与差旅被划为集团期间费用？',
        ],
        'manager-efficiency': [
          '对比客户经理签约总额、回款与净贡献排名',
          '哪些交付经理名下项目垫资缺口最集中？',
          '汇总高风险项目分布与预算评审进度',
        ],
        'project-detail': [
          '解析当前合同的垫资缺口与在途回款转化风险',
          '列出该合同的预算评审与最近里程碑节点',
          '若追加 ¥10万 采购支出对项目预算消耗率有何影响？',
        ],
        'person-detail': [
          '分析该成员月度人力工时、差旅及报销成本结构变化',
          '评估其负责项目的回款进度与预算消耗风险',
          '对比同部门其他成员的项目投入与回款效率',
        ],
        'department-detail': [
          '分析该部门月度回款、支出占用及净现金流趋势',
          '排查该部门支出占比最高的成本类别与重点项目',
          '查看部门核心负责人及成员项目投入分布',
        ],
        'client-detail': [
          '评估该客户的综合回款率、待收余额与垫资风险',
          '列出该客户名下活跃项目与在途回款转化进度',
          '汇总对接该客户的客户经理与交付经理协同情况',
        ],
        login: [],
        status: [],
        device: [],
        permissions: [
          '查看当前角色的 V3 有效权限范围与数据源策略',
          '对比各全球大区演示身份的页面与行级数据隔离差异',
          '说明组织树向下继承与研发期间费用隔离规则',
        ],
      },
    },
    calendarActivities: {
      all: '全部',
      receipts: '回款',
      spend: '支出',
      milestones: '里程碑',
      selectedDay: '仅看选中日',
      fullMonth: '本月全部',
      noActivities: '当前筛选下暂无活动记录',
      daySummary: '当日汇总',
      activitiesCount: '条动态',
    },
    login: {
      title: 'NovaPulse BI',
      tabSso: '飞书 SSO 登录',
      tabQr: '飞书扫码登录',
      ssoButton: '使用飞书账号登录',
      ssoRedirecting: '正在跳转飞书企业授权…',
      ssoVerifying: '正在验证企业 SSO 身份…',
      qrHint: '请使用飞书移动端扫一扫登录',
      qrSimulate: '模拟飞书扫码确认',
      qrScanned: '已扫码，正在飞书客户端确认…',
      qrRefresh: '刷新二维码',
      signOut: '退出登录',
      onlyFeishuNote: '仅支持飞书企业单点登录（SSO）或扫码认证',
      builtWithFactory: '由 Factory I/O 构建',
      statusPage: 'Status Page',
      continueAsPrefix: '以 ',
      continueAsSuffix: ' 身份继续',
      switchAccount: '使用其他账号',
      removeAccount: '移除此账号',
      backToRemembered: '返回最近登录账号',
    },
    permissionsPage: {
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
        roleNamePlaceholder: '例如：国际业务管理岗',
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
        namePlaceholder: '例如：国际业务部全量分析权限',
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
          activitiesNoticeDesc: '「动态」作为工作台默认基础落地页，始终对所有已授权成员开放，无需勾选也不支持页面级变量裁剪。',
          derivedFootnote: '明细详情页（项目详情、客户详情、部门详情、人员详情）随对应主页面权限自动派生，并继承主页面的变量范围。',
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
    },
    funnel: {
      title: '经营转化漏斗分析',
      subtitle: '追踪从预算评审立项、有效商机、合同签约、活跃交付到计划与实际回款的全链路转化效率',
      metricCount: '按项目/单据数',
      metricAmount: '按合同/金额',
      kpiTopStage: '漏斗顶部立项规模',
      kpiFinalStage: '最终实际回款完成',
      kpiOverallRate: '全链路端到端转化率',
      kpiCollectionRealization: '签约→实际回款兑现率',
      kpiBottleneck: '最大流失瓶颈阶段',
      stageStepRate: '环节转化率',
      stageOverallRate: '累计转化率',
      stageDropOff: '本阶流失',
      stageCountUnit: '项',
      funnelChartTitle: '六阶商业闭环转化漏斗',
      funnelChartSubtitle: '点击任意阶段查看该阶段承接的明细合同与项目清单',
      deptCompareTitle: '各业务部门漏斗转化横向对比',
      deptCompareSubtitle: '对比全授权一级部门在各阶段的转化率与签约回款兑现率',
      drilldownTitle: '阶段明细下钻',
      drilldownHint: '点击阶段条形或下方列表项可透视关联项目与部门详情',
      drilldownEmpty: '当前阶段及筛选条件下暂无匹配明细记录',
      colDepartment: '部门',
      colOverallRate: '端到端转化',
      colCollectionRate: '签约回款率',
      colContract: '合同编号',
      colProject: '项目 / 事项名称',
      colClient: '客户名称',
      colStatus: '当前状态',
      colAmount: '统计金额',
      colDate: '关键日期',
      colOwner: '负责人',
      openProjectDetail: '查看项目详情',
      openDepartmentDetail: '查看部门详情',
      dataSourceDeniedBadge: '数据源受限',
      emptyTitle: '暂无符合当前范围的漏斗数据',
      emptyDesc: '请调整日期区间、部门范围或核实对应数据源访问权限',
      allStagesHint: '请选择上方漏斗中的任意阶段查看对应明细行',
    },
    funnelPage: {
      tableLabel: '数据表',
      presetsLabel: '预设漏斗',
      customViewsLabel: '自定义视图',
      saveView: '保存视图',
      updateView: '更新视图',
      deleteView: '删除视图',
      resetToDefault: '重置为默认',
      viewNamePlaceholder: '输入漏斗视图名称',
      confirmSave: '确认保存',
      cancel: '取消',
      configuratorToggle: '漏斗配置',
      entityKeyLabel: '统计主键（去重实体）',
      countModeLabel: '计数口径',
      countModeDistinct: '按唯一实体去重',
      countModeRows: '按记录行数',
      valueFieldLabel: '金额/数值指标',
      countOnlyOption: '仅计数（不聚合数值）',
      valueAggLabel: '数值聚合方式',
      valueAggSum: '求和',
      valueAggAvg: '均值',
      valueAggNone: '不聚合',
      progressionModeLabel: '转化推进模式',
      progressionIndependent: '独立阶段筛选',
      progressionCumulative: '逐级实体留存（基于上一阶段）',
      breakdownDimensionLabel: '分组对比维度',
      noBreakdown: '不分组对比',
      stagesTitle: '漏斗阶段定义',
      addStage: '添加阶段',
      removeStage: '删除阶段',
      moveStageUp: '上移',
      moveStageDown: '下移',
      generateStagesFromDim: '按维度自动生成阶段',
      selectDimensionPlaceholder: '选择维度字段...',
      stageLabelPlaceholder: '阶段名称',
      stageConditionsLabel: '阶段筛选条件',
      allRecordsLabel: '全部记录',
      resetTableDefault: '重置为数据表默认漏斗',
      breakdownTitle: '维度转化对比',
      breakdownSubtitle: '按所选维度横向对比各阶段规模与端到端转化率',
      drilldownColumnsAuto: '全部字段明细',
      noNumericValueHint: '当前配置为纯计数模式',
      settingsToggle: '漏斗设置',
      stageFieldLabel: '阶段字段',
      aggregationLabel: '聚合方式',
      aggCount: '计数',
      aggSum: '求和',
      aggAvg: '均值',
      statFieldLabel: '统计字段',
      conversionModeLabel: '转化模式',
      conversionCumulative: '累积',
      conversionIndependent: '独立',
      groupBreakdownLabel: '分组对比',
      groupBreakdownNone: '不分组',
      stageOrderLabel: '阶段顺序调整',
      stageVisibleToggle: '显示或隐藏阶段',
      stepRateLabel: '环节转化',
      overallRateLabel: '累计转化',
      modalCloseLabel: '关闭明细弹窗',
      modalSearchPlaceholder: '搜索当前明细记录...',
      clickStageHint: '点击任意漏斗阶段查看明细记录',
      viewModeLabel: '视图模式',
      viewTotal: '总览',
      viewSplit: '分组拆层',
    },
    pivotPage: {
      tableSelectorLabel: '数据表选择',
      viewsLabel: '当前数据表视图',
      filterPlaceholder: '按字段条件筛选...',
      clearFilters: '清除筛选',
      saveView: '保存视图',
      updateView: '更新视图',
      deleteView: '删除视图',
      viewNamePlaceholder: '输入视图名称',
      confirmSave: '确认保存',
      cancel: '取消',
    },
  },
  en: {
    app: {
      brandName: 'NovaPulse BI',
      brandSubtitle: 'NovaPulse BI',
      searchPlaceholder: 'Search projects, contracts, departments, or commands...',
      aiTrigger: 'AI Assistant',
      aiTitle: 'NovaPulse BI AI',
      dataReadyBadge: 'Lakehouse Ready',
      cadenceTitle: 'Daily Data Sync Cadence',
      cadence1700: 'Before 19:00 multi-source check & schema reconciliation (Bitable / CRM / Payroll)',
      cadence1830: '19:00 Atomic batch validation & switch to production read-only snapshot',
      cadence2000: '19:00 Refresh read-only lakehouse workbench snapshots after batch validation',
      cadenceFallback: 'On anomaly, auto-hold prior snapshot and wake Ops Agent within 30 min',
      realDataBadge: 'Real Data',
      simulatedDataBadge: 'Sandbox Data',
      readOnlyBadge: 'Read-Only',
      allDepartments: 'All Departments',
      exportPreview: 'Export Preview',
      lightMode: 'Light Mode',
      darkMode: 'Dark Mode',
      accentColor: 'Accent Color',
      languageLabel: 'Language',
      rolePerspective: 'Role Scope',
      keyDepartments: 'Departments',
      flaggedProjects: 'Advance-Funding Alerts',
      sidebarProgressTitle: 'AR Conversion',
      sidebarProgressHint: 'Live collections vs in-transit AR',
      analysisSection: 'Analysis',
      dashboardsSection: 'Dashboards',
      tablesSection: 'Data Tables',
      toolsSection: 'Tools',
      favoritesSection: 'Favorites',
      switchToToday: 'Switch to Latest Day',
      lakeLoadingTitle: 'Loading Lakehouse Snapshot…',
      lakeLoadingDesc: 'Verifying access policy and hydrating latest business slices.',
      lakeErrorTitle: 'Unable to Load Lakehouse Data',
      lakeEmptyTitle: 'No Authorized Business Data Available',
    },
    topNav: {
      overview: 'Overview',
      search: 'Search',
      todayOverview: 'Today',
      monthOverview: 'This Month',
      yearOverview: 'Full Year',
      projects: 'Projects',
      clients: 'Clients',
      departments: 'Departments',
      deptTable: 'Departments',
      peopleTable: 'People',
      activities: 'Activities',
    },
    overviewTabs: {
      today: 'Today',
      month: 'Month',
      fullYear: 'Year',
    },
    favorites: {
      sectionTitle: 'Favorites',
      empty: 'No favorite projects or views yet',
      addProject: 'Favorite project',
      removeProject: 'Unfavorite project',
      addDepartment: 'Favorite department',
      removeDepartment: 'Unfavorite department',
      addView: 'Save view to favorites',
      removeView: 'Remove saved view',
      favorited: 'Favorited',
      unfavorite: 'Remove from favorites',
      resetDefaults: 'Reset defaults',
      riskKanbanView: 'At-Risk Projects Kanban',
    },
    sidebarMenu: {
      settings: 'Settings',
      appearance: 'Appearance',
      theme: 'Theme',
      language: 'Language',
      role: 'Role',
      docs: 'Docs',
      light: 'Light',
      dark: 'Dark',
      system: 'System',
      contrast: 'High contrast',
      contrastDefault: 'Default',
      contrastHigh: 'High contrast',
      paletteFamily: 'Theme Family',
      interfaceTheme: 'Interface theme',
      lightTheme: 'Light theme',
      darkTheme: 'Dark theme',
      privacyMaskLabel: 'Privacy Mask',
      privacyMaskOn: 'On',
      privacyMaskOff: 'Off',
      signingOut: 'Signing out…',
    },
    agentDialog: {
      title: 'Connect Your Agent',
      heroTitle: 'Let your AI assistant read your operating data directly',
      heroLead: 'Get live operating metrics and project status in everyday conversation, without exporting spreadsheets.',
      values: [
        {
          title: 'Ask in plain language',
          desc: 'Query cashflow, project progress, department costs, and funnel conversion without digging through tables.',
        },
        {
          title: '100% same source as dashboards',
          desc: 'No ad-hoc estimates; answers come directly from authoritative business figures.',
        },
        {
          title: 'Your permissions, strictly read-only',
          desc: 'Read-only access with the exact same permission scope as your web account.',
        },
      ],
      promptInstruction: 'Copy and send this sentence to your Agent to connect automatically',
      copyPrompt: 'Copy prompt',
      copied: 'Copied',
    },
    filterBar: {
      filter: 'Filter',
      include: 'is',
      exclude: 'is not',
      clearAll: 'Clear',
      selectedCount: 'selected',
      addFilter: 'Add filter',
      noMatches: 'No matches',
      saveView: 'Save view',
      viewNamePlaceholder: 'View name',
      defaultView: 'Default',
      save: 'Save',
      deleteView: 'Delete view',
      resetView: 'Reset',
      createViewConfirm: 'Create view',
      overwriteViewConfirm: 'Overwrite view',
      builtInNameLocked: 'Built-in view cannot be overwritten — enter a new name',
      overwriteHint: 'Matches an existing custom view and will overwrite it',
      searchOptions: 'Search options...',
      searchPlaceholder: 'Search records',
    },
    displayMenu: {
      trigger: 'Display',
      layout: 'Layout',
      fields: 'Fields',
      showAllFields: 'Show all',
      viewSettings: 'View',
      density: 'Row height',
      densityCompact: 'Compact',
      densityStandard: 'Standard',
      densityComfortable: 'Comfortable',
      gridlines: 'Gridlines',
      groupBy: 'Group by',
      groupNone: 'No grouping',
      sortBy: 'Sort by',
      sortAsc: 'Ascending',
      sortDesc: 'Descending',
      columns: 'Columns',
      reset: 'Reset display',
      showAllStatuses: 'Show all project phases',
      timelineRange: 'Timeline range',
      tableSettingsTitle: 'Table settings',
      listSettingsTitle: 'List settings',
      kanbanSettingsTitle: 'Kanban settings',
      timelineSettingsTitle: 'Gantt settings',
      calendarSettingsTitle: 'Calendar settings',
      summaryBar: 'Summary bar',
      summaryMetrics: 'Summary metrics',
      kanbanGroupField: 'Lane field',
      kanbanWipLimit: 'WIP limit',
      kanbanWipUnlimited: 'Unlimited',
      kanbanSummaryFields: 'Card summary fields',
      timelineFirstColumnField: 'First column',
      timelineStartField: 'Start date',
      timelineEndField: 'End date',
      timelineNoEndDate: 'No end date',
      timelineScale: 'Time scale',
      timelineScaleWeek: 'Week',
      timelineScaleMonth: 'Month',
      timelineScaleQuarter: 'Quarter',
      timelineGroupField: 'Swimlane group',
      calendarDateField: 'Date field',
      calendarDisplay: 'Display mode',
      calendarMonth: 'Month',
      calendarAgenda: 'Agenda',
      calendarWeekStartsOn: 'Week starts',
      weekMonday: 'Mon',
      weekSunday: 'Sun',
    },
    settingsModal: {
      title: 'Settings',
      close: 'Close settings',
      tabs: {
        general: 'General',
        account: 'Account',
        appearance: 'Appearance',
        shortcuts: 'Shortcuts',
        preferences: 'Preferences',
        docs: 'Docs',
      },
      shortcuts: {
        global: 'Global',
        detail: 'Detail Page',
        ai: 'AI Assistant',
        commandSearch: 'Command palette & search',
        toggleAi: 'Toggle AI assistant',
        openSettings: 'Open settings',
        toggleSidebar: 'Toggle sidebar',
        closeDialog: 'Close dialog or panel',
        prevRecord: 'Previous record',
        nextRecord: 'Next record',
        toggleFavorite: 'Toggle favorite for current view or item',
        sendMessage: 'Send message',
        newLine: 'New line',
        stopReply: 'Stop reply or close drawer',
      },
      rows: {
        userName: 'Name',
        userEmail: 'Email',
        userDepartment: 'Department',
        timezone: 'Time zone',
        timezoneSearchPlaceholder: 'Search time zone, city, or UTC offset...',
        timezoneNoResults: 'No matching time zones',
        interfaceTheme: 'Interface theme',
        interfaceThemeDesc: 'Choose Light, Dark, or follow your system preference',
        lightThemeDesc: 'Theme palette used in light mode',
        darkThemeDesc: 'Theme palette used in dark mode',
        currentRole: 'Active Role Scope',
        currentRoleDesc: 'Automatically scoped from organization directory and access policy',
        departmentScope: 'Department Scope',
        departmentScopeDesc: 'Default business unit filter across overview and reports',
        appearanceMode: 'Appearance',
        appearanceModeDesc: 'Choose Light, Dark, or follow your system preference',
        themeFamily: 'Theme Palette',
        themeFamilyDesc: 'Paired light and dark Factory workspace palettes',
        lightTheme: 'Light theme',
        darkTheme: 'Dark theme',
        contrastMode: 'High contrast',
        contrastModeDesc: 'Strengthen panel, table, and control borders with restrained high-contrast layering',
        contrastDefault: 'Default',
        contrastHigh: 'High contrast',
        reduceMotion: 'Reduce motion',
        reduceMotionDesc: 'Disable decorative animations and springs, keeping basic feedback',
        language: 'Language',
        languageDesc: 'Choose the display language for the workbench',
        includePeriodExpense: 'Include Group Period Expenses',
        includePeriodExpenseDesc: 'Audit mode: include pre-contract & pre-archive Group R&D expenses',
        defaultTimeRange: 'Default Time Range',
        favoritesCount: 'Pinned Favorites',
        resetFavorites: 'Reset Default Favorites',
        docsTitle: 'Operating Model & Cadence',
        docsCadence: 'Daily 19:00 (Asia/Shanghai) lakehouse snapshot ready & scoped dispatch',
        docsOperatingRule: 'Operating cashflow tracks approval & bank receipt timestamps ahead of accounting recognition',
        docsPeriodExpenseRule: 'Pre-contract and pre-archive R&D spend (non-early entry) is absorbed by Group HQ',
        docsDrilldownRule: 'Aggregates and detail rows are served directly from the production lakehouse under live policy checks',
        searchSettings: 'Search settings',
        searchSettingsPlaceholder: 'Search settings...',
        noMatchingSettings: 'No matching settings',
        searchResultsLabel: 'Search results',
        privacyMaskShortcut: 'Mask sensitive data',
      },
      sessions: {
        browserHeading: 'Browser sessions',
        mcpHeading: 'AI assistant access (MCP)',
        currentTag: 'Current',
        browserFallback: 'Browser',
        mcpFallback: 'AI Assistant',
        signedInSuffix: 'Signed in',
        authorizedSuffix: 'Authorized',
        revokeMcp: 'Revoke',
        removeBrowser: 'Remove',
        signOutCurrent: 'Sign out',
        loading: 'Loading…',
        browserEmpty: 'No active browser sessions',
        mcpEmpty: 'No authorized AI assistants',
        loadError: 'Unable to load sessions',
        revokeError: 'Action failed. Try again.',
      },
    },
    nav: {
      overview: 'Annual Overview',
      'overview-month': 'Month Overview',
      'overview-today': 'Today Overview',
      activities: 'Activities',
      departments: 'Departments',
      projects: 'Projects',
      clients: 'Clients',
      'dept-table': 'Departments Table',
      'people-table': 'People Table',
      pivot: 'Pivot Analysis',
      funnel: 'Funnel Analysis',
      'people-cost': 'People Cost',
      'manager-efficiency': 'Manager Efficiency',
      'project-detail': 'Project Detail',
      'person-detail': 'Person Detail',
      'department-detail': 'Department Detail',
      'client-detail': 'Client Detail',
      permissions: 'Permissions',
      login: 'Sign in',
      status: 'System Status',
      device: 'Device Authorization',
    },
    roles: {
      ops_admin: {
        label: 'Ops Admin',
        desc: 'Full authorized scope across business units, period-expense audit, and reporting',
      },
      dept_head: {
        label: 'Dept Head',
        desc: 'Row-level scoped to authorized department dashboards and details',
      },
      executive: {
        label: 'Executive (Read-Only)',
        desc: 'Company-wide read-only visibility across all business units',
      },
    },
    timeRanges: {
      today: 'Latest Day',
      mtd: 'Current Month (MTD)',
      q4: 'Quarter (Q4)',
      ytd: 'Year to Date (YTD)',
    },
    departments: {
      all: 'All Departments',
    },
    categories: buildCategoryLabels('en'),
    directions: {
      all: 'All Directions',
      inflow: 'Cash Inflow',
      outflow: 'Spend Occupancy',
      in_transit: 'In-Transit AR',
    },
    projectStatuses: {
      not_started: 'Not Started',
      in_progress: 'In Progress',
      ongoing_service: 'Ongoing Service',
      on_hold: 'On Hold',
      terminated: 'Terminated',
    },
    feishuProjectStatuses: buildFeishuStatusLabels('en'),
    risks: {
      none: 'No Risk',
      watch: 'Watch',
      high: 'High Risk',
    },
    calendarTypes: {
      collection_actual: 'Receipt Cleared',
      collection_due: 'AR Due Date',
      spend_major: 'Major Spend / VAT',
      project_milestone: 'Project Milestone',
      budget_review: 'Budget Review',
      pipeline_sla: 'Pipeline Sync SLA',
    },
    kpi: {
      ytdCollection: 'Actual Collection',
      ytdSpend: 'Spend Occupancy',
      netCashflow: 'Operating Net Cashflow',
      inTransitCollection: 'In-Transit AR',
      periodExpenseExcluded: 'Group Period Expense Excluded',
      advanceGap: 'Advance-Funding Gap',
      budgetBurn: 'Budget Burn',
      dailyLaborForecast: 'Daily Labor Cost',
      contractValue: 'Contract Value',
      pendingReviews: 'Budget Reviews',
      clickToDrilldown: 'Click any data point to inspect underlying rows',
    },
    overview: {
      title: 'Cashflow Executive Overview',
      globalTitle: 'Annual Overview',
      monthTitle: 'Month Overview',
      todayTitle: 'Today Overview',
      vsPriorMonth: 'vs Prior Month',
      vs30DayAvg: 'vs Monthly Daily Avg',
      dailyAverage30d: 'Monthly Daily Avg',
      cumulativeCurveTitle: 'Cumulative Net Cashflow Curve',
      todayTransactionsTitle: 'Latest Business Day Ledger',
      monthlyTrendTitle: 'Monthly Collection vs Spend Occupancy',
      monthlyTrendSubtitle: 'Click any month bar or point to open filtered transaction records',
      waterfallTitle: 'Operating Net Cashflow Bridge',
      waterfallSubtitle: 'Collections minus spend occupancy categories. Click any step to drill down.',
      spendMixTitle: 'Spend Occupancy Breakdown',
      spendMixSubtitle: '17-item operating model (Group R&D period expenses automatically excluded)',
      riskProjectsTitle: 'Top Advance-Funding Exposure Projects',
      riskProjectsSubtitle: 'Advance Gap = Cumulative Spend − Actual Collection. Click a row for contract ledger.',
      selfFunding: 'Self-Funding',
      advancingCash: 'Cash Advancing',
      financeTimingNote: 'Operating cashflow tracks approval & bank receipt timestamps ahead of accounting recognition. For management monitoring only.',
    },
    departmentsPage: {
      title: 'Department Cashflow & Account Managers',
      comparisonTitle: 'Cross-Department Cashflow Comparison',
      periodExpenseToggle: 'Audit Mode: Include Group Period Expenses',
      periodExpenseExplain: 'R&D spend during pre-contract opportunities or pre-archive periods (non-early entry) is absorbed by Group HQ and excluded from BU spend.',
      matrixTitle: 'Monthly Category Spend Matrix',
      directPayTitle: 'Direct Travel & Expense Mix (Meituan / Huitong)',
      accountManagerTitle: 'Account Manager Performance',
      accountManagerSubtitle: 'Managed projects, signed contracts, collections, spend, and net contribution (click staff for details)',
      ledgerPreviewTitle: 'Department Transaction Ledger Preview',
      expandFullDrilldown: 'Open Full Drilldown Modal',
      clients: 'Projects',
      invoicedAr: 'Collected',
      bidPipeline: 'Signed Contract',
      travelDays: 'High Risk',
      costCategoryChartTitle: 'Spend by Category',
      costBucketChartTitle: 'Labor vs Direct Project vs Travel',
      monthlySpendTrendTitle: 'Monthly Spend Trend by Department',
      laborBucket: 'Labor & R&D',
      directProjectBucket: 'Direct Project Cost',
      reimbursementBucket: 'Travel & Reimb',
    },
    peopleCostPage: {
      title: 'People & Travel Cost',
      totalPeopleCost: 'Total People Cost',
      laborCost: 'Labor Cost',
      rdManhourCost: 'R&D Man-Hours',
      directTravelCost: 'Direct Travel',
      employeeReimbCost: 'Employee Reimb',
      periodExpenseExcluded: 'Period Exp Excluded',
      byPersonTab: 'By Person',
      byDepartmentTab: 'By Department',
      byCategoryTab: 'By Category',
      byMonthTab: 'By Month',
      byProjectTab: 'By Project',
      personColumn: 'Person / Cost Center',
      costCenterColumn: 'Cost Center',
      projectCountColumn: 'Projects',
      topProjectColumn: 'Top Project',
      txCountColumn: 'Txns',
    },
    managerEfficiencyPage: {
      title: 'Manager Efficiency',
      accountManagersTab: 'Account Managers',
      projectManagersTab: 'Delivery PMs',
      revenueTarget: 'Signed Contract',
      targetCoverage: 'Collection Ratio',
      arPerClient: 'Collection / Project',
      arPerTravelDay: 'Net Contribution Margin',
      avgMonthlyTravel: 'Avg Monthly Collection',
      peakTravel: 'Net Contribution',
      projectCount: 'Projects',
      activeProjects: 'Active',
      collectionRate: 'Collection Rate',
      avgBudgetBurn: 'Avg Budget Burn',
      netAdvanceGap: 'Net Advance Gap',
      pendingReviews: 'Budget Reviews',
    },
    projectDetailPage: {
      tabLedger: 'Ledger',
      tabBudget: 'Budget',
      tabActivity: 'Activity',
      backToProjects: 'Back to Projects',
      notFoundTitle: 'Contract project not found',
      notFoundAction: 'Return to Projects',
      overviewTab: 'Overview',
      timelineTab: 'Financial Timeline',
      transactionsTab: 'Transactions Summary',
      reviewsTab: 'Budget Reviews & Cohort',
      collectionProgress: 'Collected Ratio',
      budgetBurn: 'Budget Burn',
      advanceGap: 'Advance Gap',
      financialTimeline: 'Monthly Cashflow & Cumulative Net',
      milestoneTimeline: 'Milestones & Key Dates',
      linkedReviews: 'Budget Reviews',
      pmPortfolioPeer: 'Same PM Projects',
      transactionMix: 'Spend & Collection Mix',
      latestDayLedger: 'Latest Day Ledger',
      allProjectRecords: 'All Records',
      contractStatus: 'Contract Status',
      productType: 'Opportunity Status',
      salesOwner: 'Account Manager',
      deliveryPm: 'Delivery PM',
      kickoffDate: 'Kickoff',
      acceptanceDate: 'Acceptance',
      archiveDate: 'Archived',
    },
    detailActions: {
      backToList: 'Back to List',
      prevItem: 'Previous',
      nextItem: 'Next',
      favorite: 'Favorite',
      unfavorite: 'Favorited',
    },
    personDetailPage: {
      backToPeople: 'Back to People Cost',
      backToManagers: 'Back to Manager Efficiency',
      backToPeopleTable: 'Back to People Table',
      notFoundTitle: 'Person record not found',
      notFoundAction: 'Return to People Cost',
      overviewTab: 'Cost & Efficiency',
      projectsTab: 'Allocated Projects',
      recordsTab: 'Cost Ledger',
      peersTab: 'Department Peers',
      totalCost: 'Total Cost',
      laborAndRdCost: 'Labor & R&D',
      travelAndReimbCost: 'Travel & Reimb',
      managedPortfolio: 'Managed Contract',
      collectionProgress: 'Collection Rate',
      avgBudgetBurn: 'Avg Budget Burn',
      riskProjects: 'Risk Projects',
      monthlyCostTrend: 'Monthly Cost Breakdown',
      costBreakdownTitle: 'Cost Structure Mix',
      laborLabel: 'Labor',
      rdManhourLabel: 'R&D Manhours',
      travelLabel: 'Travel',
      reimbLabel: 'Reimbursement',
      allocatedProjectsTitle: 'Allocated & Managed Projects',
      recentRecordsTitle: 'Associated Cost Records',
      peerPeopleTitle: 'Department Peers',
      accountManagerSummary: 'Account Manager Metrics',
      travelDaysLabel: 'High-Risk Projects',
      invoicedArLabel: 'Collected',
      collectionRateLabel: 'Net Contribution',
      pendingContractLabel: 'Outflow',
      costCenterLabel: 'Cost Center',
      departmentLabel: 'Organization',
      rolesLabel: 'Roles',
      noProjectsEmpty: 'No contract projects directly linked to this person.',
      noRecordsEmpty: 'No cost ledger records found for this person.',
      roleTags: {
        delivery_pm: 'Delivery PM',
        account_manager: 'Account Manager',
        rd_staff: 'R&D Staff',
        staff: 'Staff',
      },
      projectRoles: {
        pm: 'Delivery PM',
        sales: 'Sales Owner',
        contributor: 'Contributor',
      },
    },
    departmentDetailPage: {
      backToDepartments: 'Back to Departments',
      notFoundTitle: 'Department record not found',
      notFoundAction: 'Return to Departments',
      tabs: {
        overview: 'Cost & Trends',
        projects: 'Projects',
        members: 'Members',
        records: 'Cashflow Ledger',
      },
      kpis: {
        inflow: 'Actual Collection',
        spend: 'Spend Occupancy',
        netCashflow: 'Operating Net Cashflow',
        periodExpense: 'Period Expense',
        inTransit: 'In-Transit AR',
        projectCount: 'Projects',
        memberCount: 'Members',
        txCount: 'Transactions',
      },
      orgHierarchyTitle: 'Organization Hierarchy',
      parentDeptLabel: 'Parent Department',
      childDeptsLabel: 'Sub-Departments',
      siblingDeptsLabel: 'Peer Departments',
      parentOrgLabel: 'Parent Organization',
      costCenterAttrsTitle: 'Cost Center Attributes',
      costCenterCodeLabel: 'Cost Center Code',
      dataOriginLabel: 'Data Origin',
      departmentLevelLabel: 'Department Level',
      levelPrimary: 'Primary Department',
      levelSub: 'Sub-Department',
      monthlyTrendTitle: 'Monthly Collection & Spend Trend',
      spendMixTitle: 'Spend Structure Breakdown',
      leadersTitle: 'Department Leads',
      accountManagersLabel: 'Account Managers',
      deliveryPmsLabel: 'Delivery PMs',
      managedContractLabel: 'Managed Contract Value',
      projectsTitle: 'Department Projects',
      membersTitle: 'Department Members',
      recordsTitle: 'Department Cashflow Ledger',
      memberCostLabel: 'Total Member Cost',
      memberProjectsLabel: 'Projects',
      noChildDeptsEmpty: 'No sub-departments under this unit',
      noProjectsEmpty: 'No projects assigned to this department',
      noMembersEmpty: 'No member activity recorded',
      noLeadersEmpty: 'No department leads assigned',
      noRecordsEmpty: 'No cashflow records available',
    },
    clientDetailPage: {
      backToProjects: 'Back to Clients',
      notFoundTitle: 'Client profile not found',
      notFoundAction: 'Return to Clients',
      tabs: {
        projects: 'Projects',
        collections: 'Collection Ledger',
      },
      kpis: {
        contractTotal: 'Total Contract Value',
        collected: 'Collected',
        ar: 'Accounts Receivable',
        collectionRate: 'Collection Rate',
        inTransit: 'In-Transit AR',
        actualSpend: 'Actual Spend',
        advanceGap: 'Advance Gap',
        projectCount: 'Total Projects',
        activeProjects: 'Active Projects',
        riskProjects: 'At-Risk Projects',
      },
      clientAttrsTitle: 'Client Profile',
      regionLabel: 'Region',
      cityLabel: 'City',
      unassignedLabel: 'Unassigned',
      firstProjectDateLabel: 'First Project Date',
      latestActivityDateLabel: 'Latest Activity Date',
      departmentsLabel: 'Serving Departments',
      cooperationSummaryTitle: 'Engagement Summary',
      teamTitle: 'Client Service Team',
      accountManagersLabel: 'Account Managers',
      deliveryPmsLabel: 'Delivery PMs',
      projectsTitle: 'Client Projects',
      collectionsTitle: 'Collection & In-Transit Ledger',
      noProjectsEmpty: 'No projects found for this client',
      noCollectionsEmpty: 'No collection or in-transit records found',
      noTeamEmpty: 'No assigned account or delivery leads',
    },
    projectsPage: {
      title: 'Project Cashflow & Milestone Portfolio',
      tableView: 'Table',
      kanbanView: 'Kanban',
      ganttView: 'Gantt Timeline',
      timelineView: 'Gantt',
      calendarView: 'Calendar',
      listView: 'List',
      budgetReviewQueue: 'Budget & Milestone Reviews',
      estimatedDateBadge: 'Est. Schedule',
      reviewPendingBadge: 'Review Pending',
      overBudgetBadge: 'Over Budget',
      viewTransactions: 'Inspect Ledger',
      contractAmount: 'Contract',
      collected: 'Collected',
      spend: 'Spend',
      inTransit: 'In-Transit',
      milestone: 'Next Milestone',
      manDays: 'Approved Budget',
      grossProfit: 'Reviewed Date',
      milestoneKickoff: 'Kickoff',
      milestoneCollected: 'Collected',
      milestonePlannedAr: 'Planned AR',
      milestoneDelivery: 'Milestone',
      milestoneAcceptance: 'Accepted',
      milestoneStatusDone: 'Done',
      milestoneStatusPlanned: 'Planned',
      milestoneStatusRisk: 'At Risk',
      milestoneStatusOverdue: 'Overdue',
    },
    calendarPage: {
      title: 'Cashflow & Project Milestone Calendar',
      todayLabel: 'Snapshot Date',
      eventLegend: 'Filter Event Types',
      dayDetailTitle: 'Selected Day Nodes & Transactions',
      noEventsDay: 'No major receipts, POs, or milestones on this date',
      openDayRecords: 'Open Full Day Ledger',
      decRiskSummary: 'In-Transit AR Watch (Pending Conversion)',
    },
    drilldown: {
      titleDefault: 'Cashflow Detail Drilldown',
      recordsCount: 'records',
      totalAmount: 'Filtered Total',
      searchPlaceholder: 'Search project, contract no., client/vendor, owner, notes...',
      includePeriodExpense: 'Include Group Period Expenses',
      resetFilters: 'Reset Filters',
      noRecords: 'No underlying records match the current filters',
      sourceId: 'Source ID',
      contractNo: 'Contract No',
      periodExpense: 'Period Expense',
      sourceTable: 'Source Table',
      queryFailed: 'Invalid Search Query',
      queryRunning: 'Querying records…',
      exportCsv: 'Export CSV',
      askAi: 'Ask AI',
      directionLabel: 'Direction',
      allCategories: 'All categories',
      highRiskOnly: 'High risk only',
      allLatestRows: 'All records',
      rowsUnit: 'rows',
      showAll: 'Show all',
      columns: {
        date: 'Date',
        department: 'Organization',
        category: 'Category',
        subCategory: 'Sub-Type',
        project: 'Project / Contract',
        counterparty: 'Counterparty',
        owner: 'Owner',
        amount: 'Amount (CNY)',
        status: 'Status',
      },
      statuses: {
        approved: 'Approved',
        received: 'Received',
        in_transit: 'In-Transit',
        high_risk: 'High Risk AR',
        period_expense: 'Group Period Exp',
        refund: 'Refund / Offset',
        已回款: 'Collected',
        实际回款: 'Collected',
        年内计划: 'Planned (YTD)',
        在途回款: 'In Transit',
        已通过: 'Approved',
        审批中: 'Pending Approval',
        已作废: 'Voided',
      },
    },
    privacy: {
      privacyMaskLabel: 'Privacy Mask',
      privacyMaskDesc: 'Mask amounts, staff names, emails, clients, and contract IDs (⌘⇧M)',
      privacyMaskOn: 'Masking On',
      privacyMaskOff: 'Unmasked',
    },
    ai: {
      placeholder: 'Ask about anomalies, period expenses, advance funding, or daily reports...',
      send: 'Send',
      thinking: 'Querying operating cashflow records...',
      contextChip: 'Active Context',
      openRecordsBtn: 'Open Underlying Records',
      jumpViewBtn: 'Open View',
      simulatorTitle: 'Advance-Funding Approval Simulator',
      simulatorContract: 'Contract / Project',
      simulatorExtraSpend: 'Proposed Additional Spend (CNY)',
      simulatorRun: 'Run Exposure Check',
      suggestions: {
        overview: [
          'Summarize revenue, spend, and net cashflow across global project regions',
          'Explain monthly spend fluctuations and peak months',
          'Rank the top 3 advance-funding risk projects',
        ],
        'overview-month': [
          'Compare current month collections and spend vs prior month',
          'Review in-transit AR conversion priorities',
          'Audit current month Group period expense exclusions',
        ],
        'overview-today': [
          'Break down latest business day receipts and spend rows',
          'Compare latest business day cashflow against monthly daily average',
          'Audit latest day rows excluded as Group period expenses',
        ],
        activities: [
          'Summarize latest business day receipts and major spend activities',
          'Review recent project milestones and budget review updates',
          'Summarize high-risk in-transit AR nodes',
          'Explain the 19:00 lakehouse sync fallback protocol',
        ],
        departments: [
          'Audit R&D period expenses excluded from business units',
          'Compare collections, spend, and net cashflow across departments',
          'Summarize account manager signed contracts and net contribution',
        ],
        projects: [
          'Rank the top 3 advance-funding risk projects',
          'Review budget review status across active contracts',
          'List projects with the highest in-transit receivables',
        ],
        clients: [
          'Rank top clients by total contract value and collection rate',
          'List clients with at-risk projects or overdue receivables',
          'Summarize in-transit AR across business units by client',
        ],
        'dept-table': [
          'Compare L1 and L2 department contract totals and collection rates',
          'Identify departments with negative net cashflow or high budget burn',
          'Summarize in-transit receivables and project counts by department',
        ],
        'people-table': [
          'Rank staff by total cost and associated project contract contribution',
          'Compare member cost allocation and owned project count across departments',
          'Identify top delivery PMs and account managers by active project load',
        ],
        pivot: [
          'Pivot spend by Department x Category',
          'Pivot net cashflow by Project x Direction to spot gaps',
          'Compare monthly collection vs spend structure',
        ],
        funnel: [
          'Identify the sharpest conversion bottleneck from budget review to collection',
          'Compare signed-to-collected realization rates across business units',
          'Spot signed contracts not yet in active delivery or collection pipeline',
        ],
        'people-cost': [
          'Compare labor, R&D man-hours, direct travel, and reimbursements',
          'Rank top 5 staff by travel and reimbursement spend',
          'Audit R&D and travel rows excluded as period expenses',
        ],
        'manager-efficiency': [
          'Compare account manager signed contracts, collections, and net contribution',
          'Identify which delivery PMs carry the highest advance-funding gap',
          'Summarize high-risk project distribution and budget reviews',
        ],
        'project-detail': [
          'Assess advance-funding gap and in-transit AR risk for this contract',
          'List budget reviews and upcoming milestones for this project',
          'Simulate +¥100k additional spend against budget burn',
        ],
        'person-detail': [
          'Break down monthly labor, R&D manhour, travel, and reimbursement mix',
          'Check collection ratio and budget burn risk across allocated projects',
          'Compare cost efficiency against peers in the same department',
        ],
        'department-detail': [
          'Analyze monthly collections, spend occupancy, and net cashflow trends',
          'Identify top cost categories and key projects driving department spend',
          'Review department leads and member cost allocation',
        ],
        'client-detail': [
          'Evaluate overall collection rate, open AR, and advance-funding risk',
          'List active contracts and in-transit receivable conversion status',
          'Summarize account manager and delivery PM coverage for this client',
        ],
        login: [],
        status: [],
        device: [],
        permissions: [
          'Inspect my active V3 effective permissions and data source policies',
          'Compare page access and row-level isolation across global personas',
          'Explain org-tree inheritance and R&D period expense exclusions',
        ],
      },
    },
    calendarActivities: {
      all: 'All',
      receipts: 'Receipts',
      spend: 'Spend',
      milestones: 'Milestones',
      selectedDay: 'Selected day',
      fullMonth: 'Full month',
      noActivities: 'No activities match this filter',
      daySummary: 'Day Summary',
      activitiesCount: 'activities',
    },
    login: {
      title: 'NovaPulse BI',
      tabSso: 'Feishu SSO',
      tabQr: 'Feishu QR',
      ssoButton: 'Continue with Feishu SSO',
      ssoRedirecting: 'Redirecting to Feishu SSO…',
      ssoVerifying: 'Verifying enterprise SSO identity…',
      qrHint: 'Scan with the Feishu mobile app',
      qrSimulate: 'Simulate Feishu Scan',
      qrScanned: 'Scanned, confirming in Feishu…',
      qrRefresh: 'Refresh QR',
      signOut: 'Sign out',
      onlyFeishuNote: 'Feishu Enterprise SSO or QR sign-in only',
      builtWithFactory: 'Built with Factory I/O',
      statusPage: 'Status Page',
      continueAsPrefix: 'Continue as ',
      continueAsSuffix: '',
      switchAccount: 'Use another account',
      removeAccount: 'Remove account',
      backToRemembered: 'Back to recent account',
    },
    permissionsPage: {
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
        roleNamePlaceholder: 'e.g. IBG Manager',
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
        namePlaceholder: 'e.g. IBG Full Analytics Access',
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
          activitiesNoticeDesc: '"Activities" is the default workspace landing page and is always visible to authorized members without per-page variable overrides.',
          derivedFootnote: 'Detail pages (Project, Client, Department, Person Detail) are automatically derived from their parent pages and inherit parent variable scopes.',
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
    },
    funnel: {
      title: 'Conversion Funnel Analysis',
      subtitle: 'Track end-to-end conversion from budget review, qualified pipeline, contract signing, and delivery through collections',
      metricCount: 'By Count',
      metricAmount: 'By Amount (CNY)',
      kpiTopStage: 'Top-of-Funnel Reviews',
      kpiFinalStage: 'Actual Collections',
      kpiOverallRate: 'End-to-End Conversion',
      kpiCollectionRealization: 'Signed-to-Collected Rate',
      kpiBottleneck: 'Primary Bottleneck Stage',
      stageStepRate: 'Step Rate',
      stageOverallRate: 'Overall Rate',
      stageDropOff: 'Drop-off',
      stageCountUnit: 'items',
      funnelChartTitle: '6-Stage Business Conversion Funnel',
      funnelChartSubtitle: 'Select any stage to inspect underlying contracts and records',
      deptCompareTitle: 'Department Funnel Comparison',
      deptCompareSubtitle: 'Compare stage volumes, overall conversion, and collection realization across authorized L1 units',
      drilldownTitle: 'Stage Drilldown',
      drilldownHint: 'Click any funnel stage above or row links below to inspect project or department details',
      drilldownEmpty: 'No records match the selected stage and active filters',
      colDepartment: 'Department',
      colOverallRate: 'End-to-End',
      colCollectionRate: 'Collection Rate',
      colContract: 'Contract No.',
      colProject: 'Project / Item',
      colClient: 'Client',
      colStatus: 'Status',
      colAmount: 'Amount',
      colDate: 'Key Date',
      colOwner: 'Owner',
      openProjectDetail: 'Project Detail',
      openDepartmentDetail: 'Department Detail',
      dataSourceDeniedBadge: 'Data Source Restricted',
      emptyTitle: 'No funnel data in current scope',
      emptyDesc: 'Adjust the date range, department scope, or verify data source permissions',
      allStagesHint: 'Select any stage in the funnel above to inspect its drilldown records',
    },
    funnelPage: {
      tableLabel: 'Data Table',
      presetsLabel: 'Presets',
      customViewsLabel: 'Custom Views',
      saveView: 'Save View',
      updateView: 'Update View',
      deleteView: 'Delete View',
      resetToDefault: 'Reset to Default',
      viewNamePlaceholder: 'Enter funnel view name',
      confirmSave: 'Save',
      cancel: 'Cancel',
      configuratorToggle: 'Configure Funnel',
      entityKeyLabel: 'Entity Key',
      countModeLabel: 'Count Mode',
      countModeDistinct: 'Distinct Entities',
      countModeRows: 'Row Count',
      valueFieldLabel: 'Value Field',
      countOnlyOption: 'Count only',
      valueAggLabel: 'Value Aggregation',
      valueAggSum: 'Sum',
      valueAggAvg: 'Average',
      valueAggNone: 'None',
      progressionModeLabel: 'Progression Mode',
      progressionIndependent: 'Independent Stage Rules',
      progressionCumulative: 'Cumulative From Previous',
      breakdownDimensionLabel: 'Breakdown Dimension',
      noBreakdown: 'No Breakdown',
      stagesTitle: 'Funnel Stages',
      addStage: 'Add Stage',
      removeStage: 'Remove',
      moveStageUp: 'Move Up',
      moveStageDown: 'Move Down',
      generateStagesFromDim: 'Generate from Dimension',
      selectDimensionPlaceholder: 'Pick a dimension...',
      stageLabelPlaceholder: 'Stage label',
      stageConditionsLabel: 'Stage Conditions',
      allRecordsLabel: 'All Records',
      resetTableDefault: 'Reset to Table Default',
      breakdownTitle: 'Breakdown Comparison',
      breakdownSubtitle: 'Compare stage volume and end-to-end conversion across dimension values',
      drilldownColumnsAuto: 'All Schema Columns',
      noNumericValueHint: 'Count-only mode active',
      settingsToggle: 'Funnel Settings',
      stageFieldLabel: 'Stage Field',
      aggregationLabel: 'Aggregation',
      aggCount: 'Count',
      aggSum: 'Sum',
      aggAvg: 'Average',
      statFieldLabel: 'Stat Field',
      conversionModeLabel: 'Conversion Mode',
      conversionCumulative: 'Cumulative',
      conversionIndependent: 'Independent',
      groupBreakdownLabel: 'Group Breakdown',
      groupBreakdownNone: 'No Grouping',
      stageOrderLabel: 'Stage Order',
      stageVisibleToggle: 'Toggle stage visibility',
      stepRateLabel: 'Step',
      overallRateLabel: 'Cumulative',
      modalCloseLabel: 'Close records dialog',
      modalSearchPlaceholder: 'Search matching records...',
      clickStageHint: 'Click any funnel stage to inspect matching records',
      viewModeLabel: 'View Mode',
      viewTotal: 'Overview',
      viewSplit: 'Split',
    },
    pivotPage: {
      tableSelectorLabel: 'Data Source Table',
      viewsLabel: 'Views for Selected Table',
      filterPlaceholder: 'Filter by field...',
      clearFilters: 'Clear Filters',
      saveView: 'Save View',
      updateView: 'Update View',
      deleteView: 'Delete View',
      viewNamePlaceholder: 'Enter view name',
      confirmSave: 'Save',
      cancel: 'Cancel',
    },
  },
};
