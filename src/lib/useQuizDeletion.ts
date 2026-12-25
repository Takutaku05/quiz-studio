import { useState } from 'react';
import type { QuizRepository } from '../repositories/types';

interface UseQuizDeletionOptions {
  userId: string | undefined;
  quizRepository: QuizRepository;
  onDeleted: () => Promise<void>;
  /** 削除を始めたときに `null`、失敗したときにエラー文言を渡す。 */
  onErrorChange: (message: string | null) => void;
}

/** 問題集の削除と、その前の確認の状態を扱う。確認中の問題集は、画面全体で 1 件だけ。 */
export function useQuizDeletion({
  userId,
  quizRepository,
  onDeleted,
  onErrorChange,
}: UseQuizDeletionOptions) {
  const [confirmingQuizId, setConfirmingQuizId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async (quizId: string) => {
    if (!userId || deleting) return;
    setDeleting(true);
    onErrorChange(null);
    try {
      await quizRepository.delete(quizId, userId);
    } catch {
      onErrorChange('問題集を削除できませんでした。通信環境を確認して、もう一度お試しください。');
      return;
    } finally {
      setDeleting(false);
    }
    setConfirmingQuizId(null);
    await onDeleted();
  };

  return {
    confirmingQuizId,
    deleting,
    requestDelete: (quizId: string) => setConfirmingQuizId(quizId),
    cancelDelete: () => setConfirmingQuizId(null),
    confirmDelete,
  };
}
