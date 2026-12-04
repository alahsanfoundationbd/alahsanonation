-- RLS / permission tests. Run against a scratch database after supabase_stub.sql + migrations.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.as_user(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), false);
  perform set_config('request.jwt.claim.role', case when _uid is null then 'anon' else 'authenticated' end, false);
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com', '{"full_name":"User B"}'),
  ('00000000-0000-0000-0000-0000000000ff', 'owner@example.com', '{"full_name":"Owner"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000ff', 'super_admin');
insert into public.user_locations (user_id, label, source, latitude, longitude, timezone, is_default)
  values ('00000000-0000-0000-0000-00000000000b', 'B home', 'manual', 23.8, 90.4, 'Asia/Dhaka', true);
insert into public.in_app_notifications (user_id, kind, title, body)
  values ('00000000-0000-0000-0000-00000000000b', 'test', 'hi B', 'x'), ('00000000-0000-0000-0000-00000000000a', 'test', 'hi A', 'x');

do $$ begin
  assert (select count(*) from public.profiles) = 3, 'signup trigger created profiles';
  assert (select count(*) from public.notification_preferences) = 3, 'signup trigger created prefs';
  raise notice 'PASS signup bootstrap';
end $$;

-- ---------- User A ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$
declare n int;
begin
  assert (select count(*) from public.profiles) = 1, 'A sees only own profile';
  assert (select count(*) from public.user_locations) = 0, 'A cannot see B locations';
  assert (select count(*) from public.in_app_notifications) = 1, 'A sees only own notifications';
  assert (select count(*) from public.admin_audit_logs) = 0, 'A cannot read audit logs';
  assert (select count(*) from public.user_roles) = 1, 'A sees only own role';
  begin
    insert into public.user_locations (user_id, label, source, latitude, longitude, timezone)
      values ('00000000-0000-0000-0000-00000000000b', 'evil', 'manual', 1, 1, 'UTC');
    raise exception 'FAIL: A inserted location for B';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'super_admin');
    raise exception 'FAIL: A self-promoted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_set_role('00000000-0000-0000-0000-00000000000a', 'admin', true);
    raise exception 'FAIL: A granted admin';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_list_users();
    raise exception 'FAIL: A listed users';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.claim_notification_jobs(10);
    raise exception 'FAIL: A claimed jobs';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.notification_jobs (user_id, channel, kind, template_key, scheduled_at, idempotency_key)
      values ('00000000-0000-0000-0000-00000000000a', 'email', 'test', 'test', now(), 'x');
    raise exception 'FAIL: A inserted job';
  exception when insufficient_privilege then null; end;
  update public.notification_preferences set admin_paused = false, email_enabled = true where user_id = auth.uid();
  update public.profiles set is_active = false, full_name = 'A2' where id = auth.uid();
  update public.in_app_notifications set read_at = now() where title = 'hi B';
  get diagnostics n = row_count;
  assert n = 0, 'A cannot mark B notification';
  update public.platform_settings set value = '{"paused":true}' where key = 'notifications_global';
  get diagnostics n = row_count;
  assert n = 0, 'A cannot change platform settings';
  assert public.mark_notifications_read() = 1, 'A marks own notification read';
  insert into public.prayer_tracking (user_id, prayer_date, prayer, status) values (auth.uid(), current_date, 'fajr', 'on_time');
  raise notice 'PASS user A isolation';
end $$;
reset role;
do $$ begin
  assert (select is_active from public.profiles where email = 'a@example.com'), 'A could not deactivate self (guard)';
  assert (select full_name from public.profiles where email = 'a@example.com') = 'A2', 'A can edit own name';
  assert (select email_consent_at is not null from public.notification_preferences np join public.profiles p on p.id = np.user_id where p.email = 'a@example.com'), 'consent recorded';
  assert (select prayed_count from public.prayer_history where user_id = '00000000-0000-0000-0000-00000000000a') = 1, 'history trigger';
  raise notice 'PASS guards and history';
end $$;

-- ---------- anon ----------
select pg_temp.as_user(null);
set role anon;
do $$ begin
  assert (select count(*) from public.profiles) = 0, 'anon sees no profiles';
  assert (select count(*) from public.prayer_calculation_methods) > 0, 'anon reads methods';
  assert (select count(*) from public.platform_settings where key = 'scheduler') = 0, 'anon cannot read private settings';
  assert (select count(*) from public.platform_settings where key = 'branding') = 1, 'anon reads public settings';
  begin
    perform 1 from public.user_locations;
    raise exception 'FAIL: anon read user_locations';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS anon';
end $$;
reset role;

-- ---------- Super admin ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
do $$ begin
  -- Sub-admin roles are disabled: nobody, not even the super admin, can grant them.
  begin
    perform public.admin_set_role('00000000-0000-0000-0000-00000000000a', 'admin', true);
    raise exception 'FAIL: super admin granted a sub-admin role';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_set_role('00000000-0000-0000-0000-00000000000b', 'super_admin', true);
    raise exception 'FAIL: granted super_admin';
  exception when insufficient_privilege then null; end;
  update public.platform_settings set value = '{"paused":false,"email":true,"push":true,"in_app":true}' where key = 'notifications_global';
  assert (select count(*) from public.admin_audit_logs) >= 1, 'audit logs written';
  assert (select count(*) from public.admin_list_users()) = 3, 'super admin lists users';
  assert (select count(*) from public.profiles) = 3, 'super admin sees all profiles';
  raise notice 'PASS super admin';
end $$;
reset role;

-- ---------- Legacy sub-admin (A) has no admin access any more ----------
-- A row left over from before this change must not grant anything.
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'admin')
  on conflict do nothing;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ declare n int; begin
  assert not public.is_admin(), 'legacy sub-admin is not an admin';
  assert (select count(*) from public.profiles) = 1, 'legacy sub-admin sees only own profile';
  begin
    perform public.admin_list_users();
    raise exception 'FAIL: legacy sub-admin listed users';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_set_role('00000000-0000-0000-0000-00000000000b', 'admin', true);
    raise exception 'FAIL: legacy sub-admin granted admin';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_set_user_active('00000000-0000-0000-0000-0000000000ff', false);
    raise exception 'FAIL: legacy sub-admin deactivated owner';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_set_user_notification_pause('00000000-0000-0000-0000-00000000000b', true);
    raise exception 'FAIL: legacy sub-admin paused a user';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.announcements (title_bn, body_bn, is_published) values ('ঘোষণা', 'বিস্তারিত', true);
    raise exception 'FAIL: legacy sub-admin published an announcement';
  exception when insufficient_privilege then null; end;
  update public.platform_settings set value = '{}' where key = 'notifications_global';
  get diagnostics n = row_count;
  assert n = 0, 'legacy sub-admin cannot change platform settings';
  assert (select count(*) from public.admin_audit_logs) = 0, 'legacy sub-admin cannot read audit logs';
  raise notice 'PASS legacy sub-admin has no admin access';
end $$;
reset role;

-- ---------- Gmail: thanks + welcome are queued by the database ----------
do $$ begin
  assert (select count(*) from public.notification_jobs
           where user_id = '00000000-0000-0000-0000-00000000000a' and kind = 'prayed_thanks') = 1,
         'thanks email queued when A marked fajr on_time';
  assert (select count(*) from public.notification_jobs
           where user_id = '00000000-0000-0000-0000-00000000000b' and kind = 'prayed_thanks') = 0,
         'no thanks email without consent';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ begin
  assert public.claim_welcome_email(), 'first sign-in claims the welcome email';
  assert not public.claim_welcome_email(), 'welcome email is claimed only once';
  raise notice 'PASS gmail thanks and welcome queue';
end $$;
reset role;
-- Clear the Gmail jobs so the queue test below starts from an empty queue.
delete from public.notification_jobs;

-- ---------- Queue: duplicates + claim ----------
set role service_role;
do $$ declare n int; begin
  insert into public.notification_jobs (user_id, channel, kind, template_key, scheduled_at, idempotency_key)
    values ('00000000-0000-0000-0000-00000000000a', 'in_app', 'test', 'test', now() - interval '1 minute', 'dup-key');
  insert into public.notification_jobs (user_id, channel, kind, template_key, scheduled_at, idempotency_key)
    values ('00000000-0000-0000-0000-00000000000a', 'in_app', 'test', 'test', now() - interval '1 minute', 'dup-key')
    on conflict (idempotency_key) do nothing;
  assert (select count(*) from public.notification_jobs where idempotency_key = 'dup-key') = 1, 'duplicate prevented';
  select count(*) into n from public.claim_notification_jobs(10);
  assert n = 1, 'claimed one job';
  select count(*) into n from public.claim_notification_jobs(10);
  assert n = 0, 'job not claimed twice';
  raise notice 'PASS queue idempotency';
end $$;
-- ---------- Jamaat reminders: mosques public, preferences/answers private ----------
reset role;
insert into public.mosques (id, name, jamaat_times) values ('00000000-0000-0000-0000-0000000000a1', 'Baitul Test', '{"dhuhr":"13:30"}');
insert into public.jamaat_preferences (user_id, enabled, mosque_id) values ('00000000-0000-0000-0000-00000000000a', true, '00000000-0000-0000-0000-0000000000a1');
insert into public.jamaat_responses (user_id, prayer_date, prayer, response) values ('00000000-0000-0000-0000-00000000000a', '2026-12-03', 'dhuhr', 'going');
select pg_temp.as_user(null);
set role anon;
do $$ begin
  assert (select count(*) from public.mosques) = 1, 'anon reads active mosques';
  raise notice 'PASS mosques public read';
end $$;
reset role;
-- user B (plain user)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  assert (select count(*) from public.jamaat_preferences) = 0, 'B cannot see A jamaat prefs';
  assert (select count(*) from public.jamaat_responses) = 0, 'B cannot see A answers';
  begin
    insert into public.mosques (name) values ('evil mosque');
    raise exception 'B should not create mosques';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.jamaat_responses (user_id, prayer_date, prayer, response) values ('00000000-0000-0000-0000-00000000000a', '2026-12-03', 'asr', 'going');
    raise exception 'B should not answer for A';
  exception when insufficient_privilege then null; end;
  insert into public.jamaat_preferences (user_id, enabled, lead_minutes) values ('00000000-0000-0000-0000-00000000000b', true, 60);
  assert (select count(*) from public.jamaat_preferences) = 1, 'B manages own jamaat prefs';
  raise notice 'PASS jamaat privacy';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
do $$ begin
  insert into public.mosques (name, jamaat_times) values ('Admin mosque', '{"maghrib":"+5"}');
  assert (select count(*) from public.mosques) = 2, 'admin manages mosques';
  assert (select count(*) from public.jamaat_responses) = 0, 'admins do not see who prayed';
  raise notice 'PASS jamaat admin';
end $$;
reset role;
-- ---------- Jamaat calendar, default mosque, "preparing" ----------
insert into public.mosque_jamaat_calendar (mosque_id, jamaat_date, jamaat_times, note)
  values ('00000000-0000-0000-0000-0000000000a1', '2026-12-05', '{"fajr":"05:45"}', 'winter');
insert into public.jamaat_responses (user_id, prayer_date, prayer, response) values ('00000000-0000-0000-0000-00000000000a', '2026-12-03', 'asr', 'preparing');
do $$ begin
  begin
    update public.mosques set is_default = true;  -- two mosques cannot both be default
    raise exception 'only one default mosque allowed';
  exception when unique_violation then null; end;
  raise notice 'PASS one default mosque';
end $$;
select pg_temp.as_user(null);
set role anon;
do $$ begin
  assert (select count(*) from public.mosque_jamaat_calendar) = 1, 'anon reads jamaat calendar';
  raise notice 'PASS jamaat calendar public read';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  begin
    insert into public.mosque_jamaat_calendar (mosque_id, jamaat_date) values ('00000000-0000-0000-0000-0000000000a1', '2026-12-06');
    raise exception 'B should not edit the jamaat calendar';
  exception when insufficient_privilege then null; end;
  update public.mosque_jamaat_calendar set note = 'hacked';
  assert (select note from public.mosque_jamaat_calendar limit 1) = 'winter', 'B cannot change the calendar';
  raise notice 'PASS jamaat calendar admin only';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
do $$ begin
  insert into public.mosque_jamaat_calendar (mosque_id, jamaat_date, jamaat_times) values ('00000000-0000-0000-0000-0000000000a1', '2026-12-06', '{"isha":"20:30"}');
  update public.mosques set is_default = true where id = '00000000-0000-0000-0000-0000000000a1';
  assert (select count(*) from public.mosque_jamaat_calendar) = 2, 'admin manages jamaat calendar';
  insert into public.prayer_time_overrides (location_key, prayer, start_date, end_date, fixed_time, from_calendar)
    values ('BD-dhaka', 'fajr', '2026-12-05', '2026-12-05', '05:10', true);
  delete from public.prayer_time_overrides where from_calendar and location_key = 'BD-dhaka';
  raise notice 'PASS jamaat calendar admin write';
end $$;
reset role;
-- ---------- mosque managers ----------
insert into public.mosques (id, name, jamaat_times) values ('00000000-0000-0000-0000-0000000000a2', 'Other Masjid', '{"dhuhr":"13:00"}')
  on conflict (id) do nothing;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  begin
    insert into public.mosque_managers (user_id, mosque_id) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000a1');
    raise exception 'FAIL: B made themself a mosque manager';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS only the super admin assigns mosque managers';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
insert into public.mosque_managers (user_id, mosque_id) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000a1');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  -- Mosque-manager rights are disabled: only the super admin edits mosques.
  update public.mosques set adhan_times = '{"dhuhr":"12:45"}', name = 'Renamed', is_default = false where id = '00000000-0000-0000-0000-0000000000a1';
  update public.mosques set adhan_times = '{"dhuhr":"12:00"}' where id = '00000000-0000-0000-0000-0000000000a2';
  begin
    insert into public.mosque_jamaat_calendar (mosque_id, jamaat_date, adhan_times) values ('00000000-0000-0000-0000-0000000000a1', '2026-12-07', '{"dhuhr":"12:30"}');
    raise exception 'FAIL: legacy mosque manager wrote the calendar';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert coalesce((select adhan_times->>'dhuhr' from public.mosques where id = '00000000-0000-0000-0000-0000000000a1'), '') <> '12:45', 'legacy manager cannot change adhan time';
  assert (select name from public.mosques where id = '00000000-0000-0000-0000-0000000000a1') <> 'Renamed', 'manager cannot rename';
  assert (select is_default from public.mosques where id = '00000000-0000-0000-0000-0000000000a1'), 'manager cannot change default';
  assert (select adhan_times from public.mosques where id = '00000000-0000-0000-0000-0000000000a2') = '{}'::jsonb, 'manager cannot touch another mosque';
  raise notice 'PASS legacy mosque managers have no edit rights';
end $$;
-- ---------- notification rules (super admin only) ----------
reset role;
do $$ begin
  assert (select count(*) from public.notification_rules where sort_order < 90 and split_from is null) = 6, 'six example rules seeded';
  assert (select count(*) from public.notification_rules) = 14, 'examples + split copy + imported old reminders';
  assert not exists (select 1 from public.notification_rules where is_active), 'example rules start switched off';
  raise notice 'PASS example rules seeded and off';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  assert (select count(*) from public.notification_rules) = 0, 'normal user cannot read rules';
  begin
    insert into public.notification_rules (prayer, title, body) values ('fajr', 'x', 'y');
    raise exception 'FAIL: normal user created a rule';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS normal users cannot read or write rules';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
insert into public.notification_rules (id, prayer, rule_type, channels, title, body, is_active)
  values ('00000000-0000-0000-0000-0000000000c1', 'asr', 'waqt', array['push','email'], 'আসর', 'সময় হয়েছে', true);
do $$ begin
  begin
    insert into public.notification_rules (prayer, title, body, channels) values ('fajr', 'x', 'y', array['sms']);
    raise exception 'FAIL: unknown channel accepted';
  exception when check_violation then null; end;
  raise notice 'PASS super admin writes rules; bad channels rejected';
end $$;
reset role;
-- waiting messages of the rule (queued by the service)
insert into public.notification_jobs (user_id, channel, kind, template_key, payload, scheduled_at, idempotency_key, max_attempts) values
  ('00000000-0000-0000-0000-00000000000b', 'push', 'rule_reminder', 'rule', jsonb_build_object('rule_id', '00000000-0000-0000-0000-0000000000c1', 'version', 1, 'date', '2030-01-01', 'prayer', 'asr'), now() + interval '1 hour', 'rt-edit-1', 4),
  ('00000000-0000-0000-0000-00000000000b', 'push', 'rule_reminder', 'rule', jsonb_build_object('rule_id', 'other', 'version', 1, 'date', '2030-01-02', 'prayer', 'isha'), now() + interval '1 hour', 'rt-pray-1', 4),
  ('00000000-0000-0000-0000-00000000000b', 'push', 'rule_reminder', 'rule', jsonb_build_object('rule_id', 'other', 'version', 1, 'date', '2030-01-02', 'prayer', 'fajr'), now() + interval '1 hour', 'rt-pray-2', 4);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
update public.notification_rules set sort_order = 9 where id = '00000000-0000-0000-0000-0000000000c1';
reset role;
do $$ begin
  assert (select version from public.notification_rules where id = '00000000-0000-0000-0000-0000000000c1') = 1, 'sort order alone keeps the version';
  assert (select status from public.notification_jobs where idempotency_key = 'rt-edit-1') = 'pending', 'job kept when nothing changed';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
update public.notification_rules set body = 'নতুন লেখা' where id = '00000000-0000-0000-0000-0000000000c1';
reset role;
do $$ begin
  assert (select version from public.notification_rules where id = '00000000-0000-0000-0000-0000000000c1') = 2, 'edit bumps the version';
  assert (select status from public.notification_jobs where idempotency_key = 'rt-edit-1') = 'cancelled', 'edit cancels waiting messages';
  raise notice 'PASS editing a rule updates its waiting messages';
end $$;
-- marking a prayer done stops that prayer's rule reminders only
insert into public.prayer_tracking (user_id, prayer_date, prayer, status) values ('00000000-0000-0000-0000-00000000000b', '2030-01-02', 'isha', 'on_time');
do $$ begin
  assert (select status from public.notification_jobs where idempotency_key = 'rt-pray-1') = 'cancelled', 'prayed stops that prayer';
  assert (select status from public.notification_jobs where idempotency_key = 'rt-pray-2') = 'pending', 'other prayers keep their reminders';
  raise notice 'PASS prayed stops the remaining reminders of that prayer';
end $$;
-- deleting a rule cancels its messages
insert into public.notification_jobs (user_id, channel, kind, template_key, payload, scheduled_at, idempotency_key, max_attempts) values
  ('00000000-0000-0000-0000-00000000000b', 'email', 'rule_reminder', 'rule', jsonb_build_object('rule_id', '00000000-0000-0000-0000-0000000000c1', 'version', 2, 'date', '2030-01-03', 'prayer', 'asr'), now() + interval '1 hour', 'rt-del-1', 4);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
delete from public.notification_rules where id = '00000000-0000-0000-0000-0000000000c1';
reset role;
do $$ begin
  assert (select status from public.notification_jobs where idempotency_key = 'rt-del-1') = 'cancelled', 'delete cancels waiting messages';
  raise notice 'PASS deleting a rule cancels its waiting messages';
end $$;
-- ---------- scheduled announcements: channels + cancel ----------
insert into public.announcements (id, title_bn, body_bn, is_published, notify_users, starts_at, channels)
  values ('00000000-0000-0000-0000-0000000000d1', 'ঘোষণা', 'লেখা', true, true, now() + interval '1 day', array['push']);
insert into public.notification_jobs (user_id, channel, kind, template_key, payload, scheduled_at, idempotency_key, max_attempts) values
  ('00000000-0000-0000-0000-00000000000b', 'push', 'announcement', 'announcement', jsonb_build_object('announcement_id', '00000000-0000-0000-0000-0000000000d1'), now() + interval '1 day', 'ann-cancel-1', 4);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  assert not exists (select 1 from public.announcements where id = '00000000-0000-0000-0000-0000000000d1'), 'future announcement hidden from users';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
update public.announcements set cancelled_at = now() where id = '00000000-0000-0000-0000-0000000000d1';
reset role;
do $$ begin
  assert (select status from public.notification_jobs where idempotency_key = 'ann-cancel-1') = 'cancelled', 'cancel stops waiting announcement messages';
  begin
    update public.announcements set channels = array['fax'] where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'FAIL: unknown announcement channel accepted';
  exception when check_violation then null; end;
  assert (select (value->>'daily_limit')::int from public.platform_settings where key = 'email_limits') = 500, 'Gmail daily limit 500';
  raise notice 'PASS announcements: channels, cancel and Gmail limit';
end $$;
-- ---------- default mosque in one step ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  begin
    perform public.admin_set_default_mosque('00000000-0000-0000-0000-0000000000a2');
    raise exception 'FAIL: normal user set the default mosque';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
select public.admin_set_default_mosque('00000000-0000-0000-0000-0000000000a2');
reset role;
do $$ begin
  assert (select count(*) from public.mosques where is_default) = 1, 'exactly one default mosque';
  assert (select is_default from public.mosques where id = '00000000-0000-0000-0000-0000000000a2'), 'new default set';
  raise notice 'PASS default mosque set atomically by the super admin only';
end $$;
-- ---------- waqt sections (iftar, one tab per message, follow-ups) ----------
do $$ begin
  assert not exists (select 1 from public.notification_rules where cardinality(channels) > 1), 'two-channel rules split into one tab each';
  assert (select count(*) from public.notification_sections) = 14, '7 sections x 2 tabs';
  assert exists (select 1 from public.notification_rules where prayer = 'iftar' and not is_active), 'old iftar reminder brought in, switched off';
  assert not exists (select 1 from public.notification_rules where sort_order = 90 and is_active), 'imported old reminders stay off';
  assert (select count(*) from public.notification_rules where split_from is not null) >= 1, 'split copy recorded';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  assert (select count(*) from public.notification_sections) = 0, 'normal user cannot read sections';
  begin
    perform * from public.admin_announcement_history(10);
    raise exception 'FAIL: normal user read announcement history';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.admin_delivery_report(7);
    raise exception 'FAIL: normal user read delivery report';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
insert into public.notification_rules (prayer, rule_type, channels, title, body, is_active) values ('iftar', 'waqt', array['push'], 'ইফতার', 'ইফতার {{time}}', true);
update public.notification_sections set followup_count = 5 where section = 'fajr' and channel = 'push';
do $$ begin
  assert (select count(*) from public.notification_sections) = 14, 'super admin reads sections';
  perform * from public.admin_announcement_history(10);
  perform * from public.admin_delivery_report(7);
end $$;
reset role;
insert into public.notification_jobs (user_id, channel, kind, template_key, payload, scheduled_at, idempotency_key, max_attempts) values
  ('00000000-0000-0000-0000-00000000000b', 'push', 'rule_followup', 'rule', jsonb_build_object('date', '2026-12-05', 'prayer', 'asr', 'prayer_key', 'asr'), now() + interval '1 hour', 'fu-stop-1', 3),
  ('00000000-0000-0000-0000-00000000000b', 'push', 'rule_reminder', 'rule', jsonb_build_object('date', '2026-12-05', 'prayer', 'asr', 'prayer_key', 'asr'), now() + interval '1 hour', 'fu-stop-2', 3),
  ('00000000-0000-0000-0000-00000000000b', 'email', 'rule_reminder', 'rule', jsonb_build_object('date', '2026-12-05', 'prayer', 'dhuhr', 'prayer_key', 'dhuhr'), now() + interval '1 hour', 'sec-off-1', 3);
insert into public.prayer_tracking (user_id, prayer_date, prayer, status) values ('00000000-0000-0000-0000-00000000000b', '2026-12-05', 'asr', 'on_time')
  on conflict (user_id, prayer_date, prayer) do update set status = excluded.status;
update public.notification_sections set is_enabled = false where section = 'dhuhr' and channel = 'email';
do $$ begin
  assert (select status from public.notification_jobs where idempotency_key = 'fu-stop-1') = 'cancelled', 'prayed stops follow-ups';
  assert (select status from public.notification_jobs where idempotency_key = 'fu-stop-2') = 'cancelled', 'prayed stops reminders';
  assert (select status from public.notification_jobs where idempotency_key = 'sec-off-1') = 'cancelled', 'tab switched off stops its waiting messages';
  begin
    update public.notification_sections set followup_count = 99 where section = 'fajr' and channel = 'push';
    raise exception 'FAIL: follow-up count out of range accepted';
  exception when check_violation then null; end;
  raise notice 'PASS waqt sections: iftar, split tabs, follow-ups, tab switch, admin reports';
end $$;
-- ---------- হাজিরা (attendance) ----------
-- Normal user B: cannot see or edit schedules, cannot answer for someone else, sees only own answers.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$
declare r jsonb; _today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  assert (select count(*) from public.attendance_schedules) = 0, 'user cannot read schedules';
  begin
    insert into public.attendance_schedules (prayer, title, body) values ('fajr', 'x', 'y');
    raise exception 'FAIL: user created attendance schedule';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.attendance_responses (user_id, prayer_date, prayer, response) values ('00000000-0000-0000-0000-00000000000a', _today, 'fajr', 'prayed');
    raise exception 'FAIL: user wrote attendance directly';
  exception when insufficient_privilege then null; end;
  begin
    perform public.attendance_record('00000000-0000-0000-0000-00000000000a', _today, 'fajr', 'prayed', 'web', null);
    raise exception 'FAIL: user called attendance_record for someone else';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.admin_attendance_report(_today - 7, _today);
    raise exception 'FAIL: user read attendance report';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_engine_status();
    raise exception 'FAIL: user read engine status';
  exception when insufficient_privilege then null; end;
  r := public.my_attendance(_today, 'asr', 'not_prayed', 'popup');
  assert (r->>'ok')::boolean and (r->>'tracked') = 'missed', 'not prayed → missed in tracker';
  assert (r->>'replies_queued')::int = 2, 'nasihat queued to email + push';
  assert (select count(*) from public.attendance_responses) = 1, 'user sees own answer';
  r := public.my_attendance(_today, 'asr', 'not_prayed', 'web');
  assert (r->>'replies_queued')::int = 0, 'same answer twice → no second reply';
  r := public.my_attendance(_today, 'asr', 'qada', 'web');
  assert (r->>'tracked') = 'qada' and (r->>'replies_queued')::int = 2, 'qada → tracker qada + nasihat';
  begin
    perform public.my_attendance(_today - 30, 'asr', 'prayed', 'web');
    raise exception 'FAIL: old date accepted';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ declare _today date := (now() at time zone 'Asia/Dhaka')::date; begin
  assert (select status from public.prayer_tracking where user_id = '00000000-0000-0000-0000-00000000000b' and prayer_date = _today and prayer = 'asr') = 'qada', 'tracker row written';
  assert (select count(*) from public.notification_jobs where user_id = '00000000-0000-0000-0000-00000000000b' and kind = 'attendance_reply') = 4, 'reply jobs in the queue';
  assert (select payload->>'response' from public.notification_jobs where user_id = '00000000-0000-0000-0000-00000000000b' and kind = 'attendance_reply' and channel = 'email' order by created_at desc, id limit 1) in ('qada', 'not_prayed'), 'reply carries the answer';
end $$;

-- Super admin: schedules, test, report, engine status; answering stops the remaining attendance messages.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
do $$
declare _id uuid; r jsonb; v int; _today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  assert (select count(*) from public.attendance_schedules) = 5, 'five example schedules seeded';
  assert (select count(*) from public.attendance_schedules where is_active) = 0, 'examples start switched off';
  insert into public.attendance_schedules (prayer, timing, fixed_time, repeat_count, repeat_interval_minutes, channels, title, body, is_active)
    values ('dhuhr', 'fixed', '14:30', 3, 10, array['push', 'email'], 'হাজিরা {{prayer}}', 'পড়েছেন?', true) returning id, version into _id, v;
  update public.attendance_schedules set offset_minutes = offset_minutes where id = _id;
  assert (select version from public.attendance_schedules where id = _id) = v, 'no-op save keeps version';
  r := public.admin_attendance_test(_id);
  assert (r->>'queued')::int = 2, 'test queues push + email for the admin';
  update public.attendance_schedules set title = 'হাজিরা নতুন' where id = _id;
  assert (select version from public.attendance_schedules where id = _id) = v + 1, 'edit bumps version';
  assert (select count(*) from public.admin_attendance_report(_today - 1, _today)) >= 1, 'admin reads report';
  r := public.admin_engine_status();
  assert r ? 'sent_24h' and r ? 'overdue' and r ? 'cron', 'engine status shape';
  begin
    update public.attendance_schedules set fixed_time = '25:00' where id = _id;
    raise exception 'FAIL: bad clock accepted';
  exception when check_violation then null; end;
end $$;
reset role;
do $$ declare _today date := (now() at time zone 'Asia/Dhaka')::date; _sid uuid := (select id from public.attendance_schedules where title = 'হাজিরা নতুন'); r jsonb; begin
  assert (select count(*) from public.notification_jobs where kind = 'attendance' and status = 'cancelled' and payload->>'schedule_id' = _sid::text) = 2, 'editing a schedule cancels its waiting messages';
  insert into public.notification_jobs (user_id, channel, kind, template_key, payload, scheduled_at, idempotency_key, max_attempts) values
    ('00000000-0000-0000-0000-00000000000b', 'push', 'attendance', 'attendance', jsonb_build_object('schedule_id', _sid, 'version', 2, 'prayer', 'isha', 'date', _today::text), now() + interval '10 minutes', 'att-stop-1', 3),
    ('00000000-0000-0000-0000-00000000000b', 'email', 'attendance', 'attendance', jsonb_build_object('schedule_id', _sid, 'version', 2, 'prayer', 'isha', 'date', _today::text), now() + interval '20 minutes', 'att-stop-2', 3),
    ('00000000-0000-0000-0000-00000000000b', 'push', 'attendance', 'attendance', jsonb_build_object('schedule_id', _sid, 'version', 2, 'prayer', 'fajr', 'date', _today::text), now() + interval '20 minutes', 'att-keep-1', 3);
  r := public.attendance_record('00000000-0000-0000-0000-00000000000b', _today, 'isha', 'prayed', 'push', _sid);
  assert (r->>'stopped')::int = 2, 'answer stops remaining messages of that prayer';
  assert (select status from public.notification_jobs where idempotency_key = 'att-keep-1') = 'pending', 'other prayers keep their messages';
  assert (select status from public.prayer_tracking where user_id = '00000000-0000-0000-0000-00000000000b' and prayer_date = _today and prayer = 'isha') = 'on_time', 'prayed → on time';
  r := public.attendance_record('00000000-0000-0000-0000-00000000000b', _today, 'jumuah', 'prayed', 'email', gen_random_uuid());
  assert (select count(*) from public.prayer_tracking where user_id = '00000000-0000-0000-0000-00000000000b' and prayer_date = _today and prayer = 'dhuhr') = 1, 'Jumuah answer → Dhuhr slot; unknown schedule id is ignored';
  delete from public.attendance_schedules where id = _sid;
  assert (select status from public.notification_jobs where idempotency_key = 'att-keep-1') = 'cancelled', 'deleting a schedule cancels its messages';
  raise notice 'PASS attendance: RLS, answers, tracker, replies, stop rules, admin test/report/engine status';
end $$;

-- ---------- Contact messages ----------
reset role;
select pg_temp.as_user(null);
set role anon;
do $$ begin
  insert into public.contact_messages (name, email, message) values ('Guest', 'Guest@Example.com', 'Assalamu alaikum, test message');
  begin
    insert into public.contact_messages (name, email, message) values ('G', 'bad', 'x');
    raise exception 'FAIL: invalid contact message accepted';
  exception when check_violation then null; end;
  assert (select count(*) from public.contact_messages) = 0, 'guests cannot read messages';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ begin
  assert (select count(*) from public.contact_messages) = 0, 'users cannot read messages';
  update public.contact_messages set is_read = true;
  delete from public.contact_messages;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.contact_messages) = 1, 'users cannot change or delete messages';
  assert (select email from public.contact_messages) = 'guest@example.com', 'email normalised';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
do $$ begin
  assert (select count(*) from public.contact_messages) = 1, 'super admin reads messages';
  update public.contact_messages set is_read = true;
  assert (select bool_and(is_read) from public.contact_messages), 'super admin marks read';
end $$;
reset role;
select pg_temp.as_user(null);
set role anon;
do $$ declare i int; begin
  for i in 1..4 loop insert into public.contact_messages (name, email, message) values ('Guest', 'guest@example.com', 'message number ' || i); end loop;
  begin
    insert into public.contact_messages (name, email, message) values ('Guest', 'guest@example.com', 'one too many');
    raise exception 'FAIL: flood guard';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  raise notice 'PASS contact messages: guest insert, admin-only read/update/delete, validation, flood guard';
end $$;
reset role;
-- Legacy tables locked down: visitors read site content only, admins write.
select pg_temp.as_user(null);
set role anon;
do $$ begin
  assert (select count(*) from public.site_settings) >= 1, 'guests read site settings';
  begin
    update public.site_settings set value = '{}'::jsonb;
    raise exception 'FAIL: guest edited site settings';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from public.donations;
    raise exception 'FAIL: guest read donations';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ begin
  update public.site_settings set value = '{"hacked":true}'::jsonb;
  assert not exists (select 1 from public.site_settings where value ? 'hacked'), 'users cannot edit site settings';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
do $$ begin
  update public.site_settings set value = value || '{"checked":true}'::jsonb where key = 'settings';
  assert exists (select 1 from public.site_settings where value ? 'checked'), 'super admin edits site settings';
  raise notice 'PASS legacy tables: public read, admin-only write, donations closed';
end $$;
reset role;

-- ---------- Bell inbox: server writes once per reminder, users only read ----------
reset role;
do $$
declare id1 uuid; id2 uuid;
begin
  id1 := public.inbox_record('00000000-0000-0000-0000-00000000000a', 'k:jamaat:1', 'jamaat_reminder', 'যোহর', 'জামাত ১৫ মিনিট পর', '/namaz', 'push', null, '{"prayer":"dhuhr","date":"2026-12-04"}', '[{"label":"পড়েছি","url":"/namaz/action?t=1","kind":"prayed"}]');
  id2 := public.inbox_record('00000000-0000-0000-0000-00000000000a', 'k:jamaat:1', 'jamaat_reminder', 'যোহর', 'জামাত ১৫ মিনিট পর', '/namaz', 'gmail', null, '{}', '[]');
  perform public.inbox_record('00000000-0000-0000-0000-00000000000a', 'k:jamaat:1', 'jamaat_reminder', 'যোহর', 'x', '/namaz', null, null, '{}', '[]');
  assert id1 = id2, 'same reminder on two channels is one inbox message';
  assert (select via from public.in_app_notifications where id = id1) = array['gmail','push'], 'via lists both channels';
  assert (select jsonb_array_length(actions) from public.in_app_notifications where id = id1) = 1, 'buttons kept';
  begin
    perform public.inbox_record('00000000-0000-0000-0000-00000000000a', 'k:bad', 'x', 't', 'b', null, 'sms', null, '{}', '[]');
    raise exception 'FAIL: unknown channel accepted';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  raise notice 'PASS bell inbox dedupe';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ begin
  begin
    perform public.inbox_record('00000000-0000-0000-0000-00000000000a', 'k:evil', 'x', 't', 'b', null, 'push', null, '{}', '[]');
    raise exception 'FAIL: user wrote to inbox';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.in_app_notifications (user_id, kind, title, body) values (auth.uid(), 'x', 'self', 'x');
    raise exception 'FAIL: user inserted inbox row';
  exception when insufficient_privilege then null; end;
  assert exists (select 1 from public.in_app_notifications where mirror_key = 'k:jamaat:1'), 'user reads own inbox message';
  raise notice 'PASS bell inbox read-only for users';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  assert not exists (select 1 from public.in_app_notifications where mirror_key = 'k:jamaat:1'), 'B cannot read A inbox';
end $$;
reset role;

-- ---------- Central brain: personal calendar, modes, guardian view, monitor ----------
reset role;
select set_config('test.b_member', (select member_id from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), false);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ begin
  insert into public.user_jamaat_schedules (user_id, prayer, jamaat_time, start_date, end_date) values (auth.uid(), 'isha', '20:30', '2026-12-04', '2026-12-31');
  insert into public.user_brain_state (user_id, quiet_enabled, mode) values (auth.uid(), true, 'travel');
  begin
    insert into public.user_jamaat_schedules (user_id, prayer, jamaat_time, start_date) values ('00000000-0000-0000-0000-00000000000b', 'isha', '20:30', '2026-12-04');
    raise exception 'FAIL: wrote another user schedule';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_live_monitor();
    raise exception 'FAIL: user read the live monitor';
  exception when insufficient_privilege then null; end;
  perform public.guardian_invite(current_setting('test.b_member'));
  assert (select count(*) from public.guardian_list()) = 1, 'owner sees the pending share';
  assert (public.my_rank() ? 'total'), 'rank returns totals only';
  raise notice 'PASS personal calendar, modes, guardian invite';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ declare _l uuid; begin
  assert not exists (select 1 from public.user_jamaat_schedules), 'B cannot read A schedules';
  assert not exists (select 1 from public.user_brain_state), 'B cannot read A modes';
  select id into _l from public.guardian_links where viewer_id = auth.uid();
  begin
    perform * from public.guardian_progress(_l, '2026-12-01', '2026-12-04');
    raise exception 'FAIL: progress visible before consent';
  exception when insufficient_privilege then null; end;
  perform public.guardian_respond(_l, true);
  perform * from public.guardian_progress(_l, '2026-12-01', '2026-12-04');
  assert exists (select 1 from public.in_app_notifications where kind = 'guardian'), 'viewer got the invite in the inbox';
  raise notice 'PASS guardian view needs consent';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ begin
  perform public.guardian_revoke((select id from public.guardian_links where owner_id = auth.uid()));
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  begin
    perform * from public.guardian_progress((select id from public.guardian_links where viewer_id = auth.uid()), '2026-12-01', '2026-12-04');
    raise exception 'FAIL: progress visible after revoke';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS guardian revoke';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
set role authenticated;
do $$ begin
  assert (public.admin_live_monitor() ? 'stream'), 'super admin reads the live monitor';
  raise notice 'PASS live monitor for admins';
end $$;
reset role;
do $$ begin
  insert into public.notification_jobs (user_id, channel, kind, template_key, payload, scheduled_at, idempotency_key)
  values ('00000000-0000-0000-0000-00000000000a', 'push', 'brain_step', 'brain_step', '{"date":"2026-12-04","prayer":"dhuhr"}', now() + interval '1 hour', 'test:brain:1'),
         ('00000000-0000-0000-0000-00000000000a', 'push', 'brain_step', 'brain_step', '{"date":"2026-12-04","prayer":"asr"}', now() + interval '1 hour', 'test:brain:2');
  insert into public.prayer_tracking (user_id, prayer_date, prayer, status) values ('00000000-0000-0000-0000-00000000000a', '2026-12-04', 'dhuhr', 'jamaat')
  on conflict (user_id, prayer_date, prayer) do update set status = 'jamaat';
  assert (select status from public.notification_jobs where idempotency_key = 'test:brain:1') = 'cancelled', 'prayed mark stops that prayer';
  assert (select status from public.notification_jobs where idempotency_key = 'test:brain:2') = 'pending', 'other prayers continue';
  assert public.namaz_strip_emoji('আলহামদুলিল্লাহ 🤲 হাজিরা ✅') = 'আলহামদুলিল্লাহ হাজিরা', 'emoji stripped';
  assert not exists (select 1 from public.claim_notification_jobs_window(500, 12, 0, 1) c where c.idempotency_key like 'test:brain:%'), 'future jobs are not claimed early';
  raise notice 'PASS brain stop on mark, emoji cleanup, precise claim';
end $$;

select 'ALL RLS TESTS PASSED' as result;
