import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CheckSquare2,
  Play,
  RefreshCw,
  RotateCcw,
  Shuffle,
  SkipForward,
  Square,
  XCircle,
} from 'lucide-react';
import { ResumeSessionCard } from '../components/ResumeSessionCard';
import { ReviewFilterSelector } from '../components/ReviewFilterSelector';
import { useApp } from '../context/AppContext';
import {
  calculateQuizResult,
  extractWrongQuestions,
  isCorrectSelection,
  prepareQuizQuestions,
  type PreparedChoice,
  type PreparedQuestion,
} from '../domain/quizEngine';
import { restorePreparedQuestions, toSessionSnapshot } from '../domain/quizSession';
import {
  countReviewTargets,
  filterQuestionsByReview,
  type StatsBasedFilter,
} from '../domain/studyFilters';
import type {
  AnswerNumber,
  Question,
  QuestionStat,
  Quiz,
  QuizMode,
  QuizSession,
  ReviewFilter,
} from '../domain/types';
import { createAnswerId } from '../lib/answerId';
import { studyWriteQueue } from '../lib/studyWriteQueue';
import { useSaveWarning } from '../lib/useSaveWarning';
import type { Write } from '../lib/writeQueue';

type PlayPhase = 'setup' | 'playing' | 'result';

interface ActiveSessionSettings {
  mode: QuizMode;
  targetFilter: ReviewFilter;
  shuffleQuestions: boolean;
  shuffleChoices: boolean;
}

/**
 * Saving progress always replaces the whole session (and finishing deletes it), so only the
 * newest write per quiz matters: older ones are dropped instead of being retried.
 */
function enqueueSessionWrite(userId: string, quizId: string, write: Write) {
  return studyWriteQueue.enqueue(`session:${userId}:${quizId}`, write, { overwrites: true });
}

interface ResultChoicesProps {
  label: string;
  texts: string[];
  className: string;
}

/** 選択肢が1つなら1行で、複数ならどこまでが1つの選択肢か分かるように箇条書きで表示する。 */
function ResultChoices({ label, texts, className }: ResultChoicesProps) {
  if (texts.length <= 1) {
    return (
      <p>
        {label}: <span className={className}>{texts[0] ?? 'スキップ（未回答）'}</span>
      </p>
    );
  }
  return (
    <div>
      <p>{label}:</p>
      <ul aria-label={label} className={`list-disc pl-5 ${className}`}>
        {texts.map((text, index) => (
          <li key={index}>{text}</li>
        ))}
      </ul>
    </div>
  );
}

export function QuizPlayPage() {
  const { quizId } = useParams<{ quizId: string }>();
  const { user, quizRepository, studyRepository } = useApp();
  const navigate = useNavigate();
  const userId = user?.id;

  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [stats, setStats] = useState<QuestionStat[]>([]);
  const [pendingSession, setPendingSession] = useState<QuizSession | null>(null);
  const {
    saveFailed,
    beginStep: beginSaveStep,
    reset: resetSaveWarning,
    track: trackSave,
  } = useSaveWarning();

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
  const [activeSettings, setActiveSettings] = useState<ActiveSessionSettings | null>(null);
  // One-by-one: the current question was skipped, so its answer is revealed without a pick.
  const [skippedCurrent, setSkippedCurrent] = useState(false);

  // After an answer is picked (or confirmed, when several must be picked), bring the "次へ"
  // button into view so small screens don't have to scroll down past the explanation by hand.
  const nextButtonRef = useRef<HTMLButtonElement>(null);
  const [scrollToNextRequest, setScrollToNextRequest] = useState(0);

  useEffect(() => {
    if (scrollToNextRequest === 0) return;
    const button = nextButtonRef.current;
    if (!button || typeof button.scrollIntoView !== 'function') return;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 'nearest' leaves the page alone when the button is already visible (e.g. on desktop).
    button.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'nearest' });
  }, [scrollToNextRequest]);

  useEffect(() => {
    let active = true;
    async function load() {
      setPhase('setup');
      setReviewFilter('all');
      setPreparedQuestions([]);
      setCurrentIndex(0);
      setAnswers({});
      setDraftSelection([]);
      setSkippedCurrent(false);
      setActiveSettings(null);
      resetSaveWarning();
      setScrollToNextRequest(0);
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
  }, [quizId, quizRepository, reloadCount, resetSaveWarning, studyRepository, userId]);

  const reviewCounts = useMemo(
    () => countReviewTargets(quiz?.questions ?? [], stats),
    [quiz, stats],
  );

  const persistSession = (
    settings: ActiveSessionSettings,
    prepared: readonly PreparedQuestion[],
    nextAnswers: Record<string, AnswerNumber[]>,
    nextIndex: number,
  ) => {
    if (!userId || !quiz) return;
    const quizIdToSave = quiz.id;
    trackSave(
      enqueueSessionWrite(userId, quizIdToSave, (signal) =>
        studyRepository.saveSession(
          userId,
          {
            quizId: quizIdToSave,
            ...settings,
            ...toSessionSnapshot(prepared),
            answers: nextAnswers,
            currentIndex: nextIndex,
          },
          signal,
        ),
      ),
    );
  };

  const recordAnswer = (question: Question, isCorrect: boolean) => {
    if (!userId) return;
    // Made once per answer and sent again with every retry, so that an answer that was saved
    // although its response got lost is not counted twice.
    const answerId = createAnswerId();
    trackSave(
      studyWriteQueue.enqueue(`answer:${userId}:${question.id}`, (signal) =>
        studyRepository.recordAnswer(
          userId,
          { quizId: question.quizId, questionId: question.id, isCorrect, answerId },
          signal,
        ),
      ),
    );
  };

  const finishSession = () => {
    setPhase('result');
    if (!userId || !quiz) return;
    const quizIdToDelete = quiz.id;
    trackSave(
      enqueueSessionWrite(userId, quizIdToDelete, (signal) =>
        studyRepository.deleteSession(userId, quizIdToDelete, signal),
      ),
    );
  };

  const startSession = (sourceQuestions: readonly Question[], targetFilter: ReviewFilter) => {
    const prepared = prepareQuizQuestions(sourceQuestions, {
      shuffleQuestions,
      shuffleChoices,
    });
    const settings: ActiveSessionSettings = { mode, targetFilter, shuffleQuestions, shuffleChoices };
    setPreparedQuestions(prepared);
    setCurrentIndex(0);
    setAnswers({});
    setDraftSelection([]);
    setSkippedCurrent(false);
    setActiveSettings(settings);
    setPendingSession(null);
    resetSaveWarning();
    setPhase('playing');
    // Starting anew overwrites any interrupted session without asking.
    persistSession(settings, prepared, {}, 0);
  };

  const resumeSession = () => {
    if (!quiz || !pendingSession) return;
    const restored = restorePreparedQuestions(quiz.questions, pendingSession);
    if (!restored) {
      setPendingSession(null);
      return;
    }
    setMode(pendingSession.mode);
    setShuffleQuestions(pendingSession.shuffleQuestions);
    setShuffleChoices(pendingSession.shuffleChoices);
    setActiveSettings({
      mode: pendingSession.mode,
      targetFilter: pendingSession.targetFilter,
      shuffleQuestions: pendingSession.shuffleQuestions,
      shuffleChoices: pendingSession.shuffleChoices,
    });
    setPreparedQuestions(restored);
    setAnswers(pendingSession.answers);
    setDraftSelection([]);
    setSkippedCurrent(false);
    setPendingSession(null);
    resetSaveWarning();
    if (pendingSession.currentIndex >= restored.length) {
      setCurrentIndex(restored.length - 1);
      finishSession();
      return;
    }
    setCurrentIndex(pendingSession.currentIndex);
    setPhase('playing');
  };

  const currentQuestion = preparedQuestions[currentIndex];
  const confirmedSelection = currentQuestion ? answers[currentQuestion.source.id] : undefined;
  const selectedNumbers = confirmedSelection ?? draftSelection;
  const requiredCount = currentQuestion?.source.correctAnswers.length ?? 1;
  const isMultiple = requiredCount > 1;
  const isSelectionComplete = selectedNumbers.length === requiredCount;
  const isRevealed = mode === 'one_by_one' && (confirmedSelection !== undefined || skippedCurrent);

  const result = useMemo(() => {
    if (phase !== 'result') return null;
    return calculateQuizResult(preparedQuestions, answers);
  }, [phase, preparedQuestions, answers]);

  const wrongQuestions = useMemo(() => {
    if (phase !== 'result') return [];
    return extractWrongQuestions(preparedQuestions, answers);
  }, [phase, preparedQuestions, answers]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        読み込み中...
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-3" />
          <div role="alert">
            <p className="text-slate-700 font-medium">問題集を読み込めませんでした</p>
            <p className="text-sm text-slate-500 mt-1">
              通信環境を確認して、「再読み込み」を押してください。
            </p>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setReloadCount((prev) => prev + 1)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>再読み込み</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>ダッシュボードへ戻る</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!quiz) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-4">
          <p className="text-slate-800 font-semibold">問題集が見つかりませんでした。</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ダッシュボードへ戻る</span>
          </button>
        </div>
      </div>
    );
  }

  const handleSelectChoice = (choice: PreparedChoice) => {
    if (!currentQuestion || isRevealed) return;
    const picked = choice.originalNumber;

    if (isMultiple) {
      // Pressing again takes the pick back; the answer is final only once it is confirmed.
      setDraftSelection((prev) => {
        if (prev.includes(picked)) return prev.filter((num) => num !== picked);
        return prev.length < requiredCount ? [...prev, picked].sort((a, b) => a - b) : prev;
      });
      return;
    }

    setScrollToNextRequest((prev) => prev + 1);
    if (mode === 'one_by_one') {
      // One-by-one: the answer is final the moment it is picked.
      confirmAnswer([picked]);
    } else {
      setDraftSelection([picked]);
    }
  };

  /** Makes the selection final: this is the only place an answer is recorded and saved. */
  const confirmAnswer = (selection: AnswerNumber[]) => {
    if (!currentQuestion || !activeSettings) return;
    beginSaveStep();
    const nextAnswers = { ...answers, [currentQuestion.source.id]: selection };
    setAnswers(nextAnswers);
    setDraftSelection([]);
    recordAnswer(
      currentQuestion.source,
      isCorrectSelection(selection, currentQuestion.source.correctAnswers),
    );
    persistSession(activeSettings, preparedQuestions, nextAnswers, currentIndex + 1);
  };

  const handleConfirm = () => {
    if (isRevealed || !isSelectionComplete) return;
    confirmAnswer(draftSelection);
    setScrollToNextRequest((prev) => prev + 1);
  };

  const goToNextQuestion = () => {
    setSkippedCurrent(false);
    setDraftSelection([]);
    if (currentIndex + 1 < preparedQuestions.length) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      finishSession();
    }
  };

  const handleNext = () => {
    // Test mode: the answer becomes final when moving on.
    if (mode === 'test') {
      if (!isSelectionComplete) return;
      confirmAnswer(draftSelection);
    } else {
      beginSaveStep();
    }
    goToNextQuestion();
  };

  // Skipping means "I don't know": it is recorded as a wrong answer so a lucky guess
  // never counts as mastered, and the question stays a review target.
  const handleSkip = () => {
    if (!currentQuestion || !activeSettings || isRevealed) return;
    beginSaveStep();
    setDraftSelection([]);
    recordAnswer(currentQuestion.source, false);
    persistSession(activeSettings, preparedQuestions, answers, currentIndex + 1);

    if (mode === 'one_by_one') {
      setSkippedCurrent(true);
      setScrollToNextRequest((prev) => prev + 1);
      return;
    }
    goToNextQuestion();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>戻る</span>
          </button>
          <h1 className="font-bold text-slate-900 truncate text-sm sm:text-base">
            {quiz.title}
          </h1>
          <div className="w-10" />
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6 sm:py-8">
        {saveFailed && (
          <p
            role="status"
            className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>学習記録を保存できませんでした</span>
          </p>
        )}

        {phase === 'setup' && (
          <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
            {pendingSession && (
              <ResumeSessionCard session={pendingSession} onResume={resumeSession} />
            )}

            <div>
              <h2 className="text-xl font-bold text-slate-900">{quiz.title}</h2>
              <p className="text-sm text-slate-500 mt-1">
                全 {quiz.questions.length} 問・出題設定を選んでスタートしてください
              </p>
            </div>

            <ReviewFilterSelector
              value={reviewFilter}
              counts={reviewCounts}
              onChange={setReviewFilter}
            />

            <div className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">出題モード</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`flex flex-col gap-1 rounded-xl border p-4 cursor-pointer transition-colors ${
                    mode === 'one_by_one'
                      ? 'border-indigo-600 bg-indigo-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="quizMode"
                      value="one_by_one"
                      checked={mode === 'one_by_one'}
                      onChange={() => setMode('one_by_one')}
                      className="accent-indigo-600"
                    />
                    <span className="font-semibold text-slate-900">
                      一問一答モード
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 pl-6">
                    解答直後に正誤と解説を表示
                  </span>
                </label>

                <label
                  className={`flex flex-col gap-1 rounded-xl border p-4 cursor-pointer transition-colors ${
                    mode === 'test'
                      ? 'border-indigo-600 bg-indigo-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="quizMode"
                      value="test"
                      checked={mode === 'test'}
                      onChange={() => setMode('test')}
                      className="accent-indigo-600"
                    />
                    <span className="font-semibold text-slate-900">
                      テストモード
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 pl-6">
                    全問終了後にまとめて採点
                  </span>
                </label>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">シャッフル設定</p>
              <div className="space-y-2.5">
                <label className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 cursor-pointer hover:bg-slate-50">
                  <div className="flex items-center gap-2.5">
                    <Shuffle className="w-4 h-4 text-slate-500" />
                    <span className="text-sm font-medium text-slate-800">
                      問題順をシャッフル
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600"
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 cursor-pointer hover:bg-slate-50">
                  <div className="flex items-center gap-2.5">
                    <Shuffle className="w-4 h-4 text-slate-500" />
                    <span className="text-sm font-medium text-slate-800">
                      選択肢順をシャッフル
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={shuffleChoices}
                    onChange={(e) => setShuffleChoices(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600"
                  />
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                startSession(filterQuestionsByReview(quiz.questions, stats, reviewFilter), reviewFilter)
              }
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3.5 transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>スタート</span>
            </button>
          </section>
        )}

        {phase === 'playing' && currentQuestion && (
          <section className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>
                  {mode === 'one_by_one' ? '一問一答モード' : 'テストモード'}
                </span>
                <span>
                  {currentIndex + 1} / {preparedQuestions.length}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-300"
                  style={{
                    width: `${((currentIndex + 1) / preparedQuestions.length) * 100}%`,
                  }}
                />
              </div>
            </div>

            <div
              data-testid="question-card"
              className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-xs"
            >
              <p className="text-base sm:text-lg font-bold text-slate-900 whitespace-pre-wrap leading-relaxed">
                {currentQuestion.source.question}
              </p>

              {isMultiple && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-sm text-indigo-900">
                  <span className="font-semibold">{requiredCount}つ選んでください</span>
                  <span role="status" className="text-xs font-semibold tabular-nums">
                    {selectedNumbers.length} / {requiredCount} 選択中
                  </span>
                </div>
              )}

              <div className="space-y-3">
                {currentQuestion.choices.map((choice) => {
                  const isSelected = selectedNumbers.includes(choice.originalNumber);
                  // Once enough choices are picked, one must be taken back before picking another.
                  const isBlocked = isMultiple && isSelectionComplete && !isSelected;
                  let buttonStyle =
                    'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40';

                  if (isRevealed) {
                    if (choice.isCorrect) {
                      buttonStyle =
                        'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold';
                    } else if (isSelected && !choice.isCorrect) {
                      buttonStyle =
                        'border-rose-500 bg-rose-50 text-rose-900 font-semibold';
                    } else {
                      buttonStyle = 'border-slate-200 bg-slate-50 text-slate-400';
                    }
                  } else if (isSelected) {
                    buttonStyle =
                      'border-indigo-600 bg-indigo-50 text-indigo-900 font-semibold ring-1 ring-indigo-600';
                  } else if (isBlocked) {
                    buttonStyle = 'border-slate-200 bg-slate-50 text-slate-400';
                  }
                  const SelectionIcon = isSelected ? CheckSquare2 : Square;

                  return (
                    <button
                      key={choice.originalNumber}
                      type="button"
                      disabled={isRevealed || isBlocked}
                      aria-pressed={isMultiple ? isSelected : undefined}
                      onClick={() => handleSelectChoice(choice)}
                      className={`w-full text-left rounded-xl border px-4 py-4 text-sm sm:text-base transition-colors cursor-pointer disabled:cursor-default ${
                        isMultiple ? 'flex items-start gap-3' : ''
                      } ${buttonStyle}`}
                    >
                      {isMultiple ? (
                        <>
                          <SelectionIcon aria-hidden="true" className="w-5 h-5 mt-0.5 shrink-0" />
                          <span className="min-w-0">{choice.text}</span>
                        </>
                      ) : (
                        choice.text
                      )}
                    </button>
                  );
                })}
              </div>

              {isRevealed && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                  {skippedCurrent ? (
                    <div className="flex items-center gap-2 text-amber-700 font-bold">
                      <SkipForward className="w-5 h-5" />
                      <span>スキップしました（不正解として記録）</span>
                    </div>
                  ) : isCorrectSelection(selectedNumbers, currentQuestion.source.correctAnswers) ? (
                    <div className="flex items-center gap-2 text-emerald-700 font-bold">
                      <CheckCircle2 className="w-5 h-5" />
                      <span>正解！</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-rose-700 font-bold">
                      <XCircle className="w-5 h-5" />
                      <span>不正解</span>
                    </div>
                  )}
                  {currentQuestion.source.explanation && (
                    <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {currentQuestion.source.explanation}
                    </p>
                  )}
                </div>
              )}

              {isMultiple && mode === 'one_by_one' && !isRevealed && (
                <button
                  type="button"
                  disabled={!isSelectionComplete}
                  onClick={handleConfirm}
                  className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold py-3.5 transition-colors cursor-pointer"
                >
                  回答する
                </button>
              )}

              {(isRevealed || (mode === 'test' && (isMultiple || isSelectionComplete))) && (
                <button
                  ref={nextButtonRef}
                  type="button"
                  disabled={!isRevealed && !isSelectionComplete}
                  onClick={handleNext}
                  className="w-full scroll-mb-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold py-3.5 transition-colors cursor-pointer"
                >
                  {currentIndex + 1 < preparedQuestions.length
                    ? '次へ'
                    : '結果を見る'}
                </button>
              )}

              {!isRevealed && (
                <button
                  type="button"
                  onClick={handleSkip}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 text-sm font-semibold py-3 transition-colors cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                  <span>スキップ</span>
                </button>
              )}
            </div>
          </section>
        )}

        {phase === 'result' && result && (
          <section className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-4 shadow-xs">
              <p className="text-sm font-semibold text-slate-500">テスト結果</p>
              <div className="flex items-baseline justify-center gap-4">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900">
                  {result.correctCount} / {result.totalCount}
                </span>
                <span className="text-2xl sm:text-3xl font-bold text-indigo-600">
                  {result.accuracyPercent}%
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => startSession(quiz.questions, 'all')}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold py-3 px-4 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>もう一度解く</span>
                </button>

                {wrongQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => startSession(wrongQuestions, 'retry_wrong')}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold py-3 px-4 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>間違えた問題だけ解く</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold py-3 px-4 cursor-pointer"
                >
                  <span>ダッシュボードへ戻る</span>
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-base font-bold text-slate-900">全問の振り返り</h2>
              {result.items.map((item, idx) => (
                <article
                  key={`${item.questionId}-${idx}`}
                  className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm sm:text-base font-bold text-slate-900 whitespace-pre-wrap">
                      Q{idx + 1}. {item.questionText}
                    </p>
                    <span
                      className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        item.isCorrect
                          ? 'bg-emerald-50 text-emerald-700'
                          : item.selectedTexts.length === 0
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {item.isCorrect ? '正解' : item.selectedTexts.length === 0 ? 'スキップ' : '不正解'}
                    </span>
                  </div>

                  <div className="text-xs sm:text-sm space-y-1 text-slate-600">
                    <ResultChoices
                      label="あなたの回答"
                      texts={item.selectedTexts}
                      className={
                        item.isCorrect
                          ? 'text-emerald-700 font-semibold'
                          : 'text-rose-700 font-semibold'
                      }
                    />
                    <ResultChoices
                      label="正解"
                      texts={item.correctTexts}
                      className="text-emerald-700 font-semibold"
                    />
                  </div>

                  {item.explanation && (
                    <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs sm:text-sm text-slate-700 whitespace-pre-wrap">
                      {item.explanation}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
