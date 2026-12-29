-- 0008_deal_files.sql — a private place for the files of each account's deals (FR-65).
-- Applied via Supabase MCP apply_migration.
--
-- One private bucket, `deal-files`. A file's path is
--   <the account's id>/<the deal's id>/<a random name>.<kind>
-- and its real name, size and kind are kept on the deal (js/dealfiles.js), so the
-- path says nothing about what the file is.
--
-- Who reads what: a signed-in account reads, adds and removes only what is under its
-- own id. Nobody else can, signed in or not: the bucket is not public, there is no
-- public address for a file, and no policy names `anon`. The browser opens a file
-- through an address that Storage signs for one hour.
-- There is no update policy on purpose: a file is never written over, moved or
-- renamed, only added and removed.
--
-- Limits, held by the database and not only by the page: 50 MB a file (what Import
-- already takes), the kinds listed, and 5 GB an account. The 5 GB keeps ordinary use in
-- bounds and does not stop someone set on passing it: files sent at once are each held
-- against what was stored before them, and an upload address signed beforehand is not
-- held against it again (.main/SECURITY.md). A policy on storage.objects cannot read
-- storage.objects itself (Postgres refuses the loop), so the total comes from
-- private.deal_files_bytes(): it answers only for the caller's own files, and lives in
-- a schema the Data API does not expose, so it is no endpoint of its own.

-- ── up ────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('deal-files', 'deal-files', false, 52428800, array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/csv',
  'text/plain',
  'image/jpeg',
  'image/png',
  'image/webp'
]);

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.deal_files_bytes() returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'deal-files' and (storage.foldername(o.name))[1] = (select auth.uid())::text
$$;
revoke execute on function private.deal_files_bytes() from public;
grant execute on function private.deal_files_bytes() to authenticated;

create policy "deal files: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'deal-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "deal files: add own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'deal-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.deal_files_bytes()) < 5368709120
  );

create policy "deal files: remove own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'deal-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── check (read-only) ─────────────────────────────────────────────────────
-- select id, public, file_size_limit, cardinality(allowed_mime_types) as kinds from storage.buckets;
-- select policyname, cmd, roles from pg_policies where schemaname = 'storage' and tablename = 'objects' order by 1;
-- select has_function_privilege('anon', 'private.deal_files_bytes()', 'execute') as anon_may, has_function_privilege('authenticated', 'private.deal_files_bytes()', 'execute') as signed_in_may;
-- Expect one private bucket, 52428800, 10 kinds; three policies (SELECT, INSERT, DELETE), each {authenticated}; false, true.

-- ── down (documented inverse — do not auto-run in production; it removes every kept file)
-- drop policy "deal files: read own" on storage.objects;
-- drop policy "deal files: add own" on storage.objects;
-- drop policy "deal files: remove own" on storage.objects;
-- drop function private.deal_files_bytes();
-- drop schema private;
-- Empty the bucket in the dashboard (Storage → deal-files → select all → Delete): rows of
-- storage.objects cannot be deleted by SQL. Then: delete from storage.buckets where id = 'deal-files';
