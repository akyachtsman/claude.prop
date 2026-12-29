// property.spec.js — project-specific scenarios S5–S22 (+ a delete test) for the
// Property Analytics dashboard (spec.md SC-1..SC-7). Client-side only: no backend,
// so these run fully against the local server. Desktop viewport (laptop-first app).

import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { installSignedIn, installShares, sampleProspects, CLOUD_KEY, TEST_UID } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

// Laptop-first functional tests: force a desktop, fine-pointer context so the
// one-screen and 44px-touch behaviours are tested in their intended mode.
// (The generic app.spec.js covers the mobile/touch viewports.)
// Density 1 goes with the laptop size: kept at the iPhone's 3, WebKit painted 4320x2700 a
// frame, and as a click waits for frames, each took 3 to 7s on a slow CI runner.
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
// ⚠️ THE FILE-SCOPE `test.use({ viewport })` ABOVE REPLACES EVERY PROJECT'S WIDTH,
// so these scenarios run at 1440x900 in the tablet and phone projects too —
// verified: S11 ("fits 1440x900, no vertical scroll") passes under
// --project=mobile-chrome, which declares 393x727. test.md -> UI coverage gates
// requires any test that can end up at a width its project did not declare to
// carry the marker, by EITHER route (setViewportSize OR the test.use/extend
// fixture form), or check-ui-viewports.js counts the result toward a band this
// test never rendered at. Pushed per-test from a hook so a scenario added later
// inherits it instead of having to remember.
test.beforeEach(() => {
  test.info().annotations.push({ type: 'viewport-override', description: '1440' });
});


// The app is gated behind login: every scenario boots SIGNED IN against a stubbed
// Supabase (no backend). The account starts empty (reconcile suppressed), so a
// signed-in fresh account behaves like the old local first-run — same "Load
// sample deal" / "+ Add property" affordances, backed by the stateful mock.
test.beforeEach(async ({ page }) => { await installSignedIn(page); });

// Console-error gate (test.md): fail if any pageerror or console.error fires.
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

// A stored deal at a known version, of a type the Type list does not hold.
const LAND_DEAL = {
  id: 'land', schemaVersion: 1, name: 'Corner lot', updatedAt: 'v1',
  info: { propertyType: 'Land', askingPrice: 100000, rentableSF: 1000 },
  offer: { offerPrice: 100000, fees: 0, improvements: 0 },
  loans: [{ ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'CONV' }],
  tenants: [{ name: 'Lot', sf: 1000, monthlyIncome: 1000, leaseExpires: '', leaseOptions: '' }], expenses: [],
  assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 },
};

// Read the KPI strip into a { LABEL: valueText } map.
async function kpis(page) {
  return page.evaluate(() => {
    const out = {};
    document.querySelectorAll('.kpi').forEach((k) => {
      const label = k.querySelector('.kpi__label')?.textContent?.trim();
      const val = k.querySelector('.kpi__value')?.textContent?.trim();
      if (label) out[label] = val;
    });
    return out;
  });
}

// Archive a card (design.md §7): its archive-box icon asks in the house
// confirmation, "Archive <name>?", and the act's own button archives it.
async function archiveCard(page, selector) {
  await page.click(selector);
  const dlg = page.locator('dialog.dialog[open]');
  await expect(dlg.locator('.dialog-title')).toHaveText(/^Archive .+\?$/);
  await dlg.locator('.btn-danger', { hasText: 'Archive' }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
}

// Backup, Load backup and Sign out are in the top bar's ⋮ menu.
async function menu(page, item) {
  await page.click('#topbar-menu');
  await page.click(item);
}

// Open the app from its address (a real reload; it lands on Home), then the
// Properties page.
async function openList(page) {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#nav-properties');
}

async function loadSample(page) {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
}

// Fields commit on `change` (Enter/blur), not per keystroke — fill then blur to
// commit the edit so the dashboard recomputes.
async function setField(page, selector, value) {
  const loc = page.locator(selector);
  await loc.fill(String(value));
  await loc.blur();
}

// Each test gets a fresh browser context (empty localStorage), so no explicit
// clear is needed — and clearing via addInitScript would wipe the store on the
// reloads that S7/S10 depend on.

test('S5 calc fidelity — sample deal KPIs match the actual-close fixture', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  const k = await kpis(page);
  // 715 Plumas at the price actually paid ($1.3M / $945K loan): a value-add
  // deal that does not yet cash-flow, so several metrics are legitimately
  // negative. Values mirror js/sample.js EXPECTED (computed by js/model.js).
  expect(k['CAP']).toBe('5.13%');
  expect(k['DSCR']).toBe('0.84');
  expect(k['NOI']).toBe('$66,627');
  expect(k['NOI after debt']).toBe('-$7,757');
  expect(k['NOI after loss']).toBe('$62,127');
  expect(k['Cash on cash']).toBe('-2.18%');
  expect(k['IRR']).toBe('6.50%');
  expect(k['5-yr NPV']).toBe('-$12,162'); // negative at the price paid (app-corrected NPV)
  expect(k['5-yr return']).toBe('$117,116');
  expect(k['Cost of capital']).toBe('7.34%');
  expect(k['Return on cost']).toBe('18.77%');
  expect(k['1% rule']).toBe('-$5,500');
  expect(errors).toEqual([]);
});

test('Header verdict — one pill, and what it misses against the buying criteria', async ({ page }) => {
  await loadSample(page);
  await expect(page.locator('.topbar__verdict .pill')).toHaveCount(1);
  await expect(page.locator('.topbar__verdict .pill')).toHaveText('Below criteria');
  await expect(page.locator('.topbar__verdict .pill')).toHaveClass(/pill-danger/);
  await expect(page.locator('.topbar__reason')).toHaveText('CAP 5.13%, needs 8.00% · DSCR 0.84, needs 1.25');
  // A Target goal-seek moves the offer, so the actual CAP, never the bar.
  await setField(page, '.deal-strip input[aria-label="Target CAP"]', '7');
  await expect(page.locator('.topbar__reason')).toContainText('CAP 7.00%, needs 8.00%');
  await setField(page, 'input[aria-label="Offer price"]', '500000');
  await expect(page.locator('.topbar__verdict .pill')).toHaveText('Meets criteria');
  await expect(page.locator('.topbar__reason')).toHaveText('');
});

test('S6 commit recalc — KPIs update when a field commits (Enter/blur), not mid-type', async ({ page }) => {
  await loadSample(page);
  const before = (await kpis(page))['CAP'];              // 5.13%
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  await offer.fill('300000');                            // typing only — must NOT recompute yet
  await page.waitForTimeout(150);
  expect((await kpis(page))['CAP']).toBe(before);
  await offer.blur();                                    // commit → recompute (no calculate button)
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('22.21%');   // NOI $66,627 ÷ 300,000
});

test('S44 Saved beside the cell — a committed edit says "Saved" by its field for a moment', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  const cue = page.locator('.cell-saved');
  await expect(cue).not.toHaveClass(/cell-saved--on/);          // nothing on load
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  await offer.fill('1250000');
  await expect(cue).not.toHaveClass(/cell-saved--on/);          // typing alone saves nothing
  await offer.press('Enter');
  await expect(cue).toHaveClass(/cell-saved--on/);
  await expect(cue).toHaveText('Saved');
  await expect(cue).toHaveAttribute('role', 'status');
  // Beside the cell: its right edge lines up with the field's, just above or below it.
  const [c, f] = await Promise.all([cue.boundingBox(), offer.boundingBox()]);
  expect(Math.abs((c.x + c.width) - (f.x + f.width))).toBeLessThanOrEqual(2);
  expect(c.y + c.height <= f.y + 1 || c.y >= f.y + f.height - 1).toBe(true);
  // Brief: it goes by itself
  await expect(cue).not.toHaveClass(/cell-saved--on/, { timeout: 4000 });
  await expect(cue).toHaveText('');
  // A percent cell in the loans grid says it too, beside its own field
  const rate = page.locator('input[aria-label="Loan 1 rate"]');
  await rate.fill('6.25'); await rate.blur();
  await expect(cue).toHaveClass(/cell-saved--on/);
  const [c2, r2] = await Promise.all([cue.boundingBox(), page.locator('.input-pct', { has: rate }).boundingBox()]);
  expect(Math.abs((c2.x + c2.width) - (r2.x + r2.width))).toBeLessThanOrEqual(2);
  // Edit / Done is not a cell: no "Saved" for it
  await expect(cue).not.toHaveClass(/cell-saved--on/, { timeout: 4000 });
  await page.click('.topbar__edit');
  await page.waitForTimeout(300);
  await expect(cue).not.toHaveClass(/cell-saved--on/);
  expect(errors).toEqual([]);
});

test('S7 persistence — a saved property survives a reload', async ({ page }) => {
  await loadSample(page);        // loadSample saves it via store
  await openList(page);
  await expect(page.locator('.lcard__name')).toContainText('715 Plumas St');
});

test('S8 compare — best/worst highlight and per-column verdict', async ({ page }) => {
  await loadSample(page);
  // add a second, weaker property
  await page.click('#nav-properties');
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await setField(page, 'input[aria-label="Offer price"]', '250000');   // auto-saved on commit
  // Compare lives in the header action bar (list-type views only), so return to
  // the list first, then open Compare from the header.
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await page.click('#nav-compare');
  await page.waitForSelector('.compare-table');
  // default layout is the spreadsheet-style table: one row per property
  await expect(page.locator('.compare-table--rows')).toBeVisible();
  await expect(page.locator('.cell--best').first()).toBeVisible();
  await expect(page.locator('.cell--worst').first()).toBeVisible();
  await expect(page.locator('td.compare-verdict-col .pill').first()).toBeVisible();
  await expect(page.locator('td.compare-verdict-col .compare-reason').first()).toHaveText(/^CAP .*, needs 8\.00%$/);
  // sorting: press the CAP header (the house .th-sort, METRICS[5]) → ascending
  // first, then toggle; the house mark " ▲" / " ▼" follows the label, and focus
  // stays on the header across the re-render.
  const capTh = page.locator('.compare-table--rows thead th[data-key="5"]');
  await capTh.locator('.th-sort').click();
  await expect(capTh).toHaveAttribute('aria-sort', 'ascending');
  await expect(capTh.locator('.th-sort')).toHaveText('CAP ▲');
  await expect(capTh.locator('.th-sort')).toBeFocused();
  await expect(page.locator('.compare-table--rows tbody tr').first().locator('.row-open')).toContainText('New property'); // 0% lowest first
  await capTh.locator('.th-sort').click();
  await expect(capTh).toHaveAttribute('aria-sort', 'descending');
  await expect(capTh.locator('.th-sort')).toHaveText('CAP ▼');
  await expect(page.locator('.compare-table--rows tbody tr').first().locator('.row-open')).toContainText('715 Plumas');   // 5.13% highest
  // the layout switch is the house segmented control (§11): two tabs, two panels
  const tabs = page.locator('.segmented[role="tablist"][aria-label="Comparison layout"]');
  await expect(tabs.locator('[role="tab"][aria-selected="true"]')).toHaveText('Table');
  await tabs.locator('[role="tab"]', { hasText: 'Side by side' }).click();
  await expect(tabs.locator('[role="tab"][aria-selected="true"]')).toHaveText('Side by side');
  await expect(page.locator('#compare-panel-cols .compare-table--cols')).toBeVisible();
  await expect(page.locator('#compare-panel-table')).toBeHidden();
  await expect(page.locator('.compare-table--rows')).toHaveCount(0);
  await expect(page.locator('.cell--best').first()).toBeVisible();
  // back to the table: a row's name is its opening control (§6) → the dashboard
  await tabs.locator('[role="tab"]', { hasText: 'Table' }).click();
  await page.locator('.compare-table--rows .row-open', { hasText: '715 Plumas' }).click();
  await page.waitForSelector('.kpi-strip');
});

test('S36 compare picker — the checkbox leads every table row; unchecking excludes it and sinks its row below a divider', async ({ page }) => {
  await loadSample(page);
  await page.click('#nav-properties');
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await page.click('#nav-compare');
  await page.waitForSelector('.compare-table');
  const includedRows = page.locator('.compare-table--rows tbody tr:not(.compare-divider-row):not(.compare-table-row--off)');
  // both start checked, both included in the table, no divider yet — the checkbox
  // lives in the table's own leading column, not a separate picker section
  await expect(page.locator('.compare-check-col input[type="checkbox"]:checked')).toHaveCount(2);
  await expect(includedRows).toHaveCount(2);
  await expect(page.locator('.compare-divider-row')).toHaveCount(0);
  await expect(page.locator('.compare-table-row--off')).toHaveCount(0);
  // uncheck "New property" — it excludes from the table AND sinks below a divider
  // row, still within the same table. Locate by the stable aria-label, since the
  // row moves between the included/excluded groups on change.
  const newPropCheckbox = page.locator('input[aria-label="Include New property in comparison"]');
  await newPropCheckbox.uncheck();
  await expect(page.locator('.compare-divider-row')).toContainText('Not included in comparison');
  await expect(includedRows).toHaveCount(1);
  await expect(includedRows).toContainText('715 Plumas');
  await expect(page.locator('.compare-table-row--off')).toHaveCount(1);
  await expect(page.locator('.compare-table-row--off')).toContainText('New property');
  // re-check it — back in the table, divider gone, no longer sunk
  await newPropCheckbox.check();
  await expect(page.locator('.compare-divider-row')).toHaveCount(0);
  await expect(page.locator('.compare-table-row--off')).toHaveCount(0);
  await expect(includedRows).toHaveCount(2);
});

test('New property defaults — Target CAP / DSCR start empty', async ({ page }) => {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('.empty-state button:has-text("+ Add property")');
  await page.waitForSelector('.kpi-strip');
  // Target CAP/DSCR are live readouts of the deal's own actual CAP/DSCR — a
  // brand-new property has $0 offer and no debt service, so neither is
  // computable yet (both null), and the fields simply stay blank.
  await expect(page.locator('.deal-strip input[aria-label="Target CAP"]')).toHaveValue('');
  await expect(page.locator('input[aria-label="Target DSCR"]')).toHaveValue('');
});

test('Property name/address — shown in full in the header; Rename opens a small house dialog, renames the deal and persists', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./', { waitUntil: 'load' });
  await page.click('.empty-state button:has-text("+ Add property")');
  await page.waitForSelector('.kpi-strip');
  const nameBtn = page.locator('.switcher__name');
  await expect(nameBtn).toHaveText('New property');          // the name, as text (it wraps; never scrolls in a box)
  await expect(nameBtn).toHaveAttribute('aria-label', 'Rename New property');
  await nameBtn.click();
  const dlg = page.locator('dialog.rename-modal[open]');
  await expect(dlg.locator('.dialog-title')).toHaveText('Rename property');
  const input = dlg.locator('input');
  await expect(dlg.locator('label', { hasText: 'Name or address' })).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('New property');
  // Cancel keeps the old name
  await input.fill('Not this');
  await dlg.locator('button', { hasText: 'Cancel' }).click();
  await expect(nameBtn).toHaveText('New property');
  await expect(nameBtn).toBeFocused();
  // Save (Enter) renames; a long name wraps in the header instead of being cut
  await nameBtn.click();
  await input.fill('123 Market St — Retail and Office Condominium');
  await input.press('Enter');
  await expect(page.locator('.rename-modal')).toHaveCount(0);
  await expect(nameBtn).toHaveText('123 Market St — Retail and Office Condominium');
  await expect(page.locator('.toast')).toHaveText('Renamed to 123 Market St — Retail and Office Condominium.');
  expect(await nameBtn.evaluate((b) => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height > 30)).toBe(true);
  // One undo step
  await page.click('button[aria-label="Undo last change"]');
  await expect(nameBtn).toHaveText('New property');
  await page.click('button[aria-label="Redo change"]');
  await expect(nameBtn).toHaveText('123 Market St — Retail and Office Condominium');
  // the new name flows to the Properties list card and survives a reload (auto-saved)
  await openList(page);
  await page.waitForSelector('.lcard');
  await expect(page.locator('.lcard__name')).toContainText('123 Market St — Retail and Office Condominium');
  expect(errors).toEqual([]);
});

test('Storage full — Rename and a committed cell say the save failed, never "Renamed" or "Saved"', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  // From here on the browser refuses every write, as when storage is full.
  await page.evaluate(() => {
    Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); };
  });
  const warning = "Couldn't save: storage is full or the browser is in private mode. Make a backup to keep your data.";
  const nameBtn = page.locator('.switcher__name');
  await nameBtn.click();
  const input = page.locator('dialog.rename-modal[open] input');
  await input.fill('Kept only in memory');
  await input.press('Enter');
  await expect(page.locator('.toast')).toHaveText(warning);
  await expect(page.locator('.toast')).not.toHaveText(/Renamed/);
  // A committed cell: the same warning, and no "Saved" beside it
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  await offer.fill('1250000');
  await offer.press('Enter');
  await expect(page.locator('.toast')).toHaveText(warning);
  await page.waitForTimeout(300);
  await expect(page.locator('.cell-saved')).not.toHaveClass(/cell-saved--on/);
  expect(errors).toEqual([]);
});

test('Property list cards — a fixed six KPIs always shown, no source line', async ({ page }) => {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  const cards = page.locator('.lcard');
  await expect(cards).toHaveCount(2);
  // every card — the one with real data and the blank one — shows exactly six
  // KPI slots; the set doesn't grow/shrink based on what the deal has data for
  for (const card of await cards.all()) {
    await expect(card.locator('.lcard__kpi')).toHaveCount(6);
  }
  await expect(page.locator('.lcard__source')).toHaveCount(0);
});

test('S42 Properties page — the house empty state, toolbar and search', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // First run: the empty state carries the Add button itself (§15).
  await openList(page);
  const empty = page.locator('.empty-state');
  await expect(empty.locator('.empty-title')).toHaveText('No properties yet.');
  await expect(empty.locator('.btn-primary')).toHaveText('+ Add property');
  await expect(empty.locator('button')).toHaveText(['+ Add property', 'Import listing or rent roll', 'Load sample deal']);
  await expect(page.locator('.toolbar')).toHaveCount(0);

  await page.click('button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard')).toHaveCount(2);

  // §16: search first, the list's tools, then + Add property at the right end.
  const tools = page.locator('.toolbar > *');
  await expect(tools.first()).toHaveClass(/search/);
  await expect(tools.last()).toHaveText('+ Add property');
  await expect(page.locator('#nav-archive')).toHaveCount(0);   // Archived (N) hides at 0
  const search = page.locator('input[type="search"][aria-label="Search properties"]');
  await expect(search).toHaveAttribute('placeholder', 'Search properties…');

  // Filters as you type, by name or type.
  await search.fill('plumas');
  await expect(page.locator('.lcard')).toHaveCount(1);
  await expect(page.locator('.lcard__name')).toHaveText(/715 Plumas/);
  await expect(search).toBeFocused();
  await search.fill('retail');
  await expect(page.locator('.lcard')).toHaveCount(1);
  // Nothing matches → its own empty state with Clear search.
  await search.fill('zzz');
  await expect(page.locator('.lcard')).toHaveCount(0);
  await expect(page.locator('.empty-state .empty-title')).toHaveText('No properties match your search.');
  // The search survives a trip to Compare and back (§11).
  await search.fill('plumas');
  await page.click('#nav-compare');
  await page.click('.link-action:has-text("← Properties")');
  await expect(page.locator('input[aria-label="Search properties"]')).toHaveValue('plumas');
  await expect(page.locator('.lcard')).toHaveCount(1);
  await page.locator('input[aria-label="Search properties"]').fill('zzz');
  await page.click('.empty-state button:has-text("Clear search")');
  await expect(page.locator('.lcard')).toHaveCount(2);
  await expect(page.locator('input[aria-label="Search properties"]')).toHaveValue('');
  await expect(page.locator('input[aria-label="Search properties"]')).toBeFocused();
  expect(errors).toEqual([]);
});

test('S9 empty/zero — a zeroed property renders "—", never NaN', async ({ page }) => {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('.empty-state button:has-text("+ Add property")');
  await page.waitForSelector('.kpi-strip');
  const bodyText = await page.textContent('.kpi-strip');
  expect(bodyText).not.toMatch(/NaN|Infinity|undefined/);
  const k = await kpis(page);
  expect(k['DSCR']).toBe('—');       // zero debt → no-data
  expect(k['IRR']).toBe('—'); // no initial outflow → no real IRR (regression guard for C1)
});

test('S10 export/import round-trip — data restores identically', async ({ page }) => {
  await loadSample(page);
  // Export → capture the downloaded JSON (the real export path, signed in)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    menu(page, '#btn-export'),
  ]);
  const json = readFileSync(await download.path(), 'utf8');
  expect(json).toContain('715 Plumas St');
  // Import that same JSON back through the file picker → the property is still present
  expect(download.suggestedFilename()).toMatch(/^property-analytics-\d{4}-\d{2}-\d{2}\.json$/);
  const offer = page.locator('input[aria-label="Offer price"]');
  await setField(page, 'input[aria-label="Offer price"]', '999000');
  const load = async () => {
    page.once('filechooser', (fc) => fc.setFiles({ name: 'export.json', mimeType: 'application/json', buffer: Buffer.from(json) }));
    await menu(page, '#btn-import');
    const dlg = page.locator('dialog.dialog[open]');
    await expect(dlg.locator('.dialog-title')).toHaveText('Load this backup?');
    await expect(dlg).toContainText('1 deal you have now will be replaced');
    return dlg;
  };
  // Cancel leaves the deal as worked; Load backup is what replaces it.
  await (await load()).locator('button', { hasText: 'Cancel' }).click();
  await expect(offer).toHaveValue('$999,000');
  await (await load()).locator('.btn-danger', { hasText: 'Load backup' }).click();
  await expect(page.locator('.lcard__name')).toContainText('715 Plumas St');
  await page.click('.lcard__open');
  await expect(offer).toHaveValue('$1,300,000');
});

test('S10b a deal with parts missing, or a mangled link, never leaves a blank page', async ({ page }) => {
  // One such deal used to blank Properties, Compare and the map for every other deal.
  await installSignedIn(page, { seed: [LAND_DEAL, { id: 'bare', name: 'From an old backup', info: {}, updatedAt: 'v1' }] });
  await openList(page);
  await expect(page.locator('.lcard__name')).toHaveText(['Corner lot', 'From an old backup']);
  await page.goto('./#/compare', { waitUntil: 'load' });
  await expect(page.locator('.row-open')).toHaveCount(2);
  await page.goto('./#/p/bare', { waitUntil: 'load' });
  await page.click('.topbar__edit');
  await setField(page, 'input[aria-label="Offer price"]', '500000');
  await expect(page.locator('input[aria-label="Offer price"]')).toHaveValue('$500,000');
  await page.goto('./#/p/%E0%A4%A', { waitUntil: 'load' });
  await expect(page.locator('.toast', { hasText: 'no longer exists' })).toBeVisible();
  await expect(page.locator('.lcard')).toHaveCount(2);
  // a very long name with no spaces stays inside the top bar
  await page.goto('./#/p/land', { waitUntil: 'load' });
  await page.click('.switcher__name');
  await page.locator('dialog.rename-modal[open] input').fill('Longname'.repeat(40));
  await page.locator('dialog.rename-modal[open] button', { hasText: 'Save' }).click();
  await expect(page.locator('.switcher__name')).toContainText('LongnameLongname');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('S11 one-screen — dashboard fits 1440×900 with no vertical scroll', async ({ page }) => {
  await loadSample(page);
  const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight);
  expect(fits).toBe(true);
  // all workbook data points present: spot-check a few labels
  const text = await page.textContent('body');
  for (const label of ['Ceiling', 'Lease expires', 'Total yearly mortgage', 'WACC']) {
    expect(text).toContain(label);
  }
});

// A deal with `n` rent-paying tenants, $1,000 a month and 500 SF each.
const withTenants = (n) => ({ ...sampleProperty(), id: 'a', name: 'Alpha',
  tenants: Array.from({ length: n }, (_, i) => ({ name: `Suite ${i + 1}`, sf: 500, monthlyIncome: 1000, leaseExpires: '2030-01-31', leaseOptions: '' })) });

test('S72 More than four tenants — add, count in the rent, remove, undo; four rows look as they always did', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  const names = page.locator('input[aria-label="Tenant name"]'), remove = page.locator('.tenant-row .row-remove');
  const total = page.locator('.rent-totals--gross');
  await expect(names).toHaveCount(4);
  await expect(remove).toHaveCount(0);
  await expect(page.locator('.income-table th').first()).toHaveText('Tenant');

  await page.click('button:has-text("+ Add tenant")');
  await expect(names).toHaveCount(5);
  await expect(names.nth(4)).toBeFocused();
  await names.nth(4).fill('Bakery'); await names.nth(4).press('Enter');
  await page.locator('input[aria-label="SF"]').nth(4).fill('1000');
  await page.locator('input[aria-label="Rent/mo"]').nth(4).fill('1000');
  await page.locator('input[aria-label="Rent/mo"]').nth(4).press('Enter');
  await expect(total).toContainText('$8,500');
  await expect(total).toContainText('12,562');
  await expect(page.locator('.income-table th').first()).toHaveText('5 tenants');
  await expect.poll(async () => (await kpis(page))['NOI']).toBe('$78,627');   // $12,000 a year more

  await page.reload({ waitUntil: 'load' });
  await expect(names.nth(4)).toHaveValue('Bakery');
  await expect(page.locator('button', { hasText: '+ Add tenant' })).toBeHidden();   // reading: nothing that only edits
  await expect(remove.first()).toBeHidden();
  await page.click('.topbar__edit');
  await page.click('button[aria-label="Remove smoke shop"]');            // any row, not only the last
  await expect(names).toHaveCount(4);
  await expect(names.first()).toHaveValue('perfection');
  await expect(names.nth(3)).toHaveValue('Bakery');
  await expect(page.locator('.add-tenant')).toBeFocused();
  await expect(total).toContainText('$6,000');
  await page.click('button[aria-label="Undo last change"]');
  await expect(names).toHaveCount(5);
  await expect(names.first()).toHaveValue('smoke shop');
  await expect(total).toContainText('$8,500');
  expect(errors).toEqual([]);
});

test('S72 A long tenant list scrolls inside its card — one screen, totals and the row being typed in stay in view', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [withTenants(20)] });
  await page.goto('./#/analysis', { waitUntil: 'load' });
  await expect(page.locator('.tenant-row')).toHaveCount(20);
  // Where a row is between the headings and the totals, both of which stay put.
  const seen = (i) => page.evaluate((n) => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const row = document.querySelectorAll('.tenant-row')[n].getBoundingClientRect(), card = r('.dash-card:has(.income-table)');
    const head = r('.income-table thead'), foot = r('.income-table tfoot');
    return { onePage: document.documentElement.scrollHeight <= innerHeight, totals: foot.bottom <= card.bottom, head: head.top >= card.top,
      row: row.top >= head.bottom - 1 && row.bottom <= foot.top + 1 };
  }, i);
  for (const edit of [false, true]) {
    if (edit) await page.click('.topbar__edit');
    expect(await seen(0)).toEqual({ onePage: true, totals: true, head: true, row: true });
    expect((await seen(19)).row).toBe(false);
  }
  await expect(page.locator('.rent-totals--gross')).toContainText('$20,000');
  await page.locator('input[aria-label="Lease options"]').nth(19).focus();
  await expect.poll(() => seen(19)).toEqual({ onePage: true, totals: true, head: true, row: true });
  await page.click('button:has-text("+ Add tenant")');
  await expect(page.locator('input[aria-label="Tenant name"]').nth(20)).toBeFocused();
  await expect.poll(() => seen(20)).toEqual({ onePage: true, totals: true, head: true, row: true });
  // Straight from a field to the button: the edit's delayed repaint belongs to a page already drawn again.
  await page.locator('input[aria-label="Rent/mo"]').nth(20).fill('1000');
  await page.click('button:has-text("+ Add tenant")');
  await expect(page.locator('.rent-totals--gross')).toContainText('$21,000');
  await page.locator('input[aria-label="Tenant name"]').nth(21).fill('Suite 22');
  await page.click('button[aria-label="Remove Suite 12"]');
  await page.waitForTimeout(300);   // past the repaint's delay
  expect(errors).toEqual([]);
  await expect(page.locator('button[aria-label="Remove Suite 13"]')).toBeFocused();
  await expect.poll(async () => (await seen(11)).row).toBe(true);
});

test('S37 KPI values fit their tiles — a huge deal shrinks or wraps a value, never overlaps the next tile', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  await setField(page, 'input[aria-label="Offer price"]', '9999999999');   // multi-billion NPV / All-In
  await expect.poll(async () => (await kpis(page))['5-yr NPV']).toMatch(/\$\d{1,3}(,\d{3}){3}/);
  const problems = await page.evaluate(() => [...document.querySelectorAll('.kpi')].flatMap((k) => {
    const v = k.querySelector('.kpi__value');
    const c = k.getBoundingClientRect();
    const r = document.createRange(); r.selectNodeContents(v);
    const t = r.getBoundingClientRect();
    const label = k.querySelector('.kpi__label').textContent;
    const out = [];
    if (v.scrollWidth > v.clientWidth + 1) out.push(`${label}: value overflows its box`);
    if (t.right > c.right + 1 || t.left < c.left - 1) out.push(`${label}: value paints outside its tile`);
    return out;
  }));
  expect(problems).toEqual([]);
  // Nothing cut: every value is still shown in full.
  const values = await page.locator('.kpi__value').allTextContents();
  for (const v of values) expect(v).not.toMatch(/…|NaN|Infinity|undefined/);
  expect(errors).toEqual([]);
});

test('S12 deal summary — the band is the single editable source; All-In derives', async ({ page }) => {
  await loadSample(page);
  const summaryOffer = page.locator('.deal-strip input[aria-label="Offer price"]');
  const allIn = page.locator('.deal-cell--accent .deal-cell__val');
  await expect(allIn).toHaveText('$355,030');           // derived, painted into the band
  // Offer price now lives only in the band — not duplicated in the Offer & Debt card
  await expect(page.locator('input[aria-label="Offer price"]')).toHaveCount(1);
  await expect(page.locator('.dash-card[aria-label="Offer & Debt Service"] input[aria-label="Offer price"]')).toHaveCount(0);
  // editing it recomputes the derived All-In (300000 × (1 − 0.7269))
  await summaryOffer.fill('300000');
  await summaryOffer.blur();                             // commit
  await expect(allIn).toHaveText('$81,930');
  // All-In is shown once, in the band: the Offer & Debt card carries no copy
  await expect(page.getByText('$81,930', { exact: true })).toHaveCount(1);
});

test('S13 KPI formula popup — hovering a metric reveals its formula, clamped to viewport', async ({ page }) => {
  await loadSample(page);
  const tip = page.locator('.kpi-tip');
  await expect(tip).toBeHidden();
  await page.locator('.kpi--info').first().hover();      // CAP
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText('NOI ÷ Offer Price');
  // right-edge metric: the popup must not overflow the viewport
  await page.locator('.kpi--info').last().hover();       // 1% Rule
  await expect(tip).toBeVisible();
  const box = await tip.boundingBox();
  const vw = page.viewportSize().width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  // The keyboard reaches it through the label, a native button (the tile is
  // not itself focusable, design.md §4/§5); Escape hides it again.
  await page.mouse.move(0, 0);
  await expect(page.locator('.kpi[tabindex]')).toHaveCount(0);
  const capLabel = page.locator('.kpi__info', { hasText: /^CAP$/ });
  await expect(capLabel).toHaveJSProperty('tagName', 'BUTTON');
  await capLabel.focus();
  await expect(tip).toHaveText('NOI ÷ Offer Price');
  await expect(tip).toBeVisible();
  // a mouse resting on another number and then leaving it does not take it away
  await page.locator('.kpi--info').last().hover();
  await page.mouse.move(0, 0);
  await expect(tip).toHaveText('NOI ÷ Offer Price');
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('S14 pro-forma horizon — slider extends to 10 years with a boundary and 10-yr stats', async ({ page }) => {
  await loadSample(page);
  const bars = page.locator('.dash-card[aria-label="Pro-Forma"] .chart__group');
  const stats = page.locator('.pf-stat');
  const setHorizon = (v) => page.locator('.pf-slider').evaluate((el, val) => {
    el.value = val; el.dispatchEvent(new Event('input', { bubbles: true }));
  }, v);
  // default: 5 years, no stats block (the KPI strip shows those figures), no 5↔10 boundary
  await expect(bars).toHaveCount(5);
  await expect(stats).toHaveCount(0);
  await expect(page.locator('.chart__group--boundary')).toHaveCount(0);
  // zoom to 10 → 10 bars, a boundary divider, and the 5-year and 10-year stats blocks
  await setHorizon('10');
  await expect(bars).toHaveCount(10);
  await expect(page.locator('.chart__group--boundary')).toHaveCount(1);
  await expect(stats).toHaveCount(2);
  await expect(stats.nth(1)).toContainText('10-year');
  await expect(stats.nth(1)).toContainText('$19,316');
  // headline stays 5-year: top KPI strip 5-yr NPV unchanged, and the 5-year block too
  expect((await kpis(page))['5-yr NPV']).toBe('-$12,162');
  await expect(stats.first()).toContainText('5-year');
  await expect(stats.first()).toContainText('-$12,162');
  // zoom back to 5 → boundary and both blocks gone
  await setHorizon('5');
  await expect(bars).toHaveCount(5);
  await expect(stats).toHaveCount(0);
});

test('S14b table drag-to-scroll — clicking and dragging the pro-forma table pans it (overlay scrollbars auto-hide)', async ({ page }) => {
  await loadSample(page);
  await page.locator('.pf-slider').evaluate((el) => { el.value = '10'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const wrap = page.locator('.dash-card[aria-label="Pro-Forma"] .dash-table-wrap');
  await expect.poll(() => wrap.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);   // genuinely overflows
  const before = await wrap.evaluate((el) => el.scrollLeft);
  const box = await wrap.boundingBox();
  await page.mouse.move(box.x + box.width - 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + 30, { steps: 10 });
  await page.mouse.up();
  const after = await wrap.evaluate((el) => el.scrollLeft);
  expect(after).toBeGreaterThan(before);
  // pointer capture is released and the drag state clears once the mouse is up
  await expect(wrap).not.toHaveClass(/is-dragging/);
});

test('S15 goal-seek — typing Target CAP/DSCR back-solves the offer so the ACTUAL metric hits it', async ({ page }) => {
  await loadSample(page);
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  // Target CAP 6% → offer = NOI ÷ 0.06 = 1,110,450; the ACTUAL CAP becomes 6.00%.
  await setField(page, '.deal-strip input[aria-label="Target CAP"]', '6');
  await expect(offer).toHaveValue('$1,110,450');
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('6.00%');
  // Target DSCR 1.4 → offer back-solves through the loan (PV ÷ LTV) to 775,560; DSCR reads 1.40.
  await setField(page, '.deal-strip input[aria-label="Target DSCR"]', '1.4');
  await expect(offer).toHaveValue('$775,560');
  await expect.poll(async () => (await kpis(page))['DSCR']).toBe('1.40');
  // With a second, interest-only loan the target still lands: both loans' debt counts.
  await setField(page, 'input[aria-label="Loan 2 LTV"]', '10');
  await expect.poll(async () => (await kpis(page))['DSCR']).not.toBe('1.40');
  await setField(page, '.deal-strip input[aria-label="Target DSCR"]', '1.4');
  await expect.poll(async () => (await kpis(page))['DSCR']).toBe('1.40');
});

test('S15 goal-seek — a tax on "use default" follows the offer, and the target is still met', async ({ page }) => {
  await loadSample(page);
  await page.locator('input[aria-label="Use default Property taxes"]').check();
  await setField(page, '.deal-strip input[aria-label="Target CAP"]', '8');
  await expect.poll(async () => (await kpis(page)).CAP).toBe('8.00%');
  // (90,000 of rent - 9,073 of insurance) / (8% + 1.2% tax) = 879,641, less $4 for the whole-dollar tax; Most you can pay says the same.
  await expect(page.locator('input[aria-label="Offer price"]')).toHaveValue('$879,637');
  await expect(page.locator('input[aria-label="Property taxes amount"]')).toHaveValue('$10,556');
  await expect(page.locator('.deal-cell--most')).toContainText('$879,600');
});

test('A loan with no amortization years shows no return, not one with a free loan', async ({ page }) => {
  await loadSample(page);
  await setField(page, 'input[aria-label="Loan 1 amortization years"]', '0');
  await expect.poll(async () => (await kpis(page))['Cash on cash']).toBe('—');
  const k = await kpis(page);
  for (const label of ['DSCR', 'IRR', '5-yr NPV', 'NOI after debt']) expect(k[label]).toBe('—');
  expect(k.CAP).toBe('5.13%');
  await expect(page.locator('.loan-cols--facts')).toContainText('Add years');
  await expect(page.locator('input[aria-label="Target DSCR"]')).toHaveValue('');   // not the last number it had
  await expect(page.locator('.fineprint', { hasText: 'YR 5 includes' })).toContainText('A loan is missing its type or years.');
  await expect(page.locator('.deal-cell--most')).toContainText('A loan is missing its type or years.');
  // the sample misses its CAP either way; an offer that meets it still has no verdict without the loan
  await setField(page, 'input[aria-label="Offer price"]', '600000');
  await expect(page.locator('.verdict').first()).toHaveText('No verdict');
  for (const [button, says] of [['Lender view', 'A loan is missing'], ['Lease terms', 'A loan is missing'], ['After tax', 'A loan is missing'], ['Sell or refinance', 'A loan is missing'], ['Lease rollover', 'A loan is missing']]) {
    await page.locator(`button[aria-label="${button}"]`).click();
    await expect(page.locator('dialog[open]')).toContainText(says);
    await expect(page.locator('dialog[open]')).not.toContainText('NaN');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  }
  await page.locator('button[aria-label="Lease rollover"]').click();
  await page.locator('dialog[open]').getByLabel('Set aside each year $').fill('1000');
  await expect(page.locator('.repairs-answer')).toContainText('A loan is missing its type or years.');   // not "covers it every year"
});

test('Target CAP/DSCR sliders — dragging (release) permanently commits, same as typing', async ({ page }) => {
  await loadSample(page);
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  const capSlider = page.locator('.target-sweep-slider').first();
  const dscrSlider = page.locator('.target-sweep-slider').nth(1);

  // both rows live in one combined cell, Target CAP above Target DSCR
  await expect(page.locator('.deal-cell--target-combo')).toHaveCount(1);
  await expect(page.locator('.deal-cell--target-combo .target-row')).toHaveCount(2);

  // 1%-20% in 0.05% steps for CAP; 0.5-5 in 0.01 steps for DSCR
  await expect(capSlider).toHaveAttribute('min', '1');
  await expect(capSlider).toHaveAttribute('max', '20');
  await expect(capSlider).toHaveAttribute('step', '0.05');
  await expect(dscrSlider).toHaveAttribute('min', '0.5');
  await expect(dscrSlider).toHaveAttribute('max', '5');
  await expect(dscrSlider).toHaveAttribute('step', '0.01');

  // the permanent commit fires on 'change' (release) only — one commit, one
  // undo step, per drag gesture (S21) — even though the readout itself
  // updates live on every 'input' tick (see the dedicated test below)
  await capSlider.evaluate((el) => { el.value = '10'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('10.00%');
  // a real, permanent edit — no simulated styling, and it survives a reload
  await expect(offer).not.toHaveClass(/dash-input--simulated/);
  const offerAfterCap = await offer.inputValue();
  expect(offerAfterCap).not.toBe('$1,300,000');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('10.00%');
  await expect(page.locator('.deal-strip input[aria-label="Offer price"]')).toHaveValue(offerAfterCap);
  // a reload is a fresh entry (S35) — force-locked; unlock to continue testing
  await page.locator('.topbar__edit').click();

  // the DSCR slider commits independently the same way
  await page.locator('.target-sweep-slider').nth(1).evaluate((el) => { el.value = '2'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(async () => (await kpis(page))['DSCR']).toBe('2.00');

  // locking the dashboard disables both sliders (and the readout fields, via
  // the generic lock loop — no special-casing needed anymore)
  await page.locator('.topbar__edit').click();
  await expect(page.locator('.target-sweep-slider').first()).toBeDisabled();
  await expect(page.locator('.target-sweep-slider').nth(1)).toBeDisabled();
  await expect(page.locator('input[aria-label="Target CAP"]')).not.toBeEditable();
});

test('Target CAP/DSCR readout updates live while dragging, before the drag commits', async ({ page }) => {
  await loadSample(page);
  const capSlider = page.locator('.target-sweep-slider').first();
  const capField = page.locator('input[aria-label="Target CAP"]');
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');

  await expect(capField).toHaveValue('5.13');
  // a drag tick ('input') updates the readout text immediately — it must not
  // freeze until release, or the slider feels unresponsive while dragging
  await capSlider.evaluate((el) => { el.value = '12'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await expect(capField).toHaveValue('12.00');
  // but nothing is committed yet — the real offer/CAP are untouched until release
  await expect(offer).toHaveValue('$1,300,000');
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('5.13%');

  // releasing ('change') commits it for real
  await capSlider.evaluate((el) => { el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('12.00%');
  await expect(offer).not.toHaveValue('$1,300,000');
});

test('Asking price seeds the offer — editing Asking Price sets Offer Price to it (workbook parity)', async ({ page }) => {
  await loadSample(page);
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  const targetCap = page.locator('.deal-strip input[aria-label="Target CAP"]');
  // Editing Asking Price (Property Info) seeds the Offer Price to the same value…
  await setField(page, 'input[aria-label="Asking"]', '1450000');
  await expect(offer).toHaveValue('$1,450,000');
  // …the CAP recomputes off the new offer, and the Target CAP readout — a live
  // mirror of the actual CAP, not a separately stored override — tracks it.
  const cap = (await kpis(page))['CAP'];
  expect(cap).not.toBe('—');
  await expect(targetCap).toHaveValue(parseFloat(cap).toFixed(2));
});

test('Use-default toggle — tax = offer×0.012, insurance = SF × property-type rate; checked fills the formula, cleared zeroes, typed value locks', async ({ page }) => {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('.empty-state button:has-text("+ Add property")');
  await page.waitForSelector('.kpi-strip');
  const ins = page.locator('input[aria-label="Insurance amount"]');
  const tax = page.locator('input[aria-label="Property taxes amount"]');
  const insCell = page.locator('.exp-cell', { has: page.locator('input[aria-label="Insurance amount"]') });
  const insDefault = insCell.locator('input[aria-label="Use default Insurance"]');
  const insFormula = insCell.locator('.exp-default__formula');
  // A fresh property opts into the default: the toggle is checked and the formula
  // shows in a tiny font.
  await expect(insDefault).toBeChecked();
  // Insurance scales with the building. Entering SF at the default Commercial (0.80)
  // fills $8,000; the formula text reflects the live rate.
  await setField(page, 'input[aria-label="Rentable SF"]', '10000');
  await expect(ins).toHaveValue('$8,000');
  await expect(insFormula).toHaveText('= SF × $0.80/SF');
  // Changing the type RECOMPUTES the still-default estimate and its formula text.
  await page.selectOption('select[aria-label="Type"]', 'Warehouse');   // 10000 × 0.30
  await expect(ins).toHaveValue('$3,000');
  await expect(insFormula).toHaveText('= SF × $0.30/SF');
  // Tax is a separate default keyed to price: setting the offer fills tax only,
  // never disturbing the insurance estimate.
  await setField(page, 'input[aria-label="Asking"]', '1000000');
  await expect(tax).toHaveValue('$12,000');
  await expect(ins).toHaveValue('$3,000');                               // untouched by the offer edit
  // Clearing the toggle zeroes the field…
  await insDefault.uncheck();
  await expect(ins).toHaveValue('$0');
  await expect(insFormula).toHaveText('');
  // …and re-checking refills it from the live formula (Warehouse 0.30 × 10000).
  await insDefault.check();
  await expect(ins).toHaveValue('$3,000');
  // A typed figure is the user's own actual: it clears the toggle and a later type
  // change never overwrites it.
  await setField(page, 'input[aria-label="Insurance amount"]', '4444');
  await expect(insDefault).not.toBeChecked();
  await page.selectOption('select[aria-label="Type"]', 'Office');
  await expect(ins).toHaveValue('$4,444');
});

test('Formula entry — an arithmetic expression in a numeric field evaluates on commit (Excel-style)', async ({ page }) => {
  await loadSample(page);
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  const tax = page.locator('input[aria-label="Property taxes amount"]');
  const rate = page.locator('input[aria-label="Loan 1 rate"]');
  // A dollar field: the expression is replaced by its result and drives the model.
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '1300000/2');
  await expect(offer).toHaveValue('$650,000');
  await expect.poll(async () => (await kpis(page))['CAP']).not.toContain('NaN');
  await setField(page, 'input[aria-label="Property taxes amount"]', '2+2');
  await expect(tax).toHaveValue('$4');
  // A percent field evaluates in percent terms (5 + 0.5 → 5.5%).
  await setField(page, 'input[aria-label="Loan 1 rate"]', '5+0.5');
  await expect(rate).toHaveValue('5.5');
  // Plain numbers still commit unchanged.
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '1300000');
  await expect(offer).toHaveValue('$1,300,000');
});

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
  await page.fill(box, 'https://www.loopnet.com/Listing/x/41097591/');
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
  const ld = JSON.stringify({ '@type': ['RealEstateListing', 'Product'], '@id': 'https://www.loopnet.com/Listing/1835-Fulton-Ave/41097591/#listing', name: '1835 Fulton Ave', url: 'https://www.loopnet.com/Listing/1835-Fulton-Ave/41097591/', offers: [{ price: 1050000, '@type': 'Offer' }], additionalProperty: [{ name: 'Property Type', value: ['Retail'] }, { name: 'Property Subtype', value: ['Storefront Retail/Office'] }, { name: 'Gross Leasable Area', value: ['4,697 SF'] }, { name: 'Year Built', value: ['1960'] }] });
  const source = `<!DOCTYPE html><html><body><img src="https://images1.loopnet.com/i2/H/110/1835-Fulton-Ave-Sacramento-CA-Building-Photo-1-Large.jpg"><script type="application/ld+json">${ld}</script></body></html>`;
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

test('S47 two devices — an edit made elsewhere is picked up, and an older screen never saves over it', async ({ page }) => {
  const { rows } = await installSignedIn(page, { seed: [LAND_DEAL] });
  await page.goto('./#/p/land', { waitUntil: 'load' });
  const offer = page.locator('input[aria-label="Offer price"]');
  const elsewhere = (offerPrice, updatedAt) => {
    const row = rows.get('land');
    rows.set('land', { ...row, data: { ...row.data, updatedAt, offer: { ...row.data.offer, offerPrice } } });
  };
  // opening a deal writes nothing
  expect(rows.get('land').data.updatedAt).toBe('v1');

  // (a) the other device saves while this screen is open; the edit here is
  // refused, says why, and the newer deal is shown
  await page.click('.topbar__edit');
  await page.locator('input[aria-label="Fees"]').fill('5000');   // typed, not yet committed
  elsewhere(111000, 'v2');
  await page.locator('input[aria-label="Fees"]').blur();
  await expect(page.locator('.toast')).toContainText('changed somewhere else');
  await expect(offer).toHaveValue('$111,000');
  await expect(page.locator('input[aria-label="Fees"]')).toHaveValue('$0');
  expect(rows.get('land').data.offer.offerPrice).toBe(111000);
  // still open for editing, and the next edit lands on the newer version
  await setField(page, 'input[aria-label="Fees"]', '6000');
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(6000);
  expect(rows.get('land').data.offer.offerPrice).toBe(111000);

  // (b) coming back to the tab with a dialog open leaves the page alone; once it
  // closes, the page shows what changed meanwhile, and Undo cannot reach past it
  await page.locator('button[aria-label="Listing details"]').click();
  elsewhere(222000, 'v3');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(300);
  await expect(offer).toHaveValue('$111,000');
  await page.locator('dialog[open] [data-dialog-close]').first().click();
  await expect(offer).toHaveValue('$222,000');
  await expect(page.locator('button[aria-label="Undo last change"]')).toBeDisabled();

  // (c) another tab of this browser saves: it writes the cache both tabs share
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const deals = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'land' ? { ...d, updatedAt: 'v4', offer: { ...d.offer, offerPrice: 333000 } } : d));
    localStorage.setItem(key, JSON.stringify(deals));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await expect(offer).toHaveValue('$333,000');

  // (d) coming back again within seconds of the last look still picks up a change
  elsewhere(444000, 'v5');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(offer).toHaveValue('$444,000', { timeout: 8000 });

  // (e) a number just entered is no longer being typed in: another tab's save shows at
  // once, so the next edit here builds on it instead of being refused
  await offer.fill('555000');
  await offer.press('Enter');
  await expect.poll(() => rows.get('land').data.offer.offerPrice).toBe(555000);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const deals = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'land' ? { ...d, updatedAt: 'v6', offer: { ...d.offer, improvements: 777 } } : d));
    localStorage.setItem(key, JSON.stringify(deals));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await expect(page.locator('input[aria-label="Improvements"]')).toHaveValue('$777');
  // nor is the next box, only stepped into
  const row = rows.get('land');                      // that save reached the account too
  rows.set('land', { ...row, data: { ...row.data, updatedAt: 'v6', offer: { ...row.data.offer, improvements: 777 } } });
  await offer.fill('556000');
  await page.locator('input[aria-label="Fees"]').focus();
  await expect.poll(() => rows.get('land').data.offer.offerPrice).toBe(556000);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const deals = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'land' ? { ...d, updatedAt: 'v7', offer: { ...d.offer, improvements: 888 } } : d));
    localStorage.setItem(key, JSON.stringify(deals));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await expect(page.locator('input[aria-label="Improvements"]')).toHaveValue('$888');
});

test('S47b a connection lost and found under an open dialog loses nothing, and leaving mid-save asks first', async ({ page, context }) => {
  const { rows } = await installSignedIn(page, { seed: [LAND_DEAL] });
  await page.goto('./#/p/land', { waitUntil: 'load' });
  await page.click('.topbar__edit');
  await page.locator('button[aria-label="Listing details"]').click();
  const dlg = page.locator('dialog.desc-modal[open]');
  await dlg.getByLabel('City').fill('Yuba City');
  await context.setOffline(true);
  await expect(page.locator('#offline-banner')).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator('#offline-banner')).toBeHidden();
  await page.waitForTimeout(400);                    // the look for newer deals that follows
  await dlg.locator('button', { hasText: 'Save' }).click();
  await expect.poll(() => rows.get('land').data.info.city).toBe('Yuba City');
  await expect(page.locator('button[aria-label="Undo last change"]')).toBeEnabled();
  await setField(page, 'input[aria-label="Fees"]', '6000');   // was refused as "changed somewhere else"
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(6000);

  const asks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  expect(await asks()).toBe(false);
  let answer;
  const slow = async (route) => {
    if (route.request().method() === 'PATCH') await new Promise((done) => { answer = done; });
    await route.fallback();
  };
  await page.route('**/rest/v1/properties**', slow);
  await setField(page, 'input[aria-label="Fees"]', '7000');
  await expect.poll(() => !!answer).toBe(true);
  expect(await asks()).toBe(true);
  answer();
  await expect.poll(asks).toBe(false);
  await page.unroute('**/rest/v1/properties**', slow);

  // a save the account refuses is taken off the screen at once, with the next number
  // already in hand, so the edit after it lands
  const down = (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: { message: 'down' } }) : route.fallback());
  await page.route('**/rest/v1/properties**', down);
  const fees = page.locator('input[aria-label="Fees"]');
  await fees.fill('8000');
  await fees.press('Tab');
  await expect(page.locator('.toast', { hasText: "Couldn't save that change" })).toBeVisible();
  await expect(fees).toHaveValue('$7,000');
  await page.unroute('**/rest/v1/properties**', down);
  await setField(page, 'input[aria-label="Fees"]', '9000');
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(9000);

  // the account answers nothing, the reload included: the same number typed again is a retry, never
  // called saved, and the screen goes back to what the account holds
  const cut = (route) => route.fulfill({ status: 500, json: { message: 'down' } });
  await page.route('**/rest/v1/properties**', cut);
  await setField(page, 'input[aria-label="Fees"]', '9100');
  await expect(page.locator('.toast', { hasText: "Couldn't save that change" })).toBeVisible();
  await page.waitForTimeout(300);
  await page.unroute('**/rest/v1/properties**', cut);
  await setField(page, 'input[aria-label="Fees"]', '9,100');
  await expect(fees).toHaveValue('$9,000');
  await setField(page, 'input[aria-label="Fees"]', '9100');
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(9100);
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

test('S46 deal checks in Compare — the five columns follow the KPIs', async ({ page }) => {
  await loadSample(page);
  await page.click('#nav-properties');
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await page.click('#nav-compare');
  await expect(page.locator('.compare-table--rows thead .th-sort').nth(-5)).toHaveText('Checks Passed');
  const row = page.locator('.compare-table--rows tbody tr', { hasText: '715 Plumas' });
  const cells = await row.locator('td').allTextContents();
  expect(cells.slice(-5)).toEqual(['0%', '-2.75%', '7.05%', '0.76', '—']);
  const blank = await page.locator('.compare-table--rows tbody tr', { hasText: 'New property' }).locator('td').allTextContents();
  expect(blank.slice(-5)).toEqual(['—', '—', '—', '—', '—']);
});

test('S56 Markets — conditions, a market with its verdict, and a deal held against it', async ({ page }) => {
  const errors = watchErrors(page);
  const { rows } = await installSignedIn(page, {});
  await loadSample(page);
  await page.click('#nav-properties');
  await page.click('#nav-markets');
  await expect(page.locator('h1')).toHaveText('Markets');
  const types = page.locator('.markets-table').first().locator('tbody tr');
  await expect(types).toHaveCount(5);
  await expect(types.filter({ hasText: 'Residential' }).locator('td').nth(3)).toHaveText('—');   // no cap rate: no gap
  const saved = () => rows.get('app-settings')?.data.values.market;

  // a market: a figure that is not a number is refused beside its field
  await page.click('.empty-act');
  const form = page.locator('dialog.market-modal[open]');
  await form.locator('.btn-primary').click();
  await expect(form).toContainText('Name the market.');
  await form.getByLabel('Market', { exact: true }).fill('Yuba City, CA');
  await form.getByLabel('Cap rate %').fill('9');
  await expect(form.getByLabel('Median household income $')).toBeVisible();
  await form.getByLabel('Property type').selectOption('Retail');
  await expect(form.getByLabel('Median household income $')).toHaveCount(0);
  await expect(form.getByLabel('Cap rate %')).toHaveValue('9');                     // typed figures survive the switch
  await form.getByLabel('Vacancy %').fill('lots');
  await form.locator('.btn-primary').click();
  await expect(form).toContainText('Enter a number, or leave it blank.');
  await form.getByLabel('Vacancy %').fill('5');
  await form.getByLabel('Property tax, share of value %').fill('1.2');
  await form.getByLabel('Insurance, share of value %').fill('0.5');
  await form.locator('.btn-primary').click();
  await expect(form).toHaveCount(0);
  const row = page.locator('.markets-table').nth(1).locator('tbody tr');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.pill')).toHaveText('Look: pays now');
  await expect.poll(() => saved()?.markets[0].capRate).toBe(0.09);
  expect(saved().markets[0].supply).toBe(null);                                     // blank stays blank, never 0
  expect(saved().conditions).toBeUndefined();                                       // saving a market does not date the rates

  // its rules, and the conditions they move with
  await row.locator('.row-open').click();
  const rules = page.locator('dialog.checks-modal[open]');
  await expect(rules.locator('.check-item')).toHaveCount(9);
  await expect(rules.locator('.check-item').first()).toContainText('cap rate 9.00%, needs at least 7.04%');
  await page.keyboard.press('Escape');
  await expect(rules).toHaveCount(0);
  await page.getByRole('button', { name: 'Market conditions' }).click();
  await form.getByLabel('10-year Treasury %').fill('8');
  await form.locator('.btn-primary').click();
  await expect(form).toHaveCount(0);
  await expect(row.locator('.pill')).toHaveText('Needs data');                      // one yield rule missed, growth unknown
  await expect.poll(() => saved()?.conditions?.treasury10).toBe(0.08);
  expect(saved().markets).toHaveLength(1);

  // the deal, linked in Listing details
  await page.click('#nav-properties');
  await page.click('.lcard__open');
  await expect(page.locator('.checks-btn')).toHaveText('0 of 10 pass');
  await page.click('button[aria-label="Listing details"]');
  await page.locator('.desc-modal').getByLabel('Market to compare with').selectOption({ label: 'Yuba City, CA, retail' });
  await page.click('.desc-modal .btn-primary');
  await expect(page.locator('.checks-btn')).toHaveText('2 of 14 pass');             // vacancy budget and running costs pass
  await page.click('.checks-btn');
  await expect(rules.locator('.check-group')).toHaveText(["The deal's own numbers", /^Today's rates, entered /, 'Against its market: Yuba City, CA']);
  await expect(rules).toContainText('CAP 5.13%, needs at least 9.00%');
  await page.keyboard.press('Escape');

  // reload, then delete the market: the deal goes back to having none
  await page.goto('./#/markets', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await expect(row.locator('td').last()).toHaveText('1');
  await row.locator('.row-open').click();
  await rules.locator('button', { hasText: 'Delete' }).click();
  const ask = page.locator('dialog.dialog[open]');
  await expect(ask).toContainText('1 deal is compared with it now');
  await ask.locator('button', { hasText: 'Delete' }).click();
  await expect(page.locator('.empty-title')).toHaveText('No markets yet.');
  await page.click('#nav-properties');
  await page.click('.lcard__open');
  await expect(page.locator('.checks-btn')).toHaveText('0 of 10 pass');
  expect(errors).toEqual([]);
});

test('S56 Markets on two devices — a market added elsewhere while a form is open here is kept', async ({ page }) => {
  const { rows } = await installSignedIn(page, {});
  await page.goto('./#/markets', { waitUntil: 'load' });
  const add = async (name) => {
    await page.click('.toolbar-add');
    await page.locator('.market-modal').getByLabel('Market', { exact: true }).fill(name);
  };
  const save = () => page.click('.market-modal .btn-primary');
  await add('Reno, NV');
  await save();
  await expect.poll(() => rows.get('app-settings')?.data.values.market.markets.length).toBe(1);
  await add('Boise, ID');
  // the other device saves, and this one picks it up behind the open form
  const elsewhere = async (updatedAt, change) => {
    const row = rows.get('app-settings');
    const { market } = row.data.values;
    rows.set('app-settings', { ...row, data: { ...row.data, updatedAt, values: { ...row.data.values, market: { ...market, ...change(market) } } } });
    const fetched = page.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await fetched;
  };
  await elsewhere('v9', ({ markets }) => ({ markets: [...markets, { ...markets[0], id: 'elsewhere', name: 'Tulsa, OK' }] }));
  await save();
  await expect(page.locator('.row-open')).toHaveText(['Boise, ID', 'Reno, NV', 'Tulsa, OK']);
  await expect.poll(() => rows.get('app-settings').data.values.market.markets.length).toBe(3);

  // the very market open here was edited there: refused, and the newer one shown
  await page.locator('.row-open', { hasText: 'Reno' }).click();
  await page.locator('.checks-modal button', { hasText: 'Edit' }).click();
  await page.locator('.market-modal').getByLabel('Cap rate %').fill('9');
  await elsewhere('v10', ({ markets }) => ({ markets: markets.map((k) => (k.name === 'Reno, NV' ? { ...k, capRate: 0.05 } : k)) }));
  await save();
  await expect(page.locator('.market-modal')).toContainText('changed on another device');
  await page.click('.market-modal button:has-text("Cancel")');
  await expect(page.locator('.markets-table').nth(1).locator('tr', { hasText: 'Reno' })).toContainText('5.00%');
  expect(rows.get('app-settings').data.values.market.markets.find((k) => k.name === 'Reno, NV').capRate).toBe(0.05);

  // the same for the conditions
  await page.getByRole('button', { name: 'Market conditions' }).click();
  await elsewhere('v11', () => ({ conditions: { treasury10: 0.03 } }));
  await save();
  await expect(page.locator('.market-modal')).toContainText('changed on another device');
  expect(rows.get('app-settings').data.values.market.conditions).toEqual({ treasury10: 0.03 });
});

test('Target CAP/DSCR are live readouts of the actual value — not a separately stored target', async ({ page }) => {
  await loadSample(page);
  // on load the field shows the deal's live actual CAP (5.13%), not blank
  await expect(page.locator('.deal-strip input[aria-label="Target CAP"]')).toHaveValue('5.13');
  // typing 9% permanently commits — a real edit, so it persists across reload
  // (unlike the old ephemeral goal-seek/sweep, there's no separate transient state)
  await setField(page, '.deal-strip input[aria-label="Target CAP"]', '9');
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('9.00%');
  await page.reload();
  await page.waitForSelector('.kpi-strip');
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('9.00%');
  await expect(page.locator('.deal-strip input[aria-label="Target CAP"]')).toHaveValue('9.00');
});

test('S16 change marker — affected values get a corner marker on edit, not on load or inert edits', async ({ page }) => {
  await loadSample(page);
  const marked = page.locator('.flash');                   // .flash renders the corner-fold marker
  await expect(marked).toHaveCount(0);                     // nothing marked on initial render
  await setField(page, 'input[aria-label="APN"]', 'XYZ-123');   // pure text field, no computed effect
  await page.waitForTimeout(200);
  await expect(marked).toHaveCount(0);
  const capCell = page.locator('.kpi', { has: page.locator('.kpi__label', { hasText: /^CAP$/ }) });
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '300000');   // ripples into CAP, All-In, …
  await expect(capCell).toHaveClass(/flash/);
  await expect(marked.first()).toBeVisible();
  // the marker persists and the next edit clears + re-marks — never accumulates
  const n = await marked.count();
  await page.waitForTimeout(400);
  await expect(marked).toHaveCount(n);                     // still marked after a beat
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '400000');   // next change
  await expect.poll(async () => marked.count()).toBe(n);   // prior markers cleared, new ones set
  // the tiny inline "% share of NOI" labels must never carry the corner-fold
  // marker — the 12px fold overlaps their 10px text. Editing an expense amount
  // recomputes every share, yet no .pct gets flashed.
  await setField(page, 'input[aria-label="Insurance amount"]', '20000');
  await page.waitForTimeout(200);
  await expect(page.locator('.pct.flash')).toHaveCount(0);
});

test('S17 generated shade — computed fields share the generated-shade fill', async ({ page }) => {
  await loadSample(page);
  const shade = 'rgb(226, 233, 242)';   // --gen-shade #E2E9F2
  const kpiBg = await page.locator('.kpi').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(kpiBg).toBe(shade);
  const allInBg = await page.locator('.deal-cell--accent .deal-cell__val').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(allInBg).toBe(shade);
});

test('S18 auto-save — edits persist without Save, and switching never prompts', async ({ page }) => {
  let asked = false;
  page.on('dialog', (d) => { asked = true; d.dismiss(); });
  await loadSample(page);
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '777000');   // fill + blur commits
  await page.waitForTimeout(600);                          // let the auto-save debounce fire
  await page.click('button[aria-label="Next property"]');  // must NOT show an unsaved-changes prompt
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('.deal-strip input[aria-label="Offer price"]')).toHaveValue('$777,000');
  expect(asked).toBe(false);
});

test('S19 amortization vs. maturity — a balloon is reported without changing DSCR', async ({ page }) => {
  await loadSample(page);
  const card = page.locator('.dash-card[aria-label="Offer & Debt Service"]');
  // sample loan: 25-yr amortization, 10-yr maturity → balloon due at yr 10
  await expect(card).toContainText('Balloon');
  await expect(card).toContainText('$725,708');
  // the maturity does NOT change the payment/DSCR (payment is sized off the
  // amortization term; a refinance at maturity is cash-neutral)
  const dscrBefore = (await kpis(page))['DSCR'];
  expect(dscrBefore).toBe('0.84');
  // clearing the maturity removes the balloon and leaves DSCR untouched
  await setField(page, 'input[aria-label="Loan 1 maturity years"]', '0');
  await expect(card).not.toContainText('$725,708');
  expect((await kpis(page))['DSCR']).toBe(dscrBefore);
});

test('S33 Loan 2 secondary financing — every deal gets an editable second loan slot, wired into the totals', async ({ page }) => {
  await loadSample(page);   // the sample was saved with only ONE loan — normalizeLoans() backfills a 2nd
  await expect(page.locator('input[aria-label="Loan 2 LTV"]')).toBeVisible();
  // a fresh, unfilled Loan 2 (0% LTV) is a pure no-op on every KPI (S5 fidelity)
  expect((await kpis(page))['CAP']).toBe('5.13%');
  expect((await kpis(page))['DSCR']).toBe('0.84');
  // filling in Loan 2 as a real secondary loan adds real debt service, so it's
  // genuinely wired into compute() — not just decorative fields
  await setField(page, 'input[aria-label="Loan 2 LTV"]', '10');
  await setField(page, 'input[aria-label="Loan 2 rate"]', '7');
  await setField(page, 'input[aria-label="Loan 2 amortization years"]', '25');
  await expect.poll(async () => (await kpis(page))['DSCR']).not.toBe('0.84');
  // persists across reload like any other field (auto-saved)
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('input[aria-label="Loan 2 LTV"]')).toHaveValue('10');
});

test('S34 Reading and editing — Done turns every field on the dashboard into plain text, Edit brings them back', async ({ page }) => {
  await loadSample(page);
  const edit = page.locator('.topbar__edit');
  const offer = page.locator('input[aria-label="Offer price"]');
  const fields = [offer, page.locator('input[aria-label="Tenant name"]').first(), page.locator('input[aria-label="Loan 2 LTV"]')];
  const choices = [page.locator('select[aria-label="Type"]'), page.locator('#exp-insurance')];
  // a deal just made opens for editing
  await expect(edit).toHaveText('Done');
  for (const f of fields) await expect(f).toBeEditable();
  for (const c of choices) await expect(c).toBeEnabled();

  await edit.click();
  await expect(edit).toHaveText('Edit');
  for (const f of fields) {
    await expect(f).not.toBeEditable();
    await expect(f).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');       // no box…
    await expect(f).toHaveCSS('color', 'rgb(22, 39, 60)');                   // …and full-strength text
  }
  for (const c of choices) await expect(c).toBeDisabled();
  await expect(page.locator('input[aria-label="Target CAP"]')).toBeHidden();   // a control, and the number is in the strip
  await expect(page.locator('button', { hasText: '+ Add expense' })).toBeHidden();
  await expect(page.locator('.pf-slider')).toBeEnabled();                    // a view toggle, not deal data

  await edit.click();
  for (const f of fields) await expect(f).toBeEditable();
  for (const c of choices) await expect(c).toBeEnabled();
  await setField(page, 'input[aria-label="Offer price"]', '1250000');
  await expect(offer).toHaveValue('$1,250,000');
  // an empty tenant row goes while reading, and comes back once something is in it
  const last = (label) => page.locator(`input[aria-label="${label}"]`).last();
  for (const label of ['Tenant name', 'SF', 'Lease expires']) await last(label).fill('');
  await edit.click();
  await expect(last('Tenant name')).toBeHidden();
  await edit.click();
  await last('Tenant name').fill('New tenant');
  await edit.click();
  await expect(last('Tenant name')).toBeVisible();
  await page.reload({ waitUntil: 'load' });   // a fresh entry reads
  await page.waitForSelector('.kpi-strip');
  await expect(offer).not.toBeEditable();
  await expect(edit).toHaveText('Edit');
});

test('S48 Money and size fields — formatted at rest, the bare number while editing, typing replaces it', async ({ page }) => {
  await loadSample(page);
  const offer = page.locator('input[aria-label="Offer price"]');
  const sf = page.locator('input[aria-label="Rentable SF"]');
  await expect(offer).toHaveValue('$1,300,000');
  await expect(sf).toHaveValue('11,562');
  await offer.focus();
  await expect(offer).toHaveValue('1300000');
  await page.keyboard.type('950000');              // the number was selected
  await page.keyboard.press('Tab');
  await expect(offer).toHaveValue('$950,000');
  await setField(page, 'input[aria-label="Offer price"]', '$1,200,000');   // pasted as shown elsewhere
  await expect(offer).toHaveValue('$1,200,000');
  await expect(page.locator('.deal-cell--accent .deal-cell__val')).toHaveText('$327,720');
  // looking without typing changes nothing
  await offer.focus(); await offer.blur();
  await expect(offer).toHaveValue('$1,200,000');
  // as people say it, and as a spreadsheet takes it
  await setField(page, 'input[aria-label="Offer price"]', '950k');
  await expect(offer).toHaveValue('$950,000');
  await setField(page, 'input[aria-label="Offer price"]', '1.3M');
  await expect(offer).toHaveValue('$1,300,000');
  await setField(page, 'input[aria-label="Fees"]', '=5000+1');
  await expect(page.locator('input[aria-label="Fees"]')).toHaveValue('$5,001');
  // a typo keeps the number that was there, and says so; the same number again is no edit
  await setField(page, 'input[aria-label="Offer price"]', 'abc');
  await expect(offer).toHaveValue('$1,300,000');
  await expect(page.locator('.toast', { hasText: 'is not a number' })).toBeVisible();
  await setField(page, 'input[aria-label="Offer price"]', '1,300,000');
  await page.click('button[aria-label="Undo last change"]');   // takes back the fees, not nothing
  await expect(page.locator('input[aria-label="Fees"]')).toHaveValue('$0');
});

test('S49 Buying criteria — saved for the account, judging every deal, and starting new ones', async ({ page }) => {
  const { rows } = await installSignedIn(page, {});
  await loadSample(page);
  await page.click('#nav-properties');
  await expect(page.locator('.lcard .verdict')).toHaveText('Below criteria');
  await expect(page.locator('.lcard__reason')).toHaveText('CAP 5.13%, needs 8.00% · DSCR 0.84, needs 1.25');
  await page.click('#btn-criteria');
  const dlg = page.locator('dialog.criteria-modal[open]');
  await expect(dlg.getByLabel('Minimum CAP %')).toHaveValue('8');
  await dlg.getByLabel('Minimum CAP %').fill('5');
  await dlg.getByLabel('Minimum DSCR').fill('');
  await dlg.getByLabel('Interest rate %').fill('7.25');
  await dlg.locator('button', { hasText: 'Save' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.lcard .verdict')).toHaveText('Meets criteria');
  await expect(page.locator('.lcard')).toHaveCount(1);                    // the settings are never listed as a deal
  await expect.poll(() => rows.get('app-settings')?.data.values.minCap).toBe(0.05);
  await page.reload({ waitUntil: 'load' });
  await expect(page.locator('.lcard .verdict')).toHaveText('Meets criteria');
  await page.click('.toolbar-add');
  await expect(page.locator('input[aria-label="Loan 1 rate"]')).toHaveValue('7.25');
  await expect(page.locator('.kpi', { hasText: 'DSCR' }).locator('.kpi__note')).toHaveText('');   // not checked, so no minimum shown
  // the standard numbers are one press away
  await page.click('#nav-properties');
  await page.click('#btn-criteria');
  await dlg.locator('button', { hasText: 'Use the standard numbers' }).click();
  await expect(dlg.getByLabel('Minimum CAP %')).toHaveValue('8');
  await dlg.locator('button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.lcard .verdict').first()).toHaveText('Meets criteria');
  // another tab changes one minimum while this form is open: saving here keeps it
  await page.click('#btn-criteria');
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const held = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'app-settings' ? { ...d, values: { ...d.values, minCap: 0.06 } } : d));
    localStorage.setItem(key, JSON.stringify(held));
  });
  await dlg.getByLabel('Cash to invest $').fill('1.3M+50k');
  await dlg.getByLabel('Months empty').fill('6m');              // months, not millions
  await dlg.getByLabel('Loan to value %').fill('abc');          // the old number stays
  await dlg.getByLabel('Minimum IRR %').fill('9');
  await dlg.getByLabel('Interest rate %').fill('7,2,5');
  await dlg.locator('button', { hasText: 'Save' }).click();       // held: the typo is pointed at first
  await expect(dlg.getByText('“7,2,5” is not a number')).toBeVisible();
  await dlg.locator('button', { hasText: 'Save' }).click();
  await expect.poll(() => rows.get('app-settings').data.values).toMatchObject({ minCap: 0.06, minIrr: 0.09, loan: { rate: 0.0725 }, releasing: { monthsEmpty: 6 }, cashToInvest: 1350000 });
});

test('S58 The most you can pay — on the deal, its card, Compare and Targets, following the buying criteria', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  const cell = page.locator('.deal-cell--most');
  await expect(cell.locator('.deal-cell__val')).toHaveText('$832,800');          // $66,627 NOI ÷ 8%
  await expect(cell.locator('.deal-cell__note')).toHaveText('CAP sets it · 38% below asking');
  // Offering exactly that meets the criteria, and the answer does not move with the offer.
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '832800');
  await expect(page.locator('.topbar__verdict .pill')).toHaveText('Meets criteria');
  await expect(cell.locator('.deal-cell__val')).toHaveText('$832,800');
  await setField(page, 'input[aria-label="Insurance amount"]', '19073');         // $10,000 less income
  await expect(cell.locator('.deal-cell__val')).toHaveText('$707,800');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard__most')).toHaveText('Most you can pay: $707,800, 48% below asking');
  // Different criteria, different price.
  await page.click('#btn-criteria');
  await page.fill('.criteria-modal .field:has-text("Minimum CAP") input', '10');
  await page.click('.criteria-modal .btn-primary');
  await expect(page.locator('.lcard__most')).toContainText('$566,200');
  // A deal with no rent has no price and no line on its card.
  await page.click('.toolbar-add');
  await expect(cell.locator('.deal-cell__val')).toHaveText('—');
  await expect(cell.locator('.deal-cell__note')).toHaveText('Add rent to see it.');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard__most')).toHaveCount(1);
  await page.click('#nav-compare');
  await expect(page.locator('.compare-table--rows thead .th-sort', { hasText: 'Most you can pay' })).toHaveCount(1);
  await expect(page.locator('.compare-table--rows tbody tr', { hasText: '715 Plumas' })).toContainText('$566,200');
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

test('S51 Progress — the stage and next step show on the card, and the list filters and sorts', async ({ page }) => {
  await loadSample(page);
  await page.selectOption('select[aria-label="Stage"]', 'Offer made');
  await setField(page, 'input[aria-label="Next step"]', 'Call the broker');
  await setField(page, 'input[aria-label="Next step by"]', '2020-01-02');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard__stage')).toHaveText('Offer made');
  await expect(page.locator('.lcard__next')).toHaveText('Next: Call the broker by Jan 2, 2020 (late)');
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard')).toHaveCount(2);
  await page.selectOption('select[aria-label="Sort by"]', 'name');
  await expect(page.locator('.lcard__name').first()).toHaveText(/715 Plumas/);
  await page.selectOption('select[aria-label="Sort by"]', 'edited');
  await expect(page.locator('.lcard__name').first()).toHaveText('New property');
  await page.selectOption('select[aria-label="Sort by"]', 'price');   // a deal with no offer yet goes last
  await expect(page.locator('.lcard__name').first()).toHaveText(/715 Plumas/);
  await page.selectOption('select[aria-label="Show"]', 'Offer made');
  await expect(page.locator('.lcard')).toHaveCount(1);
  await page.selectOption('select[aria-label="Show"]', 'Closed');
  await page.click('.empty-state button:has-text("Show all")');
  await expect(page.locator('.lcard')).toHaveCount(2);
});

test('S52 Own expense lines — add, name, count in NOI, remove, undo', async ({ page }) => {
  await loadSample(page);
  await page.click('button:has-text("+ Add expense")');
  const name = page.locator('input[aria-label="Expense name"]');
  await expect(name).toBeFocused();
  await name.fill('Security'); await name.press('Enter');
  await setField(page, 'input[aria-label="New expense amount"], input[aria-label="Security amount"]', '1200');
  await expect.poll(async () => (await kpis(page))['NOI']).toBe('$65,427');
  await page.reload({ waitUntil: 'load' });
  await expect(name).toHaveValue('Security');
  await page.click('.topbar__edit');
  await page.click('button[aria-label="Remove Security"]');
  await expect(name).toHaveCount(0);
  await expect.poll(async () => (await kpis(page))['NOI']).toBe('$66,627');
  await page.click('button[aria-label="Undo last change"]');
  await expect(name).toHaveValue('Security');
});

test('S53 Compare as CSV — the included deals, every column', async ({ page }) => {
  await loadSample(page);
  await page.click('#nav-properties');
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await page.click('#nav-compare');
  await page.locator('input[aria-label="Include New property in comparison"]').uncheck();
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Download CSV")')]);
  expect(file.suggestedFilename()).toMatch(/^property-comparison-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = readFileSync(await file.path(), 'utf8').trim().split('\r\n');
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^Property,Address,City,State,Stage,Verdict,Missed,Asking,Offer,Most you can pay,Loan to value,Loan 1 rate,CAP,DSCR/);
  expect(lines[1]).toMatch(/^715 Plumas[^,]*,,,,Screening,Below criteria,"CAP 5\.13%, needs 8\.00% · DSCR 0\.84, needs 1\.25",1350000,1300000,832800,0\.7269,0\.0619,0\.051/);
});

test('S54 On a phone — CAP and DSCR stay in view, and a card folds and stays folded', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadSample(page);
  await page.evaluate(() => window.scrollTo(0, 1500));
  await expect(page.locator('.kpi-group--headline')).toBeInViewport();
  const tax = page.locator('input[aria-label="Property taxes amount"]');
  await expect(tax).toBeVisible();
  const fold = page.locator('.dash-fold[aria-label="Expenses (yr), included in NOI section"]');
  await fold.click();
  await expect(tax).toBeHidden();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-group');
  await expect(tax).toBeHidden();
  await fold.click();
  await expect(tax).toBeVisible();
});

test('S35 Lock on entry — every fresh entry into an existing deal locks it; the creation window starts unlocked', async ({ page }) => {
  const offer = page.locator('input[aria-label="Offer price"]');
  // creating a new property (the "initial creation window") starts unlocked
  await page.goto('./', { waitUntil: 'load' });
  await page.click('.empty-state button:has-text("+ Add property")');
  await page.waitForSelector('.kpi-strip');
  await expect(offer).toBeEditable();
  // leave for the Properties list, then re-enter the SAME property — now locked,
  // even though nothing was explicitly toggled (a fresh entry, not the creation window)
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await page.click('.lcard__open');
  await page.waitForSelector('.kpi-strip');
  await expect(offer).not.toBeEditable();
  await expect(page.locator('.topbar__edit')).toHaveText('Edit');
  // unlock, edit, then Undo — an in-place refresh must NOT re-lock mid-session
  await page.click('.topbar__edit');
  await setField(page, 'input[aria-label="Offer price"]', '999999');
  await page.click('button[aria-label="Undo last change"]');
  await page.waitForTimeout(200);
  await expect(offer).toBeEditable();
  // a full reload IS a fresh entry — locks again
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('input[aria-label="Offer price"]')).not.toBeEditable();
});

// (S20 stale-sample auto-refresh removed: it exercised the LOCAL built-in-sample
//  migration, which the login gate retires — a signed-in account's sample is
//  authoritative and updates via normal upsert, not a boot-time local refresh.)

test('S21 undo/redo — a committed edit can be reverted and replayed; typing alone is not undoable', async ({ page }) => {
  await loadSample(page);
  const undoBtn = page.locator('button[aria-label="Undo last change"]');
  const redoBtn = page.locator('button[aria-label="Redo change"]');
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  // the house undo/redo icons (design.md §3): icon-only, with aria-label AND title
  await expect(undoBtn.locator('svg')).toHaveAttribute('data-icon-name', 'undo');
  await expect(redoBtn.locator('svg')).toHaveAttribute('data-icon-name', 'redo');
  await expect(undoBtn).toHaveAttribute('title', 'Undo last change');
  await expect(redoBtn).toHaveAttribute('title', 'Redo change');
  await expect(undoBtn).toHaveText('');
  await expect(redoBtn).toHaveText('');
  await expect(undoBtn).toBeDisabled();                 // nothing to undo/redo on initial load
  await expect(redoBtn).toBeDisabled();
  // typing without committing neither recomputes nor creates an undo step
  await offer.fill('300000');
  await page.waitForTimeout(150);
  expect((await kpis(page))['CAP']).toBe('5.13%');
  await expect(undoBtn).toBeDisabled();
  // committing (blur) recomputes and arms Undo (Redo stays empty)
  await offer.blur();
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('22.21%');
  await expect(undoBtn).toBeEnabled();
  await expect(redoBtn).toBeDisabled();
  // Undo restores the prior offer and KPIs, and arms Redo
  await undoBtn.click();
  await expect(page.locator('.deal-strip input[aria-label="Offer price"]')).toHaveValue('$1,300,000');
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('5.13%');
  await expect(page.locator('button[aria-label="Undo last change"]')).toBeDisabled();
  await expect(page.locator('button[aria-label="Redo change"]')).toBeEnabled();
  // Redo replays the committed edit
  await page.locator('button[aria-label="Redo change"]').click();
  await expect(page.locator('.deal-strip input[aria-label="Offer price"]')).toHaveValue('$300,000');
  await expect.poll(async () => (await kpis(page))['CAP']).toBe('22.21%');
});

test('DELETE — deleting happens from the Archive rows (archive first), confirmed in the house dialog', async ({ page }) => {
  const errors = watchErrors(page);
  // design.md §9: no native confirm(). A browser dialog here is a failure.
  let nativeAsked = false;
  page.on('dialog', (d) => { nativeAsked = true; d.dismiss(); });
  await loadSample(page);
  await openList(page);
  await page.waitForSelector('.lcard');
  // Cards no longer carry Delete — only Archive.
  await expect(page.locator('.lcard .lcard__del')).toHaveCount(0);
  // Archive the sample, then delete it from the Archive view (confirmed).
  await archiveCard(page, 'button[aria-label^="Archive 715 Plumas"]');
  await expect(page.locator('.lcard')).toHaveCount(0);
  await page.click('#nav-archive');
  await page.waitForSelector('.archive-table');
  const del = page.locator('.archive-del').first();
  await expect(del).toHaveAttribute('aria-label', /^Delete 715 Plumas.* permanently$/);
  await expect(del).toHaveAttribute('title', /^Delete 715 Plumas.* permanently$/);

  // §8: the shared dialog names the thing, says it cannot be undone, offers a
  // filled red "Delete permanently", and starts on Cancel so Enter never deletes.
  // §9: the button that asked is disabled while the question is open.
  await del.click();
  const dlg = page.locator('dialog.dialog[open]');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.dialog-title')).toHaveText(/^Delete 715 Plumas.* permanently\?$/);
  await expect(dlg).toContainText('This cannot be undone.');
  await expect(dlg.locator('.btn-delete')).toHaveText('Delete permanently');
  await expect(dlg.locator('button', { hasText: 'Cancel' })).toBeFocused();
  await expect(del).toBeDisabled();

  // Cancel keeps the deal, and puts focus back on the button that asked.
  await dlg.locator('button', { hasText: 'Cancel' }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
  await expect(page.locator('.archive-table tbody tr')).toHaveCount(1);
  await expect(del).toBeEnabled();
  await expect(del).toBeFocused();

  // Delete permanently destroys it, and the toast names it.
  await del.click();
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await expect(page.locator('.empty-state')).toContainText('No archived properties yet.');   // deleted → archive empty
  await expect(page.locator('.toast', { hasText: /715 Plumas.* deleted\./ })).toBeVisible();
  await openList(page);                 // a fresh load of the list
  await page.waitForSelector('.lcard, .empty-state');
  await expect(page.locator('#nav-archive')).toHaveCount(0);   // gone for good, not re-archived (Archived (N) hides at 0)
  expect(nativeAsked).toBe(false);
  expect(errors).toEqual([]);
});

// (S22 demo-seed removed here: the demo deals now seed per-account via the
//  first-sign-in reconcile (js/account.js) rather than a local boot seed. That
//  gap-seed + "a deleted deal stays gone" behaviour is covered by the Node unit
//  test tests/reconcile.test.mjs and the fresh-account seed check in auth.spec.js.)

test('S32 archive — archived deals leave Properties/Compare and show as compare-style rows; restore returns them', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);                                   // 715 Plumas (active)
  await openList(page);
  await page.click('.toolbar-add');    // a 2nd active deal
  await page.waitForSelector('.kpi-strip');
  await openList(page);
  await page.waitForSelector('.lcard');
  await expect(page.locator('.lcard')).toHaveCount(2);

  // Archive the "New property" card via its archive-box icon (top-right, §5):
  // the house confirmation asks "Archive New property?" with Cancel and Archive.
  // Cancel keeps it; Archive takes it out of the list, and the toast names it.
  const archiveBtn = page.locator('button[aria-label="Archive New property"]');
  await expect(archiveBtn).toHaveAttribute('title', 'Archive New property');
  await expect(page.locator('.lcard .card-actions button[aria-label="Archive New property"]')).toHaveCount(1);
  await archiveBtn.click();
  const ask = page.locator('dialog.dialog[open]');
  await expect(ask.locator('.dialog-title')).toHaveText('Archive New property?');
  await expect(ask).toContainText('You can restore it from Archived on the Properties page.');
  await ask.locator('button', { hasText: 'Cancel' }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
  await expect(page.locator('.lcard')).toHaveCount(2);
  await expect(archiveBtn).toBeFocused();
  await archiveCard(page, 'button[aria-label="Archive New property"]');
  await expect(page.locator('.toast', { hasText: 'New property archived.' })).toBeVisible();
  await expect(page.locator('.lcard')).toHaveCount(1);
  await expect(page.locator('.lcard__name')).toContainText('715 Plumas');
  await expect(page.locator('#nav-archive')).toHaveText('Archived (1)');   // header count updates

  // Archived deals are excluded from Compare (1 active left → the needs-2+ state).
  await page.click('#nav-compare');
  await expect(page.locator('.empty-state')).toContainText('Nothing to compare yet.');
  await expect(page.locator('.empty-state .btn-primary')).toHaveText('+ Add property');

  // Archive view: the action bar lives on the list, so return there, then open
  // Archive. The archived deal is a row in a compare-style rows table.
  await page.click('.link-action:has-text("← Properties")');
  await page.waitForSelector('.lcard');
  await page.click('#nav-archive');
  await page.waitForSelector('.archive-table');
  await expect(page.locator('.archive-table.compare-table--rows')).toBeVisible();
  await expect(page.locator('.archive-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.archive-name.row-open')).toContainText('New property');
  // §6: the row's actions sit in its last cell, Restore then Delete permanently.
  const actions = page.locator('.archive-table tbody tr td:last-child .row-actions');
  await expect(actions.locator('.archive-restore')).toBeVisible();
  await expect(actions.locator('.archive-del')).toBeVisible();

  // Restore (a house text button, never confirmed) → the row leaves the archive
  // (now empty), the toast names the deal, and it's active again on Properties.
  await expect(page.locator('.archive-table .archive-restore')).toHaveText('Restore');
  await page.click('.archive-table .archive-restore');
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
  await expect(page.locator('.empty-state')).toContainText('No archived properties yet.');
  await expect(page.locator('.toast', { hasText: 'New property restored.' })).toBeVisible();
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await expect(page.locator('.lcard')).toHaveCount(2);
  await expect(page.locator('#nav-archive')).toHaveCount(0);   // Archived (N) hides at 0 (§7)
  expect(errors).toEqual([]);
});

test('S32b archive persists across reload — an archived deal stays out of the list', async ({ page }) => {
  await loadSample(page);
  await openList(page);
  await page.waitForSelector('.lcard');
  await archiveCard(page, 'button[aria-label^="Archive 715 Plumas"]');
  await expect(page.locator('.lcard')).toHaveCount(0);       // only deal archived → empty list
  await page.reload({ waitUntil: 'load' });
  // Still archived after reload (auto-saved): the list is empty, the header Archive
  // entry keeps its count.
  await expect(page.locator('.lcard')).toHaveCount(0);
  await expect(page.locator('#nav-archive')).toHaveText('Archived (1)');
});

// NAV back-flow — the PROPERTY the kit's generic NAV scenario would prove, proved
// here instead. NAV skips in this repo because it requires a MULTI-LEVEL drill-in,
// and this app's hierarchy is one level deep with three branches (Compare,
// Archive, a property dashboard). test.md -> UI coverage gates is explicit that a
// gate is its PROPERTY and not the kit's scenario, and that "any new client-side
// navigation or back affordance requires a back-flow test" — and this app ships
// five such affordances. A skipped NAV left every one of them unexercised, so
// CLAUDE.md citing the NAV invariant as what keeps back-navigation unwindable was
// citing a test that never ran.
//
// ⚠️ FOUR "← Properties" BACK LINKS, NOT TWO — Compare and Archive each render
// their own from TWO independent branches, chosen by how much data exists
// (Codex, #116):
//   compare.js:103 — the `all.length < 2` "Nothing to compare yet." empty state
//   compare.js:251 — the populated comparison table
//   archive.js:18  — the `all.length === 0` empty state
//   archive.js:76  — the populated archive table
// An earlier version of this test opened Compare with two deals and Archive with
// none, so it only ever clicked the populated Compare and the empty Archive while claiming to
// cover every affordance — either other branch could regress green. The property
// counts below are therefore load-bearing: each step sets up the data state that
// selects the branch it means to click.
test('NAV back-flow — every drill-down returns to Properties and never revisits the page just left', async ({ page }) => {
  // BUDGET — derived, same convention as above. MEASURED on 7a5e3a9: desktop 5.1s
  // · mobile-chrome 4.9s · tablet 7.3s · iphone 11.0s. It PASSED everywhere, but
  // 11.0s against the inherited 30_000 default is only ~2.7x on the slowest engine,
  // and this scenario grew from three drill-downs to five when the four back-button
  // branches were covered. 90s is ~8x the slowest observed run.
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const backToList = async (gone) => {
    await page.click('.link-action:has-text("← Properties")');
    await page.waitForSelector('.lcard');
    await expect(page.locator(gone)).toHaveCount(0);   // strictly unwound
  };

  await loadSample(page);                                   // ONE deal: 715 Plumas
  await openList(page);
  await page.waitForSelector('.lcard');

  // (1) Compare with ONE deal → the "needs 2+" empty state's back button
  //     (compare.js:103).
  await page.click('#nav-compare');
  await expect(page.locator('.empty-state')).toContainText('Nothing to compare yet.');
  await backToList('.empty-state');

  // (2) Archive with NOTHING archived → the empty state's back button
  //     (archive.js:18). Archived (N) hides at 0 (design.md §7), so the empty
  //     page is reached by its address.
  await expect(page.locator('#nav-archive')).toHaveCount(0);
  await page.goto('./#/archive', { waitUntil: 'load' });
  await expect(page.locator('.empty-state')).toContainText('No archived properties yet.');
  await backToList('.empty-state');

  // A second deal, so Compare draws its table and Archive can hold a row.
  await page.click('.toolbar-add');
  await page.waitForSelector('.kpi-strip');
  await openList(page);
  await expect(page.locator('.lcard')).toHaveCount(2);

  // (3) Compare with TWO deals → the populated table's back button
  //     (compare.js:251).
  await page.click('#nav-compare');
  await page.waitForSelector('.compare-table');
  await backToList('.compare-table');

  // (4) Archive holding a row → the populated table's back button
  //     (archive.js:76).
  await archiveCard(page, 'button[aria-label="Archive New property"]');
  await expect(page.locator('.lcard')).toHaveCount(1);
  await page.click('#nav-archive');
  await page.waitForSelector('.archive-table');
  await backToList('.archive-table');

  // (5) A property dashboard → the static Properties nav. This branch returns via
  // the topbar link rather than a "← Properties" link, because the action
  // bar is deliberately absent from the dashboard.
  await page.click('.lcard__open >> nth=0');
  await page.waitForSelector('.kpi-strip');
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await expect(page.locator('.kpi-strip')).toHaveCount(0);
  await expect(page.locator('.lcard')).toHaveCount(1);

  expect(errors).toEqual([]);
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

// ── S55 Targets ───────────────────────────────────────────────────────────
// Boot signed in with prospects in the account, on the Targets page. The
// file-level beforeEach already installed an account without any; the routes
// registered last win, so this one replaces it.
async function openTargets(page, prospects = sampleProspects()) {
  const account = await installSignedIn(page, { prospects });
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#nav-targets');
  await expect(page.locator('h1')).toHaveText('Targets');
  await page.waitForSelector('.targets-table');   // the rows have come back from the account
  return account;
}
const targetNames = (page) => page.locator('.targets-table tbody .targets-listing strong').allTextContents();
const targetRow = (page, name) => page.locator('.targets-table tbody tr', { hasText: name });

test('S55 Targets — listings are scored, ranked by loan coverage, searchable and sortable, and link to every site they are on', async ({ page }) => {
  const errors = watchErrors(page);
  await openTargets(page);
  await expect(page.locator('.segmented [role="tab"]')).toHaveText(['New (4)', 'Kept (0)', 'Dismissed (1)', 'Added (0)']);
  // Best coverage first; the two with no cap rate last.
  expect((await targetNames(page)).slice(0, 2)).toEqual(['Corner Shops', '200 Low St']);
  const best = targetRow(page, 'Corner Shops');
  await expect(best).toContainText('100 High St');
  await expect(best.locator('td.cell--best')).toHaveText('1.76');      // 10% cap ÷ the 5.67% yearly cost of the standard loan
  await expect(best).toContainText('10.00%');
  await expect(best).toContainText('$1,000,000');
  await expect(best).toContainText('Jun 4');
  await expect(targetRow(page, '200 Low St').locator('td').nth(1)).toHaveText('1.06');
  await expect(targetRow(page, '200 Low St').locator('td.cell--best')).toHaveCount(0);
  await expect(targetRow(page, 'The Plaza').locator('td').nth(1)).toHaveText('—');
  // Most to pay: the seller's income (cap rate × price) at an 8% CAP.
  await expect(best.locator('td').nth(4)).toHaveText('$1,250,00025% above asking');
  await expect(targetRow(page, '200 Low St').locator('td').nth(4)).toHaveText('$1,125,00025% below asking');
  await expect(targetRow(page, 'The Plaza').locator('td').nth(4)).toHaveText('—');
  await expect(page.locator('.targets-table')).not.toContainText(/NaN|undefined|null|Infinity/);

  // A price cut and a return, from what the weekly load kept.
  const cut = targetRow(page, '200 Low St');
  await expect(cut.locator('.targets-cut')).toHaveText('Down $100,000 (6%) since Jun 4');
  await expect(cut.locator('.targets-back')).toHaveText('Back Aug 10, last seen Jun 11');
  await expect(page.locator('.targets-cut')).toHaveCount(1);

  // On two sites at two prices: both links, both prices.
  const two = targetRow(page, '300 Two Prices Rd');
  await expect(two.locator('.targets-links a')).toHaveText(['LoopNet ↗', 'Crexi ↗']);
  await expect(two.locator('.targets-links a').nth(1)).toHaveAttribute('href', 'https://www.crexi.com/properties/4');
  await expect(two.locator('.targets-links a').first()).toHaveAttribute('rel', /noopener/);
  await expect(two).toContainText('Crexi: $1,325,000');

  // Sort by price, blanks last; the header keeps the focus.
  await page.click('.targets-table th:has-text("Price") >> nth=0 >> .th-sort');
  const sorted = await targetNames(page);
  expect(sorted[sorted.length - 1]).toBe('The Plaza');
  await expect(page.locator('.targets-table th[aria-sort] .th-sort')).toBeFocused();

  // Search, no match, clear.
  const search = page.locator('input[aria-label="Search targets"]');
  await search.fill('roseville');
  expect(await targetNames(page)).toEqual(['300 Two Prices Rd']);
  await search.fill('zzz');
  await expect(page.locator('.empty-state')).toContainText('No listings match your search.');
  await page.click('.empty-state button:has-text("Clear search")');
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(4);
  await expect(search).toBeFocused();

  // A place of its own: marked in the top bar, no Back link.
  await expect(page.locator('#nav-targets')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.view-back')).toHaveCount(0);
  await page.click('#nav-properties');
  await expect(page.locator('.targets-table')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S55 Targets — the filters narrow every tab, say what they leave out, and are still set on the next visit', async ({ page }) => {
  const errors = watchErrors(page);
  await openTargets(page);
  const cap = page.getByLabel('Lowest cap rate %'), price = page.getByLabel('Highest price $');
  const count = page.locator('.targets-count'), clear = page.locator('.targets-clear');
  await expect(clear).toBeHidden();
  await expect(targetRow(page, 'Corner Shops')).toContainText(/\d+ weeks/);
  // Folded on a phone, always there on a wider screen.
  const fold = page.locator('.targets-fold');
  if (page.viewportSize().width <= 760) {
    await expect(cap).toBeHidden();
    await fold.click();
  } else await expect(fold).toBeHidden();

  await cap.fill('7');
  expect(await targetNames(page)).toEqual(['Corner Shops']);
  await expect(count).toHaveText('Showing 1 of 4. 2 left out for not stating a cap rate.');
  await cap.fill('');
  await price.fill('1,200,000');
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(2);
  await page.getByLabel('City', { exact: true }).selectOption('Roseville');
  expect(await targetNames(page)).toEqual(['300 Two Prices Rd']);
  await page.locator('[role="tab"]', { hasText: 'Dismissed' }).click();
  await expect(page.locator('.empty-state')).toContainText('No listings match your filters.');

  // The next visit: a fresh load, straight to the page.
  await page.goto('./#/targets', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await expect(price).toHaveValue('1,200,000');
  await expect(page.getByLabel('City', { exact: true })).toHaveValue('Roseville');
  expect(await targetNames(page)).toEqual(['300 Two Prices Rd']);
  await clear.click();
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(4);
  await expect(clear).toBeHidden();
  await expect(price).toHaveValue('');
  await page.getByLabel('Type', { exact: true }).selectOption('Retail');
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('S55 Targets — Keep, Dismiss and Restore move a listing, Add to my properties makes one deal, and all of it survives a reload', async ({ page }) => {
  const errors = watchErrors(page);
  const { rows, prospectRows } = await openTargets(page);
  const tab = (word) => page.locator('.segmented [role="tab"]', { hasText: word });

  await page.click('button[aria-label="Dismiss 200 Low St"]');
  await expect(page.locator('.toast', { hasText: '200 Low St dismissed.' })).toBeVisible();
  await expect(targetRow(page, '200 Low St')).toHaveCount(0);
  await expect(page.locator('.row-actions button:focus')).toHaveCount(1);   // focus is on a row, not lost
  await page.click('button[aria-label="Keep Corner Shops"]');
  await expect(tab('New')).toHaveText('New (2)');
  await expect(tab('Kept')).toHaveText('Kept (1)');
  expect(prospectRows.get('100-high-sacramento').status).toBe('kept');

  await tab('Dismissed').click();
  await page.click('button[aria-label="Restore 200 Low St"]');
  await expect(tab('New')).toHaveText('New (3)');

  await tab('Kept').click();
  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  await expect(page.locator('.toast', { hasText: 'Corner Shops added to your properties.' })).toBeVisible();
  await page.click('.papers-modal .dialog-footer button:text-is("Not now")');   // S87: its rent roll is asked for
  await expect(page.locator('[role="tabpanel"]:visible')).toContainText('Nothing kept yet.');
  await expect.poll(() => rows.size).toBe(1);
  const deal = rows.get('target-100-high-sacramento').data;
  expect(deal.name).toBe('Corner Shops');
  expect(deal.info).toMatchObject({ address: '100 High St', city: 'Sacramento', state: 'CA', askingPrice: 1000000, rentableSF: 5000, propertyType: 'Retail', yearBuilt: '1960', broker: 'A Broker' });
  expect(deal.offer.offerPrice).toBe(1000000);
  expect(prospectRows.get('100-high-sacramento')).toMatchObject({ status: 'added', property_id: 'target-100-high-sacramento' });

  // Straight from New, without keeping it first.
  await tab('New').click();
  await page.click('button[aria-label="Add to my properties: 200 Low St"]');
  await expect(page.locator('.toast', { hasText: '200 Low St added to your properties.' })).toBeVisible();
  await page.click('.papers-modal .dialog-footer button:text-is("Not now")');   // S87: its rent roll is asked for
  await expect(tab('New')).toHaveText('New (2)');
  await expect(tab('Kept')).toHaveText('Kept (0)');
  await expect.poll(() => rows.size).toBe(2);
  expect([...prospectRows.values()].filter((p) => p.status === 'added')).toHaveLength(2);

  // A fresh load reads it all back from the account.
  await page.goto('./#/targets', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await expect(tab('Added')).toHaveText('Added (2)');
  await tab('Added').click();
  await page.click('button[aria-label="Open Corner Shops"]');
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('.switcher__name')).toContainText('Corner Shops');
  expect(errors).toEqual([]);
});

test('S55 Targets — a refused change leaves the listing where it was, a failed load offers Try again, and an empty account says so', async ({ page }) => {
  const { rows, prospectRows } = await openTargets(page);
  let fail = true;
  await page.route('**/rest/v1/prospects**', (route) => (fail ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }) : route.fallback()));
  await page.click('button[aria-label="Keep Corner Shops"]');
  await expect(page.locator('.toast', { hasText: "Couldn't save that change to Corner Shops." })).toBeVisible();
  await expect(page.locator('button[aria-label="Keep Corner Shops"]')).toBeEnabled();
  await expect(page.locator('.segmented [role="tab"]').first()).toHaveText('New (4)');
  expect(prospectRows.get('100-high-sacramento').status).toBe('new');

  // The deal itself refused: no deal, and the listing is not marked as added.
  fail = false;
  let failDeal = true, letGo;
  const held = new Promise((r) => { letGo = r; });
  await page.route('**/rest/v1/properties**', async (route) => {
    if (!failDeal || route.request().method() !== 'POST') return route.fallback();
    await held;
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' });
  });
  await page.click('button[aria-label="Keep Corner Shops"]');
  await page.locator('[role="tab"]', { hasText: 'Kept' }).click();
  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  // Still saving: a redrawn row cannot be pressed again.
  await page.locator('[role="tab"]', { hasText: 'New' }).click();
  await page.locator('[role="tab"]', { hasText: 'Kept' }).click();
  await expect(page.locator('button[aria-label="Add to my properties: Corner Shops"]')).toBeDisabled();
  letGo();
  await expect(page.locator('.toast', { hasText: "Couldn't save that change" })).toBeVisible();
  await expect(page.locator('button[aria-label="Add to my properties: Corner Shops"]')).toBeEnabled();
  expect(prospectRows.get('100-high-sacramento').status).toBe('kept');
  expect(rows.size).toBe(0);
  failDeal = false;
  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  await expect(page.locator('[role="tab"]', { hasText: 'Added' })).toHaveText('Added (1)');
  await page.click('.papers-modal .dialog-footer button:text-is("Not now")');   // S87: its rent roll is asked for
  expect(rows.size).toBe(1);

  fail = true;
  await page.click('#nav-home');
  await expect(page.locator('#home-targets')).toContainText("Couldn't count your listings");
  await page.click('#nav-targets');
  await expect(page.locator('.empty-state')).toContainText("Couldn't load your targets.");
  fail = false;
  prospectRows.clear();
  await page.click('button:has-text("Try again")');
  await expect(page.locator('.empty-state')).toContainText('No targets yet.');
});

// ── S57 Home ──────────────────────────────────────────────────────────────
const place = (page) => page.locator('.topbar__nav [aria-current]');

test('S57 Home — a new account lands on Home with the ways to start and a card for each place', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('h1')).toHaveText('Home');
  await expect(page.locator('.topbar__nav a')).toHaveText(['Home', 'Analysis', 'Properties', 'Targets', 'Markets']);
  await expect(place(page)).toHaveText(['Home']);
  await expect(page.locator('.empty-state button')).toHaveText(['+ Add property', 'Import listing or rent roll', 'Load sample deal']);
  await expect(page.locator('.home-card .card-title')).toHaveText(['Analysis', 'Properties', 'Targets', 'Markets', 'Compare', 'Buying criteria']);
  await expect(page.locator('#home-properties')).toContainText('No deals yet');
  await expect(page.locator('#home-targets')).toContainText('No new listings');
  await expect(page.locator('#home-compare')).toContainText('Needs two deals');
  await expect(page.locator('.home-steps')).toHaveCount(0);
  // Analysis with no deals: its own page with the ways to start, not a dead end.
  await page.click('#nav-analysis');
  await expect(page.locator('h1')).toHaveText('Analysis');
  await expect(place(page)).toHaveText(['Analysis']);
  await page.click('.empty-state button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
  await expect(place(page)).toHaveText(['Analysis']);
  expect(errors).toEqual([]);
});

test('S57 Home — each card says what is there and opens it, the top bar marks the place, and next steps come soonest first', async ({ page }) => {
  const errors = watchErrors(page);
  const deal = (id, name, over = {}) => ({ ...sampleProperty(), id, name, ...over });
  await installSignedIn(page, { prospects: sampleProspects(), seed: [
    deal('a', 'Alpha', { track: { stage: 'Screening', next: 'Call the broker', nextDate: '2099-03-01' } }),
    deal('b', 'Bravo', { track: { stage: 'Screening', next: '', nextDate: '2020-01-15' } }),
    deal('c', 'Charlie', { track: { stage: 'Screening', next: 'Ask for rent roll', nextDate: '' } }),
    deal('d', 'Delta'),
    deal('z', 'Zulu', { archived: true, track: { stage: 'Passed', next: 'Never shown', nextDate: '2020-01-01' } }),
  ] });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('.empty-state')).toHaveCount(0);
  await expect(page.locator('#home-properties')).toContainText('4 deals, none meet your criteria');
  await expect(page.locator('#home-targets')).toContainText('4 new listings');      // the dismissed one is not counted
  await expect(page.locator('#home-markets')).toContainText('No markets yet');
  await expect(page.locator('#home-compare')).toContainText('4 deals side by side');
  await expect(page.locator('#home-criteria')).toContainText('At least CAP 8.00%, DSCR 1.25');
  await expect(page.locator('#home-archive')).toContainText('1 deal');

  // Next steps: soonest first, the late one said in words, no date last, no archived deal.
  await expect(page.locator('.home-steps tbody tr')).toHaveText([/Bravo.*Follow up.*Jan 15.*\(late\)/, /Alpha.*Call the broker.*Mar 1/, /Charlie.*Ask for rent roll.*—/]);
  await page.locator('.home-steps .row-open', { hasText: 'Alpha' }).click();
  await expect(page.locator('.switcher__name')).toContainText('Alpha');
  await expect(place(page)).toHaveText(['Analysis']);                                 // a deal's page is Analysis

  // Each card opens its place, and Home is one press away from everywhere.
  for (const [card, heading, here] of [
    ['#home-properties', 'Properties', 'Properties'], ['#home-targets', 'Targets', 'Targets'], ['#home-markets', 'Markets', 'Markets'],
    ['#home-compare', 'Compare', 'Properties'], ['#home-archive', 'Archive', 'Properties'],
  ]) {
    await page.click('#nav-home');
    await expect(page.locator('h1')).toHaveText('Home');
    await page.click(card);
    await expect(page.locator('h1')).toHaveText(heading);
    await expect(place(page)).toHaveText([here]);
    await expect(page.locator('.home-card')).toHaveCount(0);
  }
  await page.click('.topbar__brand');                                                // the logo goes Home too
  await expect(place(page)).toHaveText(['Home']);

  // Buying criteria opens over Home; saving updates the card.
  await page.click('#home-criteria');
  await page.locator('.criteria-modal').getByLabel('Minimum CAP %').fill('5');
  await page.locator('.criteria-modal').getByLabel('Minimum DSCR').fill('');
  await page.click('.criteria-modal .btn-primary');
  await expect(page.locator('#home-criteria')).toContainText('At least CAP 5.00%');
  await expect(page.locator('#home-properties')).toContainText('4 deals, 4 meet your criteria');
  expect(errors).toEqual([]);
});

test('S57 Analysis — opens the deal looked at last, from the top bar and from Home, and Back skips the hop', async ({ page }) => {
  const errors = watchErrors(page);
  const deal = (id, name) => ({ ...sampleProperty(), id, name });
  await installSignedIn(page, { seed: [deal('a', 'Alpha'), deal('b', 'Bravo'), deal('c', 'Charlie')] });
  const name = page.locator('.switcher__name');
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('#home-analysis')).toContainText('Alpha: CAP 5.13%, DSCR 0.84');   // none looked at yet: the first
  await page.click('#nav-analysis');
  await expect(name).toContainText('Alpha');

  await page.click('button[aria-label="Next property"]');
  await expect(name).toContainText('Bravo');
  await page.click('.topbar__edit');
  await page.click('#nav-analysis');                                                    // already there: the edit goes on
  await expect(page.locator('.topbar__edit')).toHaveText('Done');

  await page.click('#nav-targets');
  await expect(page.locator('h1')).toHaveText('Targets');
  await page.click('#nav-analysis');
  await expect(name).toContainText('Bravo');
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Targets');

  await page.goto('./', { waitUntil: 'load' });                                          // it outlasts a reload
  await page.click('#home-analysis');
  await expect(name).toContainText('Bravo');

  // Archived, it is not a deal to open: the first one again.
  await page.click('#nav-properties');
  await archiveCard(page, 'button[aria-label="Archive Bravo"]');
  await page.click('#nav-analysis');
  await expect(name).toContainText('Alpha');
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

test('S61 Owned, a loan with no years — the total after the loans says why it is missing', async ({ page }) => {
  const d = sampleProperty();
  await installSignedIn(page, { seed: [{ ...d, id: 'a', name: 'Alpha', track: { stage: 'Closed', next: '', nextDate: '' }, loans: d.loans.map((l) => ({ ...l, termYears: 0 })) }] });
  await page.goto('./#/owned', { waitUntil: 'load' });
  await expect(page.locator('.owned-totals dd').last()).toHaveText('—');
  await expect(page.locator('.owned-totals')).toContainText('A loan is missing its type or years.');
  await expect(page.locator('main')).not.toContainText('NaN');
});

test('S61 Owned — closed deals added together, loans and leases by year, and each against its plan', async ({ page }) => {
  test.setTimeout(90_000);   // about as long as S59: see S31's budget
  const errors = watchErrors(page);
  const deal = (id, name, over = {}) => ({ ...sampleProperty(), id, name, ...over });
  const { rows } = await installSignedIn(page, { seed: [
    deal('a', 'Alpha', { track: { stage: 'Closed', next: '', nextDate: '' }, escrow: { dates: { closing: '2026-06-01' } } }),
    deal('b', 'Bravo', { track: { stage: 'Closed', next: '', nextDate: '' } }),
    deal('c', 'Charlie'),
  ] });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('#home-owned')).toContainText('2 properties, equity $');
  await page.click('#home-owned');
  await expect(page.locator('h1')).toHaveText('Owned');
  await expect(place(page)).toHaveText(['Properties']);
  const totals = page.locator('.owned-totals dd');
  await expect(totals.first()).toHaveText('$2,600,000');                                // what was paid, until a value is typed in
  await expect(totals.last()).toHaveText('0.84');                                       // two of the same deal: its own DSCR
  const props = page.locator('.owned-table').nth(0);
  await expect(props.locator('tbody tr')).toHaveText([/Alpha.*Jun 1.*as planned/, /Bravo.*—.*as planned/]);
  await expect(page.locator('main')).toContainText('2 properties have no actual rent and expenses yet');
  await expect(page.locator('main')).toContainText('1 loan is not shown');              // Bravo has no date
  await expect(page.locator('.owned-table', { hasText: 'Balance owed then' })).toContainText('2036Alpha, Loan 1$725,708');
  await expect(page.locator('.rollover-table tbody tr').first()).toContainText('perfection (Alpha), perfection (Alpha), perfection (Bravo), perfection (Bravo)');

  // Actual figures: both or neither, and they replace the plan in the totals.
  await page.click('button[aria-label="Update Bravo"]');
  const box = page.locator('.owned-modal');
  await box.getByLabel('Bought on').fill('2025-01-15');
  await box.getByLabel('Worth today $').fill('1,500,000');
  await box.getByLabel('Rent collected $').fill('100000');
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('Enter both the rent and the expenses');
  await box.getByLabel('Expenses paid $').fill('20000');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  await expect(totals.first()).toHaveText('$2,800,000');
  await expect(totals.last()).toHaveText('0.96');                                       // (62,127 + 80,000) over two years of payments
  await expect(page.locator('.owned-table', { hasText: 'Rent collected' }).locator('tbody tr')).toHaveText([/Bravo.*\$100,000planned \$85,500.*\$20,000planned \$23,373.*\$80,000planned \$62,127.*1\.08planned 0\.84/]);

  // Changed on another device while the box is open here: refused, and the newer one kept.
  await expect.poll(() => rows.get('b').data.owned?.rent).toBe(100000);
  await page.click('button[aria-label="Update Bravo"]');
  await box.getByLabel('Rent collected $').fill('1');
  const row = rows.get('b');
  rows.set('b', { ...row, data: { ...row.data, updatedAt: 'v9', owned: { ...row.data.owned, valueToday: 1600000 } } });
  const fetched = page.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await fetched;
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('changed on another device');
  await box.locator('button:has-text("Cancel")').click();
  await expect(totals.first()).toHaveText('$2,900,000');
  expect(rows.get('b').data.owned).toMatchObject({ rent: 100000, valueToday: 1600000 });

  // Kept with the account, and the deal's own page has not moved.
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await expect(totals.first()).toHaveText('$2,900,000');
  await props.locator('.row-open', { hasText: 'Bravo' }).click();
  await expect(page.locator('.kpi-strip')).toContainText('5.13%');
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Owned');
  await page.click('.view-back');
  await expect(page.locator('#nav-owned')).toHaveText('Owned (2)');

  // Archived, it is no longer owned; with none left the page says how one gets here.
  await archiveCard(page, 'button[aria-label="Archive Alpha"]');
  await expect(page.locator('#nav-owned')).toHaveText('Owned (1)');
  await archiveCard(page, 'button[aria-label="Archive Bravo"]');
  await expect(page.locator('#nav-owned')).toHaveCount(0);
  await page.goto('./#/owned', { waitUntil: 'load' });
  await expect(page.locator('main')).toContainText('Nothing owned yet.');
  expect(errors).toEqual([]);
});

test('S62 Calendar file — the open dates on Home, and the leases and loans of an owned property', async ({ page }) => {
  const errors = watchErrors(page);
  const deal = (id, name, over = {}) => ({ ...sampleProperty(), id, name, ...over });
  await installSignedIn(page, { seed: [
    deal('a', 'Alpha, LLC', { track: { stage: 'Screening', next: 'Call the broker', nextDate: '2099-03-01' } }),
    deal('b', 'Bravo', { track: { stage: 'Closed', next: '', nextDate: '' }, escrow: { dates: { closing: '2026-06-01' } } }),
    deal('z', 'Zulu', { archived: true, track: { stage: 'Screening', next: 'Never', nextDate: '2099-01-01' } }),
  ] });
  const file = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Add to calendar")')]);
    expect(d.suggestedFilename()).toMatch(/^property-dates-\d{4}-\d{2}-\d{2}\.ics$/);
    return readFileSync(await d.path(), 'utf8').replace(/\r\n /g, '');
  };
  await page.goto('./', { waitUntil: 'load' });
  const home = await file();
  expect(home).toContain('DTSTART;VALUE=DATE:20990301\r\nSUMMARY:Call the broker (Alpha\\, LLC)\r\n');
  expect(home).toContain('DTSTART;VALUE=DATE:20360601\r\nSUMMARY:Loan 1 comes due (Bravo)\r\n');
  expect(home).not.toContain('Never');
  await page.click('#home-owned');
  const owned = await file();
  expect(owned).toContain('Loan 1 comes due (Bravo)');
  expect(owned).not.toContain('Alpha');
  expect(errors).toEqual([]);
});

test('S62 Calendar file, no next step on any deal — Home still offers the dates of what you own', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'b', name: 'Bravo', track: { stage: 'Closed', next: '', nextDate: '' }, escrow: { dates: { closing: '2026-06-01' } } }] });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('h2', { hasText: 'Dates ahead' })).toBeVisible();
  await expect(page.locator('.home-steps')).toHaveCount(0);
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Add to calendar")')]);
  expect(readFileSync(await d.path(), 'utf8').replace(/\r\n /g, '')).toContain('Loan 1 comes due (Bravo)');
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
  await expect(box.locator('.log-list li')).toHaveText(['Nov 2, Offer $1,150,000']);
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
  await expect(box.locator('.log-entry')).toHaveText(['Nov 5, CallBroker says no', 'Nov 2, Offer $1,150,000', 'Rent roll ↗']);
  await expect(box.locator('.log-entry a')).toHaveAttribute('href', 'https://example.com/roll.pdf');
  await box.locator('button[aria-label="Remove call of Nov 5"]').click();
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

test('S73 Deal report — a page from the deal to print, holding only what is ticked', async ({ page }) => {
  const errors = watchErrors(page);
  const deal = { ...sampleProperty(), id: 'a', name: 'Alpha', media: { photos: ['https://photos.test/gone.jpg'] } };
  await page.route('https://photos.test/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3"/></svg>' }));
  await installSignedIn(page, { seed: [deal] });
  await page.goto('./#/analysis', { waitUntil: 'load' });
  const sheet = page.locator('.report'), open = page.locator('button:text-is("Report")');
  const pick = (label) => page.locator('.report-controls').getByLabel(label, { exact: true });

  // Leaving the field for the button commits the edit, and the report has it.
  await page.click('button:has-text("Edit")');
  await page.fill('input[aria-label="Offer price"]', '1200000');
  await open.click();
  await expect(page).toHaveURL(/#\/report\/a$/);
  await expect(sheet.locator('h1')).toHaveText('Alpha');
  await expect(sheet.locator('.report-section--purchase')).toContainText('$1,200,000');
  await expect(sheet.locator('.report-photo')).toBeVisible();
  await expect(page.locator('#nav-analysis')).toHaveAttribute('aria-current', 'page');
  await expect(sheet).toContainText('smoke shop');
  await expect(sheet).not.toContainText(/criteria|Deal checks/);

  // Ticks add and take away, and a redraw from outside (another device) keeps them.
  await pick('Tenant names').uncheck();
  await pick('Photo').uncheck();
  await pick('Deal checks').check();
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await expect(sheet).not.toContainText('smoke shop');
  await expect(sheet).toContainText('Tenant 1');
  await expect(sheet.locator('.report-photo')).toHaveCount(0);
  await expect(sheet.locator('h2', { hasText: 'Deal checks' })).toBeVisible();
  await expect(pick('Tenant names')).not.toBeChecked();

  // On paper there is the report and nothing else, and the file takes the deal's name.
  await page.evaluate(() => { window.print = () => { window.printed = document.title; }; });
  await page.click('button:has-text("Print or save as PDF")');
  expect(await page.evaluate(() => window.printed)).toBe('Alpha - Deal report');
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page).toHaveTitle('Property Analytics');
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toBeVisible();
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('.report-controls')).toBeHidden();
  await page.emulateMedia({ media: null });

  // Back is the deal, and the next report starts over: names in, my own view out.
  await page.click('.view-back');
  await expect(page).toHaveURL(/#\/p\/a$/);
  await open.click();
  await expect(pick('Tenant names')).toBeChecked();
  await expect(pick('Deal checks')).not.toBeChecked();
  await expect(sheet).toContainText('smoke shop');

  // Signing out ends it too: whoever signs in next, on the same page, starts over.
  await page.route('**/auth/v1/token**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    access_token: 'a', refresh_token: 'b', token_type: 'bearer', expires_in: 31536000, expires_at: Math.floor(Date.now() / 1000) + 31536000,
    user: { id: TEST_UID, email: 'tester@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  }) }));
  await pick('Deal checks').check();
  await menu(page, '#topbar-account button:has-text("Sign out")');
  await expect(page.locator('body.is-gated')).toHaveCount(1);
  await page.locator('.authgate').getByLabel('Email').fill('tester@example.com');
  await page.locator('.authgate').getByLabel('Password').fill('correct horse battery');
  await page.locator('.authgate .btn-primary').click();
  await expect(sheet).toBeVisible();
  await expect(pick('Deal checks')).not.toBeChecked();

  // A phone reads it without the page sliding sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('S73 Report link — made from the report, opened by someone with no account, and dead once switched off', async ({ page, browser }) => {
  const errors = watchErrors(page);
  const { shares } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }] });
  const box = page.locator('.share-modal'), open = page.locator('button:text-is("Share a link")');
  await page.goto('./#/report/a', { waitUntil: 'load' });
  await page.locator('.report-controls').getByLabel('Tenant names').uncheck();
  await open.click();
  await expect(box).toContainText('No links yet.');
  await expect(box).not.toContainText('Your own view is ticked');
  await box.locator('.btn-primary').click();
  const field = box.locator('.share-row .input');
  await expect(field).toHaveValue(/#\/shared\/[0-9a-f-]{36}$/);
  await expect(box).toContainText(/works until/);
  const address = await field.inputValue();
  // What left is the page, not the deal: no names, no verdict, nothing unticked.
  expect(JSON.stringify([...shares.values()][0].report)).not.toMatch(/smoke shop|criteria|marketId|assumptions/);
  await box.locator('button:has-text("Done")').click();
  await expect(box).toHaveCount(0);

  // A visitor: another browser, no session.
  const visit = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guest = await visit.newPage(), guestErrors = watchErrors(guest);
  await installShares(guest, shares);
  await guest.goto(address, { waitUntil: 'load' });
  await expect(guest.locator('.report h1')).toHaveText('Alpha');
  await expect(guest.locator('.report')).toContainText('Tenant 1');
  await expect(guest.locator('.authgate')).toHaveCount(0);
  for (const part of ['.topbar__nav', '.topbar__menu', '.report-pick']) await expect(guest.locator(part).filter({ visible: true })).toHaveCount(0);
  expect(await guest.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await guest.click('.topbar__brand');                             // the rest of the app stays behind the sign-in
  await expect(guest.locator('.authgate__title')).toBeVisible();

  // The person's own view is named before it goes; the first link is still listed, and switches off.
  await page.locator('.report-controls').getByLabel('Deal checks').check();
  await open.click();
  await expect(box).toContainText('Your own view is ticked, so it will be in the link: Deal checks.');
  await box.locator('button:has-text("Switch off")').click();
  await expect(box).toContainText('No links yet.');
  await guest.goto(address, { waitUntil: 'load' });
  await expect(guest.locator('#view')).toContainText('This link no longer works.');
  await guest.goto(address.replace(/shared\/.*/, 'shared/nonsense'));
  await expect(guest.locator('#view')).toContainText('This link no longer works.');

  // Nothing pretends: a switch-off that failed says the link still works.
  await box.locator('.btn-primary').click();
  await expect(field).toHaveCount(1);
  await page.route('**/rest/v1/shared_reports**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' }));
  await box.locator('button:has-text("Switch off")').click();
  await expect(page.locator('.toast.err')).toContainText('the link still works');
  await expect(field).toHaveCount(1);
  await visit.close();
  expect(guestErrors).toEqual([]);
  expect(errors.filter((e) => !/500/.test(e))).toEqual([]);
});
