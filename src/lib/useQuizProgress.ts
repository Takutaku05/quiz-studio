import { useCallback, useMemo, useState } from 'react';
import {
  calculateQuizResult,
  extractWrongQuestions,
  isCorrectSelection,
  prepareQuizQuestions,
  type PreparedChoice,
  type PreparedQuestion,
} from '../domain/quizEngine';
import { getSelectionState, toggleDraftSelection } from '../domain/quizSelection';
import { restorePreparedQuestions, toSessionSnapshot } from '../domain/quizSession';
import type { StatsBasedFilter } from '../domain/studyFilters';
import type {
  AnswerNumber,
  Question,
  Quiz,
  QuizMode,
  QuizSession,
  ReviewFilter,
} from '../domain/types';
import { useScrollToNext } from './useScrollToNext';
import type { StudyRecorder } from './useStudyRecorder';

type PlayPhase = 'setup' | 'playing' | 'result';

interface ActiveSession {
  quizId: string;
  /** 途中経過と一緒に保存する、開始したときの出題設定。 */
  settings: {
    mode: QuizMode;
    targetFilter: ReviewFilter;
    shuffleQuestions: boolean;
    shuffleChoices: boolean;
  };
}

/** 出題設定から結果までの、学習の進行。保存は `recorder` に任せる。 */
export function useQuizProgress(recorder: StudyRecorder) {
  // Setup state
  const [phase, setPhase] = useState<PlayPhase>('setup');
  const [mode, setMode] = useState<QuizMode>('one_by_one');
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleChoices, setShuffleChoices] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<StatsBasedFilter>('all');

  // Playing state
  const [preparedQuestions, setPreparedQuestions] = useState<PreparedQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  // Confirmed answers only. The current question's pick lives in draftSelection until it is final.
  const [answers, setAnswers] = useState<Record<string, AnswerNumber[]>>({});
  const [draftSelection, setDraftSelection] = useState<AnswerNumber[]>([]);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  // One-by-one: the current question was skipped, so its answer is revealed without a pick.
  const [skippedCurrent, setSkippedCurrent] = useState(false);

  const { nextButtonRef, requestScroll, resetScroll } = useScrollToNext();
  const resetSaveWarning = recorder.reset;

  /** 出題設定に戻し、学習の状態を捨てる。モードとシャッフルの選択は残す。 */
  const reset = useCallback(() => {
    setPhase('setup');
    setReviewFilter('all');
    setPreparedQuestions([]);
    setCurrentIndex(0);
    setAnswers({});
    setDraftSelection([]);
    setSkippedCurrent(false);
    setActiveSession(null);
    resetSaveWarning();
    resetScroll();
  }, [resetSaveWarning, resetScroll]);

  const persistSession = (
    { quizId, settings }: ActiveSession,
    prepared: readonly PreparedQuestion[],
    nextAnswers: Record<string, AnswerNumber[]>,
    nextIndex: number,
  ) => {
    recorder.saveSession({
      quizId,
      ...settings,
      ...toSessionSnapshot(prepared),
      answers: nextAnswers,
      currentIndex: nextIndex,
    });
  };

  const finishSession = (quizId: string) => {
    setPhase('result');
    recorder.deleteSession(quizId);
  };

  const start = (
    quiz: Quiz,
    sourceQuestions: readonly Question[],
    targetFilter: ReviewFilter,
  ) => {
    const prepared = prepareQuizQuestions(sourceQuestions, {
      shuffleQuestions,
      shuffleChoices,
    });
    const session: ActiveSession = {
      quizId: quiz.id,
      settings: { mode, targetFilter, shuffleQuestions, shuffleChoices },
    };
    setPreparedQuestions(prepared);
    setCurrentIndex(0);
    setAnswers({});
    setDraftSelection([]);
    setSkippedCurrent(false);
    setActiveSession(session);
    recorder.reset();
    setPhase('playing');
    // Starting anew overwrites any interrupted session without asking.
    persistSession(session, prepared, {}, 0);
  };

  /** 中断した位置から再開する。問題集と合わなくなっていれば何もしない。 */
  const resume = (quiz: Quiz, interrupted: QuizSession) => {
    const restored = restorePreparedQuestions(quiz.questions, interrupted);
    if (!restored) return;
    setMode(interrupted.mode);
    setShuffleQuestions(interrupted.shuffleQuestions);
    setShuffleChoices(interrupted.shuffleChoices);
    setActiveSession({
      quizId: quiz.id,
      settings: {
        mode: interrupted.mode,
        targetFilter: interrupted.targetFilter,
        shuffleQuestions: interrupted.shuffleQuestions,
        shuffleChoices: interrupted.shuffleChoices,
      },
    });
    setPreparedQuestions(restored);
    setAnswers(interrupted.answers);
    setDraftSelection([]);
    setSkippedCurrent(false);
    recorder.reset();
    if (interrupted.currentIndex >= restored.length) {
      setCurrentIndex(restored.length - 1);
      finishSession(quiz.id);
      return;
    }
    setCurrentIndex(interrupted.currentIndex);
    setPhase('playing');
  };

  const currentQuestion: PreparedQuestion | undefined = preparedQuestions[currentIndex];
  const selection = getSelectionState({
    correctAnswers: currentQuestion?.source.correctAnswers,
    confirmed: currentQuestion ? answers[currentQuestion.source.id] : undefined,
    draft: draftSelection,
    mode,
    skipped: skippedCurrent,
  });
  const { isMultiple, isRevealed, isSelectionComplete, requiredCount } = selection;

  /** Makes the selection final: this is the only place an answer is recorded and saved. */
  const confirmAnswer = (picked: AnswerNumber[]) => {
    if (!currentQuestion || !activeSession) return;
    recorder.beginStep();
    const nextAnswers = { ...answers, [currentQuestion.source.id]: picked };
    setAnswers(nextAnswers);
    setDraftSelection([]);
    recorder.recordAnswer(
      currentQuestion.source,
      isCorrectSelection(picked, currentQuestion.source.correctAnswers),
    );
    persistSession(activeSession, preparedQuestions, nextAnswers, currentIndex + 1);
  };

  const selectChoice = (choice: PreparedChoice) => {
    if (!currentQuestion || isRevealed) return;
    const picked = choice.originalNumber;

    if (isMultiple) {
      // Pressing again takes the pick back; the answer is final only once it is confirmed.
      setDraftSelection((prev) => toggleDraftSelection(prev, picked, requiredCount));
      return;
    }

    requestScroll();
    if (mode === 'one_by_one') {
      // One-by-one: the answer is final the moment it is picked.
      confirmAnswer([picked]);
    } else {
      setDraftSelection([picked]);
    }
  };

  const confirm = () => {
    if (isRevealed || !isSelectionComplete) return;
    confirmAnswer(draftSelection);
    requestScroll();
  };

  const goToNextQuestion = () => {
    setSkippedCurrent(false);
    setDraftSelection([]);
    if (currentIndex + 1 < preparedQuestions.length) {
      setCurrentIndex((prev) => prev + 1);
    } else if (activeSession) {
      finishSession(activeSession.quizId);
    }
  };

  const next = () => {
    // Test mode: the answer becomes final when moving on.
    if (mode === 'test') {
      if (!isSelectionComplete) return;
      confirmAnswer(draftSelection);
    } else {
      recorder.beginStep();
    }
    goToNextQuestion();
  };

  // Skipping means "I don't know": it is recorded as a wrong answer so a lucky guess
  // never counts as mastered, and the question stays a review target.
  const skip = () => {
    if (!currentQuestion || !activeSession || isRevealed) return;
    recorder.beginStep();
    setDraftSelection([]);
    recorder.recordAnswer(currentQuestion.source, false);
    persistSession(activeSession, preparedQuestions, answers, currentIndex + 1);

    if (mode === 'one_by_one') {
      setSkippedCurrent(true);
      requestScroll();
      return;
    }
    goToNextQuestion();
  };

  const result = useMemo(() => {
    if (phase !== 'result') return null;
    return calculateQuizResult(preparedQuestions, answers);
  }, [phase, preparedQuestions, answers]);

  const wrongQuestions = useMemo(() => {
    if (phase !== 'result') return [];
    return extractWrongQuestions(preparedQuestions, answers);
  }, [phase, preparedQuestions, answers]);

  return {
    phase,
    mode,
    setMode,
    shuffleQuestions,
    setShuffleQuestions,
    shuffleChoices,
    setShuffleChoices,
    reviewFilter,
    setReviewFilter,
    currentQuestion,
    currentIndex,
    totalCount: preparedQuestions.length,
    selection,
    skippedCurrent,
    nextButtonRef,
    result,
    wrongQuestions,
    reset,
    start,
    resume,
    selectChoice,
    confirm,
    next,
    skip,
  };
}
