import { ClipboardPaste, Upload } from 'lucide-react';

export type ImportTab = 'paste' | 'file';

interface ImportMethodTabsProps {
  activeTab: ImportTab;
  onChange: (tab: ImportTab) => void;
}

export function ImportMethodTabs({ activeTab, onChange }: ImportMethodTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="問題データの入力方法"
      className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'paste'}
        onClick={() => onChange('paste')}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
          activeTab === 'paste'
            ? 'bg-white text-indigo-700 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <ClipboardPaste className="w-4 h-4 shrink-0" />
        <span>テキストを貼り付け</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'file'}
        onClick={() => onChange('file')}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
          activeTab === 'file'
            ? 'bg-white text-indigo-700 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <Upload className="w-4 h-4 shrink-0" />
        <span>ファイルをアップロード</span>
      </button>
    </div>
  );
}
