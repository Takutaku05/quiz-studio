import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ParsedQuestion, User } from '../domain/types';
import * as csvTemplate from '../domain/csvTemplate';
import { XLSX_MIME_TYPE } from '../domain/xlsxParser';
import * as xlsxTemplate from '../domain/xlsxTemplate';
import { buildQuestion } from '../test/fixtures';
import { renderRoutes } from '../test/renderWithApp';
import {
  createTestRepositories,
  EmittingAuthRepository,
  seedQuiz,
  signUpUser,
} from '../test/repositories';
import { DashboardPage } from './DashboardPage';

/** 開いているアップロードモーダルで、1問の CSV を選んで保存する。タイトルはファイル名になる。 */
async function saveCsvQuiz(user: UserEvent, title: string): Promise<void> {
  const csv = 'question,choice1,choice2,choice3,choice4,answer,explanation\nQ1,A,B,,,1,';
  await user.upload(
    screen.getByLabelText('ファイルを選択'),
    new File([csv], `${title}.csv`, { type: 'text/csv' }),
  );
  await screen.findByText('1問の問題を読み込みました。');
  await user.click(screen.getByRole('button', { name: '保存' }));
}

describe('Bolt 04: DashboardPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists quizzes for logged-in user, uploads a new CSV quiz, and deletes a quiz', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const currentUser = await signUpUser(repositories, 'learner@example.com');
    await seedQuiz(repositories, currentUser.id, {
      title: '既存問題集',
      questions: [buildQuestion({ question: '1+1は？', choice1: '2', choice2: '3' })],
    });

    renderRoutes(
      {
        '/': <DashboardPage />,
        '/quiz/:quizId': <div>Quiz Play Screen</div>,
        '/login': <div>Login Screen</div>,
      },
      { repositories },
    );

    expect(await screen.findByText('既存問題集')).toBeInTheDocument();
    expect(screen.getByText('1問')).toBeInTheDocument();

    // Open upload modal and add a quiz
    await user.click(screen.getByRole('button', { name: /新規問題集アップロード/ }));
    const csv = 'question,choice1,choice2,choice3,choice4,answer,explanation\nQ,A,B,,,2,Bです';
    const file = new File([csv], '新規クイズ.csv', { type: 'text/csv' });
    await user.upload(screen.getByLabelText('ファイルを選択'), file);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByText('新規クイズ')).toBeInTheDocument();

    // Delete existing quiz (with confirm button)
    const deleteButtons = screen.getAllByRole('button', { name: '削除' });
    await user.click(deleteButtons[1]); // 既存問題集 (older)
    await user.click(screen.getByRole('button', { name: '削除を確定' }));

    await waitFor(() => {
      expect(screen.queryByText('既存問題集')).not.toBeInTheDocument();
    });
    expect(screen.getByText('新規クイズ')).toBeInTheDocument();
  });

  it('uploads an .xlsx quiz created from the Excel template into the dashboard', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'excel-user@example.com');

    renderRoutes({ '/': <DashboardPage />, '/login': <div>Login Screen</div> }, { repositories });

    await user.click(await screen.findByRole('button', { name: /最初の問題集をアップロード/ }));

    const templateBlob = await xlsxTemplate.buildXlsxTemplateBlob();
    const xlsxFile = new File([templateBlob], 'スプレッドシート問題集.xlsx', {
      type: XLSX_MIME_TYPE,
    });
    await user.upload(screen.getByLabelText('ファイルを選択'), xlsxFile);

    await waitFor(() => {
      expect(screen.getByText(/4問の問題を読み込みました/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByText('スプレッドシート問題集')).toBeInTheDocument();
    expect(screen.getByText('4問')).toBeInTheDocument();
  });

  it('opens PasskeySettingsModal from the dashboard header button', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'passkey-owner@example.com');

    renderRoutes({ '/': <DashboardPage />, '/login': <div>Login Screen</div> }, { repositories });

    await user.click(await screen.findByRole('button', { name: /パスキー設定/ }));
    expect(
      await screen.findByRole('heading', { name: 'パスキー設定' }),
    ).toBeInTheDocument();
  });

  it('provides Excel and CSV template download buttons in empty state and header', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'starter@example.com');
    const downloadCsvSpy = vi
      .spyOn(csvTemplate, 'downloadCsvTemplate')
      .mockImplementation(() => {});
    const downloadXlsxSpy = vi
      .spyOn(xlsxTemplate, 'downloadXlsxTemplate')
      .mockResolvedValue(undefined);

    renderRoutes({ '/': <DashboardPage />, '/login': <div>Login Screen</div> }, { repositories });

    const emptyXlsxBtn = await screen.findByRole('button', {
      name: 'テンプレートExcel（.xlsx）をダウンロード',
    });
    const headerXlsxBtn = screen.getByRole('button', {
      name: 'テンプレートExcel',
    });
    const emptyCsvBtn = screen.getByRole('button', {
      name: 'テンプレートCSVをダウンロード',
    });
    const headerCsvBtn = screen.getByRole('button', {
      name: 'テンプレートCSV',
    });

    await user.click(emptyXlsxBtn);
    await user.click(headerXlsxBtn);
    expect(downloadXlsxSpy).toHaveBeenCalledTimes(2);

    await user.click(emptyCsvBtn);
    await user.click(headerCsvBtn);
    expect(downloadCsvSpy).toHaveBeenCalledTimes(2);
  });

  it('shows error alert when downloading Excel template fails and allows dismissing it', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'xlsx-fail@example.com');
    const downloadXlsxSpy = vi
      .spyOn(xlsxTemplate, 'downloadXlsxTemplate')
      .mockRejectedValueOnce(new Error('export failed'));

    try {
      renderRoutes({ '/': <DashboardPage /> }, { repositories });

      await user.click(await screen.findByRole('button', { name: 'テンプレートExcel' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'テンプレートExcelの生成に失敗しました。',
      );

      await user.click(screen.getByRole('button', { name: 'エラー通知を閉じる' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      downloadXlsxSpy.mockRestore();
    }
  });

  it('opens ShareQuizModal from quiz card and shows/dismisses importNotice banner', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const currentUser = await signUpUser(repositories, 'dash-share@example.com');
    const created = await seedQuiz(repositories, currentUser.id, {
      title: '共有する問題集',
      questions: [buildQuestion({ question: '1+1は？', choice1: '2', choice2: '3' })],
    });

    renderRoutes(
      {
        '/': <DashboardPage />,
        '/quiz/:quizId': <div>Quiz Play Screen</div>,
        '/login': <div>Login Screen</div>,
      },
      {
        repositories,
        initialEntries: [
          {
            pathname: '/',
            state: {
              importNotice: {
                quizId: created.id,
                title: created.title,
                questionCount: 1,
                status: 'imported',
              },
            },
          },
        ],
      },
    );

    expect(
      await screen.findByText('「共有する問題集」（1問）をマイ問題集にインポートしました。'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '通知を閉じる' }));
    expect(
      screen.queryByText('「共有する問題集」（1問）をマイ問題集にインポートしました。'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByRole('heading', { name: '問題集を共有' })).toBeInTheDocument();
    expect(await screen.findByLabelText('共有URL')).toBeInTheDocument();
    expect(await screen.findByAltText('共有する問題集 の共有QRコード')).toBeInTheDocument();
  });
});

describe('Bolt 13: DashboardPage study status', () => {
  it('shows in-progress and weak-question badges only on the quizzes they belong to', async () => {
    const repositories = createTestRepositories();
    const currentUser = await signUpUser(repositories, 'learner@example.com');
    const questions: ParsedQuestion[] = [
      buildQuestion(),
      buildQuestion({ question: 'Q2', correctAnswers: [2] }),
    ];
    const studied = await seedQuiz(repositories, currentUser.id, { title: '学習中の問題集', questions });
    await seedQuiz(repositories, currentUser.id, { title: '未着手の問題集', questions });
    const [q1, q2] = studied.questions;
    await repositories.studyRepository.recordAnswer(currentUser.id, { quizId: studied.id, questionId: q1.id, isCorrect: false });
    await repositories.studyRepository.saveSession(currentUser.id, {
      quizId: studied.id,
      mode: 'one_by_one',
      targetFilter: 'all',
      shuffleQuestions: false,
      shuffleChoices: false,
      questionIds: [q1.id, q2.id],
      choicesOrder: { [q1.id]: [1, 2], [q2.id]: [1, 2] },
      answers: { [q1.id]: [2] },
      currentIndex: 1,
    });

    renderRoutes({ '/': <DashboardPage /> }, { repositories });

    const studiedCard = (await screen.findByRole('heading', { name: '学習中の問題集' })).closest('article')!;
    const freshCard = screen.getByRole('heading', { name: '未着手の問題集' }).closest('article')!;
    expect(await within(studiedCard).findByText('進行中 (1 / 2問)')).toBeInTheDocument();
    expect(within(studiedCard).getByText('苦手（正答率60%以下）: 1問')).toBeInTheDocument();
    expect(within(freshCard).queryByText(/進行中|苦手/)).not.toBeInTheDocument();
  });

  it('still shows the in-progress badge when weak summaries cannot be loaded, and vice versa', async () => {
    const repositories = createTestRepositories();
    const currentUser = await signUpUser(repositories, 'partial@example.com');
    const questions: ParsedQuestion[] = [
      buildQuestion(),
      buildQuestion({ question: 'Q2', correctAnswers: [2] }),
    ];
    const quiz = await seedQuiz(repositories, currentUser.id, { title: '部分取得の問題集', questions });
    const [q1, q2] = quiz.questions;
    await repositories.studyRepository.recordAnswer(currentUser.id, { quizId: quiz.id, questionId: q1.id, isCorrect: false });
    await repositories.studyRepository.saveSession(currentUser.id, {
      quizId: quiz.id,
      mode: 'one_by_one',
      targetFilter: 'all',
      shuffleQuestions: false,
      shuffleChoices: false,
      questionIds: [q1.id, q2.id],
      choicesOrder: { [q1.id]: [1, 2], [q2.id]: [1, 2] },
      answers: { [q1.id]: [2] },
      currentIndex: 1,
    });

    const renderDashboard = () => renderRoutes({ '/': <DashboardPage /> }, { repositories });

    // e.g. the frontend is deployed before the list_quiz_weak_summaries migration
    const weakSpy = vi
      .spyOn(repositories.studyRepository, 'listWeakSummaries')
      .mockRejectedValue(new Error('function not found'));
    const first = renderDashboard();
    expect(await screen.findByText('進行中 (1 / 2問)')).toBeInTheDocument();
    expect(screen.queryByText(/苦手/)).not.toBeInTheDocument();
    first.unmount();
    weakSpy.mockRestore();

    vi.spyOn(repositories.studyRepository, 'listSessions').mockRejectedValue(new Error('network error'));
    renderDashboard();
    expect(await screen.findByText('苦手（正答率60%以下）: 1問')).toBeInTheDocument();
    expect(screen.queryByText(/進行中/)).not.toBeInTheDocument();
  });

  it('fetches study status once when quizzes exist, skips when empty, and ignores identical user emissions', async () => {
    const baseUser: User = {
      id: 'stable-u1',
      email: 'stable@example.com',
      createdAt: '2026-11-13T00:00:00Z',
    };
    const authRepository = new EmittingAuthRepository(baseUser);
    const repositories = createTestRepositories({ authRepository });
    const listSummariesSpy = vi.spyOn(repositories.quizRepository, 'listSummariesByUser');
    const listSessionsSpy = vi.spyOn(repositories.studyRepository, 'listSessions');
    const listWeakSummariesSpy = vi.spyOn(repositories.studyRepository, 'listWeakSummaries');
    const listStatsSpy = vi.spyOn(repositories.studyRepository, 'listStats');
    const getByIdSpy = vi.spyOn(repositories.quizRepository, 'getById');

    // Case 1: 0 quizzes -> skips studyRepository queries completely
    const emptyRender = renderRoutes({ '/': <DashboardPage /> }, { repositories });
    expect(await screen.findByText('まだ問題集がありません')).toBeInTheDocument();
    expect(listSummariesSpy).toHaveBeenCalledTimes(1);
    expect(listSessionsSpy).not.toHaveBeenCalled();
    expect(listWeakSummariesSpy).not.toHaveBeenCalled();
    emptyRender.unmount();

    // Case 2: quizzes exist -> fetches study status once and does not refetch on TOKEN_REFRESHED
    await seedQuiz(repositories, baseUser.id, {
      title: '安定フェッチテスト',
      questions: [buildQuestion()],
    });
    listSummariesSpy.mockClear();
    listSessionsSpy.mockClear();
    listWeakSummariesSpy.mockClear();

    renderRoutes({ '/': <DashboardPage /> }, { repositories });

    expect(await screen.findByText('安定フェッチテスト')).toBeInTheDocument();
    await waitFor(() => {
      expect(listSessionsSpy).toHaveBeenCalledTimes(1);
      expect(listWeakSummariesSpy).toHaveBeenCalledTimes(1);
    });
    expect(listSummariesSpy).toHaveBeenCalledTimes(1);

    authRepository.emit(baseUser);

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(listSummariesSpy).toHaveBeenCalledTimes(1);
    expect(listSessionsSpy).toHaveBeenCalledTimes(1);
    expect(listWeakSummariesSpy).toHaveBeenCalledTimes(1);
    // The dashboard never downloads every stat row or the question bodies.
    expect(listStatsSpy).not.toHaveBeenCalled();
    expect(getByIdSpy).not.toHaveBeenCalled();
    expect(screen.queryByText('読み込み中...')).not.toBeInTheDocument();
  });
});

describe('Bolt 14: DashboardPage text paste import integration', () => {
  it('keeps dashboard header clean of prompt copy button and creates quiz via modal text paste', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'chatgpt-user@example.com');

    renderRoutes({ '/': <DashboardPage />, '/login': <div>Login Screen</div> }, { repositories });

    expect(await screen.findByText('マイ問題集')).toBeInTheDocument();
    // Prompt copy button belongs inside the upload modal only, not on dashboard header
    expect(
      screen.queryByRole('button', { name: /ChatGPT用プロンプトをコピー/ }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /新規問題集アップロード/ }));
    expect(
      screen.getByRole('button', { name: /ChatGPT用プロンプトをコピー/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'テキストを貼り付け' }));
    const textarea = screen.getByLabelText(/問題データ（JSON \/ CSV テキスト）/);
    fireEvent.change(textarea, {
      target: {
        value: [
          '問題を作りました！',
          '```json',
          JSON.stringify({
            title: 'ChatGPT作成クイズ',
            questions: [
              { question: 'HTTPの200は？', choice1: 'OK', choice2: 'Not Found', answer: 1 },
            ],
          }),
          '```',
        ].join('\n'),
      },
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByText('ChatGPT作成クイズ')).toBeInTheDocument();
    expect(screen.getByText('1問')).toBeInTheDocument();
  });
});

describe('Bolt 15: DashboardPage AI 2-step quiz creation flow', () => {
  it('shows "AIで問題集を作る" in empty state and completes 2-step flow to create a quiz', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'ai-starter@example.com');
    const writeTextSpy = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);

    try {
      renderRoutes({ '/': <DashboardPage />, '/login': <div>Login Screen</div> }, { repositories });

      expect(await screen.findByText('まだ問題集がありません')).toBeInTheDocument();
      const aiButtons = screen.getAllByRole('button', { name: 'AIで問題集を作る' });
      expect(aiButtons).toHaveLength(2); // Header action area + empty state card

      // Start from empty-state CTA button and switch to prompt-copy tab
      await user.click(aiButtons[1]);
      await user.click(screen.getByRole('tab', { name: 'プロンプトをコピー' }));

      // Step 1: Copy prompt -> transitions automatically to step 2
      expect(
        screen.getByText(/① 下のボタンで ChatGPT 用のプロンプトをコピーします/),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /ChatGPT用のプロンプトをコピー/ }));

      await waitFor(() => {
        expect(writeTextSpy).toHaveBeenCalledTimes(1);
        expect(screen.getByLabelText('問題集タイトル')).toBeInTheDocument();
      });

      // Step 2: Re-copy button at top still works without leaving step 2
      await user.click(screen.getByRole('button', { name: /ChatGPT用のプロンプトをコピー/ }));
      expect(writeTextSpy).toHaveBeenCalledTimes(2);
      expect(await screen.findByText('コピーしました')).toBeInTheDocument();

      const textarea = screen.getByLabelText(/問題データ（JSON \/ CSV テキスト）/);
      fireEvent.change(textarea, {
        target: {
          value: [
            '```json',
            JSON.stringify({
              title: 'AI2ステップ作成クイズ',
              questions: [
                { question: 'HTTPSのポート番号は？', choice1: '443', choice2: '80', answer: 1 },
              ],
            }),
            '```',
          ].join('\n'),
        },
      });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
      });
      await user.click(screen.getByRole('button', { name: '保存' }));

      expect(await screen.findByText('AI2ステップ作成クイズ')).toBeInTheDocument();
      expect(screen.getByText('1問')).toBeInTheDocument();
    } finally {
      writeTextSpy.mockRestore();
    }
  });

  it('creates an additional quiz from header "AIで問題集を作る" when quizzes already exist', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const currentUser = await signUpUser(repositories, 'ai-existing@example.com');
    await seedQuiz(repositories, currentUser.id, {
      title: '既存クイズ',
      questions: [
        {
          question: '1+1は？',
          choice1: '2',
          choice2: '3',
          choice3: null,
          choice4: null,
          correctAnswers: [1],
          explanation: null,
        },
      ],
    });
    const writeTextSpy = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);

    try {
      renderRoutes({ '/': <DashboardPage /> }, { repositories });

      expect(await screen.findByText('既存クイズ')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'AIで問題集を作る' }));
      await user.click(screen.getByRole('tab', { name: 'プロンプトをコピー' }));
      await user.click(screen.getByRole('button', { name: /ChatGPT用のプロンプトをコピー/ }));

      const textarea = await screen.findByLabelText(/問題データ（JSON \/ CSV テキスト）/);
      fireEvent.change(textarea, {
        target: {
          value: JSON.stringify({
            title: '追加AIクイズ',
            questions: [{ question: 'Q', choice1: 'A', choice2: 'B', answer: 2 }],
          }),
        },
      });

      await user.click(screen.getByRole('button', { name: '保存' }));

      expect(await screen.findByText('追加AIクイズ')).toBeInTheDocument();
      expect(screen.getByText('既存クイズ')).toBeInTheDocument();
    } finally {
      writeTextSpy.mockRestore();
    }
  });
});

describe('DashboardPage: sign out', () => {
  it('ends the session and moves to the login screen', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'leaver@example.com');
    renderRoutes({ '/': <DashboardPage />, '/login': <div>Login Screen</div> }, { repositories });
    expect(await screen.findByText('leaver@example.com')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ログアウト' }));

    expect(await screen.findByText('Login Screen')).toBeInTheDocument();
    await expect(repositories.authRepository.getCurrentUser()).resolves.toBeNull();
  });
});

describe('DashboardPage: failures', () => {
  it('shows a load error instead of the empty state, and recovers with the reload button', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '消えていない問題集' });
    vi.spyOn(repositories.quizRepository, 'listSummariesByUser')
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockRejectedValueOnce(new Error('Failed to fetch'));
    renderRoutes({ '/': <DashboardPage /> }, { repositories });

    expect(await screen.findByRole('alert')).toHaveTextContent('問題集を読み込めませんでした');
    expect(screen.queryByText('まだ問題集がありません')).not.toBeInTheDocument();

    // The first retry fails too: the error comes back and can be retried again.
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('問題集を読み込めませんでした');

    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(await screen.findByRole('heading', { name: '消えていない問題集' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not let an older failed load hide a list that was loaded after it', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories);
    let failFirstLoad = (_reason: Error) => {};
    vi.spyOn(repositories.quizRepository, 'listSummariesByUser').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirstLoad = reject;
        }),
    );
    renderRoutes({ '/': <DashboardPage /> }, { repositories });

    // Save a quiz while the first load is still pending; saving loads the list again.
    await user.click(await screen.findByRole('button', { name: '新規問題集アップロード' }));
    await saveCsvQuiz(user, '後から読み込んだ問題集');
    expect(
      await screen.findByRole('heading', { name: '後から読み込んだ問題集' }),
    ).toBeInTheDocument();

    await act(async () => failFirstLoad(new Error('Failed to fetch')));

    expect(screen.getByRole('heading', { name: '後から読み込んだ問題集' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('treats a saved quiz as saved even when the list cannot be loaded afterwards', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '既存の問題集' });
    renderRoutes({ '/': <DashboardPage /> }, { repositories });
    await screen.findByRole('heading', { name: '既存の問題集' });
    vi.spyOn(repositories.quizRepository, 'listSummariesByUser').mockRejectedValueOnce(
      new Error('Failed to fetch'),
    );

    await user.click(screen.getByRole('button', { name: '新規問題集アップロード' }));
    await saveCsvQuiz(user, '保存できた問題集');

    expect(await screen.findByText('問題集を読み込めませんでした')).toBeInTheDocument();
    // An open dialog would invite saving the same quiz twice.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(await screen.findByRole('heading', { name: '保存できた問題集' })).toBeInTheDocument();
  });

  it('keeps the quiz and says so when it cannot be deleted, and allows retrying', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '削除する問題集' });
    vi.spyOn(repositories.quizRepository, 'delete').mockRejectedValueOnce(
      new Error('Failed to fetch'),
    );
    renderRoutes({ '/': <DashboardPage /> }, { repositories });

    await user.click(await screen.findByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除を確定' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('問題集を削除できませんでした');
    expect(screen.getByRole('heading', { name: '削除する問題集' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '削除を確定' }));
    expect(await screen.findByText('まだ問題集がありません')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('deletes only once when the confirm button is pressed twice', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '削除する問題集' });
    const deleteQuiz = repositories.quizRepository.delete.bind(repositories.quizRepository);
    let finishDeleting = () => {};
    const connection = new Promise<void>((resolve) => {
      finishDeleting = resolve;
    });
    const deleteSpy = vi
      .spyOn(repositories.quizRepository, 'delete')
      .mockImplementationOnce(async (quizId, userId) => {
        await connection;
        return deleteQuiz(quizId, userId);
      })
      .mockRejectedValueOnce(new Error('Failed to fetch'));
    renderRoutes({ '/': <DashboardPage /> }, { repositories });

    await user.click(await screen.findByRole('button', { name: '削除' }));
    await user.dblClick(screen.getByRole('button', { name: '削除を確定' }));

    expect(screen.getByRole('button', { name: '削除中...' })).toBeInTheDocument();
    await act(async () => finishDeleting());

    expect(await screen.findByText('まだ問題集がありません')).toBeInTheDocument();
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    // A second request would fail here and claim that the deleted quiz is still there.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not report a failed deletion when only the list cannot be loaded afterwards', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '削除できた問題集' });
    renderRoutes({ '/': <DashboardPage /> }, { repositories });
    await user.click(await screen.findByRole('button', { name: '削除' }));
    vi.spyOn(repositories.quizRepository, 'listSummariesByUser').mockRejectedValueOnce(
      new Error('Failed to fetch'),
    );

    await user.click(screen.getByRole('button', { name: '削除を確定' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('問題集を読み込めませんでした');
    expect(screen.queryByText(/削除できませんでした/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '削除できた問題集' })).not.toBeInTheDocument();
  });

  it('stays on the dashboard and says so when signing out fails, and allows retrying', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '残っている問題集' });
    let finishSigningOut = () => {};
    vi.spyOn(repositories.authRepository, 'signOut')
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSigningOut = resolve;
          }),
      );
    renderRoutes({ '/': <DashboardPage />, '/login': <div>Login Screen</div> }, { repositories });
    await screen.findByRole('heading', { name: '残っている問題集' });

    await user.click(screen.getByRole('button', { name: 'ログアウト' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ログアウトできませんでした');
    expect(screen.getByRole('heading', { name: '残っている問題集' })).toBeInTheDocument();
    expect(screen.queryByText('Login Screen')).not.toBeInTheDocument();

    // The old failure disappears as soon as the retry starts.
    await user.click(screen.getByRole('button', { name: 'ログアウト' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await act(async () => finishSigningOut());
    expect(await screen.findByText('Login Screen')).toBeInTheDocument();
  });

  it('shows only the latest failure, and lets the user dismiss it', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id);
    vi.spyOn(repositories.quizRepository, 'delete').mockRejectedValue(new Error('Failed to fetch'));
    vi.spyOn(repositories.authRepository, 'signOut').mockRejectedValue(
      new Error('Failed to fetch'),
    );
    renderRoutes({ '/': <DashboardPage /> }, { repositories });
    await user.click(await screen.findByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除を確定' }));
    expect(await screen.findByText(/削除できませんでした/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ログアウト' }));
    expect(await screen.findByText(/ログアウトできませんでした/)).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'エラー通知を閉じる' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the upload dialog open with the reason when a quiz cannot be saved', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id, { title: '既存の問題集' });
    vi.spyOn(repositories.quizRepository, 'create').mockRejectedValue(
      new Error('問題集の保存に失敗しました。'),
    );
    renderRoutes({ '/': <DashboardPage /> }, { repositories });
    await screen.findByText('既存の問題集');

    await user.click(screen.getByRole('button', { name: '新規問題集アップロード' }));
    await saveCsvQuiz(user, '保存できない');

    const dialog = screen.getByRole('dialog', { name: '新規問題集アップロード' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '問題集の保存に失敗しました。',
    );
    expect(screen.queryByRole('heading', { name: '保存できない' })).not.toBeInTheDocument();
  });

  it('shows the reason in the share dialog when a quiz cannot be shared', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    await seedQuiz(repositories, owner.id);
    vi.spyOn(repositories.quizRepository, 'enableShare').mockRejectedValue(
      new Error('共有リンクの作成に失敗しました。'),
    );
    renderRoutes({ '/': <DashboardPage /> }, { repositories });

    await user.click(await screen.findByRole('button', { name: '共有' }));

    const dialog = await screen.findByRole('dialog', { name: '問題集を共有' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '共有リンクの作成に失敗しました。',
    );
  });
});

describe('Issue 34: passkey prompt on the dashboard', () => {
  /** パスキーに対応し、まだ 1 件も登録していないユーザーでログインする。 */
  async function signInWithoutPasskeys() {
    const repositories = createTestRepositories();
    await signUpUser(repositories);
    const { authRepository } = repositories;
    vi.spyOn(authRepository, 'isPasskeySupported').mockReturnValue(true);
    const listPasskeys = vi.spyOn(authRepository, 'listPasskeys').mockResolvedValue([]);
    return { repositories, listPasskeys };
  }

  const routes = { '/': <DashboardPage />, '/login': <div>Login Screen</div> };
  const promptName = { name: 'パスキーを登録しませんか？' };

  it('offers to register a passkey once, and does not ask again after postponing', async () => {
    const user = userEvent.setup();
    const { repositories } = await signInWithoutPasskeys();
    const { unmount } = renderRoutes(routes, { repositories });

    expect(await screen.findByRole('dialog', promptName)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'あとで設定する' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();

    renderRoutes(routes, { repositories });
    await screen.findByText('まだ問題集がありません');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not appear over a dialog that was opened while checking', async () => {
    const user = userEvent.setup();
    const { repositories, listPasskeys } = await signInWithoutPasskeys();
    let finish!: (passkeys: []) => void;
    listPasskeys.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    renderRoutes(routes, { repositories });

    await user.click(await screen.findByRole('button', { name: '新規問題集アップロード' }));
    await act(async () => finish([]));

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('dialog', promptName)).not.toBeInTheDocument();
  });
});

describe('Issue 77 + 84: AI connect integrated into AI quiz creation modal', () => {
  const routes = { '/': <DashboardPage />, '/login': <div>Login Screen</div> };

  it('opens the AI creation modal on the ChatGPT/Claude connect tab, removes header AI connect button, revokes a grant, and keeps prompt-copy tab', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    await signUpUser(repositories, 'connect@example.com');
    const revokeOAuthGrant = vi.fn().mockResolvedValue(undefined);
    const authRepository = Object.assign(repositories.authRepository, {
      listOAuthGrants: vi.fn().mockResolvedValue([
        { clientId: 'client-chatgpt', clientName: 'ChatGPT', grantedAt: '2026-12-25T08:00:00Z' },
      ]),
      revokeOAuthGrant,
    });

    renderRoutes(routes, { repositories: { ...repositories, authRepository } });

    await screen.findByText('まだ問題集がありません');

    // Header no longer has a separate "AI連携" button
    expect(screen.queryByRole('button', { name: 'AI連携' })).not.toBeInTheDocument();

    // Open "AIで問題集を作る" modal -> defaults to ChatGPT/Claude connect tab
    const aiButtons = screen.getAllByRole('button', { name: 'AIで問題集を作る' });
    await user.click(aiButtons[0]);
    const dialog = await screen.findByRole('dialog', { name: 'AIで問題集を作る' });
    expect(within(dialog).getByRole('tab', { name: 'ChatGPT・Claude 連携' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      within(dialog).getByDisplayValue('https://quiz-studio-mcp.takutakus.com/mcp'),
    ).toBeInTheDocument();

    // Switch to Claude instructions
    await user.click(within(dialog).getByRole('tab', { name: 'Claude' }));
    expect(within(dialog).getByText(/カスタムコネクタを追加/)).toBeInTheDocument();

    // Revoke connected app
    expect(await within(dialog).findByText('ChatGPT', { selector: 'p' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '解除' }));
    await user.click(within(dialog).getByRole('button', { name: '解除を確定' }));

    await waitFor(() => {
      expect(revokeOAuthGrant).toHaveBeenCalledWith('client-chatgpt');
    });
    expect(await within(dialog).findByText('ChatGPT の連携を解除しました。')).toBeInTheDocument();

    // Prompt-copy flow remains available in the second tab
    await user.click(within(dialog).getByRole('tab', { name: 'プロンプトをコピー' }));
    expect(
      within(dialog).getByRole('button', { name: /ChatGPT用のプロンプトをコピー/ }),
    ).toBeInTheDocument();
  });
});
