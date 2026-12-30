// busy.spec.js — S94: every press answers at once (design.md §4). For each button
// whose act waits: hold its request open, press, see the busy look while it is still
// held, press again (nothing more is sent), then let it through, or refuse it and see
// the button come back with the reason beside it. Waits already proven elsewhere:
// reading a file (S87), saving what was read (S74), uploads (S82), a new password
// (S91) and Look up this address (S79).

import { test, expect } from './_site.js';
import { installSignedIn, installMapServices, sampleProspects, TEST_UID } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

test.describe.configure({ timeout: 90_000 });

/** Keep back every request to `url` that `when` picks until release(); release(false) refuses it. */
async function hold(page, url, when = () => true) {
  const h = { sent: 0, waiting: [] };
  await page.route(url, async (route) => {
    if (h.open || route.request().method() === 'OPTIONS' || !when(route.request())) return route.fallback();
    h.sent += 1;
    const ok = await new Promise((done) => { h.waiting.push(done); });
    return ok ? route.fallback() : route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"down"}' });
  });
  h.release = async (ok = true) => { await expect.poll(() => h.waiting.length).toBeGreaterThan(0); h.waiting.shift()(ok); };
  /** Let what waits through, and whatever follows it. */
  h.releaseAll = async () => { await h.release(); h.open = true; h.waiting.splice(0).forEach((done) => done(true)); };
  return h;
}

/** The button is off, marked busy and says what it is doing; pressing it again does nothing. */
async function isBusy(button, words) {
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await expect(button).toHaveText(words);
  await button.evaluate((b) => b.click());   // a disabled button takes no press; a hidden one can still be asked
}
const isBack = async (button, words) => {
  await expect(button).toBeEnabled();
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
  if (words) await expect(button).toHaveText(words);
};

function watchCrashes(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test('S94 Busy — Targets: Keep, Dismiss, Restore and Add say what they are doing, and a refused one says why beside it', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  const { prospectRows } = await installSignedIn(page, { prospects: sampleProspects() });
  const writes = await hold(page, '**/rest/v1/prospects**', (r) => r.method() === 'PATCH');
  const deals = await hold(page, '**/rest/v1/properties**', (r) => r.method() === 'POST');
  await page.goto('./#/targets', { waitUntil: 'load' });
  const button = (label) => page.locator(`button[aria-label="${label}"]`);
  const why = page.locator('.compare-actions-col .inline-msg.err');
  const tab = (name) => page.locator('.segmented [role="tab"]', { hasText: name });
  const status = () => prospectRows.get('100-high-sacramento').status;

  const keep = button('Keep Corner Shops');
  await keep.click();
  await isBusy(keep, 'Keeping…');
  await expect(button('Dismiss Corner Shops')).toBeDisabled();
  await writes.release(false);
  await expect(why).toHaveText("Couldn't save that change to Corner Shops. Try again.");
  await isBack(keep, 'Keep');
  await keep.click();
  await isBusy(keep, 'Keeping…');
  await expect(why).toHaveCount(0);
  await writes.release();
  await expect(tab('Kept')).toHaveText('Kept (1)');
  expect(writes.sent).toBe(2);

  await tab('Kept').click();
  await button('Dismiss Corner Shops').click();
  await isBusy(button('Dismiss Corner Shops'), 'Dismissing…');
  // Drawn again while it waits: still busy.
  await tab('New').click();
  await tab('Kept').click();
  await isBusy(button('Dismiss Corner Shops'), 'Dismissing…');
  await writes.release();
  await expect.poll(status).toBe('dismissed');

  await tab('Dismissed').click();
  await button('Restore Corner Shops').click();
  await isBusy(button('Restore Corner Shops'), 'Restoring…');
  await writes.release();
  await expect.poll(status).toBe('new');

  // The deal itself refused: the page is drawn again from the account, and still says why.
  await tab('New').click();
  const add = button('Add to my properties: Corner Shops');
  await add.click();
  await isBusy(add, 'Adding…');
  await deals.release(false);
  await expect(why).toHaveText("Couldn't add Corner Shops. Try again.");
  await isBack(add, 'Add to my properties');
  await add.click();
  await isBusy(add, 'Adding…');
  await deals.release();
  await writes.release();
  await expect(tab('Added')).toHaveText('Added (1)');
  expect(errors).toEqual([]);
});

test('S94 Busy — Delete permanently on the Archive', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  const lease = `${TEST_UID}/a/11111111-1111-4111-8111-111111111111.pdf`;
  const { files, rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', archived: true, log: { notes: [], links: [], files: [{ path: lease, name: 'Lease.pdf', size: 1000, on: '2026-12-28' }] } }] });
  files.stored.set(lease, 'application/pdf');
  const listing = await hold(page, '**/storage/v1/object/list/**');
  await page.goto('./#/archive', { waitUntil: 'load' });
  const del = page.locator('.archive-del');
  const press = async () => { await del.click(); await page.locator('dialog.dialog[open] .btn-delete').click(); };
  const isDeleting = async () => {   // icon only: "…", and the words in its names
    await isBusy(del, '…');
    await expect(del).toHaveAttribute('aria-label', 'Deleting…');
    await expect(del).toHaveAttribute('title', 'Deleting…');
    await expect(page.locator('.archive-restore')).toBeDisabled();
  };
  await press();
  await isDeleting();
  await page.locator('.archive-table thead .th-sort').first().click();   // drawn again meanwhile
  await isDeleting();
  await listing.release(false);
  await expect(page.locator('.compare-actions-col .inline-msg.err')).toHaveText("Couldn't delete Alpha, so it is still here. Try again.");
  await isBack(del);
  await expect(del).toHaveAttribute('aria-label', 'Delete Alpha permanently');
  await press();
  await isDeleting();
  await listing.releaseAll();   // its files are listed more than once
  await expect(del).toHaveCount(0);
  await expect.poll(() => rows.size).toBe(0);
  expect(errors).toEqual([]);
});

test('S94 Busy — Make a link, Switch off and Print on a report', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.addInitScript(() => { window.printed = 0; window.print = () => { window.printed += 1; }; });
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', media: { photos: ['https://photos.example/front.png'] } }] });
  const photo = await hold(page, 'https://photos.example/**');
  const links = await hold(page, '**/rest/v1/shared_reports**', (r) => r.method() !== 'GET');
  await page.goto('./#/report/a', { waitUntil: 'domcontentloaded' });

  const print = page.locator('.report-controls .btn-primary');
  await print.click();
  await isBusy(print, 'Preparing…');
  await photo.release(false);
  await isBack(print, 'Print or save as PDF');
  await expect.poll(() => page.evaluate(() => window.printed)).toBe(1);

  await page.locator('button:has-text("Share a link")').click();
  const box = page.locator('dialog.share-modal'), make = box.locator('.dialog-footer .btn-primary');
  await expect(box).toContainText('No links yet.');
  await make.click();
  await isBusy(make, 'Making…');
  await links.release(false);
  await expect(box.locator('.inline-msg.err')).toContainText("Couldn't make the link.");
  await isBack(make, 'Make a link');
  await make.click();
  await isBusy(make, 'Making…');
  await links.release();
  await expect(box.locator('.share-links li')).toHaveCount(1);
  await expect(box.locator('.inline-msg.err')).toHaveCount(0);

  const off = box.locator('.share-row .btn').last();
  await off.click();
  await isBusy(off, 'Switching off…');
  await links.release(false);
  await expect(box.locator('.share-links .inline-msg.err')).toContainText('the link still works');
  await isBack(off, 'Switch off');
  await off.click();
  await isBusy(off, 'Switching off…');
  await links.release();
  await expect(box).toContainText('No links yet.');
  expect(links.sent).toBe(4);
  expect(errors).toEqual([]);
});

test('S94 Busy — Find addresses on the map', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  let letGo;
  await installMapServices(page, { '200 Low St, Sacramento, CA 95800': [38.58, -121.49] }, { hold: new Promise((done) => { letGo = done; }) });
  await installSignedIn(page, { prospects: sampleProspects() });
  await page.goto('./#/map', { waitUntil: 'load' });
  const find = page.locator('.map-ask .btn-primary');
  await find.click();
  await isBusy(find, 'Finding…');
  letGo();
  await expect(page.locator('.map-canvas .map-pin')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('S94 Busy — Import from a link', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await installSignedIn(page);
  const listing = await hold(page, '**/functions/v1/import-listing');
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.locator('button:has-text("Import listing or rent roll")').first().click();
  const box = page.locator('dialog.import-modal'), go = box.locator('.dialog-footer .btn-primary');
  await box.locator('.import-ta').fill('https://www.crexi.com/properties/123456');
  await go.click();
  await isBusy(go, 'Importing…');
  await expect(box.locator('button:has-text("Choose file")')).toBeDisabled();
  await listing.release(false);
  await expect(box.locator('.inline-msg.err')).toBeVisible();
  await isBack(go, 'Import');
  await go.click();
  await isBusy(go, 'Importing…');
  await listing.release();
  await expect(box).toHaveCount(0);
  expect(listing.sent).toBe(2);
  expect(errors).toEqual([]);
});

test('S94 Busy — Sign out', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await installSignedIn(page);
  const out = await hold(page, '**/auth/v1/logout**');
  await page.goto('./', { waitUntil: 'load' });
  const item = page.locator('#topbar-account .menu-item');
  await page.click('#topbar-menu');
  await item.click();
  await isBusy(item, 'Signing out…');
  await expect(page.locator('.toast')).toHaveText('Signing out…');   // the menu closed, so it is said here too
  await out.release();
  await expect(page.locator('.authgate__title')).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(out.sent).toBe(1);
  expect(errors).toEqual([]);
});

test('S94 Busy — Sign in and Send reset link', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  const signIn = await hold(page, '**/auth/v1/token**');
  const reset = await hold(page, '**/auth/v1/recover**');
  await page.goto('./', { waitUntil: 'load' });
  const send = page.locator('.authgate__send');
  await page.getByLabel('Email').fill('me@example.com');
  await page.getByLabel('Password').fill('a long password');
  await send.click();
  await isBusy(send, 'Signing in…');
  await signIn.release(false);
  await expect(page.locator('.authgate .inline-msg.err')).toBeVisible();
  await isBack(send, 'Sign in');

  await page.locator('.authgate__link', { hasText: 'Forgot password?' }).click();
  await send.click();
  await isBusy(send, 'Sending…');
  await reset.release(false);
  await expect(page.locator('.authgate .inline-msg.err')).toBeVisible();
  await isBack(send, 'Send reset link');
  expect([signIn.sent, reset.sent]).toEqual([1, 1]);
  expect(errors).toEqual([]);
});
