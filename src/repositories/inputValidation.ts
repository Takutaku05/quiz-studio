import type { CreateQuizInput } from './types';

// Input checks shared by the Supabase and localStorage repositories.

/** Trims and lowercases an email. Does not check the format. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Throws a Japanese message when the input is invalid; otherwise returns the normalized email. */
export function validateSignUpInput(email: string, password: string): string {
  const normalizedEmail = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('有効なメールアドレスを入力してください。');
  }
  if (password.length < 6) {
    throw new Error('パスワードは6文字以上で入力してください。');
  }
  return normalizedEmail;
}

/** Throws a Japanese message when the input is invalid; otherwise returns the trimmed title. */
export function validateQuizInput(input: CreateQuizInput): string {
  const title = input.title.trim();
  if (!title) {
    throw new Error('問題集タイトルを入力してください。');
  }
  if (input.questions.length === 0) {
    throw new Error('問題が1問も含まれていません。');
  }
  return title;
}
