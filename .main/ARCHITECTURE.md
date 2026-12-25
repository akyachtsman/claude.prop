# Application Architecture — Property Analytics

Single-page app, plain HTML/CSS/JS ES modules, no build (static tier).

- `index.html` — app shell: top bar (brand + property switcher, verdict with its reason, Undo, Redo
  and Edit on the dashboard + static nav: Properties and a ⋮ menu: Backup · Load backup · account) and
  `<main id="view">`; loads `styles/components.js` (`defer`) then `js/app.js`. JSON export/import is
  labelled **Backup** / **Load backup**, so "Restore" means only bringing an archived deal back
  (`design.md` §2) and only "Import a listing" reads as an import.
- `js/app.js` — the hash router (`#/`, `#/p/:id`, `#/compare`, `#/archive`, `#/markets`) + shared state.
  `router()` gives `#view` the house `page` class on `HOUSE_ROUTES` and the sign-in wall, and
  `dash-page` on the dashboard.
- `js/views/list.js` — the Properties page: the house toolbar (`design.md` §16: a `type=search`
  box filtering cards by name or type as you type, Show, Sort by, Compare `#nav-compare`, Markets `#nav-markets`, Buying criteria, Archived (N)
  `#nav-archive` (hidden at 0), Import a listing, then `+ Add property` `.toolbar-add` at the right)
  over a `.grid` of house `.card`s (the title is the `.card-open` button stretched over the card;
  the archive-box icon top-right). The search survives a trip to Compare/Archive and back. The
  toolbar is not shown on the dashboard or the Compare/Archive/Markets drill-downs: those return via their
  own "← Properties" link, which keeps back-navigation strictly unwindable (proven by S39, not by
  the generic `app.spec.js` NAV invariant, which skips here).
- `js/views/{dashboard,list,compare,archive,markets}.js` — the views. The dashboard's parts: `fields.js` (every
  field and card), `kpi-strip.js`, `proforma.js`, `dashboard-media.js`, `dashboard-checks.js`,
  `dashboard-dialogs.js` (lease rollover, lender view). `verdict-pill.js`, `criteria-form.js` and
  `rule-list.js` (pass-or-fail rules, for a deal and for a market) serve several.
- `js/views/archive.js` — archived deals (`prop.archived === true`) as rows in the exact Compare
  "Table" layout (reuses `METRICS`, `bestWorst`, `metricCells`, `prospect`, `metricsCache` and the
  sort helpers exported from `compare.js`), with per-row Restore/Delete. Archiving hides a deal
  from the Properties list, Compare and the dashboard switcher without deleting it. Reached from
  the toolbar's **Archived (N)**; a card is archived by its archive-box icon, confirmed in
  `House.confirm` ("Archive *name*?"), toast "*Name* archived." (`design.md` §7). `archived` is
  the only state; fixtures omit it (falsy = active), so S5 is unaffected.
- `js/model.js` — **pure calc engine** (the fidelity core): `compute(property)` → every KPI +
  5-year pro-forma. Mirrors `specs/property-dashboard/workbook-model.md` with the two
  user-approved corrections, and `offerForTarget()` (the Target CAP/DSCR goal-seek, over both loans).
  No DOM/storage; unit-testable.
- `js/kpis.js` — the headline metrics, defined once (label, format, note, formula, verdict, which way
  is better): the KPI strip shows all 15; Compare and Archive show those with a direction, all 15.
- `js/store.js` — persistence repository behind a stable interface
  (list/get/save/remove/export/import); localStorage, or Supabase when signed in. A signed-in save
  names the version it replaces (`updatedAt`) and is refused if the deal has moved on (S47);
  `refresh()` picks up edits from other devices.
- `js/criteria.js` — the buying criteria and new-deal defaults, and `verdict()`, the only judge of a deal.
  Saved through the store as the reserved record `app-settings`; `router()` loads it before each render.
- `js/markets.js` — pure: today's conditions (`DEFAULT_CONDITIONS`, dated and sourced in the spec, FR-29), the
  market rules M1 to M11 with every threshold in `MARKET_BARS`, and a market's Look / Watch / Skip. Saved under
  the settings record's `market` key; `router()` loads it with `setMarketData()`. A deal points at its market
  with `prop.marketId`. Everything is typed in; nothing is fetched (NG-2). Unit-tested in `tests/markets.test.mjs`.
- `js/leases.js`, `js/lender.js`, `js/csv.js` — pure: lease figures (also behind the lease checks), the
  lender's view, CSV text.
- `js/format.js` — number/date/rate formatting (editorial rules).
- `js/dom.js` — `el()` / `render()` / `toast()` DOM builder (all text via `textContent`).
- `js/checks.js` — the deal checks: pass-or-fail rules (leverage, debt yield, breakeven, stressed DSCR,
  leases, apartment expenses) from the deal's own numbers, then today's rates, then its market's figures
  (`js/markets.js`), with every threshold in `BARS`.
  Pure, unit-tested in `tests/checks.test.mjs`. `js/views/dashboard-checks.js` shows them in a dialog;
  Compare and Archive add `CHECK_COLUMNS`. They never change a KPI or the verdict.
- `js/notes.js` — workbook methodology text (verbatim).
- `js/mathinput.js` — pure Excel-style arithmetic evaluator for numeric fields
  (`evalMath` / `commitNumericInput`).
- `js/media.js` — pure photo helpers (`safeImageUrl` / `parsePhotoUrls` / `normalizeMedia`);
  `prop.media.photos` is a `string[]` of validated http(s) image URLs.
- `js/importparse.js` — pure import helpers: `classifyImportInput(text)` (url / html / empty /
  unknown) and `parseLoopNetHtml(text)`. The Import box takes **either** a Crexi URL (→ the Edge
  Function) **or** pasted LoopNet page source (→ parsed in-browser from the listing's JSON-LD,
  since LoopNet's Akamai wall blocks any server fetch). Unit-tested in `tests/importparse.test.mjs`.
- `js/supabase.js` — the Supabase client (from `./vendor/supabase-js.js`), auth
  (`signIn` / `signUp` / `resetPassword` / `updatePassword`; the gate has sign-in, create-account
  and forgot modes plus a recovery form) and `importListing(url)`, which calls
  the Edge Function; the client saves the result through the normal RLS store.
- `js/config.js` — the public Supabase URL + publishable key.
- `supabase/functions/import-listing/` — Edge Function: takes a listing URL, fetches the provider
  API **server-side** (browsers can't, cross-origin), normalizes to a property, returns
  `{ property }`. Only known provider hosts (Crexi now), from an id parsed out of the URL; never
  an arbitrary URL (no SSRF).
- `js/sample.js` — the sample deal + `EXPECTED` fixture (drives the fidelity test).
- `js/property.js` — pure record shape: `newProperty()` (the one blank-property template, used by
  `+ Add property` and the LoopNet import), `normalizeLoans()` (the Loan 2 backfill),
  `isActive` / `isArchived`, and `ESTIMATES` / `applyEstimates()` (the tax and insurance "use default"
  amounts, also applied to every imported listing). The Edge Function keeps its own copy of the shape (Deno), kept in step
  by hand. Unit-tested in `tests/property.test.mjs`.
- Spec: `specs/property-dashboard/` (spec, plan, tasks, workbook-model, research).
