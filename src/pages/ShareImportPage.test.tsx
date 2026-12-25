import { act, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ImportSharedQuizResult } from '../domain/types';
import { getPendingShareToken } from '../lib/shareRedirect';
import { buildQuestion } from '../test/fixtures';
import { renderRoutes } from '../test/renderWithApp';
import {
  createTestRepositories,
  EmittingAuthRepository,
  seedQuiz,
  signUpUser,
} from '../test/repositories';
import { ShareImportPage } from './ShareImportPage';

function DashboardEcho() {
  const location = useLocation();
  const state = location.state as { importNotice?: ImportSharedQuizResult } | null;
  return (
    <div>
      <p>Dashboard Target</p>
      {state?.importNotice && (
        <p data-testid="notice">
          {state.importNotice.status}:{state.importNotice.title}:{state.importNotice.questionCount}
        </p>
      )}
    </div>
  );
}

function LoginEcho() {
  const location = useLocation();
  return <p data-testid="login-redirect">{`${location.pathname}${location.search}`}</p>;
}

describe('ShareImportPage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('redirects unauthenticated users to /login?redirect=/share/:token and stores pending token', async () => {
    const repositories = createTestRepositories();

    renderRoutes(
      { '/share/:token': <ShareImportPage />, '/login': <LoginEcho /> },
      { repositories, initialEntries: ['/share/tok-xyz'] },
    );

    expect(await screen.findByTestId('login-redirect')).toHaveTextContent(
      '/login?redirect=%2Fshare%2Ftok-xyz',
    );
    expect(getPendingShareToken()).toBe('tok-xyz');
  });

  it('auto-imports the shared quiz when authenticated and navigates to / with notice', async () => {
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories, 'owner-share@example.com');
    const quiz = await seedQuiz(repositories, owner.id, {
      title: '自動インポート問題集',
      questions: [buildQuestion({ choice1: '1', choice2: '2' })],
    });
    const share = await repositories.quizRepository.enableShare(quiz.id, owner.id);
    await signUpUser(repositories, 'reader@example.com');

    renderRoutes(
      { '/share/:token': <ShareImportPage />, '/': <DashboardEcho /> },
      { repositories, initialEntries: [`/share/${share.token}`] },
    );

    await waitFor(() => {
      expect(screen.getByText('Dashboard Target')).toBeInTheDocument();
    });
    expect(screen.getByTestId('notice')).toHaveTextContent('imported:自動インポート問題集:1');
    expect(getPendingShareToken()).toBeNull();
  });

  it('displays an error message when the share token is invalid or disabled', async () => {
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'reader2@example.com');

    renderRoutes(
      { '/share/:token': <ShareImportPage />, '/': <DashboardEcho /> },
      { repositories, initialEntries: ['/share/nonexistent-token'] },
    );

    expect(
      await screen.findByText('問題集をインポートできませんでした'),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('共有リンクが見つからない');
    expect(screen.getByRole('link', { name: 'ダッシュボードへ戻る' })).toHaveAttribute('href', '/');
  });

  it('completes the import even if auth re-emits a fresh user object mid-request', async () => {
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories, 'owner-reemit@example.com');
    const quiz = await seedQuiz(repositories, owner.id, {
      title: '再通知クイズ',
      questions: [buildQuestion()],
    });
    const share = await repositories.quizRepository.enableShare(quiz.id, owner.id);
    const friend = await signUpUser(repositories, 'friend-reemit@example.com');

    // Mimic Supabase emitting INITIAL_SESSION / SIGNED_IN with distinct User objects.
    const authRepository = new EmittingAuthRepository(friend);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalImport = repositories.quizRepository.importByShareToken.bind(
      repositories.quizRepository,
    );
    repositories.quizRepository.importByShareToken = async (token, userId) => {
      await gate;
      return originalImport(token, userId);
    };

    renderRoutes(
      { '/share/:token': <ShareImportPage />, '/': <DashboardEcho /> },
      {
        repositories: { ...repositories, authRepository },
        initialEntries: [`/share/${share.token}`],
      },
    );

    await screen.findByText('共有された問題集を読み込んでいます');
    authRepository.emit(friend);
    await act(async () => {
      release();
    });

    expect(await screen.findByTestId('notice')).toHaveTextContent('imported:再通知クイズ:1');
  });
});
