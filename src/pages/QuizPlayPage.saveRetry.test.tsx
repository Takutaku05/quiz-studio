import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Quiz } from '../domain/types';
import { PermanentWriteError } from '../lib/writeQueue';
import { buildQuestion } from '../test/fixtures';
import { renderWithApp } from '../test/renderWithApp';
import {
  createTestRepositories,
  seedQuiz,
  signUpUser,
  type TestRepositories,
} from '../test/repositories';
import { QuizPlayPage } from './QuizPlayPage';

// Retries without the real waiting time. The delays are covered by writeQueue.test.ts.
vi.mock('../lib/studyWriteQueue', async () => {
  const { WriteQueue } = await import('../lib/writeQueue');
  return { studyWriteQueue: new WriteQueue({ retryDelaysMs: [0, 0], timeoutMs: 15_000 }) };
});

const WARNING = '学習記録を保存できませんでした';
const networkError = () => new Error('Failed to fetch');

async function createFixture() {
  const repositories = createTestRepositories();
  const owner = await signUpUser(repositories);
  const quiz = await seedQuiz(repositories, owner.id, {
    title: '首都の問題集',
    questions: [
      buildQuestion({ question: '日本の首都は？', choice1: '東京', choice2: '大阪' }),
      buildQuestion({ question: 'フランスの首都は？', choice1: 'パリ', choice2: 'リヨン' }),
      buildQuestion({ question: 'イタリアの首都は？', choice1: 'ローマ', choice2: 'ミラノ' }),
    ],
  });
  const other = await seedQuiz(repositories, owner.id, { title: '別の問題集' });
  const { studyRepository } = repositories;
  return {
    repositories,
    studyRepository,
    quiz,
    other,
    user: userEvent.setup(),
    attempts: async () =>
      (await studyRepository.listStats(owner.id, quiz.id)).map((stat) => stat.attemptsCount),
    session: () => studyRepository.getSession(owner.id, quiz.id),
  };
}

function renderPlay(repositories: TestRepositories, opened: Quiz, links: Quiz[] = []) {
  return renderWithApp(
    <>
      <Link to="/">一覧へ移動</Link>
      {links.map((quiz) => (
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

/** 次の1回の呼び出しを、好きなタイミングで失敗させる。 */
function failLater(spy: { mockImplementationOnce: (fn: () => Promise<void>) => unknown }) {
  let fail = (_reason: Error) => {};
  spy.mockImplementationOnce(
    () =>
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      }),
  );
  return (reason: Error) => act(async () => fail(reason));
}

const start = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole('button', { name: 'スタート' }));

describe('QuizPlayPage: retrying failed saves', () => {
  it('retries every kind of save and shows no warning when a retry succeeds', async () => {
    const { repositories, studyRepository, quiz, user, attempts, session } = await createFixture();
    renderPlay(repositories, quiz);
    await start(user);
    await waitFor(async () => expect(await session()).toMatchObject({ currentIndex: 0 }));

    const recordAnswer = vi.spyOn(studyRepository, 'recordAnswer');
    const saveSession = vi.spyOn(studyRepository, 'saveSession');
    const deleteSession = vi.spyOn(studyRepository, 'deleteSession');
    for (const spy of [recordAnswer, saveSession]) {
      spy.mockRejectedValueOnce(networkError()).mockRejectedValueOnce(networkError());
    }
    await user.click(screen.getByRole('button', { name: '東京' }));
    await waitFor(async () => expect(await attempts()).toEqual([1]));
    await waitFor(async () => expect(await session()).toMatchObject({ currentIndex: 1 }));
    expect(recordAnswer).toHaveBeenCalledTimes(3);
    expect(saveSession).toHaveBeenCalledTimes(3);

    await user.click(screen.getByRole('button', { name: '次へ' }));
    await user.click(screen.getByRole('button', { name: 'パリ' }));
    await user.click(screen.getByRole('button', { name: '次へ' }));
    await user.click(screen.getByRole('button', { name: 'ローマ' }));
    await waitFor(async () => expect(await session()).toMatchObject({ currentIndex: 3 }));
    deleteSession.mockRejectedValueOnce(networkError()).mockRejectedValueOnce(networkError());
    await user.click(screen.getByRole('button', { name: '結果を見る' }));
    await waitFor(async () => expect(await session()).toBeNull());
    expect(deleteSession).toHaveBeenCalledTimes(3);

    expect(await attempts()).toEqual([1, 1, 1]);
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it('counts an answer once when it was saved but the response was lost', async () => {
    const { repositories, studyRepository, quiz, user, attempts } = await createFixture();
    const save = studyRepository.recordAnswer.bind(studyRepository);
    const recordAnswer = vi
      .spyOn(studyRepository, 'recordAnswer')
      .mockImplementationOnce(async (userId, input) => {
        await save(userId, input);
        throw networkError();
      });
    renderPlay(repositories, quiz);
    await start(user);

    await user.click(screen.getByRole('button', { name: '東京' }));
    await waitFor(() => expect(recordAnswer).toHaveBeenCalledTimes(2));
    expect(await attempts()).toEqual([1]);
    expect(new Set(recordAnswer.mock.calls.map(([, input]) => input.answerId)).size).toBe(1);
  });

  it('uses a new id each time the same question is answered', async () => {
    const { repositories, studyRepository, other, user } = await createFixture();
    const recordAnswer = vi.spyOn(studyRepository, 'recordAnswer');
    renderPlay(repositories, other);
    await start(user);
    await user.click(screen.getByRole('button', { name: 'A' }));
    await user.click(screen.getByRole('button', { name: '結果を見る' }));
    await user.click(screen.getByRole('button', { name: 'もう一度解く' }));
    await user.click(screen.getByRole('button', { name: 'A' }));

    await waitFor(() => expect(recordAnswer).toHaveBeenCalledTimes(2));
    const [first, second] = recordAnswer.mock.calls.map(([, input]) => input.answerId);
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
  });

  it('warns after the last retry and clears the warning when the next answer is saved', async () => {
    const { repositories, studyRepository, quiz, user, session } = await createFixture();
    const recordAnswer = vi.spyOn(studyRepository, 'recordAnswer');
    recordAnswer.mockRejectedValue(networkError());
    renderPlay(repositories, quiz);
    await start(user);

    await user.click(screen.getByRole('button', { name: '東京' }));
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    expect(recordAnswer).toHaveBeenCalledTimes(3);
    // Saving the progress of the same answer does not hide that its result was lost.
    await waitFor(async () => expect(await session()).toMatchObject({ currentIndex: 1 }));
    expect(screen.getByText(WARNING)).toBeInTheDocument();

    recordAnswer.mockRestore();
    await user.click(screen.getByRole('button', { name: '次へ' }));
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'パリ' }));
    await waitFor(() => expect(screen.queryByText(WARNING)).not.toBeInTheDocument());
  });

  it('warns without retrying when trying again cannot help', async () => {
    const { repositories, studyRepository, quiz, user } = await createFixture();
    const recordAnswer = vi
      .spyOn(studyRepository, 'recordAnswer')
      .mockRejectedValue(new PermanentWriteError('permission denied'));
    renderPlay(repositories, quiz);
    await start(user);

    await user.click(screen.getByRole('button', { name: '東京' }));
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    expect(recordAnswer).toHaveBeenCalledTimes(1);
  });

  it('does not show a failure of the previous quiz after moving to another quiz', async () => {
    const { repositories, studyRepository, quiz, other, user } = await createFixture();
    const failAnswer = failLater(vi.spyOn(studyRepository, 'recordAnswer'));
    renderPlay(repositories, quiz, [other]);
    await start(user);
    await user.click(screen.getByRole('button', { name: '東京' }));

    await user.click(screen.getByRole('link', { name: '別の問題集へ移動' }));
    await screen.findByRole('heading', { level: 1, name: '別の問題集' });
    await failAnswer(new PermanentWriteError('permission denied'));

    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it('does not show a failure of the previous attempt after starting over', async () => {
    const { repositories, studyRepository, other, user } = await createFixture();
    const failAnswer = failLater(vi.spyOn(studyRepository, 'recordAnswer'));
    renderPlay(repositories, other);
    await start(user);
    await user.click(screen.getByRole('button', { name: 'A' }));
    await user.click(screen.getByRole('button', { name: '結果を見る' }));
    await user.click(screen.getByRole('button', { name: 'もう一度解く' }));
    await failAnswer(new PermanentWriteError('permission denied'));

    expect(screen.getByText('1 / 1')).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it('keeps retrying after leaving the screen', async () => {
    const { repositories, studyRepository, quiz, user, attempts, session } = await createFixture();
    renderPlay(repositories, quiz);
    await start(user);
    await waitFor(async () => expect(await session()).toMatchObject({ currentIndex: 0 }));
    const failAnswer = failLater(vi.spyOn(studyRepository, 'recordAnswer'));
    const failProgress = failLater(vi.spyOn(studyRepository, 'saveSession'));
    await user.click(screen.getByRole('button', { name: '東京' }));
    await user.click(screen.getByRole('link', { name: '一覧へ移動' }));
    expect(screen.getByText('Dashboard Screen')).toBeInTheDocument();

    await failAnswer(networkError());
    await failProgress(networkError());

    await waitFor(async () => expect(await attempts()).toEqual([1]));
    await waitFor(async () => expect(await session()).toMatchObject({ currentIndex: 1 }));
  });

  it('saves the progress of a reopened quiz although an earlier save got no response', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { repositories, studyRepository, quiz, user, session } = await createFixture();
      const saveSession = vi
        .spyOn(studyRepository, 'saveSession')
        .mockImplementationOnce(() => new Promise<void>(() => {}));
      renderPlay(repositories, quiz, [quiz]);
      await start(user);
      await user.click(screen.getByRole('link', { name: '一覧へ移動' }));
      await user.click(screen.getByRole('link', { name: '首都の問題集へ移動' }));
      await user.click(await screen.findByLabelText(/テストモード/));
      await start(user);

      await act(() => vi.advanceTimersByTimeAsync(15_000));

      expect(await session()).toMatchObject({ mode: 'test', currentIndex: 0 });
      expect(saveSession).toHaveBeenCalledTimes(2);
      expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('never overwrites the progress of a reopened quiz with an older save', async () => {
    const { repositories, studyRepository, quiz, user, session } = await createFixture();
    renderPlay(repositories, quiz, [quiz]);
    await start(user);
    await waitFor(async () => expect(await session()).toMatchObject({ currentIndex: 0 }));
    const saveSession = vi.spyOn(studyRepository, 'saveSession');
    const failProgress = failLater(saveSession);
    await user.click(screen.getByRole('button', { name: '東京' }));
    await user.click(screen.getByRole('link', { name: '一覧へ移動' }));
    await user.click(screen.getByRole('link', { name: '首都の問題集へ移動' }));
    await user.click(await screen.findByLabelText(/テストモード/));
    await start(user);

    await failProgress(networkError());

    await waitFor(async () =>
      expect(await session()).toMatchObject({ mode: 'test', currentIndex: 0, answers: {} }),
    );
    // The failed save and the one of the new attempt; the old save is not sent again.
    expect(saveSession).toHaveBeenCalledTimes(2);
  });
});
