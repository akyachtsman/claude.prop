// dialogs.spec.js — what the buttons on a deal's page open, Import, and every way to close them.

import { test, expect } from './_site.js';
import { installSignedIn, sampleProspects } from './_supabase-mock.js';
import { onLaptop, watchErrors, LAND_DEAL, kpis, archiveCard, openList, loadSample, setField } from './_steps.js';
import { shortDate } from '../../../../js/format.js';   // a date of another year says its year
import { sampleProperty } from '../../../../js/sample.js';

onLaptop();
// Signed in against a stubbed Supabase, on an empty account: "Load sample deal" and
// "+ Add property" are the ways to start.
test.beforeEach(async ({ page }) => { await installSignedIn(page); });

test('S30 Photos — add photo links (deduped + sanitized), view them, remove one, and Save', async ({ page }) => {
  const errors = watchErrors(page);
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64');
  await page.route('https://ex.com/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await loadSample(page);
  const btn = page.locator('button[aria-label^="Photos"]');
  await expect(btn).toContainText('0');
  await btn.click();
  const dlg = page.locator('dialog.gallery-modal[open]');
  await expect(dlg).toBeVisible();
  // The house dialog (design.md §10, §12): its title, a labelled box, Cancel and Save.
  await expect(dlg.locator('.dialog-title')).toHaveText('Photos');
  await expect(dlg.locator('label', { hasText: 'Add photo links' })).toBeVisible();
  await expect(dlg.locator('.dialog-footer button')).toHaveText(['Cancel', 'Save']);
  await expect(dlg.locator('textarea[aria-label="Add photo links"]')).toBeFocused();
  // Nothing new: the refusal sits under the box, not only in a toast (§18).
  await page.fill('textarea[aria-label="Add photo links"]', 'javascript:alert(1)');
  await page.click('button:has-text("Add photos")');
  await expect(dlg.locator('.inline-msg.err')).toContainText('No new photo links found');
  // four lines: two good URLs, a javascript: URL (dropped), and a duplicate
  await page.fill('textarea[aria-label="Add photo links"]',
    'https://ex.com/1.jpg\nhttps://ex.com/2.jpg\njavascript:alert(1)\nhttps://ex.com/1.jpg');
  await page.click('button:has-text("Add photos")');
  await expect(dlg.locator('.gallery__cell')).toHaveCount(2);   // deduped + junk dropped
  await expect(dlg.locator('.inline-msg.ok')).toHaveText('2 photos added. Save to keep them.');
  await expect(btn).toContainText('0');                        // nothing stored before Save
  // The viewer: a house dialog over the gallery, Previous / Next and the arrow keys
  await dlg.locator('button[aria-label="View photo 1"]').click();
  const viewer = page.locator('dialog.lightbox-modal[open]');
  await expect(viewer.locator('.dialog-title')).toHaveText('Photo 1 of 2');
  await expect(viewer.locator('button', { hasText: 'Next' })).toBeFocused();
  await viewer.locator('button', { hasText: 'Next' }).click();
  await expect(viewer.locator('.dialog-title')).toHaveText('Photo 2 of 2');
  await page.keyboard.press('ArrowRight');
  await expect(viewer.locator('.dialog-title')).toHaveText('Photo 1 of 2');
  await page.keyboard.press('Escape');
  await expect(page.locator('.lightbox-modal')).toHaveCount(0);
  await expect(dlg).toBeVisible();                             // the gallery survives the viewer's Escape
  await expect(dlg.locator('button[aria-label="View photo 1"]')).toBeFocused();
  // Holding changes: Escape does nothing to the gallery (§10).
  await page.keyboard.press('Escape');
  await expect(dlg).toBeVisible();
  // Remove one (×, "Remove photo N"), then Save: stored once, toasted, kept after reload
  await dlg.locator('button[aria-label="Remove photo 1"]').click();
  await expect(dlg.locator('.gallery__cell')).toHaveCount(1);
  await dlg.locator('.dialog-footer button', { hasText: 'Save' }).click();
  await expect(page.locator('.gallery-modal')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('Photos saved.');
  await expect(btn).toContainText('1');
  await expect(btn).toBeFocused();
  // Cancel throws changes away
  await btn.click();
  await dlg.locator('button[aria-label="Remove photo 1"]').click();
  await dlg.locator('.dialog-footer button', { hasText: 'Cancel' }).click();
  await expect(btn).toContainText('1');
  await page.waitForTimeout(600);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('button[aria-label^="Photos"]')).toContainText('1');
  expect(errors).toEqual([]);
});

test('S31 import — one box takes a Crexi URL (server) or LoopNet page source (parsed in-browser)', async ({ page }) => {
  // BUDGET: 13 page loads and dialogs. On CI's iphone it took 20.3s on a fast runner
  // and 29.6s on a slow one (4361dd4, fd1970a), so the default 30s ran out with
  // every step still working (b47098d). 90s is about 3x the slow run.
  test.setTimeout(90_000);
  await loadSample(page);                 // boots the signed-in app
  const box = 'textarea[aria-label="Listing URL, page source or table"]';
  const openImport = async () => { await openList(page); await page.waitForSelector('.lcard'); await page.click('.toolbar button:text-is("Import listing or rent roll")'); await expect(page.locator('.import-modal')).toBeVisible(); };
  const notNow = () => page.click('.papers-modal .dialog-footer button:text-is("Not now")');

  // (a) unsupported input surfaces an error, no navigation
  await openImport();
  await page.fill(box, 'just some words');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(page.locator('.import-modal .inline-msg.err')).toContainText(/doesn.t look like/i);   // under the box (§18)
  await expect(page.locator('.import-modal .inline-msg.err')).toHaveAttribute('role', 'alert');

  // (b) a LoopNet URL is refused with a hint to paste the source instead
  await page.fill(box, 'https://www.loopnet.com/Listing/x/10000001/');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(page.locator('.import-modal .inline-msg.err')).toContainText(/page source/i);

  // (c) a Crexi URL imports via the (stubbed) Edge Function and opens the property
  await page.fill(box, 'https://www.crexi.com/properties/2606773/california-3091-marysville-boulevard');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(page.locator('.toast', { hasText: 'Listing imported.' })).toBeVisible();   // confirmed before the detail screen
  await notNow();                         // S87: its rent roll is asked for first
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('button[aria-label^="Photos"]')).toContainText('2');
  await page.click('button[aria-label="Listing details"]');
  await expect(page.locator('input[aria-label="Subtype"]')).toHaveValue('Auto Shop');
  await expect(page.locator('input[aria-label="Source"]')).toHaveValue(/crexi\.com/);
  await page.keyboard.press('Escape');   // close the Listing-details modal before reopening Import

  // (d) pasted LoopNet page source is parsed in-browser (no network) into a property
  await openImport();
  const ld = JSON.stringify({ '@type': ['RealEstateListing', 'Product'], '@id': 'https://www.loopnet.com/Listing/1835-Example-Ave/10000001/#listing', name: '1835 Example Ave', url: 'https://www.loopnet.com/Listing/1835-Example-Ave/10000001/', offers: [{ price: 1050000, '@type': 'Offer' }], additionalProperty: [{ name: 'Property Type', value: ['Retail'] }, { name: 'Property Subtype', value: ['Storefront Retail/Office'] }, { name: 'Gross Leasable Area', value: ['4,697 SF'] }, { name: 'Year Built', value: ['1960'] }] });
  const source = `<!DOCTYPE html><html><body><img src="https://images1.loopnet.com/i2/H/110/1835-Example-Ave-Sacramento-CA-Building-Photo-1-Large.jpg"><script type="application/ld+json">${ld}</script></body></html>`;
  await page.fill(box, source);
  await page.click('.import-modal .dialog-footer .btn-primary');
  await notNow();
  await page.waitForSelector('.kpi-strip');
  await page.click('button[aria-label="Listing details"]');
  await expect(page.locator('input[aria-label="Subtype"]')).toHaveValue('Storefront Retail/Office');
  await expect(page.locator('input[aria-label="Source"]')).toHaveValue(/loopnet\.com/);
  await page.keyboard.press('Escape');

  // (e) the same listing again asks first: Update keeps the worked numbers and
  // refreshes the listing's own; a separate deal leaves the first one alone.
  const offer = page.locator('input[aria-label="Offer price"]');
  await setField(page, 'input[aria-label="Offer price"]', '900000');
  await page.locator('input[aria-label="Tenant name"]').first().fill('Corner Bakery');
  await page.locator('input[aria-label="Tenant name"]').first().blur();
  const again = async (button) => {
    await openImport();
    await page.fill(box, source.replace('1050000', '990000'));
    await page.click('.import-modal .dialog-footer .btn-primary');
    const dlg = page.locator('dialog.reimport-modal[open]');
    await expect(dlg.locator('.dialog-title')).toHaveText('You already have this listing');
    await dlg.locator('button', { hasText: button }).click();
  };
  await again('Cancel');
  await expect(page.locator('.lcard')).toHaveCount(3);
  await again('Update listing details');
  await page.waitForSelector('.kpi-strip');
  await expect(offer).toHaveValue('$900,000');
  await expect(page.locator('input[aria-label="Asking"]')).toHaveValue('$990,000');
  await expect(page.locator('input[aria-label="Tenant name"]').first()).toHaveValue('Corner Bakery');
  await again('Add a separate deal');
  await notNow();
  await page.waitForSelector('.kpi-strip');
  await expect(offer).toHaveValue('$990,000');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard')).toHaveCount(4);
});

test('Property type outside the list — an imported "Land" shows as Land, not as the first choice', async ({ page }) => {
  await installSignedIn(page, { seed: [{ ...JSON.parse(JSON.stringify(LAND_DEAL)) }] });
  await page.goto('./#/p/land', { waitUntil: 'load' });
  await expect(page.locator('select[aria-label="Type"]')).toHaveValue('Land');
});

test('S43 Listing details — the house dialog: labelled fields, Save stores, Cancel discards, typing holds Escape', async ({ page }) => {
  await loadSample(page);
  const subtype = page.locator('.desc-modal input[aria-label="Subtype"]');
  await page.click('button[aria-label="Listing details"]');
  const dlg = page.locator('dialog.desc-modal[open]');
  await expect(dlg.locator('.dialog-title')).toHaveText('Listing details');
  // §12: every field's label sits above it and stays visible.
  for (const name of ['Address', 'City', 'State', 'ZIP', 'Subtype', 'Broker', 'Source', 'Photos link', 'Description']) {
    await expect(dlg.locator('.field .label', { hasText: name })).toBeVisible();
  }
  await expect(dlg.locator('.dialog-footer button')).toHaveText(['Cancel', 'Save']);
  // Unsaved typing: Escape and the backdrop do nothing; Cancel discards it.
  await subtype.fill('Strip center');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeVisible();
  await dlg.locator('button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.desc-modal')).toHaveCount(0);
  await expect(page.locator('button[aria-label="Listing details"]')).toBeFocused();   // back on the opener
  await page.click('button[aria-label="Listing details"]');
  await expect(subtype).toHaveValue('');
  // Save stores it, says so, and it survives a reload (auto-saved).
  await subtype.fill('Strip center');
  await page.locator('.desc-modal .btn-primary', { hasText: 'Save' }).click();
  await expect(page.locator('.desc-modal')).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Listing details saved.' })).toBeVisible();
  await page.waitForTimeout(800);   // the debounced auto-save
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await page.click('button[aria-label="Listing details"]');
  await expect(subtype).toHaveValue('Strip center');
});

test('S43 location — city, state and ZIP are saved, and the Properties search finds them', async ({ page }) => {
  test.setTimeout(90_000);   // 28.5s on a slow CI iphone (b47098d): see S31's budget
  await loadSample(page);
  await page.click('button[aria-label="Listing details"]');
  await page.fill('.desc-modal input[aria-label="City"]', 'Reno');
  await page.fill('.desc-modal input[aria-label="State"]', 'NV');
  await page.fill('.desc-modal input[aria-label="ZIP"]', '89501');
  await page.locator('.desc-modal').getByLabel('Units', { exact: true }).fill('10');
  await page.locator('.desc-modal').getByLabel('Units rented').fill('9');
  await page.locator('.desc-modal .btn-primary', { hasText: 'Save' }).click();
  await expect(page.locator('.desc-modal')).toHaveCount(0);
  await page.reload({ waitUntil: 'load' });
  await page.click('button[aria-label="Listing details"]');
  await expect(page.locator('.desc-modal').getByLabel('Units', { exact: true })).toHaveValue('10');
  await expect(page.locator('.desc-modal').getByLabel('Units rented')).toHaveValue('9');
  // 0 is an answer (an empty building); a blank is not
  const rented = async (value) => {
    await page.locator('.desc-modal').getByLabel('Units rented').fill(value);
    await page.locator('.desc-modal .btn-primary', { hasText: 'Save' }).click();
    await page.click('button[aria-label="Listing details"]');
    await expect(page.locator('.desc-modal').getByLabel('Units rented')).toHaveValue(value);
  };
  await rented('0');
  await rented('');
  await page.click('.desc-modal button:has-text("Cancel")');
  await page.click('#nav-properties');
  for (const q of ['reno', '89501']) {
    await page.fill('input[aria-label="Search properties"]', q);
    await expect(page.locator('.lcard')).toHaveCount(1);
  }
  await page.fill('input[aria-label="Search properties"]', 'tahoe');
  await expect(page.locator('.lcard')).toHaveCount(0);
});

test('S46 deal checks — the count, the list, the Type switch, and every way out', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  const btn = page.locator('.checks-btn');
  const dlg = page.locator('dialog.checks-modal');
  await expect(btn).toHaveText('0 of 10 pass');
  await btn.click();
  await expect(dlg.locator('.dialog-title')).toHaveText('Deal checks');
  await expect(dlg.locator('.check-item')).toHaveCount(10);
  await expect(dlg.locator('.check-item .pill')).toHaveText(Array(10).fill('Fail'));   // in words, not colour alone
  await expect(dlg.locator('.check-item').first()).toContainText('CAP 5.13%, needs at least the 7.87% loan cost');
  await expect(dlg.locator('.check-item').nth(1)).toContainText('7.05%, needs at least 9.00%');
  // Escape, the backdrop and × each close it and return focus to the button.
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(btn).toBeFocused();
  await btn.click();
  await page.mouse.click(5, 5);
  await expect(dlg).toHaveCount(0);
  await btn.click();
  await dlg.locator('button[aria-label="Close"]').click();
  await expect(dlg).toHaveCount(0);
  // An edit moves the count: at half the price the four loan checks and the three rate checks pass.
  await setField(page, 'input[aria-label="Offer price"]', '500000');
  await expect(btn).toHaveText('7 of 10 pass');
  // Changing Type swaps the lease checks for the apartment expense check.
  await page.selectOption('select[aria-label="Type"]', 'Multifamily');
  await expect(btn).toHaveText('7 of 8 pass');
  await btn.click();
  await expect(dlg.locator('.check-item__label').last()).toHaveText('Can be refinanced');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('S50 Lease rollover and Lender view — what the cards open', async ({ page }) => {
  await loadSample(page);
  await page.click('button[aria-label="Lease rollover"]');
  const roll = page.locator('dialog.rollover-modal[open]');
  await expect(roll.locator('.dialog-facts dd')).toHaveCount(4);
  await expect(roll.locator('.dialog-facts dd').first()).toHaveText('76.83%');            // 8,883 of 11,562 SF pays rent
  await expect(roll.locator('.dialog-facts dd').last()).toHaveText('100%');               // all of it before the year-10 maturity
  await expect(roll.locator('.rollover-table tbody tr')).toHaveCount(2);
  await expect(roll.locator('.rollover-table tbody tr').first()).toContainText('2028');
  await expect(roll.locator('.rollover-table tbody tr').first()).toContainText('67%');
  await page.keyboard.press('Escape');
  await expect(roll).toHaveCount(0);
  await page.click('button[aria-label="Lender view"]');
  const lend = page.locator('dialog.lender-modal[open]');
  await expect(lend).toContainText('7.05%');                                              // debt yield
  await expect(lend).toContainText('Largest loan at 1.25 DSCR');
  await expect(lend).toContainText('$725,708');                                           // due in year 10
  await lend.locator('button[aria-label="Close"]').click();
  await expect(lend).toHaveCount(0);
  // the press that opens it may be what commits an edit: it shows the new numbers
  await page.locator('input[aria-label="Loan 1 LTV"]').fill('50');
  await page.evaluate(() => { document.activeElement.blur(); document.querySelector('button[aria-label="Lender view"]').click(); });
  await expect(lend.locator('.dialog-facts dd').nth(1)).toHaveText('50.00%');
});

// DISMISS (project overlays) — test.md's dismisser gate: for EVERY overlay, prove
// the close control AND Escape AND the backdrop each actually hide it.
//
// ⚠️ THE GENERIC DISMISS SCENARIO CANNOT COVER THIS APP'S OVERLAYS, and passing is
// not evidence that it did (Codex, #116). Two of its selectors simply do not match
// anything here:
//   app.spec.js:2520  CLOSE    — matches aria-label*="close", .close, .modal-close,
//                                "Close"/"Cancel"/×/✕ — but NOT the `Done` buttons
//                                the gallery and Listing-details modals use.
//   app.spec.js:2605  backdrop — matches .backdrop, .modal-backdrop,
//                                .overlay-backdrop, [data-backdrop] — and this app's
//                                ONLY backdrop class is `.modal__overlay`, so the
//                                generic backdrop leg has never found a backdrop in
//                                this project at all.
// It is also limited to overlays reachable from the default state: the photo gallery
// needs the Photos button, the lightbox needs a photo to exist, and Listing details needs
// the Details button. So every path below is one nothing else asserts.
// The Delete permanently confirmation on the Archive rows is the house dialog
// (styles/components.js, House.confirm): its × is aria-label="Close" and its
// backdrop is the native <dialog>'s own, so it is walked here by name too.
// (The first-sign-in account modal is the fifth overlay; `installSignedIn` suppresses
// the reconcile in this file, so its three paths are covered in auth.spec.js, where
// reconcile can be enabled.)
// Backdrop clicks are aimed at (5,5) — the overlay's own corner, clear of the
// centred panel — because clicking the overlay's centre hits the panel instead and
// the handlers deliberately only close on `e.target === overlay`.
test('DISMISS project overlays — gallery, photo viewer, Listing details, Import and the delete confirmation each close by control, Escape AND backdrop', async ({ page }) => {
  // BUDGET — derived, per the kit's own convention (app.spec.js: "Every scenario
  // below sets its own test.setTimeout and derives it"); its DISMISS carries
  // 300_000. This one carried NOTHING and inherited the config's 30_000, which is
  // why it timed out on `iphone` in CI while passing everywhere else.
  //
  // MEASURED on 7a5e3a9, same commit, same code: desktop 3.4s · mobile-chrome 2.2s
  // · tablet (webkit) 19.7s · iphone (webkit) >31.4s, killed by the 30s test
  // timeout mid-action. Note what the two attempts prove: the first died on the
  // backdrop click and the retry on the `Done` click — DIFFERENT steps, which is
  // the signature of a clock running out, not of a broken dismissal path. tablet
  // is the same engine and passed all twelve cycles.
  //
  // 12 open-dismiss cycles, and webkit on this runner is ~1.5-1.7x the tablet cost
  // (NAV back-flow 7.3s -> 11.0s; Photos gallery 9.4s -> 16.1s), so the slowest
  // engine needs ~33s. 180s is ~5x that. The delete confirmation (sixth
  // overlay, four paths) brings it to 16 cycles, ~44s on the slowest engine at
  // the same rate, so 180s is still ~4x. Re-derive if another overlay is added:
  // the cost is per cycle, not per test.
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  // Serve a real pixel for the fixture photo URLs. test.md -> "stub the
  // collaborators, never the subject": the subject here is DISMISSAL, the image is
  // a collaborator, and unstubbed it fails with ERR_TUNNEL_CONNECTION_FAILED and
  // trips the console-error gate on a flow that is otherwise correct. Stubbing it
  // also means the gallery and lightbox render an actual image rather than a
  // broken one.
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64');
  await page.route('https://ex.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await loadSample(page);
  const photos = page.locator('button[aria-label^="Photos"]');

  // Seed one photo so the viewer is reachable at all.
  await photos.click();
  await page.fill('textarea[aria-label="Add photo links"]', 'https://ex.com/1.jpg\nhttps://ex.com/2.jpg');
  await page.click('button:has-text("Add photos")');
  await page.click('.gallery-modal .dialog-footer button:has-text("Save")');
  await expect(page.locator('.gallery-modal')).toHaveCount(0);

  // ── gallery (a house dialog): Cancel, ×, Escape and a press on the backdrop
  for (const dismiss of [
    async () => page.click('.gallery-modal button:has-text("Cancel")'),
    async () => page.locator('.gallery-modal .dialog-header button[aria-label="Close"]').click(),
    async () => page.keyboard.press('Escape'),
    async () => page.mouse.click(5, 5),
  ]) {
    await photos.click();
    await expect(page.locator('dialog.gallery-modal[open]')).toBeVisible();
    await dismiss();
    await expect(page.locator('.gallery-modal')).toHaveCount(0);
  }

  // ── viewer (a house dialog over the gallery): ×, Escape and the backdrop. The
  // gallery must SURVIVE each one: the viewer is the top dialog and owns them.
  await photos.click();
  for (const dismiss of [
    async () => page.locator('.lightbox-modal button[aria-label="Close"]').click(),
    async () => page.keyboard.press('Escape'),
    async () => page.mouse.click(5, 5),
  ]) {
    await page.locator('button[aria-label="View photo 1"]').click();
    await expect(page.locator('dialog.lightbox-modal[open]')).toBeVisible();
    await dismiss();
    await expect(page.locator('.lightbox-modal')).toHaveCount(0);
    await expect(page.locator('dialog.gallery-modal[open]')).toBeVisible();
  }
  await page.keyboard.press('Escape');                       // tidy up the gallery
  await expect(page.locator('.gallery-modal')).toHaveCount(0);

  // ── Listing details (Details on the dashboard), the house dialog: Cancel, ×,
  // Escape, and a press on the backdrop (outside the native <dialog>'s box).
  for (const dismiss of [
    async () => page.click('.desc-modal button:has-text("Cancel")'),
    async () => page.locator('.desc-modal button[aria-label="Close"]').click(),
    async () => page.keyboard.press('Escape'),
    async () => page.mouse.click(5, 5),
  ]) {
    await page.click('button[aria-label="Listing details"]');
    await expect(page.locator('dialog.desc-modal[open]')).toBeVisible();
    await dismiss();
    await expect(page.locator('.desc-modal')).toHaveCount(0);
  }

  // ── Import (list view), the house dialog: Cancel, ×, Escape, backdrop
  await openList(page);
  await page.waitForSelector('.lcard');
  for (const dismiss of [
    async () => page.click('.import-modal button:has-text("Cancel")'),
    async () => page.locator('.import-modal button[aria-label="Close"]').click(),
    async () => page.keyboard.press('Escape'),
    async () => page.mouse.click(5, 5),
  ]) {
    await page.click('.toolbar button:text-is("Import listing or rent roll")');
    await expect(page.locator('dialog.import-modal[open]')).toBeVisible();
    await dismiss();
    await expect(page.locator('.import-modal')).toHaveCount(0);
  }

  // ── Delete permanently confirmation (the house dialog, Archive rows): ×,
  // Cancel, Escape, backdrop. A native <dialog>'s backdrop press lands on the
  // dialog element outside its box, so the press is at the window's corner.
  // Every path must leave the deal where it was.
  await archiveCard(page, 'button[aria-label^="Archive 715 Plumas"]');
  await page.click('#nav-archive');
  await page.waitForSelector('.archive-table');
  for (const dismiss of [
    async () => page.locator('dialog.dialog[open] button[aria-label="Close"]').click(),
    async () => page.locator('dialog.dialog[open] button', { hasText: 'Cancel' }).click(),
    async () => page.keyboard.press('Escape'),
    async () => page.mouse.click(5, 5),
  ]) {
    await page.locator('.archive-del').first().click();
    await expect(page.locator('dialog.dialog[open]')).toBeVisible();
    await dismiss();
    await expect(page.locator('dialog.dialog')).toHaveCount(0);
    await expect(page.locator('.archive-table tbody tr')).toHaveCount(1);
  }

  expect(errors).toEqual([]);
});

test('S59 Escrow — dates and papers on a deal under contract, among the next steps until done, kept with the account', async ({ page }) => {
  test.setTimeout(90_000);   // seven page loads, 28.2s on CI's tablet and over 30s on its iphone: see S31's budget
  const errors = watchErrors(page);
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  await installSignedIn(page, { seed: [
    { ...sampleProperty(), id: 'a', name: 'Alpha' },
    { ...sampleProperty(), id: 'b', name: 'Bravo', track: { stage: 'Screening', next: 'Call the broker', nextDate: day(1) } },
  ] });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  const button = page.locator('.photos-btn', { hasText: /escrow/i });
  await expect(button).toBeHidden();                                                    // nothing to track while screening
  await page.click('.topbar__edit');
  await page.selectOption('select[aria-label="Stage"]', 'Under contract');
  await expect(button).toHaveText('Add escrow dates');

  await button.click();
  const box = page.locator('.escrow-modal');
  const date = (label) => box.getByLabel(label, { exact: true });
  await box.getByLabel('Deposit $').fill('25,000');
  await date('Inspection ends').fill(day(-2));
  await date('Appraisal due').fill(day(5));
  await date('Loan approval due').fill(day(12));
  await date('Deposit refundable until').fill(day(8));
  await date('Closing date').fill(day(30));
  await expect(box.locator('.escrow-when')).toHaveText(['2 days late', 'In 5 days', 'In 12 days', 'In 8 days', 'In 30 days']);
  await box.getByLabel(/^Rent roll/).check();
  await box.getByLabel(/^Title report/).check();
  await box.locator('.btn-primary').click();
  await expect(button).toHaveText('Escrow: 1 late');

  // Home: every date with the other deals' steps, soonest first; five, then all.
  await page.click('#nav-home');
  const steps = page.locator('.home-steps tbody tr');
  await expect(steps).toHaveText([/Alpha.*Inspection deadline.*\(late\)/, /Bravo.*Call the broker/, /Alpha.*Appraisal deadline/,
    /Alpha.*Last day to get the \$25,000 deposit back/, /Alpha.*Loan approval deadline/]);
  await page.click('button:has-text("Show all 6 steps")');
  await expect(steps).toHaveCount(6);
  await expect(steps.last()).toContainText('Closing date');
  await expect(steps.last().locator('.row-open')).toBeFocused();
  await page.click('#nav-properties');
  await expect(page.locator('.lcard', { hasText: 'Alpha' }).locator('.lcard__next')).toContainText('Next: Inspection deadline by');

  // Kept with the account: a device that has never seen the deal shows the same.
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.locator('.lcard__open', { hasText: 'Alpha' }).click();
  await button.click();
  await expect(box.getByLabel('Deposit $')).toHaveValue('25,000');
  await expect(date('Closing date')).toHaveValue(day(30));
  await expect(box.locator('.escrow-papers input:checked')).toHaveCount(2);

  // Done: no longer late, no longer a step. Cancel keeps what was saved.
  await date('Inspection ends: done').check();
  await box.locator('.btn-primary').click();
  await expect(button).toHaveText('Escrow: 2 of 8 papers');
  await button.click();
  await date('Closing date').fill('');
  await box.locator('button:has-text("Cancel")').click();
  await page.click('#nav-home');
  await expect(steps).toHaveCount(5);
  await expect(steps.first()).toContainText('Call the broker');

  // Closed: the dates are over, and what was typed is still there if it reopens.
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await page.click('.topbar__edit');
  await page.selectOption('select[aria-label="Stage"]', 'Closed');
  await expect(button).toBeHidden();
  await page.click('#nav-home');
  await expect(steps).toHaveCount(1);
  await page.click('.home-steps .row-open');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await page.click('.topbar__edit');
  await page.selectOption('select[aria-label="Stage"]', 'Under contract');
  await expect(button).toHaveText('Escrow: 2 of 8 papers');
  expect(errors).toEqual([]);
});

test('S60 The cost of re-leasing — by year against the cash flow, on the usual numbers or the deal\'s own, outside every KPI', async ({ page }) => {
  test.setTimeout(90_000);   // about as long as S59: see S31's budget
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const openDeal = async () => { await page.click('#nav-properties'); await page.locator('.lcard__open', { hasText: 'Alpha' }).click(); await page.waitForSelector('.kpi-strip'); };
  await page.goto('./', { waitUntil: 'load' });
  await openDeal();
  const headline = await page.locator('.kpi-strip').innerText();
  const open = page.locator('button[aria-label="Lease rollover"]');
  const box = page.locator('.rollover-modal');
  const need = (row) => box.locator('.releasing-table tbody tr').nth(row).locator('td').nth(4);
  await open.click();
  await expect(box.locator('.releasing-table tbody tr')).toHaveCount(5);
  // $2,500 a month on each of the leases, 6 months, $20 a foot, 6% of 5 years' rent.
  await expect(box.locator('.releasing-answer')).toContainText('Re-leasing takes $249,660 over 5 years.');
  await expect(box.locator('.releasing-answer')).toContainText('does not cover it');

  // Changed for this deal: the table follows as you type; Cancel keeps nothing.
  await box.getByLabel('Improvements $/SF').fill('0');
  await box.getByLabel('Commission %').fill('0');
  await expect(box.locator('.releasing-answer')).toContainText('$45,000');
  await box.locator('button:has-text("Cancel")').click();
  await open.click();
  await expect(box.getByLabel('Improvements $/SF')).toHaveValue('20');
  await box.getByLabel('Months empty').fill('2');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  expect(await page.locator('.kpi-strip').innerText()).toBe(headline);

  // The usual numbers change in Buying criteria; this deal keeps its own.
  await page.click('#nav-home');
  await page.click('#home-criteria');
  await page.locator('.criteria-modal').getByLabel('Months empty').fill('12');
  await page.click('.criteria-modal .btn-primary');
  await page.evaluate(() => localStorage.clear());                                      // another device
  await page.reload({ waitUntil: 'load' });
  await openDeal();
  await open.click();
  await expect(box.getByLabel('Months empty')).toHaveValue('2');
  await box.locator('button:has-text("Use my usual numbers")').click();
  await expect(box.getByLabel('Months empty')).toHaveValue('12');
  await expect(box.locator('.releasing-answer')).toContainText('$294,660');
  await box.locator('.btn-primary').click();
  await openDeal();
  await open.click();
  await expect(box.getByLabel('Months empty')).toHaveValue('12');

  // Back to the usual numbers while the deal's own happen to equal them: from then
  // on it follows them all the same.
  const usual = async (months) => {
    await page.click('#nav-home');
    await page.click('#home-criteria');
    await page.locator('.criteria-modal').getByLabel('Months empty').fill(months);
    await page.click('.criteria-modal .btn-primary');
    await openDeal();
    await open.click();
  };
  await box.getByLabel('Months empty').fill('8');
  await box.locator('.btn-primary').click();
  await usual('8');
  await box.locator('button:has-text("Use my usual numbers")').click();
  await box.locator('.btn-primary').click();
  await usual('3');
  await expect(box.getByLabel('Months empty')).toHaveValue('3');
  expect(errors).toEqual([]);
});

test('S63 Deal log — notes, an offer with its price and document links, kept with the account', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const open = page.locator('button[aria-label^="Deal log"]'), box = page.locator('.log-modal');
  await page.goto('./#/analysis', { waitUntil: 'load' });
  await expect(open).toHaveText('Log');
  await open.click();
  await expect(box.getByLabel('Price $')).toBeHidden();
  await box.locator('button:has-text("Add to log")').click();
  await expect(box).toContainText('Write what happened first.');
  await box.getByLabel('Day').fill('2026-11-02');
  await box.getByLabel('What', { exact: true }).selectOption('Offer');
  await box.locator('button:has-text("Add to log")').click();
  await expect(box).toContainText('Write what happened first.');
  await box.getByLabel('Price $').fill('1,150,000');
  await box.locator('button:has-text("Add to log")').click();
  await expect(box.locator('.log-list li')).toHaveText([`${shortDate('2026-11-02')}, Offer $1,150,000`]);
  await box.getByLabel('Link').fill('rent roll');
  await box.locator('button:has-text("Add link")').click();
  await expect(box).toContainText('Paste a link that starts with http');
  await box.getByLabel('Name').fill('Rent roll');
  await box.getByLabel('Link').fill('https://example.com/roll.pdf');
  await box.locator('button:has-text("Add link")').click();
  // Typed and not added yet: Save keeps it.
  await box.getByLabel('Day').fill('2026-11-05');
  await box.getByLabel('What', { exact: true }).selectOption('Call');
  await box.getByLabel('What happened').fill('Broker says no');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  await expect(open).toHaveText('Log (3)');

  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#home-analysis');
  await open.click();
  await expect(box.locator('.log-entry')).toHaveText([`${shortDate('2026-11-05')}, CallBroker says no`, `${shortDate('2026-11-02')}, Offer $1,150,000`, 'Rent roll ↗']);
  await expect(box.locator('.log-entry a')).toHaveAttribute('href', 'https://example.com/roll.pdf');
  await box.locator(`button[aria-label="Remove call of ${shortDate('2026-11-05')}"]`).click();
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  await expect(open).toHaveText('Log (3)');
  expect(errors).toEqual([]);
});

test('S64 Cash to close — the fees by line, and whether each deal and listing fits the cash to invest', async ({ page }) => {
  test.setTimeout(60_000);   // five page loads: see S31's budget
  const errors = watchErrors(page);
  const deal = (id, name, stage) => ({ ...sampleProperty(), id, name, track: { stage, next: '', nextDate: '' } });
  await installSignedIn(page, { prospects: sampleProspects(), seed: [{ ...deal('a', 'Alpha', 'Offer made'), escrow: { deposit: 25000 } }, deal('b', 'Beta', 'Passed')] });
  const button = page.locator('button[aria-label^="Cash to close"]'), box = page.locator('.cash-modal'), strip = page.locator('.deal-strip');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(button).toHaveText('Cash to close');
  await expect(strip.locator('.deal-cell--accent .deal-cell__val')).toHaveText('$355,030');
  await button.click();
  await box.getByLabel('Lender points').fill('1');           // of the $944,970 borrowed
  await box.getByLabel('Title and escrow').fill('6,000');
  await expect(box.locator('.dialog-facts')).toContainText('$370,480');
  await expect(box.locator('.dialog-facts')).toContainText('$345,480 still to bring after your $25,000 deposit.');
  // a typo keeps the number that was there, in the total too, and says so
  await box.getByLabel('Lender points').focus();
  await box.getByLabel('Title and escrow').fill('60,00');
  await box.getByLabel('Lender points').focus();
  await expect(box.getByLabel('Title and escrow')).toHaveValue('6,000');
  await expect(box.locator('.dialog-facts')).toContainText('$370,480');
  await expect(box.getByText('“60,00” is not a number')).toBeVisible();      // in the window: a toast is behind it
  await box.getByLabel('Title and escrow').fill('7,000');
  await expect(box.getByText('is not a number')).toHaveCount(0);
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  await expect(strip.locator('.deal-cell--accent .deal-cell__val')).toHaveText('$355,030');
  await button.click();
  await box.getByLabel('Lender points').fill('1');
  await box.getByLabel('Title and escrow').fill('6,000');
  await box.locator('.btn-primary').click();
  await expect(strip.locator('.deal-cell--accent .deal-cell__val')).toHaveText('$370,480');
  // a typo and straight to Save: the window stays, saying so, and the next press saves
  await button.click();
  await box.getByLabel('Lender fees').fill('0');
  await box.getByLabel('Title and escrow').fill('2*');
  await box.locator('.btn-primary').click();
  await expect(box.getByText('“2*” is not a number')).toBeVisible();
  await expect(box.getByLabel('Title and escrow')).toHaveValue('6,000');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  await expect(strip.locator('.deal-cell--accent .deal-cell__val')).toHaveText('$370,480');
  await expect(strip.locator('.deal-cell', { hasText: 'Fees' }).locator('.deal-cell__val')).toHaveText('$15,450');
  await expect(strip.getByLabel('Fees')).toBeHidden();

  await page.click('#nav-properties');
  await expect(page.locator('.list-committed')).toHaveText('Cash committed: $370,480 across 1 open offer.');
  await expect(page.locator('.lcard__cash')).toHaveCount(0);
  const verdicts = await page.locator('.lcard__status .pill').allTextContents();
  await page.click('#btn-criteria');
  await page.locator('.criteria-modal').getByLabel('Cash to invest').fill('360,000');
  await page.click('.criteria-modal .btn-primary');
  await expect(page.locator('.lcard__cash')).toHaveText(['Cash needed: $370,480. $10,480 over your cash', 'Cash needed: $355,030. Fits your cash']);
  await expect(page.locator('.list-committed')).toHaveText('Cash committed: $370,480 across 1 open offer, $10,480 more than your $360,000.');
  expect(await page.locator('.lcard__status .pill').allTextContents()).toEqual(verdicts);
  await page.selectOption('select[aria-label="Show"]', 'Fits your cash');
  await expect(page.locator('.lcard')).toHaveCount(1);
  await page.selectOption('select[aria-label="Show"]', 'All deals');

  // A fresh device: the lines and the cash came from the account.
  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#home-analysis');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(button).toHaveText('$10,480 over your cash');
  await button.click();
  await expect(box.getByLabel('Lender points')).toHaveValue('1');
  await expect(box.getByLabel('Title and escrow')).toHaveValue('6,000');
  await box.locator('button:has-text("Cancel")').click();
  await page.goto('./#/targets', { waitUntil: 'load' });
  await expect(page.locator('.targets-cash').first()).toContainText(' down. ');
  expect(errors).toEqual([]);
});

test('S65 After tax — five years after income tax, on the deal\'s own numbers, outside every KPI', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const button = page.locator('button[aria-label="After tax"]'), box = page.locator('.aftertax-modal');
  await page.goto('./#/analysis', { waitUntil: 'load' });
  const values = () => page.locator('.kpi__value').allTextContents();
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  const kpis = await values();
  await button.click();
  await expect(box).toContainText('not tax advice');
  await expect(box.locator('.aftertax-answer')).toContainText('No tax over 5 years. $58,680 of losses are left to use later.');
  await expect(box.locator('tbody tr').first()).toHaveText(/Year 1\$66,627\$58,035\$26,667-\$18,075\$0-\$7,757-\$7,757-2\.18%/);
  await box.getByLabel('Building written off').fill('20');
  await box.getByLabel('I can use a loss').check();
  await expect(box.locator('tbody tr').first()).toContainText('$54,050');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  expect(await values()).toEqual(kpis);

  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#home-analysis');
  await button.click();
  await expect(box.getByLabel('Building written off')).toHaveValue('20');
  await expect(box.getByLabel('I can use a loss')).toBeChecked();
  await box.getByLabel('Land').fill('50');
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  await button.click();
  await expect(box.getByLabel('Land')).toHaveValue('20');
  expect(errors).toEqual([]);
});

test('S66 Once full — today beside the building full at market rent, from the linked market or the deal\'s own numbers', async ({ page }) => {
  const errors = watchErrors(page);
  const market = { id: 'k', name: 'Yuba City retail', type: 'Retail', rent: 1.25, vacancy: 0.05, capRate: 0.07 };
  const { rows } = await installSignedIn(page, { seed: [
    { ...sampleProperty(), id: 'a', name: 'Alpha', marketId: 'k' }, { ...sampleProperty(), id: 'b', name: 'Beta' },
    { id: 'app-settings', schemaVersion: 1, name: 'Settings', values: { market: { markets: [market] } } },
  ] });
  const button = page.locator('button[aria-label="Once full"]'), box = page.locator('.stabilized-modal');
  await page.goto('./#/p/b', { waitUntil: 'load' });
  await button.click();
  await expect(box).toContainText('Type the market rent, or choose a market in Details.');
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);

  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  const values = () => page.locator('.kpi__value').allTextContents();
  const kpis = await values();
  await button.click();
  await expect(box).toContainText('Starts from Yuba City retail.');
  await expect(box.locator('.aftertax-answer')).toContainText('$83,430 more rent a year: $43,245 from raising rents and $40,185 from 2,679 SF now empty.');
  await expect(box.locator('.stabilized-table tbody tr')).toHaveText(['Rent a year$90,000$173,430', 'Held empty—-$8,672', 'Expenses-$23,373-$23,373', 'NOI$66,627$141,386', 'DSCR0.841.90', 'Cash on cash-2.18%18.87%']);
  await box.getByLabel('More to spend').fill('40,000');
  await expect(box).toContainText('$141,386 of NOI on $1,340,000.');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  expect(await values()).toEqual(kpis);
  // Only what differs from the market is kept.
  await expect.poll(() => rows.get('a').data.stabilized).toEqual({ spend: 40000 });

  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await button.click();
  await expect(box.getByLabel('More to spend')).toHaveValue('40,000');
  await expect(box.getByLabel('Market rent')).toHaveValue('1.25');
  expect(errors).toEqual([]);
});

test('S67 Letter of intent — written from the deal, edited by hand, printed on its own and kept with the account', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const button = page.locator('button[aria-label="Letter of intent"]'), box = page.locator('.letter-modal'), words = box.getByLabel('The letter');
  await page.goto('./#/analysis', { waitUntil: 'load' });
  await button.click();
  await expect(box).toContainText('not legal advice');
  await expect(words).toHaveValue(/1\. Price\. \$1,300,000, paid in full/);
  await box.getByLabel('Buyer').fill('Blue Door LLC');
  await box.getByLabel('Deposit').fill('25,000');
  await expect(words).toHaveValue(/Blue Door LLC would like to buy[\s\S]*Deposit\. \$25,000/);
  await box.getByLabel('The purchase depends on a loan').uncheck();
  await expect(words).toHaveValue(/does not depend on a loan/);
  await expect(box.locator('button:has-text("Write it again")')).toBeHidden();

  // My own words stay when a number changes, until I ask for the letter again.
  await words.fill('Dear owner,\nmy own offer.');
  await box.getByLabel('Closing, days').fill('90');
  await expect(words).toHaveValue('Dear owner,\nmy own offer.');
  await page.evaluate(() => { window.print = () => { window.printed = [...document.body.children].filter((n) => getComputedStyle(n).display !== 'none').map((n) => n.textContent); }; });
  await page.emulateMedia({ media: 'print' });
  await box.evaluate((d) => [...d.querySelectorAll('button')].find((b) => b.textContent === 'Print').click());
  expect(await page.evaluate(() => window.printed)).toEqual(['Dear owner,\nmy own offer.']);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: null });
  await expect(page.locator('.letter-print')).toHaveCount(0);
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);

  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#home-analysis');
  await button.click();
  await expect(words).toHaveValue('Dear owner,\nmy own offer.');
  await box.locator('button:has-text("Write it again")').click();
  await expect(words).toHaveValue(/Blue Door LLC would like[\s\S]*Within 90 days/);
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);

  await page.click('button:has-text("Edit")');
  await page.selectOption('select[aria-label="Stage"]', 'Under contract');
  await expect(button).toBeHidden();
  expect(errors).toEqual([]);
});

test('S68 Lease terms — a lease\'s own increase and its share of the expenses move the deal, only where typed', async ({ page }) => {
  const errors = watchErrors(page);
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const button = page.locator('button[aria-label="Lease terms"]'), box = page.locator('.leases-modal');
  const values = () => page.locator('.kpi__value').allTextContents();
  await page.goto('./#/analysis', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  const kpis = await values();
  await button.click();
  await expect(box.locator('.lease-terms')).toHaveCount(3);          // the tenant that pays no rent is left out
  const first = box.locator('.lease-terms').first();
  await expect(first.getByLabel('Yearly increase')).toHaveValue('');
  await expect(first.getByLabel('Billing cap')).toBeHidden();
  await box.locator('.btn-primary').click();                         // nothing typed, nothing saved
  await expect(box).toHaveCount(0);
  expect(await values()).toEqual(kpis);
  expect(Object.keys(rows.get('a').data.tenants[0])).not.toContain('increase');

  await button.click();
  await first.getByLabel('Yearly increase').fill('0');
  await expect(box.locator('tbody tr', { hasText: 'Cash flow, year 5' })).toHaveText('Cash flow, year 5$605-$3,160');
  await expect(box.locator('tbody tr', { hasText: 'NOI' })).toHaveText('NOI$66,627$66,627');
  await first.getByLabel('Shared expenses').selectOption("Tenant's share");
  await first.getByLabel('Billing cap').fill('5,000');
  await expect(box.locator('tbody tr', { hasText: 'NOI' })).toHaveText('NOI$66,627$71,627');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  await expect(button).toHaveText('Leases ✓');
  await expect(page.locator('.fineprint', { hasText: 'share of NOI' })).toHaveText('Tenants pay back $5,000 of it. % = share of NOI');
  await expect(page.locator('.kpi__value', { hasText: '$71,627' })).toHaveCount(1);

  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#home-analysis');
  await button.click();
  await expect(first.getByLabel('Yearly increase')).toHaveValue('0');
  await expect(first.getByLabel('Billing cap')).toHaveValue('5,000');
  // Blank again: back to the deal's rate and the owner paying.
  await first.getByLabel('Yearly increase').fill('');
  await first.getByLabel('Shared expenses').selectOption('You pay');
  await box.locator('.btn-primary').click();
  await expect(button).toHaveText('Leases');
  await expect.poll(values).toEqual(kpis);
  expect(errors).toEqual([]);
});

test('S70 Sell or refinance — any year of the hold, outside every KPI', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const button = page.locator('button[aria-label="Sell or refinance"]'), box = page.locator('.exit-modal');
  await page.goto('./#/analysis', { waitUntil: 'load' });
  const values = () => page.locator('.kpi__value').allTextContents();
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  const kpis = await values();
  await button.click();
  const sell = box.locator('#exit-panel-sell'), refi = box.locator('#exit-panel-refi');
  await expect(sell).toContainText('You keep $497,059 from the sale. The IRR is still rising in year 10.');
  await expect(sell.locator('tbody tr')).toHaveCount(10);
  await expect(sell.locator('.exit-chosen')).toHaveText('Year 5$1,435,305$497,059$123,8406.00%');
  await box.getByLabel('At the end of').selectOption('3');
  await expect(sell.locator('.exit-chosen')).toContainText('Year 3$1,379,570');
  await box.getByLabel('Priced at CAP').fill('5');
  await expect(sell.locator('.exit-chosen')).toContainText('$1,413,692');

  await box.getByRole('tab', { name: 'Refinance' }).click();
  await expect(sell).toBeHidden();
  await expect(refi).toContainText('The new loan falls short: you would pay in');
  await expect(refi).toContainText('The most the income carries at 1.25 DSCR.');
  await box.getByLabel('Interest rate').fill('2');
  await box.getByLabel('Amortization').fill('40');
  await expect(refi).toContainText('You take out');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  expect(await values()).toEqual(kpis);

  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#home-analysis');
  await button.click();
  await expect(box.getByLabel('At the end of')).toHaveValue('3');
  await expect(box.getByLabel('Priced at CAP')).toHaveValue('5');
  await box.getByLabel('At the end of').selectOption('8');
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  await button.click();
  await expect(box.getByLabel('At the end of')).toHaveValue('3');
  expect(errors).toEqual([]);
});

test('S71 Loan quotes — lenders beside Loan 1 from Lender view, kept with the deal, and one made Loan 1', async ({ page }) => {
  test.setTimeout(90_000);   // 22s on CI's iphone, over 30s on a slow one: see S31's budget
  const errors = watchErrors(page);
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const lender = page.locator('button[aria-label="Lender view"]'), box = page.locator('.quotes-modal');
  const row = (name) => box.locator('tbody tr', { has: page.locator('th', { hasText: name }) }).locator('td');
  const open = async (label) => { await lender.click(); await page.locator('.lender-modal .btn-primary', { hasText: label }).click(); };
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  const before = await kpis(page);

  await open('Compare loan quotes');
  await expect(row('DSCR')).toHaveText(['0.84', '0.84']);         // a new quote starts from Loan 1
  await expect(box.locator('.cell--best')).toHaveCount(0);
  await expect(box.locator('.quotes-use')).toHaveText('Same as Loan 1');
  await box.getByLabel('Quote 1 lender name').fill('Harbor Bank');
  await box.getByLabel('Quote 1 Loan to value').fill('65');
  await box.getByLabel('Quote 1 Interest rate').fill('5.9');
  await box.getByLabel('Quote 1 Lender points').fill('1');
  await box.getByLabel('Quote 1 Lender fees').fill('3,500');
  await box.locator('.quotes-add').click();                       // left as it is: not kept
  await expect(row('Cash needed in all')).toHaveText(['$355,030', '$466,950', '$355,030']);
  await expect(row('Rate with costs')).toHaveText(['6.19%', '6.25%', '6.19%']);
  await expect(row('DSCR').nth(1)).toHaveClass(/cell--best/);
  await expect(row('Cash needed in all').nth(1)).not.toHaveClass(/cell--best/);
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  expect(await kpis(page)).toEqual(before);                       // a quote changes nothing until it is used
  await expect.poll(() => rows.get('a').data.quotes).toEqual([{ lender: 'Harbor Bank', ltv: 0.65, rate: expect.closeTo(0.059, 6), termYears: 25, maturityYears: 10, type: 'CONV', points: 0.01, fees: 3500 }]);

  // A fresh device: the quote came from the account. Cancel keeps nothing.
  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await open('Loan quotes (1)');
  await box.locator('button[aria-label="Remove quote 1"]').click();
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  await open('Loan quotes (1)');
  await box.locator('button[aria-label="Use Harbor Bank as Loan 1"]').click();
  await expect(box).toHaveCount(0);
  await expect(page.locator('input[aria-label="Loan 1 LTV"]')).toHaveValue('65');
  await expect(page.locator('input[aria-label="Loan 1 rate"]')).toHaveValue('5.9');
  await expect(page.locator('.deal-strip .deal-cell--accent .deal-cell__val')).toHaveText('$466,950');
  expect((await kpis(page)).DSCR).toBe('0.96');
  await open('Loan quotes (1)');
  await expect(box.locator('.quotes-use')).toHaveText('Same as Loan 1');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await page.click('button[aria-label="Undo last change"]');
  await expect(page.locator('input[aria-label="Loan 1 LTV"]')).toHaveValue('72.69');
  expect(await kpis(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('S93 A button that opens a window says whether it is open', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await loadSample(page);
  // Each one on the page: closed, open while its window is up, closed again.
  async function eachOpens(atLeast) {
    const openers = page.locator('#view [aria-haspopup="dialog"], .topbar [aria-haspopup="dialog"]').filter({ visible: true });
    const n = await openers.count();
    expect(n).toBeGreaterThanOrEqual(atLeast);
    for (let i = 0; i < n; i += 1) {
      const btn = openers.nth(i), name = await btn.evaluate((b) => b.getAttribute('aria-label') || b.textContent);
      await expect(btn, name).toHaveAttribute('aria-expanded', 'false');
      await btn.click();
      await expect(page.locator('dialog.dialog[open]'), name).toHaveCount(1);
      await expect(btn, name).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog.dialog[open]'), name).toHaveCount(0);
      await expect(btn, name).toHaveAttribute('aria-expanded', 'false');
    }
  }
  // Rename, Details, Photos, Leases, Once full, Rollover, Letter, Log, Cash to close,
  // Lender view, Sell or refinance, After tax, Deal checks
  await eachOpens(13);
  await openList(page);
  await page.waitForSelector('#btn-criteria');
  await eachOpens(2);              // Buying criteria, Import
  await page.click('#nav-markets');
  await page.waitForSelector('#view h1:text-is("Markets")');
  await eachOpens(3);              // Market conditions, + Add market, and the empty page's own
  // A window that gives way to another (a market, then its Edit form) leaves the button open.
  await page.click('.toolbar-add');
  await page.locator('.market-modal').getByLabel('Market', { exact: true }).fill('Reno, NV');
  await page.click('.market-modal .btn-primary');
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
  const market = page.locator('.markets-table .row-open');
  await market.click();
  await page.locator('dialog.dialog[open]').getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(1);     // the first one is gone, the form is up
  await expect(page.locator('.market-modal[open] .dialog-title')).toHaveText('Edit market');
  await expect(market).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(market).toHaveAttribute('aria-expanded', 'false');
  await page.click('#nav-home');
  await page.waitForSelector('#home-criteria');
  await eachOpens(1);
  expect(errors).toEqual([]);
});
