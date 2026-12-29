// account.js — auth flow + topbar account UI. Owns the sign-in/out lifecycle,
// the first-sign-in reconcile (offer-to-upload + gap-seed), the initial cloud
// fetch, and the offline read-only state. Everything routes through store's
// stable interface; views are untouched.

import { signIn, signUp, resetPassword, updatePassword, signOut, getSession, onAuthChange } from './supabase.js';
import { SIGN_UPS_OPEN } from './config.js';
import { cloudOps, prospectOps, shareOps } from './cloud.js';
import * as store from './store.js';
import { el, clear, toast, houseDialog, field, cancelButton, primaryButton } from './dom.js';
import { sampleProperty, demoProperties } from './sample.js';
import { missingFixtures } from './reconcile.js';

const slot = document.getElementById('topbar-account');
const banner = document.getElementById('offline-banner');
let rerender = () => {};      // set by init() — re-renders the current view
let recovering = false;       // true while a password-reset link is being completed
// This tab was opened by an emailed link (read before the auth library takes ?code off the address).
let fromLink = new URLSearchParams(location.search).has('code');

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

  const RECON_KEY = 'propanalytics.reconciled.' + uid;
  try { if (localStorage.getItem(RECON_KEY)) return; } catch (e) { /* proceed */ }

  const localDeals = store.readLocalDeals();
  if (localDeals.length) {
    const upload = await confirmUpload(localDeals.length);
    if (upload) localDeals.forEach((d) => store.save(d, { asNew: true }));   // user copies win
  }
  // Seed only fixture ids the account is missing, so an uploaded/edited copy is
  // never overwritten and a fresh account still gets its samples.
  missingFixtures(store.list(), fixtures()).forEach((f) => store.save(f, { asNew: true }));

  try { localStorage.setItem(RECON_KEY, new Date().toISOString()); } catch (e) { /* ignore */ }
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
async function applySession(session) {
  if (!session || !session.user) { store.setSession(null); return; }
  store.setSession(session, cloudOps, { notify: toast, onAuthLost, onResync });
  try {
    await store.fetchAll();                 // initial cloud pull → cache
  } catch (e) {
    if (e && e.isAuth) { onAuthLost(); return; }   // expired session → sign out, don't reconcile
    toast("Couldn't load your account, so these are the deals saved on this device.", { error: true });
    return;   // the reconcile needs the account's real rows; the next sign-in runs it
  }
  await reconcile(session.user.id);
}

// The Targets page's account access: an expired session signs out here, as it
// does for a deal, and every failure still reaches the page.
const signedInOnly = (run) => async (...args) => {
  try { return await run(...args); }
  catch (e) { if (e && e.isAuth) onAuthLost(); throw e; }
};
export const prospects = { fetchAll: signedInOnly(prospectOps.fetchAll), countNew: signedInOnly(prospectOps.countNew), update: signedInOnly(prospectOps.update) };
// Making and ending a report's link needs the account; reading one does not.
export const shares = { list: signedInOnly(shareOps.list), create: signedInOnly(shareOps.create), remove: signedInOnly(shareOps.remove), read: shareOps.read };

// store calls this when a write-through hits a 401 (session expired mid-edit).
function onAuthLost() {
  toast('Signed out. Sign in again to keep saving.', { error: true });
  signOut();                                // clears tokens → fires SIGNED_OUT → switch to local
}

// ── topbar control ──────────────────────────────────────────────────────────
function renderControl(session) {
  clear(slot);
  if (session && session.user) {
    slot.appendChild(el('span', { class: 'account__email', text: session.user.email }));
    slot.appendChild(el('button', { class: 'menu-item', type: 'button', text: 'Sign out',
      onclick: () => signOut() }));
  }
  // Logged out: nothing here — the full-page auth gate owns sign-in.
}

/** True whenever the full-page auth screen (sign in / reset) should be shown
 *  instead of the app: logged out, or mid password-recovery. */
export function needsAuthScreen() {
  return recovering || store.backendKind() !== 'cloud';
}

/** Full-page auth screen — the only thing a logged-out visitor sees. Renders the
 *  set-new-password form during recovery, else the email+password gate. */
export function renderAuthScreen(host) {
  return recovering ? renderRecover(host) : renderGate(host);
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
    onclick: () => { mode = to; paint(); email.focus(); } });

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

  async function submit() {
    if (submitBtn.disabled) return;
    hush();
    const addr = email.value.trim();
    if (!addr) { say(email, 'Enter your email.'); email.focus(); return; }
    if (mode !== 'forgot' && !password.value) { say(password, 'Enter your password.'); password.focus(); return; }
    if (mode === 'signin') {
      const done = H.busy(submitBtn, 'Signing in…');
      const r = await signIn(addr, password.value);
      if (!r.ok) { done(); say(submitBtn, r.error || 'Could not sign in.'); }
      // success → onAuthChange(SIGNED_IN) renders the app
    } else if (mode === 'signup') {
      const done = H.busy(submitBtn, 'Creating account…');
      const r = await signUp(addr, password.value);
      if (!r.ok) { done(); say(submitBtn, r.error || 'Could not create the account.'); }
      else if (r.needsConfirm) { done(); say(submitBtn, `Almost there: confirm your email (${addr}), then sign in.`, 'ok'); }
      // else success → onAuthChange(SIGNED_IN) renders the app
    } else {
      const done = H.busy(submitBtn, 'Sending…');
      const r = await resetPassword(addr);
      done();
      if (r.ok) { submitBtn.disabled = true; say(submitBtn, 'Check your email for a link to set a new password.', 'ok'); }
      else say(submitBtn, r.error || 'Could not send the reset link.');
    }
  }
  submitBtn.addEventListener('click', submit);
  [email, password].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));

  authCard(host, [title, sub, field('Email', email), pwField, submitBtn, links]);
  paint();
  email.focus();
}

// Set-new-password form, shown after the user follows a reset link (recovery).
function renderRecover(host) {
  const H = window.House;
  const password = el('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
  const btn = el('button', { class: 'btn btn-primary authgate__send', type: 'button', text: 'Set new password' });
  const submit = async () => {
    if (btn.disabled) return;
    H.message(btn, '');
    if (!password.value || password.value.length < MIN_PASSWORD) { H.message(password, `Use at least ${MIN_PASSWORD} characters.`); password.focus(); return; }
    H.message(password, '');
    const done = H.busy(btn, 'Saving…');
    const r = await updatePassword(password.value);
    if (!r.ok) { done(); H.message(btn, r.error || 'Could not set the password.'); return; }
    recovering = false;                         // now a full session → load the account + show the app
    const session = await getSession();
    await applySession(session);
    renderControl(session);
    refreshOnline();
    rerender();
  };
  btn.addEventListener('click', submit);
  password.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  authCard(host, [
    el('h1', { class: 'authgate__title', text: 'Set a new password' }),
    el('p', { class: 'authgate__sub', text: `Choose a new password for your account (at least ${MIN_PASSWORD} characters).` }),
    field('New password', password),
    btn,
  ]);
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

// Coming back to this tab picks up edits made on another device. It never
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
  try { if (await store.refresh()) due = true; } catch (e) { /* stay on cache */ }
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
/** Resolve the session (exchanging a magic-link ?code), apply it, and render the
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
  await new Promise((resolve) => {
    const done = () => { if (!booted) { booted = true; resolve(); } };
    const applyAndRender = async (sess) => {
      if (sess) { await applySession(sess); renderControl(sess); }
      else { store.forgetAccounts(); renderControl(null); }
      refreshOnline();
    };
    onAuthChange(async (event, sess) => {
      // A reset link sends PASSWORD_RECOVERY, then INITIAL_SESSION and PASSWORD_RECOVERY again in either
      // order, and tells every open tab. Only the link's own tab asks for the password: its form is drawn
      // once and stays until that is saved. For any other tab it is a sign-in.
      if (event === 'PASSWORD_RECOVERY' && fromLink) {
        fromLink = false;
        recovering = true;
        rerender();
        done();
        return;
      }
      if (recovering && event !== 'SIGNED_OUT') return;
      if (event === 'PASSWORD_RECOVERY') event = 'SIGNED_IN';
      // Supabase repeats SIGNED_IN every time the tab is looked at again. The
      // account is already applied then: only look for edits made elsewhere.
      if (event === 'SIGNED_IN' && booted && sess && sess.user.id === store.sessionUid()) { pickUpChanges(); return; }
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
        await applyAndRender(sess);
        if (!booted) done();
        else if (!recovering) rerender();
        return;
      }
      if (event === 'SIGNED_OUT') {
        recovering = false;
        store.forgetAccounts(); renderControl(null); setReadonly(false);
        booted ? rerender() : done();
        return;
      }
      // TOKEN_REFRESHED / USER_UPDATED: session stays valid, nothing to swap.
      if (!booted) done();
    });
    // Safety net: never hang boot if no auth event arrives (treat as logged out).
    setTimeout(done, 3000);
  });
}
