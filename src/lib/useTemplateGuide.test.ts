import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHATGPT_PROJECT_PROMPT } from '../domain/chatgptPrompt';
import { buildCsvTemplateContent } from '../domain/csvTemplate';
import * as xlsxTemplate from '../domain/xlsxTemplate';
import * as clipboard from './clipboard';
import { useTemplateGuide } from './useTemplateGuide';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useTemplateGuide', () => {
  it('copies the prompt and the sample CSV, each with its own feedback', async () => {
    const copy = vi.spyOn(clipboard, 'copyTextToClipboard').mockResolvedValue(true);
    const { result } = renderHook(() => useTemplateGuide());

    await act(() => result.current.copyPrompt());
    expect(copy).toHaveBeenLastCalledWith(CHATGPT_PROJECT_PROMPT);
    expect(result.current).toMatchObject({ copiedPrompt: true, copiedTemplate: false });

    await act(() => result.current.copyTemplate());
    expect(copy).toHaveBeenLastCalledWith(buildCsvTemplateContent());
    expect(result.current.copiedTemplate).toBe(true);
  });

  it('opens the prompt when it cannot be copied, and clears the failure after a copy succeeds', async () => {
    const copy = vi.spyOn(clipboard, 'copyTextToClipboard').mockResolvedValue(false);
    const { result } = renderHook(() => useTemplateGuide());

    await act(() => result.current.copyPrompt());
    expect(result.current).toMatchObject({
      copiedPrompt: false,
      promptPreviewOpen: true,
      promptCopyFailed: true,
    });

    copy.mockResolvedValue(true);
    await act(() => result.current.copyPrompt());
    expect(result.current).toMatchObject({ promptPreviewOpen: true, promptCopyFailed: false });
  });

  it('gives no feedback when the sample CSV cannot be copied', async () => {
    vi.spyOn(clipboard, 'copyTextToClipboard').mockResolvedValue(false);
    const { result } = renderHook(() => useTemplateGuide());

    await act(() => result.current.copyTemplate());
    expect(result.current).toMatchObject({ copiedTemplate: false, promptPreviewOpen: false });
  });

  it('creates one Excel file at a time and reports a failure', async () => {
    let fail!: (reason: Error) => void;
    const download = vi
      .spyOn(xlsxTemplate, 'downloadXlsxTemplate')
      .mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const onDownloadError = vi.fn();
    const { result } = renderHook(() => useTemplateGuide({ onDownloadError }));

    let done!: Promise<void>;
    act(() => {
      done = result.current.downloadXlsx();
    });
    expect(result.current.downloadingXlsx).toBe(true);
    await act(() => result.current.downloadXlsx());
    expect(download).toHaveBeenCalledTimes(1);

    await act(async () => {
      fail(new Error('boom'));
      await done;
    });
    expect(result.current.downloadingXlsx).toBe(false);
    expect(onDownloadError.mock.calls).toEqual([['テンプレートExcelの生成に失敗しました。']]);
  });

  it('toggles the prompt, and closes it and removes the feedback on reset', async () => {
    const copy = vi.spyOn(clipboard, 'copyTextToClipboard').mockResolvedValue(true);
    const { result } = renderHook(() => useTemplateGuide());
    await act(() => result.current.copyTemplate());
    copy.mockResolvedValue(false);
    await act(() => result.current.copyPrompt());

    act(() => result.current.togglePromptPreview());
    expect(result.current.promptPreviewOpen).toBe(false);
    act(() => result.current.togglePromptPreview());
    expect(result.current.promptPreviewOpen).toBe(true);

    act(() => result.current.resetTemplateGuide());

    expect(result.current).toMatchObject({
      copiedPrompt: false,
      copiedTemplate: false,
      downloadingXlsx: false,
      promptPreviewOpen: false,
      promptCopyFailed: false,
    });
  });
});
