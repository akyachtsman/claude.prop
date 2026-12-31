# Application Architecture — Property Analytics

Single-page app, plain HTML/CSS/JS ES modules, no build (static tier).

- `index.html` — app shell: top bar (brand + property switcher, verdict with its reason, and Edit
  on the dashboard + static nav: Home, Analysis, Properties, Targets, Markets, then a ⋮ menu: Backup · Load backup · account) and
  `<main id="view">`; loads `styles/components.js` (`defer`) then `js/app.js`. JSON export/import is
  labelled **Backup** / **Load backup**, so "Restore" means only bringing an archived deal back
  (`design.md` §2) and only "Import listing or rent roll" reads as an import (it takes an offering memorandum too).
- `js/app.js` — the hash router (`#/` Home, `#/analysis`, `#/properties`, `#/p/:id`, `#/report/:id`, `#/shared/:token`, `#/compare`, `#/archive`, `#/owned`, `#/markets`, `#/targets`) + shared state.
  `markPlace()` marks the top bar's link for the place you are in (`aria-current`); a deal's page is Analysis; Compare, Archive and Owned mark Properties.
  `#/analysis` is replaced by the address of the deal looked at last (`lastDeal()`, kept on the device).
  `router()` gives `#view` the house `page` class on `HOUSE_ROUTES` and the sign-in wall, and
  `dash-page` on the dashboard.
- `js/views/import.js` — `importer(app)`: the Import box, saving what was read, and a listing that is here already. The app hands it
  what is its own (`saveNew`, `openChanged`, the Undo step). `js/views/backup.js` — Backup and Load backup.
- `js/views/home.js` — Home, where the app opens: a house card for each place with what is in it now, then the active
  deals' next steps (`nextSteps()` in `js/property.js`), soonest first. The Targets count is `account.prospects.countNew()`.
  With no deals it shows `firstRun()` from `list.js`.
- `js/views/list.js` — the Properties page: the house toolbar (`design.md` §16: a `type=search`
  box filtering cards by name or type as you type, Show, Sort by, Compare `#nav-compare`, Buying criteria, Archived (N)
  `#nav-archive` (hidden at 0), Import listing or rent roll, then `+ Add property` `.toolbar-add` at the right)
  over a `.grid` of house `.card`s (the title is the `.card-open` button stretched over the card;
  the archive-box icon top-right). The search survives a trip to Compare/Archive and back. The
  toolbar is not shown on the dashboard or the Compare/Archive drill-downs: those two return via their
  own "← Properties" link (Targets and Markets are places in the top bar and have none), which keeps back-navigation strictly unwindable (proven by S39, not by
  the generic `app.spec.js` NAV invariant, which skips here).
- `js/views/{home,dashboard,list,compare,archive,owned,markets,targets}.js` — the views. The dashboard's parts: `fields.js` (every
  field and card), `kpi-strip.js`, `proforma.js`, `dashboard-media.js`, `dashboard-checks.js`,
  `dashboard-rollover.js` (lease rollover and re-leasing) and `dashboard-dialogs.js` (lender view, and what the dialogs share). `verdict-pill.js`, `criteria-form.js` and
  `rule-list.js` (pass-or-fail rules, for a deal and for a market) serve several.
- `js/views/archive.js` — archived deals (`prop.archived === true`) as rows in the exact Compare
  "Table" layout (reuses `METRICS`, `bestWorst`, `metricCells`, `prospect`, `metricsCache` and the
  sort helpers exported from `compare.js`), with per-row Restore/Delete. Archiving hides a deal
  from the Properties list, Compare and the dashboard switcher without deleting it. Reached from
  the toolbar's **Archived (N)**; a card is archived by its archive-box icon, confirmed in
  `House.confirm` ("Archive *name*?"), toast "*Name* archived." (`design.md` §7). `archived` is
  the only state; fixtures omit it (falsy = active), so S5 is unaffected.
- `js/views/targets.js` — Targets: listings found on LoopNet and Crexi, before they are deals. One
  table per status tab (New, Kept, Dismissed, Added), best loan coverage first, reusing Compare's
  sort headers and table styles. Read from the account on every visit (`account.prospects` →
  `prospectOps` in `js/cloud.js`), never cached on the device, so it needs a sign-in. The app only
  changes a row's `status` and `property_id`. Add to my properties saves a normal deal whose id is
  `target-` + the prospect's, so a second press can never make a second deal. The listing is
  marked Added only once that deal is in the account (`store.landed(id)`).
- `js/prospects.js` — pure: `prospectKey()` (one property on two sites is one row: street number,
  street name, unit, city), `coverage()` (cap rate against the buying criteria's loan), `prospectDeal()`,
  `atYourPrice()` (FR-60: the Kept tab's mark, and the line `js/views/home.js` counts from `fetchAll('kept')`).
  Unit-tested in `tests/prospects.test.mjs`.
- `.github/scripts/prospects-sql.mjs` — run by hand or by the weekly run, never by the app or CI:
  turns listings (JSON, kept out of this public repo) into the one SQL statement that loads
  `public.prospects`. A listing already there keeps its status, its deal and its first-seen date. A new price, and a
  return after three weeks unseen, is added to its `history`. A link's `capPrice` is the price its cap rate
  was stated at, and stays when a later price comes without a cap rate; a new listing number starts over.
- `.github/scripts/rates-sql.mjs` — run by hand or by the weekly run, never by the app or CI: reads the 10-year
  Treasury and the 30-year mortgage from their official files and prints the one SQL statement that puts today's
  rates in the owner's settings row (`app-settings` in `public.properties`, `market.conditions`), dated `ratesAsOf`.
  It touches no other field, and stamps a new version, so an open tab reloads instead of saving over it.
  `--preview` prints a statement that only shows the change. Unit-tested in `tests/rates.test.mjs`.
- `js/model.js` — **pure calc engine** (the fidelity core): `compute(property)` → every KPI +
  5-year pro-forma. Mirrors `specs/property-dashboard/workbook-model.md` with the user-approved
  corrections in its fidelity note 3 (years 2 to 10 grow NOI, never the loan payments: `proforma.noi`, `proforma.debt`). A loan with no years leaves `debtKnown` false and what needs its payment NaN, never $0.
  No DOM/storage; unit-testable.
- `js/escrow.js` — pure: the deposit, dates and papers of a deal under contract (`prop.escrow`, absent until saved), read
  through `escrowOf()`. Its open dates join the typed step in `nextSteps()` (`js/property.js`). The dialog is
  `js/views/dashboard-escrow.js`, opened from the Progress card.
- `js/releasing.js` — pure: `releasingCost()`, what the leases ending in the 5-year hold cost to re-let, by year, against
  `proforma.operating` (FR-41). Its numbers are `criteria().releasing` or the deal's own `prop.releasing`. The dialog is
  `js/views/dashboard-rollover.js`, from the Income card.
- `js/repairs.js` — pure: `repairsPlan()`, the big repairs and the yearly set-aside with `releasingCost()`'s years against the
  cash flow (FR-61). Kept as `prop.repairs`, absent until saved, read through `repairsOf()`. Its part of the Lease rollover
  dialog is `js/views/dashboard-repairs.js`; the dialog owns Save.
- `js/owned.js` — pure: `portfolio()`, the Closed deals added together (FR-42), and `ownedProperty()`, one of them against
  its plan. What the owner typed in is `prop.owned`. The page is `js/views/owned.js` (`#/owned`), from Home and the
  Properties toolbar (`#nav-owned`, hidden at 0).
- `js/dealfiles.js` — pure: the files kept with a deal (FR-65): what may be kept, its path, and how a deal names one, in
  `prop.log.files` or as `file:<path>` in `prop.media.photos`. `js/filestore.js` sends, opens and deletes them (`settleFiles()`, straight after a save) through
  `account.files` (`fileOps` in `js/cloud.js`); `showPhoto()` draws any photo, kept or linked. `js/views/upload-box.js` is the box
  and what a dialog's Save does with it. Import's review keeps the document it read the same way.
- `js/plan.js` — pure: `keepPlan()`, the copy of a Closed deal's inputs (`prop.plan`), taken by the store's `save()` whichever
  screen it came from, and `planned()`, the deal on that copy, for `compute()` (FR-64). Owned alone reads it.
- `js/log.js` — pure: a deal's dated notes, kept files and document links (`prop.log`, absent until saved), read through `logOf()`
  (FR-46). The dialog is `js/views/dashboard-log.js`, from the Progress card.
- `js/views/map.js` — the map (`#/map`), from Properties (`#nav-map`) and Targets (`#targets-map`): Leaflet 1.9.4
  (`js/vendor/leaflet.js`, `.css`, unchanged from npm, loaded only by this page) over OpenStreetMap. What goes on it is
  `js/places.js` (pure); where an address is, `js/geocode.js`, only on the button ([SECURITY.md](SECURITY.md)). Kept in the
  settings as `places`: `{ [address]: [lat, lng] | null }` (FR-52).
- `js/lease-terms.js` — pure, imports nothing: a tenant's `increase`, `pays` and `billCap` (absent until typed in), read by
  `compute()` as `billedBack()` and `ownGrowth()` (FR-51). The dialog is `js/views/dashboard-leases.js`, from the Income
  card. A cap bends the line `js/most.js` solves, so it searches those deals.
- `js/report.js` — pure: `buildReport()`, the deal as formatted text for someone else (FR-56), holding only the ticked
  parts, so nothing left out is on the page; `PARTS` lists them, `own` ones starting off. A new part is one entry there.
  The page is `js/views/report.js` (`#/report/<id>`), from the Progress card; its ticks live in `app.js` `reportPicks`
  while it is open, and printing hides everything but `.report`. `js/views/report-sheet.js` draws the sheet, also for a
  link: `js/views/share.js` is the Share a link dialog and the visitor's page (`#/shared/<token>`), which `router()` shows
  before the sign-in wall. Links go through `shareOps` in `js/cloud.js`; what comes back passes `readReport()`.
- `js/letter.js` — pure: `letterText()`, a letter of intent in plain text from the deal and `prop.letter` (absent until
  saved; its `text` holds hand-edited words, '' otherwise) (FR-50). The dialog is `js/views/dashboard-letter.js`, from the
  Progress card; printing shows only `.letter-print`.
- `js/stabilized.js` — pure: `stabilized()`, the deal full at market rent beside today (FR-49), on `usualTerms()` from the
  linked market with the deal's own (`prop.stabilized`, only what differs) over them. The dialog is
  `js/views/dashboard-stabilized.js`, from the Income card.
- `js/aftertax.js` — pure: `afterTax()`, each year of the hold after income tax (FR-48), from `proforma.operating`; the
  typed terms are `prop.tax`, absent until saved. The dialog is `js/views/dashboard-aftertax.js`, from the Assumptions card.
- `js/exit.js` — pure: `sale()` at the end of each year 1 to 10, and `refinance()` in the chosen one (FR-53), from
  `proforma.operating` and `remainingBalance()`; the typed terms are `prop.exit`, only what differs from `usualExit()`.
  The dialog is `js/views/dashboard-exit.js`, from the Pro-Forma card.
- `js/choices.js` — pure: `choices()`, an owned building held, sold or refinanced today (FR-63), from its `ownedProperty()`
  row, today's loan (`js/markets.js`) and `newLoan()` in `js/exit.js`, which sizes both features' loans. A table on Owned.
- `js/cash.js` — pure: the fees line by line (`offer.feeLines`, absent until filled in; `offer.fees` is the "Other" line),
  `feesTotal()` for `compute()`, `cashNeeded()` and `cashFit()` against the criteria's `cashToInvest` (FR-47). The dialog
  is `js/views/dashboard-cash.js`, from the deal strip.
- `js/split.js` — pure: `splitDeal()`, the pro-forma's cash and Sell or refinance's sale split with partners: a preferred
  return, then a share of the rest (FR-66), kept as `prop.split`, absent until saved. `ownCash()` in `js/cash.js` is your part of
  the cash, what `cashFit()` is asked about. The window is `js/views/dashboard-split.js`, opened from Cash to close and above it;
  `splitReport()` is its part of the report.
- `js/quotes.js` — pure: lenders' quotes for Loan 1 (`prop.quotes`, absent until saved), the deal's figures on each through
  `compute()`, and `onQuote()`, the deal with one as its Loan 1 (FR-54). The dialog is `js/views/dashboard-quotes.js`, opened
  from Lender view, so the page has no button for it.
- `js/exchange.js` — pure: a building sold (`prop.sold`, absent until typed in) and its 1031 exchange: `exchangeOf()` the
  45-day, 180-day and tax-return dates and what a replacement has to cost, `exchangeSteps()` for `nextSteps()`, and
  `replaces()`, what a price means for the exchanges still open (FR-67). `isSold()` is in `js/property.js`; a sold deal is
  not `isOwned()`. The dialog and the Sold table are `js/views/owned-sold.js`, on Owned.
- `js/calendar.js` — pure: `calendarEvents()`, the open next steps plus, for owned deals, leases ending and loans due, and
  `calendarFile()`, the `.ics` text (FR-45). The button is `headWithCalendar()` in `js/views/home.js`, on Home and Owned.
- `js/most.js` — pure: `mostToPay()`, the highest offer that still clears every minimum of the buying criteria, and
  which one sets it (FR-39); `atOffer()`, the deal at another price. `offerForTarget()` is the Target CAP/DSCR goal-seek, the same
  sum with one minimum. None of them changes the deal. A listing's own version is `mostForListing()` in `js/prospects.js`.
- `js/kpis.js` — the headline metrics, defined once (label, format, note, formula, verdict, which way
  is better): the KPI strip shows all 15; Compare and Archive show those with a direction, all 15.
- `js/store.js` — persistence repository behind a stable interface
  (list/get/save/remove/export/import); localStorage, or Supabase when signed in. A signed-in save
  names the version it replaces (`updatedAt`) and is refused if the deal has moved on (S47); one whose answer was lost
  counts as saved when the account holds it. `refresh()` picks up edits from other devices. `changeSettings()` makes a change to the
  settings again on the newest ones, so nothing saved meanwhile is replaced (S100).
- `js/live.js` — the one way a screen left open shows what was saved elsewhere (S97 to S99). A page or window gives `live()` what it
  reads and how it is drawn; everything on screen is read again once a minute, and on coming back to the tab or online: ids and
  versions first, the rows only when one differs. It waits while someone is in the middle of something, and `keepPlace()` puts
  the focus, scrolling, sorting and messages back. A window that only shows saved facts opens with `showWindow()`; the page
  behind it calls `fillWindow()` as it is drawn. No screen has its own timer.
- `js/criteria.js` — the buying criteria and new-deal defaults, and `verdict()`, the only judge of a deal (no verdict while a minimum waits on a loan with no years).
  Saved through the store as the reserved record `app-settings`; `router()` loads it before each render.
- `js/markets.js` — pure: today's conditions (`DEFAULT_CONDITIONS`, dated and sourced in the spec, FR-31), the
  market rules M1 to M11 with every threshold in `MARKET_BARS`, and a market's Look / Watch / Skip. Saved under
  the settings record's `market` key; `router()` loads it with `setMarketData()`. A deal points at its market
  with `prop.marketId`. Everything is typed in; nothing is fetched (NG-2). Unit-tested in `tests/markets.test.mjs`.
- `js/comps.js` — pure: a deal's comparable sales and rents (`prop.comps`, absent until saved), the Targets listings like
  it (`similarListings()`), what they make it worth, and `parseComps()` for pasted rows (FR-58). The dialog is
  `js/views/dashboard-comps.js`, opened from Deal checks, never from the dashboard itself.
- `js/around.js` — pure: the flood zone and the people near a deal's address (`prop.around`, absent until looked up,
  read through `aroundOf()`, which ignores an answer for another address), and the two checks' data (FR-62).
  `js/income.js` — pure: the average household income near it, asked for only with the person's Census key
  (settings' `censusKey`). `js/nearby.js` asks FEMA and the Census Bureau, only on the button ([SECURITY.md](SECURITY.md)). The dialog is
  `js/views/dashboard-around.js`, opened from Deal checks, never from the dashboard itself.
- `js/leases.js`, `js/lender.js`, `js/csv.js` — pure: lease figures (also behind the lease checks), the
  lender's view, CSV text.
- `js/format.js` — number/date/rate formatting (editorial rules).
- `js/dom.js` — `el()` / `render()` / `toast()` DOM builder (all text via `textContent`).
- `js/checks.js` — the deal checks: pass-or-fail rules (leverage, debt yield, breakeven, stressed DSCR,
  leases, apartment expenses) from the deal's own numbers, then today's rates, then its market's figures
  (`js/markets.js`), then its address (`js/around.js`), with every threshold in `BARS`.
  Pure, unit-tested in `tests/checks.test.mjs`. `js/views/dashboard-checks.js` shows them in a dialog;
  Compare and Archive add `CHECK_COLUMNS`. They never change a KPI or the verdict.
- `js/notes.js` — workbook methodology text (verbatim).
- `js/mathinput.js` — pure Excel-style arithmetic evaluator for numeric fields
  (`evalMath` / `commitNumericInput`).
- `js/media.js` — pure photo helpers (`safeImageUrl` / `parsePhotoUrls` / `normalizeMedia`);
  `prop.media.photos` is a `string[]` of validated http(s) image URLs and kept photos (`js/dealfiles.js`).
- `js/importparse.js` — pure import helpers: `classifyImportInput(text)` (url / html / table /
  empty / unknown) and `parseLoopNetHtml(text)`. The Import box takes **either** a Crexi URL (→ the Edge
  Function) **or** pasted LoopNet page source (→ parsed in-browser from the listing's JSON-LD,
  since LoopNet's Akamai wall blocks any server fetch). Unit-tested in `tests/importparse.test.mjs`.
- `js/docread.js` — pure: a rent roll or offering memorandum → `{ info, tenants, expenses, stated, notes }` with where each was
  found (`readDocument()`), and the ticked part onto a deal (`applyReading()`) (FR-57). It works on pages of lines and cells:
  `js/doclines.js` (pure) makes them from a PDF's words or a sheet's rows, `js/xlsx.js` (pure) unzips a workbook, and
  `js/docfile.js` picks by the file's own first bytes and gives the reason when it cannot. PDFs go through pdf.js 6.5.438
  (`js/vendor/pdf.min.mjs`, `pdf.worker.min.mjs`, npm's `legacy/build` unchanged), loaded only when one is chosen.
  Nothing is saved before `js/views/import-review.js`; `takeReading()` in `js/views/import.js` saves it.
- `js/views/papers.js` — the file box Import uses (`docDrop()`), and `askForPapers()`, the step that asks for a rent roll
  once a listing is a deal (FR-59). `offerPapers()` in `js/views/import.js` runs it, for Import and Targets, on a deal with no tenant yet.
- `js/supabase.js` — the Supabase client (from `./vendor/supabase-js.js`), auth
  (`signIn` / `signUp` / `resetPassword` / `updatePassword`; the gate has sign-in, create-account
  (only while `SIGN_UPS_OPEN`) and forgot modes; the set-new-password form belongs to the tab the emailed
  link opened), `openLink()`, which finishes that link, `heldSession()`, the sign-in this browser keeps even when
  it cannot be renewed just now, and `importListing(url)`, which calls
  the Edge Function; the client saves the result through the normal RLS store.
- `js/config.js` — what a setup of the app is made of: the public Supabase URL + publishable key, `SIGN_UPS_OPEN`, and the
  parts it can go without, both on here: `TARGETS_ON` (Targets, and its listings on the map and in Comps) and
  `LISTING_IMPORT_ON` (Import from a Crexi link or LoopNet page source). Off, a part is not offered and its address opens Home (S90).
- `supabase/functions/import-listing/` — Edge Function: takes a listing URL, fetches the provider
  API **server-side** (browsers can't, cross-origin), normalizes to a property, returns
  `{ property }`. Only known provider hosts (Crexi now), from an id parsed out of the URL; never
  an arbitrary URL (no SSRF). `signed-in.mjs` asks the sign-in service who is calling: a signed-in person only.
  `crexi-facts.mjs` reads the size, lot, zoning, year, APN and ceiling height from Crexi's `details`, by label.
- `js/sample.js` — the sample deal + `EXPECTED` fixture (drives the fidelity test).
- `js/property.js` — pure record shape: `newProperty()` (the one blank-property template, used by
  `+ Add property` and the LoopNet import), `normalizeLoans()` (the Loan 2 backfill),
  `isActive` / `isArchived`, and `ESTIMATES` / `applyEstimates()` (the tax and insurance "use default"
  amounts, also applied to every imported listing). The Edge Function keeps its own copy of the shape (Deno), kept in step
  by hand. Unit-tested in `tests/property.test.mjs`.
- Spec: `specs/property-dashboard/` (spec, plan, tasks, workbook-model, research).
