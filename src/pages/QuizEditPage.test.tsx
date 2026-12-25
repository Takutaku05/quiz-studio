import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Link } from 'react-router-dom';
import { AppRoutes } from '../App';
import { QuizUpdateError } from '../repositories/quizUpdateError';
import { buildQuestion } from '../test/fixtures';
import { renderWithApp } from '../test/renderWithApp';
import { createTestRepositories, seedQuiz, signUpUser } from '../test/repositories';

async function setUp() {
  const repositories = createTestRepositories();
  const owner = await signUpUser(repositories);
  const quiz = await seedQuiz(repositories, owner.id, {
    title: '地理',
    questions: [
      buildQuestion({ question: '日本の首都は？', choice1: '東京', choice2: '大阪' }),
      buildQuestion({ question: 'フランスの首都は？', choice1: 'リヨン', choice2: 'パリ', correctAnswers: [2] }),
    ],
  });
  const readQuiz = () => repositories.quizRepository.getById(quiz.id, owner.id);
  return { repositories, owner, quiz, readQuiz };
}

async function openEditor() {
  const context = await setUp();
  const user = userEvent.setup();
  renderWithApp(
    <>
      <Link to={`/quiz/${context.quiz.id}`}>別の画面へ</Link>
      <AppRoutes />
    </>,
    {
      repositories: context.repositories,
      initialEntries: [`/quiz/${context.quiz.id}/edit`],
    },
  );
  await screen.findByRole('heading', { name: '問題集を編集' });
  return { ...context, user };
}

function questionGroup(number: number) {
  return within(screen.getByRole('group', { name: `問題${number}` }));
}

const saveButton = () => screen.getByRole('button', { name: '保存' });
const dashboard = () => screen.findByRole('heading', { name: 'マイ問題集' });

describe('QuizEditPage', () => {
  it('opens from the dashboard and shows the current content', async () => {
    const { repositories } = await setUp();
    const user = userEvent.setup();
    renderWithApp(<AppRoutes />, { repositories });

    await user.click(await screen.findByRole('link', { name: '編集' }));

    expect(await screen.findByLabelText('問題集タイトル')).toHaveValue('地理');
    const second = questionGroup(2);
    expect(second.getByLabelText('問題文')).toHaveValue('フランスの首都は？');
    expect(second.getByLabelText('選択肢2')).toHaveValue('パリ');
    expect(second.getByRole('checkbox', { name: '選択肢1を正解にする' })).not.toBeChecked();
    expect(second.getByRole('checkbox', { name: '選択肢2を正解にする' })).toBeChecked();
  });

  it('saves the title and edited, added and deleted questions, then returns to the dashboard', async () => {
    const { user, quiz, readQuiz } = await openEditor();

    const title = screen.getByLabelText('問題集タイトル');
    await user.clear(title);
    await user.type(title, '世界の首都');
    const first = questionGroup(1);
    await user.type(first.getByLabelText('選択肢3'), '京都');
    await user.click(first.getByRole('checkbox', { name: '選択肢3を正解にする' }));
    await user.type(first.getByLabelText('解説（任意）'), '解説');
    await user.click(screen.getByRole('button', { name: '問題2を削除' }));
    await user.click(screen.getByRole('button', { name: '問題を追加' }));
    const added = questionGroup(3);
    expect(added.getByLabelText('問題文')).toHaveFocus();
    await user.type(added.getByLabelText('問題文'), '英国の首都は？');
    await user.type(added.getByLabelText('選択肢1'), 'ロンドン');
    await user.type(added.getByLabelText('選択肢2'), 'リーズ');
    await user.click(added.getByRole('checkbox', { name: '選択肢1を正解にする' }));
    await user.click(saveButton());

    await dashboard();
    expect(await screen.findByRole('heading', { name: '世界の首都' })).toBeInTheDocument();
    const saved = await readQuiz();
    expect(saved?.questions).toMatchObject([
      {
        id: quiz.questions[0].id,
        question: '日本の首都は？',
        choice3: '京都',
        correctAnswers: [1, 3],
        explanation: '解説',
      },
      { question: '英国の首都は？', correctAnswers: [1] },
    ]);
  });

  it('can only save when something changed', async () => {
    const { user, repositories } = await openEditor();
    const update = vi.spyOn(repositories.quizRepository, 'update');
    expect(saveButton()).toBeDisabled();

    // 空白だけの違いは、保存せずに終える
    await user.type(screen.getByLabelText('問題集タイトル'), ' ');
    await user.click(saveButton());

    await dashboard();
    expect(update).not.toHaveBeenCalled();
  });

  it('takes back a deletion, and drops an unsaved question at once', async () => {
    const { user } = await openEditor();

    await user.click(screen.getByRole('button', { name: '問題1を削除' }));
    expect(questionGroup(1).queryByLabelText('問題文')).not.toBeInTheDocument();
    await user.click(questionGroup(1).getByRole('button', { name: '元に戻す' }));
    expect(questionGroup(1).getByLabelText('問題文')).toHaveValue('日本の首都は？');

    await user.click(screen.getByRole('button', { name: '問題を追加' }));
    await user.click(screen.getByRole('button', { name: '問題3を削除' }));
    expect(screen.queryByRole('group', { name: '問題3' })).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('shows what is wrong with which question and saves nothing', async () => {
    const { user, quiz, readQuiz } = await openEditor();

    await user.clear(questionGroup(2).getByLabelText('選択肢2'));
    await user.click(saveButton());

    const second = questionGroup(2);
    expect(second.getByText('選択肢2が必須です。')).toBeInTheDocument();
    expect(second.getByText('正解番号(2)に対応する選択肢2が空欄です。')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('問題2');
    expect(screen.getByRole('group', { name: '問題2' })).toHaveFocus();
    expect(await readQuiz()).toEqual(quiz);

    await user.type(second.getByLabelText('選択肢2'), 'パリ');
    expect(second.queryByText('選択肢2が必須です。')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('rejects a blank title and deleting every question', async () => {
    const { user, quiz, readQuiz } = await openEditor();

    await user.clear(screen.getByLabelText('問題集タイトル'));
    await user.click(screen.getByRole('button', { name: '問題1を削除' }));
    await user.click(screen.getByRole('button', { name: '問題2を削除' }));
    await user.click(saveButton());

    expect(screen.getByText('問題集タイトルを入力してください。')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('問題は1問以上必要です。');
    expect(screen.getByLabelText('問題集タイトル')).toHaveFocus();
    expect(await readQuiz()).toEqual(quiz);
  });

  it('keeps the input after a failure, and saves only once when pressed twice', async () => {
    const { user, repositories, readQuiz } = await openEditor();
    const save = repositories.quizRepository.update.bind(repositories.quizRepository);
    let finishSaving = () => {};
    const update = vi
      .spyOn(repositories.quizRepository, 'update')
      .mockRejectedValueOnce(new Error('secret db detail'))
      .mockImplementationOnce(async (...args) => {
        await new Promise<void>((resolve) => {
          finishSaving = resolve;
        });
        return save(...args);
      });
    await user.type(screen.getByLabelText('問題集タイトル'), '改');
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('保存できませんでした');
    expect(alert).not.toHaveTextContent('secret');
    expect(screen.getByLabelText('問題集タイトル')).toHaveValue('地理改');

    await user.click(saveButton());
    await user.click(screen.getByRole('button', { name: '保存中...' }));
    expect(screen.getByLabelText('問題集タイトル')).toBeDisabled();
    finishSaving();
    await dashboard();
    expect(update).toHaveBeenCalledTimes(2);
    expect((await readQuiz())?.title).toBe('地理改');
  });

  it('does not overwrite a change made elsewhere, and can load it', async () => {
    const { user, repositories, owner, quiz, readQuiz } = await openEditor();
    await repositories.quizRepository.update(quiz.id, owner.id, {
      expectedVersion: quiz.version,
      title: 'AI が変更',
      updated: [],
      added: [],
      deletedIds: [],
    });
    await user.type(screen.getByLabelText('問題集タイトル'), '改');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('ほかの場所で変更されています');
    expect((await readQuiz())?.title).toBe('AI が変更');

    await user.click(screen.getByRole('button', { name: '最新の内容を読み込む' }));
    expect(await screen.findByLabelText('問題集タイトル')).toHaveValue('AI が変更');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('問題集タイトル'), '改');
    await user.click(saveButton());
    await dashboard();
    expect((await readQuiz())?.title).toBe('AI が変更改');
  });

  it('shows the reason when the quiz was deleted meanwhile', async () => {
    const { user, repositories } = await openEditor();
    vi.spyOn(repositories.quizRepository, 'update').mockRejectedValue(new QuizUpdateError('not_found'));
    await user.type(screen.getByLabelText('問題集タイトル'), '改');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('問題集が見つかりません。');
  });

  it('asks before discarding changes', async () => {
    const { user, quiz, readQuiz } = await openEditor();
    await user.type(screen.getByLabelText('問題集タイトル'), '改');

    await user.click(screen.getByRole('button', { name: 'ダッシュボードへ戻る' }));
    await user.click(screen.getByRole('button', { name: '編集を続ける' }));
    expect(screen.getByLabelText('問題集タイトル')).toHaveValue('地理改');
    await user.click(screen.getByRole('button', { name: 'ダッシュボードへ戻る' }));
    await user.click(screen.getByRole('button', { name: '変更を破棄して戻る' }));

    await dashboard();
    expect(await readQuiz()).toEqual(quiz);
  });

  it('cannot be left from the page while saving, and does not navigate after being left', async () => {
    const { user, repositories } = await openEditor();
    let finishSaving = () => {};
    vi.spyOn(repositories.quizRepository, 'update').mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSaving = () => resolve(2);
        }),
    );
    await user.type(screen.getByLabelText('問題集タイトル'), '改');
    await user.click(screen.getByRole('button', { name: 'ダッシュボードへ戻る' }));
    await user.click(saveButton());

    expect(screen.queryByRole('button', { name: '変更を破棄して戻る' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ダッシュボードへ戻る' })).toBeDisabled();

    // ブラウザの「戻る」などで、保存の完了を待たずに別の画面へ移ったとき
    await user.click(screen.getByRole('link', { name: '別の画面へ' }));
    expect(await screen.findByRole('button', { name: /スタート/ })).toBeInTheDocument();
    await act(async () => finishSaving());
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument();
  });

  it('does not take back a deletion on a double click', async () => {
    const { user } = await openEditor();

    await user.dblClick(screen.getByRole('button', { name: '問題1を削除' }));

    expect(questionGroup(1).getByRole('button', { name: '元に戻す' })).toBeInTheDocument();
  });

  it('does not remove the next unsaved question on a double click', async () => {
    const { user } = await openEditor();
    await user.click(screen.getByRole('button', { name: '問題を追加' }));
    await user.click(screen.getByRole('button', { name: '問題を追加' }));

    // 1回目のクリックで問題3が消え、同じ位置に来た次の問題に2回目のクリックが当たる
    fireEvent.click(screen.getByRole('button', { name: '問題3を削除' }), { detail: 1 });
    fireEvent.click(screen.getByRole('button', { name: '問題3を削除' }), { detail: 2 });

    expect(screen.getByRole('group', { name: '問題3' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '問題4' })).not.toBeInTheDocument();
  });

  it('keeps line breaks in a choice', async () => {
    const { user, repositories, owner } = await openEditor();
    const other = await seedQuiz(repositories, owner.id, {
      title: '改行',
      questions: [buildQuestion({ choice1: '1行目\n2行目' })],
    });
    cleanup();
    renderWithApp(<AppRoutes />, { repositories, initialEntries: [`/quiz/${other.id}/edit`] });

    await user.type(await screen.findByLabelText('選択肢1'), '改');
    await user.click(saveButton());

    await dashboard();
    const saved = await repositories.quizRepository.getById(other.id, owner.id);
    expect(saved?.questions[0].choice1).toBe('1行目\n2行目改');
  });

  it('leaves at once without changes', async () => {
    const { user } = await openEditor();

    await user.click(screen.getByRole('button', { name: 'ダッシュボードへ戻る' }));

    await dashboard();
  });

  it('lets the browser confirm closing the tab only while there are changes', async () => {
    const { user } = await openEditor();
    // fireEvent は、preventDefault が呼ばれると false を返す
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(true);

    await user.type(screen.getByLabelText('問題集タイトル'), '改');
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(false);

    await user.click(saveButton());
    await dashboard();
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(true);
  });

  it("does not show another user's quiz", async () => {
    const { repositories, quiz } = await setUp();
    await signUpUser(repositories, 'other@example.com');
    renderWithApp(<AppRoutes />, { repositories, initialEntries: [`/quiz/${quiz.id}/edit`] });

    expect(await screen.findByText('問題集が見つかりませんでした。')).toBeInTheDocument();
  });

  it('can retry after failing to load', async () => {
    const { repositories, quiz } = await setUp();
    vi.spyOn(repositories.quizRepository, 'getById').mockRejectedValueOnce(new Error('offline'));
    renderWithApp(<AppRoutes />, { repositories, initialEntries: [`/quiz/${quiz.id}/edit`] });

    await userEvent.click(await screen.findByRole('button', { name: '再読み込み' }));

    await waitFor(() => expect(screen.getByLabelText('問題集タイトル')).toHaveValue('地理'));
  });

  it('requires signing in', async () => {
    const { repositories, quiz } = await setUp();
    await repositories.authRepository.signOut();
    renderWithApp(<AppRoutes />, { repositories, initialEntries: [`/quiz/${quiz.id}/edit`] });

    expect(await screen.findByLabelText('メールアドレス')).toBeInTheDocument();
  });

  it('starts over when a question in progress was deleted', async () => {
    const { user, repositories, owner, quiz } = await openEditor();
    await repositories.studyRepository.saveSession(owner.id, {
      quizId: quiz.id,
      mode: 'test',
      targetFilter: 'all',
      shuffleQuestions: false,
      shuffleChoices: false,
      questionIds: quiz.questions.map((q) => q.id),
      choicesOrder: Object.fromEntries(quiz.questions.map((q) => [q.id, [1, 2]])),
      answers: { [quiz.questions[0].id]: [1] },
      currentIndex: 1,
    });
    await user.click(screen.getByRole('button', { name: '問題2を削除' }));
    await user.click(saveButton());
    await dashboard();

    await user.click(await screen.findByRole('link', { name: 'プレイ' }));

    expect(await screen.findByRole('button', { name: /スタート/ })).toBeInTheDocument();
    expect(screen.queryByText('中断中のセッションがあります')).not.toBeInTheDocument();
  });
});
