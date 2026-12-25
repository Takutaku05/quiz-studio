import { BookOpen, KeyRound, Link2, LogOut } from 'lucide-react';

interface DashboardHeaderProps {
  email: string | undefined;
  onOpenAiConnect: () => void;
  onOpenPasskeySettings: () => void;
  onSignOut: () => void;
}

export function DashboardHeader({
  email,
  onOpenAiConnect,
  onOpenPasskeySettings,
  onSignOut,
}: DashboardHeaderProps) {
  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
      <div className="max-w-4xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen className="w-6 h-6 text-indigo-600 shrink-0" />
          <span className="font-bold text-slate-900 truncate">Quiz Studio</span>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <span className="hidden md:inline text-xs text-slate-500 truncate max-w-[200px]">
            {email}
          </span>
          <button
            type="button"
            onClick={onOpenAiConnect}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 text-indigo-600" />
            <span>AI連携</span>
          </button>
          <button
            type="button"
            onClick={onOpenPasskeySettings}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
            <span>パスキー設定</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ログアウト</span>
          </button>
        </div>
      </div>
    </header>
  );
}
