import {
  isValidAuthProviderId,
  type AuthProviderId,
  type AuthUserIdentity,
  type BiShellStorage,
} from '@local-bi/contracts';
import { REMEMBERED_ACCOUNT_STORAGE_KEY } from './auth-client.ts';
export { REMEMBERED_ACCOUNT_STORAGE_KEY };

/**
 * Strictly non-sensitive public display metadata remembered for returning-user login UX.
 * Security invariant: NEVER store tokens, session IDs, cookies, secrets, permHash, roles,
 * department IDs, or internal user IDs here.
 */
export interface RememberedAccountProfile {
  readonly displayName: string;
  readonly email?: string;
  readonly avatarUrl?: string;
  readonly providerId: AuthProviderId;
  readonly personaId?: string;
  readonly lastUsedAt: string;
}

const MAX_DISPLAY_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 160;
const MAX_PERSONA_ID_LENGTH = 64;
const SAFE_PERSONA_ID_PATTERN = /^[a-zA-Z0-9._-]+$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

export function sanitizeRememberedAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed) || trimmed.includes('\\')) {
    return undefined;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return undefined;
    }
    try {
      const parsed = new URL(trimmed, 'https://placeholder.invalid');
      if (parsed.origin === 'https://placeholder.invalid' && parsed.pathname.startsWith('/')) {
        return trimmed;
      }
    } catch {
      return undefined;
    }
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname.length > 0 &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed)) {
    return null;
  }
  return trimmed.slice(0, MAX_DISPLAY_NAME_LENGTH);
}

function sanitizeEmail(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed) || !trimmed.includes('@')) {
    return undefined;
  }
  return trimmed.slice(0, MAX_EMAIL_LENGTH);
}

function sanitizePersonaId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_PERSONA_ID_LENGTH ||
    !SAFE_PERSONA_ID_PATTERN.test(trimmed)
  ) {
    return undefined;
  }
  return trimmed;
}

export function buildRememberedAccountProfile(
  user: AuthUserIdentity | null | undefined,
  providerId: AuthProviderId | undefined,
  nowIso: string = new Date().toISOString(),
): RememberedAccountProfile | null {
  if (!user || user.isGuest === true) {
    return null;
  }
  if (!providerId || !isValidAuthProviderId(providerId)) {
    return null;
  }
  const displayName = sanitizeDisplayName(user.displayName);
  if (!displayName) {
    return null;
  }
  const email = sanitizeEmail(user.email);
  const avatarUrl = sanitizeRememberedAvatarUrl(user.avatarUrl);
  const personaId =
    providerId === 'mock' ? sanitizePersonaId(user.externalSubjectId) : undefined;
  return {
    displayName,
    ...(email ? { email } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    providerId,
    ...(personaId ? { personaId } : {}),
    lastUsedAt: nowIso,
  };
}

export function parseRememberedAccountProfile(raw: string | null): RememberedAccountProfile | null {
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const providerId = record.providerId;
  if (!isValidAuthProviderId(providerId)) {
    return null;
  }
  const displayName = sanitizeDisplayName(record.displayName);
  if (!displayName) {
    return null;
  }
  const email = sanitizeEmail(record.email);
  const avatarUrl = sanitizeRememberedAvatarUrl(record.avatarUrl);
  const personaId = providerId === 'mock' ? sanitizePersonaId(record.personaId) : undefined;
  const lastUsedAt =
    typeof record.lastUsedAt === 'string' && !CONTROL_CHAR_PATTERN.test(record.lastUsedAt)
      ? record.lastUsedAt
      : new Date(0).toISOString();

  return {
    displayName,
    ...(email ? { email } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    providerId,
    ...(personaId ? { personaId } : {}),
    lastUsedAt,
  };
}

export function readRememberedAccount(storage: BiShellStorage): RememberedAccountProfile | null {
  try {
    return parseRememberedAccountProfile(storage.get(REMEMBERED_ACCOUNT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveRememberedAccount(
  storage: BiShellStorage,
  profile: RememberedAccountProfile,
): void {
  const canonical: RememberedAccountProfile = {
    displayName: profile.displayName,
    ...(profile.email ? { email: profile.email } : {}),
    ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
    providerId: profile.providerId,
    ...(profile.providerId === 'mock' && profile.personaId ? { personaId: profile.personaId } : {}),
    lastUsedAt: profile.lastUsedAt,
  };
  try {
    storage.set(REMEMBERED_ACCOUNT_STORAGE_KEY, JSON.stringify(canonical));
  } catch {}
}

export function clearRememberedAccount(storage: BiShellStorage): void {
  try {
    storage.remove(REMEMBERED_ACCOUNT_STORAGE_KEY);
  } catch {}
}
