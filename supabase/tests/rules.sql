-- Sea Scroll rule tests. LOCAL database only (writes fixture rows).
\set ON_ERROR_STOP on
\set QUIET on

create or replace function pg_temp.check(p_name text, p_ok boolean) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_name; end if;
  raise notice 'ok - %', p_name;
end $$;
create or replace function pg_temp.expect_error(p_name text, p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm like '%' || p_msg || '%' then raise notice 'ok - %', p_name; return; end if;
    raise exception 'FAILED: % (expected "%", got "%")', p_name, p_msg, sqlerrm;
  end;
  raise exception 'FAILED: % (expected "%", but it worked)', p_name, p_msg;
end $$;
create or replace function pg_temp.as_user(p_uid uuid, p_anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'is_anonymous', p_anon)::text, false);
  execute 'set role authenticated';
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '', false); end $$;

-- People: A in Mumbai, B in Pune (near), C in Delhi, D in New York.
truncate auth.users cascade;
truncate public.ai_jobs;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d');
select set_config('t.A', '00000000-0000-0000-0000-00000000000a', false), set_config('t.B', '00000000-0000-0000-0000-00000000000b', false),
       set_config('t.C', '00000000-0000-0000-0000-00000000000c', false), set_config('t.D', '00000000-0000-0000-0000-00000000000d', false);

-- ---------- Profiles ----------
select pg_temp.as_user(current_setting('t.A')::uuid, true);
select pg_temp.expect_error('signed-in users cannot write letters directly',
  $$insert into public.letters (sender_id, recipient_ai, body, land_lat, land_lng, land_place, arrive_at) values (auth.uid(), 'ai-001', 'x', 0, 0, 'x', now())$$,
  'permission denied');
select pg_temp.expect_error('sending needs a profile first',
  $$select public.send_letter('hello there', '[]', false, 'pigeon', null, 18.9, 72.8)$$, 'no_profile');
select pg_temp.expect_error('reserved pen names are refused',
  $$select public.save_profile('Sea Scroll Team', 'x', '', 'Mumbai, India', 19.07, 72.87)$$, 'pen_name_not_reserved');
select public.save_profile('Moonlit Otter', 'seed-a', 'hi', 'Mumbai, India', 19.0761234, 72.8775678, repeat('k', 43) || '=', 'secret-backup');
select pg_temp.check('position is rounded to about 10 km', (select lat = 19.1 and lng = 72.9 from public.profiles where id = auth.uid()));
select pg_temp.check('a guest account is marked as guest', (select is_guest from public.profiles where id = auth.uid()));
select pg_temp.check('you can read your own key backup', public.my_key_backup() = 'secret-backup');

select pg_temp.as_user(current_setting('t.B')::uuid);
select public.save_profile('Rain Fox', 'seed-b', '', 'Pune, India', 18.52, 73.86, repeat('b', 43) || '=');
select pg_temp.check('a Google account is not marked as guest', (select not is_guest from public.profiles where id = auth.uid()));
select pg_temp.expect_error('strangers cannot read your key backup', $$select key_backup from public.profiles$$, 'permission denied');
select pg_temp.check('strangers see pen name and town', (select pen_name = 'Moonlit Otter' from public.profiles where id = current_setting('t.A')::uuid));
select pg_temp.check('my_key_backup only ever returns your own', public.my_key_backup() is null);

select pg_temp.as_user(current_setting('t.C')::uuid);
select public.save_profile('Desert Owl', 'seed-c', '', 'Delhi, India', 28.6, 77.2);
select pg_temp.as_user(current_setting('t.D')::uuid);
select public.save_profile('Subway Poet', 'seed-d', '', 'New York, United States', 40.71, -74.0);

select pg_temp.as_admin();
select pg_temp.check('every new account gets two AI welcome letters', (select count(*) = 8 from public.ai_jobs where kind = 'welcome'));

-- ---------- Sending to strangers ----------
select pg_temp.as_user(current_setting('t.A')::uuid);
select pg_temp.expect_error('no links in first letters', $$select public.send_letter('add me https://x.co', '[]', false, 'pigeon', null, 18.5, 73.8)$$, 'contact_details');
select pg_temp.expect_error('no emails in first letters', $$select public.send_letter('mail me at a.b@gmail.com', '[]', false, 'pigeon', null, 18.5, 73.8)$$, 'contact_details');
select pg_temp.expect_error('no phone numbers in first letters', $$select public.send_letter('call +91 98765 43210', '[]', false, 'pigeon', null, 18.5, 73.8)$$, 'contact_details');
select pg_temp.expect_error('no social handles in first letters', $$select public.send_letter('insta: @moon', '[]', false, 'pigeon', null, 18.5, 73.8)$$, 'contact_details');
select pg_temp.check('dates are not mistaken for phone numbers', not public.has_contact_details('see you on 2026-12-09 at 10:30'));
select pg_temp.expect_error('empty letters are refused', $$select public.send_letter('  ', '[]', false, 'pigeon', null, 18.5, 73.8)$$, 'empty_letter');
select pg_temp.expect_error('photos must be in your own folder',
  $$select public.send_letter('look', jsonb_build_array(jsonb_build_object('path', current_setting('t.B') || '/abcdefgh.jpg', 'w', 10, 'h', 10)), false, 'pigeon', null, 18.5, 73.8)$$, 'bad_photos');

-- Aimed at Pune, where B lives: B (the only active person nearby) gets it.
select set_config('t.L1', (public.send_letter('hello from mumbai!', jsonb_build_array(jsonb_build_object('path', current_setting('t.A') || '/photo123.jpg', 'w', 800, 'h', 600)), false, 'pigeon', '🌸', 18.52, 73.86)) ->> 'id', false);
select pg_temp.as_admin();
select pg_temp.check('the server picks a nearby real person', (select recipient_id = current_setting('t.B')::uuid from public.letters where id = current_setting('t.L1')::uuid));
select pg_temp.check('it lands near where it was aimed', (select public.km(land_lat, land_lng, 18.52, 73.86) < 200 from public.letters where id = current_setting('t.L1')::uuid));
select pg_temp.as_user(current_setting('t.A')::uuid);
select pg_temp.expect_error('the sender cannot see who received it', $$select recipient_id from public.letters$$, 'permission denied');
select pg_temp.check('the sender sees their letter', exists (select 1 from public.letters where id = current_setting('t.L1')::uuid));

select pg_temp.as_user(current_setting('t.B')::uuid);
select pg_temp.check('the recipient cannot see it before it lands', not exists (select 1 from public.letters where id = current_setting('t.L1')::uuid));
select pg_temp.check('the recipient cannot see its photo before it lands', not public.can_see_photo(current_setting('t.A') || '/photo123.jpg'));
select pg_temp.as_admin();
update public.letters set arrive_at = now() - interval '1 second' where id = current_setting('t.L1')::uuid;
select pg_temp.as_user(current_setting('t.B')::uuid);
select pg_temp.check('after landing, the recipient sees it', exists (select 1 from public.letters where id = current_setting('t.L1')::uuid));
select pg_temp.check('after landing, the recipient can see its photo', public.can_see_photo(current_setting('t.A') || '/photo123.jpg'));
select pg_temp.as_user(current_setting('t.C')::uuid);
select pg_temp.check('nobody else can see it', not exists (select 1 from public.letters where id = current_setting('t.L1')::uuid));
select pg_temp.check('nobody else can see its photo', not public.can_see_photo(current_setting('t.A') || '/photo123.jpg'));

-- Aimed at the middle of the Pacific: nobody lives there, so an AI pen pal gets it and writes back later.
select pg_temp.as_user(current_setting('t.A')::uuid);
select set_config('t.L2', (public.send_letter('hello ocean', '[]', false, 'bottle', null, -20, -140)) ->> 'id', false);
select pg_temp.as_admin();
select pg_temp.check('with nobody nearby, an AI pen pal gets it', (select recipient_ai is not null from public.letters where id = current_setting('t.L2')::uuid));
select pg_temp.check('the AI pen pal is queued to write back', exists (select 1 from public.ai_jobs where kind = 'reply' and reply_to = current_setting('t.L2')::uuid));

-- ---------- Becoming pen pals ----------
select pg_temp.as_user(current_setting('t.B')::uuid);
select pg_temp.expect_error('letters between people must be end-to-end encrypted',
  $$select public.reply_letter(current_setting('t.L1')::uuid, 'plain reply', null, null, '[]', false, 'pigeon', null)$$, 'must_encrypt');
select set_config('t.R1', (public.reply_letter(current_setting('t.L1')::uuid, null, 'Q0lQSEVSVEVYVA==', 'bm9uY2Vub25jZW5vbmNlbm9uY2Vub25j', '[]', false, 'pigeon', null)) ->> 'thread_id', false);
select pg_temp.check('replying starts a thread', current_setting('t.R1') <> '');
select pg_temp.check('the first letter joins the thread', (select thread_id = current_setting('t.R1')::uuid from public.letters where id = current_setting('t.L1')::uuid));
select pg_temp.check('the server stores no plain text for pen pals', (select body is null and cipher is not null from public.letters where thread_id = current_setting('t.R1')::uuid and sender_id = auth.uid()));
select pg_temp.as_user(current_setting('t.C')::uuid);
select pg_temp.expect_error('outsiders cannot reply into a thread',
  $$select public.reply_letter(current_setting('t.L1')::uuid, null, 'eA==', 'eA==', '[]', false, 'pigeon', null)$$, 'not_yours');
select pg_temp.check('outsiders cannot see the thread', not exists (select 1 from public.threads where id = current_setting('t.R1')::uuid));

-- Writing back to an AI pen pal: plain text (the AI has to read it), and it is queued to answer.
select pg_temp.as_admin();
update public.letters set arrive_at = now() - interval '1 second' where id = current_setting('t.L2')::uuid;
insert into public.letters (sender_ai, recipient_id, body, land_lat, land_lng, land_place, arrive_at)
values ('ai-001', current_setting('t.A')::uuid, 'hi from lisbon', 19.1, 72.9, 'Mumbai, India', now() - interval '1 second')
returning set_config('t.AI1', id::text, false);
select pg_temp.as_user(current_setting('t.A')::uuid);
select pg_temp.expect_error('AI pen pals cannot read encrypted letters, so the app must send plain text',
  $$select public.reply_letter(current_setting('t.AI1')::uuid, null, 'eA==', 'eA==', '[]', false, 'pigeon', null)$$, 'ai_reads_plain');
select pg_temp.check('writing back to an AI pen pal works', (public.reply_letter(current_setting('t.AI1')::uuid, 'hey lisbon!', null, null, '[]', false, 'pigeon', null)) ? 'thread_id');
select pg_temp.as_admin();
select pg_temp.check('the AI pen pal is queued to answer in the thread', exists (select 1 from public.ai_jobs where kind = 'reply' and thread_id is not null and pal_id = 'ai-001'));

-- ---------- Back to the sea, reports, blocks ----------
select pg_temp.as_user(current_setting('t.D')::uuid);
select set_config('t.L3', (public.send_letter('greetings from nyc', '[]', false, 'pigeon', null, 19.0, 72.9)) ->> 'id', false);
select pg_temp.as_admin();
update public.letters set arrive_at = now() - interval '1 second' where id = current_setting('t.L3')::uuid;
select set_config('t.L3to', (select recipient_id::text from public.letters where id = current_setting('t.L3')::uuid), false);
select pg_temp.as_user(current_setting('t.L3to')::uuid);
select public.toss_letter(current_setting('t.L3')::uuid);
select pg_temp.check('a tossed letter leaves your shore', not exists (select 1 from public.letters where id = current_setting('t.L3')::uuid));
select pg_temp.as_admin();
select pg_temp.check('a tossed letter floats on to someone else',
  (select coalesce(recipient_id::text, recipient_ai) <> current_setting('t.L3to') and toss_count = 1 from public.letters where id = current_setting('t.L3')::uuid));

-- Three reports hide a letter for everyone.
insert into public.letters (sender_id, recipient_id, body, land_lat, land_lng, land_place, arrive_at)
values (current_setting('t.D')::uuid, current_setting('t.A')::uuid, 'rude letter', 19.1, 72.9, 'Mumbai, India', now() - interval '1 second')
returning set_config('t.BAD', id::text, false);
select pg_temp.as_user(current_setting('t.A')::uuid);
select public.report_letter(current_setting('t.BAD')::uuid, 'rude');
select pg_temp.check('a reported letter leaves the reporter''s shore', not exists (select 1 from public.letters where id = current_setting('t.BAD')::uuid));
select pg_temp.as_admin();
insert into public.reports (letter_id, reporter, reason) values (current_setting('t.BAD')::uuid, current_setting('t.B')::uuid, 'x'), (current_setting('t.BAD')::uuid, current_setting('t.C')::uuid, 'x');
select pg_temp.as_user(current_setting('t.A')::uuid);
select public.report_letter(current_setting('t.BAD')::uuid, 'again');
select pg_temp.as_admin();
select pg_temp.check('three reports hide a letter', (select hidden from public.letters where id = current_setting('t.BAD')::uuid));

-- B blocks A: A's letters never reach B again, and A cannot write into their thread.
select pg_temp.as_user(current_setting('t.B')::uuid);
select public.block_user(current_setting('t.A')::uuid);
select pg_temp.as_user(current_setting('t.A')::uuid);
select set_config('t.L4', (public.send_letter('hello again pune', '[]', false, 'pigeon', null, 18.52, 73.86)) ->> 'id', false);
select pg_temp.as_admin();
select pg_temp.check('blocked people are never picked', (select recipient_id is distinct from current_setting('t.B')::uuid from public.letters where id = current_setting('t.L4')::uuid));
insert into public.letters (sender_id, recipient_id, thread_id, cipher, nonce, land_lat, land_lng, land_place, arrive_at)
values (current_setting('t.B')::uuid, current_setting('t.A')::uuid, current_setting('t.R1')::uuid, 'eA==', 'eA==', 19.1, 72.9, 'Mumbai, India', now() - interval '1 second')
returning set_config('t.FROMB', id::text, false);
select pg_temp.as_user(current_setting('t.A')::uuid);
select pg_temp.expect_error('you cannot write to someone who blocked you',
  $$select public.reply_letter(current_setting('t.FROMB')::uuid, null, 'eA==', 'eA==', '[]', false, 'pigeon', null)$$, 'cannot_reach');

-- ---------- Rate limit ----------
select pg_temp.as_user(current_setting('t.C')::uuid);
do $$ begin for i in 1..30 loop perform public.send_letter('letter number ' || i, '[]', false, 'pigeon', null, 10, 10); end loop; end $$;
select pg_temp.expect_error('at most 30 first letters a day', $$select public.send_letter('one too many', '[]', false, 'pigeon', null, 10, 10)$$, 'too_many_letters');


-- ---------- AI pen pal writer ----------
select pg_temp.as_user(current_setting('t.A')::uuid);
select pg_temp.expect_error('app users cannot take AI jobs', $$select * from public.claim_ai_jobs(5)$$, 'permission denied');
select pg_temp.expect_error('app users cannot deliver AI letters', $$select public.ai_deliver(1, 'fake')$$, 'permission denied');
select pg_temp.as_admin();
update public.ai_jobs set due_at = now() - interval '1 second' where done_at is null;
create temp table first_claim as select job_id from public.claim_ai_jobs(25);
create temp table second_claim as select job_id from public.claim_ai_jobs(25);
select pg_temp.check('due jobs are handed out once',
  (select count(*) from first_claim) > 0 and not exists (select 1 from first_claim f join second_claim s using (job_id)));
select set_config('t.JOB', (select id::text from public.ai_jobs where kind = 'reply' and user_id = current_setting('t.A')::uuid and done_at is null and thread_id is null order by id limit 1), false);
select pg_temp.check('an AI letter is delivered', public.ai_deliver(current_setting('t.JOB')::bigint, 'hey!! thanks for the letter') is not null);
select pg_temp.check('the AI reply starts a thread with the pal',
  (select thread_id is not null and sender_ai is not null from public.letters where body = 'hey!! thanks for the letter'));
select pg_temp.check('a job is never delivered twice', public.ai_deliver(current_setting('t.JOB')::bigint, 'again') is null);

-- ---------- Leaving ----------
select pg_temp.as_user(current_setting('t.C')::uuid);
select public.delete_my_data();
select pg_temp.as_admin();
select pg_temp.check('deleting your data removes your profile and letters',
  not exists (select 1 from public.profiles where id = current_setting('t.C')::uuid) and not exists (select 1 from public.letters where sender_id = current_setting('t.C')::uuid));

select 'ALL CHECKS PASSED' as result;
