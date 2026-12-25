import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeSessionAnswers } from '../domain/quizSession';
import { PermanentWriteError } from '../lib/writeQueue';
import type {
  AnswerNumber,
  QuestionStat,
  QuizMode,
  QuizSession,
  QuizWeakSummary,
  ReviewFilter,
  SaveQuizSessionInput,
} from '../domain/types';
import type { RecordAnswerInput, StudyRepository } from './types';

interface QuestionStatRow {
  quiz_id: string;
  question_id: string;
  attempts_count: number;
  correct_count: number;
  last_is_correct: boolean;
  last_answered_at: string;
}

interface QuizWeakSummaryRow {
  quiz_id: string;
  answered_count: number;
  weak_count: number;
}

interface QuizSessionRow {
  quiz_id: string;
  mode: QuizMode;
  target_filter: ReviewFilter;
  shuffle_questions: boolean;
  shuffle_choices: boolean;
  question_ids: string[];
  choices_order: Record<string, AnswerNumber[]>;
  /** 番号の配列。Issue #48 より前の行は番号1つ */
  answers: Record<string, AnswerNumber[] | AnswerNumber> | null;
  current_index: number;
  updated_at: string;
}

const STAT_COLUMNS =
  'quiz_id, question_id, attempts_count, correct_count, last_is_correct, last_answered_at';
const SESSION_COLUMNS =
  'quiz_id, mode, target_filter, shuffle_questions, shuffle_choices, question_ids, choices_order, answers, current_index, updated_at';

/** Postgres "invalid_text_representation" — e.g. a malformed UUID in the URL. */
const INVALID_TEXT_REPRESENTATION = '22P02';

/**
 * 保存の失敗を例外にする。未ログイン・権限なし・入力不正などの 4xx は、再試行しても変わらないものとして扱う。
 * 408（タイムアウト）と 429（回数制限）は時間をおけば成功しうる。応答が届かなかったときの status は 0。
 */
function toWriteError(message: string, status: number): Error {
  const isPermanent = status >= 400 && status < 500 && status !== 408 && status !== 429;
  return isPermanent ? new PermanentWriteError(message) : new Error(message);
}

/** signal が中断されたら、送信中の通信を実際に止める。 */
function withSignal<T extends { abortSignal(signal: AbortSignal): T }>(
  request: T,
  signal: AbortSignal | undefined,
): T {
  return signal ? request.abortSignal(signal) : request;
}

function toQuestionStat(row: QuestionStatRow): QuestionStat {
  return {
    quizId: row.quiz_id,
    questionId: row.question_id,
    attemptsCount: row.attempts_count,
    correctCount: row.correct_count,
    lastIsCorrect: row.last_is_correct,
    lastAnsweredAt: row.last_answered_at,
  };
}

function toQuizSession(row: QuizSessionRow): QuizSession {
  return {
    quizId: row.quiz_id,
    mode: row.mode,
    targetFilter: row.target_filter,
    shuffleQuestions: row.shuffle_questions,
    shuffleChoices: row.shuffle_choices,
    questionIds: row.question_ids,
    choicesOrder: row.choices_order,
    answers: normalizeSessionAnswers(row.answers),
    currentIndex: row.current_index,
    updatedAt: row.updated_at,
  };
}

export class SupabaseStudyRepository implements StudyRepository {
  constructor(private readonly client: SupabaseClient) {}

  async recordAnswer(
    _userId: string,
    input: RecordAnswerInput,
    signal?: AbortSignal,
  ): Promise<void> {
    const request = this.client.rpc('record_question_answer', {
      p_quiz_id: input.quizId,
      p_question_id: input.questionId,
      p_is_correct: input.isCorrect,
      p_answer_id: input.answerId,
    });
    const { error, status } = await withSignal(request, signal);
    if (error) throw toWriteError(error.message, status);
  }

  async listStats(userId: string, quizId: string): Promise<QuestionStat[]> {
    const { data, error } = await this.client
      .from('question_stats')
      .select(STAT_COLUMNS)
      .eq('user_id', userId)
      .eq('quiz_id', quizId);
    if (error) {
      if (error.code === INVALID_TEXT_REPRESENTATION) return [];
      throw new Error(error.message);
    }
    return ((data ?? []) as QuestionStatRow[]).map(toQuestionStat);
  }

  /** DB 側で問題集ごとに集計するので、成績の行数が PostgREST の取得上限を超えても切り捨てられない。 */
  async listWeakSummaries(_userId: string): Promise<QuizWeakSummary[]> {
    const { data, error } = await this.client.rpc('list_quiz_weak_summaries');
    if (error) throw new Error(error.message);
    return ((data ?? []) as QuizWeakSummaryRow[]).map((row) => ({
      quizId: row.quiz_id,
      answeredCount: row.answered_count,
      weakCount: row.weak_count,
    }));
  }

  async getSession(userId: string, quizId: string): Promise<QuizSession | null> {
    const { data, error } = await this.client
      .from('quiz_sessions')
      .select(SESSION_COLUMNS)
      .eq('user_id', userId)
      .eq('quiz_id', quizId)
      .maybeSingle();
    if (error) {
      if (error.code === INVALID_TEXT_REPRESENTATION) return null;
      throw new Error(error.message);
    }
    return data ? toQuizSession(data as QuizSessionRow) : null;
  }

  async listSessions(userId: string): Promise<QuizSession[]> {
    const { data, error } = await this.client
      .from('quiz_sessions')
      .select(SESSION_COLUMNS)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return ((data ?? []) as QuizSessionRow[]).map(toQuizSession);
  }

  async saveSession(
    userId: string,
    session: SaveQuizSessionInput,
    signal?: AbortSignal,
  ): Promise<void> {
    const request = this.client.from('quiz_sessions').upsert(
      {
        user_id: userId,
        quiz_id: session.quizId,
        mode: session.mode,
        target_filter: session.targetFilter,
        shuffle_questions: session.shuffleQuestions,
        shuffle_choices: session.shuffleChoices,
        question_ids: session.questionIds,
        choices_order: session.choicesOrder,
        answers: session.answers,
        current_index: session.currentIndex,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,quiz_id' },
    );
    const { error, status } = await withSignal(request, signal);
    if (error) throw toWriteError(error.message, status);
  }

  async deleteSession(userId: string, quizId: string, signal?: AbortSignal): Promise<void> {
    const request = this.client
      .from('quiz_sessions')
      .delete()
      .eq('user_id', userId)
      .eq('quiz_id', quizId);
    const { error, status } = await withSignal(request, signal);
    if (error) throw toWriteError(error.message, status);
  }
}
