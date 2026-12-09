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
