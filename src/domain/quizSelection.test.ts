import { describe, expect, it } from 'vitest';
import { getSelectionState, toggleDraftSelection } from './quizSelection';

const base = {
  correctAnswers: [1, 3] as const,
  confirmed: undefined,
  draft: [],
  mode: 'one_by_one' as const,
  skipped: false,
};

describe('getSelectionState', () => {
  it('counts the draft until the answer is confirmed', () => {
    expect(getSelectionState({ ...base, draft: [2] })).toEqual({
      selectedNumbers: [2],
      requiredCount: 2,
      isMultiple: true,
      isSelectionComplete: false,
      isRevealed: false,
    });
  });

  it('prefers the confirmed answer and reveals it in one-by-one mode', () => {
    expect(getSelectionState({ ...base, confirmed: [1, 2], draft: [3] })).toMatchObject({
      selectedNumbers: [1, 2],
      isSelectionComplete: true,
      isRevealed: true,
    });
  });

  it('reveals a skipped question in one-by-one mode only', () => {
    expect(getSelectionState({ ...base, skipped: true }).isRevealed).toBe(true);
    expect(getSelectionState({ ...base, mode: 'test', skipped: true }).isRevealed).toBe(false);
    expect(getSelectionState({ ...base, mode: 'test', confirmed: [1, 3] }).isRevealed).toBe(false);
  });

  it('treats a missing question as a single-answer one', () => {
    expect(getSelectionState({ ...base, correctAnswers: undefined })).toMatchObject({
      requiredCount: 1,
      isMultiple: false,
    });
  });
});

describe('toggleDraftSelection', () => {
  it('adds in ascending order and takes back on a second press', () => {
    expect(toggleDraftSelection([3], 1, 2)).toEqual([1, 3]);
    expect(toggleDraftSelection([1, 3], 3, 2)).toEqual([1]);
  });

  it('keeps the selection once enough choices are picked', () => {
    const full = [1, 2] as const;
    expect(toggleDraftSelection([...full], 3, 2)).toEqual([1, 2]);
  });
});
