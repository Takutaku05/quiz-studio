import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useBackdropClose } from './useBackdropClose';

function Modal({ onClose }: { onClose: () => void }) {
  return (
    <div data-testid="backdrop" {...useBackdropClose(onClose)}>
      <div role="dialog">本文</div>
    </div>
  );
}

describe('useBackdropClose', () => {
  it.each([
    ['backdrop', 'backdrop', 1],
    ['dialog', 'backdrop', 0],
    ['backdrop', 'dialog', 0],
    ['dialog', 'dialog', 0],
  ] as const)('press on %s, release on %s: closes %i time(s)', async (from, to, times) => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal onClose={onClose} />);
    const elements = {
      backdrop: screen.getByTestId('backdrop'),
      dialog: screen.getByRole('dialog'),
    };

    await user.pointer([
      { keys: '[MouseLeft>]', target: elements[from] },
      { pointerName: 'mouse', target: elements[to] },
      { keys: '[/MouseLeft]', target: elements[to] },
    ]);

    expect(onClose).toHaveBeenCalledTimes(times);
  });

  it('judges each press on its own after a drag across the edge', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal onClose={onClose} />);
    const backdrop = screen.getByTestId('backdrop');

    await user.pointer([
      { keys: '[MouseLeft>]', target: screen.getByRole('dialog') },
      { pointerName: 'mouse', target: backdrop },
      { keys: '[/MouseLeft]', target: backdrop },
    ]);
    expect(onClose).not.toHaveBeenCalled();

    await user.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
