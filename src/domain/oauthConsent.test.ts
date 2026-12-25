import { describe, expect, it } from 'vitest';
import { identifyOAuthClient, isAuthorizationId } from './oauthConsent';

describe('identifyOAuthClient', () => {
  it.each([
    'https://chatgpt.com/connector_platform_oauth_redirect',
    'https://chatgpt.com/connector_platform_oauth_redirect?code=abc&state=xyz',
    'https://chatgpt.com/connector/oauth/AbC_12-3',
    'https://chatgpt.com/connector/oauth/AbC_12-3?error=access_denied',
  ])('identifies ChatGPT for %s', (url) => {
    expect(identifyOAuthClient(url)).toBe('ChatGPT');
  });

  it.each([
    'https://claude.ai/api/mcp/auth_callback',
    'https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz',
    'https://claude.ai/api/mcp/auth_callback?error=access_denied',
  ])('identifies Claude for %s', (url) => {
    expect(identifyOAuthClient(url)).toBe('Claude');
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
    'http://claude.ai/api/mcp/auth_callback',
    'https://claude.ai:8443/api/mcp/auth_callback',
    'https://claude.ai.evil.example/api/mcp/auth_callback',
    'https://evil-claude.ai/api/mcp/auth_callback',
    'https://sub.claude.ai/api/mcp/auth_callback',
    'https://claude.ai@evil.example/api/mcp/auth_callback',
    'https://evil.example/?next=https://claude.ai/api/mcp/auth_callback',
    'https://claude.ai/',
    'https://claude.ai/api/mcp/auth_callback/',
    'https://claude.ai/api/mcp/auth_callback/extra',
    'https://claude.ai/api/mcp/auth_callback/../other',
    'https://claude.ai/api/mcp/auth_callback%2Fextra',
    'http://localhost:3000/callback',
    'http://127.0.0.1:8080/callback',
    'javascript:alert(1)',
    '/connector_platform_oauth_redirect',
    '/api/mcp/auth_callback',
    '',
  ])('rejects %s', (url) => {
    expect(identifyOAuthClient(url)).toBeNull();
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
