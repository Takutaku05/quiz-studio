import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard, readTextFromClipboard } from './clipboard';

function stubClipboard(clipboard: Partial<Clipboard> | undefined) {
  vi.stubGlobal('navigator', { clipboard });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('copyTextToClipboard', () => {
  it('writes the text and reports success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard({ writeText });

    await expect(copyTextToClipboard('コピーする文')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('コピーする文');
  });

  it('reports failure when the browser has no clipboard API', async () => {
    stubClipboard(undefined);
    await expect(copyTextToClipboard('x')).resolves.toBe(false);
  });

  it('reports failure instead of throwing when writing is denied', async () => {
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError')) });
    await expect(copyTextToClipboard('x')).resolves.toBe(false);
  });
});

describe('readTextFromClipboard', () => {
  it('returns the text exactly as copied', async () => {
    stubClipboard({ readText: vi.fn().mockResolvedValue('  question,answer\n') });
    await expect(readTextFromClipboard()).resolves.toEqual({
      ok: true,
      text: '  question,answer\n',
    });
  });

  it('asks for a manual paste when the browser cannot read the clipboard', async () => {
    stubClipboard({ writeText: vi.fn() });
    await expect(readTextFromClipboard()).resolves.toEqual({
      ok: false,
      reason: 'unsupported',
      message: expect.stringContaining('自動読み取りに対応していません。'),
    });
  });

  it('explains that there is nothing to paste when the clipboard is blank', async () => {
    stubClipboard({ readText: vi.fn().mockResolvedValue(' \n ') });
    await expect(readTextFromClipboard()).resolves.toEqual({
      ok: false,
      reason: 'empty',
      message: expect.stringContaining('クリップボードが空です。'),
    });
  });

  it('asks for a manual paste when reading is denied', async () => {
    stubClipboard({ readText: vi.fn().mockRejectedValue(new Error('NotAllowedError')) });
    await expect(readTextFromClipboard()).resolves.toEqual({
      ok: false,
      reason: 'denied',
      message: expect.stringContaining('自動読み取りが許可されていません。'),
    });
  });
});
