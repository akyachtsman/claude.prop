// dashboard.spec.js — the deal's own page: its figures, its cells, and reading and editing them.

import { test, expect } from './_site.js';
import { installSignedIn } from './_supabase-mock.js';
import { onLaptop, watchErrors, kpis, openList, loadSample, setField } from './_steps.js';
import { sampleProperty } from '../../../../js/sample.js';

onLaptop();
// Signed in against a stubbed Supabase, on an empty account: "Load sample deal" and
// "+ Add property" are the ways to start.
test.beforeEach(async ({ page }) => { await installSignedIn(page); });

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

// A deal with `n` rent-paying tenants, $1,000 a month and 500 SF each.
const withTenants = (n) => ({ ...sampleProperty(), id: 'a', name: 'Alpha',
  tenants: Array.from({ length: n }, (_, i) => ({ name: `Suite ${i + 1}`, sf: 500, monthlyIncome: 1000, leaseExpires: '2030-01-31', leaseOptions: '' })) });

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
  await page.addInitScript(() => { window.resizeErrors = []; addEventListener('error', (e) => window.resizeErrors.push(e.message)); });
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
  // Re-fitting on a resize raises no ResizeObserver error (Chromium reports it only on window).
  test.info().annotations.push({ type: 'viewport-override', description: 'widths 1024 and 1440' });
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50))); }));
  }
  expect(await page.evaluate(() => window.resizeErrors)).toEqual([]);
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
  // inside the deal's page, never in the app's top bar (design.md §19)
  await expect(page.locator('.deal-strip .history-btn')).toHaveCount(2);
  await expect(page.locator('.topbar').getByRole('button', { name: /^(Undo|Redo)/ })).toHaveCount(0);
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
