import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../domain/types';
import { LocalAuthRepository } from '../repositories/localStorageRepositories';
import type { AuthRepository } from '../repositories/types';
import {
  createTestRepositories,
  EmittingAuthRepository,
  signUpUser,
  TEST_PASSWORD,
} from '../test/repositories';
import { AppProvider, useApp } from './AppContext';

const ALICE: User = {
  id: 'alice',
  email: 'alice@example.com',
  createdAt: '2026-01-01T00:00:00Z',
};
const BOB: User = { id: 'bob', email: 'bob@example.com', createdAt: '2026-01-02T00:00:00Z' };

function renderUseApp(authRepository: AuthRepository = new LocalAuthRepository()) {
  const repositories = { ...createTestRepositories(), authRepository };
  return renderHook(() => useApp(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <AppProvider {...repositories}>{children}</AppProvider>
    ),
  });
}

async function renderLoadedApp(authRepository?: AuthRepository) {
  const view = renderUseApp(authRepository);
  await waitFor(() => expect(view.result.current.authLoading).toBe(false));
  return view;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useApp', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws outside AppProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useApp())).toThrow('useApp must be used within AppProvider');
  });

  it('falls back to the localStorage repositories when none are given', async () => {
    const owner = await signUpUser(createTestRepositories());
    const { result } = renderHook(() => useApp(), { wrapper: AppProvider });

    await waitFor(() => expect(result.current.user).toEqual(owner));
    await expect(result.current.quizRepository.listSummariesByUser(owner.id)).resolves.toEqual([]);
    await expect(result.current.studyRepository.listSessions(owner.id)).resolves.toEqual([]);
  });
});

describe('AppProvider: restoring the user', () => {
  it('stays loading until the current user is known', async () => {
    const authRepository = new LocalAuthRepository();
    const currentUser = deferred<User | null>();
    vi.spyOn(authRepository, 'getCurrentUser').mockReturnValue(currentUser.promise);
    const { result } = renderUseApp(authRepository);
    expect(result.current).toMatchObject({ user: null, authLoading: true });

    await act(async () => currentUser.resolve(ALICE));

    expect(result.current).toMatchObject({ user: ALICE, authLoading: false });
  });

  it('treats a failure to restore as signed out', async () => {
    const authRepository = new LocalAuthRepository();
    vi.spyOn(authRepository, 'getCurrentUser').mockRejectedValue(new Error('network down'));

    const { result } = await renderLoadedApp(authRepository);

    expect(result.current.user).toBeNull();
  });

  it.each([
    ['an older result', (d: ReturnType<typeof deferred<User | null>>) => d.resolve(null)],
    ['a failure', (d: ReturnType<typeof deferred<User | null>>) => d.reject(new Error('late'))],
  ])('keeps the user from an auth event when %s arrives later', async (_name, settle) => {
    const authRepository = new EmittingAuthRepository();
    const currentUser = deferred<User | null>();
    vi.spyOn(authRepository, 'getCurrentUser').mockReturnValue(currentUser.promise);
    const { result } = renderUseApp(authRepository);

    authRepository.emit(ALICE);
    expect(result.current).toMatchObject({ user: ALICE, authLoading: false });
    await act(async () => settle(currentUser));

    expect(result.current.user).toEqual(ALICE);
  });
});

describe('AppProvider: auth events', () => {
  it('keeps the same user object when the same user is emitted again', async () => {
    const authRepository = new EmittingAuthRepository(ALICE);
    const { result } = await renderLoadedApp(authRepository);
    const before = result.current.user;

    authRepository.emit(ALICE);
    expect(result.current.user).toBe(before);
  });

  it('follows a switch to another user and a sign-out from another tab', async () => {
    const authRepository = new EmittingAuthRepository(ALICE);
    const { result } = await renderLoadedApp(authRepository);

    authRepository.emit(BOB);
    expect(result.current.user).toEqual(BOB);
    authRepository.emit(null);
    expect(result.current.user).toBeNull();
  });

  it('stops listening after unmounting', async () => {
    const authRepository = new LocalAuthRepository();
    const unsubscribe = vi.fn();
    vi.spyOn(authRepository, 'onAuthStateChange').mockReturnValue(unsubscribe);
    const { unmount } = await renderLoadedApp(authRepository);
    expect(unsubscribe).not.toHaveBeenCalled();

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('AppProvider: auth actions', () => {
  /** `onAuthStateChange` を持たないリポジトリ。通知に頼らず、操作の結果だけでユーザーが変わることを確かめる。 */
  function silentAuthRepository(overrides: Partial<AuthRepository> = {}): AuthRepository {
    const base = new LocalAuthRepository();
    return {
      getCurrentUser: () => base.getCurrentUser(),
      signUp: (email, password) => base.signUp(email, password),
      signIn: (email, password) => base.signIn(email, password),
      signInWithGoogle: () => base.signInWithGoogle(),
      signOut: () => base.signOut(),
      ...overrides,
    };
  }

  it('signs up, signs out, and signs back in', async () => {
    const { result } = await renderLoadedApp(silentAuthRepository());

    const created = await act(() => result.current.signUp('new@example.com', TEST_PASSWORD));
    expect(created.email).toBe('new@example.com');
    expect(result.current.user).toEqual(created);

    await act(() => result.current.signOut());
    expect(result.current.user).toBeNull();

    await act(() => result.current.signIn('new@example.com', TEST_PASSWORD));
    expect(result.current.user).toEqual(created);
  });

  it('passes the page to return to when signing up and when using Google', async () => {
    const signUp = vi.fn().mockResolvedValue(ALICE);
    const signInWithGoogle = vi.fn().mockResolvedValue(undefined);
    const { result } = await renderLoadedApp(silentAuthRepository({ signUp, signInWithGoogle }));

    await act(() => result.current.signInWithGoogle('/share/abc'));
    await act(() => result.current.signUp('a@example.com', TEST_PASSWORD, '/share/abc'));

    expect(signInWithGoogle).toHaveBeenCalledWith('/share/abc');
    expect(signUp).toHaveBeenCalledWith('a@example.com', TEST_PASSWORD, '/share/abc');
  });

  it('signs in with a passkey', async () => {
    const { result } = await renderLoadedApp(
      silentAuthRepository({ signInWithPasskey: async () => ALICE }),
    );
    await act(() => result.current.signInWithPasskey());
    expect(result.current.user).toEqual(ALICE);
  });

  it('explains when the repository has no passkey support', async () => {
    const { result } = await renderLoadedApp(silentAuthRepository());
    await act(() =>
      expect(result.current.signInWithPasskey()).rejects.toThrow(
        'パスキー認証はこの認証設定では利用できません。',
      ),
    );
  });

  it('signs in with a passkey chosen from the autofill suggestions', async () => {
    const waitForPasskeyAutofill = vi.fn().mockResolvedValue(ALICE);
    const { result } = await renderLoadedApp(silentAuthRepository({ waitForPasskeyAutofill }));
    const { signal } = new AbortController();

    const signedIn = await act(() => result.current.waitForPasskeyAutofill(signal));

    expect(waitForPasskeyAutofill).toHaveBeenCalledWith(signal);
    expect(signedIn).toEqual(ALICE);
    expect(result.current.user).toEqual(ALICE);
  });

  it('waits for nothing when the repository has no passkey autofill', async () => {
    const { result } = await renderLoadedApp(silentAuthRepository());
    const { signal } = new AbortController();
    await act(() =>
      expect(result.current.waitForPasskeyAutofill(signal)).resolves.toBeNull(),
    );
    expect(result.current.user).toBeNull();
  });

  it('leaves the user to the auth events when a passkey succeeds after the abort', async () => {
    // このリポジトリは認証状態を通知しないので、待機の結果を使わなければ BOB のまま変わらない
    const passkeyUser = deferred<User | null>();
    const { result } = await renderLoadedApp(
      silentAuthRepository({
        signIn: async () => BOB,
        waitForPasskeyAutofill: () => passkeyUser.promise,
      }),
    );
    const controller = new AbortController();

    const waiting = result.current.waitForPasskeyAutofill(controller.signal);
    controller.abort();
    await act(() => result.current.signIn('bob@example.com', TEST_PASSWORD));
    await act(async () => passkeyUser.resolve(ALICE));

    await expect(waiting).resolves.toBeNull();
    expect(result.current.user).toEqual(BOB);
  });

  it('keeps the user signed in when signing out fails', async () => {
    const { result } = await renderLoadedApp(
      silentAuthRepository({
        getCurrentUser: async () => ALICE,
        signOut: async () => {
          throw new Error('network down');
        },
      }),
    );
    await act(() => expect(result.current.signOut()).rejects.toThrow('network down'));
    expect(result.current.user).toEqual(ALICE);
  });
});

describe('AppProvider: OAuth redirect errors', () => {
  const CANCELLED = 'Googleログインがキャンセルされました。';

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  async function renderAfterCancelledOAuth() {
    window.history.replaceState(null, '', '/login?error=access_denied&redirect=%2Fshare%2Fabc');
    return renderLoadedApp();
  }

  it('reports the error once and removes it from the URL, keeping other parameters', async () => {
    const { result } = await renderAfterCancelledOAuth();
    expect(result.current.authError).toBe(CANCELLED);
    expect(window.location.search).toBe('?redirect=%2Fshare%2Fabc');
  });

  it('can be dismissed', async () => {
    const { result } = await renderAfterCancelledOAuth();
    act(() => result.current.clearAuthError());
    expect(result.current.authError).toBeNull();
  });

  it('clears the error when the next sign-in starts, even if that sign-in fails', async () => {
    const { result } = await renderAfterCancelledOAuth();
    await act(() =>
      expect(result.current.signIn('missing@example.com', TEST_PASSWORD)).rejects.toThrow(),
    );
    expect(result.current.authError).toBeNull();
  });

  it('keeps the error while waiting for a passkey, and clears it once signed in', async () => {
    window.history.replaceState(null, '', '/login?error=access_denied');
    const authRepository = new LocalAuthRepository();
    const waitForPasskeyAutofill = vi
      .spyOn(authRepository, 'waitForPasskeyAutofill')
      .mockResolvedValueOnce(null);
    const { result } = await renderLoadedApp(authRepository);
    const { signal } = new AbortController();

    await act(() => result.current.waitForPasskeyAutofill(signal));
    expect(result.current.authError).toBe(CANCELLED);

    waitForPasskeyAutofill.mockResolvedValueOnce(ALICE);
    await act(() => result.current.waitForPasskeyAutofill(signal));
    expect(result.current.authError).toBeNull();
  });
});
