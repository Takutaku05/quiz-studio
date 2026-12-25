import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermanentWriteError, WriteQueue, type WriteOutcome } from './writeQueue';

const networkError = () => new Error('Failed to fetch');

/** 好きなタイミングで成功・失敗させられる書き込み。 */
function deferredWrite() {
  const attempts: Array<{ resolve: () => void; reject: (reason: Error) => void }> = [];
  const write = vi.fn(
    () => new Promise<void>((resolve, reject) => attempts.push({ resolve, reject })),
  );
  return { write, attempts };
}

/** 結果が決まったかどうかを、待たずに確かめられるようにする。 */
function observe(outcome: Promise<WriteOutcome>) {
  const observed: { value?: WriteOutcome } = {};
  void outcome.then((value) => {
    observed.value = value;
  });
  return observed;
}

describe('WriteQueue', () => {
  let queue: WriteQueue;

  beforeEach(() => {
    vi.useFakeTimers();
    queue = new WriteQueue({ retryDelaysMs: [500, 1500], timeoutMs: 15_000 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  describe('retrying', () => {
    it('writes once when it succeeds', async () => {
      const write = vi.fn().mockResolvedValue(undefined);

      await expect(queue.enqueue('a', write)).resolves.toBe('saved');
      expect(write).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('waits for each delay before trying again, and reports success', async () => {
      const write = vi
        .fn()
        .mockRejectedValueOnce(networkError())
        .mockRejectedValueOnce(networkError())
        .mockResolvedValue(undefined);
      const outcome = observe(queue.enqueue('a', write));

      await advance(499);
      expect(write).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(write).toHaveBeenCalledTimes(2);
      await advance(1499);
      expect(write).toHaveBeenCalledTimes(2);
      expect(outcome.value).toBeUndefined();
      await advance(1);
      expect(write).toHaveBeenCalledTimes(3);
      expect(outcome.value).toBe('saved');
    });

    it('gives up after the last delay', async () => {
      const write = vi.fn().mockRejectedValue(networkError());
      const outcome = observe(queue.enqueue('a', write));

      await advance(2000);
      expect(outcome.value).toBe('failed');
      await advance(10_000);
      expect(write).toHaveBeenCalledTimes(3);
    });

    it('does not retry an error that cannot be fixed by trying again', async () => {
      const write = vi.fn().mockRejectedValue(new PermanentWriteError('permission denied'));

      await expect(queue.enqueue('a', write)).resolves.toBe('failed');
      expect(write).toHaveBeenCalledTimes(1);
    });
  });

  describe('time limit', () => {
    /** 応答が返らない通信。中断されたときだけ失敗する。 */
    function hangingWrite() {
      const signals: AbortSignal[] = [];
      const write = vi.fn(
        (signal: AbortSignal) =>
          new Promise<void>((_resolve, reject) => {
            signals.push(signal);
            signal.addEventListener('abort', () => reject(new Error('AbortError')));
          }),
      );
      return { write, signals };
    }

    it('aborts a write that gets no response, then retries it', async () => {
      const { write, signals } = hangingWrite();
      const outcome = observe(queue.enqueue('a', write));

      await advance(14_999);
      expect(signals[0].aborted).toBe(false);
      await advance(1);
      expect(signals[0].aborted).toBe(true);
      expect(write).toHaveBeenCalledTimes(1);

      write.mockResolvedValueOnce(undefined);
      await advance(500);
      expect(write).toHaveBeenCalledTimes(2);
      expect(outcome.value).toBe('saved');
    });

    it('gives each attempt its own time limit and reports the failure in the end', async () => {
      const { write, signals } = hangingWrite();
      const outcome = observe(queue.enqueue('a', write));

      await advance(15_000 + 500 + 15_000 + 1500 + 14_999);
      expect(signals.map((signal) => signal.aborted)).toEqual([true, true, false]);
      expect(outcome.value).toBeUndefined();
      await advance(1);
      expect(outcome.value).toBe('failed');
    });

    it('moves on to the newer write even if the hanging one ignores the abort', async () => {
      const stuck = deferredWrite();
      const newer = vi.fn().mockResolvedValue(undefined);
      const running = observe(queue.enqueue('a', stuck.write, { overwrites: true }));
      await advance(0);
      const next = observe(queue.enqueue('a', newer, { overwrites: true }));

      await advance(14_999);
      expect(newer).not.toHaveBeenCalled();
      await advance(1);
      expect(stuck.write).toHaveBeenCalledTimes(1);
      expect(running.value).toBe('superseded');
      expect(next.value).toBe('saved');
    });

    it('does not abort a write that has finished', async () => {
      let signal: AbortSignal | undefined;
      await queue.enqueue('a', async (received) => {
        signal = received;
      });

      await advance(60_000);
      expect(signal?.aborted).toBe(false);
    });
  });

  describe('ordering', () => {
    it('runs writes with the same key one at a time, even while retrying', async () => {
      const first = vi.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(undefined);
      const second = vi.fn().mockResolvedValue(undefined);
      void queue.enqueue('a', first);
      const outcome = observe(queue.enqueue('a', second));

      await advance(499);
      expect(second).not.toHaveBeenCalled();
      await advance(1);
      expect(first).toHaveBeenCalledTimes(2);
      expect(second).toHaveBeenCalledTimes(1);
      expect(outcome.value).toBe('saved');
    });

    it('continues with the next write after one has failed', async () => {
      void queue.enqueue('a', () => Promise.reject(new PermanentWriteError('denied')));
      const next = vi.fn().mockResolvedValue(undefined);

      await expect(queue.enqueue('a', next)).resolves.toBe('saved');
    });

    it('does not make writes with another key wait', async () => {
      const stuck = deferredWrite();
      void queue.enqueue('a', stuck.write);

      await expect(queue.enqueue('b', () => Promise.resolve())).resolves.toBe('saved');
    });
  });

  describe('overwriting writes', () => {
    const overwrites = { overwrites: true };

    it('stops retrying as soon as a newer write is waiting', async () => {
      const older = vi.fn().mockRejectedValue(networkError());
      const newer = vi.fn().mockResolvedValue(undefined);
      const olderOutcome = observe(queue.enqueue('a', older, overwrites));
      await advance(100);
      const newerOutcome = observe(queue.enqueue('a', newer, overwrites));

      await advance(400);
      expect(older).toHaveBeenCalledTimes(1);
      expect(olderOutcome.value).toBe('superseded');
      expect(newerOutcome.value).toBe('saved');
    });

    it('skips every waiting write except the newest', async () => {
      const running = deferredWrite();
      const skipped = vi.fn().mockResolvedValue(undefined);
      const newest = vi.fn().mockResolvedValue(undefined);
      const runningOutcome = observe(queue.enqueue('a', running.write, overwrites));
      await advance(0);
      const skippedOutcome = observe(queue.enqueue('a', skipped, overwrites));
      const newestOutcome = observe(queue.enqueue('a', newest, overwrites));

      await advance(0);
      expect(newest).not.toHaveBeenCalled();
      running.attempts[0].reject(networkError());
      await advance(0);

      expect(running.write).toHaveBeenCalledTimes(1);
      expect(runningOutcome.value).toBe('superseded');
      expect(skipped).not.toHaveBeenCalled();
      expect(skippedOutcome.value).toBe('superseded');
      expect(newest).toHaveBeenCalledTimes(1);
      expect(newestOutcome.value).toBe('saved');
    });

    it('keeps writes that do not overwrite each other', async () => {
      const older = vi.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(undefined);
      const olderOutcome = observe(queue.enqueue('a', older));
      void queue.enqueue('a', () => Promise.resolve());

      await advance(500);
      expect(olderOutcome.value).toBe('saved');
    });
  });
});
