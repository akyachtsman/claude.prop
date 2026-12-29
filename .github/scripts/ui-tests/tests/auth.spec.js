// auth.spec.js — S23–S28 account/auth UI with the Supabase client fully STUBBED
// (no real backend; password-reset email isn't CI-automatable). The app is gated
// behind login (email + password). Covers: the sign-in wall (logged out, no data
// leak), a working password sign-in, the forgot-password send state, the
// signed-in chrome, offline read-only, and the first-sign-in account seed.
import { test, expect } from './_site.js';
import { SIGN_UPS_OPEN } from '../../../../js/config.js';
import { installSignedIn, seedLocalDealForReconcile, PROJECT_REF } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';
import { onLaptop, watchErrors, openList } from './_steps.js';

onLaptop();

// Stub Supabase for LOGGED-OUT cases (no session injected). Register the
// catch-all FIRST and specifics LAST — Playwright's last-registered route wins.
async function stubLoggedOut(page, { signInOk = true, resetOk = true } = {}) {
  // Every table: one left out is asked of the real database, whose refusal signs the test out.
  await page.route('**/rest/v1/**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '0-0/0' }, body: '[]' }));
  await page.route('**/auth/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/auth/v1/recover**', (r) =>
    r.fulfill({ status: resetOk ? 200 : 400, contentType: 'application/json', body: resetOk ? '{}' : '{"error":"bad"}' }));
  await page.route('**/auth/v1/token**', (r) => {
    if (!signInOk) return r.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"invalid_grant","error_description":"Invalid login credentials"}' });
    const future = Math.floor(Date.now() / 1000) + 3600 * 24 * 365;
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      access_token: 'a', refresh_token: 'b', token_type: 'bearer', expires_in: 31536000, expires_at: future,
      user: { id: '00000000-0000-0000-0000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
    }) });
  });
}

test('S23 auth gate — logged out shows only the sign-in wall (email+password); no data leaks', async ({ page }) => {
  const errors = watchErrors(page);
  await stubLoggedOut(page);
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('.authgate__title')).toBeVisible();
  await expect(page.locator('.authgate input[type="email"]')).toBeVisible();
  await expect(page.locator('.authgate input[type="password"]')).toBeVisible();
  await expect(page.locator('.authgate__link', { hasText: 'Forgot password?' })).toBeVisible();
  await expect(page.locator('.authgate__link')).toHaveText(SIGN_UPS_OPEN ? ['Create an account', 'Forgot password?'] : ['Forgot password?']);
  // §12: each field's label sits above it and stays shown (the placeholder is
  // never the label); §18: an error sits under the field it is about.
  await expect(page.locator('.authgate .field .label')).toHaveText(['Email', 'Password']);
  await expect(page.getByLabel('Email')).toBeFocused();
  await page.locator('.authgate__send', { hasText: 'Sign in' }).click();
  const err = page.locator('.authgate .inline-msg.err');
  await expect(err).toHaveText('Enter your email.');
  await expect(err).toHaveAttribute('role', 'alert');
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Email').fill('me@example.com');
  await page.locator('.authgate__send', { hasText: 'Sign in' }).click();
  await expect(err).toHaveText('Enter your password.');
  await expect(page.getByLabel('Email')).not.toHaveAttribute('aria-invalid', 'true');
  // the app + nav + any data must be hidden behind the gate
  await expect(page.locator('.topbar__nav')).toBeHidden();
  await expect(page.locator('.lcard')).toHaveCount(0);
  await expect(page.locator('.kpi-strip')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S24 password sign-in — valid credentials sign in and reveal the app', async ({ page }) => {
  const errors = watchErrors(page);
  await stubLoggedOut(page, { signInOk: true });
  await page.goto('./', { waitUntil: 'load' });
  await page.locator('.authgate input[type="email"]').fill('me@example.com');
  await page.locator('.authgate input[type="password"]').fill('secret123');
  await page.locator('.authgate__send', { hasText: 'Sign in' }).click();
  await expect(page.locator('.account__email')).toHaveText('me@example.com');
  await expect(page.locator('.authgate__title')).toHaveCount(0);
  await expect(page.locator('.topbar__nav')).toBeVisible();
  expect(errors).toEqual([]);
});

test('S24 create an account — offered only while sign-ups are open, and then it asks to confirm the email', async ({ page }) => {
  await stubLoggedOut(page);
  const link = page.locator('.authgate__link', { hasText: 'Create an account' });
  let open = false;   // both settings of the switch, whichever the app has now
  await page.route('**/js/config.js', async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace(/SIGN_UPS_OPEN = \w+/, `SIGN_UPS_OPEN = ${open}`) });
  });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('.authgate__link', { hasText: 'Forgot password?' })).toBeVisible();
  await expect(link).toHaveCount(0);
  open = true;
  const sent = [];
  await page.route('**/auth/v1/signup**', (r) => {
    sent.push(JSON.parse(r.request().postData()).email);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000002', email: 'new@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }) });
  });
  await page.reload({ waitUntil: 'load' });
  await link.click();
  await expect(page.locator('.authgate__sub')).toContainText('at least 12 characters');
  await page.getByLabel('Email').fill('new@example.com');
  const create = page.locator('.authgate__send', { hasText: 'Create account' });
  await page.getByLabel('Password').fill('elevenchars');
  await create.click();
  await expect(page.locator('.authgate .inline-msg.err')).toHaveText('Use at least 12 characters.');
  await page.getByLabel('Password').fill('twelve chars');
  await create.click();
  await expect(page.locator('.authgate .inline-msg.ok')).toContainText('confirm your email (new@example.com)');
  expect(sent).toEqual(['new@example.com']);
  // The email's link opened in a browser that did not ask for it: the address is confirmed, only not signed in here.
  const said = page.locator('.authgate .inline-msg.err');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./?code=elsewhere', { waitUntil: 'load' });
  await expect(said).toContainText('If it was to confirm your email, just sign in.');
  open = false;
  await page.goto('./?code=elsewhere', { waitUntil: 'load' });
  await expect(said).toContainText('opened in another browser. Choose Forgot password?');
});

test('S25 forgot password — "Send reset link" shows the check-your-email state', async ({ page }) => {
  await stubLoggedOut(page, { resetOk: true });
  await page.goto('./', { waitUntil: 'load' });
  await page.locator('.authgate__link', { hasText: 'Forgot password?' }).click();
  await expect(page.locator('.authgate__title')).toHaveText('Reset your password');
  await expect(page.locator('.authgate input[type="password"]')).toBeHidden();
  await page.locator('.authgate input[type="email"]').fill('me@example.com');
  await page.locator('.authgate__send', { hasText: 'Send reset link' }).click();
  await expect(page.locator('.authgate .inline-msg.ok')).toContainText('Check your email');
});

test('S25 new password — the reset link opens only that form, a short one is refused, and saving it opens the app', async ({ page }) => {
  const errors = watchErrors(page);
  await stubLoggedOut(page);
  const saved = [];
  await page.route('**/auth/v1/user**', (r) => {
    if (r.request().method() === 'PUT') saved.push(JSON.parse(r.request().postData()).password);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }) });
  });
  // What "Send reset link" leaves in this browser for the link in the email to pick up.
  await page.addInitScript((k) => { if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', '1'); localStorage.setItem(k, JSON.stringify('verifier/recovery')); } }, `sb-${PROJECT_REF}-auth-token-code-verifier`);
  await page.goto('./?code=11111111-1111-4111-8111-111111111111', { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');   // the account loads behind the form, which is drawn again after it
  await expect(page.locator('.authgate__title')).toHaveText('Set a new password');
  await expect(page.locator('.topbar__nav')).toBeHidden();
  const field = page.getByLabel('New password'), save = page.locator('.authgate__send');
  await field.fill('elevenchars');
  await save.click();
  await expect(page.locator('.authgate .inline-msg.err')).toHaveText('Use at least 12 characters.');
  expect(saved).toEqual([]);
  await field.fill('twelve chars');
  await save.click();
  await expect(page.locator('.topbar__nav')).toBeVisible();
  await expect(page.locator('.authgate')).toHaveCount(0);
  expect(saved).toEqual(['twelve chars']);
  expect(errors).toEqual([]);
});

test('S26 signed-in — email + Sign out shown; store is on the cloud backend; gate gone', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { email: 'tester@example.com' });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('.account__email')).toHaveText('tester@example.com');
  await page.click('#topbar-menu');
  await expect(page.locator('#topbar-account button', { hasText: 'Sign out' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.authgate__title')).toHaveCount(0);
  // App-relative, never root-absolute: Pages serves this project under
  // /claude.prop/, so a leading-slash specifier resolves to the domain root
  // and 404s — green against the local server, red against the live site.
  const kind = await page.evaluate(async () =>
    (await import(new URL('js/store.js', document.baseURI).href)).backendKind());
  expect(kind).toBe('cloud');
  expect(errors).toEqual([]);
});

test('S27 signed-in + offline — read-only banner; deals and Compare still open, only saving is off', async ({ page, context }) => {
  const deal = { id: 'p-off', schemaVersion: 1, name: 'Offline Deal', info: { askingPrice: 500000, rentableSF: 5000 }, offer: { offerPrice: 450000, fees: 0, improvements: 0 }, loans: [], tenants: [], expenses: [], assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 } };
  await installSignedIn(page, { seed: [deal, { ...deal, id: 'p-off-2', name: 'Second Deal' }] });
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#topbar-menu');
  await expect(page.locator('#topbar-account button', { hasText: 'Sign out' })).toBeVisible();
  await page.keyboard.press('Escape');
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.locator('#offline-banner')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/is-readonly/);
  await page.click('#nav-properties');
  // a card opens and nothing complains: opening a deal saves nothing
  await page.locator('.lcard__open').first().click();
  await expect(page.locator('input[aria-label="Offer price"]')).toHaveValue('$450,000');
  await expect(page.locator('.toast.err')).toHaveCount(0);
  await expect(page.locator('.topbar__edit')).toHaveCSS('pointer-events', 'none');
  // the dialogs open to look at, with nothing to type in or save
  await page.locator('button[aria-label="Listing details"]').click();
  await expect(page.locator('dialog[open] input[aria-label="Subtype"]')).toBeDisabled();
  await expect(page.locator('dialog[open] .btn-primary')).toBeDisabled();
  await page.locator('dialog[open] .dialog-footer [data-dialog-close]').click();
  await page.click('#nav-properties');
  await page.click('#nav-compare');
  await expect(page.locator('.compare-table').first()).toContainText('Offline Deal');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard__archive').first()).toHaveCSS('pointer-events', 'none');
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#offline-banner')).toBeHidden();
});

test('S29 upload prompt — shows once with local deals and dismisses cleanly (no stacking)', async ({ page }) => {
  const localDeal = {
    id: 'p-local-xyz', schemaVersion: 1, name: 'My Local Deal',
    info: { askingPrice: 500000, rentableSF: 5000, lotSize: '', yearBuilt: '', zoning: '', hvacAge: '', roofAge: '', parking: '', ceilingHeight: '', appraisedValue: 0, apn: '', bedrooms: '', baths: '' },
    targets: { desiredCap: 0.06, desiredDscr: 1.25 },
    offer: { offerPrice: 450000, fees: 0, improvements: 0 },
    loans: [{ ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'CONV' }, { ltv: 0, rate: 0.065, termYears: 25, maturityYears: 0, type: 'IO' }],
    tenants: [], expenses: [],
    assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 },
  };
  const second = { ...localDeal, id: 'p-local-2', name: 'Another Local Deal' };
  await page.addInitScript((deals) => { localStorage.setItem('propanalytics.v1', JSON.stringify(deals)); }, [localDeal, second]);
  await installSignedIn(page, { seed: [], reconcile: true });
  await page.goto('./', { waitUntil: 'load' });
  // exactly one prompt — the re-entry guard prevents stacked duplicates
  await expect(page.locator('dialog.dialog')).toHaveCount(1);
  await expect(page.locator('dialog.dialog[open] .dialog-title')).toHaveText('Move your local deals in?');
  // dismissing it removes it for good (it does not reappear from a second reconcile)
  await page.locator('button', { hasText: 'Move them in' }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await expect(page.locator('.lcard__name', { hasText: 'My Local Deal' })).toBeVisible();
});

// DISMISS (account modal) — the FIFTH overlay, and the one dialogs.spec.js cannot
// reach: `installSignedIn` suppresses the reconcile there, so the prompt never
// renders. It belongs here, where reconcile can be switched on.
//
// Its dismissal paths are the house dialog's (House.dialog, js/dom.js houseDialog) and
// nothing else asserts them: S29 above clicks only "Move them in", and the generic
// DISMISS scenario's CLOSE selector does not match "Not now" while its backdrop
// selector does not match a native <dialog>'s backdrop at all (Codex, #116).
//
// ⚠️ THE PROMPT IS DELIBERATELY ONCE-PER-ACCOUNT, so a three-path loop on one page
// would see it once and then assert against nothing. `reconcile()` returns early on
// a persisted `propanalytics.reconciled.<uid>` key (js/account.js:44-45) — which is
// the behaviour S29 proves. The init script below therefore re-seeds the local deal
// AND clears that key on every navigation, so each reload earns a genuine prompt;
// `reconciledUids` is module state and resets with the page anyway.
test('DISMISS account modal — the local-deals prompt closes by Not now, ×, Escape AND backdrop', async ({ page }) => {
  // BUDGET — derived, same convention as there. MEASURED on 7a5e3a9: mobile-chrome 1.4s ·
  // iphone 6.8s. Three full reloads (the prompt is once-per-account, so each path
  // needs a fresh one), and webkit on this runner is the slow case. 60s is ~9x.
  test.setTimeout(60_000);
  await seedLocalDealForReconcile(page);
  await installSignedIn(page, { seed: [], reconcile: true });

  // The house dialog (design.md §10): Not now, ×, Escape, and a press on the
  // backdrop, which for a native <dialog> is a press outside its box (the
  // window's corner).
  for (const dismiss of [
    async () => page.locator('button', { hasText: 'Not now' }).click(),   // the control
    async () => page.locator('dialog.dialog[open] button[aria-label="Close"]').click(),
    async () => page.keyboard.press('Escape'),
    async () => page.mouse.click(5, 5),
  ]) {
    await page.goto('./', { waitUntil: 'load' });
    await expect(page.locator('dialog.dialog')).toHaveCount(1);
    await expect(page.locator('dialog.dialog[open] .dialog-title')).toHaveText('Move your local deals in?');
    await dismiss();
    await expect(page.locator('dialog.dialog')).toHaveCount(0);
  }
});

test('S28 first-sign-in seed — a fresh account is seeded with the sample + demos', async ({ page }) => {
  // reconcile:true lets the app's first-sign-in gap-seed run (js/account.js seeds
  // the real fixtures via the browser's own imports). It upserts 4 rows into the
  // stateful mock; a reload then reads that persisted account, so the assertion
  // is independent of first-paint timing across engines (chromium/webkit).
  // The config's 30s budget cannot hold a REAL 15s persistence wait plus a reload
  // plus a 10s card poll — the test-wide timeout would kill the run before either
  // poll could report what it saw, and "Test timeout of 30000ms exceeded" says
  // nothing about the seed. Neither budget below is widened; this only makes room
  // for the two of them to actually run and report.
  test.setTimeout(45_000);
  const { rows } = await installSignedIn(page, { seed: [], reconcile: true });
  await openList(page);
  const SEED_WAIT_MS = 15_000;
  const CARD_WAIT_MS = 10_000;

  // Wait for the seed to be PERSISTED, not merely cached.
  //
  // The cloud store's save() writes its browser cache synchronously and only then
  // fires an UNAWAITED ops.upsert() (js/store.js:162-167), and store.list() reads
  // that cache — so polling the page reports 4 rows while the POSTs are still in
  // flight, and the reload below can abort writes that never reached the route
  // handler. That leaves in place the bare-reload race this test keeps losing. The
  // mock's Node-side `rows` map is the persisted truth, and is exactly what the
  // post-reload GET reads, so gate the reload on that instead (Codex, #108).
  //
  // Polling from Node also removes the previous version's whole error-shape
  // problem: these helpers return counts rather than throwing, so nothing has to
  // tell a wait's own timeout apart from an interruption. A real infrastructure
  // failure propagates out of the Playwright call unchanged.
  const pollPersisted = async (want, budgetMs) => {
    const deadline = Date.now() + budgetMs;
    while (rows.size < want && Date.now() < deadline) await page.waitForTimeout(150);
    return rows.size;
  };
  const pollCards = async (budgetMs) => {
    const deadline = Date.now() + budgetMs;
    let n = await page.locator('.lcard').count();
    while (n === 0 && Date.now() < deadline) {
      await page.waitForTimeout(150);
      n = await page.locator('.lcard').count();
    }
    return n;
  };

  // THE RELOAD BELOW IS NOT A RETRY. Three rounds of this PR assumed it was, on my
  // reading that reconcile() writes its RECON_KEY only after the seed completes —
  // so a slow pass would leave the flag unset and get a second attempt. That reading
  // conflated the seed CODE completing with the seed PERSISTING. js/account.js:54-56
  // is `missingFixtures(...).forEach((f) => store.save(f))` followed immediately by
  // `setItem(RECON_KEY, ...)` with no await between them, and save() returns as soon
  // as it has written the browser cache (js/store.js:162-167). So the flag is set
  // milliseconds in, survives the reload, and the new realm's reconcile() returns at
  // js/account.js:45 without reseeding — the in-memory `reconciledUids` reset does
  // not matter, because the localStorage guard has already closed.
  //
  // Confirmed empirically too: under a 400ms-per-POST throttle the previous version
  // reloaded before any write landed and still reported 0 rows AFTER the reload. A
  // reseed would have re-saved them.
  //
  // So a persistence shortfall is reported HERE, where it is true and actionable.
  // Reloading first and then blaming a recovery that cannot happen is the same
  // misreporting this PR exists to remove (Codex, #108).
  const seedRows = await pollPersisted(4, SEED_WAIT_MS);
  if (seedRows < 4) {
    throw new Error('first-sign-in seed did not persist: the account holds ' + seedRows
      + ' of 4 rows after ' + SEED_WAIT_MS + 'ms. A reload cannot recover this — reconcile() '
      + 'seeds only an account that never held a deal.');
  }

  // The reload's real job: make the assertion read the PERSISTED account rather than
  // first paint, so it holds identically on chromium and webkit.
  await page.reload({ waitUntil: 'load' });

  if (await pollCards(CARD_WAIT_MS) === 0) {
    throw new Error('the seed persisted (' + rows.size + ' rows in the account) but no .lcard '
      + 'rendered within ' + CARD_WAIT_MS + 'ms — this is a rendering failure, not a seed failure.');
  }
  await expect(page.locator('.lcard')).toHaveCount(4);   // 715 Plumas sample + 3 demos
  for (const name of ['715 Plumas', '2201 Del Paso', '88 Capitol Mall', '540 N Street']) {
    await expect(page.locator('.lcard__name', { hasText: name })).toHaveCount(1);
  }
});

test('S92 First sign-in on another browser — a deleted sample stays deleted, and deals that did not reach the account are offered again', async ({ page }) => {
  await seedLocalDealForReconcile(page);   // this device never asked before, at every load
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'mine', name: 'Mine' }], reconcile: true });
  const ask = page.locator('dialog.upload-modal[open]'), move = ask.locator('.btn-primary');
  const reconciled = () => page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith('propanalytics.reconciled.'))?.[1]);
  let down = true;
  await page.route('**/rest/v1/properties**', (r) => (down && r.request().method() === 'POST' ? r.fulfill({ status: 500, json: { message: 'down' } }) : r.fallback()));
  await page.goto('./#/properties', { waitUntil: 'load' });
  await move.click();
  await expect(page.locator('.toast.err')).toBeVisible();
  expect(await reconciled()).toBe(undefined);   // not done: the next sign-in asks again
  expect([...rows.keys()]).toEqual(['mine']);
  down = false;
  await page.reload({ waitUntil: 'load' });
  await move.click();
  await expect.poll(reconciled).toMatch(/^\d{4}-/);
  expect([...rows.keys()].sort()).toEqual(['mine', 'p-local-dismiss']);   // and no sample came back
});
