import type { SupabaseClient, User as SupabaseUser } from '@supabase/supabase-js';
import type {
  OAuthAuthorization,
  OAuthDecision,
  OAuthGrant,
  PasskeyCredential,
  User,
} from '../domain/types';
import { sanitizeRedirectPath } from '../lib/shareRedirect';
import { normalizeEmail, validateSignUpInput } from './inputValidation';
import {
  EmailConfirmationRequiredError,
  toAuthErrorMessage,
  toOAuthConsentErrorMessage,
  toOAuthGrantErrorMessage,
  toPasskeyErrorMessage,
} from './supabaseAuthErrors';
import type { AuthRepository } from './types';

function toUser(u: SupabaseUser): User {
  return { id: u.id, email: u.email ?? '', createdAt: u.created_at };
}

function toPasskeyCredential(item: {
  id: string;
  friendly_name?: string | null;
  created_at: string;
  last_used_at?: string | null;
}): PasskeyCredential {
  return {
    id: item.id,
    friendlyName: item.friendly_name ?? null,
    createdAt: item.created_at,
    lastUsedAt: item.last_used_at ?? null,
  };
}

const MAX_PASSKEY_NAME_LENGTH = 120;

function validatePasskeyFriendlyName(friendlyName: string, required: boolean): string {
  const trimmed = friendlyName.trim();
  if (required && !trimmed) {
    throw new Error('パスキー名を入力してください。');
  }
  if (trimmed.length > MAX_PASSKEY_NAME_LENGTH) {
    throw new Error(`パスキー名は${MAX_PASSKEY_NAME_LENGTH}文字以内で入力してください。`);
  }
  return trimmed;
}

/**
 * Codes the server returns for a stale challenge. Expired challenges are eventually deleted,
 * and are then reported as not found instead of expired.
 */
const STALE_PASSKEY_CHALLENGE_CODES = [
  'webauthn_challenge_expired',
  'webauthn_challenge_not_found',
];

export class SupabaseAuthRepository implements AuthRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getCurrentUser(): Promise<User | null> {
    const { data } = await this.client.auth.getSession();
    return data.session ? toUser(data.session.user) : null;
  }

  async signUp(email: string, password: string, redirectPath?: string): Promise<User> {
    const normalizedEmail = validateSignUpInput(email, password);

    const safeRedirectPath = sanitizeRedirectPath(redirectPath);
    const emailRedirectTo =
      typeof window !== 'undefined'
        ? safeRedirectPath
          ? `${window.location.origin}${safeRedirectPath}`
          : `${window.location.origin}/login`
        : undefined;

    const { data, error } = await this.client.auth.signUp({
      email: normalizedEmail,
      password,
      // Send the confirmation link back to whichever origin (and optional share path) the user signed up from.
      options: emailRedirectTo ? { emailRedirectTo } : undefined,
    });
    if (error) throw new Error(toAuthErrorMessage(error.message));
    // Supabase returns a user with no identities when the email already exists.
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      throw new Error('このメールアドレスは既に登録されています。');
    }
    if (!data.session || !data.user) {
      throw new EmailConfirmationRequiredError();
    }
    return toUser(data.user);
  }

  async signIn(email: string, password: string): Promise<User> {
    const { data, error } = await this.client.auth.signInWithPassword({
      email: normalizeEmail(email),
      password,
    });
    if (error || !data.user) {
      throw new Error(toAuthErrorMessage(error?.message ?? 'invalid login credentials'));
    }
    return toUser(data.user);
  }

  async signInWithGoogle(redirectPath?: string): Promise<void> {
    const safeRedirectPath = sanitizeRedirectPath(redirectPath);
    const redirectTo =
      typeof window !== 'undefined'
        ? safeRedirectPath
          ? `${window.location.origin}/login?redirect=${encodeURIComponent(safeRedirectPath)}`
          : `${window.location.origin}/login`
        : undefined;

    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: redirectTo ? { redirectTo } : undefined,
    });
    if (error) {
      throw new Error(toAuthErrorMessage(error.message));
    }
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut();
    if (error) throw new Error(error.message);
  }

  onAuthStateChange(callback: (user: User | null) => void): () => void {
    const {
      data: { subscription },
    } = this.client.auth.onAuthStateChange((_event, session) => {
      callback(session ? toUser(session.user) : null);
    });
    return () => subscription.unsubscribe();
  }

  isPasskeySupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.PublicKeyCredential !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.credentials?.create === 'function' &&
      typeof navigator.credentials?.get === 'function'
    );
  }

  private assertPasskeySupported(): void {
    if (!this.isPasskeySupported()) {
      throw new Error('このブラウザはパスキー（WebAuthn）に対応していません。');
    }
  }

  async signInWithPasskey(): Promise<User> {
    this.assertPasskeySupported();
    const { data, error } = await this.client.auth.signInWithPasskey();
    if (error || !data?.user || !data?.session) {
      throw new Error(toPasskeyErrorMessage(error ?? '登録済みのパスキーが見つからないか、認証に失敗しました。'));
    }
    return toUser(data.user);
  }

  async waitForPasskeyAutofill(signal: AbortSignal): Promise<User | null> {
    try {
      if (!this.isPasskeySupported()) return null;
      if (!(await window.PublicKeyCredential.isConditionalMediationAvailable?.())) return null;

      while (!signal.aborted) {
        const { data, error } = await this.client.auth.signInWithPasskey({
          options: { mediation: 'conditional', signal },
        });
        if (data?.user && data.session) return toUser(data.user);
        // The prompt can stay pending past the challenge's lifetime (5 minutes by default);
        // calling again fetches a fresh one. This cannot spin: these codes only come back from
        // verification, after the user has picked a passkey. Other failures could loop forever.
        if (!STALE_PASSKEY_CHALLENGE_CODES.includes(error?.code ?? '')) return null;
      }
    } catch {
      // The user did not start this, so there is nothing to report.
    }
    return null;
  }

  async registerPasskey(friendlyName?: string): Promise<PasskeyCredential> {
    this.assertPasskeySupported();
    const trimmedName = friendlyName ? validatePasskeyFriendlyName(friendlyName, false) : '';

    const { data, error } = await this.client.auth.registerPasskey();
    if (error || !data) {
      throw new Error(toPasskeyErrorMessage(error ?? 'パスキーの登録に失敗しました。'));
    }

    if (trimmedName) {
      const { data: updated, error: updateError } = await this.client.auth.passkey.update({
        passkeyId: data.id,
        friendlyName: trimmedName,
      });
      if (!updateError && updated) {
        return toPasskeyCredential(updated);
      }
    }
    return toPasskeyCredential(data);
  }

  async listPasskeys(): Promise<PasskeyCredential[]> {
    const { data, error } = await this.client.auth.passkey.list();
    if (error) {
      throw new Error(toPasskeyErrorMessage(error));
    }
    return (data ?? []).map(toPasskeyCredential);
  }

  async updatePasskeyName(passkeyId: string, friendlyName: string): Promise<PasskeyCredential> {
    const trimmedName = validatePasskeyFriendlyName(friendlyName, true);
    const { data, error } = await this.client.auth.passkey.update({
      passkeyId,
      friendlyName: trimmedName,
    });
    if (error || !data) {
      throw new Error(toPasskeyErrorMessage(error ?? 'パスキー名の更新に失敗しました。'));
    }
    return toPasskeyCredential(data);
  }

  async deletePasskey(passkeyId: string): Promise<void> {
    const { error } = await this.client.auth.passkey.delete({ passkeyId });
    if (error) {
      throw new Error(toPasskeyErrorMessage(error));
    }
  }

  async getOAuthAuthorization(authorizationId: string): Promise<OAuthAuthorization> {
    const { data, error } = await this.client.auth.oauth.getAuthorizationDetails(authorizationId);
    if (error || !data) throw new Error(toOAuthConsentErrorMessage(error));
    return 'redirect_url' in data
      ? { status: 'approved', redirectUrl: data.redirect_url }
      : { status: 'pending', redirectUri: data.redirect_uri };
  }

  async decideOAuthAuthorization(
    authorizationId: string,
    decision: OAuthDecision,
  ): Promise<string> {
    const { oauth } = this.client.auth;
    // The page checks the URL before leaving the app, so the SDK must not redirect by itself.
    const options = { skipBrowserRedirect: true };
    const { data, error } =
      decision === 'approve'
        ? await oauth.approveAuthorization(authorizationId, options)
        : await oauth.denyAuthorization(authorizationId, options);
    if (error || !data) throw new Error(toOAuthConsentErrorMessage(error));
    return data.redirect_url;
  }

  async listOAuthGrants(): Promise<OAuthGrant[]> {
    const { data, error } = await this.client.auth.oauth.listGrants();
    if (error) {
      throw new Error(toOAuthGrantErrorMessage(error, 'list'));
    }
    return (data ?? []).map((grant) => ({
      clientId: grant.client.id,
      clientName: grant.client.name,
      grantedAt: grant.granted_at,
    }));
  }

  async revokeOAuthGrant(clientId: string): Promise<void> {
    const { error } = await this.client.auth.oauth.revokeGrant({ clientId });
    if (error) {
      throw new Error(toOAuthGrantErrorMessage(error, 'revoke'));
    }
  }
}
