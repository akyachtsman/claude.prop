// account.js — auth flow + topbar account UI. Owns the sign-in/out lifecycle,
// the first-sign-in reconcile (offer-to-upload + gap-seed), the initial cloud
// fetch, and the offline read-only state. Everything routes through store's
// stable interface; views are untouched.

import { signIn, signUp, resetPassword, updatePassword, signOut, getSession, heldSession, onAuthChange, openLink } from './supabase.js';
import { SIGN_UPS_OPEN } from './config.js';
import { cloudOps, fileOps, prospectOps, shareOps } from './cloud.js';
import * as store from './store.js';
import { el, clear, toast, busy, within, houseDialog, field, cancelButton, primaryButton } from './dom.js';
import { sampleProperty, demoProperties } from './sample.js';
import { missingFixtures } from './reconcile.js';

const slot = document.getElementById('topbar-account');
const banner = document.getElementById('offline-banner');
let rerender = () => {};      // set by init() — re-renders the current view
let linkFailed = null;        // why the emailed link this tab was opened with did not work, until the person has seen it and moved on

// ── first-sign-in reconcile (D6 fixed order: upload wins, then gap-seed) ────
function fixtures() { return [sampleProperty(), ...demoProperties()]; }

// Re-entry guard (synchronous): the upload prompt awaits a user click, and the
// localStorage "done" flag is only written afterwards — so if two auth events
// (INITIAL_SESSION + SIGNED_IN, or a double SIGNED_IN) each call reconcile before
// the first resolves, both would stack an identical modal. Claim the uid up front
// so only the first call ever runs.
const reconciledUids = new Set();

async function reconcile(uid) {
  if (reconciledUids.has(uid)) return;
  reconciledUids.add(uid);

  // A date once done. Until then, the ids of the deals already moved in, so a second try
  // never puts the local copy of one over what was changed in the account since.
  const RECON_KEY = 'propanalytics.reconciled.' + uid;
  // Every tab of this browser writes it, so it is read again at each use. Null: done.
  const moved = () => {
    try {
      const kept = localStorage.getItem(RECON_KEY);
      return kept && !kept.startsWith('[') ? null : JSON.parse(kept || '[]');
    } catch (e) { return []; }
  };
  if (!moved()) return;
  const note = (value) => { try { localStorage.setItem(RECON_KEY, value); } catch (e) { /* asked again next time */ } };
  const save = async (d) => {
    const rec = store.save(d, { asNew: true });
    const landed = !!rec && await store.landed(rec.id);
    const before = landed && moved();
    if (before) note(JSON.stringify([...before, rec.id]));
    return landed;
  };

  // Samples are for an account that never held anything: one deleted on another device stays deleted.
  const fresh = !store.list().length && !store.settings();
  // What this device holds and the account was not given: once done in another tab, what it does not hold.
  const waiting = () => { const ids = moved(); return store.readLocalDeals().filter((d) => (ids ? !ids.includes(d.id) : !store.get(d.id))); };
  const localDeals = waiting();
  const sent = [];
  if (localDeals.length) {
    const upload = await confirmUpload(localDeals.length);
    if (store.sessionUid() !== uid) { reconciledUids.delete(uid); return; }   // signed out under the question
    if (upload) sent.push(...waiting().map(save));   // user copies win
  }
  // Seed only fixture ids the account is missing, so an uploaded/edited copy is
  // never overwritten and a fresh account still gets its samples.
  if (fresh) sent.push(...missingFixtures(store.list(), fixtures()).map(save));

  // Not waited for: the deals are on the screen meanwhile. What did not reach the account is
  // offered again at the next sign-in.
  Promise.all(sent).then((landed) => {
    if (landed.every(Boolean)) note(new Date().toISOString()); else reconciledUids.delete(uid);
  });
}

// The house dialog (design.md §10): "Move them in" is the act; Not now, ×, Esc
// and the backdrop all leave the local copy where it is.
function confirmUpload(n) {
  const move = primaryButton(`Move ${n === 1 ? 'it' : 'them'} in`);
  const d = houseDialog({
    title: 'Move your local deals in?', className: 'upload-modal',
    body: [el('p', { text:
      `You have ${n} propert${n === 1 ? 'y' : 'ies'} saved on this device. Copy ${n === 1 ? 'it into your account so it syncs' : 'them into your account so they sync'} everywhere? Your local copy is kept either way.` })],
    footer: [cancelButton('Not now'), move],
  });
  move.addEventListener('click', () => d.close(true));
  return d.done.then((v) => v === true);
}

// ── apply a session to the store (initial fetch + reconcile) ────────────────
// A sign-in made in another tab can be told here a moment before this tab can read it from
// the browser's storage, where every request looks for it. Wait for it, a second at most.
async function readable(uid) {
  for (let i = 0; i < 20; i += 1) {
    const held = heldSession();
    if (held && held.user.id === uid) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}
async function applySession(session, gone) {
  if (!session || !session.user) { store.setSession(null); return; }
  store.setSession(session, cloudOps, { notify: toast, onAuthLost, onResync });
  try {
    await readable(session.user.id);
    if (gone()) return;
    await within(store.fetchAll(), () => {  // initial cloud pull → cache
      if (!gone()) toast('No answer from your account yet, so these are the deals saved on this device.', { error: true });
    });
    if (gone()) return;
  } catch (e) {
    if (gone()) return;
    if (e && e.isAuth) { onAuthLost(); return; }   // expired session → sign out, don't reconcile
    toast(`${linkFailed ? `${linkFailed} ` : ''}Couldn't load your account, so these are the deals saved on this device.`, { error: true });
    linkFailed = null;   // one message shows at a time, so it said both
    return;   // the reconcile needs the account's real rows; the next sign-in runs it
  }
  await reconcile(session.user.id);
}

// Make `session` this tab's: the account with its deals, or signed out. Resolves to whether it still
// is: a sign-out or a sign-in meanwhile, the same account's too, leaves the rest to the later call.
let turn = 0;
async function useSession(session) {
  const mine = turn += 1, gone = () => mine !== turn;
  const before = store.sessionUid();
  if (before && before !== (session && session.user.id)) {   // its windows and deals go with it
    [...document.querySelectorAll('dialog[open]')].reverse().forEach((d) => window.House.dialog.close(d));   // the top one first
    store.forgetAccounts(session && session.user.id);
  }
  let ready;
  if (session) ready = applySession(session, gone); else store.forgetAccounts();
  renderControl(session);                     // Sign out and the offline notice are there while the deals load
  refreshOnline();
  await ready;
  return !gone();
}

// The Targets page's account access: an expired session signs out here, as it
// does for a deal, and every failure still reaches the page.
const signedInOnly = (run) => async (...args) => {
  try { return await run(...args); }
  catch (e) { if (e && e.isAuth) await onAuthLost(); throw e; }
};
export const prospects = { fetchAll: signedInOnly(prospectOps.fetchAll), countNew: signedInOnly(prospectOps.countNew), update: signedInOnly(prospectOps.update) };
// Making and ending a report's link needs the account; reading one does not.
export const shares = { list: signedInOnly(shareOps.list), create: signedInOnly(shareOps.create), remove: signedInOnly(shareOps.remove), read: shareOps.read };
// The files kept with the deals, for js/filestore.js.
export const files = { send: signedInOnly(fileOps.send), addresses: signedInOnly(fileOps.addresses), remove: signedInOnly(fileOps.remove), removeAll: signedInOnly(fileOps.removeAll) };

// store calls this when a write-through hits a 401 (session expired mid-edit).
function onAuthLost() {
  toast('Signed out. Sign in again to keep saving.', { error: true });
  return signOut();                         // clears tokens → fires SIGNED_OUT → switch to local
}

// ── topbar control ──────────────────────────────────────────────────────────
function renderControl(session) {
  clear(slot);
  if (session && session.user) {
    slot.appendChild(el('span', { class: 'account__email', text: session.user.email }));
    slot.appendChild(el('button', { class: 'menu-item', type: 'button', text: 'Sign out',
      onclick: async (e) => {
        // The menu closes on the press, so the words go in a toast as well.
        const said = toast('Signing out…'), done = busy(e.currentTarget, 'Signing out…', {
          onLimit: () => { toast('No answer came, so you may still be signed in. Try again.', { error: true }); return false; },
        });
        const r = await signOut();
        done();
        if (!r.ok && store.backendKind() === 'cloud') toast("Couldn't sign out. Check your connection and try again.", { error: true });
        else said.remove();
      } }));
  }
  // Logged out: nothing here — the full-page auth gate owns sign-in.
}

// ── a new password, after the emailed link ──────────────────────────────────
// Only the tab the link opened (or a copy of it) has the form, and it asks for one account.
// The tab's other business waits: it opens the deals once the form ends, which it does when
// the password is saved here or in another tab, by Not now, or when the account signs out or
// gives way to another one. Every form has Not now, so no tab depends on another to get out.
const RESET_KEY = 'propanalytics.reset';           // this tab's, so a reload keeps the form
const RESET_DONE = 'propanalytics.resetDone';      // this browser's last sign-out and, by account, last saved password: a tab asleep then does not ask again
let resetting = null;         // the account id the form is for, or null
let updated = false;          // a password was saved, here or in another tab, since this one was sent
let resetCard = null;         // the form itself, kept so drawing the page again never empties it

function startReset(uid) {
  resetting = uid;
  try { sessionStorage.setItem(RESET_KEY, JSON.stringify({ uid, at: Date.now() })); } catch (e) { /* a reload then opens the deals */ }
}
// The account this tab still has to ask for, unless its form was ended since.
function keptReset() {
  try {
    const { uid, at } = JSON.parse(sessionStorage.getItem(RESET_KEY)) || {};
    const ended = (key) => Number(localStorage.getItem(key));
    return at > ended(RESET_DONE) && at > ended(`${RESET_DONE}.${uid}`) ? uid : null;
  } catch (e) { return null; }
}
function endReset() {
  resetting = null; resetCard = null;
  try { sessionStorage.removeItem(RESET_KEY); } catch (e) { /* nothing was kept */ }
}
/** Every tab's form for this account, or with none named, for any: a sign-out ends them all. */
function endResets(uid) {
  try { localStorage.setItem(uid ? `${RESET_DONE}.${uid}` : RESET_DONE, String(Date.now())); } catch (e) { /* the tabs awake are told anyway */ }
}
async function leaveReset() {
  if (!resetting) return;                     // another way out was quicker
  endReset();
  let drawn = false;
  const opened = useSession(heldSession()).then(() => { if (drawn) redraw(); });
  const mine = turn;
  // As at start-up, 3 seconds at most: a slow account's deals are drawn when they come, never under typing.
  await Promise.race([opened, new Promise((r) => setTimeout(r, 3000))]);
  drawn = true;
  if (mine === turn || store.sessionUid()) rerender();   // signed out meanwhile: the sign-in page is drawn already
}

// Back to a page the browser had put to sleep: it was told nothing meanwhile.
window.addEventListener('pageshow', (e) => { if (e.persisted && resetting && !keptReset()) leaveReset(); });

/** True whenever the full-page auth screen (sign in / reset) should be shown
 *  instead of the app: logged out, or choosing a new password. */
export function needsAuthScreen() {
  return !!resetting || store.backendKind() !== 'cloud';
}

/** Full-page auth screen — the only thing a logged-out visitor sees. Renders the
 *  set-new-password form after a reset link, else the email+password gate. */
export function renderAuthScreen(host) {
  return resetting ? renderReset(host) : renderGate(host);
}

// The sign-in wall's one card (a house .card on the house page), brand on top.
function authCard(host, children) {
  clear(host);
  host.appendChild(el('div', { class: 'authgate' }, [
    el('div', { class: 'card authgate__card' }, [el('div', { class: 'authgate__brand', text: 'Property Analytics' }), ...children]),
  ]));
}

const MIN_PASSWORD = 12;   // as in Supabase's Email provider settings

// The gate's three modes: the words, the password field's autocomplete (none:
// the field is hidden) and the links to the other modes.
const GATE_MODES = {
  signin: {
    title: 'Sign in to your portfolio',
    sub: 'Enter your email and password to reach your deals on any device.',
    autocomplete: 'current-password', button: 'Sign in',
    links: [...(SIGN_UPS_OPEN ? [['Create an account', 'signup']] : []), ['Forgot password?', 'forgot']],
  },
  signup: {
    title: 'Create your account',
    sub: `Choose an email and a password (at least ${MIN_PASSWORD} characters). Your deals sync to this account.`,
    autocomplete: 'new-password', button: 'Create account',
    links: [['Have an account? Sign in', 'signin']],
  },
  forgot: {
    title: 'Reset your password',
    sub: 'Enter your email and we’ll send a link to set a new password.',
    autocomplete: null, button: 'Send reset link',
    links: [['Back to sign in', 'signin']],
  },
};

// Email + password gate with three modes: sign in / create account (only while SIGN_UPS_OPEN) / forgot.
// House form (design.md §12): each field's label sits above it; an error sits
// under the field it is about, and the result of a send under the button (§18);
// the button says what it is doing while it works (§4).
function renderGate(host) {
  const H = window.House;
  let mode = 'signin';
  const email = el('input', { class: 'input', type: 'email', placeholder: 'you@example.com', autocomplete: 'email' });
  const password = el('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const pwField = field('Password', password);
  pwField.classList.add('authgate__pw');
  const title = el('h1', { class: 'authgate__title' });
  const sub = el('p', { class: 'authgate__sub' });
  const submitBtn = el('button', { class: 'btn btn-primary authgate__send', type: 'button' });
  const links = el('div', { class: 'authgate__links' });

  const say = (target, text, kind = 'err') => H.message(target, text, { kind });
  const hush = () => { say(email, ''); say(password, ''); say(submitBtn, ''); };
  const linkTo = (label, to) => el('button', { class: 'link-action authgate__link', type: 'button', text: label,
    onclick: () => { linkFailed = null; mode = to; paint(); email.focus(); } });

  function paint() {
    hush(); submitBtn.disabled = false;
    const m = GATE_MODES[mode];
    title.textContent = m.title;
    sub.textContent = m.sub;
    pwField.hidden = !m.autocomplete;   // the reset form asks for the email alone
    if (m.autocomplete) password.setAttribute('autocomplete', m.autocomplete);
    submitBtn.textContent = m.button;
    links.replaceChildren(...m.links.map(([label, to]) => linkTo(label, to)));
  }

  let unsure = '';   // what a Create account that nothing has answered for was sent with
  async function submit() {
    if (submitBtn.disabled) return;
    linkFailed = null;
    hush();
    const addr = email.value.trim();
    if (!addr) { say(email, 'Enter your email.'); email.focus(); return; }
    if (mode !== 'forgot' && !password.value) { say(password, 'Enter your password.'); password.focus(); return; }
    if (mode === 'signin') {
      const done = busy(submitBtn, 'Signing in…');
      const r = await signIn(addr, password.value);
      if (!r.ok) { done(); say(submitBtn, r.error || 'Could not sign in.'); }
      // success → onAuthChange(SIGNED_IN) renders the app
    } else if (mode === 'signup') {
      if (password.value.length < MIN_PASSWORD) { say(password, `Use at least ${MIN_PASSWORD} characters.`); password.focus(); return; }
      const done = busy(submitBtn, 'Creating account…', {
        why: 'No answer came. Before you try again, check your email and try signing in: the account may be made already.',
      });
      const press = `${addr} ${password.value}`, again = unsure === press;
      unsure = press;
      const r = await signUp(addr, password.value);
      if (!again && !r.lost) unsure = '';
      if (again && r.code === 'user_already_exists') { done(); say(submitBtn, 'Your account is made. Sign in with your password.', 'ok'); }
      else if (!r.ok) { done(); say(submitBtn, r.error || 'Could not create the account.'); }
      else if (r.needsConfirm) { done(); say(submitBtn, `Almost there: confirm your email (${addr}), then sign in.`, 'ok'); }
      // else success → onAuthChange(SIGNED_IN) renders the app
    } else {
      const done = busy(submitBtn, 'Sending…', {
        why: 'No answer came. Check your email before you ask again: the link may be on its way.',
      });
      const r = await resetPassword(addr);
      done();
      if (r.ok) { submitBtn.disabled = true; say(submitBtn, 'Check your email for a link to set a new password.', 'ok'); }
      else if (r.went) say(submitBtn, 'Check your email for a link to set a new password. If it does not open, ask again in a minute.', 'ok');
      else say(submitBtn, r.error || 'Could not send the reset link.');
    }
  }
  submitBtn.addEventListener('click', submit);
  [email, password].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));

  authCard(host, [title, sub, field('Email', email), pwField, submitBtn, links]);
  paint();
  if (linkFailed) {                           // again if the page is drawn again
    say(submitBtn, `${linkFailed} ${SIGN_UPS_OPEN ? 'If it was to confirm your email, just sign in. If not, choose' : 'Choose'} Forgot password? to get a new one.`);
  }
  email.focus();
}

// Set-new-password form, shown in the tab a reset link opened.
function renderReset(host) {
  if (resetCard) { if (!host.contains(resetCard)) host.replaceChildren(resetCard); return; }
  const H = window.House;
  const uid = resetting;
  const password = el('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
  const btn = el('button', { class: 'btn btn-primary authgate__send', type: 'button', text: 'Set new password' });
  const unsure = new Set();   // passwords sent that nothing has said the fate of
  const submit = async () => {
    if (btn.disabled) return;
    H.message(btn, '');
    if (!password.value || password.value.length < MIN_PASSWORD) { H.message(password, `Use at least ${MIN_PASSWORD} characters.`); password.focus(); return; }
    H.message(password, '');
    const done = busy(btn, 'Saving…', {
      why: 'No answer came. Your password may be changed already: try signing in with it before you save again.',
    });
    updated = false;
    const { session, trouble } = await getSession();
    const value = password.value, again = unsure.has(value), mine = !!session && session.user.id === uid;
    if (mine) unsure.add(value);
    const r = mine ? await updatePassword(value)
      : { error: trouble || 'Your sign-in has ended. To get a new link, choose Forgot password? on the sign-in page.' };
    if (mine && !r.lost && !again) unsure.delete(value);
    // "Different from the old password", after this same one got no answer: that save was made.
    if (!r.ok && !(again && r.code === 'same_password')) {
      const why = r.error || 'Could not set the password.';
      if (resetting !== uid) { if (!updated) toast(`Your password was not changed. ${why}`, { error: true }); return; }   // left by Not now meanwhile
      done(); H.message(btn, why); return;
    }
    endResets(uid);
    toast('New password saved.');
    await leaveReset();
  };
  btn.addEventListener('click', submit);
  password.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  authCard(host, [
    el('h1', { class: 'authgate__title', text: 'Set a new password' }),
    el('p', { class: 'authgate__sub', text: `Choose a new password for your account (at least ${MIN_PASSWORD} characters).` }),
    field('New password', password),
    btn,
    el('div', { class: 'authgate__links' }, [
      el('button', { class: 'link-action authgate__link', type: 'button', text: 'Not now, open my deals',
        onclick: (e) => { busy(e.currentTarget, 'Opening…'); leaveReset(); } }),
    ]),
  ]);
  resetCard = host.firstElementChild;
  if (linkFailed) { H.message(btn, `${linkFailed} You can still set a password here.`); linkFailed = null; }
  password.focus();
}

// ── offline read-only state (T19) ───────────────────────────────────────────
function setReadonly(on) {
  banner.hidden = !on;
  document.body.classList.toggle('is-readonly', on);
}
function refreshOnline() {
  // Only meaningful signed in; logged-out local mode is always editable.
  setReadonly(store.backendKind() === 'cloud' && !store.isOnline());
}
window.addEventListener('offline', refreshOnline);
window.addEventListener('online', async () => {
  refreshOnline();
  if (store.backendKind() === 'cloud') {
    try { await store.refresh(); redraw(); } catch (e) { /* stay on cache */ }
  }
});

// Coming back to this tab, or online, picks up edits made on another device. It never
// repaints under an open dialog or a field being typed in: that screen keeps its
// older version, and the store refuses its next save instead of overwriting.
const REFRESH_EVERY_MS = 5000;
let refreshedAt = 0;
let later = null;   // a return too soon after the last fetch looks again when it may
const inDialog = () => !!document.querySelector('dialog[open]');
const isTyping = () => {
  const a = document.activeElement;
  return inDialog() || (!!a && a.matches('input, textarea') && a.value !== a.defaultValue);
};
// `due`: newer data was fetched but not drawn yet, because someone was typing.
let due = false;
function repaintIfDue() {
  if (!due || isTyping()) return;
  due = false;
  rerender({ refresh: true });
}
function redraw() { due = true; repaintIfDue(); }
// A save that failed: the screen still shows what was refused, so it is drawn again
// even under typing. Waiting would only get the next edit refused too.
function onResync() {
  due = true;
  if (inDialog()) return;
  due = false;
  rerender({ refresh: true });
}
async function pickUpChanges() {
  if (document.visibilityState !== 'visible' || store.backendKind() !== 'cloud') return;
  clearTimeout(later);
  const wait = refreshedAt + REFRESH_EVERY_MS - Date.now();
  if (wait > 0) { later = setTimeout(pickUpChanges, wait); return; }
  refreshedAt = Date.now();
  try { await refresh(); } catch (e) { /* stay on cache */ }
  repaintIfDue();
}
/** Read the account again and draw what changed, once nobody is typing. */
export async function refresh() {
  if (await store.refresh()) due = true;
  repaintIfDue();
}
document.addEventListener('visibilitychange', pickUpChanges);
window.addEventListener('focus', pickUpChanges);
// Another tab of this browser saved: it wrote the cache both share, so there is
// nothing left to fetch, only this screen to draw again.
window.addEventListener('storage', (e) => {
  if (!e.key || e.key !== store.cacheKey() || e.newValue === null) return;
  redraw();
});
// Closing the page would lose an edit still on its way to the account.
window.addEventListener('beforeunload', (e) => { if (store.isSaving()) e.preventDefault(); });
// Typing ended, or a dialog closed. Next turn, so its own save goes first.
document.addEventListener('focusout', () => { if (due) setTimeout(repaintIfDue); });
document.addEventListener('close', () => { if (due) setTimeout(repaintIfDue); }, true);

// ── boot ─────────────────────────────────────────────────────────────────────
/** Resolve the session (finishing an emailed link first), apply it, and render the
 *  control — all BEFORE the first router() call (boot ordering, T13). Then
 *  subscribe for later sign-in/out. Returns nothing; call store.backendKind()
 *  after to decide local seeding. */
export async function initAccount({ rerender: rr }) {
  rerender = rr || rerender;

  // Drive the initial apply from the first auth event (INITIAL_SESSION) rather
  // than a separate getSession() call — that avoids a race where getSession
  // resolves null before the persisted session hydrates and the INITIAL_SESSION
  // that carries it gets dropped (which stranded the user on the gate). Boot
  // waits on that first event so the session is applied before the first render.
  let booted = false;
  let openedWith;   // the account this tab opened with, null for none or once signed out; undefined until the library says
  await new Promise((resolve) => {
    const done = () => { if (!booted) { booted = true; resolve(); } };
    const onEvent = async (event, sess) => {
      if (event === 'INITIAL_SESSION' && !sess) {
        // Also what the library says first when it could not renew a sign-in. A tab with the
        // form, or let past it by Not now, is on that account already and stays there.
        const held = heldSession(), here = resetting || store.sessionUid();
        if (held && held.user.id === here) sess = held;
      }
      const uid = sess && sess.user ? sess.user.id : null;
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') openedWith = uid;
      if (event === 'SIGNED_OUT') endResets();
      if (event === 'USER_UPDATED') updated = true;
      if (resetting && uid === resetting) {
        // Whatever is said again about this account, the form stays. A saved password ends it,
        // from any tab; next turn, as the library waits here before it tells whoever saved it.
        if (event === 'USER_UPDATED') setTimeout(leaveReset);
        if (!booted) done();
        else if (!resetCard) rerender();       // a slow link: the sign-in page was drawn first
        return;
      }
      // News of a sign-in, not a new one: nothing to swap. It can even be of an account that has just left.
      if (event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') { if (!booted) done(); return; }
      const formEnds = !!resetting;            // signed out, or another account is in now
      if (formEnds) endReset();
      // PASSWORD_RECOVERY: another tab opened a reset link. The form is that tab's; here it is a sign-in.
      const signedIn = event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY';
      // Supabase repeats SIGNED_IN every time the tab is looked at again, and its first word can come
      // after Not now. The account is already applied then: only look for edits made elsewhere.
      if (!formEnds && (signedIn || event === 'INITIAL_SESSION') && booted && uid && uid === store.sessionUid()) { pickUpChanges(); return; }
      if (formEnds || signedIn || event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') {
        if (uid && openedWith !== undefined && openedWith !== uid) linkFailed = null;   // a sign-in made since then needs no other link
        const atStart = !booted, ready = useSession(sess);
        if (formEnds && booted) rerender();    // the form goes at once, however slow the deals are
        if (!await ready) { done(); return; }
        if (sess && linkFailed) {
          toast(`${linkFailed} To get a new one, sign out and choose Forgot password?`, { error: true });
          linkFailed = null;
        }
        if (!booted) done();
        else if (formEnds || atStart) redraw();   // drawn already with the deals on this device
        else rerender();
        return;
      }
      if (!booted) done();
    };
    openLink().then((link) => {
      if (link && link.resetFor) startReset(link.resetFor);
      else { resetting = keptReset(); linkFailed = (link && link.failed) || null; }
      onAuthChange(onEvent);
    });
    // Safety net: never hang boot if no auth event arrives (treat as logged out).
    setTimeout(done, 3000);
  });
}
