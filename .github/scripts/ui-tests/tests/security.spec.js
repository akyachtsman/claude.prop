// security.spec.js — S76: what stays on the device after Sign out, and report links that
// ended or were mistyped. S77: what the real database answers someone who is not signed in.
// S89: what Import says when the sign-in has ended.

import { test, expect } from './_site.js';
import { installSignedIn, installShares, sampleProspects, CLOUD_KEY } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SIGN_UPS_OPEN } from '../../../../js/config.js';

const DAY = 864e5;
const alpha = () => ({ ...sampleProperty(), id: 'a', name: 'Alpha' });

test('S76 Sign out — the account\'s deals leave this browser, in every tab', async ({ page, renderWitness }) => {
  renderWitness();
  await installSignedIn(page, { seed: [alpha()] });
  await page.goto('./#/properties', { waitUntil: 'load' });
  await expect(page.locator('.lcard')).toContainText('Alpha');
  const other = await page.context().newPage();   // a second tab of the same browser
  await installSignedIn(other, { seed: [alpha()] });
  await other.goto('./#/properties', { waitUntil: 'load' });
  await expect(other.locator('.lcard')).toContainText('Alpha');
  const kept = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(await page.evaluate((k) => localStorage.getItem(k), CLOUD_KEY)).toContain('Alpha');
  await page.click('#topbar-menu');
  await page.locator('#topbar-account button', { hasText: 'Sign out' }).click();
  await expect(page.locator('.authgate__title')).toBeVisible();
  await expect(other.locator('.authgate__title')).toBeVisible();
  await expect.poll(kept).not.toContain('Alpha');
  await expect(page.locator('body')).not.toContainText('Alpha');
});

test('S92 A window open when the session ends closes with it', async ({ page, renderWitness }) => {
  renderWitness();
  const { rows } = await installSignedIn(page, { seed: [alpha()] });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Rename/ }).click();
  await page.locator('dialog.dialog[open] input').fill('Typed too late');
  const other = await page.context().newPage();
  await installSignedIn(other, { seed: [alpha()] });
  await other.goto('./#/properties', { waitUntil: 'load' });
  await other.click('#topbar-menu');
  await other.locator('#topbar-account button', { hasText: 'Sign out' }).click();
  await expect(page.locator('.authgate__title')).toBeVisible();
  await expect(page.locator('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('Typed too late');
  expect(rows.get('a').name).toBe('Alpha');
});

test('S92 A listing still being fetched when the session ends is dropped with its window', async ({ page }) => {
  await installSignedIn(page, { seed: [alpha()] });
  let answer;
  await page.route('**/functions/v1/import-listing', async (r) => {
    await new Promise((done) => { answer = done; });
    await r.fulfill({ json: { ok: true, property: { ...sampleProperty(), id: 'late', name: 'Too late' } } });
  });
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Import', exact: false }).first().click();
  await page.locator('.import-modal textarea').fill('https://www.crexi.com/properties/1/x');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect.poll(() => !!answer).toBe(true);
  const other = await page.context().newPage();
  await installSignedIn(other, { seed: [alpha()] });
  await other.goto('./#/properties', { waitUntil: 'load' });
  await other.click('#topbar-menu');
  await other.locator('#topbar-account button', { hasText: 'Sign out' }).click();
  await expect(page.locator('.authgate__title')).toBeVisible();
  const answered = page.waitForResponse('**/functions/v1/import-listing');
  answer();
  await answered;
  await page.waitForTimeout(300);
  await expect(page.locator('.toast', { hasText: 'Listing imported' })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('Too late');
});

test('S92 A listing still being added when the session ends goes nowhere', async ({ page }) => {
  const { rows } = await installSignedIn(page, { seed: [alpha()], prospects: sampleProspects() });
  await page.goto('./#/targets', { waitUntil: 'load' });
  const add = page.locator('button[aria-label="Add to my properties: Corner Shops"]');
  await expect(add).toBeVisible();
  let answer;
  await page.route('**/rest/v1/prospects**', async (r) => {
    if (!new URL(r.request().url()).searchParams.get('id')) return r.fallback();
    await new Promise((done) => { answer = done; });
    return r.fallback();
  });
  await add.click();
  await expect.poll(() => !!answer).toBe(true);
  await page.click('#topbar-menu');
  await page.locator('#topbar-account button', { hasText: 'Sign out' }).click();
  await expect(page.locator('.authgate__title')).toBeVisible();
  answer();
  await expect(page.locator('.toast', { hasText: 'You were signed out before that was finished.' })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('Corner Shops');
  expect(rows.size).toBe(1);
});

test('S76 Report links — an ended one says so and can be removed, and opens nothing', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const { shares } = await installSignedIn(page, { seed: [alpha()] });
  const token = '11111111-1111-4111-8111-111111111111', at = (days) => new Date(Date.now() + days * DAY).toISOString();
  shares.set(token, { deal_id: 'a', token, report: { title: 'Old report' }, created_at: at(-31), expires_at: at(-1) });
  const box = page.locator('.share-modal');
  await page.goto('./#/report/a', { waitUntil: 'load' });
  await page.locator('button:text-is("Share a link")').click();
  await expect(box.locator('.share-links li')).toHaveCount(1);
  await expect(box.locator('.share-links')).toContainText(/Made .+, ended /);
  await expect(box.locator('.share-links .input, .share-links button:text-is("Copy")')).toHaveCount(0);   // nothing to send

  const visit = await browser.newContext();
  const guest = await visit.newPage();
  await installShares(guest, shares);
  await guest.goto(`./#/shared/${token}`, { waitUntil: 'load' });
  await expect(guest.locator('#view')).toContainText('This link no longer works.');
  await expect(guest.locator('#view')).not.toContainText('Old report');

  // Mistyped, but as long as a real one: not a question of the connection, and nothing is asked.
  let asked = 0;
  guest.on('request', (r) => { if (r.url().includes('read_shared_report')) asked += 1; });
  await guest.goto(`./#/shared/${'-'.repeat(36)}`);
  await expect(guest.locator('#view')).toContainText('This link no longer works.');
  expect(asked).toBe(0);
  await visit.close();

  await box.getByRole('button', { name: /^Remove the link made / }).click();
  await expect(box).toContainText('No links yet.');
  expect(shares.size).toBe(0);
});

test('S89 Import after the sign-in ended — says so and what to do, and keeps the link typed', async ({ page, renderWitness }) => {
  renderWitness();
  await installSignedIn(page, { seed: [alpha()] });
  await page.route('**/functions/v1/import-listing', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"no"}' }));
  await page.goto('./#/properties', { waitUntil: 'load' });
  await expect(page.locator('.lcard')).toContainText('Alpha');
  await page.getByRole('button', { name: 'Import', exact: false }).first().click();
  const link = page.locator('.import-modal textarea'), url = 'https://www.crexi.com/properties/1/x';
  await link.fill(url);
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(page.locator('.import-modal .inline-msg.err')).toHaveText('Your sign-in has ended. Choose Sign out, then sign in again to import.');
  await expect(link).toHaveValue(url);
  // Signed out in another tab meanwhile: there is no Sign out to choose, only signing in.
  await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k)));
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(page.locator('.import-modal .inline-msg.err')).toHaveText('Sign in again to import a listing.');
});

// Every other scenario answers for the database itself. This one asks the real one, with
// what any visitor to the public page holds. It only reads. It runs against the deployed
// site alone, so a pull request never depends on the database being reachable.
test('S77 Live access — signed out, the real database gives nothing away', async ({ request, baseURL }, info) => {
  test.skip(/^(localhost|127\.0\.0\.1)$/.test(new URL(baseURL).hostname), 'asks the real database: the deployed site only');
  test.skip(info.project.name !== 'desktop', 'no page is drawn, so one project is enough');
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` };
  for (const table of ['properties', 'prospects', 'shared_reports']) {
    const res = await request.get(`${SUPABASE_URL}/rest/v1/${table}?select=*&limit=1`, { headers });
    expect(res.status(), table).toBe(401);
    expect((await res.json()).code, table).toBe('42501');   // Postgres: permission denied
  }
  const link = await request.post(`${SUPABASE_URL}/rest/v1/rpc/read_shared_report`, { headers, data: { link: crypto.randomUUID() } });
  expect(link.status()).toBe(200);
  expect(await link.json()).toBeNull();
  // The kept files (FR-65): Storage lists what a caller may read, so a visitor's list is empty.
  const files = await request.post(`${SUPABASE_URL}/storage/v1/object/list/deal-files`, { headers, data: { prefix: '', limit: 1 } });
  expect(files.status()).toBe(200);
  expect(await files.json()).toEqual([]);
  // The importer answers a signed-in person only. The address is no listing, so nothing is fetched either way.
  const imported = await request.post(`${SUPABASE_URL}/functions/v1/import-listing`, { headers, data: { url: 'https://example.com/' } });
  expect(imported.status()).toBe(401);
  const auth = await request.get(`${SUPABASE_URL}/auth/v1/settings`, { headers });
  expect(auth.status()).toBe(200);
  expect((await auth.json()).disable_signup, 'Supabase and SIGN_UPS_OPEN disagree').toBe(!SIGN_UPS_OPEN);
});
