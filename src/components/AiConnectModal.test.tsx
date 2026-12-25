import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MCP_SERVER_URL } from '../domain/aiConnect';
import type { OAuthGrant } from '../domain/types';
import * as clipboard from '../lib/clipboard';
import type { AuthRepository } from '../repositories/types';
import { AiConnectModal } from './AiConnectModal';

function createAuthRepository(overrides: Partial<AuthRepository> = {}): AuthRepository {
  return {
    getCurrentUser: vi.fn().mockResolvedValue(null),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(),
    listOAuthGrants: vi.fn().mockResolvedValue([]),
    revokeOAuthGrant: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('AiConnectModal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing when closed', () => {
    const authRepository = createAuthRepository();
    const { container } = render(
      <AiConnectModal isOpen={false} onClose={vi.fn()} authRepository={authRepository} />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(authRepository.listOAuthGrants).not.toHaveBeenCalled();
  });

  it('shows MCP server URL and switches between ChatGPT and Claude setup instructions', async () => {
    const user = userEvent.setup();
    const authRepository = createAuthRepository();

    render(<AiConnectModal isOpen onClose={vi.fn()} authRepository={authRepository} />);

    expect(screen.getByRole('dialog', { name: /AI連携/ })).toBeInTheDocument();
    expect(screen.getByDisplayValue(DEFAULT_MCP_SERVER_URL)).toBeInTheDocument();

    // Default tab is ChatGPT
    const chatgptTab = screen.getByRole('tab', { name: 'ChatGPT' });
    const claudeTab = screen.getByRole('tab', { name: 'Claude' });
    expect(chatgptTab).toHaveAttribute('aria-selected', 'true');
    expect(claudeTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText(/Add custom MCP server/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /ChatGPT のプラグイン設定を開く/ })).toHaveAttribute(
      'href',
      'https://chatgpt.com/plugins',
    );

    // Switch to Claude tab
    await user.click(claudeTab);
    expect(claudeTab).toHaveAttribute('aria-selected', 'true');
    expect(chatgptTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText(/カスタムコネクタを追加/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Claude のコネクタ設定を開く/ })).toHaveAttribute(
      'href',
      'https://claude.ai/settings/connectors',
    );
  });

  it('copies the MCP server URL and handles clipboard failures gracefully', async () => {
    const user = userEvent.setup();
    const copySpy = vi.spyOn(clipboard, 'copyTextToClipboard').mockResolvedValueOnce(true);
    const authRepository = createAuthRepository();

    render(<AiConnectModal isOpen onClose={vi.fn()} authRepository={authRepository} />);

    await user.click(screen.getByRole('button', { name: /URLをコピー/ }));
    expect(copySpy).toHaveBeenCalledWith(DEFAULT_MCP_SERVER_URL);
    expect(await screen.findByText('コピーしました')).toBeInTheDocument();

    copySpy.mockResolvedValueOnce(false);
    await user.click(screen.getByRole('button', { name: /コピーしました|URLをコピー/ }));
    expect(await screen.findByText(/自動コピーできませんでした/)).toBeInTheDocument();
  });

  it('lists authorized apps and revokes one after two-step confirmation', async () => {
    const user = userEvent.setup();
    const grants: OAuthGrant[] = [
      { clientId: 'client-1', clientName: 'ChatGPT', grantedAt: '2026-12-25T08:00:00Z' },
      { clientId: 'client-2', clientName: '', grantedAt: '2026-12-25T09:00:00Z' },
    ];
    const revokeOAuthGrant = vi.fn().mockResolvedValue(undefined);
    const authRepository = createAuthRepository({
      listOAuthGrants: vi.fn().mockResolvedValue(grants),
      revokeOAuthGrant,
    });

    render(<AiConnectModal isOpen onClose={vi.fn()} authRepository={authRepository} />);

    expect(await screen.findByText('ChatGPT', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('連携アプリ')).toBeInTheDocument();

    const listItems = screen.getAllByRole('listitem').filter((li) => within(li).queryByRole('button', { name: '解除' }));
    expect(listItems).toHaveLength(2);

    // Cancel confirmation first
    await user.click(within(listItems[0]).getByRole('button', { name: '解除' }));
    await user.click(within(listItems[0]).getByRole('button', { name: '戻る' }));
    expect(revokeOAuthGrant).not.toHaveBeenCalled();

    // Confirm revoke
    await user.click(within(listItems[0]).getByRole('button', { name: '解除' }));
    await user.click(within(listItems[0]).getByRole('button', { name: '解除を確定' }));

    await waitFor(() => {
      expect(revokeOAuthGrant).toHaveBeenCalledWith('client-1');
    });
    expect(await screen.findByText('ChatGPT の連携を解除しました。')).toBeInTheDocument();
    expect(screen.queryByText('ChatGPT', { selector: 'p' })).not.toBeInTheDocument();
    expect(screen.getByText('連携アプリ')).toBeInTheDocument();
  });

  it('shows empty state when no apps are connected', async () => {
    const authRepository = createAuthRepository({
      listOAuthGrants: vi.fn().mockResolvedValue([]),
    });

    render(<AiConnectModal isOpen onClose={vi.fn()} authRepository={authRepository} />);
    expect(await screen.findByText('連携中のアプリはありません')).toBeInTheDocument();
  });

  it('shows an error and allows retrying when listing grants fails', async () => {
    const user = userEvent.setup();
    const listOAuthGrants = vi
      .fn()
      .mockRejectedValueOnce(new Error('連携中のアプリを取得できませんでした。'))
      .mockResolvedValueOnce([
        { clientId: 'client-1', clientName: 'Claude', grantedAt: '2026-12-25T09:00:00Z' },
      ]);
    const authRepository = createAuthRepository({ listOAuthGrants });

    render(<AiConnectModal isOpen onClose={vi.fn()} authRepository={authRepository} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '連携中のアプリを取得できませんでした。',
    );

    await user.click(screen.getByRole('button', { name: /再読み込み/ }));
    expect(await screen.findByText('Claude', { selector: 'p' })).toBeInTheDocument();
  });

  it('keeps the app in the list and shows an error when revoking fails', async () => {
    const user = userEvent.setup();
    const authRepository = createAuthRepository({
      listOAuthGrants: vi.fn().mockResolvedValue([
        { clientId: 'client-1', clientName: 'ChatGPT', grantedAt: '2026-12-25T08:00:00Z' },
      ]),
      revokeOAuthGrant: vi.fn().mockRejectedValue(new Error('連携を解除できませんでした。')),
    });

    render(<AiConnectModal isOpen onClose={vi.fn()} authRepository={authRepository} />);

    expect(await screen.findByText('ChatGPT', { selector: 'p' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '解除' }));
    await user.click(screen.getByRole('button', { name: '解除を確定' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('連携を解除できませんでした。');
    expect(screen.getByText('ChatGPT', { selector: 'p' })).toBeInTheDocument();
  });

  it('shows unsupported notice in localStorage mode while still displaying setup guide', async () => {
    const authRepository = createAuthRepository({
      listOAuthGrants: undefined,
      revokeOAuthGrant: undefined,
    });

    render(<AiConnectModal isOpen onClose={vi.fn()} authRepository={authRepository} />);

    expect(screen.getByDisplayValue(DEFAULT_MCP_SERVER_URL)).toBeInTheDocument();
    expect(
      screen.getByText(/この環境では、ChatGPT・Claude との連携管理に対応していません/),
    ).toBeInTheDocument();
  });

  it('handles Escape and backdrop close, and blocks closing while revoking', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let resolveRevoke: (() => void) | undefined;
    const authRepository = createAuthRepository({
      listOAuthGrants: vi.fn().mockResolvedValue([
        { clientId: 'client-1', clientName: 'ChatGPT', grantedAt: '2026-12-25T08:00:00Z' },
      ]),
      revokeOAuthGrant: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveRevoke = resolve;
          }),
      ),
    });

    render(<AiConnectModal isOpen onClose={onClose} authRepository={authRepository} />);

    expect(await screen.findByText('ChatGPT', { selector: 'p' })).toBeInTheDocument();

    // Open confirmation, then Escape should cancel confirmation instead of closing modal
    await user.click(screen.getByRole('button', { name: '解除' }));
    expect(screen.getByRole('button', { name: '解除を確定' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: '解除を確定' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Start revoking -> Escape should not close
    await user.click(screen.getByRole('button', { name: '解除' }));
    await user.click(screen.getByRole('button', { name: '解除を確定' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    resolveRevoke?.();
    await waitFor(() => {
      expect(screen.queryByText('ChatGPT', { selector: 'p' })).not.toBeInTheDocument();
    });

    // Now Escape closes modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
