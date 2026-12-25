import { WriteQueue } from './writeQueue';

/**
 * 学習記録（成績・途中経過）の保存に使う列。
 * 画面を離れても再試行を続け、同じ問題集を開き直した後の保存とも順番を守るため、アプリ全体で1つだけ作る。
 */
export const studyWriteQueue = new WriteQueue([500, 1500]);
