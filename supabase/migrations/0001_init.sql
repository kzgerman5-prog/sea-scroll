-- Sea Scroll schema.
-- Design rules:
--   * Letter metadata (route, times, sender name) is public to signed-in users so the map works.
--   * Letter BODY text and drawings are private: only the sender, or someone who claimed the letter,
--     can read them. Claiming goes through claim_letter(), which checks everything on the server.
--   * Routes are stored as polylines with a 0..1 distance fraction per point, so the server can
--     place a letter on the map without trusting the client.

-- ---------------------------------------------------------------- nodes (ports and cities)
create table if not exists public.nodes (
  id        int primary key,
  label     text not null,
  country   text not null,
  lat       double precision not null check (lat between -90 and 90),
  lng       double precision not null check (lng between -180 and 180),
  coastal   boolean not null
);
alter table public.nodes enable row level security;
drop policy if exists "nodes readable" on public.nodes;
create policy "nodes readable" on public.nodes for select using (true);

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Anonymous' check (char_length(display_name) between 1 and 40),
  node_id      int references public.nodes(id),
  created_at   timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- ---------------------------------------------------------------- letters (public metadata)
create table if not exists public.letters (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references auth.users(id) on delete cascade,
  sender_name   text not null default 'Anonymous' check (char_length(sender_name) <= 40),
  origin_node   int not null references public.nodes(id),
  dest_node     int not null references public.nodes(id),
  legs          jsonb not null check (jsonb_typeof(legs) = 'array' and jsonb_array_length(legs) between 1 and 12),
  depart_at     timestamptz not null,
  arrive_at     timestamptz not null,
  chain         int not null default 0 check (chain between 0 and 1000),
  in_reply_to   uuid references public.letters(id) on delete set null,
  has_drawing   boolean not null default false,
  hidden        boolean not null default false,
  stopped_at    timestamptz,
  stopped_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  constraint times_ordered check (arrive_at > depart_at),
  constraint within_seven_days check (arrive_at - depart_at <= interval '7 days')
);
create index if not exists letters_in_flight on public.letters (arrive_at) where stopped_at is null;
create index if not exists letters_sender on public.letters (sender_id, depart_at desc);

alter table public.letters enable row level security;
drop policy if exists "letters readable" on public.letters;
create policy "letters readable" on public.letters for select to authenticated using (true);
-- No direct insert either: letters are created only through create_letter(), which checks departure time and body.
drop policy if exists "letters insert own" on public.letters;
-- No direct update or delete: changes go through the functions below.
-- Column-level read: sender_id and stopped_by are never exposed. list_letters() returns what the UI needs.
revoke select on public.letters from authenticated, anon;
grant select (id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at, stopped_at,
              chain, in_reply_to, has_drawing, created_at) on public.letters to authenticated;

-- ---------------------------------------------------------------- letter bodies (private)
-- Policies run as the caller, who cannot read letters directly (sender_id is hidden). This helper runs
-- with the owner's rights and answers one question only: is the caller the sender of this letter?
create or replace function public.is_letter_sender(p_letter uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.letters l where l.id = p_letter and l.sender_id = auth.uid());
$$;
revoke all on function public.is_letter_sender(uuid) from public;
grant execute on function public.is_letter_sender(uuid) to authenticated;

create table if not exists public.letter_bodies (
  letter_id uuid primary key references public.letters(id) on delete cascade,
  body      text not null default '' check (char_length(body) <= 5000),
  drawing   text check (drawing is null or char_length(drawing) <= 400000)
);
alter table public.letter_bodies enable row level security;
drop policy if exists "bodies read by sender" on public.letter_bodies;
create policy "bodies read by sender" on public.letter_bodies for select to authenticated
  using (public.is_letter_sender(letter_id));
-- Bodies are written only by create_letter() and send_reply().
drop policy if exists "bodies insert by sender" on public.letter_bodies;

-- ---------------------------------------------------------------- copies and inbox
create table if not exists public.letter_copies (
  letter_id  uuid references public.letters(id) on delete cascade,
  user_id    uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (letter_id, user_id)
);
alter table public.letter_copies enable row level security;
drop policy if exists "copies read own" on public.letter_copies;
create policy "copies read own" on public.letter_copies for select to authenticated using (user_id = auth.uid());

create table if not exists public.inbox (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  letter_id    uuid not null references public.letters(id) on delete cascade,
  mode         text not null check (mode in ('kept', 'copy')),
  trip_seconds int not null check (trip_seconds >= 0),
  region_node  int references public.nodes(id),
  received_at  timestamptz not null default now(),
  unique (user_id, letter_id)
);
alter table public.inbox enable row level security;
drop policy if exists "inbox read own" on public.inbox;
create policy "inbox read own" on public.inbox for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------- reports
create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  letter_id   uuid not null references public.letters(id) on delete cascade,
  reason      text check (char_length(reason) <= 500),
  created_at  timestamptz not null default now(),
  unique (reporter_id, letter_id)
);
alter table public.reports enable row level security;
-- Reports are written through report_letter(); only admins (service role) read them.

-- ---------------------------------------------------------------- chat between sender and keeper
create table if not exists public.letter_messages (
  id         uuid primary key default gen_random_uuid(),
  letter_id  uuid not null references public.letters(id) on delete cascade,
  sender_id  uuid not null references auth.users(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table public.letter_messages enable row level security;
-- No policies on purpose: only send_chat_message() and list_chat() touch this table.

-- ---------------------------------------------------------------- geometry
-- Great-circle distance in km between two points.
create or replace function public.km_between(lat1 double precision, lng1 double precision,
                                             lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )));
$$;

-- Where a letter is at time t, from its stored legs. Each point is [lat, lng, fraction_of_leg_distance].
-- The position is interpolated between the two points that bracket the progress fraction.
create or replace function public.letter_position(l public.letters, t timestamptz)
returns table(lat double precision, lng double precision)
language plpgsql immutable as $$
declare
  leg jsonb;
  s timestamptz;
  e timestamptz;
  f double precision;
  pts jsonb;
  n int;
  i int;
  a jsonb;
  b jsonb;
  w double precision;
begin
  leg := null;
  for leg in select value from jsonb_array_elements(l.legs) loop
    exit when t <= (leg->>'end')::timestamptz;
  end loop;
  s := (leg->>'start')::timestamptz;
  e := (leg->>'end')::timestamptz;
  f := case when e > s then least(1, greatest(0, extract(epoch from (t - s)) / extract(epoch from (e - s)))) else 1 end;

  pts := leg->'points';
  n := jsonb_array_length(pts);
  if n < 2 then
    return query select (pts->0->>0)::double precision, (pts->0->>1)::double precision;
    return;
  end if;

  i := 0;
  while i < n - 2 and (pts->(i + 1)->>2)::double precision < f loop
    i := i + 1;
  end loop;
  a := pts->i;
  b := pts->(i + 1);
  w := (f - (a->>2)::double precision) / nullif((b->>2)::double precision - (a->>2)::double precision, 0);
  w := least(1, greatest(0, coalesce(w, 0)));
  return query select
    (a->>0)::double precision + w * ((b->>0)::double precision - (a->>0)::double precision),
    (a->>1)::double precision + w * ((b->>1)::double precision - (a->>1)::double precision);
end $$;

-- ---------------------------------------------------------------- claim a letter (atomic)
-- Keeps or copies a letter, if it is in flight and currently passing the claimer's region.
create or replace function public.claim_letter(p_letter uuid, p_mode text, p_region int)
returns table(body text, drawing text, trip_seconds int)
language plpgsql security definer set search_path = public as $$
declare
  l public.letters%rowtype;
  r public.nodes%rowtype;
  now_ts timestamptz := now();
  pos record;
  v_trip int;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_mode not in ('kept', 'copy') then raise exception 'bad_mode' using errcode = '22023'; end if;

  select * into l from public.letters where id = p_letter for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if l.hidden then raise exception 'unavailable' using errcode = 'P0001'; end if;
  if l.sender_id = auth.uid() then raise exception 'own_letter' using errcode = '42501'; end if;
  if l.stopped_at is not null then raise exception 'already_kept' using errcode = 'P0001'; end if;
  if now_ts < l.depart_at or now_ts >= l.arrive_at then raise exception 'not_in_flight' using errcode = 'P0001'; end if;

  select * into r from public.nodes where id = p_region;
  if not found then raise exception 'bad_region' using errcode = '22023'; end if;

  select * into pos from public.letter_position(l, now_ts);
  if public.km_between(pos.lat, pos.lng, r.lat, r.lng) > 900 then
    raise exception 'not_passing_region' using errcode = 'P0001';
  end if;

  begin
    if p_mode = 'kept' then
      update public.letters set stopped_at = now_ts, stopped_by = auth.uid() where id = l.id;
    else
      insert into public.letter_copies (letter_id, user_id) values (l.id, auth.uid());
    end if;
    v_trip := greatest(0, extract(epoch from (now_ts - l.depart_at))::int);
    insert into public.inbox (user_id, letter_id, mode, trip_seconds, region_node)
    values (auth.uid(), l.id, p_mode, v_trip, p_region);
  exception when unique_violation then
    raise exception 'already_claimed' using errcode = '23505';
  end;

  return query
    select coalesce(b.body, ''), b.drawing, v_trip
    from (select 1) as one
    left join public.letter_bodies b on b.letter_id = l.id;
end $$;

-- ---------------------------------------------------------------- inbox with bodies
create or replace function public.fetch_inbox()
returns table(
  inbox_id uuid, letter_id uuid, mode text, trip_seconds int, received_at timestamptz,
  sender_name text, origin_node int, region_node int, body text, drawing text, chain int, transport text
)
language sql security definer set search_path = public stable as $$
  select i.id, i.letter_id, i.mode, i.trip_seconds, i.received_at,
         l.sender_name, l.origin_node, i.region_node, coalesce(b.body, ''), b.drawing, l.chain,
         l.legs->0->>'transport'
  from public.inbox i
  join public.letters l on l.id = i.letter_id
  left join public.letter_bodies b on b.letter_id = l.id
  where i.user_id = auth.uid()
  order by i.received_at desc
  limit 200;
$$;

-- ---------------------------------------------------------------- letters for the map
-- Letters still in the air (anyone's), plus your own recent letters. Sender ids never leave the database;
-- is_mine says whether the letter is yours.
create or replace function public.list_letters()
returns table(
  id uuid, sender_name text, origin_node int, dest_node int, legs jsonb,
  depart_at timestamptz, arrive_at timestamptz, stopped_at timestamptz,
  chain int, in_reply_to uuid, has_drawing boolean, is_mine boolean
)
language sql security definer set search_path = public stable as $$
  select l.id, l.sender_name, l.origin_node, l.dest_node, l.legs, l.depart_at, l.arrive_at, l.stopped_at,
         l.chain, l.in_reply_to, l.has_drawing, (l.sender_id = auth.uid())
  from public.letters l
  where auth.uid() is not null
    and (
      (l.sender_id = auth.uid() and l.depart_at > now() - interval '8 days')
      or (l.stopped_at is null and not l.hidden and l.arrive_at > now() and l.depart_at <= now() + interval '2 minutes')
    )
  order by l.depart_at desc
  limit 500;
$$;

-- ---------------------------------------------------------------- route plausibility
-- The server cannot re-plan a sea route (that needs the sea grid), but it can refuse any route that could not
-- have come from the planner: wrong endpoints, broken handovers, impossible speeds, inconsistent timing.
create or replace function public.check_route(
  p_origin int, p_dest int, p_legs jsonb, p_depart timestamptz, p_arrive timestamptz
) returns void language plpgsql stable set search_path = public as $$
declare
  o public.nodes%rowtype;
  d public.nodes%rowtype;
  n_legs int;
  i int;
  j int;
  leg jsonb;
  pts jsonb;
  n_pts int;
  transport text;
  speed double precision;
  km double precision;
  s timestamptz;
  e timestamptz;
  prev_end timestamptz := p_depart;
  prev_last jsonb := null;
  first_pt jsonb;
  last_pt jsonb;
  prev_lat double precision;
  prev_lng double precision;
  prev_frac double precision;
  lat double precision;
  lng double precision;
  frac double precision;
  sum_km double precision;
  direct_km double precision;
begin
  select * into o from public.nodes where id = p_origin;
  select * into d from public.nodes where id = p_dest;
  if not found then raise exception 'bad_route: unknown place' using errcode = '22023'; end if;
  if o.id = d.id then raise exception 'bad_route: same place' using errcode = '22023'; end if;

  n_legs := coalesce(jsonb_array_length(p_legs), 0);
  if n_legs < 1 or n_legs > 12 then raise exception 'bad_route: leg count' using errcode = '22023'; end if;

  for i in 0 .. n_legs - 1 loop
    leg := p_legs -> i;
    transport := leg ->> 'transport';
    if transport not in ('pigeon', 'scroll') then raise exception 'bad_route: transport' using errcode = '22023'; end if;
    speed := (leg ->> 'speedKmh')::double precision;
    km := (leg ->> 'km')::double precision;
    if transport = 'pigeon' and (speed < 60 or speed > 80) then raise exception 'bad_route: pigeon speed' using errcode = '22023'; end if;
    if transport = 'scroll' and (speed < 4 or speed > 9) then raise exception 'bad_route: scroll speed' using errcode = '22023'; end if;
    if km is null or km <= 0 or km > 20000 then raise exception 'bad_route: distance' using errcode = '22023'; end if;

    -- timing: each leg starts when the previous one ends, and lasts distance / speed
    s := (leg ->> 'start')::timestamptz;
    e := (leg ->> 'end')::timestamptz;
    if abs(extract(epoch from (s - prev_end))) > 1 then raise exception 'bad_route: timing gap' using errcode = '22023'; end if;
    if abs(extract(epoch from (e - s)) - km / speed * 3600) > 5 then raise exception 'bad_route: leg duration' using errcode = '22023'; end if;
    prev_end := e;

    -- path: ordered fractions from 0 to 1, valid coordinates, length matches the distance
    pts := leg -> 'points';
    n_pts := coalesce(jsonb_array_length(pts), 0);
    if n_pts < 2 or n_pts > 400 then raise exception 'bad_route: points' using errcode = '22023'; end if;
    sum_km := 0;
    prev_frac := -1;
    for j in 0 .. n_pts - 1 loop
      lat := (pts -> j ->> 0)::double precision;
      lng := (pts -> j ->> 1)::double precision;
      frac := (pts -> j ->> 2)::double precision;
      if lat < -90 or lat > 90 or lng < -180 or lng > 180 then raise exception 'bad_route: coordinates' using errcode = '22023'; end if;
      if frac < 0 or frac > 1 or frac < prev_frac then raise exception 'bad_route: fractions' using errcode = '22023'; end if;
      if j = 0 then
        if frac > 1e-6 then raise exception 'bad_route: first fraction' using errcode = '22023'; end if;
        first_pt := jsonb_build_array(lat, lng);
      else
        sum_km := sum_km + public.km_between(prev_lat, prev_lng, lat, lng);
      end if;
      prev_frac := frac;
      prev_lat := lat;
      prev_lng := lng;
    end loop;
    if abs(prev_frac - 1) > 1e-6 then raise exception 'bad_route: last fraction' using errcode = '22023'; end if;
    last_pt := jsonb_build_array(prev_lat, prev_lng);
    if abs(sum_km - km) > greatest(0.5, km * 0.01) then raise exception 'bad_route: length' using errcode = '22023'; end if;

    -- pigeons fly close to the straight line between their ends
    direct_km := public.km_between((first_pt->>0)::double precision, (first_pt->>1)::double precision,
                                   prev_lat, prev_lng);
    if transport = 'pigeon' and km > direct_km * 3 + 700 then raise exception 'bad_route: pigeon detour' using errcode = '22023'; end if;

    -- handovers: this leg must start where the previous one ended
    if prev_last is not null then
      if abs((first_pt->>0)::double precision - (prev_last->>0)::double precision) > 1e-4
         or abs((first_pt->>1)::double precision - (prev_last->>1)::double precision) > 1e-4 then
        raise exception 'bad_route: broken handover' using errcode = '22023';
      end if;
    else
      if abs((first_pt->>0)::double precision - o.lat) > 1e-4 or abs((first_pt->>1)::double precision - o.lng) > 1e-4 then
        raise exception 'bad_route: wrong origin' using errcode = '22023';
      end if;
      if abs(extract(epoch from (s - p_depart))) > 1 then raise exception 'bad_route: departure' using errcode = '22023'; end if;
    end if;
    prev_last := last_pt;
  end loop;

  if abs((last_pt->>0)::double precision - d.lat) > 1e-4 or abs((last_pt->>1)::double precision - d.lng) > 1e-4 then
    raise exception 'bad_route: wrong destination' using errcode = '22023';
  end if;
  if abs(extract(epoch from (p_arrive - prev_end))) > 1 then raise exception 'bad_route: arrival' using errcode = '22023'; end if;
end $$;

-- ---------------------------------------------------------------- rate limits
-- Per user: 40 letters or replies a day, 30 chat messages a minute.
create or replace function public.check_letter_rate() returns void language plpgsql stable set search_path = public as $$
begin
  if (select count(*) from public.letters where sender_id = auth.uid() and created_at > now() - interval '1 day') >= 40 then
    raise exception 'rate_limited' using errcode = '53400';
  end if;
end $$;

-- ---------------------------------------------------------------- send a new letter (atomic)
create or replace function public.create_letter(
  p_origin int, p_dest int, p_legs jsonb, p_depart timestamptz, p_arrive timestamptz,
  p_body text, p_drawing text, p_chain int default 0
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
  v_name text;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_origin = p_dest then raise exception 'same_node' using errcode = '22023'; end if;
  if p_depart < now() - interval '2 minutes' or p_depart > now() + interval '2 minutes' then
    raise exception 'bad_departure' using errcode = '22023';
  end if;
  perform public.check_letter_rate();
  perform public.check_route(p_origin, p_dest, p_legs, p_depart, p_arrive);
  select display_name into v_name from public.profiles where id = auth.uid();
  insert into public.letters (sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at, chain)
  values (auth.uid(), coalesce(v_name, 'Anonymous'), p_origin, p_dest, p_legs, p_depart, p_arrive, coalesce(p_chain, 0))
  returning id into new_id;
  insert into public.letter_bodies (letter_id, body, drawing) values (new_id, coalesce(p_body, ''), p_drawing);
  return new_id;
end $$;

-- ---------------------------------------------------------------- replies
-- A reply is a letter to the original sender. It must arrive within a third of the trip
-- the recipient took to receive the original.
create or replace function public.send_reply(
  p_in_reply_to uuid, p_origin int, p_dest int, p_legs jsonb,
  p_depart timestamptz, p_arrive timestamptz, p_body text, p_drawing text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inb public.inbox%rowtype;
  orig public.letters%rowtype;
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into inb from public.inbox where user_id = auth.uid() and letter_id = p_in_reply_to;
  if not found then raise exception 'not_received' using errcode = 'P0002'; end if;
  select * into orig from public.letters where id = p_in_reply_to;
  if p_dest <> orig.origin_node then raise exception 'wrong_destination' using errcode = '22023'; end if;
  if inb.region_node is distinct from p_origin then raise exception 'wrong_origin' using errcode = '22023'; end if;
  if (p_arrive - p_depart) > make_interval(secs => inb.trip_seconds / 3.0) then
    raise exception 'window_exceeded' using errcode = 'P0001';
  end if;
  if p_depart < now() - interval '2 minutes' or p_depart > now() + interval '2 minutes' then
    raise exception 'bad_departure' using errcode = '22023';
  end if;
  perform public.check_letter_rate();
  perform public.check_route(p_origin, p_dest, p_legs, p_depart, p_arrive);
  insert into public.letters (sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at, in_reply_to)
  select auth.uid(), coalesce(p.display_name, 'Anonymous'), p_origin, p_dest, p_legs, p_depart, p_arrive, p_in_reply_to
  from (select 1) as one left join public.profiles p on p.id = auth.uid()
  returning id into new_id;
  insert into public.letter_bodies (letter_id, body, drawing) values (new_id, coalesce(p_body, ''), p_drawing);
  return new_id;
end $$;

-- ---------------------------------------------------------------- reports
create or replace function public.report_letter(p_letter uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  insert into public.reports (reporter_id, letter_id, reason)
  values (auth.uid(), p_letter, left(coalesce(p_reason, ''), 500))
  on conflict (reporter_id, letter_id) do nothing;
  -- Three different reporters take the letter out of circulation until a person reviews it.
  if (select count(*) from public.reports where letter_id = p_letter) >= 3 then
    update public.letters set hidden = true where id = p_letter;
  end if;
end $$;

-- ---------------------------------------------------------------- chat RPCs
-- Only the sender and the person who kept the letter can chat, and only once it has been kept.
create or replace function public.send_chat_message(p_letter uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
  clean text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if char_length(clean) = 0 then raise exception 'empty_message' using errcode = '22023'; end if;
  if (select count(*) from public.letter_messages where sender_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'rate_limited' using errcode = '53400';
  end if;
  if not exists (
    select 1 from public.letters l
    where l.id = p_letter and l.stopped_at is not null
      and (l.sender_id = auth.uid() or l.stopped_by = auth.uid())
  ) then
    raise exception 'not_participant' using errcode = '42501';
  end if;
  insert into public.letter_messages (letter_id, sender_id, body) values (p_letter, auth.uid(), clean)
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.list_chat(p_letter uuid)
returns table(id uuid, is_mine boolean, body text, created_at timestamptz)
language sql security definer set search_path = public stable as $$
  select m.id, (m.sender_id = auth.uid()), m.body, m.created_at
  from public.letter_messages m
  where m.letter_id = p_letter
    and auth.uid() is not null
    and exists (
      select 1 from public.letters l
      where l.id = p_letter and l.stopped_at is not null
        and (l.sender_id = auth.uid() or l.stopped_by = auth.uid())
    )
  order by m.created_at asc
  limit 500;
$$;

-- ---------------------------------------------------------------- table grants (explicit, not project defaults)
grant select on public.nodes to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.letter_bodies to authenticated;
grant select on public.letter_copies to authenticated;
grant select on public.inbox to authenticated;

-- ---------------------------------------------------------------- grants
revoke all on function public.claim_letter(uuid, text, int) from public;
grant execute on function public.claim_letter(uuid, text, int) to authenticated;
revoke all on function public.fetch_inbox() from public;
grant execute on function public.fetch_inbox() to authenticated;
revoke all on function public.send_reply(uuid, int, int, jsonb, timestamptz, timestamptz, text, text) from public;
grant execute on function public.send_reply(uuid, int, int, jsonb, timestamptz, timestamptz, text, text) to authenticated;
revoke all on function public.create_letter(int, int, jsonb, timestamptz, timestamptz, text, text, int) from public;
grant execute on function public.create_letter(int, int, jsonb, timestamptz, timestamptz, text, text, int) to authenticated;
revoke all on function public.report_letter(uuid, text) from public;
grant execute on function public.report_letter(uuid, text) to authenticated;

revoke all on function public.check_route(int, int, jsonb, timestamptz, timestamptz) from public;
revoke all on function public.check_letter_rate() from public;
revoke all on function public.list_letters() from public;
grant execute on function public.list_letters() to authenticated;
revoke all on function public.send_chat_message(uuid, text) from public;
grant execute on function public.send_chat_message(uuid, text) to authenticated;
revoke all on function public.list_chat(uuid) from public;
grant execute on function public.list_chat(uuid) to authenticated;
