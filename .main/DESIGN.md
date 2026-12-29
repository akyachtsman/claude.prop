# Design — Property Analytics

The house style (`directives/design.md`) binds this project: house components, words, icons and
patterns. `.claude/directive-sync.json` → `"house_style": true`. Palette: Banker Navy
([RULINGS.md](RULINGS.md)); departures: "Exceptions" in [GLOBAL_INDEX.md](GLOBAL_INDEX.md).
A `design.md` § number, here, in the code and in the tests, keeps its number wherever it now
lives: `design.md` → *Which part to read* names the file.

## Stylesheets and the page script (load order)
- `styles/tokens.css` — every house token name with a Banker Navy value, plus the project's own
  tokens (navy structure, verdicts, chart series, `--gen-shade`).
- `styles/components.css` — the HOUSE file, verbatim. **Never edit it**: `/refresh-repo` keeps it
  current and compares it exactly.
- `styles/components.js` — the house shared page script (`House.*`), verbatim and required on a
  house-style project. **Never edit it.**
  `index.html` loads it (`<script src="styles/components.js" defer>`, before `js/app.js`); screen
  code reads it as `window.House`.
- `styles/project.css` — the project's own styles, loaded last; never restyles a house component.
  - Part 1: page base, top bar, offline banner and the dashboard with its compact components
    (`.dash-page`, `.dash-grid`, `.dash-card`, `.dash-field`, `.dash-input`, `.dash-table-wrap`).
    Keeps `.dash-page, .topbar { overflow-wrap: normal }`: the house base's `anywhere` lets the
    dashboard's grid tracks shrink below their longest word and wrap every label, which breaks S11.
  - Part 2: the screens on the house components: Compare and Archive's compact, pinned-column
    metric tables, best/worst fills and include picker; the Properties toolbar and cards; the
    dialogs' widths, field grid, Photos grid and photo viewer; the sign-in wall.
- `js/app.js` `router()` gives `#view` the house `page` class on `HOUSE_ROUTES` and the sign-in
  wall, and `dash-page` on the dashboard.

## Dashboard
- Fine pointer: compact cards, 26px fields, small buttons (Details, Photos, Undo, Redo, Edit)
  so all 15 KPIs, the deal strip and every card fit one 1440×900 screen (S11). Touch: 44px.
- The rest is the house's: words and icons, verdict pills (`.pill`), dialogs, toasts, Rename for
  the deal's name (§3 pencil, §10), the brief "Saved" beside a committed cell (§12).
- Undo and Redo are the house `undo` / `redo` icon buttons. Reading or editing is a worded
  **Edit** / **Done** button, not the §3 lock toggle: while reading, fields are plain text (S34).
- No text under 11px. Labels name the figure; units and minimums go in the note under it.

## Photos and documents
- The house upload box (§13, `js/views/upload-box.js`) in the Photos and Deal log dialogs, beside their boxes for links
  (user, 2026-12-28; before that photos were links only). Limit 50 MB, not §13's 10: an offering memorandum is often larger.
- Otherwise the house dialog (§10): Cancel and Save, × (Remove) on each photo before Save, and a read-only photo viewer above it.
- The × on an uploaded file or photo asks "Are you sure you want to delete it?" at once, though nothing goes before Save, and Save does
  not ask again (user, 2026-12-28). The × on a link or a note does not ask: it can be added again.

## Archive
- Its own `#/archive` page (an exception to §7). Restore, Delete permanently, the shared
  confirmation and the toasts follow the house pattern.

## Reference page
`index.html` (the Banker Navy look on the house components).
