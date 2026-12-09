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
