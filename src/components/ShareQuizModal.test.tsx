import { StrictMode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizShare } from '../domain/types';
import type { QuizRepository } from '../repositories/types';
import { buildQuestion } from '../test/fixtures';
import { createTestRepositories, seedQuiz, signUpUser } from '../test/repositories';
import { ShareQuizModal } from './ShareQuizModal';

describe('ShareQuizModal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates share link, renders QR code SVG image, copies URL, and downloads QR', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories, 'share-owner@example.com');
    const quiz = await seedQuiz(repositories, owner.id, {
      title: 'QR共有クイズ',
      questions: [buildQuestion()],
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    let capturedBlob: Blob | undefined;
    const createObjectUrlMock = vi.fn((blob: Blob | MediaSource) => {
      capturedBlob = blob as Blob;
      return 'blob:qr-svg-url';
    });
    const revokeObjectUrlMock = vi.fn();
    URL.createObjectURL = createObjectUrlMock;
    URL.revokeObjectURL = revokeObjectUrlMock;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      render(
        <ShareQuizModal
          quiz={{ id: quiz.id, title: quiz.title, questionCount: quiz.questions.length }}
          userId={owner.id}
          quizRepository={repositories.quizRepository}
          onClose={vi.fn()}
        />,
      );

      const urlInput = (await screen.findByLabelText('共有URL')) as HTMLInputElement;
      expect(urlInput.value).toMatch(/\/share\/[a-z0-9]+$/i);

      const qrImg = (await screen.findByAltText('QR共有クイズ の共有QRコード')) as HTMLImageElement;
      expect(qrImg.src).toContain('data:image/svg+xml;charset=utf-8,');
      expect(decodeURIComponent(qrImg.src)).toContain('<svg');

      await user.click(screen.getByRole('button', { name: /URLをコピー/ }));
      expect(writeText).toHaveBeenCalledWith(urlInput.value);
      expect(await screen.findByText('コピーしました')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /QR画像を保存/ }));
      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(capturedBlob).toBeInstanceOf(Blob);
      expect(capturedBlob?.type).toContain('image/svg+xml');
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlMock).not.toHaveBeenCalled();
      await waitFor(
        () => {
          expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:qr-svg-url');
        },
        { timeout: 2500 },
      );
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      anchorClickSpy.mockRestore();
    }
  });

  it('regenerates, stops, and resumes sharing', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories, 'share-owner2@example.com');
    const quiz = await seedQuiz(repositories, owner.id, {
      title: '管理テスト問題集',
      questions: [buildQuestion()],
    });

    render(
      <ShareQuizModal
        quiz={{ id: quiz.id, title: quiz.title, questionCount: quiz.questions.length }}
        userId={owner.id}
        quizRepository={repositories.quizRepository}
        onClose={vi.fn()}
      />,
    );

    const initialInput = (await screen.findByLabelText('共有URL')) as HTMLInputElement;
    const initialUrl = initialInput.value;

    await user.click(screen.getByRole('button', { name: 'リンクを再発行' }));
    await waitFor(() => {
      expect((screen.getByLabelText('共有URL') as HTMLInputElement).value).not.toBe(initialUrl);
    });
    const regeneratedUrl = (screen.getByLabelText('共有URL') as HTMLInputElement).value;

    await user.click(screen.getByRole('button', { name: '共有を停止' }));
    expect(await screen.findByText('共有停止中')).toBeInTheDocument();
    expect(screen.queryByLabelText('共有URL')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '共有を再開する' }));
    expect(await screen.findByText('共有中')).toBeInTheDocument();
    expect((screen.getByLabelText('共有URL') as HTMLInputElement).value).toBe(regeneratedUrl);
  });
});

describe('ShareQuizModal: failures', () => {
  async function setup() {
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    const quiz = await seedQuiz(repositories, owner.id, { title: '共有に失敗する問題集' });
    const { quizRepository } = repositories;
    const open = (repository: QuizRepository = quizRepository) =>
      render(
        <ShareQuizModal
          quiz={{ id: quiz.id, title: quiz.title, questionCount: quiz.questions.length }}
          userId={owner.id}
          quizRepository={repository}
          onClose={vi.fn()}
        />,
      );
    return { user: userEvent.setup(), quizRepository, open };
  }
  const shareUrl = async () =>
    (await screen.findByLabelText<HTMLInputElement>('共有URL')).value;

  it('shows the reason when the share link cannot be loaded', async () => {
    const { quizRepository, open } = await setup();
    vi.spyOn(quizRepository, 'getShare').mockRejectedValue(new Error('通信に失敗しました'));
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('通信に失敗しました');
    expect(screen.queryByLabelText('共有URL')).not.toBeInTheDocument();
    expect(screen.queryByText('共有リンクを準備しています...')).not.toBeInTheDocument();
  });

  it('shows a general message when the first share link cannot be created', async () => {
    const { quizRepository, open } = await setup();
    vi.spyOn(quizRepository, 'enableShare').mockRejectedValue('unknown');
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('共有リンクの取得に失敗しました。');
  });

  it.each([
    ['regenerateShare', 'リンクを再発行', '共有リンクの再発行に失敗しました。'],
    ['disableShare', '共有を停止', '共有の停止に失敗しました。'],
  ] as const)('keeps the current link when %s fails', async (method, buttonName, message) => {
    const { user, quizRepository, open } = await setup();
    vi.spyOn(quizRepository, method).mockRejectedValue('unknown');
    open();
    const before = await shareUrl();

    await user.click(screen.getByRole('button', { name: buttonName }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(await shareUrl()).toBe(before);
    expect(screen.getByText('共有中')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: buttonName })).toBeEnabled();
  });

  it('stays stopped when resuming fails, and clears the error once it succeeds', async () => {
    const { user, quizRepository, open } = await setup();
    open();
    await shareUrl();
    await user.click(screen.getByRole('button', { name: '共有を停止' }));
    await screen.findByText('共有停止中');

    vi.spyOn(quizRepository, 'enableShare').mockRejectedValueOnce('unknown');
    await user.click(screen.getByRole('button', { name: '共有を再開する' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('共有の再開に失敗しました。');
    expect(screen.getByText('共有停止中')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '共有を再開する' }));
    expect(await screen.findByText('共有中')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks for a manual copy when the URL cannot be copied', async () => {
    const { user, open } = await setup();
    open();
    await shareUrl();

    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('NotAllowedError'));
    await user.click(screen.getByRole('button', { name: 'URLをコピー' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('URLのコピーに失敗しました。');
    expect(screen.queryByText('コピーしました')).not.toBeInTheDocument();
  });
});

describe('ShareQuizModal: switching quizzes', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  /** 共有リンクを作成済みの問題集 A・B と、開く問題集を切り替える関数を用意する。 */
  async function setup() {
    const repositories = createTestRepositories();
    const { quizRepository } = repositories;
    const owner = await signUpUser(repositories);
    const quizA = await seedQuiz(repositories, owner.id, { title: '問題集A' });
    const quizB = await seedQuiz(repositories, owner.id, { title: '問題集B' });
    const shareA = await quizRepository.enableShare(quizA.id, owner.id);
    const shareB = await quizRepository.enableShare(quizB.id, owner.id);
    const modal = (quiz: typeof quizA | null) => (
      <ShareQuizModal
        quiz={quiz && { id: quiz.id, title: quiz.title, questionCount: quiz.questions.length }}
        userId={owner.id}
        quizRepository={quizRepository}
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(modal(null));
    const show = (quiz: typeof quizA | null) => rerender(modal(quiz));
    return { user: userEvent.setup(), quizRepository, owner, quizA, quizB, shareA, shareB, show };
  }

  /** `quizId` への呼び出しだけを `response` に差し替える。 */
  function delay(
    repository: QuizRepository,
    method: 'getShare' | 'enableShare' | 'disableShare' | 'regenerateShare',
    quizId: string,
    response: Promise<QuizShare | null>,
  ) {
    const original = repository[method]!.bind(repository) as (
      quizId: string,
      userId: string,
    ) => Promise<QuizShare>;
    return vi
      .spyOn(repository as Required<QuizRepository>, method)
      .mockImplementation((id, userId) =>
        id === quizId ? (response as Promise<QuizShare>) : original(id, userId),
      );
  }

  const expectShareOf = async (share: QuizShare, title: string) => {
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('共有URL').value).toContain(share.token),
    );
    expect(await screen.findByAltText(`${title} の共有QRコード`)).toBeInTheDocument();
  };

  it('keeps the link of the open quiz when the previous quiz responds late', async () => {
    const { quizRepository, quizA, quizB, shareA, shareB, show } = await setup();
    const late = deferred<QuizShare | null>();
    const getShare = delay(quizRepository, 'getShare', quizA.id, late.promise);
    show(quizA);
    await waitFor(() => expect(getShare).toHaveBeenCalled());
    show(null);
    show(quizB);
    await expectShareOf(shareB, '問題集B');
    const qrOfB = screen.getByAltText<HTMLImageElement>('問題集B の共有QRコード').src;

    await act(async () => late.resolve(shareA));

    await expectShareOf(shareB, '問題集B');
    expect(screen.getByAltText<HTMLImageElement>('問題集B の共有QRコード').src).toBe(qrOfB);
  });

  it('ignores a late failure of the previous quiz while the open quiz is loading', async () => {
    const { quizRepository, quizA, quizB, shareB, show } = await setup();
    const lateA = deferred<QuizShare | null>();
    const loadingB = deferred<QuizShare | null>();
    const getShare = vi
      .spyOn(quizRepository, 'getShare')
      .mockImplementation((id) => (id === quizA.id ? lateA.promise : loadingB.promise));
    show(quizA);
    await waitFor(() => expect(getShare).toHaveBeenCalled());
    show(quizB);

    await act(async () => lateA.reject(new Error('Aの取得に失敗')));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('共有リンクを準備しています...')).toBeInTheDocument();
    await act(async () => loadingB.resolve(shareB));
    await expectShareOf(shareB, '問題集B');
  });

  it.each(['switched', 'closed'])(
    'does not create a link when the quiz is %s before the check finishes',
    async (how) => {
      const { quizRepository, quizA, quizB, show } = await setup();
      const late = deferred<QuizShare | null>();
      const getShare = delay(quizRepository, 'getShare', quizA.id, late.promise);
      const enableShare = vi.spyOn(quizRepository, 'enableShare');
      show(quizA);
      await waitFor(() => expect(getShare).toHaveBeenCalled());
      show(how === 'switched' ? quizB : null);

      await act(async () => late.resolve(null));

      expect(enableShare).not.toHaveBeenCalled();
    },
  );

  it('shows nothing of the previous quiz right after switching', async () => {
    const { user, quizRepository, quizA, quizB, shareB, show } = await setup();
    const loadingB = deferred<QuizShare | null>();
    delay(quizRepository, 'getShare', quizB.id, loadingB.promise);
    show(quizA);
    await user.click(await screen.findByRole('button', { name: 'リンクを再発行' }));
    await screen.findByText(/新しい共有URL・QRコードを発行しました/);

    show(quizB);

    expect(screen.getByText('問題集B')).toBeInTheDocument();
    expect(screen.queryByText('共有中')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('共有URL')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText(/新しい共有URL・QRコードを発行しました/)).not.toBeInTheDocument();
    await act(async () => loadingB.resolve(shareB));
    await expectShareOf(shareB, '問題集B');
  });

  describe.each([
    ['disableShare', '共有を停止'],
    ['regenerateShare', 'リンクを再発行'],
    ['enableShare', '共有を再開する'],
  ] as const)('while %s of the previous quiz is unfinished', (method, buttonName) => {
    async function startOnAThenOpenB() {
      const context = await setup();
      const { user, quizRepository, owner, quizA, quizB, shareB, show } = context;
      if (method === 'enableShare') await quizRepository.disableShare(quizA.id, owner.id);
      const late = deferred<QuizShare | null>();
      delay(quizRepository, method, quizA.id, late.promise);
      show(quizA);
      await user.click(await screen.findByRole('button', { name: buttonName }));
      show(quizB);
      await expectShareOf(shareB, '問題集B');
      return { ...context, late };
    }

    it('ignores its late success', async () => {
      const { shareA, shareB, late } = await startOnAThenOpenB();

      await act(async () => late.resolve({ ...shareA, isActive: method !== 'disableShare' }));

      await expectShareOf(shareB, '問題集B');
      expect(screen.getByText('共有中')).toBeInTheDocument();
      expect(screen.queryByText(/共有を停止しました|発行しました|再開しました/)).not.toBeInTheDocument();
    });

    it('ignores its late failure', async () => {
      const { shareB, late } = await startOnAThenOpenB();

      await act(async () => late.reject(new Error('Aの変更に失敗')));

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await expectShareOf(shareB, '問題集B');
    });

    it('lets the open quiz be changed, and keeps its own progress', async () => {
      const { user, quizRepository, quizB, shareA, shareB, late } = await startOnAThenOpenB();
      const stoppingB = deferred<QuizShare | null>();
      vi.spyOn(quizRepository, 'disableShare').mockReturnValue(
        stoppingB.promise as Promise<QuizShare>,
      );
      const stopButton = screen.getByRole('button', { name: '共有を停止' });
      expect(stopButton).toBeEnabled();
      await user.click(stopButton);
      expect(quizRepository.disableShare).toHaveBeenCalledWith(quizB.id, expect.any(String));

      await act(async () => late.resolve(shareA));
      expect(stopButton).toBeDisabled();

      await act(async () => stoppingB.resolve({ ...shareB, isActive: false }));
      expect(await screen.findByText('共有停止中')).toBeInTheDocument();
    });
  });

  it.each(['succeeds', 'fails'])(
    'waits for an unfinished change when the same quiz is reopened, and it %s',
    async (result) => {
      const { user, quizRepository, owner, quizA, shareA, show } = await setup();
      const gate = deferred<void>();
      const disable = quizRepository.disableShare.bind(quizRepository);
      vi.spyOn(quizRepository, 'disableShare').mockImplementation(async (id, userId) => {
        await gate.promise;
        return disable(id, userId);
      });
      show(quizA);
      await user.click(await screen.findByRole('button', { name: '共有を停止' }));
      show(null);
      show(quizA);
      expect(await screen.findByText('共有リンクを準備しています...')).toBeInTheDocument();
      expect(screen.queryByText('共有中')).not.toBeInTheDocument();

      if (result === 'succeeds') {
        await act(async () => gate.resolve());
        expect(await screen.findByText('共有停止中')).toBeInTheDocument();
        expect((await quizRepository.getShare(quizA.id, owner.id))?.isActive).toBe(false);
      } else {
        await act(async () => gate.reject(new Error('停止に失敗')));
        await expectShareOf(shareA, '問題集A');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      }
    },
  );

  describe('while the first link is still being created', () => {
    /** 未共有の問題集を開き、最初の作成が終わる前に閉じて開き直す。 */
    async function reopenWhileCreating() {
      const context = await setup();
      const { quizRepository, owner, show } = context;
      const quiz = await seedQuiz({ quizRepository }, owner.id, { title: '未共有の問題集' });
      const gate = deferred<void>();
      const enable = quizRepository.enableShare.bind(quizRepository);
      const enableShare = vi
        .spyOn(quizRepository, 'enableShare')
        .mockImplementationOnce(async (id, userId) => {
          await gate.promise;
          return enable(id, userId);
        });
      show(quiz);
      await waitFor(() => expect(enableShare).toHaveBeenCalledTimes(1));
      show(null);
      show(quiz);
      await act(async () => {});
      return { ...context, quiz, gate, enableShare };
    }

    it('waits for it when reopened, so that stopping is not undone later', async () => {
      const { user, quizRepository, owner, quiz, gate, enableShare } = await reopenWhileCreating();
      expect(screen.getByText('共有リンクを準備しています...')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '共有を停止' })).not.toBeInTheDocument();

      await act(async () => gate.resolve());
      await user.click(await screen.findByRole('button', { name: '共有を停止' }));

      expect(await screen.findByText('共有停止中')).toBeInTheDocument();
      expect((await quizRepository.getShare(quiz.id, owner.id))?.isActive).toBe(false);
      expect(enableShare).toHaveBeenCalledTimes(1);
    });

    it('tries again when reopened if it fails', async () => {
      const { quizRepository, owner, quiz, gate, enableShare } = await reopenWhileCreating();

      await act(async () => gate.reject(new Error('作成に失敗')));

      await waitFor(() => expect(screen.getByLabelText('共有URL')).toBeInTheDocument());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(enableShare).toHaveBeenCalledTimes(2);
      expect((await quizRepository.getShare(quiz.id, owner.id))?.isActive).toBe(true);
    });
  });

  it('can create the link by reopening after a failure was shown', async () => {
    const { quizRepository, owner, show } = await setup();
    const quiz = await seedQuiz({ quizRepository }, owner.id, { title: '未共有の問題集' });
    vi.spyOn(quizRepository, 'enableShare').mockRejectedValueOnce(new Error('作成に失敗'));
    show(quiz);
    expect(await screen.findByRole('alert')).toHaveTextContent('作成に失敗');

    show(null);
    show(quiz);

    expect(await screen.findByLabelText('共有URL')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('checks and creates the link only once under StrictMode', async () => {
    const { quizRepository, owner } = await setup();
    const quiz = await seedQuiz({ quizRepository }, owner.id, { title: '未共有の問題集' });
    const getShare = vi.spyOn(quizRepository, 'getShare');
    const enableShare = vi.spyOn(quizRepository, 'enableShare');
    render(
      <StrictMode>
        <ShareQuizModal
          quiz={{ id: quiz.id, title: quiz.title, questionCount: quiz.questions.length }}
          userId={owner.id}
          quizRepository={quizRepository}
          onClose={vi.fn()}
        />
      </StrictMode>,
    );

    expect(await screen.findByLabelText('共有URL')).toBeInTheDocument();
    expect(getShare).toHaveBeenCalledTimes(1);
    expect(enableShare).toHaveBeenCalledTimes(1);
  });
});

describe('ShareQuizModal: backdrop', () => {
  it('closes only when the press starts and ends on the backdrop', async () => {
    const user = userEvent.setup();
    const repositories = createTestRepositories();
    const owner = await signUpUser(repositories);
    const quiz = await seedQuiz(repositories, owner.id);
    const onClose = vi.fn();
    render(
      <ShareQuizModal
        quiz={{ id: quiz.id, title: quiz.title, questionCount: quiz.questions.length }}
        userId={owner.id}
        quizRepository={repositories.quizRepository}
        onClose={onClose}
      />,
    );
    const urlInput = await screen.findByLabelText('共有URL');
    const dialog = screen.getByRole('dialog');
    const backdrop = dialog.parentElement!;

    // URL を選択しながら、背景で離す
    await user.pointer([
      { keys: '[MouseLeft>]', target: urlInput },
      { pointerName: 'mouse', target: backdrop },
      { keys: '[/MouseLeft]', target: backdrop },
    ]);
    expect(onClose).not.toHaveBeenCalled();

    await user.pointer([
      { keys: '[MouseLeft>]', target: backdrop },
      { pointerName: 'mouse', target: urlInput, offset: 0 },
      { keys: '[/MouseLeft]', target: urlInput, offset: 0 },
    ]);
    expect(onClose).not.toHaveBeenCalled();

    await user.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    await user.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
