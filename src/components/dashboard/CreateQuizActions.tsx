import { Download, FileSpreadsheet, Plus, Sparkles } from 'lucide-react';

interface CreateQuizActionsProps {
  /** `header`: 見出しの横（常に表示）、`emptyState`: 問題集が 0 件のときの案内の中 */
  variant: 'header' | 'emptyState';
  downloadingXlsx: boolean;
  onCreateWithAi: () => void;
  onUpload: () => void;
  onDownloadXlsx: () => void;
  onDownloadCsv: () => void;
}

const BUTTON = 'inline-flex items-center py-2.5 rounded-xl text-sm cursor-pointer';

/** 置き場所によって違う文言と見た目。ほかは共通。 */
const VARIANTS = {
  header: {
    container: 'gap-2.5',
    button: 'justify-center',
    uploadButton: 'shadow-xs transition-colors',
    templateButton: 'gap-1.5 px-3.5 transition-colors',
    csvButton: 'border-slate-200 hover:bg-slate-100',
    uploadLabel: '新規問題集アップロード',
    xlsxLabel: 'テンプレートExcel',
    csvLabel: 'テンプレートCSV',
  },
  emptyState: {
    container: 'justify-center gap-3',
    button: '',
    uploadButton: '',
    templateButton: 'gap-2 px-4',
    csvButton: 'border-slate-300 hover:bg-slate-50',
    uploadLabel: '最初の問題集をアップロード',
    xlsxLabel: 'テンプレートExcel（.xlsx）をダウンロード',
    csvLabel: 'テンプレートCSVをダウンロード',
  },
};

/** 問題集を作る 2 つの方法と、テンプレートのダウンロードのボタン。 */
export function CreateQuizActions({
  variant,
  downloadingXlsx,
  onCreateWithAi,
  onUpload,
  onDownloadXlsx,
  onDownloadCsv,
}: CreateQuizActionsProps) {
  const styles = VARIANTS[variant];

  return (
    <div className={`flex flex-wrap items-center ${styles.container}`}>
      <button
        type="button"
        onClick={onCreateWithAi}
        className={`${BUTTON} gap-2 px-4 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-semibold shadow-sm transition-all ${styles.button}`}
      >
        <Sparkles className="w-4 h-4" />
        <span>AIで問題集を作る</span>
      </button>
      <button
        type="button"
        onClick={onUpload}
        className={`${BUTTON} gap-2 px-4 bg-white border border-indigo-300 hover:bg-indigo-50 text-indigo-700 font-semibold ${styles.button} ${styles.uploadButton}`}
      >
        <Plus className="w-4 h-4" />
        <span>{styles.uploadLabel}</span>
      </button>
      <button
        type="button"
        disabled={downloadingXlsx}
        onClick={onDownloadXlsx}
        className={`${BUTTON} bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 font-medium disabled:opacity-60 ${styles.button} ${styles.templateButton}`}
      >
        <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
        <span>{downloadingXlsx ? 'Excel作成中...' : styles.xlsxLabel}</span>
      </button>
      <button
        type="button"
        onClick={onDownloadCsv}
        className={`${BUTTON} bg-white border text-slate-700 font-medium ${styles.button} ${styles.templateButton} ${styles.csvButton}`}
      >
        <Download className="w-4 h-4 text-indigo-600" />
        <span>{styles.csvLabel}</span>
      </button>
    </div>
  );
}
