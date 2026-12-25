-- Quiz Studio: edit a saved quiz from the app and from OAuth clients (Issue #88)
-- See docs/requirements-quiz-edit.md
--
-- Apply this before deploying the new app and the MCP server: both read quizzes.version.
-- The previously deployed app keeps working after this migration.

-- Goes up by one on every edit, so that an edit based on an older copy can be refused.
alter table public.quizzes add column version integer not null default 1;

-- The only way to change a saved quiz. There are still no policies that let anyone update
-- quizzes / questions, or delete single questions, directly.
--
-- security definer: bypasses RLS, so the function itself checks that the quiz belongs to
-- auth.uid(). OAuth clients (ChatGPT, Claude) may call it as well; deleting a question also
-- deletes its results (on delete cascade), which is the only effect they have on the history.
--
-- p_title:       new title, or null to keep it
-- p_updated:     questions to overwrite; each has "id" and every field of a question
-- p_added:       questions to append
-- p_deleted_ids: questions to delete
--
-- Errors with a PT4xx code are written for the user. PostgREST turns them into HTTP 4xx.
create function public.update_quiz(
  p_quiz_id uuid,
  p_expected_version integer,
  p_title text,
  p_updated jsonb,
  p_added jsonb,
  p_deleted_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
  v_changed integer;
begin
  -- The lock makes concurrent edits of the same quiz wait here and then fail the version check.
  select q.version
  into v_version
  from public.quizzes q
  where q.id = p_quiz_id and q.user_id = auth.uid()
  for no key update;

  if not found then
    raise exception '問題集が見つかりません。' using errcode = 'PT404';
  end if;

  if v_version is distinct from p_expected_version then
    raise exception 'この問題集は、ほかの場所で変更されています。' using errcode = 'PT409';
  end if;

  delete from public.questions qs
  where qs.quiz_id = p_quiz_id and qs.id = any (p_deleted_ids);
  get diagnostics v_changed = row_count;
  if v_changed <> cardinality(p_deleted_ids) then
    raise exception '削除する問題が見つかりません。' using errcode = 'PT400';
  end if;

  update public.questions qs
  set question = e.value ->> 'question',
      choice1 = e.value ->> 'choice1',
      choice2 = e.value ->> 'choice2',
      choice3 = e.value ->> 'choice3',
      choice4 = e.value ->> 'choice4',
      answer = a.numbers[1],
      correct_answers = a.numbers,
      explanation = e.value ->> 'explanation'
  from jsonb_array_elements(p_updated) as e(value)
  cross join lateral (
    select array_agg(n.value::smallint order by n.value::smallint) as numbers
    from jsonb_array_elements_text(e.value -> 'correctAnswers') as n(value)
  ) as a
  where qs.quiz_id = p_quiz_id and qs.id = (e.value ->> 'id')::uuid;
  get diagnostics v_changed = row_count;
  -- Also catches a question that is listed twice, or deleted above.
  if v_changed <> jsonb_array_length(p_updated) then
    raise exception '修正する問題が見つかりません。' using errcode = 'PT400';
  end if;

  -- Numbers of deleted questions are left unused: order_index is only used for sorting.
  insert into public.questions
    (quiz_id, order_index, question, choice1, choice2, choice3, choice4, answer, correct_answers, explanation)
  select
    p_quiz_id,
    (last.order_index + e.ordinality)::integer,
    e.value ->> 'question',
    e.value ->> 'choice1',
    e.value ->> 'choice2',
    e.value ->> 'choice3',
    e.value ->> 'choice4',
    a.numbers[1],
    a.numbers,
    e.value ->> 'explanation'
  from jsonb_array_elements(p_added) with ordinality as e(value, ordinality)
  cross join (
    select coalesce(max(qs.order_index), -1) as order_index
    from public.questions qs
    where qs.quiz_id = p_quiz_id
  ) as last
  cross join lateral (
    select array_agg(n.value::smallint order by n.value::smallint) as numbers
    from jsonb_array_elements_text(e.value -> 'correctAnswers') as n(value)
  ) as a;

  if not exists (select 1 from public.questions qs where qs.quiz_id = p_quiz_id) then
    raise exception '問題は1問以上必要です。' using errcode = 'PT400';
  end if;

  update public.quizzes q
  set title = coalesce(btrim(p_title), q.title),
      version = q.version + 1
  where q.id = p_quiz_id
  returning q.version into v_version;

  return v_version;
end;
$$;

revoke execute on function public.update_quiz(uuid, integer, text, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.update_quiz(uuid, integer, text, jsonb, jsonb, uuid[]) to authenticated;
