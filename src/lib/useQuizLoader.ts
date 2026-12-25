import { useCallback, useEffect, useState } from 'react';
import { restorePreparedQuestions } from '../domain/quizSession';
import type { QuestionStat, Quiz, QuizSession } from '../domain/types';
import type { QuizRepository, StudyRepository } from '../repositories/types';
import { enqueueSessionWrite } from './studySessionWrite';

interface UseQuizLoaderOptions {
  userId: string | undefined;
  quizId: string | undefined;
  quizRepository: QuizRepository;
  studyRepository: StudyRepository;
  /**
   * 読み込みを始めるたびに呼ぶ。前の問題集の学習状態を捨てるために使う。
   * 参照が変わると読み込み直すため、`useCallback` などで固定したものを渡す。
   */
  onLoadStart: () => void;
}

/** 出題する問題集と、その成績・中断中のセッションを読み込む。 */
export function useQuizLoader({
  userId,
  quizId,
  quizRepository,
  studyRepository,
  onLoadStart,
}: UseQuizLoaderOptions) {
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [stats, setStats] = useState<QuestionStat[]>([]);
  const [pendingSession, setPendingSession] = useState<QuizSession | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      onLoadStart();
      setPendingSession(null);
      setLoadFailed(false);

      if (!userId || !quizId) {
        if (active) setLoading(false);
        return;
      }
      setLoading(true);
      // Only the quiz itself is essential: without stats or a session it can still be played.
      const loaded = await Promise.all([
        quizRepository.getById(quizId, userId),
        studyRepository.listStats(userId, quizId).catch(() => [] as QuestionStat[]),
        studyRepository.getSession(userId, quizId).catch(() => null),
      ]).catch(() => null);
      if (!active) return;
      if (!loaded) {
        setQuiz(null);
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      const [found, loadedStats, loadedSession] = loaded;

      let resumable = loadedSession;
      if (found && loadedSession && !restorePreparedQuestions(found.questions, loadedSession)) {
        resumable = null;
        void enqueueSessionWrite(userId, quizId, (signal) =>
          studyRepository.deleteSession(userId, quizId, signal),
        );
      }
      setQuiz(found);
      setStats(loadedStats);
      setPendingSession(found ? resumable : null);
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [onLoadStart, quizId, quizRepository, reloadCount, studyRepository, userId]);

  const reload = useCallback(() => setReloadCount((prev) => prev + 1), []);
  const clearPendingSession = useCallback(() => setPendingSession(null), []);

  return { quiz, stats, pendingSession, clearPendingSession, loading, loadFailed, reload };
}
