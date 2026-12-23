-- 終了時刻の通知。ブラウザからは直接触れず、Edge Function（service_role）だけが使う。
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table public.push_config (
  id boolean primary key default true check (id),
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  vapid_public text,
  vapid_private text
);
insert into public.push_config default values;

create table public.push_jobs (
  id bigint generated always as identity primary key,
  uid text not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  fire_at timestamptz not null,
  title text not null,
  body text not null
);
create index push_jobs_fire_at on public.push_jobs (fire_at);
create index push_jobs_endpoint on public.push_jobs (endpoint);
create index push_jobs_uid on public.push_jobs (uid);

alter table public.push_config enable row level security;
alter table public.push_jobs enable row level security;
revoke all on public.push_config, public.push_jobs from anon, authenticated;
grant select, update on public.push_config to service_role;
grant select, insert, update, delete on public.push_jobs to service_role;

-- この端末の予約をまるごと入れ替える（空なら取り消し）
create function public.replace_push_jobs(p_uid text, p_endpoint text, p_p256dh text, p_auth text, p_jobs jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_endpoint, 0));
  delete from public.push_jobs where endpoint = p_endpoint;
  if jsonb_array_length(p_jobs) > 0
     and (select count(distinct endpoint) from public.push_jobs where uid = p_uid) >= 10 then
    raise exception 'too many devices';
  end if;
  insert into public.push_jobs (uid, endpoint, p256dh, auth, fire_at, title, body)
  select p_uid, p_endpoint, p_p256dh, p_auth, to_timestamp((j->>'at')::double precision / 1000), j->>'title', j->>'body'
  from jsonb_array_elements(p_jobs) j;
end $$;

-- 時刻が来た予約を取り出す（同じ予約は一度しか取り出されない）。10分以上遅れたものは捨てる
create function public.claim_push_jobs()
returns setof public.push_jobs language sql security invoker set search_path = '' as $$
  with due as (
    delete from public.push_jobs
    where id in (select id from public.push_jobs where fire_at <= now() for update skip locked)
    returning *
  )
  select * from due where fire_at > now() - interval '10 minutes' order by fire_at;
$$;

revoke execute on function public.replace_push_jobs(text, text, text, text, jsonb), public.claim_push_jobs() from public, anon, authenticated;
grant execute on function public.replace_push_jobs(text, text, text, text, jsonb), public.claim_push_jobs() to service_role;

-- 10秒ごとに確認し、送るものがあるときだけ Edge Function を呼ぶ
select cron.schedule('pommo-push', '10 seconds', $$
  select net.http_post(
    url := 'https://hxryoadlvsgkleyocaei.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.cron_secret),
    body := '{"action":"dispatch"}'::jsonb
  )
  from public.push_config c
  where exists (select 1 from public.push_jobs where fire_at <= now());
$$);
select cron.schedule('pommo-cron-cleanup', '17 18 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 day'$$);
