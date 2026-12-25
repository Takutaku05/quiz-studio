import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ImportSharedQuizStatus } from '../../domain/types';
import { renderWithApp } from '../../test/renderWithApp';
import { ActionErrorNotice, ImportNotice } from './DashboardNotices';

describe('ActionErrorNotice', () => {
  it('announces the message and can be closed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ActionErrorNotice message="削除できませんでした。" onClose={onClose} />);

    expect(screen.getByRole('alert')).toHaveTextContent('削除できませんでした。');
    await user.click(screen.getByRole('button', { name: 'エラー通知を閉じる' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ImportNotice', () => {
  it.each<{ status: ImportSharedQuizStatus; message: string; link: string }>([
    {
      status: 'imported',
      message: '「地理」（3問）をマイ問題集にインポートしました。',
      link: '今すぐプレイ',
    },
    {
      status: 'already_imported',
      message: '「地理」はすでにマイ問題集にインポート済みです。',
      link: '問題集を開く',
    },
    {
      status: 'own_quiz',
      message: '「地理」はあなたが作成した問題集です。',
      link: '問題集を開く',
    },
  ])('explains the result ($status) and links to the quiz', async ({ status, message, link }) => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithApp(
      <ImportNotice
        result={{ quizId: 'q1', title: '地理', questionCount: 3, status }}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', '/quiz/q1');
    await user.click(screen.getByRole('button', { name: '通知を閉じる' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
