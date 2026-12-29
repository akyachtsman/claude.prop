# Refresh and template drift — Property Analytics

For `cmd refresh-repo`. Who may start it: claude.directives `.main/COMMANDS.md`. How it works, its
records and its verdicts: `plugins/directives-toolkit/commands/refresh-repo.md` there.

## CI callers
- `qa.yml` and `qa-live.yml` are the callers of claude.directives'
  `shared-qa.yml` and `shared-qa-live.yml` at `@v1`. The only other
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

## Telling a customization from staleness
- Treat an unmarked, unlisted `DRIFT` as staleness until the diff proves otherwise. Grep the
  in-file marker rather than trusting this list.
- Confirm each dispositioned file was actually written, not merely classified.

## What a refresh can and cannot see
- An upstream edit re-lists a file left unapplied, showing only the newer change while the local file
  is behind by both, so disposition it against the whole template.
- The drift loop covers workflows, `.github/actions/*/*`, `.claude/hooks/session-start.sh` and
  every installed `.github/scripts/<name>` that has a template.
- Phase 3 names a divergence only when its template is in the delta, it is a derived dependency (a
  literal `.github/scripts/…` path a workflow, composite or directive names), or it is a kit file.

## Kept out, and kept
- Out: `cron-notify.yml`, `notify-task.js`, `notify-email.js` (no scheduled task, [RULINGS.md](RULINGS.md)).
- Out: `.github/scripts/package-lock.json`.
- This project's own in `.github/scripts/`, kept: `prospects-sql.mjs`, `rates-sql.mjs`, and `deep-review/` with its own `package-lock.json`.

## Known output
- `refresh-vars.sh` `OWNER PRE-MERGE` for `APP_PAGES`, `APP_URL` and the three `TEST_AUTH_*`
  selectors is a false positive: its baseline callers name no `vars.*`, while the shared workflows
  read the same five. `APP_URL` is set; the other four are optional and unset.
- KD-1 (UI-test kit defects list): `CLEAR`. The kit carries upstream's own guard shape in `app.spec.js` (`if (!s2Gated) { … if (authConfigured) { throw …`).

## `.claude/settings.json`
- Matches `templates/claude-settings.json` as sets (37 `allow`, 1 `ask`, 5 `enabledPlugins`; no
  `refresh_declined`).
- The account-wide reads in the template (`list_sessions`, `get_session`, `list_repos`,
  `list_environments`) were accepted by the user.
