import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTestRepositories } from '../test/repositories';
import { useQuizDeletion } from './useQuizDeletion';

function renderDeletion(deleteQuiz: () => Promise<boolean>, userId: string | undefined = 'u1') {
  const { quizRepository } = createTestRepositories();
  const deleteSpy = vi.spyOn(quizRepository, 'delete').mockImplementation(deleteQuiz);
  const onDeleted = vi.fn(async () => {});
  const onErrorChange = vi.fn();
  const { result } = renderHook(() =>
    useQuizDeletion({ userId, quizRepository, onDeleted, onErrorChange }),
  );
  return { result, deleteSpy, onDeleted, onErrorChange };
}

describe('useQuizDeletion', () => {
  it('asks for confirmation about one quiz at a time, and can be cancelled', () => {
    const { result, deleteSpy } = renderDeletion(async () => true);
    expect(result.current.confirmingQuizId).toBeNull();

    act(() => result.current.requestDelete('q1'));
    act(() => result.current.requestDelete('q2'));
    expect(result.current.confirmingQuizId).toBe('q2');

    act(() => result.current.cancelDelete());
    expect(result.current.confirmingQuizId).toBeNull();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('deletes the quiz of the user, then ends the confirmation and reports it', async () => {
    const { result, deleteSpy, onDeleted, onErrorChange } = renderDeletion(async () => true);
    act(() => result.current.requestDelete('q1'));

    await act(() => result.current.confirmDelete('q1'));

    expect(deleteSpy).toHaveBeenCalledWith('q1', 'u1');
    expect(result.current.confirmingQuizId).toBeNull();
    expect(result.current.deleting).toBe(false);
    expect(onDeleted).toHaveBeenCalledTimes(1);
    // The previous failure is cleared as soon as the deletion starts.
    expect(onErrorChange.mock.calls).toEqual([[null]]);
  });

  it('keeps the confirmation and reports the failure when the quiz cannot be deleted', async () => {
    const { result, onDeleted, onErrorChange } = renderDeletion(async () => {
      throw new Error('Failed to fetch');
    });
    act(() => result.current.requestDelete('q1'));

    await act(() => result.current.confirmDelete('q1'));

    expect(result.current.confirmingQuizId).toBe('q1');
    expect(result.current.deleting).toBe(false);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onErrorChange).toHaveBeenLastCalledWith(
      '問題集を削除できませんでした。通信環境を確認して、もう一度お試しください。',
    );
  });

  it('ignores further confirmations while a deletion is in progress', async () => {
    let finishDeleting = (_deleted: boolean) => {};
    const { result, deleteSpy } = renderDeletion(
      () =>
        new Promise((resolve) => {
          finishDeleting = resolve;
        }),
    );
    act(() => {
      void result.current.confirmDelete('q1');
    });
    expect(result.current.deleting).toBe(true);

    await act(() => result.current.confirmDelete('q1'));
    expect(deleteSpy).toHaveBeenCalledTimes(1);

    await act(async () => finishDeleting(true));
    expect(result.current.deleting).toBe(false);
  });
});
