import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
