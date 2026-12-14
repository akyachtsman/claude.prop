# Coding standards — Property Analytics

## App code
- Only inputs are persisted; every metric is recomputed on render (never stored), so numbers
  can't go stale.
- All dynamic text via `textContent` / the `el()` helper; never `innerHTML` with data.
- Every displayed value reads from `js/format.js`; no ad-hoc number formatting.
- Rates: headline rates use `percent2()` (two decimals); every other percentage uses `percent()`
  (whole). A CAP of 5.13% and one of 5% are different deals, and the S5 fixture is stated to the cent.
- Any change to the financial model keeps `js/sample.js` `EXPECTED` in sync and passes the S5
  fidelity test.

## No root-absolute paths
- Pages serves this project under `/claude.prop/`, so a leading slash points at the domain root.
  Use an app-relative URL (`new URL('js/store.js', document.baseURI).href`) in app source and test
  specs.
- Enforced by the "No root-absolute paths" step in `qa.yml`'s `project-checks` job, a local
  addition `/refresh-repo` keeps.
- Known limit: a path built from a bare slash (`fetch('/' + p)`) is not detected; matching a
  standalone `'/'` would flag every `split('/')`. Reviewers catch that form by eye.

## `check-contrast.js`: four local pairs
Each is marked `// PROJECT-SPECIFIC` in the file; grep the marker, the file is authoritative.
`/refresh-repo` diffs them, never reverts them.
1. **`accent / surface` at the normal-text floor (4.5), not upstream's 3.0, plus `accent / bg`.**
   `--color-accent` is small text (13px/12px, not WCAG large) in `.authgate__brand`,
   `.photos-btn:hover`, `.link-open`, and the house `.link-action` (← Properties, the sign-in
   mode links) and `.row-open` (a row's name) on Compare and Archive.
2. **`on-navy / accent`.** `.switcher__btn` and `.topbar__action` keep `--color-on-navy` while
   their hover fill becomes `--color-accent`.
3. **`accent-hover / accent-light`.** The NOI chip (`.rt-chip--noi`, rendered in `dashboard.js`);
   accent alone is 4.32:1 at 11px bold.
4. **`on-danger / danger`.** The house `.btn-delete` (Delete permanently's filled red button).
   The app never renders `--color-danger` as a foreground, which is what upstream checks.

- Never re-add: the alpha-channel rejection (upstream's version exempts opaque `FF`/`F`), or a
  pair naming the `#FFFFFF` literal (the delete glyph uses `var(--color-on-danger)`, 6.01 by name).
- Re-run the derivation in (3) whenever `styles/project.css` gains a new fg/bg pairing: every rule
  declaring both a `color:` and a `background:` from tokens. Its limit: text that sets a colour and
  inherits its background (all of (1)) is invisible to it. Deriving beats enumerating; neither is
  a proof.
- The house `styles/components.css` is not derived here: its text pairs are the hand-check list in
  `design.md` → *Accessibility*, all AA with Banker Navy values (status pairs 5.03–7.39,
  `on-danger` on `danger-hover` 7.74, `text-primary` on `accent-light` 12.82; control edge
  `border-input` 3.50 on surface, 3.20 on bg, which upstream's guardrail requires under the marker
  and this copy carries).

## Checks no longer in CI
- The five Python guards are retired upstream (`workflow-ref-guard.py`, `check-job-bounds.py`,
  `check-py-warnings.py`, `check-ui-suite-env.py`, `check-yaml-anchors.py`, with `gh_yaml.py`).
  Step adjacency and env parity in `ui-suite/action.yml`, job time bounds and YAML anchors are
  checked by review only.
