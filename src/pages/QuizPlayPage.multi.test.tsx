import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../context/AppContext';
import type { ParsedQuestion } from '../domain/types';
import {
  LocalAuthRepository,
  LocalQuizRepository,
} from '../repositories/localStorageRepositories';
import { LocalStudyRepository } from '../repositories/localStudyRepository';
import { QuizPlayPage } from './QuizPlayPage';

const MULTI: ParsedQuestion = {
  question: '偶数はどれですか？',
  choice1: '二',
  choice2: '三',
  choice3: '四',
  choice4: '五',
  correctAnswers: [1, 3],
  explanation: '二と四が偶数です。',
};
const SINGLE: ParsedQuestion = {
  question: '日本の首都は？',
  choice1: '東京',
  choice2: '大阪',
  choice3: null,
  choice4: null,
  correctAnswers: [1],
  explanation: null,
};

async function setup(questions: ParsedQuestion[] = [MULTI, SINGLE]) {
  const authRepo = new LocalAuthRepository();
  const quizRepo = new LocalQuizRepository();
  const studyRepo = new LocalStudyRepository();
  const user = await authRepo.signUp('multi@example.com', 'password123');
  const quiz = await quizRepo.create(user.id, { title: '複数正解テスト', questions });
  const ue = userEvent.setup();

  const open = async () => {
    const view = render(
      <AppProvider authRepository={authRepo} quizRepository={quizRepo} studyRepository={studyRepo}>
        <MemoryRouter initialEntries={[`/quiz/${quiz.id}`]}>
          <Routes>
            <Route path="/quiz/:quizId" element={<QuizPlayPage />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    await screen.findByRole('heading', { level: 1, name: '複数正解テスト' });
    return view;
  };
  const stats = () => studyRepo.listStats(user.id, quiz.id);
  const session = () => studyRepo.getSession(user.id, quiz.id);

  return { ue, open, quiz, user, studyRepo, stats, session };
}

const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });

describe('Bolt 19: QuizPlayPage with multiple correct answers', () => {
  it('lets the user pick, unpick, and confirm in one-by-one mode, recording only on confirm', async () => {
    const { ue, open, quiz, stats, session } = await setup();
    await open();
    await ue.click(button('スタート'));

    expect(screen.getByText('2つ選んでください')).toBeInTheDocument();
    expect(screen.getByText('0 / 2 選択中')).toBeInTheDocument();
    expect(button('回答する')).toBeDisabled();
    expect(queryButton('次へ')).not.toBeInTheDocument();

    await ue.click(button('二'));
    expect(button('二')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('1 / 2 選択中')).toBeInTheDocument();
    expect(button('回答する')).toBeDisabled();

    // A second press takes the pick back.
    await ue.click(button('二'));
    expect(button('二')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('0 / 2 選択中')).toBeInTheDocument();

    await ue.click(button('四'));
    await ue.click(button('二'));
    expect(button('回答する')).toBeEnabled();
    // Nothing is revealed or recorded before confirming.
    expect(screen.queryByText('正解！')).not.toBeInTheDocument();
    expect(screen.queryByText('二と四が偶数です。')).not.toBeInTheDocument();
    expect(await stats()).toEqual([]);
    expect((await session())?.currentIndex).toBe(0);

    await ue.click(button('回答する'));

    expect(screen.getByText('正解！')).toBeInTheDocument();
    expect(screen.getByText('二と四が偶数です。')).toBeInTheDocument();
    expect(queryButton('回答する')).not.toBeInTheDocument();
    expect(queryButton('スキップ')).not.toBeInTheDocument();
    expect(button('二')).toBeDisabled();
    const q1 = quiz.questions[0].id;
    await waitFor(async () => {
      expect(await stats()).toEqual([
        expect.objectContaining({ questionId: q1, attemptsCount: 1, correctCount: 1, lastIsCorrect: true }),
      ]);
      expect(await session()).toMatchObject({ currentIndex: 1, answers: { [q1]: [1, 3] } });
    });

    // The next question starts with nothing selected and keeps the one-tap behaviour.
    await ue.click(button('次へ'));
    expect(screen.queryByText(/つ選んでください/)).not.toBeInTheDocument();
    expect(queryButton('回答する')).not.toBeInTheDocument();
    await ue.click(button('東京'));
    expect(screen.getByText('正解！')).toBeInTheDocument();
  });

  it('blocks further picks once the required number is selected until one is taken back', async () => {
    const { ue, open } = await setup();
    await open();
    await ue.click(button('スタート'));

    await ue.click(button('二'));
    await ue.click(button('三'));
    expect(button('四')).toBeDisabled();
    expect(button('五')).toBeDisabled();
    expect(button('二')).toBeEnabled();

    await ue.click(button('三'));
    expect(button('四')).toBeEnabled();
    await ue.click(button('四'));
    await ue.click(button('回答する'));
    expect(screen.getByText('正解！')).toBeInTheDocument();
  });

  it('counts a partial match as wrong and shows which choices were picked and correct', async () => {
    const { ue, open, stats } = await setup();
    await open();
    await ue.click(button('スタート'));
    await ue.click(button('二'));
    await ue.click(button('三'));
    await ue.click(button('回答する'));

    expect(screen.getByText('不正解')).toBeInTheDocument();
    expect(button('二').className).toContain('emerald');
    expect(button('四').className).toContain('emerald');
    expect(button('三').className).toContain('rose');
    expect(button('二')).toHaveAttribute('aria-pressed', 'true');
    expect(button('四')).toHaveAttribute('aria-pressed', 'false');
    await waitFor(async () => {
      expect(await stats()).toEqual([expect.objectContaining({ attemptsCount: 1, correctCount: 0 })]);
    });
  });

  it('confirms with "次へ" in test mode without revealing the result', async () => {
    const { ue, open, quiz, stats, session } = await setup();
    await open();
    await ue.click(screen.getByLabelText(/テストモード/));
    await ue.click(button('スタート'));

    expect(screen.getByText('2つ選んでください')).toBeInTheDocument();
    expect(queryButton('回答する')).not.toBeInTheDocument();
    expect(button('次へ')).toBeDisabled();
    await ue.click(button('二'));
    expect(button('次へ')).toBeDisabled();
    await ue.click(button('四'));
    expect(button('次へ')).toBeEnabled();
    expect(await stats()).toEqual([]);

    await ue.click(button('次へ'));
    expect(screen.queryByText('正解！')).not.toBeInTheDocument();
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    const q1 = quiz.questions[0].id;
    await waitFor(async () => {
      expect(await stats()).toEqual([expect.objectContaining({ questionId: q1, correctCount: 1 })]);
      expect(await session()).toMatchObject({ currentIndex: 1, answers: { [q1]: [1, 3] } });
    });

    await ue.click(button('東京'));
    await ue.click(button('結果を見る'));
    expect(await screen.findByText('100%')).toBeInTheDocument();
  });

  it('lists every picked and correct choice in the result and retries only the wrong question', async () => {
    const { ue, open } = await setup();
    await open();
    await ue.click(screen.getByLabelText(/テストモード/));
    await ue.click(button('スタート'));
    await ue.click(button('二'));
    await ue.click(button('五'));
    await ue.click(button('次へ'));
    await ue.click(button('東京'));
    await ue.click(button('結果を見る'));

    expect(await screen.findByText('50%')).toBeInTheDocument();
    const card = screen.getByText(/偶数はどれですか？/).closest('article')!;
    const picked = within(card).getByRole('list', { name: 'あなたの回答' });
    const correct = within(card).getByRole('list', { name: '正解' });
    expect(within(picked).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['二', '五']);
    expect(within(correct).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['二', '四']);

    await ue.click(button('間違えた問題だけ解く'));
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
    expect(screen.getByText('偶数はどれですか？')).toBeInTheDocument();
    expect(screen.getByText('0 / 2 選択中')).toBeInTheDocument();
  });

  it('offers a wrongly answered question for review and drops it once it is answered correctly', async () => {
    const { ue, open, stats } = await setup();
    const first = await open();
    await ue.click(button('スタート'));
    await ue.click(button('二'));
    await ue.click(button('三'));
    await ue.click(button('回答する'));
    await waitFor(async () => expect(await stats()).toHaveLength(1));
    first.unmount();

    const second = await open();
    await ue.click(screen.getByRole('radio', { name: /直近で間違えた問題/ }));
    await ue.click(button('スタート'));
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
    expect(screen.getByText('偶数はどれですか？')).toBeInTheDocument();
    await ue.click(button('二'));
    await ue.click(button('四'));
    await ue.click(button('回答する'));
    await waitFor(async () => {
      expect(await stats()).toEqual([
        expect.objectContaining({ attemptsCount: 2, correctCount: 1, lastIsCorrect: true }),
      ]);
    });
    second.unmount();

    await open();
    expect(screen.getByRole('radio', { name: /直近で間違えた問題/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /正答率60%以下の問題/ })).toBeEnabled();
  });

  it('records a skip as wrong, discards the picks, and reveals all correct choices', async () => {
    const { ue, open, stats, session } = await setup();
    await open();
    await ue.click(button('スタート'));
    await ue.click(button('二'));
    await ue.click(button('四'));
    await ue.click(button('スキップ'));

    expect(screen.getByText('スキップしました（不正解として記録）')).toBeInTheDocument();
    expect(button('二').className).toContain('emerald');
    expect(button('四').className).toContain('emerald');
    expect(button('二')).toHaveAttribute('aria-pressed', 'false');
    await waitFor(async () => {
      expect(await stats()).toEqual([expect.objectContaining({ attemptsCount: 1, correctCount: 0 })]);
      expect(await session()).toMatchObject({ currentIndex: 1, answers: {} });
    });
  });

  it('grades correctly and resumes with the earlier picks when choices are shuffled', async () => {
    const { ue, open, session } = await setup();
    const first = await open();
    await ue.click(screen.getByLabelText('選択肢順をシャッフル'));
    await ue.click(button('スタート'));
    await ue.click(button('四'));
    await ue.click(button('二'));
    await ue.click(button('回答する'));
    expect(screen.getByText('正解！')).toBeInTheDocument();
    await waitFor(async () => expect((await session())?.currentIndex).toBe(1));
    first.unmount();

    await open();
    await ue.click(button('続きから再開する'));
    expect(screen.getByText('日本の首都は？')).toBeInTheDocument();
    await ue.click(button('大阪'));
    await ue.click(button('結果を見る'));

    expect(await screen.findByText('50%')).toBeInTheDocument();
    const card = screen.getByText(/偶数はどれですか？/).closest('article')!;
    const picked = within(card).getByRole('list', { name: 'あなたの回答' });
    expect(within(picked).getAllByRole('listitem').map((li) => li.textContent).sort()).toEqual(['二', '四'].sort());
  });

  it('resumes a session saved with single-number answers before multiple answers existed', async () => {
    const { ue, open, quiz, user } = await setup([SINGLE, MULTI]);
    const [q1, q2] = quiz.questions.map((q) => q.id);
    localStorage.setItem(
      'csv_quiz_studio_quiz_sessions',
      JSON.stringify([
        {
          userId: user.id,
          quizId: quiz.id,
          mode: 'one_by_one',
          targetFilter: 'all',
          shuffleQuestions: false,
          shuffleChoices: false,
          questionIds: [q1, q2],
          choicesOrder: { [q1]: [1, 2], [q2]: [1, 2, 3, 4] },
          answers: { [q1]: 1 },
          currentIndex: 1,
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ]),
    );
    await open();
    await ue.click(button('続きから再開する'));
    await ue.click(button('二'));
    await ue.click(button('四'));
    await ue.click(button('回答する'));
    await ue.click(button('結果を見る'));
    expect(await screen.findByText('100%')).toBeInTheDocument();
  });

  describe('auto-scroll', () => {
    const original = Element.prototype.scrollIntoView;
    const scrolled: Element[] = [];
    beforeEach(() => {
      scrolled.length = 0;
      Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
        scrolled.push(this);
      });
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = original;
    });

    it('scrolls to the next button only after the answer is confirmed', async () => {
      const { ue, open } = await setup();
      await open();
      await ue.click(button('スタート'));
      await ue.click(button('二'));
      await ue.click(button('四'));
      expect(scrolled).toEqual([]);

      await ue.click(button('回答する'));
      expect(scrolled).toEqual([button('次へ')]);
    });

    it('does not scroll while picking in test mode', async () => {
      const { ue, open } = await setup();
      await open();
      await ue.click(screen.getByLabelText(/テストモード/));
      await ue.click(button('スタート'));
      await ue.click(button('二'));
      await ue.click(button('四'));
      await ue.click(button('次へ'));
      expect(scrolled).toEqual([]);
    });
  });
});
