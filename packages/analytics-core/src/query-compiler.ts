import type { ColumnWhitelist, CompiledDuckDbWhere } from '@local-bi/contracts';
import { AnalyticsEngineError } from './errors.ts';

export type DuckDbColumnType = 'VARCHAR' | 'BOOLEAN' | 'DATE' | 'DOUBLE';

const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const ALLOWED_DUCKDB_TYPES = new Set<string>(['VARCHAR', 'BOOLEAN', 'DATE', 'DOUBLE']);
const DEFAULT_MAX_TOKENS = 64;
const DEFAULT_MAX_INPUT_LENGTH = 2048;
const MAX_ANALYTICS_LIMIT = 50000;
const ALLOWED_AGG_FNS = new Set<string>(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']);

export interface CompileSearchDslOptions {
  readonly targetKind: string;
  readonly columnWhitelists: ColumnWhitelist;
  readonly fieldAliases?: Record<string, string>;
  readonly searchDocColumn?: string;
  readonly strictAliases?: boolean;
  readonly maxTokens?: number;
  readonly maxInputLength?: number;
}

export interface NormalizedDuckDbQuery {
  readonly sql: string;
  readonly params: readonly unknown[];
}

export type AnalyticsAggFn = 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';

export interface AnalyticsSelectColumn {
  readonly column: string;
  readonly alias?: string;
}

export interface AnalyticsAggregation {
  readonly fn: AnalyticsAggFn;
  readonly column: string | '*';
  readonly alias: string;
}

export interface AnalyticsOrderBy {
  readonly column: string;
  readonly direction?: 'ASC' | 'DESC';
}

export interface AnalyticsQuerySpec {
  readonly viewName: string;
  readonly targetKind: string;
  readonly select?: readonly (string | AnalyticsSelectColumn)[];
  readonly aggregations?: readonly AnalyticsAggregation[];
  readonly where?: CompiledDuckDbWhere;
  readonly groupBy?: readonly string[];
  readonly orderBy?: readonly AnalyticsOrderBy[];
  readonly limit?: number;
  readonly offset?: number;
}

export interface CompiledAnalyticsQuery {
  readonly allowed: boolean;
  readonly sql: string;
  readonly params: readonly unknown[];
}

interface WhitelistColumnSpec {
  readonly col: string;
  readonly duckdbType: DuckDbColumnType;
}

interface ParsedSearchToken {
  readonly negated: boolean;
  readonly rawText: string;
  readonly alias?: string;
  readonly value: string;
  readonly valueQuoted: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertSafeIdentifier(value: unknown, label: string): string {
  if (typeof value !== 'string' || !IDENTIFIER_PATTERN.test(value)) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Unsafe ${label} identifier "${String(value)}"`);
  }
  return value;
}

function resolveTargetWhitelist(
  targetKind: string,
  columnWhitelists: ColumnWhitelist,
): Record<string, WhitelistColumnSpec> {
  if (
    typeof targetKind !== 'string' ||
    targetKind.length === 0 ||
    !isPlainRecord(columnWhitelists) ||
    !Object.hasOwn(columnWhitelists, targetKind)
  ) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Unknown targetKind "${String(targetKind)}"`);
  }
  const rawWhitelist = columnWhitelists[targetKind];
  if (!isPlainRecord(rawWhitelist)) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Invalid whitelist for targetKind "${targetKind}"`);
  }

  const validated: Record<string, WhitelistColumnSpec> = {};
  for (const key of Object.keys(rawWhitelist)) {
    const entry = rawWhitelist[key];
    if (!isPlainRecord(entry)) {
      throw new AnalyticsEngineError('INVALID_QUERY', `Invalid whitelist entry "${key}"`);
    }
    const col = assertSafeIdentifier(entry.col, `whitelist column (${key})`);
    if (typeof entry.duckdbType !== 'string' || !ALLOWED_DUCKDB_TYPES.has(entry.duckdbType)) {
      throw new AnalyticsEngineError(
        'INVALID_QUERY',
        `Unsupported DuckDB type "${String(entry.duckdbType)}" for "${key}"`,
      );
    }
    validated[key] = { col, duckdbType: entry.duckdbType as DuckDbColumnType };
  }
  return validated;
}

function findColumnSpec(
  whitelist: Record<string, WhitelistColumnSpec>,
  columnOrKey: string,
): WhitelistColumnSpec | null {
  if (Object.hasOwn(whitelist, columnOrKey)) {
    return whitelist[columnOrKey]!;
  }
  for (const key of Object.keys(whitelist)) {
    if (whitelist[key]!.col === columnOrKey) {
      return whitelist[key]!;
    }
  }
  return null;
}

function parseValidDateString(raw: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Invalid DATE literal "${raw}", expected YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Invalid calendar DATE literal "${raw}"`);
  }
  return raw;
}

function parseTypedScalar(raw: string, duckdbType: DuckDbColumnType): string | number | boolean {
  if (duckdbType === 'VARCHAR') {
    if (raw.length === 0) {
      throw new AnalyticsEngineError('INVALID_QUERY', 'Empty VARCHAR filter value');
    }
    return raw;
  }

  if (duckdbType === 'BOOLEAN') {
    const lowered = raw.toLowerCase();
    if (lowered === 'true') {
      return true;
    }
    if (lowered === 'false') {
      return false;
    }
    throw new AnalyticsEngineError('INVALID_QUERY', `Invalid BOOLEAN literal "${raw}"`);
  }

  if (duckdbType === 'DATE') {
    return parseValidDateString(raw);
  }

  if (duckdbType === 'DOUBLE') {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
      throw new AnalyticsEngineError('INVALID_QUERY', `Invalid DOUBLE literal "${raw}"`);
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      throw new AnalyticsEngineError('INVALID_QUERY', `Non-finite DOUBLE literal "${raw}"`);
    }
    return parsed;
  }

  throw new AnalyticsEngineError('INVALID_QUERY', `Unsupported DuckDB type "${String(duckdbType)}"`);
}

function escapeLikePattern(term: string): string {
  return term.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function tokenizeSearchQuery(raw: string, maxTokens: number): ParsedSearchToken[] {
  const tokens: ParsedSearchToken[] = [];
  let i = 0;
  const len = raw.length;

  const pushToken = (token: ParsedSearchToken): void => {
    tokens.push(token);
    if (tokens.length > maxTokens) {
      throw new AnalyticsEngineError(
        'INVALID_QUERY',
        `Search query exceeds maximum token limit (${maxTokens})`,
      );
    }
  };

  const readQuoted = (startIndex: number): { readonly content: string; readonly nextIndex: number } => {
    let content = '';
    let idx = startIndex + 1;
    while (idx < len) {
      const ch = raw[idx]!;
      if (ch === '\\' && idx + 1 < len && (raw[idx + 1] === '"' || raw[idx + 1] === '\\')) {
        content += raw[idx + 1]!;
        idx += 2;
        continue;
      }
      if (ch === '"') {
        return { content, nextIndex: idx + 1 };
      }
      content += ch;
      idx += 1;
    }
    throw new AnalyticsEngineError('INVALID_QUERY', 'Unterminated quoted phrase in search query');
  };

  while (i < len) {
    while (i < len && /\s/.test(raw[i]!)) {
      i += 1;
    }
    if (i >= len) {
      break;
    }

    let negated = false;
    if (raw[i] === '-' && i + 1 < len && !/\s/.test(raw[i + 1]!)) {
      negated = true;
      i += 1;
    }

    if (raw[i] === '"') {
      const { content, nextIndex } = readQuoted(i);
      if (content.length === 0) {
        throw new AnalyticsEngineError('INVALID_QUERY', 'Empty quoted phrase in search query');
      }
      if (nextIndex < len && !/\s/.test(raw[nextIndex]!)) {
        throw new AnalyticsEngineError('INVALID_QUERY', 'Unexpected characters after closing quote');
      }
      i = nextIndex;
      pushToken({
        negated,
        rawText: content,
        value: content,
        valueQuoted: true,
      });
      continue;
    }

    let word = '';
    let alias: string | undefined;
    let value = '';
    let valueQuoted = false;
    let colonSeen = false;

    while (i < len && !/\s/.test(raw[i]!)) {
      const ch = raw[i]!;
      if (ch === ':' && !colonSeen && word.length > 0) {
        colonSeen = true;
        alias = word;
        word += ch;
        i += 1;
        if (i < len && raw[i] === '"') {
          const { content, nextIndex } = readQuoted(i);
          if (content.length === 0) {
            throw new AnalyticsEngineError('INVALID_QUERY', `Empty quoted value for alias "${alias}"`);
          }
          if (nextIndex < len && !/\s/.test(raw[nextIndex]!)) {
            throw new AnalyticsEngineError('INVALID_QUERY', 'Unexpected characters after closing quote');
          }
          value = content;
          valueQuoted = true;
          word += content;
          i = nextIndex;
          break;
        }
        continue;
      }
      if (ch === '"') {
        throw new AnalyticsEngineError('INVALID_QUERY', 'Unexpected quote inside unquoted search token');
      }
      word += ch;
      if (colonSeen) {
        value += ch;
      }
      i += 1;
    }

    if (colonSeen && alias !== undefined && value.length > 0) {
      pushToken({
        negated,
        rawText: word,
        alias,
        value,
        valueQuoted,
      });
    } else {
      pushToken({
        negated,
        rawText: word,
        value: word,
        valueQuoted: false,
      });
    }
  }

  return tokens;
}

export function compileSearchDslToDuckDbWhere(
  raw: string,
  options: CompileSearchDslOptions,
): CompiledDuckDbWhere {
  if (typeof raw !== 'string') {
    throw new AnalyticsEngineError('INVALID_QUERY', 'Search query must be a string');
  }
  if (!isPlainRecord(options)) {
    throw new AnalyticsEngineError('INVALID_QUERY', 'Search compiler options must be an object');
  }

  const maxInputLength = options.maxInputLength ?? DEFAULT_MAX_INPUT_LENGTH;
  const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
  if (!Number.isInteger(maxInputLength) || maxInputLength <= 0) {
    throw new AnalyticsEngineError('INVALID_QUERY', 'maxInputLength must be a positive integer');
  }
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
    throw new AnalyticsEngineError('INVALID_QUERY', 'maxTokens must be a positive integer');
  }
  if (raw.length > maxInputLength) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      `Search query exceeds maximum input length (${maxInputLength})`,
    );
  }

  const whitelist = resolveTargetWhitelist(options.targetKind, options.columnWhitelists);
  const searchDocColumn = assertSafeIdentifier(options.searchDocColumn ?? '_search_doc', 'searchDocColumn');
  const fieldAliases = options.fieldAliases ?? {};
  const strictAliases = options.strictAliases === true;

  const tokens = tokenizeSearchQuery(raw.trim(), maxTokens);
  if (tokens.length === 0) {
    return { allowed: true, sql: '1 = 1', params: [] };
  }

  const params: unknown[] = [];
  const clauses: string[] = [];

  const bindParam = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  const pushSearchDocPredicate = (term: string, negated: boolean): void => {
    const pattern = `%${escapeLikePattern(term)}%`;
    const placeholder = bindParam(pattern);
    if (negated) {
      clauses.push(`(${searchDocColumn} IS NULL OR ${searchDocColumn} NOT ILIKE ${placeholder} ESCAPE '\\')`);
    } else {
      clauses.push(`${searchDocColumn} ILIKE ${placeholder} ESCAPE '\\'`);
    }
  };

  for (const token of tokens) {
    if (token.alias === undefined) {
      pushSearchDocPredicate(token.value, token.negated);
      continue;
    }

    const mappedField =
      (Object.hasOwn(fieldAliases, token.alias) ? fieldAliases[token.alias] : undefined) ??
      (Object.hasOwn(fieldAliases, token.alias.toLowerCase())
        ? fieldAliases[token.alias.toLowerCase()]
        : undefined);

    const colSpec = mappedField !== undefined ? findColumnSpec(whitelist, mappedField) : null;
    if (!colSpec) {
      if (strictAliases) {
        throw new AnalyticsEngineError(
          'INVALID_QUERY',
          `Unknown or unwhitelisted search alias "${token.alias}"`,
        );
      }
      pushSearchDocPredicate(token.rawText, token.negated);
      continue;
    }

    const col = colSpec.col;
    const rawVal = token.value;

    if (token.valueQuoted) {
      const scalar = parseTypedScalar(rawVal, colSpec.duckdbType);
      const placeholder = bindParam(scalar);
      if (token.negated) {
        clauses.push(`(${col} IS NULL OR ${col} <> ${placeholder})`);
      } else {
        clauses.push(`${col} = ${placeholder}`);
      }
      continue;
    }

    const opMatch = /^(>=|<=|!=|>|<)(.+)$/.exec(rawVal);
    if (opMatch) {
      const op = opMatch[1]!;
      const operandRaw = opMatch[2]!;
      if (colSpec.duckdbType === 'BOOLEAN' && op !== '!=') {
        throw new AnalyticsEngineError(
          'INVALID_QUERY',
          `Operator "${op}" is not supported for BOOLEAN column "${col}"`,
        );
      }
      const scalar = parseTypedScalar(operandRaw, colSpec.duckdbType);
      const sqlOp = op === '!=' ? '<>' : op;
      const placeholder = bindParam(scalar);
      if (token.negated) {
        clauses.push(`(${col} IS NULL OR NOT (${col} ${sqlOp} ${placeholder}))`);
      } else {
        clauses.push(`${col} ${sqlOp} ${placeholder}`);
      }
      continue;
    }

    if (/^(>=|<=|!=|>|<)$/.test(rawVal)) {
      throw new AnalyticsEngineError('INVALID_QUERY', `Missing value after operator "${rawVal}"`);
    }

    if (rawVal.includes('..')) {
      if (colSpec.duckdbType !== 'DOUBLE' && colSpec.duckdbType !== 'DATE') {
        throw new AnalyticsEngineError(
          'INVALID_QUERY',
          `Range filter is only supported on DOUBLE or DATE columns, got ${colSpec.duckdbType}`,
        );
      }
      const parts = rawVal.split('..');
      if (parts.length !== 2 || parts[0]!.length === 0 || parts[1]!.length === 0) {
        throw new AnalyticsEngineError('INVALID_QUERY', `Malformed range filter "${rawVal}"`);
      }
      const startVal = parseTypedScalar(parts[0]!, colSpec.duckdbType);
      const endVal = parseTypedScalar(parts[1]!, colSpec.duckdbType);
      if (startVal > endVal) {
        throw new AnalyticsEngineError(
          'INVALID_QUERY',
          `Range start "${parts[0]}" exceeds range end "${parts[1]}"`,
        );
      }
      const pStart = bindParam(startVal);
      const pEnd = bindParam(endVal);
      if (token.negated) {
        clauses.push(`(${col} IS NULL OR ${col} < ${pStart} OR ${col} > ${pEnd})`);
      } else {
        clauses.push(`(${col} >= ${pStart} AND ${col} <= ${pEnd})`);
      }
      continue;
    }

    if (rawVal.includes(',')) {
      const itemsRaw = rawVal.split(',');
      if (itemsRaw.some((item) => item.length === 0)) {
        throw new AnalyticsEngineError('INVALID_QUERY', `Malformed list filter "${rawVal}"`);
      }
      const parsedItems = itemsRaw.map((item) => parseTypedScalar(item, colSpec.duckdbType));
      const placeholder = bindParam(parsedItems);
      const listExpr = `list_contains(${placeholder}::${colSpec.duckdbType}[], ${col})`;
      if (token.negated) {
        clauses.push(`(${col} IS NULL OR NOT ${listExpr})`);
      } else {
        clauses.push(listExpr);
      }
      continue;
    }

    const scalar = parseTypedScalar(rawVal, colSpec.duckdbType);
    const placeholder = bindParam(scalar);
    if (token.negated) {
      clauses.push(`(${col} IS NULL OR ${col} <> ${placeholder})`);
    } else {
      clauses.push(`${col} = ${placeholder}`);
    }
  }

  return {
    allowed: true,
    sql: clauses.join(' AND '),
    params,
  };
}

function assertValidCompiledWhere(where: CompiledDuckDbWhere, label: string): void {
  if (
    !isPlainRecord(where) ||
    typeof where.allowed !== 'boolean' ||
    typeof where.sql !== 'string' ||
    where.sql.trim().length === 0 ||
    !Array.isArray(where.params)
  ) {
    throw new AnalyticsEngineError('INVALID_QUERY', `Invalid CompiledDuckDbWhere (${label})`);
  }

  validateSqlPlaceholders(where.sql, where.params.length, label);
}

const PLACEHOLDER_INDEX_PATTERN = /^\$(\d+)(?!\d)/;

function validateSqlPlaceholders(sql: string, paramCount: number, label: string): void {
  let i = 0;
  let inSingleQuote = false;
  while (i < sql.length) {
    const ch = sql[i]!;
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        i += 2;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      i += 1;
      continue;
    }
    if (!inSingleQuote && ch === '$') {
      const match = PLACEHOLDER_INDEX_PATTERN.exec(sql.slice(i));
      if (match) {
        const index = Number(match[1]);
        if (!Number.isInteger(index) || index < 1 || index > paramCount) {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `Out-of-bounds parameter placeholder "$${match[1]}" in ${label}`,
          );
        }
        i += match[0].length;
        continue;
      }
    }
    i += 1;
  }
}

function reindexSqlPlaceholders(sql: string, offset: number): string {
  let out = '';
  let i = 0;
  let inSingleQuote = false;
  while (i < sql.length) {
    const ch = sql[i]!;
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i += 2;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      i += 1;
      continue;
    }
    if (!inSingleQuote && ch === '$') {
      const match = PLACEHOLDER_INDEX_PATTERN.exec(sql.slice(i));
      if (match) {
        const index = Number(match[1]);
        out += `$${index + offset}`;
        i += match[0].length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function intersectCompiledDuckDbWhere(
  primary: CompiledDuckDbWhere,
  secondary: CompiledDuckDbWhere,
): CompiledDuckDbWhere {
  assertValidCompiledWhere(primary, 'primary');
  assertValidCompiledWhere(secondary, 'secondary');

  const primaryTrimmed = primary.sql.trim();
  const secondaryTrimmed = secondary.sql.trim();

  if (
    !primary.allowed ||
    !secondary.allowed ||
    primaryTrimmed === '1 = 0' ||
    secondaryTrimmed === '1 = 0'
  ) {
    return { allowed: false, sql: '1 = 0', params: [] };
  }

  if (primaryTrimmed === '1 = 1' && primary.params.length === 0) {
    return { allowed: true, sql: secondary.sql, params: [...secondary.params] };
  }
  if (secondaryTrimmed === '1 = 1' && secondary.params.length === 0) {
    return { allowed: true, sql: primary.sql, params: [...primary.params] };
  }

  const reindexedSecondary = reindexSqlPlaceholders(secondary.sql, primary.params.length);

  return {
    allowed: true,
    sql: `(${primary.sql}) AND (${reindexedSecondary})`,
    params: [...primary.params, ...secondary.params],
  };
}

const PLACEHOLDER_WITH_ARRAY_CAST_PATTERN = /^\$(\d+)(?!\d)(?:::(VARCHAR|BOOLEAN|DATE|DOUBLE)\[\])?/i;

export function normalizeDuckDbListParams(
  sql: string,
  params: readonly unknown[],
): NormalizedDuckDbQuery {
  if (typeof sql !== 'string') {
    throw new AnalyticsEngineError('INVALID_QUERY', 'SQL must be a string');
  }
  if (!Array.isArray(params)) {
    throw new AnalyticsEngineError('INVALID_QUERY', 'Params must be an array');
  }

  const outParams: unknown[] = [];
  const scalarSlotMap = new Map<number, number>();
  const arrayExprMap = new Map<string, string>();

  let outSql = '';
  let i = 0;
  let inSingleQuote = false;

  while (i < sql.length) {
    const ch = sql[i]!;
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        outSql += "''";
        i += 2;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      outSql += ch;
      i += 1;
      continue;
    }

    if (!inSingleQuote && ch === '$') {
      const match = PLACEHOLDER_WITH_ARRAY_CAST_PATTERN.exec(sql.slice(i));
      if (match) {
        const origIdx = Number(match[1]);
        const rawCast = match[2];
        const castType = rawCast ? (rawCast.toUpperCase() as DuckDbColumnType) : undefined;

        if (!Number.isInteger(origIdx) || origIdx < 1 || origIdx > params.length) {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `Out-of-bounds parameter placeholder "$${match[1]}"`,
          );
        }

        const value = params[origIdx - 1];
        if (Array.isArray(value)) {
          if (value.length === 0) {
            outSql += `[]::${castType ?? 'VARCHAR'}[]`;
          } else {
            const cacheKey = `${origIdx}:${castType ?? ''}`;
            const cachedExpr = arrayExprMap.get(cacheKey);
            if (cachedExpr) {
              outSql += cachedExpr;
            } else {
              const itemPlaceholders: string[] = [];
              for (const elem of value) {
                if (Array.isArray(elem)) {
                  throw new AnalyticsEngineError(
                    'INVALID_QUERY',
                    `Nested array parameter at "$${origIdx}" is not supported`,
                  );
                }
                outParams.push(elem);
                const newIdx = outParams.length;
                itemPlaceholders.push(castType ? `$${newIdx}::${castType}` : `$${newIdx}`);
              }
              const listExpr = `list_value(${itemPlaceholders.join(', ')})`;
              arrayExprMap.set(cacheKey, listExpr);
              outSql += listExpr;
            }
          }
        } else {
          let newIdx = scalarSlotMap.get(origIdx);
          if (newIdx === undefined) {
            outParams.push(value);
            newIdx = outParams.length;
            scalarSlotMap.set(origIdx, newIdx);
          }
          outSql += castType ? `$${newIdx}::${castType}[]` : `$${newIdx}`;
        }

        i += match[0].length;
        continue;
      }
    }

    outSql += ch;
    i += 1;
  }

  return {
    sql: outSql,
    params: outParams,
  };
}

export function compileAnalyticsQuery(
  spec: AnalyticsQuerySpec,
  columnWhitelists: ColumnWhitelist,
  allowedViews: ReadonlySet<string> | readonly string[],
): CompiledAnalyticsQuery {
  if (!isPlainRecord(spec)) {
    throw new AnalyticsEngineError('INVALID_QUERY', 'Analytics query spec must be an object');
  }

  const allowedViewSet =
    allowedViews instanceof Set ? allowedViews : new Set(Array.isArray(allowedViews) ? allowedViews : []);
  const viewName = assertSafeIdentifier(spec.viewName, 'viewName');
  if (!allowedViewSet.has(viewName)) {
    throw new AnalyticsEngineError('INVALID_QUERY', `View "${viewName}" is not in allowedViews`);
  }

  const whitelist = resolveTargetWhitelist(spec.targetKind, columnWhitelists);
  const selectParts: string[] = [];
  const definedAliases = new Set<string>();

  if (spec.select !== undefined) {
    if (!Array.isArray(spec.select)) {
      throw new AnalyticsEngineError('INVALID_QUERY', 'select must be an array');
    }
    for (const item of spec.select) {
      if (typeof item === 'string') {
        const colSpec = findColumnSpec(whitelist, item);
        if (!colSpec) {
          throw new AnalyticsEngineError('INVALID_QUERY', `Column "${item}" is not in whitelist`);
        }
        selectParts.push(`"${colSpec.col}"`);
      } else if (isPlainRecord(item)) {
        if (typeof item.column !== 'string') {
          throw new AnalyticsEngineError('INVALID_QUERY', 'Select column name must be a string');
        }
        const colSpec = findColumnSpec(whitelist, item.column);
        if (!colSpec) {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `Column "${item.column}" is not in whitelist`,
          );
        }
        if (item.alias !== undefined) {
          const alias = assertSafeIdentifier(item.alias, 'select alias');
          definedAliases.add(alias);
          selectParts.push(`"${colSpec.col}" AS "${alias}"`);
        } else {
          selectParts.push(`"${colSpec.col}"`);
        }
      } else {
        throw new AnalyticsEngineError('INVALID_QUERY', 'Invalid select column specification');
      }
    }
  }

  if (spec.aggregations !== undefined) {
    if (!Array.isArray(spec.aggregations)) {
      throw new AnalyticsEngineError('INVALID_QUERY', 'aggregations must be an array');
    }
    for (const agg of spec.aggregations) {
      if (!isPlainRecord(agg)) {
        throw new AnalyticsEngineError('INVALID_QUERY', 'Invalid aggregation specification');
      }
      if (typeof agg.fn !== 'string' || !ALLOWED_AGG_FNS.has(agg.fn)) {
        throw new AnalyticsEngineError(
          'INVALID_QUERY',
          `Unsupported aggregation function "${String(agg.fn)}"`,
        );
      }
      const alias = assertSafeIdentifier(agg.alias, 'aggregation alias');
      definedAliases.add(alias);

      if (agg.column === '*') {
        if (agg.fn !== 'COUNT') {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `Wildcard "*" is only supported with COUNT, got ${agg.fn}`,
          );
        }
        selectParts.push(`COUNT(*) AS "${alias}"`);
      } else {
        if (typeof agg.column !== 'string') {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            'Aggregation column name must be a string',
          );
        }
        const colSpec = findColumnSpec(whitelist, agg.column);
        if (!colSpec) {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `Aggregation column "${agg.column}" is not in whitelist`,
          );
        }
        selectParts.push(`${agg.fn}("${colSpec.col}") AS "${alias}"`);
      }
    }
  }

  if (selectParts.length === 0) {
    throw new AnalyticsEngineError(
      'INVALID_QUERY',
      'Analytics query must specify at least one select column or aggregation',
    );
  }

  const selectClause = selectParts.join(', ');

  if (spec.where !== undefined) {
    assertValidCompiledWhere(spec.where, 'where');
    if (!spec.where.allowed || spec.where.sql.trim() === '1 = 0') {
      return {
        allowed: false,
        sql: `SELECT ${selectClause} FROM "${viewName}" WHERE 1 = 0`,
        params: [],
      };
    }
  }

  const sqlClauses: string[] = [`SELECT ${selectClause} FROM "${viewName}"`];
  let params: readonly unknown[] = [];

  if (spec.where !== undefined) {
    const trimmedWhere = spec.where.sql.trim();
    if (!(trimmedWhere === '1 = 1' && spec.where.params.length === 0)) {
      sqlClauses.push(`WHERE ${spec.where.sql}`);
      params = [...spec.where.params];
    }
  }

  if (spec.groupBy !== undefined) {
    if (!Array.isArray(spec.groupBy)) {
      throw new AnalyticsEngineError('INVALID_QUERY', 'groupBy must be an array');
    }
    if (spec.groupBy.length > 0) {
      const groupCols = spec.groupBy.map((rawCol) => {
        const colSpec = findColumnSpec(whitelist, rawCol);
        if (!colSpec) {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `GROUP BY column "${String(rawCol)}" is not in whitelist`,
          );
        }
        return `"${colSpec.col}"`;
      });
      sqlClauses.push(`GROUP BY ${groupCols.join(', ')}`);
    }
  }

  if (spec.orderBy !== undefined) {
    if (!Array.isArray(spec.orderBy)) {
      throw new AnalyticsEngineError('INVALID_QUERY', 'orderBy must be an array');
    }
    if (spec.orderBy.length > 0) {
      const orderTerms = spec.orderBy.map((item) => {
        if (!isPlainRecord(item)) {
          throw new AnalyticsEngineError('INVALID_QUERY', 'Invalid orderBy entry');
        }
        const rawCol = assertSafeIdentifier(item.column, 'orderBy column');
        const colSpec = findColumnSpec(whitelist, rawCol);
        if (!colSpec && !definedAliases.has(rawCol)) {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `ORDER BY column "${rawCol}" is not in whitelist or defined aliases`,
          );
        }
        const targetCol = colSpec ? colSpec.col : rawCol;
        const rawDir = item.direction === undefined ? 'ASC' : String(item.direction).toUpperCase();
        if (rawDir !== 'ASC' && rawDir !== 'DESC') {
          throw new AnalyticsEngineError(
            'INVALID_QUERY',
            `Invalid ORDER BY direction "${String(item.direction)}"`,
          );
        }
        return `"${targetCol}" ${rawDir}`;
      });
      sqlClauses.push(`ORDER BY ${orderTerms.join(', ')}`);
    }
  }

  if (spec.limit !== undefined) {
    if (typeof spec.limit !== 'number' || !Number.isInteger(spec.limit) || spec.limit < 0) {
      throw new AnalyticsEngineError(
        'INVALID_QUERY',
        `Invalid LIMIT "${String(spec.limit)}": expected non-negative integer`,
      );
    }
    const cappedLimit = Math.min(spec.limit, MAX_ANALYTICS_LIMIT);
    sqlClauses.push(`LIMIT ${cappedLimit}`);
  }

  if (spec.offset !== undefined) {
    if (typeof spec.offset !== 'number' || !Number.isInteger(spec.offset) || spec.offset < 0) {
      throw new AnalyticsEngineError(
        'INVALID_QUERY',
        `Invalid OFFSET "${String(spec.offset)}": expected non-negative integer`,
      );
    }
    sqlClauses.push(`OFFSET ${spec.offset}`);
  }

  return {
    allowed: true,
    sql: sqlClauses.join(' '),
    params,
  };
}
