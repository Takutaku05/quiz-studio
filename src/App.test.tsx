import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { buildQuestion } from './test/fixtures';
import { renderWithApp } from './test/renderWithApp';
import {
  createTestRepositories,
  EmittingAuthRepository,
  seedQuiz,
  signUpUser,
} from './test/repositories';

describe('App route protection & auth state sync', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('redirects unauthenticated users from / to /login', async () => {
    const repositories = createTestRepositories();

    renderWithApp(<AppRoutes />, { repositories });

    expect(
      await screen.findByText('アカウントにログインして学習を始める'),
    ).toBeInTheDocument();
  });

  it('redirects /login to / when onAuthStateChange emits a signed-in user', async () => {
    const authRepository = new EmittingAuthRepository();
    const repositories = createTestRepositories({ authRepository });

    renderWithApp(<AppRoutes />, { repositories, initialEntries: ['/login'] });

    expect(
      await screen.findByText('アカウントにログインして学習を始める'),
    ).toBeInTheDocument();

    authRepository.emit({
      id: 'google-u1',
      email: 'google@example.com',
      createdAt: '2026-11-13T00:00:00Z',
    });

    expect(await screen.findByText('マイ問題集')).toBeInTheDocument();
  });

  it('preserves OAuth redirect error across redirect from / to /login', async () => {
    window.history.replaceState(
      null,
      '',
      '/?error=access_denied&error_description=User+denied+access',
    );
    const repositories = createTestRepositories();

    renderWithApp(<AppRoutes />, { repositories });

    expect(
      await screen.findByText('Googleログインがキャンセルされました。'),
    ).toBeInTheDocument();
  });

  it('auto-imports shared quiz after signing up from a /share/:token link', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories, 'creator@example.com');
    const sharedQuiz = await seedQuiz(repositories, owner.id, {
      title: '友だち共有クイズ',
      questions: [buildQuestion({ question: '日本の首都は？', choice1: '東京', choice2: '大阪' })],
    });
    const share = await repositories.quizRepository.enableShare(sharedQuiz.id, owner.id);
    await repositories.authRepository.signOut();

    renderWithApp(<AppRoutes />, { repositories, initialEntries: [`/share/${share.token}`] });

    expect(
      await screen.findByText(/ログインまたは新規登録すると自動でインポートされます/),
    ).toBeInTheDocument();
    expect(await screen.findByText('友だち共有クイズ')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '新規登録はこちら' }));
    await user.type(screen.getByLabelText('メールアドレス'), 'friend@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123');
    await user.click(screen.getByRole('button', { name: 'アカウント登録' }));

    expect(
      await screen.findByText('「友だち共有クイズ」（1問）をマイ問題集にインポートしました。'),
    ).toBeInTheDocument();
    expect(await screen.findByText('友だち共有クイズ')).toBeInTheDocument();
  });

  it('auto-imports shared quiz after signing in via existing account or Google OAuth callback', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories, 'owner-oauth@example.com');
    const sharedQuiz = await seedQuiz(repositories, owner.id, {
      title: 'OAuth共有クイズ',
      questions: [buildQuestion()],
    });
    const share = await repositories.quizRepository.enableShare(sharedQuiz.id, owner.id);
    await signUpUser(repositories, 'existing@example.com');
    await repositories.authRepository.signOut();

    renderWithApp(<AppRoutes />, { repositories, initialEntries: [`/share/${share.token}`] });

    expect(await screen.findByText('OAuth共有クイズ')).toBeInTheDocument();

    await user.type(screen.getByLabelText('メールアドレス'), 'existing@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123');
    await user.click(screen.getByRole('button', { name: 'ログイン' }));

    await waitFor(() => {
      expect(
        screen.getByText('「OAuth共有クイズ」（1問）をマイ問題集にインポートしました。'),
      ).toBeInTheDocument();
    });
  });

  it('redirects /login?redirect=/share/:token to /share/:token when onAuthStateChange emits OAuth user', async () => {
    const authRepository = new EmittingAuthRepository();
    const repositories = createTestRepositories({ authRepository });
    const owner = await signUpUser(repositories, 'oauth-creator@example.com');
    const sharedQuiz = await seedQuiz(repositories, owner.id, {
      title: 'Google経由インポート',
      questions: [buildQuestion()],
    });
    const share = await repositories.quizRepository.enableShare(sharedQuiz.id, owner.id);

    renderWithApp(<AppRoutes />, {
      repositories,
      initialEntries: [`/login?redirect=${encodeURIComponent(`/share/${share.token}`)}`],
    });

    expect(await screen.findByText('Google経由インポート')).toBeInTheDocument();

    authRepository.emit({
      id: 'google-recipient-1',
      email: 'google-recipient@example.com',
      createdAt: '2026-11-17T00:00:00Z',
    });

    expect(
      await screen.findByText('「Google経由インポート」（1問）をマイ問題集にインポートしました。'),
    ).toBeInTheDocument();
  });

  it('returns to the OAuth consent screen after signing in', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'consent@example.com');
    await repositories.authRepository.signOut();

    renderWithApp(<AppRoutes />, {
      repositories,
      initialEntries: ['/oauth/consent?authorization_id=auth-1'],
    });

    await user.type(await screen.findByLabelText('メールアドレス'), 'consent@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123');
    await user.click(screen.getByRole('button', { name: 'ログイン' }));

    // localStorage 版は連携に対応していないため、許可画面はその旨を表示する
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ChatGPT・Claude との連携に対応していません',
    );
  });

  it('offers a passkey only after the shared quiz is imported, and keeps the import notice', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories, 'owner@example.com');
    const sharedQuiz = await seedQuiz(repositories, owner.id, { title: '共有クイズ' });
    const share = await repositories.quizRepository.enableShare(sharedQuiz.id, owner.id);
    await signUpUser(repositories, 'friend@example.com');
    await repositories.authRepository.signOut();
    vi.spyOn(repositories.authRepository, 'isPasskeySupported').mockReturnValue(true);
    vi.spyOn(repositories.authRepository, 'listPasskeys').mockResolvedValue([]);
    let startImport!: () => void;
    const importShared = repositories.quizRepository.importByShareToken.bind(
      repositories.quizRepository,
    );
    vi.spyOn(repositories.quizRepository, 'importByShareToken').mockImplementation(
      async (...args) => {
        await new Promise<void>((resolve) => (startImport = resolve));
        return importShared(...args);
      },
    );

    renderWithApp(<AppRoutes />, { repositories, initialEntries: [`/share/${share.token}`] });
    await user.type(await screen.findByLabelText('メールアドレス'), 'friend@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123');
    await user.click(screen.getByRole('button', { name: 'ログイン' }));

    expect(await screen.findByText('共有された問題集を読み込んでいます')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    startImport();

    expect(
      await screen.findByRole('dialog', { name: 'パスキーを登録しませんか？' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'あとで設定する' }));
    expect(
      screen.getByText('「共有クイズ」（1問）をマイ問題集にインポートしました。'),
    ).toBeInTheDocument();
  });
});
