import type {
  AuthProviderId,
  AuthProvidersResponse,
  AuthSessionView,
  AuthUserIdentity,
  BiShellNotice,
  Locale,
} from '@local-bi/contracts';
import type { AuthClientOptions } from './auth-client.ts';

export interface ClientSilentAuthContext {
  readonly providers: AuthProvidersResponse;
  readonly clientOptions: AuthClientOptions;
  readonly hasInitialAuthError: boolean;
  readonly isPublicPath: boolean;
  readonly providerHookOptions?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export type ClientSilentAuthOutcome =
  | {
      readonly status: 'skipped';
    }
  | {
      readonly status: 'authenticated';
      readonly user: AuthUserIdentity;
      readonly session?: AuthSessionView;
      readonly accessToken?: string;
      readonly tokenType?: 'Bearer';
      readonly expiresIn?: number;
      readonly securityEpoch?: number;
      readonly permHash?: string;
      readonly policyRevision?: number;
    }
  | {
      readonly status: 'not_allowed';
      readonly code: 'LOGIN_NOT_ALLOWED';
      readonly message?: string;
    }
  | {
      readonly status: 'failed';
      readonly noticeCode: string;
      readonly message?: string;
    };

export interface ClientAuthProviderHook {
  readonly id: string;
  readonly providerId: AuthProviderId;
  readonly canAttemptSilentAuth?: (ctx: ClientSilentAuthContext) => boolean;
  readonly attemptSilentAuth?: (
    ctx: ClientSilentAuthContext,
  ) => Promise<ClientSilentAuthOutcome>;
  readonly onExplicitLogout?: () => void;
  readonly onBeforeManualLogin?: () => void;
  readonly formatNotice?: (
    code: string,
    locale: Locale,
  ) => BiShellNotice | null;
}

const registeredHooks = new Map<string, ClientAuthProviderHook>();

export function registerClientAuthHook(hook: ClientAuthProviderHook): () => void {
  const id = hook.id.trim();
  if (!id) {
    throw new Error('ClientAuthProviderHook.id must be a non-empty string');
  }
  registeredHooks.set(id, hook);
  return () => {
    if (registeredHooks.get(id) === hook) {
      registeredHooks.delete(id);
    }
  };
}

export function unregisterClientAuthHook(hookId: string): boolean {
  return registeredHooks.delete(hookId);
}

export function getRegisteredClientAuthHooks(
  providerId?: AuthProviderId,
): readonly ClientAuthProviderHook[] {
  const all = Array.from(registeredHooks.values());
  if (!providerId) {
    return all;
  }
  return all.filter((hook) => hook.providerId === providerId);
}

export function clearClientAuthHooks(): void {
  registeredHooks.clear();
}
