import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AnswerNumber,
  ImportSharedQuizResult,
  Question,
  Quiz,
  QuizShare,
  QuizSummary,
  QuizUpdate,
  SharedQuizSummary,
} from '../domain/types';
import { validateQuizInput, validateQuizTitle } from './inputValidation';
import { QuizUpdateError, type QuizUpdateErrorReason } from './quizUpdateError';
import type { CreateQuizInput, QuizRepository } from './types';

interface QuestionRow {
  id: string;
  quiz_id: string;
  order_index: number;
  question: string;
  choice1: string;
  choice2: string;
  choice3: string | null;
  choice4: string | null;
  correct_answers: number[];
  explanation: string | null;
}

interface QuizRow {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  version: number;
  questions: QuestionRow[] | null;
}

interface QuizShareRow {
  id: string;
  quiz_id: string;
  token: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

function toQuizShare(row: QuizShareRow): QuizShare {
  return {
    id: row.id,
    quizId: row.quiz_id,
    token: row.token,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface QuizSummaryRow {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  /** PostgREST の埋め込みカウント（questions(count)） */
  questions: Array<{ count: number }> | null;
}

/** 一覧用: 問題本文・選択肢・解説は取得せず、問題数だけを埋め込みで数える。 */
const QUIZ_SUMMARY_SELECT = 'id, user_id, title, created_at, questions(count)';

function toQuizSummary(row: QuizSummaryRow): QuizSummary {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    createdAt: row.created_at,
    questionCount: row.questions?.[0]?.count ?? 0,
  };
}

const QUIZ_SELECT =
  'id, user_id, title, created_at, version, questions(id, quiz_id, order_index, question, choice1, choice2, choice3, choice4, correct_answers, explanation)';

function toQuestion(row: QuestionRow): Question {
  return {
    id: row.id,
    quizId: row.quiz_id,
    orderIndex: row.order_index,
    question: row.question,
    choice1: row.choice1,
    choice2: row.choice2,
    choice3: row.choice3,
    choice4: row.choice4,
    correctAnswers: row.correct_answers as AnswerNumber[],
    explanation: row.explanation,
  };
}

function toQuiz(row: QuizRow): Quiz {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    createdAt: row.created_at,
    version: row.version,
    questions: (row.questions ?? [])
      .map(toQuestion)
      .sort((a, b) => a.orderIndex - b.orderIndex),
  };
}

/** DB 関数 update_quiz が、利用者に見せるために付けるエラーコード。 */
const UPDATE_ERROR_REASONS: Record<string, QuizUpdateErrorReason> = {
  PT400: 'invalid',
  PT404: 'not_found',
  PT409: 'conflict',
};

export class SupabaseQuizRepository implements QuizRepository {
  constructor(private readonly client: SupabaseClient) {}

  async listSummariesByUser(userId: string): Promise<QuizSummary[]> {
    const { data, error } = await this.client
      .from('quizzes')
      .select(QUIZ_SUMMARY_SELECT)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as QuizSummaryRow[]).map(toQuizSummary);
  }

  async getById(quizId: string, userId: string): Promise<Quiz | null> {
    const { data, error } = await this.client
      .from('quizzes')
      .select(QUIZ_SELECT)
      .eq('id', quizId)
      .eq('user_id', userId)
      .maybeSingle();
    // Invalid UUIDs in the URL produce a 22P02 error; treat as "not found".
    if (error) {
      if (error.code === '22P02') return null;
      throw new Error(error.message);
    }
    return data ? toQuiz(data as unknown as QuizRow) : null;
  }

  /**
   * 問題集を保存し、ID だけを返す。`create` と違って読み直さないため、保存できたのに失敗として
   * 扱うことを避けられる（MCP サーバーでは、AI の再実行で二重に保存されるのを防ぐ）。
   */
  async insert(input: CreateQuizInput): Promise<string> {
    const title = validateQuizInput(input);

    const { data: quizId, error } = await this.client.rpc('create_quiz_with_questions', {
      p_title: title,
      p_questions: input.questions,
    });
    if (error) throw new Error(error.message);
    return quizId as string;
  }

  async create(userId: string, input: CreateQuizInput): Promise<Quiz> {
    const quizId = await this.insert(input);

    const created = await this.getById(quizId, userId);
    if (!created) throw new Error('問題集の保存に失敗しました。');
    return created;
  }

  async update(quizId: string, _userId: string, update: QuizUpdate): Promise<number> {
    const { data, error } = await this.client.rpc('update_quiz', {
      p_quiz_id: quizId,
      p_expected_version: update.expectedVersion,
      p_title: update.title === undefined ? null : validateQuizTitle(update.title),
      p_updated: update.updated,
      p_added: update.added,
      p_deleted_ids: update.deletedIds,
    });
    if (error) {
      const reason = UPDATE_ERROR_REASONS[error.code];
      if (reason) throw new QuizUpdateError(reason, error.message);
      // An invalid UUID cannot belong to any quiz or question.
      if (error.code === '22P02') throw new QuizUpdateError('not_found');
      throw new Error(error.message);
    }
    return data as number;
  }

  async delete(quizId: string, userId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('quizzes')
      .delete()
      .eq('id', quizId)
      .eq('user_id', userId)
      .select('id');
    if (error) {
      if (error.code === '22P02') return false;
      throw new Error(error.message);
    }
    return (data ?? []).length > 0;
  }

  async getShare(quizId: string, userId: string): Promise<QuizShare | null> {
    const { data, error } = await this.client
      .from('quiz_shares')
      .select('id, quiz_id, token, is_active, created_at, updated_at')
      .eq('quiz_id', quizId)
      .eq('owner_id', userId)
      .maybeSingle();
    if (error) {
      if (error.code === '22P02') return null;
      throw new Error(error.message);
    }
    return data ? toQuizShare(data as QuizShareRow) : null;
  }

  async enableShare(quizId: string, _userId: string): Promise<QuizShare> {
    const { data, error } = await this.client.rpc('enable_quiz_share', {
      p_quiz_id: quizId,
    });
    if (error || !data) {
      throw new Error(error?.message ?? '共有リンクの作成に失敗しました。');
    }
    return data as QuizShare;
  }

  async disableShare(quizId: string, _userId: string): Promise<QuizShare> {
    const { data, error } = await this.client.rpc('disable_quiz_share', {
      p_quiz_id: quizId,
    });
    if (error || !data) {
      throw new Error(error?.message ?? '共有の停止に失敗しました。');
    }
    return data as QuizShare;
  }

  async regenerateShare(quizId: string, _userId: string): Promise<QuizShare> {
    const { data, error } = await this.client.rpc('regenerate_quiz_share', {
      p_quiz_id: quizId,
    });
    if (error || !data) {
      throw new Error(error?.message ?? '共有リンクの再発行に失敗しました。');
    }
    return data as QuizShare;
  }

  async getSharedQuizSummary(token: string): Promise<SharedQuizSummary | null> {
    const trimmed = token.trim();
    if (!trimmed) return null;
    const { data, error } = await this.client.rpc('get_shared_quiz_summary', {
      p_token: trimmed,
    });
    if (error) throw new Error(error.message);
    return (data as SharedQuizSummary | null) ?? null;
  }

  async importByShareToken(token: string, _userId: string): Promise<ImportSharedQuizResult> {
    const trimmed = token.trim();
    if (!trimmed) {
      throw new Error('共有リンクが見つからないか、共有が停止されています。');
    }
    const { data, error } = await this.client.rpc('import_shared_quiz', {
      p_token: trimmed,
    });
    if (error || !data) {
      throw new Error(error?.message ?? '共有問題集のインポートに失敗しました。');
    }
    return data as ImportSharedQuizResult;
  }
}
