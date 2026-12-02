-- Replies to Postmaster letters are refused. Nobody reads them, so a reply would go nowhere.
-- This replaces send_reply() from 0001 with the same checks plus one new one, placed first.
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
  select * into orig from public.letters where id = p_in_reply_to;
  if not found then raise exception 'not_received' using errcode = 'P0002'; end if;
  if exists (select 1 from auth.users where id = orig.sender_id and email = 'postmaster@sea-scroll.invalid') then
    raise exception 'postmaster_letter' using errcode = '42501';
  end if;
  select * into inb from public.inbox where user_id = auth.uid() and letter_id = p_in_reply_to;
  if not found then raise exception 'not_received' using errcode = 'P0002'; end if;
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
