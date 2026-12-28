-- 0007_shared_reports.sql — a deal's report behind a link, for someone with no account.
-- Applied via Supabase MCP apply_migration.
--
-- One row per link. `report` is the page exactly as it was shared (js/report.js
-- buildReport(): formatted text, only the parts that were ticked), never the deal.
-- `token` is the secret in the link: 122 random bits, made here, not by the browser.
--
-- Who reads what: the owner lists, makes and removes their own rows under RLS. A
-- visitor has no access to the table at all, so links cannot be listed; the one way
-- in is read_shared_report(), which answers for one exact, unexpired token.
-- Switching a link off deletes its row, and so does deleting the deal (the foreign
-- key). A link lasts 30 days: the browser may set only deal_id and report.

-- ── up ────────────────────────────────────────────────────────────────────
create table if not exists public.shared_reports (
  token      uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null default auth.uid(),
  deal_id    text        not null,
  report     jsonb       not null check (jsonb_typeof(report) = 'object' and octet_length(report::text) <= 200000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  foreign key (user_id, deal_id) references public.properties (user_id, id) on delete cascade
);
create index if not exists shared_reports_deal on public.shared_reports (user_id, deal_id);

alter table public.shared_reports enable row level security;

create policy "select own" on public.shared_reports
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "insert own" on public.shared_reports
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "delete own" on public.shared_reports
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.shared_reports from anon, authenticated;
grant select, delete on public.shared_reports to authenticated;
grant insert (deal_id, report) on public.shared_reports to authenticated;

create or replace function public.read_shared_report(link uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('report', s.report, 'until', s.expires_at)
  from public.shared_reports s where s.token = link and s.expires_at > now()
$$;
revoke execute on function public.read_shared_report(uuid) from public;
grant execute on function public.read_shared_report(uuid) to anon, authenticated;

-- ── down (documented inverse — do not auto-run in production; it ends every link)
-- drop function public.read_shared_report(uuid);
-- drop table public.shared_reports;
