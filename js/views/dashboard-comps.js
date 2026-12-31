// views/dashboard-comps.js — comparable buildings (js/comps.js): the lines at the top
// of the Deal checks dialog, and the Comps dialog their button opens. It lives there,
// not on the dashboard, so the deal's page has nothing more on it. It works on a
// copy: Save stores it as one undo step, Cancel leaves the deal as it was.

import { OPENS, el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, viewOnlyOffline, tableHead, within } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { rentPer } from '../stabilized.js';
import { TARGETS_ON } from '../config.js';
import { KINDS, ENOUGH, compsOf, compProblem, compsSummary, listingComp, parseComps, similarListings } from '../comps.js';
import { numberInput } from './criteria-form.js';

const plural = (n, one) => `${n} ${n === 1 ? one : one + 's'}`;
const perSF = (v) => (v === null ? '—' : v < 1000 ? fmt.moneyCents(v) : fmt.money(v));
const rentText = (v, per) => (per === 'SF' ? fmt.moneyCents(v) : fmt.money(v));

const about = (v) => fmt.money(v === null ? null : Math.round(v / 1000) * 1000);   // an estimate, not a price to the dollar

// What the comps make the building worth, in one sentence, from what sold if anything did.
function verdictLine(p, { sold, asked }) {
  const from = sold.bySF || sold.byCap ? sold : asked, worth = [from.bySF, from.byCap].filter((v) => v !== null).sort((a, b) => a - b);
  if (!worth.length) return null;
  const range = [...new Set(worth.map(about))].join(' to ');
  const offer = Number(p.offer.offerPrice) || 0, who = from === sold ? 'Similar sales' : 'Similar asking prices';
  return `${who} put this building at about ${range}.${offer ? ` Your offer is ${fmt.money(offer)}.` : ''}`;
}

/** The top of the Deal checks dialog: one line of what the deal's own comps say, and the button. */
export function compsLines(prop, open) {
  const { rows } = compsOf(prop), s = compsSummary(prop, compute(prop), rows);
  const said = verdictLine(prop, s) || (rows.length ? `${plural(rows.length, 'comp')} kept with this deal.` : 'What similar buildings sold for, ask and rent for.');
  return el('div', { class: 'comps-lines' }, [
    el('div', {}, [el('h3', { text: 'Comparable buildings' }), el('p', { class: 'view-note', text: said })]),
    el('button', { class: 'btn', type: 'button', ...OPENS, text: rows.length ? `Comps (${rows.length})` : 'Comps', onclick: open }),
  ]);
}

function table(p, m, { sold, asked }) {
  const offer = fmt.money(Number(p.offer.offerPrice) || null);
  const count = (x, show) => (x.mid === null ? '—' : [show(x.mid), el('small', { text: `of ${x.n}` })]);
  const row = (label, ...cells) => el('tr', {}, [el('th', { scope: 'row', text: label }), ...cells.map((inside) => el('td', { class: 'num' }, inside))]);
  return el('table', { class: 'table comps-table' }, [
    tableHead(['', 'Sold', 'Asking', 'This deal']),
    el('tbody', {}, [
      row('Price per SF', count(sold.perSF, perSF), count(asked.perSF, perSF), perSF(m.priceSF || null)),
      row('CAP', count(sold.cap, fmt.percent2), count(asked.cap, fmt.percent2), m.noi > 0 ? fmt.percent2(m.cap) : '—'),
      row('Worth by SF', about(sold.bySF), about(asked.bySF), offer),
      row('Worth by CAP', about(sold.byCap), about(asked.byCap), offer),
    ]),
  ]);
}

function answer(p, m, s) {
  const per = rentPer(p), said = verdictLine(p, s), few = s.sold.rows > 0 && s.sold.rows < ENOUGH;
  return [
    el('p', { class: 'releasing-answer', text: said || (s.sold.rows + s.asked.rows ? 'Add the rentable SF, or the rents, to see what these make it worth.' : 'No comps yet. Add a building that sold, or one that rented, below.') }),
    few ? el('p', { class: 'view-note', text: `Only ${plural(s.sold.rows, 'sale')}: a hint, not a price. ${ENOUGH} or more is better.` }) : null,
    s.sold.rows + s.asked.rows ? scrollWrap('table-wrap', table(p, m, s)) : null,
    s.rent.n ? el('p', { text: `Rent: similar space goes for ${rentText(s.rent.mid, per)} a month per ${per} (${s.rent.n}). This deal ${s.rent.now === null ? 'does not say its own yet' : `gets ${rentText(s.rent.now, per)}`}.` }) : null,
  ];
}

const details = (c) => (c.kind === 'rent'
  ? [`${rentText(c.rent, c.per)} a month per ${c.per}`, c.sf > 0 && `${fmt.integer(c.sf)} SF`]
  : [c.price > 0 && fmt.money(c.price), c.sf > 0 && `${fmt.integer(c.sf)} SF`, c.price > 0 && c.sf > 0 && `${perSF(c.price / c.sf)} per SF`, c.cap > 0 && `CAP ${fmt.percent2(c.cap)}`])
  .filter(Boolean).join(' · ');

/** ctx: { prop, onEdit, loadListings } ; loadListings is null when signed out. */
export function openComps({ prop, onEdit, loadListings }, opener) {
  const m = compute(prop), per = rentPer(prop), before = compsOf(prop);
  let { rows, skip } = compsOf(prop), similar = [];
  const said = el('div', { class: 'aftertax-answer', role: 'status' }), list = el('ul', { class: 'log-list' }), listings = el('div');

  function paint() {
    rows = compsOf({ comps: { rows } }).rows;
    render(said, answer(prop, m, compsSummary(prop, m, rows, similar.filter((l) => !skip.includes(l.id)))));
    render(list, rows.map((c) => {
      const name = c.name || (c.kind === 'rent' ? 'A rental' : 'A sale'), label = `Remove ${name}`;
      return el('li', {}, [
        el('div', { class: 'log-entry' }, [el('strong', { text: `${name}, ${c.kind === 'rent' ? 'rented' : 'sold'}${c.on ? ` ${fmt.shortDate(c.on)}` : ''}` }), el('span', { text: details(c) })]),
        el('button', { class: 'btn btn-icon log-remove', type: 'button', 'aria-label': label, title: label, onclick: () => { rows = rows.filter((x) => x !== c); changed(); address.focus(); } }, [window.House.icon('x')]),
      ]);
    }));
    list.hidden = !rows.length;
  }
  function changed() { paint(); d.setDirty(true); }

  // Asking prices, from Targets. They count unless ticked off.
  async function paintListings() {
    if (!TARGETS_ON) return undefined;
    const note = (text) => render(listings, [el('p', { class: 'view-note', text })]);
    if (!loadListings) return note('Sign in to see asking prices from Targets.');
    note('Loading asking prices from Targets…');
    try { similar = similarListings(prop, await within(loadListings(), () => d.box.isConnected && note('No answer about the listings in Targets yet.'))); }
    catch (e) { return d.box.isConnected && note("Couldn't load the listings in Targets."); }
    if (!d.box.isConnected) return;
    paint();
    if (!similar.length) return note('No listing in Targets has this Type and a similar size, so there are no asking prices yet.');
    const title = el('summary'), count = () => { title.textContent = `Asking prices from Targets (${similar.filter((l) => !skip.includes(l.id)).length} of ${similar.length} counted)`; };
    count();
    render(listings, [el('details', {}, [title,
      el('p', { class: 'view-note', text: 'Same Type, from half to twice the size, seen in the last year. What a seller asks is usually more than a building sells for.' }),
      el('ul', { class: 'log-list' }, similar.map((l) => {
        const tick = el('input', { type: 'checkbox', class: 'checkbox', checked: !skip.includes(l.id) });
        tick.addEventListener('change', () => { skip = tick.checked ? skip.filter((id) => id !== l.id) : [...skip, l.id]; count(); changed(); });
        return el('li', {}, [el('label', { class: 'escrow-tick' }, [tick, el('span', {}, [l.city ? `${l.name}, ${l.city}` : l.name, el('small', { text: `${details(listingComp(l))} · seen ${fmt.shortDate(l.last_seen)}` })])])]);
      }))])]);
    viewOnlyOffline(d);
  }

  // Add one by hand.
  const text = (props) => el('input', { class: 'input', type: 'text', autocomplete: 'off', ...props });
  const kind = el('select', { class: 'input' }, KINDS.map(([value, label]) => el('option', { value, text: label })));
  const address = text({ placeholder: 'e.g. 100 Main St' }), on = el('input', { class: 'input', type: 'date' });
  const price = numberInput('money', 0, true), sf = numberInput('count', 0, true), cap = numberInput('pct', 0, true), rent = numberInput('num', 0, true);
  const fields = { price: field('Price $', price.input), sf: field('SF', sf.input), cap: field('CAP %', cap.input), rent: field(`Rent, $ a month per ${per}`, rent.input) };
  const showKind = () => { const isRent = kind.value === 'rent'; fields.price.hidden = fields.cap.hidden = isRent; fields.rent.hidden = !isRent; };
  kind.addEventListener('change', showKind);
  showKind();
  const typedBoxes = () => [address, on, sf.input, ...(kind.value === 'rent' ? [rent.input] : [price.input, cap.input])];
  const typed = () => typedBoxes().some((n) => n.value.trim() !== '');
  function addTyped() {
    const row = compsOf({ comps: { rows: [{ kind: kind.value, name: address.value.trim(), on: on.value, price: price.value(), sf: sf.value(), cap: cap.value(), rent: rent.value(), per }] } }).rows[0];
    const why = compProblem(row), at = kind.value === 'rent' ? rent.input : row.price > 0 ? sf.input : price.input;
    if (why) { window.House.message(at, why); at.focus(); return false; }
    rows = [row, ...rows];
    [address, on, price.input, sf.input, cap.input, rent.input].forEach((n) => { n.value = ''; });
    changed();
    address.focus();
    return true;
  }

  // Or many at once, from a spreadsheet.
  const paste = el('textarea', { class: 'input', rows: '4', placeholder: 'Address\tDate sold\tPrice\tSF\tCAP' });
  const pasteNote = el('p', { class: 'view-note', role: 'status' });
  function addPasted() {
    const got = parseComps(paste.value, per);
    if (!got.rows.length) { window.House.message(paste, 'No row there has a price and SF, a CAP or a rent.'); paste.focus(); return false; }
    rows = [...rows, ...got.rows];
    paste.value = '';
    pasteNote.textContent = `${plural(got.rows.length, 'comp')} added.${got.skipped ? ` ${plural(got.skipped, 'row')} left out: no price and SF, CAP or usable rent.` : ''}`;
    changed();
    return true;
  }

  const add = (label, run) => el('div', { class: 'log-add' }, [el('button', { class: 'btn', type: 'button', text: label, 'data-writes': '', onclick: run })]);
  const save = primaryButton('Save');
  const d = houseDialog({
    title: 'Comps', className: 'comps-modal', opener,
    body: [
      said,
      list,
      listings,
      el('h3', { text: 'Add a comp' }),
      el('div', { class: 'log-form' }, [field('What', kind), field('Address', address), field('Date', on), fields.price, fields.rent, fields.sf, fields.cap]),
      add('Add comp', addTyped),
      el('details', {}, [
        el('summary', { text: 'Paste rows from a spreadsheet' }),
        el('p', { class: 'view-note', text: `Copy the rows with their headings: address, date, price, SF, CAP, or rent. Rents are turned into a month per ${per} where the headings and the SF allow it.` }),
        field('Rows', paste), add('Add these rows', addPasted), pasteNote,
      ]),
      el('p', { class: 'view-note', text: 'The middle comp is used, so one odd sale does not move it. None of this is in CAP, DSCR, IRR, the deal checks or the verdict.' }),
    ],
    footer: [cancelButton(), save],
  });
  paint();
  viewOnlyOffline(d);
  paintListings();
  save.addEventListener('click', () => {
    // Something typed and not added yet is meant to be kept.
    if ((typed() && !addTyped()) || (paste.value.trim() && !addPasted())) return;
    const next = compsOf({ comps: { rows, skip } });
    d.close();
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    if (next.rows.length || next.skip.length) prop.comps = next; else delete prop.comps;
    if (onEdit()) toast('Comps saved.');   // a refused save says so itself
  });
}
