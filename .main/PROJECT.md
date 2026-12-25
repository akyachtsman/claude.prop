# Property Analytics

<!-- Read at every start. Keep it under 8 KB; move a growing section into its own
     `.main/` file and route it from the index. -->

## Project Overview
- **Project name:** Property Analytics
- **Live URL:** https://akyachtsman.github.io/claude.prop/
- **Stack:** Static tier: plain HTML + CSS + vanilla JS ES modules on GitHub Pages (branch-source,
  no build). Data: browser `localStorage`, or per-user Supabase rows under RLS when signed in
  (Supabase project "property dashboard", `yucnxlimmrgzbqtdizle`); one Edge Function, `import-listing`.
- **Build:** none
- **Branch policy:** Develop on a `claude/<name>` feature branch; PRs target `main`
- **Release gate:** merge to `main`
- **Login:** the whole app sits behind an email + password sign-in ([RULINGS.md](RULINGS.md)).

## Application Architecture (summary)
Single-page app, hash-routed (`#/`, `#/p/:id`, `#/compare`, `#/archive`), no build.
- `index.html` — app shell (top bar + `<main id="view">`), loads `styles/components.js` then `js/app.js`.
- `js/model.js` — pure calc engine: `compute(property)` → every KPI + the pro-forma. The fidelity core.
- `js/store.js` — persistence behind one interface (localStorage, or Supabase signed in).
- `js/views/` — dashboard, list (Properties), compare, archive.
- `supabase/functions/import-listing/` — server-side listing import (Crexi).
- Spec: `specs/property-dashboard/`.
Full file map: [ARCHITECTURE.md](ARCHITECTURE.md).

## Required Commands
| Purpose | Command |
|---|---|
| Validate HTML | `npm_config_legacy_peer_deps=true npx html-validate index.html` |
| Validate workflow YAML | `python3 -c "import yaml, sys; yaml.safe_load(open('.github/workflows/qa.yml'))"` |
| Unit tests | `node --test tests/store.test.mjs tests/reconcile.test.mjs tests/mathinput.test.mjs tests/media.test.mjs tests/importparse.test.mjs tests/property.test.mjs tests/checks.test.mjs tests/prospects.test.mjs` |

- `npx html-validate` is local only; CI never runs it. The env var stops npm 10 crashing in peer
  resolution (`Cannot read properties of null (reading 'edgesOut')`); harmless where it does not.
- The unit tests are also a blocking step in `qa.yml` (`project-checks`).

## Opus-Start List (user ruling, 2026-11-16)
This project's own level-2 list (claude.directives `.main/TOKEN_OPTIMIZATION.md` section 3): work
that starts on level 2 here besides `investigate`, `design` and `negotiate`.
- `underwriting`: underwriting math (CAP, DSCR, IRR)
- `privileges`: privilege changes

## Accepted security residuals
- `supabase_admin`'s own default privileges in `public` still grant `TRUNCATE`, `REFERENCES`,
  `TRIGGER` and `MAINTAIN` to `anon` and `authenticated`; `postgres` is not a member of
  `supabase_admin`, so it cannot revoke them. They reach only a table the platform itself creates
  in `public`; every table here is owned by `postgres`. Re-run both check queries after any new
  table ([SECURITY.md](SECURITY.md)).
