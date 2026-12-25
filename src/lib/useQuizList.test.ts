import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizSummary } from '../domain/types';
import { createTestRepositories, seedQuiz, signUpUser } from '../test/repositories';
import { useQuizList } from './useQuizList';

function buildSummary(title: string): QuizSummary {
  return { id: title, userId: 'u1', title, createdAt: '2026-01-01T00:00:00Z', questionCount: 1 };
}

function renderQuizList(
  { quizRepository, studyRepository }: ReturnType<typeof createTestRepositories>,
  userId: string | undefined,
) {
  return renderHook(() => useQuizList({ userId, quizRepository, studyRepository })).result;
}

describe('useQuizList', () => {
  it('loads the quizzes of the user', async () => {
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '地理' });

    const result = renderQuizList(repositories, owner.id);

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.quizzes.map((quiz) => quiz.title)).toEqual(['地理']);
    expect(result.current.loadFailed).toBe(false);
  });

  it('requests nothing while there is no user', async () => {
    const repositories = createTestRepositories();
    const listSpy = vi.spyOn(repositories.quizRepository, 'listSummariesByUser');

    const result = renderQuizList(repositories, undefined);
    await act(() => result.current.loadQuizzes());

    expect(listSpy).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(true);
  });

  it('reports a failed load without rejecting, and clears it when a reload succeeds', async () => {
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '地理' });
    vi.spyOn(repositories.quizRepository, 'listSummariesByUser')
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockRejectedValueOnce(new Error('Failed to fetch'));

    const result = renderQuizList(repositories, owner.id);
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    expect(result.current.loading).toBe(false);

    await act(() => expect(result.current.loadQuizzes()).resolves.toBeUndefined());
    expect(result.current.loadFailed).toBe(true);

    await act(() => result.current.loadQuizzes());
    expect(result.current.loadFailed).toBe(false);
    expect(result.current.quizzes).toHaveLength(1);
  });

  it('uses only the result of the load that started last', async () => {
    const repositories = createTestRepositories();
    const finishLoad: ((list: QuizSummary[]) => void)[] = [];
    vi.spyOn(repositories.quizRepository, 'listSummariesByUser').mockImplementation(
      () => new Promise((resolve) => finishLoad.push(resolve)),
    );
    const result = renderQuizList(repositories, 'u1');
    act(() => {
      void result.current.loadQuizzes();
    });

    // The older load finishes first: it must not end the loading state either.
    await act(async () => finishLoad[0]([buildSummary('古い一覧')]));
    expect(result.current.loading).toBe(true);
    expect(result.current.quizzes).toEqual([]);

    await act(async () => finishLoad[1]([buildSummary('新しい一覧')]));
    expect(result.current.loading).toBe(false);
    expect(result.current.quizzes.map((quiz) => quiz.title)).toEqual(['新しい一覧']);
  });

  it('returns the study status of each quiz, leaving out only the part that cannot be loaded', async () => {
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    const quiz = await seedQuiz(repositories, owner.id);
    await repositories.studyRepository.recordAnswer(owner.id, {
      quizId: quiz.id,
      questionId: quiz.questions[0].id,
      isCorrect: false,
    });
    vi.spyOn(repositories.studyRepository, 'listSessions').mockRejectedValue(
      new Error('Failed to fetch'),
    );

    const result = renderQuizList(repositories, owner.id);

    await waitFor(() => expect(result.current.weakByQuiz.get(quiz.id)?.weakCount).toBe(1));
    expect(result.current.sessionsByQuiz.size).toBe(0);
    expect(result.current.loadFailed).toBe(false);
  });
});
