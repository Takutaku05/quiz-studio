import { describe, expect, it } from 'vitest';
import { QUESTION_QUALITY_RULES } from './questionQualityRules';

describe('questionQualityRules', () => {
  it.each([
    ['questions must work without the source material', '資料が手元に無くても'],
    ['marks and layout are not asked about', '手書きの印'],
    ['no wording that points at the source material', '「この資料では」'],
    ['no guessing at unreadable parts', '読み取れない箇所'],
    ['balanced choices and clear explanations', '正解の根拠と主な誤答が誤りである理由'],
    ['pharmaceutical framing for pharmacy national exams', '薬学的な問い方'],
    ['no fabrication of missing facts in exam questions', '資料に無い数値や事実は捏造しない'],
    ['a review of every question before handing over', '全問を見直し'],
  ])('includes: %s', (_label, phrase) => {
    expect(QUESTION_QUALITY_RULES).toContain(phrase);
  });
});
