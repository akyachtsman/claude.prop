// report.spec.js — the deal report and its link.

import { test, expect } from './_site.js';
import { installSignedIn, installShares, TEST_UID } from './_supabase-mock.js';
import { onLaptop, watchErrors, menu } from './_steps.js';
import { sampleProperty } from '../../../../js/sample.js';

onLaptop();
// Signed in against a stubbed Supabase, on an empty account: "Load sample deal" and
// "+ Add property" are the ways to start.
test.beforeEach(async ({ page }) => { await installSignedIn(page); });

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
  await expect.poll(() => page.evaluate(() => window.printed)).toBe('Alpha - Deal report');   // once the newest figures are read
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
  await expect(box.locator('.share-links .inline-msg.err')).toContainText('the link still works');
  await expect(field).toHaveCount(1);
  expect(guestErrors).toEqual([]);   // before the close: Playwright pictures a closing page, with a style of its own that the page refuses in WebKit
  await visit.close();
  expect(errors.filter((e) => !/500/.test(e))).toEqual([]);
});
