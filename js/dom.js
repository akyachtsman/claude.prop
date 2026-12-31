// dom.js — tiny element builder. All text goes through textContent (never
// innerHTML with data), satisfying global.md's XSS rule by construction.

/** el('div', {class:'x', onclick:fn}, [childNodes|strings]) → HTMLElement.
 *  String children become text nodes. `html` is intentionally NOT supported. */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') throw new Error('el(): html not allowed — use text');
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  const kids = Array.isArray(children) ? children : [children];
  for (const c of kids) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' || typeof c === 'number'
      ? document.createTextNode(String(c)) : c);
  }
  return node;
}

/** Clear a node's children. */
export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

/** Replace a node's children with new ones. */
export function render(node, children) {
  clear(node);
  const kids = Array.isArray(children) ? children : [children];
  for (const c of kids) if (c) node.appendChild(c);
}

/** design.md §4 *No answer comes*: the app's one time limit on a wait. At it the button
 *  works again. Slow work such as an upload times itself (js/cloud.js). */
export const LIMIT = 30 * 1000;
export const NO_ANSWER = 'No answer came. Try again.';

/** `wait`, as it is: but `none()` is called once LIMIT passes without an answer. The wait
 *  goes on, so an answer that comes later still reaches the caller. */
export async function within(wait, none) {
  const late = setTimeout(none, LIMIT);
  try { return await wait; } finally { clearTimeout(late); }
}

// The house's busy look. An icon-only button shows "…" and carries the words in its names.
function look(button, label) {
  if (button.textContent.trim()) return window.House.busy(button, label);
  const names = ['aria-label', 'title'].map((n) => [n, button.getAttribute(n)]);
  const done = window.House.busy(button, '…');
  names.forEach(([n]) => button.setAttribute(n, label));
  return () => { done(); names.forEach(([n, was]) => (was === null ? button.removeAttribute(n) : button.setAttribute(n, was))); };
}

/** design.md §4 *While working*: the button is off and says what it is doing until the
 *  function returned is called. Call it before anything that is waited for. At LIMIT with
 *  no answer the button works again and `why` shows beside it (after `after`); `onLimit()`
 *  undoes what else was locked, and returns false when it says why itself. `timed: false`
 *  is for a wait that ends by itself. `.moved()` on what is returned starts the time
 *  again: something came. */
export function busy(button, label, { timed = true, why = NO_ANSWER, after, onLimit } = {}) {
  let back = look(button, label), timer = 0, said = null;
  const off = () => { clearTimeout(timer); if (back) back(); back = null; };
  const gaveUp = () => {
    off();
    if (!onLimit || onLimit() !== false) said = window.House.message(button, why, { after });
  };
  const done = () => {
    off();
    if (said && said.isConnected && said.textContent === why) window.House.message(button, '');   // the answer came after all
    said = null;
  };
  done.moved = () => { clearTimeout(timer); if (back && timed) timer = setTimeout(gaveUp, LIMIT); };
  done.moved();
  return done;
}

/** Resolves once what was just changed is on the screen: for work that holds the page still. */
export const painted = () => new Promise((done) => {
  const late = setTimeout(done, 200);   // a tab in the background draws no frames
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(late); done(); }));
});

/** A toast (design.md §18), the house one: shown at the bottom, one at a time;
 *  success fades by itself, an error is red, announced, and stays longer. */
export function toast(message, { error = false } = {}) {
  return window.House.toast(message, { error });
}

/** Click-and-drag horizontal panning for an overflow-x:auto container — a
 *  reliable way to scroll a wide table when the native scrollbar auto-hides
 *  (macOS-style overlay scrollbars fade out at rest, independent of CSS).
 *  Mouse only (pointerType 'mouse'); touch/trackpad keep native scroll/swipe.
 *  Uses pointer capture so drag tracking is self-contained per element — no
 *  window-level listeners to leak across re-renders. A drag beyond a small
 *  threshold swallows the next click so it doesn't also fire (e.g. a sort
 *  header) underneath the pointer. */
export function dragScroll(el) {
  let pointerId = null, startX = 0, startScrollLeft = 0, dragging = false, moved = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    dragging = true; moved = false; pointerId = e.pointerId;
    startX = e.clientX; startScrollLeft = el.scrollLeft;
    // Capture is deferred to the FIRST real movement (see pointermove) — capturing
    // immediately on pointerdown retargets pointerup away from whatever was under
    // the cursor (a sort header, a Restore/Delete button), silently breaking its
    // click. A plain click never crosses the threshold, so it's never captured
    // and reaches its target exactly as if this listener didn't exist.
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) > 4) { moved = true; el.setPointerCapture(pointerId); el.classList.add('is-dragging'); }
    if (moved) el.scrollLeft = startScrollLeft - dx;
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('is-dragging');
    if (moved) el.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

/** A horizontally scrolling box around a wide table (`dragScroll` on it). */
export function scrollWrap(className, child) {
  const wrap = el('div', { class: className }, [child]);
  dragScroll(wrap);
  return wrap;
}

/** A table's heading row: the first `words` columns hold words, the rest numbers. */
export const tableHead = (names, words = 1) =>
  el('thead', {}, el('tr', {}, names.map((h, i) => el('th', { scope: 'col', class: i >= words ? 'num' : null, text: h }))));

/** Place a position:fixed pop-up (the KPI formula, the "Saved" cue) just above
 *  `anchor`, or below it when there is no room above, kept `margin` px inside
 *  the window. `align` 'center' centres it on the anchor; 'right' lines its
 *  right edge up with the anchor's. */
export function placeAbove(node, anchor, { gap, margin, align }) {
  const a = anchor.getBoundingClientRect(), n = node.getBoundingClientRect();
  const want = align === 'center' ? a.left + a.width / 2 - n.width / 2 : a.right - n.width;
  let top = a.top - n.height - gap;
  if (top < 4) top = a.bottom + gap;
  node.style.left = Math.max(margin, Math.min(want, window.innerWidth - n.width - margin)) + 'px';
  node.style.top = top + 'px';
}

/** On a button that opens a dialog (design.md, Accessibility). houseDialog keeps
 *  aria-expanded true while the dialog is open. */
export const OPENS = { 'aria-haspopup': 'dialog', 'aria-expanded': 'false' };
/** The dialog each opener last opened: one replaced by another (a market, then its
 *  Edit form) must not mark the opener closed. */
const openedBy = new WeakMap();

/** The house dialog (design.md §10): a native <dialog class="dialog"> with its
 *  title and × in the header, a body and a right-aligned footer, opened through
 *  House.dialog, which owns focus, Esc, the backdrop press, the busy and
 *  unsaved-typing rules and the return to the opener. Any button marked
 *  data-dialog-close (Cancel, Not now) closes it. A dialog with no footer (the
 *  photo viewer) is closed by × alone. The dialog takes itself out of the page
 *  once closed; `done` resolves then, with the value close() was given. */
export function houseDialog({ title, className = '', body = [], footer = [], actions = [], opener, initialFocus }) {
  const xBtn = el('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Close', title: 'Close', 'data-dialog-close': '' }, [window.House.icon('x')]);
  const box = el('dialog', { class: 'dialog' + (className ? ' ' + className : '') }, [
    el('div', { class: 'dialog-header' }, [
      el('h2', { class: 'dialog-title', text: title }),
      // `actions` sit just before × (the photo viewer's Previous and Next).
      actions.length ? el('div', { class: 'dialog-actions' }, [...actions, xBtn]) : xBtn,
    ]),
    el('div', { class: 'dialog-body' }, body),
    ...(footer.length ? [el('div', { class: 'dialog-footer' }, footer)] : []),
  ]);
  document.body.appendChild(box);
  const from = opener || document.activeElement;
  const tracked = from && from.getAttribute('aria-haspopup') === 'dialog';
  if (tracked) { openedBy.set(from, box); from.setAttribute('aria-expanded', 'true'); }
  const done = window.House.dialog.open(box, { opener, initialFocus }).then((value) => {
    box.remove();
    if (tracked && openedBy.get(from) === box) from.setAttribute('aria-expanded', 'false');
    return value;
  });
  return {
    box, done,
    close: (value) => window.House.dialog.close(box, value),
    setBusy: (on) => window.House.dialog.setBusy(box, on),
    setDirty: (on) => window.House.dialog.setDirty(box, on),
  };
}

/** A dialog's footer buttons: Cancel (or Not now) closes it, the primary acts. */
export function cancelButton(text = 'Cancel') {
  return el('button', { class: 'btn', type: 'button', 'data-dialog-close': '', text });
}
export function primaryButton(text) {
  return el('button', { class: 'btn btn-primary', type: 'button', text });
}

/** A form's Save: the button says so and the form stays until `save()` answers. Resolves to that answer. */
export async function saving(d, button, save) {
  window.House.message(button, '');
  d.setBusy(true);   // and not for longer than the button is
  const done = busy(button, 'Saving…', { onLimit: () => d.setBusy(false) });
  try { return await save(); } finally { d.setBusy(false); done(); }
}

/** Signed in and offline nothing can be saved, so a dialog opens to look at only. */
export function viewOnlyOffline(d) {
  if (!document.body.classList.contains('is-readonly')) return;
  d.box.querySelectorAll('input, select, textarea, .btn-primary, .gallery__del, .gallery__add .btn, .log-remove, .log-add .btn, .deal-upload .btn, .quotes-add, .quotes-table .btn, .around-key .btn').forEach((n) => { n.disabled = true; });
}

/** A file let go over `box` does not open in place of the app; dragged text still lands. */
export function noFileDrop(box) {
  const stop = (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
  box.addEventListener('dragover', stop);
  box.addEventListener('drop', stop);
}

/** A labelled field (design.md §12): the label above its control, always shown. */
export function field(label, control, extra) {
  const id = control.id || ('f-' + Math.random().toString(36).slice(2, 9));
  control.id = id;
  const after = extra ? (Array.isArray(extra) ? extra : [extra]) : [];
  return el('div', { class: 'field' }, [el('label', { class: 'label', for: id }, [label, ...after]), control]);
}

/** Save `text` to the person's device as "<name>-YYYY-MM-DD.<ext>". */
export function download(text, name, ext, type) {
  const href = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a', { href, download: `${name}-${new Date().toLocaleDateString('en-CA')}.${ext}` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}
