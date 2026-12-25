import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { PermanentWriteError } from '../lib/writeQueue';
import { SupabaseStudyRepository } from './supabaseStudyRepository';

/** Chainable PostgREST query builder mock that resolves to `result` when awaited. */
function queryBuilder(result: { data?: unknown; error?: unknown; status?: number }) {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'upsert', 'delete', 'maybeSingle']) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, args]);
      return builder;
    });
  }
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data: result.data ?? null, error: result.error ?? null, status: result.status }).then(resolve, reject);
  return { builder, calls };
}

function clientWith(from: ReturnType<typeof queryBuilder>['builder'], rpc = vi.fn()) {
  return {
    from: vi.fn(() => from),
    rpc,
  } as unknown as SupabaseClient & { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
}

const sessionRow = {
  quiz_id: 'quiz-1',
  mode: 'test',
  target_filter: 'low_accuracy',
  shuffle_questions: true,
  shuffle_choices: true,
  question_ids: ['q2', 'q1'],
  choices_order: { q1: [2, 1], q2: [3, 1, 2] },
  answers: { q2: [1], q1: [2, 1] },
  current_index: 1,
  updated_at: '2026-11-18T00:00:00Z',
};

const expectedSession = {
  quizId: 'quiz-1',
  mode: 'test',
  targetFilter: 'low_accuracy',
  shuffleQuestions: true,
  shuffleChoices: true,
  questionIds: ['q2', 'q1'],
  choicesOrder: { q1: [2, 1], q2: [3, 1, 2] },
  answers: { q2: [1], q1: [1, 2] },
  currentIndex: 1,
  updatedAt: '2026-11-18T00:00:00Z',
};

describe('Bolt 10: SupabaseStudyRepository', () => {
  it('records an answer through the record_question_answer RPC', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    const repo = new SupabaseStudyRepository(clientWith(queryBuilder({}).builder, rpc));

    await repo.recordAnswer('u1', {
      quizId: 'quiz-1',
      questionId: 'q1',
      isCorrect: false,
      answerId: '0b9f2f6e-8a4c-4d0e-9c1b-2f3a4b5c6d7e',
    });

    expect(rpc).toHaveBeenCalledWith('record_question_answer', {
      p_quiz_id: 'quiz-1',
      p_question_id: 'q1',
      p_is_correct: false,
      p_answer_id: '0b9f2f6e-8a4c-4d0e-9c1b-2f3a4b5c6d7e',
    });
  });

  it('throws when recording fails', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    const repo = new SupabaseStudyRepository(clientWith(queryBuilder({}).builder, rpc));

    await expect(
      repo.recordAnswer('u1', { quizId: 'quiz-1', questionId: 'q1', isCorrect: true }),
    ).rejects.toThrow('permission denied');
  });

  // 0 is what the client reports when no response arrived.
  it.each([
    [0, false],
    [500, false],
    [503, false],
    [408, false],
    [429, false],
    [400, true],
    [401, true],
    [403, true],
    [404, true],
    [409, true],
  ])('marks a failed save with status %i as permanent: %s', async (status, permanent) => {
    const failure = { error: { message: 'save failed' }, status };
    const rpc = vi.fn().mockResolvedValue({ data: null, ...failure });
    const repo = new SupabaseStudyRepository(clientWith(queryBuilder(failure).builder, rpc));
    const { updatedAt: _updatedAt, ...session } = expectedSession;

    const saves = [
      () => repo.recordAnswer('u1', { quizId: 'quiz-1', questionId: 'q1', isCorrect: true }),
      () => repo.saveSession('u1', session as Parameters<typeof repo.saveSession>[1]),
      () => repo.deleteSession('u1', 'quiz-1'),
    ];
    for (const save of saves) {
      const error = await save().catch((reason: unknown) => reason);
      expect(error).toHaveProperty('message', 'save failed');
      expect(error instanceof PermanentWriteError).toBe(permanent);
    }
  });

  it('aborts the request itself when a save is cancelled, and leaves the failure retryable', async () => {
    const fetchSpy = vi.fn(
      (_input: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          );
        }),
    );
    // The real client, so that the signal is known to reach fetch.
    const client = createClient('http://supabase.test', 'test-key', {
      global: { fetch: fetchSpy as typeof fetch },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const repo = new SupabaseStudyRepository(client);
    const { updatedAt: _updatedAt, ...session } = expectedSession;
    const saves = [
      (signal: AbortSignal) =>
        repo.recordAnswer('u1', { quizId: 'quiz-1', questionId: 'q1', isCorrect: true }, signal),
      (signal: AbortSignal) =>
        repo.saveSession('u1', session as Parameters<typeof repo.saveSession>[1], signal),
      (signal: AbortSignal) => repo.deleteSession('u1', 'quiz-1', signal),
    ];

    for (const save of saves) {
      fetchSpy.mockClear();
      const controller = new AbortController();
      const failure = save(controller.signal).catch((reason: unknown) => reason);
      await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
      controller.abort();

      const error = await failure;
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(PermanentWriteError);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    }
  });

  it('maps stat rows of one quiz', async () => {
    const row = {
      quiz_id: 'quiz-1',
      question_id: 'q1',
      attempts_count: 5,
      correct_count: 3,
      last_is_correct: false,
      last_answered_at: '2026-11-18T00:00:00Z',
    };
    const withQuiz = queryBuilder({ data: [row] });
    const repo = new SupabaseStudyRepository(clientWith(withQuiz.builder));

    await expect(repo.listStats('u1', 'quiz-1')).resolves.toEqual([
      {
        quizId: 'quiz-1',
        questionId: 'q1',
        attemptsCount: 5,
        correctCount: 3,
        lastIsCorrect: false,
        lastAnsweredAt: '2026-11-18T00:00:00Z',
      },
    ]);
    expect(withQuiz.calls).toContainEqual(['eq', ['user_id', 'u1']]);
    expect(withQuiz.calls).toContainEqual(['eq', ['quiz_id', 'quiz-1']]);
  });

  it('lists per-quiz weak summaries through the list_quiz_weak_summaries RPC', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        { quiz_id: 'quiz-1', answered_count: 1500, weak_count: 321 },
        { quiz_id: 'quiz-2', answered_count: 3, weak_count: 0 },
      ],
      error: null,
    });
    const client = clientWith(queryBuilder({}).builder, rpc);

    await expect(new SupabaseStudyRepository(client).listWeakSummaries('u1')).resolves.toEqual([
      { quizId: 'quiz-1', answeredCount: 1500, weakCount: 321 },
      { quizId: 'quiz-2', answeredCount: 3, weakCount: 0 },
    ]);
    expect(rpc).toHaveBeenCalledWith('list_quiz_weak_summaries');
    expect(client.from).not.toHaveBeenCalled();
  });

  it('throws when listing weak summaries fails', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    const repo = new SupabaseStudyRepository(clientWith(queryBuilder({}).builder, rpc));
    await expect(repo.listWeakSummaries('u1')).rejects.toThrow('permission denied');
  });

  it('gets and lists sessions mapped to the domain shape', async () => {
    const single = queryBuilder({ data: sessionRow });
    await expect(
      new SupabaseStudyRepository(clientWith(single.builder)).getSession('u1', 'quiz-1'),
    ).resolves.toEqual(expectedSession);
    expect(single.calls).toContainEqual(['eq', ['quiz_id', 'quiz-1']]);

    const list = queryBuilder({ data: [sessionRow] });
    await expect(
      new SupabaseStudyRepository(clientWith(list.builder)).listSessions('u1'),
    ).resolves.toEqual([expectedSession]);
  });

  it('reads answers saved as a single number before multiple answers were supported', async () => {
    const { builder } = queryBuilder({ data: { ...sessionRow, answers: { q2: 1 } } });
    const session = await new SupabaseStudyRepository(clientWith(builder)).getSession('u1', 'quiz-1');
    expect(session?.answers).toEqual({ q2: [1] });
  });

  it('treats a missing session or an invalid UUID as no session', async () => {
    await expect(
      new SupabaseStudyRepository(clientWith(queryBuilder({ data: null }).builder)).getSession('u1', 'quiz-1'),
    ).resolves.toBeNull();
    await expect(
      new SupabaseStudyRepository(
        clientWith(queryBuilder({ error: { code: '22P02', message: 'invalid input syntax for type uuid' } }).builder),
      ).getSession('u1', 'not-a-uuid'),
    ).resolves.toBeNull();
  });

  it('upserts a session keyed by user and quiz', async () => {
    const upsert = queryBuilder({});
    const repo = new SupabaseStudyRepository(clientWith(upsert.builder));
    const { updatedAt: _updatedAt, ...input } = expectedSession;

    await repo.saveSession('u1', input as Parameters<typeof repo.saveSession>[1]);

    const call = upsert.calls.find(([m]) => m === 'upsert');
    expect(call?.[1][0]).toMatchObject({
      user_id: 'u1',
      quiz_id: 'quiz-1',
      mode: 'test',
      target_filter: 'low_accuracy',
      shuffle_questions: true,
      shuffle_choices: true,
      question_ids: ['q2', 'q1'],
      choices_order: { q1: [2, 1], q2: [3, 1, 2] },
      answers: { q2: [1], q1: [1, 2] },
      current_index: 1,
    });
    expect(call?.[1][1]).toEqual({ onConflict: 'user_id,quiz_id' });
  });

  it('deletes the session for the user and quiz and surfaces errors', async () => {
    const del = queryBuilder({});
    await new SupabaseStudyRepository(clientWith(del.builder)).deleteSession('u1', 'quiz-1');
    expect(del.calls).toContainEqual(['delete', []]);
    expect(del.calls).toContainEqual(['eq', ['user_id', 'u1']]);
    expect(del.calls).toContainEqual(['eq', ['quiz_id', 'quiz-1']]);

    const failing = queryBuilder({ error: { message: 'network down' } });
    await expect(
      new SupabaseStudyRepository(clientWith(failing.builder)).deleteSession('u1', 'quiz-1'),
    ).rejects.toThrow('network down');
  });
});
