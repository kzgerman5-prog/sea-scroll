-- Postmaster: the labelled AI sender.
-- Its letters are written by scripts/postmaster.mjs through postmaster_send(). Only the service key can run that
-- function: nothing in the browser can call it. The Postmaster's name is shown on every letter it sends, and no
-- person can take that name.

-- ---------------------------------------------------------------- nobody can take the Postmaster's name
-- If a profile already uses a name containing "postmaster", rename it before applying this migration.
alter table public.profiles drop constraint if exists profiles_no_postmaster_name;
alter table public.profiles add constraint profiles_no_postmaster_name
  check (display_name !~* 'postmaster');

-- ---------------------------------------------------------------- send a Postmaster letter (atomic, service key only)
-- The sender must be the Postmaster account (its email is set when scripts/postmaster.mjs creates it).
-- The route goes through the same check_route() as every other letter.
create or replace function public.postmaster_send(
  p_sender uuid, p_origin int, p_dest int, p_legs jsonb, p_depart timestamptz, p_arrive timestamptz, p_body text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
begin
  if not exists (select 1 from auth.users where id = p_sender and email = 'postmaster@sea-scroll.invalid') then
    raise exception 'not_postmaster' using errcode = '42501';
  end if;
  if p_body is null or char_length(p_body) > 5000 then raise exception 'bad_body' using errcode = '22023'; end if;
  if p_origin = p_dest then raise exception 'same_node' using errcode = '22023'; end if;
  perform public.check_route(p_origin, p_dest, p_legs, p_depart, p_arrive);
  insert into public.letters (sender_id, sender_name, origin_node, dest_node, legs, depart_at, arrive_at, chain)
  values (p_sender, 'Sea Scroll Postmaster (AI)', p_origin, p_dest, p_legs, p_depart, p_arrive, 0)
  returning id into new_id;
  insert into public.letter_bodies (letter_id, body) values (new_id, p_body);
  return new_id;
end $$;

revoke all on function public.postmaster_send(uuid, int, int, jsonb, timestamptz, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.postmaster_send(uuid, int, int, jsonb, timestamptz, timestamptz, text)
  to service_role;
