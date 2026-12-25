-- 0005_prospects.sql — listings found on the market, before they become deals.
-- Applied via Supabase MCP apply_migration.
--
-- One row per property on the market, whichever sites list it: `id` is the
-- address key js/prospects.js prospectKey() builds, so the same address seen on
-- two sites, or again next week, updates one row. `links` holds one entry per
-- site: [{ source, listingId, url, price, capRate }].
--
-- Only what a listing says is stored; the loan coverage on the Targets screen is
-- worked out in the browser (.main/CODING.md). A row the user adds to their
-- properties keeps the new deal's id in `property_id`.
--
-- Protection matches public.properties: RLS on, own rows only. anon gets nothing.

-- ── up ────────────────────────────────────────────────────────────────────
create table if not exists public.prospects (
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id            text        not null,
  name          text        not null,
  address       text,
  city          text,
  state         text,
  zip           text,
  property_type text,
  price         numeric     check (price >= 0),
  size_sf       numeric     check (size_sf >= 0),
  cap_rate      numeric     check (cap_rate >= 0 and cap_rate < 1),   -- a ratio: 0.0812 = 8.12%
  year_built    integer,
  broker        text,
  note          text,
  links         jsonb       not null default '[]'::jsonb,
  status        text        not null default 'new' check (status in ('new', 'kept', 'dismissed', 'added')),
  property_id   text,
  first_seen    date        not null default current_date,
  last_seen     date        not null default current_date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.prospects enable row level security;

create policy "select own" on public.prospects
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "insert own" on public.prospects
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "update own" on public.prospects
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own" on public.prospects
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.prospects from anon;
grant select, insert, update, delete on public.prospects to authenticated;

-- ── down (documented inverse — do not auto-run in production; it drops the rows)
-- drop table public.prospects;
