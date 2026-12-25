import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPasskeyPromptDone, rememberPasskeyPromptDone } from './passkeyPrompt';

describe('passkeyPrompt', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('remembers each user separately in localStorage', () => {
    expect(isPasskeyPromptDone('user-a')).toBe(false);

    rememberPasskeyPromptDone('user-a');

    expect(isPasskeyPromptDone('user-a')).toBe(true);
    expect(isPasskeyPromptDone('user-b')).toBe(false);
    expect(localStorage.getItem('quiz-studio:passkey-prompt-done:user-a')).not.toBeNull();
  });

  it('remembers until the page is reloaded when localStorage cannot be read or written', () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    expect(isPasskeyPromptDone('blocked-user')).toBe(false);

    rememberPasskeyPromptDone('blocked-user');

    expect(isPasskeyPromptDone('blocked-user')).toBe(true);
    expect(isPasskeyPromptDone('another-blocked-user')).toBe(false);
  });
});
