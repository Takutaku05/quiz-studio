import { CheckCircle2, Play, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ImportSharedQuizResult } from '../../domain/types';

interface ActionErrorNoticeProps {
  message: string;
  onClose: () => void;
}

/**
 * 削除・ログアウトなどの失敗の通知。スクロール中も見えるように `sticky` にしている。
 * 固定されるのは親要素の範囲だけなので、`<main>` の直下に置き、ほかの要素で包まない。
 */
export function ActionErrorNotice({ message, onClose }: ActionErrorNoticeProps) {
  return (
    <div
      role="alert"
      className="sticky top-20 z-10 mb-6 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center justify-between gap-3 text-sm text-rose-700"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="エラー通知を閉じる"
        className="p-1 rounded-lg text-rose-600 hover:bg-rose-100 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

interface ImportNoticeProps {
  result: ImportSharedQuizResult;
  onClose: () => void;
}

/** 共有リンクからインポートした結果の通知。 */
export function ImportNotice({ result, onClose }: ImportNoticeProps) {
  return (
    <div
      role="status"
      className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
        <p className="text-sm font-medium text-emerald-900">
          {result.status === 'imported'
            ? `「${result.title}」（${result.questionCount}問）をマイ問題集にインポートしました。`
            : result.status === 'already_imported'
              ? `「${result.title}」はすでにマイ問題集にインポート済みです。`
              : `「${result.title}」はあなたが作成した問題集です。`}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Link
          to={`/quiz/${result.quizId}`}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{result.status === 'imported' ? '今すぐプレイ' : '問題集を開く'}</span>
        </Link>
        <button
          type="button"
          onClick={onClose}
          aria-label="通知を閉じる"
          className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
