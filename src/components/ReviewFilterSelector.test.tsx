import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReviewFilterSelector } from './ReviewFilterSelector';

const radio = (name: RegExp) => screen.getByRole('radio', { name });

describe('ReviewFilterSelector', () => {
  it('lists the targets with their question counts and marks the current one', () => {
    render(
      <ReviewFilterSelector
        value="recent_wrong"
        counts={{ all: 10, recent_wrong: 3, low_accuracy: 2 }}
        onChange={vi.fn()}
      />,
    );

    const rows = screen.getAllByRole('radio').map((input) => input.closest('label')!);
    expect(rows.map((row) => row.textContent)).toEqual([
      'すべての問題10問',
      '直近で間違えた問題3問',
      '正答率60%以下の問題2問',
    ]);
    expect(radio(/直近で間違えた問題/)).toBeChecked();
    expect(radio(/すべての問題/)).not.toBeChecked();
    expect(within(rows[0]).getByText('10問')).toBeInTheDocument();
  });

  it('reports the chosen target', async () => {
    const onChange = vi.fn();
    render(
      <ReviewFilterSelector
        value="all"
        counts={{ all: 10, recent_wrong: 3, low_accuracy: 2 }}
        onChange={onChange}
      />,
    );

    await userEvent.setup().click(radio(/正答率60%以下の問題/));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('low_accuracy');
  });

  it('does not let the user pick a target without questions', async () => {
    const onChange = vi.fn();
    render(
      <ReviewFilterSelector
        value="all"
        counts={{ all: 10, recent_wrong: 0, low_accuracy: 1 }}
        onChange={onChange}
      />,
    );
    expect(radio(/直近で間違えた問題/)).toBeDisabled();
    expect(radio(/正答率60%以下の問題/)).toBeEnabled();

    await userEvent.setup().click(radio(/直近で間違えた問題/));
    expect(onChange).not.toHaveBeenCalled();
  });
});
