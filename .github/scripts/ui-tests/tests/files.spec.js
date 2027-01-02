// files.spec.js — S82: files kept with a deal (js/dealfiles.js, js/filestore.js), at
// each project's own size, against a stand-in for the private storage.

import { test, expect } from './_site.js';
import { TEST_UID, installSignedIn } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

// Long scenarios: a slow WebKit runner takes ten times what Chromium does.
test.describe.configure({ timeout: 90_000 });

const PDF = { name: 'Offering memorandum.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 invented') };
const SHEET = { name: 'Rent roll.xlsx', mimeType: 'application/zip', buffer: Buffer.from([0x50, 0x4b, 3, 4, 0, 0]) };
const PNG = { name: 'front.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAYAAABe3VzdAAAAW0lEQVR4AezSwQkAIAwEQUlt9mRPNqkVBAL7CWQFX3oQJhf7ntf5xmp+HJAuSEEFqQDN20EFqQDN20EFqQDN20EFqQDN20EFqQDNT+kgdcrzCuY2tRcFa075rw8AAP//3G72ygAAAAZJREFUAwC26F/d7MsUwgAAAABJRU5ErkJggg==', 'base64') };

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 400/.test(m.text())) errors.push('console: ' + m.text()); });
  return errors;
}
async function openDeal(page, over = {}) {
  const stub = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', ...over }] });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  return { ...stub, deal: () => stub.rows.get('a').data };
}
const X = (box) => box.locator('.log-remove, .gallery__del');
const fits = async (page, box) => {
  expect(await box.evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
};

test('S82 Deal log files — chosen files are sent on Save, open from the log, and deleting asks first', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  const { files, deal } = await openDeal(page);
  const log = page.locator('.escrow-btn', { hasText: 'Log' }), box = page.locator('.log-modal'), save = box.locator('.dialog-footer .btn-primary');
  const figures = () => page.locator('.kpi__value').allTextContents();
  const before = await figures();

  // A file that was refused leaves nothing to lose, so Escape closes.
  await log.click();
  await box.locator('input[type=file]').setInputFiles({ name: 'menu.docx', mimeType: 'text/plain', buffer: Buffer.from('not a Word file') });
  await expect(box.getByRole('alert')).toContainText('menu.docx is not');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);

  await log.click();
  await box.locator('input[type=file]').setInputFiles([PDF, SHEET, { name: 'menu.docx', mimeType: 'text/plain', buffer: Buffer.from('not a Word file') }]);
  await expect(box.locator('.upload-list li')).toHaveCount(2);
  await expect(box.getByRole('alert')).toHaveText('menu.docx is not a PDF, Excel, Word or CSV file, or a photo.');
  await fits(page, box);
  // Cancel sends nothing.
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  expect(files.stored.size).toBe(0);

  await log.click();
  await box.locator('input[type=file]').setInputFiles([PDF, SHEET]);
  await box.locator('button[aria-label="Remove Rent roll.xlsx"]').click();
  await box.locator('input[type=file]').setInputFiles(SHEET);
  // A failed upload keeps the dialog, what was chosen, and nothing half done.
  files.fail = 'send';
  await save.click();
  await expect(box.getByRole('alert')).toContainText('could not be uploaded');
  files.fail = 'full';
  await save.click();
  await expect(box.getByRole('alert')).toContainText('5 GB for files is full');
  expect(deal().log).toBeUndefined();
  files.fail = null;
  await save.click();
  await expect(box).toHaveCount(0);
  await expect(log).toHaveText('Log (2)');
  await expect.poll(() => (deal().log || { files: [] }).files.map((f) => f.name)).toEqual([PDF.name, SHEET.name]);
  expect([...files.stored.keys()].every((k) => k.startsWith(`${TEST_UID}/a/`))).toBe(true);
  expect([...files.stored.values()]).toEqual(['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
  expect(await figures()).toEqual(before);

  // Each opens at an address made for it: the PDF in a tab, the workbook saved under its own name.
  // The addresses arriving do not take the keyboard's place.
  let answer;
  const slow = (url) => url.pathname.endsWith('sign/deal-files');
  await page.route(slow, async (route) => { await new Promise((done) => { answer = done; }); return route.fallback(); });
  await log.click();
  await box.locator(`button[aria-label="Remove ${SHEET.name}"]`).focus();
  await expect.poll(() => !!answer).toBe(true);
  await expect(box.getByRole('link', { name: `Download ${SHEET.name}` })).toHaveCount(0);
  await page.unroute(slow);
  answer();
  await expect(box.getByRole('link', { name: `${PDF.name}, opens in a new tab` })).toHaveAttribute('href', /\/object\/sign\/deal-files\/.+\.pdf\?token=t\d+$/);
  await expect(box.getByRole('link', { name: `Download ${SHEET.name}` })).toHaveAttribute('href', /&download=Rent%20roll\.xlsx$/);
  await expect(box.locator(`button[aria-label="Remove ${SHEET.name}"]`)).toBeFocused();
  await fits(page, box);

  // Its \u00d7 asks at once. Cancel keeps it; Delete takes it off, and Save deletes it for good without asking again.
  const off = box.locator(`button[aria-label="Remove ${PDF.name}"]`), ask = page.locator('dialog.dialog[open]').last();
  await off.click();
  await expect(ask).toContainText(`Delete ${PDF.name}?`);
  await expect(ask).toContainText('Are you sure you want to delete it?');
  await fits(page, ask);
  await ask.locator('button:has-text("Cancel")').click();
  await expect(off).toBeFocused();
  await expect(box.locator('.log-file')).toHaveCount(2);
  await off.click();
  await ask.locator('.btn-delete').click();
  await expect(box.locator('.log-file')).toHaveCount(1);
  await expect(box.locator(`button[aria-label="Remove ${SHEET.name}"]`)).toBeFocused();
  expect(files.stored.size).toBe(2);   // not before Save
  await save.click();
  await expect(box).toHaveCount(0);
  await expect(log).toHaveText('Log (1)');
  await expect.poll(() => files.stored.size).toBe(1);
  // Undo does not bring back the name of a file that is gone.
  await page.locator('button[aria-label="Undo last change"]').click();
  await expect(page.locator('.toast', { hasText: "A deleted file can't be brought back." })).toBeVisible();
  await expect(log).toHaveText('Log (1)');
  await page.locator('button[aria-label="Undo last change"]').click();   // the change before it
  await expect(log).toHaveText('Log');
  expect(errors).toEqual([]);
});

test('S82 Photos — uploaded photos sit beside links, show on the card and the report, and stay off a shared link', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  const { files, deal, shares } = await openDeal(page);
  const button = page.locator('.photos-btn', { hasText: 'Photos' }), box = page.locator('.gallery-modal'), save = box.locator('.dialog-footer .btn-primary');
  await button.click();
  await box.locator('input[type=file]').setInputFiles([PDF, PNG]);
  await expect(box.getByRole('alert')).toHaveText(`${PDF.name} is not a JPG, PNG or WebP photo.`);
  await expect(box.locator('.upload-list img')).toHaveCount(1);
  await fits(page, box);
  await save.click();
  await expect(button).toHaveText('Photos (1)');
  await expect.poll(() => (deal().media || { photos: [] }).photos.length).toBe(1);
  expect(deal().media.photos[0]).toMatch(new RegExp(`^file:${TEST_UID}/a/.+\\.jpg$`));
  expect([...files.stored.values()]).toEqual(['image/jpeg']);   // redrawn, so it carries no place or camera
  await button.click();
  await expect(box.locator('.gallery__img')).toHaveAttribute('src', /object\/sign\/deal-files/);
  await box.locator('.gallery__open').click();
  await expect(page.locator('.lightbox__img')).toHaveAttribute('src', /object\/sign\/deal-files/);
  await page.keyboard.press('Escape');
  await box.locator('button:has-text("Cancel")').click();

  await page.goto('./#/properties');
  await expect(page.locator('.lcard__photo')).toHaveAttribute('src', /object\/sign\/deal-files/);
  // Printed at once, the report still has the photo on it.
  await page.goto('./#/report/a');
  let letGo;
  await page.route('**/storage/v1/object/sign/**', async (route) => { await new Promise((done) => { letGo = done; }); return route.fallback(); });
  await page.reload();   // its address is not known yet
  await expect(page.locator('.report-photo')).toBeAttached();
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('.report-photo').naturalWidth; }; });
  await page.locator('button:has-text("Print or save as PDF")').click();
  expect(await page.evaluate(() => window.printed)).toBeUndefined();
  await expect.poll(() => { if (letGo) letGo(); return page.evaluate(() => window.printed || 0); }).toBeGreaterThan(0);
  await page.unroute('**/storage/v1/object/sign/**');
  await expect(page.locator('.report-photo')).toHaveAttribute('src', /object\/sign\/deal-files/);
  await page.locator('button:has-text("Share a link")').click();
  await expect(page.locator('.share-modal')).toContainText('the link leaves it out');
  await page.locator('.share-modal .btn-primary').click();
  await expect.poll(() => shares.size).toBe(1);
  expect(JSON.stringify([...shares.values()][0].report)).not.toContain(TEST_UID);

  // The \u00d7 on an uploaded photo asks at once; the one on a link does not, since a link can be added again.
  await page.locator('.share-modal button[aria-label="Close"]').click();
  await page.goto('./#/p/a');
  await button.click();
  await page.route('https://photos.example/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG.buffer }));   // no real site is asked
  await box.locator('textarea').fill('https://photos.example/a.jpg');
  await box.locator('button:text-is("Add photos")').click();
  await box.locator('button[aria-label="Remove photo 2"]').click();
  await expect(box.locator('.gallery__img')).toHaveCount(1);
  const ask = page.locator('dialog.dialog[open]').last(), off = box.locator('button[aria-label="Remove photo 1"]');
  await off.click();
  await expect(ask).toContainText('Are you sure you want to delete it?');
  await ask.locator('button:has-text("Cancel")').click();
  await expect(box.locator('.gallery__img')).toHaveCount(1);
  await off.click();
  await ask.locator('.btn-delete').click();
  await expect(box.locator('.gallery__img')).toHaveCount(0);
  await expect(box.locator('button:text-is("Choose file")')).toBeFocused();   // not a text box: a phone would open its keyboard
  await save.click();
  await expect(box).toHaveCount(0);
  await expect.poll(() => files.stored.size).toBe(0);
  expect(errors).toEqual([]);
});

test('S82 Deleting a deal permanently deletes its files, and a file that is gone says so', async ({ page }) => {
  const errors = watchErrors(page);
  const under = (id) => `${TEST_UID}/${id}/11111111-1111-4111-8111-111111111111.pdf`, path = under('a'), lost = path.replace('1111.pdf', '2222.pdf');
  const file = (at, name) => ({ path: at, name, size: 1000, on: '2026-12-28' });
  const { files, rows } = await openDeal(page, { log: { notes: [], links: [], files: [file(path, 'Lease.pdf'), file(lost, 'Lost.pdf')] } });
  files.stored.set(path, 'application/pdf');
  files.stored.set(under('b'), 'application/pdf');   // another deal's
  await page.locator('.escrow-btn', { hasText: 'Log (2)' }).click();
  await expect(page.locator('.log-modal')).toContainText('Lost.pdf: this file is no longer in your account.');
  await page.locator('.log-modal button:has-text("Cancel")').click();
  // Offline the log only opens to look at, also once its files' addresses are known.
  // Said to the page only: a browser that is really offline does not reach the stand-in either.
  const connected = (on) => page.evaluate((is) => { Object.defineProperty(navigator, 'onLine', { get: () => is, configurable: true }); window.dispatchEvent(new Event(is ? 'online' : 'offline')); }, on);
  await connected(false);
  await page.locator('.escrow-btn', { hasText: 'Log (2)' }).click();
  await expect(page.locator('.log-modal a', { hasText: 'Lease.pdf' })).toBeVisible();
  await expect(page.locator('.log-modal .log-remove:enabled')).toHaveCount(0);
  await page.locator('.log-modal button:has-text("Cancel")').click();
  await connected(true);

  await page.goto('./#/properties');
  await page.locator('button[aria-label^="Archive "]').click();
  await page.locator('dialog.dialog[open] .btn-danger').click();
  await page.locator('#nav-archive').click();
  files.fail = 'remove';
  await page.locator('.archive-del').click();
  await expect(page.locator('dialog.dialog[open]')).toContainText('Its files and photos are deleted too.');
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await expect(page.locator('.compare-actions-col .inline-msg.err')).toContainText('so it is still here');
  expect(rows.size).toBe(1);
  files.fail = null;
  await page.locator('.archive-del').click();
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await expect.poll(() => rows.size).toBe(0);
  expect([...files.stored.keys()]).toEqual([under('b')]);
  expect(errors).toEqual([]);
});

test('S82 Import — the document read stays with its deal, or not when unticked', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  const { files, rows, deal } = await openDeal(page);
  const roll = { name: 'roll.csv', mimeType: 'text/csv', buffer: Buffer.from('Tenant,SF,Monthly Rent\nInvented Cafe,1200,2400\nInvented Books,900,1800\nTotal,2100,4200\n') };
  const review = page.locator('.review-modal'), save = review.locator('.dialog-footer .btn-primary'), keep = review.getByLabel('Keep roll.csv with this property, private to your account');
  const read = async () => {
    await page.goto('./#/properties');
    await page.locator('.toolbar button', { hasText: 'Import' }).first().click();
    await page.locator('.import-modal input[type=file]').setInputFiles(roll);
    await expect(keep).toBeChecked();
  };
  await read();
  expect(files.stored.size).toBe(0);   // reading it sends nothing
  await fits(page, review);
  files.fail = 'send';
  await save.click();
  await expect(review.getByRole('alert')).toContainText('could not be kept');
  expect(rows.size).toBe(1);
  files.fail = null;
  await save.click();
  await expect.poll(() => rows.size).toBe(2);
  const made = [...rows.values()].find((r) => r.id !== 'a').data;
  expect(made.log.files.map((f) => f.name)).toEqual(['roll.csv']);
  expect(made.log.files[0].path).toContain(`${TEST_UID}/${made.id}/`);
  expect([...files.stored.keys()]).toEqual([made.log.files[0].path]);

  // Text with no .csv on its name can be read but not kept, so keeping it is not offered.
  await expect.poll(() => page.url()).toContain(`#/p/${made.id}`);   // the app opens the new deal by itself first
  await page.goto('./#/properties');
  await page.locator('.toolbar button', { hasText: 'Import' }).first().click();
  await page.locator('.import-modal input[type=file]').setInputFiles({ ...roll, name: 'roll' });
  await expect(review).toBeVisible();
  await expect(review.getByLabel(/^Keep roll/)).toHaveCount(0);
  await review.locator('button:has-text("Cancel")').click();
  await expect(review).toHaveCount(0);

  await read();
  await review.getByLabel('Put it in').selectOption('a');
  await keep.uncheck();
  await save.click();
  await expect(review).toHaveCount(0);
  await expect.poll(() => deal().tenants.some((t) => t.name === 'Invented Cafe')).toBe(true);
  expect(deal().log).toBeUndefined();
  expect(files.stored.size).toBe(1);
  expect(errors).toEqual([]);
});

test('S82 A file is deleted only once the deal without it is saved, and one sent for a refused save is taken back', async ({ page }) => {
  const path = `${TEST_UID}/a/11111111-1111-4111-8111-111111111111.pdf`;
  const { files, deal, rows } = await openDeal(page, { log: { notes: [], links: [], files: [{ path, name: 'Lease.pdf', size: 1000, on: '2026-12-28' }] } });
  files.stored.set(path, 'application/pdf');
  const log = page.locator('.escrow-btn', { hasText: 'Log' }), box = page.locator('.log-modal'), save = box.locator('.dialog-footer .btn-primary');
  const names = () => deal().log.files.map((f) => f.name);
  const swap = async () => {
    await log.click();
    await box.locator('button[aria-label="Remove Lease.pdf"]').click();
    await page.locator('dialog.dialog[open]').last().locator('.btn-delete').click();
    await box.locator('input[type=file]').setInputFiles(SHEET);
    await expect(box.locator('.upload-list li')).toHaveCount(1);
    await save.click();
  };

  // Changed on another device meanwhile: the account refuses the save.
  rows.get('a').data.updatedAt = '2027-01-01T00:00:00.000Z';
  await swap();
  await expect(page.locator('.toast.err')).toContainText('changed somewhere else');
  await expect(log).toHaveText('Log (1)');
  await expect.poll(() => [...files.stored.keys()]).toEqual([path]);
  expect(names()).toEqual(['Lease.pdf']);

  // Back pressed while the new file is on its way.
  let letGo;
  const held = new Promise((done) => { letGo = done; });
  await page.route('**/storage/v1/object/deal-files/**', async (route) => { await held; return route.fallback(); });
  await swap();
  await expect(save).toHaveText('Uploading…');
  await expect(box.locator('.dialog-body')).toHaveAttribute('inert');   // nothing can be taken off once Save was pressed
  await page.evaluate(() => { location.hash = '#/properties'; });
  await expect(page.locator('.lcard')).toHaveCount(1);
  letGo();
  await expect(page.locator('.toast.err', { hasText: 'You left the deal' })).toBeVisible();
  await expect.poll(() => [...files.stored.keys()]).toEqual([path]);
  expect(names()).toEqual(['Lease.pdf']);

  // Back pressed while it asks about the delete: the deal that is left keeps its file, and the page that is up is not touched.
  await page.goto('./#/p/a');
  await log.click();
  await box.locator('button[aria-label="Remove Lease.pdf"]').click();
  await expect(page.locator('dialog.dialog[open] .btn-delete')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/properties'; });
  await expect(page.locator('.lcard')).toHaveCount(1);
  await page.locator('dialog.dialog[open]').last().locator('.btn-delete').click();
  await save.click();
  await expect(box).toHaveCount(0);
  await expect(page.locator('.toast.err', { hasText: 'You left the deal' }).last()).toBeVisible();
  expect([...files.stored.keys()]).toEqual([path]);
  expect(names()).toEqual(['Lease.pdf']);

  // This browser's own storage is full, but the account took the save: both are done.
  await page.goto('./#/p/a');
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await swap();
  await expect.poll(names).toEqual([SHEET.name]);
  await expect.poll(() => [...files.stored.keys()]).toEqual([deal().log.files[0].path]);

  // The save landed and its answer was lost: the account is asked, and what it no longer names goes.
  let lost = false;
  await page.route('**/rest/v1/properties**', async (route) => {
    if (route.request().method() !== 'PATCH' || lost) return route.fallback();
    lost = true;
    rows.set('a', { ...rows.get('a'), ...route.request().postDataJSON() });
    return route.abort();
  });
  await log.click();
  await box.locator(`button[aria-label="Remove ${SHEET.name}"]`).click();
  await page.locator('dialog.dialog[open]').last().locator('.btn-delete').click();
  await save.click();
  await expect.poll(() => files.stored.size).toBe(0);
  expect(lost).toBe(true);
  await expect(log).toHaveText('Log');
  await log.click();
  await box.locator('input[type=file]').setInputFiles(PDF);
  await save.click();
  await expect.poll(names).toEqual([PDF.name]);

  // One that will not go says so. It goes with the deal, though nothing names it any more.
  files.fail = 'remove';
  await log.click();
  await box.locator(`button[aria-label="Remove ${PDF.name}"]`).click();
  await page.locator('dialog.dialog[open]').last().locator('.btn-delete').click();
  await save.click();
  await expect(page.locator('.toast.err', { hasText: `${PDF.name} could not be deleted` })).toBeVisible();
  await expect.poll(names).toEqual([]);
  expect(files.stored.size).toBe(1);
  files.fail = null;
  await page.goto('./#/properties');
  await page.locator('button[aria-label^="Archive "]').click();
  await page.locator('dialog.dialog[open] .btn-danger').click();
  await page.locator('#nav-archive').click();
  await page.locator('.archive-del').click();
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await expect.poll(() => rows.size).toBe(0);
  expect(files.stored.size).toBe(0);
});

test('S82 Save waits for files still being read, and a file dropped beside the box does not replace the app', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.createImageBitmap;
    window.createImageBitmap = async (...a) => { await new Promise((done) => { window.letRead = done; }); return real(...a); };
  });
  const { files } = await openDeal(page);
  const button = page.locator('.photos-btn', { hasText: 'Photos' }), box = page.locator('.gallery-modal'), save = box.locator('.dialog-footer .btn-primary');
  await button.click();
  expect(await box.locator('.gallery__grid').evaluate((grid) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['x'], 'x.pdf'));
    return ['dragover', 'drop'].map((type) => grid.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer })));
  })).toEqual([false, false]);
  await box.locator('input[type=file]').setInputFiles(PNG);
  await expect(box.locator('.deal-upload .btn', { hasText: 'Reading…' })).toBeVisible();
  await box.locator('.deal-upload').evaluate((node, bytes) => {   // another, dropped while the first is read
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(bytes)], 'back.png', { type: 'image/png' }));
    node.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  }, [...PNG.buffer]);
  await save.click();
  await expect(save).toHaveText('Reading…');
  // The connection came back meanwhile: the page under the dialog is not redrawn, so what is saved shows on it.
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.evaluate(() => window.letRead());
  await expect.poll(() => page.evaluate(() => { const go = window.letRead; window.letRead = null; if (go) go(); return document.querySelectorAll('.gallery-modal').length; })).toBe(0);
  await expect(button).toHaveText('Photos (2)');
  expect(files.stored.size).toBe(2);
});

test('S82 A deal restored on another device since the Archive was drawn keeps its row and its files', async ({ page }) => {
  const lease = `${TEST_UID}/a/11111111-1111-4111-8111-111111111111.pdf`;
  const { files, rows } = await openDeal(page, { archived: true, log: { notes: [], links: [], files: [{ path: lease, name: 'Lease.pdf', size: 1000, on: '2026-12-28' }] } });
  files.stored.set(lease, 'application/pdf');
  await page.goto('./#/archive');
  // The account can't be read, so nobody knows whether it was restored: nothing goes.
  const cut = (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 500, json: { message: 'down' } }) : route.fallback());
  await page.route('**/rest/v1/properties**', cut);
  await page.locator('.archive-del').click();
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await expect(page.locator('.compare-actions-col .inline-msg.err')).toHaveText("Couldn't delete Alpha, so it is still here. Try again.");
  expect([rows.size, files.stored.size]).toEqual([1, 1]);
  await page.unroute('**/rest/v1/properties**', cut);

  await page.locator('.archive-del').click();
  const row = rows.get('a');
  rows.set('a', { ...row, data: { ...row.data, archived: false, updatedAt: new Date().toISOString() } });
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await expect(page.locator('.toast.err', { hasText: 'Alpha was restored meanwhile, so it is still here.' })).toBeVisible();
  await expect(page.locator('.archive-del')).toHaveCount(0);
  expect([rows.size, files.stored.size]).toEqual([1, 1]);
});

test('S82 Deleting a deal permanently holds what changed while its files went: the page that is up, and the deal', async ({ page }) => {
  const lease = `${TEST_UID}/a/11111111-1111-4111-8111-111111111111.pdf`;
  const { files, rows } = await openDeal(page, { archived: true, log: { notes: [], links: [], files: [{ path: lease, name: 'Lease.pdf', size: 1000, on: '2026-12-28' }] } });
  let letGo;
  await page.route('**/storage/v1/object/list/**', async (route) => { await new Promise((done) => { letGo = done; }); return route.fallback(); });
  const ask = async () => {
    letGo = null;
    await page.locator('.archive-del').click();
    await page.locator('dialog.dialog[open] .btn-delete').click();
    await expect.poll(() => !!letGo).toBe(true);
    await expect(page.locator('.archive-restore')).toBeDisabled();
  };
  await page.goto('./#/archive');
  await ask();
  const archive = (on) => page.evaluate((archived) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)).map((p) => (p.id === 'a' ? { ...p, archived } : p))));
  }, on);
  await archive(false);   // restored in another tab
  letGo();
  await expect(page.locator('.toast.err')).toContainText('Alpha was restored meanwhile');
  expect(rows.size).toBe(1);

  await archive(true);
  await page.goto('./#/properties');
  await page.goto('./#/archive');
  // Offline before it is confirmed: nothing went, and nothing says so.
  files.stored.set(lease, 'application/pdf');
  await page.locator('.archive-del').click();
  await page.context().setOffline(true);
  await page.locator('dialog.dialog[open] .btn-delete').click();
  await expect(page.locator('.toast.err', { hasText: "You're offline" })).toBeVisible();
  await expect(page.locator('.toast.err', { hasText: 'are deleted' })).toHaveCount(0);
  expect(files.stored.size).toBe(1);
  await page.context().setOffline(false);
  files.stored.clear();   // so the list held below is asked for once
  let down = true;
  // The files went and the account then failed to delete the deal: it comes back, and that is said.
  await page.route('**/rest/v1/properties**', (route) => (down && route.request().method() === 'DELETE' ? route.abort() : route.fallback()));
  await ask();
  letGo();
  await expect(page.locator('.compare-actions-col .inline-msg.err', { hasText: 'The files of Alpha are deleted, but it is still here' })).toBeVisible();
  await expect(page.locator('.archive-del')).toBeEnabled();
  down = false;
  await archive(true);
  await page.goto('./#/properties');
  await page.goto('./#/archive');
  await ask();
  await page.goto('./#/properties');
  letGo();
  await expect.poll(() => rows.size).toBe(0);
  await expect(page.locator('.toast', { hasText: 'Alpha deleted.' })).toBeVisible();
  await expect(page.locator('#nav-archive')).toBeAttached();
  await expect(page).toHaveURL(/#\/properties$/);
  await expect(page.locator('h1')).toHaveText('Properties');
  expect(files.stored.size).toBe(0);
});

test('S82 An upload that stops moving is given up, and what arrived of it is taken back once it can be', async ({ page }) => {
  await page.clock.install();
  const { files, deal } = await openDeal(page);
  const box = page.locator('.log-modal'), save = box.locator('.dialog-footer .btn-primary');
  const sizes = [];
  let dead = false, sent = 0;
  await page.route('**/storage/v1/object/deal-files/**', (route) => {
    sent += 1;
    if (sent !== 2) return route.fallback();
    dead = true;   // the second arrives; no answer comes, to it or to anything after it
    files.stored.set(decodeURIComponent(route.request().url().split('deal-files/')[1]), 'x');
    return undefined;
  });
  await page.route('**/storage/v1/object/deal-files', (route) => (dead ? undefined : route.fallback()));
  await page.exposeFunction('drew', (w, h) => { sizes.push([w, h]); });
  await page.evaluate(() => {
    const real = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function toBlob(...a) { window.drew(this.width, this.height); return real.apply(this, a); };
  });
  const tall = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 100; c.height = 5000; c.getContext('2d').fillRect(0, 0, 9, 9); return c.toDataURL('image/png').split(',')[1]; });
  await page.locator('.escrow-btn', { hasText: 'Log' }).click();
  await box.locator('input[type=file]').setInputFiles([PDF, { ...PNG, name: 'Rent roll.png', buffer: Buffer.from(tall, 'base64') }]);
  await expect(box.locator('.upload-list li')).toHaveCount(2);
  expect(sizes).toEqual([[100, 5000]]);   // a picture to read keeps its size
  await save.click();
  await expect.poll(() => sent).toBe(2);
  const asksFirst = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await asksFirst()).toBe(true);   // closing the page now would end it
  expect([...files.stored.keys()][1]).toMatch(/\.jpg$/);   // redrawn, so it says nothing of where it was taken
  await page.clock.fastForward(61000);
  await expect(box.getByRole('alert')).toContainText('No answer came while uploading Rent roll.png.');
  await expect(save).toBeEnabled();
  expect(files.stored.size).toBe(2);
  expect(await asksFirst()).toBe(false);
  // The next upload that works takes those two back.
  dead = false;
  await save.click();
  await expect(box).toHaveCount(0);
  await expect.poll(() => (deal().log || { files: [] }).files.length).toBe(2);
  await expect.poll(() => [...files.stored.keys()].sort()).toEqual(deal().log.files.map((f) => f.path).sort());
});

test('S82 What cannot be shown or brought back is said: an undone delete, a photo that is gone, another photo on a link', async ({ page }) => {
  const path = (n, kind) => `${TEST_UID}/a/${String(n).repeat(8)}-1111-4111-8111-111111111111.${kind}`;
  const lease = path(1, 'pdf');
  const { files } = await openDeal(page, {
    log: { files: [{ on: '2026-12-28', name: 'Lease.pdf', path: lease, size: 1000 }], links: [], notes: [] },   // in the order the account returns it
    media: { photos: [`file:${path(2, 'jpg')}`, 'https://example.com/front.jpg'] },
  });
  await page.route('https://example.com/front.jpg', (route) => route.fulfill({ contentType: 'image/png', body: PNG.buffer }));
  files.stored.set(lease, 'application/pdf');
  const log = page.locator('.escrow-btn', { hasText: 'Log' }), box = page.locator('.log-modal');
  await log.click();
  await box.locator('button[aria-label="Remove Lease.pdf"]').click();
  await page.locator('dialog.dialog[open]').last().locator('.btn-delete').click();
  await box.locator('.dialog-footer .btn-primary').click();
  await expect(log).toHaveText('Log');
  await page.locator('button[aria-label="Undo last change"]').click();
  await expect(page.locator('.toast', { hasText: "A deleted file can't be brought back." })).toBeVisible();

  await page.locator('.photos-btn', { hasText: 'Photos' }).click();
  await expect(page.locator('.gallery__img').first()).toHaveAttribute('alt', "This photo can't be shown.");
  await page.locator('.gallery-modal button:has-text("Cancel")').click();
  await page.goto('./#/report/a');
  await page.locator('button:has-text("Share a link")').click();
  await expect(page.locator('.share-modal')).toContainText('shows the first of your photo links instead');
});

test('S82 A file sent for a page that was drawn again, or for a save whose fate is unknown, is taken back', async ({ page }) => {
  const { files, deal } = await openDeal(page);
  const log = page.locator('.escrow-btn', { hasText: 'Log' }), box = page.locator('.log-modal'), save = box.locator('.dialog-footer .btn-primary');
  const add = async () => {
    await log.click();
    await box.locator('input[type=file]').setInputFiles(PDF);
    await expect(box.locator('.upload-list li')).toHaveCount(1);
    await save.click();
  };
  // Back, then Forward, while it is on its way.
  let letGo;
  const held = new Promise((done) => { letGo = done; });
  await page.route('**/storage/v1/object/deal-files/**', async (route) => { await held; return route.fallback(); });
  await add();
  await expect(save).toHaveText('Uploading…');
  await page.evaluate(() => { location.hash = '#/properties'; });
  await expect(page.locator('.lcard')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/p/a'; });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  letGo();
  await expect(page.locator('.toast.err', { hasText: 'You left the deal' })).toBeVisible();
  await expect.poll(() => files.stored.size).toBe(0);

  // The account cannot be reached at all, to save it or to ask what it holds.
  let down = true;
  await page.route('**/rest/v1/properties**', (route) => (down ? route.abort() : route.fallback()));
  await add();
  await expect(page.locator('.toast.err', { hasText: "Couldn't save that change" })).toBeVisible();
  expect(files.stored.size).toBe(1);
  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => files.stored.size).toBe(0);
  expect(deal().log).toBeUndefined();

  // The same with a file taken off: the deal still has it, and nothing says otherwise.
  await add();
  await expect(log).toHaveText('Log (1)');
  await expect.poll(() => (deal().log || { files: [] }).files.length).toBe(1);
  await log.click();
  await box.locator(`button[aria-label="Remove ${PDF.name}"]`).click();
  await page.locator('dialog.dialog[open]').last().locator('.btn-delete').click();
  down = true;
  await save.click();
  await expect(box).toHaveCount(0);
  await expect(page.locator('.toast.err', { hasText: "Couldn't save that change" }).last()).toBeVisible();
  await expect(page.locator('.toast.err', { hasText: 'could not be deleted' })).toHaveCount(0);
  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(log).toHaveText('Log (1)');
  expect(files.stored.size).toBe(1);
  expect(deal().log.files).toHaveLength(1);
});

test('S82 A rent roll added right after its listing stays with that listing', async ({ page }) => {
  const { files, rows } = await openDeal(page);
  await page.goto('./#/properties');
  await page.locator('.toolbar button', { hasText: 'Import' }).first().click();
  await page.locator('.import-ta').fill('https://www.crexi.com/properties/2606773/california-3091-marysville-boulevard');
  await page.locator('.import-modal .dialog-footer .btn-primary').click();
  await page.locator('.papers-modal input[type=file]').setInputFiles({ name: 'roll.csv', mimeType: 'text/csv', buffer: Buffer.from('Tenant,SF,Monthly Rent\nInvented Cafe,1200,2400\nTotal,1200,2400\n') });
  const review = page.locator('.review-modal');
  await expect(review.getByLabel('Keep roll.csv with this property, private to your account')).toBeChecked();
  await review.locator('.dialog-footer .btn-primary').click();
  const made = () => [...rows.values()].find((r) => r.id !== 'a')?.data;
  await expect.poll(() => made()?.log?.files.map((f) => f.name)).toEqual(['roll.csv']);
  expect([...files.stored.keys()]).toEqual([made().log.files[0].path]);
  expect(made().log.files[0].path.startsWith(`${TEST_UID}/${made().id}/`)).toBe(true);
});

test('S82 A log left open for an hour still opens its files', async ({ page }) => {
  await page.clock.install();
  const path = `${TEST_UID}/a/11111111-1111-4111-8111-111111111111.pdf`;
  const { files } = await openDeal(page, { log: { files: [{ path, name: 'Lease.pdf', size: 10, on: '2026-12-01' }] } });
  files.stored.set(path, 'application/pdf');
  let asked = 0;
  await page.route((url) => url.pathname.endsWith('sign/deal-files'), (route) => {
    const under = new URL(route.request().url()).pathname.split('storage/v1')[1];
    asked += 1;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ path, signedURL: `${under}/${path}?token=${asked}`, error: null }]) });
  });
  await page.locator('.escrow-btn', { hasText: 'Log' }).click();
  const link = page.locator('.log-modal').getByRole('link', { name: 'Lease.pdf, opens in a new tab' });
  await expect(link).toHaveAttribute('href', /token=1$/);
  await page.clock.runFor('30:00');
  await expect(link).toHaveAttribute('href', /token=1$/);
  await link.focus();
  await page.clock.runFor('26:00');
  await expect(link).toHaveAttribute('href', /token=2$/);
  await expect(link).toBeFocused();
});

test('S82 A photo whose address or picture fails once is asked for again, on the card and in the report', async ({ page }) => {
  const path = `${TEST_UID}/a/22222222-2222-4222-8222-222222222222.jpg`;
  const { files } = await openDeal(page, { media: { photos: [`file:${path}`] } });
  files.stored.set(path, 'image/jpeg');
  let refuse = [];
  await page.route((url) => url.pathname.includes('sign/deal-files'), (route) => {
    const what = route.request().method() === 'POST' ? 'sign' : 'picture';
    if (!refuse.includes(what)) return route.fallback();
    refuse = refuse.filter((x) => x !== what);
    return route.abort();
  });
  for (const what of ['sign', 'picture']) {
    for (const [at, photo] of [['#/properties', '.lcard__photo'], ['#/report/a', '.report-photo']]) {
      await page.goto(`./${at}`);
      refuse = [what];
      await page.reload();
      await expect.poll(() => page.locator(photo).evaluateAll((all) => all.map((i) => i.naturalWidth > 0)), `${what} ${at}`).toEqual([true]);
      expect(refuse).toEqual([]);
    }
  }
});

const ROLL = { name: 'roll.csv', mimeType: 'text/csv', buffer: Buffer.from('Tenant,SF,Monthly Rent\nInvented Cafe,1200,2400\nInvented Books,900,1800\nTotal,2100,4200\n') };
async function readRoll(page) {
  await page.goto('./#/properties');
  await page.locator('.toolbar button', { hasText: 'Import' }).first().click();
  await page.locator('.import-modal input[type=file]').setInputFiles(ROLL);
  await expect(page.locator('.review-modal')).toBeVisible();
}

for (const where of ['Import', 'the Deal log', 'Import, and it arrives all the same']) {
  test(`S82 Signed out while a file is sent from ${where} \u2014 the sign-in page shows, with no window over it and nothing saved`, async ({ page }) => {
    const { files, rows } = await openDeal(page), arrives = where.endsWith('same');
    let letGo;
    const wait = new Promise((done) => { letGo = done; });
    await page.route('**/storage/v1/object/deal-files/**', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      if (arrives) { await wait; return route.fallback(); }
      return route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"statusCode":"401","error":"Unauthorized","message":"jwt expired"}' });
    });
    const box = page.locator(where === 'the Deal log' ? '.log-modal' : '.review-modal'), save = box.locator('.dialog-footer .btn-primary');
    if (where === 'the Deal log') {
      await page.locator('.escrow-btn', { hasText: 'Log' }).click();
      await box.locator('input[type=file]').setInputFiles(PDF);
      await expect(box.locator('.upload-list li')).toHaveCount(1);
    } else await readRoll(page);
    await save.click();
    if (arrives) {
      await expect(save).toContainText('Uploading');
      await page.locator('#topbar-account button', { hasText: 'Sign out' }).evaluate((b) => b.click());
      await expect(page.locator('input[type=password]').first()).toBeAttached();
      letGo();
    }
    await expect(box).toHaveCount(0);
    await expect(page.locator('input[type=password]').first()).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    // Nothing was saved to the device instead of the account.
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Invented');
    expect([files.stored.size, rows.size]).toEqual([arrives ? 1 : 0, 1]);   // the one that arrived goes at the next sign-in's upload
  });
}

test('S82 Import \u2014 a save that landed though its answer was lost keeps one copy of the document', async ({ page }) => {
  const { files, rows } = await openDeal(page);
  let lose = false, blind = false;   // blind: what the account holds cannot be read either
  await page.route('**/rest/v1/properties**', (route) => {
    const req = route.request();
    if (blind && !lose && req.method() === 'GET') return route.abort();
    if (!lose || !['POST', 'PATCH'].includes(req.method())) return route.fallback();
    lose = false;
    const sent = [JSON.parse(req.postData())].flat()[0], id = sent.id || new URL(req.url()).searchParams.get('id').slice(3);
    rows.set(id, { ...rows.get(id), ...sent, id });
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Internal"}' });
  });
  const review = page.locator('.review-modal'), save = review.locator('.dialog-footer .btn-primary');
  for (const into of ['', 'a']) {
    await readRoll(page);
    await review.locator('select').first().selectOption(into);
    lose = true;
    blind = !!into;
    await save.click();
    if (blind) {
      await expect(page.locator('.toast.err', { hasText: "Couldn't save that change" }).last()).toBeVisible();
      await expect(save).toBeEnabled();
      blind = false;
      await save.click();                                  // the account can be read again: the first one is there
      await expect(page.locator('.toast.err', { hasText: 'Your change before this one was saved after all' })).toBeVisible();
      await expect(save).toBeEnabled();
      await review.locator('button[aria-label="Close"]').click();
    }
    await expect(review).toHaveCount(0);                   // the account shows it landed, so nothing failed
    expect(lose).toBe(false);
    const deal = into ? rows.get('a') : [...rows.values()].find((r) => r.id !== 'a');
    await expect.poll(() => deal.data.log.files.length).toBe(1);
  }
  expect(rows.size).toBe(2);
  await expect.poll(() => [...files.stored.keys()].sort()).toEqual([...rows.values()].map((r) => r.data.log.files[0].path).sort());
});

for (const how of ['the sign-in ended', 'Sign out was pressed']) {
  test(`S82 Signed out while a deal is deleted permanently (${how}) \u2014 the sign-in page shows, and nothing is said to be deleted`, async ({ page }) => {
    const { rows } = await openDeal(page, { archived: true });
    let letGo = null;
    await page.route('**/storage/v1/object/list/deal-files', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const answer = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
      if (how === 'the sign-in ended') return answer(400, '{"statusCode":"401","error":"Unauthorized","message":"jwt expired"}');
      await new Promise((done) => { letGo = done; });
      return answer(200, '[]');   // a visitor's list is empty
    });
    await page.goto('./#/archive');
    await page.locator('.archive-del').click();
    await page.locator('dialog.dialog[open] .btn-delete').click();
    if (how === 'Sign out was pressed') {
      await expect.poll(() => !!letGo).toBe(true);
      await page.locator('#topbar-account button', { hasText: 'Sign out' }).evaluate((b) => b.click());
      await expect(page.locator('input[type=password]').first()).toBeVisible();
      letGo();
    } else await expect(page.locator('.toast', { hasText: 'Signed out.' })).toBeVisible();
    await page.waitForTimeout(300);   // what must not come has had its time
    await expect(page.locator('input[type=password]').first()).toBeVisible();
    await expect(page.locator('.toast', { hasText: 'delete' })).toHaveCount(0);
    expect(rows.size).toBe(1);
  });
}

test('S82 Once a file or photo is off, the keyboard goes to the next one, not back to the first', async ({ page }) => {
  const at = (n, kind) => `${TEST_UID}/a/${String(n).repeat(8)}-1111-4111-8111-111111111111.${kind}`;
  await openDeal(page, { log: { files: [1, 2, 3].map((n) => ({ path: at(n, 'pdf'), name: `${n}.pdf`, size: 10, on: '2026-12-01' })) }, media: { photos: ['https://ex.com/a.jpg', `file:${at(4, 'jpg')}`, `file:${at(5, 'jpg')}`] } });
  const yes = page.locator('dialog.dialog[open]').last().locator('.btn-delete');
  for (const [open, name] of [['.escrow-btn:has-text("Log")', '.log-modal'], ['.photos-btn:has-text("Photos")', '.gallery-modal']]) {
    const box = page.locator(name);
    await page.locator(open).click();
    await X(box).nth(1).click();
    await yes.click();
    await expect(X(box)).toHaveCount(2);
    await expect(X(box).nth(1)).toBeFocused();
    await X(box).nth(1).click();   // the last one
    await yes.click();
    await expect(X(box)).toHaveCount(1);
    await expect(X(box)).toBeFocused();
    await box.locator('button:text-is("Cancel")').click();
  }
});
