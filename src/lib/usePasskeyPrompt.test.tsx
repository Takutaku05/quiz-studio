import { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PasskeyCredential } from '../domain/types';
import { LocalAuthRepository } from '../repositories/localStorageRepositories';
import { isPasskeyPromptDone, rememberPasskeyPromptDone } from './passkeyPrompt';
import { usePasskeyPrompt } from './usePasskeyPrompt';

const PASSKEY: PasskeyCredential = {
  id: 'pk-1',
  friendlyName: null,
  createdAt: '2026-12-01T00:00:00Z',
  lastUsedAt: null,
};

function createAuthRepository(passkeys: PasskeyCredential[] = []) {
  const authRepository = new LocalAuthRepository();
  vi.spyOn(authRepository, 'isPasskeySupported').mockReturnValue(true);
  const listPasskeys = vi.spyOn(authRepository, 'listPasskeys').mockResolvedValue(passkeys);
  return { authRepository, listPasskeys };
}

type Options = Parameters<typeof usePasskeyPrompt>[0];

function renderPrompt(options: Partial<Options> & Pick<Options, 'authRepository'>) {
  return renderHook((props: Options) => usePasskeyPrompt(props), {
    initialProps: { userId: 'u1', isInteracting: false, ...options },
  });
}

/** 判定に使う Promise の後続の処理まで終わらせる。 */
const settle = () => act(async () => {});

describe('usePasskeyPrompt', () => {
  it('opens for a user without passkeys, and only once after it is closed', async () => {
    const { authRepository, listPasskeys } = createAuthRepository();
    const first = renderPrompt({ authRepository });
    await waitFor(() => expect(first.result.current.isPromptOpen).toBe(true));
    expect(isPasskeyPromptDone('u1')).toBe(false);

    act(() => first.result.current.closePrompt());
    expect(first.result.current.isPromptOpen).toBe(false);
    first.unmount();

    const second = renderPrompt({ authRepository });
    await settle();
    expect(second.result.current.isPromptOpen).toBe(false);
    expect(listPasskeys).toHaveBeenCalledTimes(1);
  });

  it('opens again when the user left without closing it', async () => {
    const { authRepository } = createAuthRepository();
    const first = renderPrompt({ authRepository });
    await waitFor(() => expect(first.result.current.isPromptOpen).toBe(true));
    first.unmount();

    const second = renderPrompt({ authRepository });
    await waitFor(() => expect(second.result.current.isPromptOpen).toBe(true));
  });

  it('opens under StrictMode, which runs effects twice', async () => {
    const { authRepository } = createAuthRepository();
    const { result } = renderHook(
      () => usePasskeyPrompt({ userId: 'u1', authRepository, isInteracting: false }),
      { wrapper: StrictMode },
    );
    await waitFor(() => expect(result.current.isPromptOpen).toBe(true));
  });

  it('does not open for a user with a passkey, and does not ask the server again', async () => {
    const { authRepository, listPasskeys } = createAuthRepository([PASSKEY]);
    const first = renderPrompt({ authRepository });
    await waitFor(() => expect(isPasskeyPromptDone('u1')).toBe(true));
    expect(first.result.current.isPromptOpen).toBe(false);
    first.unmount();

    renderPrompt({ authRepository });
    await settle();
    expect(listPasskeys).toHaveBeenCalledTimes(1);
  });

  it('does not check when passkeys are unsupported or nobody is signed in', async () => {
    const unsupported = createAuthRepository();
    vi.spyOn(unsupported.authRepository, 'isPasskeySupported').mockReturnValue(false);
    const supported = createAuthRepository();

    const first = renderPrompt({ authRepository: unsupported.authRepository });
    const second = renderPrompt({ authRepository: supported.authRepository, userId: undefined });
    await settle();

    expect(first.result.current.isPromptOpen).toBe(false);
    expect(second.result.current.isPromptOpen).toBe(false);
    expect(unsupported.listPasskeys).not.toHaveBeenCalled();
    expect(supported.listPasskeys).not.toHaveBeenCalled();
  });

  it('stays closed when passkeys cannot be listed, and decides again next time', async () => {
    const { authRepository, listPasskeys } = createAuthRepository();
    listPasskeys.mockRejectedValueOnce(new Error('通信に失敗しました'));
    const first = renderPrompt({ authRepository });
    await settle();
    expect(first.result.current.isPromptOpen).toBe(false);
    first.unmount();

    const second = renderPrompt({ authRepository });
    await waitFor(() => expect(second.result.current.isPromptOpen).toBe(true));
  });

  it('does not interrupt a user who started something while it was checking', async () => {
    const { authRepository, listPasskeys } = createAuthRepository();
    let finish!: (passkeys: PasskeyCredential[]) => void;
    listPasskeys.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const props = { userId: 'u1', authRepository };
    const { result, rerender, unmount } = renderPrompt(props);

    // 判定が終わる前に閉じていても、そのダッシュボードでは出さない
    rerender({ ...props, isInteracting: true });
    rerender({ ...props, isInteracting: false });
    await act(async () => finish([]));
    expect(result.current.isPromptOpen).toBe(false);
    expect(isPasskeyPromptDone('u1')).toBe(false);
    unmount();

    const next = renderPrompt(props);
    await waitFor(() => expect(next.result.current.isPromptOpen).toBe(true));
  });

  it('decides for each user, ignoring a late answer for the previous one', async () => {
    const { authRepository, listPasskeys } = createAuthRepository();
    let finishFirst!: (passkeys: PasskeyCredential[]) => void;
    listPasskeys.mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)));
    rememberPasskeyPromptDone('u2');
    const props = { authRepository, isInteracting: false };
    const { result, rerender } = renderPrompt(props);

    rerender({ ...props, userId: 'u2' });
    await act(async () => finishFirst([PASSKEY]));
    expect(result.current.isPromptOpen).toBe(false);
    expect(isPasskeyPromptDone('u1')).toBe(false);

    rerender({ ...props, userId: 'u3' });
    await waitFor(() => expect(result.current.isPromptOpen).toBe(true));
    rerender({ ...props, userId: 'u2' });
    expect(result.current.isPromptOpen).toBe(false);
  });
});
