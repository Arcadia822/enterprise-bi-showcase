import type { ErrorCode } from './errors.ts';

export type DcdnRouteClass = 'immutable_static' | 'signed_slice' | 'dynamic_api' | 'app_shell';

export type DcdnSlicePathStyle = 'version_prefix' | 'domain_first';

export type DcdnOriginPool = 'edge_static' | 'edge_slice_object' | 'origin_api';

export interface DcdnCacheHeaderPolicy {
  readonly cacheControl: string;
  readonly vary: readonly string[];
  readonly stripRequestCookies: boolean;
  readonly stripRequestAuthorization: boolean;
  readonly stripResponseSetCookie: boolean;
  readonly ignoreQueryForCacheKey: boolean;
  readonly requireEdgeSignature: boolean;
}

export interface DcdnPathRule {
  readonly id: string;
  readonly routeClass: DcdnRouteClass;
  readonly pathPrefixes: readonly string[];
  readonly methods: readonly string[];
  readonly originPool: DcdnOriginPool;
  readonly headerPolicy: DcdnCacheHeaderPolicy;
}

export interface DcdnRoutingPolicySpec {
  readonly schemaVersion: 1;
  readonly signatureMaxTtlSeconds: number;
  readonly defaultSlicePathStyle: DcdnSlicePathStyle;
  readonly rules: readonly DcdnPathRule[];
}

export interface ParsedEdgeSlicePath {
  readonly pathStyle: DcdnSlicePathStyle;
  readonly domainId: string;
  readonly dataVersion: string;
  readonly artifactPath: string;
  readonly canonicalPath: string;
}

export interface DcdnRouteMatchResult {
  readonly allowed: boolean;
  readonly statusCode: number;
  readonly code?: ErrorCode;
  readonly message?: string;
  readonly routeClass: DcdnRouteClass;
  readonly ruleId: string;
  readonly originPool: DcdnOriginPool;
  readonly canonicalCacheKey?: string;
  readonly parsedSlicePath?: ParsedEdgeSlicePath;
  readonly forwardedHeaders: Record<string, string>;
  readonly responseCacheControl: string;
  readonly stripResponseSetCookie: boolean;
}

export interface EdgeSignatureVerificationMetric {
  readonly timestampMs: number;
  readonly method: string;
  readonly pathStyle: DcdnSlicePathStyle | 'unknown';
  readonly domainId: string | null;
  readonly dataVersion: string | null;
  readonly artifactPath: string | null;
  readonly outcome: 'allow' | 'deny';
  readonly code?: ErrorCode;
  readonly reason?: string;
  readonly cachePolicy?: 'edge-immutable' | 'bypass-private';
}

export interface EdgeSignatureMetricsSnapshot {
  readonly totalRequests: number;
  readonly allowedRequests: number;
  readonly deniedRequests: number;
  readonly deniedByCode: Readonly<Record<string, number>>;
  readonly deniedByReason: Readonly<Record<string, number>>;
  readonly byPathStyle: Readonly<Record<string, number>>;
  readonly recentEvents: readonly EdgeSignatureVerificationMetric[];
}

export type SliceWarmupTier = 1 | 2 | 3;

export interface DomainWarmupSliceSpec {
  readonly slice: string;
  readonly tier: SliceWarmupTier;
  readonly priority: number;
  readonly artifact?: string;
  readonly edgeCacheable?: boolean;
  readonly formats?: readonly ('parquet' | 'json')[];
}

export interface DomainWarmupManifestSpec {
  readonly schemaVersion: 1;
  readonly defaultConcurrency?: number;
  readonly defaultRetryAttempts?: number;
  readonly tiers: readonly DomainWarmupSliceSpec[];
}
