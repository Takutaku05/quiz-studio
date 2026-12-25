// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { type Claims, createDatabase, runAs } from './database';

const OWNER: Claims = { sub: '00000000-0000-4000-8000-000000000001' };
const OTHER: Claims = { sub: '00000000-0000-4000-8000-000000000002' };
/** 本人が ChatGPT・Claude に連携を許可したときのトークン */
const OWNER_VIA_APP: Claims = { ...OWNER, client_id: '00000000-0000-4000-8000-0000000000aa' };
const UNKNOWN_ID = '00000000-0000-4000-8000-0000000000ff';

let db: PGlite;

async function rows<T = Record<string, unknown>>(claims: Claims, sql: string, params: unknown[] = []) {
  return runAs(db, claims, async (tx) => (await tx.query<T>(sql, params)).rows);
}

function question(text: string, overrides: Record<string, unknown> = {}) {
  return {
    question: text,
    choice1: 'A',
    choice2: 'B',
    choice3: null,
    choice4: null,
    correctAnswers: [1],
    explanation: null,
    ...overrides,
  };
}

/** Q1〜Q3 を持つ問題集を作り、問題集の ID と、問題文ごとの問題 ID を返す。 */
async function createQuiz(claims: Claims = OWNER) {
  const [{ id }] = await rows<{ id: string }>(
    claims,
    'select public.create_quiz_with_questions($1, $2::jsonb) as id',
    ['地理', JSON.stringify([question('Q1'), question('Q2'), question('Q3')])],
  );
  const questions = await rows<{ id: string }>(
    claims,
    'select id from public.questions where quiz_id = $1 order by order_index',
    [id],
  );
  return { quizId: id, ids: questions.map((row) => row.id) };
}

interface Changes {
  version?: number;
  title?: string | null;
  updated?: unknown[];
  added?: unknown[];
  deletedIds?: string[];
}

async function updateQuiz(
  claims: Claims,
  quizId: string,
  { version = 1, title = null, updated = [], added = [], deletedIds = [] }: Changes,
): Promise<number> {
  const [row] = await rows<{ version: number }>(
    claims,
    'select public.update_quiz($1, $2, $3, $4::jsonb, $5::jsonb, $6::uuid[]) as version',
    [quizId, version, title, JSON.stringify(updated), JSON.stringify(added), deletedIds],
  );
  return row.version;
}

async function readQuiz(quizId: string) {
  const [quiz] = await rows<{ title: string; version: number }>(
    OWNER,
    'select title, version from public.quizzes where id = $1',
    [quizId],
  );
  const questions = await rows<{ id: string; question: string }>(
    OWNER,
    'select id, question from public.questions where quiz_id = $1 order by order_index',
    [quizId],
  );
  return { ...quiz, questions: questions.map((row) => row.question), ids: questions.map((row) => row.id) };
}

beforeAll(async () => {
  db = await createDatabase();
  await db.query('insert into auth.users (id) values ($1), ($2)', [OWNER.sub, OTHER.sub]);
});

afterEach(async () => {
  await db.exec('delete from public.quizzes');
});

afterAll(async () => {
  await db.close();
});

// 画面と、ChatGPT・Claude のどちらからも同じように編集できる
describe.each([
  ['the owner', OWNER],
  ['an OAuth client', OWNER_VIA_APP],
])('update_quiz by %s', (_label, claims) => {
  it('changes the title, and updates, deletes and adds questions at once', async () => {
    const { quizId, ids } = await createQuiz();

    const version = await updateQuiz(claims, quizId, {
      title: ' 日本の地理 ',
      updated: [
        {
          id: ids[0],
          ...question('Q1改', { choice3: 'C', correctAnswers: [3, 1], explanation: '解説' }),
        },
      ],
      added: [question('Q4'), question('Q5')],
      deletedIds: [ids[2]],
    });

    expect(version).toBe(2);
    const quiz = await readQuiz(quizId);
    expect(quiz).toMatchObject({
      title: '日本の地理',
      version: 2,
      questions: ['Q1改', 'Q2', 'Q4', 'Q5'],
    });
    expect(quiz.ids.slice(0, 2)).toEqual([ids[0], ids[1]]);
    expect(
      await rows(
        OWNER,
        'select choice3, choice4, answer, correct_answers, explanation from public.questions where id = $1',
        [ids[0]],
      ),
    ).toEqual([
      { choice3: 'C', choice4: null, answer: 1, correct_answers: [1, 3], explanation: '解説' },
    ]);
  });

  it('keeps the title when it is not given', async () => {
    const { quizId } = await createQuiz();

    await updateQuiz(claims, quizId, { added: [question('Q4')] });

    expect((await readQuiz(quizId)).title).toBe('地理');
  });

  it('keeps the results of edited questions and drops those of deleted ones', async () => {
    const { quizId, ids } = await createQuiz();
    for (const id of ids) {
      await rows(OWNER, 'select public.record_question_answer($1, $2, true, null)', [quizId, id]);
    }

    await updateQuiz(claims, quizId, {
      updated: [{ id: ids[0], ...question('Q1改', { correctAnswers: [2] }) }],
      deletedIds: [ids[1]],
    });

    const stats = await rows<{ question_id: string; correct_count: number }>(
      OWNER,
      'select question_id, correct_count from public.question_stats',
    );
    expect(stats.map((row) => row.question_id).sort()).toEqual([ids[0], ids[2]].sort());
    expect(stats.every((row) => row.correct_count === 1)).toBe(true);
  });

  it('refuses to overwrite a quiz changed since it was read', async () => {
    const { quizId } = await createQuiz();
    await updateQuiz(OWNER, quizId, { title: '先に保存' });

    await expect(updateQuiz(claims, quizId, { version: 1, title: '後から' })).rejects.toMatchObject({
      code: 'PT409',
    });
    expect(await readQuiz(quizId)).toMatchObject({ title: '先に保存', version: 2 });
  });

  it("cannot edit another user's quiz", async () => {
    const { quizId } = await createQuiz(OTHER);

    await expect(updateQuiz(claims, quizId, { title: 'x' })).rejects.toMatchObject({ code: 'PT404' });
    expect(await rows(OTHER, 'select title, version from public.quizzes')).toEqual([
      { title: '地理', version: 1 },
    ]);
  });

  it("cannot edit or delete another quiz's questions", async () => {
    const { quizId } = await createQuiz();
    const { ids: otherIds } = await createQuiz(OTHER);

    await expect(
      updateQuiz(claims, quizId, { updated: [{ id: otherIds[0], ...question('x') }] }),
    ).rejects.toMatchObject({ code: 'PT400' });
    await expect(
      updateQuiz(claims, quizId, { deletedIds: [otherIds[0]] }),
    ).rejects.toMatchObject({ code: 'PT400' });
    expect(
      await rows(OTHER, 'select question from public.questions order by order_index'),
    ).toEqual([{ question: 'Q1' }, { question: 'Q2' }, { question: 'Q3' }]);
  });
});

describe('update_quiz', () => {
  it('saves nothing when one of the changes fails', async () => {
    const { quizId, ids } = await createQuiz();

    for (const changes of [
      { updated: [{ id: UNKNOWN_ID, ...question('x') }] },
      { updated: [{ id: ids[1], ...question('x') }, { id: ids[1], ...question('y') }] },
      { updated: [{ id: ids[0], ...question('x') }] }, // 削除する問題の修正
      { added: [question('x', { correctAnswers: [5] })] },
      { added: [question('x', { correctAnswers: [] })] },
    ]) {
      await expect(
        updateQuiz(OWNER, quizId, { title: '変更', deletedIds: [ids[0]], ...changes }),
      ).rejects.toThrow();
    }

    expect(await readQuiz(quizId)).toMatchObject({
      title: '地理',
      version: 1,
      questions: ['Q1', 'Q2', 'Q3'],
    });
  });

  it('keeps at least one question', async () => {
    const { quizId, ids } = await createQuiz();

    await expect(updateQuiz(OWNER, quizId, { deletedIds: ids })).rejects.toMatchObject({
      code: 'PT400',
    });
    await updateQuiz(OWNER, quizId, { deletedIds: ids, added: [question('Q4')] });
    expect((await readQuiz(quizId)).questions).toEqual(['Q4']);
  });

  it('rejects a blank title', async () => {
    const { quizId } = await createQuiz();

    await expect(updateQuiz(OWNER, quizId, { title: '  ' })).rejects.toThrow();
  });

  it('cannot be called without signing in', async () => {
    const { quizId } = await createQuiz();

    await expect(
      db.transaction(async (tx) => {
        await tx.exec('set local role anon');
        await tx.query(`select public.update_quiz($1, 1, 'x', '[]', '[]', '{}')`, [quizId]);
      }),
    ).rejects.toThrow('permission denied');
  });

  // 編集は update_quiz だけに限り、版番号の確認を迂回させない
  it('is the only way to change a quiz, even for the owner', async () => {
    await createQuiz();

    for (const sql of [
      "update public.quizzes set title = 'x' returning id",
      "update public.questions set question = 'x' returning id",
      'delete from public.questions returning id',
    ]) {
      expect(await rows(OWNER, sql)).toEqual([]);
    }
  });
});
