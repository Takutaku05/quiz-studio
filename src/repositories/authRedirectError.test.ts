import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAuthRedirectErrorParams,
  readAuthRedirectError,
} from './authRedirectError';

/** AppContext と同じ順で、読み取ってから URL を掃除する。 */
function readAndClear() {
  const message = readAuthRedirectError();
  clearAuthRedirectErrorParams();
  return message;
}

describe('authRedirectError', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('returns null when no auth error params are present', () => {
    window.history.replaceState(null, '', '/login');
    expect(readAndClear()).toBeNull();
  });

  it('extracts OAuth query error, maps it to Japanese, and cleans URL params', () => {
    window.history.replaceState(
      null,
      '',
      '/login?error=access_denied&error_description=User+denied+access&keep=1',
    );
    expect(readAndClear()).toBe('Googleログインがキャンセルされました。');
    expect(window.location.pathname).toBe('/login');
    expect(window.location.search).toBe('?keep=1');
  });

  it('extracts OAuth hash error and cleans hash params', () => {
    window.history.replaceState(
      null,
      '',
      '/login#error=server_error&error_code=bad_oauth_state&error_description=Invalid+state',
    );
    expect(readAndClear()).toBe(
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

  it.each([
    ['the description', '/login?error=server_error&error_code=500&error_description=Try+again', 'Try again'],
    ['the code without a description', '/login?error=server_error&error_code=500', '500'],
    ['the error when it is the only value', '/login#error=server_error', 'server_error'],
    ['the query before the hash', '/login?error=from_query#error=from_hash', 'from_query'],
  ])('shows %s when no Japanese message matches', (_case, url, expected) => {
    window.history.replaceState(null, '', url);
    expect(readAuthRedirectError()).toBe(expected);
  });

  it('keeps the history state and unrelated hash params when cleaning', () => {
    window.history.replaceState({ key: 'k1' }, '', '/login?a=1&error=x#error_code=y&b=2');
    clearAuthRedirectErrorParams();
    expect(window.location.href).toBe(`${window.location.origin}/login?a=1#b=2`);
    expect(window.history.state).toEqual({ key: 'k1' });
  });

  it('leaves a URL without error params as it is', () => {
    window.history.replaceState(null, '', '/login?a=1#section');
    const replaceState = vi.spyOn(window.history, 'replaceState');
    try {
      clearAuthRedirectErrorParams();
      expect(replaceState).not.toHaveBeenCalled();
    } finally {
      replaceState.mockRestore();
    }
  });
});
