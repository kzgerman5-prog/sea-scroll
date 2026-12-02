-- Rules test for the Sea Scroll schema. Run against a LOCAL database only (see supabase/README.md).
-- Each check raises on failure, so psql stops at the first wrong result.
\set ON_ERROR_STOP on
\set QUIET on

\i supabase/tests/helpers.sql

-- ---- fixtures (as admin, so RLS does not get in the way of setup) ----
select pg_temp.as_admin();
select set_config('t.A', '00000000-0000-0000-0000-00000000000a', false),
       set_config('t.B', '00000000-0000-0000-0000-00000000000b', false),
       set_config('t.C', '00000000-0000-0000-0000-00000000000c', false),
       set_config('t.lon', (select id::text from public.nodes where label like 'London,%' order by id limit 1), false),
       set_config('t.par', (select id::text from public.nodes where label like 'Paris,%' order by id limit 1), false),
       set_config('t.tok', (select id::text from public.nodes where label like 'Tokyo,%' order by id limit 1), false);

select set_config('t.E', '00000000-0000-0000-0000-00000000000e', false);
-- Rerunnable: clear the letters, profiles and chats these fixed test users left behind last time.
delete from public.letters where sender_id in (current_setting('t.A')::uuid, current_setting('t.B')::uuid, current_setting('t.C')::uuid, current_setting('t.E')::uuid);
delete from public.profiles where id in (current_setting('t.A')::uuid, current_setting('t.B')::uuid, current_setting('t.C')::uuid, current_setting('t.E')::uuid);

insert into auth.users (id) values (current_setting('t.A')::uuid), (current_setting('t.B')::uuid), (current_setting('t.C')::uuid), (current_setting('t.E')::uuid)
on conflict do nothing;

insert into public.profiles (id, display_name, node_id)
values (current_setting('t.A')::uuid, 'Ann', current_setting('t.lon')::int)
on conflict (id) do nothing;

-- L1: London -> Paris, 95% of the way now. Kept by B later.
insert into public.letters (id, sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at)
values ('11111111-1111-1111-1111-111111111111', current_setting('t.A')::uuid, 'Ann',
        current_setting('t.lon')::int, current_setting('t.par')::int,
        pg_temp.leg(current_setting('t.lon')::int, current_setting('t.par')::int, now() - interval '16 hours', now() + interval '0.5 hours', 343),
        now() - interval '16 hours', now() + interval '0.5 hours');
insert into public.letter_bodies (letter_id, body) values ('11111111-1111-1111-1111-111111111111', 'Greetings from London');

-- L2: three points, 25% of the way now: exactly halfway between London and Paris.
insert into public.letters (id, sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at)
values ('22222222-2222-2222-2222-222222222222', current_setting('t.A')::uuid, 'Ann',
        current_setting('t.lon')::int, current_setting('t.tok')::int,
        jsonb_build_array(jsonb_build_object('transport', 'pigeon', 'speedKmh', 70, 'km', 1000,
          'start', now() - interval '1.5 hours', 'end', now() + interval '4.5 hours',
          'points', jsonb_build_array(
            jsonb_build_array((select lat from public.nodes where id = current_setting('t.lon')::int), (select lng from public.nodes where id = current_setting('t.lon')::int), 0),
            jsonb_build_array((select lat from public.nodes where id = current_setting('t.par')::int), (select lng from public.nodes where id = current_setting('t.par')::int), 0.5),
            jsonb_build_array((select lat from public.nodes where id = current_setting('t.tok')::int), (select lng from public.nodes where id = current_setting('t.tok')::int), 1)))),
        now() - interval '1.5 hours', now() + interval '4.5 hours');

-- L3: London -> Paris, in flight near Paris. Copied by C later, never kept.
insert into public.letters (id, sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at)
values ('33333333-3333-3333-3333-333333333333', current_setting('t.A')::uuid, 'Ann',
        current_setting('t.lon')::int, current_setting('t.par')::int,
        pg_temp.leg(current_setting('t.lon')::int, current_setting('t.par')::int, now() - interval '9.5 hours', now() + interval '0.5 hours', 343),
        now() - interval '9.5 hours', now() + interval '0.5 hours');
insert into public.letter_bodies (letter_id, body) values ('33333333-3333-3333-3333-333333333333', 'Paris is lovely');

-- ---- geometry ----
select pg_temp.check('km between London and Paris is about 343',
  (select public.km_between(l.lat, l.lng, p.lat, p.lng) between 330 and 360
     from public.nodes l, public.nodes p
    where l.id = current_setting('t.lon')::int and p.id = current_setting('t.par')::int));

select pg_temp.check('letter position interpolates to the halfway point',
  (select abs(pos.lat - (a.lat + b.lat) / 2) < 1e-6 and abs(pos.lng - (a.lng + b.lng) / 2) < 1e-6
     from public.letters l,
          public.letter_position(l, (l.legs->0->>'start')::timestamptz + interval '1.5 hours') pos,
          public.nodes a, public.nodes b
    where l.id = '22222222-2222-2222-2222-222222222222'
      and a.id = current_setting('t.lon')::int and b.id = current_setting('t.par')::int));

-- ---- sending ----
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.expect_error('a letter that takes 8 days is refused (its timing does not match its distance)',
  format($q$select public.create_letter(%s, %s, %s, now(), now() + interval '8 days', 'x', null, 0)$q$,
         current_setting('t.lon'), current_setting('t.tok'), quote_literal(pg_temp.leg(current_setting('t.lon')::int, current_setting('t.tok')::int, now(), now() + interval '8 days', 9000)::text)),
  'bad_route');
-- The seven-day rule itself is a table constraint, so it holds even if a future function forgets it.
select pg_temp.as_admin();
select pg_temp.expect_error('the table refuses a letter longer than 7 days',
  format($q$insert into public.letters (sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at)
            values (%L::uuid, 'x', %s, %s, %s::jsonb, now(), now() + interval '8 days')$q$,
         current_setting('t.A'), current_setting('t.lon'), current_setting('t.tok'),
         quote_literal(pg_temp.leg(current_setting('t.lon')::int, current_setting('t.tok')::int, now(), now() + interval '8 days', 9000)::text)),
  'within_seven_days');
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.expect_error('send with a departure time far from now is refused',
  format($q$select public.create_letter(%s, %s, %s, now() - interval '1 hour', now() + interval '1 hour', 'x', null, 0)$q$,
         current_setting('t.lon'), current_setting('t.tok'), quote_literal(pg_temp.leg(current_setting('t.lon')::int, current_setting('t.tok')::int, now(), now() + interval '1 hour', 9000)::text)),
  'bad_departure');
select pg_temp.expect_error('a letter must go somewhere else',
  format($q$select public.create_letter(%s, %s, %s, now(), now() + interval '1 hour', 'x', null, 0)$q$,
         current_setting('t.lon'), current_setting('t.lon'), quote_literal(pg_temp.leg(current_setting('t.lon')::int, current_setting('t.lon')::int, now(), now() + interval '1 hour', 0)::text)),
  'same_node');

select pg_temp.check('sender creates a valid letter',
  (select public.create_letter(current_setting('t.lon')::int, current_setting('t.tok')::int,
           pg_temp.leg_auto(current_setting('t.lon')::int, current_setting('t.tok')::int, now()),
           now(),
           (pg_temp.leg_auto(current_setting('t.lon')::int, current_setting('t.tok')::int, now()) -> 0 ->> 'end')::timestamptz,
           'Hi from A', null, 0) is not null));

-- ---- privacy: what other people can and cannot read ----
select pg_temp.as_user(current_setting('t.B'));
select pg_temp.check('list_letters shows the letter in flight, not as mine',
  (select count(*) = 1 from public.list_letters() x where x.id = '11111111-1111-1111-1111-111111111111' and x.is_mine = false));
select pg_temp.expect_error('sender_id cannot be read directly',
  'select sender_id from public.letters', 'permission denied');
select pg_temp.expect_error('stopped_by cannot be read directly',
  'select stopped_by from public.letters', 'permission denied');
select pg_temp.check('letter bodies are private until a claim',
  (select count(*) = 0 from public.letter_bodies where letter_id = '11111111-1111-1111-1111-111111111111'));
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.check('the sender can read her own letter body',
  (select count(*) = 1 and bool_and(body = 'Greetings from London') from public.letter_bodies where letter_id = '11111111-1111-1111-1111-111111111111'));
select pg_temp.as_user(current_setting('t.B'));
select pg_temp.check('a profile is only visible to its owner',
  (select count(*) = 0 from public.profiles where id = current_setting('t.A')::uuid));

-- ---- rate limit: 40 letters a day ----
select pg_temp.as_admin();
insert into public.letters (sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at)
select current_setting('t.E')::uuid, 'Spam', current_setting('t.lon')::int, current_setting('t.par')::int,
       pg_temp.leg(current_setting('t.lon')::int, current_setting('t.par')::int, now() - interval '1 hour', now() + interval '1 hour', 343),
       now() - interval '1 hour', now() + interval '1 hour'
from generate_series(1, 40);
select pg_temp.as_user(current_setting('t.E'));
select pg_temp.expect_error('a user who has sent 40 letters today is refused',
  format($q$select public.create_letter(%s, %s, %s, now(), now() + interval '1 hour', 'one more', null, 0)$q$,
         current_setting('t.lon'), current_setting('t.par'), quote_literal(pg_temp.leg(current_setting('t.lon')::int, current_setting('t.par')::int, now(), now() + interval '1 hour', 343)::text)),
  'rate_limited');
select pg_temp.as_user(current_setting('t.B'));

-- ---- claiming ----
select pg_temp.expect_error('a region the letter is not passing cannot claim it',
  format($q$select * from public.claim_letter('33333333-3333-3333-3333-333333333333', 'kept', %s)$q$, current_setting('t.tok')),
  'not_passing_region');
select pg_temp.check('keeping a passing letter returns its body',
  (select body = 'Greetings from London' from public.claim_letter('11111111-1111-1111-1111-111111111111', 'kept', current_setting('t.par')::int)));
select pg_temp.expect_error('a kept letter cannot be claimed again',
  format($q$select * from public.claim_letter('11111111-1111-1111-1111-111111111111', 'kept', %s)$q$, current_setting('t.par')),
  'already_kept');
select pg_temp.check('a copy keeps the letter travelling',
  (select body = 'Paris is lovely' from public.claim_letter('33333333-3333-3333-3333-333333333333', 'copy', current_setting('t.par')::int)));

-- C is not the sender, and was not in the claim: C's copy then a second claim is refused
select pg_temp.as_user(current_setting('t.C'));
select pg_temp.check('C copies L3 from Paris',
  (select body is not null from public.claim_letter('33333333-3333-3333-3333-333333333333', 'copy', current_setting('t.par')::int)));
select pg_temp.expect_error('the same person cannot claim the same copy twice',
  format($q$select * from public.claim_letter('33333333-3333-3333-3333-333333333333', 'copy', %s)$q$, current_setting('t.par')),
  'already_claimed');
select pg_temp.expect_error('a kept letter cannot be claimed by a stranger',
  format($q$select * from public.claim_letter('11111111-1111-1111-1111-111111111111', 'kept', %s)$q$, current_setting('t.par')),
  'already_kept');
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.expect_error('you cannot keep your own letter',
  format($q$select * from public.claim_letter('33333333-3333-3333-3333-333333333333', 'kept', %s)$q$, current_setting('t.lon')),
  'own_letter');

-- ---- replies ----
select pg_temp.as_user(current_setting('t.B'));
select pg_temp.check('B sees the inbox with the claim region',
  (select count(*) = 2 and bool_and(region_node = current_setting('t.par')::int) from public.fetch_inbox() i
    where i.letter_id in ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333')
      and i.letter_id = '11111111-1111-1111-1111-111111111111' or i.letter_id = '33333333-3333-3333-3333-333333333333'));
select pg_temp.expect_error('a reply must start from the claimed region',
  format($q$select public.send_reply('11111111-1111-1111-1111-111111111111', %s, %s, %s, now(), now() + interval '1 hour', 'late', null)$q$,
         current_setting('t.tok'), current_setting('t.lon'), quote_literal(pg_temp.leg(current_setting('t.tok')::int, current_setting('t.lon')::int, now(), now() + interval '1 hour', 9000)::text)),
  'wrong_origin');
select pg_temp.expect_error('a reply must arrive within a third of the trip',
  format($q$select public.send_reply('11111111-1111-1111-1111-111111111111', %s, %s, %s, now(), now() + interval '6 hours', 'slow', null)$q$,
         current_setting('t.par'), current_setting('t.lon'), quote_literal(pg_temp.leg(current_setting('t.par')::int, current_setting('t.lon')::int, now(), now() + interval '6 hours', 343)::text)),
  'window_exceeded');
select pg_temp.check('a reply within the window is sent',
  (select public.send_reply('11111111-1111-1111-1111-111111111111', current_setting('t.par')::int, current_setting('t.lon')::int,
            pg_temp.leg_auto(current_setting('t.par')::int, current_setting('t.lon')::int, now()),
            now(),
            (pg_temp.leg_auto(current_setting('t.par')::int, current_setting('t.lon')::int, now()) -> 0 ->> 'end')::timestamptz,
            'Thanks!', null) is not null));
-- A has not received L3 (B only copied it), so A cannot reply to it.
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.expect_error('you can only reply to letters you have received',
  format($q$select public.send_reply('33333333-3333-3333-3333-333333333333', %s, %s, %s, now(), now() + interval '1 hour', 'hi', null)$q$,
         current_setting('t.par'), current_setting('t.lon'), quote_literal(pg_temp.leg(current_setting('t.par')::int, current_setting('t.lon')::int, now(), now() + interval '1 hour', 343)::text)),
  'not_received');

-- ---- chat: only the sender and the keeper, only after a keep ----
select pg_temp.as_user(current_setting('t.B'));
select pg_temp.check('the keeper can post in chat',
  (select public.send_chat_message('11111111-1111-1111-1111-111111111111', 'Hello back') is not null));
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.check('the sender sees the keeper message as not theirs',
  (select count(*) = 1 and bool_and(not is_mine) from public.list_chat('11111111-1111-1111-1111-111111111111')));
select pg_temp.check('the sender can post in chat',
  (select public.send_chat_message('11111111-1111-1111-1111-111111111111', 'Hi!') is not null));
select pg_temp.as_user(current_setting('t.B'));
select pg_temp.check('the keeper sees both messages, with the right ownership',
  (select count(*) = 2 and count(*) filter (where is_mine) = 1 from public.list_chat('11111111-1111-1111-1111-111111111111')));
select pg_temp.as_user(current_setting('t.C'));
select pg_temp.check('a stranger cannot read the chat',
  (select count(*) = 0 from public.list_chat('11111111-1111-1111-1111-111111111111')));
select pg_temp.expect_error('a stranger cannot post in the chat',
  'select public.send_chat_message(''11111111-1111-1111-1111-111111111111'', ''intruder'')', 'not_participant');
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.expect_error('no chat before a letter is kept',
  'select public.send_chat_message(''33333333-3333-3333-3333-333333333333'', ''too early'')', 'not_participant');

-- ---- chat rate limit: 30 messages a minute ----
select pg_temp.as_user(current_setting('t.B'));
do $$
declare n int := 0;
begin
  for k in 1..60 loop
    begin
      perform public.send_chat_message('11111111-1111-1111-1111-111111111111', 'spam ' || k);
      n := n + 1;
    exception when others then
      if sqlerrm like '%rate_limited%' then exit; end if;
      raise;
    end;
  end loop;
  if n < 1 or n > 30 then raise exception 'FAILED: chat rate limit (sent %)', n; end if;
  raise notice 'ok - chat stops after a burst (sent %)', n;
end $$;

-- ---- reports and profiles ----
select pg_temp.as_user(current_setting('t.B'));
select public.report_letter('11111111-1111-1111-1111-111111111111', 'rude');
select public.report_letter('11111111-1111-1111-1111-111111111111', 'rude');
insert into public.profiles (id, display_name, node_id)
values (current_setting('t.B')::uuid, 'Bee', current_setting('t.par')::int)
on conflict (id) do update set display_name = excluded.display_name, node_id = excluded.node_id;
select pg_temp.check('a user can save their own profile',
  (select count(*) = 1 and bool_and(display_name = 'Bee') from public.profiles where id = current_setting('t.B')::uuid));

-- ---- moderation: three different reporters hide a letter from everyone but its sender ----
select pg_temp.as_user(current_setting('t.B'));
select public.report_letter('33333333-3333-3333-3333-333333333333', 'spam');
select pg_temp.as_user(current_setting('t.C'));
select public.report_letter('33333333-3333-3333-3333-333333333333', 'spam');
select pg_temp.as_user(current_setting('t.E'));
select public.report_letter('33333333-3333-3333-3333-333333333333', 'spam');
select pg_temp.as_admin();
select pg_temp.check('a letter with three reports is hidden',
  (select hidden from public.letters where id = '33333333-3333-3333-3333-333333333333'));
select pg_temp.as_user(current_setting('t.B'));
select pg_temp.check('a hidden letter is not listed to others',
  (select count(*) = 0 from public.list_letters() x where x.id = '33333333-3333-3333-3333-333333333333'));
select pg_temp.expect_error('a hidden letter cannot be claimed',
  format($q$select * from public.claim_letter('33333333-3333-3333-3333-333333333333', 'copy', %s)$q$, current_setting('t.par')),
  'unavailable');
select pg_temp.as_user(current_setting('t.A'));
select pg_temp.check('the sender still sees her hidden letter',
  (select count(*) = 1 from public.list_letters() x where x.id = '33333333-3333-3333-3333-333333333333' and x.is_mine));

-- ---- admin checks at the end ----
select pg_temp.as_admin();
select pg_temp.check('every letter respects the 7-day limit',
  (select bool_and(arrive_at - depart_at <= interval '7 days') from public.letters));
select pg_temp.check('the test left one stopped letter with a keeper',
  (select count(*) = 1 from public.letters where stopped_by = current_setting('t.B')::uuid));
select pg_temp.check('repeated reports leave one report row',
  (select count(*) = 1 from public.reports where letter_id = '11111111-1111-1111-1111-111111111111'));

select 'ALL RULE CHECKS PASSED' as result;
