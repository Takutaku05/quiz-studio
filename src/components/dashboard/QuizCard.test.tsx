import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithApp } from '../../test/renderWithApp';
import { QuizCard } from './QuizCard';

async function renderCard(props: { isConfirmingDelete?: boolean; deleting?: boolean } = {}) {
  const handlers = {
    onShare: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onCancelDelete: vi.fn(),
  };
  renderWithApp(
    <QuizCard
      quiz={{
        id: 'q1',
        userId: 'u1',
        title: '地理',
        createdAt: '2026-01-02T12:00:00Z',
        questionCount: 3,
      }}
      session={null}
      weakSummary={{ quizId: 'q1', answeredCount: 3, weakCount: 2 }}
      isConfirmingDelete={false}
      deleting={false}
      {...handlers}
      {...props}
    />,
  );
  await screen.findByRole('heading', { name: '地理' });
  return handlers;
}

describe('QuizCard', () => {
  it('shows the quiz with its study status and a link to play it', async () => {
    await renderCard();

    expect(screen.getByText('3問')).toBeInTheDocument();
    expect(screen.getByText('作成日: 2026/1/2')).toBeInTheDocument();
    expect(screen.getByText('苦手（正答率60%以下）: 2問')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'プレイ' })).toHaveAttribute('href', '/quiz/q1');
    expect(screen.getByRole('link', { name: '編集' })).toHaveAttribute('href', '/quiz/q1/edit');
  });

  it('offers sharing and deleting', async () => {
    const user = userEvent.setup();
    const handlers = await renderCard();

    await user.click(screen.getByRole('button', { name: '共有' }));
    expect(handlers.onShare).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: '削除' }));
    expect(handlers.onRequestDelete).toHaveBeenCalledTimes(1);
    expect(handlers.onConfirmDelete).not.toHaveBeenCalled();
  });

  it('replaces them with a confirmation before deleting', async () => {
    const user = userEvent.setup();
    const handlers = await renderCard({ isConfirmingDelete: true });
    expect(screen.queryByRole('button', { name: '共有' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '編集' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '戻る' }));
    expect(handlers.onCancelDelete).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: '削除を確定' }));
    expect(handlers.onConfirmDelete).toHaveBeenCalledTimes(1);
  });

  it('keeps the confirm button focusable while deleting', async () => {
    await renderCard({ isConfirmingDelete: true, deleting: true });

    const button = screen.getByRole('button', { name: '削除中...' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    expect(button).toHaveFocus();
  });
});
