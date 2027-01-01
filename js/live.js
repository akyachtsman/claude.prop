// live.js — the one way every page and window left open picks up what was saved elsewhere
// (shared design.md §20). Each says what it reads; everything on screen is read again once a
// minute, and at once on coming back to the tab or online. What changed is drawn when no
// one is in the middle of something, and nothing the person had chosen, opened or reached moves.

import { LIMIT, houseDialog, render } from './dom.js';

const EVERY = 60 * 1000, AGAIN = 10 * 1000, GAP = 5 * 1000;   // between two checks, after one that failed, and never sooner
const screens = new Set();    // { node, reads, draw, due }
const windows = new Map();    // name -> { d, opener, put, kept }
let timer = 0, waiting = 0, last = 0, running = false, late = false;   // late: a drawing had to wait
let held = false, touched = 0;   // a press held down, and when the last one was

/** While `node` is on the page, `draw()` runs again after a change. `reads()` lists what it shows: functions
 *  that read it afresh and resolve to whether it changed. A read that throws changes nothing and is tried again. */
export function live(node, reads, draw) {
  screens.add({ node, reads, draw, due: false });
  if (!timer) timer = setTimeout(check, EVERY);
}

/** Read everything on screen again. */
export async function check() {
  if (running || document.visibilityState !== 'visible') return;
  clearTimeout(timer);
  const wait = last + GAP - Date.now();
  if (wait > 0) { timer = setTimeout(check, wait); return; }
  running = true; last = Date.now();
  let failed = false;
  const reads = new Set([...screens].filter((s) => s.node.isConnected).flatMap((s) => s.reads()));
  const answers = [...reads].map((read) => Promise.resolve().then(read).then((is) => { if (is) changed(read); }, () => { failed = true; }));
  await Promise.race([Promise.all(answers), new Promise((r) => { setTimeout(() => { failed = true; r(); }, LIMIT); })]);
  running = false;
  timer = setTimeout(check, failed ? AGAIN : EVERY);
}

/** What `read` reads has changed. `now`: a refused save, whose fields show what was not saved, so typing does not hold it. */
export function changed(read, { now = false } = {}) {
  for (const s of screens) if (s.reads().includes(read)) s.due = true;
  settle(now);
}

const isTyped = (n) => n.matches('input:not([type=search], [type=range], [data-look]), textarea') && n.value !== n.defaultValue;
const asking = () => [...document.querySelectorAll('dialog[open]')].some((d) => d.dataset.live === undefined || [...d.querySelectorAll('input')].some(isTyped));
// Someone is in the middle of something: a button held or working, a form or a question open, words typed, a list of choices down.
function inHand() {
  const at = document.activeElement;
  return held || asking() || !!document.querySelector('[aria-busy="true"]') || (!!at && (isTyped(at) || (at.matches('select') && Date.now() - touched < AGAIN)));
}

function settle(now = false) {
  clearTimeout(waiting);
  for (const s of screens) if (!s.node.isConnected) screens.delete(s);
  const due = [...screens].filter((s) => s.due);
  if (!due.length) return;
  if (now ? asking() : inHand()) { waiting = setTimeout(() => settle(), 300); late = true; return; }
  keepPlace(() => due.forEach((s) => { s.due = false; s.draw(); }));
  if (late) { late = false; check(); }   // it may have changed again meanwhile
}

for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => { held = held || type === 'pointerdown'; touched = Date.now(); }, true);
for (const type of ['pointerup', 'pointercancel', 'dragend', 'blur']) window.addEventListener(type, () => { held = false; }, true);
window.addEventListener('focus', check);
document.addEventListener('visibilitychange', check);
window.addEventListener('online', () => { last = 0; check(); });

// ── the person's place ──────────────────────────────────────────────────
// A drawing makes every element anew, so each is found again by what it is and says, less the mark of a sorted column.
const says = (n) => [n.tagName, n.id || [n.getAttribute('aria-label') || n.getAttribute('placeholder') || (n.matches('button, a, summary, th') ? n.textContent.replace(/\s[▲▼]$/, '') : ''), n.className].join('|')].join('|');
function finder(node) {
  const key = says(node), all = () => [...document.querySelectorAll(node.tagName)].filter((n) => says(n) === key), at = all().indexOf(node);
  return () => all()[at];
}
const every = (selector, keep, back) => [...document.querySelectorAll(selector)].filter(keep).map((n) => { const find = finder(n), was = back(n); return () => { const next = find(); if (next && next !== n) was(next); }; });

/** Run `draw`, then put back the focus with what was being searched for, the scrolling, what was unfolded, the
 *  sorting and the messages beside controls. */
export function keepPlace(draw) {
  const at = document.activeElement, x = window.scrollX, y = window.scrollY;
  const back = [
    ...every('details[open]', () => true, () => (n) => { n.open = true; }),
    ...every('table:not([data-sort=manual]) th[aria-sort]', () => true, (th) => { const way = th.getAttribute('aria-sort'); return (n) => { for (let i = 0; i < 2 && n.getAttribute('aria-sort') !== way; i += 1) n.querySelector('.th-sort').click(); }; }),
    ...every('[aria-describedby^=house-msg]', () => true, (n) => {
      const msg = document.getElementById(n.getAttribute('aria-describedby')), text = msg && msg.textContent, kind = msg && msg.classList.contains('ok') ? 'ok' : 'err';
      return (next) => text && !next.hasAttribute('aria-describedby') && window.House.message(next, text, { kind, after: next.closest('.row-actions') });
    }),
    ...every('*', (n) => n.scrollTop > 0 || n.scrollLeft > 0, ({ scrollTop, scrollLeft }) => (n) => { n.scrollTop = scrollTop; n.scrollLeft = scrollLeft; }),
    ...(at && at !== document.body ? every('*', (n) => n === at, () => {
      const words = at.matches('[type=search], [data-look]') ? [at.value, at.selectionStart, at.selectionEnd] : null;
      return (n) => { n.focus({ preventScroll: true }); if (words) { n.value = words[0]; n.setSelectionRange(words[1], words[2]); } };
    }) : []),
  ];
  draw();
  back.forEach((put) => put());
  window.scrollTo(x, y);
}

// ── windows that only show what is saved ────────────────────────────────
// They stay open while the page behind is drawn again, and that page fills them anew.

/** Open a window under this name. `make(close)`, whose close() resolves once it is closed, gives what it shows, as houseDialog() takes it, each time it is drawn;
 *  `put` draws one that keeps something of its own (js/views/dashboard-around.js) instead. */
export function showWindow(name, opener, make, d = null, put = null) {
  const shut = () => { w.d.close(); return w.d.done; };
  const w = { opener, kept: true, d: d || houseDialog({ ...make(shut), opener }) };
  w.put = put || ((again) => {
    const now = again(shut), part = (kind) => w.d.box.querySelector(`.dialog-${kind}`);
    part('title').textContent = now.title;
    render(part('body'), now.body);
    if (now.footer) render(part('footer'), now.footer);
  });
  w.d.box.dataset.live = '';
  windows.set(name, w);
  w.d.done.then(() => {
    if (windows.get(name) !== w) return;   // another took its place
    windows.delete(name);
    if (w.opener === opener) return;
    w.opener.setAttribute('aria-expanded', 'false');
    if (document.activeElement === document.body) w.opener.focus();
  });
  return w.d;
}

/** Called by the page as it is drawn: the window of this name, if open, belongs to the new page and shows what it has. */
export function fillWindow(name, opener, make) {
  const w = windows.get(name);
  if (!w) return;
  w.opener = opener; w.kept = true;
  opener.setAttribute('aria-expanded', 'true');
  w.put(make);
}

/** Draw a page. A window it no longer has anything for closes. */
export function drawPage(draw) {
  windows.forEach((w) => { w.kept = false; });
  draw();
  windows.forEach((w) => { if (!w.kept) w.d.close(); });
}
