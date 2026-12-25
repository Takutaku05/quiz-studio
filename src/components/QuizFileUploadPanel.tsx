import type { DragEvent } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { REQUIRED_CSV_HEADERS } from '../domain/csvParser';
import { XLSX_MIME_TYPE } from '../domain/quizFileFormat';
import type { QuizFileState } from '../lib/useQuizFileState';

interface QuizFileUploadPanelProps {
  fileState: QuizFileState;
}

export function QuizFileUploadPanel({ fileState }: QuizFileUploadPanelProps) {
  const { fileName, sheets, selectedSheetName, isDragging } = fileState;

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    fileState.setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await fileState.processFile(file);
    }
  };

  return (
    <div role="tabpanel" aria-label="ファイルをアップロード" className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          fileState.setIsDragging(true);
        }}
        onDragLeave={() => fileState.setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-5 sm:p-6 text-center transition-colors ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50'
            : 'border-slate-300 bg-slate-50 hover:border-indigo-400'
        }`}
      >
        <Upload className="w-8 h-8 text-indigo-500 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-700">
          CSV、Excel（.xlsx）、JSON（.json）ファイルをドラッグ＆ドロップ
        </p>
        <p className="text-xs text-slate-500 mt-1 mb-3">
          必須項目: {REQUIRED_CSV_HEADERS.join(', ')}
        </p>
        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer">
          <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
          <span>ファイルを選択（.csv / .xlsx / .json）</span>
          <input
            type="file"
            accept={`.csv,text/csv,.xlsx,${XLSX_MIME_TYPE},.json,application/json`}
            aria-label="ファイルを選択"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                await fileState.processFile(file);
              }
            }}
          />
        </label>
        {fileName && (
          <p className="mt-2 text-xs text-slate-600">選択中: {fileName}</p>
        )}
      </div>

      {sheets.length > 1 && (
        <div>
          <label
            htmlFor="xlsx-sheet-select"
            className="block text-sm font-medium text-slate-700 mb-1"
          >
            読み込むシート
          </label>
          <select
            id="xlsx-sheet-select"
            value={selectedSheetName ?? ''}
            onChange={(e) => fileState.selectSheet(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {sheets.map((sheet) => (
              <option key={sheet.name} value={sheet.name}>
                {sheet.name}（
                {sheet.result.ok
                  ? `${sheet.result.questions.length}問`
                  : '形式未一致'}
                ）
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
