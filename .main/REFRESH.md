# Refresh and template drift — Property Analytics

For `cmd refresh repo`. Who may start it: claude.directives `.main/COMMANDS.md`. How it works, its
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

- An upstream edit re-lists a file left unapplied, showing only the newer change while the local file
  is behind by both, so disposition it against the whole template.

## `.github/scripts/`
- This project's own, kept: `prospects-sql.mjs`, `rates-sql.mjs`, and `deep-review/` with its own `package-lock.json`.
- `package-lock.json` beside them stays out.
