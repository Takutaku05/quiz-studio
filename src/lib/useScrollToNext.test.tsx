import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useScrollToNext } from './useScrollToNext';

function renderScroll() {
  const scrollIntoView = vi.fn();
  let api!: ReturnType<typeof useScrollToNext>;
  function Probe() {
    api = useScrollToNext();
    return (
      <button
        type="button"
        ref={(node) => {
          if (node) node.scrollIntoView = scrollIntoView;
          (api.nextButtonRef as { current: HTMLButtonElement | null }).current = node;
        }}
      >
        next
      </button>
    );
  }
  render(<Probe />);
  return { scrollIntoView, api: () => api };
}

describe('useScrollToNext', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('scrolls only when requested', () => {
    const { scrollIntoView, api } = renderScroll();
    expect(scrollIntoView).not.toHaveBeenCalled();

    act(() => api().requestScroll());
    act(() => api().requestScroll());

    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'smooth', block: 'nearest' });

    act(() => api().resetScroll());
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('does not animate for people who prefer reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { scrollIntoView, api } = renderScroll();

    act(() => api().requestScroll());

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'nearest' });
  });
});
