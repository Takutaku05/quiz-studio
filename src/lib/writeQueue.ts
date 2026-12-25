/** saved: 保存できた / failed: 再試行しても保存できなかった / superseded: 新しい書き込みがあるので送るのをやめた */
export type WriteOutcome = 'saved' | 'failed' | 'superseded';

/** 再試行しても結果が変わらない失敗（権限なし、入力不正など）。 */
export class PermanentWriteError extends Error {}

interface EnqueueOptions {
  /** 同じ key の前の書き込みをまるごと上書きする内容か。true なら、送り終わる前に次が来た時点で古い方をやめる。 */
  overwrites?: boolean;
}

/**
 * 失敗したら時間をおいて再試行する書き込みの列。
 * 同じ key の書き込みは、再試行も含めて登録順に1つずつ行う。別の key は互いに待たない。
 */
export class WriteQueue {
  /** key ごとの、最後に登録した書き込み。終わったら消す。 */
  private readonly lastWrites = new Map<string, Promise<WriteOutcome>>();

  /** @param retryDelaysMs 再試行までの待ち時間。要素の数が再試行の最大回数になる。 */
  constructor(private readonly retryDelaysMs: readonly number[]) {}

  /** 結果を返す。失敗しても reject しない。 */
  enqueue(
    key: string,
    write: () => Promise<void>,
    { overwrites = false }: EnqueueOptions = {},
  ): Promise<WriteOutcome> {
    const previous = this.lastWrites.get(key) ?? Promise.resolve();
    const isSuperseded = () => overwrites && this.lastWrites.get(key) !== current;
    const current: Promise<WriteOutcome> = previous.then(async () => {
      const outcome = await this.run(write, isSuperseded);
      if (this.lastWrites.get(key) === current) this.lastWrites.delete(key);
      return outcome;
    });
    this.lastWrites.set(key, current);
    return current;
  }

  private async run(
    write: () => Promise<void>,
    isSuperseded: () => boolean,
  ): Promise<WriteOutcome> {
    for (let attempt = 0; ; attempt += 1) {
      if (isSuperseded()) return 'superseded';
      try {
        await write();
        return 'saved';
      } catch (error) {
        if (isSuperseded()) return 'superseded';
        const canRetry = attempt < this.retryDelaysMs.length;
        if (!canRetry || error instanceof PermanentWriteError) return 'failed';
      }
      await new Promise((resolve) => setTimeout(resolve, this.retryDelaysMs[attempt]));
    }
  }
}
