export function resolveAiFeaturesEnabled(rawValue?: unknown): boolean {
  if (rawValue === 'false' || rawValue === false) {
    return false;
  }
  return true;
}

export const AI_FEATURES_ENABLED: boolean = resolveAiFeaturesEnabled(
  (import.meta as { env?: Record<string, unknown> }).env?.VITE_ENABLE_AI_FEATURES,
);

/**
 * CBI-123 (Product Adjustment #265):
 * NovaPulse BI "报告报表" (/reports) and scheduled report generation/push are offlined/paused.
 * Platform-level @local-bi/app-shell ReportsPage and platform-core report engine remain intact for other domains.
 */
export const NOVAPULSE_REPORTS_ENABLED = false as const;
export const NOVAPULSE_SCHEDULED_REPORTS_ENABLED = false as const;
