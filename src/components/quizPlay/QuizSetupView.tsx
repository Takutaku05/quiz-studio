import { useMemo } from 'react';
import { Play, Shuffle } from 'lucide-react';
import { countReviewTargets, type StatsBasedFilter } from '../../domain/studyFilters';
import type { QuestionStat, Quiz, QuizMode, QuizSession } from '../../domain/types';
import { ResumeSessionCard } from '../ResumeSessionCard';
import { ReviewFilterSelector } from '../ReviewFilterSelector';

interface QuizSetupViewProps {
  quiz: Quiz;
  stats: QuestionStat[];
  pendingSession: QuizSession | null;
  reviewFilter: StatsBasedFilter;
  mode: QuizMode;
  shuffleQuestions: boolean;
  shuffleChoices: boolean;
  onReviewFilterChange: (filter: StatsBasedFilter) => void;
  onModeChange: (mode: QuizMode) => void;
  onShuffleQuestionsChange: (checked: boolean) => void;
  onShuffleChoicesChange: (checked: boolean) => void;
  onStart: () => void;
  onResume: () => void;
}

/** 出題範囲・モード・シャッフルを選ぶ画面。中断したセッションがあれば再開もできる。 */
export function QuizSetupView({
  quiz,
  stats,
  pendingSession,
  reviewFilter,
  mode,
  shuffleQuestions,
  shuffleChoices,
  onReviewFilterChange,
  onModeChange,
  onShuffleQuestionsChange,
  onShuffleChoicesChange,
  onStart,
  onResume,
}: QuizSetupViewProps) {
  const reviewCounts = useMemo(() => countReviewTargets(quiz.questions, stats), [quiz, stats]);

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
      {pendingSession && (
        <ResumeSessionCard session={pendingSession} onResume={onResume} />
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
        onChange={onReviewFilterChange}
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
                onChange={() => onModeChange('one_by_one')}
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
                onChange={() => onModeChange('test')}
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
              onChange={(e) => onShuffleQuestionsChange(e.target.checked)}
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
              onChange={(e) => onShuffleChoicesChange(e.target.checked)}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>
        </div>
      </div>

      <button
        type="button"
        onClick={onStart}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3.5 transition-colors cursor-pointer"
      >
        <Play className="w-4 h-4" />
        <span>スタート</span>
      </button>
    </section>
  );
}
