# Spec — Property Analytics Dashboard & Comparison View

Phase 1 (specify). WHAT & WHY only — no tech stack, no implementation. Open
questions are tagged `[NEEDS CLARIFICATION]` and resolved in `clarify`.

Constitution (binding): the directives imported via `CLAUDE.md` —
`global.md` (plain HTML/CSS/JS, no local build; `textContent` for dynamic
text; evidence before assertions), `design.md` (the approved Banker Navy
contract, iPad rules, WCAG AA, editorial formatting), `data.md` (Supabase
default when a backend is added; RLS; no keys client-side), `test.md`.

Fidelity sources: `workbook-model.md` (readable model + approved deviations),
`workbook-verbatim.md` (cell-by-cell truth). The dashboard replicates the
workbook's math and every data point in full.

## Why
An investor evaluates income properties on a dozen underwriting metrics
(CAP, DSCR, NOI, IRR, NPV, WACC, cash-on-cash, a 5-year pro-forma) that today
live in a fragile Excel workbook. The workbook is single-file, easy to break,
and can't line deals up next to each other. This product turns that workbook
into a durable dashboard: enter a property's numbers, see every metric compute
live and pass/fail against the investor's own targets, save the deal, and
compare saved deals side by side to pick the winner. No competitor ships this
full metric set (WACC appears in none of the eight surveyed) plus a true
multi-property comparison — the two things this product leads on.

## Primary user
A real-estate investor underwriting small income properties (single-family
through small multifamily / mixed-use), working on a laptop
and iPad. Secondary: anyone they share a deal readout with (lender, partner) —
read-only, later phase.

## User stories
1. **As an investor, I enter a property's purchase, financing, income, and
   expense figures and immediately see all 12 underwriting metrics** so I can
   judge a deal without touching a spreadsheet.
2. **As an investor, I set my own target CAP and DSCR and see each deal marked
   pass or fail against them** so triage is instant.
3. **As an investor, I toggle which expenses count toward NOI** so I can model
   different operating assumptions (e.g. exclude taxes/insurance).
4. **As an investor, I save a property and return to it later** so my
   underwriting persists between sessions.
5. **As an investor, I switch between saved properties from the dashboard**
   (prev/next) so I can review a portfolio quickly on one screen.
6. **As an investor, I compare 2+ saved properties side by side** with the
   best/worst value per metric highlighted so I can pick the strongest deal.
7. **As an investor, I read the methodology behind each metric** so I trust and
   can explain the numbers.
8. **As an investor, I export and re-import my saved properties** so my data
   isn't trapped on one device and I can back it up.

## Functional requirements

### Inputs (all editable; every workbook input reproduced)
- **FR-1 Property info:** asking price, rentable SF, lot size, year built,
  zoning/class, HVAC age, roof age, parking, ceiling height, appraised value,
  APN, bedrooms, baths. Free-form where the workbook is free-form.
- **FR-2 Buying criteria:** minimum CAP (%), DSCR (ratio), cash on cash (%) and IRR (%), one set per
  account, applied to every deal (2026-12-25; before that, a fixed 8% / 1.25).
- **FR-3 Offer & cost:** offer price, fees, improvements.
- **FR-4 Financing — two loans:** per loan — amount is derived from offer ×
  LTV; LTV, rate, term, type (CONV or IO). Loan 2 is optional (defaults to 0%).
  - **FR-4a** Monthly payment computes per type: CONV = amortizing payment;
    IO = interest-only payment. An invalid type shows a clear error, not a
    silent wrong number.
  - **FR-4b** Loan 2 computes from its **own** amount/rate/term (the workbook's
    loan-2 formula bug is corrected — owner-approved; see `workbook-model.md`
    Fidelity note 1).
- **FR-5 Income — any number of tenants** (up to 4 until 2026-12-28, on the owner's word)**:** per
  tenant — name, SF, monthly income, lease expires, lease options. A deal starts with 4 rows and
  looks as it did until a fifth is added; past 4, each row can be removed, and on a laptop the rows
  scroll inside the card with the headings and totals in view (FR-24). Rent/SF is derived. Totals: annual total rent,
  SF-weighted avg rent/SF, total tenant SF, rent less collection loss.
- **FR-6 Expenses — 9 categories:** insurance, property taxes, CAM, HOA,
  utilities, management, maintenance, landscaping, cleaning. Each has an amount
  and an **include-in-NOI toggle**. Insurance (SF × 1.25) and property taxes
  (offer × 1.2%) seed as editable estimates, marked as estimates.
- **FR-7 Assumptions:** min opportunity cost of equity, tax rate for interest
  deduction, collection loss %, income appreciation %, capital appreciation
  %. Collection loss is live (drives rent-less-collection and DSCR — owner
  approved; `workbook-model.md` Fidelity note 2).

### Computed metrics (must match the workbook model exactly)
- **FR-8** All 12 KPIs compute and update **live on any input change, with no
  "calculate" button:** CAP, DSCR, NOI, NOI−Debt Service, NOI−Collection Loss,
  Cash-on-Cash, Annual IRR, 5Y NPV, 5Y Total Return, WACC, Return on Cost,
  1% Rule. Formulas per `workbook-model.md`.
- **FR-9** All-in cost (equity), total expense included vs. all-categories,
  per-category % of NOI, and the rollups in FR-5 compute live.
- **FR-10 Five-year pro-forma:** cashflow row, appreciation row, and combined
  row across Initial + YR1–YR5, per the workbook (YR5 returns equity), except that
  from YR2 only NOI grows and the loan payments stay fixed (owner, 2026-12-29; `workbook-model.md` Fidelity note 3).
  The combined series drives IRR, NPV, and total return. Shown as a chart
  (operating years) plus the exact table.
- **FR-11 Verdicts:** CAP and DSCR (and 1% Rule) render pass/fail against the
  targets (FR-2), by label **and** color — never color alone.
- **FR-12 Division-by-zero and empty inputs** never show `NaN`/`#DIV/0!`; they
  show `—` (no-data) per `design.md` editorial rules.

### Persistence & navigation
- **FR-13** A property can be **saved**; saved properties **persist across
  sessions** on the same device.
- **FR-14** A **property list** shows every saved property as a card with its
  headline KPIs and a pass/fail badge; selecting one opens its dashboard.
- **FR-15** The dashboard has a **prev/next switcher** to move between saved
  properties without leaving the screen.
- **FR-16** Create, edit, and delete properties. Deleting asks for
  confirmation stating the consequence.
- **FR-17 Export/import:** the full set of saved properties can be exported to
  a file and re-imported (backup / move between devices), with the markets and
  conditions (FR-31, FR-32). Loading never replaces a market already here.

### Reading a rent roll or offering memorandum (added 2026-12-28)
- **FR-57** Import listing or rent roll, on Properties, takes a document the person holds: a PDF, an Excel
  workbook (`.xlsx`), a CSV file, or a table pasted from one. It is read in the browser;
  the file is then kept with its deal, unless that is unticked (FR-65). What was read is shown before anything is saved: the property's
  details (address, type, size, lot, year built, zoning, parking, parcel number, asking price),
  every tenant (name, SF, rent a month, lease end, options, its own yearly increase and whether
  it pays its share of the expenses) and the yearly expenses, each with a tick, beside what the
  deal holds now. The person chooses a new property or one of their deals (the one with the
  same address is offered first) and what to take; unticked and unread values leave the deal as
  it is. Tenants are taken as the whole building: the ticked rows replace the deal's tenants,
  and lease terms the document does not give are kept from the deal's tenant of the same name.
  Rent given by the year, or by the SF and year, is turned into rent a month. Expenses given
  for part of a year (a month, a quarter, a year to date) are worked out to a whole one, and
  the review says so. A ticked expense counts in NOI, even where the deal had it switched off.
  An expense line the app has no row for is added as a line of its own. The seller's own NOI, cap rate and
  occupancy are shown beside what the deal works out to from what was read, and change no
  figure. A PDF that is pictures of pages, a file with nothing readable, and a file that is not
  one of the four kinds each say so and save nothing. Nothing is added to the property analysis
  page: on an existing deal the reading is one change, undone by Undo there. The review stays open,
  busy, until the account has the save; a refused save leaves what was read and ticked as it was.
  **Known limits** (arash, 2026-12-29: live with rare layouts unsupported; the person checks the
  figures against the document). Shown as a note in the review: a table of unit types gives no
  tenants; of several rent rolls only the longest is used; a list of tenants with no headings
  is not found; expenses with no period, or headed "T3", are taken as a year's; rents or
  expenses that miss the document's own total are flagged, not mended; so are rents under $20 a
  month, CSV rows whose figures' commas cannot be told from the cells', and a CSV's "1.500",
  read as 1,500 or as 1.5. Not noted: a rare layout may still be misread, so the figures want checking.
- **FR-59** A listing and its papers in one go (arash, 2026-12-29). Once a listing has become a deal, from
  Import or from Add to my properties on Targets, one step asks for its rent roll or offering
  memorandum. The file is read and shown as in FR-57, already pointed at that deal, so the listing's
  details stay and the tenants and expenses are filled in. Not now goes on without it: to the deal
  from Import, back to the list from Targets. Cancel in What was read asks again. A deal that has a
  tenant is not asked about, and the question goes away if the deal is not saved after all. Where the
  listing gave no price, the document's asking price is the offer too. The app never fetches the file (NG-2, and the sites' own terms): the
  step links to the listing, which the person opens. Nothing is added to the property analysis page.

### Comparison
- **FR-18** Select 2+ saved properties and view them **side by side**: every
  KPI and the key inputs, one property per column.
- **FR-19** The **best and worst value per metric** are highlighted
  (green/red), direction-aware (higher CAP is better; lower is better for cost
  metrics where applicable). No-data sinks to neutral, never "best/worst".
- **FR-20** Comparison reflects the **current saved values** of each property
  (edits to a property show in the comparison).
- **FR-21** Pass/fail against targets shows per property in the comparison.

### Deal checks and location (added 2026-12-25)
- **FR-27** Each deal is judged by pass-or-fail checks worked out from its own
  numbers, with every threshold in `js/checks.js` `BARS`: CAP at least the yearly
  loan cost; debt yield at least 9%; breakeven occupancy at most 85%; DSCR at
  least 1.15 with every rate 1 point higher. Commercial adds: leases ending
  within 24 months at most 30% of rent; rent-weighted lease term at least 3 years
  and to the first loan maturity; largest tenant at most 50% of rent. Multifamily
  adds: expenses 35% to 55% of income. A check without its data says what is
  missing and counts as neither. No check changes a KPI or the verdict.
- **FR-28** A deal carries address, city, state and ZIP, filled by both imports.

### Targets (added 2026-12-25)
- **FR-29** A signed-in user has a list of listings found on LoopNet and Crexi, one
  row per property whichever sites carry it, ranked by loan coverage: the
  advertised cap rate against a loan of 70% at 6.5% over 25 years. Each listing is
  New, Kept, Dismissed or Added. A dismissed listing never comes back as new.
- **FR-30** Add to my properties turns a listing into a normal deal carrying its
  address, price, size, year, broker and link. The advertised cap rate is noted as
  the seller's number and changes no KPI.

### Markets (added 2026-12-25)
Every figure is typed in by the person, except the rates FR-68 keeps current; the app itself fetches nothing (NG-2 stands).
- **FR-31** One saved record of today's conditions: 10-year Treasury, loan rates,
  inflation, US population and job growth, and national cap rate, rent growth,
  vacancy and construction by property type, with the date entered. Over 30 days
  old is flagged. Starting values, all from the end of 2026: Treasury and loan
  rates (Commercial Loan Direct, Apartment Loan Store; the low end of each range),
  mortgage (Freddie Mac, 24 Dec), inflation (BLS, November), population (Census
  Vintage 2026), job growth (our estimate from BLS monthly payrolls), cap rates
  (IntellCRE medians), vacancy, rents and construction (CoStar, CBRE, Cushman &
  Wakefield, Marcus & Millichap, Census, Cotality). A figure nobody publishes
  starts blank.
- **FR-68** Kept current: once a week the 10-year Treasury (Treasury.gov) and the 30-year mortgage
  (Freddie Mac) are read and saved as today's, and the commercial and apartment loan rates, which nobody
  publishes officially, move by as much as the Treasury did. The rates then carry their own date, shown over
  them in Deal checks; the national averages keep the day they were typed in, and their 30-day flag. A rate
  typed in later than the published one stands, a blank one stays blank (with the Treasury blank none is changed), and saving Market conditions by hand
  dates everything that day.
- **FR-32** A market is a place and a property type with its own figures, judged by
  eleven rules (`js/markets.js` `MARKET_BARS`). Yield: M1 cap rate at least the
  Treasury plus 2 points; M2 cap rate at least a year of payments on today's loan.
  Growth: M3 rent growth above national; M4 at least inflation; M5 vacancy below
  national and not rising; M6 construction at most national; M7 population and jobs
  growing at least as fast as the US. Cautions: M8 rent at most 30% of income and
  M9 owning at least 1.25 times renting (housing only); M10 tax plus insurance at
  most 2% of value; M11 price at most 80% of the cost to build.
- **FR-33** Verdict. Look: both yield rules or four growth rules pass, and at most
  one caution fails. Watch: a test is missed by one rule, or two or more cautions
  fail. Skip: the rest. With figures missing, a verdict is given only when they
  could not change it.
- **FR-34** Deal checks against today's rates: CAP at least the Treasury plus 2
  points; cash on cash at least the Treasury plus 3; the loan the income supports at
  1.25 DSCR and 1 point over today's rate covers what falls due early. Multifamily
  adds maintenance of at least $250 a unit a year.
- **FR-35** A deal can be linked to one market of its own type, and is then checked
  against it: CAP, price, cost to build, rent (at most 105%; under 85% is room to
  raise; only space that pays rent counts), occupancy, collection loss against vacancy, assumed growth, tax plus
  insurance within 20%; homes instead of rent and occupancy: rent for the price,
  rent within 10%, and at least 5 months of homes for sale.

### Home and navigation (added 2026-12-25)
- **FR-36** The app opens on Home: one card for each place (Analysis,
  Properties, Targets, Markets, Compare, Buying criteria, Archived) with what is in it now, then the
  deals' next steps, soonest first.
- **FR-37** Home, Analysis, Properties, Targets and Markets are in the top bar of
  every page, with the one you are in marked. Compare and Archived are inside
  Properties.
- **FR-38** Analysis is a deal's page. It opens the deal looked at last on this
  device, or the first one.

### The most you can pay (added 2026-12-28)
- **FR-39** Every deal shows the highest offer at which it still clears every minimum in
  the buying criteria, rounded down to $100, which minimum sets it, and how far it is from
  asking: on the deal's page, its card, Compare and Archive. Loans keep their loan to value,
  and property tax follows the price while its "use default" is on; everything else stays as
  entered. With no answer it says why. It changes no KPI and no offer. A listing in Targets
  with a price and a cap rate shows the price at which the seller's own income would meet the
  minimum CAP and DSCR, on the criteria's loan.

### Escrow (added 2026-12-28)
- **FR-40** While a deal is Under contract it keeps the deposit, five dates (inspection,
  appraisal, loan approval, the last day the deposit is refundable, closing) and which of
  eight papers are in. Each date joins the deal's next steps on Home, its card and the
  Properties order until it is marked done; a past one is late, in red. At any other stage
  the dates are kept but not shown.

### The cost of re-leasing (added 2026-12-28)
- **FR-41** Lease rollover shows, for each year of the 5-year hold, what the leases ending
  in it would cost: rent lost while empty, improvements per SF and a commission on the new
  lease's rent, all at today's rent, against that year's cash flow after debt, and which
  years are not covered. The four numbers come from Buying criteria (6 months, $20, 6%,
  5 years to start) unless the deal has its own. No KPI, return or verdict changes.

### Big repairs (added 2026-12-29)
- **FR-61** Under the cost of re-leasing, Lease rollover takes the big repairs a building needs in
  the 5-year hold (each a name, a cost and a year from 1 to 5; roof, heating and cooling, and
  parking lot are offered until some are saved) and a set-aside in dollars a year. Each year the set-aside goes in
  first, repairs are paid from it, and the cash flow after debt pays the rest, the set-aside and
  re-leasing; the years it does not cover are named. Costs are as typed, with no inflation.
  The day the chosen year ends is what is kept, so a repair draws nearer as time passes, as a
  lease does; one already past counts in year 1.
  A deal with no tenants has it too. No KPI, return or verdict changes.

### Owned (added 2026-12-28)
- **FR-42** Deals at the Closed stage are added together on Owned: value, debt still owed,
  equity, income after debt and one DSCR over all the loan payments; loans coming due by
  year with the balance owed then; leases ending by year across buildings. The owner types in
  the day bought, today's value, and the last 12 months' rent and expenses; with both of
  those a property is shown against its plan (FR-64). Until then the
  plan is what is added up, and it says so. A loan that has paid itself off costs nothing more.

### Hold, sell or refinance (added 2026-12-28)
- **FR-63** Owned shows each building three ways, as of today: held, what a year's income after debt is as a
  share of the equity in it; sold, what is left of its value after the cost of selling and the loans; and
  refinanced, what a new loan pays out (or asks for) after its costs and the old loans, with the income left
  after its payments. The value, debt and income are the ones Owned already shows, the last 12 months' where
  typed in, else the plan. The rate and the years it is paid off over are today's for the property's type, from Market
  conditions; the cost of selling, share of value and loan costs are those of Sell or refinance (FR-53), the
  deal's own where it has them. The loan is held to the same DSCR. Before tax, without early-payoff fees.
  Nothing is typed in or saved for it, and a deal's own page does not change.

### Targets filters (added 2026-12-28)
- **FR-43** Targets can be narrowed by lowest cap rate, highest price, type and city, in
  every tab, and stays so on that device until cleared. A listing that does not state the
  number asked about is left out and counted. Each listing says how many weeks ago it was
  first seen.
- **FR-44** A listing keeps the prices it was seen at. Its price says how far it has moved
  since the first one, and a listing seen again after three weeks or more is marked back.
- **FR-60** A kept listing whose asking price, on any site it is on, is at or under its most to pay (FR-39)
  is marked "At your price" in the Kept tab, and Home's Targets card counts them. It takes a cap rate:
  the income is that cap rate at the price it was quoted with, so a price cut that states no new
  one leaves the most to pay where it was. A cap rate stated without a price goes with the price its site was
  last seen at, else the property's. A listing none of whose sites states a cap rate now is never marked,
  one listed again under a new number without it included.

### Calendar file (added 2026-12-28)
- **FR-45** The dates can be downloaded as one calendar file: every open next step and escrow
  date, reminded a day ahead, and for owned properties the leases ending and loans due,
  reminded six months ahead. Adding a newer file moves an entry, never doubles it. Nothing is
  sent anywhere.

### Deal log (added 2026-12-28)
- **FR-46** A deal keeps dated notes (note, call, site visit, offer, counter; the last two with
  a price), newest first, and named links to its documents. Links are web addresses typed in;
  files are FR-65.

### Files kept with a deal (added 2026-12-28)
- **FR-65** A deal keeps its own files (owner 2026-12-28; it replaces the choice of 2026-11-03 to keep photos as links
  only). The Deal log's Documents take PDF, Excel, Word, CSV, text and photo files, and Photos takes JPG, PNG and WebP,
  each up to 50 MB, by dragging or choosing; links still work beside them. Files are private to the account, 5 GB in all.
  They are sent on Save, so Cancel leaves nothing behind; a photo is redrawn as a JPG (in Photos, no side over 2,400 px), which leaves out
  where it was taken. The × on an uploaded file or photo asks at once, "Are you sure you want to delete it?" (owner 2026-12-28); Save then deletes it for good, once the deal is saved without it, and Undo does not bring it back; deleting a
  deal permanently deletes its files. A document read by Import stays with its deal unless **Keep … with this property** is
  unticked. No figure changes and the deal's page has nothing new. A shared report link never carries an uploaded photo,
  and a backup holds the files' names, not the files.

### Cash to close (added 2026-12-28)
- **FR-47** A deal's fees can be split into lender points (a share of the loans), title and
  escrow, inspections, lender reserves and other. Cash to close shows the down payment, the
  fees, what is due at closing less the deposit, and the total, which is the All-In Cost.
  Fees typed as one number stay one number. Buying criteria can hold the cash there is to
  invest: every deal and priced listing then says whether it fits, apart from the verdict,
  and Properties says how much of it the open offers would take.

### After tax (added 2026-12-28)
- **FR-48** After tax shows each year of the 5-year hold after income tax, from the
  pro-forma's own cash flow: loan interest, depreciation of the building and improvements
  over 39 years (27.5 for housing), taxable income, tax at the deal's own rate, and the cash
  and cash on cash after it. The land's share of the price (20% to start) and a share of the
  building written off in year 1 (0) are typed in. A loss waits for a later year's profit
  unless the owner says it can be used at once. It is an estimate and says so; no KPI,
  return or verdict changes. The tax on a sale is not covered.

### Once full (added 2026-12-28)
- **FR-49** Once full shows today's rent, NOI, DSCR and cash on cash beside the same with the
  empty space leased and low rents raised to the market's (each on its own; apartments in total,
  and it says so, when the tenants listed are not one per rented unit), less a share held empty; that NOI
  on everything put in; and what the building would be worth at the market CAP. Market rent,
  vacancy and CAP follow the deal's linked market until typed for the deal; money still to
  spend is typed. Rents above the market and expenses stay as they are. With a figure
  missing it says which. No KPI, return or verdict changes, and there is no second copy of
  the deal.

### Letter of intent (added 2026-12-28)
- **FR-50** Until a deal is under contract, Letter writes a one-page letter of intent from it:
  price, deposit, inspection days, whether it depends on a loan, closing and reply dates, and
  that it binds neither side. The words follow the numbers until edited by hand, can be
  written again, and can be copied or printed on their own. The app sends nothing and says
  the draft is not legal advice.

### Lease terms (added 2026-12-28)
- **FR-51** Each rent-paying tenant can have its own yearly rent increase, and can pay its
  share by SF of the taxes, insurance, CAM, HOA, maintenance, landscaping and cleaning counted
  in NOI, up to a yearly cap that does not grow. This departs from the workbook, on the owner's word, and only
  where typed in: a lease's own increase replaces the deal's growth rate for that rent in the
  5 and 10 year figures, and what tenants pay back is added to NOI and every figure built on
  it. Empty space pays nothing back: Once full holds back the same share of it, and Lease
  rollover adds it to the rent lost. A deal with no lease terms computes exactly as before (S5). The dialog shows the deal
  with and without them.

### Map (added 2026-12-28)
- **FR-52** The deals, and the listings in Targets not dismissed, can be seen on a map: square
  pins for deals by their verdict, round ones for listings by loan coverage, each marked ✓, ✕ or
  ? as well as coloured, opening to its name, address, figures and link; several at one address share a pin with
  their number, opening to all of them. No address leaves the
  app until a button that says what is sent, and to whom, is pressed; each is sent once. An
  address not found, or a deal with none, is listed under the map.

### Sell or refinance (added 2026-12-28)
- **FR-53** Sell or refinance shows, for any year from 1 to 10, what a sale leaves: the price, less
  the cost of selling (6% to start) and what the loans still owe, with the profit and IRR over
  every year held, and which year's IRR is highest. It shows the same for a new loan then: its
  size, the smaller of a share of the value and what the income carries at the criteria's DSCR
  (1.25 with none), the cash taken out or paid in after the old loans and its costs (2% to
  start), and the cash flow and DSCR after. The price follows the deal's own growth rate, or a
  CAP typed in on that year's pro-forma NOI. Before tax, without early-payoff fees. No KPI,
  return or verdict changes: the headline IRR stays the pro-forma's.

### Loan quotes (added 2026-12-28)
- **FR-54** From Lender view, up to four lenders' quotes are typed beside the deal's own Loan 1
  (loan to value, rate, amortization, maturity, type, points, lender fees), and each shows the
  loan, payment, DSCR, cash needed, cash on cash, the rate with its points and fees counted
  over 5 years or until it comes due, and what is owed then, with the best in a row marked. A
  quote changes no figure of the deal until it is used; using one makes it Loan 1 and sets the
  lender points and lender fees in Cash to close, as one undo step. Every other fee and Loan 2
  stay. The page itself gains nothing.

### Deal report (added 2026-12-28)
- **FR-56** Report, on a deal's page, opens a page made to be handed to a partner or lender: the headline
  numbers, the property, the purchase and loans, the rent roll, a year's income and expenses down to cash
  flow, and the next 5 years, all the deal's own figures. The person ticks what goes in; tenant names can
  be left out. Their own view (the verdict, the most to pay, the deal checks) starts unticked every time.
  Expenses the deal does not count are named, with their amounts. It prints on its own, or saves as a PDF
  from the browser. Share a link stores that page as it is and gives an address anyone can open without signing in,
  for 30 days or until it is switched off; later changes to the deal do not show, and nothing else of the account does.
  An ended link stays listed as ended until the person removes it, which deletes the stored page.

### Plan at closing (added 2026-12-29)
- **FR-64** Marking a deal Closed keeps a copy of its numbers, and Owned takes the plan, what was paid
  and the loans from that copy, so later edits to the deal's page do not move them. Leases ending
  still follow the page as it is now. A deal already Closed gets its copy just before its next change. A move off Closed drops the copy, and closing again takes a new one.

### Comps (added 2026-12-28)
- **FR-58** A deal can be held against comparable buildings, from its Deal checks; nothing is added
  to the deal's own page. Sales (price and SF, or CAP) and rents (a month per SF, or per unit or
  home) are typed in or pasted from a spreadsheet; asking prices are the listings already in
  Targets of the same Type, half to twice the size, seen in the last year, each of which can be
  left out. The middle price per SF and CAP each say what the building is worth, beside the offer,
  with sold and asking kept apart and fewer than three sales called a hint. No comp is fetched
  from outside, and none changes a KPI, a deal check or the verdict.

### Around this address (added 2026-12-28)
- **FR-62** From a deal's Deal checks, a button looks up what is around its street address: the flood
  zone from FEMA's flood map, said in words beside its letter, and the people living within 1, 3 and
  5 miles from the 2020 Census. Nothing leaves the app until the button, which says what goes to whom,
  is pressed. The answer is saved with the deal and belongs to that address: change the address and it
  is looked up again. Once looked up, Deal checks gains a flood zone check (a high-risk zone fails, a
  place FEMA has not worked out is not judged) and, for a retail deal, one for at least 25,000 people
  within 3 miles. No KPI or verdict changes, and nothing is added to the deal's own page. With the person's
  own free Census key, pasted once in the same window, it also gives the average household income within each
  distance, from the Census Bureau's survey: all the income there over the number of homes.

### Your share with partners (added 2026-12-28)
- **FR-66** From Cash to close, a deal can be split with partners: your share of the cash, a preferred
  return a year (8% to start) and your share of what is above it (the same as your cash when blank). It
  shows your cash in, your cash each year, your part of the sale and your own IRR, beside the whole deal and
  the partners. Each year's cash pays the preferred return first; what a year cannot pay is owed, without
  interest, until a later one or the sale can. The rest is split. The sale is the one in Sell or refinance:
  it pays what is still owed, returns the cash put in, then splits. A year that loses money is paid in by
  share of the cash, and that cash earns the preferred return from the next year. Profit shares already paid
  are not taken back. Before tax. No KPI or verdict changes; with a split saved, only your share is held
  against your cash to invest. The report can show it, unticked to start. The page itself gains nothing.

### 1031 exchange dates (added 2026-12-29)
- **FR-67** A building you own can be marked sold, with the day, the price and the selling costs. It
  leaves the Owned totals and is listed under Sold; undoing it puts it back. When the sale is part of
  a 1031 exchange, the last day to name a replacement (45 days after the sale) and to close on it
  (180 days) join the next steps on Home and the calendar file, reminded 14 and 30 days ahead, until
  each is ticked done. When April 15 of the next year comes before the 180th day, that day is there
  too: the exchange ends then unless the tax return is extended (26 CFR 1.1031(k)-1(b)(2)). April 15
  is an individual's due date, without weekend shifts. An archived building's dates
  wait until it is restored, like its other next steps. While the exchange is open, deals not yet closed
  say whether their offer price is at least the sale price less the selling costs (one split with
  partners says instead that your share may not count), and listings the
  same for their asking price while they are New or Kept, but a listing only until a replacement is
  named or the 45 days are over. It is a planning
  estimate, not tax advice, and says so wherever the dates are explained. Nothing is added to a deal's own page.

### Methodology & content
- **FR-22** A methodology panel explains WACC, IRR, NPV, the NPV=0 break-even,
  and the discounting factor — carried **verbatim from the workbook notes**
  (`workbook-verbatim.md` rows 20–29).
- **FR-23** All copy, number, date, and rate formatting follows `design.md`
  editorial rules (whole-% , K/M suffixes, "Jun 4" dates, "—" for no data).

### Cross-cutting (constitution)
- **FR-24** Every screen matches the approved Banker Navy contract
  (`styles/tokens.css` + `styles/components.css`); the property dashboard fits
  one laptop-landscape screen without vertical scroll at 1440×900+.
- **FR-25** Works on iPad Safari (44px targets, 48px inputs, 16px+ input font,
  no hover-only); WCAG AA; `:focus-visible`; `prefers-reduced-motion` honored;
  dynamic text inserted via `textContent`, never `innerHTML`.
- **FR-26** No local build step; plain HTML/CSS/JS served from GitHub Pages.

## Success criteria
- **SC-1** For a given set of inputs, every one of the 12 metrics equals the
  workbook's value (validated against a computed fixture within rounding).
- **SC-2** Editing any input updates all dependent metrics with no explicit
  recalculate action.
- **SC-3** A saved property survives a full page reload and browser restart on
  the same device.
- **SC-4** Two properties can be compared with correct best/worst-per-metric
  highlighting.
- **SC-5** The dashboard shows all workbook data points and fits 1440×900 with
  no vertical scroll; passes the CI static + UI gates and the contrast
  guardrail.
- **SC-6** Exported data re-imports to an identical set of properties.
- **SC-7** No `NaN`/`#DIV/0!`/`undefined` ever renders for empty or zero inputs.

## Non-goals (v1)
- **NG-1** No backend / multi-device sync in v1 (local-first; Supabase is a
  planned later phase per the owner decision — data.md governs it then).
- **NG-2** (except FR-29, owner 2026-12-25, FR-58 and FR-62, owner 2026-12-28) No listing/MLS/comps/rent-estimate data import (paid APIs; out of
  static-tier scope).
- **NG-3** Lifted by FR-56 (owner 2026-12-28): a shareable report link and a printed report.
- **NG-4** (except FR-53, FR-54 and FR-63, owner 2026-12-28) No sensitivity sliders / scenario A-B / "profit if sold in year N"
  in v1 (deferred per research.md §5; would deviate from exact-workbook math).
- **NG-5** No authentication / multi-user in v1.
- **NG-6** No more than 2 loans (matches the workbook).

## Open questions
- **[NEEDS CLARIFICATION: workbook quirks]** Two workbook behaviors are
  preserved as-is but flagged (`workbook-model.md` Fidelity note 3): YR-1
  pro-forma cashflow subtracts only loan 1's payments (not loan 2); the 5Y NPV
  discounts the whole series including YR0 (Excel NPV semantics). Keep exact-to-
  workbook, or correct both? Correcting changes SC-1's fixture.
- **[NEEDS CLARIFICATION: compare capacity]** How many properties side by side
  before horizontal scroll on iPad — 3? 4? (affects column sizing).
- **[NEEDS CLARIFICATION: property photos]** The workbook has none. List cards
  can use a monogram/placeholder in v1 — acceptable, or is a photo field
  wanted?
- **[NEEDS CLARIFICATION: seed content]** Ship with the sample "1042 Maple Ave"
  deal preloaded (nice first-run), start empty with an empty-state prompt, or
  offer a "load sample" button?
- **[NEEDS CLARIFICATION: IRR no-solution]** When cashflows never cross zero
  (no real IRR), what shows — "—", "n/a", or a nearest-estimate note?

## Clarifications
Resolved 2026-07-14 (phase 2). All open questions closed; ready for plan.

1. **Workbook quirks → CORRECT BOTH** (owner decision, supersedes
   `workbook-model.md` Fidelity note 3): (a) year-1 pro-forma cashflow
   subtracts **both** loans' payments, `(pmt1 + pmt2) × 12`, consistent with
   NOI−Debt Service; (b) 5Y NPV discounts years 1–5 only and subtracts the
   initial investment **undiscounted**: `NPV = −AllInCost + Σ(t=1..5)
   CFₜ/(1+WACC)ᵗ`. This is a deliberate deviation from the Excel file's math.
   IRR and Total Return are unaffected. **FR-8/FR-10 and SC-1's fixture use the
   corrected formulas.** (Sample deal NPV moves $18,859 → $20,325.)
2. **First run → load-sample button.** Empty state with an app explainer and a
   "Load sample deal" button that inserts 1042 Maple Ave; user can clear it.
   (Refines FR-14 empty state.)
3. **Comparison capacity → 4 columns** on laptop; 2–3 on iPad with the rest
   horizontal-scrolling within the comparison table. (Refines FR-18.)
4. **Property photos → placeholder.** List cards use a colored monogram
   (property initials); no photo field in v1. (Refines FR-14.)
5. **IRR no-solution → "—"** with an explanatory tooltip when cashflows never
   cross zero. (Refines FR-8/FR-12.)
