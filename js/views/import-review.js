// views/import-review.js — what a rent roll or offering memorandum says, before any
// of it is saved (FR-57): the details, tenants and yearly expenses js/docread.js
// read, each with a tick, beside what the deal holds now, for a new property or one
// already here. Nothing is stored until the button; the caller saves.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, noFileDrop, tableHead, busy } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { applyReading, costRow, coveredBy, dealAt, infoLabel, keepTerms, rentsBy } from '../docread.js';
import { leaseSummary } from '../leases.js';
import { canKeep } from '../filestore.js';

const MONEY = new Set(['askingPrice']), COUNT = new Set(['rentableSF', 'units']);
const show = (key, v) => (v === '' || v === null || v === undefined || v === 0 ? '—' : MONEY.has(key) ? fmt.money(v) : COUNT.has(key) ? fmt.integer(v) : String(v));
const place = (street, { city, state, zip }) => [street, city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—';

/** Ask what to take. The button hands { deal, name, taken } to `take` and waits, busy, for its
 *  answer, which this resolves to (null: cancelled). `deal` is null for a new property,
 *  `taken` holds the ticked rows for applyReading(). `was` is an
 *  earlier answer to the same reading, to start from its name and ticks. `into` is
 *  the id of the deal to start on, '' for a new property; without it, the one at the
 *  address that was read. `keep(id, onPart)`, when there is one, puts the document
 *  itself with that deal (null: the new one), on the button and before anything is
 *  saved; the answer's `kept` is what the deal holds of it. */
export function reviewReading({ reading, fileName, deals, blank, into: chosen, was, take, keep }) {
  const { info, expenses, stated, notes } = reading;
  const into = el('select', { class: 'input' }, [
    el('option', { value: '', text: 'A new property' }),
    ...deals.map((d) => el('option', { value: d.id, text: d.name || 'Unnamed property' })),
  ]);
  const same = chosen === undefined ? dealAt(deals, reading) : deals.find((d) => d.id === chosen);
  into.value = same ? same.id : '';
  const name = el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'e.g. 715 Plumas St' });
  name.value = reading.name || fileName.replace(/\.\w{2,5}$/, '').replace(/[_-]+/g, ' ').replace(/\b(om|offering memorandum|rent roll|final|copy|v\d)\b|\(\d\)/gi, ' ').replace(/\s+/g, ' ').trim();
  if (was) name.value = was.name;
  const nameField = field('Name', name);
  // Only where the document does not say: whether its rents are a month's or a year's.
  const by = el('select', { class: 'input' }, [el('option', { value: 'mo', text: 'By the month' }), el('option', { value: 'yr', text: 'By the year' })]);
  by.value = (was && was.by) || reading.assumed || 'mo';
  const target = () => deals.find((d) => d.id === into.value) || null;
  const save = primaryButton('Add property');
  const body = el('div', { class: 'review-parts' }), sums = el('div', { role: 'status' }), remarks = el('ul', { class: 'review-notes' });

  // The ticks to show again: a detail's go by what the deal has, so another target starts those anew.
  const keepBox = el('input', { class: 'checkbox', type: 'checkbox', checked: !was || was.keeping });
  const keepRow = keep ? el('label', { class: 'review-keep' }, [keepBox, el('span', { text: `Keep ${fileName} with this property, private to your account` })]) : null;
  let ticks = (was && was.ticks) || {};
  const ticked = () => Object.fromEntries(Object.entries(rows).map(([k, list]) => [k, list.map((r) => r.box.checked)]));
  let rows = { info: [], tenants: [], expenses: [] };   // [{ box, item }], rebuilt with the target
  const taken = () => Object.fromEntries(Object.entries(rows).map(([k, list]) => [k, list.filter((r) => r.box.checked).map((r) => r.item)]));

  // One table of ticks: `cells(item)` gives its row; the first names it.
  const part = (key, title, note, items, heads, cells, on = () => true) => {
    if (!items.length) { rows[key] = []; return null; }
    const every = el('input', { class: 'checkbox', type: 'checkbox', 'aria-label': `Take all: ${title}` });
    rows[key] = items.map((item, n) => {
      const box = el('input', { class: 'checkbox', type: 'checkbox', 'aria-label': `Take ${cells(item)[0]}` });
      box.checked = ticks[key] ? ticks[key][n] : on(item);
      return { box, item };
    });
    const sync = () => {
      const n = rows[key].filter((r) => r.box.checked).length;
      every.checked = n === items.length; every.indeterminate = n > 0 && n < items.length;
    };
    sync();
    every.addEventListener('change', () => { rows[key].forEach((r) => { r.box.checked = every.checked; }); paintSums(); });
    rows[key].forEach((r) => r.box.addEventListener('change', () => { sync(); paintSums(); }));
    return el('section', {}, [
      el('h3', { text: title }), note ? el('p', { class: 'view-note', text: note }) : null,
      scrollWrap('table-wrap', el('table', { class: 'table review-table' }, [
        el('thead', {}, el('tr', {}, [el('th', { scope: 'col', class: 'review-tick' }, [every]), ...heads.map(([h, num]) => el('th', { scope: 'col', class: num ? 'num' : null, text: h }))])),
        el('tbody', {}, rows[key].map(({ box, item }) => el('tr', {}, [el('td', { class: 'review-tick' }, [box]),
          ...cells(item).map((text, i) => (i ? el('td', { class: heads[i][1] ? 'num' : heads[i][0] === 'Options' ? 'review-wrap' : null, text }) : el('th', { scope: 'row', text })))]))),
      ])),
    ]);
  };

  function paint() {
    const deal = target(), read = rentsBy(reading, by.value), tenants = deal ? keepTerms(deal, read) : read;
    nameField.hidden = !!deal;
    const holds = notes.filter((n) => !n.as || n.as === by.value);
    remarks.hidden = !holds.length;
    render(remarks, holds.map((n) => el('li', { class: n.ok ? null : 'review-notes__look' }, [el('span', { 'aria-hidden': 'true', text: n.ok ? '\u2713' : '!' }), el('span', { text: n.text })])));
    save.textContent = deal ? 'Update property' : 'Add property';
    const now = (v) => (deal ? [v()] : []), nowHead = deal ? [['On the deal now', true]] : [];
    // A detail the deal already has stays unless it is ticked: it may have been worked on.
    const empty = (key) => { const v = deal.info[key]; return !v || (key === 'propertyType' && v === 'Commercial'); };
    const empties = tenants.filter((t) => t.empty).length;
    const anyUp = tenants.some((t) => t.tenant.increase !== undefined), anyPays = tenants.some((t) => t.tenant.pays) || (tenants.length > 0 && !!deal && deal.tenants.some((t) => t.pays)), anyOptions = tenants.some((t) => t.tenant.leaseOptions), anyEnd = tenants.some((t) => t.tenant.leaseExpires);
    const held = deal ? deal.tenants.filter((t) => t.name || t.monthlyIncome > 0).length : 0;
    const costNow = (e) => { const had = costRow(deal, e); return had ? `${fmt.money(had.amount)}${had.amount && !had.included ? ', not counted' : ''}` : '—'; };
    render(body, [
      part('tenants', `Tenants: ${tenants.length - empties}${empties ? `, and ${empties} empty ${empties === 1 ? 'space' : 'spaces'}` : ''}`,
        `Found ${/^(page|sheet)/.test((tenants[0] || {}).where) ? 'on' : 'in'} ${(tenants[0] || {}).where}.${held ? ` The ticked rows replace the ${held === 1 ? 'tenant' : `${held} tenants`} on the deal now.${tenants.some((t) => t.kept) ? ' Lease terms the document does not give stay as they are.' : ''}` : ''}`, tenants,
        [['Tenant'], ['SF', true], ['Rent / mo', true], ...(anyEnd ? [['Lease ends']] : []), ...(anyOptions ? [['Options']] : []), ...(anyUp ? [['Yearly increase', true]] : []), ...(anyPays ? [['Shared expenses']] : [])],
        ({ tenant: t, empty: vacant }) => [t.name, show('rentableSF', t.sf), fmt.moneyShort(vacant ? 0 : t.monthlyIncome),
          ...(anyEnd ? [fmt.shortDate(t.leaseExpires)] : []), ...(anyOptions ? [t.leaseOptions || '—'] : []),
          ...(anyUp ? [t.increase === undefined ? '—' : fmt.percent2(t.increase)] : []), ...(anyPays ? [t.pays ? 'Pays its share' : '—'] : [])]),
      part('expenses', 'Expenses, a year', expenses.some((e) => !e.amount) ? 'A cost the document puts at $0 starts unticked.' : '', expenses, [['Line'], ['In the document', true], ...nowHead, ['Found on']],
        (e) => [e.label, fmt.money(e.amount), ...now(() => costNow(e)), e.where], (e) => e.amount !== 0),
      sums,
      part('info', 'Details', '', info, [['Detail'], ['In the document'], ...nowHead.map(([h]) => [h]), ['Found on']],
        (i) => [infoLabel(i.key), i.also ? place(i.value, i.also) : show(i.key, i.value), ...now(() => (i.also ? place(deal.info.address, deal.info) : show(i.key, deal.info[i.key]))), i.where], (i) => !deal || empty(i.key)),
    ]);
    paintSums();
  }

  // The seller's own figures beside the same ones worked out here.
  function paintSums() {
    const all = taken(), deal = target();
    save.disabled = !(all.info.length + all.tenants.length + all.expenses.length);
    const after = applyReading(deal || blank(), all), m = compute(after);
    const lines = [['NOI, a year', stated.noi, m.noi, fmt.money], ['CAP', stated.cap, m.cap, fmt.percent2], ['Space rented', stated.occupancy, leaseSummary(after, m).occupancy, fmt.percent]].filter(([, said]) => said !== null);
    const rented = after.info.unitsRented, before = deal ? deal.info.unitsRented : null;
    const twice = coveredBy(deal, all.expenses), offer = after.offer.offerPrice;
    render(sums, [deal && offer !== deal.offer.offerPrice ? el('p', { class: 'view-note', text: `The deal has no offer price yet, so it starts at the asking price, ${fmt.money(offer)}.` }) : null, ...twice.map((c) => el('p', { class: 'view-note', text: `${c.label} is stored but not counted: the deal has one figure for taxes and insurance together.` })), rented !== null && rented !== undefined && rented !== before ? el('p', { class: 'view-note', text: `Units rented becomes ${fmt.integer(rented)} of ${fmt.integer(after.info.units)}.` }) : null, ...(lines.length ? [
      el('h3', { text: 'The seller\u2019s numbers' }),
      scrollWrap('table-wrap', el('table', { class: 'table review-table' }, [
        tableHead(['', 'The document says', 'This deal works out to']),
        el('tbody', {}, lines.map(([label, said, ours, f]) => el('tr', {}, [el('th', { scope: 'row', text: label }), el('td', { class: 'num', text: f(said) }), el('td', { class: 'num', text: f(ours) })]))),
      ])),
      el('p', { class: 'view-note', text: 'A seller often counts rent on empty space, or leaves costs out. These are for comparing: nothing here changes a figure.' }),
    ] : [])]);
  }

  const d = houseDialog({
    title: 'What was read', className: 'review-modal',
    body: [
      el('p', { text: `From ${fileName || 'the table you pasted'}. Check it against the document, and untick anything that is wrong or not wanted. Nothing is saved yet.` }),
      el('div', { class: 'desc-grid' }, [field('Put it in', into), nameField, reading.assumed ? field('Its rents are', by) : null]),
      keepRow,
      remarks,
      body,
    ].filter(Boolean),
    footer: [cancelButton(), save],
  });
  into.addEventListener('change', () => { ticks = { ...ticked(), info: null }; paint(); });
  by.addEventListener('change', () => { ticks = ticked(); paint(); });
  paint();
  noFileDrop(d.box);
  d.setDirty(true);   // reading it took a moment: Escape and the backdrop do not throw it away
  save.addEventListener('click', async () => {
    // Offline nothing can be saved: the review stays as it is until the connection is back.
    if (document.body.classList.contains('is-readonly')) { toast('You\u2019re offline. Reconnect, then press it again.', { error: true }); return; }
    const choice = { deal: target(), name: name.value.trim(), taken: taken(), ticks: ticked(), by: by.value, keeping: keepBox.checked };
    const inside = d.box.querySelector('.dialog-body'), sending = !!keepRow && keepBox.checked;
    // Each wait inside ends by itself: an upload that stops moving is given up (js/cloud.js),
    // and a save with no answer is counted as on its way (js/views/import.js).
    const idle = busy(save, sending ? 'Uploading\u2026' : 'Saving\u2026', { timed: false });
    d.setBusy(true); inside.inert = true;
    if (sending) {
      window.House.message(keepRow, '');
      try { choice.kept = await keep(choice.deal ? choice.deal.id : null, (part) => { save.textContent = `Uploading\u2026 ${Math.round(part * 100)}%`; }); }
      catch (e) {
        if (e.isAuth || !canKeep()) { d.setBusy(false); d.close(); return; }   // signed out meanwhile: the sign-in page is what shows
        window.House.message(keepRow, `${e.noAnswer ? `No answer came while uploading ${fileName}` : `${fileName} could not be kept${e.isFull ? ": your account's 5 GB for files is full" : ''}`}. Try again, or untick this to go on without it.`);
        d.setBusy(false); inside.inert = false; idle();
        return;
      }
      save.textContent = 'Saving\u2026';
    }
    let result = { again: [choice.deal ? choice.deal.id : '', choice] };
    try { result = await take(choice); } finally { d.setBusy(false); d.close(result); }
  });
  return d.done.then((v) => (v && (v.open || v.again) ? v : null));
}
