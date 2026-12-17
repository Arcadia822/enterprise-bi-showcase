import { isValidAgentGuideDocFilename } from './agent-guide.ts';
import type { DomainWarmupManifestSpec } from './dcdn.ts';
import type { ApiDomainExtension, BiDomainPlugin, CoreAppDomainPlugin } from './plugin.ts';

export interface SpiValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface SpiValidationResult {
  readonly ok: boolean;
  readonly issues: readonly SpiValidationIssue[];
}

export interface DomainManifestSpec {
  readonly domainId: string;
  readonly displayName: { readonly zh: string; readonly en: string };
  readonly defaultRoute: string;
  readonly slices?: readonly string[];
  readonly status?: string;
  readonly spiVersion?: string;
  readonly warmup?: DomainWarmupManifestSpec;
}

const DOMAIN_ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
const IDENTIFIER_RE = /^[a-z][a-z0-9_]{1,63}$/;
const STORAGE_PREFIX_RE = /^[a-z][a-z0-9_-]{1,63}$/;
const COLUMN_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const SAFE_ORDER_BY_CLAUSE_RE = /^[a-zA-Z_][a-zA-Z0-9_]*(?:\s+(?:ASC|DESC))?$/i;
const VALID_DUCKDB_TYPES = new Set(['VARCHAR', 'BOOLEAN', 'DATE', 'DOUBLE']);
const VALID_LOCALES = new Set(['zh', 'en']);
const VALID_LAYERS = new Set(['layer1_summary', 'layer2_row']);
const VALID_TONES = new Set(['neutral', 'positive', 'warning']);
const VALID_CERBOS_EFFECTS = new Set(['EFFECT_ALLOW', 'EFFECT_DENY']);
const VALID_WARMUP_TIERS = new Set([1, 2, 3]);
const VALID_WARMUP_FORMATS = new Set(['parquet', 'json']);
const VALID_OBSERVABILITY_SIGNAL_SOURCES = new Set(['api', 'batch', 'release', 'warmup', 'auth']);
const VALID_BATCH_GATE_COMPARATORS = new Set(['<=', '>=', '<', '>', '==']);
const VALID_PERMISSION_PAGE_GROUPS = new Set(['overview', 'core', 'analytics', 'detail']);
const VALID_PERMISSION_VARIABLE_KINDS = new Set(['org_hierarchy', 'enum', 'user']);
const VALID_VARIABLE_DYNAMIC_BINDINGS = new Set([
  'user.orgSubtree',
  'user.orgAncestorsAndSubtree',
  'user.self',
  'user.email',
  'user.region',
]);
const VALID_ORG_BINDING_MODES = new Set([
  'self_and_descendants',
  'ancestors_self_and_descendants',
]);
const VALID_ORG_TREE_MATCH_MODES = new Set([
  'exact',
  'self_and_descendants',
  'self_and_ancestors',
  'ancestors_self_and_descendants',
]);
const VALID_PAGE_HEADER_SLOTS = new Set(['primary', 'secondary', 'toolbar', 'custom']);
const VALID_PAGE_VARIABLE_CONTROL_TYPES = new Set([
  'segmented',
  'select',
  'multi_select',
  'tree_select',
  'user_picker',
  'custom',
]);
const ACTION_IDENT_RE = /^[a-z][a-z0-9_:-]{0,63}$/;
const VALID_MCP_TOOL_TIERS = new Set(['starter', 'domain']);
const VALID_STARTER_FIELD_TYPES = new Set([
  'string',
  'number',
  'currency',
  'date',
  'boolean',
  'enum',
  'user',
  'org_hierarchy',
]);
const VALID_FUNNEL_CONVERSION_MODES = new Set(['cumulative', 'independent']);
const VALID_FUNNEL_VALUE_AGGS = new Set(['count', 'sum', 'avg']);
const VALID_SORT_DIRECTIONS = new Set(['asc', 'desc']);
const VALID_DS_FIELD_TYPES = new Set([
  'org_hierarchy',
  'user_id',
  'enum',
  'string',
  'number',
  'date',
  'boolean',
]);
const VALID_DS_USER_ATTRIBUTE_KEYS = new Set([
  'user.userId',
  'user.openId',
  'user.email',
  'user.name',
  'user.l1Dept',
  'user.l2Dept',
  'user.orgSubtree',
]);
const VALID_DS_USER_ATTRIBUTE_VALUE_TYPES = new Set(['scalar', 'list', 'org_hierarchy']);
const VALID_DS_EXPRESSION_OPERATORS = new Set([
  'eq',
  'neq',
  'in',
  'not_in',
  'contains',
  'not_contains',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_empty',
  'is_not_empty',
  'org_subtree_of',
  'is_current_user',
  'org_matches_user',
  'org_exact',
  'org_self_and_descendants',
  'org_self_and_ancestors',
  'org_ancestors_self_and_descendants',
]);
const ALLOWED_DS_OPERATORS_BY_FIELD_TYPE: Readonly<Record<string, ReadonlySet<string>>> = {
  org_hierarchy: new Set([
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'not_contains',
    'is_empty',
    'is_not_empty',
    'org_subtree_of',
    'org_matches_user',
    'org_exact',
    'org_self_and_descendants',
    'org_self_and_ancestors',
    'org_ancestors_self_and_descendants',
  ]),
  user_id: new Set([
    'is_current_user',
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'not_contains',
    'is_empty',
    'is_not_empty',
  ]),
  enum: new Set([
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'not_contains',
    'is_empty',
    'is_not_empty',
  ]),
  string: new Set([
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'not_contains',
    'gt',
    'gte',
    'lt',
    'lte',
    'is_empty',
    'is_not_empty',
  ]),
  number: new Set(['eq', 'neq', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty']),
  date: new Set(['eq', 'neq', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty']),
  boolean: new Set(['eq', 'neq', 'in', 'not_in', 'is_empty', 'is_not_empty']),
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSafeRelativeLakePath(value: string): boolean {
  if (value.includes('\0') || value.includes('\\') || value.startsWith('/')) {
    return false;
  }
  const segments = value.split('/');
  return segments.every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

function isSafeOrderByClause(value: string): boolean {
  return SAFE_ORDER_BY_CLAUSE_RE.test(value.trim());
}

function validateBilingualLabel(
  value: unknown,
  path: string,
  issues: SpiValidationIssue[],
  codePrefix: string,
): void {
  if (!isObjectRecord(value)) {
    issues.push({
      code: `${codePrefix}_INVALID_LABEL`,
      path,
      message: 'must be an object with non-empty zh and en strings',
    });
    return;
  }
  if (!isNonEmptyString(value.zh)) {
    issues.push({
      code: `${codePrefix}_MISSING_ZH`,
      path: `${path}.zh`,
      message: 'must be a non-empty string',
    });
  }
  if (!isNonEmptyString(value.en)) {
    issues.push({
      code: `${codePrefix}_MISSING_EN`,
      path: `${path}.en`,
      message: 'must be a non-empty string',
    });
  }
}

function formatIssues(label: string, issues: readonly SpiValidationIssue[]): string {
  const details = issues.map((i) => `[${i.code}] ${i.path}: ${i.message}`).join('; ');
  return `${label} failed SPI validation: ${details}`;
}

export function validateDomainManifest(manifest: unknown): SpiValidationResult {
  const issues: SpiValidationIssue[] = [];

  if (!isPlainObject(manifest)) {
    issues.push({
      code: 'MANIFEST_NOT_OBJECT',
      path: '$',
      message: 'manifest must be a plain object',
    });
    return { ok: false, issues };
  }

  if (typeof manifest.domainId !== 'string' || !DOMAIN_ID_RE.test(manifest.domainId)) {
    issues.push({
      code: 'MANIFEST_INVALID_DOMAIN_ID',
      path: 'domainId',
      message: `domainId must match ${DOMAIN_ID_RE.source}`,
    });
  }

  validateBilingualLabel(manifest.displayName, 'displayName', issues, 'MANIFEST');

  if (!isNonEmptyString(manifest.defaultRoute)) {
    issues.push({
      code: 'MANIFEST_INVALID_DEFAULT_ROUTE',
      path: 'defaultRoute',
      message: 'defaultRoute must be a non-empty string',
    });
  }

  if (manifest.slices !== undefined) {
    if (!Array.isArray(manifest.slices)) {
      issues.push({
        code: 'MANIFEST_INVALID_SLICES',
        path: 'slices',
        message: 'slices, when provided, must be an array of slice identifiers',
      });
    } else {
      const seen = new Set<string>();
      manifest.slices.forEach((sliceName, idx) => {
        const path = `slices[${idx}]`;
        if (typeof sliceName !== 'string' || !IDENTIFIER_RE.test(sliceName)) {
          issues.push({
            code: 'MANIFEST_INVALID_SLICE_ID',
            path,
            message: `slice identifier must match ${IDENTIFIER_RE.source}`,
          });
          return;
        }
        if (seen.has(sliceName)) {
          issues.push({
            code: 'MANIFEST_DUPLICATE_SLICE',
            path,
            message: `duplicate slice identifier "${sliceName}"`,
          });
          return;
        }
        seen.add(sliceName);
      });
    }
  }

  if (manifest.status !== undefined && !isNonEmptyString(manifest.status)) {
    issues.push({
      code: 'MANIFEST_INVALID_STATUS',
      path: 'status',
      message: 'status, when provided, must be a non-empty string',
    });
  }

  if (manifest.spiVersion !== undefined && !isNonEmptyString(manifest.spiVersion)) {
    issues.push({
      code: 'MANIFEST_INVALID_SPI_VERSION',
      path: 'spiVersion',
      message: 'spiVersion, when provided, must be a non-empty string',
    });
  }

  if (manifest.warmup !== undefined) {
    const declaredSlices = Array.isArray(manifest.slices)
      ? new Set(manifest.slices.filter((s): s is string => typeof s === 'string'))
      : new Set<string>();
    validateWarmupManifest(manifest.warmup, declaredSlices, issues);
  }

  return { ok: issues.length === 0, issues };
}

function validateWarmupManifest(
  warmup: unknown,
  declaredSlices: ReadonlySet<string>,
  issues: SpiValidationIssue[],
): void {
  if (!isPlainObject(warmup)) {
    issues.push({
      code: 'MANIFEST_INVALID_WARMUP',
      path: 'warmup',
      message: 'warmup must be a plain object',
    });
    return;
  }

  if (warmup.schemaVersion !== 1) {
    issues.push({
      code: 'MANIFEST_INVALID_WARMUP_SCHEMA_VERSION',
      path: 'warmup.schemaVersion',
      message: 'warmup.schemaVersion must equal 1',
    });
  }

  if (
    warmup.defaultConcurrency !== undefined &&
    (typeof warmup.defaultConcurrency !== 'number' ||
      !Number.isInteger(warmup.defaultConcurrency) ||
      warmup.defaultConcurrency <= 0)
  ) {
    issues.push({
      code: 'MANIFEST_INVALID_WARMUP_CONCURRENCY',
      path: 'warmup.defaultConcurrency',
      message: 'warmup.defaultConcurrency must be a positive integer',
    });
  }

  if (
    warmup.defaultRetryAttempts !== undefined &&
    (typeof warmup.defaultRetryAttempts !== 'number' ||
      !Number.isInteger(warmup.defaultRetryAttempts) ||
      warmup.defaultRetryAttempts < 0)
  ) {
    issues.push({
      code: 'MANIFEST_INVALID_WARMUP_RETRIES',
      path: 'warmup.defaultRetryAttempts',
      message: 'warmup.defaultRetryAttempts must be a non-negative integer',
    });
  }

  if (!Array.isArray(warmup.tiers) || warmup.tiers.length === 0) {
    issues.push({
      code: 'MANIFEST_INVALID_WARMUP_TIERS',
      path: 'warmup.tiers',
      message: 'warmup.tiers must be a non-empty array',
    });
    return;
  }

  const seenSlices = new Set<string>();
  warmup.tiers.forEach((entry, idx) => {
    const entryPath = `warmup.tiers[${idx}]`;
    if (!isPlainObject(entry)) {
      issues.push({
        code: 'MANIFEST_INVALID_WARMUP_ENTRY',
        path: entryPath,
        message: 'warmup tier entry must be a plain object',
      });
      return;
    }

    if (typeof entry.slice !== 'string' || !IDENTIFIER_RE.test(entry.slice)) {
      issues.push({
        code: 'MANIFEST_INVALID_WARMUP_SLICE',
        path: `${entryPath}.slice`,
        message: `warmup slice must match ${IDENTIFIER_RE.source}`,
      });
    } else if (seenSlices.has(entry.slice)) {
      issues.push({
        code: 'MANIFEST_DUPLICATE_WARMUP_SLICE',
        path: `${entryPath}.slice`,
        message: `duplicate warmup slice entry "${entry.slice}"`,
      });
    } else {
      seenSlices.add(entry.slice);
      if (!declaredSlices.has(entry.slice)) {
        issues.push({
          code: 'MANIFEST_UNKNOWN_WARMUP_SLICE',
          path: `${entryPath}.slice`,
          message: `warmup slice "${entry.slice}" is not declared in manifest.slices`,
        });
      }
    }

    if (typeof entry.tier !== 'number' || !VALID_WARMUP_TIERS.has(entry.tier)) {
      issues.push({
        code: 'MANIFEST_INVALID_WARMUP_TIER',
        path: `${entryPath}.tier`,
        message: 'warmup tier must be 1, 2, or 3',
      });
    }

    if (
      typeof entry.priority !== 'number' ||
      !Number.isInteger(entry.priority) ||
      entry.priority <= 0
    ) {
      issues.push({
        code: 'MANIFEST_INVALID_WARMUP_PRIORITY',
        path: `${entryPath}.priority`,
        message: 'warmup priority must be a positive integer',
      });
    }

    if (entry.artifact !== undefined) {
      if (!isNonEmptyString(entry.artifact) || !isSafeRelativeLakePath(entry.artifact)) {
        issues.push({
          code: 'MANIFEST_INVALID_WARMUP_ARTIFACT',
          path: `${entryPath}.artifact`,
          message:
            'warmup artifact must be a safe relative path without traversal segments, backslashes, or NUL bytes',
        });
      }
    }

    if (entry.edgeCacheable !== undefined && typeof entry.edgeCacheable !== 'boolean') {
      issues.push({
        code: 'MANIFEST_INVALID_WARMUP_EDGE_CACHEABLE',
        path: `${entryPath}.edgeCacheable`,
        message: 'warmup edgeCacheable must be a boolean',
      });
    }

    if (entry.formats !== undefined) {
      if (
        !Array.isArray(entry.formats) ||
        entry.formats.length === 0 ||
        entry.formats.some((fmt) => typeof fmt !== 'string' || !VALID_WARMUP_FORMATS.has(fmt))
      ) {
        issues.push({
          code: 'MANIFEST_INVALID_WARMUP_FORMATS',
          path: `${entryPath}.formats`,
          message: 'warmup formats must be a non-empty subset of ["parquet", "json"]',
        });
      }
    }
  });
}

function validateBatchObservabilityFacet(
  facet: unknown,
  pathPrefix: string,
  issues: SpiValidationIssue[],
  codePrefix: 'PLUGIN' | 'API_EXT',
): void {
  if (!isObjectRecord(facet)) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_THRESHOLDS`,
      path: pathPrefix,
      message: `${pathPrefix} must be an object`,
    });
    return;
  }

  if (
    facet.rollbackSlaMs !== undefined &&
    (typeof facet.rollbackSlaMs !== 'number' ||
      !Number.isFinite(facet.rollbackSlaMs) ||
      facet.rollbackSlaMs <= 0)
  ) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_ROLLBACK_SLA`,
      path: `${pathPrefix}.rollbackSlaMs`,
      message: 'rollbackSlaMs must be a positive finite number',
    });
  }
  if (facet.batchWindow !== undefined && !isNonEmptyString(facet.batchWindow)) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_BATCH_WINDOW`,
      path: `${pathPrefix}.batchWindow`,
      message: 'batchWindow must be a non-empty string',
    });
  }
  if (
    facet.gate3MaxDropRatio !== undefined &&
    (typeof facet.gate3MaxDropRatio !== 'number' ||
      !Number.isFinite(facet.gate3MaxDropRatio) ||
      facet.gate3MaxDropRatio <= 0 ||
      facet.gate3MaxDropRatio > 1)
  ) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_DROP_RATIO`,
      path: `${pathPrefix}.gate3MaxDropRatio`,
      message: 'gate3MaxDropRatio must be a finite number in (0, 1]',
    });
  }
  if (
    facet.gate3MaxSpikeMultiplier !== undefined &&
    (typeof facet.gate3MaxSpikeMultiplier !== 'number' ||
      !Number.isFinite(facet.gate3MaxSpikeMultiplier) ||
      facet.gate3MaxSpikeMultiplier <= 0)
  ) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_SPIKE_MULT`,
      path: `${pathPrefix}.gate3MaxSpikeMultiplier`,
      message: 'gate3MaxSpikeMultiplier must be a positive finite number',
    });
  }
  if (
    facet.gate4MinMappingRate !== undefined &&
    (typeof facet.gate4MinMappingRate !== 'number' ||
      !Number.isFinite(facet.gate4MinMappingRate) ||
      facet.gate4MinMappingRate <= 0 ||
      facet.gate4MinMappingRate > 1)
  ) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_MAPPING_RATE`,
      path: `${pathPrefix}.gate4MinMappingRate`,
      message: 'gate4MinMappingRate must be a finite number in (0, 1]',
    });
  }
  if (
    facet.gate5MaxTolerance !== undefined &&
    (typeof facet.gate5MaxTolerance !== 'number' ||
      !Number.isFinite(facet.gate5MaxTolerance) ||
      facet.gate5MaxTolerance < 0)
  ) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_TOLERANCE`,
      path: `${pathPrefix}.gate5MaxTolerance`,
      message: 'gate5MaxTolerance, when provided, must be a non-negative finite number',
    });
  }
  if (
    facet.killSwitchSlaMinutes !== undefined &&
    (typeof facet.killSwitchSlaMinutes !== 'number' ||
      !Number.isFinite(facet.killSwitchSlaMinutes) ||
      facet.killSwitchSlaMinutes <= 0)
  ) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_KILL_SWITCH_SLA`,
      path: `${pathPrefix}.killSwitchSlaMinutes`,
      message: 'killSwitchSlaMinutes must be a positive finite number',
    });
  }
  if (facet.qualityGateThresholds !== undefined) {
    if (!Array.isArray(facet.qualityGateThresholds)) {
      issues.push({
        code: `${codePrefix}_INVALID_BATCH_GATE_THRESHOLDS`,
        path: `${pathPrefix}.qualityGateThresholds`,
        message: 'qualityGateThresholds must be an array',
      });
    } else {
      const seenGateIds = new Set<string>();
      facet.qualityGateThresholds.forEach((gate, idx) => {
        const gPath = `${pathPrefix}.qualityGateThresholds[${idx}]`;
        if (!isObjectRecord(gate)) {
          issues.push({
            code: `${codePrefix}_INVALID_BATCH_GATE_THRESHOLD`,
            path: gPath,
            message: 'qualityGateThreshold entry must be an object',
          });
          return;
        }
        if (!isNonEmptyString(gate.id)) {
          issues.push({
            code: `${codePrefix}_INVALID_BATCH_GATE_THRESHOLD_ID`,
            path: `${gPath}.id`,
            message: 'qualityGateThreshold.id must be a non-empty string',
          });
        } else if (seenGateIds.has(gate.id)) {
          issues.push({
            code: `${codePrefix}_DUPLICATE_BATCH_GATE_THRESHOLD_ID`,
            path: `${gPath}.id`,
            message: `duplicate qualityGateThreshold id "${gate.id}"`,
          });
        } else {
          seenGateIds.add(gate.id);
        }
        for (const field of ['labelZh', 'labelEn', 'metric'] as const) {
          if (!isNonEmptyString(gate[field])) {
            issues.push({
              code: `${codePrefix}_INVALID_BATCH_GATE_THRESHOLD_TEXT`,
              path: `${gPath}.${field}`,
              message: `${field} must be a non-empty string`,
            });
          }
        }
        if (
          typeof gate.comparator !== 'string' ||
          !VALID_BATCH_GATE_COMPARATORS.has(gate.comparator)
        ) {
          issues.push({
            code: `${codePrefix}_INVALID_BATCH_GATE_THRESHOLD_COMPARATOR`,
            path: `${gPath}.comparator`,
            message: 'comparator must be one of <=, >=, <, >, ==',
          });
        }
        if (typeof gate.value !== 'number' || !Number.isFinite(gate.value)) {
          issues.push({
            code: `${codePrefix}_INVALID_BATCH_GATE_THRESHOLD_VALUE`,
            path: `${gPath}.value`,
            message: 'value must be a finite number',
          });
        }
        if (gate.unit !== undefined && !isNonEmptyString(gate.unit)) {
          issues.push({
            code: `${codePrefix}_INVALID_BATCH_GATE_THRESHOLD_UNIT`,
            path: `${gPath}.unit`,
            message: 'unit, when provided, must be a non-empty string',
          });
        }
      });
    }
  }
}

function validateDomainObservability(
  observability: unknown,
  issues: SpiValidationIssue[],
  codePrefix: 'PLUGIN' | 'API_EXT',
): void {
  if (!isObjectRecord(observability)) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY`,
      path: 'observability',
      message: 'observability must be an object',
    });
    return;
  }

  if (observability.schemaVersion !== 1) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_SCHEMA_VERSION`,
      path: 'observability.schemaVersion',
      message: 'observability.schemaVersion must equal 1',
    });
  }

  if (!Array.isArray(observability.services) || observability.services.length === 0) {
    issues.push({
      code: `${codePrefix}_INVALID_OBSERVABILITY_SERVICES`,
      path: 'observability.services',
      message: 'observability.services must be a non-empty array',
    });
  } else {
    const seenIds = new Set<string>();
    observability.services.forEach((svc, idx) => {
      const sPath = `observability.services[${idx}]`;
      if (!isObjectRecord(svc)) {
        issues.push({
          code: `${codePrefix}_INVALID_OBSERVABILITY_SERVICE`,
          path: sPath,
          message: 'observability service must be an object',
        });
        return;
      }
      if (!isNonEmptyString(svc.id)) {
        issues.push({
          code: `${codePrefix}_INVALID_OBSERVABILITY_SERVICE_ID`,
          path: `${sPath}.id`,
          message: 'service id must be a non-empty string',
        });
      } else if (seenIds.has(svc.id)) {
        issues.push({
          code: `${codePrefix}_DUPLICATE_OBSERVABILITY_SERVICE_ID`,
          path: `${sPath}.id`,
          message: `duplicate observability service id "${svc.id}"`,
        });
      } else {
        seenIds.add(svc.id);
      }

      for (const field of ['nameZh', 'nameEn', 'detailZh', 'detailEn'] as const) {
        if (!isNonEmptyString(svc[field])) {
          issues.push({
            code: `${codePrefix}_INVALID_OBSERVABILITY_SERVICE_TEXT`,
            path: `${sPath}.${field}`,
            message: `${field} must be a non-empty string`,
          });
        }
      }

      if (
        svc.slaTargetMs !== undefined &&
        (typeof svc.slaTargetMs !== 'number' || !Number.isFinite(svc.slaTargetMs) || svc.slaTargetMs <= 0)
      ) {
        issues.push({
          code: `${codePrefix}_INVALID_OBSERVABILITY_SLA_TARGET`,
          path: `${sPath}.slaTargetMs`,
          message: 'slaTargetMs must be a positive finite number',
        });
      }
      if (
        svc.baseLatencyMs !== undefined &&
        (typeof svc.baseLatencyMs !== 'number' || !Number.isFinite(svc.baseLatencyMs) || svc.baseLatencyMs < 0)
      ) {
        issues.push({
          code: `${codePrefix}_INVALID_OBSERVABILITY_BASE_LATENCY`,
          path: `${sPath}.baseLatencyMs`,
          message: 'baseLatencyMs must be a non-negative finite number',
        });
      }
      if (
        svc.spread !== undefined &&
        (typeof svc.spread !== 'number' || !Number.isFinite(svc.spread) || svc.spread < 0)
      ) {
        issues.push({
          code: `${codePrefix}_INVALID_OBSERVABILITY_SPREAD`,
          path: `${sPath}.spread`,
          message: 'spread must be a non-negative finite number',
        });
      }
      if (typeof svc.signalSource !== 'string' || !VALID_OBSERVABILITY_SIGNAL_SOURCES.has(svc.signalSource)) {
        issues.push({
          code: `${codePrefix}_INVALID_OBSERVABILITY_SIGNAL_SOURCE`,
          path: `${sPath}.signalSource`,
          message: 'signalSource must be one of api, batch, release, warmup, auth',
        });
      }
    });
  }

  if (observability.metricExplanations !== undefined) {
    if (
      !Array.isArray(observability.metricExplanations) ||
      observability.metricExplanations.length === 0
    ) {
      issues.push({
        code: `${codePrefix}_INVALID_OBSERVABILITY_METRICS`,
        path: 'observability.metricExplanations',
        message: 'observability.metricExplanations, when provided, must be a non-empty array',
      });
    } else {
      const seenMetricIds = new Set<string>();
      observability.metricExplanations.forEach((metric, idx) => {
        const mPath = `observability.metricExplanations[${idx}]`;
        if (!isObjectRecord(metric)) {
          issues.push({
            code: `${codePrefix}_INVALID_OBSERVABILITY_METRIC`,
            path: mPath,
            message: 'metric explanation must be an object',
          });
          return;
        }
        if (!isNonEmptyString(metric.id)) {
          issues.push({
            code: `${codePrefix}_INVALID_OBSERVABILITY_METRIC_ID`,
            path: `${mPath}.id`,
            message: 'metric explanation id must be a non-empty string',
          });
        } else if (seenMetricIds.has(metric.id)) {
          issues.push({
            code: `${codePrefix}_DUPLICATE_OBSERVABILITY_METRIC_ID`,
            path: `${mPath}.id`,
            message: `duplicate metric explanation id "${metric.id}"`,
          });
        } else {
          seenMetricIds.add(metric.id);
        }

        for (const field of [
          'titleZh',
          'titleEn',
          'descriptionZh',
          'descriptionEn',
          'thresholdLabelZh',
          'thresholdLabelEn',
        ] as const) {
          if (!isNonEmptyString(metric[field])) {
            issues.push({
              code: `${codePrefix}_INVALID_OBSERVABILITY_METRIC_TEXT`,
              path: `${mPath}.${field}`,
              message: `${field} must be a non-empty string`,
            });
          }
        }
      });
    }
  }

  if (observability.alertThresholds !== undefined) {
    validateBatchObservabilityFacet(
      observability.alertThresholds,
      'observability.alertThresholds',
      issues,
      codePrefix,
    );
  }

  if (observability.batch !== undefined) {
    validateBatchObservabilityFacet(
      observability.batch,
      'observability.batch',
      issues,
      codePrefix,
    );
  }
}

export function validateBiDomainPlugin(
  plugin: unknown,
  manifest?: DomainManifestSpec,
): SpiValidationResult {
  const issues: SpiValidationIssue[] = [];

  if (!isObjectRecord(plugin)) {
    issues.push({
      code: 'PLUGIN_NOT_OBJECT',
      path: '$',
      message: 'BiDomainPlugin must be a non-null object',
    });
    return { ok: false, issues };
  }

  if (typeof plugin.domainId !== 'string' || !DOMAIN_ID_RE.test(plugin.domainId)) {
    issues.push({
      code: 'PLUGIN_INVALID_DOMAIN_ID',
      path: 'domainId',
      message: `domainId must match ${DOMAIN_ID_RE.source}`,
    });
  }

  if (typeof plugin.storagePrefix !== 'string' || !STORAGE_PREFIX_RE.test(plugin.storagePrefix)) {
    issues.push({
      code: 'PLUGIN_INVALID_STORAGE_PREFIX',
      path: 'storagePrefix',
      message: `storagePrefix must match ${STORAGE_PREFIX_RE.source}`,
    });
  }

  if (!isObjectRecord(plugin.brand)) {
    issues.push({
      code: 'PLUGIN_INVALID_BRAND',
      path: 'brand',
      message: 'brand must be an object',
    });
  } else {
    if (!isNonEmptyString(plugin.brand.name)) {
      issues.push({
        code: 'PLUGIN_INVALID_BRAND_NAME',
        path: 'brand.name',
        message: 'brand.name must be a non-empty string',
      });
    }
    if (!isNonEmptyString(plugin.brand.shortName)) {
      issues.push({
        code: 'PLUGIN_INVALID_BRAND_SHORT_NAME',
        path: 'brand.shortName',
        message: 'brand.shortName must be a non-empty string',
      });
    }
    if (
      typeof plugin.brand.defaultLocale !== 'string' ||
      !VALID_LOCALES.has(plugin.brand.defaultLocale)
    ) {
      issues.push({
        code: 'PLUGIN_INVALID_BRAND_LOCALE',
        path: 'brand.defaultLocale',
        message: 'brand.defaultLocale must be "zh" or "en"',
      });
    }
    if (plugin.brand.disclaimer !== undefined) {
      validateBilingualLabel(plugin.brand.disclaimer, 'brand.disclaimer', issues, 'PLUGIN');
    }
  }

  let defaultRoute: string | null = null;
  const navItemIds = new Set<string>();
  if (!isObjectRecord(plugin.navigation)) {
    issues.push({
      code: 'PLUGIN_INVALID_NAVIGATION',
      path: 'navigation',
      message: 'navigation must be an object',
    });
  } else {
    if (!isNonEmptyString(plugin.navigation.defaultRoute)) {
      issues.push({
        code: 'PLUGIN_INVALID_DEFAULT_ROUTE',
        path: 'navigation.defaultRoute',
        message: 'navigation.defaultRoute must be a non-empty string',
      });
    } else {
      defaultRoute = plugin.navigation.defaultRoute;
    }

    if (!Array.isArray(plugin.navigation.items) || plugin.navigation.items.length === 0) {
      issues.push({
        code: 'PLUGIN_EMPTY_NAV_ITEMS',
        path: 'navigation.items',
        message: 'navigation.items must be a non-empty array',
      });
    } else {
      const seenMenuCodes = new Set<string>();
      plugin.navigation.items.forEach((item, idx) => {
        const path = `navigation.items[${idx}]`;
        if (!isObjectRecord(item)) {
          issues.push({
            code: 'PLUGIN_INVALID_NAV_ITEM',
            path,
            message: 'navigation item must be an object',
          });
          return;
        }
        if (!isNonEmptyString(item.id)) {
          issues.push({
            code: 'PLUGIN_INVALID_NAV_ID',
            path: `${path}.id`,
            message: 'navigation item id must be a non-empty string',
          });
        } else if (navItemIds.has(item.id)) {
          issues.push({
            code: 'PLUGIN_DUPLICATE_NAV_ID',
            path: `${path}.id`,
            message: `duplicate navigation item id "${item.id}"`,
          });
        } else {
          navItemIds.add(item.id);
        }

        if (!isNonEmptyString(item.menuCode)) {
          issues.push({
            code: 'PLUGIN_INVALID_MENU_CODE',
            path: `${path}.menuCode`,
            message: 'navigation item menuCode must be a non-empty string',
          });
        } else if (seenMenuCodes.has(item.menuCode)) {
          issues.push({
            code: 'PLUGIN_DUPLICATE_MENU_CODE',
            path: `${path}.menuCode`,
            message: `duplicate navigation menuCode "${item.menuCode}"`,
          });
        } else {
          seenMenuCodes.add(item.menuCode);
        }

        validateBilingualLabel(item.label, `${path}.label`, issues, 'PLUGIN');

        if (typeof item.order !== 'number' || !Number.isFinite(item.order)) {
          issues.push({
            code: 'PLUGIN_INVALID_NAV_ORDER',
            path: `${path}.order`,
            message: 'navigation item order must be a finite number',
          });
        }
      });

      if (defaultRoute !== null && !navItemIds.has(defaultRoute)) {
        issues.push({
          code: 'PLUGIN_DEFAULT_ROUTE_NOT_FOUND',
          path: 'navigation.defaultRoute',
          message: `defaultRoute "${defaultRoute}" does not match any navigation.items[].id`,
        });
      }
    }
  }

  if (plugin.search !== undefined) {
    if (!isObjectRecord(plugin.search)) {
      issues.push({
        code: 'PLUGIN_INVALID_SEARCH',
        path: 'search',
        message: 'search, when provided, must be an object',
      });
    } else if (!isPlainObject(plugin.search.fieldAliases)) {
      issues.push({
        code: 'PLUGIN_INVALID_FIELD_ALIASES',
        path: 'search.fieldAliases',
        message: 'search.fieldAliases must be a plain object mapping strings to strings',
      });
    } else {
      for (const [alias, target] of Object.entries(plugin.search.fieldAliases)) {
        if (!isNonEmptyString(alias) || typeof target !== 'string' || target.trim().length === 0) {
          issues.push({
            code: 'PLUGIN_INVALID_FIELD_ALIAS_ENTRY',
            path: `search.fieldAliases.${alias}`,
            message: 'fieldAliases entries must map non-empty strings to non-empty strings',
          });
        }
      }
    }
  }

  if (plugin.i18n !== undefined) {
    if (!isObjectRecord(plugin.i18n)) {
      issues.push({
        code: 'PLUGIN_INVALID_I18N',
        path: 'i18n',
        message: 'i18n, when provided, must be an object',
      });
    } else if (typeof plugin.i18n.formatEnumLabel !== 'function') {
      issues.push({
        code: 'PLUGIN_INVALID_FORMAT_ENUM_LABEL',
        path: 'i18n.formatEnumLabel',
        message: 'i18n.formatEnumLabel must be a function',
      });
    } else {
      for (const locale of ['zh', 'en'] as const) {
        try {
          const res = (
            plugin.i18n.formatEnumLabel as (group: string, code: string, loc: 'zh' | 'en') => unknown
          )('__spi_probe__', '__spi_probe__', locale);
          if (typeof res !== 'string') {
            issues.push({
              code: 'PLUGIN_FORMAT_ENUM_LABEL_RETURN_TYPE',
              path: 'i18n.formatEnumLabel',
              message: `i18n.formatEnumLabel(..., "${locale}") must return a string`,
            });
          }
        } catch (err) {
          issues.push({
            code: 'PLUGIN_FORMAT_ENUM_LABEL_THREW',
            path: 'i18n.formatEnumLabel',
            message: `i18n.formatEnumLabel probe threw: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    }
  }

  if (plugin.sampleSummary !== undefined) {
    if (!Array.isArray(plugin.sampleSummary)) {
      issues.push({
        code: 'PLUGIN_INVALID_SAMPLE_SUMMARY',
        path: 'sampleSummary',
        message: 'sampleSummary, when provided, must be an array',
      });
    } else {
      const seenMetricIds = new Set<string>();
      plugin.sampleSummary.forEach((metric, idx) => {
        const path = `sampleSummary[${idx}]`;
        if (!isObjectRecord(metric)) {
          issues.push({
            code: 'PLUGIN_INVALID_SAMPLE_METRIC',
            path,
            message: 'sampleSummary item must be an object',
          });
          return;
        }
        if (!isNonEmptyString(metric.id)) {
          issues.push({
            code: 'PLUGIN_INVALID_SAMPLE_METRIC_ID',
            path: `${path}.id`,
            message: 'sampleSummary item id must be a non-empty string',
          });
        } else if (seenMetricIds.has(metric.id)) {
          issues.push({
            code: 'PLUGIN_DUPLICATE_SAMPLE_METRIC_ID',
            path: `${path}.id`,
            message: `duplicate sampleSummary id "${metric.id}"`,
          });
        } else {
          seenMetricIds.add(metric.id);
        }

        validateBilingualLabel(metric.label, `${path}.label`, issues, 'PLUGIN');

        if (!isNonEmptyString(metric.value)) {
          issues.push({
            code: 'PLUGIN_INVALID_SAMPLE_METRIC_VALUE',
            path: `${path}.value`,
            message: 'sampleSummary item value must be a non-empty string',
          });
        }
        if (
          metric.tone !== undefined &&
          (typeof metric.tone !== 'string' || !VALID_TONES.has(metric.tone))
        ) {
          issues.push({
            code: 'PLUGIN_INVALID_SAMPLE_METRIC_TONE',
            path: `${path}.tone`,
            message: 'sampleSummary item tone must be neutral, positive, or warning',
          });
        }
      });
    }
  }

  if (typeof plugin.getPageTitle !== 'function') {
    issues.push({
      code: 'PLUGIN_INVALID_GET_PAGE_TITLE',
      path: 'getPageTitle',
      message: 'getPageTitle must be a function',
    });
  } else if (defaultRoute !== null) {
    for (const locale of ['zh', 'en'] as const) {
      try {
        const title = (
          plugin.getPageTitle as (ctx: { locale: 'zh' | 'en'; routeId: string }) => unknown
        )({ locale, routeId: defaultRoute });
        if (!isNonEmptyString(title)) {
          issues.push({
            code: 'PLUGIN_GET_PAGE_TITLE_EMPTY',
            path: 'getPageTitle',
            message: `getPageTitle({ locale: "${locale}", routeId: "${defaultRoute}" }) must return a non-empty string`,
          });
        }
      } catch (err) {
        issues.push({
          code: 'PLUGIN_GET_PAGE_TITLE_THREW',
          path: 'getPageTitle',
          message: `getPageTitle probe threw: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  if (plugin.renderApp !== undefined && typeof plugin.renderApp !== 'function') {
    issues.push({
      code: 'PLUGIN_INVALID_RENDER_APP',
      path: 'renderApp',
      message: 'renderApp, when provided, must be a function',
    });
  }

  if (plugin.observability !== undefined) {
    validateDomainObservability(plugin.observability, issues, 'PLUGIN');
  }

  if (plugin.batchObservability !== undefined) {
    validateBatchObservabilityFacet(
      plugin.batchObservability,
      'batchObservability',
      issues,
      'PLUGIN',
    );
  }

  if (manifest !== undefined) {
    if (plugin.domainId !== manifest.domainId) {
      issues.push({
        code: 'PLUGIN_MANIFEST_DOMAIN_MISMATCH',
        path: 'domainId',
        message: `plugin.domainId "${String(plugin.domainId)}" does not match manifest.domainId "${manifest.domainId}"`,
      });
    }
    if (defaultRoute !== null && defaultRoute !== manifest.defaultRoute) {
      issues.push({
        code: 'PLUGIN_MANIFEST_ROUTE_MISMATCH',
        path: 'navigation.defaultRoute',
        message: `plugin.navigation.defaultRoute "${defaultRoute}" does not match manifest.defaultRoute "${manifest.defaultRoute}"`,
      });
    }
  }

  return { ok: issues.length === 0, issues };
}

export function validateApiDomainExtension(
  ext: unknown,
  manifest?: DomainManifestSpec,
): SpiValidationResult {
  const issues: SpiValidationIssue[] = [];

  if (!isObjectRecord(ext)) {
    issues.push({
      code: 'API_EXT_NOT_OBJECT',
      path: '$',
      message: 'ApiDomainExtension must be a non-null object',
    });
    return { ok: false, issues };
  }

  if (typeof ext.domainId !== 'string' || !DOMAIN_ID_RE.test(ext.domainId)) {
    issues.push({
      code: 'API_EXT_INVALID_DOMAIN_ID',
      path: 'domainId',
      message: `domainId must match ${DOMAIN_ID_RE.source}`,
    });
  }

  const hasSlices = Array.isArray(ext.slices) && ext.slices.length > 0;
  const requiresColumnWhitelists = hasSlices || ext.drilldownConfig !== undefined;
  let whitelistsObj: Record<string, unknown> | null = null;
  if (ext.columnWhitelists !== undefined) {
    if (!isPlainObject(ext.columnWhitelists)) {
      issues.push({
        code: 'API_EXT_INVALID_COLUMN_WHITELISTS',
        path: 'columnWhitelists',
        message: 'columnWhitelists must be a plain object',
      });
    } else {
      whitelistsObj = ext.columnWhitelists;
      const targetKinds = Object.keys(whitelistsObj);
      if (requiresColumnWhitelists && targetKinds.length === 0) {
        issues.push({
          code: 'API_EXT_EMPTY_COLUMN_WHITELISTS',
          path: 'columnWhitelists',
          message:
            'columnWhitelists must define at least one targetKind when slices or drilldownConfig are declared',
        });
      }
      for (const targetKind of targetKinds) {
        const mapping = whitelistsObj[targetKind];
        const kindPath = `columnWhitelists.${targetKind}`;
        if (!isPlainObject(mapping)) {
          issues.push({
            code: 'API_EXT_INVALID_WHITELIST_TARGET',
            path: kindPath,
            message: 'whitelist targetKind entry must be a plain object',
          });
          continue;
        }
        const cols = Object.keys(mapping);
        if (cols.length === 0) {
          issues.push({
            code: 'API_EXT_EMPTY_WHITELIST_TARGET',
            path: kindPath,
            message: 'whitelist targetKind entry must define at least one column',
          });
        }
        for (const logicalCol of cols) {
          const spec = mapping[logicalCol];
          const colPath = `${kindPath}.${logicalCol}`;
          if (!isObjectRecord(spec)) {
            issues.push({
              code: 'API_EXT_INVALID_WHITELIST_COL',
              path: colPath,
              message: 'column whitelist entry must be an object',
            });
            continue;
          }
          if (typeof spec.col !== 'string' || !COLUMN_IDENT_RE.test(spec.col)) {
            issues.push({
              code: 'API_EXT_INVALID_WHITELIST_COL_NAME',
              path: `${colPath}.col`,
              message: `col must match ${COLUMN_IDENT_RE.source}`,
            });
          }
          if (typeof spec.duckdbType !== 'string' || !VALID_DUCKDB_TYPES.has(spec.duckdbType)) {
            issues.push({
              code: 'API_EXT_INVALID_WHITELIST_DUCKDB_TYPE',
              path: `${colPath}.duckdbType`,
              message: 'duckdbType must be VARCHAR, BOOLEAN, DATE, or DOUBLE',
            });
          }
        }
      }
    }
  } else if (requiresColumnWhitelists) {
    issues.push({
      code: 'API_EXT_INVALID_COLUMN_WHITELISTS',
      path: 'columnWhitelists',
      message:
        'columnWhitelists must be a plain object when slices or drilldownConfig are declared',
    });
  }

  const sliceNames = new Set<string>();
  if (ext.slices !== undefined) {
    if (!Array.isArray(ext.slices)) {
      issues.push({
        code: 'API_EXT_INVALID_SLICES',
        path: 'slices',
        message: 'slices, when provided, must be an array',
      });
    } else {
      ext.slices.forEach((slice, idx) => {
        const path = `slices[${idx}]`;
        if (!isObjectRecord(slice)) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_ENTRY',
            path,
            message: 'slice descriptor must be an object',
          });
          return;
        }
        if (typeof slice.name !== 'string' || !IDENTIFIER_RE.test(slice.name)) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_NAME',
            path: `${path}.name`,
            message: `slice name must match ${IDENTIFIER_RE.source}`,
          });
        } else if (sliceNames.has(slice.name)) {
          issues.push({
            code: 'API_EXT_DUPLICATE_SLICE_NAME',
            path: `${path}.name`,
            message: `duplicate slice name "${slice.name}"`,
          });
        } else {
          sliceNames.add(slice.name);
        }

        if (slice.wave !== 1 && slice.wave !== 2) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_WAVE',
            path: `${path}.wave`,
            message: 'slice wave must be 1 or 2',
          });
        }
        if (!isNonEmptyString(slice.lakeArtifact)) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_ARTIFACT',
            path: `${path}.lakeArtifact`,
            message: 'lakeArtifact must be a non-empty string',
          });
        } else if (!isSafeRelativeLakePath(slice.lakeArtifact)) {
          issues.push({
            code: 'API_EXT_UNSAFE_SLICE_ARTIFACT',
            path: `${path}.lakeArtifact`,
            message: 'lakeArtifact must be a relative path without traversal segments, backslashes, or NUL bytes',
          });
        }
        if (!isNonEmptyString(slice.cerbosResource)) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_CERBOS_RESOURCE',
            path: `${path}.cerbosResource`,
            message: 'cerbosResource must be a non-empty string',
          });
        }
        if (!isNonEmptyString(slice.cerbosAction)) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_CERBOS_ACTION',
            path: `${path}.cerbosAction`,
            message: 'cerbosAction must be a non-empty string',
          });
        }
        if (!isNonEmptyString(slice.targetKind)) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_TARGET_KIND',
            path: `${path}.targetKind`,
            message: 'targetKind must be a non-empty string',
          });
        } else if (whitelistsObj !== null && !Object.hasOwn(whitelistsObj, slice.targetKind)) {
          issues.push({
            code: 'API_EXT_UNKNOWN_SLICE_TARGET_KIND',
            path: `${path}.targetKind`,
            message: `targetKind "${slice.targetKind}" must exist as an own key in columnWhitelists`,
          });
        }

        if (
          !Array.isArray(slice.orderBy) ||
          slice.orderBy.length === 0 ||
          slice.orderBy.some((col) => !isNonEmptyString(col))
        ) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_ORDER_BY',
            path: `${path}.orderBy`,
            message: 'orderBy must be a non-empty array of non-empty strings',
          });
        } else {
          slice.orderBy.forEach((clause, cIdx) => {
            if (!isSafeOrderByClause(clause)) {
              issues.push({
                code: 'API_EXT_UNSAFE_SLICE_ORDER_BY',
                path: `${path}.orderBy[${cIdx}]`,
                message: `orderBy clause "${clause}" must match ${SAFE_ORDER_BY_CLAUSE_RE.source}`,
              });
            }
          });
        }

        if (
          slice.layer !== undefined &&
          (typeof slice.layer !== 'string' || !VALID_LAYERS.has(slice.layer))
        ) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_LAYER',
            path: `${path}.layer`,
            message: 'layer must be "layer1_summary" or "layer2_row"',
          });
        }

        if (
          slice.maxRowsHardLimit !== undefined &&
          (typeof slice.maxRowsHardLimit !== 'number' ||
            !Number.isInteger(slice.maxRowsHardLimit) ||
            slice.maxRowsHardLimit <= 0)
        ) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_MAX_ROWS',
            path: `${path}.maxRowsHardLimit`,
            message: 'maxRowsHardLimit must be a positive integer',
          });
        }

        if (
          slice.warmupTier !== undefined &&
          (typeof slice.warmupTier !== 'number' || !VALID_WARMUP_TIERS.has(slice.warmupTier))
        ) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_WARMUP_TIER',
            path: `${path}.warmupTier`,
            message: 'warmupTier must be 1, 2, or 3',
          });
        }

        if (
          slice.warmupPriority !== undefined &&
          (typeof slice.warmupPriority !== 'number' ||
            !Number.isInteger(slice.warmupPriority) ||
            slice.warmupPriority <= 0)
        ) {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_WARMUP_PRIORITY',
            path: `${path}.warmupPriority`,
            message: 'warmupPriority must be a positive integer',
          });
        }

        if (slice.edgeCacheable !== undefined && typeof slice.edgeCacheable !== 'boolean') {
          issues.push({
            code: 'API_EXT_INVALID_SLICE_EDGE_CACHEABLE',
            path: `${path}.edgeCacheable`,
            message: 'edgeCacheable must be a boolean',
          });
        }
      });
    }
  }

  if (ext.drilldownConfig !== undefined) {
    if (!isObjectRecord(ext.drilldownConfig)) {
      issues.push({
        code: 'API_EXT_INVALID_DRILLDOWN_CONFIG',
        path: 'drilldownConfig',
        message: 'drilldownConfig, when provided, must be an object',
      });
    } else {
      if (!isNonEmptyString(ext.drilldownConfig.lakeGlob)) {
        issues.push({
          code: 'API_EXT_INVALID_DRILLDOWN_LAKE_GLOB',
          path: 'drilldownConfig.lakeGlob',
          message: 'drilldownConfig.lakeGlob must be a non-empty string',
        });
      } else if (!isSafeRelativeLakePath(ext.drilldownConfig.lakeGlob)) {
        issues.push({
          code: 'API_EXT_UNSAFE_DRILLDOWN_LAKE_GLOB',
          path: 'drilldownConfig.lakeGlob',
          message: 'drilldownConfig.lakeGlob must be a relative path without traversal segments, backslashes, or NUL bytes',
        });
      }
      if (ext.drilldownConfig.searchDocColumn !== '_search_doc') {
        issues.push({
          code: 'API_EXT_INVALID_DRILLDOWN_SEARCH_DOC',
          path: 'drilldownConfig.searchDocColumn',
          message: 'drilldownConfig.searchDocColumn must equal "_search_doc"',
        });
      }
      if (!isNonEmptyString(ext.drilldownConfig.defaultOrderBy)) {
        issues.push({
          code: 'API_EXT_INVALID_DRILLDOWN_ORDER_BY',
          path: 'drilldownConfig.defaultOrderBy',
          message: 'drilldownConfig.defaultOrderBy must be a non-empty string',
        });
      } else {
        const clauses = ext.drilldownConfig.defaultOrderBy.split(',');
        if (clauses.some((clause) => !isNonEmptyString(clause) || !isSafeOrderByClause(clause))) {
          issues.push({
            code: 'API_EXT_UNSAFE_DRILLDOWN_ORDER_BY',
            path: 'drilldownConfig.defaultOrderBy',
            message: `drilldownConfig.defaultOrderBy clauses must match ${SAFE_ORDER_BY_CLAUSE_RE.source}`,
          });
        }
      }
    }
  }

  if (ext.cerbos !== undefined) {
    if (!isObjectRecord(ext.cerbos)) {
      issues.push({
        code: 'API_EXT_INVALID_CERBOS',
        path: 'cerbos',
        message: 'cerbos must be an object',
      });
    } else {
      if (ext.cerbos.domainId !== ext.domainId) {
        issues.push({
          code: 'API_EXT_CERBOS_DOMAIN_MISMATCH',
          path: 'cerbos.domainId',
          message: `cerbos.domainId "${String(ext.cerbos.domainId)}" must match ext.domainId "${String(ext.domainId)}"`,
        });
      }
      if (
        !Array.isArray(ext.cerbos.defaultMenus) ||
        ext.cerbos.defaultMenus.length === 0 ||
        ext.cerbos.defaultMenus.some((m) => !isNonEmptyString(m))
      ) {
        issues.push({
          code: 'API_EXT_INVALID_CERBOS_DEFAULT_MENUS',
          path: 'cerbos.defaultMenus',
          message: 'cerbos.defaultMenus must be a non-empty array of non-empty strings',
        });
      }
      if (!Array.isArray(ext.cerbos.policies) || ext.cerbos.policies.length === 0) {
        issues.push({
          code: 'API_EXT_INVALID_CERBOS_POLICIES',
          path: 'cerbos.policies',
          message: 'cerbos.policies must be a non-empty array',
        });
      } else {
        ext.cerbos.policies.forEach((policy, idx) => {
          const pPath = `cerbos.policies[${idx}]`;
          if (!isObjectRecord(policy)) {
            issues.push({
              code: 'API_EXT_INVALID_CERBOS_POLICY',
              path: pPath,
              message: 'policy must be an object',
            });
            return;
          }
          if (!isNonEmptyString(policy.id)) {
            issues.push({
              code: 'API_EXT_INVALID_CERBOS_POLICY_ID',
              path: `${pPath}.id`,
              message: 'policy.id must be a non-empty string',
            });
          }
          if (!isNonEmptyString(policy.resource)) {
            issues.push({
              code: 'API_EXT_INVALID_CERBOS_POLICY_RESOURCE',
              path: `${pPath}.resource`,
              message: 'policy.resource must be a non-empty string',
            });
          }
          if (policy.kind !== undefined && policy.kind !== 'resource') {
            issues.push({
              code: 'API_EXT_INVALID_CERBOS_POLICY_KIND',
              path: `${pPath}.kind`,
              message: 'policy.kind must be "resource"',
            });
          }
          if (
            policy.layer !== undefined &&
            (typeof policy.layer !== 'string' || !VALID_LAYERS.has(policy.layer))
          ) {
            issues.push({
              code: 'API_EXT_INVALID_CERBOS_POLICY_LAYER',
              path: `${pPath}.layer`,
              message: 'policy.layer must be "layer1_summary" or "layer2_row"',
            });
          }
          if (!Array.isArray(policy.rules) || policy.rules.length === 0) {
            issues.push({
              code: 'API_EXT_INVALID_CERBOS_POLICY_RULES',
              path: `${pPath}.rules`,
              message: 'policy.rules must be a non-empty array',
            });
          } else {
            policy.rules.forEach((rule, rIdx) => {
              const rPath = `${pPath}.rules[${rIdx}]`;
              if (!isObjectRecord(rule)) {
                issues.push({
                  code: 'API_EXT_INVALID_CERBOS_RULE',
                  path: rPath,
                  message: 'policy rule must be an object',
                });
                return;
              }
              if (
                !Array.isArray(rule.actions) ||
                rule.actions.length === 0 ||
                rule.actions.some((a) => !isNonEmptyString(a))
              ) {
                issues.push({
                  code: 'API_EXT_INVALID_CERBOS_RULE_ACTIONS',
                  path: `${rPath}.actions`,
                  message: 'rule.actions must be a non-empty array of non-empty strings',
                });
              }
              if (typeof rule.effect !== 'string' || !VALID_CERBOS_EFFECTS.has(rule.effect)) {
                issues.push({
                  code: 'API_EXT_INVALID_CERBOS_RULE_EFFECT',
                  path: `${rPath}.effect`,
                  message: 'rule.effect must be EFFECT_ALLOW or EFFECT_DENY',
                });
              }
              if (
                !Array.isArray(rule.roles) ||
                rule.roles.length === 0 ||
                rule.roles.some((r) => !isNonEmptyString(r))
              ) {
                issues.push({
                  code: 'API_EXT_INVALID_CERBOS_RULE_ROLES',
                  path: `${rPath}.roles`,
                  message: 'rule.roles must be a non-empty array of non-empty strings',
                });
              }
            });
          }
        });
      }
    }
  }

  if (ext.enrichPrincipal !== undefined && typeof ext.enrichPrincipal !== 'function') {
    issues.push({
      code: 'API_EXT_INVALID_ENRICH_PRINCIPAL',
      path: 'enrichPrincipal',
      message: 'enrichPrincipal, when provided, must be a function',
    });
  }

  if (ext.observability !== undefined) {
    validateDomainObservability(ext.observability, issues, 'API_EXT');
  }

  if (ext.batchObservability !== undefined) {
    validateBatchObservabilityFacet(
      ext.batchObservability,
      'batchObservability',
      issues,
      'API_EXT',
    );
  }

  if (ext.permissionsCatalog !== undefined) {
    if (!isObjectRecord(ext.permissionsCatalog)) {
      issues.push({
        code: 'API_EXT_INVALID_PERMISSIONS_CATALOG',
        path: 'permissionsCatalog',
        message: 'permissionsCatalog must be an object',
      });
    } else {
      const catalog = ext.permissionsCatalog;
      if (!Array.isArray(catalog.pages)) {
        issues.push({
          code: 'API_EXT_INVALID_PERMISSIONS_PAGES',
          path: 'permissionsCatalog.pages',
          message: 'permissionsCatalog.pages must be an array',
        });
      } else {
        const pageIds = new Set<string>();
        catalog.pages.forEach((page, idx) => {
          const pPath = `permissionsCatalog.pages[${idx}]`;
          if (!isObjectRecord(page)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_PAGE',
              path: pPath,
              message: 'page entry must be an object',
            });
            return;
          }
          if (!isNonEmptyString(page.id)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_PAGE_ID',
              path: `${pPath}.id`,
              message: 'page.id must be a non-empty string',
            });
          } else if (pageIds.has(page.id)) {
            issues.push({
              code: 'API_EXT_DUPLICATE_PERMISSIONS_PAGE_ID',
              path: `${pPath}.id`,
              message: `duplicate page id "${page.id}"`,
            });
          } else {
            pageIds.add(page.id);
          }
          if (typeof page.group !== 'string' || !VALID_PERMISSION_PAGE_GROUPS.has(page.group)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_PAGE_GROUP',
              path: `${pPath}.group`,
              message: 'page.group must be overview, core, analytics, or detail',
            });
          }
          validateBilingualLabel(page.label, `${pPath}.label`, issues, 'API_EXT_PERMISSIONS_PAGE');
          if (page.alwaysIncluded !== undefined && typeof page.alwaysIncluded !== 'boolean') {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_PAGE_ALWAYS_INCLUDED',
              path: `${pPath}.alwaysIncluded`,
              message: 'alwaysIncluded must be a boolean',
            });
          }
          if (
            page.supportsVariableFilter !== undefined &&
            typeof page.supportsVariableFilter !== 'boolean'
          ) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_PAGE_VARIABLE_FILTER',
              path: `${pPath}.supportsVariableFilter`,
              message: 'supportsVariableFilter must be a boolean',
            });
          }
          if (page.variableKeys !== undefined) {
            if (!Array.isArray(page.variableKeys) || page.variableKeys.some((k) => !isNonEmptyString(k))) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_PAGE_VARIABLE_KEYS',
                path: `${pPath}.variableKeys`,
                message: 'page.variableKeys must be an array of non-empty strings',
              });
            }
          }
          if (page.headerBindings !== undefined) {
            if (!Array.isArray(page.headerBindings)) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_PAGE_HEADER_BINDINGS',
                path: `${pPath}.headerBindings`,
                message: 'page.headerBindings must be an array',
              });
            } else {
              page.headerBindings.forEach((binding, bIdx) => {
                const bPath = `${pPath}.headerBindings[${bIdx}]`;
                if (!isObjectRecord(binding)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_PAGE_HEADER_BINDING',
                    path: bPath,
                    message: 'headerBinding must be an object',
                  });
                  return;
                }
                if (!isNonEmptyString(binding.variableKey)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_PAGE_HEADER_VAR_KEY',
                    path: `${bPath}.variableKey`,
                    message: 'headerBinding.variableKey must be a non-empty string',
                  });
                }
                if (typeof binding.slot !== 'string' || !VALID_PAGE_HEADER_SLOTS.has(binding.slot)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_PAGE_HEADER_SLOT',
                    path: `${bPath}.slot`,
                    message: 'headerBinding.slot must be primary, secondary, toolbar, or custom',
                  });
                }
                if (
                  typeof binding.controlType !== 'string' ||
                  !VALID_PAGE_VARIABLE_CONTROL_TYPES.has(binding.controlType)
                ) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_PAGE_HEADER_CONTROL',
                    path: `${bPath}.controlType`,
                    message: 'headerBinding.controlType is invalid',
                  });
                }
                if (!isNonEmptyString(binding.paramKey)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_PAGE_HEADER_PARAM',
                    path: `${bPath}.paramKey`,
                    message: 'headerBinding.paramKey must be a non-empty string',
                  });
                }
                if (
                  binding.requiredForVisibility !== undefined &&
                  typeof binding.requiredForVisibility !== 'boolean'
                ) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_PAGE_HEADER_REQUIRED',
                    path: `${bPath}.requiredForVisibility`,
                    message: 'headerBinding.requiredForVisibility must be a boolean',
                  });
                }
                if (binding.label !== undefined) {
                  validateBilingualLabel(
                    binding.label,
                    `${bPath}.label`,
                    issues,
                    'API_EXT_PERMISSIONS_PAGE_HEADER',
                  );
                }
              });
            }
          }
        });
      }

      if (!Array.isArray(catalog.departmentOptions)) {
        issues.push({
          code: 'API_EXT_INVALID_PERMISSIONS_DEPTS',
          path: 'permissionsCatalog.departmentOptions',
          message: 'permissionsCatalog.departmentOptions must be an array',
        });
      } else {
        const deptKeys = new Set<string>();
        catalog.departmentOptions.forEach((dept, idx) => {
          const dPath = `permissionsCatalog.departmentOptions[${idx}]`;
          if (!isObjectRecord(dept)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DEPT',
              path: dPath,
              message: 'departmentOption entry must be an object',
            });
            return;
          }
          if (!isNonEmptyString(dept.key)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DEPT_KEY',
              path: `${dPath}.key`,
              message: 'dept.key must be a non-empty string',
            });
          } else if (deptKeys.has(dept.key)) {
            issues.push({
              code: 'API_EXT_DUPLICATE_PERMISSIONS_DEPT_KEY',
              path: `${dPath}.key`,
              message: `duplicate departmentOption key "${dept.key}"`,
            });
          } else {
            deptKeys.add(dept.key);
          }
          if (!isNonEmptyString(dept.canonicalId)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DEPT_CANONICAL_ID',
              path: `${dPath}.canonicalId`,
              message: 'dept.canonicalId must be a non-empty string',
            });
          }
          validateBilingualLabel(dept.label, `${dPath}.label`, issues, 'API_EXT_PERMISSIONS_DEPT');
          if (typeof dept.level !== 'number' || !Number.isInteger(dept.level) || dept.level < 1) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DEPT_LEVEL',
              path: `${dPath}.level`,
              message: 'dept.level must be a positive integer (>= 1)',
            });
          }
          if (dept.parentKey !== undefined && !isNonEmptyString(dept.parentKey)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DEPT_PARENT_KEY',
              path: `${dPath}.parentKey`,
              message: 'dept.parentKey must be a non-empty string',
            });
          }
          if (
            dept.aliases !== undefined &&
            (!Array.isArray(dept.aliases) || dept.aliases.some((a) => !isNonEmptyString(a)))
          ) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DEPT_ALIASES',
              path: `${dPath}.aliases`,
              message: 'dept.aliases must be an array of non-empty strings',
            });
          }
        });
      }

      if (!Array.isArray(catalog.dataSources)) {
        issues.push({
          code: 'API_EXT_INVALID_PERMISSIONS_DATA_SOURCES',
          path: 'permissionsCatalog.dataSources',
          message: 'permissionsCatalog.dataSources must be an array',
        });
      } else {
        const dsKeys = new Set<string>();
        catalog.dataSources.forEach((ds, idx) => {
          const sPath = `permissionsCatalog.dataSources[${idx}]`;
          if (!isObjectRecord(ds)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DATA_SOURCE',
              path: sPath,
              message: 'dataSource entry must be an object',
            });
            return;
          }
          if (!isNonEmptyString(ds.key)) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DS_KEY',
              path: `${sPath}.key`,
              message: 'dataSource.key must be a non-empty string',
            });
          } else if (dsKeys.has(ds.key)) {
            issues.push({
              code: 'API_EXT_DUPLICATE_PERMISSIONS_DS_KEY',
              path: `${sPath}.key`,
              message: `duplicate dataSource key "${ds.key}"`,
            });
          } else {
            dsKeys.add(ds.key);
          }
          validateBilingualLabel(ds.label, `${sPath}.label`, issues, 'API_EXT_PERMISSIONS_DS');
          if (ds.description !== undefined) {
            validateBilingualLabel(
              ds.description,
              `${sPath}.description`,
              issues,
              'API_EXT_PERMISSIONS_DS_DESC',
            );
          }
          if (ds.supportedActions !== undefined) {
            if (
              !Array.isArray(ds.supportedActions) ||
              ds.supportedActions.length === 0 ||
              ds.supportedActions.some(
                (a) => typeof a !== 'string' || !ACTION_IDENT_RE.test(a.trim()),
              )
            ) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_DS_ACTIONS',
                path: `${sPath}.supportedActions`,
                message: 'dataSource.supportedActions must be a non-empty array of valid action identifiers',
              });
            }
          }
          if (
            ds.targetKinds !== undefined &&
            (!Array.isArray(ds.targetKinds) || ds.targetKinds.some((k) => !isNonEmptyString(k)))
          ) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DS_TARGET_KINDS',
              path: `${sPath}.targetKinds`,
              message: 'dataSource.targetKinds must be an array of non-empty strings',
            });
          }
          if (
            ds.sliceNames !== undefined &&
            (!Array.isArray(ds.sliceNames) || ds.sliceNames.some((s) => !isNonEmptyString(s)))
          ) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_DS_SLICE_NAMES',
              path: `${sPath}.sliceNames`,
              message: 'dataSource.sliceNames must be an array of non-empty strings',
            });
          }
          if (ds.fields !== undefined) {
            if (!Array.isArray(ds.fields)) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELDS',
                path: `${sPath}.fields`,
                message: 'dataSource.fields must be an array',
              });
            } else {
              const seenFieldKeys = new Set<string>();
              ds.fields.forEach((field, fIdx) => {
                const fPath = `${sPath}.fields[${fIdx}]`;
                if (!isObjectRecord(field)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD',
                    path: fPath,
                    message: 'dataSource field entry must be an object',
                  });
                  return;
                }
                if (!isNonEmptyString(field.key)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_KEY',
                    path: `${fPath}.key`,
                    message: 'field.key must be a non-empty string',
                  });
                } else if (seenFieldKeys.has(field.key)) {
                  issues.push({
                    code: 'API_EXT_DUPLICATE_PERMISSIONS_DS_FIELD_KEY',
                    path: `${fPath}.key`,
                    message: `duplicate field key "${field.key}"`,
                  });
                } else {
                  seenFieldKeys.add(field.key);
                }
                validateBilingualLabel(field.label, `${fPath}.label`, issues, 'API_EXT_PERMISSIONS_DS_FIELD');
                if (typeof field.type !== 'string' || !VALID_DS_FIELD_TYPES.has(field.type)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_TYPE',
                    path: `${fPath}.type`,
                    message:
                      'field.type must be org_hierarchy, user_id, enum, string, number, date, or boolean',
                  });
                }
                if (field.legacyKeys !== undefined) {
                  if (
                    !Array.isArray(field.legacyKeys) ||
                    field.legacyKeys.some((k) => typeof k !== 'string' || k.trim().length === 0)
                  ) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_LEGACY_KEYS',
                      path: `${fPath}.legacyKeys`,
                      message: 'field.legacyKeys must be an array of non-empty strings',
                    });
                  }
                }
                if (field.operators !== undefined) {
                  const allowedForType =
                    typeof field.type === 'string'
                      ? ALLOWED_DS_OPERATORS_BY_FIELD_TYPE[field.type]
                      : undefined;
                  if (
                    !Array.isArray(field.operators) ||
                    field.operators.some(
                      (op) =>
                        typeof op !== 'string' ||
                        !VALID_DS_EXPRESSION_OPERATORS.has(op) ||
                        (allowedForType !== undefined && !allowedForType.has(op)),
                    )
                  ) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_OPERATORS',
                      path: `${fPath}.operators`,
                      message:
                        'field.operators must be an array of valid expression operators compatible with field.type',
                    });
                  }
                }
                if (field.supportedOrgTreeModes !== undefined) {
                  if (
                    !Array.isArray(field.supportedOrgTreeModes) ||
                    field.supportedOrgTreeModes.some(
                      (m) => typeof m !== 'string' || !VALID_ORG_TREE_MATCH_MODES.has(m),
                    )
                  ) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_ORG_MODES',
                      path: `${fPath}.supportedOrgTreeModes`,
                      message: 'field.supportedOrgTreeModes must be an array of valid OrgTreeMatchMode values',
                    });
                  }
                }
                if (field.enumOptions !== undefined) {
                  if (!Array.isArray(field.enumOptions)) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_ENUM_OPTIONS',
                      path: `${fPath}.enumOptions`,
                      message: 'field.enumOptions must be an array',
                    });
                  } else {
                    field.enumOptions.forEach((opt, oIdx) => {
                      const oPath = `${fPath}.enumOptions[${oIdx}]`;
                      if (!isObjectRecord(opt)) {
                        issues.push({
                          code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_ENUM_OPTION',
                          path: oPath,
                          message: 'enumOption must be an object',
                        });
                        return;
                      }
                      if (!isNonEmptyString(opt.value)) {
                        issues.push({
                          code: 'API_EXT_INVALID_PERMISSIONS_DS_FIELD_ENUM_VALUE',
                          path: `${oPath}.value`,
                          message: 'enumOption.value must be a non-empty string',
                        });
                      }
                      validateBilingualLabel(
                        opt.label,
                        `${oPath}.label`,
                        issues,
                        'API_EXT_PERMISSIONS_DS_FIELD_ENUM',
                      );
                    });
                  }
                }
              });
            }
          }
        });
      }

      if (catalog.variables !== undefined) {
        if (!Array.isArray(catalog.variables)) {
          issues.push({
            code: 'API_EXT_INVALID_PERMISSIONS_VARIABLES',
            path: 'permissionsCatalog.variables',
            message: 'permissionsCatalog.variables must be an array',
          });
        } else {
          const seenVarKeys = new Set<string>();
          catalog.variables.forEach((variable, idx) => {
            const vPath = `permissionsCatalog.variables[${idx}]`;
            if (!isObjectRecord(variable)) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE',
                path: vPath,
                message: 'variable entry must be an object',
              });
              return;
            }
            if (!isNonEmptyString(variable.key)) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_KEY',
                path: `${vPath}.key`,
                message: 'variable.key must be a non-empty string',
              });
            } else if (seenVarKeys.has(variable.key)) {
              issues.push({
                code: 'API_EXT_DUPLICATE_PERMISSIONS_VARIABLE_KEY',
                path: `${vPath}.key`,
                message: `duplicate variable key "${variable.key}"`,
              });
            } else {
              seenVarKeys.add(variable.key);
            }
            if (
              typeof variable.kind !== 'string' ||
              !VALID_PERMISSION_VARIABLE_KINDS.has(variable.kind)
            ) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_KIND',
                path: `${vPath}.kind`,
                message: 'variable.kind must be org_hierarchy, enum, or user',
              });
            }
            validateBilingualLabel(
              variable.label,
              `${vPath}.label`,
              issues,
              'API_EXT_PERMISSIONS_VARIABLE',
            );
            if (variable.description !== undefined) {
              validateBilingualLabel(
                variable.description,
                `${vPath}.description`,
                issues,
                'API_EXT_PERMISSIONS_VARIABLE_DESC',
              );
            }
            if (variable.defaultHeaderBinding !== undefined) {
              const hbPath = `${vPath}.defaultHeaderBinding`;
              if (!isObjectRecord(variable.defaultHeaderBinding)) {
                issues.push({
                  code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_HEADER_BINDING',
                  path: hbPath,
                  message: 'variable.defaultHeaderBinding must be an object',
                });
              } else {
                const hb = variable.defaultHeaderBinding;
                if (typeof hb.slot !== 'string' || !VALID_PAGE_HEADER_SLOTS.has(hb.slot)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_HEADER_SLOT',
                    path: `${hbPath}.slot`,
                    message: 'defaultHeaderBinding.slot must be primary, secondary, toolbar, or custom',
                  });
                }
                if (
                  typeof hb.controlType !== 'string' ||
                  !VALID_PAGE_VARIABLE_CONTROL_TYPES.has(hb.controlType)
                ) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_HEADER_CONTROL',
                    path: `${hbPath}.controlType`,
                    message: 'defaultHeaderBinding.controlType is invalid',
                  });
                }
                if (!isNonEmptyString(hb.paramKey)) {
                  issues.push({
                    code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_HEADER_PARAM',
                    path: `${hbPath}.paramKey`,
                    message: 'defaultHeaderBinding.paramKey must be a non-empty string',
                  });
                }
              }
            }
            if (variable.supportedOrgModes !== undefined) {
              if (
                !Array.isArray(variable.supportedOrgModes) ||
                variable.supportedOrgModes.some(
                  (m) => typeof m !== 'string' || !VALID_ORG_BINDING_MODES.has(m),
                )
              ) {
                issues.push({
                  code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_ORG_MODES',
                  path: `${vPath}.supportedOrgModes`,
                  message:
                    'variable.supportedOrgModes must be an array of self_and_descendants or ancestors_self_and_descendants',
                });
              }
            }
            if (variable.supportedDynamicBindings !== undefined) {
              if (
                !Array.isArray(variable.supportedDynamicBindings) ||
                variable.supportedDynamicBindings.some(
                  (b) => typeof b !== 'string' || !VALID_VARIABLE_DYNAMIC_BINDINGS.has(b),
                )
              ) {
                issues.push({
                  code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_DYNAMIC_BINDINGS',
                  path: `${vPath}.supportedDynamicBindings`,
                  message: 'variable.supportedDynamicBindings contains an unsupported dynamic binding',
                });
              }
            }
            if (variable.enumOptions !== undefined) {
              if (!Array.isArray(variable.enumOptions)) {
                issues.push({
                  code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_ENUM_OPTIONS',
                  path: `${vPath}.enumOptions`,
                  message: 'variable.enumOptions must be an array',
                });
              } else {
                variable.enumOptions.forEach((opt, oIdx) => {
                  const oPath = `${vPath}.enumOptions[${oIdx}]`;
                  if (!isObjectRecord(opt) || !isNonEmptyString(opt.value)) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_ENUM_OPTION',
                      path: oPath,
                      message: 'variable enumOption must have a non-empty string value',
                    });
                    return;
                  }
                  validateBilingualLabel(
                    opt.label,
                    `${oPath}.label`,
                    issues,
                    'API_EXT_PERMISSIONS_VARIABLE_ENUM',
                  );
                });
              }
            }
            if (variable.nodes !== undefined) {
              if (!Array.isArray(variable.nodes)) {
                issues.push({
                  code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_NODES',
                  path: `${vPath}.nodes`,
                  message: 'variable.nodes must be an array',
                });
              } else {
                const seenNodeKeys = new Set<string>();
                variable.nodes.forEach((node, nIdx) => {
                  const nPath = `${vPath}.nodes[${nIdx}]`;
                  if (!isObjectRecord(node)) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_NODE',
                      path: nPath,
                      message: 'variable node entry must be an object',
                    });
                    return;
                  }
                  if (!isNonEmptyString(node.key)) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_NODE_KEY',
                      path: `${nPath}.key`,
                      message: 'node.key must be a non-empty string',
                    });
                  } else if (seenNodeKeys.has(node.key)) {
                    issues.push({
                      code: 'API_EXT_DUPLICATE_PERMISSIONS_VARIABLE_NODE_KEY',
                      path: `${nPath}.key`,
                      message: `duplicate variable node key "${node.key}"`,
                    });
                  } else {
                    seenNodeKeys.add(node.key);
                  }
                  if (!isNonEmptyString(node.canonicalId)) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_NODE_CANONICAL_ID',
                      path: `${nPath}.canonicalId`,
                      message: 'node.canonicalId must be a non-empty string',
                    });
                  }
                  validateBilingualLabel(
                    node.label,
                    `${nPath}.label`,
                    issues,
                    'API_EXT_PERMISSIONS_VARIABLE_NODE',
                  );
                  if (node.fullLabel !== undefined) {
                    validateBilingualLabel(
                      node.fullLabel,
                      `${nPath}.fullLabel`,
                      issues,
                      'API_EXT_PERMISSIONS_VARIABLE_NODE_FULL',
                    );
                  }
                  if (typeof node.level !== 'number' || !Number.isInteger(node.level) || node.level < 1) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_NODE_LEVEL',
                      path: `${nPath}.level`,
                      message: 'node.level must be a positive integer (>= 1)',
                    });
                  }
                  if (node.parentKey !== undefined && !isNonEmptyString(node.parentKey)) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_NODE_PARENT_KEY',
                      path: `${nPath}.parentKey`,
                      message: 'node.parentKey must be a non-empty string',
                    });
                  }
                  if (
                    node.aliases !== undefined &&
                    (!Array.isArray(node.aliases) || node.aliases.some((a) => !isNonEmptyString(a)))
                  ) {
                    issues.push({
                      code: 'API_EXT_INVALID_PERMISSIONS_VARIABLE_NODE_ALIASES',
                      path: `${nPath}.aliases`,
                      message: 'node.aliases must be an array of non-empty strings',
                    });
                  }
                });
              }
            }
          });
          if (Array.isArray(catalog.pages)) {
            catalog.pages.forEach((page, pIdx) => {
              if (!isObjectRecord(page)) return;
              const pPath = `permissionsCatalog.pages[${pIdx}]`;
              if (Array.isArray(page.variableKeys)) {
                page.variableKeys.forEach((varKey, kIdx) => {
                  if (typeof varKey === 'string' && !seenVarKeys.has(varKey)) {
                    issues.push({
                      code: 'API_EXT_UNKNOWN_PERMISSIONS_PAGE_VARIABLE_KEY',
                      path: `${pPath}.variableKeys[${kIdx}]`,
                      message: `page variableKey "${varKey}" is not declared in permissionsCatalog.variables`,
                    });
                  }
                });
              }
              if (Array.isArray(page.headerBindings)) {
                page.headerBindings.forEach((binding, bIdx) => {
                  if (
                    isObjectRecord(binding) &&
                    typeof binding.variableKey === 'string' &&
                    !seenVarKeys.has(binding.variableKey)
                  ) {
                    issues.push({
                      code: 'API_EXT_UNKNOWN_PERMISSIONS_PAGE_HEADER_VAR_KEY',
                      path: `${pPath}.headerBindings[${bIdx}].variableKey`,
                      message: `headerBinding.variableKey "${binding.variableKey}" is not declared in permissionsCatalog.variables`,
                    });
                  }
                });
              }
            });
          }
        }
      }

      if (
        catalog.defaultLandingRoute !== undefined &&
        !isNonEmptyString(catalog.defaultLandingRoute)
      ) {
        issues.push({
          code: 'API_EXT_INVALID_PERMISSIONS_DEFAULT_LANDING_ROUTE',
          path: 'permissionsCatalog.defaultLandingRoute',
          message: 'permissionsCatalog.defaultLandingRoute must be a non-empty string',
        });
      }

      if (catalog.defaultDataSourceActions !== undefined) {
        if (
          !Array.isArray(catalog.defaultDataSourceActions) ||
          catalog.defaultDataSourceActions.length === 0 ||
          catalog.defaultDataSourceActions.some(
            (a) => typeof a !== 'string' || !ACTION_IDENT_RE.test(a.trim()),
          )
        ) {
          issues.push({
            code: 'API_EXT_INVALID_PERMISSIONS_DEFAULT_ACTIONS',
            path: 'permissionsCatalog.defaultDataSourceActions',
            message: 'permissionsCatalog.defaultDataSourceActions must be a non-empty array of valid action identifiers',
          });
        }
      }

      if (catalog.capabilities !== undefined) {
        if (!isObjectRecord(catalog.capabilities)) {
          issues.push({
            code: 'API_EXT_INVALID_PERMISSIONS_CAPABILITIES',
            path: 'permissionsCatalog.capabilities',
            message: 'permissionsCatalog.capabilities must be an object',
          });
        } else {
          if (
            catalog.capabilities.readOnly !== undefined &&
            typeof catalog.capabilities.readOnly !== 'boolean'
          ) {
            issues.push({
              code: 'API_EXT_INVALID_PERMISSIONS_CAPABILITIES_READONLY',
              path: 'permissionsCatalog.capabilities.readOnly',
              message: 'capabilities.readOnly must be a boolean',
            });
          }
          if (catalog.capabilities.supportedActions !== undefined) {
            if (
              !Array.isArray(catalog.capabilities.supportedActions) ||
              catalog.capabilities.supportedActions.length === 0 ||
              catalog.capabilities.supportedActions.some(
                (a) => typeof a !== 'string' || !ACTION_IDENT_RE.test(a.trim()),
              )
            ) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_CAPABILITIES_ACTIONS',
                path: 'permissionsCatalog.capabilities.supportedActions',
                message: 'capabilities.supportedActions must be a non-empty array of valid action identifiers',
              });
            }
          }
        }
      }

      if (catalog.dataSourceUserAttributes !== undefined) {
        if (!Array.isArray(catalog.dataSourceUserAttributes)) {
          issues.push({
            code: 'API_EXT_INVALID_PERMISSIONS_USER_ATTRIBUTES',
            path: 'permissionsCatalog.dataSourceUserAttributes',
            message: 'permissionsCatalog.dataSourceUserAttributes must be an array',
          });
        } else {
          const seenAttrKeys = new Set<string>();
          catalog.dataSourceUserAttributes.forEach((attr, idx) => {
            const aPath = `permissionsCatalog.dataSourceUserAttributes[${idx}]`;
            if (!isObjectRecord(attr)) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_USER_ATTRIBUTE',
                path: aPath,
                message: 'dataSourceUserAttribute entry must be an object',
              });
              return;
            }
            if (typeof attr.key !== 'string' || !VALID_DS_USER_ATTRIBUTE_KEYS.has(attr.key)) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_USER_ATTRIBUTE_KEY',
                path: `${aPath}.key`,
                message: 'userAttribute.key must be a valid DataSourceUserAttributeKey',
              });
            } else if (seenAttrKeys.has(attr.key)) {
              issues.push({
                code: 'API_EXT_DUPLICATE_PERMISSIONS_USER_ATTRIBUTE_KEY',
                path: `${aPath}.key`,
                message: `duplicate userAttribute key "${attr.key}"`,
              });
            } else {
              seenAttrKeys.add(attr.key);
            }
            validateBilingualLabel(
              attr.label,
              `${aPath}.label`,
              issues,
              'API_EXT_PERMISSIONS_USER_ATTRIBUTE',
            );
            if (
              typeof attr.valueType !== 'string' ||
              !VALID_DS_USER_ATTRIBUTE_VALUE_TYPES.has(attr.valueType)
            ) {
              issues.push({
                code: 'API_EXT_INVALID_PERMISSIONS_USER_ATTRIBUTE_VALUE_TYPE',
                path: `${aPath}.valueType`,
                message: 'userAttribute.valueType must be scalar, list, or org_hierarchy',
              });
            }
          });
        }
      }
    }
  }

  if (ext.mcpTools !== undefined) {
    if (!Array.isArray(ext.mcpTools)) {
      issues.push({
        code: 'API_EXT_INVALID_MCP_TOOLS',
        path: 'mcpTools',
        message: 'mcpTools, when provided, must be an array',
      });
    } else {
      const toolNames = new Set<string>();
      ext.mcpTools.forEach((tool, idx) => {
        const tPath = `mcpTools[${idx}]`;
        if (!isObjectRecord(tool)) {
          issues.push({
            code: 'MCP_TOOL_NOT_OBJECT',
            path: tPath,
            message: 'MCP tool definition must be a non-null object',
          });
          return;
        }

        const readOnlyDesc = Object.getOwnPropertyDescriptor(tool, 'readOnly');
        const isOwnBoolDataProp =
          readOnlyDesc !== undefined &&
          readOnlyDesc.get === undefined &&
          readOnlyDesc.set === undefined &&
          Object.hasOwn(readOnlyDesc, 'value') &&
          typeof readOnlyDesc.value === 'boolean';
        if (!isOwnBoolDataProp) {
          issues.push({
            code: 'MCP_TOOL_READONLY_REQUIRED',
            path: `${tPath}.readOnly`,
            message:
              'MCP tool must define own boolean data property readOnly (getters, inherited properties, non-booleans, or missing are rejected)',
          });
        } else if (readOnlyDesc.value === false) {
          const hasDataSourceKey = isNonEmptyString(tool.dataSourceKey);
          const hasWriteAction =
            isNonEmptyString(tool.requiredAction) &&
            tool.requiredAction.trim().toLowerCase() !== 'read';
          const hasExecuteFn = typeof tool.execute === 'function';
          if (!hasDataSourceKey || !hasWriteAction || !hasExecuteFn) {
            issues.push({
              code: 'MCP_TOOL_READONLY_REQUIRED',
              path: `${tPath}.readOnly`,
              message:
                'Writable MCP tool (readOnly: false) must explicitly declare non-empty dataSourceKey, non-read requiredAction, and an execute function',
            });
          }
        }

        if (tool.dataSourceKey !== undefined && !isNonEmptyString(tool.dataSourceKey)) {
          issues.push({
            code: 'MCP_TOOL_INVALID_DATA_SOURCE_KEY',
            path: `${tPath}.dataSourceKey`,
            message: 'MCP tool dataSourceKey must be a non-empty string',
          });
        }

        if (tool.requiredAction !== undefined && !isNonEmptyString(tool.requiredAction)) {
          issues.push({
            code: 'MCP_TOOL_INVALID_REQUIRED_ACTION',
            path: `${tPath}.requiredAction`,
            message: 'MCP tool requiredAction must be a non-empty string',
          });
        }

        if (tool.destructiveHint !== undefined && typeof tool.destructiveHint !== 'boolean') {
          issues.push({
            code: 'MCP_TOOL_INVALID_HINT',
            path: `${tPath}.destructiveHint`,
            message: 'MCP tool destructiveHint must be a boolean',
          });
        }

        if (tool.idempotentHint !== undefined && typeof tool.idempotentHint !== 'boolean') {
          issues.push({
            code: 'MCP_TOOL_INVALID_HINT',
            path: `${tPath}.idempotentHint`,
            message: 'MCP tool idempotentHint must be a boolean',
          });
        }

        if (typeof tool.name !== 'string' || !IDENTIFIER_RE.test(tool.name)) {
          issues.push({
            code: 'MCP_TOOL_INVALID_NAME',
            path: `${tPath}.name`,
            message: `MCP tool name must match ${IDENTIFIER_RE.source}`,
          });
        } else if (toolNames.has(tool.name)) {
          issues.push({
            code: 'MCP_TOOL_DUPLICATE_NAME',
            path: `${tPath}.name`,
            message: `duplicate MCP tool name "${tool.name}"`,
          });
        } else {
          toolNames.add(tool.name);
        }

        if (!isNonEmptyString(tool.description)) {
          issues.push({
            code: 'MCP_TOOL_INVALID_DESCRIPTION',
            path: `${tPath}.description`,
            message: 'MCP tool description must be a non-empty string',
          });
        }

        if (tool.sliceName !== undefined) {
          if (!isNonEmptyString(tool.sliceName)) {
            issues.push({
              code: 'MCP_TOOL_INVALID_SLICE_NAME',
              path: `${tPath}.sliceName`,
              message: 'MCP tool sliceName must be a non-empty string',
            });
          } else if (!sliceNames.has(tool.sliceName)) {
            issues.push({
              code: 'MCP_TOOL_UNKNOWN_SLICE_NAME',
              path: `${tPath}.sliceName`,
              message: `MCP tool sliceName "${tool.sliceName}" does not exist in slices`,
            });
          }
        }

        if (tool.targetKind !== undefined) {
          if (!isNonEmptyString(tool.targetKind)) {
            issues.push({
              code: 'MCP_TOOL_INVALID_TARGET_KIND',
              path: `${tPath}.targetKind`,
              message: 'MCP tool targetKind must be a non-empty string',
            });
          } else if (whitelistsObj === null || !Object.hasOwn(whitelistsObj, tool.targetKind)) {
            issues.push({
              code: 'MCP_TOOL_UNKNOWN_TARGET_KIND',
              path: `${tPath}.targetKind`,
              message: `MCP tool targetKind "${tool.targetKind}" does not exist in columnWhitelists`,
            });
          }
        }

        if (tool.cerbosAction !== undefined && !isNonEmptyString(tool.cerbosAction)) {
          issues.push({
            code: 'MCP_TOOL_INVALID_CERBOS_ACTION',
            path: `${tPath}.cerbosAction`,
            message: 'MCP tool cerbosAction must be a non-empty string',
          });
        }

        if (tool.inputSchema !== undefined && !isPlainObject(tool.inputSchema)) {
          issues.push({
            code: 'MCP_TOOL_INVALID_INPUT_SCHEMA',
            path: `${tPath}.inputSchema`,
            message: 'MCP tool inputSchema must be a plain object',
          });
        }

        if (tool.tier !== undefined) {
          if (typeof tool.tier !== 'string' || !VALID_MCP_TOOL_TIERS.has(tool.tier)) {
            issues.push({
              code: 'MCP_TOOL_INVALID_TIER',
              path: `${tPath}.tier`,
              message: 'MCP tool tier must be "starter" or "domain"',
            });
          }
        }

        if (tool.execute !== undefined && typeof tool.execute !== 'function') {
          issues.push({
            code: 'MCP_TOOL_INVALID_EXECUTE',
            path: `${tPath}.execute`,
            message: 'MCP tool execute must be a function',
          });
        }
      });
    }
  }

  const starterDataSourceKeys = new Set<string>();
  if (ext.dataSourceCatalog !== undefined) {
    if (!Array.isArray(ext.dataSourceCatalog)) {
      issues.push({
        code: 'API_EXT_INVALID_DATA_SOURCE_CATALOG',
        path: 'dataSourceCatalog',
        message: 'dataSourceCatalog must be an array',
      });
    } else {
      ext.dataSourceCatalog.forEach((ds, idx) => {
        const dPath = `dataSourceCatalog[${idx}]`;
        if (!isObjectRecord(ds)) {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS',
            path: dPath,
            message: 'dataSourceCatalog entry must be an object',
          });
          return;
        }
        if (typeof ds.key !== 'string' || !IDENTIFIER_RE.test(ds.key)) {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS_KEY',
            path: `${dPath}.key`,
            message: `dataSourceCatalog key must match ${IDENTIFIER_RE.source}`,
          });
        } else if (starterDataSourceKeys.has(ds.key)) {
          issues.push({
            code: 'API_EXT_DUPLICATE_STARTER_DS_KEY',
            path: `${dPath}.key`,
            message: `duplicate dataSourceCatalog key "${ds.key}"`,
          });
        } else {
          starterDataSourceKeys.add(ds.key);
        }
        validateBilingualLabel(ds.label, `${dPath}.label`, issues, 'API_EXT_STARTER_DS');
        validateBilingualLabel(ds.description, `${dPath}.description`, issues, 'API_EXT_STARTER_DS_DESC');
        if (!isNonEmptyString(ds.primaryEntityType)) {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS_ENTITY',
            path: `${dPath}.primaryEntityType`,
            message: 'primaryEntityType must be a non-empty string',
          });
        }
        if (!isNonEmptyString(ds.sliceName) || !sliceNames.has(ds.sliceName)) {
          issues.push({
            code: 'API_EXT_UNKNOWN_STARTER_DS_SLICE',
            path: `${dPath}.sliceName`,
            message: `sliceName "${String(ds.sliceName)}" must reference a declared slice`,
          });
        }
        if (
          ds.fallbackSliceName !== undefined &&
          (!isNonEmptyString(ds.fallbackSliceName) || !sliceNames.has(ds.fallbackSliceName))
        ) {
          issues.push({
            code: 'API_EXT_UNKNOWN_STARTER_DS_FALLBACK_SLICE',
            path: `${dPath}.fallbackSliceName`,
            message: `fallbackSliceName "${String(ds.fallbackSliceName)}" must reference a declared slice`,
          });
        }
        if (
          ds.targetKind !== undefined &&
          (!isNonEmptyString(ds.targetKind) ||
            whitelistsObj === null ||
            !Object.hasOwn(whitelistsObj, ds.targetKind))
        ) {
          issues.push({
            code: 'API_EXT_UNKNOWN_STARTER_DS_TARGET_KIND',
            path: `${dPath}.targetKind`,
            message: `targetKind "${String(ds.targetKind)}" must exist in columnWhitelists`,
          });
        }
        if (ds.defaultSort !== undefined) {
          if (
            !isObjectRecord(ds.defaultSort) ||
            !isNonEmptyString(ds.defaultSort.field) ||
            typeof ds.defaultSort.direction !== 'string' ||
            !VALID_SORT_DIRECTIONS.has(ds.defaultSort.direction)
          ) {
            issues.push({
              code: 'API_EXT_INVALID_STARTER_DS_SORT',
              path: `${dPath}.defaultSort`,
              message: 'defaultSort must have field and direction ("asc" | "desc")',
            });
          }
        }
        if (ds.rowPredicate !== undefined && typeof ds.rowPredicate !== 'function') {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS_PREDICATE',
            path: `${dPath}.rowPredicate`,
            message: 'rowPredicate must be a function',
          });
        }
        if (ds.authorizeAccess !== undefined && typeof ds.authorizeAccess !== 'function') {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS_AUTHORIZE',
            path: `${dPath}.authorizeAccess`,
            message: 'authorizeAccess must be a function',
          });
        }
        if (ds.filterAllowedFields !== undefined && typeof ds.filterAllowedFields !== 'function') {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS_FIELD_FILTER',
            path: `${dPath}.filterAllowedFields`,
            message: 'filterAllowedFields must be a function',
          });
        }
        if (ds.filterRowsByPrincipal !== undefined && typeof ds.filterRowsByPrincipal !== 'function') {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS_ROW_FILTER',
            path: `${dPath}.filterRowsByPrincipal`,
            message: 'filterRowsByPrincipal must be a function',
          });
        }
        if (!Array.isArray(ds.fields) || ds.fields.length === 0) {
          issues.push({
            code: 'API_EXT_INVALID_STARTER_DS_FIELDS',
            path: `${dPath}.fields`,
            message: 'dataSourceCatalog.fields must be a non-empty array',
          });
        } else {
          const seenFieldKeys = new Set<string>();
          ds.fields.forEach((field, fIdx) => {
            const fPath = `${dPath}.fields[${fIdx}]`;
            if (!isObjectRecord(field)) {
              issues.push({
                code: 'API_EXT_INVALID_STARTER_FIELD',
                path: fPath,
                message: 'field descriptor must be an object',
              });
              return;
            }
            if (typeof field.key !== 'string' || !COLUMN_IDENT_RE.test(field.key)) {
              issues.push({
                code: 'API_EXT_INVALID_STARTER_FIELD_KEY',
                path: `${fPath}.key`,
                message: `field.key must match ${COLUMN_IDENT_RE.source}`,
              });
            } else if (seenFieldKeys.has(field.key)) {
              issues.push({
                code: 'API_EXT_DUPLICATE_STARTER_FIELD_KEY',
                path: `${fPath}.key`,
                message: `duplicate field key "${field.key}"`,
              });
            } else {
              seenFieldKeys.add(field.key);
            }
            validateBilingualLabel(field.label, `${fPath}.label`, issues, 'API_EXT_STARTER_FIELD');
            if (typeof field.type !== 'string' || !VALID_STARTER_FIELD_TYPES.has(field.type)) {
              issues.push({
                code: 'API_EXT_INVALID_STARTER_FIELD_TYPE',
                path: `${fPath}.type`,
                message:
                  'field.type must be string, number, currency, date, boolean, enum, user, or org_hierarchy',
              });
            }
            if (field.orgSubNodeIgnoreValues !== undefined) {
              if (
                !Array.isArray(field.orgSubNodeIgnoreValues) ||
                field.orgSubNodeIgnoreValues.some((v) => !isNonEmptyString(v))
              ) {
                issues.push({
                  code: 'API_EXT_INVALID_STARTER_FIELD_ORG_IGNORE_VALUES',
                  path: `${fPath}.orgSubNodeIgnoreValues`,
                  message: 'orgSubNodeIgnoreValues must be an array of non-empty strings',
                });
              }
            }
          });
          if (
            isObjectRecord(ds.defaultSort) &&
            isNonEmptyString(ds.defaultSort.field) &&
            !seenFieldKeys.has(ds.defaultSort.field)
          ) {
            issues.push({
              code: 'API_EXT_UNKNOWN_STARTER_DS_SORT_FIELD',
              path: `${dPath}.defaultSort.field`,
              message: `defaultSort.field "${ds.defaultSort.field}" is not declared in fields`,
            });
          }
          if (ds.defaultColumns !== undefined) {
            if (!Array.isArray(ds.defaultColumns) || ds.defaultColumns.some((c) => !isNonEmptyString(c))) {
              issues.push({
                code: 'API_EXT_INVALID_STARTER_DS_DEFAULT_COLUMNS',
                path: `${dPath}.defaultColumns`,
                message: 'defaultColumns must be an array of non-empty strings',
              });
            } else {
              ds.defaultColumns.forEach((col, cIdx) => {
                if (!seenFieldKeys.has(col)) {
                  issues.push({
                    code: 'API_EXT_UNKNOWN_STARTER_DS_DEFAULT_COLUMN',
                    path: `${dPath}.defaultColumns[${cIdx}]`,
                    message: `defaultColumns[${cIdx}] "${col}" is not declared in fields`,
                  });
                }
              });
            }
          }
          if (ds.dateField !== undefined && (!isNonEmptyString(ds.dateField) || !seenFieldKeys.has(ds.dateField))) {
            issues.push({
              code: 'API_EXT_UNKNOWN_STARTER_DS_DATE_FIELD',
              path: `${dPath}.dateField`,
              message: `dateField "${String(ds.dateField)}" is not declared in fields`,
            });
          }
          if (ds.orgField !== undefined && (!isNonEmptyString(ds.orgField) || !seenFieldKeys.has(ds.orgField))) {
            issues.push({
              code: 'API_EXT_UNKNOWN_STARTER_DS_ORG_FIELD',
              path: `${dPath}.orgField`,
              message: `orgField "${String(ds.orgField)}" is not declared in fields`,
            });
          }
        }
      });
    }
  }

  if (ext.metricCatalog !== undefined) {
    if (!Array.isArray(ext.metricCatalog)) {
      issues.push({
        code: 'API_EXT_INVALID_METRIC_CATALOG',
        path: 'metricCatalog',
        message: 'metricCatalog must be an array',
      });
    } else {
      const seenMetrics = new Set<string>();
      ext.metricCatalog.forEach((metric, idx) => {
        const mPath = `metricCatalog[${idx}]`;
        if (!isObjectRecord(metric)) {
          issues.push({
            code: 'API_EXT_INVALID_METRIC',
            path: mPath,
            message: 'metricCatalog entry must be an object',
          });
          return;
        }
        if (typeof metric.key !== 'string' || !IDENTIFIER_RE.test(metric.key)) {
          issues.push({
            code: 'API_EXT_INVALID_METRIC_KEY',
            path: `${mPath}.key`,
            message: `metric key must match ${IDENTIFIER_RE.source}`,
          });
        } else if (seenMetrics.has(metric.key)) {
          issues.push({
            code: 'API_EXT_DUPLICATE_METRIC_KEY',
            path: `${mPath}.key`,
            message: `duplicate metric key "${metric.key}"`,
          });
        } else {
          seenMetrics.add(metric.key);
        }
        validateBilingualLabel(metric.name, `${mPath}.name`, issues, 'API_EXT_METRIC');
        validateBilingualLabel(metric.description, `${mPath}.description`, issues, 'API_EXT_METRIC_DESC');
        if (!isNonEmptyString(metric.formula)) {
          issues.push({
            code: 'API_EXT_INVALID_METRIC_FORMULA',
            path: `${mPath}.formula`,
            message: 'metric.formula must be a non-empty string',
          });
        }
        if (
          !Array.isArray(metric.dataSources) ||
          metric.dataSources.some((dsKey) => !isNonEmptyString(dsKey))
        ) {
          issues.push({
            code: 'API_EXT_INVALID_METRIC_DATA_SOURCES',
            path: `${mPath}.dataSources`,
            message: 'metric.dataSources must be an array of non-empty strings',
          });
        } else if (starterDataSourceKeys.size > 0) {
          metric.dataSources.forEach((dsKey, dsIdx) => {
            if (!starterDataSourceKeys.has(dsKey)) {
              issues.push({
                code: 'API_EXT_UNKNOWN_METRIC_DATA_SOURCE',
                path: `${mPath}.dataSources[${dsIdx}]`,
                message: `metric dataSource "${dsKey}" is not declared in dataSourceCatalog`,
              });
            }
          });
        }
      });
    }
  }

  if (ext.dashboardProviders !== undefined) {
    if (!Array.isArray(ext.dashboardProviders)) {
      issues.push({
        code: 'API_EXT_INVALID_DASHBOARD_PROVIDERS',
        path: 'dashboardProviders',
        message: 'dashboardProviders must be an array',
      });
    } else {
      const seenPages = new Set<string>();
      ext.dashboardProviders.forEach((provider, idx) => {
        const pPath = `dashboardProviders[${idx}]`;
        if (!isObjectRecord(provider)) {
          issues.push({
            code: 'API_EXT_INVALID_DASHBOARD_PROVIDER',
            path: pPath,
            message: 'dashboardProvider entry must be an object',
          });
          return;
        }
        if (!isNonEmptyString(provider.pageId)) {
          issues.push({
            code: 'API_EXT_INVALID_DASHBOARD_PAGE_ID',
            path: `${pPath}.pageId`,
            message: 'dashboardProvider.pageId must be a non-empty string',
          });
        } else if (seenPages.has(provider.pageId)) {
          issues.push({
            code: 'API_EXT_DUPLICATE_DASHBOARD_PAGE_ID',
            path: `${pPath}.pageId`,
            message: `duplicate dashboardProvider pageId "${provider.pageId}"`,
          });
        } else {
          seenPages.add(provider.pageId);
        }
        validateBilingualLabel(provider.title, `${pPath}.title`, issues, 'API_EXT_DASHBOARD');
        if (provider.requiredDataSources !== undefined) {
          if (
            !Array.isArray(provider.requiredDataSources) ||
            provider.requiredDataSources.some((dsKey) => !isNonEmptyString(dsKey))
          ) {
            issues.push({
              code: 'API_EXT_INVALID_DASHBOARD_REQUIRED_DATA_SOURCES',
              path: `${pPath}.requiredDataSources`,
              message: 'dashboardProvider.requiredDataSources must be an array of non-empty strings',
            });
          } else if (starterDataSourceKeys.size > 0) {
            provider.requiredDataSources.forEach((dsKey, dsIdx) => {
              if (!starterDataSourceKeys.has(dsKey)) {
                issues.push({
                  code: 'API_EXT_UNKNOWN_DASHBOARD_DATA_SOURCE',
                  path: `${pPath}.requiredDataSources[${dsIdx}]`,
                  message: `dashboardProvider requiredDataSources "${dsKey}" is not declared in dataSourceCatalog`,
                });
              }
            });
          }
        }
        if (typeof provider.computeSummary !== 'function') {
          issues.push({
            code: 'API_EXT_INVALID_DASHBOARD_COMPUTE',
            path: `${pPath}.computeSummary`,
            message: 'dashboardProvider.computeSummary must be a function',
          });
        }
      });
    }
  }

  if (ext.savedViewsProvider !== undefined) {
    if (
      !isObjectRecord(ext.savedViewsProvider) ||
      typeof ext.savedViewsProvider.listViews !== 'function'
    ) {
      issues.push({
        code: 'API_EXT_INVALID_SAVED_VIEWS_PROVIDER',
        path: 'savedViewsProvider',
        message: 'savedViewsProvider must be an object with a listViews function',
      });
    }
  }

  if (ext.funnelConfigs !== undefined) {
    if (!Array.isArray(ext.funnelConfigs)) {
      issues.push({
        code: 'API_EXT_INVALID_FUNNEL_CONFIGS',
        path: 'funnelConfigs',
        message: 'funnelConfigs must be an array',
      });
    } else {
      const seenIds = new Set<string>();
      ext.funnelConfigs.forEach((cfg, idx) => {
        const cPath = `funnelConfigs[${idx}]`;
        if (!isObjectRecord(cfg)) {
          issues.push({
            code: 'API_EXT_INVALID_FUNNEL_CONFIG',
            path: cPath,
            message: 'funnelConfig entry must be an object',
          });
          return;
        }
        if (!isNonEmptyString(cfg.id)) {
          issues.push({
            code: 'API_EXT_INVALID_FUNNEL_ID',
            path: `${cPath}.id`,
            message: 'funnelConfig.id must be a non-empty string',
          });
        } else if (seenIds.has(cfg.id)) {
          issues.push({
            code: 'API_EXT_DUPLICATE_FUNNEL_ID',
            path: `${cPath}.id`,
            message: `duplicate funnelConfig id "${cfg.id}"`,
          });
        } else {
          seenIds.add(cfg.id);
        }
        validateBilingualLabel(cfg.name, `${cPath}.name`, issues, 'API_EXT_FUNNEL');
        if (!isNonEmptyString(cfg.dataSource)) {
          issues.push({
            code: 'API_EXT_INVALID_FUNNEL_DATA_SOURCE',
            path: `${cPath}.dataSource`,
            message: 'funnelConfig.dataSource must be a non-empty string',
          });
        } else if (starterDataSourceKeys.size > 0 && !starterDataSourceKeys.has(cfg.dataSource)) {
          issues.push({
            code: 'API_EXT_UNKNOWN_FUNNEL_DATA_SOURCE',
            path: `${cPath}.dataSource`,
            message: `funnelConfig.dataSource "${cfg.dataSource}" is not declared in dataSourceCatalog`,
          });
        }
        if (!isNonEmptyString(cfg.stageField)) {
          issues.push({
            code: 'API_EXT_INVALID_FUNNEL_STAGE_FIELD',
            path: `${cPath}.stageField`,
            message: 'funnelConfig.stageField must be a non-empty string',
          });
        }
        if (
          !Array.isArray(cfg.stages) ||
          cfg.stages.length < 2 ||
          cfg.stages.some((s) => !isNonEmptyString(s))
        ) {
          issues.push({
            code: 'API_EXT_INVALID_FUNNEL_STAGES',
            path: `${cPath}.stages`,
            message: 'funnelConfig.stages must be an array of at least 2 non-empty strings',
          });
        }
        if (
          cfg.conversionMode !== undefined &&
          (typeof cfg.conversionMode !== 'string' ||
            !VALID_FUNNEL_CONVERSION_MODES.has(cfg.conversionMode))
        ) {
          issues.push({
            code: 'API_EXT_INVALID_FUNNEL_CONVERSION_MODE',
            path: `${cPath}.conversionMode`,
            message: 'funnelConfig.conversionMode must be "cumulative" or "independent"',
          });
        }
        if (
          cfg.valueAggregation !== undefined &&
          (typeof cfg.valueAggregation !== 'string' ||
            !VALID_FUNNEL_VALUE_AGGS.has(cfg.valueAggregation))
        ) {
          issues.push({
            code: 'API_EXT_INVALID_FUNNEL_VALUE_AGG',
            path: `${cPath}.valueAggregation`,
            message: 'funnelConfig.valueAggregation must be "count", "sum", or "avg"',
          });
        }
      });
    }
  }

  if (ext.agentGuide !== undefined) {
    if (!isPlainObject(ext.agentGuide)) {
      issues.push({
        code: 'API_EXT_INVALID_AGENT_GUIDE',
        path: 'agentGuide',
        message: 'agentGuide must be a plain object when provided',
      });
    } else {
      if (ext.agentGuide.appName !== undefined && !isNonEmptyString(ext.agentGuide.appName)) {
        issues.push({
          code: 'API_EXT_INVALID_AGENT_GUIDE_APP_NAME',
          path: 'agentGuide.appName',
          message: 'agentGuide.appName must be a non-empty string when provided',
        });
      }
      if (
        ext.agentGuide.mcpGuideNotes !== undefined &&
        typeof ext.agentGuide.mcpGuideNotes !== 'string'
      ) {
        issues.push({
          code: 'API_EXT_INVALID_AGENT_GUIDE_NOTES',
          path: 'agentGuide.mcpGuideNotes',
          message: 'agentGuide.mcpGuideNotes must be a string when provided',
        });
      }
      if (ext.agentGuide.docs !== undefined) {
        if (!Array.isArray(ext.agentGuide.docs)) {
          issues.push({
            code: 'API_EXT_INVALID_AGENT_GUIDE_DOCS',
            path: 'agentGuide.docs',
            message: 'agentGuide.docs must be an array when provided',
          });
        } else {
          const seenDocNames = new Set<string>();
          ext.agentGuide.docs.forEach((rawDoc, idx) => {
            const dPath = `agentGuide.docs[${idx}]`;
            if (!isObjectRecord(rawDoc)) {
              issues.push({
                code: 'API_EXT_INVALID_AGENT_GUIDE_DOC',
                path: dPath,
                message: 'agentGuide doc entry must be an object',
              });
              return;
            }
            if (typeof rawDoc.filename !== 'string' || !isValidAgentGuideDocFilename(rawDoc.filename)) {
              issues.push({
                code: 'API_EXT_INVALID_AGENT_GUIDE_FILE_NAME',
                path: `${dPath}.filename`,
                message: 'agentGuide doc filename must match ^[a-z0-9][a-z0-9._-]*\\.md$ without ".."',
              });
            } else if (seenDocNames.has(rawDoc.filename)) {
              issues.push({
                code: 'API_EXT_DUPLICATE_AGENT_GUIDE_DOC',
                path: `${dPath}.filename`,
                message: `duplicate agentGuide doc filename "${rawDoc.filename}"`,
              });
            } else {
              seenDocNames.add(rawDoc.filename);
            }
            if (rawDoc.title !== undefined && !isNonEmptyString(rawDoc.title)) {
              issues.push({
                code: 'API_EXT_INVALID_AGENT_GUIDE_FILE_TITLE',
                path: `${dPath}.title`,
                message: 'agentGuide doc title must be a non-empty string when provided',
              });
            }
            if (typeof rawDoc.render !== 'function') {
              issues.push({
                code: 'API_EXT_INVALID_AGENT_GUIDE_FILE_RENDER',
                path: `${dPath}.render`,
                message: 'agentGuide doc render must be a function',
              });
            }
          });
        }
      }
    }
  }

  if (ext.reportSnapshotProvider !== undefined) {
    if (
      !isPlainObject(ext.reportSnapshotProvider) ||
      typeof ext.reportSnapshotProvider.computeSnapshot !== 'function'
    ) {
      issues.push({
        code: 'API_EXT_INVALID_REPORT_SNAPSHOT_PROVIDER',
        path: 'reportSnapshotProvider',
        message: 'reportSnapshotProvider must be an object with a computeSnapshot function',
      });
    }
  }

  if (ext.registerRoutes !== undefined && typeof ext.registerRoutes !== 'function') {
    issues.push({
      code: 'API_EXT_INVALID_REGISTER_ROUTES',
      path: 'registerRoutes',
      message: 'registerRoutes, when provided, must be a function',
    });
  }

  if (manifest !== undefined) {
    if (ext.domainId !== manifest.domainId) {
      issues.push({
        code: 'API_EXT_MANIFEST_DOMAIN_MISMATCH',
        path: 'domainId',
        message: `ext.domainId "${String(ext.domainId)}" does not match manifest.domainId "${manifest.domainId}"`,
      });
    }
    const manifestSlices = new Set(manifest.slices ?? []);
    for (const sliceName of manifestSlices) {
      if (!sliceNames.has(sliceName)) {
        issues.push({
          code: 'API_EXT_MANIFEST_MISSING_SLICE',
          path: 'slices',
          message: `manifest slice "${sliceName}" is missing from ext.slices`,
        });
      }
    }
    for (const sliceName of sliceNames) {
      if (!manifestSlices.has(sliceName)) {
        issues.push({
          code: 'API_EXT_UNDECLARED_SLICE',
          path: 'slices',
          message: `ext slice "${sliceName}" is missing from manifest.slices`,
        });
      }
    }
  }

  return { ok: issues.length === 0, issues };
}

export const validateDomainPlugin = validateBiDomainPlugin;

export function assertValidDomainManifest(manifest: unknown): DomainManifestSpec {
  const result = validateDomainManifest(manifest);
  if (!result.ok) {
    throw new Error(formatIssues('Domain manifest', result.issues));
  }
  return manifest as DomainManifestSpec;
}

export function assertValidBiDomainPlugin(
  plugin: unknown,
  manifest?: DomainManifestSpec,
): BiDomainPlugin {
  const result = validateBiDomainPlugin(plugin, manifest);
  if (!result.ok) {
    throw new Error(formatIssues('BiDomainPlugin', result.issues));
  }
  return plugin as BiDomainPlugin;
}

export function assertValidDomainPlugin(
  plugin: unknown,
  manifest?: DomainManifestSpec,
): CoreAppDomainPlugin {
  return assertValidBiDomainPlugin(plugin, manifest);
}

export function assertValidApiDomainExtension(
  ext: unknown,
  manifest?: DomainManifestSpec,
): ApiDomainExtension {
  const result = validateApiDomainExtension(ext, manifest);
  if (!result.ok) {
    throw new Error(formatIssues('ApiDomainExtension', result.issues));
  }
  return ext as ApiDomainExtension;
}
