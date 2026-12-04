-- =====================================================================
-- Al Ahsan Namaz Portal — central brain (মূল মস্তিষ্ক), personal mosque
-- calendar, quiet hours and modes, guardian view, private dashboard,
-- live monitor and precise (second-level) dispatch.
--
--  1. user_jamaat_schedules  : the user's own jamaat times by date range
--                              ("৪ ডিসেম্বর থেকে মাসের শেষ পর্যন্ত এশা ৮:৩০")
--  2. jamaat_preferences.own_mosque_name : the user's mosque name
--  3. user_brain_state       : quiet hours, sleep / travel / sick mode
--  4. brain_messages         : ayah / hadith / nasihat library (admin-managed)
--  5. guardian_links         : consent-based progress sharing
--  6. my_* RPCs              : private dashboard, rank, notification history
--  7. admin RPCs             : live monitor, per-user message control
--  8. claim_notification_jobs_window + 10-second sharded dispatchers
--  9. answering / marking a prayer stops that prayer's brain messages
-- 10. emoji removed from stored templates (one calm brand voice)
-- Re-runnable.
-- =====================================================================

-- ---------- 1. personal jamaat calendar ----------
create table if not exists public.user_jamaat_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prayer text not null check (prayer in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'jumuah')),
  jamaat_time text not null check (jamaat_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  start_date date not null,
  end_date date,
  note text check (note is null or char_length(note) <= 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists idx_user_jamaat_sched on public.user_jamaat_schedules (user_id, start_date);
alter table public.user_jamaat_schedules enable row level security;
grant select, insert, update, delete on public.user_jamaat_schedules to authenticated;
drop policy if exists ujs_own on public.user_jamaat_schedules;
create policy ujs_own on public.user_jamaat_schedules for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists ujs_admin_read on public.user_jamaat_schedules;
create policy ujs_admin_read on public.user_jamaat_schedules for select to authenticated using (public.is_admin());

alter table public.jamaat_preferences add column if not exists own_mosque_name text;
do $$ begin
  alter table public.jamaat_preferences add constraint jp_own_mosque_len check (own_mosque_name is null or char_length(own_mosque_name) <= 120);
exception when duplicate_object then null; end $$;

-- ---------- 3. quiet hours and modes ----------
create table if not exists public.user_brain_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  quiet_enabled boolean not null default false,
  quiet_start text not null default '23:00' check (quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_end text not null default '04:30' check (quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_level text not null default 'reduce' check (quiet_level in ('reduce', 'mute')),
  mode text not null default 'normal' check (mode in ('normal', 'sleep', 'travel', 'sick')),
  mode_level text not null default 'reduce' check (mode_level in ('reduce', 'mute')),
  mode_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.user_brain_state enable row level security;
grant select, insert, update on public.user_brain_state to authenticated;
drop policy if exists ubs_own on public.user_brain_state;
create policy ubs_own on public.user_brain_state for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists ubs_admin_read on public.user_brain_state;
create policy ubs_admin_read on public.user_brain_state for select to authenticated using (public.is_admin());

-- ---------- 4. message library ----------
create table if not exists public.brain_messages (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  kind text not null check (kind in ('ayah', 'hadith', 'nasihat')),
  stage text not null check (stage in ('prepare', 'adhan', 'jamaat', 'ask', 'missed', 'prayed', 'streak', 'travel', 'any')),
  prayer text check (prayer is null or prayer in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')),
  body_bn text not null check (char_length(body_bn) between 2 and 600),
  body_en text check (body_en is null or char_length(body_en) <= 600),
  source text check (source is null or char_length(source) <= 120),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.brain_messages enable row level security;
grant select, insert, update, delete on public.brain_messages to authenticated;
drop policy if exists bm_admin on public.brain_messages;
create policy bm_admin on public.brain_messages for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

insert into public.brain_messages (code, kind, stage, prayer, body_bn, body_en, source) values
  ('a-nisa-103', 'ayah', 'any', null, 'নিশ্চয়ই নির্ধারিত সময়ে নামাজ আদায় করা মুমিনদের জন্য ফরজ।', 'Indeed, prayer has been decreed upon the believers at fixed times.', 'সূরা আন-নিসা ৪:১০৩'),
  ('a-baqara-238', 'ayah', 'any', null, 'তোমরা নামাজসমূহের প্রতি যত্নবান হও, বিশেষ করে মধ্যবর্তী নামাজের।', 'Guard strictly the prayers, especially the middle prayer.', 'সূরা আল-বাকারা ২:২৩৮'),
  ('a-ankabut-45', 'ayah', 'any', null, 'নিশ্চয়ই নামাজ অশ্লীল ও মন্দ কাজ থেকে বিরত রাখে।', 'Indeed, prayer prohibits immorality and wrongdoing.', 'সূরা আল-আনকাবুত ২৯:৪৫'),
  ('a-baqara-45', 'ayah', 'any', null, 'তোমরা ধৈর্য ও নামাজের মাধ্যমে সাহায্য প্রার্থনা করো।', 'Seek help through patience and prayer.', 'সূরা আল-বাকারা ২:৪৫'),
  ('a-muminun-1', 'ayah', 'prepare', null, 'মুমিনরা সফল হয়ে গেছে, যারা নিজেদের নামাজে বিনয়ী।', 'Successful indeed are the believers, those who are humble in their prayers.', 'সূরা আল-মুমিনুন ২৩:১-২'),
  ('a-taha-14', 'ayah', 'prepare', null, 'আমার স্মরণের জন্য নামাজ কায়েম করো।', 'Establish prayer for My remembrance.', 'সূরা ত্বা-হা ২০:১৪'),
  ('a-raad-28', 'ayah', 'any', null, 'জেনে রাখো, আল্লাহর স্মরণেই অন্তর প্রশান্ত হয়।', 'Surely in the remembrance of Allah do hearts find rest.', 'সূরা আর-রাদ ১৩:২৮'),
  ('a-ibrahim-40', 'ayah', 'prayed', null, 'হে আমার রব, আমাকে ও আমার বংশধরদের নামাজ কায়েমকারী বানাও।', 'My Lord, make me and my descendants establishers of prayer.', 'সূরা ইবরাহিম ১৪:৪০'),
  ('a-isra-78', 'ayah', 'prepare', 'fajr', 'ফজরের কুরআন পাঠের সময় (ফেরেশতারা) উপস্থিত থাকে।', 'The recitation at dawn is ever witnessed.', 'সূরা বনী ইসরাইল ১৭:৭৮'),
  ('a-hud-114', 'ayah', 'missed', null, 'নিশ্চয়ই সৎকাজ মন্দ কাজকে মিটিয়ে দেয়।', 'Indeed, good deeds erase bad deeds.', 'সূরা হুদ ১১:১১৪'),
  ('a-zumar-53', 'ayah', 'missed', null, 'আল্লাহর রহমত থেকে নিরাশ হয়ো না।', 'Do not despair of the mercy of Allah.', 'সূরা আয-যুমার ৩৯:৫৩'),
  ('h-best-deed', 'hadith', 'any', null, 'আল্লাহর কাছে সবচেয়ে প্রিয় আমল হলো সময়মতো নামাজ আদায় করা।', 'The deed most beloved to Allah is prayer at its proper time.', 'সহিহ বুখারি ৫২৭'),
  ('h-jamaat-27', 'hadith', 'jamaat', null, 'জামাতের নামাজ একাকী নামাজের চেয়ে সাতাশ গুণ বেশি মর্যাদাপূর্ণ।', 'Prayer in congregation is twenty-seven degrees better than praying alone.', 'সহিহ বুখারি ৬৪৫'),
  ('h-river', 'hadith', 'any', null, 'পাঁচ ওয়াক্ত নামাজের উদাহরণ ঘরের দরজায় প্রবাহিত নদীর মতো, যাতে প্রতিদিন পাঁচবার গোসল করা হয়।', 'The five prayers are like a river at your door in which you bathe five times a day.', 'সহিহ মুসলিম ৬৬৮'),
  ('h-fajr-protection', 'hadith', 'prepare', 'fajr', 'যে ব্যক্তি ফজরের নামাজ আদায় করে, সে আল্লাহর জিম্মায় থাকে।', 'Whoever prays Fajr is under the protection of Allah.', 'সহিহ মুসলিম ৬৫৭'),
  ('h-bardain', 'hadith', 'jamaat', 'asr', 'যে ব্যক্তি দুই শীতল সময়ের নামাজ (ফজর ও আসর) আদায় করে, সে জান্নাতে প্রবেশ করবে।', 'Whoever prays the two cool prayers (Fajr and Asr) will enter Paradise.', 'সহিহ বুখারি ৫৭৪'),
  ('h-first-account', 'hadith', 'any', null, 'কিয়ামতের দিন বান্দার কাছ থেকে সর্বপ্রথম নামাজের হিসাব নেওয়া হবে।', 'The first deed a servant will be asked about on the Day of Judgement is prayer.', 'সুনান তিরমিজি ৪১৩'),
  ('h-adhan-dua', 'hadith', 'adhan', null, 'আজান ও ইকামতের মাঝের দোয়া ফিরিয়ে দেওয়া হয় না।', 'A supplication between the adhan and the iqamah is not rejected.', 'সুনান আবু দাউদ ৫২১'),
  ('h-wudu', 'hadith', 'prepare', null, 'যে ভালোভাবে অজু করে, তার গুনাহ শরীর থেকে বের হয়ে যায়, এমনকি নখের নিচ থেকেও।', 'Whoever performs wudu well, his sins leave his body, even from under his nails.', 'সহিহ মুসলিম ২৪৫'),
  ('h-mosque-walk', 'hadith', 'jamaat', null, 'যে সকালে বা সন্ধ্যায় মসজিদে যায়, আল্লাহ তার জন্য জান্নাতে আপ্যায়নের ব্যবস্থা করেন।', 'Whoever goes to the mosque morning or evening, Allah prepares a place of hospitality for him in Paradise.', 'সহিহ বুখারি ৬৬২'),
  ('h-forgot', 'hadith', 'missed', null, 'কেউ নামাজ ভুলে গেলে বা ঘুমিয়ে পড়লে, যখনই মনে পড়বে তখনই আদায় করে নেবে।', 'Whoever forgets a prayer or sleeps through it should pray it when he remembers.', 'সহিহ মুসলিম ৬৮৪'),
  ('h-step', 'hadith', 'missed', null, 'আল্লাহ বলেন: বান্দা আমার দিকে এক বিঘত এগোলে আমি তার দিকে এক হাত এগিয়ে যাই।', 'Allah says: if My servant draws near to Me a hand-span, I draw near to him an arm''s length.', 'সহিহ বুখারি ৭৪০৫'),
  ('h-bilal', 'hadith', 'adhan', null, 'হে বেলাল, নামাজের মাধ্যমে আমাদের প্রশান্তি দাও।', 'O Bilal, give us rest through prayer.', 'সুনান আবু দাউদ ৪৯৮৫'),
  ('h-consistent', 'hadith', 'streak', null, 'আল্লাহর কাছে সবচেয়ে প্রিয় আমল তা-ই, যা নিয়মিত করা হয়, যদিও তা অল্প হয়।', 'The most beloved deeds to Allah are the most consistent, even if small.', 'সহিহ বুখারি ৬৪৬৪'),
  ('h-qasr', 'hadith', 'travel', null, 'সফরের কসর আল্লাহর পক্ষ থেকে সদকা, তোমরা তাঁর সদকা গ্রহণ করো।', 'Shortening the prayer is a charity Allah has given you, so accept His charity.', 'সহিহ মুসলিম ৬৮৬'),
  ('n-phone', 'nasihat', 'prepare', null, 'ফোনটা একটু রেখে অজু করে নিন। কয়েক মিনিটের প্রস্তুতি নামাজকে সুন্দর করে।', 'Put the phone down and make wudu. A few minutes of preparation make the prayer beautiful.', null),
  ('n-work', 'nasihat', 'prepare', null, 'কাজটা একটু থামিয়ে রাখুন; নামাজের পর কাজে বরকত আসে, ইনশাআল্লাহ।', 'Pause your work; there is barakah in work after prayer, in sha Allah.', null),
  ('n-first-row', 'nasihat', 'jamaat', null, 'আগে মসজিদে পৌঁছালে প্রথম কাতারে দাঁড়ানোর সুযোগ মেলে।', 'Arrive early and you may stand in the first row.', null),
  ('n-no-delay', 'nasihat', 'jamaat', null, 'দেরি না করে এখনই রওনা দিন, জামাত যেন না ছোটে।', 'Don''t delay, leave now so you don''t miss the jamaat.', null),
  ('n-family', 'nasihat', 'any', null, 'পরিবারের সদস্যদেরও নামাজের কথা মনে করিয়ে দিন।', 'Remind your family about the prayer too.', null),
  ('n-first', 'nasihat', 'prepare', null, 'ব্যস্ততা থাকবেই; নামাজ আগে, বাকি সব পরে।', 'There will always be work; prayer first, everything else after.', null),
  ('n-qada', 'nasihat', 'missed', null, 'ছুটে যাওয়া নামাজ যত দ্রুত সম্ভব কাজা করে নিন, আর পরের ওয়াক্তে নতুন করে শুরু করুন।', 'Make up the missed prayer as soon as you can and start fresh at the next one.', null),
  ('n-ask', 'nasihat', 'ask', null, 'হাজিরা দিলে আপনার অগ্রগতি ড্যাশবোর্ডে সঠিকভাবে দেখা যাবে।', 'Marking your prayer keeps your dashboard accurate.', null),
  ('n-prayed', 'nasihat', 'prayed', null, 'আলহামদুলিল্লাহ। এই ধারাবাহিকতা ধরে রাখুন।', 'Alhamdulillah. Keep this up.', null)
on conflict (code) do nothing;

-- ---------- brain settings (admin) ----------
insert into public.platform_settings (key, value, is_public) values ('brain', jsonb_build_object(
  'enabled', true,
  'steps', jsonb_build_object('fajr', 10, 'dhuhr', 15, 'asr', 10, 'maghrib', 6, 'isha', 12),
  'maghrib_lead_minutes', 30, 'min_gap_minutes', 3, 'weak_boost', 4, 'weak_threshold', 0.35,
  'ask_after_minutes', 20, 'last_call_minutes', 30, 'missed_alert', true, 'missed_email', true,
  'weekly_report', true, 'monthly_report', true, 'dispatch_shards', 1
), false)
on conflict (key) do nothing;

-- ---------- 5. guardian / friend view (consent-based) ----------
create table if not exists public.guardian_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,   -- whose progress is shared
  viewer_id uuid not null references auth.users(id) on delete cascade,  -- who may see it
  status text not null default 'pending' check (status in ('pending', 'active', 'declined', 'revoked')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (owner_id, viewer_id),
  check (owner_id <> viewer_id)
);
alter table public.guardian_links enable row level security;
grant select on public.guardian_links to authenticated;
revoke insert, update, delete on public.guardian_links from anon, authenticated;
drop policy if exists gl_parties on public.guardian_links;
create policy gl_parties on public.guardian_links for select to authenticated
  using (owner_id = auth.uid() or viewer_id = auth.uid());

-- The owner shares their progress with someone by that person's ID (AA-000123).
create or replace function public.guardian_invite(_member_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _viewer uuid; _id uuid; _name text;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select id into _viewer from public.profiles where upper(member_id) = upper(trim(_member_id));
  if _viewer is null then raise exception 'এই আইডিতে কোনো ব্যবহারকারী নেই' using errcode = 'P0002'; end if;
  if _viewer = auth.uid() then raise exception 'নিজের আইডি দেওয়া যাবে না' using errcode = '22023'; end if;
  insert into public.guardian_links (owner_id, viewer_id, status) values (auth.uid(), _viewer, 'pending')
  on conflict (owner_id, viewer_id) do update set status = 'pending', responded_at = null, created_at = now()
  returning id into _id;
  select coalesce(full_name, member_id) into _name from public.profiles where id = auth.uid();
  perform public.inbox_record(_viewer, 'guardian:' || _id::text || ':' || extract(epoch from now())::bigint, 'guardian',
    'অগ্রগতি দেখার অনুরোধ', coalesce(_name, 'একজন ব্যবহারকারী') || ' আপনাকে তার নামাজের অগ্রগতি দেখার অনুমতি দিতে চান। ড্যাশবোর্ড থেকে গ্রহণ বা প্রত্যাখ্যান করুন।',
    '/namaz/dashboard#guardian', 'in_app', null, jsonb_build_object('kind', 'guardian', 'link_id', _id), '[]'::jsonb);
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

create or replace function public.guardian_respond(_id uuid, _accept boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _owner uuid;
begin
  update public.guardian_links set status = case when _accept then 'active' else 'declined' end, responded_at = now()
   where id = _id and viewer_id = auth.uid() and status = 'pending' returning owner_id into _owner;
  if _owner is null then raise exception 'অনুরোধটি পাওয়া যায়নি' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Either side can end the sharing at any time.
create or replace function public.guardian_revoke(_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update public.guardian_links set status = 'revoked', responded_at = now()
   where id = _id and (owner_id = auth.uid() or viewer_id = auth.uid());
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.guardian_list()
returns table (id uuid, direction text, status text, other_name text, other_member_id text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.id, case when g.owner_id = auth.uid() then 'shared_with' else 'can_view' end, g.status,
         p.full_name, p.member_id, g.created_at
    from public.guardian_links g
    join public.profiles p on p.id = case when g.owner_id = auth.uid() then g.viewer_id else g.owner_id end
   where (g.owner_id = auth.uid() or g.viewer_id = auth.uid()) and g.status in ('pending', 'active')
   order by g.created_at desc
$$;

-- Tracker marks of someone who actively shared with the caller (nothing else).
create or replace function public.guardian_progress(_link uuid, _from date, _to date)
returns table (prayer_date date, prayer text, status text)
language plpgsql stable security definer set search_path = public as $$
declare _owner uuid;
begin
  select g.owner_id into _owner from public.guardian_links g where g.id = _link and g.viewer_id = auth.uid() and g.status = 'active';
  if _owner is null then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  if _to - _from > 120 then _from := _to - 120; end if;
  return query select t.prayer_date, t.prayer::text, t.status from public.prayer_tracking t
    where t.user_id = _owner and t.prayer_date between _from and _to order by t.prayer_date;
end $$;

do $$
declare f text;
begin
  foreach f in array array['guardian_invite(text)', 'guardian_respond(uuid, boolean)', 'guardian_revoke(uuid)', 'guardian_list()', 'guardian_progress(uuid, date, date)'] loop
    execute format('revoke all on function public.%s from public', f);
    begin execute format('revoke all on function public.%s from anon', f); exception when undefined_object then null; end;
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- 6. private dashboard ----------
-- Rank among active users by prayers marked prayed in the last 30 days. Only the
-- caller's own position and the total are returned; nobody else is revealed.
create or replace function public.my_rank()
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select user_id, count(*) filter (where status in ('on_time', 'late', 'jamaat')) as prayed
      from public.prayer_tracking where prayer_date >= current_date - 30 group by user_id
  ), r as (select user_id, prayed, rank() over (order by prayed desc) as pos, count(*) over () as total from s)
  select coalesce((select jsonb_build_object('position', pos, 'total', total, 'prayed', prayed) from r where user_id = auth.uid()),
                  jsonb_build_object('position', null, 'total', (select count(*) from s), 'prayed', 0))
$$;

-- What was sent to me, when, and on which channel.
create or replace function public.my_notification_history(_limit int default 100, _before timestamptz default null)
returns table (id uuid, kind text, channel text, status text, scheduled_at timestamptz, sent_at timestamptz,
  prayer text, stage text, step int, total int, note text)
language sql stable security definer set search_path = public as $$
  select j.id, j.kind, j.channel::text, j.status::text, j.scheduled_at, j.sent_at,
         j.payload->>'prayer', coalesce(j.payload->>'stage', j.payload->>'period'), nullif(j.payload->>'step', '')::int, nullif(j.payload->>'total', '')::int,
         case when j.status in ('skipped', 'cancelled', 'failed') then left(j.last_error, 160) end
    from public.notification_jobs j
   where j.user_id = auth.uid() and j.scheduled_at <= now() + interval '6 hours'
     and (_before is null or j.scheduled_at < _before)
   order by j.scheduled_at desc
   limit least(greatest(coalesce(_limit, 100), 1), 300)
$$;
revoke all on function public.my_rank() from public;
revoke all on function public.my_notification_history(int, timestamptz) from public;
do $$ begin
  revoke all on function public.my_rank() from anon;
  revoke all on function public.my_notification_history(int, timestamptz) from anon;
exception when undefined_object then null; end $$;
grant execute on function public.my_rank() to authenticated;
grant execute on function public.my_notification_history(int, timestamptz) to authenticated;

-- ---------- 7. admin: live monitor and per-user control ----------
create or replace function public.admin_live_monitor()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _cron jsonb := '[]'::jsonb;
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  begin
    execute $q$select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active,
                 'last', (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid)) order by j.jobname), '[]'::jsonb)
               from cron.job j where j.jobname like 'namaz-%'$q$ into _cron;
  exception when others then _cron := '[]'::jsonb; end;
  return jsonb_build_object(
    'now', now(),
    'cron', _cron,
    'users', (select count(*) from public.profiles where is_active),
    'online', (select count(*) from public.profiles where last_seen_at > now() - interval '5 minutes'),
    'devices', (select count(*) from public.push_subscriptions where is_active),
    'pending', (select count(*) from public.notification_jobs where status in ('pending', 'retry')),
    'overdue', (select count(*) from public.notification_jobs where status in ('pending', 'retry') and scheduled_at < now() - interval '1 minute'),
    'processing', (select count(*) from public.notification_jobs where status = 'processing'),
    'sent_10m', (select coalesce(jsonb_object_agg(channel, n), '{}'::jsonb) from (select channel::text, count(*) n from public.notification_logs
                  where status = 'sent' and created_at > now() - interval '10 minutes' group by 1) s),
    'failed_10m', (select count(*) from public.notification_logs where status = 'failed' and created_at > now() - interval '10 minutes'),
    'sent_today', (select count(*) from public.notification_logs where status = 'sent' and created_at > date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'),
    -- Seconds between the planned time and the send (last 15 minutes): how close to "on time" delivery is.
    'lag', (select jsonb_build_object('avg', round(avg(extract(epoch from (j.sent_at - j.scheduled_at)))::numeric, 1),
                    'p95', round((percentile_cont(0.95) within group (order by extract(epoch from (j.sent_at - j.scheduled_at))))::numeric, 1),
                    'n', count(*))
              from public.notification_jobs j where j.status = 'sent' and j.sent_at > now() - interval '15 minutes'),
    'upcoming', (select coalesce(jsonb_agg(jsonb_build_object('at', m, 'n', n) order by m), '[]'::jsonb) from (
                   select date_trunc('minute', scheduled_at) m, count(*) n from public.notification_jobs
                    where status in ('pending', 'retry') and scheduled_at between now() and now() + interval '60 minutes' group by 1) s),
    'by_kind', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from public.notification_jobs
                  where scheduled_at > now() - interval '24 hours' and status = 'sent' group by 1) s),
    'stream', (select coalesce(jsonb_agg(x order by (x->>'at') desc), '[]'::jsonb) from (
                 select jsonb_build_object('at', l.created_at, 'status', l.status, 'channel', l.channel, 'kind', j.kind,
                   'prayer', j.payload->>'prayer', 'stage', j.payload->>'stage', 'member_id', p.member_id, 'name', p.full_name,
                   'error', left(l.error, 120)) x
                   from public.notification_logs l
                   left join public.notification_jobs j on j.id = l.job_id
                   left join public.profiles p on p.id = l.user_id
                  order by l.created_at desc limit 40) s),
    'last_scheduler', (select jsonb_build_object('at', created_at, 'status', status, 'message', message)
                         from public.system_health_logs where component = 'scheduler' order by created_at desc limit 1),
    'last_dispatcher', (select jsonb_build_object('at', created_at, 'status', status, 'message', message)
                         from public.system_health_logs where component = 'dispatcher' order by created_at desc limit 1),
    'modes', (select coalesce(jsonb_object_agg(mode, n), '{}'::jsonb) from (select mode, count(*) n from public.user_brain_state
                where mode <> 'normal' and (mode_until is null or mode_until > now()) group by 1) s)
  );
end $$;

-- Messages of one user (past and waiting), for the admin's user view.
create or replace function public.admin_user_jobs(_user uuid, _limit int default 150)
returns table (id uuid, kind text, channel text, status text, scheduled_at timestamptz, sent_at timestamptz,
  prayer text, stage text, step int, total int, last_error text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select j.id, j.kind, j.channel::text, j.status::text, j.scheduled_at, j.sent_at, j.payload->>'prayer',
      coalesce(j.payload->>'stage', j.payload->>'period'), nullif(j.payload->>'step', '')::int, nullif(j.payload->>'total', '')::int, left(j.last_error, 200)
    from public.notification_jobs j
   where j.user_id = _user and j.scheduled_at between now() - interval '3 days' and now() + interval '2 days'
   order by j.scheduled_at desc limit least(greatest(coalesce(_limit, 150), 1), 500);
end $$;

-- Stop waiting messages of one user (all, or the given ids).
create or replace function public.admin_cancel_user_jobs(_user uuid, _ids uuid[] default null)
returns int language plpgsql security definer set search_path = public as $$
declare _n int;
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notification_jobs set status = 'cancelled', locked_at = null, last_error = 'অ্যাডমিন বাতিল করেছেন'
   where user_id = _user and status in ('pending', 'retry') and (_ids is null or id = any(_ids));
  get diagnostics _n = row_count;
  return _n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_live_monitor()', 'admin_user_jobs(uuid, int)', 'admin_cancel_user_jobs(uuid, uuid[])'] loop
    execute format('revoke all on function public.%s from public', f);
    begin execute format('revoke all on function public.%s from anon', f); exception when undefined_object then null; end;
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- 8. precise, sharded dispatch ----------
-- Claims jobs due within the next `_ahead_seconds` for one shard; the
-- dispatcher waits until each job's exact second, then sends in parallel.
create or replace function public.claim_notification_jobs_window(_batch int default 500, _ahead_seconds int default 12, _shard int default 0, _shards int default 1)
returns setof public.notification_jobs language plpgsql security definer set search_path = public as $$
begin
  update public.notification_jobs set status = 'retry', locked_at = null, next_attempt_at = now()
   where status = 'processing' and locked_at < now() - interval '10 minutes';
  return query
  update public.notification_jobs j
     set status = 'processing', locked_at = now(), attempts = j.attempts + 1
   where j.id in (
     select id from public.notification_jobs
      where ((status = 'pending' and scheduled_at <= now() + make_interval(secs => least(greatest(_ahead_seconds, 0), 30)))
          or (status = 'retry' and coalesce(next_attempt_at, scheduled_at) <= now()))
        and (greatest(_shards, 1) = 1 or abs(hashtext(coalesce(user_id::text, id::text))) % greatest(_shards, 1) = _shard)
      order by scheduled_at
      limit least(greatest(_batch, 1), 2000)
      for update skip locked)
  returning j.*;
end $$;
revoke execute on function public.claim_notification_jobs_window(int, int, int, int) from public;
do $$ begin
  revoke execute on function public.claim_notification_jobs_window(int, int, int, int) from anon, authenticated;
exception when undefined_object then null; end $$;

create index if not exists idx_jobs_user_prayer_open on public.notification_jobs (user_id, (payload->>'date'), (payload->>'prayer'))
  where status in ('pending', 'retry');

-- N dispatcher workers, each every 10 seconds (falls back to every minute
-- where second-level schedules are unavailable). Super admin or setup only.
create or replace function public.namaz_configure_dispatchers(_shards int default 1)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _n int := least(greatest(coalesce(_shards, 1), 1), 16); _i int; _sched text := '10 seconds'; _cmd text;
begin
  if auth.uid() is not null and not public.is_super_admin(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  begin
    perform cron.unschedule(jobname) from cron.job where jobname = 'namaz-dispatcher' or jobname like 'namaz-dispatcher-%';
    for _i in 0 .. _n - 1 loop
      _cmd := format($c$select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'namaz_project_url') || '/functions/v1/notification-dispatcher',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'namaz_cron_secret')),
        body := jsonb_build_object('shard', %s, 'shards', %s), timeout_milliseconds := 30000);$c$, _i, _n);
      begin
        perform cron.schedule('namaz-dispatcher-' || _i, _sched, _cmd);
      exception when others then
        _sched := '* * * * *';
        perform cron.schedule('namaz-dispatcher-' || _i, _sched, _cmd);
      end;
    end loop;
  exception when undefined_table or invalid_schema_name or undefined_function then
    return jsonb_build_object('ok', false, 'error', 'pg_cron not available');
  end;
  update public.platform_settings set value = jsonb_set(value, '{dispatch_shards}', to_jsonb(_n)) where key = 'brain';
  return jsonb_build_object('ok', true, 'shards', _n, 'schedule', _sched);
end $$;
revoke all on function public.namaz_configure_dispatchers(int) from public;
do $$ begin
  revoke all on function public.namaz_configure_dispatchers(int) from anon;
exception when undefined_object then null; end $$;
grant execute on function public.namaz_configure_dispatchers(int) to authenticated;

do $$ begin
  perform public.namaz_configure_dispatchers(coalesce((select (value->>'dispatch_shards')::int from public.platform_settings where key = 'brain'), 1));
exception when others then raise notice 'dispatcher schedule skipped: %', sqlerrm; end $$;

-- ---------- 9. a prayed mark or an answer stops that prayer's brain messages ----------
create or replace function public.brain_stop_on_mark()
returns trigger language plpgsql security definer set search_path = public as $$
declare _prayer text; _date text; _done boolean; _answered boolean;
begin
  if tg_table_name = 'prayer_tracking' then
    _prayer := new.prayer::text; _date := new.prayer_date::text;
    _done := new.status in ('on_time', 'late', 'jamaat', 'qada'); _answered := _done;
  else
    _prayer := case when new.prayer = 'jumuah' then 'dhuhr' else new.prayer end; _date := new.prayer_date::text;
    _done := new.response in ('prayed', 'qada'); _answered := true;
  end if;
  if _done then
    update public.notification_jobs set status = 'cancelled', locked_at = null, last_error = 'নামাজ আদায় হয়েছে বলে চিহ্নিত'
     where user_id = new.user_id and status in ('pending', 'retry') and kind in ('brain_step', 'brain_ask', 'brain_last_call', 'brain_missed')
       and payload->>'date' = _date and payload->>'prayer' = _prayer;
  elsif _answered then
    update public.notification_jobs set status = 'cancelled', locked_at = null, last_error = 'ব্যবহারকারী হাজিরা দিয়েছেন'
     where user_id = new.user_id and status in ('pending', 'retry') and kind = 'brain_ask'
       and payload->>'date' = _date and payload->>'prayer' = _prayer;
  end if;
  return new;
end $$;
revoke all on function public.brain_stop_on_mark() from public;
drop trigger if exists trg_brain_stop_tracking on public.prayer_tracking;
create trigger trg_brain_stop_tracking after insert or update of status on public.prayer_tracking
  for each row execute function public.brain_stop_on_mark();
drop trigger if exists trg_brain_stop_attendance on public.attendance_responses;
create trigger trg_brain_stop_attendance after insert or update of response on public.attendance_responses
  for each row execute function public.brain_stop_on_mark();

-- The brain stream replaces the older per-user reminders and the simple
-- "until jamaat" push rules (one stream, no duplicates). Gmail rules,
-- attendance schedules, Sehri/Iftar and announcements stay.
update public.notification_jobs set status = 'cancelled', locked_at = null, last_error = 'মূল মস্তিষ্ক চালু হওয়ায় পুরনো রিমাইন্ডার বাতিল'
 where status in ('pending', 'retry') and kind in ('prayer_reminder', 'jamaat_reminder', 'nasihat');

-- ---------- 10. one calm brand voice: no emoji in stored texts ----------
create or replace function public.namaz_strip_emoji(_t text)
returns text language sql immutable as $$
  select nullif(btrim(regexp_replace(regexp_replace(coalesce(_t, ''),
    '[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\u2300-\u23FF\uFE0F\u200D\u20E3]', '', 'g'), '[ \t]{2,}', ' ', 'g')), '')
$$;
update public.notification_templates set title = coalesce(public.namaz_strip_emoji(title), title), body = coalesce(public.namaz_strip_emoji(body), body)
 where title ~ '[\U0001F000-\U0001FAFF\u2600-\u27BF]' or body ~ '[\U0001F000-\U0001FAFF\u2600-\u27BF]';
update public.email_templates set subject = coalesce(public.namaz_strip_emoji(subject), subject)
 where subject ~ '[\U0001F000-\U0001FAFF\u2600-\u27BF]';
update public.notification_rules set title = coalesce(public.namaz_strip_emoji(title), title), body = coalesce(public.namaz_strip_emoji(body), body),
       nasihat = public.namaz_strip_emoji(nasihat), email_subject = public.namaz_strip_emoji(email_subject),
       buttons = coalesce((select jsonb_agg(case when b ? 'label' then jsonb_set(b, '{label}', to_jsonb(coalesce(public.namaz_strip_emoji(b->>'label'), b->>'label'))) else b end)
                  from jsonb_array_elements(case when jsonb_typeof(buttons) = 'array' then buttons else '[]'::jsonb end) b), buttons)
 where concat_ws(' ', title, body, nasihat, email_subject, buttons::text) ~ '[\U0001F000-\U0001FAFF\u2600-\u27BF]';
update public.attendance_schedules set title = coalesce(public.namaz_strip_emoji(title), title), body = coalesce(public.namaz_strip_emoji(body), body),
       email_subject = public.namaz_strip_emoji(email_subject)
 where concat_ws(' ', title, body, email_subject) ~ '[\U0001F000-\U0001FAFF\u2600-\u27BF]';
update public.platform_settings set value = public.namaz_strip_emoji(value::text)::jsonb
 where key in ('attendance_replies', 'jamaat_reminders', 'branding') and value::text ~ '[\U0001F000-\U0001FAFF\u2600-\u27BF]';
