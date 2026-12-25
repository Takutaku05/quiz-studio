import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';

/** Supabase Auth の URL。トークンの発行元であり、ChatGPT に案内するログイン先でもある。 */
export function supabaseIssuer(supabaseUrl: string): string {
  return new URL('/auth/v1', supabaseUrl).href;
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/** Supabase の公開鍵。取得した鍵を使い回せるように、発行元ごとに1つだけ作る。 */
function getKeySet(issuer: string) {
  let keySet = keySets.get(issuer);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
    keySets.set(issuer, keySet);
  }
  return keySet;
}

/** `verifySupabaseToken` で確かめたトークンの、本人の ID。 */
export function getUserId(authInfo: AuthInfo): string {
  return authInfo.extra?.userId as string;
}

/** 公開鍵を取得できなかったときのエラー。トークンの誤りではないため、再ログインでは直らない。 */
function isKeyFetchError(error: unknown): boolean {
  return (
    !(error instanceof errors.JOSEError) ||
    error instanceof errors.JWKSTimeout ||
    error instanceof errors.JWKSInvalid ||
    error.code === errors.JOSEError.code
  );
}

/**
 * Supabase Auth が連携アプリに発行したトークンかを確かめる。
 * トークンの誤りは `OAuthError`（401）、確認そのものの失敗はそのままのエラー（500）を投げる。
 */
export async function verifySupabaseToken(token: string, supabaseUrl: string): Promise<AuthInfo> {
  const issuer = supabaseIssuer(supabaseUrl);
  try {
    const { payload } = await jwtVerify(token, getKeySet(issuer), {
      issuer,
      audience: 'authenticated',
      algorithms: ['ES256', 'RS256'],
      requiredClaims: ['sub', 'exp', 'client_id'],
    });
    if (typeof payload.client_id !== 'string' || !payload.client_id) {
      throw new errors.JWTClaimValidationFailed('invalid client_id', payload, 'client_id');
    }
    return {
      token,
      clientId: payload.client_id,
      scopes: [],
      expiresAt: payload.exp,
      extra: { userId: payload.sub },
    };
  } catch (error) {
    if (isKeyFetchError(error)) {
      console.error('Failed to verify a token', error);
      throw error;
    }
    throw new OAuthError(OAuthErrorCode.InvalidToken, 'The access token is invalid or expired');
  }
}
