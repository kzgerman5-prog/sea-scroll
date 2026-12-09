-- Sea Scroll: full server install (generated). Paste into the Supabase SQL editor and run once.

-- ===== supabase/setup/00_wipe_old.sql =====
-- Removes EVERYTHING the old Sea Scroll put in the public schema (tables, views, functions) and all
-- sign-in accounts, so the new Sea Scroll starts clean. Run only when you mean it: it cannot be undone.
do $$
declare r record;
begin
  for r in select viewname from pg_views where schemaname = 'public' loop
    execute format('drop view if exists public.%I cascade', r.viewname);
  end loop;
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop table if exists public.%I cascade', r.tablename);
  end loop;
  -- Our own functions only (not ones that belong to installed extensions).
  for r in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end $$;

-- Old accounts (including the old Postmaster). People sign in again on the new app.
delete from auth.users;

-- ===== supabase/migrations/0001_seascroll.sql =====
-- Sea Scroll database.
-- Rules the server enforces (the app cannot get around them):
--   * Letters are created only through send_letter() / reply_letter(). The server picks the recipient
--     and where the letter lands; the phone only says where it was aimed.
--   * A letter is invisible to its recipient until it has landed (arrive_at).
--   * Senders never learn who received a first letter (the recipient column is not readable).
--   * Letters between two people who became pen pals must be end-to-end encrypted (no plain text accepted).
--   * Strangers see a pen name, doodle face, bio and town (rounded to ~10 km), never an email or exact position.
--   * Rate limits, reports (hidden at 3), blocks, and no links / emails / phone numbers in first letters.

create extension if not exists pgcrypto;

-- ---------- Reference data ----------

create table if not exists public.places (
  id serial primary key,
  name text not null,
  country text not null,
  lat double precision not null,
  lng double precision not null
);

create table if not exists public.ai_pals (
  id text primary key,
  name text not null,
  age int not null,
  place_name text not null,
  country text not null,
  lat double precision not null,
  lng double precision not null,
  interests text[] not null default '{}',
  vibe text not null default ''
);

create or replace function public.km(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable parallel safe as $$
  select 2 * 6371 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))));
$$;

create or replace function public.nearest_place(p_lat double precision, p_lng double precision)
returns text language sql stable as $$
  select name || ', ' || country from public.places order by public.km(p_lat, p_lng, lat, lng) limit 1;
$$;

-- ---------- People ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  pen_name text not null check (char_length(pen_name) between 2 and 24),
  avatar_seed text not null check (char_length(avatar_seed) between 1 and 40),
  bio text not null default '' check (char_length(bio) <= 140),
  place_name text not null check (char_length(place_name) <= 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  public_key text check (public_key is null or char_length(public_key) = 44),
  key_backup text check (key_backup is null or char_length(key_backup) <= 400),
  is_guest boolean not null default true,
  banned boolean not null default false,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint pen_name_not_reserved check (pen_name !~* '(postmaster|sea ?scroll|admin|moderator|official|\mai\M)')
);

create table if not exists public.blocks (
  blocker uuid not null references public.profiles (id) on delete cascade,
  blocked uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

-- ---------- Letters ----------

create table if not exists public.threads (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid references public.profiles (id) on delete cascade,
  pal_ai text references public.ai_pals (id),
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  check (num_nonnulls(user_b, pal_ai) = 1),
  check (user_b is null or user_a < user_b)
);
create unique index if not exists threads_people on public.threads (user_a, user_b) where user_b is not null;
create unique index if not exists threads_ai on public.threads (user_a, pal_ai) where pal_ai is not null;

create table if not exists public.letters (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references public.profiles (id) on delete cascade,
  sender_ai text references public.ai_pals (id),
  recipient_id uuid references public.profiles (id) on delete cascade,
  recipient_ai text references public.ai_pals (id),
  thread_id uuid references public.threads (id) on delete cascade,
  reply_to uuid references public.letters (id) on delete set null,
  body text check (char_length(body) <= 3000),
  cipher text check (char_length(cipher) <= 12000),
  nonce text check (char_length(nonce) <= 40),
  photos jsonb not null default '[]'::jsonb,
  handwritten boolean not null default false,
  carrier text not null default 'pigeon' check (carrier in ('pigeon', 'bottle', 'paper-plane')),
  stamp text check (char_length(stamp) <= 8),
  aim_lat double precision,
  aim_lng double precision,
  land_lat double precision not null,
  land_lng double precision not null,
  land_place text not null,
  sent_at timestamptz not null default now(),
  arrive_at timestamptz not null,
  opened_at timestamptz,
  status text not null default 'flying' check (status in ('flying', 'opened', 'answered', 'reported')),
  toss_count int not null default 0,
  reports int not null default 0,
  hidden boolean not null default false,
  check (num_nonnulls(sender_id, sender_ai) = 1),
  check (num_nonnulls(recipient_id, recipient_ai) = 1),
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 4),
  check (body is not null or cipher is not null or jsonb_array_length(photos) > 0),
  check ((cipher is null) = (nonce is null))
);
create index if not exists letters_to_me on public.letters (recipient_id, arrive_at desc);
create index if not exists letters_from_me on public.letters (sender_id, sent_at desc);
create index if not exists letters_thread on public.letters (thread_id, sent_at);

create table if not exists public.reports (
  letter_id uuid not null references public.letters (id) on delete cascade,
  reporter uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  primary key (letter_id, reporter)
);

-- Work for the AI pen pal writer (the Edge Function). Never visible to app users.
create table if not exists public.ai_jobs (
  id bigserial primary key,
  kind text not null check (kind in ('welcome', 'reply')),
  user_id uuid not null references public.profiles (id) on delete cascade,
  pal_id text not null references public.ai_pals (id),
  reply_to uuid references public.letters (id) on delete cascade,
  thread_id uuid references public.threads (id) on delete cascade,
  due_at timestamptz not null,
  taken_at timestamptz,
  done_at timestamptz,
  attempts int not null default 0
);
create index if not exists ai_jobs_due on public.ai_jobs (due_at) where done_at is null;

-- ---------- Who can see what ----------

alter table public.places enable row level security;
alter table public.ai_pals enable row level security;
alter table public.profiles enable row level security;
alter table public.blocks enable row level security;
alter table public.threads enable row level security;
alter table public.letters enable row level security;
alter table public.reports enable row level security;
alter table public.ai_jobs enable row level security;

revoke all on public.places, public.ai_pals, public.profiles, public.blocks, public.threads, public.letters, public.reports, public.ai_jobs from anon, authenticated;
revoke all on sequence public.ai_jobs_id_seq from anon, authenticated;

grant select on public.places, public.ai_pals to anon, authenticated;
drop policy if exists places_read on public.places;
create policy places_read on public.places for select using (true);
drop policy if exists ai_pals_read on public.ai_pals;
create policy ai_pals_read on public.ai_pals for select using (true);

-- Profiles: anyone signed in can read the public columns. Never key_backup, banned or last_seen.
grant select (id, pen_name, avatar_seed, bio, place_name, lat, lng, public_key, is_guest, created_at) on public.profiles to authenticated;
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (not banned or id = auth.uid());

grant select on public.blocks to authenticated;
drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks for select to authenticated using (blocker = auth.uid());

grant select on public.threads to authenticated;
drop policy if exists threads_read on public.threads;
create policy threads_read on public.threads for select to authenticated using (auth.uid() in (user_a, user_b));

-- Letters: you see what you sent, and what was sent to you once it has landed.
-- The recipient columns are not readable, so a sender never learns who got a first letter.
grant select (id, sender_id, sender_ai, thread_id, reply_to, body, cipher, nonce, photos, handwritten, carrier, stamp,
  aim_lat, aim_lng, land_lat, land_lng, land_place, sent_at, arrive_at, opened_at, status) on public.letters to authenticated;
drop policy if exists letters_read on public.letters;
create policy letters_read on public.letters for select to authenticated using (
  sender_id = auth.uid()
  or (recipient_id = auth.uid() and arrive_at <= now() and not hidden and status <> 'reported')
);

-- ---------- Helpers ----------

create or replace function public.require_profile() returns public.profiles language plpgsql stable security definer set search_path = public as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'no_profile' using errcode = 'P0002'; end if;
  if p.banned then raise exception 'banned' using errcode = '42501'; end if;
  return p;
end $$;

create or replace function public.blocked_between(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;

-- First letters to strangers may not carry links, emails, social handles or phone numbers (9+ digits).
create or replace function public.has_contact_details(t text) returns boolean language plpgsql immutable as $$
declare m text;
begin
  if coalesce(t, '') ~* '(https?://|www\.|\m[a-z0-9-]+\.(com|net|org|io|me|gg|ly|app|xyz)\M|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\m(insta|ig|snap|snapchat|telegram|whatsapp|discord|tiktok)\s*[:@])' then
    return true;
  end if;
  for m in select (regexp_matches(coalesce(t, ''), '\+?\d[\d\s().-]{6,}\d', 'g'))[1] loop
    if char_length(regexp_replace(m, '\D', '', 'g')) >= 9 then return true; end if;
  end loop;
  return false;
end $$;

-- Photos must be uploaded by the sender into their own folder: "<user id>/<file>".
create or replace function public.check_photos(p jsonb, owner uuid) returns jsonb language plpgsql immutable as $$
declare e jsonb;
begin
  if p is null then return '[]'::jsonb; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 4 then raise exception 'bad_photos' using errcode = '22023'; end if;
  for e in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(e) <> 'object'
      or coalesce(e ->> 'path', '') !~ ('^' || owner::text || '/[A-Za-z0-9_-]{6,64}\.(jpg|jpeg|png|webp|bin)$')
      or coalesce((e ->> 'w')::int, 0) not between 1 and 10000
      or coalesce((e ->> 'h')::int, 0) not between 1 and 10000
      or (e ? 'key' and char_length(e ->> 'key') > 200) then
      raise exception 'bad_photos' using errcode = '22023';
    end if;
  end loop;
  return p;
end $$;

create or replace function public.trip_seconds(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns int language sql immutable as $$
  select least(150, 25 + round(public.km(lat1, lng1, lat2, lng2) / 120))::int;
$$;

-- ---------- Your profile ----------

create or replace function public.save_profile(p_pen_name text, p_avatar_seed text, p_bio text, p_place_name text,
  p_lat double precision, p_lng double precision, p_public_key text default null, p_key_backup text default null)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  is_new boolean;
  guest boolean := coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous')::boolean, true);
  p public.profiles;
  pal record;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  is_new := not exists (select 1 from public.profiles where id = me);
  if not is_new and (select banned from public.profiles where id = me) then raise exception 'banned' using errcode = '42501'; end if;
  insert into public.profiles as pr (id, pen_name, avatar_seed, bio, place_name, lat, lng, public_key, key_backup, is_guest)
  values (me, trim(p_pen_name), p_avatar_seed, coalesce(trim(p_bio), ''), p_place_name,
          round(p_lat::numeric, 1)::double precision, round(p_lng::numeric, 1)::double precision,  -- about 10 km, never exact
          p_public_key, p_key_backup, guest)
  on conflict (id) do update set
    pen_name = excluded.pen_name, avatar_seed = excluded.avatar_seed, bio = excluded.bio,
    place_name = excluded.place_name, lat = excluded.lat, lng = excluded.lng,
    public_key = coalesce(excluded.public_key, pr.public_key),
    key_backup = coalesce(excluded.key_backup, pr.key_backup),
    is_guest = excluded.is_guest, last_seen = now()
  returning * into p;

  -- A new account never starts with an empty sea: two AI pen pals write first (one near, one far).
  if is_new then
    for pal in select n.id from (select id from public.ai_pals order by public.km(p.lat, p.lng, lat, lng) limit 8) n order by random() limit 1 loop
      insert into public.ai_jobs (kind, user_id, pal_id, due_at) values ('welcome', me, pal.id, now() + interval '5 seconds');
    end loop;
    for pal in select id from public.ai_pals order by random() limit 1 loop
      insert into public.ai_jobs (kind, user_id, pal_id, due_at) values ('welcome', me, pal.id, now() + interval '50 seconds');
    end loop;
  end if;
  return p;
end $$;

create or replace function public.my_key_backup() returns text language sql stable security definer set search_path = public as $$
  select key_backup from public.profiles where id = auth.uid();
$$;

create or replace function public.touch() returns void language sql security definer set search_path = public as $$
  update public.profiles set last_seen = now() where id = auth.uid();
$$;

-- ---------- Sending ----------

create or replace function public.send_letter(p_body text, p_photos jsonb, p_handwritten boolean, p_carrier text, p_stamp text,
  p_aim_lat double precision, p_aim_lng double precision)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public.require_profile();
  dist double precision; max_km double precision; r double precision; a double precision;
  land_lat double precision; land_lng double precision;
  to_user uuid; to_ai text; l public.letters;
begin
  if p_aim_lat is null or p_aim_lng is null or p_aim_lat not between -90 and 90 or p_aim_lng not between -180 and 180 then
    raise exception 'bad_aim' using errcode = '22023';
  end if;
  if (select count(*) from public.letters where sender_id = me.id and thread_id is null and sent_at > now() - interval '1 day') >= 30 then
    raise exception 'too_many_letters' using errcode = 'P0001';
  end if;
  if public.has_contact_details(p_body) then raise exception 'contact_details' using errcode = '22023'; end if;
  if coalesce(char_length(trim(p_body)), 0) < 3 and coalesce(jsonb_array_length(p_photos), 0) = 0 then
    raise exception 'empty_letter' using errcode = '22023';
  end if;

  -- The wind: the letter lands somewhere near where it was aimed, not exactly there.
  dist := public.km(me.lat, me.lng, p_aim_lat, p_aim_lng);
  max_km := least(900, 80 + dist * 0.12);
  r := max_km * sqrt(random());
  a := random() * 2 * pi();
  land_lat := greatest(-80, least(80, p_aim_lat + r * cos(a) / 111));
  land_lng := p_aim_lng + r * sin(a) / (111 * greatest(0.2, cos(radians(p_aim_lat))));
  land_lng := ((land_lng + 540)::numeric % 360)::double precision - 180;

  -- Who gets it: a real person near the landing spot (active this month, not blocked), else an AI pen pal there.
  -- Closer people usually win, with some randomness (up to 300 km) so it is not always the same person.
  select pr.id into to_user from public.profiles pr
  where pr.id <> me.id and not pr.banned and pr.last_seen > now() - interval '30 days'
    and abs(pr.lat - land_lat) < 14
    and public.km(land_lat, land_lng, pr.lat, pr.lng) < 1500
    and not public.blocked_between(me.id, pr.id)
  order by public.km(land_lat, land_lng, pr.lat, pr.lng) + random() * 300 limit 1;
  if to_user is null then
    select id into to_ai from (select id from public.ai_pals order by public.km(land_lat, land_lng, lat, lng) limit 3) n order by random() limit 1;
  end if;

  insert into public.letters (sender_id, recipient_id, recipient_ai, body, photos, handwritten, carrier, stamp,
    aim_lat, aim_lng, land_lat, land_lng, land_place, arrive_at)
  values (me.id, to_user, to_ai, nullif(trim(p_body), ''), public.check_photos(p_photos, me.id), coalesce(p_handwritten, false),
    coalesce(p_carrier, 'pigeon'), p_stamp, p_aim_lat, p_aim_lng, land_lat, land_lng, public.nearest_place(land_lat, land_lng),
    now() + make_interval(secs => public.trip_seconds(me.lat, me.lng, land_lat, land_lng)))
  returning * into l;

  -- An AI pen pal writes back a little while after it lands.
  if to_ai is not null then
    insert into public.ai_jobs (kind, user_id, pal_id, reply_to, due_at)
    values ('reply', me.id, to_ai, l.id, l.arrive_at + make_interval(secs => 20 + floor(random() * 60)::int));
  end if;

  -- What the sender gets back: where it lands and when. Never who.
  return jsonb_build_object('id', l.id, 'land_lat', l.land_lat, 'land_lng', l.land_lng, 'land_place', l.land_place,
    'sent_at', l.sent_at, 'arrive_at', l.arrive_at);
end $$;

-- Writing back. Between two people the letter must be end-to-end encrypted (cipher + nonce, no plain body).
-- AI pen pals have to read what you write to answer, so letters to them are plain text (and the app says so).
create or replace function public.reply_letter(p_to uuid, p_body text, p_cipher text, p_nonce text, p_photos jsonb,
  p_handwritten boolean, p_carrier text, p_stamp text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public.require_profile();
  orig public.letters; other public.profiles; t public.threads;
  ua uuid; ub uuid; l public.letters; to_ai text; dlat double precision; dlng double precision;
begin
  select * into orig from public.letters where id = p_to;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- You can answer a letter that reached you, or any letter from the other person in your thread.
  if not ((orig.recipient_id = me.id and orig.arrive_at <= now() and not orig.hidden)
          or (orig.thread_id is not null and exists (select 1 from public.threads th where th.id = orig.thread_id and me.id in (th.user_a, th.user_b)) and orig.sender_id is distinct from me.id)) then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  if (select count(*) from public.letters where sender_id = me.id and sent_at > now() - interval '1 day') >= 200 then
    raise exception 'too_many_letters' using errcode = 'P0001';
  end if;

  to_ai := orig.sender_ai;
  if to_ai is null then
    select * into other from public.profiles where id = orig.sender_id;
    if other.banned or public.blocked_between(me.id, other.id) then raise exception 'cannot_reach' using errcode = '42501'; end if;
    if p_cipher is null or p_nonce is null or p_body is not null then raise exception 'must_encrypt' using errcode = '22023'; end if;
    ua := least(me.id, other.id); ub := greatest(me.id, other.id);
    insert into public.threads (user_a, user_b) values (ua, ub) on conflict (user_a, user_b) where user_b is not null do update set last_at = now() returning * into t;
    dlat := other.lat; dlng := other.lng;
  else
    if p_cipher is not null then raise exception 'ai_reads_plain' using errcode = '22023'; end if;
    if coalesce(char_length(trim(p_body)), 0) = 0 and coalesce(jsonb_array_length(p_photos), 0) = 0 then raise exception 'empty_letter' using errcode = '22023'; end if;
    insert into public.threads (user_a, pal_ai) values (me.id, to_ai) on conflict (user_a, pal_ai) where pal_ai is not null do update set last_at = now() returning * into t;
    select lat, lng into dlat, dlng from public.ai_pals where id = to_ai;
  end if;

  -- The first letter joins the thread too, so the conversation starts at the beginning.
  update public.letters set thread_id = t.id, status = 'answered' where id = orig.id and thread_id is null;

  insert into public.letters (sender_id, recipient_id, recipient_ai, thread_id, reply_to, body, cipher, nonce, photos, handwritten,
    carrier, stamp, land_lat, land_lng, land_place, arrive_at)
  values (me.id, other.id, to_ai, t.id, orig.id, nullif(trim(p_body), ''), p_cipher, p_nonce, public.check_photos(p_photos, me.id),
    coalesce(p_handwritten, false), coalesce(p_carrier, 'pigeon'), p_stamp, dlat, dlng, public.nearest_place(dlat, dlng),
    now() + make_interval(secs => public.trip_seconds(me.lat, me.lng, dlat, dlng)))
  returning * into l;

  if to_ai is not null then
    insert into public.ai_jobs (kind, user_id, pal_id, reply_to, thread_id, due_at)
    values ('reply', me.id, to_ai, l.id, t.id, l.arrive_at + make_interval(secs => 25 + floor(random() * 60)::int));
  end if;
  return jsonb_build_object('id', l.id, 'thread_id', t.id, 'arrive_at', l.arrive_at, 'sent_at', l.sent_at);
end $$;

-- ---------- What you can do with a letter that reached you ----------

create or replace function public.open_letter(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare me public.profiles := public.require_profile();
begin
  update public.letters set opened_at = coalesce(opened_at, now()), status = case when status = 'flying' then 'opened' else status end
  where id = p_id and recipient_id = me.id and arrive_at <= now();
end $$;

-- "Back to the sea": it floats on to someone else (up to three times, then an AI pen pal keeps it).
create or replace function public.toss_letter(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare me public.profiles := public.require_profile(); l public.letters; next_user uuid; next_ai text;
begin
  select * into l from public.letters where id = p_id and recipient_id = me.id and arrive_at <= now() and thread_id is null for update;
  if not found then raise exception 'not_yours' using errcode = '42501'; end if;
  if l.toss_count < 3 and l.sender_id is not null then
    select id into next_user from public.profiles pr
    where pr.id not in (me.id, l.sender_id) and not pr.banned and pr.last_seen > now() - interval '30 days'
      and not public.blocked_between(l.sender_id, pr.id)
    order by public.km(l.land_lat, l.land_lng, pr.lat, pr.lng) + random() * 800 limit 1;
  end if;
  if next_user is null then
    select id into next_ai from public.ai_pals order by public.km(l.land_lat, l.land_lng, lat, lng) + random() * 1500 limit 1;
  end if;
  update public.letters set recipient_id = next_user, recipient_ai = next_ai, toss_count = toss_count + 1,
    opened_at = null, status = 'flying', arrive_at = now() + interval '60 seconds'
  where id = l.id;
end $$;

create or replace function public.report_letter(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare me public.profiles := public.require_profile(); l public.letters;
begin
  select * into l from public.letters where id = p_id and (recipient_id = me.id or (thread_id is not null and sender_id is distinct from me.id
    and exists (select 1 from public.threads th where th.id = thread_id and me.id in (th.user_a, th.user_b))));
  if not found then raise exception 'not_yours' using errcode = '42501'; end if;
  if (select count(*) from public.reports where reporter = me.id and created_at > now() - interval '1 day') >= 50 then
    raise exception 'too_many_reports' using errcode = 'P0001';
  end if;
  insert into public.reports (letter_id, reporter, reason) values (p_id, me.id, left(coalesce(p_reason, ''), 200)) on conflict do nothing;
  update public.letters set reports = (select count(*) from public.reports where letter_id = p_id),
    hidden = (select count(*) from public.reports where letter_id = p_id) >= 3,
    status = case when recipient_id = me.id then 'reported' else status end
  where id = p_id;
end $$;

create or replace function public.block_user(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare me public.profiles := public.require_profile();
begin
  if p_user = me.id then raise exception 'cannot_block_self' using errcode = '22023'; end if;
  insert into public.blocks (blocker, blocked) values (me.id, p_user) on conflict do nothing;
end $$;

-- Deletes your profile, letters, threads and photos records. (Your sign-in itself is removed by Supabase Auth.)
create or replace function public.delete_my_data() returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  delete from public.profiles where id = auth.uid();
end $$;

revoke all on function public.require_profile(), public.blocked_between(uuid, uuid), public.check_photos(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.save_profile(text, text, text, text, double precision, double precision, text, text),
  public.my_key_backup(), public.touch(),
  public.send_letter(text, jsonb, boolean, text, text, double precision, double precision),
  public.reply_letter(uuid, text, text, text, jsonb, boolean, text, text),
  public.open_letter(uuid), public.toss_letter(uuid), public.report_letter(uuid, text), public.block_user(uuid), public.delete_my_data()
  from public, anon;
grant execute on function public.save_profile(text, text, text, text, double precision, double precision, text, text),
  public.my_key_backup(), public.touch(),
  public.send_letter(text, jsonb, boolean, text, text, double precision, double precision),
  public.reply_letter(uuid, text, text, text, jsonb, boolean, text, text),
  public.open_letter(uuid), public.toss_letter(uuid), public.report_letter(uuid, text), public.block_user(uuid), public.delete_my_data()
  to authenticated;
grant execute on function public.km(double precision, double precision, double precision, double precision),
  public.nearest_place(double precision, double precision), public.has_contact_details(text),
  public.trip_seconds(double precision, double precision, double precision, double precision) to anon, authenticated;

-- ===== supabase/migrations/0002_storage.sql =====
-- Photo storage. Private bucket: a photo can be read only by the person who uploaded it and by people
-- who can see a letter that carries it. Pen pal photos are encrypted on the phone before upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('letters', 'letters', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_see_photo(p_path text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.letters l
    where l.photos @> jsonb_build_array(jsonb_build_object('path', p_path))
      and (l.sender_id = auth.uid() or (l.recipient_id = auth.uid() and l.arrive_at <= now() and not l.hidden))
  );
$$;
revoke all on function public.can_see_photo(text) from public, anon;
grant execute on function public.can_see_photo(text) to authenticated;

drop policy if exists "letters: upload to own folder" on storage.objects;
create policy "letters: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'letters' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "letters: read own or delivered" on storage.objects;
create policy "letters: read own or delivered" on storage.objects for select to authenticated
  using (bucket_id = 'letters' and ((storage.foldername(name))[1] = auth.uid()::text or public.can_see_photo(name)));

drop policy if exists "letters: delete own" on storage.objects;
create policy "letters: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'letters' and (storage.foldername(name))[1] = auth.uid()::text);

-- ===== supabase/migrations/0003_ai_pals.sql =====
-- The AI pen pal writer (Edge Function "ai-postman") uses these two functions with the service key.
-- App users can never call them.

-- Takes up to p_limit due jobs and marks them taken, so two runs never write the same letter.
create or replace function public.claim_ai_jobs(p_limit int default 10)
returns table (job_id bigint, kind text, pal_id text, pal_name text, pal_age int, pal_place text, pal_country text,
  pal_interests text[], pal_vibe text, user_pen_name text, user_place text, user_bio text, thread_id uuid,
  reply_body text, reply_photos int, history jsonb)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with picked as (
    select j.id from public.ai_jobs j
    where j.done_at is null and j.due_at <= now() and j.attempts < 5
      and (j.taken_at is null or j.taken_at < now() - interval '3 minutes')
    order by j.due_at
    limit greatest(1, least(p_limit, 25))
    for update skip locked
  ), taken as (
    update public.ai_jobs j set taken_at = now(), attempts = j.attempts + 1
    from picked where j.id = picked.id
    returning j.*
  )
  select t.id, t.kind, a.id, a.name, a.age, a.place_name, a.country, a.interests, a.vibe,
    pr.pen_name, pr.place_name, pr.bio, t.thread_id,
    l.body, coalesce(jsonb_array_length(l.photos), 0),
    -- The last few letters of the conversation, oldest first, for context.
    coalesce((select jsonb_agg(jsonb_build_object('from', case when h.sender_ai is not null then 'pal' else 'user' end, 'text', left(coalesce(h.body, ''), 1200)) order by h.sent_at)
      from (select * from public.letters x where t.thread_id is not null and x.thread_id = t.thread_id order by x.sent_at desc limit 8) h), '[]'::jsonb)
  from taken t
  join public.ai_pals a on a.id = t.pal_id
  join public.profiles pr on pr.id = t.user_id
  left join public.letters l on l.id = t.reply_to;
end $$;

-- Delivers what the AI pen pal wrote: a letter from the pal to the person, flying in from the pal's town.
create or replace function public.ai_deliver(p_job bigint, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare j public.ai_jobs; a public.ai_pals; pr public.profiles; t public.threads; l_id uuid;
begin
  select * into j from public.ai_jobs where id = p_job and done_at is null for update;
  if not found then return null; end if;
  select * into a from public.ai_pals where id = j.pal_id;
  select * into pr from public.profiles where id = j.user_id;
  if pr.id is null or pr.banned then
    update public.ai_jobs set done_at = now() where id = p_job;
    return null;
  end if;
  if j.kind = 'reply' then
    insert into public.threads (user_a, pal_ai) values (pr.id, a.id)
    on conflict (user_a, pal_ai) where pal_ai is not null do update set last_at = now() returning * into t;
    -- The first letter (the person's, to the pal) joins the thread.
    update public.letters set thread_id = t.id, status = 'answered' where id = j.reply_to and thread_id is null;
  end if;
  insert into public.letters (sender_ai, recipient_id, thread_id, reply_to, body, carrier, land_lat, land_lng, land_place, sent_at, arrive_at)
  values (a.id, pr.id, t.id, j.reply_to, left(p_body, 3000),
    case when public.km(a.lat, a.lng, pr.lat, pr.lng) > 3000 then 'bottle' else 'pigeon' end,
    pr.lat, pr.lng, pr.place_name, now(), now() + make_interval(secs => public.trip_seconds(a.lat, a.lng, pr.lat, pr.lng)))
  returning id into l_id;
  update public.ai_jobs set done_at = now() where id = p_job;
  return l_id;
end $$;

revoke all on function public.claim_ai_jobs(int), public.ai_deliver(bigint, text) from public, anon, authenticated;
grant execute on function public.claim_ai_jobs(int), public.ai_deliver(bigint, text) to service_role;
grant select on public.ai_pals, public.profiles, public.letters, public.ai_jobs to service_role;

-- ===== supabase/seed/places.sql =====
-- Generated by scripts/gen-pals.mjs from src/data/places.json.
truncate public.places restart identity;
insert into public.places (name, country, lat, lng) values
('New York','United States',40.71,-74.01),
('Los Angeles','United States',34.05,-118.24),
('Chicago','United States',41.88,-87.63),
('Houston','United States',29.76,-95.37),
('Phoenix','United States',33.45,-112.07),
('Philadelphia','United States',39.95,-75.17),
('San Antonio','United States',29.42,-98.49),
('San Diego','United States',32.72,-117.16),
('Dallas','United States',32.78,-96.8),
('San Jose','United States',37.34,-121.89),
('Austin','United States',30.27,-97.74),
('Jacksonville','United States',30.33,-81.66),
('Seattle','United States',47.61,-122.33),
('Denver','United States',39.74,-104.99),
('Boston','United States',42.36,-71.06),
('Miami','United States',25.76,-80.19),
('Atlanta','United States',33.75,-84.39),
('Minneapolis','United States',44.98,-93.27),
('Detroit','United States',42.33,-83.05),
('Las Vegas','United States',36.17,-115.14),
('Portland','United States',45.52,-122.68),
('New Orleans','United States',29.95,-90.07),
('Honolulu','United States',21.31,-157.86),
('Anchorage','United States',61.22,-149.9),
('Kansas City','United States',39.1,-94.58),
('Nashville','United States',36.16,-86.78),
('Salt Lake City','United States',40.76,-111.89),
('Omaha','United States',41.26,-95.93),
('Baltimore','United States',39.29,-76.61),
('Charleston','United States',32.78,-79.93),
('Albuquerque','United States',35.08,-106.65),
('Toronto','Canada',43.65,-79.38),
('Vancouver','Canada',49.28,-123.12),
('Montreal','Canada',45.5,-73.57),
('Calgary','Canada',51.05,-114.07),
('Halifax','Canada',44.65,-63.57),
('Winnipeg','Canada',49.9,-97.14),
('St. John''s','Canada',47.56,-52.71),
('Quebec City','Canada',46.81,-71.21),
('Edmonton','Canada',53.55,-113.49),
('Victoria','Canada',48.43,-123.37),
('Iqaluit','Canada',63.75,-68.52),
('Yellowknife','Canada',62.45,-114.37),
('Mexico City','Mexico',19.43,-99.13),
('Guadalajara','Mexico',20.66,-103.35),
('Monterrey','Mexico',25.69,-100.32),
('Puebla','Mexico',19.04,-98.2),
('Tijuana','Mexico',32.52,-117.04),
('Cancún','Mexico',21.16,-86.85),
('Mérida','Mexico',20.97,-89.62),
('Veracruz','Mexico',19.19,-96.14),
('Oaxaca','Mexico',17.07,-96.73),
('Acapulco','Mexico',16.85,-99.82),
('Hermosillo','Mexico',29.07,-110.96),
('Chihuahua','Mexico',28.63,-106.09),
('São Paulo','Brazil',-23.55,-46.63),
('Rio de Janeiro','Brazil',-22.91,-43.17),
('Brasília','Brazil',-15.79,-47.88),
('Salvador','Brazil',-12.97,-38.51),
('Fortaleza','Brazil',-3.73,-38.52),
('Belo Horizonte','Brazil',-19.92,-43.94),
('Manaus','Brazil',-3.12,-60.02),
('Curitiba','Brazil',-25.43,-49.27),
('Recife','Brazil',-8.05,-34.88),
('Porto Alegre','Brazil',-30.03,-51.23),
('Belém','Brazil',-1.46,-48.5),
('Goiânia','Brazil',-16.68,-49.26),
('Florianópolis','Brazil',-27.6,-48.55),
('Vitória','Brazil',-20.32,-40.34),
('Natal','Brazil',-5.79,-35.21),
('Campo Grande','Brazil',-20.45,-54.62),
('Cuiabá','Brazil',-15.6,-56.1),
('São Luís','Brazil',-2.53,-44.3),
('Maceió','Brazil',-9.67,-35.74),
('João Pessoa','Brazil',-7.12,-34.86),
('Teresina','Brazil',-5.09,-42.8),
('Porto Velho','Brazil',-8.76,-63.9),
('Rio Branco','Brazil',-9.97,-67.81),
('Macapá','Brazil',0.03,-51.07),
('Boa Vista','Brazil',2.82,-60.67),
('Buenos Aires','Argentina',-34.6,-58.38),
('Córdoba','Argentina',-31.42,-64.18),
('Rosario','Argentina',-32.95,-60.66),
('Mendoza','Argentina',-32.89,-68.84),
('Ushuaia','Argentina',-54.8,-68.3),
('Mar del Plata','Argentina',-38,-57.55),
('Bogotá','Colombia',4.71,-74.07),
('Medellín','Colombia',6.24,-75.58),
('Cartagena','Colombia',10.39,-75.51),
('Cali','Colombia',3.45,-76.53),
('Barranquilla','Colombia',10.96,-74.8),
('Lima','Peru',-12.05,-77.04),
('Arequipa','Peru',-16.41,-71.54),
('Iquitos','Peru',-3.75,-73.25),
('Trujillo','Peru',-8.11,-79.03),
('Santiago','Chile',-33.45,-70.67),
('Valparaíso','Chile',-33.05,-71.62),
('Punta Arenas','Chile',-53.16,-70.91),
('Antofagasta','Chile',-23.65,-70.4),
('Caracas','Venezuela',10.48,-66.9),
('Maracaibo','Venezuela',10.65,-71.64),
('Ciudad Bolívar','Venezuela',8.12,-63.55),
('Guayaquil','Ecuador',-2.17,-79.92),
('Quito','Ecuador',-0.18,-78.47),
('La Paz','Bolivia',-16.5,-68.15),
('Asunción','Paraguay',-25.26,-57.58),
('Montevideo','Uruguay',-34.9,-56.16),
('Salto','Uruguay',-31.38,-57.96),
('Georgetown','Guyana',6.8,-58.16),
('Paramaribo','Suriname',5.85,-55.2),
('Havana','Cuba',23.11,-82.37),
('Santiago de Cuba','Cuba',20.02,-75.82),
('Kingston','Jamaica',17.97,-76.79),
('Port-au-Prince','Haiti',18.54,-72.34),
('Santo Domingo','Dominican Republic',18.47,-69.9),
('Nassau','Bahamas',25.05,-77.35),
('Port of Spain','Trinidad and Tobago',10.66,-61.51),
('Bridgetown','Barbados',13.1,-59.61),
('Belize City','Belize',17.5,-88.2),
('Guatemala City','Guatemala',14.63,-90.51),
('Tegucigalpa','Honduras',14.07,-87.19),
('San Salvador','El Salvador',13.69,-89.22),
('Managua','Nicaragua',12.13,-86.25),
('San José','Costa Rica',9.93,-84.08),
('Limón','Costa Rica',10,-83.03),
('Panama City','Panama',8.98,-79.52),
('Colón','Panama',9.36,-79.9),
('Lagos','Nigeria',6.52,3.38),
('Abuja','Nigeria',9.08,7.4),
('Kano','Nigeria',12,8.52),
('Ibadan','Nigeria',7.38,3.9),
('Port Harcourt','Nigeria',4.82,7.05),
('Benin City','Nigeria',6.34,5.62),
('Kaduna','Nigeria',10.52,7.44),
('Enugu','Nigeria',6.45,7.51),
('Calabar','Nigeria',4.96,8.33),
('Maiduguri','Nigeria',11.85,13.16),
('Warri','Nigeria',5.52,5.75),
('Jos','Nigeria',9.9,8.9),
('Cairo','Egypt',30.04,31.24),
('Alexandria','Egypt',31.2,29.92),
('Luxor','Egypt',25.7,32.64),
('Aswan','Egypt',24.09,32.9),
('Port Said','Egypt',31.26,32.3),
('Addis Ababa','Ethiopia',9.03,38.74),
('Dire Dawa','Ethiopia',9.6,41.87),
('Mekelle','Ethiopia',13.5,39.47),
('Bahir Dar','Ethiopia',11.6,37.39),
('Kinshasa','DR Congo',-4.44,15.27),
('Lubumbashi','DR Congo',-11.66,27.48),
('Goma','DR Congo',-1.68,29.23),
('Kisangani','DR Congo',0.52,25.2),
('Matadi','DR Congo',-5.82,13.45),
('Johannesburg','South Africa',-26.2,28.05),
('Cape Town','South Africa',-33.92,18.42),
('Durban','South Africa',-29.86,31.02),
('Pretoria','South Africa',-25.75,28.19),
('Gqeberha','South Africa',-33.96,25.6),
('Nairobi','Kenya',-1.29,36.82),
('Mombasa','Kenya',-4.04,39.67),
('Kisumu','Kenya',-0.09,34.77),
('Dar es Salaam','Tanzania',-6.79,39.21),
('Dodoma','Tanzania',-6.17,35.74),
('Zanzibar City','Tanzania',-6.16,39.19),
('Kampala','Uganda',0.35,32.58),
('Kigali','Rwanda',-1.94,30.06),
('Bujumbura','Burundi',-3.38,29.36),
('Mogadishu','Somalia',2.05,45.34),
('Hargeisa','Somaliland',9.56,44.07),
('Asmara','Eritrea',15.34,38.93),
('Djibouti City','Djibouti',11.59,43.15),
('Khartoum','Sudan',15.5,32.56),
('Port Sudan','Sudan',19.62,37.22),
('Juba','South Sudan',4.85,31.58),
('Accra','Ghana',5.6,-0.19),
('Kumasi','Ghana',6.69,-1.62),
('Abidjan','Côte d''Ivoire',5.36,-4.01),
('Yamoussoukro','Côte d''Ivoire',6.82,-5.28),
('Dakar','Senegal',14.72,-17.47),
('Saint-Louis','Senegal',16.03,-16.5),
('Douala','Cameroon',4.05,9.7),
('Yaoundé','Cameroon',3.85,11.5),
('Casablanca','Morocco',33.57,-7.59),
('Rabat','Morocco',34.02,-6.84),
('Marrakesh','Morocco',31.63,-8),
('Tangier','Morocco',35.77,-5.8),
('Algiers','Algeria',36.75,3.06),
('Oran','Algeria',35.7,-0.63),
('Constantine','Algeria',36.37,6.61),
('Tunis','Tunisia',36.8,10.18),
('Sfax','Tunisia',34.74,10.76),
('Tripoli','Libya',32.89,13.19),
('Benghazi','Libya',32.12,20.07),
('Bamako','Mali',12.64,-8),
('Niamey','Niger',13.51,2.11),
('N''Djamena','Chad',12.13,15.05),
('Ouagadougou','Burkina Faso',12.37,-1.52),
('Nouakchott','Mauritania',18.09,-15.98),
('Conakry','Guinea',9.64,-13.58),
('Freetown','Sierra Leone',8.48,-13.23),
('Monrovia','Liberia',6.3,-10.8),
('Lomé','Togo',6.13,1.22),
('Cotonou','Benin',6.37,2.43),
('Libreville','Gabon',0.42,9.47),
('Pointe-Noire','Republic of the Congo',-4.78,11.86),
('Bangui','Central African Republic',4.36,18.56),
('Malabo','Equatorial Guinea',3.75,8.78),
('Luanda','Angola',-8.84,13.23),
('Huambo','Angola',-12.78,15.74),
('Maputo','Mozambique',-25.97,32.57),
('Beira','Mozambique',-19.83,34.84),
('Antananarivo','Madagascar',-18.88,47.51),
('Toamasina','Madagascar',-18.15,49.4),
('Lusaka','Zambia',-15.39,28.32),
('Harare','Zimbabwe',-17.83,31.05),
('Lilongwe','Malawi',-13.96,33.79),
('Gaborone','Botswana',-24.65,25.91),
('Windhoek','Namibia',-22.56,17.08),
('Maseru','Lesotho',-29.31,27.48),
('Mbabane','Eswatini',-26.32,31.14),
('Port Louis','Mauritius',-20.16,57.5),
('Victoria','Seychelles',-4.62,55.45),
('Praia','Cabo Verde',14.92,-23.51),
('Banjul','Gambia',13.45,-16.58),
('Bissau','Guinea-Bissau',11.86,-15.6),
('Moroni','Comoros',-11.7,43.26),
('São Tomé','São Tomé and Príncipe',0.33,6.73),
('Riyadh','Saudi Arabia',24.71,46.68),
('Jeddah','Saudi Arabia',21.49,39.19),
('Dammam','Saudi Arabia',26.43,50.1),
('Mecca','Saudi Arabia',21.39,39.86),
('Dubai','United Arab Emirates',25.2,55.27),
('Abu Dhabi','United Arab Emirates',24.45,54.38),
('Doha','Qatar',25.29,51.53),
('Kuwait City','Kuwait',29.38,47.99),
('Manama','Bahrain',26.23,50.59),
('Muscat','Oman',23.59,58.41),
('Salalah','Oman',17.02,54.09),
('Sana''a','Yemen',15.37,44.19),
('Aden','Yemen',12.79,45.04),
('Baghdad','Iraq',33.31,44.37),
('Basra','Iraq',30.51,47.78),
('Mosul','Iraq',36.34,43.14),
('Tehran','Iran',35.69,51.39),
('Mashhad','Iran',36.3,59.6),
('Isfahan','Iran',32.65,51.67),
('Tabriz','Iran',38.08,46.29),
('Bandar Abbas','Iran',27.18,56.27),
('Shiraz','Iran',29.59,52.58),
('Tel Aviv','Israel',32.09,34.78),
('Jerusalem','Israel',31.77,35.21),
('Ramallah','Palestine',31.9,35.2),
('Gaza City','Palestine',31.5,34.47),
('Amman','Jordan',31.95,35.93),
('Beirut','Lebanon',33.89,35.5),
('Damascus','Syria',33.51,36.29),
('Aleppo','Syria',36.2,37.16),
('Latakia','Syria',35.52,35.78),
('Istanbul','Turkey',41.01,28.98),
('Ankara','Turkey',39.93,32.86),
('İzmir','Turkey',38.42,27.14),
('Antalya','Turkey',36.9,30.7),
('Bursa','Turkey',40.19,29.06),
('Adana','Turkey',37,35.32),
('Trabzon','Turkey',41,39.72),
('Konya','Turkey',37.87,32.48),
('Gaziantep','Turkey',37.07,37.38),
('Karachi','Pakistan',24.86,67.01),
('Lahore','Pakistan',31.55,74.34),
('Islamabad','Pakistan',33.68,73.05),
('Faisalabad','Pakistan',31.45,73.14),
('Rawalpindi','Pakistan',33.6,73.04),
('Peshawar','Pakistan',34.02,71.58),
('Quetta','Pakistan',30.18,67),
('Multan','Pakistan',30.2,71.47),
('Gwadar','Pakistan',25.13,62.32),
('Hyderabad','Pakistan',25.4,68.37),
('Kabul','Afghanistan',34.53,69.17),
('Kandahar','Afghanistan',31.61,65.71),
('Herat','Afghanistan',34.35,62.2),
('Dhaka','Bangladesh',23.81,90.41),
('Chittagong','Bangladesh',22.36,91.78),
('Khulna','Bangladesh',22.82,89.55),
('Sylhet','Bangladesh',24.9,91.87),
('Rajshahi','Bangladesh',24.37,88.6),
('Cox''s Bazar','Bangladesh',21.43,91.98),
('Kathmandu','Nepal',27.72,85.32),
('Pokhara','Nepal',28.21,83.99),
('Thimphu','Bhutan',27.47,89.64),
('Colombo','Sri Lanka',6.93,79.86),
('Kandy','Sri Lanka',7.29,80.63),
('Jaffna','Sri Lanka',9.66,80.02),
('Malé','Maldives',4.18,73.51),
('Mumbai','India',19.08,72.88),
('Delhi','India',28.61,77.21),
('Bengaluru','India',12.97,77.59),
('Hyderabad','India',17.39,78.49),
('Ahmedabad','India',23.02,72.57),
('Chennai','India',13.08,80.27),
('Kolkata','India',22.57,88.36),
('Surat','India',21.17,72.83),
('Pune','India',18.52,73.86),
('Jaipur','India',26.91,75.79),
('Lucknow','India',26.85,80.95),
('Kanpur','India',26.45,80.33),
('Nagpur','India',21.15,79.09),
('Indore','India',22.72,75.86),
('Thane','India',19.22,72.98),
('Bhopal','India',23.26,77.41),
('Visakhapatnam','India',17.69,83.22),
('Patna','India',25.59,85.14),
('Vadodara','India',22.31,73.18),
('Ludhiana','India',30.9,75.85),
('Agra','India',27.18,78.01),
('Nashik','India',19.99,73.79),
('Coimbatore','India',11.02,76.97),
('Varanasi','India',25.32,83.01),
('Guwahati','India',26.14,91.74),
('Bhubaneswar','India',20.3,85.82),
('Kochi','India',9.93,76.27),
('Thiruvananthapuram','India',8.52,76.94),
('Mangaluru','India',12.91,74.86),
('Panaji','India',15.5,73.83),
('Port Blair','India',11.62,92.72),
('Shanghai','China',31.23,121.47),
('Beijing','China',39.9,116.4),
('Guangzhou','China',23.13,113.26),
('Shenzhen','China',22.54,114.06),
('Chengdu','China',30.57,104.07),
('Chongqing','China',29.56,106.55),
('Tianjin','China',39.34,117.36),
('Wuhan','China',30.59,114.31),
('Xi''an','China',34.34,108.94),
('Hangzhou','China',30.27,120.15),
('Nanjing','China',32.06,118.8),
('Harbin','China',45.8,126.53),
('Shenyang','China',41.8,123.43),
('Dalian','China',38.91,121.61),
('Qingdao','China',36.07,120.38),
('Xiamen','China',24.48,118.09),
('Kunming','China',25.04,102.71),
('Urumqi','China',43.83,87.62),
('Lhasa','China',29.65,91.13),
('Hohhot','China',40.84,111.75),
('Changsha','China',28.23,112.94),
('Zhengzhou','China',34.75,113.62),
('Fuzhou','China',26.07,119.3),
('Nanning','China',22.82,108.32),
('Haikou','China',20.04,110.2),
('Guiyang','China',26.65,106.63),
('Taiyuan','China',37.87,112.55),
('Jinan','China',36.65,117.12),
('Lanzhou','China',36.06,103.83),
('Hefei','China',31.82,117.23),
('Nanchang','China',28.68,115.86),
('Hong Kong','Hong Kong',22.32,114.17),
('Taipei','Taiwan',25.03,121.57),
('Kaohsiung','Taiwan',22.63,120.3),
('Taichung','Taiwan',24.15,120.67),
('Tokyo','Japan',35.68,139.69),
('Osaka','Japan',34.69,135.5),
('Nagoya','Japan',35.18,136.9),
('Sapporo','Japan',43.06,141.35),
('Fukuoka','Japan',33.59,130.4),
('Kyoto','Japan',35.01,135.77),
('Yokohama','Japan',35.44,139.64),
('Kobe','Japan',34.69,135.2),
('Sendai','Japan',38.27,140.87),
('Hiroshima','Japan',34.39,132.45),
('Naha','Japan',26.21,127.68),
('Kagoshima','Japan',31.6,130.56),
('Seoul','South Korea',37.57,126.98),
('Busan','South Korea',35.18,129.08),
('Incheon','South Korea',37.46,126.71),
('Daegu','South Korea',35.87,128.6),
('Jeju','South Korea',33.5,126.53),
('Pyongyang','North Korea',39.04,125.76),
('Wonsan','North Korea',39.15,127.44),
('Ulaanbaatar','Mongolia',47.89,106.9),
('Moscow','Russia',55.76,37.62),
('Saint Petersburg','Russia',59.93,30.36),
('Novosibirsk','Russia',55.03,82.92),
('Yekaterinburg','Russia',56.84,60.6),
('Kazan','Russia',55.79,49.12),
('Vladivostok','Russia',43.12,131.89),
('Murmansk','Russia',68.97,33.09),
('Kaliningrad','Russia',54.71,20.51),
('Sochi','Russia',43.6,39.73),
('Omsk','Russia',54.99,73.37),
('Krasnoyarsk','Russia',56.01,92.87),
('Irkutsk','Russia',52.29,104.28),
('Samara','Russia',53.2,50.15),
('Rostov-on-Don','Russia',47.24,39.7),
('Yakutsk','Russia',62.03,129.73),
('Khabarovsk','Russia',48.48,135.08),
('Arkhangelsk','Russia',64.54,40.54),
('Almaty','Kazakhstan',43.24,76.89),
('Aktau','Kazakhstan',43.65,51.16),
('Tashkent','Uzbekistan',41.3,69.24),
('Turkmenbashi','Turkmenistan',40.02,52.96),
('Dushanbe','Tajikistan',38.56,68.77),
('Bishkek','Kyrgyzstan',42.87,74.59),
('Tbilisi','Georgia',41.72,44.79),
('Batumi','Georgia',41.65,41.64),
('Yerevan','Armenia',40.18,44.51),
('Baku','Azerbaijan',40.41,49.87),
('Jakarta','Indonesia',-6.21,106.85),
('Surabaya','Indonesia',-7.25,112.75),
('Bandung','Indonesia',-6.91,107.61),
('Medan','Indonesia',3.6,98.67),
('Semarang','Indonesia',-6.97,110.42),
('Makassar','Indonesia',-5.15,119.43),
('Palembang','Indonesia',-2.99,104.76),
('Denpasar','Indonesia',-8.67,115.21),
('Yogyakarta','Indonesia',-7.8,110.36),
('Balikpapan','Indonesia',-1.27,116.83),
('Manado','Indonesia',1.49,124.84),
('Ambon','Indonesia',-3.7,128.18),
('Jayapura','Indonesia',-2.53,140.72),
('Pontianak','Indonesia',-0.03,109.33),
('Padang','Indonesia',-0.95,100.35),
('Manila','Philippines',14.6,120.98),
('Cebu','Philippines',10.32,123.9),
('Davao','Philippines',7.19,125.46),
('Quezon City','Philippines',14.68,121.03),
('Zamboanga','Philippines',6.91,122.08),
('Iloilo','Philippines',10.72,122.56),
('Baguio','Philippines',16.41,120.6),
('Cagayan de Oro','Philippines',8.48,124.65),
('Ho Chi Minh City','Vietnam',10.82,106.63),
('Hanoi','Vietnam',21.03,105.85),
('Da Nang','Vietnam',16.05,108.22),
('Hai Phong','Vietnam',20.86,106.68),
('Huế','Vietnam',16.46,107.6),
('Cần Thơ','Vietnam',10.03,105.79),
('Bangkok','Thailand',13.76,100.5),
('Chiang Mai','Thailand',18.79,98.98),
('Phuket','Thailand',7.88,98.39),
('Pattaya','Thailand',12.93,100.88),
('Khon Kaen','Thailand',16.43,102.83),
('Kuala Lumpur','Malaysia',3.14,101.69),
('Penang','Malaysia',5.42,100.33),
('Johor Bahru','Malaysia',1.46,103.76),
('Kota Kinabalu','Malaysia',5.98,116.07),
('Singapore','Singapore',1.35,103.82),
('Bandar Seri Begawan','Brunei',4.89,114.94),
('Yangon','Myanmar',16.87,96.2),
('Mandalay','Myanmar',21.97,96.08),
('Naypyidaw','Myanmar',19.76,96.08),
('Phnom Penh','Cambodia',11.56,104.92),
('Sihanoukville','Cambodia',10.63,103.52),
('Vientiane','Laos',17.97,102.63),
('Dili','Timor-Leste',-8.56,125.57),
('Port Moresby','Papua New Guinea',-9.44,147.18),
('Lae','Papua New Guinea',-6.73,147),
('Sydney','Australia',-33.87,151.21),
('Melbourne','Australia',-37.81,144.96),
('Brisbane','Australia',-27.47,153.03),
('Perth','Australia',-31.95,115.86),
('Adelaide','Australia',-34.93,138.6),
('Canberra','Australia',-35.28,149.13),
('Hobart','Australia',-42.88,147.33),
('Darwin','Australia',-12.46,130.84),
('Cairns','Australia',-16.92,145.77),
('Townsville','Australia',-19.26,146.82),
('Alice Springs','Australia',-23.7,133.88),
('Gold Coast','Australia',-28,153.43),
('Auckland','New Zealand',-36.85,174.76),
('Wellington','New Zealand',-41.29,174.78),
('Christchurch','New Zealand',-43.53,172.64),
('Suva','Fiji',-18.14,178.44),
('Honiara','Solomon Islands',-9.43,159.95),
('Port Vila','Vanuatu',-17.73,168.32),
('Apia','Samoa',-13.83,-171.76),
('Nukuʻalofa','Tonga',-21.13,-175.2),
('Tarawa','Kiribati',1.45,173),
('London','United Kingdom',51.51,-0.13),
('Manchester','United Kingdom',53.48,-2.24),
('Birmingham','United Kingdom',52.49,-1.89),
('Glasgow','United Kingdom',55.86,-4.25),
('Liverpool','United Kingdom',53.41,-2.98),
('Edinburgh','United Kingdom',55.95,-3.19),
('Bristol','United Kingdom',51.45,-2.59),
('Belfast','United Kingdom',54.6,-5.93),
('Cardiff','United Kingdom',51.48,-3.18),
('Dublin','Ireland',53.35,-6.26),
('Cork','Ireland',51.9,-8.47),
('Paris','France',48.86,2.35),
('Marseille','France',43.3,5.37),
('Lyon','France',45.76,4.84),
('Toulouse','France',43.6,1.44),
('Nice','France',43.7,7.26),
('Nantes','France',47.22,-1.55),
('Bordeaux','France',44.84,-0.58),
('Lille','France',50.63,3.06),
('Brest','France',48.39,-4.49),
('Berlin','Germany',52.52,13.4),
('Hamburg','Germany',53.55,9.99),
('Munich','Germany',48.14,11.58),
('Cologne','Germany',50.94,6.96),
('Frankfurt','Germany',50.11,8.68),
('Stuttgart','Germany',48.78,9.18),
('Düsseldorf','Germany',51.23,6.78),
('Kiel','Germany',54.32,10.14),
('Madrid','Spain',40.42,-3.7),
('Barcelona','Spain',41.39,2.17),
('Valencia','Spain',39.47,-0.38),
('Seville','Spain',37.39,-5.98),
('Bilbao','Spain',43.26,-2.93),
('Málaga','Spain',36.72,-4.42),
('Palma','Spain',39.57,2.65),
('Lisbon','Portugal',38.72,-9.14),
('Porto','Portugal',41.15,-8.61),
('Rome','Italy',41.9,12.5),
('Milan','Italy',45.46,9.19),
('Naples','Italy',40.85,14.27),
('Venice','Italy',45.44,12.33),
('Palermo','Italy',38.12,13.36),
('Genoa','Italy',44.41,8.93),
('Bari','Italy',41.12,16.87),
('Amsterdam','Netherlands',52.37,4.9),
('Rotterdam','Netherlands',51.92,4.48),
('Utrecht','Netherlands',52.09,5.12),
('Brussels','Belgium',50.85,4.35),
('Antwerp','Belgium',51.22,4.4),
('Luxembourg City','Luxembourg',49.61,6.13),
('Zürich','Switzerland',47.38,8.54),
('Geneva','Switzerland',46.2,6.14),
('Vienna','Austria',48.21,16.37),
('Prague','Czechia',50.08,14.44),
('Bratislava','Slovakia',48.15,17.11),
('Budapest','Hungary',47.5,19.04),
('Koper','Slovenia',45.55,13.73),
('Zagreb','Croatia',45.81,15.98),
('Split','Croatia',43.51,16.44),
('Sarajevo','Bosnia and Herzegovina',43.86,18.41),
('Belgrade','Serbia',44.79,20.45),
('Kotor','Montenegro',42.42,18.77),
('Durrës','Albania',41.32,19.45),
('Skopje','North Macedonia',41.99,21.43),
('Sofia','Bulgaria',42.7,23.32),
('Varna','Bulgaria',43.21,27.91),
('Bucharest','Romania',44.43,26.1),
('Constanța','Romania',44.18,28.65),
('Chișinău','Moldova',47.01,28.86),
('Kyiv','Ukraine',50.45,30.52),
('Odesa','Ukraine',46.48,30.73),
('Kharkiv','Ukraine',49.99,36.23),
('Lviv','Ukraine',49.84,24.03),
('Minsk','Belarus',53.9,27.57),
('Warsaw','Poland',52.23,21.01),
('Kraków','Poland',50.06,19.94),
('Gdańsk','Poland',54.35,18.65),
('Vilnius','Lithuania',54.69,25.28),
('Riga','Latvia',56.95,24.11),
('Tallinn','Estonia',59.44,24.75),
('Helsinki','Finland',60.17,24.94),
('Oulu','Finland',65.01,25.47),
('Stockholm','Sweden',59.33,18.07),
('Gothenburg','Sweden',57.71,11.97),
('Malmö','Sweden',55.6,13),
('Oslo','Norway',59.91,10.75),
('Bergen','Norway',60.39,5.32),
('Tromsø','Norway',69.65,18.96),
('Copenhagen','Denmark',55.68,12.57),
('Aarhus','Denmark',56.16,10.2),
('Reykjavík','Iceland',64.15,-21.94),
('Athens','Greece',37.98,23.73),
('Thessaloniki','Greece',40.64,22.94),
('Heraklion','Greece',35.34,25.13),
('Nicosia','Cyprus',35.19,33.38),
('Limassol','Cyprus',34.68,33.04),
('Valletta','Malta',35.9,14.51),
('Monaco','Monaco',43.73,7.42),
('Vaduz','Liechtenstein',47.14,9.52),
('Pristina','Kosovo',42.66,21.17),
('Andorra la Vella','Andorra',42.51,1.52),
('Tirana','Albania',41.33,19.82),
('Cairo','Egypt',30,31.3);

-- ===== supabase/seed/ai_pals.sql =====
-- Generated by scripts/gen-pals.mjs. The 200 AI pen pals. Every one is labelled AI in the app.
insert into public.ai_pals (id, name, age, place_name, country, lat, lng, interests, vibe) values
('ai-001','Inês',28,'Lisbon','Portugal',38.72,-9.14,array['dance','night markets','rain'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-002','Ruby',20,'Gold Coast','Australia',-28,153.43,array['old maps','journaling','birdwatching'],'soft and thoughtful, writes like a diary'),
('ai-003','Valentina',24,'Buenos Aires','Argentina',-34.6,-58.38,array['journaling','coding','crochet'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-004','Dev',29,'Bhubaneswar','India',20.3,85.82,array['rock climbing','video games','thrifting'],'dramatic storyteller, everything is an adventure'),
('ai-005','Camila',27,'Tijuana','Mexico',32.52,-117.04,array['coffee','hiking','astronomy'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-006','Tunde',27,'Pretoria','South Africa',-25.75,28.19,array['cricket','rock climbing','film photography'],'curious, asks lots of questions'),
('ai-007','Vesna',22,'Yakutsk','Russia',62.03,129.73,array['surfing','cooking','dance'],'cozy and warm, talks about small daily things'),
('ai-008','Moana',28,'Port-au-Prince','Haiti',18.54,-72.34,array['chess','film photography','coding'],'soft and thoughtful, writes like a diary'),
('ai-009','Yasmin',25,'Jeddah','Saudi Arabia',21.49,39.19,array['cricket','night markets','k-pop'],'dramatic storyteller, everything is an adventure'),
('ai-010','Thao',18,'Makassar','Indonesia',-5.15,119.43,array['coffee','crochet','learning languages'],'soft and thoughtful, writes like a diary'),
('ai-011','Ana',20,'Arkhangelsk','Russia',64.54,40.54,array['football','indie music','plants'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-012','Ava',22,'Honolulu','United States',21.31,-157.86,array['museums','astronomy','night markets'],'soft and thoughtful, writes like a diary'),
('ai-013','Tomás',22,'Natal','Brazil',-5.79,-35.21,array['museums','dance','journaling'],'dry humour, short sentences'),
('ai-014','Kai',25,'Iqaluit','Canada',63.75,-68.52,array['volleyball','birdwatching','sketching'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-015','Tunde',25,'Benin City','Nigeria',6.34,5.62,array['basketball','cricket','fashion'],'cozy and warm, talks about small daily things'),
('ai-016','Koa',22,'Tarawa','Kiribati',1.45,173,array['plants','stand-up comedy','cooking'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-017','Ren',19,'Hangzhou','China',30.27,120.15,array['indie music','sunsets','learning languages'],'curious, asks lots of questions'),
('ai-018','Sadie',21,'Anchorage','United States',61.22,-149.9,array['street food','rain','cricket'],'dramatic storyteller, everything is an adventure'),
('ai-019','Tunde',27,'Victoria','Seychelles',-4.62,55.45,array['plants','crochet','museums'],'curious, asks lots of questions'),
('ai-020','Ayo',27,'Goma','DR Congo',-1.68,29.23,array['plants','fashion','cooking'],'dry humour, short sentences'),
('ai-021','Aliya',27,'Tashkent','Uzbekistan',41.3,69.24,array['volleyball','cooking','cycling'],'cozy and warm, talks about small daily things'),
('ai-022','Inês',25,'Trujillo','Peru',-8.11,-79.03,array['chess','crochet','rock climbing'],'dry humour, short sentences'),
('ai-023','Jabari',26,'Saint-Louis','Senegal',16.03,-16.5,array['birdwatching','dance','cycling'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-024','Sadie',19,'Perth','Australia',-31.95,115.86,array['stand-up comedy','hiking','sunsets'],'curious, asks lots of questions'),
('ai-025','Zofia',29,'Skopje','North Macedonia',41.99,21.43,array['sketching','dance','rain'],'dry humour, short sentences'),
('ai-026','Camila',25,'Oaxaca','Mexico',17.07,-96.73,array['museums','rain','sketching'],'hype energy, many exclamation marks and emojis'),
('ai-027','Tama',28,'Nukuʻalofa','Tonga',-21.13,-175.2,array['coding','museums','cooking'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-028','Isla',20,'Toronto','Canada',43.65,-79.38,array['hiking','basketball','coding'],'dramatic storyteller, everything is an adventure'),
('ai-029','Kiet',18,'Jayapura','Indonesia',-2.53,140.72,array['hiking','film photography','chess'],'cozy and warm, talks about small daily things'),
('ai-030','Finn',28,'Edmonton','Canada',53.55,-113.49,array['stand-up comedy','cricket','hiking'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-031','Inês',29,'Ushuaia','Argentina',-54.8,-68.3,array['k-pop','street food','fashion'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-032','Tama',27,'Paramaribo','Suriname',5.85,-55.2,array['anime','surfing','museums'],'cozy and warm, talks about small daily things'),
('ai-033','Linh',21,'Medan','Indonesia',3.6,98.67,array['sketching','dance','football'],'hype energy, many exclamation marks and emojis'),
('ai-034','Kai',27,'Wellington','New Zealand',-41.29,174.78,array['chess','volleyball','cooking'],'soft and thoughtful, writes like a diary'),
('ai-035','Ji-woo',18,'Sapporo','Japan',43.06,141.35,array['surfing','basketball','astronomy'],'dry humour, short sentences'),
('ai-036','Gabo',24,'Goiânia','Brazil',-16.68,-49.26,array['cycling','rain','football'],'cozy and warm, talks about small daily things'),
('ai-037','Amir',22,'Muscat','Oman',23.59,58.41,array['rain','coffee','fashion'],'dry humour, short sentences'),
('ai-038','Zofia',26,'Krasnoyarsk','Russia',56.01,92.87,array['film photography','old maps','fashion'],'dry humour, short sentences'),
('ai-039','Emil',24,'Reykjavík','Iceland',64.15,-21.94,array['indie music','journaling','surfing'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-040','Vesna',24,'Yerevan','Armenia',40.18,44.51,array['football','cricket','cooking'],'dry humour, short sentences'),
('ai-041','Tunde',18,'Huambo','Angola',-12.78,15.74,array['basketball','poetry','street food'],'cozy and warm, talks about small daily things'),
('ai-042','Jordan',19,'Alice Springs','Australia',-23.7,133.88,array['fishing','learning languages','indie music'],'curious, asks lots of questions'),
('ai-043','Tahmina',21,'Malé','Maldives',4.18,73.51,array['sunsets','thrifting','football'],'cozy and warm, talks about small daily things'),
('ai-044','Sadie',19,'St. John''s','Canada',47.56,-52.71,array['birdwatching','old maps','film photography'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-045','Zawadi',24,'Port Louis','Mauritius',-20.16,57.5,array['tea','sunsets','dance'],'dramatic storyteller, everything is an adventure'),
('ai-046','Tama',22,'Honiara','Solomon Islands',-9.43,159.95,array['video games','football','rain'],'dramatic storyteller, everything is an adventure'),
('ai-047','Nico',28,'Aarhus','Denmark',56.16,10.2,array['thrifting','learning languages','video games'],'cozy and warm, talks about small daily things'),
('ai-048','Inês',19,'Porto Velho','Brazil',-8.76,-63.9,array['cooking','cycling','cats'],'cozy and warm, talks about small daily things'),
('ai-049','Somchai',20,'Da Nang','Vietnam',16.05,108.22,array['indie music','volleyball','cycling'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-050','Min-jun',27,'Lanzhou','China',36.06,103.83,array['poetry','street food','skating'],'dry humour, short sentences'),
('ai-051','Harper',19,'Dallas','United States',32.78,-96.8,array['learning languages','anime','indie music'],'dramatic storyteller, everything is an adventure'),
('ai-052','Bayu',21,'Cebu','Philippines',10.32,123.9,array['dance','fishing','indie music'],'hype energy, many exclamation marks and emojis'),
('ai-053','Thiago',28,'San José','Costa Rica',9.93,-84.08,array['coding','skating','hiking'],'curious, asks lots of questions'),
('ai-054','Gabo',20,'Antofagasta','Chile',-23.65,-70.4,array['rock climbing','dance','hiking'],'cozy and warm, talks about small daily things'),
('ai-055','Tunde',21,'Lilongwe','Malawi',-13.96,33.79,array['cooking','surfing','thrifting'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-056','Amélie',26,'Marseille','France',43.3,5.37,array['tea','fashion','hiking'],'soft and thoughtful, writes like a diary'),
('ai-057','Ellie',23,'Cairns','Australia',-16.92,145.77,array['birdwatching','cooking','astronomy'],'soft and thoughtful, writes like a diary'),
('ai-058','Minh',24,'Jakarta','Indonesia',-6.21,106.85,array['skating','coding','journaling'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-059','Ellie',26,'Jacksonville','United States',30.33,-81.66,array['birdwatching','sketching','coding'],'soft and thoughtful, writes like a diary'),
('ai-060','Mele',21,'Hargeisa','Somaliland',9.56,44.07,array['street food','sunsets','crochet'],'soft and thoughtful, writes like a diary'),
('ai-061','Seo-yeon',18,'Urumqi','China',43.83,87.62,array['baking','video games','street food'],'soft and thoughtful, writes like a diary'),
('ai-062','Aiko',18,'Shenyang','China',41.8,123.43,array['astronomy','rain','learning languages'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-063','Aarav',24,'Mumbai','India',19.08,72.88,array['coding','museums','film photography'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-064','Theo',21,'Hobart','Australia',-42.88,147.33,array['indie music','rain','hiking'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-065','Dina',27,'Alexandria','Egypt',31.2,29.92,array['indie music','rock climbing','street food'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-066','Katya',25,'Samara','Russia',53.2,50.15,array['poetry','video games','old maps'],'curious, asks lots of questions'),
('ai-067','Jordan',28,'Cork','Ireland',51.9,-8.47,array['plants','coffee','night markets'],'soft and thoughtful, writes like a diary'),
('ai-068','Tama',27,'Port Vila','Vanuatu',-17.73,168.32,array['volleyball','football','skating'],'dry humour, short sentences'),
('ai-069','Kofi',29,'Monrovia','Liberia',6.3,-10.8,array['video games','cricket','rock climbing'],'curious, asks lots of questions'),
('ai-070','Lin',18,'Ulaanbaatar','Mongolia',47.89,106.9,array['k-pop','cricket','learning languages'],'dramatic storyteller, everything is an adventure'),
('ai-071','Finn',22,'Darwin','Australia',-12.46,130.84,array['street food','skating','anime'],'dry humour, short sentences'),
('ai-072','Tunde',19,'Cape Town','South Africa',-33.92,18.42,array['journaling','thrifting','rain'],'hype energy, many exclamation marks and emojis'),
('ai-073','Sana',27,'Ludhiana','India',30.9,75.85,array['volleyball','crochet','football'],'cozy and warm, talks about small daily things'),
('ai-074','Moussa',29,'Bangui','Central African Republic',4.36,18.56,array['tea','hiking','cats'],'hype energy, many exclamation marks and emojis'),
('ai-075','Petra',24,'Kyiv','Ukraine',50.45,30.52,array['sunsets','chess','surfing'],'curious, asks lots of questions'),
('ai-076','Nia',26,'Mombasa','Kenya',-4.04,39.67,array['baking','cycling','astronomy'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-077','Elin',28,'Tromsø','Norway',69.65,18.96,array['coding','learning languages','street food'],'dry humour, short sentences'),
('ai-078','Mira',19,'Kuwait City','Kuwait',29.38,47.99,array['cooking','hiking','rain'],'dry humour, short sentences'),
('ai-079','Valentina',27,'Florianópolis','Brazil',-27.6,-48.55,array['k-pop','dance','skating'],'cozy and warm, talks about small daily things'),
('ai-080','Zoe',22,'Adelaide','Australia',-34.93,138.6,array['cooking','hiking','volleyball'],'soft and thoughtful, writes like a diary'),
('ai-081','Marina',23,'Bogotá','Colombia',4.71,-74.07,array['sketching','cricket','basketball'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-082','Marek',21,'Omsk','Russia',54.99,73.37,array['video games','plants','volleyball'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-083','Diego',29,'Cancún','Mexico',21.16,-86.85,array['astronomy','baking','anime'],'hype energy, many exclamation marks and emojis'),
('ai-084','Joaquín',28,'Santiago','Chile',-33.45,-70.67,array['film photography','cooking','night markets'],'cozy and warm, talks about small daily things'),
('ai-085','Salma',19,'Tripoli','Libya',32.89,13.19,array['skating','night markets','tea'],'curious, asks lots of questions'),
('ai-086','Hye-jin',21,'Kunming','China',25.04,102.71,array['cycling','thrifting','indie music'],'cozy and warm, talks about small daily things'),
('ai-087','Lin',26,'Hiroshima','Japan',34.39,132.45,array['video games','sketching','cooking'],'soft and thoughtful, writes like a diary'),
('ai-088','Fatou',27,'Windhoek','Namibia',-22.56,17.08,array['indie music','surfing','plants'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-089','Finn',29,'Winnipeg','Canada',49.9,-97.14,array['dance','chess','cooking'],'dry humour, short sentences'),
('ai-090','Aiko',23,'Lhasa','China',29.65,91.13,array['sketching','cooking','cats'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-091','Sana',22,'Chennai','India',13.08,80.27,array['rain','birdwatching','stand-up comedy'],'cozy and warm, talks about small daily things'),
('ai-092','Isa',28,'Vitória','Brazil',-20.32,-40.34,array['k-pop','plants','surfing'],'dry humour, short sentences'),
('ai-093','Sipho',25,'Ouagadougou','Burkina Faso',12.37,-1.52,array['astronomy','cats','sunsets'],'dramatic storyteller, everything is an adventure'),
('ai-094','Jordan',24,'Portland','United States',45.52,-122.68,array['stand-up comedy','indie music','birdwatching'],'dry humour, short sentences'),
('ai-095','Paolo',21,'Bandar Seri Begawan','Brunei',4.89,114.94,array['coding','basketball','baking'],'cozy and warm, talks about small daily things'),
('ai-096','Arif',21,'Yangon','Myanmar',16.87,96.2,array['basketball','museums','cats'],'dry humour, short sentences'),
('ai-097','Linh',20,'Ambon','Indonesia',-3.7,128.18,array['rock climbing','fashion','birdwatching'],'soft and thoughtful, writes like a diary'),
('ai-098','Kwame',25,'Antananarivo','Madagascar',-18.88,47.51,array['museums','sketching','anime'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-099','Maya',25,'Denver','United States',39.74,-104.99,array['plants','basketball','learning languages'],'soft and thoughtful, writes like a diary'),
('ai-100','Diego',27,'Ciudad Bolívar','Venezuela',8.12,-63.55,array['film photography','birdwatching','journaling'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-101','Bruna',29,'São Luís','Brazil',-2.53,-44.3,array['stand-up comedy','cycling','rock climbing'],'dramatic storyteller, everything is an adventure'),
('ai-102','Tunde',26,'Maiduguri','Nigeria',11.85,13.16,array['fashion','cats','journaling'],'curious, asks lots of questions'),
('ai-103','Sana',19,'Herat','Afghanistan',34.35,62.2,array['basketball','night markets','learning languages'],'cozy and warm, talks about small daily things'),
('ai-104','Ren',24,'Guangzhou','China',23.13,113.26,array['cats','tea','birdwatching'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-105','Sofía',23,'Chihuahua','Mexico',28.63,-106.09,array['skating','fishing','cricket'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-106','Ana',22,'Tallinn','Estonia',59.44,24.75,array['sketching','baking','learning languages'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-107','Layla',20,'Ankara','Turkey',39.93,32.86,array['rain','journaling','cooking'],'curious, asks lots of questions'),
('ai-108','Koa',21,'Pointe-Noire','Republic of the Congo',-4.78,11.86,array['rain','museums','fashion'],'soft and thoughtful, writes like a diary'),
('ai-109','Ayo',27,'Khartoum','Sudan',15.5,32.56,array['rock climbing','sunsets','indie music'],'soft and thoughtful, writes like a diary'),
('ai-110','Sione',23,'Apia','Samoa',-13.83,-171.76,array['basketball','chess','rain'],'dry humour, short sentences'),
('ai-111','Bilal',26,'Hyderabad','Pakistan',25.4,68.37,array['coding','video games','journaling'],'curious, asks lots of questions'),
('ai-112','Tomás',28,'Salvador','Brazil',-12.97,-38.51,array['cycling','stand-up comedy','dance'],'curious, asks lots of questions'),
('ai-113','Ruby',24,'Yellowknife','Canada',62.45,-114.37,array['learning languages','astronomy','thrifting'],'cozy and warm, talks about small daily things'),
('ai-114','Ayo',27,'Moroni','Comoros',-11.7,43.26,array['skating','hiking','sunsets'],'dry humour, short sentences'),
('ai-115','Imani',19,'Mogadishu','Somalia',2.05,45.34,array['cricket','journaling','cooking'],'hype energy, many exclamation marks and emojis'),
('ai-116','Theo',19,'Canberra','Australia',-35.28,149.13,array['poetry','fishing','birdwatching'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-117','Ploy',19,'Lae','Papua New Guinea',-6.73,147,array['journaling','cycling','cricket'],'soft and thoughtful, writes like a diary'),
('ai-118','Noah',19,'Halifax','Canada',44.65,-63.57,array['stand-up comedy','dance','astronomy'],'cozy and warm, talks about small daily things'),
('ai-119','Diego',23,'Guadalajara','Mexico',20.66,-103.35,array['volleyball','anime','learning languages'],'dry humour, short sentences'),
('ai-120','Zayn',24,'Salalah','Oman',17.02,54.09,array['skating','street food','plants'],'hype energy, many exclamation marks and emojis'),
('ai-121','Lin',25,'Hohhot','China',40.84,111.75,array['volleyball','fishing','hiking'],'hype energy, many exclamation marks and emojis'),
('ai-122','Diego',20,'Asunción','Paraguay',-25.26,-57.58,array['sunsets','poetry','surfing'],'dry humour, short sentences'),
('ai-123','Hana',23,'Marrakesh','Morocco',31.63,-8,array['cats','crochet','sketching'],'hype energy, many exclamation marks and emojis'),
('ai-124','Amélie',18,'Lille','France',50.63,3.06,array['indie music','chess','night markets'],'dry humour, short sentences'),
('ai-125','Rafa',25,'Arequipa','Peru',-16.41,-71.54,array['rain','learning languages','cats'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-126','Seo-yeon',19,'Naha','Japan',26.21,127.68,array['basketball','cats','dance'],'hype energy, many exclamation marks and emojis'),
('ai-127','Zofia',27,'Khabarovsk','Russia',48.48,135.08,array['journaling','dance','video games'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-128','Mele',19,'Praia','Cabo Verde',14.92,-23.51,array['learning languages','museums','street food'],'hype energy, many exclamation marks and emojis'),
('ai-129','Fatou',20,'Lubumbashi','DR Congo',-11.66,27.48,array['baking','museums','old maps'],'dry humour, short sentences'),
('ai-130','Sofía',20,'Macapá','Brazil',0.03,-51.07,array['chess','volleyball','hiking'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-131','Ava',20,'Nashville','United States',36.16,-86.78,array['street food','birdwatching','football'],'soft and thoughtful, writes like a diary'),
('ai-132','Sander',26,'Vienna','Austria',48.21,16.37,array['rock climbing','cats','rain'],'curious, asks lots of questions'),
('ai-133','Riley',28,'Omaha','United States',41.26,-95.93,array['fashion','sunsets','coffee'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-134','Yusuf',24,'Oran','Algeria',35.7,-0.63,array['rain','video games','thrifting'],'curious, asks lots of questions'),
('ai-135','Kofi',29,'Juba','South Sudan',4.85,31.58,array['journaling','plants','indie music'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-136','Diego',29,'Iquitos','Peru',-3.75,-73.25,array['astronomy','learning languages','crochet'],'hype energy, many exclamation marks and emojis'),
('ai-137','Artem',26,'Rostov-on-Don','Russia',47.24,39.7,array['poetry','museums','dance'],'soft and thoughtful, writes like a diary'),
('ai-138','Sofía',29,'Manaus','Brazil',-3.12,-60.02,array['basketball','coffee','crochet'],'hype energy, many exclamation marks and emojis'),
('ai-139','Rania',20,'Tehran','Iran',35.69,51.39,array['thrifting','indie music','plants'],'cozy and warm, talks about small daily things'),
('ai-140','Rafa',26,'Cuiabá','Brazil',-15.6,-56.1,array['thrifting','stand-up comedy','coffee'],'dramatic storyteller, everything is an adventure'),
('ai-141','Sione',18,'Suva','Fiji',-18.14,178.44,array['baking','coding','coffee'],'hype energy, many exclamation marks and emojis'),
('ai-142','Vesna',26,'Moscow','Russia',55.76,37.62,array['k-pop','tea','sunsets'],'dry humour, short sentences'),
('ai-143','Putri',21,'Baguio','Philippines',16.41,120.6,array['cats','street food','chess'],'soft and thoughtful, writes like a diary'),
('ai-144','Arif',20,'Sihanoukville','Cambodia',10.63,103.52,array['thrifting','journaling','fishing'],'cozy and warm, talks about small daily things'),
('ai-145','Aiko',21,'Taichung','Taiwan',24.15,120.67,array['night markets','surfing','sunsets'],'curious, asks lots of questions'),
('ai-146','Diego',28,'Guatemala City','Guatemala',14.63,-90.51,array['rain','museums','dance'],'curious, asks lots of questions'),
('ai-147','Tunde',18,'Yaoundé','Cameroon',3.85,11.5,array['cycling','sketching','fishing'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-148','Aliya',23,'Yekaterinburg','Russia',56.84,60.6,array['sketching','cats','night markets'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-149','Imani',23,'Abidjan','Côte d''Ivoire',5.36,-4.01,array['crochet','street food','fashion'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-150','Minh',24,'Pontianak','Indonesia',-0.03,109.33,array['thrifting','poetry','cooking'],'curious, asks lots of questions'),
('ai-151','Camila',22,'Maracaibo','Venezuela',10.65,-71.64,array['old maps','thrifting','cooking'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-152','Isa',21,'Guayaquil','Ecuador',-2.17,-79.92,array['old maps','coding','football'],'curious, asks lots of questions'),
('ai-153','Isla',28,'New Orleans','United States',29.95,-90.07,array['cats','fashion','sunsets'],'dry humour, short sentences'),
('ai-154','Arjun',18,'Port Blair','India',11.62,92.72,array['chess','astronomy','video games'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-155','Sipho',20,'Bamako','Mali',12.64,-8,array['skating','rock climbing','old maps'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-156','Farhan',23,'Pokhara','Nepal',28.21,83.99,array['birdwatching','hiking','street food'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-157','Aarav',21,'Nagpur','India',21.15,79.09,array['hiking','thrifting','indie music'],'hype energy, many exclamation marks and emojis'),
('ai-158','Wei',24,'Tokyo','Japan',35.68,139.69,array['basketball','hiking','night markets'],'dry humour, short sentences'),
('ai-159','Lindiwe',27,'Asmara','Eritrea',15.34,38.93,array['football','cricket','baking'],'dry humour, short sentences'),
('ai-160','Thiago',29,'Bilbao','Spain',43.26,-2.93,array['hiking','crochet','cooking'],'soft and thoughtful, writes like a diary'),
('ai-161','Moana',29,'Nassau','Bahamas',25.05,-77.35,array['learning languages','hiking','volleyball'],'chaotic and funny, lots of lowercase and "lmao"'),
('ai-162','Fahad',29,'Cox''s Bazar','Bangladesh',21.43,91.98,array['poetry','coffee','indie music'],'hype energy, many exclamation marks and emojis'),
('ai-163','Kabir',29,'Colombo','Sri Lanka',6.93,79.86,array['old maps','volleyball','cooking'],'curious, asks lots of questions'),
('ai-164','Ayo',27,'Beira','Mozambique',-19.83,34.84,array['old maps','football','sunsets'],'curious, asks lots of questions'),
('ai-165','Yusuf',27,'Aswan','Egypt',24.09,32.9,array['tea','fishing','learning languages'],'soft and thoughtful, writes like a diary'),
('ai-166','Ellie',20,'San Jose','United States',37.34,-121.89,array['crochet','k-pop','stand-up comedy'],'curious, asks lots of questions'),
('ai-167','Paolo',22,'Manado','Indonesia',1.49,124.84,array['old maps','surfing','dance'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-168','Ayo',26,'Gqeberha','South Africa',-33.96,25.6,array['indie music','cycling','sunsets'],'soft and thoughtful, writes like a diary'),
('ai-169','Omar',21,'Benghazi','Libya',32.12,20.07,array['rain','street food','hiking'],'dramatic storyteller, everything is an adventure'),
('ai-170','Rizal',21,'Surabaya','Indonesia',-7.25,112.75,array['k-pop','dance','cats'],'dry humour, short sentences'),
('ai-171','Gabo',19,'Boa Vista','Brazil',2.82,-60.67,array['anime','cricket','coffee'],'curious, asks lots of questions'),
('ai-172','Leilani',18,'Bridgetown','Barbados',13.1,-59.61,array['tea','birdwatching','old maps'],'dry humour, short sentences'),
('ai-173','Koa',22,'São Tomé','São Tomé and Príncipe',0.33,6.73,array['cycling','sketching','rock climbing'],'cozy and warm, talks about small daily things'),
('ai-174','Mila',18,'Vladivostok','Russia',43.12,131.89,array['surfing','poetry','cats'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-175','Daichi',20,'Qingdao','China',36.07,120.38,array['surfing','fishing','rain'],'curious, asks lots of questions'),
('ai-176','Ana',29,'Aktau','Kazakhstan',43.65,51.16,array['hiking','volleyball','cooking'],'dry humour, short sentences'),
('ai-177','Seo-yeon',27,'Chongqing','China',29.56,106.55,array['cycling','learning languages','birdwatching'],'dry humour, short sentences'),
('ai-178','Santi',23,'Córdoba','Argentina',-31.42,-64.18,array['cycling','indie music','birdwatching'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-179','Isla',22,'Chicago','United States',41.88,-87.63,array['birdwatching','fishing','stand-up comedy'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-180','Ana',26,'Novosibirsk','Russia',55.03,82.92,array['chess','plants','museums'],'hype energy, many exclamation marks and emojis'),
('ai-181','Adaeze',23,'Kisumu','Kenya',-0.09,34.77,array['stand-up comedy','old maps','cooking'],'dry humour, short sentences'),
('ai-182','Santi',21,'Monterrey','Mexico',25.69,-100.32,array['anime','coding','museums'],'cozy and warm, talks about small daily things'),
('ai-183','Ava',21,'Boston','United States',42.36,-71.06,array['hiking','chess','k-pop'],'soft and thoughtful, writes like a diary'),
('ai-184','Matteo',18,'Heraklion','Greece',35.34,25.13,array['cooking','plants','surfing'],'dry humour, short sentences'),
('ai-185','Yasmin',25,'Constantine','Algeria',36.37,6.61,array['coding','skating','cooking'],'soft and thoughtful, writes like a diary'),
('ai-186','Mira',25,'Damascus','Syria',33.51,36.29,array['basketball','museums','skating'],'dramatic storyteller, everything is an adventure'),
('ai-187','Rohan',28,'Mangaluru','India',12.91,74.86,array['cycling','sketching','anime'],'dramatic storyteller, everything is an adventure'),
('ai-188','Rizal',26,'Khon Kaen','Thailand',16.43,102.83,array['poetry','sunsets','fishing'],'soft and thoughtful, writes like a diary'),
('ai-189','Kiet',29,'Singapore','Singapore',1.35,103.82,array['sunsets','old maps','cricket'],'cozy and warm, talks about small daily things'),
('ai-190','Ayesha',18,'Kabul','Afghanistan',34.53,69.17,array['film photography','cricket','journaling'],'curious, asks lots of questions'),
('ai-191','Katya',22,'Almaty','Kazakhstan',43.24,76.89,array['dance','crochet','skating'],'chill and laid back, "ngl" and "fr" a lot'),
('ai-192','Oskar',19,'Rome','Italy',41.9,12.5,array['k-pop','dance','poetry'],'hype energy, many exclamation marks and emojis'),
('ai-193','Katya',25,'Constanța','Romania',44.18,28.65,array['tea','poetry','indie music'],'hype energy, many exclamation marks and emojis'),
('ai-194','Ren',25,'Changsha','China',28.23,112.94,array['baking','dance','learning languages'],'dry humour, short sentences'),
('ai-195','Tariq',20,'Doha','Qatar',25.29,51.53,array['thrifting','anime','chess'],'curious, asks lots of questions'),
('ai-196','Haruto',22,'Zhengzhou','China',34.75,113.62,array['sunsets','volleyball','learning languages'],'soft and thoughtful, writes like a diary'),
('ai-197','Lukas',25,'Oulu','Finland',65.01,25.47,array['sketching','fashion','volleyball'],'hype energy, many exclamation marks and emojis'),
('ai-198','Vesna',19,'Gdańsk','Poland',54.35,18.65,array['cycling','astronomy','plants'],'hype energy, many exclamation marks and emojis'),
('ai-199','Isla',29,'Salt Lake City','United States',40.76,-111.89,array['rock climbing','astronomy','poetry'],'cozy and warm, talks about small daily things'),
('ai-200','Irina',18,'Murmansk','Russia',68.97,33.09,array['street food','dance','night markets'],'chill and laid back, "ngl" and "fr" a lot')
on conflict (id) do update set name = excluded.name, age = excluded.age, place_name = excluded.place_name,
  country = excluded.country, lat = excluded.lat, lng = excluded.lng, interests = excluded.interests, vibe = excluded.vibe;
