import { WriteQueue } from './writeQueue';

/**
 * 学習記録（成績・途中経過）の保存に使う列。
 * 画面を離れても再試行を続け、同じ問題集を開き直した後の保存とも順番を守るため、アプリ全体で1つだけ作る。
 *
 * 上限の15秒は、1,000問の途中経過（約130KB）を上り 100kbps の遅い回線で送っても間に合い（約10秒）、
 * DB の1回の処理の上限（Supabase の既定で8秒）よりも長い値。
 */
export const studyWriteQueue = new WriteQueue({ retryDelaysMs: [500, 1500], timeoutMs: 15_000 });
