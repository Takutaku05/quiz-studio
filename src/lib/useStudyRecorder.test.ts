import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalStudyRepository } from '../repositories/localStudyRepository';
import type { SaveQuizSessionInput } from '../domain/types';
import type { StudyRepository } from '../repositories/types';
import { useStudyRecorder } from './useStudyRecorder';

vi.mock('./studyWriteQueue', async () => {
  const { WriteQueue } = await import('./writeQueue');
  return { studyWriteQueue: new WriteQueue({ retryDelaysMs: [0, 0], timeoutMs: 15_000 }) };
});

const session: SaveQuizSessionInput = {
  quizId: 'quiz-1',
  mode: 'one_by_one',
  targetFilter: 'all',
  shuffleQuestions: false,
  shuffleChoices: false,
  questionIds: ['q1'],
  choicesOrder: { q1: [1, 2] },
  answers: {},
  currentIndex: 0,
};

function renderRecorder(userId: string | undefined = 'user-1') {
  const studyRepository: StudyRepository = new LocalStudyRepository();
  const { result } = renderHook(() => useStudyRecorder({ userId, studyRepository }));
  return { studyRepository, recorder: () => result.current };
}

describe('useStudyRecorder', () => {
  it('sends the same answer id again when an answer is retried', async () => {
    const { studyRepository, recorder } = renderRecorder();
    const record = vi
      .spyOn(studyRepository, 'recordAnswer')
      .mockRejectedValueOnce(new Error('offline'));

    act(() => recorder().recordAnswer({ quizId: 'quiz-1', id: 'q1' }, false));

    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));
    const [first, second] = record.mock.calls;
    expect(first[1]).toEqual({
      quizId: 'quiz-1',
      questionId: 'q1',
      isCorrect: false,
      answerId: expect.any(String),
    });
    expect(second[1].answerId).toBe(first[1].answerId);
    expect(first[2]).toBeInstanceOf(AbortSignal);
  });

  it('saves and deletes the session with an abort signal', async () => {
    const { studyRepository, recorder } = renderRecorder();
    const save = vi.spyOn(studyRepository, 'saveSession');
    const remove = vi.spyOn(studyRepository, 'deleteSession');

    act(() => recorder().saveSession(session));
    await waitFor(() => expect(save).toHaveBeenCalledWith('user-1', session, expect.any(AbortSignal)));
    act(() => recorder().deleteSession('quiz-1'));
    await waitFor(() =>
      expect(remove).toHaveBeenCalledWith('user-1', 'quiz-1', expect.any(AbortSignal)),
    );
  });

  it('warns when a save keeps failing, and clears the warning on reset', async () => {
    const { studyRepository, recorder } = renderRecorder();
    vi.spyOn(studyRepository, 'saveSession').mockRejectedValue(new Error('offline'));

    act(() => recorder().saveSession(session));
    await waitFor(() => expect(recorder().saveFailed).toBe(true));
    act(() => recorder().reset());
    expect(recorder().saveFailed).toBe(false);
  });

  it('saves nothing without a signed-in user', () => {
    const { studyRepository, recorder } = renderRecorder('');
    const spies = [
      vi.spyOn(studyRepository, 'recordAnswer'),
      vi.spyOn(studyRepository, 'saveSession'),
      vi.spyOn(studyRepository, 'deleteSession'),
    ];

    act(() => {
      recorder().recordAnswer({ quizId: 'quiz-1', id: 'q1' }, true);
      recorder().saveSession(session);
      recorder().deleteSession('quiz-1');
    });

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
