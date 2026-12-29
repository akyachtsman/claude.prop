// lists.spec.js — Properties, Compare and Archive, and the ways back from them.

import { test, expect } from './_site.js';
import { readFileSync } from 'fs';
import { installSignedIn } from './_supabase-mock.js';
import { onLaptop, watchErrors, archiveCard, openList, loadSample, setField } from './_steps.js';

onLaptop();
// Signed in against a stubbed Supabase, on an empty account: "Load sample deal" and
// "+ Add property" are the ways to start.
test.beforeEach(async ({ page }) => { await installSignedIn(page); });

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
  // BUDGET — derived, same convention as DISMISS (dialogs.spec.js). MEASURED on 7a5e3a9: desktop 5.1s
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
