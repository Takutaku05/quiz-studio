import { describe, expect, it } from 'vitest';
import {
  AI_CONNECT_GUIDES,
  DEFAULT_MCP_SERVER_URL,
  formatOAuthGrantName,
  resolveMcpServerUrl,
} from './aiConnect';

describe('aiConnect domain helpers', () => {
  describe('resolveMcpServerUrl', () => {
    it('returns the default production MCP URL when env is empty or omitted', () => {
      expect(resolveMcpServerUrl()).toBe(DEFAULT_MCP_SERVER_URL);
      expect(resolveMcpServerUrl('')).toBe(DEFAULT_MCP_SERVER_URL);
      expect(resolveMcpServerUrl('   ')).toBe(DEFAULT_MCP_SERVER_URL);
    });

    it('uses a valid https URL from env', () => {
      expect(resolveMcpServerUrl('https://custom.example.com/mcp')).toBe(
        'https://custom.example.com/mcp',
      );
      expect(resolveMcpServerUrl('  https://custom.example.com/mcp  ')).toBe(
        'https://custom.example.com/mcp',
      );
    });

    it('falls back to default for non-https or invalid URLs', () => {
      expect(resolveMcpServerUrl('http://insecure.example.com/mcp')).toBe(DEFAULT_MCP_SERVER_URL);
      expect(resolveMcpServerUrl('javascript:alert(1)')).toBe(DEFAULT_MCP_SERVER_URL);
      expect(resolveMcpServerUrl('not-a-url')).toBe(DEFAULT_MCP_SERVER_URL);
    });
  });

  describe('formatOAuthGrantName', () => {
    it('returns trimmed client name when present', () => {
      expect(formatOAuthGrantName('ChatGPT')).toBe('ChatGPT');
      expect(formatOAuthGrantName('  Claude  ')).toBe('Claude');
    });

    it('falls back to a generic Japanese label when empty or nullish', () => {
      expect(formatOAuthGrantName('')).toBe('連携アプリ');
      expect(formatOAuthGrantName('   ')).toBe('連携アプリ');
      expect(formatOAuthGrantName(null)).toBe('連携アプリ');
      expect(formatOAuthGrantName(undefined)).toBe('連携アプリ');
    });
  });

  describe('AI_CONNECT_GUIDES', () => {
    it('includes setup steps and links for both ChatGPT and Claude', () => {
      expect(AI_CONNECT_GUIDES.chatgpt.label).toBe('ChatGPT');
      expect(AI_CONNECT_GUIDES.chatgpt.settingsUrl).toBe('https://chatgpt.com/plugins');
      expect(AI_CONNECT_GUIDES.chatgpt.steps.length).toBeGreaterThanOrEqual(3);

      expect(AI_CONNECT_GUIDES.claude.label).toBe('Claude');
      expect(AI_CONNECT_GUIDES.claude.settingsUrl).toBe('https://claude.ai/settings/connectors');
      expect(AI_CONNECT_GUIDES.claude.steps.length).toBeGreaterThanOrEqual(3);
    });
  });
});
