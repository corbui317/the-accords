-- A Player keeps at most 20 push subscriptions (one per device). Saving the same endpoint again
-- only refreshes it and never counts against the limit.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path to '' as $$
declare
  me uuid := public.current_player();
begin
  if me is null then raise exception 'Sign in first'; end if;
  -- One save at a time per Player, so two at once cannot both slip under the limit.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  if not exists (select 1 from public.push_subscriptions where user_id = me and endpoint = p_endpoint)
     and (select count(*) from public.push_subscriptions where user_id = me) >= 20 then
    raise exception 'You can turn notifications on for at most 20 devices. Turn one off first';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (me, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;
