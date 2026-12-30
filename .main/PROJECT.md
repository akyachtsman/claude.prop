# Property Analytics

<!-- Read at every start. Keep it under 8 KB; move a growing section into its own
     `.main/` file and route it from the index. -->

## Project Overview
- **Project name:** Property Analytics
- **Live URL:** https://akyachtsman.github.io/claude.prop/
- **Stack:** Static tier: plain HTML + CSS + vanilla JS ES modules on GitHub Pages (branch-source,
  no build). Data: browser `localStorage`, or per-user Supabase rows and a private file bucket under RLS when signed in
  (Supabase project "property dashboard", `yucnxlimmrgzbqtdizle`); one Edge Function, `import-listing`.
- **Build:** none
- **Uses pg_net:** no
- **Login:** the whole app sits behind an email + password sign-in ([RULINGS.md](RULINGS.md)).

## Application Architecture (summary)
Single-page app, hash-routed (`#/` Home, `#/analysis`, `#/properties`, `#/p/:id`, `#/compare`, `#/archive`, `#/markets`, `#/targets`), no build.
- `index.html` — app shell (top bar + `<main id="view">`), loads `styles/components.js` then `js/app.js`.
- `js/model.js` — pure calc engine: `compute(property)` → every KPI + the pro-forma. The fidelity core.
- `js/store.js` — persistence behind one interface (localStorage, or Supabase signed in).
- `js/views/` — home, dashboard, list (Properties), compare, archive, markets, targets.
- `supabase/functions/import-listing/` — server-side listing import (Crexi).
- Spec: `specs/property-dashboard/`.
Full file map: [ARCHITECTURE.md](ARCHITECTURE.md).

## Required Commands
| Purpose | Command |
|---|---|
| Validate workflow YAML | `python3 -c "import yaml, sys; yaml.safe_load(open('.github/workflows/qa.yml'))"` |
| Unit tests | `node --test tests/*.test.mjs` |

The unit tests are also a blocking step in `qa.yml` (`project-checks`).

## Opus-Start List (user ruling, 2026-11-16)
Work that starts on level 2 here besides the shared list (claude.directives
`.main/TOKEN_OPTIMIZATION.md` section 3).
- `underwriting`: underwriting math (CAP, DSCR, IRR)
