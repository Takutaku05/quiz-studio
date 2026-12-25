import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildQuestion } from '../test/fixtures';
import { useQuizPasteState } from './useQuizPasteState';

const JSON_TEXT = JSON.stringify({
  title: '提案タイトル',
  questions: [{ question: 'Q1', choice1: 'A', choice2: 'B', answer: 1 }],
});
const CSV_HEADER = 'question,choice1,choice2,choice3,choice4,answer,explanation';

function stubReadText(readText: () => Promise<string>) {
  vi.stubGlobal('navigator', { clipboard: { readText } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useQuizPasteState', () => {
  it('parses pasted JSON and suggests its title', () => {
    const onSuggestTitle = vi.fn();
    const { result } = renderHook(() => useQuizPasteState({ onSuggestTitle }));

    act(() => result.current.applyPastedText(JSON_TEXT));

    expect(result.current).toMatchObject({
      pastedText: JSON_TEXT,
      pasteFormat: 'json',
      pasteQuestions: [buildQuestion()],
      pasteErrors: [],
    });
    expect(onSuggestTitle).toHaveBeenCalledWith('提案タイトル');
  });

  it('parses pasted CSV without suggesting a title', () => {
    const onSuggestTitle = vi.fn();
    const { result } = renderHook(() => useQuizPasteState({ onSuggestTitle }));

    act(() => result.current.applyPastedText(`${CSV_HEADER}\nQ1,A,B,,,1,`));

    expect(result.current.pasteFormat).toBe('csv');
    expect(result.current.pasteQuestions).toEqual([buildQuestion()]);
    expect(onSuggestTitle).not.toHaveBeenCalled();
  });

  it('replaces the parsed questions with errors when the next text is invalid', () => {
    const { result } = renderHook(() => useQuizPasteState());
    act(() => result.current.applyPastedText(JSON_TEXT));

    act(() => result.current.applyPastedText(`${CSV_HEADER}\nQ1,A,B,,,3,`));

    expect(result.current.pasteQuestions).toEqual([]);
    expect(result.current.pasteErrors).toEqual([
      expect.objectContaining({
        row: 2,
        message: expect.stringContaining('選択肢3が空欄です'),
      }),
    ]);

    act(() => result.current.applyPastedText(JSON_TEXT));
    expect(result.current.pasteQuestions).toHaveLength(1);
    expect(result.current.pasteErrors).toEqual([]);
  });

  it('goes back to the initial state when the text is cleared', () => {
    const { result } = renderHook(() => useQuizPasteState());
    act(() => result.current.applyPastedText('{broken'));
    expect(result.current.pasteErrors).not.toEqual([]);

    act(() => result.current.applyPastedText('  '));

    expect(result.current).toMatchObject({
      pasteFormat: null,
      pasteQuestions: [],
      pasteErrors: [],
    });
  });

  it('calls the latest onBeforeApply on every change, including clearing', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { result, rerender } = renderHook(
      ({ onBeforeApply }) => useQuizPasteState({ onBeforeApply }),
      { initialProps: { onBeforeApply: first } },
    );
    rerender({ onBeforeApply: latest });

    act(() => result.current.applyPastedText(JSON_TEXT));
    act(() => result.current.applyPastedText(''));

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(2);
  });

  it('applies the clipboard text and removes the earlier notice', async () => {
    const { result } = renderHook(() => useQuizPasteState());
    stubReadText(() => Promise.reject(new Error('NotAllowedError')));
    await act(() => result.current.handlePasteFromClipboard());
    expect(result.current.clipboardNotice).toContain('自動読み取りが許可されていません。');

    stubReadText(() => Promise.resolve(JSON_TEXT));
    await act(() => result.current.handlePasteFromClipboard());

    expect(result.current.clipboardNotice).toBeNull();
    expect(result.current.pasteQuestions).toHaveLength(1);
  });

  it('keeps the current text when the clipboard cannot be read', async () => {
    const { result } = renderHook(() => useQuizPasteState());
    act(() => result.current.applyPastedText(JSON_TEXT));

    stubReadText(() => Promise.resolve(''));
    await act(() => result.current.handlePasteFromClipboard());

    expect(result.current.clipboardNotice).toContain('クリップボードが空です。');
    expect(result.current.pastedText).toBe(JSON_TEXT);
    expect(result.current.pasteQuestions).toHaveLength(1);
  });

  it('resets the text, the result, and the notice', async () => {
    const { result } = renderHook(() => useQuizPasteState());
    act(() => result.current.applyPastedText(JSON_TEXT));
    stubReadText(() => Promise.resolve(''));
    await act(() => result.current.handlePasteFromClipboard());

    act(() => result.current.resetPasteState());

    expect(result.current).toMatchObject({
      pastedText: '',
      pasteFormat: null,
      pasteQuestions: [],
      pasteErrors: [],
      clipboardNotice: null,
    });
  });
});
