import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTestRepositories, seedQuiz } from '../test/repositories';
import { useQuizLoader } from './useQuizLoader';

async function setup() {
  const repositories = createTestRepositories();
  const quiz = await seedQuiz(repositories, 'user-1');
  return { ...repositories, quiz };
}

function renderLoader(
  repositories: Awaited<ReturnType<typeof setup>>,
  quizId = repositories.quiz.id,
) {
  // The hook reloads when this changes identity, so it must stay the same across renders.
  const onLoadStart = vi.fn();
  const { quizRepository, studyRepository } = repositories;
  const { result } = renderHook(() =>
    useQuizLoader({ userId: 'user-1', quizId, quizRepository, studyRepository, onLoadStart }),
  );
  return { result, onLoadStart };
}

describe('useQuizLoader', () => {
  it('loads the quiz once, after telling the screen to reset', async () => {
    const repositories = await setup();
    const { result, onLoadStart } = renderLoader(repositories);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.quiz?.id).toBe(repositories.quiz.id);
    expect(result.current.loadFailed).toBe(false);
    expect(result.current.pendingSession).toBeNull();
    expect(onLoadStart).toHaveBeenCalledTimes(1);
  });

  it('reports a failure and loads again on reload', async () => {
    const repositories = await setup();
    vi.spyOn(repositories.quizRepository, 'getById').mockRejectedValueOnce(new Error('offline'));
    const { result, onLoadStart } = renderLoader(repositories);
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    onLoadStart.mockClear();

    act(() => result.current.reload());

    await waitFor(() => expect(result.current.quiz).not.toBeNull());
    expect(result.current.loadFailed).toBe(false);
    expect(onLoadStart).toHaveBeenCalledTimes(1);
  });

  it('offers an interrupted session and forgets it on request', async () => {
    const repositories = await setup();
    const { quiz, studyRepository } = repositories;
    await studyRepository.saveSession('user-1', {
      quizId: quiz.id,
      mode: 'test',
      targetFilter: 'all',
      shuffleQuestions: false,
      shuffleChoices: false,
      questionIds: [quiz.questions[0].id],
      choicesOrder: { [quiz.questions[0].id]: [1, 2] },
      answers: {},
      currentIndex: 0,
    });
    const { result } = renderLoader(repositories);
    await waitFor(() => expect(result.current.pendingSession?.mode).toBe('test'));

    act(() => result.current.clearPendingSession());

    expect(result.current.pendingSession).toBeNull();
  });

  it('deletes a session that no longer matches the quiz', async () => {
    const repositories = await setup();
    const { quiz, studyRepository } = repositories;
    await studyRepository.saveSession('user-1', {
      quizId: quiz.id,
      mode: 'test',
      targetFilter: 'all',
      shuffleQuestions: false,
      shuffleChoices: false,
      questionIds: ['gone'],
      choicesOrder: { gone: [1, 2] },
      answers: {},
      currentIndex: 0,
    });
    const { result } = renderLoader(repositories);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.pendingSession).toBeNull();
    await waitFor(async () =>
      expect(await studyRepository.getSession('user-1', quiz.id)).toBeNull(),
    );
  });
});
