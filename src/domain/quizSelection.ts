import type { AnswerNumber, QuizMode } from './types';

interface SelectionStateInput {
  /** 出題中の問題の正解。問題が無ければ undefined。 */
  correctAnswers: readonly AnswerNumber[] | undefined;
  /** 確定した解答。未確定なら undefined。 */
  confirmed: AnswerNumber[] | undefined;
  /** 確定前の選択。 */
  draft: AnswerNumber[];
  mode: QuizMode;
  skipped: boolean;
}

/** 出題中の問題で、何が選ばれていて、正誤を見せる段階かを返す。 */
export function getSelectionState({
  correctAnswers,
  confirmed,
  draft,
  mode,
  skipped,
}: SelectionStateInput) {
  const selectedNumbers = confirmed ?? draft;
  const requiredCount = correctAnswers?.length ?? 1;
  return {
    selectedNumbers,
    requiredCount,
    isMultiple: requiredCount > 1,
    isSelectionComplete: selectedNumbers.length === requiredCount,
    isRevealed: mode === 'one_by_one' && (confirmed !== undefined || skipped),
  };
}

export type SelectionState = ReturnType<typeof getSelectionState>;

/** 複数選択の選択肢を押したときの、次の選択。もう一度押すと取り消し、必要な数より多くは選べない。 */
export function toggleDraftSelection(
  draft: AnswerNumber[],
  picked: AnswerNumber,
  requiredCount: number,
): AnswerNumber[] {
  if (draft.includes(picked)) return draft.filter((num) => num !== picked);
  return draft.length < requiredCount ? [...draft, picked].sort((a, b) => a - b) : draft;
}
