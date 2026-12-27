-- Passkeys (WebAuthn credentials) that sign a Player in without a password. The server keeps the
-- credential id, the public key (COSE, base64url), the signature counter and the transports the
-- browser reported. At most 20 per account (checked in passkeys.ts).
create table public.passkeys (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  credential_id text not null unique,
  public_key text not null,
  counter bigint not null default 0,
  transports text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index passkeys_account_idx on public.passkeys (account_id);

-- Only the server (the database owner) reads and writes passkeys, never a Player.
alter table public.passkeys enable row level security;
revoke all on public.passkeys from accords_player;
