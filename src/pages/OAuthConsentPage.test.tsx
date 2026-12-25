import { StrictMode } from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OAuthAuthorization, OAuthDecision } from '../domain/types';
import { redirectToExternal } from '../lib/externalRedirect';
import { renderRoutes } from '../test/renderWithApp';
import { createTestRepositories, EmittingAuthRepository } from '../test/repositories';
import { OAuthConsentPage } from './OAuthConsentPage';

vi.mock('../lib/externalRedirect', () => ({ redirectToExternal: vi.fn() }));

const USER = { id: 'u1', email: 'learner@example.com', createdAt: '2026-01-01T00:00:00Z' };
const CHATGPT_CALLBACK = 'https://chatgpt.com/connector/oauth/abc';
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const PENDING: OAuthAuthorization = { status: 'pending', redirectUri: CHATGPT_CALLBACK };

const CLIENTS = [
  ['ChatGPT', CHATGPT_CALLBACK],
  ['Claude', CLAUDE_CALLBACK],
] as const;

class OAuthAuthRepository extends EmittingAuthRepository {
  getOAuthAuthorization = vi.fn<(id: string) => Promise<OAuthAuthorization>>();
  decideOAuthAuthorization = vi.fn<(id: string, decision: OAuthDecision) => Promise<string>>();
}

function LoginEcho() {
  const location = useLocation();
  return <p data-testid="login">{`${location.pathname}${location.search}`}</p>;
}

function renderConsent(
  authRepository: EmittingAuthRepository,
  path = '/oauth/consent?authorization_id=auth-1',
) {
  return renderRoutes(
    {
      '/oauth/consent': (
        <StrictMode>
          <OAuthConsentPage />
        </StrictMode>
      ),
      '/login': <LoginEcho />,
    },
    { repositories: createTestRepositories({ authRepository }), initialEntries: [path] },
  );
}

describe('OAuthConsentPage', () => {
  let authRepository: OAuthAuthRepository;

  beforeEach(() => {
    authRepository = new OAuthAuthRepository(USER);
    authRepository.getOAuthAuthorization.mockResolvedValue(PENDING);
  });

  afterEach(() => {
    vi.mocked(redirectToExternal).mockReset();
  });

  it.each(CLIENTS)(
    'shows the account and what %s can and cannot do',
    async (clientName, callback) => {
      authRepository.getOAuthAuthorization.mockResolvedValue({
        status: 'pending',
        redirectUri: callback,
      });
      renderConsent(authRepository);

      expect(
        await screen.findByRole('heading', { name: `${clientName} との連携を許可しますか？` }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(`自分で ${clientName} から連携を始めた場合だけ許可してください。`),
      ).toBeInTheDocument();
      expect(screen.getByText('learner@example.com')).toBeInTheDocument();
      const allowed = screen.getByRole('list', { name: '許可すること' });
      expect(allowed).toHaveTextContent('問題集を追加する');
      expect(allowed).toHaveTextContent('問題集を編集する');
      expect(allowed).toHaveTextContent('削除した問題の学習履歴も消えます');
      const denied = screen.getByRole('list', { name: 'できないこと' });
      expect(denied).toHaveTextContent('問題集ごとの削除');
      expect(denied).not.toHaveTextContent('変更・削除');
      expect(redirectToExternal).not.toHaveBeenCalled();
    },
  );

  it.each<[string, string, string, OAuthDecision, string]>([
    ['ChatGPT', CHATGPT_CALLBACK, '許可する', 'approve', `${CHATGPT_CALLBACK}?code=xyz`],
    ['ChatGPT', CHATGPT_CALLBACK, '許可しない', 'deny', `${CHATGPT_CALLBACK}?error=access_denied`],
    ['Claude', CLAUDE_CALLBACK, '許可する', 'approve', `${CLAUDE_CALLBACK}?code=xyz`],
    ['Claude', CLAUDE_CALLBACK, '許可しない', 'deny', `${CLAUDE_CALLBACK}?error=access_denied`],
  ])(
    'returns to %s after "%s"',
    async (clientName, callback, label, decision, redirectUrl) => {
      authRepository.getOAuthAuthorization.mockResolvedValue({
        status: 'pending',
        redirectUri: callback,
      });
      authRepository.decideOAuthAuthorization.mockResolvedValue(redirectUrl);
      renderConsent(authRepository);

      await userEvent.click(await screen.findByRole('button', { name: label }));

      await waitFor(() => expect(redirectToExternal).toHaveBeenCalledWith(redirectUrl));
      expect(authRepository.decideOAuthAuthorization).toHaveBeenCalledExactlyOnceWith(
        'auth-1',
        decision,
      );
      expect(screen.getByText(`${clientName} に戻っています...`)).toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it('disables both buttons while the decision is being sent', async () => {
    authRepository.decideOAuthAuthorization.mockReturnValue(new Promise(() => {}));
    renderConsent(authRepository);

    await userEvent.click(await screen.findByRole('button', { name: '許可する' }));

    expect(screen.getByRole('button', { name: '許可する' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '許可しない' })).toBeDisabled();
  });

  it('shows why the decision failed and lets the user try again', async () => {
    authRepository.decideOAuthAuthorization.mockRejectedValueOnce(new Error('通信に失敗しました'));
    renderConsent(authRepository);

    await userEvent.click(await screen.findByRole('button', { name: '許可する' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('通信に失敗しました');
    expect(screen.getByRole('button', { name: '許可する' })).toBeEnabled();
    expect(redirectToExternal).not.toHaveBeenCalled();
  });

  it('ignores the result of a decision when the user has changed', async () => {
    let failDecision: (error: Error) => void = () => {};
    authRepository.decideOAuthAuthorization.mockReturnValue(
      new Promise((_resolve, reject) => {
        failDecision = reject;
      }),
    );
    renderConsent(authRepository);
    await userEvent.click(await screen.findByRole('button', { name: '許可する' }));

    authRepository.getOAuthAuthorization.mockRejectedValue(new Error('期限が切れています'));
    authRepository.emit({ ...USER, id: 'u2', email: 'other@example.com' });
    expect(await screen.findByRole('alert')).toHaveTextContent('期限が切れています');
    await act(async () => failDecision(new Error('前のユーザーのエラー')));

    expect(screen.getByRole('alert')).toHaveTextContent('期限が切れています');
  });

  it.each(CLIENTS)(
    'does not get stuck when the user comes back from %s with the back button',
    async (clientName, callback) => {
      authRepository.getOAuthAuthorization.mockResolvedValue({
        status: 'pending',
        redirectUri: callback,
      });
      authRepository.decideOAuthAuthorization.mockResolvedValue(`${callback}?code=xyz`);
      renderConsent(authRepository);
      await userEvent.click(await screen.findByRole('button', { name: '許可する' }));
      await screen.findByText(`${clientName} に戻っています...`);

      const pageShow = new Event('pageshow');
      Object.defineProperty(pageShow, 'persisted', { value: true });
      act(() => {
        window.dispatchEvent(pageShow);
      });

      expect(screen.getByText('連携の手続きは終わりました')).toBeInTheDocument();
      expect(screen.getByText(`続きは ${clientName} で操作してください。`)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'ダッシュボードへ戻る' })).toBeInTheDocument();
    },
  );

  it.each(CLIENTS)(
    'returns to %s without asking when it was already approved',
    async (clientName, callback) => {
      authRepository.getOAuthAuthorization.mockResolvedValue({
        status: 'approved',
        redirectUrl: `${callback}?code=xyz`,
      });
      renderConsent(authRepository);

      await waitFor(() => expect(redirectToExternal).toHaveBeenCalledWith(`${callback}?code=xyz`));
      expect(screen.getByText(`${clientName} に戻っています...`)).toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it.each<[string, OAuthAuthorization]>([
    ['pending', { status: 'pending', redirectUri: 'https://evil.example/callback' }],
    ['already approved', { status: 'approved', redirectUrl: 'https://evil.example/callback?code=x' }],
    ['localhost', { status: 'pending', redirectUri: 'http://localhost:3000/callback' }],
  ])('blocks a %s request that does not return to an allowed client', async (_label, authorization) => {
    authRepository.getOAuthAuthorization.mockResolvedValue(authorization);
    renderConsent(authRepository);

    expect(await screen.findByRole('alert')).toHaveTextContent('ChatGPT・Claude 以外');
    expect(screen.queryByRole('button', { name: '許可する' })).not.toBeInTheDocument();
    expect(redirectToExternal).not.toHaveBeenCalled();
  });

  it('does not follow an unexpected URL returned after approval', async () => {
    authRepository.decideOAuthAuthorization.mockResolvedValue('https://evil.example/?code=x');
    renderConsent(authRepository);

    await userEvent.click(await screen.findByRole('button', { name: '許可する' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ChatGPT・Claude 以外');
    expect(redirectToExternal).not.toHaveBeenCalled();
  });

  it('does not follow a redirect URL belonging to a different client after approval', async () => {
    authRepository.decideOAuthAuthorization.mockResolvedValue(`${CLAUDE_CALLBACK}?code=x`);
    renderConsent(authRepository);

    await userEvent.click(await screen.findByRole('button', { name: '許可する' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ChatGPT・Claude 以外');
    expect(redirectToExternal).not.toHaveBeenCalled();
  });

  it('shows the reason when the request cannot be loaded', async () => {
    authRepository.getOAuthAuthorization.mockRejectedValue(new Error('期限が切れています'));
    renderConsent(authRepository);

    expect(await screen.findByRole('alert')).toHaveTextContent('期限が切れています');
  });

  it.each(['/oauth/consent', '/oauth/consent?authorization_id=..%2Fuser'])(
    'does not send a missing or malformed id (%s)',
    async (path) => {
      renderConsent(authRepository, path);

      expect(await screen.findByRole('alert')).toHaveTextContent('連携の受付が見つからない');
      expect(authRepository.getOAuthAuthorization).not.toHaveBeenCalled();
    },
  );

  it('loads the request once even if the auth state is emitted again', async () => {
    renderConsent(authRepository);
    await screen.findByRole('button', { name: '許可する' });

    authRepository.emit({ ...USER, email: 'renamed@example.com' });

    expect(await screen.findByText('renamed@example.com')).toBeInTheDocument();
    expect(authRepository.getOAuthAuthorization).toHaveBeenCalledTimes(1);
  });

  it('sends unauthenticated users to the login screen and keeps the request', async () => {
    renderConsent(new OAuthAuthRepository(null));

    expect(await screen.findByTestId('login')).toHaveTextContent(
      '/login?redirect=%2Foauth%2Fconsent%3Fauthorization_id%3Dauth-1',
    );
  });

  it('explains that the localStorage mode does not support it', async () => {
    renderConsent(new EmittingAuthRepository(USER));

    expect(await screen.findByRole('alert')).toHaveTextContent('対応していません');
  });
});
