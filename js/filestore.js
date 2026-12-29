// filestore.js — the kept files of the account that is signed in (FR-65): sending one,
// the short-lived address each opens at, and deleting. Views use this, never the
// storage itself. js/app.js hands it the account's own operations at start.

import { TYPES, pathFor, photoPath, withoutFiles } from './dealfiles.js';

let ops = null, uidNow = () => null;
/** `files` is js/account.js `files`; `uid()` the signed-in account's id, or null. */
export function useFiles(files, uid) { ops = files; uidNow = uid; }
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
  await ops.send(path, blob, TYPES[kind], onPart);
  return { path, name, size: blob.size, on: new Date().toLocaleDateString('en-CA') };
}

const gone = new Set();   // deleted since the page was opened
/** Delete these for good. */
export async function deleteFiles(paths) {
  if (!paths.length) return;
  await ops.remove(paths);
  paths.forEach((p) => { gone.add(p); known.delete(p); });
}
/** Delete everything kept for a deal, whatever its record names. */
export const deleteFilesOf = (dealId) => ops.removeAll(uidNow(), dealId);
/** An older state of a deal, without what was deleted since. */
export const sinceDeleted = (p) => withoutFiles(p, gone);

/** A photo ready to send: no side over 2,400 px, as a JPG. That also leaves out what a
 *  phone writes into a photo, such as where it was taken. One the browser cannot draw
 *  is refused rather than sent with it. */
const LONGEST = 2400;
export async function readyPhoto(blob) {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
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
