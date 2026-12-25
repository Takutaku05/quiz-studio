import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Sparkles,
} from 'lucide-react';
import { REQUIRED_CSV_HEADERS } from '../domain/csvParser';
import {
  CSV_COLUMN_GUIDES,
  CSV_TEMPLATE_SAMPLE_ROWS,
  downloadCsvTemplate,
} from '../domain/csvTemplate';
import type { TemplateGuideState } from '../lib/useTemplateGuide';
import { PROMPT_MANUAL_COPY_FALLBACK_NOTICE, PromptPreviewBox } from './QuizImportShared';

interface QuizTemplateGuideProps {
  guide: TemplateGuideState;
  isExpanded: boolean;
  onToggleExpanded: () => void;
}

export function QuizTemplateGuide({ guide, isExpanded, onToggleExpanded }: QuizTemplateGuideProps) {
  const { copiedPrompt, copiedTemplate, downloadingXlsx, promptPreviewOpen } = guide;

  return (
    <section
      aria-label="鋳型（テンプレート）と書き方"
      className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 sm:p-4 space-y-3"
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-800">鋳型（テンプレート）と書き方</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              ChatGPT プロジェクトの指示欄にプロンプトを貼ると、ファイル不要でそのまま問題を取り込めます
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void guide.copyPrompt();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>コピーしました</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>ChatGPT用プロンプトをコピー</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={guide.togglePromptPreview}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{promptPreviewOpen ? 'プロンプトを隠す' : 'プロンプトを確認'}</span>
            </button>
          </div>
        </div>

        <div>
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={onToggleExpanded}
            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:text-indigo-800 cursor-pointer"
          >
            {isExpanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>テンプレートダウンロード・書き方ガイドを閉じる</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>テンプレートダウンロード・書き方ガイドを見る</span>
              </>
            )}
          </button>
        </div>
      </div>

      {promptPreviewOpen && (
        <PromptPreviewBox
          textareaId="chatgpt-prompt-preview"
          fallbackNotice={guide.promptCopyFailed ? PROMPT_MANUAL_COPY_FALLBACK_NOTICE : null}
        />
      )}

      {isExpanded && (
        <div className="space-y-3 pt-1 border-t border-slate-200/80">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingXlsx}
              onClick={() => {
                void guide.downloadXlsx();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>
                {downloadingXlsx ? 'Excel作成中...' : 'テンプレートExcel（.xlsx）をダウンロード'}
              </span>
            </button>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>テンプレートCSVをダウンロード</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void guide.copyTemplate();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {copiedTemplate ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">コピーしました</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>サンプルCSVをコピー</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            {CSV_COLUMN_GUIDES.map((col) => (
              <div
                key={col.name}
                className="flex items-start gap-2 rounded-lg bg-white border border-slate-200/80 px-2.5 py-1.5"
              >
                <code className="font-mono font-semibold text-indigo-700 shrink-0">
                  {col.name}
                </code>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                    col.required ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {col.required ? '必須' : '任意'}
                </span>
                <span className="text-slate-600 leading-snug">{col.description}</span>
              </div>
            ))}
          </div>

          <div>
            <p className="text-xs font-medium text-slate-600 mb-1.5">
              記入例（1行目はヘッダー固定）
            </p>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-full text-[11px] text-left border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-mono">
                  <tr>
                    {REQUIRED_CSV_HEADERS.map((header) => (
                      <th
                        key={header}
                        className="px-2 py-1.5 border-b border-slate-200 whitespace-nowrap"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {CSV_TEMPLATE_SAMPLE_ROWS.slice(0, 2).map((row, idx) => (
                    <tr key={idx}>
                      {REQUIRED_CSV_HEADERS.map((col) => (
                        <td
                          key={col}
                          className="px-2 py-1.5 whitespace-nowrap max-w-[160px] truncate"
                          title={row[col]}
                        >
                          {row[col] || <span className="text-slate-300">（空欄）</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
