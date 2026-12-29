// rates.spec.js — S85: rates the weekly run refreshed (.github/scripts/rates-sql.mjs), at each project's own size.

import { test, expect } from './lib/fixtures.js';
import { installSignedIn } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA');
const settings = (conditions) => ({ id: 'app-settings', name: 'Settings', archived: true, info: {}, offer: {}, schemaVersion: 1, updatedAt: 'v1', values: { market: { markets: [], conditions } } });

test('S85 Refreshed rates — the deal checks use and date them, the typed national figures keep their own date, and saving by hand takes over', async ({ page, renderWitness }) => {
  renderWitness();
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' },
    settings({ asOf: daysAgo(45), ratesAsOf: daysAgo(3), treasury10: 0.0612 })] });
  const box = page.locator('dialog.checks-modal[open]'), group = box.locator('.check-group').nth(1);

  await page.goto('./#/analysis', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await expect(group).toHaveText(/^Today's rates, as of /);
  await expect(box).toContainText('needs at least 8.12%');                    // the refreshed Treasury plus 2 points
  await expect(box).not.toContainText('over 30 days old');
  await page.keyboard.press('Escape');

  await page.goto('./#/markets', { waitUntil: 'load' });
  await expect(page.locator('.banner')).toHaveText(/^The national figures were entered .+, over 30 days ago/);
  await expect(page.locator('.view-note').first()).toContainText('over the 6.12% Treasury (as of ');
  await page.getByRole('button', { name: 'Market conditions' }).click();
  const form = page.locator('dialog.market-modal[open]');
  await expect(form.getByLabel('10-year Treasury %')).toHaveValue('6.12');
  await form.locator('.btn-primary').click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('.banner')).toHaveCount(0);
  await expect.poll(() => rows.get('app-settings').data.values.market.conditions.asOf).toBe(daysAgo(0));
  expect(rows.get('app-settings').data.values.market.conditions.ratesAsOf).toBeUndefined();

  await page.goto('./#/analysis', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await expect(group).toHaveText(/^Today's rates, entered /);
});

test('S85 Refreshed rates gone old — once the weekly run stops, both screens say so', async ({ page, renderWitness }) => {
  renderWitness();
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }, settings({ asOf: daysAgo(60), ratesAsOf: daysAgo(45) })] });
  await page.goto('./#/markets', { waitUntil: 'load' });
  await expect(page.locator('.banner')).toHaveText(/^These conditions were entered /);
  await page.goto('./#/analysis', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await expect(page.locator('dialog.checks-modal[open]')).toContainText('These rates are over 30 days old');
});
