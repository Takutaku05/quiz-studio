import { describe, expect, it } from 'vitest';
import { QUESTION_QUALITY_RULES } from './questionQualityRules';

describe('questionQualityRules', () => {
  it.each([
    ['questions must work without the source material', '資料が手元に無くても'],
    ['marks and layout are not asked about', '手書きの印'],
    ['no wording that points at the source material', '「この資料では」'],
    ['no guessing at unreadable parts', '読み取れない箇所'],
    ['a review of every question before handing over', '全問を見直し'],
  ])('includes: %s', (_label, phrase) => {
    expect(QUESTION_QUALITY_RULES).toContain(phrase);
  });
});
