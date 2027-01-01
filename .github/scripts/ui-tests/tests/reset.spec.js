// reset.spec.js — S91: the emailed password reset link, with every tab of the browser that can
// be open around it. A stand-in answers for the account service, so no email is sent and no
// account is touched. The tabs of one test share storage and messages, as a person's do.
import { test, expect } from './_site.js';
import { PROJECT_REF, TEST_UID } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

const OTHER_UID = '00000000-0000-0000-0000-000000000002';
const SESSION = `sb-${PROJECT_REF}-auth-token`;
const VERIFIER = `${SESSION}-code-verifier`;
const person = (id) => ({ id, email: id === TEST_UID ? 'me@example.com' : 'other@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} });
const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** The account service and database for a whole browser. `service` is live: change it mid-test. */
async function standIn(context, { asked = true } = {}) {
  const service = { saved: [], written: [], slow: 0, slowLink: 0, slowSave: 0, refuse: null, linkDead: false, down: false, fault: null, deal: 'Alpha', slowRenew: 0, renewDead: false, renewDown: false, signOuts: 0, linkFor: TEST_UID };
  let n = 0;
  const session = (id) => {
    n += 1;
    return { access_token: `${id}.${n}`, refresh_token: `r${n}`, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: person(id) };
  };
  if (asked) await context.addInitScript((ids) => {
    if (window.origin === 'null') return;
    ids.forEach((id) => localStorage.setItem('propanalytics.reconciled.' + id, 'test'));
  }, [TEST_UID, OTHER_UID]);
  await context.route('**/auth/v1/**', async (route) => {
    const req = route.request(), url = req.url();
    if (service.down) return route.abort();
    if (service.fault) return route.fulfill(json(500, { code: 'unexpected_failure', message: service.fault }));
    if (url.includes('token?grant_type=pkce') && service.slowLink) await new Promise((r) => setTimeout(r, service.slowLink));
    if (url.includes('token?grant_type=pkce')) return route.fulfill(service.linkDead ? json(404, { code: 'flow_state_not_found', message: 'invalid flow state' }) : json(200, session(service.linkFor)));
    if (url.includes('token?grant_type=refresh_token')) {
      if (service.renewDown) return route.abort();
      if (service.slowRenew) await new Promise((r) => setTimeout(r, service.slowRenew));
      return route.fulfill(service.renewDead ? json(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }) : json(200, session(TEST_UID)));
    }
    if (url.includes('v1/logout')) service.signOuts += 1;
    if (url.includes('token?grant_type=password')) return route.fulfill(json(200, session(JSON.parse(req.postData()).email === 'other@example.com' ? OTHER_UID : TEST_UID)));
    if (/\/user\b/.test(url)) {
      const id = (req.headers().authorization || '').replace('Bearer ', '').split('.')[0];
      if (req.method() === 'PUT') {
        if (service.slowSave) await new Promise((r) => setTimeout(r, service.slowSave));
        if (service.refuse) return route.fulfill(json(422, { code: 'same_password', message: service.refuse }));
        service.saved.push([id, JSON.parse(req.postData()).password]);
      }
      return route.fulfill(json(200, person(id)));
    }
    return route.fulfill(json(200, {}));
  });
  await context.route('**/rest/v1/**', async (route) => {
    if (service.down) return route.abort();
    if (!/^Bearer 0000/.test(route.request().headers().authorization || '')) return route.fulfill(json(401, { code: '42501', message: 'permission denied' }));
    const deals = route.request().url().includes('rest/v1/properties') && route.request().method() === 'GET';
    if (route.request().method() !== 'GET') service.written.push([route.request().headers().authorization.slice(7).split('.')[0], route.request().postData()]);
    if (deals && service.slow) await new Promise((r) => setTimeout(r, service.slow));
    await route.fulfill(json(200, deals && service.deal ? [{ id: 'a', name: service.deal, data: { ...sampleProperty(), id: 'a', name: service.deal } }] : [])).catch(() => {});
  });
  return service;
}

const title = (tab) => tab.locator('.authgate__title');
const box = (tab) => tab.getByLabel('New password');
const save = (tab) => tab.locator('.authgate__send');
const notNow = (tab) => tab.locator('.authgate__link', { hasText: 'Not now' });
const onForm = (tab) => expect(title(tab)).toHaveText('Set a new password');
const inApp = async (tab) => { await expect(tab.locator('.account__email')).toHaveCount(1); await expect(tab.locator('.topbar__nav')).toBeVisible(); await expect(title(tab)).toHaveCount(0); };
const atGate = (tab) => expect(title(tab)).toHaveText('Sign in to your portfolio');

/** The sign-in this browser keeps is old: the library renews it before its next use. */
const dueForRenewal = (tab) => tab.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1; localStorage.setItem(k, JSON.stringify(s)); }, SESSION);
async function signOut(tab) {
  await tab.click('#topbar-menu');
  await tab.locator('#topbar-account button', { hasText: 'Sign out' }).click();
}

async function open(context, path = './') {
  const tab = await context.newPage();
  await tab.goto(path, { waitUntil: 'load' });
  return tab;
}
async function signIn(tab, email = 'me@example.com') {
  await tab.getByLabel('Email').fill(email);
  await tab.getByLabel('Password').fill('the old password');
  await tab.locator('.authgate__send').click();
}
/** Ask for a link in `tab`, as a person does: the library leaves what the link needs in this browser. */
async function ask(tab) {
  await tab.locator('.authgate__link', { hasText: 'Forgot password?' }).click();
  await tab.getByLabel('Email').fill('me@example.com');
  await tab.locator('.authgate__send').click();
  await expect(tab.locator('.authgate .inline-msg.ok')).toContainText('Check your email');
}
/** A link asked for a moment ago from a tab that is gone. */
async function openLink(context, code = 'one') {
  const tab = await context.newPage();
  await tab.goto('./js/config.js', { waitUntil: 'load' });   // any file of the site: this only needs its storage
  await tab.evaluate((k) => localStorage.setItem(k, JSON.stringify('verifier/recovery')), VERIFIER);
  await tab.goto(`./?code=${code}`, { waitUntil: 'load' });
  return tab;
}

test('S91 reset link — what is typed stays while the library repeats itself, and saving opens the deals', async ({ context }) => {
  const service = await standIn(context);
  service.slow = 1500;
  const tab = await openLink(context);
  await onForm(tab);
  await expect(tab).toHaveURL(/\/$/);   // the used code is gone from the address
  await box(tab).pressSequentially('a brand new', { delay: 60 });
  await tab.waitForTimeout(2000);
  await expect(box(tab)).toHaveValue('a brand new');
  await tab.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); location.hash = '#/compare'; });
  await tab.waitForTimeout(300);
  await expect(box(tab)).toHaveValue('a brand new');
  await box(tab).press('End');
  await box(tab).pressSequentially(' one');
  await save(tab).click();
  await inApp(tab);
  expect(service.saved).toEqual([[TEST_UID, 'a brand new one']]);
});

test('S91 reset link — a reload keeps the form, and Not now opens the deals with the password as it was', async ({ context }) => {
  const service = await standIn(context);
  const tab = await openLink(context);
  await onForm(tab);
  await tab.reload({ waitUntil: 'load' });
  await onForm(tab);
  await notNow(tab).click();
  await inApp(tab);
  await tab.reload({ waitUntil: 'load' });
  await inApp(tab);
  expect(service.saved).toEqual([]);
});

test('S91 reset link — only its own tab shows the form: the tab that asked opens the deals, one in use is left alone', async ({ context }) => {
  const service = await standIn(context);
  const asked = await open(context);
  await atGate(asked);
  await ask(asked);
  const link = await open(context, './?code=one');
  await onForm(link);
  await inApp(asked);
  const working = await open(context, './#/p/a');
  const offer = working.locator('input[aria-label="Offer price"]');
  await working.click('.topbar__edit');
  await offer.fill('777');
  const second = await openLink(context, 'two');
  await onForm(second);
  await working.waitForTimeout(500);
  await expect(offer).toHaveValue('777');
  await inApp(asked);
  // Two links open: saving in one ends both.
  await onForm(link);
  await box(second).fill('a brand new one');
  await save(second).click();
  for (const tab of [second, link, asked]) await inApp(tab);
  await expect(offer).toHaveValue('777');
  expect(service.saved).toEqual([[TEST_UID, 'a brand new one']]);
});

test('S91 reset link — a copied tab has the form too, and each of the two can be left by itself', async ({ context }) => {
  const service = await standIn(context);
  const link = await openLink(context);
  await onForm(link);
  const copy = async () => {
    const [tab] = await Promise.all([context.waitForEvent('page'), link.evaluate(() => { window.open(location.href); })]);
    await tab.waitForLoadState('load');
    return tab;
  };
  const one = await copy(), two = await copy();
  await onForm(one);
  await onForm(two);
  await notNow(one).click();
  await inApp(one);
  await onForm(link);
  // A tab asleep while the password is saved elsewhere does not ask again when it wakes.
  await two.goto('about:blank');
  await box(link).fill('a brand new one');
  await save(link).click();
  await inApp(link);
  await inApp(one);
  await two.goBack({ waitUntil: 'load' });
  await inApp(two);
  // Nor one the browser kept whole and brings back with the form still drawn.
  const kept = await openLink(context, 'two');
  await onForm(kept);
  await kept.evaluate(() => {
    localStorage.setItem('propanalytics.resetDone', String(Date.now() + 1));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await inApp(kept);
  expect(service.saved).toHaveLength(1);
});

test('S91 reset link — signing out in another tab ends the form, and so does another account signing in', async ({ context }) => {
  const service = await standIn(context);
  const link = await openLink(context);
  await onForm(link);
  const asleep = await openLink(context, 'three');
  await onForm(asleep);
  await asleep.goto('about:blank');
  const other = await open(context);
  await inApp(other);
  await signOut(other);
  await atGate(other);
  await atGate(link);
  // A tab asleep meanwhile does not ask again, even once the same person is back in.
  await signIn(other);
  await inApp(other);
  await asleep.goBack({ waitUntil: 'load' });
  await inApp(asleep);
  await asleep.close();
  await signOut(other);
  await atGate(link);
  await link.reload({ waitUntil: 'load' });
  await atGate(link);
  const again = await openLink(context, 'two');
  await onForm(again);
  // The other tab went in with the link; there it signs out of nothing and someone else signs in.
  await inApp(other);
  await box(again).fill('meant for the first');
  service.slow = 8000;                                  // the form goes at once, not when the other account's deals are in
  await other.evaluate(async () => { const m = await import(new URL('js/supabase.js', document.baseURI).href); await m.signIn('other@example.com', 'x'); });
  await inApp(again);
  await expect(again.locator('.account__email')).toHaveText('other@example.com');
  expect(service.saved).toEqual([]);
});

test('S91 reset link — a refused password or a lost connection says so, keeps what was typed and can be tried again', async ({ context }) => {
  const service = await standIn(context);
  const tab = await openLink(context);
  await onForm(tab);
  service.refuse = 'New password should be different from the old password.';
  await box(tab).fill('the old password');
  await save(tab).click();
  await expect(tab.locator('.authgate .inline-msg.err')).toHaveText(service.refuse);
  await expect(box(tab)).toHaveValue('the old password');
  service.refuse = null;
  service.down = true;
  await box(tab).fill('a brand new one');
  await save(tab).click();
  await expect(tab.locator('.authgate .inline-msg.err')).toContainText('check your connection');
  await expect(save(tab)).toBeEnabled();
  await expect(box(tab)).toHaveValue('a brand new one');
  service.down = false;
  await save(tab).click();
  await inApp(tab);
  expect(service.saved).toEqual([[TEST_UID, 'a brand new one']]);
  // The sign-in gone without a word, as when the browser's data is cleared: nothing is sent, and Not now still leads out.
  const cleared = await openLink(context, 'two');
  await onForm(cleared);
  await cleared.evaluate((k) => localStorage.removeItem(k), SESSION);
  await box(cleared).fill('another new one');
  await save(cleared).click();
  await expect(cleared.locator('.authgate .inline-msg.err')).toContainText('Your sign-in has ended');
  await notNow(cleared).click();
  await atGate(cleared);
  expect(service.saved).toHaveLength(1);
  // The sign-in found to be over while saving: the sign-in page is what shows, and says why.
  // The other tabs are closed: one of them could find out first, which ends the form before Save.
  await tab.close();
  await cleared.close();
  const over = await openLink(context, 'three');
  await onForm(over);
  service.renewDead = true;
  await dueForRenewal(over);
  await box(over).fill('another new one');
  await save(over).click();
  await atGate(over);
  await expect(over.locator('.toast.err')).toContainText('Your password was not changed. Your sign-in has ended. To get a new link, choose Forgot password?');
  expect(service.saved).toHaveLength(1);
});

test('S91 reset link — one that has expired or was used says so, signed out or signed in', async ({ context }) => {
  const service = await standIn(context);
  service.linkDead = true;
  const used = await openLink(context);
  await atGate(used);
  await expect(used.locator('.authgate .inline-msg.err')).toContainText('That link no longer works');
  await expect(used).toHaveURL(/\/$/);
  const expired = await open(context, './?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid#error=access_denied&error_code=otp_expired');
  await atGate(expired);
  await expect(expired.locator('.authgate .inline-msg.err')).toContainText('That link no longer works');
  // A newer link that works, in another tab, signs this one in: the old one's message is not said over it.
  service.linkDead = false;
  const newer = await openLink(context, 'newer');
  await onForm(newer);
  await inApp(expired);
  await expired.waitForTimeout(500);
  await expect(expired.locator('.toast.err')).toHaveCount(0);
  await newer.close();
  service.linkDead = true;
  const again = await openLink(context, 'two');
  await inApp(again);
  await expect(again.locator('.toast.err')).toContainText('sign out and choose Forgot password?');
});

test('S91 reset link — a slow link still ends on the form, and Not now works while a save is on its way', async ({ context }) => {
  const service = await standIn(context);
  service.slowLink = 3600;
  const tab = await openLink(context);
  await atGate(tab);                          // the page does not wait longer than 3 seconds
  await onForm(tab);
  service.slowSave = 1200;
  await box(tab).fill('a brand new one');
  await save(tab).click();
  await expect(save(tab)).toHaveText('Saving…');
  await notNow(tab).click();
  await inApp(tab);
  await expect(tab.locator('.toast', { hasText: 'New password saved.' })).toBeVisible();
  await inApp(tab);
  expect(service.saved).toEqual([[TEST_UID, 'a brand new one']]);
  // Refused after Not now: said over the deals, as the form is gone.
  service.slowLink = 0;
  const refused = await openLink(context, 'two');
  await onForm(refused);
  service.refuse = 'New password should be different from the old password.';
  await box(refused).fill('a brand new one');
  await save(refused).click();
  await expect(save(refused)).toHaveText('Saving…');
  await notNow(refused).click();
  await inApp(refused);
  await expect(refused.locator('.toast.err')).toHaveText(new RegExp('^Your password was not changed. New password should be different'));
  // The same when the refusal comes while the deals are still on their way.
  await refused.close();
  const waiting = await openLink(context, 'three');
  await onForm(waiting);
  service.slow = 2500;
  await box(waiting).fill('a brand new one');
  await save(waiting).click();
  await notNow(waiting).click();
  await expect(waiting.locator('.toast.err')).toContainText('Your password was not changed.');
});

test('S91 reset link — with no connection and the sign-in due for renewal, the deals on this device are kept and Not now opens them', async ({ context }) => {
  test.slow();   // the library tries the renewal again for up to half a minute
  const service = await standIn(context);
  const tab = await openLink(context);
  await onForm(tab);
  const direct = await openLink(context, 'two');
  await onForm(direct);
  const early = await openLink(context, 'three');
  await onForm(early);
  const late = await openLink(context, 'four');
  await onForm(late);
  const other = await open(context);
  await inApp(other);
  await expect.poll(() => tab.evaluate((id) => (localStorage.getItem('propanalytics.cloud.' + id) || '').includes('Alpha'), TEST_UID)).toBe(true);
  await other.close();
  service.down = true;
  await dueForRenewal(tab);
  // Left at once, or after a try at saving: the deals open within seconds, not after the renewal's half minute.
  // A reload keeps the form, before and after the library has given up on the renewal.
  await Promise.all([early, late].map((t) => t.reload({ waitUntil: 'load' })));
  await onForm(early);
  await notNow(early).click();
  await inApp(early);
  await expect(early.locator('#view')).toContainText('Alpha');
  await notNow(direct).click();
  await inApp(direct);
  await expect(direct.locator('#view')).toContainText('Alpha');
  await box(tab).fill('a brand new one');
  await save(tab).click();
  await expect(tab.locator('.authgate .inline-msg.err')).toContainText('check your connection', { timeout: 45_000 });
  await notNow(tab).click();
  await inApp(tab);
  await expect(tab.locator('#view')).toContainText('Alpha');
  await expect(late.locator('.authgate .inline-msg.err')).toHaveCount(0);
  await late.waitForFunction(() => performance.now() > 40_000, null, { timeout: 45_000 });
  await inApp(early);                                   // its library has given up too: the deals stay open
  await expect(early.locator('#view')).toContainText('Alpha');
  await onForm(late);
  await notNow(late).click();
  await inApp(late);
  await expect(late.locator('#view')).toContainText('Alpha');
  // An upload that cannot be sent now does not sign anyone out; Sign out does, in every tab, connection or not.
  const said = await late.evaluate(async () => {
    const { files } = await import(new URL('js/account.js', document.baseURI).href);
    return files.send('x/y', new Blob(['1']), 'text/plain').then(() => 'sent', (e) => e.message);
  });
  expect(said).toContain('check your connection');
  await inApp(late);
  await signOut(late);
  for (const t of [late, early, direct, tab]) await expect(title(t)).toHaveText('Sign in to your portfolio', { timeout: 45_000 });
  expect(await late.evaluate(([k, id]) => [localStorage.getItem(k), localStorage.getItem('propanalytics.cloud.' + id)], [SESSION, TEST_UID])).toEqual([null, null]);
  expect(service.saved).toEqual([]);
});

test('S91 reset link — a fault at the account service does not read as a lost connection', async ({ context }) => {
  const service = await standIn(context);
  service.fault = 'Error sending recovery email';
  const tab = await open(context);
  await atGate(tab);
  await tab.locator('.authgate__link', { hasText: 'Forgot password?' }).click();
  await tab.getByLabel('Email').fill('me@example.com');
  await tab.locator('.authgate__send').click();
  await expect(tab.locator('.authgate .inline-msg.err')).toHaveText('The account service did not answer properly. Try again in a few minutes.');
});

test('S91 reset link — deals that come late after Not now are drawn without locking a deal being typed in', async ({ context }) => {
  const service = await standIn(context);
  const other = await openLink(context, 'one');
  await notNow(other).click();
  await inApp(other);                                   // the deals are on this device now
  const tab = await openLink(context, 'two');
  await onForm(tab);
  await tab.evaluate(() => { location.hash = '#/p/a'; });
  service.slow = 6000;
  const deals = tab.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET', { timeout: 15_000 });
  await notNow(tab).click();
  await tab.click('.topbar__edit');
  const offer = tab.locator('input[aria-label="Offer price"]');
  await offer.fill('777');
  await deals;
  await tab.waitForTimeout(500);
  await expect(offer).toHaveValue('777');
  await expect(offer).toBeFocused();
  await tab.close();
  await other.close();
  // With nobody typing, what changed is drawn when it comes.
  service.slow = 0;
  const idle = await openLink(context, 'three');
  await onForm(idle);
  service.slow = 4500;
  service.deal = 'Beta';
  await notNow(idle).click();
  await inApp(idle);
  await expect(idle.locator('#view')).toContainText('Alpha');
  await expect(idle.locator('#view')).toContainText('Beta');
  // Nor does the library's own late start, after a reload with the sign-in due, touch what is typed.
  service.slow = 0;
  const slowStart = await openLink(context, 'four');
  await onForm(slowStart);
  await slowStart.evaluate(() => { location.hash = '#/p/a'; });
  service.slowRenew = 7000;
  await dueForRenewal(slowStart);
  await slowStart.reload({ waitUntil: 'load' });
  await onForm(slowStart);
  const renewed = slowStart.waitForResponse((r) => r.url().includes('grant_type=refresh_token'), { timeout: 15_000 });
  await notNow(slowStart).click();
  await slowStart.click('.topbar__edit');
  const price = slowStart.locator('input[aria-label="Offer price"]');
  await price.fill('888');
  await renewed;
  await slowStart.waitForTimeout(800);
  await expect(price).toHaveValue('888');
  await expect(price).toBeFocused();
  // Left with no connection, the deals say so at once: the notice does not wait for the load to fail.
  await slowStart.close();
  service.slowRenew = 0;
  const cut = await openLink(context, 'five');
  await onForm(cut);
  service.slow = 5000;
  await context.setOffline(true);
  await notNow(cut).click();
  await expect(cut.locator('#offline-banner')).toBeVisible({ timeout: 2000 });
  await context.setOffline(false);
});

test('S91 reset link — one that could not be opened says why, and a dead one leaves a form that still works', async ({ context }) => {
  const service = await standIn(context);
  service.down = true;
  const cut = await openLink(context);
  await atGate(cut);
  await expect(cut.locator('.authgate .inline-msg.err')).toContainText('could not be opened, and it works only once. Network error');
  service.down = false;
  const tab = await openLink(context, 'two');
  await onForm(tab);
  service.linkDead = true;
  await tab.goto('./?code=old', { waitUntil: 'load' });
  await onForm(tab);
  await expect(tab.locator('.authgate .inline-msg.err')).toContainText('You can still set a password here.');
  await box(tab).fill('a brand new one');
  await save(tab).click();
  await inApp(tab);
  expect(service.saved).toEqual([[TEST_UID, 'a brand new one']]);
  // The link was good, but this browser had no room to keep the sign-in.
  service.linkDead = false;
  await context.addInitScript((k) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { if (key === k) throw new Error('The storage is full.'); return set.call(this, key, value); };
  }, SESSION);
  const full = await openLink(context, 'three');
  await expect(full.locator('.toast.err, .authgate .inline-msg.err')).toContainText('could not be opened, and it works only once. The storage is full.');
});

test('S91 sign out — a slow renewal is waited for, so the account service hears of it too', async ({ context }) => {
  const service = await standIn(context);
  const tab = await open(context), other = await open(context);
  await signIn(tab);
  await inApp(tab);
  await inApp(other);
  service.slowRenew = 4000;
  await dueForRenewal(tab);
  await signOut(tab);
  await expect(tab.locator('.toast', { hasText: 'Signing out…' })).toBeVisible();
  for (const t of [tab, other]) await expect(title(t)).toHaveText('Sign in to your portfolio', { timeout: 10_000 });
  expect(service.signOuts).toBe(1);
});

test('S91 reset link — a good link works though this browser still held a sign-in that is over', async ({ context }) => {
  const service = await standIn(context);
  const before = await open(context);
  await signIn(before);
  await inApp(before);
  await before.goto('./js/config.js', { waitUntil: 'load' });
  await dueForRenewal(before);
  await before.close();
  service.renewDead = true;
  const tab = await openLink(context);
  await onForm(tab);
  await box(tab).fill('a brand new one');
  await save(tab).click();
  await inApp(tab);
  expect(service.saved).toEqual([[TEST_UID, 'a brand new one']]);
});

test('S91 reset link — a dead one is still explained when the sign-in this browser held turns out over, or comes late', async ({ context }) => {
  const service = await standIn(context);
  const before = await open(context);
  await signIn(before);
  await inApp(before);
  service.linkDead = true;
  service.slowRenew = 5000;
  // It comes late: said on the sign-in page first, then over the deals.
  await before.goto('./js/config.js', { waitUntil: 'load' });
  await dueForRenewal(before);
  await before.goto('./?error_code=otp_expired', { waitUntil: 'load' });
  await expect(before.locator('.authgate .inline-msg.err')).toContainText('That link no longer works');
  await expect(before.locator('.account__email')).toHaveCount(1, { timeout: 10_000 });
  await expect(before.locator('.toast.err')).toContainText('That link no longer works');
  // It is over: said on the sign-in page, and still there once the library has said its last word.
  service.renewDead = true;
  await before.goto('./js/config.js', { waitUntil: 'load' });
  await dueForRenewal(before);
  const refused = before.waitForResponse((r) => r.url().includes('grant_type=refresh_token'), { timeout: 15_000 });
  await before.goto('./?error_code=otp_expired', { waitUntil: 'load' });
  await atGate(before);
  await refused;
  await before.waitForTimeout(500);
  await expect(before.locator('.authgate .inline-msg.err')).toContainText('That link no longer works');
});

test('S91 sign out — while the first load is on its way, nothing of the account is set up afterwards', async ({ context }) => {
  const service = await standIn(context);
  const tab = await open(context);
  await signIn(tab);
  await inApp(tab);
  await context.addInitScript((id) => { localStorage.removeItem('propanalytics.reconciled.' + id); }, TEST_UID);
  service.slow = 6000;
  const deals = tab.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET', { timeout: 15_000 });
  await tab.reload({ waitUntil: 'load' });
  await inApp(tab);
  await signOut(tab);
  await atGate(tab);
  await deals;
  await tab.waitForTimeout(500);
  await atGate(tab);
  expect(await tab.evaluate((id) => [localStorage.getItem('propanalytics.reconciled.' + id), localStorage.getItem('propanalytics.v1')], TEST_UID)).toEqual([null, null]);
});

test('S91 start — a slow first load leaves typing alone, and its end is not told to a person who signed out', async ({ context }) => {
  const service = await standIn(context);
  const tab = await open(context);
  await signIn(tab);
  await inApp(tab);
  const loaded = () => tab.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET', { timeout: 15_000 });
  await tab.goto('./js/config.js', { waitUntil: 'load' });
  service.slow = 6000;
  let deals = loaded();
  await tab.goto('./#/p/a', { waitUntil: 'load' });
  await tab.click('.topbar__edit');
  const offer = tab.locator('input[aria-label="Offer price"]');
  await offer.fill('777');
  await deals;
  await tab.waitForTimeout(500);
  await expect(offer).toHaveValue('777');
  await expect(offer).toBeFocused();
  // Signed out before the load ends: what is typed on the sign-in page stays, with no word of the old link.
  await tab.goto('./js/config.js', { waitUntil: 'load' });
  deals = loaded();
  await tab.goto('./?error_code=otp_expired', { waitUntil: 'load' });
  await inApp(tab);
  await signOut(tab);
  await atGate(tab);
  await tab.getByLabel('Email').fill('me@exam');
  await deals;
  await tab.waitForTimeout(500);
  await expect(tab.getByLabel('Email')).toHaveValue('me@exam');
  await expect(tab.locator('.toast.err')).toHaveCount(0);
});

test('S91 start — signing out and straight back in during a slow first load sets the account up once', async ({ context }) => {
  const service = await standIn(context);
  const tab = await open(context);
  await signIn(tab);
  await inApp(tab);
  const sent = [];
  tab.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('rest/v1/properties')) sent.push(service.loads); });
  service.loads = 0;
  tab.on('response', (r) => { if (r.url().includes('rest/v1/properties') && r.request().method() === 'GET') service.loads += 1; });
  await context.addInitScript((id) => { localStorage.removeItem('propanalytics.reconciled.' + id); }, TEST_UID);
  service.deal = null;                                  // an account that never held a deal gets the samples
  service.slow = 8000;
  await tab.reload({ waitUntil: 'load' });
  await inApp(tab);
  await signOut(tab);
  await atGate(tab);
  await signIn(tab);                                    // the sign-in page stays until the deals are in
  await expect.poll(() => service.loads, { timeout: 20_000 }).toBeGreaterThan(1);
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  expect(sent.filter((loads) => loads < 2)).toEqual([]);   // not on the first load's answer, which was from before the sign-out
});

test('S91 sign out — a password save still on its way does not sign anyone in again', async ({ context }) => {
  const service = await standIn(context);
  const tab = await openLink(context);
  await onForm(tab);
  service.slowSave = 4000;
  const answer = tab.waitForResponse((r) => r.request().method() === 'PUT', { timeout: 15_000 });
  await box(tab).fill('a brand new one');
  await save(tab).click();
  await notNow(tab).click();
  await inApp(tab);
  await signOut(tab);
  await atGate(tab);
  await answer;
  await tab.waitForTimeout(500);
  expect(await tab.evaluate((k) => localStorage.getItem(k), SESSION)).toBeNull();
  await tab.reload({ waitUntil: 'load' });
  await atGate(tab);
});

test('S91 reset link — a dead one is explained though the tab is looked at again while the deals load', async ({ context }) => {
  const service = await standIn(context);
  const tab = await open(context);
  await signIn(tab);
  await inApp(tab);
  await tab.goto('./js/config.js', { waitUntil: 'load' });
  service.slow = 2000;
  const asked = tab.waitForRequest((r) => r.url().includes('rest/v1/properties'));
  await tab.goto('./?error_code=otp_expired', { waitUntil: 'load' });
  await asked;
  await tab.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await inApp(tab);
  await expect(tab.locator('.toast.err')).toContainText('That link no longer works');
  // With the deals not loading either, both are said.
  service.slow = 0;
  await context.route('**/rest/v1/properties**', (r) => r.abort());
  await tab.goto('./js/config.js', { waitUntil: 'load' });
  await tab.goto('./?error_code=otp_expired', { waitUntil: 'load' });
  await expect(tab.locator('.toast.err')).toHaveText(/That link no longer works.*Couldn't load your account/, { timeout: 15_000 });
});

for (const refused of [false, true]) {
  test(`S91 sign out — a password save still on its way leaves a newer sign-in alone, ${refused ? 'refused' : 'accepted'}`, async ({ context }) => {
    const service = await standIn(context);
    const tab = await openLink(context);
    await onForm(tab);
    const other = await open(context);
    await inApp(other);
    service.slowSave = 5000;
    if (refused) service.refuse = 'New password should be different from the old password.';
    const answer = tab.waitForResponse((r) => r.request().method() === 'PUT', { timeout: 15_000 });
    await box(tab).fill('a brand new one');
    await save(tab).click();
    await signOut(other);
    await atGate(other);
    await signIn(other, 'other@example.com');
    await expect(other.locator('.account__email')).toHaveText('other@example.com');
    const newer = await other.evaluate((k) => JSON.parse(localStorage.getItem(k)).access_token, SESSION);
    await answer;
    await other.waitForTimeout(700);
    expect(await other.evaluate((k) => JSON.parse(localStorage.getItem(k)).access_token, SESSION)).toBe(newer);
    expect(service.signOuts).toBe(1);
    await other.reload({ waitUntil: 'load' });
    await expect(other.locator('.account__email')).toHaveText('other@example.com');
  });
}

test('S91 reset link — a slow save for one account leaves the form of another, opened meanwhile, as it is', async ({ context }) => {
  const service = await standIn(context);
  const first = await openLink(context);
  await onForm(first);
  service.slowSave = 4000;
  const answer = first.waitForResponse((r) => r.request().method() === 'PUT', { timeout: 15_000 });
  await box(first).fill('a brand new one');
  await save(first).click();
  service.linkFor = OTHER_UID;
  const second = await openLink(context, 'two');
  await onForm(second);
  await box(second).fill('for the other');
  await answer;
  await second.waitForTimeout(1500);
  await onForm(second);
  await expect(box(second)).toHaveValue('for the other');
  await second.reload({ waitUntil: 'load' });   // the save was another account's: this one still has to be asked
  await onForm(second);
  await box(second).fill('for the other');
  await save(second).click();
  await inApp(second);
  await expect(second.locator('.account__email')).toHaveText('other@example.com');
  expect(service.saved).toEqual([[TEST_UID, 'a brand new one'], [OTHER_UID, 'for the other']]);
});

test('S91 reset link — signed out elsewhere just after Not now, what is typed on the sign-in page stays', async ({ context }) => {
  const service = await standIn(context);
  const tab = await openLink(context);
  await onForm(tab);
  const other = await open(context);
  await inApp(other);
  service.slow = 6000;
  await notNow(tab).click();
  await signOut(other);
  await atGate(tab);
  await tab.getByLabel('Email').fill('me@exam');
  await tab.waitForTimeout(3500);
  await expect(tab.getByLabel('Email')).toHaveValue('me@exam');
});

test('S91 sign out — waiting on a renewal that fails, it leaves a sign-in made meanwhile in another tab alone', async ({ context }) => {
  test.slow();
  const service = await standIn(context);
  const tab = await open(context), other = await open(context);
  await signIn(tab);
  await inApp(tab);
  await inApp(other);
  service.renewDown = true;
  await dueForRenewal(tab);
  await signOut(tab);
  await expect(tab.locator('.toast', { hasText: 'Signing out…' })).toBeVisible();
  await other.evaluate(async () => { const m = await import(new URL('js/supabase.js', document.baseURI).href); await m.signIn('other@example.com', 'x'); });
  await expect(other.locator('.account__email')).toHaveText('other@example.com', { timeout: 45_000 });
  await tab.waitForFunction(() => performance.now() > 45_000, null, { timeout: 50_000 });   // the renewal is given up by then
  await expect(other.locator('.account__email')).toHaveText('other@example.com');
  await expect(tab.locator('.account__email')).toHaveText('other@example.com');
  expect(service.signOuts).toBe(0);
});

test('S91 reset link — the same password saved in two tabs: the slower one, refused, does not say it was not changed', async ({ context }) => {
  const service = await standIn(context);
  const slow = await openLink(context);
  await onForm(slow);
  const quick = await openLink(context, 'two');
  await onForm(quick);
  service.slowSave = 3000;
  const answer = slow.waitForResponse((r) => r.request().method() === 'PUT', { timeout: 15_000 });
  await box(slow).fill('a brand new one');
  await save(slow).click();
  await expect(save(slow)).toHaveText('Saving…');
  await slow.waitForTimeout(300);                        // its save is on the way
  service.slowSave = 0;
  await box(quick).fill('a brand new one');
  await save(quick).click();
  await inApp(quick);
  await inApp(slow);
  service.refuse = 'New password should be different from the old password.';
  await answer;
  await slow.waitForTimeout(500);
  await expect(slow.locator('.toast.err')).toHaveCount(0);
});

test('S91 start — with this browser\'s storage blocked, the sign-in is still known to the page and Sign out ends it', async ({ context }) => {
  const service = await standIn(context);
  await context.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
  const tab = await open(context);
  await signIn(tab);
  await inApp(tab);
  const held = () => tab.evaluate(async () => { const m = await import(new URL('js/supabase.js', document.baseURI).href); const s = m.heldSession(); return s && s.user.id; });
  expect(await held()).toBe(TEST_UID);
  service.renewDown = true;
  await signOut(tab);
  await atGate(tab);
  expect(await held()).toBeNull();
});

test('S92 The first sign-in\'s question closes in every tab with its sign-in, and the next account gets its own', async ({ context }) => {
  const service = await standIn(context, { asked: false });
  await context.addInitScript((deal) => {
    if (window.origin !== 'null') localStorage.setItem('propanalytics.v1', JSON.stringify([deal]));
  }, { ...sampleProperty(), id: 'local', name: 'Kept here' });
  const ask = (tab) => tab.locator('dialog.upload-modal[open]');
  const first = await open(context);
  await signIn(first);
  await expect(ask(first)).toBeVisible();
  const second = await open(context);
  await expect(ask(second)).toBeVisible();
  // Someone else signs in, in the second tab: each tab closes the old question and asks the new account's.
  await first.evaluate(() => { window.asked = document.querySelector('dialog.upload-modal'); });
  await second.evaluate(async () => { const m = await import(new URL('js/supabase.js', document.baseURI).href); m.signIn('other@example.com', 'x'); });   // not waited for: it ends with the question
  await expect(first.locator('.account__email')).toHaveText('other@example.com');
  await expect.poll(() => first.evaluate(() => window.asked.isConnected)).toBe(false);
  await expect(ask(first)).toHaveCount(1);
  await ask(first).getByRole('button', { name: 'Not now' }).click();
  await expect(ask(first)).toHaveCount(0);
  // Signed out in one tab, it goes in the other.
  await expect(ask(second)).toBeVisible();
  expect(service.written.filter(([, body]) => body.includes('Kept here'))).toEqual([]);
  await signOut(first);
  await atGate(second);
  await expect(ask(second)).toHaveCount(0);
  // Back in as the first, who never answered: asked again, and the deal goes to that account only.
  await signIn(first);
  await ask(first).locator('.btn-primary').click();
  await expect.poll(() => service.written.filter(([, body]) => body.includes('Kept here')).map(([id]) => id)).toEqual([TEST_UID]);
});

test('S92 The first sign-in\'s question answered in two tabs moves each deal once', async ({ context }) => {
  const service = await standIn(context, { asked: false });
  await context.addInitScript((deal) => {
    if (window.origin !== 'null') localStorage.setItem('propanalytics.v1', JSON.stringify([deal, { ...deal, id: 'local2', name: 'Kept too' }]));
  }, { ...sampleProperty(), id: 'local', name: 'Kept here' });
  const move = (tab) => tab.locator('dialog.upload-modal[open] .btn-primary');
  const first = await open(context);
  await signIn(first);
  await expect(move(first)).toBeVisible();
  const second = await open(context);
  await expect(move(second)).toBeVisible();
  await move(first).click();
  const done = () => first.evaluate((id) => localStorage.getItem('propanalytics.reconciled.' + id), TEST_UID);
  await expect.poll(done).toMatch(/^\d{4}-/);
  await move(second).click();
  await expect(second.locator('dialog')).toHaveCount(0);
  await second.waitForTimeout(500);
  for (const name of ['Kept here', 'Kept too']) expect(service.written.filter(([, body]) => body.includes(name))).toHaveLength(1);
  expect(await done()).toMatch(/^\d{4}-/);
});

test('S96 Lost answer — a new password saved but not heard of says saved when pressed again', async ({ context }) => {
  await standIn(context);
  let saves = 0;
  await context.route('**/auth/v1/user**', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    return (saves += 1) === 1 ? route.abort()   // saved, and the line dropped
      : route.fulfill(json(422, { error_code: 'same_password', msg: 'New password should be different from the old password.' }));
  });
  const link = await openLink(context);
  await onForm(link);
  await box(link).fill('a brand new one');
  await save(link).click();
  await expect(link.locator('.authgate .inline-msg.err')).toContainText('Network error');
  await save(link).click();
  await expect(link.locator('.toast')).toHaveText('New password saved.');
  await inApp(link);
});

test('S96 Lost answer — the old password typed as new, with nothing lost, is still refused', async ({ context }) => {
  const service = await standIn(context);
  service.refuse = 'New password should be different from the old password.';
  const link = await openLink(context);
  await onForm(link);
  await box(link).fill('the one I have');
  for (let i = 0; i < 2; i += 1) {
    await save(link).click();
    await expect(link.locator('.authgate .inline-msg.err')).toHaveText(service.refuse);
  }
});

test('S96 Lost answer — another password typed after a lost save is not taken as saved', async ({ context }) => {
  await standIn(context);
  let saves = 0;
  await context.route('**/auth/v1/user**', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    return (saves += 1) === 1 ? route.abort()   // this one never arrived
      : route.fulfill(json(422, { error_code: 'same_password', msg: 'New password should be different from the old password.' }));
  });
  const link = await openLink(context);
  await onForm(link);
  await box(link).fill('a brand new one');
  await save(link).click();
  await expect(link.locator('.authgate .inline-msg.err')).toContainText('Network error');
  await box(link).fill('the one I have');
  await save(link).click();
  await expect(link.locator('.authgate .inline-msg.err')).toHaveText('New password should be different from the old password.');
});
