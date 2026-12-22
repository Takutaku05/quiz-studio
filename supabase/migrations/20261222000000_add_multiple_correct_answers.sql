-- Quiz Studio: questions with more than one correct answer (Issue #48)
-- See docs/bolts/bolt-19-multiple-correct-answers.md
--
-- questions.correct_answers is the source of truth from now on. The old answer
-- column stays and always holds the first correct number, so the previously
-- deployed app keeps working between this migration and the next deploy:
--   * it reads questions.answer, which is still there
--   * it calls create_quiz_with_questions with a single "answer" per question
-- quiz_sessions.answers is already free-form jsonb; the app reads both the old
-- (number) and the new (array of numbers) shape, so it needs no change here.

alter table public.questions add column correct_answers smallint[];

update public.questions set correct_answers = array[answer];

alter table public.questions
  alter column correct_answers set not null,
  -- 1 to 4, strictly ascending (hence no duplicates), and in step with answer.
  -- array_lower: the comparisons below rely on subscripts starting at 1.
  -- "is true" also rejects the cases where a comparison yields null.
  add constraint questions_correct_answers_check check (
    (
      cardinality(correct_answers) between 1 and 4
      and array_lower(correct_answers, 1) = 1
      and correct_answers <@ array[1, 2, 3, 4]::smallint[]
      and correct_answers[1] = answer
      and coalesce(correct_answers[1] < correct_answers[2], true)
      and coalesce(correct_answers[2] < correct_answers[3], true)
      and coalesce(correct_answers[3] < correct_answers[4], true)
    ) is true
  );

-- Create a quiz and all its questions in one transaction.
-- Each question carries "correctAnswers" (array of numbers, any order). Questions
-- without it fall back to the single "answer" sent by older versions of the app.
-- security invoker: the RLS policies on quizzes / questions apply to the caller.
create or replace function public.create_quiz_with_questions(p_title text, p_questions jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_quiz_id uuid;
begin
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then
    raise exception '問題が1問も含まれていません。';
  end if;

  insert into public.quizzes (title, user_id)
  values (btrim(p_title), auth.uid())
  returning id into v_quiz_id;

  insert into public.questions
    (quiz_id, order_index, question, choice1, choice2, choice3, choice4, answer, correct_answers, explanation)
  select
    v_quiz_id,
    (e.ordinality - 1)::integer,
    e.value ->> 'question',
    e.value ->> 'choice1',
    e.value ->> 'choice2',
    e.value ->> 'choice3',
    e.value ->> 'choice4',
    a.numbers[1],
    a.numbers,
    e.value ->> 'explanation'
  from jsonb_array_elements(p_questions) with ordinality as e(value, ordinality)
  cross join lateral (
    select case
      when jsonb_typeof(e.value -> 'correctAnswers') = 'array' then (
        select array_agg(n.value::smallint order by n.value::smallint)
        from jsonb_array_elements_text(e.value -> 'correctAnswers') as n(value)
      )
      else array[(e.value ->> 'answer')::smallint]
    end as numbers
  ) as a;

  return v_quiz_id;
end;
$$;

-- Same as in 20261117000000_create_quiz_shares.sql, but also copies correct_answers.
create or replace function public.import_shared_quiz(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_token text := btrim(coalesce(p_token, ''));
  v_share public.quiz_shares%rowtype;
  v_source_quiz public.quizzes%rowtype;
  v_question_count integer;
  v_existing_quiz public.quizzes%rowtype;
  v_new_quiz_id uuid;
begin
  if v_user_id is null then
    raise exception 'ログインが必要です。';
  end if;

  if v_clean_token = '' then
    raise exception '共有リンクが見つからないか、共有が停止されています。';
  end if;

  select *
  into v_share
  from public.quiz_shares s
  where s.token = v_clean_token
    and s.is_active = true
  limit 1;

  if not found then
    raise exception '共有リンクが見つからないか、共有が停止されています。';
  end if;

  select *
  into v_source_quiz
  from public.quizzes q
  where q.id = v_share.quiz_id;

  if not found then
    raise exception '共有元の問題集が見つかりません。';
  end if;

  select count(*)::integer
  into v_question_count
  from public.questions qs
  where qs.quiz_id = v_source_quiz.id;

  if v_source_quiz.user_id = v_user_id then
    return jsonb_build_object(
      'quizId', v_source_quiz.id,
      'title', v_source_quiz.title,
      'questionCount', v_question_count,
      'status', 'own_quiz'
    );
  end if;

  perform pg_advisory_xact_lock(hashtext(v_share.id::text), hashtext(v_user_id::text));

  select q.*
  into v_existing_quiz
  from public.quiz_share_imports i
  join public.quizzes q on q.id = i.imported_quiz_id
  where i.share_id = v_share.id
    and i.recipient_user_id = v_user_id
    and q.user_id = v_user_id
  limit 1;

  if found then
    return jsonb_build_object(
      'quizId', v_existing_quiz.id,
      'title', v_existing_quiz.title,
      'questionCount', (select count(*)::integer from public.questions qs where qs.quiz_id = v_existing_quiz.id),
      'status', 'already_imported'
    );
  end if;

  if v_question_count = 0 then
    raise exception '問題が1問も含まれていないためインポートできません。';
  end if;

  insert into public.quizzes (title, user_id)
  values (v_source_quiz.title, v_user_id)
  returning id into v_new_quiz_id;

  insert into public.questions
    (quiz_id, order_index, question, choice1, choice2, choice3, choice4, answer, correct_answers, explanation)
  select
    v_new_quiz_id,
    qs.order_index,
    qs.question,
    qs.choice1,
    qs.choice2,
    qs.choice3,
    qs.choice4,
    qs.answer,
    qs.correct_answers,
    qs.explanation
  from public.questions qs
  where qs.quiz_id = v_source_quiz.id
  order by qs.order_index;

  insert into public.quiz_share_imports (share_id, recipient_user_id, imported_quiz_id, imported_at)
  values (v_share.id, v_user_id, v_new_quiz_id, now())
  on conflict (share_id, recipient_user_id) do update
    set imported_quiz_id = excluded.imported_quiz_id,
        imported_at = excluded.imported_at;

  return jsonb_build_object(
    'quizId', v_new_quiz_id,
    'title', v_source_quiz.title,
    'questionCount', v_question_count,
    'status', 'imported'
  );
end;
$$;

-- "create or replace" keeps the existing grants; repeated here so that this file
-- states who may call the functions it redefines.
revoke execute on function public.create_quiz_with_questions(text, jsonb) from public, anon;
grant execute on function public.create_quiz_with_questions(text, jsonb) to authenticated;

revoke execute on function public.import_shared_quiz(text) from public, anon;
grant execute on function public.import_shared_quiz(text) to authenticated;
