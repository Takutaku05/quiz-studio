import { describe, expect, it } from 'vitest';
import {
  countReviewTargets,
  filterQuestionsByReview,
  isLowAccuracy,
  summarizeWeakQuestionsByQuiz,
} from './studyFilters';
import type { Question, QuestionStat } from './types';

function question(id: string, orderIndex: number): Question {
  return {
    id,
    quizId: 'quiz-1',
    orderIndex,
    question: `問題${id}`,
    choice1: 'A',
    choice2: 'B',
    choice3: null,
    choice4: null,
    correctAnswers: [1],
    explanation: null,
  };
}

function stat(questionId: string, attemptsCount: number, correctCount: number, lastIsCorrect: boolean, quizId = 'quiz-1'): QuestionStat {
  return { quizId, questionId, attemptsCount, correctCount, lastIsCorrect, lastAnsweredAt: '2026-11-18T00:00:00Z' };
}

describe('Bolt 11: isLowAccuracy', () => {
  it('treats exactly 60% as weak and above 60% as not weak', () => {
    expect(isLowAccuracy(stat('q', 5, 3, true))).toBe(true); // 60%
    expect(isLowAccuracy(stat('q', 3, 2, true))).toBe(false); // 66.7%
    expect(isLowAccuracy(stat('q', 1, 0, false))).toBe(true); // 0%
    expect(isLowAccuracy(stat('q', 1, 1, true))).toBe(false); // 100%
    expect(isLowAccuracy(stat('q', 35, 21, true))).toBe(true); // exactly 60% with a larger count
    expect(isLowAccuracy(stat('q', 1000, 601, true))).toBe(false); // 60.1%
  });

  it('never treats an unanswered stat as weak', () => {
    expect(isLowAccuracy(stat('q', 0, 0, false))).toBe(false);
  });
});

describe('Bolt 11: filterQuestionsByReview / countReviewTargets', () => {
  const questions = [question('q1', 0), question('q2', 1), question('q3', 2), question('q4', 3)];
  const stats = [
    stat('q1', 4, 1, true), // 25% but last correct -> low_accuracy only
    stat('q2', 3, 2, false), // 66% but last wrong -> recent_wrong only
    stat('q3', 2, 0, false), // both
    // q4 unanswered
    stat('other', 1, 0, false, 'quiz-2'), // other quiz: ignored
  ];

  it('returns every question for "all" in the original order', () => {
    expect(filterQuestionsByReview(questions, stats, 'all').map((q) => q.id)).toEqual(['q1', 'q2', 'q3', 'q4']);
  });

  it('returns questions whose last answer was wrong for "recent_wrong"', () => {
    expect(filterQuestionsByReview(questions, stats, 'recent_wrong').map((q) => q.id)).toEqual(['q2', 'q3']);
  });

  it('returns questions at or below 60% cumulative accuracy for "low_accuracy"', () => {
    expect(filterQuestionsByReview(questions, stats, 'low_accuracy').map((q) => q.id)).toEqual(['q1', 'q3']);
  });

  it('counts targets consistently with the filters and excludes unanswered questions', () => {
    expect(countReviewTargets(questions, stats)).toEqual({ all: 4, recent_wrong: 2, low_accuracy: 2 });
    expect(countReviewTargets(questions, [])).toEqual({ all: 4, recent_wrong: 0, low_accuracy: 0 });
  });
});

describe('Bolt 18: summarizeWeakQuestionsByQuiz', () => {
  it('counts answered and weak (<= 60%) questions per quiz', () => {
    const summaries = summarizeWeakQuestionsByQuiz([
      stat('a', 5, 3, true), // 60% -> weak
      stat('b', 3, 2, false), // 66.7%
      stat('c', 1, 0, false), // 0% -> weak
      stat('d', 2, 2, true, 'quiz-2'), // 100%
    ]);
    expect(summaries).toEqual([
      { quizId: 'quiz-1', answeredCount: 3, weakCount: 2 },
      { quizId: 'quiz-2', answeredCount: 1, weakCount: 0 },
    ]);
  });

  it('ignores stats without any attempt and returns nothing for no stats', () => {
    expect(summarizeWeakQuestionsByQuiz([stat('a', 0, 0, false)])).toEqual([]);
    expect(summarizeWeakQuestionsByQuiz([])).toEqual([]);
  });
});
