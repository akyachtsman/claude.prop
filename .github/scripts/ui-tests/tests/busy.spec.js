// busy.spec.js — S94: every press answers at once (design.md §4). For each button
// whose act waits: hold its request open, press, see the busy look while it is still
// held, press again (nothing more is sent), then let it through, or refuse it and see
// the button come back with the reason beside it. Waits already proven elsewhere:
// reading a file (S87), saving what was read (S74), uploads (S82), a new password
// (S91) and Look up this address (S79).

import { test, expect } from './_site.js';
import { installSignedIn, installMapServices, sampleProspects, TEST_UID, PROJECT_REF } from './_supabase-mock.js';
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

// S95 — no answer comes (design.md §4): hold the request past its limit on the page's own
// clock. The button works again and says so beside it; the answer that comes later still
// lands. An upload's limit is S82's (files.spec.js).
const SECONDS = 1000;
const gone = 'No answer came. Try again.';
/** The request is in the server's hands: not before the app's one limit, then at it. */
async function outwait(page, held, stillBusy) {
  await expect.poll(() => held.waiting.length).toBeGreaterThan(0);
  await page.clock.runFor(25 * SECONDS);
  if (stillBusy) await expect(stillBusy).toHaveAttribute('aria-busy', 'true');
  await page.clock.runFor(6 * SECONDS);
}

test('S95 No answer — Targets: the page, Keep, and Add, which pressed again makes one deal', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  const { prospectRows } = await installSignedIn(page, { prospects: sampleProspects() });
  const reads = await hold(page, '**/rest/v1/prospects**', (r) => r.method() === 'GET');
  const writes = await hold(page, '**/rest/v1/prospects**', (r) => r.method() === 'PATCH');
  const deals = await hold(page, '**/rest/v1/properties**', (r) => r.method() === 'POST');
  await page.goto('./#/targets', { waitUntil: 'load' });
  await outwait(page, reads);
  await expect(page.locator('.empty-state')).toContainText('No answer came.');
  const before = reads.waiting.length;   // WebKit draws the page twice as it opens, and so reads twice
  await page.locator('.empty-state button').click();
  await expect.poll(() => reads.waiting.length).toBe(before + 1);
  while (reads.waiting.length > 1) await reads.release();   // late: an earlier try's list is drawn all the same
  await expect(page.locator('.targets-table').first()).toBeVisible();
  await page.clock.runFor(31 * SECONDS);   // and the second try's limit leaves it there
  await expect(page.locator('.targets-table').first()).toBeVisible();
  await expect(page.locator('.empty-state')).toHaveCount(0);

  const why = page.locator('.compare-actions-col .inline-msg.err');
  const tab = (name) => page.locator('.segmented [role="tab"]', { hasText: name });
  const keep = page.locator('button[aria-label="Keep Corner Shops"]');
  await keep.click();
  await outwait(page, writes, keep);
  await isBack(keep, 'Keep');
  await expect(why).toHaveText(gone);
  await writes.release();   // late: it moves to Kept, and the message goes
  await expect(tab('Kept')).toHaveText('Kept (1)');
  await expect(why).toHaveCount(0);
  const came = page.waitForResponse(/rest\/v1\/prospects/);
  await reads.releaseAll();   // the second try answers last, with the list from before Keep: dropped
  await (await came).finished();
  await expect(tab('Kept')).toHaveText('Kept (1)');

  await tab('Kept').click();
  const add = page.locator('button[aria-label="Add to my properties: Corner Shops"]');
  await add.click();
  await outwait(page, deals, add);
  await isBack(add, 'Add to my properties');
  await expect(why).toHaveText(gone);
  await add.click();
  await isBusy(add, 'Adding…');
  await deals.releaseAll();
  await writes.releaseAll();
  await expect.poll(() => prospectRows.get('100-high-sacramento').status).toBe('added');
  await expect(tab('Added')).toHaveText('Added (1)');
  await expect(why).toHaveCount(0);
  expect(deals.sent).toBe(1);
  expect(errors).toEqual([]);
});

test('S95 No answer — Delete permanently on the Archive', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', archived: true }] });
  const listing = await hold(page, '**/storage/v1/object/list/**');
  await page.goto('./#/archive', { waitUntil: 'load' });
  const del = page.locator('.archive-del');
  await del.click();
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await outwait(page, listing, del);
  await isBack(del);
  await expect(page.locator('.compare-actions-col .inline-msg.err')).toHaveText('No answer came. Press Delete permanently again to finish it.');
  await page.locator('.archive-restore').click();   // its files may still be going
  await expect(page.locator('.toast')).toHaveText('Alpha is still being deleted.');
  expect(rows.get('a').data.archived).toBe(true);
  await listing.releaseAll();   // late: it is deleted
  await expect(del).toHaveCount(0);
  await expect.poll(() => rows.size).toBe(0);
  expect(errors).toEqual([]);
});

test('S95 No answer — a report\'s links: the list, Make a link and Switch off', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const reads = await hold(page, '**/rest/v1/shared_reports**', (r) => r.method() === 'GET');
  const links = await hold(page, '**/rest/v1/shared_reports**', (r) => r.method() !== 'GET');
  await page.goto('./#/report/a', { waitUntil: 'load' });
  await page.locator('button:has-text("Share a link")').click();
  const box = page.locator('dialog.share-modal'), make = box.locator('.dialog-footer .btn-primary');
  await outwait(page, reads);
  await expect(box).toContainText('No answer came yet.');
  await reads.releaseAll();
  await expect(box).toContainText('No links yet.');

  await make.click();
  await outwait(page, links, make);
  await isBack(make, 'Make a link');
  await expect(box.locator('.inline-msg.err')).toContainText('No answer came. Press Make a link again');
  await links.release();
  await expect(box.locator('.share-links li')).toHaveCount(1);
  await expect(box.locator('.inline-msg.err')).toHaveCount(0);

  const off = box.locator('.share-row .btn').last();
  await off.click();
  await outwait(page, links, off);
  await isBack(off, 'Switch off');
  await expect(box.locator('.share-links .inline-msg.err')).toContainText('the link may still work');
  await links.release();
  await expect(box.locator('.share-links li')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S95 No answer — Sign in, then Sign out', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  await installSignedIn(page);
  const out = await hold(page, '**/auth/v1/logout**');
  await page.goto('./', { waitUntil: 'load' });
  const item = page.locator('#topbar-account .menu-item');
  await page.click('#topbar-menu');
  await item.click();
  await outwait(page, out);
  await expect(page.locator('.toast')).toHaveText('No answer came, so you may still be signed in. Try again.');
  await page.click('#topbar-menu');
  await isBack(item, 'Sign out');
  await out.releaseAll();   // late: signed out after all
  await expect(page.locator('.authgate__title')).toBeVisible();

  const signIn = await hold(page, '**/auth/v1/token**');
  const send = page.locator('.authgate__send');
  await page.getByLabel('Email').fill('tester@example.com');
  await page.getByLabel('Password').fill('a long password');
  await send.click();
  await outwait(page, signIn, send);
  await isBack(send, 'Sign in');
  await expect(page.locator('.authgate .inline-msg.err')).toHaveText(gone);
  await signIn.release(false);   // late: what it says replaces "no answer"
  await expect(page.locator('.authgate .inline-msg.err')).toHaveText('The account service did not answer properly. Try again in a few minutes.');
  expect(errors).toEqual([]);
});

test('S95 No answer — Import from a link', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  await installSignedIn(page);
  const listing = await hold(page, '**/functions/v1/import-listing');
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.locator('button:has-text("Import listing or rent roll")').first().click();
  const box = page.locator('dialog.import-modal'), go = box.locator('.dialog-footer .btn-primary');
  await box.locator('.import-ta').fill('https://www.crexi.com/properties/123456');
  await go.click();
  await outwait(page, listing, go);
  await isBack(go, 'Import');
  await expect(box.locator('.inline-msg.err')).toHaveText(gone);
  await expect(box.locator('button:has-text("Choose file")')).toBeEnabled();
  await listing.release();   // late: the listing is still taken
  await expect(box).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S95 No answer — a shared report, and the count on Home', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  await installSignedIn(page, { prospects: sampleProspects() });
  const counts = await hold(page, '**/rest/v1/prospects**');
  const read = await hold(page, '**/rest/v1/rpc/read_shared_report');
  await page.goto('./', { waitUntil: 'load' });
  await outwait(page, counts);
  await expect(page.locator('#home-targets')).toContainText('No answer about your listings yet');
  await counts.releaseAll();
  await expect(page.locator('#home-targets')).toContainText('new listing');

  await page.goto('./#/shared/11111111-1111-4111-8111-111111111111', { waitUntil: 'load' });
  await outwait(page, read);
  await expect(page.locator('.empty-state')).toContainText('No answer came.');
  await expect(page.locator('.empty-state button')).toHaveText('Try again');
  await read.releaseAll();   // late: this link turns out to be over
  await expect(page.locator('.empty-state')).toContainText('This link no longer works.');
  expect(errors).toEqual([]);
});

test('S95 No answer — what was read from a pasted table, and the Census key', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  const alpha = sampleProperty();
  await installSignedIn(page, { seed: [{ ...alpha, id: 'a', name: 'Alpha', info: { ...alpha.info, address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991' } }] });
  const writes = await hold(page, '**/rest/v1/properties**', (r) => r.method() !== 'GET');
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.locator('button:has-text("Import listing or rent roll")').first().click();
  const box = page.locator('dialog.import-modal'), review = page.locator('dialog.review-modal');
  await box.locator('.import-ta').fill('Tenant\tSF\tRent\nBaker\t1,000\t2,000');
  await box.locator('.dialog-footer .btn-primary').click();
  await page.clock.runFor(1 * SECONDS);
  const add = review.locator('.dialog-footer .btn-primary');
  await add.click();
  await outwait(page, writes);
  await expect(review).toHaveCount(0);   // on its way: the deal opens, and no success is claimed
  await expect(page.locator('.toast')).toHaveText('No answer from your account yet. Reload in a while to check this was saved.');
  await writes.releaseAll();
  writes.open = false;

  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .around-lines button').click();
  const around = page.locator('.around-modal'), save = around.getByRole('button', { name: 'Save key' });
  await around.getByLabel('Census key').fill('0123456789abcdef0123456789abcdef01234567');
  const key = around.locator('.around-key .btn').last();
  await save.click();
  await outwait(page, writes, key);
  await expect(around.locator('.around-key div.inline-msg')).toHaveText(gone);
  await writes.releaseAll();   // late: it is kept
  await expect(around.getByRole('button', { name: 'Remove key' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('S95 No answer — a key typed and not saved: Look up works again', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  const alpha = sampleProperty();
  await installSignedIn(page, { seed: [{ ...alpha, id: 'a', name: 'Alpha', info: { ...alpha.info, address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991' } }] });
  const writes = await hold(page, '**/rest/v1/properties**', (r) => r.method() !== 'GET');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .around-lines button').click();
  const around = page.locator('.around-modal'), look = around.locator('.dialog-footer .btn-primary');
  await around.getByLabel('Census key').fill('0123456789abcdef0123456789abcdef01234567');
  await look.click();
  await outwait(page, writes, look);
  await isBack(look, 'Look up this address');
  await look.click();   // saves it again, rather than doing nothing
  await expect(look).toHaveAttribute('aria-busy', 'true');
  expect(errors).toEqual([]);
});

test('S95 No answer — Map: listings that come during a search are drawn when it fails', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  await installMapServices(page);
  const alpha = sampleProperty();
  await installSignedIn(page, { seed: [{ ...alpha, id: 'a', name: 'Alpha', info: { ...alpha.info, address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991' } }], prospects: sampleProspects() });
  const reads = await hold(page, '**/rest/v1/prospects**', (r) => r.method() === 'GET');
  let fail;
  const failing = new Promise((done) => { fail = done; });
  await page.route('https://geocoding.geo.census.gov/**', async (route) => { await failing; return route.abort(); });
  await page.goto('./#/map', { waitUntil: 'load' });
  await outwait(page, reads);
  const note = page.locator('main .view-note', { hasText: 'No answer about your listings yet' });
  await expect(note).toBeVisible();
  const find = page.locator('.map-ask .btn-primary');
  const before = await find.textContent();
  await find.click();
  await expect(find).toHaveAttribute('aria-busy', 'true');
  const came = page.waitForResponse(/rest\/v1\/prospects/);
  await reads.releaseAll();   // late, while the search runs: the card is left alone
  await (await came).finished();
  await expect(find).toHaveAttribute('aria-busy', 'true');
  fail();
  await expect(page.locator('.map-ask .inline-msg.err')).toHaveText("Couldn't reach the address finder. Try again.");
  await expect(note).toHaveCount(0);
  await expect(find).not.toHaveText(before);   // the listings' addresses are asked for too
  expect(errors).toEqual([]);
});

test('S95 No answer — Targets: an answer that comes after a newer one does not undo it', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await page.clock.install();
  const { prospectRows } = await installSignedIn(page, { prospects: sampleProspects() });
  // The account took Keep long ago; only its answer is slow.
  let answer;
  const slow = new Promise((done) => { answer = done; });
  let patches = 0;
  await page.route('**/rest/v1/prospects**', async (route) => {
    if (route.request().method() !== 'PATCH' || (patches += 1) > 1) return route.fallback();
    await slow;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[{"id":"100-high-sacramento"}]' });
  });
  await page.goto('./#/targets', { waitUntil: 'load' });
  const tab = (name) => page.locator('.segmented [role="tab"]', { hasText: name });
  const keep = page.locator('button[aria-label="Keep Corner Shops"]');
  await keep.click();
  await expect.poll(() => patches).toBe(1);
  await page.clock.runFor(31 * SECONDS);
  await isBack(keep, 'Keep');
  await page.locator('button[aria-label="Dismiss Corner Shops"]').click();
  await expect(tab('Dismissed')).toHaveText('Dismissed (2)');
  const late = page.waitForResponse((r) => r.request().method() === 'PATCH' && /rest\/v1\/prospects/.test(r.url()));
  answer();
  await (await late).finished();
  await expect(tab('Kept')).toHaveText('Kept (0)');
  await expect(tab('Dismissed')).toHaveText('Dismissed (2)');
  expect(prospectRows.get('100-high-sacramento').status).toBe('dismissed');
  expect(errors).toEqual([]);
});

// S96 — the act went through and only its answer was lost (design.md §4): pressing again says
// it is done, not that it is there already. Each stand-in does what was asked, then drops the line.
test('S96 Lost answer — a reset link, and a new account', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  await installSignedIn(page);
  await page.addInitScript(() => localStorage.clear());   // the sign-in page
  await page.route('**/js/config.js', async (route) => {   // sign-ups are closed for now: opened for this page
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('SIGN_UPS_OPEN = false', 'SIGN_UPS_OPEN = true') });
  });
  const lostThen = (status, body) => { let n = 0; return (route) => (route.request().method() === 'OPTIONS' ? route.fallback()
    : (n += 1) === 1 ? route.abort()
    : route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })); };
  await page.route('**/auth/v1/recover**', lostThen(429, { error_code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 42 seconds.' }));
  await page.route('**/auth/v1/signup**', lostThen(422, { error_code: 'user_already_exists', msg: 'User already registered' }));
  await page.goto('./', { waitUntil: 'load' });
  const send = page.locator('.authgate__send'), why = page.locator('.authgate .inline-msg.err'), done = page.locator('.authgate .inline-msg.ok');
  await page.getByLabel('Email').fill('me@example.com');

  await page.locator('.authgate__link', { hasText: 'Forgot password?' }).click();
  const secret = () => page.evaluate((ref) => localStorage.getItem(`sb-${ref}-auth-token-code-verifier`), PROJECT_REF);
  await send.click();
  await expect(why).toHaveText('Network error — check your connection and try again.');
  const first = await secret();   // what the emailed link needs to open
  expect(first).toContain('recovery');
  await send.click();
  await expect(done).toHaveText('Check your email for a link to set a new password. If it does not open, ask again in a minute.');
  await expect(why).toHaveCount(0);
  await isBack(send, 'Send reset link');
  expect(await secret()).toBe(first);

  await page.locator('.authgate__link', { hasText: 'Back to sign in' }).click();
  await page.locator('.authgate__link', { hasText: 'Create an account' }).click();
  await page.getByLabel('Password').fill('a long password');
  await send.click();
  await expect(why).toBeVisible();
  await send.click();
  await expect(done).toHaveText('Your account is made. Sign in with your password.');
  await expect(why).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S96 Lost answer — Import, pressed again after the deal was added', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  const { rows } = await installSignedIn(page);
  let added = 0, dropped = false;
  await page.route('**/rest/v1/properties**', (route) => {
    if (route.request().method() === 'GET' && dropped) return route.abort();   // and it stays down for a while
    if (route.request().method() !== 'POST' || (added += 1) > 1) return route.fallback();
    dropped = true;
    for (const row of [JSON.parse(route.request().postData())].flat()) rows.set(row.id, { id: row.id, name: row.name, data: row.data });
    return route.abort();
  });
  await page.goto('./#/properties', { waitUntil: 'load' });
  const paste = async () => {   // on the page that is up: WebKit loads it anew when sent to its own address
    await page.locator('button:has-text("Import listing or rent roll")').first().click();
    await page.locator('.import-modal .import-ta').fill('https://www.crexi.com/properties/123456');
    await page.locator('.import-modal .dialog-footer .btn-primary').click();
  };
  const offer = page.locator('.toast', { hasText: "Couldn't save that change" });
  await paste();
  await expect(offer).toBeVisible();   // nothing can say that it was saved
  expect(rows.size).toBe(1);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  dropped = false;   // the line is back, and the deals are read again: the deal is there
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.lcard-grid .lcard')).toHaveCount(1, { timeout: 30_000 });
  await paste();
  await expect(page.locator('.toast', { hasText: 'Listing imported.' })).toBeVisible();
  await expect(page.locator('dialog.reimport-modal')).toHaveCount(0);
  expect(rows.size).toBe(1);
  expect(errors).toEqual([]);
});

test('S96 Lost answer — what was read, saved but not heard of, is not "changed meanwhile"', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', tenants: [], updatedAt: '2026-01-01T00:00:00.000Z' }] });
  let dropped = false, writes = 0;
  await page.route('**/rest/v1/properties**', (route) => {
    const req = route.request();
    if (req.method() === 'PATCH' && (writes += 1) === 1) {   // saved, and the line drops
      rows.set('a', { ...rows.get('a'), ...JSON.parse(req.postData()) });
      dropped = true;
      return route.abort();
    }
    return req.method() === 'GET' && dropped ? route.abort() : route.fallback();   // and it stays down for a while
  });
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.locator('button:has-text("Import listing or rent roll")').first().click();
  await page.locator('.import-modal .import-ta').fill('Tenant\tSF\tRent\nBaker\t1,000\t2,000');
  await page.locator('.import-modal .dialog-footer .btn-primary').click();
  const review = page.locator('dialog.review-modal'), save = review.locator('.dialog-footer .btn-primary');
  await review.getByLabel('Put it in').selectOption('a');
  await save.click();
  await expect(page.locator('.toast')).toContainText("Couldn't save that change");
  await expect(review).toBeVisible();
  await expect(save).toBeEnabled({ timeout: 30_000 });   // the review is back, the reload given up
  dropped = false;   // the line is back, and the deals are read again
  const read = page.waitForResponse((r) => /rest\/v1\/properties/.test(r.url()) && r.request().method() === 'GET');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await (await read).finished();
  await save.click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'changed meanwhile' })).toHaveCount(0);
  expect(rows.get('a').data.tenants.map((t) => t.name)).toContain('Baker');
  expect(errors).toEqual([]);
});

/** `line.lose(method)`: the next such write is stored, its answer is lost, and the deals and settings can't be read until `line.down` is false. */
async function shakyLine(page, rows) {
  const line = { down: false, next: null, lose: (method) => { line.next = method; } };
  await page.route('**/rest/v1/properties**', (route) => {
    const req = route.request();
    if (req.method() === 'GET' && line.down) return route.abort();
    if (req.method() !== line.next) return route.fallback();
    const [row] = [JSON.parse(req.postData())].flat(), id = row.id || new URL(req.url()).searchParams.get('id').slice('eq.'.length);
    rows.set(id, { ...rows.get(id), id, ...row });
    line.next = null;
    line.down = true;
    return route.abort();
  });
  return line;
}

test('S96 Lost answer — settings: Buying criteria and a new market, pressed again, are saved', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', updatedAt: '2026-01-01T00:00:00.000Z' }] });
  const line = await shakyLine(page, rows), values = () => rows.get('app-settings').data.values;
  const pressTwice = async (form, method, arrived, said) => {
    const save = form.locator('.dialog-footer .btn-primary');
    line.lose(method);
    await save.click();
    await expect.poll(() => line.down).toBe(true);
    await expect(save).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('.toast', { hasText: "Couldn't save that change" }).last()).toBeVisible();   // nothing can say that it was saved
    arrived();
    line.down = false;
    await save.click();
    await expect(page.locator('.toast', { hasText: said })).toBeVisible();
    await expect(form).toHaveCount(0);
    await expect(page.locator('.toast', { hasText: /somewhere else|before this one/ })).toHaveCount(0);
    arrived();
  };
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.click('#btn-criteria');   // the first settings this account ever saves
  await page.locator('.criteria-modal').getByLabel('Minimum CAP %').fill('9');
  await pressTwice(page.locator('.criteria-modal'), 'POST', () => expect(values().minCap).toBe(0.09), 'Buying criteria saved.');

  await page.goto('./#/markets', { waitUntil: 'load' });
  await page.locator('button', { hasText: 'Add' }).first().click();
  await page.locator('.market-modal').getByLabel('Market', { exact: true }).fill('Reno, NV');
  await pressTwice(page.locator('.market-modal'), 'PATCH', () => expect(values().market.markets.map((m) => m.name)).toEqual(['Reno, NV']), 'Reno, NV saved.');
  expect(values().minCap).toBe(0.09);
  expect(errors).toEqual([]);
});

test('S96 Lost answer — Add on Targets, pressed again, makes one deal and marks the listing', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchCrashes(page);
  const { rows, prospectRows } = await installSignedIn(page, { prospects: sampleProspects() });
  const line = await shakyLine(page, rows);
  const why = page.locator('.inline-msg.err'), added = page.locator('#targets-tab-added');
  const pressAgain = async (add, count) => {
    await add.click();
    await expect(added).toHaveText(`Added (${count})`);
    await page.locator('.papers-modal').getByRole('button', { name: 'Not now' }).click();
    await expect(why).toHaveCount(0);
    await expect(page.locator('.toast.err', { hasText: 'somewhere else' })).toHaveCount(0);
    expect(rows.size).toBe(count);
  };
  await page.goto('./#/targets', { waitUntil: 'load' });

  // The deal was made, and that is what was not heard of.
  const shops = page.locator('button[aria-label="Add to my properties: Corner Shops"]');
  line.lose('POST');
  await shops.click();
  await expect(why).toContainText("Couldn't add Corner Shops.", { timeout: 30_000 });
  expect([rows.size, prospectRows.get('100-high-sacramento').status]).toEqual([1, 'new']);
  line.down = false;
  await pressAgain(shops, 1);
  expect(prospectRows.get('100-high-sacramento')).toMatchObject({ status: 'added', property_id: [...rows.keys()][0] });

  // The deal was made and the listing marked, and the mark was not heard of.
  const low = '200-low-sacramento', lowSt = page.locator('button[aria-label="Add to my properties: 200 Low St"]');
  let lose = true;
  await page.route('**/rest/v1/prospects**', (route) => {
    if (route.request().method() !== 'PATCH' || !lose) return route.fallback();
    lose = false;
    prospectRows.set(low, { ...prospectRows.get(low), ...JSON.parse(route.request().postData()) });
    return route.abort();
  });
  await lowSt.click();
  await expect(why).toContainText("Couldn't save that change to 200 Low St.");
  expect([rows.size, prospectRows.get(low).status]).toEqual([2, 'added']);
  await pressAgain(lowSt, 2);
  expect(errors).toEqual([]);
});
