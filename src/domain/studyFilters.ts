import type { Question, QuestionStat, QuizWeakSummary, ReviewFilter } from './types';

/** 累積正答率がこの値以下の問題を「苦手」とする（ちょうど60%も含む）。 */
export const LOW_ACCURACY_THRESHOLD_PERCENT = 60;

export type StatsBasedFilter = Exclude<ReviewFilter, 'retry_wrong'>;

/** 整数演算で判定する（DB 関数 list_quiz_weak_summaries と同じ式）。 */
export function isLowAccuracy(stat: QuestionStat): boolean {
  if (stat.attemptsCount < 1) return false;
  return stat.correctCount * 100 <= LOW_ACCURACY_THRESHOLD_PERCENT * stat.attemptsCount;
}

function isRecentWrong(stat: QuestionStat): boolean {
  return stat.attemptsCount >= 1 && !stat.lastIsCorrect;
}

const PREDICATES: Record<Exclude<StatsBasedFilter, 'all'>, (stat: QuestionStat) => boolean> = {
  recent_wrong: isRecentWrong,
  low_accuracy: isLowAccuracy,
};

/** 出題対象で問題を絞り込む。元の並び順を保ち、成績のない（未回答の）問題は復習対象に含めない。 */
export function filterQuestionsByReview(
  questions: readonly Question[],
  stats: readonly QuestionStat[],
  filter: StatsBasedFilter,
): Question[] {
  if (filter === 'all') return [...questions];
  const predicate = PREDICATES[filter];
  const statsByQuestionId = new Map(stats.map((s) => [s.questionId, s]));
  return questions.filter((q) => {
    const stat = statsByQuestionId.get(q.id);
    return stat !== undefined && predicate(stat);
  });
}

export function countReviewTargets(
  questions: readonly Question[],
  stats: readonly QuestionStat[],
): Record<StatsBasedFilter, number> {
  return {
    all: questions.length,
    recent_wrong: filterQuestionsByReview(questions, stats, 'recent_wrong').length,
    low_accuracy: filterQuestionsByReview(questions, stats, 'low_accuracy').length,
  };
}

/** 成績を問題集ごとに集計する。回答済み（attemptsCount >= 1）の問題がある問題集だけを返す。 */
export function summarizeWeakQuestionsByQuiz(stats: readonly QuestionStat[]): QuizWeakSummary[] {
  const byQuiz = new Map<string, QuizWeakSummary>();
  for (const stat of stats) {
    if (stat.attemptsCount < 1) continue;
    const summary = byQuiz.get(stat.quizId) ?? { quizId: stat.quizId, answeredCount: 0, weakCount: 0 };
    summary.answeredCount += 1;
    if (isLowAccuracy(stat)) summary.weakCount += 1;
    byQuiz.set(stat.quizId, summary);
  }
  return [...byQuiz.values()];
}
