import { RotateCcw } from 'lucide-react';
import type { QuizResult } from '../../domain/quizEngine';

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

interface QuizResultViewProps {
  result: QuizResult;
  canRetryWrong: boolean;
  onRetryAll: () => void;
  onRetryWrong: () => void;
  onBackToDashboard: () => void;
}

/** 採点結果と、全問の振り返り。 */
export function QuizResultView({
  result,
  canRetryWrong,
  onRetryAll,
  onRetryWrong,
  onBackToDashboard,
}: QuizResultViewProps) {
  return (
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
            onClick={onRetryAll}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold py-3 px-4 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>もう一度解く</span>
          </button>

          {canRetryWrong && (
            <button
              type="button"
              onClick={onRetryWrong}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold py-3 px-4 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>間違えた問題だけ解く</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToDashboard}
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
  );
}
