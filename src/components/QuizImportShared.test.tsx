import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CHATGPT_PROJECT_PROMPT } from '../domain/chatgptPrompt';
import {
  PROMPT_MANUAL_COPY_FALLBACK_NOTICE,
  PromptPreviewBox,
  QuizImportFeedback,
  QuizTextPastePanel,
} from './QuizImportShared';

describe('PromptPreviewBox', () => {
  it('shows the prompt read-only and selects all of it on focus for a manual copy', () => {
    render(<PromptPreviewBox textareaId="prompt" fallbackNotice={null} />);
    const textarea = screen.getByLabelText<HTMLTextAreaElement>('ChatGPT用プロンプト本文');
    expect(textarea).toHaveValue(CHATGPT_PROJECT_PROMPT);
    expect(textarea).toHaveAttribute('readonly');

    // userEvent の Tab はそれだけで全選択するため、フォーカスだけを当てる
    act(() => textarea.focus());

    expect(textarea.selectionStart).toBe(0);
    expect(textarea.selectionEnd).toBe(textarea.value.length);
  });

  it('shows the manual copy notice only when given', () => {
    const { rerender } = render(<PromptPreviewBox textareaId="prompt" fallbackNotice={null} />);
    expect(screen.queryByText(PROMPT_MANUAL_COPY_FALLBACK_NOTICE)).not.toBeInTheDocument();

    rerender(
      <PromptPreviewBox
        textareaId="prompt"
        fallbackNotice={PROMPT_MANUAL_COPY_FALLBACK_NOTICE}
      />,
    );
    expect(screen.getByText(PROMPT_MANUAL_COPY_FALLBACK_NOTICE)).toBeInTheDocument();
  });
});

describe('QuizTextPastePanel', () => {
  function renderPanel(props: Partial<Parameters<typeof QuizTextPastePanel>[0]> = {}) {
    const onChangeText = vi.fn();
    const onPasteFromClipboard = vi.fn();
    render(
      <QuizTextPastePanel
        inputId="quiz-text"
        pastedText=""
        clipboardNotice={null}
        onChangeText={onChangeText}
        onPasteFromClipboard={onPasteFromClipboard}
        {...props}
      />,
    );
    return { onChangeText, onPasteFromClipboard, user: userEvent.setup() };
  }

  it('reports typed text and clipboard requests', async () => {
    const { onChangeText, onPasteFromClipboard, user } = renderPanel();

    await user.type(screen.getByLabelText(/問題データ（JSON \/ CSV テキスト）/), 'x');
    expect(onChangeText).toHaveBeenCalledWith('x');

    await user.click(screen.getByRole('button', { name: 'クリップボードから貼り付け' }));
    expect(onPasteFromClipboard).toHaveBeenCalledTimes(1);
  });

  it('offers to clear only when there is text', () => {
    renderPanel();
    expect(screen.queryByRole('button', { name: '入力をクリア' })).not.toBeInTheDocument();
  });

  it('clears the text', async () => {
    const { onChangeText, user } = renderPanel({ pastedText: 'question,answer' });
    await user.click(screen.getByRole('button', { name: '入力をクリア' }));
    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('shows why the clipboard could not be read', () => {
    renderPanel({ clipboardNotice: 'クリップボードが空です。' });
    expect(screen.getByText('クリップボードが空です。')).toBeInTheDocument();
  });
});

describe('QuizImportFeedback', () => {
  const LOADED = /問の問題を読み込みました/;

  it('shows nothing before any data is given', () => {
    const { container } = render(
      <QuizImportFeedback errors={[]} questionCount={0} rowLabelUnit="行目" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows that a file is being read', () => {
    render(<QuizImportFeedback parsing errors={[]} questionCount={0} rowLabelUnit="行目" />);
    expect(screen.getByText('ファイルを読み込み中...')).toBeInTheDocument();
  });

  it('shows how many questions were read', () => {
    render(<QuizImportFeedback errors={[]} questionCount={12} rowLabelUnit="行目" />);
    expect(screen.getByText('12問の問題を読み込みました。')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['行目', '問目'] as const)(
    'lists every error with its position in "%s" and hides the success message',
    (rowLabelUnit) => {
      render(
        <QuizImportFeedback
          errors={[
            { row: 2, message: '問題文が空欄です' },
            { row: 2, message: '選択肢1が空欄です' },
          ]}
          questionCount={5}
          rowLabelUnit={rowLabelUnit}
        />,
      );
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('読み込みエラーがあります（2件）');
      expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        `2${rowLabelUnit}: 問題文が空欄です`,
        `2${rowLabelUnit}: 選択肢1が空欄です`,
      ]);
      expect(screen.queryByText(LOADED)).not.toBeInTheDocument();
    },
  );
});
