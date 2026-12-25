import { describe, expect, it } from 'vitest';
import { buildQuestion } from '../test/fixtures';
import {
  buildQuizUpdate,
  buildQuizUpdateFromPatch,
  createEmptyDraft,
  hasDraftChanges,
  toQuestionDraft,
  type QuestionDraft,
} from './quizEdit';
import type { ParsedQuestion, Quiz } from './types';

function buildQuiz(questions: Partial<ParsedQuestion>[] = [{}, { question: 'Q2' }, { question: 'Q3' }]): Quiz {
  return {
    id: 'quiz',
    userId: 'u1',
    title: '地理',
    createdAt: '2026-01-01T00:00:00Z',
    version: 4,
    questions: questions.map((overrides, index) => ({
      ...buildQuestion(overrides),
      id: `q${index + 1}`,
      quizId: 'quiz',
      orderIndex: index,
    })),
  };
}

function draftsOf(quiz: Quiz): QuestionDraft[] {
  return quiz.questions.map(toQuestionDraft);
}

/** `index` 番目の下書きだけを変える。 */
function edit(drafts: QuestionDraft[], index: number, changes: Partial<QuestionDraft>): QuestionDraft[] {
  return drafts.map((draft, i) => (i === index ? { ...draft, ...changes } : draft));
}

describe('hasDraftChanges', () => {
  const quiz = buildQuiz();

  it('is false for a quiz that was just opened', () => {
    expect(hasDraftChanges(quiz, quiz.title, draftsOf(quiz))).toBe(false);
  });

  it.each<[string, string, QuestionDraft[]]>([
    ['the title', '日本の地理', draftsOf(quiz)],
    ['a question', quiz.title, edit(draftsOf(quiz), 0, { question: 'Q1改' })],
    ['the correct answers', quiz.title, edit(draftsOf(quiz), 0, { correctAnswers: [1, 2] })],
    ['a deletion', quiz.title, edit(draftsOf(quiz), 0, { deleted: true })],
    ['an addition', quiz.title, [...draftsOf(quiz), createEmptyDraft('new-1')]],
  ])('is true after changing %s', (_label, title, drafts) => {
    expect(hasDraftChanges(quiz, title, drafts)).toBe(true);
  });
});

describe('buildQuizUpdate', () => {
  it('sends only what changed', () => {
    const quiz = buildQuiz();
    const drafts = [
      ...edit(edit(draftsOf(quiz), 0, { choice3: ' C ', correctAnswers: [3, 1] }), 1, { deleted: true }),
      { ...createEmptyDraft('new-1'), question: 'Q4', choice1: 'A', choice2: 'B', correctAnswers: [2 as const] },
    ];

    expect(buildQuizUpdate(quiz, ' 日本の地理 ', drafts)).toEqual({
      ok: true,
      update: {
        expectedVersion: 4,
        title: '日本の地理',
        updated: [{ id: 'q1', ...buildQuestion({ choice3: 'C', correctAnswers: [1, 3] }) }],
        added: [buildQuestion({ question: 'Q4', correctAnswers: [2] })],
        deletedIds: ['q2'],
      },
    });
  });

  it('ignores changes that only add spaces', () => {
    const quiz = buildQuiz();

    expect(buildQuizUpdate(quiz, ' 地理 ', edit(draftsOf(quiz), 0, { question: 'Q1 ' }))).toEqual({
      ok: true,
      update: null,
    });
  });

  it('reports every problem of each question, without the column names', () => {
    const quiz = buildQuiz();
    const drafts = [
      ...edit(draftsOf(quiz), 1, { question: ' ', correctAnswers: [3] }),
      createEmptyDraft('new-1'),
    ];

    expect(buildQuizUpdate(quiz, ' ', drafts)).toEqual({
      ok: false,
      titleError: '問題集タイトルを入力してください。',
      questionErrors: {
        q2: ['問題文が必須です。', '正解番号(3)に対応する選択肢3が空欄です。'],
        'new-1': [
          '問題文が必須です。',
          '選択肢1が必須です。',
          '選択肢2が必須です。',
          '正解番号が必須です。',
        ],
      },
      formError: null,
    });
  });

  // 検証が厳しくなる前に保存された問題があっても、ほかの問題は直せる
  it('does not check questions that were not touched or are being deleted', () => {
    const quiz = buildQuiz([{ choice1: '' }, { question: '' }, {}]);
    const drafts = edit(draftsOf(quiz), 1, { deleted: true, choice2: '' });

    expect(buildQuizUpdate(quiz, quiz.title, drafts)).toMatchObject({
      ok: true,
      update: { updated: [], deletedIds: ['q2'] },
    });
  });

  it('requires at least one question to remain', () => {
    const quiz = buildQuiz([{}]);

    expect(buildQuizUpdate(quiz, quiz.title, edit(draftsOf(quiz), 0, { deleted: true }))).toMatchObject({
      ok: false,
      formError: '問題は1問以上必要です。',
    });
  });
});

describe('buildQuizUpdateFromPatch', () => {
  const quiz = buildQuiz([
    { choice3: 'C', choice4: 'D', correctAnswers: [1, 2], explanation: '解説' },
    { question: 'Q2' },
  ]);

  it('changes only the given fields', () => {
    expect(
      buildQuizUpdateFromPatch(quiz, { updated: [{ id: 'q1', changes: { question: 'Q1改' } }] }),
    ).toEqual({
      ok: true,
      update: {
        expectedVersion: 4,
        updated: [
          {
            id: 'q1',
            ...buildQuestion({
              question: 'Q1改',
              choice3: 'C',
              choice4: 'D',
              correctAnswers: [1, 2],
              explanation: '解説',
            }),
          },
        ],
        added: [],
        deletedIds: [],
      },
    });
  });

  it('clears optional fields given as null', () => {
    const result = buildQuizUpdateFromPatch(quiz, {
      updated: [{ id: 'q1', changes: { choice3: null, choice4: null, explanation: null } }],
    });

    expect(result).toMatchObject({
      ok: true,
      update: { updated: [{ choice3: null, choice4: null, explanation: null, correctAnswers: [1, 2] }] },
    });
  });

  it('names each invalid question by its position in the quiz, or among the additions', () => {
    expect(
      buildQuizUpdateFromPatch(quiz, {
        title: ' ',
        updated: [{ id: 'q2', changes: { correctAnswers: [3] } }],
        added: [buildQuestion(), buildQuestion({ choice2: '' })],
      }),
    ).toEqual({
      ok: false,
      errors: [
        { message: '問題集タイトルを入力してください。' },
        {
          label: '2問目',
          field: 'answer',
          message: '正解番号(3)に対応する選択肢3が空欄です。',
        },
        { label: '追加する2問目', field: 'choice2', message: '選択肢2(choice2)が必須です。' },
      ],
    });
  });

  it.each([
    ['an unknown question', { updated: [{ id: 'x', changes: {} }] }, '問題 ID「x」'],
    ['deleting an unknown question', { deletedIds: ['x'] }, '問題 ID「x」'],
    [
      'the same question twice',
      { updated: [{ id: 'q1', changes: {} }, { id: 'q1', changes: {} }] },
      '「q1」が2回以上',
    ],
    ['updating a deleted question', { updated: [{ id: 'q1', changes: {} }], deletedIds: ['q1'] }, '「q1」が2回以上'],
    ['deleting every question', { deletedIds: ['q1', 'q2'] }, '1問以上必要'],
    ['no change', {}, '変更する内容がありません'],
    ['a patch equal to the current content', { title: '地理', updated: [{ id: 'q2', changes: { question: 'Q2' } }] }, '変更する内容がありません'],
  ])('rejects %s', (_label, patch, message) => {
    const result = buildQuizUpdateFromPatch(quiz, patch);

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.errors.map((error) => error.message).join('\n')).toContain(message);
  });
});
