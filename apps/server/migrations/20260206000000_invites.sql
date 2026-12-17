-- Single-use invite codes for sign-up, and the Operator's invite-only switch (service_config key
-- 'invite_only', value 'on'). Only the SHA-256 of a code is stored.
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  created_by uuid not null references public.accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by uuid references public.accounts (id) on delete set null,
  used_at timestamptz,
  revoked_at timestamptz
);

-- Only the server (the database owner) reads and writes invites, never a Player.
alter table public.invites enable row level security;
revoke all on public.invites from accords_player;

-- A server that already has accounts starts invite-only, so one that kept sign-up closed with a
-- shared code before this version does not open up on upgrade. The Operator can switch it off.
insert into public.service_config (key, value)
select 'invite_only', 'on' where exists (select 1 from public.accounts);
