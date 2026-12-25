import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CreateQuizActions } from './CreateQuizActions';

function renderActions(variant: 'header' | 'emptyState', downloadingXlsx = false) {
  const handlers = {
    onCreateWithAi: vi.fn(),
    onUpload: vi.fn(),
    onDownloadXlsx: vi.fn(),
    onDownloadCsv: vi.fn(),
  };
  render(<CreateQuizActions variant={variant} downloadingXlsx={downloadingXlsx} {...handlers} />);
  return handlers;
}

describe('CreateQuizActions', () => {
  it.each([
    {
      variant: 'header' as const,
      labels: [
        'AIで問題集を作る',
        '新規問題集アップロード',
        'テンプレートExcel',
        'テンプレートCSV',
      ],
    },
    {
      variant: 'emptyState' as const,
      labels: [
        'AIで問題集を作る',
        '最初の問題集をアップロード',
        'テンプレートExcel（.xlsx）をダウンロード',
        'テンプレートCSVをダウンロード',
      ],
    },
  ])('connects each $variant button to its action', async ({ variant, labels }) => {
    const user = userEvent.setup();
    const handlers = renderActions(variant);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(labels);

    const actions = [
      handlers.onCreateWithAi,
      handlers.onUpload,
      handlers.onDownloadXlsx,
      handlers.onDownloadCsv,
    ];
    for (const [index, action] of actions.entries()) {
      expect(action).not.toHaveBeenCalled();
      await user.click(buttons[index]);
      expect(action).toHaveBeenCalledTimes(1);
    }
  });

  it.each(['header', 'emptyState'] as const)(
    'disables only the Excel template in the %s while it is being created',
    (variant) => {
      renderActions(variant, true);

      expect(screen.getByRole('button', { name: 'Excel作成中...' })).toBeDisabled();
      expect(screen.getAllByRole('button').filter((button) => !button.matches(':disabled'))).toHaveLength(3);
    },
  );
});
