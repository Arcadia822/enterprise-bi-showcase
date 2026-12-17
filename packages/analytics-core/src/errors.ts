export type AnalyticsErrorCode =
  | 'ENGINE_INIT_FAILED'
  | 'ENGINE_TERMINATED'
  | 'INTEGRITY_MISMATCH'
  | 'INVALID_QUERY'
  | 'QUERY_ABORTED'
  | 'CACHE_UNAVAILABLE'
  | 'SLICE_FETCH_FAILED'
  | 'POLICY_REVISION_STALE';

export class AnalyticsEngineError extends Error {
  readonly code: AnalyticsErrorCode;
  override readonly cause?: unknown;

  constructor(code: AnalyticsErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'AnalyticsEngineError';
    this.code = code;
    this.cause = cause;
  }
}
