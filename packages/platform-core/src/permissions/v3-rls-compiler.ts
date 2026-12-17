import {
  buildV3RlsOrgIndex,
  compileV3RlsSql,
  evaluateV3RlsRow,
  filterRowsWithV3Rls,
  type DataSourceFieldType,
  type DomainPermissionsCatalog,
  type V3RlsCompiledPredicate,
  type V3RlsCompileSqlInput,
  type V3RlsDomainExtensionHooks,
  type V3RlsDynamicOrgNodeInput,
  type V3RlsFilterRowsInput,
  type V3RlsOrgIndex,
  type V3RlsRowEvaluateInput,
  type V3RlsSqlDialect,
} from '@local-bi/contracts';

export {
  DEFAULT_V3_RLS_ORG_COLUMN_ROLES,
  SAFE_V3_RLS_SQL_COLUMN_NAME,
  buildGenericV3RlsRowAccessor,
  buildV3RlsOrgIndex,
  canonicalizeV3RlsCompositeOrgTargetValues,
  collectV3RlsAncestorNodes,
  collectV3RlsDescendantNodes,
  combineV3RlsPartitionBranches,
  compileV3RlsClauseSql,
  compileV3RlsConditionSql,
  compileV3RlsOrgConditionSql,
  compileV3RlsSql,
  createCatalogOrgHierarchyMatcher,
  createV3RlsOrgHierarchyMatcher,
  dedupV3RlsLower,
  dedupV3RlsNonEmpty,
  escapeV3RlsSqlLike,
  evaluateResolvedDataSourceCondition,
  evaluateResolvedDataSourceExpressions,
  evaluateV3RlsRow,
  expandV3RlsOrgTargetTokens,
  expandV3RlsUserIdTokens,
  filterRowsWithV3Rls,
  getV3RlsAllowlistedCols,
  isSafeV3RlsSqlIdentifier,
  normalizeV3RlsClauses,
  parseBooleanToken,
  parseFiniteNumberToken,
  parseIsoDateDayToken,
  parseV3RlsLevelPrefixedOrgToken,
  reindexV3RlsSqlPlaceholders,
  resolveV3RlsPolicyToEffectiveRule,
  resolveV3RlsRootL1Ancestor,
  type DataSourceExpressionEvalOptions,
  type DataSourceOrgHierarchyMatcher,
  type DataSourceRowAccessor,
  type DataSourceRowValue,
  type ParsedV3RlsLevelPrefixedOrgToken,
  type V3RlsCompiledPredicate,
  type V3RlsCompileSqlInput,
  type V3RlsDomainExtensionHooks,
  type V3RlsDynamicOrgNodeInput,
  type V3RlsEntityRelationBinding,
  type V3RlsFilterRowsInput,
  type V3RlsOrgColumnRoles,
  type V3RlsOrgIndex,
  type V3RlsOrgNode,
  type V3RlsPolicyEffect,
  type V3RlsPolicyEntry,
  type V3RlsRowEvaluateInput,
  type V3RlsSchemaColumnMap,
  type V3RlsSqlDialect,
  type V3RlsUserContext,
} from '@local-bi/contracts';

export interface CreateV3RlsCompilerOptions extends V3RlsDomainExtensionHooks {
  readonly catalog?: DomainPermissionsCatalog;
  readonly dialect?: V3RlsSqlDialect;
  readonly quoteIdentifiers?: boolean;
}

export interface V3RlsCompilerInstance {
  readonly getOrgIndex: (dynamicOrgNodes?: readonly V3RlsDynamicOrgNodeInput[]) => V3RlsOrgIndex;
  readonly getFieldTypes: (dataSourceKey?: string) => ReadonlyMap<string, DataSourceFieldType>;
  readonly compileSql: (
    input: Omit<V3RlsCompileSqlInput, 'catalog' | 'orgIndex'> & {
      readonly orgIndex?: V3RlsOrgIndex;
    },
  ) => V3RlsCompiledPredicate;
  readonly evaluateRow: (
    input: Omit<V3RlsRowEvaluateInput, 'catalog' | 'orgIndex'> & {
      readonly orgIndex?: V3RlsOrgIndex;
    },
  ) => boolean;
  readonly filterRows: <TRow extends Readonly<Record<string, unknown>>>(
    input: Omit<V3RlsFilterRowsInput<TRow>, 'catalog' | 'orgIndex'> & {
      readonly orgIndex?: V3RlsOrgIndex;
    },
  ) => TRow[];
}

export function createV3RlsCompiler(options: CreateV3RlsCompilerOptions = {}): V3RlsCompilerInstance {
  const staticOrgIndex = buildV3RlsOrgIndex(options.catalog);
  const globalFieldTypes = new Map<string, DataSourceFieldType>();
  const fieldTypesByDs = new Map<string, Map<string, DataSourceFieldType>>();

  for (const ds of options.catalog?.dataSources ?? []) {
    const dsMap = new Map<string, DataSourceFieldType>();
    for (const field of ds.fields ?? []) {
      dsMap.set(field.key, field.type);
      if (!globalFieldTypes.has(field.key)) {
        globalFieldTypes.set(field.key, field.type);
      }
      for (const legacyKey of field.legacyKeys ?? []) {
        const trimmed = legacyKey.trim();
        if (trimmed) {
          if (!dsMap.has(trimmed)) dsMap.set(trimmed, field.type);
          if (!globalFieldTypes.has(trimmed)) globalFieldTypes.set(trimmed, field.type);
        }
      }
    }
    fieldTypesByDs.set(ds.key, dsMap);
  }

  const getOrgIndex = (dynamicOrgNodes?: readonly V3RlsDynamicOrgNodeInput[]): V3RlsOrgIndex => {
    if (!dynamicOrgNodes || dynamicOrgNodes.length === 0) {
      return staticOrgIndex;
    }
    return buildV3RlsOrgIndex(options.catalog, dynamicOrgNodes, staticOrgIndex);
  };

  const emptyFieldTypes: ReadonlyMap<string, DataSourceFieldType> = new Map();

  const getFieldTypes = (dataSourceKey?: string): ReadonlyMap<string, DataSourceFieldType> => {
    if (dataSourceKey !== undefined) {
      return fieldTypesByDs.get(dataSourceKey) ?? emptyFieldTypes;
    }
    return globalFieldTypes;
  };

  const sharedHooks: V3RlsDomainExtensionHooks = {
    ...(options.orgColumnRoles ? { orgColumnRoles: options.orgColumnRoles } : {}),
    ...(options.unassignedTokensLower ? { unassignedTokensLower: options.unassignedTokensLower } : {}),
    ...(options.extraNodeTokensResolver ? { extraNodeTokensResolver: options.extraNodeTokensResolver } : {}),
    ...(options.enumValueExpander ? { enumValueExpander: options.enumValueExpander } : {}),
    ...(options.containsAliasExpander ? { containsAliasExpander: options.containsAliasExpander } : {}),
    ...(options.includeParentL1ForL2 !== undefined
      ? { includeParentL1ForL2: options.includeParentL1ForL2 }
      : {}),
    ...(options.defaultOrgField ? { defaultOrgField: options.defaultOrgField } : {}),
    ...(options.entityRelations ? { entityRelations: options.entityRelations } : {}),
  };

  return {
    getOrgIndex,
    getFieldTypes,
    compileSql: (input) =>
      compileV3RlsSql({
        ...sharedHooks,
        ...(options.dialect ? { dialect: options.dialect } : {}),
        ...(options.quoteIdentifiers !== undefined
          ? { quoteIdentifiers: options.quoteIdentifiers }
          : {}),
        ...input,
        catalog: options.catalog,
        orgIndex: input.orgIndex ?? getOrgIndex(input.dynamicOrgNodes),
        fieldTypes: input.fieldTypes ?? getFieldTypes(input.dataSourceKey),
      }),
    evaluateRow: (input) =>
      evaluateV3RlsRow({
        ...sharedHooks,
        ...input,
        catalog: options.catalog,
        orgIndex: input.orgIndex ?? getOrgIndex(input.dynamicOrgNodes),
        fieldTypes: input.fieldTypes ?? getFieldTypes(input.dataSourceKey),
      }),
    filterRows: (input) =>
      filterRowsWithV3Rls({
        ...sharedHooks,
        ...input,
        catalog: options.catalog,
        orgIndex: input.orgIndex ?? getOrgIndex(input.dynamicOrgNodes),
        fieldTypes: input.fieldTypes ?? getFieldTypes(input.dataSourceKey),
      }),
  };
}
