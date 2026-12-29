// filestore.js — the kept files of the account that is signed in (FR-65): sending one,
// the short-lived address each opens at, and deleting. Views use this, never the
// storage itself. js/app.js hands it the account's own operations at start.

import { TYPES, pathFor, pathsOf, photoPath, withoutFiles } from './dealfiles.js';

let ops = null, uidNow = () => null, deals = null;
/** `files` is js/account.js `files`; `uid()` the signed-in account's id, or null;
 *  `store` is js/store.js, which knows what each saved deal names, with a refresh() that
 *  also redraws the page when something changed. */
export function useFiles(files, uid, store) {
  ops = files; uidNow = uid; deals = store;
  window.addEventListener('online', sweep);
  // Closing the page would end a file on its way.
  window.addEventListener('beforeunload', (e) => { if (sending) e.preventDefault(); });
}
export const canKeep = () => !!ops && !!uidNow();

// An address works for an hour (js/cloud.js); one is used for 50 minutes, then asked for again.
const FRESH = 50 * 60 * 1000;
const known = new Map();   // path -> { url, until }
// A page of cards asks for one photo at a time: what is asked together goes as one request.
let batch = null;
function sign(paths) {
  if (!batch) {
    const mine = { paths: new Set() };
    mine.answer = Promise.resolve().then(() => { batch = null; return ops.addresses([...mine.paths]); });
    batch = mine;
  }
  paths.forEach((p) => batch.paths.add(p));
  return batch.answer;
}
/** Where each path opens now: a Map path -> address, without those that are no longer there. */
export async function addressesOf(paths) {
  const now = Date.now(), ask = [...new Set(paths)].filter((p) => !(known.get(p) && known.get(p).until > now));
  if (ask.length && canKeep()) for (const [path, url] of await sign(ask)) known.set(path, { url, until: now + FRESH });
  return new Map(paths.filter((p) => known.get(p) && known.get(p).until > now).map((p) => [p, known.get(p).url]));
}

const retries = new WeakMap();   // image -> asks once more for what it shows
/** Show a photo of the deal in `img`: a web address at once, a kept file once its
 *  address is known. One that cannot be shown, asked for once more with a new address,
 *  tells the image so, as a dead link does. */
export function showPhoto(img, ref) {
  const path = photoPath(ref);
  img.dataset.photo = ref;
  if (!path) { img.src = ref; return; }
  img.removeAttribute('src');
  const still = () => img.dataset.photo === ref;   // the viewer may have stepped on
  let tried = false;
  const again = () => {
    if (tried) return false;
    tried = true; known.delete(path); setTimeout(load, 1000);
    return true;
  };
  const load = () => addressesOf([path]).then((at) => { if (still()) { if (at.has(path)) img.src = at.get(path); else img.dispatchEvent(new Event('error')); } },
    () => { if (still() && !again()) img.dispatchEvent(new Event('error')); });
  // Before the image's own listeners, which take it off the page. One a picture, whatever it showed before.
  if (!retries.has(img)) img.addEventListener('error', (e) => { if (e.isTrusted && retries.get(img)()) e.stopImmediatePropagation(); }, true);
  retries.set(img, () => still() && again());
  load();
}

let sending = 0;   // files on their way
/** Send one file into the deal's folder: { path, name, size, on }, what the deal keeps.
 *  Throws `isAuth` when the account was signed out meanwhile. */
export async function keepFile(dealId, { blob, kind, name }, onPart) {
  const uid = uidNow(), signedOut = () => Object.assign(new Error('Signed out'), { isAuth: true });
  if (!uid) throw signedOut();
  const path = pathFor(uid, dealId, kind);
  sending += 1;
  try { await ops.send(path, blob, TYPES[kind], onPart); }
  catch (e) { takeBack(dealId, [path]); throw e; }   // it may have arrived and only the answer been lost
  finally { sending -= 1; }
  // Signed out while it was sent: nothing can be saved to name it.
  if (uidNow() !== uid) { takeBack(dealId, [path]); throw signedOut(); }
  sweep();
  return { path, name, size: blob.size, on: new Date().toLocaleDateString('en-CA') };
}

const gone = new Set();   // deleted since the page was opened
/** Delete these for good. */
async function deleteFiles(paths) {
  if (!paths.length) return;
  await ops.remove(paths);
  paths.forEach((p) => { gone.add(p); known.delete(p); });
}
// Files that may be in the account with no deal naming them: path -> the deal's id.
const unsure = new Map();
/** Delete those of them that the account's own record does not name. One that cannot be
 *  asked about or deleted now stays here, and is tried again after the next upload that
 *  works and when the connection comes back, for as long as the page is open. */
async function sweep() {
  const mine = `${uidNow()}/`, asked = [...unsure].filter(([path]) => path.startsWith(mine));   // another account's wait for it
  if (!asked.length || !canKeep()) return;
  // refresh() waits for the saves on their way, so this is what the account holds,
  // unless more kept coming.
  if (!await deals.refresh().then(() => deals.isOnline() && !deals.isSaving(), () => false)) return;
  if (mine !== `${uidNow()}/`) return;   // signed out meanwhile
  const named = (path, id) => { const deal = deals.get(id); return !!deal && pathsOf(deal).includes(path); };
  const [stay, go] = [true, false].map((on) => asked.filter(([path, id]) => named(path, id) === on).map(([path]) => path));
  stay.forEach((p) => { unsure.delete(p); gone.delete(p); });
  try { await deleteFiles(go); go.forEach((p) => unsure.delete(p)); }
  catch (e) { console.warn('Unused files left in storage', e); }
}
/** Take back files sent for a change to this deal that was not saved. */
export function takeBack(dealId, paths) {
  paths.forEach((p) => unsure.set(p, dealId));
  return sweep();
}
/** Call straight after saving a deal, refused or not: `off` was taken off it, `kept` was
 *  sent for it. Throws when the save landed and a file taken off is still in the account. */
export async function settleFiles(dealId, { kept = [], off = [] }) {
  if (!canKeep() || !(kept.length + off.length)) return;
  const landing = deals.landed(dealId), deal = deals.get(dealId), held = new Set(deal ? pathsOf(deal) : []);
  const leaving = off.filter((p) => !held.has(p));
  leaving.forEach((p) => gone.add(p));   // an Undo meanwhile does not name them again
  const landed = await landing;
  if (!landed) leaving.forEach((p) => gone.delete(p));   // the deal may name them still
  else if (deal) {
    try { await deleteFiles(leaving); leaving.length = 0; } catch (e) { /* tried again below */ }
  }
  await takeBack(dealId, [...kept.filter((p) => !(landed && held.has(p))), ...leaving]);
  if (landed && leaving.some((p) => unsure.has(p))) throw new Error('A file taken off is still in the account');
}
/** Delete everything kept for a deal, whatever its record names. */
export const deleteFilesOf = (dealId) => ops.removeAll(uidNow(), dealId);
/** An older state of a deal, without what was deleted since. */
export const sinceDeleted = (p) => withoutFiles(p, gone);

/** A photo ready to send: no side over 2,400 px, as a JPG. One kept `toRead`, such as a
 *  long picture of a rent roll, keeps its size up to what every browser can draw. It
 *  also leaves out what a phone writes into a photo, such as where it was taken. One the
 *  browser cannot draw is refused rather than sent with it. */
const LONGEST = 2400, MOST_DRAWN = 16e6;   // px a side; px in all (Safari on a phone)
export async function readyPhoto(blob, { toRead = false } = {}) {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const { width, height } = bitmap;
  const scale = Math.min(1, toRead ? Math.sqrt(MOST_DRAWN / (width * height)) : LONGEST / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';   // a clear background would turn black in a JPG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const out = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.85); });
  if (!out) throw new Error('The photo could not be drawn');
  return out;
}
