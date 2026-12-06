-- A profile is a Player's public identity. One row per signed-in account.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- For now a Player sees and edits only their own profile.
-- Later tickets widen read access to Players who share a Game.
create policy "own profile is readable" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

create policy "own profile is editable" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Create the profile when the account is created.
create function public.handle_new_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''));
  return new;
end;
$$;

create trigger on_account_created after insert on auth.users
  for each row execute function public.handle_new_account();
