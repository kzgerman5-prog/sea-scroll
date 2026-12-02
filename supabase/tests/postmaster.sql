-- Postmaster checks: nobody can take the Postmaster's name, and only the service key can send as the Postmaster.
-- Run against a LOCAL database only (see supabase/README.md).
\set ON_ERROR_STOP on
\set QUIET on

\i supabase/tests/helpers.sql

select pg_temp.as_admin();
select set_config('t.PM', '00000000-0000-0000-0000-0000000000f0', false),
       set_config('t.X', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('t.lon', (select id::text from public.nodes where label like 'London,%' order by id limit 1), false),
       set_config('t.par', (select id::text from public.nodes where label like 'Paris,%' order by id limit 1), false),
       set_config('t.tok', (select id::text from public.nodes where label like 'Tokyo,%' order by id limit 1), false);

-- Fixture accounts. The Postmaster account has the email that postmaster_send() checks for.
insert into auth.users (id, email)
values (current_setting('t.PM')::uuid, 'postmaster@sea-scroll.invalid'),
       (current_setting('t.X')::uuid, 'someone@example.com')
on conflict (id) do update set email = excluded.email;
delete from public.letters where sender_id in (current_setting('t.PM')::uuid, current_setting('t.X')::uuid);
delete from public.profiles where id = current_setting('t.X')::uuid;

-- ---- nobody can take the Postmaster's name ----
select pg_temp.expect_error('a profile cannot use the Postmaster name',
  $sql$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-0000000000f1', 'Sea Scroll Postmaster (AI)')$sql$,
  'profiles_no_postmaster_name');

select pg_temp.expect_error('a profile cannot contain postmaster in any case',
  $sql$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-0000000000f1', 'my PostMaster fan')$sql$,
  'profiles_no_postmaster_name');

-- ---- only the Postmaster account can send as the Postmaster ----
select pg_temp.expect_error('postmaster_send refuses any other sender',
  $sql$select public.postmaster_send('00000000-0000-0000-0000-0000000000f1'::uuid,
          current_setting('t.lon')::int, current_setting('t.par')::int,
          pg_temp.leg_auto(current_setting('t.lon')::int, current_setting('t.par')::int, timestamptz '2030-01-01 00:00:00+00'),
          timestamptz '2030-01-01 00:00:00+00', timestamptz '2030-01-01 01:00:00+00', 'hello')$sql$,
  'not_postmaster');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_error('signed-in users cannot call postmaster_send directly',
  $sql$select public.postmaster_send('00000000-0000-0000-0000-0000000000f0'::uuid,
          current_setting('t.lon')::int, current_setting('t.par')::int,
          pg_temp.leg_auto(current_setting('t.lon')::int, current_setting('t.par')::int, timestamptz '2030-01-01 00:00:00+00'),
          timestamptz '2030-01-01 00:00:00+00', timestamptz '2030-01-01 01:00:00+00', 'hello')$sql$,
  'permission denied');
select pg_temp.as_admin();

-- ---- a planned route is accepted, and a route to the wrong place is refused ----
select pg_temp.check('the Postmaster sends a planned letter',
  public.postmaster_send(current_setting('t.PM')::uuid,
    current_setting('t.lon')::int, current_setting('t.par')::int,
    pg_temp.leg_auto(current_setting('t.lon')::int, current_setting('t.par')::int, timestamptz '2030-01-01 00:00:00+00'),
    timestamptz '2030-01-01 00:00:00+00',
    (pg_temp.leg_auto(current_setting('t.lon')::int, current_setting('t.par')::int, timestamptz '2030-01-01 00:00:00+00')->0->>'end')::timestamptz,
    'Greetings from London') is not null);

select pg_temp.check('the letter carries the Postmaster name',
  exists(select 1 from public.letters where sender_id = current_setting('t.PM')::uuid and sender_name = 'Sea Scroll Postmaster (AI)'));

select pg_temp.expect_error('a Postmaster route must end at its destination',
  $sql$select public.postmaster_send('00000000-0000-0000-0000-0000000000f0'::uuid,
          current_setting('t.lon')::int, current_setting('t.tok')::int,
          pg_temp.leg_auto(current_setting('t.lon')::int, current_setting('t.par')::int, timestamptz '2030-01-01 00:00:00+00'),
          timestamptz '2030-01-01 00:00:00+00', timestamptz '2030-01-01 01:00:00+00', 'hello')$sql$,
  'bad_route');

-- ---- nobody can reply to a Postmaster letter ----
select pg_temp.as_admin();
select set_config('t.pmletter', (select id::text from public.letters where sender_name = 'Sea Scroll Postmaster (AI)' order by created_at desc limit 1), false);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_error('nobody can reply to a Postmaster letter',
  $sql$select public.send_reply(current_setting('t.pmletter')::uuid, 1, 1, '[]'::jsonb, now(), now(), 'hi', null)$sql$,
  'postmaster_letter');
select pg_temp.as_admin();

select 'POSTMASTER CHECKS PASSED' as result;
