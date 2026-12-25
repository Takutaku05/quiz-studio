-- Limit what OAuth clients (e.g. ChatGPT, Issue #75) can do on behalf of a user.
--
-- Tokens issued to OAuth clients use the "authenticated" role with the user's own auth.uid(),
-- so without this they could do everything the user can. The restrictive policies below are
-- combined (AND) with the existing owner-only policies: OAuth clients can only read the user's
-- own quizzes and create new ones. Apply this before enabling the OAuth server.

-- Only tokens issued to OAuth clients carry the client_id claim.
create function public.is_oauth_client()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'client_id', '') <> '';
$$;

revoke execute on function public.is_oauth_client() from public, anon;
grant execute on function public.is_oauth_client() to authenticated;

-- quizzes / questions: reading and creating stay allowed.
create policy "quizzes_update_not_oauth_client" on public.quizzes
  as restrictive for update to authenticated
  using (not (select public.is_oauth_client()));
create policy "quizzes_delete_not_oauth_client" on public.quizzes
  as restrictive for delete to authenticated
  using (not (select public.is_oauth_client()));

create policy "questions_update_not_oauth_client" on public.questions
  as restrictive for update to authenticated
  using (not (select public.is_oauth_client()));
create policy "questions_delete_not_oauth_client" on public.questions
  as restrictive for delete to authenticated
  using (not (select public.is_oauth_client()));

-- Questions can only be added while creating their quiz, so that OAuth clients cannot change a
-- quiz the user already has. now() is the start of the transaction, which create_quiz_with_questions
-- shares between the quiz (created_at defaults to now()) and its questions.
create policy "questions_insert_oauth_client_new_quiz_only" on public.questions
  as restrictive for insert to authenticated
  with check (
    not (select public.is_oauth_client())
    or exists (
      select 1 from public.quizzes q
      where q.id = questions.quiz_id and q.created_at = now()
    )
  );

-- Everything else is off limits.
create policy "quiz_shares_not_oauth_client" on public.quiz_shares
  as restrictive for all to authenticated
  using (not (select public.is_oauth_client()));
create policy "quiz_share_imports_not_oauth_client" on public.quiz_share_imports
  as restrictive for all to authenticated
  using (not (select public.is_oauth_client()));
create policy "question_stats_not_oauth_client" on public.question_stats
  as restrictive for all to authenticated
  using (not (select public.is_oauth_client()));
create policy "quiz_sessions_not_oauth_client" on public.quiz_sessions
  as restrictive for all to authenticated
  using (not (select public.is_oauth_client()));

-- import_shared_quiz is security definer and bypasses RLS. Rejecting the import record
-- also rolls back the copied quiz.
create function public.reject_oauth_client_import()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'client_id', '') <> '' then
    raise exception '連携アプリからは、共有された問題集を取り込めません。';
  end if;
  return new;
end;
$$;

revoke execute on function public.reject_oauth_client_import() from public, anon, authenticated;

create trigger quiz_share_imports_reject_oauth_client
  before insert or update on public.quiz_share_imports
  for each row execute function public.reject_oauth_client_import();
