import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus, RefreshCw, Save } from 'lucide-react';
import {
  buildQuizUpdate,
  createEmptyDraft,
  hasDraftChanges,
  type QuestionDraft,
  toQuestionDraft,
} from '../../domain/quizEdit';
import type { Quiz, QuizUpdate } from '../../domain/types';
import { QuizUpdateError } from '../../repositories/quizUpdateError';
import { questionElementId, QuestionEditor } from './QuestionEditor';

const TITLE_INPUT_ID = 'quiz-edit-title';

interface SaveFailure {
  message: string;
  /** ほかの場所で変更されていたため、読み直すまで保存できない */
  isConflict: boolean;
}

function toSaveFailure(error: unknown): SaveFailure {
  if (error instanceof QuizUpdateError) {
    return { message: error.message, isConflict: error.reason === 'conflict' };
  }
  return {
    message:
      '保存できませんでした。通信環境を確認して、もう一度お試しください。通信が途中で切れたときは、保存が済んでいる場合もあります。',
    isConflict: false,
  };
}

interface QuizEditFormProps {
  quiz: Quiz;
  onSave: (update: QuizUpdate) => Promise<void>;
  /** 保存した後と、変更を破棄したとき */
  onLeave: () => void;
  onReload: () => void;
}

export function QuizEditForm({ quiz, onSave, onLeave, onReload }: QuizEditFormProps) {
  const [title, setTitle] = useState(quiz.title);
  const [drafts, setDrafts] = useState<QuestionDraft[]>(() => quiz.questions.map(toQuestionDraft));
  const [titleError, setTitleError] = useState<string | null>(null);
  const [questionErrors, setQuestionErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const savingRef = useRef(false);
  const addedCount = useRef(0);
  const mountedRef = useRef(true);

  const hasChanges = hasDraftChanges(quiz, title, drafts);

  useEffect(() => {
    if (!hasChanges) return;
    const confirmUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', confirmUnload);
    return () => window.removeEventListener('beforeunload', confirmUnload);
  }, [hasChanges]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearQuestionErrors = useCallback((key: string) => {
    setFormError(null);
    setQuestionErrors(({ [key]: _cleared, ...rest }) => rest);
  }, []);

  const changeQuestion = useCallback(
    (key: string, changes: Partial<QuestionDraft>) => {
      clearQuestionErrors(key);
      setDrafts((prev) =>
        prev.map((draft) => (draft.key === key ? { ...draft, ...changes } : draft)),
      );
    },
    [clearQuestionErrors],
  );

  const deleteQuestion = useCallback(
    (key: string) => {
      clearQuestionErrors(key);
      setDrafts((prev) =>
        prev.flatMap((draft) => {
          if (draft.key !== key) return [draft];
          return draft.id === null ? [] : [{ ...draft, deleted: true }];
        }),
      );
    },
    [clearQuestionErrors],
  );

  const addQuestion = () => {
    addedCount.current += 1;
    const key = `new-${addedCount.current}`;
    setFormError(null);
    setDrafts((prev) => [...prev, createEmptyDraft(key)]);
  };

  const save = async () => {
    if (savingRef.current) return;
    setFailure(null);
    const result = buildQuizUpdate(quiz, title, drafts);
    if (!result.ok) {
      setTitleError(result.titleError);
      setQuestionErrors(result.questionErrors);
      setFormError(result.formError);
      const firstInvalid = drafts.find((draft) => result.questionErrors[draft.key]);
      if (result.titleError) {
        document.getElementById(TITLE_INPUT_ID)?.focus();
      } else if (firstInvalid) {
        document.getElementById(questionElementId(firstInvalid.key))?.focus();
      }
      return;
    }
    if (!result.update) {
      onLeave();
      return;
    }

    savingRef.current = true;
    setSaving(true);
    // 送った変更は取り消せないので、保存中は破棄を選ばせない
    setConfirmingLeave(false);
    try {
      await onSave(result.update);
    } catch (error) {
      setFailure(toSaveFailure(error));
      savingRef.current = false;
      setSaving(false);
      return;
    }
    // 成功したら保存中のままにする。画面が移るまでの間に、もう一度送らないため
    // 完了を待たずに別の画面へ移っていたら、その画面から離れさせない
    if (mountedRef.current) onLeave();
  };

  const invalidParts = [
    ...(titleError ? ['タイトル'] : []),
    ...drafts.flatMap((draft, index) => (questionErrors[draft.key] ? [`問題${index + 1}`] : [])),
  ];
  const messages = [
    ...(invalidParts.length > 0 ? [`入力内容を直してください（${invalidParts.join('、')}）。`] : []),
    ...(formError ? [formError] : []),
    ...(failure ? [failure.message] : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 py-3 space-y-3">
          {confirmingLeave ? (
            <div role="group" aria-label="変更の破棄の確認" className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-slate-700 mr-auto">保存していない変更があります。</p>
              <button
                type="button"
                onClick={onLeave}
                className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
              >
                変更を破棄して戻る
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmingLeave(false)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                編集を続ける
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => (hasChanges ? setConfirmingLeave(true) : onLeave())}
              className="inline-flex items-center gap-1.5 py-2 text-sm text-slate-600 hover:text-slate-900 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>ダッシュボードへ戻る</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">問題集を編集</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            直した問題の学習履歴は残ります。保存した後は元に戻せません。
          </p>
        </div>

        <fieldset disabled={saving} className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs">
            <label
              htmlFor={TITLE_INPUT_ID}
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              問題集タイトル
            </label>
            <input
              id={TITLE_INPUT_ID}
              type="text"
              value={title}
              aria-invalid={titleError !== null}
              aria-describedby={titleError ? `${TITLE_INPUT_ID}-error` : undefined}
              onChange={(event) => {
                setTitleError(null);
                setTitle(event.target.value);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {titleError && (
              <p id={`${TITLE_INPUT_ID}-error`} className="mt-1 text-sm text-rose-700">
                {titleError}
              </p>
            )}
          </div>

          {drafts.map((draft, index) => (
            <QuestionEditor
              key={draft.key}
              draft={draft}
              number={index + 1}
              errors={questionErrors[draft.key]}
              onChange={changeQuestion}
              onDelete={deleteQuestion}
            />
          ))}

          <button
            type="button"
            onClick={addQuestion}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-2xl border border-dashed border-slate-300 bg-white text-sm font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>問題を追加</span>
          </button>
        </fieldset>
      </main>

      <div className="sticky bottom-0 bg-white border-t border-slate-200">
        <div className="max-w-3xl mx-auto px-4 py-3 space-y-3">
          {messages.length > 0 && (
            <div role="alert" className="text-sm text-rose-700 space-y-1">
              {messages.map((message) => (
                <p key={message}>{message}</p>
              ))}
              {failure?.isConflict && (
                <p>最新の内容を読み込むと、この画面での変更は破棄されます。</p>
              )}
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {failure?.isConflict && (
              <button
                type="button"
                onClick={onReload}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>最新の内容を読み込む</span>
              </button>
            )}
            <button
              type="button"
              disabled={!hasChanges}
              // Not `disabled` while saving: that would drop keyboard focus, which a retry needs.
              aria-disabled={saving}
              onClick={() => {
                void save();
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 aria-disabled:opacity-60 text-white text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? '保存中...' : '保存'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
