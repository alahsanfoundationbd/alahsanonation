-- =====================================================================
-- Al Ahsan Namaz Portal — Row Level Security, guards, audit, admin RPCs
-- =====================================================================

-- ---------- Enable RLS everywhere ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','user_roles','user_locations','prayer_times','prayer_settings',
    'prayer_calculation_methods','prayer_time_overrides','prayer_tracking','prayer_history',
    'notification_preferences','notification_jobs','notification_logs','push_subscriptions',
    'email_templates','notification_templates','platform_settings','announcements',
    'admin_audit_logs','system_health_logs','in_app_notifications']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Writes that must only happen through SECURITY DEFINER functions or the service role
revoke insert, update, delete on public.user_roles from anon, authenticated;
revoke insert, update, delete on public.admin_audit_logs from anon, authenticated;
revoke insert, update, delete on public.system_health_logs from anon, authenticated;
revoke insert, update, delete on public.notification_logs from anon, authenticated;
revoke insert, update, delete on public.notification_jobs from anon, authenticated;
revoke insert, delete on public.in_app_notifications from anon, authenticated;
revoke update on public.in_app_notifications from anon, authenticated;
grant update (read_at) on public.in_app_notifications to authenticated;
revoke insert, delete on public.prayer_history from anon, authenticated;
revoke update on public.prayer_history from anon, authenticated;
revoke insert, delete on public.profiles from anon, authenticated;
revoke all on public.user_locations, public.prayer_settings, public.prayer_tracking,
  public.notification_preferences, public.push_subscriptions from anon;

-- ---------- Audit helper ----------
create or replace function public.log_admin_action(_action text, _table text, _target text, _details jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.admin_audit_logs (actor_id, actor_email, action, target_table, target_id, details)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()), _action, _table, _target, _details);
end $$;
revoke execute on function public.log_admin_action(text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.audit_admin_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare _row jsonb; _id text;
begin
  if auth.uid() is null or not public.is_admin(auth.uid()) then
    return coalesce(new, old);
  end if;
  _row := to_jsonb(coalesce(new, old));
  _id := coalesce(_row->>'id', _row->>'key');
  -- never copy secrets or large bodies into the audit trail
  _row := _row - 'html_body' - 'p256dh' - 'auth';
  perform public.log_admin_action(lower(tg_op), tg_table_name, _id, _row);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['prayer_calculation_methods','prayer_times','prayer_time_overrides','email_templates',
    'notification_templates','platform_settings','announcements']
  loop
    execute format('drop trigger if exists trg_%1$s_audit on public.%1$I', t);
    execute format('create trigger trg_%1$s_audit after insert or update or delete on public.%1$I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;

-- ---------- Guards against privilege escalation via own rows ----------
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) and auth.role() <> 'service_role' then
    new.is_active := old.is_active;
    new.email := old.email;
    new.id := old.id;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_profile on public.profiles;
create trigger trg_guard_profile before update on public.profiles for each row execute function public.guard_profile_update();

create or replace function public.guard_notification_prefs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) and auth.role() <> 'service_role' then
    new.admin_paused := old.admin_paused;
    new.user_id := old.user_id;
  end if;
  -- record consent time when a user turns a channel on
  if new.email_enabled and not old.email_enabled then new.email_consent_at := now(); end if;
  if new.push_enabled and not old.push_enabled then new.push_consent_at := now(); end if;
  return new;
end $$;
drop trigger if exists trg_guard_prefs on public.notification_preferences;
create trigger trg_guard_prefs before update on public.notification_preferences for each row execute function public.guard_notification_prefs();

-- ---------- Policies ----------
-- profiles
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- user_roles (read only; writes through admin_set_role)
drop policy if exists roles_select on public.user_roles;
create policy roles_select on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Owner-only private tables
do $$
declare t text;
begin
  foreach t in array array['user_locations','prayer_settings','prayer_tracking','notification_preferences','push_subscriptions']
  loop
    execute format('drop policy if exists %1$s_own_select on public.%1$I', t);
    execute format('create policy %1$s_own_select on public.%1$I for select to authenticated using (user_id = auth.uid() or public.is_admin())', t);
    execute format('drop policy if exists %1$s_own_insert on public.%1$I', t);
    execute format('create policy %1$s_own_insert on public.%1$I for insert to authenticated with check (user_id = auth.uid())', t);
    execute format('drop policy if exists %1$s_own_update on public.%1$I', t);
    execute format('create policy %1$s_own_update on public.%1$I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('drop policy if exists %1$s_own_delete on public.%1$I', t);
    execute format('create policy %1$s_own_delete on public.%1$I for delete to authenticated using (user_id = auth.uid())', t);
  end loop;
end $$;
-- admins may change notification preferences of a user (support / pause)
drop policy if exists notification_preferences_admin_update on public.notification_preferences;
create policy notification_preferences_admin_update on public.notification_preferences for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- prayer_history: read own
drop policy if exists history_select on public.prayer_history;
create policy history_select on public.prayer_history for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Public reference data, admin managed
do $$
declare t text;
begin
  foreach t in array array['prayer_calculation_methods','prayer_times','prayer_time_overrides']
  loop
    execute format('drop policy if exists %1$s_public_read on public.%1$I', t);
    execute format('create policy %1$s_public_read on public.%1$I for select to anon, authenticated using (true)', t);
    execute format('drop policy if exists %1$s_admin_write on public.%1$I', t);
    execute format('create policy %1$s_admin_write on public.%1$I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- templates: admins only
do $$
declare t text;
begin
  foreach t in array array['email_templates','notification_templates']
  loop
    execute format('drop policy if exists %1$s_admin on public.%1$I', t);
    execute format('create policy %1$s_admin on public.%1$I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- notification_jobs / logs: own read, admins read
drop policy if exists jobs_select on public.notification_jobs;
create policy jobs_select on public.notification_jobs for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists logs_select on public.notification_logs;
create policy logs_select on public.notification_logs for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- in_app_notifications: own read + mark read
drop policy if exists inapp_select on public.in_app_notifications;
create policy inapp_select on public.in_app_notifications for select to authenticated
  using (user_id = auth.uid());
drop policy if exists inapp_update on public.in_app_notifications;
create policy inapp_update on public.in_app_notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- platform_settings: public keys readable by all; everything readable by admins; writes super admin only
drop policy if exists settings_public_read on public.platform_settings;
create policy settings_public_read on public.platform_settings for select to anon, authenticated
  using (is_public or public.is_admin());
drop policy if exists settings_super_write on public.platform_settings;
create policy settings_super_write on public.platform_settings for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- announcements
drop policy if exists ann_public_read on public.announcements;
create policy ann_public_read on public.announcements for select to anon, authenticated
  using ((is_published and starts_at <= now() and (ends_at is null or ends_at > now())) or public.is_admin());
drop policy if exists ann_admin_write on public.announcements;
create policy ann_admin_write on public.announcements for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- audit logs: super admin only
drop policy if exists audit_select on public.admin_audit_logs;
create policy audit_select on public.admin_audit_logs for select to authenticated using (public.is_super_admin());

-- health logs: admins
drop policy if exists health_select on public.system_health_logs;
create policy health_select on public.system_health_logs for select to authenticated using (public.is_admin());

-- =====================================================================
-- RPCs
-- =====================================================================

-- Only the super admin may grant/revoke the subordinate 'admin' role.
-- 'super_admin' can never be granted or revoked through the API.
create or replace function public.admin_set_role(_target uuid, _role public.app_role, _grant boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin(auth.uid()) then
    raise exception 'only the super admin can manage roles' using errcode = '42501';
  end if;
  if _role <> 'admin' then
    raise exception 'only the admin role can be granted or revoked' using errcode = '42501';
  end if;
  if _target = auth.uid() then
    raise exception 'cannot change your own roles' using errcode = '42501';
  end if;
  if _grant then
    insert into public.user_roles (user_id, role, granted_by) values (_target, 'admin', auth.uid())
    on conflict (user_id, role) do nothing;
  else
    delete from public.user_roles where user_id = _target and role = 'admin';
  end if;
  perform public.log_admin_action(case when _grant then 'grant_role' else 'revoke_role' end,
    'user_roles', _target::text, jsonb_build_object('role', _role));
end $$;

create or replace function public.admin_set_user_active(_target uuid, _active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if public.is_super_admin(_target) then raise exception 'cannot change the super admin' using errcode = '42501'; end if;
  if public.has_role(_target, 'admin') and not public.is_super_admin(auth.uid()) then
    raise exception 'only the super admin can change an admin' using errcode = '42501';
  end if;
  update public.profiles set is_active = _active where id = _target;
  update public.notification_preferences set admin_paused = not _active where user_id = _target;
  perform public.log_admin_action('set_user_active', 'profiles', _target::text, jsonb_build_object('active', _active));
end $$;

create or replace function public.admin_set_user_notification_pause(_target uuid, _paused boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notification_preferences set admin_paused = _paused where user_id = _target;
  perform public.log_admin_action('set_user_notification_pause', 'notification_preferences', _target::text,
    jsonb_build_object('paused', _paused));
end $$;

-- Re-runnable: a later migration adds a column to the result, so drop before re-creating.
drop function if exists public.admin_list_users(text, int, int);
create function public.admin_list_users(_search text default null, _limit int default 50, _offset int default 0)
returns table (id uuid, email text, full_name text, is_active boolean, roles public.app_role[],
  email_enabled boolean, push_enabled boolean, in_app_enabled boolean, admin_paused boolean,
  push_devices bigint, created_at timestamptz, last_seen_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select p.id, p.email, p.full_name, p.is_active,
         coalesce(array_agg(distinct r.role) filter (where r.role is not null), '{}'),
         np.email_enabled, np.push_enabled, np.in_app_enabled, np.admin_paused,
         (select count(*) from public.push_subscriptions s where s.user_id = p.id and s.is_active),
         p.created_at, p.last_seen_at
  from public.profiles p
  left join public.user_roles r on r.user_id = p.id
  left join public.notification_preferences np on np.user_id = p.id
  where _search is null or p.email ilike '%' || _search || '%' or p.full_name ilike '%' || _search || '%'
  group by p.id, np.id
  order by p.created_at desc
  limit least(greatest(_limit, 1), 200) offset greatest(_offset, 0);
end $$;

create or replace function public.admin_platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'active_users_7d', (select count(*) from public.profiles where last_seen_at > now() - interval '7 days'),
    'admins', (select count(*) from public.user_roles where role = 'admin'),
    'email_subscribers', (select count(*) from public.notification_preferences where email_enabled),
    'push_subscribers', (select count(distinct user_id) from public.push_subscriptions where is_active),
    'push_devices', (select count(*) from public.push_subscriptions where is_active),
    'jobs_pending', (select count(*) from public.notification_jobs where status in ('pending', 'retry')),
    'jobs_failed', (select count(*) from public.notification_jobs where status = 'failed'),
    'sent_24h', (select count(*) from public.notification_logs where status = 'sent' and created_at > now() - interval '24 hours'),
    'failed_24h', (select count(*) from public.notification_logs where status = 'failed' and created_at > now() - interval '24 hours'),
    'tracked_prayers_7d', (select count(*) from public.prayer_tracking where prayer_date > current_date - 7),
    'last_scheduler_run', (select max(created_at) from public.system_health_logs where component = 'scheduler'),
    'last_dispatcher_run', (select max(created_at) from public.system_health_logs where component = 'dispatcher'),
    'notifications_paused', coalesce((select (value->>'paused')::boolean from public.platform_settings where key = 'notifications_global'), false)
  );
end $$;

create or replace function public.admin_retry_job(_job uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notification_jobs
     set status = 'retry', next_attempt_at = now(), max_attempts = greatest(max_attempts, attempts + 1), last_error = null
   where id = _job and status in ('failed', 'cancelled');
  perform public.log_admin_action('retry_job', 'notification_jobs', _job::text, null);
end $$;

create or replace function public.admin_cancel_job(_job uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notification_jobs set status = 'cancelled' where id = _job and status in ('pending', 'retry', 'failed');
  perform public.log_admin_action('cancel_job', 'notification_jobs', _job::text, null);
end $$;

-- Mark own in-app notifications as read (all when _ids is null)
create or replace function public.mark_notifications_read(_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  update public.in_app_notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (_ids is null or id = any(_ids));
  get diagnostics n = row_count;
  return n;
end $$;

-- Only one default location per user, switched atomically
create or replace function public.set_default_location(_location uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.user_locations where id = _location and user_id = auth.uid()) then
    raise exception 'location not found' using errcode = '42501';
  end if;
  update public.user_locations set is_default = false where user_id = auth.uid() and is_default and id <> _location;
  update public.user_locations set is_default = true where id = _location;
end $$;

create or replace function public.touch_last_seen()
returns void language sql security definer set search_path = public as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;

-- Queue: claim due jobs atomically for the dispatcher (service role only)
create or replace function public.claim_notification_jobs(_batch int default 100)
returns setof public.notification_jobs language plpgsql security definer set search_path = public as $$
begin
  -- release jobs stuck in processing (crashed worker)
  update public.notification_jobs set status = 'retry', locked_at = null, next_attempt_at = now()
   where status = 'processing' and locked_at < now() - interval '10 minutes';
  return query
  update public.notification_jobs j
     set status = 'processing', locked_at = now(), attempts = j.attempts + 1
   where j.id in (
     select id from public.notification_jobs
      where (status = 'pending' and scheduled_at <= now())
         or (status = 'retry' and coalesce(next_attempt_at, scheduled_at) <= now())
      order by scheduled_at
      limit least(greatest(_batch, 1), 500)
      for update skip locked)
  returning j.*;
end $$;

-- Only the service role (edge functions) may run queue internals
revoke execute on function public.claim_notification_jobs(int) from public, anon, authenticated;
revoke execute on function public.refresh_prayer_history() from public, anon, authenticated;
revoke execute on function public.handle_new_portal_user() from public, anon, authenticated;
