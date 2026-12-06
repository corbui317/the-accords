-- The database calls the resolve-phases and send-notifications Edge Functions with a secret key
-- (`scheduler`), read from Supabase Vault and sent on the `apikey` header. The old plain-text
-- service_config.resolver_key row goes away. Store or replace the key with:
--   select vault.create_secret('<key>', 'scheduler_key');                       -- first time
--   select vault.update_secret((select id from vault.secrets where name = 'scheduler_key'), '<key>');

delete from public.service_config where key = 'resolver_key';

create or replace function public.poke_resolver(p_phase uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_key text;
begin
  select value into v_url from public.service_config where key = 'resolver_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'scheduler_key';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(
    url := v_url,
    body := case when p_phase is null then '{}'::jsonb else jsonb_build_object('phase_id', p_phase) end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key),
    timeout_milliseconds := 20000);
end;
$$;

create or replace function public.poke_notifier() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_key text;
begin
  select value into v_url from public.service_config where key = 'resolver_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'scheduler_key';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(
    url := replace(v_url, '/resolve-phases', '/send-notifications'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key),
    timeout_milliseconds := 20000);
end;
$$;
