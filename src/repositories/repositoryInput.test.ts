import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { buildQuestion } from '../test/fixtures';
import { LocalAuthRepository, LocalQuizRepository } from './localStorageRepositories';
import { SupabaseAuthRepository } from './supabaseAuthRepository';
import { SupabaseQuizRepository } from './supabaseQuizRepository';
import type { AuthRepository, QuizRepository } from './types';

const INVALID_EMAIL = '有効なメールアドレスを入力してください。';
const SHORT_PASSWORD = 'パスワードは6文字以上で入力してください。';
const WRONG_CREDENTIALS = 'メールアドレスまたはパスワードが正しくありません。';
const BLANK_TITLE = '問題集タイトルを入力してください。';
const NO_QUESTIONS = '問題が1問も含まれていません。';

interface Version {
  auth: AuthRepository;
  quiz: QuizRepository;
  /** 登録として保存・送信されたメールアドレスとパスワード */
  savedAccounts: () => Array<{ email: string; password: string }>;
  /** 保存・送信された問題集のタイトル */
  savedTitles: () => string[];
}

function localVersion(): Version {
  const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? '[]');
  return {
    auth: new LocalAuthRepository(),
    quiz: new LocalQuizRepository(),
    savedAccounts: () =>
      read('csv_quiz_studio_users').map(({ email, password }: Record<string, string>) => ({
        email,
        password,
      })),
    savedTitles: () => read('csv_quiz_studio_quizzes').map((q: { title: string }) => q.title),
  };
}

function supabaseVersion(): Version {
  const signUp = vi.fn(async ({ email }: { email: string; password: string }) => ({
    data: { user: { id: 'u1', email, created_at: '2026-01-01T00:00:00Z' }, session: {} },
    error: null,
  }));
  const signInWithPassword = async (input: { email: string; password: string }) => {
    const found = signUp.mock.calls.some(
      ([saved]) => saved.email === input.email && saved.password === input.password,
    );
    return found
      ? {
          data: { user: { id: 'u1', email: input.email, created_at: '2026-01-01T00:00:00Z' } },
          error: null,
        }
      : { data: { user: null }, error: { message: 'Invalid login credentials' } };
  };
  const rpc = vi.fn(async (_name: string, _params: { p_title: string }) => ({
    data: 'q1',
    error: null,
  }));
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => ({
      data: { id: 'q1', user_id: 'u1', title: 'T', created_at: '', questions: [] },
      error: null,
    }),
  };
  const client = {
    auth: { signUp, signInWithPassword },
    from: () => builder,
    rpc,
  } as unknown as SupabaseClient;
  return {
    auth: new SupabaseAuthRepository(client),
    quiz: new SupabaseQuizRepository(client),
    savedAccounts: () =>
      signUp.mock.calls.map(([{ email, password }]) => ({ email, password })),
    savedTitles: () => rpc.mock.calls.map(([, params]) => params.p_title),
  };
}

// 入力チェックは 2 つの版で同じ結果になる必要がある。片方だけを変えると、ここで失敗する。
describe.each([
  ['localStorage', localVersion],
  ['Supabase', supabaseVersion],
])('input checks in the %s version', (_name, createVersion) => {
  it.each([
    ['an empty email', '', 'secret1', INVALID_EMAIL],
    ['an email without @', 'not-an-email', 'secret1', INVALID_EMAIL],
    ['an email without a dot in the domain', 'a@example', 'secret1', INVALID_EMAIL],
    ['an email with a space inside', 'a b@example.com', 'secret1', INVALID_EMAIL],
    ['an email with two @', 'a@b@example.com', 'secret1', INVALID_EMAIL],
    ['a 5-character password', 'a@example.com', '12345', SHORT_PASSWORD],
    ['both invalid (the email is checked first)', 'bad', '12345', INVALID_EMAIL],
  ])('signUp rejects %s and saves nothing', async (_case, email, password, message) => {
    const { auth, savedAccounts } = createVersion();
    await expect(auth.signUp(email, password)).rejects.toThrow(new Error(message));
    expect(savedAccounts()).toEqual([]);
  });

  it.each([
    ['a 6-character password', 'a@example.com', '123456', 'a@example.com'],
    ['surrounding spaces and upper case in the email', ' \t A@Example.COM　', 'secret1', 'a@example.com'],
    ['a password of spaces, kept as typed', 'a@example.com', '      ', 'a@example.com'],
    ['upper case and spaces in the password, kept as typed', 'a@example.com', ' Secret ', 'a@example.com'],
  ])('signUp accepts %s', async (_case, email, password, savedEmail) => {
    const { auth, savedAccounts } = createVersion();
    await expect(auth.signUp(email, password)).resolves.toMatchObject({ email: savedEmail });
    expect(savedAccounts()).toEqual([{ email: savedEmail, password }]);
  });

  it('signIn normalizes the email but not the password', async () => {
    const { auth } = createVersion();
    await auth.signUp('a@example.com', 'Secret1');
    await expect(auth.signIn(' A@Example.COM　', 'Secret1')).resolves.toMatchObject({
      email: 'a@example.com',
    });
    await expect(auth.signIn('a@example.com', 'secret1')).rejects.toThrow(
      new Error(WRONG_CREDENTIALS),
    );
  });

  it('signIn does not check the format, and reports wrong credentials instead', async () => {
    const { auth } = createVersion();
    await expect(auth.signIn('not-an-email', '1')).rejects.toThrow(new Error(WRONG_CREDENTIALS));
  });

  it.each([
    ['an empty title', '', [buildQuestion()], BLANK_TITLE],
    ['a title of spaces', ' 　\n', [buildQuestion()], BLANK_TITLE],
    ['no questions', '地理', [], NO_QUESTIONS],
    ['both invalid (the title is checked first)', ' ', [], BLANK_TITLE],
  ])('create rejects %s and saves nothing', async (_case, title, questions, message) => {
    const { quiz, savedTitles } = createVersion();
    await expect(quiz.create('u1', { title, questions })).rejects.toThrow(new Error(message));
    expect(savedTitles()).toEqual([]);
  });

  it('create trims the title but keeps its case and inner spaces', async () => {
    const { quiz, savedTitles } = createVersion();
    await quiz.create('u1', { title: '　 AWS  Basics \n', questions: [buildQuestion()] });
    expect(savedTitles()).toEqual(['AWS  Basics']);
  });
});
