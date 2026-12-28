# Security — Property Analytics

## Data and keys
- Destructive commands, data resets, migrations and deploys need the user's explicit approval.
- Local-first: property data lives in the browser (`localStorage`, key `propanalytics.v1`) or,
  signed in, in per-user cloud rows under RLS.
- No service-role or secret key ever ships in client code: only the public URL + publishable key
  (`js/config.js`).
- On public Pages the sign-in wall is a UI curtain, not file security; the real protection is
  per-user RLS on the data.
- Export/import is user-initiated JSON; import validates shape + schema version and never silently
  wipes existing data.

## The one outbound integration
- The `import-listing` Edge Function (server side, so no secret in the browser) fetches only known
  provider hosts from an id parsed out of a recognized listing URL, never an arbitrary URL, and is
  `verify_jwt` gated. Everything else is computed client-side.
- Listing text and links in `public.prospects` were written by other people: shown through
  `textContent`, linked only when `safeImageUrl()` finds a web address, and loaded as one quoted JSON
  value (`.github/scripts/prospects-sql.mjs`).
- Deploying it stays behind the `ask` gate (`mcp__Supabase__deploy_edge_function` in
  `.claude/settings.json`).

## Documents (`#/properties` → Import, FR-57)
- A rent roll or offering memorandum is read on the device and sent nowhere; S74 fails on any request to another site.
  The file itself is not kept, only the figures the person ticks.
- A file is untrusted: its text is shown through `textContent`, pdf.js runs with `isEvalSupported` and XFA off and
  no page is drawn, and a workbook that unpacks past 60 MB is refused.
- They are other people's: tests use invented ones only (`tests/fixtures/`).

## What the map sends (`#/map`, FR-52; the owner's go-ahead, 2026-12-28)
- Nothing until **Find … on the map** is pressed, which says what goes where. Then each street
  address, alone and once, to the US Census Bureau's address finder (`js/geocode.js`); the answers are
  kept in the account's settings as `places`.
- The finder answers a browser only as a script, so it runs in an `<iframe sandbox="allow-scripts">`: an
  opaque origin with no reach into the page, its storage or the session. The two numbers it posts back are
  checked. Never add `allow-same-origin` to it.
- Map pictures load from `tile.openstreetmap.org`, which sees the area viewed and the site's address, once
  something is on the map. Its credit stays visible (their tile policy).

## Supabase Defaults (`data.md`; project `yucnxlimmrgzbqtdizle`, Postgres 17.6)
1. **Default grants.** Migration `0004_revoke_default_table_privileges` revokes `TRUNCATE`,
   `REFERENCES`, `TRIGGER` and `MAINTAIN` from `anon` / `authenticated` on every `public` table
   and in `postgres`'s default privileges (version `20261029231356`). `authenticated` keeps
   `SELECT` / `INSERT` / `UPDATE` / `DELETE`. Accepted residual: `supabase_admin`'s defaults
   ([PROJECT.md](PROJECT.md)). Re-run both check queries after any new table.
2. **pg_net:** N/A, not installed (nor `pg_cron` or `pg_graphql`). If it is ever enabled, record
   `net.http_request_queue`'s unrevocable `PUBLIC` grant here with the three rules: never expose
   `net`, `extensions`, `cron` or `vault` through the Data API; never enable `pg_graphql` without
   re-running this audit; never write a function in an exposed schema that reads `net.*`.
3. **Leaked-password protection:** applies (email + password). The organization is on the Pro
   plan, so it is not an accepted risk. It is on (*Prevent use of leaked passwords*, Email
   provider's Auth settings); the security advisor shows no `auth_leaked_password_protection`.

## Verified outside CI
- RLS isolation and authenticated-role upsert: proven at the DB via the Supabase MCP
  (impersonated, rolled back). `public.prospects` (migration `0005_prospects`) on 2026-12-25: another
  signed-in user reads 0 rows, updates 0 and cannot insert for someone else; signed out is refused.
  Both default-grant checks were re-run after it: `anon` has nothing.
  Migration `0006_prospects_history` (version `20261228071212`, one column) on 2026-12-28: every other
  field of all 103 rows unchanged (same fingerprint before and after), grants, policies and both
  default-grant checks as before, security advisor clear.
- The password-reset email round-trip: manual. The user sets Auth Site URL + Redirect URLs to the
  Pages URL and `http://localhost:8099`.
