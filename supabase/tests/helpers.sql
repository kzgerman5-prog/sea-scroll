-- Shared test helpers (session-local, in pg_temp). Loaded by every test file with \i.
create or replace function pg_temp.check(p_name text, p_ok boolean) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_name; end if;
  raise notice 'ok - %', p_name;
end $$;

create or replace function pg_temp.expect_error(p_name text, p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm like '%' || p_msg || '%' then
      raise notice 'ok - %', p_name;
      return;
    end if;
    raise exception 'FAILED: % (expected "%", got "%")', p_name, p_msg, sqlerrm;
  end;
  raise exception 'FAILED: % (expected "%", but it succeeded)', p_name, p_msg;
end $$;

create or replace function pg_temp.as_user(p_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid)::text, false);
  execute 'set role authenticated';
end $$;

create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', false);
end $$;

create or replace function pg_temp.leg(p_from int, p_to int, p_start timestamptz, p_end timestamptz, p_km double precision)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'transport', 'pigeon', 'speedKmh', 70, 'km', p_km, 'start', p_start, 'end', p_end,
    'points', jsonb_build_array(
      jsonb_build_array((select lat from public.nodes where id = p_from), (select lng from public.nodes where id = p_from), 0),
      jsonb_build_array((select lat from public.nodes where id = p_to), (select lng from public.nodes where id = p_to), 1)
    )));
$$;

-- A route between two places at the planner's speed (70 km/h), with its distance and timing consistent.
create or replace function pg_temp.leg_auto(p_from int, p_to int, p_start timestamptz) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'transport', 'pigeon', 'speedKmh', 70,
    'km', public.km_between(f.lat, f.lng, t.lat, t.lng),
    'start', p_start,
    'end', p_start + make_interval(secs => public.km_between(f.lat, f.lng, t.lat, t.lng) / 70 * 3600),
    'points', jsonb_build_array(jsonb_build_array(f.lat, f.lng, 0), jsonb_build_array(t.lat, t.lng, 1))))
  from public.nodes f, public.nodes t
  where f.id = p_from and t.id = p_to;
$$;
