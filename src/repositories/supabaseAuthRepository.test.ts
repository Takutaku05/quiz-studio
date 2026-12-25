import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailConfirmationRequiredError } from './supabaseAuthErrors';
import { SupabaseAuthRepository } from './supabaseAuthRepository';

const fakeUser = { id: 'u1', email: 'a@example.com', created_at: '2026-01-01T00:00:00Z', identities: [{}] };

function authClient(signUpResult: unknown) {
  return {
    auth: { signUp: vi.fn().mockResolvedValue(signUpResult) },
  } as unknown as SupabaseClient;
}

describe('SupabaseAuthRepository.signInWithGoogle & onAuthStateChange', () => {
  it('calls signInWithOAuth with google provider and login redirect URL', async () => {
    const signInWithOAuth = vi.fn().mockResolvedValue({ data: { provider: 'google', url: 'https://accounts.google.com' }, error: null });
    const repo = new SupabaseAuthRepository({
      auth: { signInWithOAuth },
    } as unknown as SupabaseClient);

    await repo.signInWithGoogle();

    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/login` },
    });
  });

  it('maps OAuth error to a Japanese error message', async () => {
    const signInWithOAuth = vi.fn().mockResolvedValue({
      data: { provider: 'google', url: null },
      error: { message: 'Unsupported provider: provider is not enabled' },
    });
    const repo = new SupabaseAuthRepository({
      auth: { signInWithOAuth },
    } as unknown as SupabaseClient);

    await expect(repo.signInWithGoogle()).rejects.toThrow('有効になっていません');
  });

  it('subscribes to onAuthStateChange and unsubscribes cleanly', () => {
    const unsubscribe = vi.fn();
    let capturedHandler: ((event: string, session: { user: typeof fakeUser } | null) => void) | undefined;
    const onAuthStateChange = vi.fn((handler) => {
      capturedHandler = handler;
      return { data: { subscription: { unsubscribe } } };
    });
    const repo = new SupabaseAuthRepository({
      auth: { onAuthStateChange },
    } as unknown as SupabaseClient);

    const listener = vi.fn();
    const unsub = repo.onAuthStateChange(listener);

    capturedHandler?.('SIGNED_IN', { user: fakeUser });
    expect(listener).toHaveBeenCalledWith({
      id: 'u1',
      email: 'a@example.com',
      createdAt: '2026-01-01T00:00:00Z',
    });

    capturedHandler?.('SIGNED_OUT', null);
    expect(listener).toHaveBeenCalledWith(null);

    unsub();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('SupabaseAuthRepository.signUp', () => {
  it('returns the user when a session is created', async () => {
    const repo = new SupabaseAuthRepository(
      authClient({ data: { user: fakeUser, session: {} }, error: null }),
    );
    await expect(repo.signUp('A@example.com', 'secret1')).resolves.toEqual({
      id: 'u1',
      email: 'a@example.com',
      createdAt: '2026-01-01T00:00:00Z',
    });
  });

  it('asks to confirm the email when no session is returned', async () => {
    const repo = new SupabaseAuthRepository(
      authClient({ data: { user: fakeUser, session: null }, error: null }),
    );
    await expect(repo.signUp('a@example.com', 'secret1')).rejects.toBeInstanceOf(
      EmailConfirmationRequiredError,
    );
  });

  it('rejects an existing email (user with no identities)', async () => {
    const repo = new SupabaseAuthRepository(
      authClient({ data: { user: { ...fakeUser, identities: [] }, session: null }, error: null }),
    );
    await expect(repo.signUp('a@example.com', 'secret1')).rejects.toThrow('既に登録');
  });

  it('maps Supabase errors to Japanese', async () => {
    const repo = new SupabaseAuthRepository(
      authClient({ data: { user: null, session: null }, error: { message: 'Email rate limit exceeded' } }),
    );
    await expect(repo.signUp('a@example.com', 'secret1')).rejects.toThrow(
      '試行回数が多すぎます。',
    );
  });
});

describe('SupabaseAuthRepository.signIn', () => {
  const signInClient = (result: unknown) => {
    const signInWithPassword = vi.fn().mockResolvedValue(result);
    const repo = new SupabaseAuthRepository({
      auth: { signInWithPassword },
    } as unknown as SupabaseClient);
    return { repo, signInWithPassword };
  };

  it('normalizes the email, keeps the password as typed, and returns the user', async () => {
    const { repo, signInWithPassword } = signInClient({ data: { user: fakeUser }, error: null });

    await expect(repo.signIn('  A@Example.COM ', ' Secret 1 ')).resolves.toEqual({
      id: 'u1',
      email: 'a@example.com',
      createdAt: '2026-01-01T00:00:00Z',
    });
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: ' Secret 1 ',
    });
  });

  it('maps Supabase errors to Japanese', async () => {
    const { repo } = signInClient({
      data: { user: null },
      error: { message: 'Email not confirmed' },
    });
    await expect(repo.signIn('a@example.com', 'secret1')).rejects.toThrow(
      'メールアドレスの確認が完了していません。',
    );
  });

  it('treats a response without a user as invalid credentials', async () => {
    const { repo } = signInClient({ data: { user: null }, error: null });
    await expect(repo.signIn('a@example.com', 'secret1')).rejects.toThrow(
      'メールアドレスまたはパスワードが正しくありません。',
    );
  });
});

describe('SupabaseAuthRepository.signOut', () => {
  const signOutClient = (error: { message: string } | null) =>
    new SupabaseAuthRepository({
      auth: { signOut: vi.fn().mockResolvedValue({ error }) },
    } as unknown as SupabaseClient);

  it('resolves when the session is closed', async () => {
    await expect(signOutClient(null).signOut()).resolves.toBeUndefined();
  });

  it('throws when Supabase cannot close the session', async () => {
    await expect(signOutClient({ message: 'network down' }).signOut()).rejects.toThrow(
      'network down',
    );
  });
});

describe('SupabaseAuthRepository.getCurrentUser', () => {
  const sessionClient = (session: { user: unknown } | null) =>
    new SupabaseAuthRepository({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session } }) },
    } as unknown as SupabaseClient);

  it('restores the user from the saved session', async () => {
    await expect(sessionClient({ user: fakeUser }).getCurrentUser()).resolves.toEqual({
      id: 'u1',
      email: 'a@example.com',
      createdAt: '2026-01-01T00:00:00Z',
    });
  });

  it('returns null without a session', async () => {
    await expect(sessionClient(null).getCurrentUser()).resolves.toBeNull();
  });

  it('uses an empty email for accounts that have none', async () => {
    const user = await sessionClient({
      user: { ...fakeUser, email: undefined },
    }).getCurrentUser();
    expect(user?.email).toBe('');
  });
});

describe('SupabaseAuthRepository passkey methods', () => {
  const originalPublicKeyCredential = window.PublicKeyCredential;
  const originalCredentials = navigator.credentials;

  function enableMockWebAuthn() {
    Object.defineProperty(window, 'PublicKeyCredential', {
      configurable: true,
      value: function MockPublicKeyCredential() {},
    });
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { get: vi.fn(), create: vi.fn() },
    });
  }

  afterEach(() => {
    Object.defineProperty(window, 'PublicKeyCredential', {
      configurable: true,
      value: originalPublicKeyCredential,
    });
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: originalCredentials,
    });
  });

  it('rejects signInWithPasskey when browser does not support WebAuthn', async () => {
    Object.defineProperty(window, 'PublicKeyCredential', {
      configurable: true,
      value: undefined,
    });
    const repo = new SupabaseAuthRepository({ auth: {} } as unknown as SupabaseClient);
    expect(repo.isPasskeySupported()).toBe(false);
    await expect(repo.signInWithPasskey()).rejects.toThrow('対応していません');
  });

  it('requires navigator.credentials.create and get functions in isPasskeySupported', () => {
    Object.defineProperty(window, 'PublicKeyCredential', {
      configurable: true,
      value: function MockPublicKeyCredential() {},
    });
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { get: vi.fn() },
    });
    const repo = new SupabaseAuthRepository({ auth: {} } as unknown as SupabaseClient);
    expect(repo.isPasskeySupported()).toBe(false);
  });

  it('signs in with passkey and returns mapped User', async () => {
    enableMockWebAuthn();
    const signInWithPasskey = vi.fn().mockResolvedValue({
      data: { user: fakeUser, session: { access_token: 'tok' } },
      error: null,
    });
    const repo = new SupabaseAuthRepository({
      auth: { signInWithPasskey },
    } as unknown as SupabaseClient);

    expect(repo.isPasskeySupported()).toBe(true);
    await expect(repo.signInWithPasskey()).resolves.toEqual({
      id: 'u1',
      email: 'a@example.com',
      createdAt: '2026-01-01T00:00:00Z',
    });
  });

  describe('waitForPasskeyAutofill', () => {
    const signedIn = {
      data: { user: fakeUser, session: { access_token: 'tok' } },
      error: null,
    };
    const failed = (error: object) => ({ data: null, error });

    function setup(isConditionalMediationAvailable?: () => Promise<boolean>) {
      enableMockWebAuthn();
      Object.assign(window.PublicKeyCredential, { isConditionalMediationAvailable });
      const signInWithPasskey = vi.fn();
      const repo = new SupabaseAuthRepository({
        auth: { signInWithPasskey },
      } as unknown as SupabaseClient);
      return { repo, signInWithPasskey, controller: new AbortController() };
    }

    it('waits with conditional mediation and returns the user', async () => {
      const { repo, signInWithPasskey, controller } = setup(async () => true);
      signInWithPasskey.mockResolvedValue(signedIn);

      await expect(repo.waitForPasskeyAutofill(controller.signal)).resolves.toEqual({
        id: 'u1',
        email: 'a@example.com',
        createdAt: '2026-01-01T00:00:00Z',
      });
      expect(signInWithPasskey).toHaveBeenCalledTimes(1);
      expect(signInWithPasskey).toHaveBeenCalledWith({
        options: { mediation: 'conditional', signal: controller.signal },
      });
    });

    it.each([
      ['has no check for it', undefined],
      ['reports false', async () => false],
      ['fails to answer', () => Promise.reject(new Error('unavailable'))],
    ])('does nothing when the browser %s', async (_name, isAvailable) => {
      const { repo, signInWithPasskey, controller } = setup(isAvailable);

      await expect(repo.waitForPasskeyAutofill(controller.signal)).resolves.toBeNull();
      expect(signInWithPasskey).not.toHaveBeenCalled();
    });

    it('does nothing when the browser does not support WebAuthn', async () => {
      const { repo, signInWithPasskey, controller } = setup(async () => true);
      Object.defineProperty(window, 'PublicKeyCredential', {
        configurable: true,
        value: undefined,
      });

      await expect(repo.waitForPasskeyAutofill(controller.signal)).resolves.toBeNull();
      expect(signInWithPasskey).not.toHaveBeenCalled();
    });

    it('does not start when aborted before the browser answers', async () => {
      let answer!: (available: boolean) => void;
      const { repo, signInWithPasskey, controller } = setup(
        () => new Promise((resolve) => (answer = resolve)),
      );

      const waiting = repo.waitForPasskeyAutofill(controller.signal);
      controller.abort();
      answer(true);

      await expect(waiting).resolves.toBeNull();
      expect(signInWithPasskey).not.toHaveBeenCalled();
    });

    it.each([
      ['has expired', 'webauthn_challenge_expired'],
      ['was deleted after expiring', 'webauthn_challenge_not_found'],
    ])('waits again with a new challenge when the challenge %s', async (_name, code) => {
      const { repo, signInWithPasskey, controller } = setup(async () => true);
      signInWithPasskey
        .mockResolvedValueOnce(failed({ code }))
        .mockResolvedValueOnce(signedIn);

      await expect(repo.waitForPasskeyAutofill(controller.signal)).resolves.toMatchObject({
        id: 'u1',
      });
      expect(signInWithPasskey).toHaveBeenCalledTimes(2);
    });

    it('does not wait again when aborted by the time the challenge expires', async () => {
      const { repo, signInWithPasskey, controller } = setup(async () => true);
      signInWithPasskey.mockImplementation(async () => {
        controller.abort();
        return failed({ code: 'webauthn_challenge_expired' });
      });

      await expect(repo.waitForPasskeyAutofill(controller.signal)).resolves.toBeNull();
      expect(signInWithPasskey).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['an abort', async () => failed({ code: 'ERROR_CEREMONY_ABORTED', name: 'AbortError' })],
      ['a cancelled prompt', async () => failed({ name: 'NotAllowedError' })],
      ['a disabled provider', async () => failed({ code: 'provider_disabled' })],
      ['a missing session', async () => ({ data: { user: fakeUser, session: null }, error: null })],
      ['an unexpected exception', () => Promise.reject(new Error('network down'))],
    ])('returns null without retrying after %s', async (_name, respond) => {
      const { repo, signInWithPasskey, controller } = setup(async () => true);
      signInWithPasskey.mockImplementation(respond);

      await expect(repo.waitForPasskeyAutofill(controller.signal)).resolves.toBeNull();
      expect(signInWithPasskey).toHaveBeenCalledTimes(1);
    });
  });

  it('registers a passkey and optionally updates its friendly name', async () => {
    enableMockWebAuthn();
    const registerPasskey = vi.fn().mockResolvedValue({
      data: { id: 'pk-1', created_at: '2026-11-13T00:00:00Z' },
      error: null,
    });
    const update = vi.fn().mockResolvedValue({
      data: { id: 'pk-1', friendly_name: 'MacBook Touch ID', created_at: '2026-11-13T00:00:00Z' },
      error: null,
    });
    const repo = new SupabaseAuthRepository({
      auth: { registerPasskey, passkey: { update } },
    } as unknown as SupabaseClient);

    const created = await repo.registerPasskey('  MacBook Touch ID  ');
    expect(registerPasskey).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ passkeyId: 'pk-1', friendlyName: 'MacBook Touch ID' });
    expect(created).toEqual({
      id: 'pk-1',
      friendlyName: 'MacBook Touch ID',
      createdAt: '2026-11-13T00:00:00Z',
      lastUsedAt: null,
    });
  });

  it('falls back to null friendlyName when passkey.update fails after registerPasskey', async () => {
    enableMockWebAuthn();
    const registerPasskey = vi.fn().mockResolvedValue({
      data: { id: 'pk-2', created_at: '2026-11-13T00:00:00Z' },
      error: null,
    });
    const update = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'update failed' },
    });
    const repo = new SupabaseAuthRepository({
      auth: { registerPasskey, passkey: { update } },
    } as unknown as SupabaseClient);

    const created = await repo.registerPasskey('My Laptop');
    expect(created).toEqual({
      id: 'pk-2',
      friendlyName: null,
      createdAt: '2026-11-13T00:00:00Z',
      lastUsedAt: null,
    });
  });

  it('validates friendly name length before registering passkey', async () => {
    enableMockWebAuthn();
    const registerPasskey = vi.fn();
    const repo = new SupabaseAuthRepository({
      auth: { registerPasskey },
    } as unknown as SupabaseClient);

    await expect(repo.registerPasskey('a'.repeat(121))).rejects.toThrow('120文字以内');
    expect(registerPasskey).not.toHaveBeenCalled();
  });

  it('lists, updates, and deletes passkeys', async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'pk-1',
          friendly_name: 'iPhone',
          created_at: '2026-11-10T00:00:00Z',
          last_used_at: '2026-11-12T00:00:00Z',
        },
      ],
      error: null,
    });
    const update = vi.fn().mockResolvedValue({
      data: {
        id: 'pk-1',
        friendly_name: 'iPhone 16',
        created_at: '2026-11-10T00:00:00Z',
        last_used_at: '2026-11-12T00:00:00Z',
      },
      error: null,
    });
    const del = vi.fn().mockResolvedValue({ data: null, error: null });

    const repo = new SupabaseAuthRepository({
      auth: { passkey: { list, update, delete: del } },
    } as unknown as SupabaseClient);

    await expect(repo.listPasskeys()).resolves.toEqual([
      {
        id: 'pk-1',
        friendlyName: 'iPhone',
        createdAt: '2026-11-10T00:00:00Z',
        lastUsedAt: '2026-11-12T00:00:00Z',
      },
    ]);

    await expect(repo.updatePasskeyName('pk-1', '   ')).rejects.toThrow('パスキー名を入力');
    await expect(repo.updatePasskeyName('pk-1', 'iPhone 16')).resolves.toMatchObject({
      id: 'pk-1',
      friendlyName: 'iPhone 16',
    });

    await repo.deletePasskey('pk-1');
    expect(del).toHaveBeenCalledWith({ passkeyId: 'pk-1' });
  });

  it('maps failures of every passkey operation to Japanese', async () => {
    enableMockWebAuthn();
    const fail = vi.fn().mockResolvedValue({ data: null, error: { name: 'NotAllowedError' } });
    const repo = new SupabaseAuthRepository({
      auth: {
        signInWithPasskey: fail,
        registerPasskey: fail,
        passkey: { list: fail, update: fail, delete: fail },
      },
    } as unknown as SupabaseClient);
    const message = 'パスキーの操作がキャンセルされたか、タイムアウトしました。';

    await expect(repo.signInWithPasskey()).rejects.toThrow(message);
    await expect(repo.registerPasskey()).rejects.toThrow(message);
    await expect(repo.listPasskeys()).rejects.toThrow(message);
    await expect(repo.updatePasskeyName('pk-1', 'iPhone')).rejects.toThrow(message);
    await expect(repo.deletePasskey('pk-1')).rejects.toThrow(message);
  });
});

describe('Supabase share & redirect support', () => {
  it('passes safe share redirect paths through signUp and signInWithGoogle', async () => {
    const signUp = vi.fn().mockResolvedValue({ data: { user: fakeUser, session: {} }, error: null });
    const signInWithOAuth = vi.fn().mockResolvedValue({ data: { url: 'https://accounts.google.com' }, error: null });
    const repo = new SupabaseAuthRepository({
      auth: { signUp, signInWithOAuth },
    } as unknown as SupabaseClient);

    await repo.signUp('a@example.com', 'secret1', '/share/tok123');
    expect(signUp).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'secret1',
      options: { emailRedirectTo: `${window.location.origin}/share/tok123` },
    });

    await repo.signInWithGoogle('/share/tok123');
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/login?redirect=%2Fshare%2Ftok123`,
      },
    });

    // Rejects unsafe external redirects and falls back to /login
    await repo.signInWithGoogle('https://evil.example.com');
    expect(signInWithOAuth).toHaveBeenLastCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/login` },
    });
  });
});

describe('SupabaseAuthRepository OAuth consent', () => {
  function oauthRepository(oauth: Record<string, unknown>) {
    return new SupabaseAuthRepository({ auth: { oauth } } as unknown as SupabaseClient);
  }

  it('returns the redirect URI of a pending request', async () => {
    const getAuthorizationDetails = vi.fn().mockResolvedValue({
      data: {
        authorization_id: 'auth-1',
        redirect_uri: 'https://chatgpt.com/connector/oauth/abc',
        client: { id: 'c1', name: 'ChatGPT' },
        user: { id: 'u1', email: 'a@example.com' },
        scope: 'email',
      },
      error: null,
    });

    await expect(
      oauthRepository({ getAuthorizationDetails }).getOAuthAuthorization('auth-1'),
    ).resolves.toEqual({
      status: 'pending',
      redirectUri: 'https://chatgpt.com/connector/oauth/abc',
    });
    expect(getAuthorizationDetails).toHaveBeenCalledWith('auth-1');
  });

  it('returns the redirect URL when the user already approved the client', async () => {
    const getAuthorizationDetails = vi.fn().mockResolvedValue({
      data: { redirect_url: 'https://chatgpt.com/connector/oauth/abc?code=x' },
      error: null,
    });

    await expect(
      oauthRepository({ getAuthorizationDetails }).getOAuthAuthorization('auth-1'),
    ).resolves.toEqual({
      status: 'approved',
      redirectUrl: 'https://chatgpt.com/connector/oauth/abc?code=x',
    });
  });

  it.each([
    ['approve', 'approveAuthorization'],
    ['deny', 'denyAuthorization'],
  ] as const)('sends "%s" without letting the SDK redirect the browser', async (decision, method) => {
    const call = vi.fn().mockResolvedValue({ data: { redirect_url: 'https://next' }, error: null });

    await expect(
      oauthRepository({ [method]: call }).decideOAuthAuthorization('auth-1', decision),
    ).resolves.toBe('https://next');
    expect(call).toHaveBeenCalledWith('auth-1', { skipBrowserRedirect: true });
  });

  it.each([
    [{ code: 'oauth_authorization_not_found', message: 'authorization not found' }, '期限が切れています'],
    [{ code: 'validation_failed', message: 'no longer pending' }, '期限が切れています'],
    [{ code: 'unexpected_failure', message: 'boom' }, '再読み込み'],
  ])('maps %o to a Japanese message', async (error, expected) => {
    const failing = vi.fn().mockResolvedValue({ data: null, error });
    const repo = oauthRepository({ getAuthorizationDetails: failing, approveAuthorization: failing });

    await expect(repo.getOAuthAuthorization('auth-1')).rejects.toThrow(expected);
    await expect(repo.decideOAuthAuthorization('auth-1', 'approve')).rejects.toThrow(expected);
  });

  it('lists authorized OAuth grants mapped to domain objects', async () => {
    const listGrants = vi.fn().mockResolvedValue({
      data: [
        {
          client: { id: 'client-1', name: 'ChatGPT', uri: 'https://chatgpt.com', logo_uri: '' },
          scopes: ['openid', 'email'],
          granted_at: '2026-12-25T08:00:00Z',
        },
        {
          client: { id: 'client-2', name: 'Claude', uri: 'https://claude.ai', logo_uri: '' },
          scopes: ['openid'],
          granted_at: '2026-12-25T09:00:00Z',
        },
      ],
      error: null,
    });

    await expect(oauthRepository({ listGrants }).listOAuthGrants()).resolves.toEqual([
      { clientId: 'client-1', clientName: 'ChatGPT', grantedAt: '2026-12-25T08:00:00Z' },
      { clientId: 'client-2', clientName: 'Claude', grantedAt: '2026-12-25T09:00:00Z' },
    ]);
    expect(listGrants).toHaveBeenCalledTimes(1);
  });

  it('returns an empty array when listGrants returns null data without error', async () => {
    const listGrants = vi.fn().mockResolvedValue({ data: null, error: null });
    await expect(oauthRepository({ listGrants }).listOAuthGrants()).resolves.toEqual([]);
  });

  it('revokes an OAuth grant by clientId', async () => {
    const revokeGrant = vi.fn().mockResolvedValue({ data: {}, error: null });
    await expect(oauthRepository({ revokeGrant }).revokeOAuthGrant('client-1')).resolves.toBeUndefined();
    expect(revokeGrant).toHaveBeenCalledWith({ clientId: 'client-1' });
  });

  it('maps listGrants and revokeGrant errors to Japanese messages', async () => {
    const sessionExpired = { name: 'AuthSessionMissingError', message: 'Auth session missing!' };
    const unknown = { code: 'unexpected_failure', message: 'boom' };

    const repoExpired = oauthRepository({
      listGrants: vi.fn().mockResolvedValue({ data: null, error: sessionExpired }),
      revokeGrant: vi.fn().mockResolvedValue({ data: null, error: sessionExpired }),
    });
    await expect(repoExpired.listOAuthGrants()).rejects.toThrow('再度ログインしてください');
    await expect(repoExpired.revokeOAuthGrant('client-1')).rejects.toThrow('再度ログインしてください');

    const repoUnknown = oauthRepository({
      listGrants: vi.fn().mockResolvedValue({ data: null, error: unknown }),
      revokeGrant: vi.fn().mockResolvedValue({ data: null, error: unknown }),
    });
    await expect(repoUnknown.listOAuthGrants()).rejects.toThrow('連携中のアプリを取得できませんでした');
    await expect(repoUnknown.revokeOAuthGrant('client-1')).rejects.toThrow('連携を解除できませんでした');
  });
});
