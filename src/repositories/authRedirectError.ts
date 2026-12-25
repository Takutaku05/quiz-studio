import { toAuthErrorMessage } from './supabaseAuthErrors';

const AUTH_REDIRECT_ERROR_KEYS = ['error', 'error_code', 'error_description'] as const;

/**
 * Purely reads OAuth redirect error parameters from the current URL (query or hash)
 * and returns a localized Japanese error message, or null when absent.
 */
export function readAuthRedirectError(): string | null {
  if (typeof window === 'undefined') return null;

  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
  const error = url.searchParams.get('error') ?? hashParams.get('error');
  const errorCode = url.searchParams.get('error_code') ?? hashParams.get('error_code');
  const errorDescription =
    url.searchParams.get('error_description') ?? hashParams.get('error_description');

  if (!error && !errorCode && !errorDescription) {
    return null;
  }

  const raw = [errorCode, error, errorDescription].filter(Boolean).join(' ');
  const mapped = toAuthErrorMessage(raw);
  return mapped === raw ? (errorDescription ?? errorCode ?? error) : mapped;
}

/**
 * Removes OAuth redirect error parameters (query and hash) from browser history.
 */
export function clearAuthRedirectErrorParams(): void {
  if (typeof window === 'undefined') return;

  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
  const hasQueryError = AUTH_REDIRECT_ERROR_KEYS.some((key) => url.searchParams.has(key));
  const hasHashError = AUTH_REDIRECT_ERROR_KEYS.some((key) => hashParams.has(key));

  if (!hasQueryError && !hasHashError) {
    return;
  }

  for (const key of AUTH_REDIRECT_ERROR_KEYS) {
    url.searchParams.delete(key);
    if (hasHashError) {
      hashParams.delete(key);
    }
  }
  if (hasHashError) {
    const nextHash = hashParams.toString();
    url.hash = nextHash ? `#${nextHash}` : '';
  }
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

/**
 * Extract OAuth redirect error parameters from the current URL (query or hash),
 * clean them from browser history, and return a localized Japanese error message.
 */
export function consumeAuthRedirectError(): string | null {
  const message = readAuthRedirectError();
  clearAuthRedirectErrorParams();
  return message;
}
