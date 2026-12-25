import { describe, expect, it } from 'vitest';
import { toAuthErrorMessage, toPasskeyErrorMessage } from './supabaseAuthErrors';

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

  it.each([
    ['User denied access', 'Googleログインがキャンセルされました。'],
    ['provider_disabled', 'Googleログインは現在有効になっていません。Supabaseダッシュボードの設定を確認してください。'],
    ['oauth_provider_not_supported', 'Googleログインは現在有効になっていません。Supabaseダッシュボードの設定を確認してください。'],
    ['bad_oauth_callback', '認証のコールバック処理に失敗しました。もう一度お試しください。'],
    ['A user with this email address has already been registered', 'このメールアドレスは既に登録されています。'],
    ['Email not confirmed', 'メールアドレスの確認が完了していません。届いたメールのリンクを開いてください。'],
    ['Password should be at least 6 characters', 'パスワードは6文字以上で入力してください。'],
    ['Unable to validate email address: invalid format', '有効なメールアドレスを入力してください。'],
  ])('maps "%s"', (message, expected) => {
    expect(toAuthErrorMessage(message)).toBe(expected);
  });

  it('returns unknown messages unchanged', () => {
    expect(toAuthErrorMessage('Network Down')).toBe('Network Down');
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

  it.each([
    ['a missing error', null, 'パスキー認証に失敗しました。'],
    ['an error without a message', {}, 'パスキー認証に失敗しました。'],
    ['an unsupported authenticator', { code: 'ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT' }, 'ご利用の認証器はパスキーの要件（生体認証・PIN等）に対応していません。'],
    ['an unsupported browser', { message: 'Browser does not support WebAuthn' }, 'このブラウザはパスキー（WebAuthn）に対応していません。'],
    ['disabled passkeys', { message: 'Passkey sign-in is disabled' }, 'パスキー認証が有効になっていません。SupabaseダッシュボードのPasskeys設定を確認してください。'],
    ['an unknown passkey', { code: 'invalid_credentials' }, '登録済みのパスキーが見つからないか、認証に失敗しました。'],
    ['an auth error, by its message', { message: 'Email not confirmed' }, 'メールアドレスの確認が完了していません。届いたメールのリンクを開いてください。'],
    ['a string', 'Network Down', 'Network Down'],
  ])('maps %s', (_case, error, expected) => {
    expect(toPasskeyErrorMessage(error)).toBe(expected);
  });
});
