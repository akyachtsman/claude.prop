// supabase.js — the single Supabase client for the app + thin auth helpers.
//
// Email + password auth. Sign-up/sign-in use the password grant. "Forgot
// password" emails a reset link; clicking it returns to the app with a PKCE
// `?code=` that openLink() exchanges for a session, after which the app collects
// a new password via updatePassword(). `persistSession` keeps the user signed in
// until sign-out. The client library is vendored locally (js/vendor) — no runtime CDN.

import { createClient } from './vendor/supabase-js.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

let asked = null;   // { email, secret }: the latest reset link asked for here that may have gone out
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  global: {
    fetch: (url, init) => {
      if (String(url).includes('/auth/v1/recover')) asked = { email: JSON.parse(init.body).email, secret: kept.getItem(VERIFIER_KEY) };
      return fetch(url, init);
    },
  },
  auth: {
    flowType: 'pkce',
    detectSessionInUrl: false,   // openLink() does it: the library's own way tells every open tab alike
    persistSession: true,
    autoRefreshToken: true,
  },
});

// Where password-reset / email-confirm links return the user. Uses the current
// origin + path so the same build works on GitHub Pages and localhost; both URLs
// must be listed in the Supabase dashboard's Auth → Redirect URLs allowlist.
// Most auth calls answer only { error }: turn that into { ok } / { ok:false, error }.
const OFFLINE = 'Network error — check your connection and try again.';
const retryable = (error) => !!error && error.name === 'AuthRetryableFetchError';   // no answer, or a server fault (it has a status)
const FAULT = 'The account service did not answer properly. Try again in a few minutes.';   // the library's own words for it are "{}"
// `lost`: nothing says whether it was done. `code`: the service's own name for a refusal.
const outcome = ({ error }) => (error ? { ok: false, code: error.code, lost: retryable(error), error: !retryable(error) ? error.message : error.status ? FAULT : OFFLINE } : { ok: true });

function redirectTo() {
  const { origin, pathname } = window.location;
  return origin + pathname;
}

/** Sign in with email + password. Resolves { ok } / { ok:false, error }. */
export async function signIn(email, password) {
  return outcome(await supabase.auth.signInWithPassword({ email, password }));
}

/** Create an account with email + password. If the project requires email
 *  confirmation, no session is returned yet — resolves { ok, needsConfirm:true }.
 *  Otherwise the user is signed in immediately ({ ok, needsConfirm:false }). */
export async function signUp(email, password) {
  const { data, error } = await supabase.auth.signUp({
    email, password, options: { emailRedirectTo: redirectTo() },
  });
  if (error) return outcome({ error });
  return { ok: true, needsConfirm: !data.session };
}

/** Email a password-reset link (returns to the app in recovery mode). */
export async function resetPassword(email) {
  const earlier = asked, before = kept.getItem(VERIFIER_KEY);
  const r = outcome(await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() }));
  // The library drops the link's secret on any error. With no answer the email may be on its
  // way, so its secret stays; a refusal sends none, so an earlier link keeps its own.
  const good = r.lost ? asked !== earlier && asked.secret : !r.ok && before;
  if (good) kept.setItem(VERIFIER_KEY, good);
  if (r.ok || r.lost) return r;
  asked = earlier;
  // Asked again within a minute, the service says to wait: this address's link went out, from here.
  const went = !!earlier && earlier.email === email && earlier.secret === before;
  return went && /only request this after/i.test(r.error || '') ? { ok: true } : r;
}

// Where the library keeps the sign-in, and under what name: this browser's storage, or the page's
// memory when a person blocks it.
const { storage: kept, storageKey: KEY } = supabase.auth;

// What this browser kept for the link it asked for. Read before the library starts work: it
// throws this away along with a sign-in it finds to be over, though the link is still good.
const VERIFIER_KEY = `${KEY}-code-verifier`;
let verifier = null;
try { verifier = kept.getItem(VERIFIER_KEY); } catch (e) { /* nothing is kept here */ }

/** Finish the emailed link this tab was opened with, and take it off the address.
 *  Resolves null (no link), { failed: why }, or { resetFor }: the account whose
 *  password the link is there to change, null for a link that only confirms an email. */
export async function openLink() {
  const here = new URL(window.location.href);
  const code = here.searchParams.get('code');
  if (!code && !here.searchParams.has('error_code') && !here.hash.startsWith('#error=')) return null;
  let answer = {}, broke = null;      // broke: the answer came but could not be kept, as when this browser's storage is full
  try {
    if (code) {
      await supabase.auth.initialize();        // already under way: this only waits for it
      if (verifier && !kept.getItem(VERIFIER_KEY)) kept.setItem(VERIFIER_KEY, verifier);
      answer = await supabase.auth.exchangeCodeForSession(code);
    }
  } catch (e) { broke = e; }
  const url = new URL(window.location.href);
  ['code', 'error', 'error_code', 'error_description'].forEach((k) => url.searchParams.delete(k));
  if (url.hash.startsWith('#error=')) url.hash = '';
  window.history.replaceState(window.history.state, '', url);
  const { session, redirectType } = answer.data || {};
  if (!session) {
    if (broke) return { failed: `That link could not be opened, and it works only once. ${broke.message}` };
    return { failed: !retryable(answer.error) ? 'That link no longer works: it was used, has expired, or was opened in another browser.'
      : `That link could not be opened, and it works only once. ${outcome(answer).error}` };
  }
  return { resetFor: redirectType === 'recovery' ? session.user.id : null };
}

/** Set a new password (used during a recovery session, or any signed-in user). */
export async function updatePassword(password) {
  // When the answer comes the library keeps the sign-in it was asked with again, over whatever
  // replaced it meanwhile, here or in another tab. So listen for that, and put it back.
  const { session: mine } = await getSession();
  let since;   // undefined: nothing; null: signed out; or the newer sign-in
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') since = null;
    else if (session && mine && session.access_token !== mine.access_token) since = session;
  });
  try { return outcome(await supabase.auth.updateUser({ password })); }
  catch (error) { return outcome({ error }); }   // as when this browser's storage is full
  finally {
    data.subscription.unsubscribe();
    const held = heldSession();
    if (since !== undefined && held && mine && held.access_token === mine.access_token) {
      if (since) kept.setItem(KEY, JSON.stringify(since));
      else await signOut();
    }
  }
}

/** Sign out here, in every open tab and at the account service. The library refuses when it cannot
 *  renew the sign-in, after trying for up to half a minute, or at once if that failed within the last
 *  minute; the sign-in then leaves this browser only. */
export async function signOut() {
  const mine = heldSession();
  const { trouble } = await getSession();
  const held = heldSession();
  if (mine && held && held.user.id !== mine.user.id) return { ok: true };   // someone else signed in meanwhile, in another tab
  // One that another tab did renew can be ended as usual.
  if (trouble && (!mine || !held || held.refresh_token === mine.refresh_token)) {
    try { kept.removeItem(KEY); } catch (e) { /* nothing is kept here */ }
  }
  return outcome(await supabase.auth.signOut());
}

/** The sign-in this browser keeps, due for renewal or not; null when logged out. Never waits or asks anyone. */
export function heldSession() {
  try {
    const held = JSON.parse(kept.getItem(KEY));
    return held && held.user ? held : null;
  } catch (e) { return null; }
}

/** { session }, null when logged out. `trouble` says why when the sign-in is still there but could not be renewed just now. */
export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  const session = data ? data.session : null;
  return { session, trouble: !session && retryable(error) ? outcome({ error }).error : null };
}

/**
 * Import a property from a listing URL via the `import-listing` Edge Function.
 * The fetch must be server-side (the browser can't reach listing sites
 * cross-origin), so the function pulls + normalizes the listing and returns a
 * property; the caller saves it through the normal RLS-scoped store.
 * Returns { ok, property } or { ok:false, error }.
 */
export async function importListing(url) {
  const offline = { ok: false, error: OFFLINE };
  const { session, trouble } = await getSession();
  if (!session) return { ok: false, error: trouble || 'Sign in again to import a listing.' };
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/import-listing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ url }),
    });
  } catch { return offline; }
  if (res.status === 401) return { ok: false, error: 'Your sign-in has ended. Choose Sign out, then sign in again to import.' };
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON error body */ }
  if (!res.ok || !data.property) return { ok: false, error: data.error || `Import failed (${res.status}).` };
  return { ok: true, property: data.property };
}

/** Subscribe to auth changes. cb(event, session). Returns an unsubscribe fn. */
export function onAuthChange(cb) {
  const { data } = supabase.auth.onAuthStateChange(cb);
  return () => data.subscription.unsubscribe();
}
