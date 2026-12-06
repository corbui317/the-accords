-- Second factor for email-link sign-ins (story 2).
-- A session counts as fully signed in when it is
--   * a Google (OAuth) sign-in, which skips the second factor, or
--   * at assurance level aal2: the Player entered a code from their authenticator app, or
--   * a password session, only where `service_config.allow_password_sessions` is 'true'
--     (local development and tests set it in supabase/seed.sql; production never does).
-- Anything else (an email-link session without a verified factor, or one that has not entered its
-- code yet) is refused by every game service call: PostgREST runs `require_second_factor` before
-- each request, Edge Functions call `session_ok()`, and `is_game_member` (used by every Game
-- policy, including Realtime) says no.

create function public.second_factor_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  methods jsonb := case when jsonb_typeof(claims -> 'amr') = 'array' then claims -> 'amr' else '[]'::jsonb end;
begin
  if claims ->> 'aal' = 'aal2' then return true; end if;
  if exists (select 1 from jsonb_array_elements(methods) m where m ->> 'method' = 'oauth') then
    return true;
  end if;
  if exists (select 1 from jsonb_array_elements(methods) m where m ->> 'method' = 'password')
     and exists (
       select 1 from public.service_config
       where key = 'allow_password_sessions' and value = 'true'
     ) then
    return true;
  end if;
  return false;
end;
$$;

-- PostgREST pre-request hook: runs before every API request made with a Player's session.
create function public.require_second_factor() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role'
       = 'authenticated'
     and not public.second_factor_ok() then
    raise sqlstate 'PT403' using message = 'A second factor is required: enter the code from your authenticator app';
  end if;
end;
$$;

-- Lets the app and Edge Functions ask "may this session play?" (the hook refuses when it may not).
create function public.session_ok() returns boolean
language sql stable as $$ select true $$;

revoke execute on function public.second_factor_ok(), public.require_second_factor(), public.session_ok() from public;
grant execute on function public.second_factor_ok() to authenticated;
grant execute on function public.require_second_factor() to anon, authenticated, service_role, authenticator;
grant execute on function public.session_ok() to authenticated;

alter role authenticator set pgrst.db_pre_request = 'public.require_second_factor';
notify pgrst, 'reload config';

create or replace function public.is_game_member(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.second_factor_ok() and exists (
    select 1 from public.game_members where game_id = p_game and user_id = (select auth.uid())
  );
$$;
