import type { Question, SaveQuizSessionInput } from '../domain/types';
import type { StudyRepository } from '../repositories/types';
import { createAnswerId } from './answerId';
import { enqueueSessionWrite } from './studySessionWrite';
import { studyWriteQueue } from './studyWriteQueue';
import { useSaveWarning } from './useSaveWarning';

interface UseStudyRecorderOptions {
  userId: string | undefined;
  studyRepository: StudyRepository;
}

/** 解答と途中経過の保存と、保存に失敗したときの警告。 */
export function useStudyRecorder({ userId, studyRepository }: UseStudyRecorderOptions) {
  const { saveFailed, beginStep, reset, track } = useSaveWarning();

  const recordAnswer = (question: Pick<Question, 'id' | 'quizId'>, isCorrect: boolean) => {
    if (!userId) return;
    // Made once per answer and sent again with every retry, so that an answer that was saved
    // although its response got lost is not counted twice.
    const answerId = createAnswerId();
    track(
      studyWriteQueue.enqueue(`answer:${userId}:${question.id}`, (signal) =>
        studyRepository.recordAnswer(
          userId,
          { quizId: question.quizId, questionId: question.id, isCorrect, answerId },
          signal,
        ),
      ),
    );
  };

  const saveSession = (session: SaveQuizSessionInput) => {
    if (!userId) return;
    track(
      enqueueSessionWrite(userId, session.quizId, (signal) =>
        studyRepository.saveSession(userId, session, signal),
      ),
    );
  };

  const deleteSession = (quizId: string) => {
    if (!userId) return;
    track(
      enqueueSessionWrite(userId, quizId, (signal) =>
        studyRepository.deleteSession(userId, quizId, signal),
      ),
    );
  };

  return { saveFailed, beginStep, reset, recordAnswer, saveSession, deleteSession };
}

export type StudyRecorder = ReturnType<typeof useStudyRecorder>;
