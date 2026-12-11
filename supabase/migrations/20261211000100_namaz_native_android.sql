-- =====================================================================
-- Al Ahsan Namaz Portal: native Android app (Capacitor)
-- Additive and safe to run again. Nothing existing is changed or deleted.
--
-- native_devices       one row per installed app (one user can have several phones).
--                      fcm_token is filled when Firebase is configured; it is optional,
--                      local (offline) reminders work without it.
-- native_device_jobs   which queued push jobs a phone has already scheduled as local
--                      notifications. The dispatcher skips Firebase for those, so the
--                      same reminder never arrives twice on one phone.
-- Writes go only through the security-definer functions below (RLS: read own rows).
-- =====================================================================

create table if not exists public.native_devices (
  id uuid primary key default gen_random_uuid(),
  install_id text not null unique check (length(install_id) between 16 and 100),
  user_id uuid references auth.users(id) on delete cascade,
  platform text not null default 'android' check (platform in ('android', 'ios')),
  fcm_token text unique,
  app_version text,
  device_label text,
  can_notify boolean not null default false,
  is_active boolean not null default true,
  failure_count int not null default 0,
  last_success_at timestamptz,
  local_synced_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists native_devices_user_idx on public.native_devices (user_id) where is_active;

create table if not exists public.native_device_jobs (
  device_id uuid not null references public.native_devices(id) on delete cascade,
  job_id uuid not null references public.notification_jobs(id) on delete cascade,
  scheduled_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (device_id, job_id)
);
create index if not exists native_device_jobs_job_idx on public.native_device_jobs (job_id);
create index if not exists native_device_jobs_time_idx on public.native_device_jobs (scheduled_at);

alter table public.native_devices enable row level security;
alter table public.native_device_jobs enable row level security;
revoke all on public.native_devices, public.native_device_jobs from anon;
revoke insert, update, delete on public.native_devices, public.native_device_jobs from authenticated;
grant select on public.native_devices, public.native_device_jobs to authenticated;

drop policy if exists native_devices_select on public.native_devices;
create policy native_devices_select on public.native_devices for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists native_device_jobs_select on public.native_device_jobs;
create policy native_device_jobs_select on public.native_device_jobs for select to authenticated
  using (exists (select 1 from public.native_devices d where d.id = device_id and (d.user_id = auth.uid() or public.is_admin())));

drop trigger if exists trg_native_devices_updated on public.native_devices;
create trigger trg_native_devices_updated before update on public.native_devices
  for each row execute function public.set_updated_at();

-- The signed-in user registers (or re-registers) this phone. A phone that changes hands
-- moves to the new account; a Firebase token that moved to another install is cleared there.
create or replace function public.register_native_device(
  _install_id text, _fcm_token text default null, _platform text default 'android',
  _app_version text default null, _device_label text default null, _can_notify boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if _install_id is null or length(_install_id) < 16 or length(_install_id) > 100 then raise exception 'invalid install id'; end if;
  _fcm_token := nullif(left(coalesce(_fcm_token, ''), 4096), '');
  if _fcm_token is not null then
    update public.native_devices set fcm_token = null where fcm_token = _fcm_token and install_id <> _install_id;
  end if;
  -- Phone changed account: reminders it held for the previous account go back to the server.
  delete from public.native_device_jobs where device_id in
    (select id from public.native_devices where install_id = _install_id and user_id is distinct from _uid);
  insert into public.native_devices as d (install_id, user_id, platform, fcm_token, app_version, device_label, can_notify, is_active, last_seen_at)
  values (_install_id, _uid, coalesce(nullif(_platform, ''), 'android'), _fcm_token, left(_app_version, 40), left(_device_label, 120), coalesce(_can_notify, false), true, now())
  on conflict (install_id) do update set
    user_id = excluded.user_id,
    platform = excluded.platform,
    fcm_token = coalesce(excluded.fcm_token, case when d.user_id = excluded.user_id then d.fcm_token end),
    app_version = coalesce(excluded.app_version, d.app_version),
    device_label = coalesce(excluded.device_label, d.device_label),
    can_notify = excluded.can_notify,
    is_active = true,
    failure_count = case when d.user_id = excluded.user_id then d.failure_count else 0 end,
    last_seen_at = now()
  returning id into _id;
  return _id;
end $$;

-- Logout: this phone stops receiving this account's messages (the row stays for history).
create or replace function public.unregister_native_device(_install_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  delete from public.native_device_jobs where device_id in
    (select id from public.native_devices where install_id = _install_id and user_id = auth.uid());
  update public.native_devices set user_id = null, fcm_token = null, is_active = false, can_notify = false
   where install_id = _install_id and user_id = auth.uid();
end $$;

revoke execute on function public.register_native_device(text, text, text, text, text, boolean) from public, anon;
revoke execute on function public.unregister_native_device(text) from public, anon;
grant execute on function public.register_native_device(text, text, text, text, text, boolean) to authenticated;
grant execute on function public.unregister_native_device(text) to authenticated;

-- Housekeeping: coverage rows of past reminders are not needed after two days.
do $outer$
begin
  begin
    perform cron.unschedule(jobname) from cron.job where jobname = 'namaz-native-cleanup';
    perform cron.schedule('namaz-native-cleanup', '45 3 * * *',
      $job$ delete from public.native_device_jobs where scheduled_at < now() - interval '2 days'; $job$);
  exception when others then
    raise notice 'pg_cron not available, native cleanup not scheduled: %', sqlerrm;
  end;
end
$outer$;
