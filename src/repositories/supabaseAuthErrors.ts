/** Thrown by signUp when email confirmation is required before a session is issued. */
export class EmailConfirmationRequiredError extends Error {
  constructor(
    message = '確認メールを送信しました。メール内のリンクを開いてから、ログインしてください。',
  ) {
    super(message);
    this.name = 'EmailConfirmationRequiredError';
  }
}

/** Map Supabase Auth error messages to the Japanese messages the UI shows. */
export function toAuthErrorMessage(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('access_denied') || m.includes('user denied')) {
    return 'Googleログインがキャンセルされました。';
  }
  if (
    m.includes('provider is not enabled') ||
    m.includes('provider_disabled') ||
    m.includes('oauth_provider_not_supported')
  ) {
    return 'Googleログインは現在有効になっていません。Supabaseダッシュボードの設定を確認してください。';
  }
  if (m.includes('bad_oauth_state') || m.includes('bad_oauth_callback')) {
    return '認証のコールバック処理に失敗しました。もう一度お試しください。';
  }
  if (m.includes('invalid login credentials')) {
    return 'メールアドレスまたはパスワードが正しくありません。';
  }
  if (m.includes('already registered') || m.includes('already been registered')) {
    return 'このメールアドレスは既に登録されています。';
  }
  if (m.includes('email not confirmed')) {
    return 'メールアドレスの確認が完了していません。届いたメールのリンクを開いてください。';
  }
  if (m.includes('rate limit')) {
    return '試行回数が多すぎます。しばらく待ってから再度お試しください。';
  }
  if (m.includes('password')) {
    return 'パスワードは6文字以上で入力してください。';
  }
  if (m.includes('email')) {
    return '有効なメールアドレスを入力してください。';
  }
  return message;
}

export const OAUTH_REQUEST_EXPIRED_MESSAGE =
  '連携の受付が見つからないか、期限が切れています。ChatGPT や Claude から連携をやり直してください。';

/** Map errors from the OAuth consent endpoints to user-friendly Japanese messages. */
export function toOAuthConsentErrorMessage(error: { code?: string } | null): string {
  // validation_failed: the request was already approved or denied.
  if (error?.code === 'oauth_authorization_not_found' || error?.code === 'validation_failed') {
    return OAUTH_REQUEST_EXPIRED_MESSAGE;
  }
  return '連携の処理に失敗しました。ページを再読み込みして、もう一度お試しください。';
}

/** Map errors from OAuth grant list / revoke endpoints to user-friendly Japanese messages. */
export function toOAuthGrantErrorMessage(
  error: { code?: string; name?: string; message?: string } | null,
  action: 'list' | 'revoke',
): string {
  const name = (error?.name ?? '').toLowerCase();
  const message = (error?.message ?? '').toLowerCase();
  if (name === 'authsessionmissingerror' || message.includes('auth session missing')) {
    return 'ログインセッションの有効期限が切れました。再度ログインしてください。';
  }
  if (action === 'revoke') {
    return '連携を解除できませんでした。時間をおいて再度お試しください。';
  }
  return '連携中のアプリを取得できませんでした。時間をおいて再度お試しください。';
}

/** Map WebAuthn and Supabase Passkey errors to user-friendly Japanese messages. */
export function toPasskeyErrorMessage(error: unknown): string {
  if (typeof error === 'string') {
    return toPasskeyErrorMessage({ message: error });
  }
  if (!error || typeof error !== 'object') {
    return 'パスキー認証に失敗しました。';
  }

  const errObj = error as {
    code?: string;
    name?: string;
    message?: string;
    cause?: { name?: string };
  };
  const code = (errObj.code ?? '').toLowerCase();
  const name = (errObj.name ?? '').toLowerCase();
  const causeName = (errObj.cause?.name ?? '').toLowerCase();
  const msg = (errObj.message ?? '').toLowerCase();

  if (
    name === 'notallowederror' ||
    causeName === 'notallowederror' ||
    msg.includes('notallowederror') ||
    msg.includes('timed out or was not allowed')
  ) {
    return 'パスキーの操作がキャンセルされたか、タイムアウトしました。';
  }
  if (
    code === 'error_ceremony_aborted' ||
    name === 'aborterror' ||
    causeName === 'aborterror'
  ) {
    return 'パスキーの処理が中断されました。もう一度お試しください。';
  }
  if (code === 'error_authenticator_general_error') {
    return '認証器でエラーが発生しました。端末の認証設定を確認してもう一度お試しください。';
  }
  if (
    code === 'error_authenticator_no_supported_pubkeycredparams_alg' ||
    code === 'error_malformed_pubkeycredparams'
  ) {
    return 'ご利用の認証器はこのパスキーの暗号方式に対応していません。';
  }
  if (code === 'error_authenticator_previously_registered') {
    return 'この認証器のパスキーは既に登録されています。';
  }
  if (code === 'error_invalid_domain' || code === 'error_invalid_rp_id') {
    return 'このドメインではパスキーを使用できません（Relying Party設定を確認してください）。';
  }
  if (
    code === 'error_authenticator_missing_discoverable_credential_support' ||
    code === 'error_authenticator_missing_user_verification_support'
  ) {
    return 'ご利用の認証器はパスキーの要件（生体認証・PIN等）に対応していません。';
  }
  if (code === 'webauthn_challenge_expired' || msg.includes('challenge_expired')) {
    return 'パスキー認証の有効期限が切れました。もう一度お試しください。';
  }
  if (msg.includes('browser does not support webauthn')) {
    return 'このブラウザはパスキー（WebAuthn）に対応していません。';
  }
  if (
    code === 'provider_disabled' ||
    (msg.includes('passkey') && (msg.includes('disabled') || msg.includes('not enabled') || msg.includes('not supported')))
  ) {
    return 'パスキー認証が有効になっていません。SupabaseダッシュボードのPasskeys設定を確認してください。';
  }
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials') || msg.includes('passkey not found')) {
    return '登録済みのパスキーが見つからないか、認証に失敗しました。';
  }
  if (name === 'authsessionmissingerror' || msg.includes('auth session missing')) {
    return 'ログインセッションの有効期限が切れました。再度ログインしてください。';
  }
  if (code === 'over_request_rate_limit') {
    return '試行回数が多すぎます。しばらく待ってから再度お試しください。';
  }
  return errObj.message ? toAuthErrorMessage(errObj.message) : 'パスキー認証に失敗しました。';
}
