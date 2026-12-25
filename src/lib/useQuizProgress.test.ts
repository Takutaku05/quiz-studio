import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Quiz, QuizSession } from '../domain/types';
import { buildQuestion } from '../test/fixtures';
import { useQuizProgress } from './useQuizProgress';

const quiz: Quiz = {
  id: 'quiz-1',
  userId: 'user-1',
  title: 'T',
  createdAt: '2026-01-01T00:00:00Z',
  version: 1,
  questions: ['q1', 'q2'].map((id, orderIndex) => ({
    ...buildQuestion({ question: id }),
    id,
    quizId: 'quiz-1',
    orderIndex,
  })),
};

function renderProgress() {
  const calls: unknown[][] = [];
  const log =
    (name: string) =>
    (...args: unknown[]) =>
      void calls.push([name, ...args]);
  const recorder = {
    saveFailed: false,
    beginStep: vi.fn(log('beginStep')),
    reset: vi.fn(log('reset')),
    recordAnswer: vi.fn(log('recordAnswer')),
    saveSession: vi.fn(log('saveSession')),
    deleteSession: vi.fn(log('deleteSession')),
  };
  const { result } = renderHook(() => useQuizProgress(recorder));
  return { recorder, calls, progress: () => result.current };
}

const choose = (progress: () => ReturnType<typeof useQuizProgress>, number: number) =>
  act(() => progress().selectChoice(progress().currentQuestion!.choices[number - 1]));

describe('useQuizProgress', () => {
  it('records and saves in one step when a one-by-one answer is picked', () => {
    const { calls, progress } = renderProgress();
    act(() => progress().start(quiz, quiz.questions, 'all'));
    calls.length = 0;

    choose(progress, 1);

    expect(calls.map(([name]) => name)).toEqual(['beginStep', 'recordAnswer', 'saveSession']);
    expect(calls[2][1]).toMatchObject({ quizId: 'quiz-1', answers: { q1: [1] }, currentIndex: 1 });
    expect(progress().selection.isRevealed).toBe(true);
  });

  it('deletes the session and builds the result after the last question', () => {
    const { recorder, progress } = renderProgress();
    act(() => progress().start(quiz, quiz.questions, 'all'));
    choose(progress, 1);
    act(() => progress().next());
    act(() => progress().skip());
    act(() => progress().next());

    expect(progress().phase).toBe('result');
    expect(progress().result).toMatchObject({ correctCount: 1, totalCount: 2 });
    expect(progress().wrongQuestions.map((q) => q.id)).toEqual(['q2']);
    expect(recorder.deleteSession).toHaveBeenCalledWith('quiz-1');
  });

  it('resumes a finished session straight into the result', () => {
    const { recorder, progress } = renderProgress();
    const session: QuizSession = {
      quizId: 'quiz-1',
      mode: 'test',
      targetFilter: 'all',
      shuffleQuestions: false,
      shuffleChoices: false,
      questionIds: ['q1', 'q2'],
      choicesOrder: { q1: [1, 2], q2: [1, 2] },
      answers: { q1: [1], q2: [1] },
      currentIndex: 2,
      updatedAt: '2026-01-01T00:00:00Z',
    };

    act(() => progress().resume(quiz, session));

    expect(progress().phase).toBe('result');
    expect(progress().mode).toBe('test');
    expect(recorder.deleteSession).toHaveBeenCalledWith('quiz-1');
    expect(recorder.saveSession).not.toHaveBeenCalled();
  });

  it('goes back to the setup on reset, keeping the chosen mode and shuffle settings', () => {
    const { progress } = renderProgress();
    act(() => {
      progress().setMode('test');
      progress().setShuffleChoices(true);
      progress().setReviewFilter('recent_wrong');
    });
    act(() => progress().start(quiz, quiz.questions, 'all'));

    act(() => progress().reset());

    expect(progress()).toMatchObject({
      phase: 'setup',
      mode: 'test',
      shuffleChoices: true,
      reviewFilter: 'all',
      currentQuestion: undefined,
    });
  });
});
