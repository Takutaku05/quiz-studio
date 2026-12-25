import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { QuizSession } from '../domain/types';
import { describeSessionProgress, ResumeSessionCard } from './ResumeSessionCard';

function buildSession(overrides: Partial<QuizSession> = {}): QuizSession {
  return {
    quizId: 'quiz-1',
    mode: 'one_by_one',
    targetFilter: 'all',
    shuffleQuestions: false,
    shuffleChoices: false,
    questionIds: ['q1', 'q2', 'q3'],
    choicesOrder: { q1: [1, 2], q2: [1, 2], q3: [1, 2] },
    answers: {},
    currentIndex: 1,
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

describe('describeSessionProgress', () => {
  it('shows the next question number and the mode', () => {
    expect(describeSessionProgress(buildSession())).toBe('2 / 3 問目から・一問一答モード');
    expect(describeSessionProgress(buildSession({ mode: 'test', currentIndex: 0 }))).toBe(
      '1 / 3 問目から・テストモード',
    );
  });

  it('puts the review target first unless it is every question', () => {
    expect(describeSessionProgress(buildSession({ targetFilter: 'low_accuracy' }))).toBe(
      '正答率60%以下の問題・2 / 3 問目から・一問一答モード',
    );
    expect(describeSessionProgress(buildSession({ targetFilter: 'retry_wrong' }))).toBe(
      '間違えた問題の再挑戦・2 / 3 問目から・一問一答モード',
    );
  });

  it('never goes past the last question when every answer is already saved', () => {
    expect(describeSessionProgress(buildSession({ currentIndex: 3 }))).toBe(
      '3 / 3 問目から・一問一答モード',
    );
  });
});

describe('ResumeSessionCard', () => {
  it('shows the progress and resumes on click', async () => {
    const onResume = vi.fn();
    render(<ResumeSessionCard session={buildSession()} onResume={onResume} />);
    expect(screen.getByText('中断中のセッションがあります')).toBeInTheDocument();
    expect(screen.getByText('2 / 3 問目から・一問一答モード')).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: '続きから再開する' }));
    expect(onResume).toHaveBeenCalledTimes(1);
  });
});
