# Sandbox limits — Property Analytics

`test.md` → *Sandboxed local runs*: what this project cannot run in an agent sandbox, the causes,
and what would make it wrong. Re-measure in each new container; don't trust it past its expiry.

## What runs here (last measured 2026-10-25)
| Project | Band | Runs here? |
|---|---|---|
| `desktop` (chromium) | laptop | Yes: 52 passed / 3 skipped |
| `mobile-chrome` (chromium) | phone | Yes: 52 passed / 3 skipped |
| `tablet` (webkit, iPad gen 7) | tablet | Only when `browser-ladder.js webkit` launches (`install --with-deps` succeeded on 2026-10-25: 55 passed / 3 skipped) |
| `iphone` (webkit, iPhone 12) | phone | Same as `tablet` |
| Unit tests, all static guards | — | Yes: no network |
| Live-URL run (any project) | — | No: the Pages URL is not reachable from here (browser `ERR_CONNECTION_RESET`; `curl` `CONNECT tunnel failed, response 403`). Read deploy state from run metadata (`head_sha` + `conclusion`) |

- Measure per project: `--project=desktop` alone overstates what runs here.
- With the plain kit config, the preinstalled Chromium is used when it is the build the installed
  `@playwright/test` resolves; otherwise use the wrapper below.

## WebKit
- Run `browser-ladder.js webkit` in each new container rather than assume. It fails two ways:
  - The download is refused (`cdn.playwright.dev`, `playwright.download.prss.microsoft.com`:
    `CONNECT` 403): a policy denial. Report it, never route around it (`global.md` → *Network
    Access Playbook*).
  - The binary lands and `install` exits 0 while printing `validateDependenciesLinux`: its OS
    libraries are missing and `install-deps` needs root apt. A present binary, or an install that
    exits 0, is not a browser that launches.
- CI installs WebKit with deps and arbitrates the tablet and iPhone bands.

## Why the chromium projects run
- No runtime CDN import: `js/supabase.js` loads the client from `./vendor/supabase-js.js`, and
  there are zero remote imports in `js/` or `index.html` outside `vendor/` (the map's address finder is a
  remote script, in its own sandboxed frame: [SECURITY.md](SECURITY.md)). `esm.sh` is blocked
  here while `raw.githubusercontent.com` answers, so the block is selective. Keep the client
  vendored.

## Remedy for the live-URL limit
- Serve the same tree: `python3 -m http.server 8099` and `APP_URL=http://127.0.0.1:8099/`, every
  assertion intact.
- Never relax an assertion, add a retry, skip a case, disable TLS verification or unset
  `HTTPS_PROXY` to make a sandbox run green.
- Do not pass `--reporter=line` when the JSON report is needed: a CLI reporter replaces the
  config's list, so the json reporter never writes.

## The git-excluded wrapper (user ruling, 2026-10-15)
The one allowed way to pin `executablePath`. It EXTENDS the kit's config (an ES module: import it
and spread its `use`, or `baseURL` and every shared setting are dropped). Recreate it in each
fresh container:
```
cd .github/scripts/ui-tests
cat > playwright.local.config.js <<'EOF'
import base from './playwright.config.js';
export default { ...base, use: { ...base.use, launchOptions: { ...base.use?.launchOptions, executablePath: '/opt/pw-browsers/chromium' } } };
EOF
echo ".github/scripts/ui-tests/playwright.local.config.js" >> "$(git rev-parse --git-path info/exclude)"
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci          # node_modules/ is already gitignored
# with `python3 -m http.server 8099` serving the repo root:
APP_URL=http://127.0.0.1:8099/ npx playwright test -c playwright.local.config.js --project=desktop --project=mobile-chrome
```
- Run the two chromium projects only (the webkit ones would get a Chromium binary).
- `/opt/pw-browsers/chromium` is a symlink: no subpath, and prefer it to the versioned
  `chromium-<n>` directory.
- Report every wrapper result as run on that build and name it (`/opt/pw-browsers/chromium --version`).
- Confirm `git status` is empty afterwards (output goes to the gitignored `.agent-reports/`).

## Reading the viewport gate (`check-ui-viewports.js`, run by the shared ui-suite)
- Its verdict is SCHEDULED: a band counts when a project declaring that width has a non-skipped
  result, and `failed` / `timedOut` / `interrupted` all qualify, so launch failures satisfy it and
  it exits 0. Never read its green as "all bands rendered"; the suite's own pass/fail says whether
  WebKit ran. RENDERED needs the render witness and never changes the exit code.

## What would make this wrong
WebKit's OS deps becoming present, or the two Playwright download hosts being allowed (the webkit
rows flip); any runtime CDN import in app source; the egress allowlist changing; a browser bump
changing the `/opt/pw-browsers/` layout; the Pages URL becoming browser-reachable. A local failure
is not evidence about the suite until CI has ruled on the same commit.
