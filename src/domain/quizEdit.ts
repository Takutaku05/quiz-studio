import { type CsvValidationError, REQUIRED_CSV_HEADERS, validateQuestionRows } from './csvParser';
import type { AnswerNumber, ParsedQuestion, Question, Quiz, QuizUpdate } from './types';

// 保存済みの問題集への変更を、変えた問題だけの QuizUpdate にまとめる（docs/requirements-quiz-edit.md）。
// 画面は入力欄の内容（QuestionDraft）から、MCP サーバーは部分的な修正（QuizPatch）から作る。

export const BLANK_TITLE_MESSAGE = '問題集タイトルを入力してください。';
export const NO_QUESTIONS_LEFT_MESSAGE = '問題は1問以上必要です。';

/** 検証前の問題。正解番号は範囲外の値も入りうる。 */
export type QuestionInput = Omit<ParsedQuestion, 'correctAnswers'> & {
  correctAnswers: readonly number[];
};

type QuestionValidation =
  | { ok: true; question: ParsedQuestion }
  | { ok: false; errors: CsvValidationError[] };

/** インポートと同じルールで1問を検証し、前後の空白などをそろえる。 */
function validateQuestion(input: QuestionInput): QuestionValidation {
  const result = validateQuestionRows(
    [...REQUIRED_CSV_HEADERS],
    [
      {
        rowNumber: 1,
        data: {
          question: input.question,
          choice1: input.choice1,
          choice2: input.choice2,
          choice3: input.choice3 ?? '',
          choice4: input.choice4 ?? '',
          answer: input.correctAnswers.join(','),
          explanation: input.explanation ?? '',
        },
      },
    ],
  );
  return result.ok
    ? { ok: true, question: result.questions[0] }
    : { ok: false, errors: result.errors };
}

function isSameQuestion(a: ParsedQuestion, b: ParsedQuestion): boolean {
  return (
    a.question === b.question &&
    a.choice1 === b.choice1 &&
    a.choice2 === b.choice2 &&
    a.choice3 === b.choice3 &&
    a.choice4 === b.choice4 &&
    a.explanation === b.explanation &&
    a.correctAnswers.join() === b.correctAnswers.join()
  );
}

function hasUpdate(update: QuizUpdate): boolean {
  return (
    update.title !== undefined ||
    update.updated.length > 0 ||
    update.added.length > 0 ||
    update.deletedIds.length > 0
  );
}

/** 編集画面の、1問分の入力欄の内容。 */
export interface QuestionDraft {
  /** 画面での目印。保存済みの問題は問題 ID と同じ */
  key: string;
  /** まだ保存していない問題は null */
  id: string | null;
  question: string;
  choice1: string;
  choice2: string;
  choice3: string;
  choice4: string;
  correctAnswers: AnswerNumber[];
  explanation: string;
  /** 保存すると削除される */
  deleted: boolean;
}

export function toQuestionDraft(question: Question): QuestionDraft {
  return {
    key: question.id,
    id: question.id,
    question: question.question,
    choice1: question.choice1,
    choice2: question.choice2,
    choice3: question.choice3 ?? '',
    choice4: question.choice4 ?? '',
    correctAnswers: question.correctAnswers,
    explanation: question.explanation ?? '',
    deleted: false,
  };
}

export function createEmptyDraft(key: string): QuestionDraft {
  return {
    key,
    id: null,
    question: '',
    choice1: '',
    choice2: '',
    choice3: '',
    choice4: '',
    correctAnswers: [],
    explanation: '',
    deleted: false,
  };
}

function isDraftEdited(draft: QuestionDraft, original: Question): boolean {
  const before = toQuestionDraft(original);
  return (
    draft.question !== before.question ||
    draft.choice1 !== before.choice1 ||
    draft.choice2 !== before.choice2 ||
    draft.choice3 !== before.choice3 ||
    draft.choice4 !== before.choice4 ||
    draft.explanation !== before.explanation ||
    draft.correctAnswers.join() !== before.correctAnswers.join()
  );
}

/** 画面に、まだ保存していない変更があるか。 */
export function hasDraftChanges(
  quiz: Quiz,
  title: string,
  drafts: readonly QuestionDraft[],
): boolean {
  if (title !== quiz.title) return true;
  const originals = new Map(quiz.questions.map((q) => [q.id, q]));
  return drafts.some((draft) => {
    const original = draft.id === null ? undefined : originals.get(draft.id);
    return !original || draft.deleted || isDraftEdited(draft, original);
  });
}

export type QuizUpdateResult =
  /** `update` が null なら、空白の違いだけで、保存する変更は無い */
  | { ok: true; update: QuizUpdate | null }
  | {
      ok: false;
      titleError: string | null;
      /** `QuestionDraft.key` ごとの理由 */
      questionErrors: Record<string, string[]>;
      formError: string | null;
    };

/** 画面では項目名が見えているので、`問題文(question)` のような CSV の列名を除く。 */
function removeColumnName(message: string): string {
  return message.replace(/\((?:question|choice[1-4]|answer)\)/g, '');
}

/**
 * 編集画面の内容から、保存する変更を作る。
 * 触っていない問題と削除する問題は検証しない（ほかの問題の保存を妨げないため）。
 */
export function buildQuizUpdate(
  quiz: Quiz,
  title: string,
  drafts: readonly QuestionDraft[],
): QuizUpdateResult {
  const originals = new Map(quiz.questions.map((q) => [q.id, q]));
  const update: QuizUpdate = {
    expectedVersion: quiz.version,
    updated: [],
    added: [],
    deletedIds: [],
  };
  const questionErrors: Record<string, string[]> = {};

  for (const draft of drafts) {
    if (draft.deleted) {
      if (draft.id !== null) update.deletedIds.push(draft.id);
      continue;
    }
    const original = draft.id === null ? undefined : originals.get(draft.id);
    if (original && !isDraftEdited(draft, original)) continue;

    const result = validateQuestion(draft);
    if (!result.ok) {
      questionErrors[draft.key] = result.errors.map((error) => removeColumnName(error.message));
    } else if (draft.id === null) {
      update.added.push(result.question);
    } else if (!original || !isSameQuestion(result.question, original)) {
      update.updated.push({ id: draft.id, ...result.question });
    }
  }

  const trimmedTitle = title.trim();
  if (trimmedTitle !== quiz.title) update.title = trimmedTitle;
  const titleError = trimmedTitle ? null : BLANK_TITLE_MESSAGE;
  const formError = drafts.every((draft) => draft.deleted) ? NO_QUESTIONS_LEFT_MESSAGE : null;
  if (titleError || formError || Object.keys(questionErrors).length > 0) {
    return { ok: false, titleError, questionErrors, formError };
  }
  return { ok: true, update: hasUpdate(update) ? update : null };
}

/** AI からの変更の依頼。修正は、変えたい項目だけを持つ。 */
export interface QuizPatch {
  title?: string;
  updated?: Array<{ id: string; changes: Partial<QuestionInput> }>;
  added?: QuestionInput[];
  deletedIds?: string[];
}

export interface QuizPatchError {
  /** どの問題か（例: `3問目`、`追加する1問目`） */
  label?: string;
  field?: string;
  message: string;
}

export type QuizPatchResult =
  | { ok: true; update: QuizUpdate }
  | { ok: false; errors: QuizPatchError[] };

/** 今の内容に部分的な修正を重ね、保存する変更を作る。渡されなかった問題・項目は変えない。 */
export function buildQuizUpdateFromPatch(quiz: Quiz, patch: QuizPatch): QuizPatchResult {
  const { updated = [], added = [], deletedIds = [] } = patch;
  const errors: QuizPatchError[] = [];
  const update: QuizUpdate = {
    expectedVersion: quiz.version,
    updated: [],
    added: [],
    deletedIds: [...deletedIds],
  };

  const title = patch.title?.trim();
  if (title === '') {
    errors.push({ message: BLANK_TITLE_MESSAGE });
  } else if (title !== undefined && title !== quiz.title) {
    update.title = title;
  }

  const positions = new Map(quiz.questions.map((q, index) => [q.id, index]));
  const seen = new Set<string>();
  for (const id of [...updated.map((item) => item.id), ...deletedIds]) {
    if (!positions.has(id)) {
      errors.push({ message: `問題 ID「${id}」は、この問題集にありません。` });
    } else if (seen.has(id)) {
      errors.push({ message: `問題 ID「${id}」が2回以上指定されています。1つにまとめてください。` });
    }
    seen.add(id);
  }

  const validate = (input: QuestionInput, label: string): ParsedQuestion | null => {
    const result = validateQuestion(input);
    if (result.ok) return result.question;
    errors.push(...result.errors.map(({ field, message }) => ({ label, field, message })));
    return null;
  };

  for (const { id, changes } of updated) {
    const position = positions.get(id);
    if (position === undefined) continue;
    const original = quiz.questions[position];
    const question = validate({ ...original, ...changes }, `${position + 1}問目`);
    if (question && !isSameQuestion(question, original)) update.updated.push({ id, ...question });
  }
  added.forEach((input, index) => {
    const question = validate(input, `追加する${index + 1}問目`);
    if (question) update.added.push(question);
  });

  if (errors.length === 0) {
    if (quiz.questions.length - deletedIds.length + added.length < 1) {
      errors.push({ message: NO_QUESTIONS_LEFT_MESSAGE });
    } else if (!hasUpdate(update)) {
      errors.push({ message: '変更する内容がありません。' });
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, update };
}
