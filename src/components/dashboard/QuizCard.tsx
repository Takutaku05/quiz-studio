import { Pencil, Play, Share2, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { QuizSession, QuizSummary, QuizWeakSummary } from '../../domain/types';
import { QuizStudyBadges } from '../QuizStudyBadges';

interface QuizCardProps {
  quiz: QuizSummary;
  session: QuizSession | null;
  weakSummary: QuizWeakSummary | null;
  /** 削除してよいか確認中（「編集」「共有」「削除」の代わりに「削除を確定」「戻る」を出す） */
  isConfirmingDelete: boolean;
  deleting: boolean;
  onShare: () => void;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

export function QuizCard({
  quiz,
  session,
  weakSummary,
  isConfirmingDelete,
  deleting,
  onShare,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: QuizCardProps) {
  const createdDate = new Date(quiz.createdAt).toLocaleDateString('ja-JP');

  return (
    <article className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4 shadow-xs">
      <div>
        <h2 className="text-lg font-bold text-slate-900 line-clamp-2">{quiz.title}</h2>
        <div className="flex items-center gap-3 mt-2 text-xs text-slate-500">
          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-medium">
            {quiz.questionCount}問
          </span>
          <span>作成日: {createdDate}</span>
        </div>
        <QuizStudyBadges session={session} weakSummary={weakSummary} />
      </div>

      <div className="space-y-2 pt-3 border-t border-slate-100">
        <Link
          to={`/quiz/${quiz.id}`}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors"
        >
          <Play className="w-4 h-4" />
          <span>プレイ</span>
        </Link>

        {isConfirmingDelete ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              // Not `disabled`: that would drop keyboard focus, which a retry needs.
              aria-disabled={deleting}
              onClick={onConfirmDelete}
              className="px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer aria-disabled:opacity-60"
            >
              {deleting ? '削除中...' : '削除を確定'}
            </button>
            <button
              type="button"
              onClick={onCancelDelete}
              className="px-2.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              戻る
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Link
              to={`/quiz/${quiz.id}/edit`}
              className="inline-flex items-center justify-center gap-1 px-2 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:text-indigo-700 hover:border-indigo-200 hover:bg-indigo-50 text-sm transition-colors"
            >
              <Pencil className="w-4 h-4" />
              <span>編集</span>
            </Link>
            <button
              type="button"
              onClick={onShare}
              aria-label="共有"
              className="inline-flex items-center justify-center gap-1 px-2 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:text-indigo-700 hover:border-indigo-200 hover:bg-indigo-50 text-sm transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>共有</span>
            </button>
            <button
              type="button"
              onClick={onRequestDelete}
              aria-label="削除"
              className="inline-flex items-center justify-center gap-1 px-2 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 text-sm transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>削除</span>
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
