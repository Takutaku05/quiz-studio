import { useEffect, useRef, useState } from 'react';
import type { AuthRepository } from '../repositories/types';
import { isPasskeyPromptDone, rememberPasskeyPromptDone } from './passkeyPrompt';

interface UsePasskeyPromptOptions {
  userId: string | undefined;
  authRepository: AuthRepository;
  /** ほかのモーダルや確認を開いている間は `true`。一度でも `true` になったら、割り込まないように案内しない。 */
  isInteracting: boolean;
}

/** パスキーが未登録のユーザーに、登録の案内を一度だけ出すための判定（Issue #34）。 */
export function usePasskeyPrompt({
  userId,
  authRepository,
  isInteracting,
}: UsePasskeyPromptOptions) {
  const [promptUserId, setPromptUserId] = useState<string | null>(null);
  const hasInteractedRef = useRef(false);

  useEffect(() => {
    if (isInteracting) hasInteractedRef.current = true;
  }, [isInteracting]);

  useEffect(() => {
    if (!userId || !authRepository.isPasskeySupported?.() || !authRepository.listPasskeys) return;
    if (isPasskeyPromptDone(userId)) return;

    let active = true;
    authRepository.listPasskeys().then(
      (passkeys) => {
        if (!active) return;
        if (passkeys.length > 0) {
          // 案内は不要なので、次からは一覧を取得しない
          rememberPasskeyPromptDone(userId);
        } else if (!hasInteractedRef.current) {
          setPromptUserId(userId);
        }
      },
      () => {
        // 利用者が始めた操作ではないため知らせない。次にダッシュボードを開いたときに改めて判断する
      },
    );
    return () => {
      active = false;
    };
  }, [userId, authRepository]);

  return {
    isPromptOpen: promptUserId !== null && promptUserId === userId,
    /** 案内を閉じる。表示した時点ではなく、ここで案内済みにする。 */
    closePrompt: () => {
      if (promptUserId !== null) rememberPasskeyPromptDone(promptUserId);
      setPromptUserId(null);
    },
  };
}
