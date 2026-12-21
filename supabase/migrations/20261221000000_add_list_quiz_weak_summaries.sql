-- Quiz Studio: per-quiz weak-question counts for the dashboard (Issue #46)
-- See docs/requirements-review-and-resume.md (4.3)
--
-- The dashboard used to download every question_stats row and count weak
-- questions on the client, which PostgREST truncates at 1,000 rows. This
-- function aggregates on the database side and returns one row per quiz.
--
-- "Weak" = cumulative accuracy at or below 60%, same as isLowAccuracy() in
-- src/domain/studyFilters.ts (integer arithmetic, so exactly 60% counts).
-- security invoker: the question_stats RLS policies apply to the caller.
create or replace function public.list_quiz_weak_summaries()
returns table (quiz_id uuid, answered_count integer, weak_count integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    s.quiz_id,
    count(*)::integer as answered_count,
    (count(*) filter (where s.correct_count * 100 <= 60 * s.attempts_count))::integer as weak_count
  from public.question_stats s
  where s.user_id = (select auth.uid())
    and s.attempts_count >= 1
  group by s.quiz_id;
$$;

revoke execute on function public.list_quiz_weak_summaries() from public, anon;
grant execute on function public.list_quiz_weak_summaries() to authenticated;
