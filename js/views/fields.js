// views/fields.js — the dashboard's building blocks: its editable fields and its
// cards. Every field commits on `change` (Enter or blur), not on every
// keystroke, so the dashboard recomputes once a field is finished and each edit
// is one atomic, undoable step.

import { el, scrollWrap, toast } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';

const unreadText = (typed) => `\u201c${typed.trim()}\u201d is not a number, so the box was left as it was.`;

/** A number's box in a window: what cannot be read is put back, and said so, as in a
 *  dashboard field, and Save waits for a second press, so it is never stored as 0. `money` as in js/mathinput.js. Returns the box. */
export function keepNumber(input, money = false) {
  let before = input.value;
  input.addEventListener('focus', () => { before = input.value; });
  // Cleared by typing, not on leaving: Save must not move under the press that leaves.
  input.addEventListener('input', () => window.House.message(input, ''));
  input.addEventListener('change', () => {
    if (!commitNumericInput(input.value, { money }).unread) { before = input.value; return; }
    const why = unreadText(input.value), box = input.closest('dialog');
    input.value = before;
    input.dispatchEvent(new Event('input', { bubbles: true }));   // a total worked out while typing
    window.House.message(input, why, { after: input });
    // When a press of Save (or Add) left the box, that press does nothing: the message
    // would go with the window. The next one acts.
    const hold = (e) => { if (e.target.closest('button:not([data-dialog-close])')) e.stopImmediatePropagation(); };
    box?.addEventListener('click', hold, true);
    ['pointerdown', 'keydown'].forEach((next) => box?.addEventListener(next, () => box.removeEventListener('click', hold, true), { once: true, capture: true }));
  });
  return input;
}

function fieldInput(type, value, label, onCommit) {
  const input = el('input', { class: 'dash-input', type, value: value ?? '', 'aria-label': label || '', placeholder: '—' });
  // Committed, so no longer being typed in: another tab's save may be drawn (js/account.js).
  input.addEventListener('change', () => { onCommit(input); input.defaultValue = input.value; });
  return input;
}

// A number field. `type=text` (not `number`) so an arithmetic expression can be
// typed — the browser's number input would reject "2+2" outright;
// `inputmode=decimal` keeps the numeric keypad on touch. An expression is
// evaluated and the field shows the result (Excel-style). At rest it shows the
// number formatted by `show` ($1,300,000); while it is being edited, the bare
// number. `toValue` maps the typed number to the stored one. `setNumber(v)` is
// how the page changes it from outside.
function numericInput(value, label, onChange, { toValue = (v) => v, show = String, money = false } = {}) {
  let bare = String(value ?? '');
  const input = fieldInput('text', show(bare), label, () => {
    const typed = input.value, { value: v, display, unread } = commitNumericInput(typed, { money });
    if (unread) { input.setNumber(bare); toast(unreadText(typed), { error: true }); return; }
    input.setNumber(display);
    onChange(display === '' ? 0 : toValue(v));
  });
  input.setAttribute('inputmode', 'decimal');
  input.setAttribute('autocomplete', 'off');
  const editing = () => document.activeElement === input && !input.readOnly;
  input.setNumber = (v) => { bare = String(v ?? ''); input.value = editing() ? bare : show(bare); };
  // Selected, as tabbing into a field does, so typing replaces the number.
  input.addEventListener('focus', () => { if (!input.readOnly) { input.value = input.defaultValue = bare; input.select(); } });
  input.addEventListener('blur', () => { input.value = show(bare); });
  return input;
}
export const fieldNum = (value, onChange, label) => numericInput(value, label, onChange);
export const fieldMoney = (value, onChange, label) => numericInput(value, label, onChange, { show: fmt.moneyField, money: true });
export const fieldCount = (value, onChange, label) => numericInput(value, label, onChange, { show: fmt.numberField });
export const fieldText = (value, onChange, label) => fieldInput('text', value, label, (input) => onChange(input.value));

// Percentage entry: the model stores a decimal (0.09) but the user types/reads
// percent (9), and an expression evaluates in percent terms (`5+0.5` → 5.5%)
// before the decimal is stored. onChange receives the decimal.
export function fieldPercent(value, onChange, label) {
  return el('span', { class: 'input-pct' }, [
    numericInput(fmt.percentInput(value), label, onChange, { toValue: (v) => v / 100 }),
    el('span', { class: 'input-pct__sign', text: '%' }),
  ]);
}
export function fieldDate(value, onChange, label) {
  const input = fieldInput('date', value, label, () => { mark(); onChange(input.value); });
  const mark = () => input.toggleAttribute('data-empty', !input.value);   // a readout hides "mm/dd/yyyy"
  mark();
  return input;
}
export function fieldSelect(value, options, onChange, label) {
  // A value outside the list (an imported "Land") is shown as it is, never as
  // the first choice.
  const choices = options.includes(value) ? options : [value, ...options];
  const sel = el('select', { class: 'dash-input', 'aria-label': label || '' },
    choices.map((o) => el('option', { value: o, selected: o === value ? true : null, text: o })));
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

// Which cards the person folded shut on their phone, kept on this device.
const FOLDED_KEY = 'propanalytics.folded';
const folded = new Set();
try { JSON.parse(localStorage.getItem(FOLDED_KEY) || '[]').forEach((t) => folded.add(t)); } catch (e) { /* none */ }
function keepFolded() { try { localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded])); } catch (e) { /* this visit only */ } }

/** A dashboard card: its title, any `actions` beside it, then `children`. On a
 *  phone the title folds the card (styles/project.css hides the button above that). */
export function card(title, colClass, children, { actions = [] } = {}) {
  const body = el('div', { class: 'dash-card__body' }, children);
  const fold = el('button', { class: 'dash-fold', type: 'button', 'aria-label': `${title} section` });
  const box = el('section', { class: 'dash-card ' + (colClass || ''), 'aria-label': title }, [
    el('div', { class: 'dash-card__head' }, [
      el('span', { class: 'eyebrow', text: title }), el('div', { class: 'dash-card__head-actions' }, actions), fold,
    ]),
    body,
  ]);
  const paint = () => {
    const shut = folded.has(title);
    box.classList.toggle('dash-card--folded', shut);
    fold.setAttribute('aria-expanded', String(!shut));
    fold.textContent = shut ? '▸' : '▾';
  };
  fold.addEventListener('click', () => { if (!folded.delete(title)) folded.add(title); keepFolded(); paint(); });
  paint();
  return box;
}
export const tableWrap = (t) => scrollWrap('dash-table-wrap', t);
export function labeledField(label, input) {
  return el('label', { class: 'dash-field' }, [el('span', { class: 'dash-field__label', text: label }), input]);
}
