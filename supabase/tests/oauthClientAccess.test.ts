// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { type Claims, createDatabase, runAs } from './database';

const OWNER: Claims = { sub: '00000000-0000-4000-8000-000000000001' };
const OTHER: Claims = { sub: '00000000-0000-4000-8000-000000000002' };
/** 本人が ChatGPT に連携を許可したときのトークン */
const OWNER_VIA_APP: Claims = { ...OWNER, client_id: '00000000-0000-4000-8000-0000000000aa' };

const QUESTIONS = JSON.stringify([
  { question: 'Q1', choice1: 'A', choice2: 'B', correctAnswers: [1] },
]);

let db: PGlite;

async function rows<T = Record<string, unknown>>(claims: Claims, sql: string, params: unknown[] = []) {
  return runAs(db, claims, async (tx) => (await tx.query<T>(sql, params)).rows);
}

async function createQuiz(claims: Claims, title = '地理'): Promise<string> {
  const [row] = await rows<{ id: string }>(
    claims,
    'select public.create_quiz_with_questions($1, $2::jsonb) as id',
    [title, QUESTIONS],
  );
  return row.id;
}

async function shareQuiz(claims: Claims, quizId: string): Promise<string> {
  const [row] = await rows<{ share: { token: string } }>(
    claims,
    'select public.enable_quiz_share($1) as share',
    [quizId],
  );
  return row.share.token;
}

const RECORD_ANSWER = `
  select public.record_question_answer($1, (select id from public.questions where quiz_id = $1), true, null)
`;
const SAVE_SESSION = `
  insert into public.quiz_sessions
    (quiz_id, mode, target_filter, shuffle_questions, shuffle_choices, question_ids, choices_order, answers, current_index)
  values ($1, 'test', 'all', false, false, '[]', '{}', '{}', 0)
`;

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

describe('OAuth client token', () => {
  it('adds a quiz to the user who approved it and reads it back', async () => {
    const quizId = await createQuiz(OWNER_VIA_APP);

    expect(await rows(OWNER_VIA_APP, 'select title from public.quizzes')).toEqual([{ title: '地理' }]);
    expect(await rows(OWNER_VIA_APP, 'select question from public.questions')).toEqual([
      { question: 'Q1' },
    ]);
    expect(await rows(OWNER, 'select id from public.quizzes')).toEqual([{ id: quizId }]);
  });

  it("cannot read another user's quizzes", async () => {
    await createQuiz(OTHER);

    expect(await rows(OWNER_VIA_APP, 'select id from public.quizzes')).toEqual([]);
    expect(await rows(OWNER_VIA_APP, 'select id from public.questions')).toEqual([]);
  });

  it('cannot delete a quiz, or change the tables directly', async () => {
    const quizId = await createQuiz(OWNER);

    for (const sql of [
      'delete from public.quizzes returning id',
      "update public.quizzes set title = 'x' returning id",
      'delete from public.questions returning id',
      "update public.questions set question = 'x' returning id",
    ]) {
      expect(await rows(OWNER_VIA_APP, sql)).toEqual([]);
    }
    expect(await rows(OWNER, 'select id, title from public.quizzes')).toEqual([
      { id: quizId, title: '地理' },
    ]);
  });

  it('cannot add questions to an existing quiz, even one it created', async () => {
    const insertQuestion = `
      insert into public.questions (quiz_id, order_index, question, choice1, choice2, answer, correct_answers)
      values ($1, 99, 'Q2', 'A', 'B', 1, '{1}') returning question
    `;
    for (const quizId of [await createQuiz(OWNER), await createQuiz(OWNER_VIA_APP)]) {
      await expect(rows(OWNER_VIA_APP, insertQuestion, [quizId])).rejects.toThrow('row-level security');
      expect(await rows(OWNER, insertQuestion, [quizId])).toEqual([{ question: 'Q2' }]);
    }
  });

  it('cannot see, create, change or stop a share', async () => {
    const sharedId = await createQuiz(OWNER);
    const token = await shareQuiz(OWNER, sharedId);
    const unsharedId = await createQuiz(OWNER);

    expect(await rows(OWNER_VIA_APP, 'select id from public.quiz_shares')).toEqual([]);
    await expect(shareQuiz(OWNER_VIA_APP, unsharedId)).rejects.toThrow('row-level security');
    await expect(
      rows(OWNER_VIA_APP, 'select public.disable_quiz_share($1)', [sharedId]),
    ).rejects.toThrow();
    await expect(
      rows(OWNER_VIA_APP, 'select public.regenerate_quiz_share($1)', [sharedId]),
    ).rejects.toThrow();
    expect(await rows(OWNER, 'select token, is_active from public.quiz_shares')).toEqual([
      { token, is_active: true },
    ]);
  });

  it('cannot import a shared quiz', async () => {
    const token = await shareQuiz(OTHER, await createQuiz(OTHER));

    await expect(
      rows(OWNER_VIA_APP, 'select public.import_shared_quiz($1)', [token]),
    ).rejects.toThrow('連携アプリからは');
    expect(await rows(OWNER, 'select id from public.quizzes')).toEqual([]);
  });

  it('cannot read or write the study history', async () => {
    const quizId = await createQuiz(OWNER);
    await rows(OWNER, RECORD_ANSWER, [quizId]);
    await rows(OWNER, SAVE_SESSION, [quizId]);

    expect(await rows(OWNER_VIA_APP, 'select quiz_id from public.question_stats')).toEqual([]);
    expect(await rows(OWNER_VIA_APP, 'select quiz_id from public.quiz_sessions')).toEqual([]);
    expect(await rows(OWNER_VIA_APP, 'select * from public.list_quiz_weak_summaries()')).toEqual([]);
    expect(await rows(OWNER_VIA_APP, 'delete from public.question_stats returning quiz_id')).toEqual([]);
    expect(await rows(OWNER_VIA_APP, 'delete from public.quiz_sessions returning quiz_id')).toEqual([]);

    const secondId = await createQuiz(OWNER);
    await expect(rows(OWNER_VIA_APP, RECORD_ANSWER, [secondId])).rejects.toThrow('row-level security');
    await expect(rows(OWNER_VIA_APP, SAVE_SESSION, [secondId])).rejects.toThrow('row-level security');
  });
});

describe('normal session', () => {
  it('can delete an imported quiz and import it again', async () => {
    const token = await shareQuiz(OWNER, await createQuiz(OWNER));
    const importQuiz = 'select public.import_shared_quiz($1) as result';

    for (let i = 0; i < 2; i += 1) {
      const [{ result }] = await rows<{ result: { status: string; quizId: string } }>(
        OTHER,
        importQuiz,
        [token],
      );
      expect(result.status).toBe('imported');
      expect(await rows(OTHER, 'delete from public.quizzes returning id')).toEqual([
        { id: result.quizId },
      ]);
    }
  });

  it('can still share, import, study and delete', async () => {
    const quizId = await createQuiz(OWNER);
    const token = await shareQuiz(OWNER, quizId);
    const [imported] = await rows<{ result: { status: string } }>(
      OTHER,
      'select public.import_shared_quiz($1) as result',
      [token],
    );
    expect(imported.result.status).toBe('imported');

    await rows(OWNER, RECORD_ANSWER, [quizId]);
    await rows(OWNER, SAVE_SESSION, [quizId]);
    expect(await rows(OWNER, 'select quiz_id from public.question_stats')).toHaveLength(1);
    expect(await rows(OWNER, 'select quiz_id from public.quiz_sessions')).toHaveLength(1);

    expect(await rows(OWNER, 'delete from public.quizzes returning id')).toEqual([{ id: quizId }]);
  });
});

/** 連携アプリに無条件で許可する操作。ここに無い操作には、制限ポリシーが必要になる。 */
const UNRESTRICTED_FOR_APPS = ['questions:SELECT', 'quizzes:INSERT', 'quizzes:SELECT'];

describe('access added later', () => {
  it('restricts OAuth clients on every table', async () => {
    const { rows: open } = await db.query<{ operation: string }>(`
      select c.relname || ':' || op.cmd as operation
      from pg_class c
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as op(cmd)
      where c.relnamespace = 'public'::regnamespace
        and c.relkind in ('r', 'p')
        and not (c.relrowsecurity and exists (
          select 1 from pg_policies p
          where p.schemaname = 'public'
            and p.tablename = c.relname
            and p.permissive = 'RESTRICTIVE'
            and p.cmd in (op.cmd, 'ALL')
            and coalesce(p.qual, p.with_check) like '%is_oauth_client%'
        ))
      order by 1
    `);

    expect(open.map((row) => row.operation)).toEqual(UNRESTRICTED_FOR_APPS);
  });

  // ビューと security definer の関数は RLS を通らない。増やすときは、連携アプリから使えてよいかを確かめる
  it('has no unreviewed view or function that bypasses RLS', async () => {
    const { rows: bypassing } = await db.query<{ name: string }>(`
      select relname as name from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('v', 'm')
      union all
      select proname from pg_proc
      where pronamespace = 'public'::regnamespace and prosecdef
      order by 1
    `);

    expect(bypassing.map((row) => row.name)).toEqual([
      'get_shared_quiz_summary',
      'import_shared_quiz',
      // 本人の問題集だけを編集できることは quizUpdate.test.ts で確かめている
      'update_quiz',
    ]);
  });
});
