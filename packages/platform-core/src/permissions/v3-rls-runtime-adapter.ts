import {
  DEFAULT_V3_RLS_ORG_COLUMN_ROLES,
  SAFE_V3_RLS_SQL_COLUMN_NAME,
  buildV3RlsOrgIndex,
  compileV3RlsSql,
  createV3RlsOrgHierarchyMatcher,
  evaluateV3RlsRow,
  reindexV3RlsSqlPlaceholders,
  type CerbosPrincipal,
  type ColumnWhitelist,
  type CompiledDuckDbWhere,
  type DataSourceFieldType,
  type DomainPermissionDataSourceMeta,
  type DomainPermissionsCatalog,
  type EffectiveDataSourcePermission,
  type McpStarterDataSourceDescriptor,
  type V3RlsDynamicOrgNodeInput,
  type V3RlsOrgColumnRoles,
  type V3RlsOrgIndex,
  type V3RlsSchemaColumnMap,
  type V3RlsSqlDialect,
} from '@local-bi/contracts';

export function extractDynamicOrgNodesFromPrincipal(
  principal?: CerbosPrincipal,
): readonly V3RlsDynamicOrgNodeInput[] {
  const rawNodes = principal?.attr.custom?.orgTreeNodes;
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
    return [];
  }
  const out: V3RlsDynamicOrgNodeInput[] = [];
  for (const item of rawNodes) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.key !== 'string' || !rec.key.trim()) continue;
    const rawTokens = Array.isArray(rec.tokens)
      ? rec.tokens.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : undefined;
    out.push({
      key: rec.key.trim(),
      ...(typeof rec.canonicalId === 'string' && rec.canonicalId.trim()
        ? { canonicalId: rec.canonicalId.trim() }
        : {}),
      ...(typeof rec.parentKey === 'string' && rec.parentKey.trim()
        ? { parentKey: rec.parentKey.trim() }
        : {}),
      ...(typeof rec.depth === 'number' && Number.isFinite(rec.depth)
        ? { depth: rec.depth }
        : {}),
      ...(typeof rec.level === 'number' && Number.isFinite(rec.level)
        ? { level: rec.level }
        : {}),
      ...(rawTokens && rawTokens.length > 0 ? { tokens: rawTokens } : {}),
    });
  }
  return out;
}

export function resolveMatchingCatalogDataSources(input: {
  readonly catalog?: DomainPermissionsCatalog;
  readonly dataSourceCatalog?: readonly McpStarterDataSourceDescriptor[];
  readonly activeDataSourceKey?: string;
  readonly sliceName?: string;
  readonly targetKind?: string;
  readonly layer?: 'layer1_summary' | 'layer2_row';
}): readonly DomainPermissionDataSourceMeta[] {
  const dataSources = input.catalog?.dataSources;
  if (!dataSources || dataSources.length === 0) {
    return [];
  }

  if (input.activeDataSourceKey) {
    const exact = dataSources.find((ds) => ds.key === input.activeDataSourceKey);
    return exact ? [exact] : [];
  }

  const sliceName = input.sliceName;
  const targetKind = input.targetKind;

  if (!sliceName && !targetKind) {
    return input.layer === 'layer1_summary' ? [] : dataSources;
  }

  if (sliceName) {
    const bySlice = dataSources.filter((ds) => ds.sliceNames?.includes(sliceName));
    if (bySlice.length > 0) {
      return bySlice;
    }
    const mcpBySlice = (input.dataSourceCatalog ?? [])
      .filter(
        (m) =>
          (m.sliceName === sliceName || m.fallbackSliceName === sliceName) &&
          typeof m.permissionDataSourceKey === 'string' &&
          m.permissionDataSourceKey.trim().length > 0,
      )
      .map((m) => m.permissionDataSourceKey!.trim());
    if (mcpBySlice.length > 0) {
      const matched = dataSources.filter((ds) => mcpBySlice.includes(ds.key));
      if (matched.length > 0) {
        return matched;
      }
    }
  }

  if (targetKind) {
    const byTargetKind = dataSources.filter((ds) => {
      if (!ds.targetKinds?.includes(targetKind)) {
        return false;
      }
      if (
        input.layer === 'layer1_summary' &&
        sliceName &&
        ds.sliceNames &&
        ds.sliceNames.length > 0 &&
        !ds.sliceNames.includes(sliceName)
      ) {
        return false;
      }
      return true;
    });
    if (byTargetKind.length > 0) {
      return byTargetKind;
    }
  }

  if (input.layer === 'layer1_summary') {
    return [];
  }

  return dataSources.filter((ds) => {
    const targetOk =
      !ds.targetKinds ||
      ds.targetKinds.length === 0 ||
      (targetKind !== undefined && ds.targetKinds.includes(targetKind));
    const sliceOk =
      !ds.sliceNames ||
      ds.sliceNames.length === 0 ||
      (sliceName !== undefined && ds.sliceNames.includes(sliceName));
    return targetOk && sliceOk;
  });
}

export function adaptV3RlsSchemaColsToAvailableColumns(
  base: V3RlsSchemaColumnMap,
  availableColumns?: readonly string[],
  options: {
    readonly orgFieldKeys?: readonly string[];
    readonly extraOrgColumns?: readonly string[];
    readonly extraColumnsByField?: Readonly<Record<string, readonly string[]>>;
  } = {},
): V3RlsSchemaColumnMap {
  if (!availableColumns || availableColumns.length === 0) {
    return base;
  }
  const avail = new Set(availableColumns);
  const orgKeySet = new Set(options.orgFieldKeys ?? ['dept', 'l2_dept']);
  const extraOrgCols = options.extraOrgColumns ?? [
    'l2_dept_id',
    'l2_dept_name',
    'l3_dept_id',
    'l3_dept_name',
    'org_unit_id',
    'org_path',
  ];
  const adapted: Record<string, string[]> = {};
  for (const [key, cols] of Object.entries(base)) {
    const kept = cols.filter((c) => avail.has(c) && SAFE_V3_RLS_SQL_COLUMN_NAME.test(c));
    if (orgKeySet.has(key)) {
      for (const extra of extraOrgCols) {
        if (
          avail.has(extra) &&
          SAFE_V3_RLS_SQL_COLUMN_NAME.test(extra) &&
          !kept.includes(extra)
        ) {
          kept.push(extra);
        }
      }
      if (key !== 'l2_dept' && avail.has('l1_dept_id') && !kept.includes('l1_dept_id')) {
        kept.push('l1_dept_id');
      }
    }
    const extraForField = options.extraColumnsByField?.[key];
    if (extraForField) {
      for (const extra of extraForField) {
        if (
          avail.has(extra) &&
          SAFE_V3_RLS_SQL_COLUMN_NAME.test(extra) &&
          !kept.includes(extra)
        ) {
          kept.push(extra);
        }
      }
    }
    adapted[key] = kept;
  }
  return adapted;
}

export function buildCatalogSliceColumnMap(input: {
  readonly dsMeta: DomainPermissionDataSourceMeta;
  readonly targetKind?: string;
  readonly columnWhitelists?: ColumnWhitelist;
  readonly dataSourceCatalog?: readonly McpStarterDataSourceDescriptor[];
  readonly availableColumns?: readonly string[];
  readonly orgColumnRoles?: V3RlsOrgColumnRoles;
  readonly mode?: 'sql' | 'js';
}): {
  readonly schemaCols: V3RlsSchemaColumnMap;
  readonly fieldTypes: ReadonlyMap<string, DataSourceFieldType>;
  readonly defaultOrgField?: string;
} {
  const schemaCols: Record<string, string[]> = {};
  const fieldTypes = new Map<string, DataSourceFieldType>();
  const targetWhitelist =
    input.targetKind && input.columnWhitelists
      ? input.columnWhitelists[input.targetKind]
      : undefined;
  const mcpDs = (input.dataSourceCatalog ?? []).find(
    (d) => (d.permissionDataSourceKey ?? d.key) === input.dsMeta.key,
  );
  const availSet =
    input.availableColumns && input.availableColumns.length > 0
      ? new Set(input.availableColumns)
      : null;
  const isUninspectedSql = availSet === null && (input.mode ?? 'sql') === 'sql';

  const standardOrgCols = [
    ...(input.orgColumnRoles?.l1Columns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.l1Columns),
    ...(input.orgColumnRoles?.l2Columns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.l2Columns),
    ...(input.orgColumnRoles?.l3Columns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.l3Columns),
    ...(input.orgColumnRoles?.orgUnitIdColumns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.orgUnitIdColumns),
    ...(input.orgColumnRoles?.orgPathColumns ?? DEFAULT_V3_RLS_ORG_COLUMN_ROLES.orgPathColumns),
  ];

  let defaultOrgField: string | undefined;

  const pushSafeCol = (target: string[], col: string | undefined) => {
    if (!col) return;
    const trimmed = col.trim();
    if (!trimmed || !SAFE_V3_RLS_SQL_COLUMN_NAME.test(trimmed)) return;
    if (availSet && !availSet.has(trimmed)) return;
    if (!target.includes(trimmed)) {
      target.push(trimmed);
    }
  };

  for (const field of input.dsMeta.fields ?? []) {
    fieldTypes.set(field.key, field.type);
    if (field.type === 'org_hierarchy' && !defaultOrgField) {
      defaultOrgField = field.key;
    }
    const cols: string[] = [];

    const whitelistedCol =
      targetWhitelist && Object.prototype.hasOwnProperty.call(targetWhitelist, field.key)
        ? targetWhitelist[field.key]?.col
        : undefined;
    if (whitelistedCol) {
      pushSafeCol(cols, whitelistedCol);
    }

    if (isUninspectedSql) {
      if (cols.length === 0) {
        for (const legacyKey of field.legacyKeys ?? []) {
          const trimmedLegacy = legacyKey.trim();
          if (
            trimmedLegacy &&
            targetWhitelist &&
            Object.prototype.hasOwnProperty.call(targetWhitelist, trimmedLegacy)
          ) {
            pushSafeCol(cols, targetWhitelist[trimmedLegacy]?.col);
            if (cols.length > 0) break;
          }
        }
      }
      if (cols.length === 0 && field.type === 'org_hierarchy' && mcpDs?.orgField) {
        pushSafeCol(cols, mcpDs.orgField);
      }
      if (cols.length === 0 && mcpDs) {
        const matchedMcpField = mcpDs.fields.find(
          (mf) =>
            mf.key === field.key ||
            (field.legacyKeys ?? []).includes(mf.key) ||
            (mf.aliases ?? []).includes(field.key),
        );
        if (matchedMcpField) {
          pushSafeCol(cols, matchedMcpField.key);
        }
      }
      if (cols.length === 0) {
        pushSafeCol(cols, field.key);
      }
      for (const legacyKey of field.legacyKeys ?? []) {
        const trimmedLegacy = legacyKey.trim();
        if (!trimmedLegacy) continue;
        if (!fieldTypes.has(trimmedLegacy)) {
          fieldTypes.set(trimmedLegacy, field.type);
        }
        if (!Object.prototype.hasOwnProperty.call(schemaCols, trimmedLegacy)) {
          const legacyCols: string[] = [];
          if (targetWhitelist && Object.prototype.hasOwnProperty.call(targetWhitelist, trimmedLegacy)) {
            pushSafeCol(legacyCols, targetWhitelist[trimmedLegacy]?.col);
          } else if (cols.length > 0) {
            pushSafeCol(legacyCols, cols[0]);
          } else {
            pushSafeCol(legacyCols, trimmedLegacy);
          }
          schemaCols[trimmedLegacy] = legacyCols;
        }
      }
      schemaCols[field.key] = cols;
      continue;
    }

    pushSafeCol(cols, field.key);

    if (mcpDs) {
      for (const mf of mcpDs.fields) {
        const matchesField =
          mf.key === field.key ||
          (field.legacyKeys ?? []).includes(mf.key) ||
          (mf.aliases ?? []).includes(field.key);
        if (matchesField) {
          pushSafeCol(cols, mf.key);
          for (const alias of mf.aliases ?? []) {
            pushSafeCol(cols, alias);
          }
        }
      }
    }

    for (const legacyKey of field.legacyKeys ?? []) {
      const trimmedLegacy = legacyKey.trim();
      if (!trimmedLegacy) continue;
      if (!fieldTypes.has(trimmedLegacy)) {
        fieldTypes.set(trimmedLegacy, field.type);
      }
      if (targetWhitelist && Object.prototype.hasOwnProperty.call(targetWhitelist, trimmedLegacy)) {
        pushSafeCol(cols, targetWhitelist[trimmedLegacy]?.col);
      }
      pushSafeCol(cols, trimmedLegacy);
      if (!Object.prototype.hasOwnProperty.call(schemaCols, trimmedLegacy)) {
        const legacyCols: string[] = [];
        if (targetWhitelist && Object.prototype.hasOwnProperty.call(targetWhitelist, trimmedLegacy)) {
          pushSafeCol(legacyCols, targetWhitelist[trimmedLegacy]?.col);
        }
        pushSafeCol(legacyCols, trimmedLegacy);
        schemaCols[trimmedLegacy] = legacyCols;
      }
    }

    if (field.type === 'org_hierarchy') {
      if (mcpDs?.orgField) {
        pushSafeCol(cols, mcpDs.orgField);
      }
      if (availSet) {
        for (const stdOrgCol of standardOrgCols) {
          if (availSet.has(stdOrgCol)) {
            pushSafeCol(cols, stdOrgCol);
          }
        }
      } else {
        for (const stdOrgCol of standardOrgCols) {
          pushSafeCol(cols, stdOrgCol);
        }
      }
    }

    schemaCols[field.key] = cols;
  }

  return {
    schemaCols,
    fieldTypes,
    ...(defaultOrgField ? { defaultOrgField } : {}),
  };
}

export interface GenericDataSourceWhereCompileInput {
  readonly catalog?: DomainPermissionsCatalog;
  readonly columnWhitelists?: ColumnWhitelist;
  readonly dataSourceCatalog?: readonly McpStarterDataSourceDescriptor[];
  readonly targetKind: string;
  readonly sliceName?: string;
  readonly layer?: 'layer1_summary' | 'layer2_row';
  readonly activeDataSourceKey?: string;
  readonly principal: CerbosPrincipal;
  readonly dataSourcePermissions: Readonly<Record<string, EffectiveDataSourcePermission>>;
  readonly availableColumns?: readonly string[];
  readonly dialect?: V3RlsSqlDialect;
  readonly quoteIdentifiers?: boolean;
  readonly orgColumnRoles?: V3RlsOrgColumnRoles;
}

export function compileGenericDataSourcePermissionsWhere(
  input: GenericDataSourceWhereCompileInput,
): CompiledDuckDbWhere | null {
  if (
    input.principal.roles.includes('platform_admin') ||
    input.principal.attr.custom?.isGuest === true
  ) {
    return { allowed: true, sql: '1 = 1', params: [] };
  }

  const matchedSources = resolveMatchingCatalogDataSources({
    catalog: input.catalog,
    dataSourceCatalog: input.dataSourceCatalog,
    activeDataSourceKey: input.activeDataSourceKey,
    sliceName: input.sliceName,
    targetKind: input.targetKind,
    layer: input.layer,
  });
  if (matchedSources.length === 0) {
    return { allowed: false, sql: '1 = 0', params: [] };
  }

  const dynamicOrgNodes = extractDynamicOrgNodesFromPrincipal(input.principal);
  const orgIndex = buildV3RlsOrgIndex(input.catalog, dynamicOrgNodes);

  const compiledParts: CompiledDuckDbWhere[] = [];
  for (const dsMeta of matchedSources) {
    const rule = input.dataSourcePermissions[dsMeta.key];
    if (!rule || !rule.allowed || rule.mode === 'denied') {
      continue;
    }
    const { schemaCols, fieldTypes, defaultOrgField } = buildCatalogSliceColumnMap({
      dsMeta,
      targetKind: input.targetKind,
      columnWhitelists: input.columnWhitelists,
      dataSourceCatalog: input.dataSourceCatalog,
      availableColumns: input.availableColumns,
      orgColumnRoles: input.orgColumnRoles,
      mode: 'sql',
    });
    const compiled = compileV3RlsSql({
      rule,
      catalog: input.catalog,
      dataSourceKey: dsMeta.key,
      schemaCols,
      fieldTypes,
      orgIndex,
      ...(defaultOrgField ? { defaultOrgField } : {}),
      ...(input.dialect ? { dialect: input.dialect } : {}),
      ...(input.quoteIdentifiers !== undefined
        ? { quoteIdentifiers: input.quoteIdentifiers }
        : {}),
      ...(input.orgColumnRoles ? { orgColumnRoles: input.orgColumnRoles } : {}),
    });
    if (compiled.allowed && compiled.sql.trim() !== '1 = 0') {
      if (compiled.sql.trim() === '1 = 1' && compiled.params.length === 0) {
        return { allowed: true, sql: '1 = 1', params: [] };
      }
      compiledParts.push({
        allowed: true,
        sql: compiled.sql,
        params: compiled.params,
      });
    }
  }

  if (compiledParts.length === 0) {
    return { allowed: false, sql: '1 = 0', params: [] };
  }
  if (compiledParts.length === 1) {
    return compiledParts[0]!;
  }

  const combinedParams: unknown[] = [];
  const sqlChunks: string[] = [];
  for (const part of compiledParts) {
    sqlChunks.push(`(${reindexV3RlsSqlPlaceholders(part.sql, combinedParams.length)})`);
    combinedParams.push(...part.params);
  }
  return {
    allowed: true,
    sql: `(${sqlChunks.join(' OR ')})`,
    params: combinedParams,
  };
}

export interface GenericDataSourceRowFilterInput {
  readonly catalog?: DomainPermissionsCatalog;
  readonly columnWhitelists?: ColumnWhitelist;
  readonly dataSourceCatalog?: readonly McpStarterDataSourceDescriptor[];
  readonly targetKind: string;
  readonly sliceName?: string;
  readonly layer?: 'layer1_summary' | 'layer2_row';
  readonly activeDataSourceKey?: string;
  readonly principal: CerbosPrincipal;
  readonly dataSourcePermissions: Readonly<Record<string, EffectiveDataSourcePermission>>;
  readonly rows: readonly Record<string, unknown>[];
  readonly orgColumnRoles?: V3RlsOrgColumnRoles;
}

export function filterRowsWithGenericDataSourcePermissions(
  input: GenericDataSourceRowFilterInput,
): readonly Record<string, unknown>[] {
  if (
    input.principal.roles.includes('platform_admin') ||
    input.principal.attr.custom?.isGuest === true
  ) {
    return input.rows;
  }

  const matchedSources = resolveMatchingCatalogDataSources({
    catalog: input.catalog,
    dataSourceCatalog: input.dataSourceCatalog,
    activeDataSourceKey: input.activeDataSourceKey,
    sliceName: input.sliceName,
    targetKind: input.targetKind,
    layer: input.layer,
  });
  if (matchedSources.length === 0) {
    return [];
  }

  const dynamicOrgNodes = extractDynamicOrgNodesFromPrincipal(input.principal);
  const orgIndex: V3RlsOrgIndex = buildV3RlsOrgIndex(input.catalog, dynamicOrgNodes);
  const orgMatcher = createV3RlsOrgHierarchyMatcher(orgIndex);

  const activeEntries = matchedSources
    .map((dsMeta) => {
      const rule = input.dataSourcePermissions[dsMeta.key];
      if (!rule || !rule.allowed || rule.mode === 'denied') {
        return null;
      }
      const { schemaCols, fieldTypes, defaultOrgField } = buildCatalogSliceColumnMap({
        dsMeta,
        targetKind: input.targetKind,
        columnWhitelists: input.columnWhitelists,
        dataSourceCatalog: input.dataSourceCatalog,
        orgColumnRoles: input.orgColumnRoles,
        mode: 'js',
      });
      return { dsMeta, rule, schemaCols, fieldTypes, defaultOrgField };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (activeEntries.length === 0) {
    return [];
  }

  if (
    activeEntries.some(
      (e) =>
        e.rule.mode === 'all' ||
        ((e.rule.mode === 'org_bound' || e.rule.mode === 'manual') &&
          e.rule.allowedValues.includes('*')),
    )
  ) {
    return input.rows;
  }

  return input.rows.filter((row) =>
    activeEntries.some((entry) =>
      evaluateV3RlsRow({
        row,
        rule: entry.rule,
        catalog: input.catalog,
        dataSourceKey: entry.dsMeta.key,
        schemaCols: entry.schemaCols,
        fieldTypes: entry.fieldTypes,
        orgIndex,
        orgMatcher,
        ...(entry.defaultOrgField ? { defaultOrgField: entry.defaultOrgField } : {}),
        ...(input.orgColumnRoles ? { orgColumnRoles: input.orgColumnRoles } : {}),
      }),
    ),
  );
}
