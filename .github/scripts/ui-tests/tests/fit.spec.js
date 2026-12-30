// fit.spec.js — S41: every overlay this app opens fits the visible screen and
// scrolls by finger, at each project's OWN size (design.md → iPhone and iPad;
// test.md → UI coverage gates, *Overlays fit and scroll*).
//
// Why a file of its own: dialogs.spec.js and auth.spec.js set a 1440×900,
// no-touch window (onLaptop() in _steps.js), so their DISMISS scenarios never render an
// overlay at phone width, and the kit's generic DISMISS stops after two
// navigation resets (3 of 10 triggers here, none of them an overlay). This file
// sets no viewport, so `iphone` runs it in WebKit at 390×664 with touch, which
// is the case the ruling is about.

import { test, expect } from './_site.js';
import { fitProblems } from './lib/fit.js';
import { installSignedIn, sampleProspects, seedLocalDealForReconcile } from './_supabase-mock.js';
import { watchErrors, openList } from './_steps.js';
import { sampleProperty } from '../../../../js/sample.js';

// One fit check per overlay, allowed to take longer than the kit's 2s cap: a
// check that does not finish here is a failure, not a budget note, because this
// scenario exists only to run it.
const FIT_TIMEOUT = 10_000;

// The modal panel slides in over 0.16s; measure once it has settled.
async function settled(page) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

async function expectFits(page, selector) {
  await expect(page.locator(selector)).toBeVisible();
  await settled(page);
  expect(await fitProblems(page.locator(selector), { timeout: FIT_TIMEOUT }), selector).toEqual([]);
}

// The short screen: an iPhone 12 on its side is 340px tall once Safari's bars
// show (devices['iPhone 12 landscape'] declares 750×340). No project declares
// that height, so the short runs keep each project's width and set it here.
const SHORT_HEIGHT = 340;
async function shortScreen(page) {
  test.info().annotations.push({ type: 'viewport-override', description: `height ${SHORT_HEIGHT}` });
  const vp = page.viewportSize();
  await page.setViewportSize({ width: vp.width, height: SHORT_HEIGHT });
}

// A photo at a real camera size, 1200x800, so the lightbox has to shrink it to fit
// (a 1x1 stub fits anywhere and would leave the lightbox check vacuous).
const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">'
  + '<rect width="1200" height="800" fill="#4a6a8a"/></svg>';

// Opens each overlay in turn and checks it, closing it before the next.
async function walkOverlays(page) {
  await page.route('https://ex.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PHOTO }));
  await installSignedIn(page);
  await page.goto('./', { waitUntil: 'load' });
  await page.click('button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');

  // ── The dashboard itself stays within the screen's width. Measured against the
  // declared viewport, not innerWidth: mobile Chromium widens its layout viewport
  // to fit an overflowing page, so innerWidth grows with the overflow it should catch.
  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(pageWidth, 'the dashboard must not scroll sideways').toBeLessThanOrEqual(page.viewportSize().width + 1);

  // ── KPI formula popup (focus, so it opens on a touch screen too). The click above
  // left the pointer where a tile is now; focusing scrolls that tile away, and a
  // pointer leaving a tile closes the formula, so move it off first.
  await page.mouse.move(0, 0);
  await page.locator('.kpi__info').first().focus();
  await expectFits(page, '.kpi-tip--on');
  await page.locator('.kpi__info').first().blur();

  // ── Photos gallery, with more photos than it shows, so the fit check
  // exercises the scroll and not only the placement.
  await page.click('button[aria-label^="Photos"]');
  const urls = Array.from({ length: 24 }, (_, i) => `https://ex.com/${i}.jpg`).join('\n');
  await page.fill('textarea[aria-label="Add photo links"]', urls);
  await page.click('button:has-text("Add photos")');
  await expect(page.locator('.gallery__cell')).toHaveCount(24);
  const body = page.locator('.gallery-modal .dialog-body');
  expect(await body.evaluate((b) => b.scrollHeight > b.clientHeight), 'the gallery must hold more than it shows').toBe(true);
  await expectFits(page, 'dialog.gallery-modal[open]');

  // ── Photo viewer, over the gallery. The photo must still be shown at a useful
  // size: shrinking it to nothing would also keep the buttons on screen.
  await page.locator('button[aria-label="View photo 1"]').click();
  await expectFits(page, 'dialog.lightbox-modal[open]');
  const vp = page.viewportSize();
  const shown = await page.locator('.lightbox__img').evaluate((img) => {
    const b = img.getBoundingClientRect();
    return { w: b.width, h: b.height };
  });
  expect(Math.max(shown.w / vp.width, shown.h / vp.height), 'the photo fills over half the screen one way').toBeGreaterThan(0.5);
  await page.locator('.lightbox-modal button[aria-label="Close"]').click();
  await page.locator('.gallery-modal .dialog-header button[aria-label="Close"]').click();
  await expect(page.locator('.gallery-modal')).toHaveCount(0);

  // ── Listing details
  await page.click('button[aria-label="Listing details"]');
  await expectFits(page, 'dialog.desc-modal[open]');
  await page.click('.desc-modal button:has-text("Cancel")');
  await expect(page.locator('.desc-modal')).toHaveCount(0);

  await page.click('.checks-btn');
  await expectFits(page, 'dialog.checks-modal[open]');
  await page.click('.checks-modal .comps-lines button');
  await expect(page.locator('.checks-modal')).toHaveCount(0);
  await expectFits(page, 'dialog.comps-modal[open]');
  await page.click('.comps-modal button:has-text("Cancel")');
  await expect(page.locator('.comps-modal')).toHaveCount(0);

  await page.click('button[aria-label="Lease rollover"]');
  await expectFits(page, 'dialog.rollover-modal[open]');
  await page.click('.rollover-modal button:has-text("Cancel")');
  await expect(page.locator('.rollover-modal')).toHaveCount(0);

  await page.click('button[aria-label="Lease terms"]');
  await page.locator('.leases-modal select').first().selectOption("Tenant's share");
  await expectFits(page, 'dialog.leases-modal[open]');
  await page.click('.leases-modal button:has-text("Cancel")');
  await expect(page.locator('.leases-modal')).toHaveCount(0);

  await page.click('button[aria-label="Letter of intent"]');
  await expectFits(page, 'dialog.letter-modal[open]');
  await page.click('.letter-modal button:has-text("Cancel")');
  await expect(page.locator('.letter-modal')).toHaveCount(0);

  await page.selectOption('select[aria-label="Stage"]', 'Under contract');
  await page.click('button:has-text("Add escrow dates")');
  await expectFits(page, 'dialog.escrow-modal[open]');
  await page.click('.escrow-modal button:has-text("Cancel")');
  await expect(page.locator('.escrow-modal')).toHaveCount(0);
  await page.click('button[aria-label^="Deal log"]');
  await page.locator('.log-modal').getByLabel('What', { exact: true }).selectOption('Offer');
  await expectFits(page, 'dialog.log-modal[open]');
  await page.click('.log-modal button:has-text("Cancel")');
  await expect(page.locator('.log-modal')).toHaveCount(0);
  await page.click('button[aria-label^="Cash to close"]');
  await expectFits(page, 'dialog.cash-modal[open]');
  await page.click('.cash-modal button:has-text("Cancel")');
  await expect(page.locator('.cash-modal')).toHaveCount(0);
  await page.click('button[aria-label="Lender view"]');
  await expectFits(page, 'dialog.lender-modal[open]');
  await page.click('.lender-modal .btn-primary');
  await page.click('.quotes-add');
  await expectFits(page, 'dialog.quotes-modal[open]');
  await page.click('.quotes-modal button:has-text("Cancel")');
  await expect(page.locator('.quotes-modal')).toHaveCount(0);
  await page.click('button[aria-label="After tax"]');
  await expectFits(page, 'dialog.aftertax-modal[open]');
  await page.click('.aftertax-modal button:has-text("Cancel")');
  await expect(page.locator('.aftertax-modal')).toHaveCount(0);
  await page.click('button[aria-label="Once full"]');
  await page.locator('.stabilized-modal').getByLabel('Market rent').fill('1.25');
  await expectFits(page, 'dialog.stabilized-modal[open]');
  await page.click('.stabilized-modal button:has-text("Cancel")');
  await expect(page.locator('.stabilized-modal')).toHaveCount(0);
  await page.click('button[aria-label="Sell or refinance"]');
  await expectFits(page, 'dialog.exit-modal[open]');
  await page.click('#exit-tab-refi');
  await expectFits(page, 'dialog.exit-modal[open]');
  await page.click('.exit-modal button:has-text("Cancel")');
  await expect(page.locator('.exit-modal')).toHaveCount(0);

  // ── The Markets page and its three dialogs
  await page.goto('./#/markets', { waitUntil: 'load' });
  await page.waitForSelector('.markets-table');
  const marketsWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(marketsWidth, 'the Markets page must not scroll sideways').toBeLessThanOrEqual(page.viewportSize().width + 1);
  await page.getByRole('button', { name: 'Market conditions' }).click();
  await expectFits(page, 'dialog.market-modal[open]');
  await page.click('.market-modal button:has-text("Cancel")');
  await expect(page.locator('.market-modal')).toHaveCount(0);
  await page.click('.toolbar-add');
  await expectFits(page, 'dialog.market-modal[open]');
  await page.locator('.market-modal').getByLabel('Market', { exact: true }).fill('Reno, NV');
  await page.click('.market-modal .btn-primary');
  await expect(page.locator('.market-modal')).toHaveCount(0);
  await page.click('.markets-table .row-open');
  await expectFits(page, 'dialog.checks-modal[open]');
  await page.click('.checks-modal button[aria-label="Close"]');
  await expect(page.locator('.checks-modal')).toHaveCount(0);

  // ── Import (list view), then what was read
  await openList(page);
  await page.waitForSelector('.lcard');
  await page.click('.toolbar button:text-is("Import listing or rent roll")');
  await expectFits(page, 'dialog.import-modal[open]');
  await page.fill('.import-ta', 'Suite\tTenant\tSF\tMonthly Rent\tLease End\tOptions\n1\tSample A\t1,000\t2,000\t5/31/2030\t2 x 5 years\n2\tSample B\t900\t1,500\t6/30/2029\tNone');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expectFits(page, 'dialog.review-modal[open]');            // what was read
  await page.locator('.review-modal button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.review-modal')).toHaveCount(0);

  // ── Delete permanently confirmation (the house dialog, Archive rows)
  await page.click('button[aria-label^="Archive 715 Plumas"]');
  await expectFits(page, 'dialog.dialog[open]');                 // the archive confirmation
  await page.locator('dialog.dialog[open] .btn-danger').click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
  // On the short screen the "archived" toast lands over Archived (N), and its text
  // arrives 30ms late: a press just then goes down on the button and up on the toast.
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
  await page.click('#nav-archive');
  await page.waitForSelector('.archive-table');
  await page.locator('.archive-del').first().click();
  await expectFits(page, 'dialog.dialog[open]');
  await page.locator('dialog.dialog[open] button', { hasText: 'Cancel' }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
}

// BUDGET for each walk: six overlays, each one open, one settle and one fit
// check (capped at 10s, usually a few frames), plus 24 photo stubs. WebKit on CI
// runs this project's scenarios ~1.5-1.7x slower than tablet (dialogs.spec.js
// S40's note); 120s leaves room for every check to hit its cap.
test('S41 overlays fit — gallery, lightbox, Listing details, Import, the delete confirmation and the KPI formula popup fit the screen and scroll', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await walkOverlays(page);
  expect(errors).toEqual([]);
});

test('S41 overlays fit — the same overlays on a short screen (an iPhone on its side)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await shortScreen(page);
  await walkOverlays(page);
  expect(errors).toEqual([]);
});

// The first-sign-in account prompt needs reconcile on, which the scenario above
// suppresses, so it gets its own boot (as in auth.spec.js).
test('S41 overlays fit — the "Move your local deals in?" prompt fits the screen', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await seedLocalDealForReconcile(page);
  await installSignedIn(page, { seed: [], reconcile: true });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('dialog.dialog[open] .dialog-title')).toHaveText('Move your local deals in?');
  await expectFits(page, 'dialog.dialog[open]');
  await page.locator('button', { hasText: 'Not now' }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The report's own overlay, with several links in it so the list has to scroll.
for (const short of [false, true]) {
  test(`S41 overlays fit — the report's Share a link dialog${short ? ' on a short screen' : ''}`, async ({ page }) => {
    test.setTimeout(60_000);
    const errors = watchErrors(page);
    if (short) await shortScreen(page);
    const { shares } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a' }] });
    for (const token of ['one', 'two', 'three']) shares.set(token, { token, deal_id: 'a', created_at: '2026-12-01T12:00:00Z', expires_at: '2026-12-31T12:00:00Z' });
    await page.goto('./#/report/a', { waitUntil: 'load' });
    await page.locator('button:text-is("Share a link")').click();
    await expect(page.locator('.share-links li')).toHaveCount(3);
    await expectFits(page, '.share-modal');
    expect(errors).toEqual([]);
  });
}

// The dashboard's top bar, and Undo and Redo in the deal strip: every control is on
// screen and is what a tap at its centre lands on. A sideways-scroll check cannot see this case: between 961 and
// about 1290px the switcher and pills used to paint over the nav without
// widening the page, so a tap on one control hit another. Checked at the
// project's own width, then at 1024 (iPad landscape) and 1280 (a small laptop).
async function topbarProblems(page, selector = '.topbar button, .topbar a, .topbar .pill, .topbar .account > *') {
  return page.evaluate((sel) => {
    const problems = [];
    const controls = document.querySelectorAll(sel);
    for (const c of controls) {
      const b = c.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const name = (c.getAttribute('aria-label') || c.textContent || c.className).trim().slice(0, 30);
      if (b.left < 0 || b.right > innerWidth + 1 || b.top < 0) { problems.push(`OFF SCREEN: ${name}`); continue; }
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!hit || !(c === hit || c.contains(hit))) problems.push(`COVERED: ${name} (a tap lands on ${hit ? hit.className || hit.tagName : 'nothing'})`);
    }
    return problems;
  }, selector);
}
async function historyProblems(page) {
  await expect(page.locator('.deal-strip .history-btn')).toHaveCount(2);
  await page.locator('.deal-strip .history-btn').first().scrollIntoViewIfNeeded();
  const problems = await topbarProblems(page, '.deal-strip .history-btn');
  await page.evaluate(() => window.scrollTo(0, 0));
  return problems;
}

test('S41 top bar fits — every dashboard top-bar control is on screen and tappable', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await installSignedIn(page);
  await page.goto('./', { waitUntil: 'load' });
  await page.click('button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
  // Reload and reopen from the list, so no "Sample deal loaded." toast sits over the bar.
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await page.locator('.lcard__name').first().click();
  await page.waitForSelector('.kpi-strip');
  await page.mouse.move(1, page.viewportSize().height - 1);
  expect(await topbarProblems(page), `at ${page.viewportSize().width}px`).toEqual([]);
  expect(await historyProblems(page), `Undo and Redo at ${page.viewportSize().width}px`).toEqual([]);

  test.info().annotations.push({ type: 'viewport-override', description: 'widths 1024 and 1280' });
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: page.viewportSize().height });
    expect(await topbarProblems(page), `at ${width}px`).toEqual([]);
    expect(await historyProblems(page), `Undo and Redo at ${width}px`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

// Compare and Archive: thirteen metric columns are wider than a phone, so the
// table scrolls inside its own box (.table-wrap) and the page itself never
// scrolls sideways. The controls pinned to the table's edges (the include
// checkbox and the name; the Archive row's Restore and Delete permanently) are
// on screen and are what a tap at their centre lands on.
async function pinnedProblems(page, selectors) {
  return page.evaluate((sels) => {
    const problems = [];
    for (const sel of sels) {
      const c = document.querySelector(sel);
      if (!c) { problems.push(`MISSING: ${sel}`); continue; }
      const b = c.getBoundingClientRect();
      if (b.left < 0 || b.right > innerWidth + 1) { problems.push(`OFF SCREEN: ${sel}`); continue; }
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!hit || !(c === hit || c.contains(hit))) problems.push(`COVERED: ${sel} (a tap lands on ${hit ? hit.className || hit.tagName : 'nothing'})`);
    }
    return problems;
  }, selectors);
}

async function expectNoSideways(page, what) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, `${what} must not scroll sideways`).toBeLessThanOrEqual(page.viewportSize().width + 1);
}

test('S41 Properties, Compare and Archive fit — the page never scrolls sideways and the pinned controls stay tappable', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await installSignedIn(page);
  await page.goto('./', { waitUntil: 'load' });
  await page.click('button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
  await openList(page);
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  // Home: every card and the top bar's places on screen and tappable.
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('#home-properties')).toContainText('2 deals');
  await expectNoSideways(page, 'Home');
  expect(await topbarProblems(page), 'Home top bar').toEqual([]);
  await page.click('#home-properties');
  await page.waitForSelector('.lcard');
  // The Properties page: the toolbar wraps rather than widen the page, and each
  // card's Archive icon is on screen and takes its own tap.
  await expectNoSideways(page, 'Properties');
  expect(await pinnedProblems(page, ['.toolbar .search input', '#nav-compare', '.toolbar-add', '.lcard .lcard__archive', '.lcard .card-open'])).toEqual([]);

  await page.click('#nav-compare');
  await page.waitForSelector('.compare-table--rows');
  await expectNoSideways(page, 'Compare (Table)');
  // Scroll the table to its far right: the pinned columns must still be there.
  await page.locator('.compare-wrap').evaluate((w) => { w.scrollLeft = w.scrollWidth; });
  expect(await pinnedProblems(page, ['.compare-table--rows tbody .checkbox', '.compare-table--rows tbody .row-open'])).toEqual([]);
  await page.locator('[role="tab"]', { hasText: 'Side by side' }).click();
  await page.waitForSelector('.compare-table--cols');
  await expectNoSideways(page, 'Compare (Side by side)');
  expect(await pinnedProblems(page, ['.compare-picker .checkbox'])).toEqual([]);

  await page.click('.link-action:has-text("← Properties")');
  await page.waitForSelector('.lcard');
  await page.click('button[aria-label="Archive New property"]');
  await page.locator('dialog.dialog[open] .btn-danger').click();
  await page.click('#nav-archive');
  await page.waitForSelector('.archive-table');
  await expectNoSideways(page, 'Archive');
  expect(await pinnedProblems(page, ['.archive-table .row-open', '.archive-table .archive-restore', '.archive-table .archive-del'])).toEqual([]);
  expect(errors).toEqual([]);
});

test('S61 Owned fits — the page never scrolls sideways, each row\'s Update is on screen, and its dialog fits', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), track: { stage: 'Closed', next: '', nextDate: '' } }] });
  await page.goto('./#/owned', { waitUntil: 'load' });
  await page.waitForSelector('.owned-table');
  await expectNoSideways(page, 'Owned');
  await page.locator('.owned-table .row-open').scrollIntoViewIfNeeded();   // the totals fill a phone's first screen
  expect(await pinnedProblems(page, ['.owned-table .row-open', '.owned-table .row-actions .btn'])).toEqual([]);
  await page.click('.owned-table .row-actions .btn');
  await expectFits(page, 'dialog.owned-modal[open]');
  expect(errors).toEqual([]);
});

test('S55 Targets fits — the page never scrolls sideways and each row\'s buttons stay on screen and tappable', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  await installSignedIn(page, { prospects: sampleProspects().map((p, i) => (i === 1 ? { ...p, status: 'kept' } : p)) });
  await page.goto('./#/targets', { waitUntil: 'load' });
  await page.waitForSelector('.targets-table');
  await expectNoSideways(page, 'Targets');
  expect(await pinnedProblems(page, ['.toolbar .search input', '.segmented [role="tab"]', '.targets-table .row-actions .btn', '.targets-table .targets-links a'])).toEqual([]);
  await page.locator('.compare-wrap').evaluate((w) => { w.scrollLeft = w.scrollWidth; });
  expect(await pinnedProblems(page, ['.targets-table .row-actions .btn'])).toEqual([]);
  await page.locator('[role="tab"]', { hasText: 'Kept' }).click();
  await page.waitForSelector('.targets-add');
  await expectNoSideways(page, 'Targets (Kept)');
  expect(await pinnedProblems(page, ['.targets-table .targets-add'])).toEqual([]);
  if (await page.locator('.targets-fold').isVisible()) await page.click('.targets-fold');
  await expectNoSideways(page, 'Targets (filters open)');
  expect(await pinnedProblems(page, ['#targets-filters input', '#targets-filters select'])).toEqual([]);
  expect(errors).toEqual([]);
});

test('S72 A long tenant list fits — the page never scrolls sideways and each remove button is on screen and tappable', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page), deal = sampleProperty();
  deal.tenants = Array.from({ length: 12 }, (_, i) => ({ ...deal.tenants[0], name: `A tenant with a long name ${i + 1}` }));
  await installSignedIn(page, { seed: [deal] });
  await page.goto('./#/analysis', { waitUntil: 'load' });
  await page.waitForSelector('.tenant-row');
  await expectNoSideways(page, 'the dashboard, reading');
  await page.click('.topbar__edit');
  await expectNoSideways(page, 'the dashboard, editing');
  for (const at of [0, 11]) {
    const button = page.locator('.tenant-row .row-remove').nth(at);
    await button.scrollIntoViewIfNeeded();
    await button.click({ trial: true });   // on screen, and nothing over it
  }
  await page.click('.add-tenant');
  await expect(page.locator('.tenant-row')).toHaveCount(13);
  expect(errors).toEqual([]);
});
