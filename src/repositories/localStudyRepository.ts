import { normalizeSessionAnswers } from '../domain/quizSession';
import { summarizeWeakQuestionsByQuiz } from '../domain/studyFilters';
import type { QuestionStat, QuizSession, QuizWeakSummary, SaveQuizSessionInput } from '../domain/types';
import type { RecordAnswerInput, StudyRepository } from './types';

const STUDY_STORAGE_KEYS = {
  STATS: 'csv_quiz_studio_question_stats',
  SESSIONS: 'csv_quiz_studio_quiz_sessions',
} as const;

/** 問題ごとに覚えておく解答 ID の数。DB の record_question_answer と同じ値にする。 */
const RECENT_ANSWER_ID_LIMIT = 10;

interface StoredQuestionStat extends QuestionStat {
  userId: string;
  /** 最近数えた解答の ID（新しい順）。Issue #45 より前の行には無い */
  recentAnswerIds?: string[];
}

interface StoredQuizSession extends QuizSession {
  userId: string;
}

function readList<T>(key: string): T[] {
  const raw = localStorage.getItem(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, value: T[]): void {
  localStorage.setItem(key, JSON.stringify(value));
}

function toPublicStat({
  userId: _userId,
  recentAnswerIds: _recentAnswerIds,
  ...stat
}: StoredQuestionStat): QuestionStat {
  return stat;
}

function toPublicSession({ userId: _userId, ...session }: StoredQuizSession): QuizSession {
  return { ...session, answers: normalizeSessionAnswers(session.answers) };
}

/** 問題集の削除に合わせて、その問題集の成績と中断セッションを消す（DB の on delete cascade 相当）。 */
export function purgeLocalStudyData(quizId: string): void {
  const stats = readList<StoredQuestionStat>(STUDY_STORAGE_KEYS.STATS);
  const nextStats = stats.filter((s) => s.quizId !== quizId);
  if (nextStats.length !== stats.length) writeList(STUDY_STORAGE_KEYS.STATS, nextStats);

  const sessions = readList<StoredQuizSession>(STUDY_STORAGE_KEYS.SESSIONS);
  const nextSessions = sessions.filter((s) => s.quizId !== quizId);
  if (nextSessions.length !== sessions.length) writeList(STUDY_STORAGE_KEYS.SESSIONS, nextSessions);
}

/** 1問ごとの削除に合わせて、その問題の成績を消す（DB の on delete cascade 相当）。 */
export function purgeLocalQuestionStats(questionIds: readonly string[]): void {
  if (questionIds.length === 0) return;
  const stats = readList<StoredQuestionStat>(STUDY_STORAGE_KEYS.STATS);
  writeList(
    STUDY_STORAGE_KEYS.STATS,
    stats.filter((s) => !questionIds.includes(s.questionId)),
  );
}

export class LocalStudyRepository implements StudyRepository {
  async recordAnswer(userId: string, input: RecordAnswerInput): Promise<void> {
    const stats = readList<StoredQuestionStat>(STUDY_STORAGE_KEYS.STATS);
    const now = new Date().toISOString();
    const index = stats.findIndex((s) => s.userId === userId && s.questionId === input.questionId);
    const correctIncrement = input.isCorrect ? 1 : 0;
    const countedIds = stats[index]?.recentAnswerIds ?? [];
    if (input.answerId && countedIds.includes(input.answerId)) return;
    const recentAnswerIds = input.answerId
      ? [input.answerId, ...countedIds].slice(0, RECENT_ANSWER_ID_LIMIT)
      : countedIds;

    if (index >= 0) {
      const current = stats[index];
      stats[index] = {
        ...current,
        attemptsCount: current.attemptsCount + 1,
        correctCount: current.correctCount + correctIncrement,
        lastIsCorrect: input.isCorrect,
        lastAnsweredAt: now,
        recentAnswerIds,
      };
    } else {
      stats.push({
        userId,
        quizId: input.quizId,
        questionId: input.questionId,
        attemptsCount: 1,
        correctCount: correctIncrement,
        lastIsCorrect: input.isCorrect,
        lastAnsweredAt: now,
        recentAnswerIds,
      });
    }
    writeList(STUDY_STORAGE_KEYS.STATS, stats);
  }

  async listStats(userId: string, quizId: string): Promise<QuestionStat[]> {
    return readList<StoredQuestionStat>(STUDY_STORAGE_KEYS.STATS)
      .filter((s) => s.userId === userId && s.quizId === quizId)
      .map(toPublicStat);
  }

  async listWeakSummaries(userId: string): Promise<QuizWeakSummary[]> {
    const stats = readList<StoredQuestionStat>(STUDY_STORAGE_KEYS.STATS).filter((s) => s.userId === userId);
    return summarizeWeakQuestionsByQuiz(stats);
  }

  async getSession(userId: string, quizId: string): Promise<QuizSession | null> {
    const found = readList<StoredQuizSession>(STUDY_STORAGE_KEYS.SESSIONS).find(
      (s) => s.userId === userId && s.quizId === quizId,
    );
    return found ? toPublicSession(found) : null;
  }

  async listSessions(userId: string): Promise<QuizSession[]> {
    return readList<StoredQuizSession>(STUDY_STORAGE_KEYS.SESSIONS)
      .filter((s) => s.userId === userId)
      .map(toPublicSession);
  }

  async saveSession(userId: string, session: SaveQuizSessionInput): Promise<void> {
    const sessions = readList<StoredQuizSession>(STUDY_STORAGE_KEYS.SESSIONS).filter(
      (s) => !(s.userId === userId && s.quizId === session.quizId),
    );
    sessions.push({ ...session, userId, updatedAt: new Date().toISOString() });
    writeList(STUDY_STORAGE_KEYS.SESSIONS, sessions);
  }

  async deleteSession(userId: string, quizId: string): Promise<void> {
    const sessions = readList<StoredQuizSession>(STUDY_STORAGE_KEYS.SESSIONS);
    const next = sessions.filter((s) => !(s.userId === userId && s.quizId === quizId));
    if (next.length !== sessions.length) writeList(STUDY_STORAGE_KEYS.SESSIONS, next);
  }
}
