import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuizSession, QuizSummary, QuizWeakSummary } from '../domain/types';
import type { QuizRepository, StudyRepository } from '../repositories/types';

interface UseQuizListOptions {
  userId: string | undefined;
  quizRepository: QuizRepository;
  studyRepository: StudyRepository;
}

/** ユーザーの問題集の一覧と、問題集ごとの学習状況（進行中・苦手問題数）を読み込む。 */
export function useQuizList({ userId, quizRepository, studyRepository }: UseQuizListOptions) {
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [sessionsByQuiz, setSessionsByQuiz] = useState<Map<string, QuizSession>>(new Map());
  const [weakByQuiz, setWeakByQuiz] = useState<Map<string, QuizWeakSummary>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const latestLoadId = useRef(0);

  // Never rejects: a failed load is shown in place of the list, so callers that reload after
  // saving or deleting do not mistake it for a failure of their own.
  const loadQuizzes = useCallback(async () => {
    if (!userId) return;
    const loadId = ++latestLoadId.current;
    setLoading(true);
    let list: QuizSummary[] | null = null;
    try {
      list = await quizRepository.listSummariesByUser(userId);
    } catch {
      // Handled below as a failed load.
    }
    // A newer load has started: its result wins, whichever finishes first.
    if (loadId !== latestLoadId.current) return;
    if (list) setQuizzes(list);
    setLoadFailed(!list);
    setLoading(false);
  }, [quizRepository, userId]);

  useEffect(() => {
    loadQuizzes();
  }, [loadQuizzes]);

  // Study status is secondary: if it cannot be loaded, the list still shows without badges.
  useEffect(() => {
    if (!userId || loading) return;
    if (quizzes.length === 0) {
      setSessionsByQuiz(new Map());
      setWeakByQuiz(new Map());
      return;
    }
    let active = true;
    // Each badge loads independently: one failing (e.g. the RPC is not migrated yet) keeps the other.
    void Promise.allSettled([
      studyRepository.listSessions(userId),
      studyRepository.listWeakSummaries(userId),
    ]).then(([sessions, weakSummaries]) => {
      if (!active) return;
      if (sessions.status === 'fulfilled') {
        setSessionsByQuiz(new Map(sessions.value.map((s) => [s.quizId, s])));
      }
      if (weakSummaries.status === 'fulfilled') {
        setWeakByQuiz(new Map(weakSummaries.value.map((w) => [w.quizId, w])));
      }
    });
    return () => {
      active = false;
    };
  }, [loading, quizzes, studyRepository, userId]);

  return { quizzes, sessionsByQuiz, weakByQuiz, loading, loadFailed, loadQuizzes };
}
