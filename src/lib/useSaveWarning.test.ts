import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSaveWarning } from './useSaveWarning';
import type { WriteOutcome } from './writeQueue';

function renderWarning() {
  const { result } = renderHook(() => useSaveWarning());
  return {
    visible: () => result.current.saveFailed,
    beginStep: () => result.current.beginStep(),
    reset: () => act(() => result.current.reset()),
    /** 今の操作の保存として登録し、後で結果を届ける関数を返す。 */
    track: () => {
      let settle = (_outcome: WriteOutcome) => {};
      result.current.track(
        new Promise<WriteOutcome>((resolve) => {
          settle = resolve;
        }),
      );
      return (outcome: WriteOutcome) => act(async () => settle(outcome));
    },
  };
}

describe('useSaveWarning', () => {
  it('appears when a save fails and disappears when a later step saves', async () => {
    const warning = renderWarning();
    await warning.track()('failed');
    expect(warning.visible()).toBe(true);

    warning.beginStep();
    await warning.track()('saved');
    expect(warning.visible()).toBe(false);
  });

  it('stays when the other save of the same step succeeds', async () => {
    const warning = renderWarning();
    const answer = warning.track();
    const progress = warning.track();

    await answer('failed');
    await progress('saved');
    expect(warning.visible()).toBe(true);
  });

  it('stays when a save that started before the failed one succeeds late', async () => {
    const warning = renderWarning();
    const slow = warning.track();
    warning.beginStep();
    await warning.track()('failed');

    await slow('saved');
    expect(warning.visible()).toBe(true);
  });

  it('keeps guarding the newest failure when an older one arrives last', async () => {
    const warning = renderWarning();
    const oldest = warning.track();
    warning.beginStep();
    const middle = warning.track();
    warning.beginStep();
    await warning.track()('failed');
    await oldest('failed');

    await middle('saved');
    expect(warning.visible()).toBe(true);
  });

  it('is not changed by a superseded write', async () => {
    const warning = renderWarning();
    await warning.track()('superseded');
    expect(warning.visible()).toBe(false);

    await warning.track()('failed');
    warning.beginStep();
    await warning.track()('superseded');
    expect(warning.visible()).toBe(true);
  });

  it('is cleared by a reset and ignores saves that started before it', async () => {
    const warning = renderWarning();
    const failsLate = warning.track();
    const succeedsLate = warning.track();
    await warning.track()('failed');

    warning.reset();
    expect(warning.visible()).toBe(false);
    await failsLate('failed');
    expect(warning.visible()).toBe(false);

    await warning.track()('failed');
    await succeedsLate('saved');
    expect(warning.visible()).toBe(true);
  });
});
