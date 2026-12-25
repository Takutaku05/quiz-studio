import type { ParsedQuestion } from '../domain/types';

/** そのまま保存できる2択の問題を返す。確かめたい項目だけを上書きして使う。 */
export function buildQuestion(overrides: Partial<ParsedQuestion> = {}): ParsedQuestion {
  return {
    question: 'Q1',
    choice1: 'A',
    choice2: 'B',
    choice3: null,
    choice4: null,
    correctAnswers: [1],
    explanation: null,
    ...overrides,
  };
}
