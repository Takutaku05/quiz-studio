import { describe, expect, it } from 'vitest';
import { buildQuestion } from '../test/fixtures';
import { normalizeEmail, validateQuizInput, validateSignUpInput } from './inputValidation';

// 2 つの版がこの関数を使い、同じ結果になることは repositoryInput.test.ts で確かめる。

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  A@Example.COM　')).toBe('a@example.com');
  });

  it('does not check the format, so that sign-in can report wrong credentials instead', () => {
    expect(normalizeEmail(' Not-An-Email ')).toBe('not-an-email');
  });
});

describe('validateSignUpInput', () => {
  it('returns the normalized email', () => {
    expect(validateSignUpInput(' A@Example.com ', '123456')).toBe('a@example.com');
  });

  it.each(['', '   ', 'a', 'a@', '@example.com', 'a@example', 'a@example.', 'a b@example.com', 'a@b@c.com'])(
    'rejects the email "%s"',
    (email) => {
      expect(() => validateSignUpInput(email, '123456')).toThrow(
        '有効なメールアドレスを入力してください。',
      );
    },
  );

  it('requires 6 characters without trimming the password', () => {
    expect(() => validateSignUpInput('a@example.com', '12345')).toThrow(
      'パスワードは6文字以上で入力してください。',
    );
    expect(() => validateSignUpInput('a@example.com', '      ')).not.toThrow();
  });

  it('reports the email first when both are invalid', () => {
    expect(() => validateSignUpInput('bad', '')).toThrow('有効なメールアドレスを入力してください。');
  });
});

describe('validateQuizInput', () => {
  const questions = [buildQuestion()];

  it('returns the trimmed title', () => {
    expect(validateQuizInput({ title: ' 　AWS  Basics\n', questions })).toBe('AWS  Basics');
  });

  it.each(['', ' 　\n'])('rejects the blank title %j', (title) => {
    expect(() => validateQuizInput({ title, questions })).toThrow(
      '問題集タイトルを入力してください。',
    );
  });

  it('rejects a quiz without questions', () => {
    expect(() => validateQuizInput({ title: '地理', questions: [] })).toThrow(
      '問題が1問も含まれていません。',
    );
  });

  it('reports the title first when both are invalid', () => {
    expect(() => validateQuizInput({ title: ' ', questions: [] })).toThrow(
      '問題集タイトルを入力してください。',
    );
  });
});
