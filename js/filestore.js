// filestore.js — the kept files of the account that is signed in (FR-65): sending one,
// the short-lived address each opens at, and deleting. Views use this, never the
// storage itself. js/app.js hands it the account's own operations at start.

import { TYPES, pathFor, pathsOf, photoPath, withoutFiles } from './dealfiles.js';

let ops = null, uidNow = () => null, deals = null;
/** `files` is js/account.js `files`; `uid()` the signed-in account's id, or null;
 *  `store` is js/store.js, which knows what each saved deal names. */
export function useFiles(files, uid, store) {
  ops = files; uidNow = uid; deals = store;
  window.addEventListener('online', () => tidy([]));
}
export const canKeep = () => !!ops && !!uidNow();

// An address works for an hour (js/cloud.js); one is used for 50 minutes, then asked for again.
const FRESH = 50 * 60 * 1000;
const known = new Map();   // path -> { url, until }
/** Where each path opens now: a Map path -> address, without those that are no longer there. */
export async function addressesOf(paths) {
  const now = Date.now(), ask = [...new Set(paths)].filter((p) => !(known.get(p) && known.get(p).until > now));
  if (ask.length && canKeep()) for (const [path, url] of await ops.addresses(ask)) known.set(path, { url, until: now + FRESH });
  return new Map(paths.filter((p) => known.get(p) && known.get(p).until > now).map((p) => [p, known.get(p).url]));
}

/** Show a photo of the deal in `img`: a web address at once, a kept file once its
 *  address is known. One that cannot be shown tells the image so, as a dead link does. */
export function showPhoto(img, ref) {
  const path = photoPath(ref);
  img.dataset.photo = ref;
  if (!path) { img.src = ref; return; }
  img.removeAttribute('src');
  const still = () => img.dataset.photo === ref;   // the viewer may have stepped on
  addressesOf([path]).then((at) => { if (still()) { if (at.has(path)) img.src = at.get(path); else img.dispatchEvent(new Event('error')); } },
    () => { if (still()) img.dispatchEvent(new Event('error')); });
}

/** Send one file into the deal's folder: { path, name, size, on }, what the deal keeps. */
export async function keepFile(dealId, { blob, kind, name }, onPart) {
  const path = pathFor(uidNow(), dealId, kind);
  try { await ops.send(path, blob, TYPES[kind], onPart); }
  catch (e) { tidy([path]); throw e; }   // it may have arrived and only the answer been lost
  tidy([]);
  return { path, name, size: blob.size, on: new Date().toLocaleDateString('en-CA') };
}

const gone = new Set();   // deleted since the page was opened
/** Delete these for good. */
export async function deleteFiles(paths) {
  if (!paths.length) return;
  await ops.remove(paths);
  paths.forEach((p) => { gone.add(p); known.delete(p); });
}
/** Take back files sent for a change that was not saved. Nothing names them, so one
 *  that will not go does no harm. It is tried again after the next upload that works,
 *  and when the connection comes back, for as long as the page is open. */
const stuck = new Set();
export async function tidy(paths) {
  paths.forEach((p) => stuck.add(p));
  const all = [...stuck];
  try { await deleteFiles(all); all.forEach((p) => stuck.delete(p)); }
  catch (e) { console.warn('Unused files left in storage', e); }
}
/** Call straight after saving a deal, refused or not. A file is deleted only once the
 *  account's own record does not name it: `off` (taken off the deal) when the save has
 *  reached the account, `kept` (sent for it) when it was refused there or here.
 *  Throws when a file taken off could not be deleted, or may not have been. */
export async function settleFiles(dealId, { kept = [], off = [] }) {
  if (!canKeep() || !(kept.length + off.length)) return;
  const unnamed = (paths) => { const deal = deals.get(dealId), held = new Set(deal ? pathsOf(deal) : []); return paths.filter((p) => !held.has(p)); };
  const landing = deals.landed(dealId), unused = unnamed(kept), leaving = deals.get(dealId) ? unnamed(off) : [];
  leaving.forEach((p) => gone.add(p));   // an Undo meanwhile does not name them again
  if (await landing) { await tidy(unused); await deleteFiles(leaving); return; }
  leaving.forEach((p) => gone.delete(p));
  // The answer may have been lost and not the save, so ask what the account holds, now or
  // once the connection is back.
  const ask = async () => {
    const answered = await deals.refresh().then(() => deals.isOnline(), () => false);
    if (answered && canKeep()) await tidy(unnamed(kept));
    else window.addEventListener('online', ask, { once: true });
    return answered;
  };
  if (await ask() && deals.get(dealId) && unnamed(off).length) throw new Error('The save landed, but its answer did not');
}
/** Delete everything kept for a deal, whatever its record names. */
export const deleteFilesOf = (dealId) => ops.removeAll(uidNow(), dealId);
/** An older state of a deal, without what was deleted since. */
export const sinceDeleted = (p) => withoutFiles(p, gone);

/** A photo ready to send: no side over 2,400 px, as a JPG. One kept `toRead`, such as a
 *  long picture of a rent roll, keeps its size up to what every browser can draw. It also leaves out what a
 *  phone writes into a photo, such as where it was taken. One the browser cannot draw
 *  is refused rather than sent with it. */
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
