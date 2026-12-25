import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Quiz } from '../domain/types';
import { buildQuestion } from '../test/fixtures';
import { renderWithApp } from '../test/renderWithApp';
import {
  createTestRepositories,
  seedQuiz,
  signUpUser,
  type TestRepositories,
} from '../test/repositories';
import { QuizPlayPage } from './QuizPlayPage';

async function createFixture() {
  const repositories = createTestRepositories();
  const owner = await signUpUser(repositories);
  const first = await seedQuiz(repositories, owner.id, {
    title: '1つ目の問題集',
    questions: [
      buildQuestion({ question: '日本の首都は？', choice1: '東京', choice2: '大阪' }),
      buildQuestion({ question: 'フランスの首都は？', choice1: 'パリ', choice2: 'リヨン' }),
    ],
  });
  const second = await seedQuiz(repositories, owner.id, { title: '2つ目の問題集' });
  return { repositories, owner, first, second };
}

/** 画面を開いたまま別の問題集へ移れるように、各問題集へのリンクも一緒に描画する。 */
function renderPlay(repositories: TestRepositories, opened: Quiz, others: Quiz[] = []) {
  return renderWithApp(
    <>
      {others.map((quiz) => (
        <Link key={quiz.id} to={`/quiz/${quiz.id}`}>
          {quiz.title}へ移動
        </Link>
      ))}
      <Routes>
        <Route path="/quiz/:quizId" element={<QuizPlayPage />} />
        <Route path="/" element={<div>Dashboard Screen</div>} />
      </Routes>
    </>,
    { repositories, initialEntries: [`/quiz/${opened.id}`] },
  );
}

const networkError = () => new Error('Failed to fetch');

describe('QuizPlayPage: failures while loading', () => {
  it('shows a load error instead of loading forever, and recovers with the reload button', async () => {
    const user = userEvent.setup();
    const { repositories, first } = await createFixture();
    vi.spyOn(repositories.quizRepository, 'getById')
      .mockRejectedValueOnce(networkError())
      .mockRejectedValueOnce(networkError());
    renderPlay(repositories, first);

    expect(await screen.findByRole('alert')).toHaveTextContent('問題集を読み込めませんでした');
    expect(screen.queryByText('読み込み中...')).not.toBeInTheDocument();
    expect(screen.queryByText('問題集が見つかりませんでした。')).not.toBeInTheDocument();
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();

    // The first retry fails too: the error comes back and can be retried again.
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('問題集を読み込めませんでした');

    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: '1つ目の問題集' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers the interrupted session and review targets after reloading', async () => {
    const user = userEvent.setup();
    const { repositories, owner, first } = await createFixture();
    const [q1, q2] = first.questions.map((question) => question.id);
    await repositories.studyRepository.recordAnswer(owner.id, {
      quizId: first.id,
      questionId: q1,
      isCorrect: false,
    });
    await repositories.studyRepository.saveSession(owner.id, {
      quizId: first.id,
      mode: 'one_by_one',
      targetFilter: 'all',
      shuffleQuestions: false,
      shuffleChoices: false,
      questionIds: [q1, q2],
      choicesOrder: { [q1]: [1, 2], [q2]: [1, 2] },
      answers: { [q1]: [2] },
      currentIndex: 1,
    });
    vi.spyOn(repositories.quizRepository, 'getById').mockRejectedValueOnce(networkError());
    renderPlay(repositories, first);

    await user.click(await screen.findByRole('button', { name: '再読み込み' }));

    expect(await screen.findByRole('radio', { name: /直近で間違えた問題/ })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: '続きから再開する' }));
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByText('フランスの首都は？')).toBeInTheDocument();
  });

  it('says the quiz does not exist when reloading finds nothing', async () => {
    const user = userEvent.setup();
    const { repositories, owner, first } = await createFixture();
    vi.spyOn(repositories.quizRepository, 'getById').mockRejectedValueOnce(networkError());
    renderPlay(repositories, first);
    await screen.findByRole('alert');
    await repositories.quizRepository.delete(first.id, owner.id);

    await user.click(screen.getByRole('button', { name: '再読み込み' }));

    expect(await screen.findByText('問題集が見つかりませんでした。')).toBeInTheDocument();
    expect(screen.queryByText('問題集を読み込めませんでした')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '再読み込み' })).not.toBeInTheDocument();
  });

  it('can go back to the dashboard from the load error', async () => {
    const user = userEvent.setup();
    const { repositories, first } = await createFixture();
    vi.spyOn(repositories.quizRepository, 'getById').mockRejectedValueOnce(networkError());
    renderPlay(repositories, first);
    await screen.findByRole('alert');

    await user.click(screen.getByRole('button', { name: 'ダッシュボードへ戻る' }));

    expect(screen.getByText('Dashboard Screen')).toBeInTheDocument();
  });

  it('does not carry the error or the previous quiz over to another quiz', async () => {
    const user = userEvent.setup();
    const { repositories, first, second } = await createFixture();
    const getById = vi.spyOn(repositories.quizRepository, 'getById');
    getById.mockRejectedValueOnce(networkError());
    renderPlay(repositories, first, [first, second]);
    await screen.findByRole('alert');

    // Failed quiz -> quiz that loads.
    await user.click(screen.getByRole('link', { name: '2つ目の問題集へ移動' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: '2つ目の問題集' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Loaded quiz -> quiz that fails.
    getById.mockRejectedValueOnce(networkError());
    await user.click(screen.getByRole('link', { name: '1つ目の問題集へ移動' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('問題集を読み込めませんでした');
    expect(screen.queryByRole('heading', { name: '2つ目の問題集' })).not.toBeInTheDocument();

    // The reload button loads the quiz that is open now.
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: '1つ目の問題集' }),
    ).toBeInTheDocument();
  });

  it('ignores a failure that arrives after moving to another quiz', async () => {
    const user = userEvent.setup();
    const { repositories, first, second } = await createFixture();
    let failFirstLoad = (_reason: Error) => {};
    const getById = vi.spyOn(repositories.quizRepository, 'getById');
    getById.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirstLoad = reject;
        }),
    );
    renderPlay(repositories, first, [second]);
    await waitFor(() => expect(getById).toHaveBeenCalledTimes(1));
    expect(screen.getByText('読み込み中...')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: '2つ目の問題集へ移動' }));
    await screen.findByRole('heading', { level: 1, name: '2つ目の問題集' });
    await act(async () => failFirstLoad(networkError()));

    expect(screen.getByRole('heading', { level: 1, name: '2つ目の問題集' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
