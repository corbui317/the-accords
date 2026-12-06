-- The Operator (ADR 0010): the first account on a server, handed over with `accords make-operator`.
-- A unique index on the true rows keeps it to one account. A password reset sets a temporary
-- password and must_change_password, and bumps session_version, which ends the Player's sessions
-- (each session cookie carries the version it was issued at).
alter table public.accounts
  add column is_operator boolean not null default false,
  add column must_change_password boolean not null default false,
  add column session_version integer not null default 0;

create unique index accounts_one_operator on public.accounts (is_operator) where is_operator;

-- A server that already has accounts: the first one is the Operator.
update public.accounts set is_operator = true
where id = (select id from public.accounts order by created_at, id limit 1);
