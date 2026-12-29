# Refresh and template drift — Property Analytics

For `cmd refresh-repo` (claude.directives `.main/COMMANDS.md` → *Commands only the user starts*). Stamp:
`.claude/directive-sync.json` → `upstream.sha`. When the installed toolkit is older than the pin,
follow the command file and scripts from claude.directives at the pin.

## CI callers
- `qa.yml` and `qa-live.yml` are the callers of claude.directives'
  `shared-qa.yml` and `shared-qa-live.yml` at `@v1`. A caller is never compared (`CALLER`). The only other
  workflow is this project's own `deep-review.yml`, kept.
- `qa.yml` local parts, all kept: the `project-checks` job (root-absolute path guard + unit tests,
  which `qa` needs), `contrast-script: .github/scripts/check-contrast.js`, and the LOCAL OVERRIDE
  comment on the auth secrets. It passes no `guard-skip`: both delete confirmations use `House.confirm`.
- `qa-live.yml` watches GitHub's `pages-build-deployment` (branch-source Pages); its manual
  dispatch runs the live suite on demand.

## Deliberate divergences (`refresh_kept`)
| File | Local content |
|---|---|
| `.github/scripts/check-contrast.js` | The four `// PROJECT-SPECIFIC` pairs ([CODING.md](CODING.md)) |
| `.github/scripts/ui-tests/playwright.config.js` | The `baseURL` fill-in at the template's own `REPLACE_WITH_YOUR_APP_URL` placeholder; no marker |
| `.github/scripts/ui-tests/tests/app.spec.js` | The `installSignedIn` boot, marked `PROJECT-SPECIFIC`, and `test` from `./_site.js` |

- A record is `{blob, local, reason}`: `blob` is the TEMPLATE's at the head, `local` the installed
  copy's (`git hash-object --no-filters -- <path>`). Without `local` it binds nothing. A refusal
  prints the path and blobs; re-record with them. Never guess a blob in advance.
- Phase 3 refuses the stamp while an installed copy differs from its template without a binding
  record, or a required file is missing (`MISSING:`; install it).
- `CUSTOM … (recorded in refresh_kept: <reason>)` means decided, not re-asked. An empty
  `RE-RECORD` output means every record still binds.

## Telling a customization from staleness
- Compare each installed file to the template **at the stamp**: identical = stale (every hunk is
  upstream, take it); different = read the diff. `refresh-drift.sh` prints `STALE` / `CUSTOM` per
  file; `refresh-merge.sh` runs the 3-way merge (`git merge-file`, stamp-era template as base) to
  isolate the local content.
- Treat an unmarked, unlisted `DRIFT` as staleness until the diff proves otherwise. Grep the
  in-file marker rather than trusting this list.
- Confirm each dispositioned file was actually written, not merely classified.

## What a refresh can and cannot see
- Phase 3 advances the stamp once the delta is READ, not applied: a listed file left unapplied
  drops out of every later delta. An upstream edit re-lists it, showing only the newer change while
  the local file is behind by both, so disposition it against the whole template.
- The drift loop covers workflows, `.github/actions/*/*`, `.claude/hooks/session-start.sh` and
  every installed `.github/scripts/<name>` that has a template. The Playwright kit
  (`.github/scripts/ui-tests/`) is outside it; `refresh-stamp.sh` compares the kit as a whole
  directory and prints `KEPT: <path> -- <reason>` for a recorded file.
- Phase 3 names a divergence only when its template is in the delta, it is a derived dependency (a
  literal `.github/scripts/…` path a workflow, composite or directive names), or it is a kit file.
  A clean Phase 3 means no unapplied delta path and no stale dependency, not "no drift".
- `refresh-stamp.sh` exit status is the verdict: 0 stamped, 1 refused, 2 could not run; read the
  last line too. A refusal keeps Phase 2's verdict, so re-run `refresh-stamp.sh` alone. An
  unchanged sha prints `stamped: … (unchanged; file not rewritten)`: check that with inode and
  mtime, not bytes.

## Retired: must stay gone (a refresh prints a reappearing copy as `RETIRED`)
- The five Python guards and `gh_yaml.py` ([CODING.md](CODING.md)).
- `ci-monitor.yml`, `ci-notify.yml`, `codex-monitor.yml`, `pages-monitor.yml`, `pages-retry.yml`,
  `qa-response.yml`; `check-ui-viewports.js` and its cases; the copied composites.
- `cron-notify.yml`, `notify-task.js`, `notify-email.js` (no scheduled task, [RULINGS.md](RULINGS.md)).
- `.github/scripts/` keeps only what a directive names: `browser-ladder.js`, `package.json` (its
  `"type": "commonjs"` is needed by every Node script there) and this project's `check-contrast.js`.
  `package-lock.json` there is retired.
  This project's own, kept: `prospects-sql.mjs`, `rates-sql.mjs`, and `deep-review/` with its own `package-lock.json`.

## Known output
- `TOKENS:` checks that `styles/tokens.css` carries every house token name.
- `refresh-vars.sh` `OWNER PRE-MERGE` for `APP_PAGES`, `APP_URL` and the three `TEST_AUTH_*`
  selectors is a false positive: its baseline callers name no `vars.*`, while the shared workflows
  read the same five. `APP_URL` is set; the other four are optional and unset.
- KD-1 (UI-test kit defects list): `CLEAR`; `kit-defects.sh` re-runs every entry each refresh. The
  kit carries upstream's own guard shape in `app.spec.js` (`if (!s2Gated) { … if (authConfigured) { throw …`).

## `.claude/settings.json`
- Matches `templates/claude-settings.json` as sets (37 `allow`, 1 `ask`, 5 `enabledPlugins`; no
  `refresh_declined`); Phase 3 compares it as sets every run and refuses a stale copy.
- The template admits only reads whose content no outsider can write, so `issue_read`,
  `pull_request_read`, `search_*`, `get_file_contents`, `get_job_logs` are not in it. The
  account-wide reads it does carry (`list_sessions`, `get_session`, `list_repos`,
  `list_environments`) were accepted by the user.
- The deploy gate (`mcp__Supabase__deploy_edge_function` under `ask`) stays.
- A change loads at the NEXT session start.
