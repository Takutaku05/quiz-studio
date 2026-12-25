-- Quiz Studio: count a resent answer only once (Issue #45)
-- See docs/requirements-review-and-resume.md (3.1, 4.1)
--
-- The app now resends an answer when saving fails. A save can also "fail" after
-- it was committed (only the response is lost), so each answer carries an id and
-- an id that was already counted is ignored.
--
-- question_stats keeps the last 10 counted ids per question. One id would not be
-- enough: answering the same question again (another tab, "もう一度解く") between
-- the original and the resent request would push it out. The app stops resending
-- after a few seconds, so 10 later answers cannot get in between in practice.

alter table public.question_stats
  add column recent_answer_ids uuid[] not null default '{}';

-- Replace the 3-argument function instead of overloading it: with both versions
-- present, a call with 3 arguments would be ambiguous. p_answer_id has a default,
-- so already opened or cached screens keep calling it with 3 arguments; those
-- answers are always counted, as before.
drop function public.record_question_answer(uuid, uuid, boolean);

-- security invoker: the question_stats RLS policies apply to the caller.
-- The "where" is evaluated on the locked, latest row, so concurrent requests with
-- the same id are counted once too.
create function public.record_question_answer(
  p_quiz_id uuid,
  p_question_id uuid,
  p_is_correct boolean,
  p_answer_id uuid default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.question_stats as s
    (user_id, quiz_id, question_id, attempts_count, correct_count, last_is_correct, last_answered_at,
     recent_answer_ids)
  values
    (auth.uid(), p_quiz_id, p_question_id, 1, case when p_is_correct then 1 else 0 end, p_is_correct, now(),
     case when p_answer_id is null then '{}'::uuid[] else array[p_answer_id] end)
  on conflict (user_id, question_id) do update set
    attempts_count = s.attempts_count + 1,
    correct_count = s.correct_count + excluded.correct_count,
    last_is_correct = excluded.last_is_correct,
    last_answered_at = excluded.last_answered_at,
    -- Newest first, at most 10.
    recent_answer_ids = (excluded.recent_answer_ids || s.recent_answer_ids)[1:10]
  where p_answer_id is null or p_answer_id <> all (s.recent_answer_ids);
$$;

revoke execute on function public.record_question_answer(uuid, uuid, boolean, uuid) from public, anon;
grant execute on function public.record_question_answer(uuid, uuid, boolean, uuid) to authenticated;
