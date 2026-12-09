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
