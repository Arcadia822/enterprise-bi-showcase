export { optimizeFeishuAvatarUrl, sanitizeAvatarUrl } from '@local-bi/app-shell/avatar-url';

const EMP_USER_ID_RE = /^(?:np_u|emp_)(\d{1,3})$/i;

/**
 * Deterministic avatar path resolver for NovaPulse BI showcase employees.
 * Maps `np_u01`..`np_u24` (or `emp_01`..`emp_24`) -> `/avatars/emp_01.webp`..`/avatars/emp_24.webp`.
 * UI components attempt loading the WebP avatar first and fall back to monogram initials on 404/error.
 */
export function resolveEmployeeAvatarPath(userId: string | null | undefined): string | undefined {
  if (!userId) return undefined;
  const match = EMP_USER_ID_RE.exec(userId.trim());
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isInteger(num) || num <= 0 || num > 99) return undefined;
  return `/avatars/emp_${String(num).padStart(2, '0')}.webp`;
}
