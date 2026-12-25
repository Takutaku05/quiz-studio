import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { QuizUpdate } from '../domain/types';
import { buildQuestion } from '../test/fixtures';
import { createTestRepositories, seedQuiz, signUpUser } from '../test/repositories';
import { SupabaseQuizRepository } from './supabaseQuizRepository';

function buildUpdate(overrides: Partial<QuizUpdate> = {}): QuizUpdate {
  return { expectedVersion: 1, updated: [], added: [], deletedIds: [], ...overrides };
}

describe('SupabaseQuizRepository.update', () => {
  function createRepository(result: { data: unknown; error: unknown }) {
    const rpc = vi.fn(() => Promise.resolve(result));
    return { rpc, repository: new SupabaseQuizRepository({ rpc } as unknown as SupabaseClient) };
  }

  it('passes the changes to update_quiz and returns the new version', async () => {
    const { rpc, repository } = createRepository({ data: 3, error: null });
    const updated = [{ id: 'a', ...buildQuestion() }];
    const added = [buildQuestion({ question: 'Q2' })];

    await expect(
      repository.update('q1', 'u1', {
        expectedVersion: 2,
        title: ' 地理 ',
        updated,
        added,
        deletedIds: ['b'],
      }),
    ).resolves.toBe(3);
    expect(rpc).toHaveBeenCalledWith('update_quiz', {
      p_quiz_id: 'q1',
      p_expected_version: 2,
      p_title: '地理',
      p_updated: updated,
      p_added: added,
      p_deleted_ids: ['b'],
    });
  });

  it('keeps the title when it is not given', async () => {
    const { rpc, repository } = createRepository({ data: 2, error: null });

    await repository.update('q1', 'u1', buildUpdate());

    expect(rpc).toHaveBeenCalledWith('update_quiz', expect.objectContaining({ p_title: null }));
  });

  it.each([
    ['PT400', 'invalid'],
    ['PT404', 'not_found'],
    ['PT409', 'conflict'],
  ])('turns %s into an error the user can read', async (code, reason) => {
    const { repository } = createRepository({ data: null, error: { code, message: '理由' } });

    await expect(repository.update('q1', 'u1', buildUpdate())).rejects.toMatchObject({
      name: 'QuizUpdateError',
      reason,
      message: '理由',
    });
  });

  it('treats an invalid UUID as not found', async () => {
    const { repository } = createRepository({ data: null, error: { code: '22P02', message: 'x' } });

    await expect(repository.update('q1', 'u1', buildUpdate())).rejects.toMatchObject({
      reason: 'not_found',
    });
  });

  it('leaves other errors as they are', async () => {
    const { repository } = createRepository({ data: null, error: { code: 'XX000', message: 'boom' } });

    await expect(repository.update('q1', 'u1', buildUpdate())).rejects.toMatchObject({
      name: 'Error',
      message: 'boom',
    });
  });

  it('rejects a blank title without sending it', async () => {
    const { rpc, repository } = createRepository({ data: 2, error: null });

    await expect(repository.update('q1', 'u1', buildUpdate({ title: ' ' }))).rejects.toThrow(
      '問題集タイトルを入力してください。',
    );
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('LocalQuizRepository.update', () => {
  async function setUp() {
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    const quiz = await seedQuiz(repositories, owner.id, {
      title: '地理',
      questions: ['Q1', 'Q2', 'Q3'].map((question) => buildQuestion({ question })),
    });
    return { ...repositories, owner, quiz, ids: quiz.questions.map((q) => q.id) };
  }

  it('updates, deletes and adds questions, keeping the other IDs and the order', async () => {
    const { quizRepository, owner, quiz, ids } = await setUp();

    await expect(
      quizRepository.update(quiz.id, owner.id, {
        expectedVersion: quiz.version,
        title: ' 日本の地理 ',
        updated: [{ id: ids[0], ...buildQuestion({ question: 'Q1改' }) }],
        added: [buildQuestion({ question: 'Q4' })],
        deletedIds: [ids[1]],
      }),
    ).resolves.toBe(quiz.version + 1);

    const saved = await quizRepository.getById(quiz.id, owner.id);
    expect(saved).toMatchObject({ title: '日本の地理', version: quiz.version + 1 });
    expect(saved?.questions.map((q) => q.question)).toEqual(['Q1改', 'Q3', 'Q4']);
    expect(saved?.questions.slice(0, 2).map((q) => q.id)).toEqual([ids[0], ids[2]]);
    expect(new Set(saved?.questions.map((q) => q.orderIndex)).size).toBe(3);
  });

  it('keeps the results of edited questions and drops those of deleted ones', async () => {
    const { quizRepository, studyRepository, owner, quiz, ids } = await setUp();
    for (const questionId of ids) {
      await studyRepository.recordAnswer(owner.id, { quizId: quiz.id, questionId, isCorrect: true });
    }

    await quizRepository.update(
      quiz.id,
      owner.id,
      buildUpdate({
        updated: [{ id: ids[0], ...buildQuestion({ question: 'Q1改' }) }],
        deletedIds: [ids[1]],
      }),
    );

    const stats = await studyRepository.listStats(owner.id, quiz.id);
    expect(stats.map((stat) => stat.questionId)).toEqual([ids[0], ids[2]]);
  });

  it.each<[string, (ids: string[]) => Partial<QuizUpdate>, string]>([
    ['an old version', () => ({ expectedVersion: 0 }), 'conflict'],
    ['an unknown question', () => ({ updated: [{ id: 'x', ...buildQuestion() }] }), 'invalid'],
    ['deleting an unknown question', () => ({ deletedIds: ['x'] }), 'invalid'],
    ['deleting every question', (ids) => ({ deletedIds: ids }), 'invalid'],
  ])('saves nothing for %s', async (_label, overrides, reason) => {
    const { quizRepository, owner, quiz, ids } = await setUp();

    await expect(
      quizRepository.update(quiz.id, owner.id, buildUpdate({ title: 'x', ...overrides(ids) })),
    ).rejects.toMatchObject({ name: 'QuizUpdateError', reason });
    expect(await quizRepository.getById(quiz.id, owner.id)).toEqual(quiz);
  });

  it("cannot edit another user's quiz", async () => {
    const { quizRepository, authRepository, quiz } = await setUp();
    const other = await signUpUser({ authRepository }, 'other@example.com');

    await expect(
      quizRepository.update(quiz.id, other.id, buildUpdate({ title: 'x' })),
    ).rejects.toMatchObject({ reason: 'not_found' });
  });

  it('can edit a quiz saved before versions existed', async () => {
    const { quizRepository, owner, quiz } = await setUp();
    const key = 'csv_quiz_studio_quizzes';
    const [{ version: _version, ...stored }] = JSON.parse(localStorage.getItem(key) ?? '[]');
    localStorage.setItem(key, JSON.stringify([stored]));

    expect((await quizRepository.getById(quiz.id, owner.id))?.version).toBe(1);
    await expect(
      quizRepository.update(quiz.id, owner.id, buildUpdate({ title: 'x' })),
    ).resolves.toBe(2);
  });
});
