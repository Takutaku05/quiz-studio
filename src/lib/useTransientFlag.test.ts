import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTransientFlag } from './useTransientFlag';

function renderFlag(durationMs?: number) {
  const { result, unmount } = renderHook(() => useTransientFlag(durationMs));
  return {
    active: () => result.current[0],
    trigger: () => act(() => result.current[1]()),
    clear: () => act(() => result.current[2]()),
    advance: (ms: number) => act(() => vi.advanceTimersByTime(ms)),
    unmount,
  };
}

describe('useTransientFlag', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is off until triggered, then turns off after 2 seconds by default', () => {
    const flag = renderFlag();
    expect(flag.active()).toBe(false);

    flag.trigger();
    expect(flag.active()).toBe(true);
    flag.advance(1999);
    expect(flag.active()).toBe(true);
    flag.advance(1);
    expect(flag.active()).toBe(false);
  });

  it('uses the given duration', () => {
    const flag = renderFlag(500);
    flag.trigger();
    flag.advance(500);
    expect(flag.active()).toBe(false);
  });

  it('gives a full duration to a trigger that follows an early clear', () => {
    const flag = renderFlag();
    flag.trigger();
    flag.advance(1500);
    flag.clear();
    expect(flag.active()).toBe(false);

    flag.trigger();
    flag.advance(1500);
    expect(flag.active()).toBe(true);
    flag.advance(500);
    expect(flag.active()).toBe(false);
  });

  it('leaves no timer behind after unmounting', () => {
    const flag = renderFlag();
    flag.trigger();
    expect(vi.getTimerCount()).toBe(1);
    flag.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
