import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LocalAuthRepository,
  LocalQuizRepository,
} from './localStorageRepositories';

describe('Bolt 03: localStorageRepositories', () => {
  let authRepo: LocalAuthRepository;
  let quizRepo: LocalQuizRepository;

  beforeEach(() => {
    localStorage.clear();
    authRepo = new LocalAuthRepository();
    quizRepo = new LocalQuizRepository();
  });

  describe('LocalAuthRepository', () => {
    it('signs up, maintains session, signs out, and signs back in', async () => {
      expect(await authRepo.getCurrentUser()).toBeNull();

      const created = await authRepo.signUp('User@Example.com', 'secret123');
      expect(created.email).toBe('user@example.com');
      expect((await authRepo.getCurrentUser())?.id).toBe(created.id);

      await authRepo.signOut();
      expect(await authRepo.getCurrentUser()).toBeNull();

      const loggedIn = await authRepo.signIn('user@example.com', 'secret123');
      expect(loggedIn.id).toBe(created.id);
    });

    it('rejects invalid email, short password, duplicate email, and wrong credentials', async () => {
      await expect(authRepo.signUp('not-an-email', 'secret123')).rejects.toThrow();
      await expect(authRepo.signUp('a@example.com', '12345')).rejects.toThrow();

      await authRepo.signUp('a@example.com', 'secret123');
      await expect(authRepo.signUp('A@example.com', 'another123')).rejects.toThrow();

      await authRepo.signOut();
      await expect(authRepo.signIn('a@example.com', 'wrongpass')).rejects.toThrow();
      await expect(authRepo.signIn('nobody@example.com', 'secret123')).rejects.toThrow();
    });

    it('rejects Google login in localStorage mode and notifies auth state listeners', async () => {
      await expect(authRepo.signInWithGoogle()).rejects.toThrow(
        'GoogleログインはSupabase連携時のみ利用できます。',
      );

      const listener = vi.fn();
      const unsubscribe = authRepo.onAuthStateChange(listener);

      const user = await authRepo.signUp('listener@example.com', 'secret123');
      expect(listener).toHaveBeenLastCalledWith(user);

      await authRepo.signOut();
      expect(listener).toHaveBeenLastCalledWith(null);

      unsubscribe();
      await authRepo.signIn('listener@example.com', 'secret123');
      expect(listener).toHaveBeenCalledTimes(2);
    });

    it('reports passkey methods as unavailable in localStorage mode', async () => {
      expect(authRepo.isPasskeySupported()).toBe(false);
      await expect(authRepo.signInWithPasskey()).rejects.toThrow(
        'パスキー認証はSupabase連携時のみ利用できます。',
      );
      await expect(authRepo.registerPasskey()).rejects.toThrow(
        'パスキー認証はSupabase連携時のみ利用できます。',
      );
      await expect(authRepo.listPasskeys()).rejects.toThrow(
        'パスキー認証はSupabase連携時のみ利用できます。',
      );
      await expect(authRepo.updatePasskeyName('id', 'name')).rejects.toThrow(
        'パスキー認証はSupabase連携時のみ利用できます。',
      );
      await expect(authRepo.deletePasskey('id')).rejects.toThrow(
        'パスキー認証はSupabase連携時のみ利用できます。',
      );
    });
  });

  describe('LocalQuizRepository & User Isolation', () => {
    it('creates, lists, fetches, and deletes quizzes strictly isolated per user', async () => {
      const userA = await authRepo.signUp('a@example.com', 'password123');
      const userB = await authRepo.signUp('b@example.com', 'password123');

      const quizA = await quizRepo.create(userA.id, {
        title: 'AWS 基礎',
        questions: [
          {
            question: 'S3とは？',
            choice1: 'オブジェクトストレージ',
            choice2: 'リレーショナルDB',
            choice3: null,
            choice4: null,
            answer: 1,
            explanation: 'Simple Storage Serviceです。',
          },
        ],
      });

      const quizB = await quizRepo.create(userB.id, {
        title: '基本情報',
        questions: [
          {
            question: 'CPUの略は？',
            choice1: 'Central Processing Unit',
            choice2: 'Control Power Unit',
            choice3: null,
            choice4: null,
            answer: 1,
            explanation: null,
          },
        ],
      });

      // User A sees only Quiz A
      const listA = await quizRepo.listSummariesByUser(userA.id);
      expect(listA).toEqual([
        {
          id: quizA.id,
          userId: userA.id,
          title: quizA.title,
          createdAt: quizA.createdAt,
          questionCount: quizA.questions.length,
        },
      ]);
      expect(listA[0]).not.toHaveProperty('questions');

      // User B cannot fetch or delete Quiz A
      expect(await quizRepo.getById(quizA.id, userB.id)).toBeNull();
      expect(await quizRepo.delete(quizA.id, userB.id)).toBe(false);
      expect(await quizRepo.getById(quizA.id, userA.id)).not.toBeNull();

      // Owner User A can delete Quiz A, while Quiz B remains untouched
      expect(await quizRepo.delete(quizA.id, userA.id)).toBe(true);
      expect(await quizRepo.listSummariesByUser(userA.id)).toEqual([]);
      expect(await quizRepo.listSummariesByUser(userB.id)).toHaveLength(1);
      expect(await quizRepo.getById(quizB.id, userB.id)).not.toBeNull();
    });

    it('rejects creating a quiz with blank title or no questions', async () => {
      const user = await authRepo.signUp('c@example.com', 'password123');
      await expect(
        quizRepo.create(user.id, { title: '   ', questions: [] }),
      ).rejects.toThrow();
    });
  });

  describe('LocalQuizRepository Sharing & Copy Import', () => {
    it('enables sharing, fetches summary, imports an independent copy, and prevents duplicates', async () => {
      const owner = await authRepo.signUp('owner@example.com', 'password123');
      const recipient = await authRepo.signUp('recipient@example.com', 'password123');

      const ownerQuiz = await quizRepo.create(owner.id, {
        title: '英単語テスト',
        questions: [
          {
            question: 'apple の意味は？',
            choice1: 'りんご',
            choice2: 'みかん',
            choice3: null,
            choice4: null,
            answer: 1,
            explanation: 'Apple はりんごです。',
          },
        ],
      });

      expect(await quizRepo.getShare(ownerQuiz.id, owner.id)).toBeNull();
      await expect(quizRepo.enableShare(ownerQuiz.id, recipient.id)).rejects.toThrow(
        '問題集が見つかりません',
      );

      const share = await quizRepo.enableShare(ownerQuiz.id, owner.id);
      expect(share.isActive).toBe(true);
      expect(share.token).toBeTruthy();

      expect(await quizRepo.getSharedQuizSummary(share.token)).toEqual({
        title: '英単語テスト',
        questionCount: 1,
      });

      // Owner opening own share returns own_quiz without duplicating
      const ownResult = await quizRepo.importByShareToken(share.token, owner.id);
      expect(ownResult).toEqual({
        quizId: ownerQuiz.id,
        title: '英単語テスト',
        questionCount: 1,
        status: 'own_quiz',
      });
      expect(await quizRepo.listSummariesByUser(owner.id)).toHaveLength(1);

      // Recipient imports as a separate copy
      const imported = await quizRepo.importByShareToken(share.token, recipient.id);
      expect(imported.status).toBe('imported');
      expect(imported.quizId).not.toBe(ownerQuiz.id);
      expect(imported.title).toBe('英単語テスト');
      expect(imported.questionCount).toBe(1);

      // Re-importing the same link returns already_imported without creating a second copy
      const secondImport = await quizRepo.importByShareToken(share.token, recipient.id);
      expect(secondImport).toEqual({
        quizId: imported.quizId,
        title: '英単語テスト',
        questionCount: 1,
        status: 'already_imported',
      });
      expect(await quizRepo.listSummariesByUser(recipient.id)).toHaveLength(1);

      // Deleting the original quiz leaves the recipient's copy intact
      expect(await quizRepo.delete(ownerQuiz.id, owner.id)).toBe(true);
      const recipientQuiz = await quizRepo.getById(imported.quizId, recipient.id);
      expect(recipientQuiz).not.toBeNull();
      expect(recipientQuiz?.questions[0].question).toBe('apple の意味は？');
      expect(await quizRepo.getSharedQuizSummary(share.token)).toBeNull();
    });

    it('supports disabling, resuming, regenerating share links, and re-importing after recipient delete', async () => {
      const owner = await authRepo.signUp('owner2@example.com', 'password123');
      const recipient = await authRepo.signUp('recipient2@example.com', 'password123');

      const ownerQuiz = await quizRepo.create(owner.id, {
        title: '数学小テスト',
        questions: [
          {
            question: '2+3は？',
            choice1: '5',
            choice2: '6',
            choice3: null,
            choice4: null,
            answer: 1,
            explanation: null,
          },
        ],
      });

      const firstShare = await quizRepo.enableShare(ownerQuiz.id, owner.id);
      const disabled = await quizRepo.disableShare(ownerQuiz.id, owner.id);
      expect(disabled.isActive).toBe(false);
      expect(await quizRepo.getSharedQuizSummary(firstShare.token)).toBeNull();
      await expect(quizRepo.importByShareToken(firstShare.token, recipient.id)).rejects.toThrow(
        '共有が停止されています',
      );

      // Resuming preserves the existing token
      const resumed = await quizRepo.enableShare(ownerQuiz.id, owner.id);
      expect(resumed.token).toBe(firstShare.token);
      expect(resumed.isActive).toBe(true);

      // Regenerating rotates token and invalidates the old token
      const regenerated = await quizRepo.regenerateShare(ownerQuiz.id, owner.id);
      expect(regenerated.token).not.toBe(firstShare.token);
      expect(await quizRepo.getSharedQuizSummary(firstShare.token)).toBeNull();
      expect(await quizRepo.getSharedQuizSummary(regenerated.token)).toEqual({
        title: '数学小テスト',
        questionCount: 1,
      });

      // Recipient imports, deletes their copy, and can re-import from the share link
      const firstImport = await quizRepo.importByShareToken(regenerated.token, recipient.id);
      expect(firstImport.status).toBe('imported');
      await quizRepo.delete(firstImport.quizId, recipient.id);

      const reImported = await quizRepo.importByShareToken(regenerated.token, recipient.id);
      expect(reImported.status).toBe('imported');
      expect(reImported.quizId).not.toBe(firstImport.quizId);
    });
  });
});
