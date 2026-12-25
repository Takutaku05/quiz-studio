import { AlertCircle, ArrowLeft, RefreshCw } from 'lucide-react';

// 外側の min-h-screen の div はページ側に置く。画面が切り替わっても作り直されないようにするため。

interface QuizLoadFailedCardProps {
  onReload: () => void;
  onBackToDashboard: () => void;
}

/** 通信の失敗などで、問題集を取得できなかったとき。 */
export function QuizLoadFailedCard({ onReload, onBackToDashboard }: QuizLoadFailedCardProps) {
  return (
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
          onClick={onReload}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>再読み込み</span>
        </button>
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>ダッシュボードへ戻る</span>
        </button>
      </div>
    </div>
  );
}

/** 問題集が存在しないとき。 */
export function QuizNotFoundCard({ onBackToDashboard }: { onBackToDashboard: () => void }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-4">
      <p className="text-slate-800 font-semibold">問題集が見つかりませんでした。</p>
      <button
        type="button"
        onClick={onBackToDashboard}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>ダッシュボードへ戻る</span>
      </button>
    </div>
  );
}
