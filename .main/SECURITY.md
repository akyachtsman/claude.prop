# Security — Property Analytics

## Data and keys
- Destructive commands, data resets, migrations and deploys need the user's explicit approval.
- Local-first: property data lives in the browser (`localStorage`, key `propanalytics.v1`) or,
  signed in, in per-user cloud rows under RLS.
- Signing out takes the account's deals off the device (`forgetAccounts()` in `js/store.js`); a fetch or save still on
  its way cannot put them back. Deals saved without an account (`propanalytics.v1`) stay.
- No service-role or secret key ever ships in client code: only the public URL + publishable key
  (`js/config.js`).
- On public Pages the sign-in wall is a UI curtain, not file security; the real protection is
  per-user RLS on the data.
- Export/import is user-initiated JSON; import validates shape + schema version and never silently
  wipes existing data.

## Accounts
- New accounts are closed for now (user's decision card, 2026-12-28): Supabase → Authentication → Sign In / Providers,
  *Allow new users to sign up* off, and `SIGN_UPS_OPEN = false` (`js/config.js`), which hides **Create an account**. To
  reopen, change both together.
- A password is at least 12 characters: the same number in the Email provider's settings and `MIN_PASSWORD`
  (`js/account.js`).
- Both Supabase settings are the user's to change. S77 fails if Supabase and `SIGN_UPS_OPEN` disagree.

## The one outbound integration
- The `import-listing` Edge Function (server side, so no secret in the browser) fetches only known
  provider hosts from an id parsed out of a recognized listing URL, never an arbitrary URL. It asks the sign-in service
  who the caller is (`signed-in.mjs`) and answers a signed-in person only; `verify_jwt` alone also lets the public key
  through. Everything else is computed client-side.
- Listing text and links in `public.prospects` were written by other people: shown through
  `textContent`, linked only when `safeImageUrl()` finds a web address, and loaded as one quoted JSON
  value (`.github/scripts/prospects-sql.mjs`).
- Deploying it stays behind the `ask` gate (`mcp__Supabase__deploy_edge_function` in
  `.claude/settings.json`).

## Documents (`#/properties` → Import listing or rent roll, FR-57)
- A rent roll or offering memorandum is read on the device; S74 fails on any request to another site. The file itself is
  sent only to the account's own private files (below), on the review's button, while **Keep … with this property** is ticked.
- The step after a listing (FR-59) never fetches the listing's file: it links to the listing for the person to open. S87 fails on a request there.
- A file is untrusted: its text is shown through `textContent`, pdf.js runs with `isEvalSupported` and XFA off and
  no page is drawn, and a workbook that unpacks past 60 MB is refused.
- They are other people's: tests use invented ones only (`tests/fixtures/`).

## Files kept with a deal (FR-65; migration `0008_deal_files`)
- The private bucket `deal-files`, one folder per account id. Three policies on `storage.objects`, all `authenticated`: read,
  add and remove one's own. No update policy, nothing for `anon`, no public address: a file opens at an address signed for an hour,
  and whoever is given that address can open it until then.
- The storage holds the limits itself: 50 MB a file, the kinds listed, 5 GB an account (`private.deal_files_bytes()`, because a
  policy on `storage.objects` cannot read that table; the `private` schema is not exposed by the Data API). `js/dealfiles.js`
  `TYPES` and `MOST_MB` must match the migration; a unit test compares them.
- The 5 GB keeps ordinary use in bounds; it does not stop a signed-in account set on passing it. Files sent at once are each held
  against what was stored before them, and an upload address signed beforehand (`createSignedUploadUrl`, which the app never uses) is
  not held against it again. Close that before opening sign-ups to strangers.
- A file added and then undone stays in the account, so that Redo can bring it back; it goes when the deal is deleted permanently.
- A file sent for a save that failed is taken back at once or, if the account cannot be asked then, after the next upload that works or when the connection comes back (`sweep()`). If the page is closed before that, it stays,
  out of anyone else's reach: until the deal is deleted permanently, or for good when Import never got to save that deal.
- A file is judged by its own first bytes; its name only chooses between kinds that start alike, and text is kept only as plain text or CSV, whatever is in it. So nothing kept can run as a page.
- An uploaded photo, in Photos or in the Deal log, is redrawn as a JPG first, which leaves out where it was taken.
- Taking a file off a deal deletes it for good at Save, after the question its × asks, and so does deleting the deal permanently. Undo never
  brings one back. One taken off is deleted only after the deal without it has reached the account (`settleFiles()`). Deleting a deal permanently takes its files first, since no page can reach them after; if the deal then cannot be deleted, the app says its files are gone. A backup holds the files' names, not the files;
  loading one leaves the files added since in the account, named by no deal, until that deal is deleted permanently.
- A report's link never carries a kept photo or its path (`forLink()`).

## What the page may run and reach
- `index.html` states it in a Content-Security-Policy `<meta>`: scripts and styles from this site only, no inline
  ones, and requests only to the services named there. A new outside service, or another Supabase project in
  `js/config.js`, needs its address added in the same change, or the browser refuses it. Pictures may come from
  any site: a deal's photos are links the person pastes.

## What the map sends (`#/map`, FR-52; the owner's go-ahead, 2026-12-28)
- Nothing until **Find … on the map** is pressed, which says what goes where. Then each street
  address, alone and once, to the US Census Bureau's address finder (`js/geocode.js`); the answers are
  kept in the account's settings as `places`.
- The finder answers a browser only as a script, so it runs in an `<iframe sandbox="allow-scripts">` on a
  page of its own (`js/geocode-frame.html`), which alone may run that script: an opaque origin with no reach
  into the page, its storage or the session. Each match it posts back, a spot and its address as text, is checked and only ever shown as text. Never add `allow-same-origin` to it.
- Map pictures load from `tile.openstreetmap.org`, which sees the area viewed and the site's address, once
  something is on the map. Its credit stays visible (their tile policy).

## What Around this address sends (Deal checks, FR-62; the user's go-ahead, 2026-12-28)
- Nothing until **Look up this address** is pressed, which says what goes where. Then the deal's street address goes to
  the Census Bureau's address finder (a hyphenated number whole, then its first part), and the spot it gives back, alone, to
  `hazards.fema.gov` (flood zone) and `tigerweb.geo.census.gov` (people), without a referrer or a sign-in.
- Those two answer a browser with plain JSON and no key (checked 2026-12-28), so no script of theirs runs. Their
  answers, and the income's below, are checked in `js/around.js` and `js/income.js`, and only a zone, its kind,
  three counts, three average incomes and their survey year are kept,
  with the address the finder matched: the one asked for word for word, or the one the person pressed.
- Household income is at `api.census.gov`, which refuses a request without a key since 2026-05-12. Each person pastes
  their own free key once (the user's decision card, 2026-12-28). It is kept in the account's settings as `censusKey`,
  under the same row rules as the deals, and sent only there, in the address of a request that names the counties
  around the spot and nothing about the deal. It is never committed, and is in no backup, deal or report.

## Report links (`#/shared/<token>`, FR-56; the user's decision card, 2026-12-28)
- `public.shared_reports` (migration `0007_shared_reports`) holds the report as text, never the deal: only the ticked
  parts leave the browser. `token` is its secret column; only the owner's own rows are readable, and `anon` has no
  grant on the table, so links cannot be listed.
- `read_shared_report(uuid)` is the one way in: `SECURITY DEFINER`, one exact unexpired token, callable by `anon` and
  `authenticated` on purpose (advisor lints 0028 and 0029 name it: accepted). A visitor's guesses are not rate-limited;
  122 random bits are the protection.
- The browser may set only `deal_id` and `report`: the token and the 30 days are the database's. Switching off, or
  deleting the deal, deletes the row. After the 30 days the link opens nothing, but its row stays until the person
  removes it in the Share a link dialog, which lists ended links too. Someone who saved or printed the page keeps their copy.
- What comes back is rebuilt by `readReport()` (text only, a photo only at a web address) before it is drawn, since
  any account can write any row of its own.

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
  Migration `0007_shared_reports` (version `20261228201326`) on 2026-12-28: RLS on, own-row policies, `anon` nothing on
  the table, `authenticated` `SELECT`, `DELETE` and `INSERT` of `deal_id` and `report` only, default grants as before;
  the advisor names only the two accepted lints. Its behavior (another user, a visitor, a wrong, expired or
  switched-off token, a deleted deal) was proven on a scratch Postgres 16, not on the live database.
  Migration `0008_deal_files` (version `20261229021433`, the user's decision card) on 2026-12-29: one private bucket, 52428800
  bytes, 10 kinds; three policies (read, add, remove), each `authenticated` only and on the account's own folder; `anon` can
  neither use the `private` schema nor run its function; the advisor names only the two lints accepted before. Its behavior
  (another account, a visitor, another folder, a rename, the 5 GB limit) was proven on a scratch Postgres 16.
- S77 asks the real database, signed out, after every deploy (`qa-live`): the three tables refuse, an unknown link gets
  nothing, the importer turns the visitor away. It only reads. What one signed-in account sees of another's is `supabase/checks/shared_reports_access.sql`,
  run by hand through `execute_sql` with the user's approval: 21 checks on a made-up deal, always undone (19 of 19 passed on the live database, 2026-12-28, before the last two were added). Run it after a
  change to a policy, a grant or `read_shared_report()`.
- The deep review (`.github/scripts/deep-review/README.md`) is the only holder of an Actions secret of its own,
  `RULES_TEST_API_KEY`: started by hand from `main`, never by a pull request,
  and its reports are sealed. As with any repository secret, whoever may push a branch here could use it; a fork cannot.
- The password-reset email round-trip: manual. The user sets Auth Site URL + Redirect URLs to the
  Pages URL and `http://localhost:8099`.
