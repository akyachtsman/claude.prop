# Sandbox limits — Property Analytics

Only what is this project's own. What every sandbox shares: claude.directives `.main/CLOUD_FACTS.md`
section 2; how to run there: `.main/testing/SANDBOX_RUNS.md`.

## Why the app starts here
- No runtime CDN import: `js/supabase.js` loads the client from `./vendor/supabase-js.js`, and
  there are zero remote imports in `js/` or `index.html` outside `vendor/` (the map's address finder is a
  remote script, in its own sandboxed frame: [SECURITY.md](SECURITY.md)). Keep the client vendored.

## Running the suite
- With `python3 -m http.server 8099` serving the repo root, from the repo root in a second shell:
```
(cd .github/scripts/ui-tests && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci)
node .github/scripts/browser-ladder.js chromium
cd .github/scripts/ui-tests
APP_URL=http://127.0.0.1:8099/ npx playwright test --project=desktop --project=mobile-chrome
```
- Only when the ladder fails: add `-c playwright.local.config.js`, the wrapper config of
  `SANDBOX_RUNS.md`, created in that folder and git-excluded. Its browser is `/opt/pw-browsers/chromium`
  itself, a symlink with no subpath. Never run the webkit projects with it: they would get a Chromium binary.
- Do not pass `--reporter=line` when the JSON report is needed: a CLI reporter replaces the
  config's list, so the json reporter never writes.
- A local failure is not evidence about the suite until CI has ruled on the same commit.
