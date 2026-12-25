import { act } from '@testing-library/react';
import type { Quiz, User } from '../domain/types';
import { LocalAuthRepository, LocalQuizRepository } from '../repositories/localStorageRepositories';
import { LocalStudyRepository } from '../repositories/localStudyRepository';
import type { CreateQuizInput } from '../repositories/types';
import { buildQuestion } from './fixtures';

export const TEST_PASSWORD = 'password123';

export interface TestRepositories {
  authRepository: LocalAuthRepository;
  quizRepository: LocalQuizRepository;
  studyRepository: LocalStudyRepository;
}

/**
 * localStorage 版のリポジトリをまとめて作る。localStorage は setup.ts がテストごとに空にする。
 * 失敗を再現するときは、返ってきたリポジトリに `vi.spyOn` するか、継承したクラスを渡す。
 */
export function createTestRepositories(
  overrides: Partial<TestRepositories> = {},
): TestRepositories {
  return {
    authRepository: new LocalAuthRepository(),
    quizRepository: new LocalQuizRepository(),
    studyRepository: new LocalStudyRepository(),
    ...overrides,
  };
}

/** ユーザーを登録し、ログイン中にする。続けて呼ぶと、最後に登録したユーザーに切り替わる。 */
export function signUpUser(
  { authRepository }: Pick<TestRepositories, 'authRepository'>,
  email = 'learner@example.com',
): Promise<User> {
  return authRepository.signUp(email, TEST_PASSWORD);
}

export function seedQuiz(
  { quizRepository }: Pick<TestRepositories, 'quizRepository'>,
  userId: string,
  { title = 'テスト問題集', questions = [buildQuestion()] }: Partial<CreateQuizInput> = {},
): Promise<Quiz> {
  return quizRepository.create(userId, { title, questions });
}

/**
 * 認証状態の変化を、テストの好きなタイミングで通知できる認証リポジトリ。
 * Supabase と同じく、ログイン中なら購読した直後に一度通知し、通知のたびに別の User オブジェクトを渡す。
 * 認証状態はコンストラクタと `emit` だけで決まり、`signIn` や `signOut` を呼んでも変わらない。
 * ログイン操作そのものを確かめるときは `LocalAuthRepository` を使う。
 */
export class EmittingAuthRepository extends LocalAuthRepository {
  private readonly callbacks = new Set<(user: User | null) => void>();

  constructor(private readonly currentUser: User | null = null) {
    super();
  }

  override async getCurrentUser(): Promise<User | null> {
    return this.currentUser;
  }

  override onAuthStateChange(callback: (user: User | null) => void): () => void {
    this.callbacks.add(callback);
    if (this.currentUser) callback({ ...this.currentUser });
    return () => {
      this.callbacks.delete(callback);
    };
  }

  emit(user: User | null): void {
    act(() => {
      for (const callback of this.callbacks) {
        callback(user ? { ...user } : null);
      }
    });
  }
}
