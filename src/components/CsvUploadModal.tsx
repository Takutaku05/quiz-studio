import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ParsedQuestion } from '../domain/types';
import { useQuizFileState } from '../lib/useQuizFileState';
import { useQuizPasteState } from '../lib/useQuizPasteState';
import { useTemplateGuide } from '../lib/useTemplateGuide';
import { ImportMethodTabs, type ImportTab } from './ImportMethodTabs';
import { QuizFileUploadPanel } from './QuizFileUploadPanel';
import { QuizImportFeedback, QuizTextPastePanel } from './QuizImportShared';
import { QuizTemplateGuide } from './QuizTemplateGuide';

interface CsvUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (title: string, questions: ParsedQuestion[]) => Promise<void>;
}

const MOBILE_BREAKPOINT_PX = 640;

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (window.innerWidth < MOBILE_BREAKPOINT_PX) {
    return true;
  }
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT_PX - 1}px)`).matches
  );
}

function getDefaultImportTab(): ImportTab {
  return isMobileViewport() ? 'paste' : 'file';
}

export function CsvUploadModal({ isOpen, onClose, onSave }: CsvUploadModalProps) {
  const [activeTab, setActiveTab] = useState<ImportTab>(() => getDefaultImportTab());
  const [isGuideExpanded, setIsGuideExpanded] = useState<boolean>(() => !isMobileViewport());
  const [title, setTitle] = useState('');
  const titleManuallyEditedRef = useRef(false);
  const titleRef = useRef(title);
  titleRef.current = title;

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const {
    pastedText,
    pasteFormat,
    pasteQuestions,
    pasteErrors,
    clipboardNotice,
    applyPastedText,
    handlePasteFromClipboard,
    resetPasteState,
  } = useQuizPasteState({
    onBeforeApply: () => setSaveError(null),
    onSuggestTitle: (suggestedTitle) => {
      if (!titleManuallyEditedRef.current && titleRef.current.trim() === '') {
        setTitle(suggestedTitle);
      }
    },
  });

  const fileState = useQuizFileState({
    onBeforeParse: () => setSaveError(null),
    onSuggestTitle: (suggestedTitle) => {
      if (!titleManuallyEditedRef.current) {
        setTitle(suggestedTitle);
      }
    },
  });
  const { resetFileState } = fileState;

  const guide = useTemplateGuide({ onDownloadError: setSaveError });
  const { resetTemplateGuide } = guide;

  const resetState = useCallback(() => {
    titleManuallyEditedRef.current = false;
    setActiveTab(getDefaultImportTab());
    setIsGuideExpanded(!isMobileViewport());
    setTitle('');
    resetFileState();
    resetPasteState();
    setSaveError(null);
    setSaving(false);
    resetTemplateGuide();
  }, [resetFileState, resetPasteState, resetTemplateGuide]);

  useEffect(() => {
    if (!isOpen) {
      resetState();
      return;
    }
    setActiveTab(getDefaultImportTab());
    setIsGuideExpanded(!isMobileViewport());
  }, [isOpen, resetState]);

  if (!isOpen) return null;

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    titleManuallyEditedRef.current = nextTitle.trim().length > 0;
  };

  const activeParsing = activeTab === 'file' ? fileState.parsing : false;
  const activeQuestions = activeTab === 'paste' ? pasteQuestions : fileState.fileQuestions;
  const activeErrors = activeTab === 'paste' ? pasteErrors : fileState.fileErrors;
  const activeSourceFormat = activeTab === 'paste' ? pasteFormat : fileState.fileSourceType;
  const rowLabelUnit = activeSourceFormat === 'json' ? '問目' : '行目';

  const canSave =
    !activeParsing &&
    title.trim().length > 0 &&
    activeQuestions.length > 0 &&
    activeErrors.length === 0 &&
    !saving;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(title.trim(), activeQuestions);
      resetState();
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存に失敗しました。');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-upload-title"
    >
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl border border-slate-200 max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <h2 id="csv-upload-title" className="text-lg font-bold text-slate-900">
            新規問題集アップロード
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="閉じる"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <div>
            <label
              htmlFor="quiz-title"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              問題集タイトル
            </label>
            <input
              id="quiz-title"
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="例: AWS 基礎問題集（JSON貼り付け時は自動入力）"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <ImportMethodTabs activeTab={activeTab} onChange={setActiveTab} />

          {activeTab === 'paste' ? (
            <div role="tabpanel" aria-label="テキストを貼り付け">
              <QuizTextPastePanel
                inputId="quiz-paste-input"
                pastedText={pastedText}
                clipboardNotice={clipboardNotice}
                onChangeText={applyPastedText}
                onPasteFromClipboard={() => {
                  void handlePasteFromClipboard();
                }}
              />
            </div>
          ) : (
            <QuizFileUploadPanel fileState={fileState} />
          )}

          <QuizImportFeedback
            parsing={activeParsing}
            errors={activeErrors}
            questionCount={activeQuestions.length}
            rowLabelUnit={rowLabelUnit}
          />

          <QuizTemplateGuide
            guide={guide}
            isExpanded={isGuideExpanded}
            onToggleExpanded={() => setIsGuideExpanded((prev) => !prev)}
          />

          {saveError && (
            <p role="alert" className="text-sm text-rose-600">
              {saveError}
            </p>
          )}

          <div className="sticky bottom-0 bg-white flex items-center justify-end gap-3 pt-3 pb-1 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-500 text-sm font-semibold text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
