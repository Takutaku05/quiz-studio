import { useEffect, useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useBackdropClose } from '../lib/useBackdropClose';
import type { AuthRepository } from '../repositories/types';

interface PasskeyPromptModalProps {
  authRepository: AuthRepository;
  onClose: () => void;
}

/**
 * パスキーが未登録の人に、ログイン後に一度だけ登録を勧めるモーダル（Issue #34）。
 * 開いている間だけ描画する。いつ出すかは `usePasskeyPrompt` が決める。
 */
export function PasskeyPromptModal({ authRepository, onClose }: PasskeyPromptModalProps) {
  const [status, setStatus] = useState<'idle' | 'registering' | 'registered'>('idle');
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const isRegistering = status === 'registering';

  const handleSafeClose = () => {
    if (!isRegistering) onClose();
  };
  const backdropProps = useBackdropClose(handleSafeClose);

  useEffect(() => {
    const previousFocus = document.activeElement;
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  // 利用者が開いたモーダルではないため、押しかけの Enter で確定しないように、ボタンではなく
  // ダイアログ自体にフォーカスする。状態が変わるとボタンが無効化・差し替えになるので、そのたびに戻す。
  useEffect(() => {
    dialogRef.current?.focus();
  }, [status]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isRegistering) onClose();
        return;
      }
      const dialog = dialogRef.current;
      if (e.key !== 'Tab' || !dialog) return;

      const buttons = Array.from(
        dialog.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
      );
      const current = buttons.findIndex((button) => button === document.activeElement);
      const isLeaving = e.shiftKey ? current <= 0 : current === buttons.length - 1;
      if (current !== -1 && !isLeaving) return;
      e.preventDefault();
      // 登録中は押せるボタンが無いので、ダイアログ自体に留める
      (buttons[e.shiftKey ? buttons.length - 1 : 0] ?? dialog).focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRegistering, onClose]);

  const handleRegister = async () => {
    if (!authRepository.registerPasskey || isRegistering) return;
    setError(null);
    setStatus('registering');
    try {
      await authRepository.registerPasskey();
      setStatus('registered');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'パスキーの登録に失敗しました。');
      setStatus('idle');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      {...backdropProps}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="passkey-prompt-title"
        tabIndex={-1}
        className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto p-6 space-y-4 focus:outline-none"
      >
        <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
          <KeyRound className="w-6 h-6" />
        </div>
        <h2
          id="passkey-prompt-title"
          className="text-lg font-bold text-slate-900 text-center"
        >
          {status === 'registered' ? 'パスキーの登録が完了しました' : 'パスキーを登録しませんか？'}
        </h2>

        {status === 'registered' ? (
          <>
            <div
              role="status"
              className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-sm text-emerald-800"
            >
              パスキーを登録しました。次回からパスキーでログインできます。
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              名前の変更や削除は、画面上部の「パスキー設定」からできます。
            </p>
            <button
              type="button"
              onClick={handleSafeClose}
              className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold py-2.5 px-4 transition-colors cursor-pointer"
            >
              閉じる
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600 leading-relaxed">
              パスキーを登録すると、次回から端末の生体認証やPINを使ってメールアドレス・パスワードなしでログインできます。
            </p>
            {error && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700"
              >
                {error}
              </div>
            )}
            <div className="space-y-2">
              <button
                type="button"
                disabled={isRegistering}
                onClick={handleRegister}
                className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-500 text-white text-sm font-semibold py-2.5 px-4 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isRegistering ? 'パスキーを登録中...' : 'パスキーを登録する'}
              </button>
              <button
                type="button"
                disabled={isRegistering}
                onClick={handleSafeClose}
                className="w-full rounded-xl border border-slate-200 hover:bg-slate-100 disabled:opacity-50 text-slate-700 text-sm font-medium py-2.5 px-4 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                あとで設定する
              </button>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              あとで設定する場合は、画面上部の「パスキー設定」からいつでも登録できます。
            </p>
          </>
        )}
      </div>
    </div>
  );
}
