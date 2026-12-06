-- Two-factor is optional per Player and checked by the app server at sign-in (ADR 0010), so being
-- in a Game no longer depends on how the session signed in (Supabase's amr/aal claims, which the
-- app server's sessions do not carry). This restores the original membership check.
create or replace function public.is_game_member(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_members where game_id = p_game and user_id = (select auth.uid())
  );
$$;
