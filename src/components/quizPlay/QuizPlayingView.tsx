import type { Ref } from 'react';
import { CheckCircle2, CheckSquare2, SkipForward, Square, XCircle } from 'lucide-react';
import {
  isCorrectSelection,
  type PreparedChoice,
  type PreparedQuestion,
} from '../../domain/quizEngine';
import type { SelectionState } from '../../domain/quizSelection';
import type { QuizMode } from '../../domain/types';

interface QuizPlayingViewProps {
  question: PreparedQuestion;
  currentIndex: number;
  totalCount: number;
  mode: QuizMode;
  selection: SelectionState;
  skippedCurrent: boolean;
  /** 解答した後に画面内へスクロールする対象 */
  nextButtonRef: Ref<HTMLButtonElement>;
  onSelectChoice: (choice: PreparedChoice) => void;
  onConfirm: () => void;
  onNext: () => void;
  onSkip: () => void;
}

/** 出題中の画面。進捗、問題、選択肢、解答後の正誤と解説を表示する。 */
export function QuizPlayingView({
  question,
  currentIndex,
  totalCount,
  mode,
  selection,
  skippedCurrent,
  nextButtonRef,
  onSelectChoice,
  onConfirm,
  onNext,
  onSkip,
}: QuizPlayingViewProps) {
  const { selectedNumbers, requiredCount, isMultiple, isSelectionComplete, isRevealed } = selection;

  return (
    <section className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
          <span>
            {mode === 'one_by_one' ? '一問一答モード' : 'テストモード'}
          </span>
          <span>
            {currentIndex + 1} / {totalCount}
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-indigo-600 transition-all duration-300"
            style={{
              width: `${((currentIndex + 1) / totalCount) * 100}%`,
            }}
          />
        </div>
      </div>

      <div
        data-testid="question-card"
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-xs"
      >
        <p className="text-base sm:text-lg font-bold text-slate-900 whitespace-pre-wrap leading-relaxed">
          {question.source.question}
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
          {question.choices.map((choice) => {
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
                onClick={() => onSelectChoice(choice)}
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
            ) : isCorrectSelection(selectedNumbers, question.source.correctAnswers) ? (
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
            {question.source.explanation && (
              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                {question.source.explanation}
              </p>
            )}
          </div>
        )}

        {isMultiple && mode === 'one_by_one' && !isRevealed && (
          <button
            type="button"
            disabled={!isSelectionComplete}
            onClick={onConfirm}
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
            onClick={onNext}
            className="w-full scroll-mb-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold py-3.5 transition-colors cursor-pointer"
          >
            {currentIndex + 1 < totalCount
              ? '次へ'
              : '結果を見る'}
          </button>
        )}

        {!isRevealed && (
          <button
            type="button"
            onClick={onSkip}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 text-sm font-semibold py-3 transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
            <span>スキップ</span>
          </button>
        )}
      </div>
    </section>
  );
}
