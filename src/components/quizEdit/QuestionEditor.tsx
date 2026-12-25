import { memo, useId } from 'react';
import { Trash2, Undo2 } from 'lucide-react';
import type { QuestionDraft } from '../../domain/quizEdit';
import type { AnswerNumber } from '../../domain/types';

const CHOICES = [
  { number: 1, field: 'choice1', optional: false },
  { number: 2, field: 'choice2', optional: false },
  { number: 3, field: 'choice3', optional: true },
  { number: 4, field: 'choice4', optional: true },
] as const;

const INPUT_CLASS =
  'w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500';

/** 検証エラーのある問題へ移動するための、問題の枠の ID。 */
export function questionElementId(key: string): string {
  return `question-${key}`;
}

interface QuestionEditorProps {
  draft: QuestionDraft;
  /** 画面に表示する番号（1から） */
  number: number;
  errors: string[] | undefined;
  onChange: (key: string, changes: Partial<QuestionDraft>) => void;
  /** 保存済みの問題は削除の予定にし、まだ保存していない問題は取り除く */
  onDelete: (key: string) => void;
}

/** 1問分の入力欄。問題数が多くても入力が重くならないよう、変わった問題だけを描画し直す。 */
export const QuestionEditor = memo(function QuestionEditor({
  draft,
  number,
  errors,
  onChange,
  onDelete,
}: QuestionEditorProps) {
  const id = useId();
  const change = (changes: Partial<QuestionDraft>) => onChange(draft.key, changes);

  const toggleAnswer = (answer: AnswerNumber, checked: boolean) => {
    const others = draft.correctAnswers.filter((n) => n !== answer);
    change({ correctAnswers: checked ? [...others, answer].sort((a, b) => a - b) : others });
  };

  return (
    <div
      role="group"
      id={questionElementId(draft.key)}
      tabIndex={-1}
      aria-labelledby={`${id}-heading`}
      aria-describedby={errors ? `${id}-errors` : undefined}
      className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 shadow-xs focus:outline-none ${
        errors ? 'border-rose-300' : 'border-slate-200'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${id}-heading`} className="text-sm font-bold text-slate-900">
          問題{number}
        </h2>
        {draft.deleted ? (
          <button
            type="button"
            onClick={(event) => {
              // 「削除」と同じ位置に出るので、ダブルクリックの2回目では取り消さない
              if (event.detail <= 1) change({ deleted: false });
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
            <span>元に戻す</span>
          </button>
        ) : (
          <button
            type="button"
            aria-label={`問題${number}を削除`}
            onClick={(event) => {
              // まだ保存していない問題はすぐ消えるので、ダブルクリックの2回目で次の問題を消さない
              if (event.detail <= 1) onDelete(draft.key);
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>削除</span>
          </button>
        )}
      </div>

      {draft.deleted ? (
        <p className="text-sm text-slate-500">
          <span className="line-through break-words">{draft.question}</span>
          <span className="block mt-1 text-rose-700">
            保存すると削除します。この問題の学習履歴も消えます。
          </span>
        </p>
      ) : (
        <>
          <div>
            <label
              htmlFor={`${id}-question`}
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              問題文
            </label>
            <textarea
              id={`${id}-question`}
              rows={2}
              // 「問題を追加」を押した直後に、そのまま入力できるようにする
              autoFocus={draft.id === null}
              value={draft.question}
              onChange={(event) => change({ question: event.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 mb-1">
              選択肢（正解にチェック。複数選べます）
            </legend>
            {CHOICES.map((choice) => (
              <div key={choice.number} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  aria-label={`選択肢${choice.number}を正解にする`}
                  checked={draft.correctAnswers.includes(choice.number)}
                  onChange={(event) => toggleAnswer(choice.number, event.target.checked)}
                  className="w-5 h-5 shrink-0 accent-indigo-600 cursor-pointer"
                />
                {/* 取り込んだ選択肢には改行が入ることがあり、1行の入力欄では消えてしまう */}
                <textarea
                  rows={1}
                  aria-label={`選択肢${choice.number}`}
                  placeholder={`選択肢${choice.number}${choice.optional ? '（任意）' : ''}`}
                  value={draft[choice.field]}
                  onChange={(event) => change({ [choice.field]: event.target.value })}
                  className={`${INPUT_CLASS} field-sizing-content resize-y`}
                />
              </div>
            ))}
          </fieldset>

          <div>
            <label
              htmlFor={`${id}-explanation`}
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              解説（任意）
            </label>
            <textarea
              id={`${id}-explanation`}
              rows={2}
              value={draft.explanation}
              onChange={(event) => change({ explanation: event.target.value })}
              className={INPUT_CLASS}
            />
          </div>
        </>
      )}

      {errors && (
        <ul id={`${id}-errors`} className="space-y-1 text-sm text-rose-700">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
    </div>
  );
});
