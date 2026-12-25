import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { buildQuestion } from '../test/fixtures';
import { SupabaseQuizRepository } from './supabaseQuizRepository';

describe('SupabaseQuizRepository.listSummariesByUser', () => {
  it('fetches only list metadata and the embedded question count, newest first', async () => {
    const calls: Array<[string, unknown[]]> = [];
    const rows = [
      { id: 'q2', user_id: 'u1', title: '新しい', created_at: '2026-02-01T00:00:00Z', questions: [{ count: 100 }] },
      { id: 'q1', user_id: 'u1', title: '古い', created_at: '2026-01-01T00:00:00Z', questions: [] },
    ];
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'eq']) {
      builder[method] = (...args: unknown[]) => {
        calls.push([method, args]);
        return builder;
      };
    }
    builder.order = (...args: unknown[]) => {
      calls.push(['order', args]);
      return Promise.resolve({ data: rows, error: null });
    };
    const from = vi.fn(() => builder);
    const client = { from } as unknown as SupabaseClient;

    await expect(new SupabaseQuizRepository(client).listSummariesByUser('u1')).resolves.toEqual([
      { id: 'q2', userId: 'u1', title: '新しい', createdAt: '2026-02-01T00:00:00Z', questionCount: 100 },
      { id: 'q1', userId: 'u1', title: '古い', createdAt: '2026-01-01T00:00:00Z', questionCount: 0 },
    ]);
    expect(from).toHaveBeenCalledWith('quizzes');
    const select = calls.find(([m]) => m === 'select')?.[1][0] as string;
    expect(select.replace(/\s/g, '')).toBe('id,user_id,title,created_at,questions(count)');
    expect(select).not.toMatch(/question,|choice|explanation/);
    expect(calls).toContainEqual(['eq', ['user_id', 'u1']]);
    expect(calls).toContainEqual(['order', ['created_at', { ascending: false }]]);
  });

  it('throws when listing fails', async () => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      order: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;
    await expect(new SupabaseQuizRepository(client).listSummariesByUser('u1')).rejects.toThrow('boom');
  });
});

describe('SupabaseQuizRepository.getById', () => {
  it('maps rows to a Quiz with questions sorted by order', async () => {
    const row = {
      id: 'q1',
      user_id: 'u1',
      title: 'T',
      version: 3,
      created_at: '2026-01-01T00:00:00Z',
      questions: [
        { id: 'b', quiz_id: 'q1', order_index: 1, question: 'Q2', choice1: 'a', choice2: 'b', choice3: null, choice4: null, correct_answers: [2], explanation: null },
        { id: 'a', quiz_id: 'q1', order_index: 0, question: 'Q1', choice1: 'a', choice2: 'b', choice3: 'c', choice4: null, correct_answers: [1, 3], explanation: 'e' },
      ],
    };
    let selected = '';
    const builder = {
      select: (columns: string) => {
        selected = columns;
        return builder;
      },
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: row, error: null }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;
    const quiz = await new SupabaseQuizRepository(client).getById('q1', 'u1');
    expect(quiz?.userId).toBe('u1');
    expect(quiz?.questions.map((q) => q.question)).toEqual(['Q1', 'Q2']);
    expect(quiz?.questions[0]).toMatchObject({ quizId: 'q1', orderIndex: 0, correctAnswers: [1, 3], explanation: 'e' });
    expect(quiz?.questions[1].correctAnswers).toEqual([2]);
    expect(selected).toContain('correct_answers');
    expect(selected).toContain('version');
    expect(quiz?.version).toBe(3);
  });

  it('treats an invalid UUID as not found', async () => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: null, error: { code: '22P02', message: 'invalid uuid' } }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;
    await expect(new SupabaseQuizRepository(client).getById('bad', 'u1')).resolves.toBeNull();
  });

  it('throws on other errors', async () => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: null, error: { code: '500', message: 'boom' } }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;
    await expect(new SupabaseQuizRepository(client).getById('q1', 'u1')).rejects.toThrow('boom');
  });
});

describe('SupabaseQuizRepository.create', () => {
  it('sends every correct answer to create_quiz_with_questions', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'q1', error: null });
    const row = { id: 'q1', user_id: 'u1', title: 'T', created_at: '2026-01-01T00:00:00Z', questions: [] };
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: row, error: null }),
    };
    const client = { from: () => builder, rpc } as unknown as SupabaseClient;

    await new SupabaseQuizRepository(client).create('u1', {
      title: 'T',
      questions: [
        { question: 'Q', choice1: 'a', choice2: 'b', choice3: 'c', choice4: null, correctAnswers: [1, 3], explanation: null },
      ],
    });

    expect(rpc).toHaveBeenCalledWith('create_quiz_with_questions', {
      p_title: 'T',
      p_questions: [expect.objectContaining({ question: 'Q', correctAnswers: [1, 3] })],
    });
  });

  it.each([
    ['the RPC fails', { data: null, error: { message: 'boom' } }, 'boom'],
    ['the saved quiz cannot be read back', { data: 'q1', error: null }, '問題集の保存に失敗しました。'],
  ])('throws when %s', async (_case, rpcResult, message) => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    };
    const client = {
      from: () => builder,
      rpc: () => Promise.resolve(rpcResult),
    } as unknown as SupabaseClient;
    await expect(
      new SupabaseQuizRepository(client).create('u1', { title: 'T', questions: [buildQuestion()] }),
    ).rejects.toThrow(message);
  });
});

describe('SupabaseQuizRepository.delete', () => {
  function deleteClient(result: unknown) {
    const eq = vi.fn(() => builder);
    const builder = {
      delete: vi.fn(() => builder),
      eq,
      select: () => Promise.resolve(result),
    };
    const from = vi.fn(() => builder);
    const repo = new SupabaseQuizRepository({ from } as unknown as SupabaseClient);
    return { repo, from, builder, eq };
  }

  it('deletes only the quiz that matches both the id and the owner', async () => {
    const { repo, from, builder, eq } = deleteClient({ data: [{ id: 'q1' }], error: null });

    await expect(repo.delete('q1', 'u1')).resolves.toBe(true);
    expect(from).toHaveBeenCalledWith('quizzes');
    expect(builder.delete).toHaveBeenCalledTimes(1);
    expect(eq.mock.calls).toEqual([
      ['id', 'q1'],
      ['user_id', 'u1'],
    ]);
  });

  it('returns false when no row was deleted', async () => {
    const { repo } = deleteClient({ data: [], error: null });
    await expect(repo.delete('someone-elses-quiz', 'u1')).resolves.toBe(false);
  });

  it('treats an invalid UUID as nothing to delete', async () => {
    const { repo } = deleteClient({
      data: null,
      error: { code: '22P02', message: 'invalid uuid' },
    });
    await expect(repo.delete('bad', 'u1')).resolves.toBe(false);
  });

  it('throws on other errors', async () => {
    const { repo } = deleteClient({ data: null, error: { code: '500', message: 'boom' } });
    await expect(repo.delete('q1', 'u1')).rejects.toThrow('boom');
  });
});

describe('Supabase share & redirect support', () => {
  it('fetches, enables, disables, regenerates, summarizes, and imports quiz shares via Supabase', async () => {
    const shareRow = {
      id: 'share-1',
      quiz_id: 'quiz-1',
      token: 'tok-abc',
      is_active: true,
      created_at: '2026-11-17T00:00:00Z',
      updated_at: '2026-11-17T00:00:00Z',
    };
    const shareMapped = {
      id: 'share-1',
      quizId: 'quiz-1',
      token: 'tok-abc',
      isActive: true,
      createdAt: '2026-11-17T00:00:00Z',
      updatedAt: '2026-11-17T00:00:00Z',
    };

    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: vi.fn().mockResolvedValue({ data: shareRow, error: null }),
    };

    const rpc = vi.fn(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'enable_quiz_share') return { data: shareMapped, error: null };
      if (fn === 'disable_quiz_share') return { data: { ...shareMapped, isActive: false }, error: null };
      if (fn === 'regenerate_quiz_share') {
        return { data: { ...shareMapped, token: 'tok-new' }, error: null };
      }
      if (fn === 'get_shared_quiz_summary') {
        return { data: { title: '共有問題集', questionCount: 5 }, error: null };
      }
      if (fn === 'import_shared_quiz') {
        expect(params).toEqual({ p_token: 'tok-abc' });
        return {
          data: {
            quizId: 'quiz-copy-1',
            title: '共有問題集',
            questionCount: 5,
            status: 'imported',
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const repo = new SupabaseQuizRepository({
      from: () => builder,
      rpc,
    } as unknown as SupabaseClient);

    expect(await repo.getShare('quiz-1', 'u1')).toEqual(shareMapped);
    expect(await repo.enableShare('quiz-1', 'u1')).toEqual(shareMapped);
    expect(await repo.disableShare('quiz-1', 'u1')).toMatchObject({ isActive: false });
    expect(await repo.regenerateShare('quiz-1', 'u1')).toMatchObject({ token: 'tok-new' });
    expect(await repo.getSharedQuizSummary('  ')).toBeNull();
    expect(await repo.getSharedQuizSummary('tok-abc')).toEqual({
      title: '共有問題集',
      questionCount: 5,
    });
    await expect(repo.importByShareToken('  ', 'u2')).rejects.toThrow('共有リンクが見つからない');
    expect(await repo.importByShareToken(' tok-abc ', 'u2')).toEqual({
      quizId: 'quiz-copy-1',
      title: '共有問題集',
      questionCount: 5,
      status: 'imported',
    });
  });

  it('treats an invalid UUID as no share, and throws on other errors', async () => {
    const shareClient = (error: { code: string; message: string }) => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: () => Promise.resolve({ data: null, error }),
      };
      return new SupabaseQuizRepository({ from: () => builder } as unknown as SupabaseClient);
    };
    await expect(
      shareClient({ code: '22P02', message: 'invalid uuid' }).getShare('bad', 'u1'),
    ).resolves.toBeNull();
    await expect(
      shareClient({ code: '500', message: 'boom' }).getShare('q1', 'u1'),
    ).rejects.toThrow('boom');
  });

  it('shows the server message when a share RPC fails, or a default when it returns nothing', async () => {
    const rpcClient = (error: { message: string } | null) =>
      new SupabaseQuizRepository({
        rpc: () => Promise.resolve({ data: null, error }),
      } as unknown as SupabaseClient);

    const failing = rpcClient({ message: 'boom' });
    await expect(failing.enableShare('q1', 'u1')).rejects.toThrow('boom');
    await expect(failing.disableShare('q1', 'u1')).rejects.toThrow('boom');
    await expect(failing.regenerateShare('q1', 'u1')).rejects.toThrow('boom');
    await expect(failing.getSharedQuizSummary('tok')).rejects.toThrow('boom');
    await expect(failing.importByShareToken('tok', 'u1')).rejects.toThrow('boom');

    const empty = rpcClient(null);
    await expect(empty.enableShare('q1', 'u1')).rejects.toThrow('共有リンクの作成に失敗しました。');
    await expect(empty.disableShare('q1', 'u1')).rejects.toThrow('共有の停止に失敗しました。');
    await expect(empty.regenerateShare('q1', 'u1')).rejects.toThrow('共有リンクの再発行に失敗しました。');
    await expect(empty.getSharedQuizSummary('tok')).resolves.toBeNull();
    await expect(empty.importByShareToken('tok', 'u1')).rejects.toThrow('共有問題集のインポートに失敗しました。');
  });
});
