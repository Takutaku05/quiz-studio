export type QuizUpdateErrorReason = 'invalid' | 'not_found' | 'conflict';

const DEFAULT_MESSAGES: Record<QuizUpdateErrorReason, string> = {
  invalid: '変更の内容が正しくありません。',
  not_found: '問題集が見つかりません。',
  conflict: 'この問題集は、ほかの場所で変更されています。',
};

/** 問題集を編集できなかった理由のうち、利用者が対処できるもの。文言はそのまま見せてよい。 */
export class QuizUpdateError extends Error {
  constructor(
    readonly reason: QuizUpdateErrorReason,
    message: string = DEFAULT_MESSAGES[reason],
  ) {
    super(message);
    this.name = 'QuizUpdateError';
  }
}
