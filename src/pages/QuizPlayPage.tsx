import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { QuizLoadFailedCard, QuizNotFoundCard } from '../components/quizPlay/QuizLoadCards';
import { QuizPlayingView } from '../components/quizPlay/QuizPlayingView';
import { QuizResultView } from '../components/quizPlay/QuizResultView';
import { QuizSetupView } from '../components/quizPlay/QuizSetupView';
import { useApp } from '../context/AppContext';
import { filterQuestionsByReview } from '../domain/studyFilters';
import type { Question, ReviewFilter } from '../domain/types';
import { useQuizLoader } from '../lib/useQuizLoader';
import { useQuizProgress } from '../lib/useQuizProgress';
import { useStudyRecorder } from '../lib/useStudyRecorder';

export function QuizPlayPage() {
  const { quizId } = useParams<{ quizId: string }>();
  const { user, quizRepository, studyRepository } = useApp();
  const navigate = useNavigate();
  const userId = user?.id;

  const recorder = useStudyRecorder({ userId, studyRepository });
  const progress = useQuizProgress(recorder);
  const { quiz, stats, pendingSession, clearPendingSession, loading, loadFailed, reload } =
    useQuizLoader({
      userId,
      quizId,
      quizRepository,
      studyRepository,
      onLoadStart: progress.reset,
    });
  const backToDashboard = () => navigate('/');

  // Every state has a <div> at the root, so React keeps it instead of building a new one.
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
        <QuizLoadFailedCard onReload={reload} onBackToDashboard={backToDashboard} />
      </div>
    );
  }
  if (!quiz) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <QuizNotFoundCard onBackToDashboard={backToDashboard} />
      </div>
    );
  }

  const startSession = (sourceQuestions: readonly Question[], targetFilter: ReviewFilter) => {
    clearPendingSession();
    progress.start(quiz, sourceQuestions, targetFilter);
  };

  const resumeSession = () => {
    if (!pendingSession) return;
    // Either way the offer goes away: a session that cannot be restored is of no use.
    clearPendingSession();
    progress.resume(quiz, pendingSession);
  };

  const { phase, currentQuestion, result, reviewFilter } = progress;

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
        {recorder.saveFailed && (
          <p
            role="status"
            className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>学習記録を保存できませんでした</span>
          </p>
        )}

        {phase === 'setup' && (
          <QuizSetupView
            quiz={quiz}
            stats={stats}
            pendingSession={pendingSession}
            reviewFilter={reviewFilter}
            mode={progress.mode}
            shuffleQuestions={progress.shuffleQuestions}
            shuffleChoices={progress.shuffleChoices}
            onReviewFilterChange={progress.setReviewFilter}
            onModeChange={progress.setMode}
            onShuffleQuestionsChange={progress.setShuffleQuestions}
            onShuffleChoicesChange={progress.setShuffleChoices}
            onStart={() =>
              startSession(filterQuestionsByReview(quiz.questions, stats, reviewFilter), reviewFilter)
            }
            onResume={resumeSession}
          />
        )}

        {phase === 'playing' && currentQuestion && (
          <QuizPlayingView
            question={currentQuestion}
            currentIndex={progress.currentIndex}
            totalCount={progress.totalCount}
            mode={progress.mode}
            selection={progress.selection}
            skippedCurrent={progress.skippedCurrent}
            nextButtonRef={progress.nextButtonRef}
            onSelectChoice={progress.selectChoice}
            onConfirm={progress.confirm}
            onNext={progress.next}
            onSkip={progress.skip}
          />
        )}

        {phase === 'result' && result && (
          <QuizResultView
            result={result}
            canRetryWrong={progress.wrongQuestions.length > 0}
            onRetryAll={() => startSession(quiz.questions, 'all')}
            onRetryWrong={() => startSession(progress.wrongQuestions, 'retry_wrong')}
            onBackToDashboard={backToDashboard}
          />
        )}
      </main>
    </div>
  );
}
