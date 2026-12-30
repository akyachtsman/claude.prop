// views/list.js — the Properties page (design.md §5, §7, §15, §16): a toolbar
// (search, show, sort, Compare, Buying criteria, Archived (N), Import listing or rent roll, then + Add
// property at the right) over a grid of house cards. A card opens from anywhere
// on it; its one action, Archive, sits in the top-right corner and is confirmed
// by app.js.

import { OPENS, el, render } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { criteria, verdict } from '../criteria.js';
import { mostToPay, againstAsking } from '../most.js';
import { cashFit, ownCash } from '../cash.js';
import { STAGES, stageOf, isOpenOffer, isSold, nextStep, isLate } from '../property.js';
import { openExchanges, replaces } from '../exchange.js';
import { normalizeMedia } from '../media.js';
import { showPhoto } from '../filestore.js';
import { LISTING_IMPORT_ON } from '../config.js';
import { IMPORT_LABEL } from './import.js';
import { verdictPill } from './verdict-pill.js';

// The search, filter and order survive leaving the page and coming back (§11:
// Back returns to the same filters), for as long as the page is open.
let query = '';
let show = '';        // '' everything | 'meets' | a stage
let sort = 'added';

const high = (sel) => (a, b) => window.House.compare(numberOr(sel(a)), numberOr(sel(b)), 'desc');
const numberOr = (v) => (Number.isFinite(v) ? v : null);
// [key, label, comparator over { p, m }]; blanks go last.
const SORTS = [
  ['added', 'Order added', null],
  ['edited', 'Last edited', (a, b) => String(b.p.updatedAt || '').localeCompare(String(a.p.updatedAt || ''))],
  ['name', 'Name', (a, b) => window.House.compare(a.p.name || '', b.p.name || '', 'asc')],
  ['next', 'Next step date', (a, b) => window.House.compare(nextStep(a.p).date || null, nextStep(b.p).date || null, 'asc')],
  ['price', 'Lowest offer price', (a, b) => window.House.compare(a.p.offer.offerPrice || null, b.p.offer.offerPrice || null, 'asc')],
  ['cap', 'Highest CAP', high((r) => r.m.cap)],
  ['dscr', 'Highest DSCR', high((r) => r.m.dscr)],
  ['cashOnCash', 'Highest cash on cash', high((r) => r.m.cashOnCash)],
  ['irr', 'Highest IRR', high((r) => r.m.irr)],
];

// What the search box matches: the name, plus the type and location when the
// deal carries them.
function haystack(p) {
  const i = p.info || {};
  return [p.name, i.propertyType, i.subtype, i.address, i.city, i.state, i.zip].filter(Boolean).join(' ').toLowerCase();
}

function thumb(prop) {
  const [src] = normalizeMedia(prop.media).photos;
  if (!src) return null;
  const img = el('img', { class: 'lcard__photo', loading: 'lazy', alt: '' });
  img.addEventListener('error', () => img.remove());   // a listing takes its photos down
  showPhoto(img, src);
  return img;
}

function nextLine(prop) {
  const { text, date } = nextStep(prop);
  if (!text && !date) return null;
  const late = isLate(date);
  return el('p', { class: 'lcard__next' }, [
    'Next: ' + (text || 'follow up'),
    date ? el('span', { class: late ? 'neg' : null, text: ` by ${fmt.shortDate(date)}${late ? ' (late)' : ''}` }) : null,
  ]);
}

// "Most you can pay: $832,800, 38% below asking"; nothing when no price can be worked out.
function mostLine(prop) {
  const { price } = mostToPay(prop);
  if (price === null) return null;
  const gap = againstAsking(price, prop.info.askingPrice);
  return el('p', { class: 'lcard__most' }, ['Most you can pay: ', el('strong', { text: fmt.money(price) }), gap && `, ${gap.toLowerCase()}`]);
}

// "Cash needed: $402,000. Fits your cash", or your share of it with partners; nothing until there is cash to hold it against.
function cashLine(prop, m) {
  const cash = ownCash(prop, m.allInCost), fit = cashFit(m.allInCost, cash);
  return fit && el('p', { class: 'lcard__cash' }, [prop.split ? 'Your share of the cash: ' : 'Cash needed: ', el('strong', { text: fmt.money(cash) }), '. ', el('span', { class: fit.ok ? null : 'neg', text: fit.text })]);
}

// "Large enough for your 1031 exchange", for a deal still being worked on while a
// 1031 exchange is open. A share in a partnership does not count, whatever the price.
function replacesLines(prop, exchanges) {
  if (['Closed', 'Passed'].includes(stageOf(prop)) || !exchanges.length) return [];
  const said = prop.split ? ['With partners, your share may not count for your 1031 exchange. Ask your tax adviser']
    : replaces(prop.offer.offerPrice, exchanges);
  return said.map((text) => el('p', { class: 'lcard__replaces', text: `${text}.` }));
}

/** What the open offers would take together, against the cash to invest: '' with none open. */
function committedText(rows) {
  const open = rows.filter(({ p }) => isOpenOffer(p));
  if (!open.length) return '';
  const total = open.reduce((s, { p, m }) => s + ownCash(p, m.allInCost), 0), have = criteria().cashToInvest;
  const left = have - total;
  return `Cash committed: ${fmt.money(total)} across ${open.length} open ${open.length === 1 ? 'offer' : 'offers'}${
    !(have > 0) ? '.' : left >= 0 ? `, ${fmt.money(left)} of ${fmt.money(have)} left.` : `, ${fmt.money(-left)} more than your ${fmt.money(have)}.`}`;
}

function card(prop, m, ctx) {
  const name = prop.name || 'Untitled property';
  const kpi = (label, val) => el('div', { class: 'lcard__kpi' }, [
    el('span', { class: 'lcard__kpi-label', text: label }),
    el('span', { class: 'lcard__kpi-val', text: val }),
  ]);
  const archive = `Archive ${name}`;
  const { reason } = verdict(m);
  // A card with an action is a plain container (§5): the title is the opening
  // button, stretched over the card; the Archive icon sits above that overlay.
  return el('div', { class: 'card lcard' }, [
    el('div', { class: 'card-actions' }, [
      el('button', { class: 'btn btn-icon lcard__archive', type: 'button', 'data-writes': '', 'aria-label': archive, title: archive, onclick: (e) => ctx.archive(prop, e.currentTarget) }, [window.House.icon('archive')]),
    ]),
    el('div', { class: 'lcard__head' }, [thumb(prop), el('div', { class: 'lcard__heading' }, [
      el('button', { class: 'card-open lcard__open', type: 'button', onclick: () => ctx.open(prop.id) }, [
        el('span', { class: 'card-title lcard__name', text: name }),
      ]),
      el('div', { class: 'card-sub', text: [prop.info.propertyType, `Offer ${fmt.money(prop.offer.offerPrice)}`, `${fmt.integer(prop.info.rentableSF)} SF`].filter(Boolean).join(' · ') }),
    ])]),
    el('div', { class: 'lcard__status' }, [verdictPill(m), el('span', { class: 'pill lcard__stage', text: isSold(prop) ? 'Sold' : stageOf(prop) })]),
    reason ? el('p', { class: 'lcard__reason', text: reason }) : null,
    mostLine(prop),
    cashLine(prop, m),
    ...replacesLines(prop, ctx.exchanges),
    // The six headline numbers the owner reads the list by (§1.6), always the
    // same six: format.js renders "—" for anything not computable, so a card's
    // shape never shifts between properties.
    el('div', { class: 'lcard__kpis' }, [
      kpi('CAP', fmt.percent2(m.cap)), kpi('DSCR', fmt.ratio(m.dscr)),
      kpi('NOI', fmt.moneyCompact(m.noi)), kpi('Cash on cash', fmt.percent2(m.cashOnCash)),
      kpi('IRR', fmt.percent2(m.irr)), kpi('5-yr NPV', fmt.moneyCompact(m.npv)),
    ]),
    nextLine(prop),
    prop.updatedAt ? el('p', { class: 'lcard__edited', text: `Edited ${fmt.shortDate(prop.updatedAt)}` }) : null,
  ]);
}

// Archived (N): the archive icon, then the words; hidden when N is 0 (§7). By
// owner ruling it opens the Archive page rather than a pop-over.
function archivedButton(ctx) {
  const n = ctx.archivedCount();
  if (!n) return null;
  return el('button', { class: 'btn archived-btn', type: 'button', id: 'nav-archive', onclick: () => ctx.goArchive() }, [
    window.House.icon('archive'), el('span', { text: `Archived (${n})` }),
  ]);
}

/** No deals yet, here and on Home: the empty state carries the Add button itself
 *  (§15), with the two other ways in beside it. */
export function firstRun(ctx) {
  const host = el('div', { class: 'list-first' });
  const box = window.House.empty(host, {
    title: 'No properties yet.',
    text: `Add a property to judge it against your buying criteria, import a ${LISTING_IMPORT_ON ? 'listing or ' : ''}rent roll, or load a sample deal to explore.`,
    action: { label: '+ Add property', onClick: () => ctx.newProperty(), primary: true },
  });
  box.querySelector('.empty-act').after(
    el('button', { class: 'btn empty-act', type: 'button', ...OPENS, onclick: () => ctx.importUrl(), text: IMPORT_LABEL }),
    el('button', { class: 'btn empty-act', type: 'button', onclick: () => ctx.loadSample(), text: 'Load sample deal' }),
  );
  return host;
}
const option = ([value, text], current) => el('option', { value, selected: value === current ? true : null, text });

export function renderList(container, ctx) {
  const props = ctx.list();

  if (props.length === 0) {
    const archived = archivedButton(ctx);
    render(container, [el('h1', { text: 'Properties' }), firstRun(ctx), archived && el('div', { class: 'list-under' }, [archived])]);
    return;
  }

  // Each deal's metrics and search text are worked out once per page render,
  // not again on every keystroke in the search box.
  const rows = props.map((p) => ({ p, m: compute(p), text: haystack(p) }));
  const shows = ({ p, m }) => !show || (show === 'meets' ? verdict(m).pass === true : show === 'cash' ? (cashFit(m.allInCost, ownCash(p, m.allInCost)) || {}).ok === true : stageOf(p) === show);
  const committed = committedText(rows);
  const cards = { ...ctx, exchanges: openExchanges(ctx.sold()) };
  const grid = el('div', { class: 'grid lcard-grid' });
  function draw() {
    const q = query.trim().toLowerCase();
    const by = SORTS.find(([key]) => key === sort)[2];
    const shown = rows.filter((r) => (!q || r.text.includes(q)) && shows(r));
    if (by) shown.sort(by);
    if (!shown.length) {
      window.House.empty(grid, {
        title: show ? 'No properties match.' : 'No properties match your search.',
        action: { label: show ? 'Show all' : 'Clear search', onClick: () => { search.value = ''; query = ''; showSel.value = ''; show = ''; draw(); search.focus(); } },
      });
      grid.classList.add('lcard-grid--none');
      return;
    }
    grid.classList.remove('lcard-grid--none');
    render(grid, shown.map(({ p, m }) => card(p, m, cards)));
  }

  const search = el('input', { class: 'input', type: 'search', placeholder: 'Search properties…', 'aria-label': 'Search properties', value: query });
  search.addEventListener('input', () => { query = search.value; draw(); });
  const showSel = el('select', { class: 'input list-select', 'aria-label': 'Show' },
    [['', 'All deals'], ['meets', 'Meets criteria'], ...(criteria().cashToInvest > 0 || show === 'cash' ? [['cash', 'Fits your cash']] : []), ...STAGES.map((s) => [s, s])].map((o) => option(o, show)));
  showSel.addEventListener('change', () => { show = showSel.value; draw(); });
  const sortSel = el('select', { class: 'input list-select', 'aria-label': 'Sort by' }, SORTS.map((o) => option(o, sort)));
  sortSel.addEventListener('change', () => { sort = sortSel.value; draw(); });

  render(container, [
    el('h1', { text: 'Properties' }),
    // §16: search first, then the list's tools, then + Add at the right end.
    el('div', { class: 'toolbar list-toolbar' }, [
      el('label', { class: 'search' }, [window.House.icon('search'), search]),
      showSel, sortSel,
      el('button', { class: 'btn', type: 'button', id: 'nav-compare', onclick: () => ctx.goCompare(), text: 'Compare' }),
      el('button', { class: 'btn', type: 'button', id: 'nav-map', onclick: () => ctx.goMap(), text: 'Map' }),
      el('button', { class: 'btn', type: 'button', id: 'btn-criteria', 'data-writes': '', ...OPENS, onclick: (e) => ctx.openCriteria(e.currentTarget), text: 'Buying criteria' }),
      ctx.ownedCount() || ctx.sold().length ? el('button', { class: 'btn', type: 'button', id: 'nav-owned', onclick: () => ctx.goOwned(), text: `Owned (${ctx.ownedCount()})` }) : null,
      archivedButton(ctx),
      el('button', { class: 'btn', type: 'button', 'data-writes': '', ...OPENS, onclick: () => ctx.importUrl(), text: IMPORT_LABEL }),
      el('button', { class: 'btn btn-primary toolbar-add', type: 'button', 'data-writes': '', onclick: () => ctx.newProperty(), text: '+ Add property' }),
    ]),
    committed && el('p', { class: 'view-note list-committed', text: committed }),
    grid,
  ]);
  draw();
}
