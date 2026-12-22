import { describe, expect, it } from 'vitest';
import type { AnswerNumber, Question } from './types';
import {
  calculateQuizResult,
  extractWrongQuestions,
  isCorrectSelection,
  prepareQuizQuestions,
} from './quizEngine';

const sampleQuestions: Question[] = [
  {
    id: 'q1',
    quizId: 'quiz-1',
    orderIndex: 0,
    question: '2択の問題',
    choice1: '〇',
    choice2: '✕',
    choice3: null,
    choice4: null,
    correctAnswers: [1],
    explanation: '〇が正解です',
  },
  {
    id: 'q2',
    quizId: 'quiz-1',
    orderIndex: 1,
    question: '3択の問題',
    choice1: '赤',
    choice2: '青',
    choice3: '黄',
    choice4: null,
    correctAnswers: [3],
    explanation: null,
  },
  {
    id: 'q3',
    quizId: 'quiz-1',
    orderIndex: 2,
    question: '4択の問題',
    choice1: 'A',
    choice2: 'B',
    choice3: 'C',
    choice4: 'D',
    correctAnswers: [4],
    explanation: 'Dが正解',
  },
];

describe('Bolt 02: quizEngine', () => {
  describe('prepareQuizQuestions', () => {
    it('filters out empty choices and marks isCorrect accurately without shuffling', () => {
      const prepared = prepareQuizQuestions(sampleQuestions, {
        shuffleQuestions: false,
        shuffleChoices: false,
      });

      expect(prepared).toHaveLength(3);
      expect(prepared[0].choices).toEqual([
        { originalNumber: 1, text: '〇', isCorrect: true },
        { originalNumber: 2, text: '✕', isCorrect: false },
      ]);
      expect(prepared[1].choices).toEqual([
        { originalNumber: 1, text: '赤', isCorrect: false },
        { originalNumber: 2, text: '青', isCorrect: false },
        { originalNumber: 3, text: '黄', isCorrect: true },
      ]);
      expect(prepared[2].choices).toHaveLength(4);
      expect(prepared[2].choices[3]).toEqual({
        originalNumber: 4,
        text: 'D',
        isCorrect: true,
      });
    });

    it('shuffles questions and choices deterministically while preserving isCorrect and not mutating input', () => {
      const snapshot = JSON.stringify(sampleQuestions);
      // Fixed deterministic RNG returning 0 (moves each element to index 0 in Fisher-Yates)
      const deterministicRng = () => 0;

      const prepared = prepareQuizQuestions(
        sampleQuestions,
        {
          shuffleQuestions: true,
          shuffleChoices: true,
        },
        deterministicRng,
      );

      expect(JSON.stringify(sampleQuestions)).toBe(snapshot);
      // Question order changed
      expect(prepared.map((q) => q.source.id)).not.toEqual(['q1', 'q2', 'q3']);
      // Each question still has exactly 1 isCorrect choice matching its original correct answer
      for (const item of prepared) {
        const correctChoices = item.choices.filter((c) => c.isCorrect);
        expect(correctChoices.map((c) => c.originalNumber)).toEqual(item.source.correctAnswers);
      }
    });
  });

  describe('calculateQuizResult & extractWrongQuestions', () => {
    it('calculates score, accuracy percentage, review items, and extracts wrong questions', () => {
      const prepared = prepareQuizQuestions(sampleQuestions, {
        shuffleQuestions: false,
        shuffleChoices: false,
      });

      // q1: answer 1 (correct), q2: answer 2 (wrong, correct is 3), q3: answer 4 (correct)
      const answersByQuestionId: Record<string, AnswerNumber[]> = {
        q1: [1],
        q2: [2],
        q3: [4],
      };

      const result = calculateQuizResult(prepared, answersByQuestionId);
      expect(result.totalCount).toBe(3);
      expect(result.correctCount).toBe(2);
      expect(result.accuracyPercent).toBe(67);
      expect(result.items).toHaveLength(3);

      expect(result.items[0]).toMatchObject({
        questionId: 'q1',
        questionText: '2択の問題',
        selectedTexts: ['〇'],
        correctTexts: ['〇'],
        isCorrect: true,
        explanation: '〇が正解です',
      });

      expect(result.items[1]).toMatchObject({
        questionId: 'q2',
        questionText: '3択の問題',
        selectedTexts: ['青'],
        correctTexts: ['黄'],
        isCorrect: false,
        explanation: null,
      });

      const wrong = extractWrongQuestions(prepared, answersByQuestionId);
      expect(wrong).toHaveLength(1);
      expect(wrong[0].id).toBe('q2');
    });

    it('returns empty wrong questions list when all answers are correct', () => {
      const prepared = prepareQuizQuestions(sampleQuestions, {
        shuffleQuestions: false,
        shuffleChoices: false,
      });
      const answers: Record<string, AnswerNumber[]> = { q1: [1], q2: [3], q3: [4] };
      const result = calculateQuizResult(prepared, answers);
      expect(result.correctCount).toBe(3);
      expect(result.accuracyPercent).toBe(100);
      expect(extractWrongQuestions(prepared, answers)).toEqual([]);
    });
  });
});

describe('Bolt 19: questions with multiple correct answers', () => {
  const multiQuestion: Question = {
    id: 'm1',
    quizId: 'quiz-1',
    orderIndex: 0,
    question: '素数を2つ選んでください',
    choice1: '2',
    choice2: '4',
    choice3: '5',
    choice4: '9',
    correctAnswers: [1, 3],
    explanation: null,
  };

  it('counts a selection as correct only when it matches every correct answer, in any order', () => {
    expect(isCorrectSelection([1, 3], [1, 3])).toBe(true);
    expect(isCorrectSelection([3, 1], [1, 3])).toBe(true);
    expect(isCorrectSelection([1], [1, 3])).toBe(false);
    expect(isCorrectSelection([1, 2], [1, 3])).toBe(false);
    expect(isCorrectSelection([1, 2, 3], [1, 3])).toBe(false);
    expect(isCorrectSelection([], [1, 3])).toBe(false);
    expect(isCorrectSelection([2], [2])).toBe(true);
  });

  it('never treats a repeated number as two different picks', () => {
    expect(isCorrectSelection([1, 1], [1, 3])).toBe(false);
  });

  it('marks every correct choice and still grades correctly after shuffling the choices', () => {
    const [prepared] = prepareQuizQuestions(
      [multiQuestion],
      { shuffleQuestions: false, shuffleChoices: true },
      () => 0,
    );
    expect(prepared.choices.map((c) => c.originalNumber)).not.toEqual([1, 2, 3, 4]);
    expect(prepared.choices.filter((c) => c.isCorrect).map((c) => c.text).sort()).toEqual(['2', '5']);

    expect(calculateQuizResult([prepared], { m1: [3, 1] }).correctCount).toBe(1);
    expect(calculateQuizResult([prepared], { m1: [1, 2] }).correctCount).toBe(0);
  });

  it('lists all selected and all correct choices in the order they were shown', () => {
    const [prepared] = prepareQuizQuestions([multiQuestion], {
      shuffleQuestions: false,
      shuffleChoices: false,
    });
    const reversed = { ...prepared, choices: [...prepared.choices].reverse() };

    const { items } = calculateQuizResult([reversed], { m1: [1, 2] });
    expect(items[0]).toMatchObject({
      selectedTexts: ['4', '2'],
      correctTexts: ['5', '2'],
      isCorrect: false,
    });
  });

  it('treats an unanswered question as skipped and a partial match as wrong', () => {
    const prepared = prepareQuizQuestions([multiQuestion, { ...multiQuestion, id: 'm2' }], {
      shuffleQuestions: false,
      shuffleChoices: false,
    });
    const answers: Record<string, AnswerNumber[]> = { m1: [1] };

    expect(calculateQuizResult(prepared, answers).items.map((i) => i.selectedTexts)).toEqual([['2'], []]);
    expect(extractWrongQuestions(prepared, answers).map((q) => q.id)).toEqual(['m1', 'm2']);
    expect(extractWrongQuestions(prepared, { m1: [3, 1], m2: [1, 3] })).toEqual([]);
  });
});
