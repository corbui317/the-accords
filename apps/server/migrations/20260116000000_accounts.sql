-- Username and password accounts (ADR 0010), kept by the app server. Each account is also a row in
-- auth.users, whose trigger makes the Player's profile (display name).
create table public.accounts (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  password_hash text not null,
  created_at timestamptz not null default now()
);

-- Only the app server reads or writes accounts.
alter table public.accounts enable row level security;
revoke all on public.accounts from anon, authenticated, service_role;

-- A username is fixed once chosen.
create function public.username_is_fixed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.username <> old.username then
    raise exception 'A username cannot be changed';
  end if;
  return new;
end;
$$;
create trigger username_is_fixed before update of username on public.accounts
  for each row execute function public.username_is_fixed();
revoke execute on function public.username_is_fixed() from public, anon, authenticated, service_role;

-- Secrets the app server generates on first start (the session signing secret, later others).
create table public.server_secrets (
  name text primary key,
  value text not null
);
alter table public.server_secrets enable row level security;
revoke all on public.server_secrets from anon, authenticated, service_role;
