# CLAUDE.md — Property Analytics

## Imported Directives
https://raw.githubusercontent.com/akyachtsman/claude.directives/main/directives/global.md
https://raw.githubusercontent.com/akyachtsman/claude.directives/main/directives/design.md
https://raw.githubusercontent.com/akyachtsman/claude.directives/main/directives/test.md
https://raw.githubusercontent.com/akyachtsman/claude.directives/main/directives/data.md
https://raw.githubusercontent.com/akyachtsman/claude.directives/main/directives/git.md

---

## Project Overview
- **Project name:** Property Analytics
- **Live URL:** https://akyachtsman.github.io/claude.prop/
- **Stack:** Static tier — plain HTML + CSS + vanilla JS on GitHub Pages (branch-source, no build). [Add backend/data details if the project needs them]
- **Branch policy:** Develop on a `claude/<name>` feature branch; PRs target `main`

## Design
**There is one house style, and it binds every project** (owner rulings,
2026-10-19, `directives/design.md`): the house components, words, icons and
patterns apply here. This project moved onto it with `/design-intake` step 1c
(claude.directives #470), finished 2026-11-04 (step 1 #132; step 2 from #140;
step 3 deleted `styles/legacy.css` and `DESIGN-GAPS.md`);
`.claude/directive-sync.json` → `"house_style": true`.
**Owner palette ruling (2026-10-25):** this project keeps its own colours and
fonts, "Banker Navy" (established & owner-approved 2026-07-14 — see
`specs/property-dashboard/design.md`). Only the components, words, icons and
patterns become the house ones, so `/design-intake` 1b applies: token values are
the project's, token names are the house's. The stylesheets, loaded in this order:
- `styles/tokens.css` — every house token name with a Banker Navy value, plus the
  project's own tokens (navy structure, verdicts, chart series, `--gen-shade`).
- `styles/components.css` — the HOUSE file, verbatim. **Never edit it**:
  `/refresh-repo` keeps it current and compares it exactly.
- `styles/components.js` — the house shared page script (`House.*`), verbatim and
  required on a marked project since claude.directives #471/#472 (installed at the
  2026-10-25 refresh to `7e99c1a`). **Never edit it.** `index.html` loads it
  (`<script src="styles/components.js" defer>`, before `js/app.js`) since step 2's
  first PR (2026-10-27), which moved the Archive rows' Delete permanently onto
  `House.confirm`; a screen's code reads it as `window.House`.
- `styles/project.css` — this project's own styles, loaded last; it never
  restyles a house component. Part 1 is the page base, the top bar, the offline
  banner and the dashboard, with the dashboard's own compact components
  (`.dash-page`, `.dash-grid`, `.dash-card`, `.dash-field`, `.dash-input`,
  `.dash-table-wrap`; until step 3 they were `styles/legacy.css`'s `legacy-`
  classes). It keeps one piece of the old hold-back: `.dash-page, .topbar
  { overflow-wrap: normal }`, because the house base's `anywhere` lets the
  dashboard's grid tracks shrink below their longest word and wrap every label
  (measured at step 3: without it the 1440×900 dashboard grew to 906px tall and
  failed S11; with it every screen matched pixel for pixel, the methodology
  notes' headings aside, which now take the house `h3`). Part 2 is the layout of
  the screens on the house components: Compare and Archive's compact,
  pinned-column metric tables, best/worst fills and include picker; the
  Properties toolbar and cards; the dialogs' widths, field grid, Photos grid and
  photo viewer; the sign-in wall. `js/app.js` `router()` gives `#view` the house
  `page` class on those routes (`HOUSE_ROUTES`) and on the sign-in wall, and
  `dash-page` on the dashboard.
- **The dashboard stays on one screen (2026-11-04).** On a laptop (a fine
  pointer) the dashboard keeps its compact cards, 26px fields and small buttons
  (Details, Photos, the lock, Undo and Redo) instead of the house `.card`
  padding, 48px `.input` and 44px `.btn`, so all 15 KPIs, the deal strip and
  every card fit one 1440×900 screen (S11). On a touch screen they are 44px, as
  the house requires. That was the recommended option on the owner's decision
  card (2026-11-03, "Keep one screen, house parts"), built on 2026-11-04 after the
  owner asked what the hold-up was; picking "Full house look" reopens it. The
  rest is the house's: the words and icons, the verdict pills (`.pill`), the
  dialogs, the toasts, Rename for the deal's name (§3 pencil, §10) and the brief
  "Saved" beside a committed cell (§12).
- **Photos are links, not uploaded files (2026-11-04).** The Photos dialog keeps
  its "Add photo links" box instead of design.md §13's upload box, because a real
  upload needs a Supabase storage bucket on the live project. That was put to the
  owner on a decision card (2026-11-03) with this as the recommended option, and
  built on 2026-11-04 after the owner asked what the hold-up was; picking "Real
  file upload" on the card reopens it as a gap. Everything else about Photos is
  the house dialog (§10): Cancel and Save, × (Remove) on each photo before Save,
  and a read-only photo viewer above it.
- **Owner ruling (2026-10-27): the Archive page stays.** Archived deals keep their own
  `#/archive` page, laid out like the Compare table (every metric, sorting, best/worst),
  instead of design.md §7's Archived (N) pop-over, which shows only a name and Restore
  and would hide the metrics the owner relies on (§1.6). It is an owner exception to §7,
  not a gap; everything else on the page (Restore, Delete permanently, the shared
  confirmation, the toasts) follows the house pattern.
- **Reference page:** `index.html` (the Banker Navy look on the house components).

## Application Architecture
- [main source file/folder] — [brief description]

## Required Commands
| Purpose | Command |
|---|---|
| Validate HTML | `npm_config_legacy_peer_deps=true npx html-validate index.html` |
| Validate workflow YAML | `python3 -c "import yaml, sys; yaml.safe_load(open('.github/workflows/qa.yml'))"` |

`npx html-validate` is a local command only: CI never runs it. DIR9 reported (2026-10-15)
that on a fresh machine it can crash in npm 10's peer resolution
(`Cannot read properties of null (reading 'edgesOut')`, from vitest 5.0.5); the fix is
`npm_config_legacy_peer_deps=true`, which the command above now carries (taken from
`templates/CLAUDE-template.md` at `bde28c9`). **Not reproduced here:** it exited 0 with and
without the variable on 2026-10-15, twice, though this container may be resolving a cached
copy; the variable is harmless where the crash does not occur.

## Application Architecture
Single-page app, plain HTML/CSS/JS ES modules, no build (static tier).
- `index.html` — app shell: top bar (brand + property switcher/verdict pills on
  the dashboard, the view title on Compare/Archive + static nav: Properties · Backup ·
  Load backup · account) and `<main id="view">`; loads `js/app.js`. JSON export/import
  is labelled **Backup**/**Load backup**, so "Restore" means only bringing an
  archived deal back (design.md §2) and only "Import a listing" reads as an import.
- `js/views/list.js` — the Properties page (house style since 2026-11-03): the house
  toolbar (design.md §16: a `type=search` box that filters cards by name or type as
  you type, Compare `#nav-compare`, Archived (N) `#nav-archive` (hidden at 0), Import
  a listing, then `+ Add property` `.toolbar-add` at the right) over a `.grid` of
  house `.card`s (the title is the `.card-open` button stretched over the card; the
  archive-box icon top-right). The search survives a trip to Compare/Archive and
  back. The toolbar is not shown on the dashboard or the compare/archive
  drill-downs: those return via their own "← Properties" link, which keeps
  back-navigation strictly unwindable — proven by the project's own **NAV
  back-flow** scenario, not by the generic `app.spec.js` NAV invariant, which SKIPS
  here.
- `js/model.js` — **pure calc engine** (the fidelity core): `compute(property)`
  → all 12 KPIs + 5-year pro-forma. Mirrors `specs/property-dashboard/workbook-model.md`
  with the two owner-approved corrections. No DOM/storage — unit-testable.
- `js/store.js` — persistence repository behind a stable interface
  (list/get/save/remove/export/import); v1 = localStorage, Supabase-swappable later.
- `js/format.js` — number/date/rate formatting (editorial rules).
- `js/dom.js` — `el()`/`render()`/`toast()` DOM builder (all text via `textContent`).
- `js/notes.js` — workbook methodology text (verbatim).
- `js/mathinput.js` — pure Excel-style arithmetic evaluator for numeric fields (`evalMath`/`commitNumericInput`).
- `js/media.js` — pure photo-gallery helpers (`safeImageUrl`/`parsePhotoUrls`/`normalizeMedia`); `prop.media.photos` is a `string[]` of validated http(s) image URLs.
- `supabase/functions/import-listing/` — Edge Function: takes a listing URL, fetches the provider API **server-side** (browsers can't, cross-origin), normalizes to a property, returns `{ property }`. Only known provider hosts are fetched (Crexi now), from an id parsed out of the URL — never an arbitrary URL (no SSRF). `js/supabase.js` `importListing(url)` calls it; the client saves the result through the normal RLS store.
- `js/importparse.js` — pure import helpers: `classifyImportInput(text)` (url / html / empty / unknown) and `parseLoopNetHtml(text)`. The single Import box takes **either** a Crexi URL (→ the Edge Function) **or** pasted LoopNet page source (→ parsed in-browser from the listing's own JSON-LD, since LoopNet's Akamai wall blocks any server fetch). Unit-tested with a fixture in `tests/importparse.test.mjs`.
- `js/sample.js` — the sample deal + `EXPECTED` fixture (drives the fidelity test).
- `js/property.js` — pure record shape: `newProperty()` (the one blank-property
  template, used by `+ Add property` and the LoopNet import), `normalizeLoans()`
  (the Loan 2 backfill), `isActive`/`isArchived`. The Edge Function keeps its own
  copy of the shape (Deno, server side), kept in step by hand. Unit-tested in
  `tests/property.test.mjs`.
- `js/views/{dashboard,list,compare,archive}.js` — the views; `js/app.js` is the
  hash router (`#/`, `#/p/:id`, `#/compare`, `#/archive`) + shared state.
- `js/views/archive.js` — the Archive view: archived deals (`prop.archived === true`)
  rendered as rows in the **exact** Compare "Table" layout (reuses `METRICS`,
  `bestWorst`, `metricCells`, `prospect`, `metricsCache` and the sort helpers
  exported from `compare.js`), plus a per-row
  Restore/Delete actions in the sticky-left column. Archiving hides a deal from the
  Properties list, Compare, and the dashboard switcher without deleting it; it lives
  here until restored. Reached from the Properties toolbar's **Archived (N)** button;
  a card is archived by its archive-box icon, confirmed in `House.confirm`
  ("Archive *name*?"), toast "*Name* archived." (design.md §7).
  The `archived` flag is the only state; fixtures omit it (falsy = active), so S5 is
  unaffected.
- Spec: `specs/property-dashboard/` (spec, plan, tasks, workbook-model, research).

## Project-Specific Security Constraints
- Local-first: property data lives in the browser (`localStorage`, key
  `propanalytics.v1`) or, signed in, per-user cloud rows under RLS. No
  service-role/secret key ever ships in client code (only the public URL +
  publishable key, `js/config.js`).
- The one outbound integration is the **`import-listing` Edge Function** (server
  side, so no secret in the browser): it fetches only known provider hosts from
  an id parsed out of a recognized listing URL — never an arbitrary URL — and is
  `verify_jwt` gated. Everything else is still computed client-side.
- Export/import is user-initiated JSON; import validates shape + schema version
  and never silently wipes existing data.
- **Supabase Defaults** (`data.md`, audited 2026-10-29 against `yucnxlimmrgzbqtdizle`,
  Postgres 17.6):
  1. *Default grants* — migration `0004_revoke_default_table_privileges` revokes
     `TRUNCATE`, `REFERENCES`, `TRIGGER` and `MAINTAIN` from `anon`/`authenticated` on
     every `public` table and in `postgres`'s default privileges (0003 had covered
     `TRUNCATE` on `properties` only). Applied live 2026-10-29 through the connector
     (version `20261029231356`); both check queries then returned no `postgres` rows,
     and `authenticated` kept `SELECT`/`INSERT`/`UPDATE`/`DELETE`. **Accepted residual:** `supabase_admin`'s own
     default privileges in `public` still grant all four to both roles, and `postgres`
     is not a member of `supabase_admin`, so it cannot revoke them. They apply only to a
     table the platform itself creates in `public`; every table here is owned by
     `postgres`. Re-run both check queries after any new table.
  2. *pg_net* — **N/A**: not installed (nor `pg_cron` or `pg_graphql`). If it is ever
     enabled, record `net.http_request_queue`'s unrevocable `PUBLIC` grant here with
     the three rules: never expose `net`, `extensions`, `cron` or `vault` through the
     Data API; never enable `pg_graphql` without re-running this audit; never write a
     function in an exposed schema that reads `net.*`.
  3. *Leaked-password protection* — applies (Supabase Auth email + password). The
     organization is on the **Pro** plan, so it is available and is NOT an accepted
     risk. **On:** the owner turned on *Prevent use of leaked passwords* in the Email
     provider's Auth settings, and on 2026-10-31 the security advisor returned no lints
     (`auth_leaked_password_protection` gone). It was still off on 2026-10-29.

## Project-Specific Coding Standards
- Only inputs are persisted; every metric is recomputed on render (never stored)
  so numbers can't go stale.
- All dynamic text via `textContent` / the `el()` helper — never `innerHTML` with data.
- Every displayed value reads from `js/format.js`; no ad-hoc number formatting.
- **Deliberate deviation from `design.md` → Number & Data Formatting's whole-number
  percentages.** `format.js` keeps `percent()` (whole, the directive default) but headline
  rates render through `percent2()` at two decimals, because a CAP of 5.13% and one of 5%
  are different deals and the S5 fidelity fixture is stated to the cent. The deviation is
  confined to rate readouts; every other percentage uses the whole-number form.
- Any change to the financial model must keep `js/sample.js` `EXPECTED` in sync
  and pass the S5 fidelity test.
- **No root-absolute paths** in app source or test specs — Pages serves this
  project under `/claude.prop/`, so a leading slash points at the domain root.
  Use an app-relative URL (`new URL('js/store.js', document.baseURI).href`).
  `qa.yml`'s **"No root-absolute paths"** step in `static-checks` enforces this;
  it is a **deliberate local customization** of the upstream `qa.yml` template —
  `/refresh-repo` must preserve it, not treat it as drift to overwrite.
  **Known limit:** a path assembled from a bare slash (`fetch('/' + p)`) is not
  detected — matching a standalone `'/'` would flag every legitimate one
  (`split('/')`, path joins). Closing it needs syntax-aware scanning, not a
  regex. Reviewers should still catch that form by eye.

- **`check-contrast.js` carries FOUR deliberate local pairs**, each marked
  `// PROJECT-SPECIFIC` in the file — `/refresh-repo` must diff them, not revert them.
  Grep that marker rather than trusting this list; the file is authoritative.
  1. **`accent / surface` at the normal-text floor (4.5), not upstream's 3.0, plus
     `accent / bg`** — `--color-accent` is a SMALL-text colour here in five places
     (`.authgate__brand`, `.photos-btn:hover`, `.link-open`, and the house
     `.link-action` (← Properties, and the sign-in mode links) and `.row-open` (a
     row's name) on Compare and Archive; `.archive-restore:hover`
     left the list when the Archive rows took the house `.btn`, 2026-10-27,
     the old `.legacy-th-sort__caret` when Compare and Archive took the house `.th-sort`,
     2026-11-03, `.modal__status--ok` when Import a listing took the house
     dialog and `.inline-msg.ok`, 2026-11-03, and `.authgate__status--ok` and
     `.authgate__link` when Sign-in took `.inline-msg` and `.link-action`,
     2026-11-03) at 13px/12px, neither of which is WCAG large text.
  2. **`on-navy / accent`** — `--color-on-accent` is not the only foreground over
     accent: `.switcher__btn` and `.topbar__action` keep `--color-on-navy` while
     their hover fill becomes `--color-accent`.
  3. **`accent-hover / accent-light`** — the NOI chip (`.rt-chip--noi`, rendered at
     `dashboard.js:463`). Found by DERIVING pairs from the old `components.css`, now
     `styles/project.css` part 1 (every rule
     declaring both a `color:` and a `background:` from tokens), not by enumerating:
     it was shipping 4.32:1 at 11px bold and no hand-written pair described it.
  4. **`on-danger / danger`** — first the gallery delete glyph on its hover fill;
     since the Photos move (2026-11-04) the house `.btn-delete` (Delete
     permanently's filled red button) is its one use. This app never renders
     `--color-danger` as a foreground, which is what upstream checks.

  **Two edits this file previously listed are GONE and must not be re-added:** the
  alpha-channel rejection (upstream adopted a better version, exempting fully-opaque
  `FF`/`F`), and a pair naming the `#FFFFFF` literal — the old `.gallery__del` came
  to use `var(--color-on-danger)`, so the pair scores by name at 6.01 with no exception.

  **Re-run the derivation in (3) whenever `styles/project.css` gains a new fg/bg
  pairing.** The house `styles/components.css` is not derived here: its text pairs
  are the hand-check list in `design.md` → *Accessibility*, measured at the
  house-style move (2026-10-25) and all AA with Banker Navy values (status pairs
  5.03–7.39, `on-danger` on `danger-hover` 7.74, `text-primary` on `accent-light`
  12.82; control edge `border-input` 3.50 on surface, 3.20 on bg — upstream's
  guardrail requires those two under the marker, and this project's copy has carried
  them since the `d23c822` refresh, 2026-10-25). Its limit: it only sees rules declaring BOTH a `color:` and a
  `background:`, so text that sets a colour and inherits its background — all seven
  in (1) — is invisible to it. Deriving beats enumerating; neither is a proof.
- **The five Python guards are gone** (upstream #464, taken at the `d23c822` refresh,
  2026-10-25): `workflow-ref-guard.py`, `check-job-bounds.py`, `check-py-warnings.py`,
  `check-ui-suite-env.py` and `check-yaml-anchors.py`, with their shared `gh_yaml.py` and
  their `static-checks` steps. Upstream retired them; nothing replaces them in `qa.yml`, so
  step adjacency and env parity in `ui-suite/action.yml`, job time bounds and YAML anchors
  are now checked by review only. A refresh prints any copy that reappears as `RETIRED`.
- **There is no `PW_EXECUTABLE` hatch** (owner ruling, 2026-10-15). `test.md` names a
  **git-excluded local wrapper config** as the one allowed way to pin `executablePath`, so
  CI never sees it. Local runs use the wrapper: steps and the build it runs on are under
  *Sandbox Limits*.
- **Drop-in drift inventory — what a refresh should expect to find.** Four
  installed templates differ from upstream and all four are deliberate: `qa.yml` (three
  local additions — the root-absolute guard above, the unit-test step, the LOCAL OVERRIDE
  comment on the auth secrets), `check-contrast.js` (the four pairs above),
  `playwright.config.js` (the `baseURL` fill-in only, at the template's own
  `REPLACE_WITH_YOUR_APP_URL` placeholder, so it carries no marker; the `PW_EXECUTABLE`
  hatch that used to sit beside it was removed 2026-10-15) and `app.spec.js` (the
  `installSignedIn` boot, marked `PROJECT-SPECIFIC` in-file). All four are in `refresh_kept` since the 2026-10-13 refresh, each bound to the
  template blob it printed and, since the 2026-10-15 refresh, to the installed copy's own
  blob too (`local`, from `git hash-object --no-filters -- <path>`; a record without it
  binds nothing). How that refresh told a customization from staleness (the
  question Phase 1.5's bare `DRIFT` lines cannot answer): compare each installed file to
  the template **at the stamp** — identical means the local copy is just the old
  template and every hunk is upstream; different means look at the diff. Sixteen files
  were pure staleness and four were these. (`refresh-drift.sh` now prints that split
  itself, `STALE` or `CUSTOM` per file, and `refresh-merge.sh` runs the 3-way merge, since
  `569a0ae`. The `569a0ae` refresh measured: 12 installed files compared, 8 match, 3 `STALE`,
  1 `CUSTOM` (`qa.yml`, the known one), 0 `DRIFT`. The five script templates in that delta
  sat outside its loop, so they were classified by hand against the stamp and the pin:
  all five `STALE`, no local edit. **From `a9c8859` the loop also covers every installed
  `.github/scripts/<name>` that has a template** (claude.directives#451, asked for from
  this project). The `a9c8859` refresh measured: 22 files compared, 17 match, 3 `STALE`
  (`pages-retry.yml`, `check-ui-suite-env.py`, `package.json`), 2 `CUSTOM` (`qa.yml`,
  `check-contrast.js`), 0 `DRIFT`, 1 `MODE` (`workflow-ref-guard.py` was `100644`, the
  template `100755`; restored). Once re-recorded with `local`, both `CUSTOM` lines read
  `(recorded in refresh_kept: <reason>)`, meaning decided, not re-asked. The kit under
  `.github/scripts/ui-tests/` is still outside this loop.) For the three that carry local hunks, a
  `git merge-file` 3-way merge with the stamp-era template as the base isolates exactly
  the local content. A fifth difference, found and RESOLVED by this refresh, was not a
  customization at all: ⚠️ **`check-job-bounds.py` had been 70 lines stale since
  2026-08-27**, unmarked and unmentioned here. ⚠️ **It was NOT invisible to the delta
  — #115's refresh LISTED it and did not apply it.** (An earlier version of this bullet
  claimed "a template that changes in the commit you stamp at is invisible to every
  delta"; that is wrong, because `git diff A B` includes changes made *in* B. Measured:
  `1d57879..96c370f` names the file, 1 path; `96c370f..1cde0ef2` and
  `1cde0ef2..c411b808` name it 0 times, and upstream never touched it again.) The real
  mechanism: **Phase 3 advances the stamp on the delta having been READ, not APPLIED** —
  its own marker is named `refresh-repo-classified` — so a listed file left unapplied
  drops out of every later delta, and only a delta-INDEPENDENT diff still sees it.
  ⚠️ **How long that lasts depends on upstream, not on you:**
  it is permanent only while upstream never touches that template again, which is
  exactly the condition `check-job-bounds.py` met (`96c370f` was upstream's last change
  to it). A later upstream edit does re-list the path — but the delta then shows only
  that **newer** change, while the local file is behind by both, so resurfacing still
  requires dispositioning against the whole template rather than reading the new hunk.
  Either way the gap is not self-healing.
  ⚠️ **And the diff that caught it was NOT stock Phase 1.5 — crediting it there was wrong**
  (corrected by claude.directives 2026-10-06; re-verified against the skill at
  `c411b808`). Phase 1.5's loop is `.github/workflows/*.yml`, `.github/actions/*/*` and
  `.claude/hooks/session-start.sh`; **it never looks at `.github/scripts/*` or the
  Playwright kit.** This catch came from broadening the scan to those by hand, so a stock
  Phase 1.5 run reports no DRIFT for any script and that silence says nothing about them.
  The skill says so itself, in Phase 3: *"Phase 1.5 does not inspect customized paths like
  `.github/scripts/ui-tests/**`"* — it was documented all along and still got mis-credited
  here, so read that line rather than inferring the loop's reach from a past write-up.
  ✅ **That limit is lifted for scripts** (`a9c8859`, see above): the loop now classifies
  installed `.github/scripts/<name>` files that have a template. The Playwright kit is
  still outside it.
  So treat an unmarked, unlisted DRIFT as staleness until the diff proves otherwise, grep
  the in-file marker rather than trusting this list, and on any refresh **confirm each
  dispositioned file was actually written, not merely classified**.
- **The watcher workflows are gone** (upstream #463, taken at the `d23c822` refresh,
  2026-10-25): `ci-monitor.yml`, `ci-notify.yml`, `codex-monitor.yml`, `pages-monitor.yml`
  and `pages-retry.yml` were deleted upstream and here. The standard set is now `qa.yml`
  and `qa-live.yml`: upstream retired the `qa-response.yml` dispatch hook too (#490), and
  the thirteenth refresh deleted the caller here (2026-11-05); `qa-live.yml`'s manual
  dispatch runs the live suite on demand. A refresh prints any copy that reappears as `RETIRED`.
- **The stamp-on-READ guard is NOW LIVE** (`claude.directives#397`, in `bbfdcfc2`;
  stamped here 2026-10-06). Phase 3 fetches the head before stamping and refuses the
  stamp while an installed copy differs from its template or a required one is missing.
  The test published here flipped as designed: `grep -c refresh_kept <the live
  commands/refresh-repo.md>` returned **0** at `c411b808`, returns **3** at `bbfdcfc2`.
  **Exercised, not assumed** — the first run refused, printing one path and its template
  blob id; recording `.claude/directive-sync.json` → `refresh_kept[<path>] = {blob,
  reason}` with that id cleared it and the re-run stamped. The blob is the **TEMPLATE's**
  at the head, so the question returns exactly when upstream changes that file — measured,
  which is why guessing the id in advance would have been wrong.
  ⚠️ **But it named ONE of this project's four deliberate divergences, not four.** The
  prediction relayed from `claude.directives` ("expect your next refresh to name each file
  you've diverged from on purpose, once, including any hunk-by-hunk kit files") held for
  `check-contrast.js` only. Measured reason: Phase 3 compares **delta paths + derived
  dependencies**, not every installed drop-in.
  - `check-contrast.js` — **named**; `qa.yml` invokes it by a literal `.github/scripts/`
    path, so the dependency derivation finds it. Now in `refresh_kept`.
  - `qa.yml` — **not named**; `templates/workflows/qa.yml` was not in this delta, and a
    workflow is not itself a derived dependency.
  - `playwright.config.js`, `app.spec.js` — **not named**; kit files are mentioned in the
    workflows only as bare filenames, never as `.github/scripts/…` paths, so the
    derivation (which requires that literal prefix) never sees them.
  **So the broadened drift scan is still load-bearing** — it found all four. Do not read a
  clean Phase 3 as "no drift"; it means no unapplied delta path and no stale dependency.
  **The second refresh (`bbfdcfc2 → 9cbae810`, 2026-10-06) confirmed the split from the
  other side:** `app.spec.js` WAS named, because that delta listed its template (Phase 3
  §1, *delta paths*), and it is now in `refresh_kept` — two entries. That gives the rule
  that predicts what Phase 3 will name: **a divergence surfaces only when its template
  changes in the delta, or it is a derived dependency** (a `.github/scripts/…` path that a
  workflow, composite or directive names). `playwright.config.js` and `qa.yml` stay silent
  until their templates move, and a clean Phase 3 says nothing about them.
  **The third refresh (`9cbae810 → 100d6b45`, 2026-10-13) confirmed it again:** it named
  `qa.yml`, `playwright.config.js` and `app.spec.js` because their templates were in the
  delta (four `refresh_kept` entries now), and `check-contrast.js` stayed recorded because
  its template did not move.
  **The fourth refresh (`100d6b45 → 569a0ae`, 2026-10-13) overturned the "stay silent" half
  of that rule for the kit and for `check-contrast.js`.** Measured: none of the four
  templates moved (blobs identical at the pin), yet `refresh-stamp.sh` printed
  `KEPT: <path> -- <recorded reason>` for `check-contrast.js`, `playwright.config.js` and
  `app.spec.js` — it now compares every installed kit file as part of the whole upstream kit
  directory, and prints the recorded reason instead of saying nothing. `qa.yml` printed
  nothing (a workflow whose template is not in the delta), so "silent until its template
  moves" now holds for `qa.yml` alone. Nothing refused: the recorded blobs still matched.
  **The fifth refresh (`569a0ae → a9c8859`, 2026-10-15) is the first with the `local`
  requirement** (claude.directives#451), and it refused exactly as DIR9 predicted: four
  `UNAPPLIED` lines, one per record (`qa.yml`, whose template also moved, plus
  `check-contrast.js`, `playwright.config.js` and `app.spec.js`, whose templates did not),
  each ending `(local <blob>)`. The printed `local` blobs matched `git hash-object
  --no-filters -- <path>`. Recording `{blob, local, reason}` for each cleared it.
  **`claude.directives#398` is CLOSED upstream** (`cron-notify.yml` now names its three files
  by full path), and the hole is moot here regardless: on 2026-10-13 the owner confirmed
  this project has no scheduled task, so `cron-notify.yml` and the starter `notify-task.js`
  and `notify-email.js` were removed. `.github/scripts/package.json` and its lockfile
  **stay**: the refreshed manifest declares `"type": "commonjs"`, which every Node script
  in `.github/scripts` needs. Re-add `cron-notify.yml` only together with a real task
  (`docs/standards/cicd-setup.md` → 9f).
  ✅ **The two `refresh-stamp.sh` defects this project reported are FIXED upstream** (#449,
  in `569a0ae`): a refusal used to burn Phase 2's verdict (re-run `refresh-delta.sh` before
  the second try, or it said "NOT classified for THIS head") and used to exit 0. The markers
  now survive a refusal, and the exit status is the verdict: 0 stamped, 1 refused, 2 could
  not run. **Exercised at `a9c8859` (2026-10-15):** the first run refused (exit 1, `stamp
  left at 569a0ae…`, four `UNAPPLIED` lines); after the records were re-recorded,
  `refresh-stamp.sh` ALONE (no `refresh-delta.sh` re-run) stamped (exit 0, last line
  `stamped: a9c8859d…`), so Phase 2's verdict did survive the refusal. Still read the last
  line, not just the status. `synced` is the date the sha last CHANGED, not the last check
  (owner ruling, 2026-10-14); this run changed the sha, so the unchanged-sha branch (file
  left byte-identical) was **not exercised here**.
  **The sixth refresh (`a9c8859 → bde28c9`, 2026-10-15)** had a 13-path delta of which two
  had an installed copy (`codex-monitor.yml`, `pages-retry.yml`; both `STALE`, taken). It is
  the first run of the `RE-RECORD` line (`f0e2838`, #457): it printed nothing, meaning all
  four `refresh_kept` records still bind. The stamp went through first time (exit 0, last
  line `stamped: bde28c97…`, no refusal). Two things it exposed were reported and are FIXED
  upstream in `e78b6dd` (#459): `refresh-vars.sh` took its baseline from the last commit that
  touched `.claude/directive-sync.json` (any `refresh_kept` re-record moves it without moving
  the stamp), and the `CUSTOM` and `KEPT:` lines quoted a binding record's reason in full
  (~900 characters, burying the verdict).
  **The seventh refresh (`bde28c9 → e78b6dd`, 2026-10-16)** had a 7-path delta of which one
  had an installed copy (`pages-retry.yml`: `STALE`, taken; upstream's `run_attempt < 4`
  bound on a newer failed run, matching the job's own `if:`). Drift: 22 compared, 19 match,
  1 `STALE`, 2 `CUSTOM` (both recorded and still binding), 0 `DRIFT`, 0 `MODE`, no
  `RE-RECORD` line. Both #459 fixes verified in this repo: the vars baseline printed
  `6152443` (the merge that wrote `bde28c9`), and the `CUSTOM` lines dropped from ~900
  to 235 and 253 characters with the reason cut to 60. The kit-directory `KEPT:` form is not
  exercised here (no directory records). This run changed the sha, so the unchanged-sha
  branch was again **not exercised in place**; it was measured on 2026-10-16 in a scratch
  clone of this repo against a local mirror at `bde28c9` (exit 0, `stamped: … (unchanged;
  file not rewritten)`, `directive-sync.json` byte-identical, `synced` 2026-10-15 left
  alone on a 2026-10-16 run). The first genuinely in-place no-delta run followed, below.
  **The eighth refresh (stamp already at `e78b6dd`, 2026-10-16)** was that run: upstream had
  not moved, so `refresh-delta.sh` printed `OK: stamp already at e78b6dd… — no delta`. Drift:
  22 compared, 20 match, 0 `STALE`, 2 `CUSTOM` (recorded, still binding), 0 `DRIFT`, 0
  `MODE`, no `RE-RECORD` line; KD-1 `CLEAR`; no new variables or secrets (the vars baseline
  printed `44e8aa7`, the merge that wrote the stamp). `refresh-stamp.sh` exited 0 with
  `stamped: … (unchanged; file not rewritten)` and `.claude/directive-sync.json` kept its
  checksum, inode, mtime and size, so the run left nothing to commit and shipped no PR.
  Measure that with inode and mtime, not bytes alone: on a same-day second run `synced`
  already equals today, so the old rewrite-`synced`-to-today behaviour would have produced
  identical content (the scratch-clone simulation discriminated by date instead: stamp
  2026-10-15, run 2026-10-16).
  **The ninth refresh (`e78b6dd → d23c822`, 2026-10-25)** was the first started from a
  project thread by the owner's plain `cmd refresh repo` (`global.md` → *Owner-Only
  Commands*); the thread's installed toolkit was `03c55c3`, older than that rule, so it
  followed the command file from upstream `main`, whose scripts matched the installed ones.
  Drift: 12 compared, 5 match, 4 `STALE` (`qa-live.yml`, `qa-response.yml`,
  `ui-suite/action.yml`, `check-ui-viewports.js`), 3 `CUSTOM` (`qa.yml`, `check-contrast.js`,
  and `styles/components.css`, which equalled the `03c55c3` house file and only looked
  custom because the stamp predates it; taken), 11 `RETIRED` (deleted). The kit took
  `tests/lib/fit.js` and the DISMISS fit check. All four `refresh_kept` records were
  re-recorded on the new blobs. KD-1 `CLEAR`; no new variables or secrets; stamp exit 0.
  **The tenth refresh (`d23c822 → 7e99c1a`, 2026-10-25)** was the first on callers
  (#460 step 4 pilot): drift printed `qa.yml`, `qa-live.yml` and `qa-response.yml` as
  `CALLER` (kept, recorded in `refresh_kept` as "pilot of #460 step 4"; the old `qa.yml`
  template-copy record replaced), and the derivation (directives only, since a caller is
  not installed) named just `browser-ladder.js` and `package.json`, so the deleted
  composites, `check-ui-viewports.js` and `package-lock.json` were not offered back.
  Drift: 8 compared, 3 match, 1 `STALE` (`styles/components.css`, comments only, taken),
  1 `CUSTOM` (`check-contrast.js`, recorded), 3 `CALLER`, plus `MISSING:
  styles/components.js` (installed). KD-1 `CLEAR`; no new variables or secrets; stamp
  exit 0 on the first run. The callers stayed pinned to `55af14e`: upstream's
  `shared-*.yml` changed after it only in comments (`@<tag>` → `@v1` examples).
  **The eleventh refresh (`7e99c1a → 137ed12`, 2026-10-26)** had a one-commit, 4-path
  delta (#482, answering this project's re-pin notes) with no installed copy: the
  `qa-live.yml` template (a `CALLER` here, re-recorded on the new template blob),
  `shared-qa-live.yml`, and `check-ui-viewports.js` with its cases (deleted here, not
  offered back). Drift: 9 compared, 5 match, 1 `CUSTOM` (`check-contrast.js`, recorded),
  3 `CALLER`. KD-1 `CLEAR`; stamp exit 0 on the first run. `refresh-vars.sh` printed five
  `OWNER PRE-MERGE` lines (`APP_PAGES`, `APP_URL`, the three `TEST_AUTH_*` selectors);
  all five are **false positives**: its baseline is now the caller-era tree, whose callers
  name no `vars.*`, while the shared workflows read the same five the pre-caller copies
  did. Nothing is newly read (`APP_URL` is set; the other four are optional and unset, as
  before). The #482 changes reach CI only on a re-pin of the callers, the owner's call.
  **The twelfth refresh (`137ed12 → d32a9d0`, v1.1.0, 2026-10-27)** brought the web
  guards (#493). The installed toolkit (`bdb7be2`) was older than the pin, so it ran the
  command and scripts from upstream at `d32a9d0`. Drift: 6 compared, 3 match, 2 `STALE`
  (`session-start.sh`, `.github/scripts/package.json` with nodemailer `^10.1.4`; taken),
  1 `CUSTOM` (`check-contrast.js`, recorded), 3 `CALLER`. KD-1 `CLEAR`; stamp exit 0 on
  the first run. On the owner's ask, `qa.yml` alone moved to `d32a9d0`; `qa-live.yml`
  and `qa-response.yml` stay on `55af14e`. Web guards: `js/app.js`'s two delete
  `confirm()` calls were in the caller's `guard-skip` until the house-style move gave the
  screens `components.js`; step 2's first PR (2026-10-27) moved them to `House.confirm`
  and removed the skip, so `qa.yml` passes no `guard-skip` now; the kit's high
  `follow-redirects` advisory was fixed with `npm audit fix --package-lock-only`.
  **The thirteenth refresh (`d32a9d0 → e3a2f90`, 2026-11-05)**, from the owner's
  `cmd refresh-repo` in a thread whose session had no toolkit plugin installed, so it ran
  the command and scripts from a claude.directives checkout at `e3a2f90`. Delta: 34 paths,
  three with an installed copy: `styles/components.js` (`STALE`, taken: the house icons
  `undo`, `redo` and `lock-open`, claude.directives #503, answering this project's #501),
  the kit's `playwright.config.js` (one comment, taken by `refresh-merge.sh` with 0
  conflicts; the `baseURL` hunk kept and re-recorded), and `qa-response.yml` (`RETIRED`,
  deleted with its record). Drift: 6 compared, 4 match, 1 `STALE`, 1 `CUSTOM`
  (`check-contrast.js`, recorded), 2 `CALLER`; `TOKENS:` all 54 house names. The
  `refresh_kept` records for the callers bound nothing (a caller is never compared) and
  were dropped. KD-1 `CLEAR`; broken refs 0 of 8. `PIN:` `qa.yml` on `d32a9d0` (behind on
  `templates/actions`), `qa-live.yml` on `55af14e` (behind on `shared-qa-live.yml`,
  `templates/actions` and `templates/scripts`): a re-pin is the owner's call. The
  dashboard moved onto the new icons in its own change (2026-11-05, answering
  claude.directives #504): Undo and Redo are the `undo`/`redo` icon buttons, and the lock
  is the §3 lock toggle (`lock-open` unlocked, `lock` locked, one label).
- **`.claude/settings.json` matches `templates/claude-settings.json` as sets since the
  2026-10-13 refresh** (37 `allow`, 1 `ask`, 5 `enabledPlugins`; no `refresh_declined`).
  **Owner decision, 2026-10-13:** take the template whole — the 25 `allow` entries the file
  had been missing (six remote-session reads in two name spellings, 13 GitHub metadata reads)
  and `plugin-dev@claude-code-plugins` — written through `update-config` in its own commit.
  That reverses the 2026-10-06 deferral, whose first objection upstream has since answered:
  the template now admits only reads whose content no outsider can write (`global.md` →
  *Scheduling Tools Never Prompt*, admission test 2), so `issue_read`, `pull_request_read`,
  `search_*`, `get_file_contents` and `get_job_logs` are NOT in it. The second objection —
  that `list_sessions`, `get_session`, `list_repos` and `list_environments` are account-wide
  reads a committed public file pre-approves — was put to the owner as a choice and
  accepted. Any `allow` entry added beyond the template needs a recorded reason in
  `refresh_declined` under `permissions.allow (local extra)`; the deploy gate
  (`mcp__Supabase__deploy_edge_function` under `ask`) is unchanged.
  The hole recorded 2026-10-06 is closed upstream: Phase 3 now compares this file **as
  sets, every run**, so a stale copy is refused rather than silent. The change loads at the
  NEXT session start, not the one that wrote it.

## Agent Workflow
1. Use a `claude/<name>` feature branch
2. For a non-trivial feature, run `/sdd-loop` (`specify` → `clarify` → `plan` → `tasks`) before coding — separate WHAT from HOW; trivial changes skip to step 3
3. Implement changes in [main source file] — or `/sdd-loop analyze` then `/sdd-loop implement` to check consistency and work the task list
4. Run Required Commands above — all must pass
5. Run the QA agents per `test.md` → *QA before merge*:
   `test-verifier` → `ui-tester` → `pr-review-toolkit:code-reviewer` + `pr-review-toolkit:pr-test-analyzer` + `/security-review` (if security-relevant) → `pr-readiness-reviewer`
6. Open PR to `main`

## UI Test Configuration
Read by `ui-tester` and the Playwright kit at runtime — fill in before invoking agents:
| Key | Value |
|---|---|
| App URL | `https://akyachtsman.github.io/claude.prop/` — ⚠️ **the same URL must ALSO be the repository *variable* `APP_URL`** (Settings → Secrets and variables → Actions → Variables; a variable, not a secret). `qa-live.yml` and `qa-response.yml` open with a `Require APP_URL` step that fails in about 2 s when `vars.APP_URL` is empty, before checkout or the suite. The `baseURL` fallback in `playwright.config.js` does NOT satisfy it: the pre-refresh workflows passed with the variable unset only because of that fallback, and the guard taken at the 100d6b45 refresh deliberately refuses to rely on it. **Measured 2026-10-13:** `qa-live` on `f49f6b0` failed at that step (run 38339148840) until the owner set the variable, then a `workflow_dispatch` passed (run 38345596330). Upstream ruling (claude.directives, DIR9): the guard stays strict and the templates are not forked, so **do not add a local fallback**. The web-session proxy blocks the Actions variables API, so the owner sets it; the same gate bit claude.trading. Re-check this first if `qa-live` goes red in seconds. |
| Valid test credential | **LEAVE BOTH UNSET.** Redundant with `auth.spec.js` S23–S28, which exercise the real gate (only the backend stubbed, no credentials), and costly — live Supabase sign-ins would put real auth traffic in a *blocking* job. ⚠️ **Setting one now makes CI FAIL, re-measured 2026-10-05:** `installSignedIn` leaves no gate on screen, and upstream's discriminating guard turns "credentials configured but no gate" into a hard error. So a red S2 right after someone sets a secret means the secret IS the cause. (The 2026-08-26 note claiming a *vacuous pass* here was true of the older kit and is now inverted.) ⚠️ `TEST_AUTH_EMAIL` would not be a secret even if set — it is typed into a *visible* input, so failure screenshots record it where log masking cannot reach. Never write either value in this file. |
| Invalid test credential | _n/a — the suite never asserts a rejected login_ |
| Primary nav button | `Load sample deal` (first-run) / `+ Add property` |
| Primary content selector | `.kpi-strip` (dashboard) · `.lcard` (list) · `.compare-table` (compare) |
| Nav cards | Properties toolbar `['Compare', 'Archived (N)' (hidden at 0), 'Import a listing', '+ Add property']` (list view only) + static nav `['Properties', 'Backup', 'Load backup']` |
| Playwright test directory | `.github/scripts/ui-tests` |
| Key selectors | list `.lcard__name` (the `.card-title` inside `.card-open`) · search `input[aria-label="Search properties"]` · add `.toolbar-add` · card Archive `button[aria-label^="Archive "]` (the icon top-right; confirmed in the house dialog, act button `.btn-danger` "Archive"; no card Delete — deletion is `.archive-del` in the Archive rows, confirmed in the house dialog `dialog.dialog[open]`, final button `.btn-delete`) · dashboard `.kpi` / `.kpi__value` · inputs by `aria-label` (e.g. `input[aria-label="Offer price"]`, committed on Enter/blur) · undo/redo `.topbar__action` (`button[aria-label="Undo last change"]` / `"Redo change"`) · compare `.cell--best`/`.cell--worst`, layout tabs `.segmented [role="tab"]`, sort headers `th[data-key] .th-sort` (`data-key` is `name` or a `METRICS` index), a row's name `.row-open` · Compare/Archive back link `.link-action` "← Properties" · Compare/Archive empty state `.empty-state` |

## Project-Specific Test Scenarios
Authoritative list of coverage beyond the generic S1–S4 suite — the ui-tester
adds one `app.spec.js` scenario per row, numbered from S5. Fill in before
invoking agents (the ui-tester stops and asks if this table is missing).
Implemented in `.github/scripts/ui-tests/tests/property.spec.js` (desktop,
fine-pointer context; the generic `app.spec.js` covers the mobile viewports).
⚠️ **`property.spec.js` and `auth.spec.js` each set `test.use({ viewport: 1440×900 })` at
FILE scope, which replaces the width in EVERY project — not only the desktop one.** Verified:
S11 ("fits 1440×900, no vertical scroll") passes under `--project=mobile-chrome`, declared at
393×727. So both files push `{ type: 'viewport-override' }` from a `beforeEach`, as
`test.md` → *UI coverage gates* requires of any test that can end up at a width its project
did not declare; without it `check-ui-viewports.js` counts 44 of the 52 results per project
toward a band they never rendered at. The hook form is deliberate — a scenario added later
inherits the marker instead of having to remember it. Do not remove it without also
restricting these files to a single project.
| # | Feature | What to verify | Failure indicator |
|---|---|---|---|
| S5 | Calc fidelity | Sample deal's 12 KPIs equal the actual-close fixture (CAP 5.13%, DSCR 0.84, NPV -$29,512, …) | Any KPI differs from EXPECTED |
| S6 | Commit recalc | Editing Offer price updates CAP on field commit (Enter/blur), not mid-type; no calculate button | Recompute fires mid-type, or no recompute on commit |
| S7 | Persistence | Saved property survives a reload | List empty after reload |
| S8 | Comparison | Two layouts in the house segmented control (`.segmented[role=tablist]`, tabs **Table** and **Side by side**, each showing its own `role=tabpanel`; default the `.compare-table--rows` spreadsheet table); best/worst per metric highlighted + verdict pill (house `.pill`, "Meets"/"Below"); pressing any column header (house `.th-sort`, `House.sortable` with `data-sort="manual"`) sorts the rows ascending first, then flips (`aria-sort`, the house " ▲"/" ▼" mark, focus stays on the header; "—" sinks last both ways); a row's name is a `.row-open` that opens the deal | No `.cell--best`/`.cell--worst`/verdict pill, the tabs don't switch panels, a header press doesn't sort or loses focus, or a name doesn't open its deal |
| S9 | Empty/zero | Zeroed property renders "—", never NaN | `NaN`/`Infinity`/`undefined` in KPIs |
| S10 | Export/import | Data round-trips to an identical set | Property missing after restore |
| S11 | One-screen | Dashboard fits 1440×900 with no vertical scroll; all data points present | `scrollHeight > innerHeight` |
| S12 | Deal summary | Editable Offer/Fees/Improvement band above the cards is the single source (removed from Offer & Debt card); All-In Cost derived; editing **Asking Price** (Property Info) seeds Offer Price to it (workbook `onEdit` parity) | Duplicate Offer input remains, All-In not `$244,335`, or editing Asking doesn't move Offer |
| S12b | Use-default expense toggle | Tax & insurance each carry a small **"use default"** checkbox (`e.useDefault`) with the formula shown in a tiny font. **Checked** fills/refreshes the row from its own driver, **per-key**: **tax** = `offer × 0.012` (on offer/Asking edit); **insurance** = `rentableSF × $/SF` keyed to the **Property Type** dropdown (`INSURANCE_RATE` in `dashboard.js`: Office .65, Retail 1.00, Industrial .70, Warehouse .30, Multifamily/Residential 1.00, Commercial .80 default) — an SF/type edit recomputes insurance only, never a goal-sought offer's taxes. **Clearing** the toggle zeroes the field; **typing** a figure clears the toggle and locks the value (a later driver change never overwrites it). New properties default the toggle **on**; the field background is plain white like every other input (no estimate shade). Fixtures carry real figures with the toggle off (`useDefault` migrates from the legacy `seeded` flag, absent on fixtures), so S5 is unchanged | No "use default" checkbox/formula, clearing doesn't zero, a typed value gets overwritten on a driver/type change, an SF edit recomputes taxes, the type rate is ignored, or the amount field carries the estimate shade |
| S13 | Formula popup | Hovering a KPI, or focusing its label (a native button, `.kpi__info`; the tile itself is not focusable, design.md §4/§5), reveals its calculation in a popup, clamped within the viewport; Escape hides it | No `.kpi-tip`, wrong formula text, popup overflows viewport, a focusable `div` tile, or no keyboard path to the formula |
| S14 | Pro-forma horizon | Slider (default 5 yr) extends the pro-forma to 10 yr with a 5↔10 boundary and a second 10-year NPV/Return/IRR block; 5-year headline unchanged | Slider doesn't extend, no boundary/10-yr block, or 5Y NPV ≠ `-$29,512` |
| S15 | Target CAP/DSCR goal-seek | The editable **Target CAP/DSCR** band cells are a **goal-seek**: typing a value (or, per S38, dragging its paired slider to release) back-solves the Offer Price (`NOI÷cap` / `PV(loan)÷LTV`) so the **actual** CAP/DSCR becomes that number and **permanently, saved** — Target moves the offer, not the pills. The field is a **live readout of the deal's own actual CAP/DSCR**, not a separately stored setting — it always shows whatever the current actual value is (recomputed on every render, never a persisted "target" distinct from that), so it tracks any edit that moves the real CAP/DSCR, including ones made elsewhere. The verdict pills check a **fixed hard-coded benchmark** (`BENCHMARK_CAP` 8% / `BENCHMARK_DSCR` 1.25 in `model.js`), independent of the Target | Target field doesn't reflect the deal's real current CAP/DSCR on load, typing a Target doesn't move the offer / actual CAP, a pill checks the Target instead of the fixed 8%/1.25, or a committed Target doesn't survive a reload |
| S16 | Change marker | After an edit, output values that changed get a corner-fold `.flash` marker that persists until the next edit; none on initial load or on edits with no computed effect | Marker on load, none on a rippling edit, or one on an inert edit |
| S17 | Generated shade | Computed fields (KPI cells, All-In, fact values) share the `--gen-shade` fill so generated values read distinct from inputs | A generated field lacks the shade |
| S18 | Auto-save | Edits persist automatically (debounced); switching properties never prompts to save; a reload keeps the edit | Edit lost after reload, or a switch shows an unsaved-changes prompt |
| S19 | Amort vs. maturity | Loan carries separate Amort + Maturity terms; when maturity < amort a balloon (remaining balance) is reported (`$725,708 · yr 10`); payment/DSCR/NPV unchanged by maturity (a refinance is cash-neutral) | No balloon shown, or editing maturity changes DSCR/payment |
| S20 | Stale-sample refresh | A returning visitor's older built-in sample (lower `sampleRev`) auto-updates to the latest figures on boot (offer `$1,300,000`, CAP `5.13%`); user-created deals are never touched | Stale sample survives a reload, or a non-sample property is overwritten |
| S21 | Undo/redo | Each committed edit is one undo step; the **Undo** topbar button (the house `undo` icon, `aria-label`/`title` "Undo last change"; design.md §3) reverts the last change and **Redo** (`redo`, "Redo change") replays it; both disarm when empty; typing without committing is not undoable | Undo/Redo missing/stuck-disabled, doesn't revert/replay, or a mid-type change is captured |
| S22 | Demo seed | Three extra demo deals (`demoProperties()`) seed once on boot when the store is already non-empty (a brand-new visitor still meets the empty first-run), guarded by `store.hasSeeded()`; a seeded deal the user deletes never reappears | Seed fires on an empty first-run, doesn't seed on a non-empty store, or a deleted demo reappears after reload |
| S23 | Auth gate (logged out) | Logged out shows **only** the full-page sign-in wall (`.authgate`, a house `.card` on the house page); the topbar nav, KPI strip, and every deal are hidden — no app or data leaks. Each field has its house label above it (Email, Password; design.md §12) and an empty send puts the error under the field it is about (`.inline-msg.err`, `role=alert`, the field `aria-invalid`; §18) | Gate missing, any `.lcard`/`.kpi-strip`/nav visible while logged out, a field without its visible label, or the error not under its field |
| S24 | Password sign-in | Valid email+password on the gate signs in and reveals the app (account email in the topbar, gate gone); stubbed `signInWithPassword` (`/auth/v1/token`) | Sign-in doesn't reveal the app, or a hard error on valid creds |
| S25 | Forgot password | The **Forgot password?** link switches to reset mode (password field hidden); **Send reset link** shows the "Check your email" state under the button (house `.inline-msg.ok`) (stubbed `/auth/v1/recover`) | No reset mode, or no "check your email" state |
| S26 | Signed-in chrome | With a session the gate is gone, the topbar shows the account email + **Sign out**, and `store.backendKind()` is `cloud` (reads/writes `propanalytics.cloud.<uid>`) | Gate still shown, email/Sign out missing, or backend stays local |
| S27 | Offline read-only | Signed-in + offline shows the `#offline-banner` and `body.is-readonly`; the write choke-point (`store.save`/`remove`) rejects edits (no cache mutation); reconnect clears the banner | No banner/read-only state, or an edit persists while offline signed-in |
| S28 | First-sign-in seed | A fresh account (reconcile enabled) gap-seeds the 715 Plumas sample + 3 demos on first sign-in; the test reloads (reading the persisted stateful mock) so the assertion is engine-independent across chromium/webkit. The gap-seed *logic* is also unit-tested in `tests/reconcile.test.mjs` | Fewer than 4 cards, or a fixture missing |
| S29 | Formula entry | Every numeric field (`fieldNum` $ + `fieldPercent` %, now `type=text`) accepts an arithmetic expression that evaluates on commit and is replaced by the result, Excel-style: `2+2`→`4`, `1300000/2`→`650000` (drives the model), percent `5+0.5`→`5.5%`; plain numbers unchanged. Pure evaluator `js/mathinput.js` (`evalMath`/`commitNumericInput`) supports `+ - * / ()` + unary, rejects non-arithmetic/`eval`-style input and ÷0 (falls back to a lenient read, never NaN), snaps float noise. Unit-tested in `tests/mathinput.test.mjs` (blocking CI step) | An expression stays literal, commits NaN, evaluates arbitrary JS, or a plain number breaks |
| S30 | Photos | A **Photos (N)** button with the camera icon, in the Property Info card's header (kept off the dashboard grid so S11 one-screen holds), opens the house dialog `dialog.gallery-modal` (design.md §10, §12): title **Photos**, the thumbnails, a labelled **Add photo links** box with **Add photos**, and **Cancel** · **Save** in the footer. Pasting links (newline/comma/space separated) adds them **deduped + sanitized** (only http(s), `javascript:`/`data:`/relative dropped via `js/media.js`); nothing new puts the refusal under the box (`.inline-msg.err`, §18), and an add says "*N* photos added. Save to keep them." under it. The dialog works on a copy: each thumbnail's × (`Remove photo N`) takes it off, and nothing is stored until **Save**, which commits once (one undo step), toasts "Photos saved." and survives a reload; Cancel discards; while the copy holds changes Escape and the backdrop do nothing. Each thumbnail is a button (`View photo N`) that opens the read-only photo viewer `dialog.lightbox-modal` above the gallery (title "Photo *i* of *n*", Previous / Next beside × in the header, ←/→ step); Esc closes only the viewer and focus returns to the thumbnail. Photos are links, not uploads (CLAUDE.md → Design). Fixtures default to empty (`normalizeMedia`), so S5 is unaffected. Pure helpers unit-tested in `tests/media.test.mjs` (blocking CI step) | No Photos button, a `javascript:` URL is accepted, dupes stack, a change stored before Save or kept after Cancel, the viewer's nav/Esc broken, Esc closes both layers, or photos lost on reload |
| S31 | Listing import | The Properties toolbar's **Import a listing** button (also in the first-run empty state) opens the house dialog (`dialog.import-modal`, design.md §10: title and × in the header, Cancel · Start blank instead · **Import** in the footer) with one labelled textarea that takes **either** a Crexi **URL** (→ `importListing` → the `import-listing` Edge Function, stubbed in `tests/_supabase-mock.js`) **or** LoopNet **page source** (→ `parseLoopNetHtml`, parsed in-browser from the page's JSON-LD, no network). `classifyImportInput` routes them. A LoopNet **URL** is refused with a hint to paste the source instead (Akamai blocks server fetch); unsupported input shows an error right under the box (`House.message`, `.inline-msg.err`, `role=alert`, design.md §18) and doesn't navigate; a good input creates + opens the property with its fields (Subtype/Source/photos). On success the dialog shows an explicit **"✓ Import successful. Opening the property…"** under the box (`.inline-msg.ok`) + toast, then opens the detail screen after a short beat (the confirmation precedes navigation). `+ Add property` (blank) and `Load sample deal` remain | No Import button/modal, no "Import successful" confirmation before the detail screen, a Crexi URL or LoopNet source doesn't create+open a property, a LoopNet URL isn't hinted, bad input navigates/no error, or imported fields missing |
| S32 | Archive | A property card's archive-box icon (`button[aria-label="Archive *name*"]`, top-right in `.card-actions`, design.md §5 — there is no card Delete) asks in the house confirmation ("Archive *name*?", "You can restore it from Archived on the Properties page.", Cancel / **Archive** `.btn-danger`; Cancel keeps the card and returns focus to the icon), then sets `prop.archived`, toasts "*Name* archived." and drops it from the Properties list, Compare, and the dashboard switcher — persisted via auto-save (survives reload), never deleted. Deletion happens only from the Archive rows (`.archive-del`, confirmed), so a deal is never one-click-lost from the list. The Properties toolbar's **Archived (N)** button (`#nav-archive`, archive icon then the words, hidden when N is 0 per §7; by owner ruling it opens a page, not a pop-over) opens the `#/archive` view, which lists archived deals as rows in the **exact** Compare "Table" layout (`.archive-table.compare-table--rows`, sortable headers, best/worst highlight, verdict pill, the name a `.row-open` that opens the deal) with a per-row house **Restore** text button (`.btn`, never confirmed; toast "*Name* restored.") + trash-can **Delete permanently** icon button (`.btn-icon`, `aria-label`/`title` "Delete *name* permanently") in the row's last cell (`.row-actions`, design.md §6), pinned to the right edge so it stays on screen while the metrics scroll; an empty Archive is the house `.empty-state` "No archived properties yet."; delete asks in the shared `House.confirm` dialog ("Delete *name* permanently?", "This cannot be undone.", Cancel focused, filled red **Delete permanently**), and the browser's own `confirm()` never fires. Fixtures omit the flag (active), so S5 holds | No Archive button/view, archived deal still in list/Compare/switcher, archive lost on reload, Restore doesn't return the deal, or the table isn't the compare-rows layout |
| S33 | Loan 2 | Every property is normalized (`js/property.js` `normalizeLoans()`, called by `app.js` on load) to carry a **second loan slot** — a secondary financing option, editable in the Offer & Debt Service card. Loan 1/Loan 2 share **one compact side-by-side grid** (`.loan-cols`: LTV/Rate/Amort/Maturity/Type as rows, one column per loan — mirrors the reference workbook's Finance Amount 1/2 columns) rather than two stacked blocks, which is what keeps a second loan within the one-screen budget (S11). A fresh Loan 2 defaults to **0% LTV** — a pure no-op on every KPI (amount = offer × 0 = $0) until filled in, so S5 fidelity is unaffected even though the sample was saved with only one loan. Filling in real Loan 2 terms adds real debt service (DSCR/Total yearly mortgage move) | No `Loan 2 LTV` field, a fresh Loan 2 shifts any KPI away from the S5 fixture, filling in Loan 2 doesn't change DSCR/mortgage, or the two-loan card breaks S11 one-screen |
| S34 | Dashboard lock | A **`.dash-lock-btn`** (the house lock toggle, design.md §3: one button labelled "Lock all fields" in both states, `aria-pressed` and a navy fill while locked, the `lock` icon while locked and `lock-open` while unlocked) sits **right in front of the Offer Price field** in the deal-strip (its column widened, the other five narrowed to make room) — but toggling it controls `prop.locked` (top-level, persisted, auto-saved, undoable), which locks **every** editable field across the whole dashboard, not just Offer Price. Unlocked = every field plain white/editable. Locked = `#view` carries `.is-locked`, which shades every `.input` (`--color-bg`, distinct from the accent-tinted "estimate" fill) and sets native `readOnly` (text/number/percent/date) or `disabled` (`<select>`, checkboxes) across **every card** — Property Info, Income tenants, Expenses, Offer & Debt Service (both loans), deal-strip (Offer/Fees/Improvement/Target CAP/DSCR), Assumptions. The Pro-Forma horizon slider (`.pf-slider`) is excluded — a view toggle, not deal data. Locking a field's own input naturally blocks any path fed by its `onChange` — the Target CAP/DSCR goal-seek and the Asking→Offer sync both stop firing once their source fields are locked, no separate guard needed. Defaults unlocked (`false`), so S5/S12/S15 hold unchanged | No lock button in the Offer Price cell, locking doesn't shade/disable every card's fields (not just Offer Price), the Pro-Forma slider gets locked too, goal-seek/Asking-sync still fire while locked, or the locked state doesn't survive reload |
| S35 | Lock on entry | **Every fresh entry** into an existing property's dashboard force-locks it (`app.js` `showDashboard()`, unless already locked) — browsing into a deal, even re-opening the SAME one after leaving for the Properties list, never leaves it silently editable. The **one exception** is the "initial creation window": `createNew()`/`loadSample()`/the import `finish()` set a one-shot `justCreatedId`, consumed on that single entry, so a brand-new blank/sample/imported deal starts unlocked and can actually be filled in. `opts.refresh` (undo/redo, and the offline-reject re-render) skips the force-lock — an in-place refresh of the SAME page mid-edit must never fight the edit underneath the user. A full reload IS a fresh entry (locks again) | A newly created/sample/imported deal opens locked, re-entering an existing deal (incl. the same one via the list) doesn't lock it, undo/redo or an offline-reject re-render re-locks mid-edit, or a reload leaves it unlocked |
| S36 | Compare picker | **Table layout**: the checkbox leads every row *inside the comparison table itself* (`.compare-check-col`, sticky next to the Prospect name), not a separate picker section — every saved property gets a row, checked or not. Checked rows are included/sortable as usual; unchecking a property excludes it from sorting and best/worst, and sinks its row (still showing its metrics, in the secondary text colour via `.compare-table-row--off`) below a full-width **"Not included in comparison"** divider row (`.compare-divider-row`) at the bottom of the same table; re-checking restores it to the included group above the divider, which disappears once nothing is excluded. **Side by side layout** (properties are columns, not rows) keeps the standalone checkbox-grid picker (`.compare-picker`/`.compare-row`) above the table for the same include/exclude/re-include behavior. No minimum-selection floor — any property can be unchecked, including down to the last one | Table layout's checkbox isn't inside the table's own leading column (a separate picker instead), unchecking doesn't remove the property from sorting/best-worst or sink its row below the in-table divider, an excluded row's data disappears entirely instead of showing dimmed, or a checkbox can't be re-checked back in |
| S37 | Extra KPIs | The KPI strip carries 15 cells (was 12): **Breakeven Occupancy** (`(included expenses + annual debt service) ÷ gross income` — the cushion-over-debt-AND-opex risk lens DSCR doesn't cover), **Expense Ratio** (`included expenses ÷ gross income` — the headline counterpart to the per-line expense breakdown), and **Price/SF** (`offer ÷ rentable SF` — the standard broker comp metric). All three computed in `model.js` `compute()`; every value renders in full at 1440px (no truncation) via `minmax(0, 1fr)` grid tracks + tightened cell padding/font-size, and a value still too wide for its tile (a multi-million NPV) steps its font down to 11px, then wraps, rather than painting over the next tile (`fitKPIValues()` in `dashboard.js`); a label or note too long for its cell wraps to a second line, never cut with an ellipsis (design.md §1.6). Responsive breakpoints re-tuned to 5 cols (≤1100px) / 3 cols (≤760px) so 15 divides evenly (no dangling half-empty row) | Fewer than 15 `.kpi` cells, any KPI value visibly truncated at 1440px or painting outside its tile, NaN/Infinity/undefined anywhere in `.kpi-strip`, or a breakpoint leaves an empty gap in the last row |
| S38 | Target CAP/DSCR sliders | Target CAP and Target DSCR share one combined, double-wide deal-cell (`.deal-cell--target-combo`), stacked one row above the other (`.target-row`) instead of two separate side-by-side cells. Each row is a **slider** (`.target-sweep-slider`, fixed range — CAP **5%–20%** at 0.05% steps, DSCR **1–5** at 0.01 steps) plus a **directly-editable readout field** at the right end (a plain `fieldPercent`/`fieldNum`, same Excel-style formula entry as every other numeric field) — no mode switch, no separate preview state. Both controls always show the deal's **live actual** CAP/DSCR (recomputed every render — not a separately stored target) and both **permanently commit** the same way: the slider fires its back-solve on `change` (release, one undo step per drag — not `input`, which would fire continuously mid-drag), the field on blur/Enter, and either one calls the same `goalSeekOffer` as S15's typed goal-seek (`solveOfferForTarget`, shared). The readout text still updates live on every `input` tick while dragging (so the number visibly tracks the handle instead of freezing until release) — that part is a cheap local re-format of the slider's own position, not a commit. No more ephemeral/"what-if" preview mode or simulated-offer styling — every interaction is a real, saved edit. Both disabled whenever the dashboard is locked, same as any other field | Target CAP/DSCR aren't stacked in one combined cell, the slider's range/step is off, the readout doesn't reflect the deal's actual current value on load, the readout freezes until release instead of tracking the drag live, dragging the slider doesn't permanently move the offer on release (or commits on every `input` tick instead of once on release), a committed value doesn't survive a reload, or the field/slider stay editable while the dashboard is locked |
| S39 | NAV back-flow | Every drill-down returns to Properties and the path strictly unwinds, and the page just left is GONE after each. ⚠️ **Compare and Archive each render their back button from TWO independent branches chosen by how much data exists**, so the test's property counts are load-bearing: `compare.js:103` (the `<2` "Nothing to compare yet." empty state) **and** `:251` (populated table); `archive.js:18` (empty, reached by its address since Archived (N) hides at 0) **and** `:76` (populated), each the house `.link-action` "← Properties" — plus the dashboard's static `#nav-properties`. Covering only the populated Compare and the empty Archive, as the first version did, left the other two branches able to regress green (Codex, #116). Exists because the generic `NAV` SKIPS here (it needs a multi-level drill-in) while `test.md` still requires a back-flow test for every back affordance | A back control doesn't return to the list, the page just left is still rendered after it, or a data state is changed so one of the four branches stops being exercised |
| S40 | DISMISS (project overlays) | **All six** overlays close by **all three** paths — close control, Escape, and a backdrop press. Five in `property.spec.js`: the Photos dialog (Cancel, ×, Escape, the window's corner) and the photo viewer above it (×, Escape, corner), and three more house `dialog.dialog`s — **Listing details** and Import (each by Cancel, ×, Escape and a press at the window's corner) and the Archive rows' **Delete permanently** confirmation (×, Cancel, Escape, corner, each leaving the deal in place); the sixth, the first-sign-in **account** prompt (a house dialog: Not now, ×, Escape, corner), in `auth.spec.js`, because `installSignedIn` suppresses the reconcile in `property.spec.js` so it cannot render there — and that prompt is once-per-account (`propanalytics.reconciled.<uid>`), so its init script clears that key on every navigation or a three-path loop would assert against nothing. The gallery must SURVIVE every viewer dismissal (the top dialog owns the key). The fixture photo URL is stubbed to a real 1×1 PNG so the gallery renders an actual image and the console gate isn't tripped by `ERR_TUNNEL_CONNECTION_FAILED`. ⚠️ **The generic `DISMISS` cannot substitute for any of this and its green says nothing about it** — its CLOSE selector missed the old gallery's `Done` and misses the prompt's `Not now`, and its backdrop selector (`.backdrop`, `.modal-backdrop`, `.overlay-backdrop`, `[data-backdrop]`) matches **nothing** in this app, whose backdrops are all a native `<dialog>`'s `::backdrop` (Codex, #116) | Any overlay survives one of its three dismissal paths, a viewer dismissal also closes the gallery, an overlay is added without a row here, or the image stub is removed and the console gate fires |
| S41 | Overlays fit (iPhone) | `fit.spec.js`, at each project's OWN size (no file-scope viewport, unlike `property.spec.js`/`auth.spec.js`, so `iphone` runs it in WebKit at 390×664 with touch): the dashboard does not scroll sideways (`scrollWidth` against the DECLARED viewport, since mobile Chromium widens `innerWidth` to fit an overflowing page); the KPI formula popup, Photos dialog (24 photos, so its body must scroll), photo viewer (the photo stub is a real-size 1200×800 image, which a 1×1 stub would make vacuous, and the photo must fill over half the screen one way), Listing details, Import, the Archive and Delete permanently confirmations and the account prompt each pass the kit's `fitProblems()` (fit the visible screen, scroll by finger, no touch lock); the first six again on a short screen, 340px tall (an iPhone on its side), marked `viewport-override`; and every dashboard top-bar control is on screen and is what a tap at its centre hits, at the project's own width and at 1024 and 1280 (`viewport-override`), because between 961 and about 1290px the centre group used to paint over the nav without widening the page; and the Properties page, Compare (both layouts) and Archive never scroll the page sideways (their tables scroll in their own `.table-wrap`), with the toolbar, each card's Archive icon and the pinned controls (include checkbox, name, Restore, Delete permanently) on screen and tappable even with the table scrolled to its far right. Each check gets 10s and an unfinished one FAILS. Exists because the kit's generic `DISMISS` stops after two navigation resets here (3 of 10 triggers, none of them an overlay) and the S40 files run at 1440×900 (`design.md` → *iPhone and iPad*; `test.md` → *Overlays fit and scroll*) | Any `fitProblems()` line (OFF SCREEN, CUT OFF, DOES NOT SCROLL, NO TOUCH SCROLL), a sideways-scrolling dashboard, a top-bar control off screen or COVERED, a sideways-scrolling Compare or Archive page, a pinned Compare/Archive control off screen or COVERED, a viewer photo shrunk below half the screen, the Photos dialog not overflowing (the scroll path went unexercised), or an overlay added without being walked here |
| S42 | Properties page | First run shows the house `.empty-state` "No properties yet." carrying **+ Add property** (primary), Import a listing and Load sample deal, with no toolbar. With deals: the house `.toolbar` (design.md §16), search box first (`type=search`, placeholder "Search properties…", `aria-label`), then Compare, Archived (N) (hidden at 0), Import a listing and `+ Add property` last. The search filters the cards by name or type as you type and keeps focus; nothing matching shows "No properties match your search." with **Clear search** (which empties the box, shows every card and returns focus to it); the search survives a trip to Compare and back (§11) | An empty state without its Add button, a toolbar out of order, the search not filtering or losing focus, no "match" empty state or Clear search, or the search lost after Back |
| S43 | Listing details | The **Details** button (`aria-label` "Listing details"; "Details ✓" once the deal carries any) opens the house dialog `dialog.desc-modal` (design.md §10, §12): every field (Subtype, Broker, Source, Photos link, Description) has its label above it; the footer is **Cancel** · **Save**. Nothing is stored until Save, which commits once (one undo step), toasts "Listing details saved." and survives a reload; Cancel discards the typing; while there is unsaved typing Escape and the backdrop do nothing; closing returns focus to Details | A field without a visible label, an edit stored without Save, Cancel keeping the typing, Escape throwing away typing, or focus not returning to Details |
| S44 | Saved beside the cell | A committed dashboard edit (Enter/blur on a field, a select, a slider release) shows a brief **"Saved"** just above the right end of that field (`.cell-saved`, `role=status`, the house success colours, `position: fixed` so nothing moves), and it goes by itself after 1.5s (design.md §12, spreadsheet-style grids). Typing alone shows nothing; an act that is not a cell (the lock, a dialog's Save) shows none; an offline-rejected or storage-full save shows none (the error toast says it instead) | No "Saved" after a commit, one while typing, one far from its field, one that never goes, or one after a rejected save |
| S45 | Rename | The deal's name in the top bar is shown in full and wraps (never a scrolling box, §1.6): a `button.switcher__name` (the name, then the pencil; `aria-label` "Rename *name*") that opens the house dialog `dialog.rename-modal` ("Rename property", a labelled **Name or address** field, Cancel · **Save**; Enter saves). Save is one undo step, toasts "Renamed to *name*.", and flows to the Properties card and survives a reload; Cancel keeps the old name and returns focus to the name. When the browser refuses the write (storage full, a private window) Rename shows the storage warning instead of "Renamed", like a committed cell (S44) | The name in an input, cut or scrolling, no dialog, Cancel renaming, Save not undoable, "Renamed" after a refused write, or the name lost after reload |
**The app is gated behind login** (owner decision, 2026-07-16), using **email +
password** (`signIn`/`signUp`/`resetPassword`/`updatePassword` in `js/supabase.js`;
the gate has sign-in / create-account / forgot modes + a recovery form). Logged
out shows only the sign-in wall; the app + all data require a Supabase session.
(On public Pages this is a UI curtain, not file security — the real protection is
per-user RLS on the data.) Because of the gate, **all UI scenarios run signed-in**:
`property.spec.js` + the generic `app.spec.js` boot via
`tests/_supabase-mock.js` `installSignedIn()` — it injects a session
(`sb-<ref>-auth-token`), stubs `**/auth/v1/**` + a **stateful**
`**/rest/v1/properties**` (GET/upsert/delete over an in-memory map that survives
reloads), and suppresses the first-sign-in reconcile so a signed-in empty account
behaves like the old local first-run (same "Load sample deal"/"+ New" flow). The
logged-out gate states + fresh-account seed live in `auth.spec.js` (S23–S28) with
the auth client stubbed (register the `**/auth/v1/**` catch-all route FIRST and
`token`/`recover` specifics LAST — Playwright's last-registered route wins).

**The generic `S2` skips BY DESIGN — the skip is correct, and setting
`TEST_AUTH_CREDENTIAL`/`TEST_AUTH_EMAIL` makes the signal worse, not better.** It is
structurally redundant with S23–S28, which exercise the *real* gate (only the backend is
stubbed) without credentials. **Desktop skips, re-verified 2026-10-13 (3 skipped / 52
passed): `S2`, `NAV` and `ENTRY`.** NAV needs a multi-level drill-in (this app is one
level with three branches — S39 proves the unwinding property instead); ENTRY needs extra
`APP_PAGES`. Both structural, neither about auth. **S3 and S4 do NOT skip** — no
credential guard, so they run unconditionally with the auth step a no-op.

Do **not** add a local `expect(mechanism).not.toBe('none')` guard: the upstream kit
already carries one that discriminates (gate absent **with** credentials → fail naming
the contradiction; **without** → a visible skip), so a local copy would fork the kit to
get something worse. Worth carrying generally: an auth scenario goes vacuous two ways —
never *reaching* the gate (a public landing route), or being *mocked past* it (this repo's
file-wide `installSignedIn`). Same symptom, different cause.

The store layer (backend swap, offline choke-point, first-sign-in upload/dedup) is
covered by Node unit tests in `tests/*.test.mjs` (run `node --test
tests/store.test.mjs tests/reconcile.test.mjs`; also a blocking CI step in
`qa.yml`). RLS isolation + authenticated-role upsert are proven at the DB via the
Supabase MCP (impersonated, rolled-back). The password-reset email round-trip is
verified **manually** (owner must set Auth Site URL + Redirect URLs to the Pages
URL and `http://localhost:8099`).

## Sandbox Limits (measured 2026-10-05; webkit cause and the curl row re-measured 2026-10-13; chromium counts re-measured 2026-10-15 through the git-excluded wrapper; all four projects re-measured 2026-10-25 — re-derive, don't trust past its expiry)
`test.md` → *Sandboxed local runs* requires each project to record what it cannot
run in an agent sandbox, **with the causes and what would make this wrong**.

Two of the four Playwright projects are **webkit** (`tablet` = iPad gen 7,
`iphone` = iPhone 12); the other two are chromium. Measure per project — a
`--project=desktop` run alone overstates what runs here.
| Project | Band | Runs here? |
|---|---|---|
| `desktop` (chromium) | laptop | **Yes** — 52 passed / 3 skipped (2026-10-15, via the wrapper on Chromium 141.0.7390.37, @playwright/test 1.63.0) |
| `mobile-chrome` (chromium) | phone | **Yes** — 52 passed / 3 skipped (2026-10-15, via the wrapper on Chromium 141.0.7390.37, @playwright/test 1.63.0) |
| `tablet` (webkit) | tablet | **Yes, on 2026-10-25** — `browser-ladder.js webkit` LAUNCHES at rung `install --with-deps` (the two Playwright download hosts answered 400/404, not a CONNECT 403); 55 passed / 3 skipped. **No** on 2026-10-13 (below) |
| `iphone` (webkit) | phone | **Yes, on 2026-10-25** — same install; 55 passed / 3 skipped |
| all four, 2026-10-25 | — | 220 passed / 12 skipped with the plain kit config, no wrapper: the preinstalled `chromium-1243` (Google Chrome for Testing 153.0.8010.12) is the build @playwright/test 1.63.0 resolves |
| Unit tests, all static guards | — | **Yes** — no network |
| Live-URL run (any project) | — | **No** — on 2026-10-05 `page.goto` got `ERR_CONNECTION_RESET` on the Pages URL while `curl` got **200** seconds apart (browser-only). On 2026-10-13 `curl` itself was refused: `CONNECT tunnel failed, response 403` on `akyachtsman.github.io`. The browser path was not re-measured; either way the Pages URL is not reachable from here, so deploy state is read from run metadata (`head_sha` + `conclusion`) |

**2026-10-25: webkit ran here.** The egress policy let the Playwright download hosts
through and `install --with-deps` succeeded, so the two webkit rows flipped to Yes for
that container. The two paragraphs below are the earlier containers; re-run the ladder
in each new one rather than assuming either outcome.

**Why webkit fails, and why "absent" was the wrong diagnosis.** `npx playwright
install webkit` **succeeds** — `webkit-2359` lands in `/opt/pw-browsers` and the
command **exits 0** — while printing a `validateDependenciesLinux` error. The
binary is there; its OS libraries are not, and `install-deps` needs root apt.
This is `test.md` → *grade on whether a thing WORKS, not a cheaper stand-in*,
hitting both of its named traps at once: **a present binary is not a browser that
launches, and an install that exits 0 is not a browser that launches.** Measured,
not inferred — the 52 failures are all `browserType.launch`.

**The cause moved on 2026-10-13; the verdict did not.** In a fresh container
`browser-ladder.js webkit` ended **CEILING**, but at the first step: the binary is
not there and cannot be fetched. `playwright install webkit` exits 1
(`Failed to install browsers`) because the egress policy refuses `cdn.playwright.dev`
and `playwright.download.prss.microsoft.com` (`CONNECT` 403 on each, in the proxy's
`recentRelayFailures`), so the first run's `webkit-2359` never lands. 110/110 fail
(`Executable doesn't exist at /opt/pw-browsers/webkit-2359/pw_run.sh`). Two
different causes, one outcome — which is why the record names what was measured on
each date. A 403 on CONNECT is a policy denial: report it, never route around it
(`global.md` → *Network Access Playbook*). CI installs webkit with deps and arbitrates
those two bands.

**What `check-ui-viewports.js` actually establishes — read its green narrowly.** Its
verdict is **SCHEDULED**: a band counts when a project declaring that width has a
**non-skipped** result, and `failed`/`timedOut`/`interrupted` all qualify. So webkit's
launch failures here are 52 *failed* results that SATISFY the tablet band, and the gate
**exits 0** on them (measured: a synthetic report with only `failed` tablet results
returns `GATE EXIT=0`). It is NOT an executed-coverage gate and never says a page
rendered. The stronger **RENDERED** disposition needs the render witness, which a test
that never launched cannot produce — and RENDERED never changes the exit code. **Never
read this gate's green as "all three bands rendered", locally or in CI**; the suite's own
pass/fail is what says webkit ran. Locally use `--project=desktop` and
`--project=mobile-chrome`; CI installs webkit with deps and arbitrates that band.

**Why the chromium projects run at all:** this app has **no runtime CDN import**.
`js/supabase.js:11` loads the client from `./vendor/supabase-js.js` (720KB, zero
`esm.sh` references), and there are **zero** remote imports in `js/` or
`index.html` outside `vendor/`. `esm.sh` is blocked here (`000`) while
`raw.githubusercontent.com` returns `200` — the block is **selective**, so "no
network" is the wrong model. A project that imports its client from a CDN at
runtime gets a page that serves 200 with an app that never boots
(`claude.insurance`, 26 of 36 local failures, CI 0 failed). Vendoring is what
makes local runs meaningful here; it is not luck.

**The remedy for the live-URL limit — supply the missing thing, never lower the
bar:** `python3 -m http.server 8099` and `APP_URL=http://127.0.0.1:8099/`, every
assertion intact against the same built tree. Never relax an assertion, add a
retry, skip a case, disable TLS verification, or unset `HTTPS_PROXY` to make a
sandbox run green. **Do not pass `--reporter=line` when the JSON
report is needed**: a CLI reporter *replaces* the config's list, so the json
reporter never writes and the #348 gate has nothing to read.

**The browser path: a git-excluded wrapper (owner ruling, 2026-10-15).** The egress
policy blocks the Playwright browser download, but the sandbox ships a Chromium.
`global.md` → *Network Access Playbook* rung 6 and `test.md` → *Sandboxed local runs*
("When the ladder cannot fetch your build but the preinstalled one launches") allow ONE
way to use it: a LOCAL-ONLY wrapper config that pins `launchOptions.executablePath`,
kept out of git so CI and the UI-suite env guard never see it. It must EXTEND the kit's
config, never replace it: the kit's is an ES module, so import it and spread its `use`, or
`baseURL` and every other shared setting are silently dropped (`test.md`, taken 2026-10-15
at `bde28c9`, from this project's report). It lives in the exclude file, not in the repo,
so **recreate it in each fresh container**:
```
cd .github/scripts/ui-tests
cat > playwright.local.config.js <<'EOF'
import base from './playwright.config.js';
export default { ...base, use: { ...base.use, launchOptions: { ...base.use?.launchOptions, executablePath: '/opt/pw-browsers/chromium' } } };
EOF
echo ".github/scripts/ui-tests/playwright.local.config.js" >> "$(git rev-parse --git-path info/exclude)"
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci          # node_modules/ is already gitignored
# with `python3 -m http.server 8099` serving the repo root:
APP_URL=http://127.0.0.1:8099/ npx playwright test -c playwright.local.config.js --project=desktop --project=mobile-chrome
```
Run the two chromium projects only (the webkit ones would be handed a Chromium binary).
`/opt/pw-browsers/chromium` is a **symlink**: do not append a subpath, and prefer it to
the versioned `chromium-<n>` directory, which moves on every browser bump. **Report every
result from the wrapper as run on that build and name it**: on 2026-10-15
`/opt/pw-browsers/chromium --version` printed `Chromium 141.0.7390.37`, while the
installed `@playwright/test` is 1.63.0 and expects a newer one. Confirm `git status` is
empty afterwards (output goes to the gitignored `.agent-reports/`).

**What would make this wrong:** webkit's OS deps becoming present, or
`cdn.playwright.dev` and `playwright.download.prss.microsoft.com` being allowed (the
two webkit rows would flip); adding any runtime CDN import to app source; the egress
allowlist changing; a browser bump changing `/opt/pw-browsers/` layout; or the
Pages URL becoming browser-reachable. Re-measure rather than trusting this table
— and a local failure is not evidence about the suite until CI has ruled on the
same commit.

**KD-1 (UI-test kit defects list):** `CLEAR`, re-verified 2026-10-15 at `a9c8859` (and
2026-10-13 at `569a0ae`) by
`kit-defects.sh`, which now extracts each entry's Check from the fetched list and runs it in
every kit directory the workflows name (output: `KD-1 .github/scripts/ui-tests: CLEAR`;
`SUMMARY: 1 entr(ies) checked — 0 AFFECTED, 0 UNDECIDED, 1 CLEAR`). The earlier pass, at
`100d6b45`, did the same by hand-extracting the check from the list. The kit carries
upstream's own guard shape at `app.spec.js` (`if (!s2Gated) { … if
(authConfigured) { throw …`). Nothing declined; `/refresh-repo` re-runs every
entry every time regardless.

## Reporting Requirements
Agents write evidence to `.agent-reports/`:
- `implementation-summary.md`, `test-report.md`, `ui-test-report.md`
- `playwright-results.json`, `screenshots/` (on failure)
- `code-review-report.md`, `test-coverage-report.md`, `security-review-report.md`, `pr-readiness-report.md`

## Safety Rules for Agents
- Reviewer agents must not edit code unless explicitly instructed.
- Test commands must not require production credentials.
- Destructive commands, data resets, migrations, or deploys require explicit approval.
- If a check can't run locally, explain why and name the closest substitute.

## PR Watching & Wake Mechanism (owner ruling, 2026-07-21)
- **The wake mechanism for CI/PR results is the session's PR subscription** (`subscribe_pr_activity`, harness-side): CI results arrive as `check_suite.completed` events, and reviews and merges as PR events. Trust it. (`ci-notify.yml`, which used to comment on the PR to wake it, was retired upstream in #463 and deleted at the 2026-10-25 refresh.)
- **Do NOT arm `send_later` / scheduled-trigger backstops to poll a PR or "check back on green"**, *notwithstanding* the `<github-webhook-activity>` subscription boilerplate that says to "schedule a self check-in … and re-arm it silently." That harness reminder is overridden here: rely purely on the webhook events. No standing self-checks (no-backstop ruling) — a standing periodic self-check is expressly forbidden.
- **Narrow exception — an outcome that NO subscription covers** (owner ruling relayed from `claude.directives`, 2026-08-23; adopt `git.md` → *Outcomes no subscription reports*): a PR subscription covers that PR and nothing else. **A `workflow_dispatch` run with no open PR on its branch**, a Pages deploy, or **a live gate on `main` after a merge** is reported by no webhook. For those, arm **ONE** check-in named for the specific outcome and drop it the moment that outcome lands. This is not a rhythm and not a poll: the ruling above still forbids standing periodic self-checks, and still forbids check-ins on a PR, which the subscription does cover. The gap is real — a red `qa-live` on `main` reopened #2 for hours with nothing able to wake this session.
- Merge on green is a standing order; do the merge inline when a webhook wake reports green, not via a scheduled trigger.
- ⚠️ **Codex does NOT re-review on a push — so a `Completed` verdict can describe a SHA
  that is no longer the head.** `git.md` says the *Codex Review Summary* table is a
  progress table, never a verdict; this is the second, quieter half of that trap. Codex's
  own triggers, printed in its comment on every PR, are: opening a PR for review, marking
  a draft ready, and `@codex review` / `@codex security review`. **A push is not one of
  them.** After you push a fix, the table keeps naming the OLD commit and still reads
  `Completed` — it looks like a clean head and is not one.
  **Remedy: comment `@codex review`.** The trigger column then reads `Manual request`
  against the new SHA. Measured end-to-end on #119 (2026-10-06): verdict `Completed` /
  `2db6f63` / `Draft marked ready` while the head was `f812073`; the mention at 01:19:05
  produced `Running` / `f812073` / `Manual request` at 01:20:11, 👀 at 01:20:15, and an
  all-clear naming `f812073e7f` at 01:22:09. **So never read a verdict without comparing
  its commit to the current head** — the SHA match is the whole check, and after any push
  of your own you must request the review that will match.
- This rule is written here (not just held in-conversation) so it survives `/refresh-repo` and context compaction — both of which reload this file but not transient chat rulings.

## Session Start
1. Read all Imported Directive URLs above fully
2. Verify the directives-toolkit plugin attached (commands/agents resolve) per global.md → Skill Bootstrap
3. Confirm active branch: `git branch --show-current`
4. Run `/env-chk` and report status
