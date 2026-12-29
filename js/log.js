// log.js — what happened on a deal, by date, and its papers: files kept with it, and links. Pure (no
// DOM, no storage). Kept on the deal as `log`; a deal without one reads as empty.

import { safeImageUrl as safeUrl } from './media.js';
import { filesOf } from './dealfiles.js';

/** What a note can be; the priced ones carry a price. */
export const KINDS = ['Note', 'Call', 'Site visit', 'Offer', 'Counter'];
export const isPriced = (kind) => kind === 'Offer' || kind === 'Counter';

/** The deal's log with every part present, keys always in this order (the account
 *  returns a saved deal's keys in its own): { notes: [{ on, kind, text, price }],
 *  newest day first, links: [{ name, url }], files: [{ path, name, size, on }] }. A link
 *  that is no web address, or a file that is not a kept one, is left out. */
export function logOf(p) {
  const { notes = [], links = [], files } = p.log || {};
  return {
    notes: notes.map((n) => ({ on: n.on || '', kind: KINDS.includes(n.kind) ? n.kind : KINDS[0], text: n.text || '', price: isPriced(n.kind) ? Number(n.price) || 0 : 0 }))
      .sort((a, b) => b.on.localeCompare(a.on)),
    links: links.map((l) => ({ name: l.name || '', url: safeUrl(l.url) })).filter((l) => l.url),
    files: filesOf(files),
  };
}

/** `p` with one more kept file on it. */
export function withFile(p, file) {
  const log = logOf(p);
  return { ...p, log: { ...log, files: [...log.files, file] } };
}

/** What a link is called: its name, else the site it is on. */
export const linkName = (l) => l.name || new URL(l.url).hostname.replace(/^www\./, '');
