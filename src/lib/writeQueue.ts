/** saved: 保存できた / failed: 再試行しても保存できなかった / superseded: 新しい書き込みがあるので送るのをやめた */
export type WriteOutcome = 'saved' | 'failed' | 'superseded';

/** 再試行しても結果が変わらない失敗（権限なし、入力不正など）。 */
export class PermanentWriteError extends Error {}

/** 保存の処理。signal が中断されたら通信をやめる。 */
export type Write = (signal: AbortSignal) => Promise<void>;

interface WriteQueueOptions {
  /** 再試行までの待ち時間。要素の数が再試行の最大回数になる。 */
  retryDelaysMs: readonly number[];
  /** 1回の送信を待つ上限。超えたら中断し、失敗として扱う（応答が無い1件で、後の書き込みを止めないため）。 */
  timeoutMs: number;
}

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

  constructor(private readonly options: WriteQueueOptions) {}

  /** 結果を返す。失敗しても reject しない。 */
  enqueue(
    key: string,
    write: Write,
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

  private async run(write: Write, isSuperseded: () => boolean): Promise<WriteOutcome> {
    const { retryDelaysMs, timeoutMs } = this.options;
    for (let attempt = 0; ; attempt += 1) {
      if (isSuperseded()) return 'superseded';
      try {
        await writeWithTimeout(write, timeoutMs);
        return 'saved';
      } catch (error) {
        if (isSuperseded()) return 'superseded';
        const canRetry = attempt < retryDelaysMs.length;
        if (!canRetry || error instanceof PermanentWriteError) return 'failed';
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
    }
  }
}

/**
 * 上限を超えたら、通信を中断して失敗にする。通信を始める前（ログイン情報の更新中など）は中断が効かないので、
 * 終わるのを待たずに失敗にする。その場合も signal は中断済みなので、後から送られることはない。
 * `AbortSignal.timeout` は古い Safari に無いため使わない。
 */
async function writeWithTimeout(write: Write, timeoutMs: number): Promise<void> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`No response within ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    await Promise.race([write(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
