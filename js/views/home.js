// views/home.js — Home, where the app opens (#/): a card for each place with
// what is in it now, then the deals' next steps, soonest first. With no deals
// yet, the same ways to start as the Properties page come first.

import { OPENS, el, render, download, within } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { criteria, verdict } from '../criteria.js';
import { marketData, screenMarket } from '../markets.js';
import { nextSteps, isLate } from '../property.js';
import { portfolio } from '../owned.js';
import { calendarEvents, calendarFile } from '../calendar.js';
import { atYourPrice } from '../prospects.js';
import { TARGETS_ON } from '../config.js';
import { firstRun } from './list.js';

const STEPS_SHOWN = 5;
let allSteps = false;   // Show all was pressed: kept while the page is drawn again
const count = (n, one, many) => `${fmt.integer(n)} ${n === 1 ? one : many}`;

// A place: its name, what is in it now, what it is for. A link, or a button for
// the one that opens a dialog.
function place({ id, title, now, about, href, onclick }) {
  const inside = [
    el('span', { class: 'card-title', text: title }),
    now instanceof Node ? now : el('span', { class: 'home-card__now', text: now }),
    el('span', { class: 'card-sub', text: about }),
  ];
  return href ? el('a', { class: 'card home-card', id, href }, inside)
    : el('button', { class: 'card home-card', id, type: 'button', ...OPENS, onclick, 'data-writes': '' }, inside);
}

function dealsNow(deals) {
  if (!deals.length) return 'No deals yet';
  const pass = deals.filter((p) => verdict(compute(p)).pass === true).length;
  return `${count(deals.length, 'deal', 'deals')}, ${pass || 'none'} ${pass === 1 ? 'meets' : 'meet'} your criteria`;
}

function analysisNow(p) {
  if (!p) return 'No deals yet';
  const m = compute(p);
  return `${p.name || 'Untitled property'}: CAP ${fmt.percent2(m.cap)}, DSCR ${fmt.ratio(m.dscr)}`;
}

function marketsNow() {
  const { markets, conditions } = marketData();
  if (!markets.length) return 'No markets yet';
  const look = markets.filter((k) => screenMarket(k, conditions).verdict === 'Look').length;
  return `${count(markets.length, 'market', 'markets')}, ${look || 'none'} worth a look`;
}

function ownedNow(deals, sold) {
  if (!deals.length) return `Nothing owned now, ${fmt.integer(sold)} sold`;
  const { equity, dscr } = portfolio(deals);
  return `${count(deals.length, 'property', 'properties')}, equity ${fmt.money(equity)}${dscr === null ? '' : `, DSCR ${fmt.ratio(dscr)}`}`;
}

function criteriaNow() {
  const { minCap, minDscr, minCashOnCash, minIrr } = criteria();
  const set = [['CAP', minCap, fmt.percent2], ['DSCR', minDscr, fmt.ratio], ['Cash on cash', minCashOnCash, fmt.percent2], ['IRR', minIrr, fmt.percent2]]
    .filter(([, min]) => min > 0).map(([label, min, show]) => `${label} ${show(min)}`);
  return set.length ? `At least ${set.join(', ')}` : 'No minimums set';
}

// The one card filled from the account: it is there at once, and the count and
// the kept listings at your price fill in.
function targetsNow(ctx) {
  const found = el('span', { text: ctx.signedIn ? 'Counting…' : 'Sign in to see your targets' });
  const now = el('span', { class: 'home-card__now', role: 'status' }, [found]);
  const atPrice = (kept) => {
    const reached = kept.filter(atYourPrice).length;
    if (reached) now.append(' ', el('span', { class: 'home-card__good', text: `${count(reached, 'kept listing', 'kept listings')} at your price` }));
  };
  const isNew = (n) => { found.textContent = n ? count(n, 'new listing', 'new listings') : 'No new listings'; };
  if (ctx.signedIn && ctx.listings) {
    isNew(ctx.listings.filter((p) => p.status === 'new').length);
    atPrice(ctx.listings.filter((p) => p.status === 'kept'));
  } else if (ctx.signedIn) {
    within(ctx.newTargets(), () => { found.textContent = 'No answer about your listings yet'; })
      .then(isNew)
      .catch(() => { found.textContent = "Couldn't count your listings"; });
    ctx.keptTargets().then(atPrice).catch(() => now.append(' ', el('span', { class: 'card-sub', text: "Couldn't check your kept listings" })));
  }
  return now;
}

/** A heading with "Add to calendar" beside it, when `deals` have a date to add. */
export function headWithCalendar(text, deals) {
  const events = calendarEvents(deals);
  const button = events.length ? el('button', { class: 'btn', type: 'button', text: 'Add to calendar',
    title: 'Download a calendar file with these dates',
    onclick: () => download(calendarFile(events), 'property-dates', 'ics', 'text/calendar') }) : null;
  return el('div', { class: 'home-head home-head--action' }, [el('h2', { text }), button]);
}

function stepsTable(deals, ctx) {
  // A step with no date goes last.
  const rows = deals.flatMap((p) => nextSteps(p).map((step) => ({ p, ...step })))
    .sort((a, b) => window.House.compare(a.date || null, b.date || null, 'asc'));
  if (!rows.length) {
    // What you own can still have dates to add: leases ending, loans due.
    return calendarEvents(deals).length ? [headWithCalendar('Dates ahead', deals),
      el('p', { class: 'view-note', text: 'The calendar file has the leases ending and loans due on the properties you own.' })] : [];
  }
  const th = (text) => el('th', { scope: 'col', text });
  const row = ({ p, text, date }) => el('tr', {}, [
    el('td', {}, [el('button', { class: 'row-open', type: 'button', text: p.name || 'Untitled property', onclick: () => ctx.open(p.id) })]),
    el('td', { text: text || 'Follow up' }),
    el('td', { class: isLate(date) ? 'neg' : null, text: date ? `${fmt.shortDate(date)}${isLate(date) ? ' (late)' : ''}` : '—' }),
  ]);
  const body = el('tbody', {}, rows.slice(0, allSteps ? rows.length : STEPS_SHOWN).map(row));
  const more = !allSteps && rows.length > STEPS_SHOWN ? el('button', { class: 'btn home-more', type: 'button', text: `Show all ${rows.length} steps` }) : null;
  if (more) {
    more.addEventListener('click', () => {
      allSteps = true;
      body.append(...rows.slice(STEPS_SHOWN).map(row));
      more.remove();
      body.rows[STEPS_SHOWN].querySelector('.row-open').focus();   // the button that had it is gone
    });
  }
  return [
    headWithCalendar('Next steps', deals),
    el('div', { class: 'table-wrap' }, [el('table', { class: 'table home-steps' }, [
      el('thead', {}, [el('tr', {}, [th('Deal'), th('Next step'), th('By')])]),
      body,
    ])]),
    more,
  ];
}

export function renderHome(container, ctx) {
  const deals = ctx.list();
  if (!ctx.refresh) allSteps = false;
  render(container, [
    el('h1', { text: 'Home' }),
    deals.length ? null : firstRun(ctx),
    el('div', { class: 'grid home-grid' }, [
      place({ id: 'home-analysis', title: 'Analysis', href: '#/analysis', now: analysisNow(ctx.lastDeal), about: 'The full numbers for one deal. Opens the one you looked at last.' }),
      place({ id: 'home-properties', title: 'Properties', href: '#/properties', now: dealsNow(deals), about: 'The deals you are working on, each judged against your criteria.' }),
      TARGETS_ON ? place({ id: 'home-targets', title: 'Targets', href: '#/targets', now: targetsNow(ctx), about: 'Listings from LoopNet and Crexi, waiting for you to keep or dismiss.' }) : null,
      place({ id: 'home-markets', title: 'Markets', href: '#/markets', now: marketsNow(), about: 'Which places and property types are worth buying in today.' }),
      place({ id: 'home-compare', title: 'Compare', href: '#/compare', now: deals.length > 1 ? `${count(deals.length, 'deal', 'deals')} side by side` : 'Needs two deals', about: 'Every number for every deal in one table, best and worst marked.' }),
      place({ id: 'home-criteria', title: 'Buying criteria', onclick: (e) => ctx.openCriteria(e.currentTarget), now: criteriaNow(), about: 'What a deal has to clear, and what a new deal starts with.' }),
      ctx.owned.length || ctx.soldCount ? place({ id: 'home-owned', title: 'Owned', href: '#/owned', now: ownedNow(ctx.owned, ctx.soldCount), about: 'The deals you closed, added together, against the numbers you bought them on.' }) : null,
      ctx.archivedCount ? place({ id: 'home-archive', title: 'Archived', href: '#/archive', now: count(ctx.archivedCount, 'deal', 'deals'), about: 'Deals you put away. Restore one, or delete it for good.' }) : null,
    ]),
    ...stepsTable(deals, ctx),
  ]);
}
