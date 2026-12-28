-- 0006_prospects_history.sql — keep the prices a listing had before.
-- Applied via Supabase MCP apply_migration.
--
-- `history` holds one entry per price the property was seen at, oldest first, and
-- one when it is seen again after three weeks or more: [{ on, price, back? }], `back`
-- the day it had last been seen. The weekly load (.github/scripts/prospects-sql.mjs)
-- adds them. Each listing starts from the price it has now, on the day it was
-- first seen. Row security and grants are the table's own (0005) and do not change.

-- ── up ────────────────────────────────────────────────────────────────────
alter table public.prospects add column if not exists history jsonb not null default '[]'::jsonb;

update public.prospects
  set history = jsonb_build_array(jsonb_build_object('on', first_seen, 'price', price))
  where price is not null and history = '[]'::jsonb;

-- ── down (documented inverse — do not auto-run in production; it drops the earlier prices)
-- alter table public.prospects drop column history;
