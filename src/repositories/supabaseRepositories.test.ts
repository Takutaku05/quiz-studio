import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAuthRedirectErrorParams,
  consumeAuthRedirectError,
  EmailConfirmationRequiredError,
  readAuthRedirectError,
  SupabaseAuthRepository,
  SupabaseQuizRepository,
  toAuthErrorMessage,
  toPasskeyErrorMessage,
} from './supabaseRepositories';

const fakeUser = { id: 'u1', email: 'a@example.com', created_at: '2026-01-01T00:00:00Z', identities: [{}] };

function authClient(signUpResult: unknown) {
  return {
    auth: { signUp: vi.fn().mockResolvedValue(signUpResult) },
  } as unknown as SupabaseClient;
}

describe('toAuthErrorMessage', () => {
  it('maps Supabase messages to Japanese', () => {
    expect(toAuthErrorMessage('Invalid login credentials')).toBe(
      'メールアドレスまたはパスワードが正しくありません。',
    );
    expect(toAuthErrorMessage('User already registered')).toBe(
      'このメールアドレスは既に登録されています。',
    );
    expect(toAuthErrorMessage('Unsupported provider: provider is not enabled')).toBe(
      'Googleログインは現在有効になっていません。Supabaseダッシュボードの設定を確認してください。',
    );
    expect(toAuthErrorMessage('access_denied')).toBe(
      'Googleログインがキャンセルされました。',
    );
    expect(toAuthErrorMessage('Email rate limit exceeded')).toBe(
      '試行回数が多すぎます。しばらく待ってから再度お試しください。',
    );
    expect(toAuthErrorMessage('Password rate limit exceeded')).toBe(
      '試行回数が多すぎます。しばらく待ってから再度お試しください。',
    );
  });
});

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

describe('consumeAuthRedirectError', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('returns null when no auth error params are present', () => {
    window.history.replaceState(null, '', '/login');
    expect(consumeAuthRedirectError()).toBeNull();
  });

  it('extracts OAuth query error, maps it to Japanese, and cleans URL params', () => {
    window.history.replaceState(
      null,
      '',
      '/login?error=access_denied&error_description=User+denied+access&keep=1',
    );
    expect(consumeAuthRedirectError()).toBe('Googleログインがキャンセルされました。');
    expect(window.location.pathname).toBe('/login');
    expect(window.location.search).toBe('?keep=1');
  });

  it('extracts OAuth hash error and cleans hash params', () => {
    window.history.replaceState(
      null,
      '',
      '/login#error=server_error&error_code=bad_oauth_state&error_description=Invalid+state',
    );
    expect(consumeAuthRedirectError()).toBe(
      '認証のコールバック処理に失敗しました。もう一度お試しください。',
    );
    expect(window.location.hash).toBe('');
  });

  it('separates pure error reading from history cleanup via readAuthRedirectError and clearAuthRedirectErrorParams', () => {
    window.history.replaceState(
      null,
      '',
      '/login?error=access_denied&error_description=User+denied+access&keep=1',
    );

    expect(readAuthRedirectError()).toBe('Googleログインがキャンセルされました。');
    expect(window.location.search).toContain('error=access_denied');

    clearAuthRedirectErrorParams();
    expect(window.location.search).toBe('?keep=1');
    expect(readAuthRedirectError()).toBeNull();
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

describe('SupabaseQuizRepository.listSummariesByUser', () => {
  it('fetches only list metadata and the embedded question count, newest first', async () => {
    const calls: Array<[string, unknown[]]> = [];
    const rows = [
      { id: 'q2', user_id: 'u1', title: '新しい', created_at: '2026-02-01T00:00:00Z', questions: [{ count: 100 }] },
      { id: 'q1', user_id: 'u1', title: '古い', created_at: '2026-01-01T00:00:00Z', questions: [] },
    ];
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'eq']) {
      builder[method] = (...args: unknown[]) => {
        calls.push([method, args]);
        return builder;
      };
    }
    builder.order = (...args: unknown[]) => {
      calls.push(['order', args]);
      return Promise.resolve({ data: rows, error: null });
    };
    const from = vi.fn(() => builder);
    const client = { from } as unknown as SupabaseClient;

    await expect(new SupabaseQuizRepository(client).listSummariesByUser('u1')).resolves.toEqual([
      { id: 'q2', userId: 'u1', title: '新しい', createdAt: '2026-02-01T00:00:00Z', questionCount: 100 },
      { id: 'q1', userId: 'u1', title: '古い', createdAt: '2026-01-01T00:00:00Z', questionCount: 0 },
    ]);
    expect(from).toHaveBeenCalledWith('quizzes');
    const select = calls.find(([m]) => m === 'select')?.[1][0] as string;
    expect(select.replace(/\s/g, '')).toBe('id,user_id,title,created_at,questions(count)');
    expect(select).not.toMatch(/question,|choice|explanation/);
    expect(calls).toContainEqual(['eq', ['user_id', 'u1']]);
    expect(calls).toContainEqual(['order', ['created_at', { ascending: false }]]);
  });

  it('throws when listing fails', async () => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      order: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;
    await expect(new SupabaseQuizRepository(client).listSummariesByUser('u1')).rejects.toThrow('boom');
  });
});

describe('SupabaseQuizRepository.getById', () => {
  it('maps rows to a Quiz with questions sorted by order', async () => {
    const row = {
      id: 'q1',
      user_id: 'u1',
      title: 'T',
      created_at: '2026-01-01T00:00:00Z',
      questions: [
        { id: 'b', quiz_id: 'q1', order_index: 1, question: 'Q2', choice1: 'a', choice2: 'b', choice3: null, choice4: null, correct_answers: [2], explanation: null },
        { id: 'a', quiz_id: 'q1', order_index: 0, question: 'Q1', choice1: 'a', choice2: 'b', choice3: 'c', choice4: null, correct_answers: [1, 3], explanation: 'e' },
      ],
    };
    let selected = '';
    const builder = {
      select: (columns: string) => {
        selected = columns;
        return builder;
      },
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: row, error: null }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;
    const quiz = await new SupabaseQuizRepository(client).getById('q1', 'u1');
    expect(quiz?.userId).toBe('u1');
    expect(quiz?.questions.map((q) => q.question)).toEqual(['Q1', 'Q2']);
    expect(quiz?.questions[0]).toMatchObject({ quizId: 'q1', orderIndex: 0, correctAnswers: [1, 3], explanation: 'e' });
    expect(quiz?.questions[1].correctAnswers).toEqual([2]);
    expect(selected).toContain('correct_answers');
  });

  it('treats an invalid UUID as not found', async () => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: null, error: { code: '22P02', message: 'invalid uuid' } }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;
    await expect(new SupabaseQuizRepository(client).getById('bad', 'u1')).resolves.toBeNull();
  });
});

describe('SupabaseQuizRepository.create', () => {
  it('sends every correct answer to create_quiz_with_questions', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'q1', error: null });
    const row = { id: 'q1', user_id: 'u1', title: 'T', created_at: '2026-01-01T00:00:00Z', questions: [] };
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: row, error: null }),
    };
    const client = { from: () => builder, rpc } as unknown as SupabaseClient;

    await new SupabaseQuizRepository(client).create('u1', {
      title: 'T',
      questions: [
        { question: 'Q', choice1: 'a', choice2: 'b', choice3: 'c', choice4: null, correctAnswers: [1, 3], explanation: null },
      ],
    });

    expect(rpc).toHaveBeenCalledWith('create_quiz_with_questions', {
      p_title: 'T',
      p_questions: [expect.objectContaining({ question: 'Q', correctAnswers: [1, 3] })],
    });
  });
});

describe('SupabaseQuizRepository.delete', () => {
  function deleteClient(result: unknown) {
    const eq = vi.fn(() => builder);
    const builder = {
      delete: vi.fn(() => builder),
      eq,
      select: () => Promise.resolve(result),
    };
    const from = vi.fn(() => builder);
    const repo = new SupabaseQuizRepository({ from } as unknown as SupabaseClient);
    return { repo, from, builder, eq };
  }

  it('deletes only the quiz that matches both the id and the owner', async () => {
    const { repo, from, builder, eq } = deleteClient({ data: [{ id: 'q1' }], error: null });

    await expect(repo.delete('q1', 'u1')).resolves.toBe(true);
    expect(from).toHaveBeenCalledWith('quizzes');
    expect(builder.delete).toHaveBeenCalledTimes(1);
    expect(eq.mock.calls).toEqual([
      ['id', 'q1'],
      ['user_id', 'u1'],
    ]);
  });

  it('returns false when no row was deleted', async () => {
    const { repo } = deleteClient({ data: [], error: null });
    await expect(repo.delete('someone-elses-quiz', 'u1')).resolves.toBe(false);
  });

  it('treats an invalid UUID as nothing to delete', async () => {
    const { repo } = deleteClient({
      data: null,
      error: { code: '22P02', message: 'invalid uuid' },
    });
    await expect(repo.delete('bad', 'u1')).resolves.toBe(false);
  });

  it('throws on other errors', async () => {
    const { repo } = deleteClient({ data: null, error: { code: '500', message: 'boom' } });
    await expect(repo.delete('q1', 'u1')).rejects.toThrow('boom');
  });
});

describe('toPasskeyErrorMessage', () => {
  it('maps WebAuthn and Supabase passkey errors to Japanese', () => {
    expect(
      toPasskeyErrorMessage({
        code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY',
        cause: { name: 'NotAllowedError' },
        message: 'The operation either timed out or was not allowed.',
      }),
    ).toBe('パスキーの操作がキャンセルされたか、タイムアウトしました。');

    expect(
      toPasskeyErrorMessage({
        code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
        message: 'The authenticator was previously registered',
      }),
    ).toBe('この認証器のパスキーは既に登録されています。');

    expect(
      toPasskeyErrorMessage({
        code: 'webauthn_challenge_expired',
        message: 'Challenge expired',
      }),
    ).toBe('パスキー認証の有効期限が切れました。もう一度お試しください。');

    expect(
      toPasskeyErrorMessage({
        code: 'ERROR_INVALID_RP_ID',
        message: 'The RP ID is invalid',
      }),
    ).toContain('Relying Party');

    expect(
      toPasskeyErrorMessage({
        name: 'AbortError',
        message: 'signal is aborted without reason',
      }),
    ).toBe('パスキーの処理が中断されました。もう一度お試しください。');

    expect(
      toPasskeyErrorMessage({
        code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY',
        cause: { name: 'AbortError' },
        message: 'aborted',
      }),
    ).toBe('パスキーの処理が中断されました。もう一度お試しください。');

    expect(
      toPasskeyErrorMessage({
        code: 'ERROR_AUTHENTICATOR_GENERAL_ERROR',
        message: 'General error',
      }),
    ).toContain('認証器でエラーが発生しました');

    expect(
      toPasskeyErrorMessage({
        code: 'ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG',
        message: 'No supported pubkey cred params alg',
      }),
    ).toContain('暗号方式に対応していません');

    expect(
      toPasskeyErrorMessage({
        code: 'ERROR_MALFORMED_PUBKEYCREDPARAMS',
        message: 'Malformed pubkey cred params',
      }),
    ).toContain('暗号方式に対応していません');

    expect(
      toPasskeyErrorMessage({
        name: 'AuthSessionMissingError',
        message: 'Auth session missing!',
      }),
    ).toContain('再度ログインしてください');

    expect(
      toPasskeyErrorMessage({
        code: 'over_request_rate_limit',
        message: 'Too many requests',
      }),
    ).toBe('試行回数が多すぎます。しばらく待ってから再度お試しください。');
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

  it('fetches, enables, disables, regenerates, summarizes, and imports quiz shares via Supabase', async () => {
    const shareRow = {
      id: 'share-1',
      quiz_id: 'quiz-1',
      token: 'tok-abc',
      is_active: true,
      created_at: '2026-11-17T00:00:00Z',
      updated_at: '2026-11-17T00:00:00Z',
    };
    const shareMapped = {
      id: 'share-1',
      quizId: 'quiz-1',
      token: 'tok-abc',
      isActive: true,
      createdAt: '2026-11-17T00:00:00Z',
      updatedAt: '2026-11-17T00:00:00Z',
    };

    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: vi.fn().mockResolvedValue({ data: shareRow, error: null }),
    };

    const rpc = vi.fn(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'enable_quiz_share') return { data: shareMapped, error: null };
      if (fn === 'disable_quiz_share') return { data: { ...shareMapped, isActive: false }, error: null };
      if (fn === 'regenerate_quiz_share') {
        return { data: { ...shareMapped, token: 'tok-new' }, error: null };
      }
      if (fn === 'get_shared_quiz_summary') {
        return { data: { title: '共有問題集', questionCount: 5 }, error: null };
      }
      if (fn === 'import_shared_quiz') {
        expect(params).toEqual({ p_token: 'tok-abc' });
        return {
          data: {
            quizId: 'quiz-copy-1',
            title: '共有問題集',
            questionCount: 5,
            status: 'imported',
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const repo = new SupabaseQuizRepository({
      from: () => builder,
      rpc,
    } as unknown as SupabaseClient);

    expect(await repo.getShare('quiz-1', 'u1')).toEqual(shareMapped);
    expect(await repo.enableShare('quiz-1', 'u1')).toEqual(shareMapped);
    expect(await repo.disableShare('quiz-1', 'u1')).toMatchObject({ isActive: false });
    expect(await repo.regenerateShare('quiz-1', 'u1')).toMatchObject({ token: 'tok-new' });
    expect(await repo.getSharedQuizSummary('  ')).toBeNull();
    expect(await repo.getSharedQuizSummary('tok-abc')).toEqual({
      title: '共有問題集',
      questionCount: 5,
    });
    await expect(repo.importByShareToken('  ', 'u2')).rejects.toThrow('共有リンクが見つからない');
    expect(await repo.importByShareToken(' tok-abc ', 'u2')).toEqual({
      quizId: 'quiz-copy-1',
      title: '共有問題集',
      questionCount: 5,
      status: 'imported',
    });
  });
});
