-- Review fix: a Google account whose name is longer than 40 characters made the profile insert
-- break its check constraint, which aborted the whole sign-up. Trim the name instead.
create or replace function public.handle_new_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 40));
  return new;
end;
$$;
