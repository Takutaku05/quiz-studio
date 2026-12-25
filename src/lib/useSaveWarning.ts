import { useCallback, useRef, useState } from 'react';
import type { WriteOutcome } from './writeQueue';

/**
 * 保存に失敗したときの警告を、いつ出していつ消すかを決める。
 *
 * 保存は「操作」（1問の解答、完走など）ごとにまとめて扱う。警告を消すのは、失敗した操作より後の操作で
 * 始めた保存が成功したときだけ。同じ操作のもう片方の保存や、先に始めて遅れて終わった保存では消さない。
 */
export function useSaveWarning() {
  const [saveFailed, setSaveFailed] = useState(false);
  const currentStep = useRef(0);
  /** これより前の操作の結果は、前の学習のものなので無視する。 */
  const firstStep = useRef(0);
  const failedStep = useRef(0);

  /** 新しい操作を始める。以後の `track` はこの操作の保存になる。 */
  const beginStep = useCallback(() => {
    currentStep.current += 1;
  }, []);

  /** 警告を消し、これまでに始めた保存の結果を無視する。学習を始めるときに呼ぶ。 */
  const reset = useCallback(() => {
    currentStep.current += 1;
    firstStep.current = currentStep.current;
    setSaveFailed(false);
  }, []);

  const track = useCallback((outcome: Promise<WriteOutcome>) => {
    const step = currentStep.current;
    void outcome.then((result) => {
      if (step < firstStep.current) return;
      if (result === 'failed') {
        failedStep.current = Math.max(failedStep.current, step);
        setSaveFailed(true);
      } else if (result === 'saved' && step > failedStep.current) {
        setSaveFailed(false);
      }
    });
  }, []);

  return { saveFailed, beginStep, reset, track };
}
