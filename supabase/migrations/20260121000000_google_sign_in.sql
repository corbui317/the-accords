-- Optional Google sign-in (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET): an account is linked to a
-- Google account by its `sub`. An account made with Google has no password until the Operator
-- resets one.
alter table public.accounts
  add column google_sub text unique,
  alter column password_hash drop not null;
