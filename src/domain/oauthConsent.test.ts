import { describe, expect, it } from 'vitest';
import { isAuthorizationId, isChatGptRedirectUrl } from './oauthConsent';

describe('isChatGptRedirectUrl', () => {
  it.each([
    'https://chatgpt.com/connector_platform_oauth_redirect',
    'https://chatgpt.com/connector_platform_oauth_redirect?code=abc&state=xyz',
    'https://chatgpt.com/connector/oauth/AbC_12-3',
    'https://chatgpt.com/connector/oauth/AbC_12-3?error=access_denied',
  ])('accepts %s', (url) => {
    expect(isChatGptRedirectUrl(url)).toBe(true);
  });

  it.each([
    'http://chatgpt.com/connector_platform_oauth_redirect',
    'https://chatgpt.com:8443/connector_platform_oauth_redirect',
    'https://chatgpt.com.evil.example/connector_platform_oauth_redirect',
    'https://evil-chatgpt.com/connector_platform_oauth_redirect',
    'https://sub.chatgpt.com/connector_platform_oauth_redirect',
    'https://chatgpt.com@evil.example/connector_platform_oauth_redirect',
    'https://evil.example/?next=https://chatgpt.com/connector_platform_oauth_redirect',
    'https://chatgpt.com/',
    'https://chatgpt.com/g/some-gpt',
    'https://chatgpt.com/connector/oauth/',
    'https://chatgpt.com/connector/oauth/abc/../../../g/some-gpt',
    'https://chatgpt.com/connector/oauth/..%2F..%2Fg',
    'javascript:alert(1)',
    '/connector_platform_oauth_redirect',
    '',
  ])('rejects %s', (url) => {
    expect(isChatGptRedirectUrl(url)).toBe(false);
  });
});

describe('isAuthorizationId', () => {
  it.each(['abc123', 'a1B2-c3_d4', '3f0f1c7e-9a51-4a53-8c86-0d6f4a7f2b11'])('accepts %s', (id) => {
    expect(isAuthorizationId(id)).toBe(true);
  });

  it.each(['', ' ', '../user', 'a/b', 'a?b', 'a#b', 'a%2Fb'])('rejects "%s"', (id) => {
    expect(isAuthorizationId(id)).toBe(false);
  });
});
