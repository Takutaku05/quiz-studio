import { useRef, type MouseEvent } from 'react';

/**
 * モーダルの背景（オーバーレイ自身）をクリックしたときだけ `onClose` を呼ぶ。
 * 返り値は、オーバーレイの要素にそのまま渡す。
 *
 * ダイアログ内と背景をまたいで押下・解放すると、click は共通祖先のオーバーレイで
 * 発火する（target もオーバーレイになる）。click だけを見るとテキスト選択中などに
 * 意図せずモーダルが閉じてしまうため、押下と解放の位置を個別に記録する。
 */
export function useBackdropClose(onClose: () => void) {
  const pressStartedRef = useRef(false);
  const pressEndedRef = useRef(false);

  return {
    onMouseDown: (e: MouseEvent<HTMLElement>) => {
      pressStartedRef.current = e.target === e.currentTarget;
    },
    onMouseUp: (e: MouseEvent<HTMLElement>) => {
      pressEndedRef.current = e.target === e.currentTarget;
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const pressedOnBackdrop = pressStartedRef.current && pressEndedRef.current;
      pressStartedRef.current = false;
      pressEndedRef.current = false;
      // 押下・解放の両方が背景上で行われた場合のみ閉じる
      if (e.target !== e.currentTarget || !pressedOnBackdrop) return;
      onClose();
    },
  };
}
