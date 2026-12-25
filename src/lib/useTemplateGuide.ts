import { useCallback, useState } from 'react';
import { CHATGPT_PROJECT_PROMPT } from '../domain/chatgptPrompt';
import { buildCsvTemplateContent } from '../domain/csvTemplate';
import { downloadXlsxTemplate } from '../domain/xlsxTemplate';
import { copyTextToClipboard } from './clipboard';
import { useTransientFlag } from './useTransientFlag';

interface UseTemplateGuideOptions {
  onDownloadError?: (message: string) => void;
}

export type TemplateGuideState = ReturnType<typeof useTemplateGuide>;

export function useTemplateGuide({ onDownloadError }: UseTemplateGuideOptions = {}) {
  const [copiedTemplate, triggerCopiedTemplate, clearCopiedTemplate] = useTransientFlag(2000);
  const [copiedPrompt, triggerCopiedPrompt, clearCopiedPrompt] = useTransientFlag(2000);
  const [promptPreviewOpen, setPromptPreviewOpen] = useState(false);
  const [promptCopyFailed, setPromptCopyFailed] = useState(false);
  const [downloadingXlsx, setDownloadingXlsx] = useState(false);

  const copyTemplate = async () => {
    const ok = await copyTextToClipboard(buildCsvTemplateContent());
    if (ok) {
      triggerCopiedTemplate();
    }
  };

  const copyPrompt = async () => {
    const ok = await copyTextToClipboard(CHATGPT_PROJECT_PROMPT);
    if (ok) {
      setPromptCopyFailed(false);
      triggerCopiedPrompt();
      return;
    }
    setPromptPreviewOpen(true);
    setPromptCopyFailed(true);
  };

  const togglePromptPreview = () => setPromptPreviewOpen((prev) => !prev);

  const downloadXlsx = async () => {
    if (downloadingXlsx) return;
    setDownloadingXlsx(true);
    try {
      await downloadXlsxTemplate();
    } catch {
      onDownloadError?.('テンプレートExcelの生成に失敗しました。');
    } finally {
      setDownloadingXlsx(false);
    }
  };

  const resetTemplateGuide = useCallback(() => {
    clearCopiedTemplate();
    clearCopiedPrompt();
    setPromptPreviewOpen(false);
    setPromptCopyFailed(false);
    setDownloadingXlsx(false);
  }, [clearCopiedPrompt, clearCopiedTemplate]);

  return {
    copiedTemplate,
    copiedPrompt,
    promptPreviewOpen,
    promptCopyFailed,
    downloadingXlsx,
    copyTemplate,
    copyPrompt,
    togglePromptPreview,
    downloadXlsx,
    resetTemplateGuide,
  };
}
