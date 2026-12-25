import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PasskeyCredential } from '../domain/types';
import { LocalAuthRepository } from '../repositories/localStorageRepositories';
import { PasskeyPromptModal } from './PasskeyPromptModal';

const PASSKEY: PasskeyCredential = {
  id: 'pk-1',
  friendlyName: null,
  createdAt: '2026-12-01T00:00:00Z',
  lastUsedAt: null,
};

function setup() {
  const authRepository = new LocalAuthRepository();
  const registerPasskey = vi.spyOn(authRepository, 'registerPasskey').mockResolvedValue(PASSKEY);
  const onClose = vi.fn();
  return { authRepository, registerPasskey, onClose, user: userEvent.setup() };
}

const registerButton = () => screen.getByRole('button', { name: 'パスキーを登録する' });
const laterButton = () => screen.getByRole('button', { name: 'あとで設定する' });

describe('PasskeyPromptModal', () => {
  it('explains passkeys and lets the user postpone with the button, Escape, or the backdrop', async () => {
    const { authRepository, registerPasskey, onClose, user } = setup();
    render(<PasskeyPromptModal authRepository={authRepository} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'パスキーを登録しませんか？' });
    expect(dialog).toHaveTextContent('「パスキー設定」からいつでも登録できます');

    await user.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    await user.click(laterButton());
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    await user.click(dialog.parentElement!);
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(registerPasskey).not.toHaveBeenCalled();
  });

  it('registers a passkey and tells the user it worked', async () => {
    const { authRepository, registerPasskey, onClose, user } = setup();
    render(<PasskeyPromptModal authRepository={authRepository} onClose={onClose} />);

    await user.click(registerButton());

    expect(await screen.findByRole('status')).toHaveTextContent(
      'パスキーを登録しました。次回からパスキーでログインできます。',
    );
    expect(registerPasskey).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'パスキーを登録する' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'あとで設定する' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '閉じる' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows why it failed and allows retrying', async () => {
    const { authRepository, registerPasskey, onClose, user } = setup();
    registerPasskey.mockRejectedValueOnce(
      new Error('パスキーの操作がキャンセルされたか、タイムアウトしました。'),
    );
    render(<PasskeyPromptModal authRepository={authRepository} onClose={onClose} />);

    await user.click(registerButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'パスキーの操作がキャンセルされたか、タイムアウトしました。',
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(laterButton()).toBeEnabled();

    await user.click(registerButton());
    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('cannot be closed or submitted twice while registering, and keeps focus inside', async () => {
    const { authRepository, registerPasskey, onClose, user } = setup();
    let finish!: (created: PasskeyCredential) => void;
    registerPasskey.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    render(
      <>
        <button type="button">背後のボタン</button>
        <PasskeyPromptModal authRepository={authRepository} onClose={onClose} />
      </>,
    );
    const dialog = screen.getByRole('dialog');

    await user.dblClick(registerButton());
    expect(screen.getByRole('button', { name: 'パスキーを登録中...' })).toBeDisabled();
    expect(laterButton()).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(dialog.parentElement!);
    await user.tab();

    expect(onClose).not.toHaveBeenCalled();
    expect(registerPasskey).toHaveBeenCalledTimes(1);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    finish(PASSKEY);
    expect(await screen.findByRole('status')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('traps focus while open and returns it to where it was', async () => {
    const { authRepository, user } = setup();
    function Wrapper() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            開く
          </button>
          {open && (
            <PasskeyPromptModal authRepository={authRepository} onClose={() => setOpen(false)} />
          )}
        </>
      );
    }
    render(<Wrapper />);
    const trigger = screen.getByRole('button', { name: '開く' });
    await user.click(trigger);

    // 勝手に開くモーダルなので、押しかけの Enter で確定しないようにボタンには置かない
    expect(screen.getByRole('dialog')).toHaveFocus();
    await user.tab({ shift: true });
    expect(laterButton()).toHaveFocus();
    await user.tab();
    expect(registerButton()).toHaveFocus();
    await user.tab({ shift: true });
    expect(laterButton()).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
