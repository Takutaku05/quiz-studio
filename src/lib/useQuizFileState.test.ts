import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import writeXlsxFile from 'write-excel-file/universal';
import { buildQuestion } from '../test/fixtures';
import { useQuizFileState } from './useQuizFileState';

const HEADERS = ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'];
const CSV = `${HEADERS.join(',')}\nQ1,A,B,,,1,`;
const QUESTIONS = [{ question: 'Q1', choice1: 'A', choice2: 'B', answer: 1 }];
const INITIAL_STATE = {
  fileName: null,
  fileSourceType: null,
  fileQuestions: [],
  fileErrors: [],
  sheets: [],
  selectedSheetName: null,
  parsing: false,
  isDragging: false,
};

function setup() {
  const onBeforeParse = vi.fn();
  const onSuggestTitle = vi.fn();
  const { result } = renderHook(() => useQuizFileState({ onBeforeParse, onSuggestTitle }));
  return { result, onBeforeParse, onSuggestTitle };
}

/** A file whose content arrives only when `finish` or `fail` is called. */
function pendingFile(name: string) {
  let finish!: () => void;
  let fail!: (reason: unknown) => void;
  const content = new Promise<ArrayBuffer>((resolve, reject) => {
    finish = () => resolve(new TextEncoder().encode(CSV).buffer);
    fail = reject;
  });
  const file = new File([CSV], name);
  file.arrayBuffer = () => content;
  return { file, finish, fail };
}

describe('useQuizFileState', () => {
  it('suggests the file name at once and then holds the parsed questions', async () => {
    const { result, onBeforeParse, onSuggestTitle } = setup();
    const { file, finish } = pendingFile('地理.csv');

    let done!: Promise<void>;
    act(() => {
      done = result.current.processFile(file);
    });
    expect(result.current).toMatchObject({ fileName: '地理.csv', parsing: true });
    expect(onBeforeParse).toHaveBeenCalledTimes(1);
    expect(onSuggestTitle.mock.calls).toEqual([['地理']]);

    await act(async () => {
      finish();
      await done;
    });
    expect(result.current).toMatchObject({
      parsing: false,
      fileSourceType: 'csv',
      fileQuestions: [buildQuestion()],
      fileErrors: [],
    });
    expect(onSuggestTitle).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ title: 'JSONのタイトル', questions: QUESTIONS }, 'JSONのタイトル'],
    [QUESTIONS, '地理'],
  ])('suggests the title of a JSON file only after reading it', async (content, title) => {
    const { result, onSuggestTitle } = setup();
    const file = new File([JSON.stringify(content)], '地理.json');

    let done!: Promise<void>;
    act(() => {
      done = result.current.processFile(file);
    });
    expect(result.current.fileSourceType).toBe('json');
    expect(onSuggestTitle).not.toHaveBeenCalled();

    await act(() => done);
    expect(onSuggestTitle.mock.calls).toEqual([[title]]);
  });

  it('replaces the questions with errors when the next file is invalid', async () => {
    const { result } = setup();
    await act(() => result.current.processFile(new File([CSV], 'a.csv')));
    await act(() => result.current.processFile(new File(['memo'], 'b.txt')));

    expect(result.current.fileQuestions).toEqual([]);
    expect(result.current.fileErrors[0].message).toContain('対応しているファイル形式は');
  });

  it('reports a file that cannot be read', async () => {
    const { result, onSuggestTitle } = setup();
    const { file, fail } = pendingFile('地理.json');
    fail(new Error('読み込めません'));
    await act(() => result.current.processFile(file));

    expect(result.current).toMatchObject({
      parsing: false,
      fileSourceType: 'json',
      fileErrors: [{ row: 1, message: '読み込めません' }],
    });
    expect(onSuggestTitle.mock.calls).toEqual([['地理']]);
  });

  it('switches between valid and invalid sheets, and ignores an unknown name', async () => {
    const { result } = setup();
    const blob = await writeXlsxFile([
      { sheet: '問題', data: [HEADERS, ['Q1', 'A', 'B', null, null, 1, null]] },
      { sheet: 'メモ', data: [['自由なメモ']] },
    ]).toBlob();
    await act(() => result.current.processFile(new File([blob], '英語.xlsx')));
    expect(result.current).toMatchObject({ selectedSheetName: '問題', fileErrors: [] });

    act(() => result.current.selectSheet('メモ'));
    expect(result.current).toMatchObject({ selectedSheetName: 'メモ', fileQuestions: [] });
    expect(result.current.fileErrors).toHaveLength(1);

    act(() => result.current.selectSheet('存在しない'));
    expect(result.current.selectedSheetName).toBe('メモ');

    act(() => result.current.selectSheet('問題'));
    expect(result.current).toMatchObject({ fileQuestions: [buildQuestion()], fileErrors: [] });
  });

  it.each(['finish', 'fail'] as const)(
    'returns to the initial state on reset and ignores a pending file (%s)',
    async (outcome) => {
      const { result } = setup();
      const pending = pendingFile('地理.csv');
      let done!: Promise<void>;
      act(() => {
        result.current.setIsDragging(true);
        done = result.current.processFile(pending.file);
      });

      act(() => result.current.resetFileState());
      expect(result.current).toMatchObject(INITIAL_STATE);

      await act(async () => {
        pending[outcome](new Error('late'));
        await done;
      });
      expect(result.current).toMatchObject(INITIAL_STATE);
    },
  );
});
