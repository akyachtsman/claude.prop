// dealfiles.js — the files kept with a deal: what may be kept, where each goes, and
// how a deal names one (FR-65). Pure (no DOM, no network). The file itself is in the
// account's private storage (supabase/migrations/0008_deal_files.sql, js/cloud.js
// fileOps); the deal holds only { path, name, size, on }, and a photo only its path.

/** The largest file kept; the storage holds the same limit. */
export const MOST_MB = 50;
const MOST = MOST_MB * 1024 * 1024;

const OFFICE = 'application/vnd.openxmlformats-officedocument.';
export const TYPES = {
  pdf: 'application/pdf', xlsx: `${OFFICE}spreadsheetml.sheet`, docx: `${OFFICE}wordprocessingml.document`,
  xls: 'application/vnd.ms-excel', doc: 'application/msword', csv: 'text/csv', txt: 'text/plain',
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
};
const PHOTOS = ['jpg', 'png', 'webp'];

/** The two upload boxes: what each takes, for the picker, in words, and by kind. */
export const DOCUMENTS = { kinds: Object.keys(TYPES), limits: `PDF, Excel, Word, CSV or a photo, up to ${MOST_MB} MB`, not: 'is not a PDF, Excel, Word or CSV file, or a photo' };
export const PICTURES = { kinds: PHOTOS, limits: `JPG, PNG or WebP, up to ${MOST_MB} MB`, not: 'is not a JPG, PNG or WebP photo' };
// The first kinds are named by type too: a phone offers its camera and photos for those.
export const acceptOf = ({ kinds }) => [...kinds.map((k) => `.${k}`), ...(kinds.includes('jpg') ? ['.jpeg'] : []), ...(kinds.includes('xlsx') ? ['.xlsm', '.tsv'] : []), ...kinds.map((k) => TYPES[k])].join(',');

/** What a file is, by its own first bytes, its name only choosing between the kinds
 *  that start alike. Null when it is none of TYPES. */
export function kindOf(bytes, name = '') {
  const starts = (...b) => b.every((x, i) => bytes[i] === x);
  const text = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  const ext = (/\.(\w+)$/.exec(name) || ['', ''])[1].toLowerCase();
  if (starts(0xff, 0xd8, 0xff)) return 'jpg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (starts(0x50, 0x4b, 0x03, 0x04)) return ['xlsx', 'docx'].includes(ext) ? ext : ext === 'xlsm' ? 'xlsx' : null;
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return ['xls', 'doc', 'xlsx', 'docx'].includes(ext) ? ext : ext === 'xlsm' ? 'xlsx' : null;   // a new one with a password is wrapped like an old one
  if (text(0, 1024).includes('%PDF-')) return 'pdf';   // may start a little way in, so what starts as something else is that
  if (!bytes.length || !['csv', 'tsv', 'txt'].includes(ext)) return null;
  // Excel's "Unicode Text" has zero bytes and says so in its first two.
  return starts(0xff, 0xfe) || starts(0xfe, 0xff) || !bytes.subarray(0, 4096).includes(0) ? (ext === 'csv' ? 'csv' : 'txt') : null;
}

/** Why a file cannot be kept, as a sentence, or '' with its kind: { kind, why }. */
export function judge(bytes, { name, size }, box) {
  if (!size) return { kind: null, why: `${name} is empty.` };
  if (size > MOST) return { kind: null, why: `${name} is over ${MOST_MB} MB. Choose a smaller copy.` };
  const kind = kindOf(bytes, name);
  return box.kinds.includes(kind) ? { kind, why: '' } : { kind: null, why: `${name} ${box.not}.` };
}

/** The deal's own folder, always the first two parts of a path. A deal's id is used as
 *  it is when it is plain; one from a hand-made backup may hold anything. */
export function folderOf(uid, dealId) {
  const id = String(dealId);
  return `${uid}/${/^[\w-]{1,100}$/.test(id) ? id : 'x' + [...new TextEncoder().encode(id)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 800)}`;
}
export const pathFor = (uid, dealId, kind, random = crypto.randomUUID()) => `${folderOf(uid, dealId)}/${random}.${kind}`;

const PATH = /^[0-9a-f-]{36}\/[\w-]{1,801}\/[0-9a-f-]{36}\.([a-z]{3,4})$/;
const kindAt = (path) => { const hit = PATH.exec(typeof path === 'string' ? path : ''); return hit && TYPES[hit[1]] ? hit[1] : null; };

/** The files a deal's record names, each { path, name, size, on }; one whose path is
 *  not a kept file's is left out. */
export const filesOf = (list) => (Array.isArray(list) ? list : []).filter((f) => f && kindAt(f.path))
  .map((f) => ({ path: f.path, name: String(f.name || 'File'), size: Number(f.size) || 0, on: String(f.on || '') }));

/** A kept photo in `media.photos`, beside the web addresses: "file:<path>". */
const PHOTO = 'file:';
export const photoRef = (path) => PHOTO + path;
export function photoPath(ref) {
  const path = typeof ref === 'string' && ref.startsWith(PHOTO) ? ref.slice(PHOTO.length) : '';
  return PHOTOS.includes(kindAt(path)) ? path : null;
}

/** Every kept file a deal names, its documents and its photos. */
export const pathsOf = (p) => [...filesOf(p.log && p.log.files).map((f) => f.path), ...(p.media && Array.isArray(p.media.photos) ? p.media.photos : []).map(photoPath).filter(Boolean)];

/** `p` without the kept files in `gone` (a Set of paths): an older state of the deal
 *  that Undo brings back must not name a file deleted since. */
export function withoutFiles(p, gone) {
  if (!pathsOf(p).some((path) => gone.has(path))) return p;
  const next = { ...p };
  if (p.log && Array.isArray(p.log.files)) next.log = { ...p.log, files: p.log.files.filter((f) => f && !gone.has(f.path)) };
  if (p.media && Array.isArray(p.media.photos)) next.media = { ...p.media, photos: p.media.photos.filter((ref) => !gone.has(photoPath(ref))) };
  return next;
}

/** "2.4 MB", "310 KB". */
export const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** A browser shows a PDF, a photo or text; the rest it saves, under the file's own name. */
export const opensHere = (path) => ['pdf', 'txt', ...PHOTOS].includes(kindAt(path));
