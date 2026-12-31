// views/targets.js — Targets: listings found on LoopNet and Crexi, before they
// are deals. A search box, four tabs (New, Kept, Dismissed, Added) and one table
// each, best loan coverage first. The rows come fresh from the account every
// time the page opens; nothing is kept on the device. js/prospects.js holds the
// scoring and the deal a prospect becomes; app.js does the writes.

import { el, render, scrollWrap, field, busy, within, NO_ANSWER } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { criteria } from '../criteria.js';
import { againstAsking } from '../most.js';
import { cashFit } from '../cash.js';
import { STATUSES, coverage, mostForListing, cashForListing, pricePerSf, otherPrices, prospectText, sourceName, listingLink, dealType, filterListing, weeksListed, priceChange, cameBack, atYourPrice } from '../prospects.js';
import { replaces } from '../exchange.js';
import { sortHeader, bindSort } from './compare.js';

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// [label, value to sort by, text to show, numeric]. Coverage leads: it is what
// the list is ranked on.
const COLUMNS = [
  ['Loan coverage', (r) => r.coverage, (r) => fmt.ratio(r.coverage), true],
  ['Cap rate', (r) => num(r.p.cap_rate), (r) => fmt.percent2(num(r.p.cap_rate)), true],
  ['Price', (r) => num(r.p.price), (r) => fmt.money(num(r.p.price)), true],
  ['Most to pay', (r) => r.most, (r) => fmt.money(r.most), true],
  ['Size (SF)', (r) => num(r.p.size_sf), (r) => fmt.integer(num(r.p.size_sf)), true],
  ['Price / SF', (r) => r.perSf, (r) => fmt.money(r.perSf), true],
  ['City', (r) => r.p.city, (r) => r.p.city || '—', false],
  ['Type', (r) => r.p.property_type, (r) => r.p.property_type || '—', false],
  ['First seen', (r) => r.p.first_seen, (r) => fmt.shortDate(r.p.first_seen), false],
];

const EMPTY = {
  new: ['No new listings.', 'Listings you have not decided on yet appear here.'],
  kept: ['Nothing kept yet.', 'Press Keep on a new listing to hold it here.'],
  dismissed: ['Nothing dismissed.', 'Dismissed listings stay here, so they never come back as new.'],
  added: ['Nothing added yet.', 'Listings you add to your properties are linked from here.'],
};

// These outlast the page, so Back returns to the same tab, search and order (§11).
let query = '', tab = 'new', sortKey = 0, sortDir = 'desc';
// The filters outlast the visit too: kept on this device.
const FILTERS_KEY = 'propanalytics.targetFilters';
const NO_FILTERS = { minCap: 0, maxPrice: 0, type: '', city: '' };
let filters = { ...NO_FILTERS };
try { filters = { ...filters, ...JSON.parse(localStorage.getItem(FILTERS_KEY) || '{}') }; } catch (e) { /* none */ }
const filtering = () => !!(filters.minCap || filters.maxPrice || filters.type || filters.city);

// A row waiting for the account, and why its last write failed, by listing. Both outlast a
// redraw of the page: a refused save draws it again before the answer comes back.
const saving = new Map();   // id -> { label, word, done }: the button pressed, and its way back
const failed = new Map();   // id -> { label, why }
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/targets')) failed.clear(); });
let redraw = null;          // (id, patch): draws the page that is up again
let recheck = null;         // (id): reads one listing again, on the page that is up
let presses = 0;
const answered = new Map(); // id -> the number of the latest press the account has answered

const rowButtons = (id) => [...document.querySelectorAll(`.targets-table tr[data-id="${CSS.escape(id)}"] .row-actions button`)];
const pressed = (id, label) => rowButtons(id).find((b) => b.getAttribute('aria-label') === label);
const beside = (button, why) => window.House.message(button, why, { after: button.closest('.row-actions') });

export function renderTargets(container, ctx) {
  const host = el('div');
  const mapButton = ctx.signedIn ? el('button', { class: 'btn', type: 'button', id: 'targets-map', onclick: () => ctx.goMap(), text: 'Map' }) : null;
  render(container, [el('div', { class: 'targets-head' }, [el('h1', { text: 'Targets' }), mapButton]), host]);
  if (!ctx.signedIn) {
    window.House.empty(host, { title: 'Sign in to see your targets.', text: 'They are kept in your account, not on this device.' });
    return;
  }
  let asked = 0, got = false;   // the latest try; once one is answered, what the others bring is dropped
  load();

  async function load() {
    render(host, [el('p', { class: 'view-note', role: 'status', text: 'Loading…' })]);
    const mine = asked += 1;
    const empty = (title) => window.House.empty(host, { title, text: 'Check your connection and try again.', action: { label: 'Try again', onClick: load } });
    let list;
    const mute = () => got || mine !== asked || !host.isConnected;
    try { list = await within(ctx.load(), () => { if (!mute()) empty('No answer came.'); }); }
    catch (e) {
      if (!mute()) empty("Couldn't load your targets.");
      return;
    }
    if (got) return;   // a later answer may be older than a change made to the list on screen
    got = true;
    if (host.isConnected) show(list);
  }
  // Only that row takes what is read, and not if it is pressed again meanwhile: the other
  // rows may have been changed since the read began. Failing, the row stays as it is.
  recheck = (id) => {
    const since = presses;
    ctx.load().then((list) => {
      const now = list.find((p) => p.id === id);
      if (now && host.isConnected && !saving.has(id) && !((answered.get(id) || 0) > since)) redraw(id, { status: now.status, property_id: now.property_id });
    }, () => {});
  };

  function show(list) {
    if (!list.length) {
      window.House.empty(host, { title: 'No targets yet.', text: 'Listings found on LoopNet and Crexi appear here, scored and ready to keep or dismiss.' });
      return;
    }
    const rows = list.map((p) => ({ p, coverage: coverage(num(p.cap_rate)), most: mostForListing(p), perSf: pricePerSf({ price: num(p.price), size_sf: num(p.size_sf) }), text: prospectText(p) }));
    const exchanges = ctx.exchanges();   // 1031 exchanges that can still name a replacement
    const inTab = (status) => rows.filter((r) => r.p.status === status);

    const tabBtn = {}, panel = {};
    for (const [status] of STATUSES) {
      tabBtn[status] = el('button', { type: 'button', role: 'tab', id: `targets-tab-${status}`, 'aria-controls': `targets-panel-${status}`, 'aria-selected': String(status === tab) });
      panel[status] = el('div', { id: `targets-panel-${status}`, role: 'tabpanel', 'aria-labelledby': `targets-tab-${status}`, hidden: status !== tab });
    }
    const tabs = el('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Listings by status' }, Object.values(tabBtn));
    tabs.addEventListener('house:select', (e) => { tab = e.detail.tab.id.replace('targets-tab-', ''); draw(); });

    const search = el('input', { class: 'input', type: 'search', placeholder: 'Search targets…', 'aria-label': 'Search targets', value: query });
    search.addEventListener('input', () => { query = search.value; draw(); });

    // Lowest cap rate, highest price, type and city, over every tab.
    const setFilter = (change) => {
      filters = { ...filters, ...change };
      try { localStorage.setItem(FILTERS_KEY, JSON.stringify(filters)); } catch (e) { /* this visit only */ }
      draw();
    };
    const numberFilter = (key, placeholder, toValue, shown) => {
      const input = el('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder, value: filters[key] ? shown(filters[key]) : '' });
      input.addEventListener('input', () => setFilter({ [key]: Math.max(0, toValue(commitNumericInput(input.value, { money: key === 'maxPrice' }).value)) || 0 }));
      input.addEventListener('blur', () => { input.value = filters[key] ? shown(filters[key]) : ''; });
      return input;
    };
    const choice = (key, all, values) => {
      // A choice kept from before stays listed, even with nothing left in it.
      const options = [...new Set([...values.filter(Boolean), ...(filters[key] ? [filters[key]] : [])])].sort((a, b) => a.localeCompare(b));
      const select = el('select', { class: 'input' }, [['', all], ...options.map((v) => [v, v])].map(([value, text]) => el('option', { value, selected: value === filters[key] ? true : null, text })));
      select.addEventListener('change', () => setFilter({ [key]: select.value }));
      return select;
    };
    const boxes = [
      ['Lowest cap rate %', numberFilter('minCap', 'e.g. 7', (v) => v / 100, fmt.percentInput)],
      ['Highest price $', numberFilter('maxPrice', 'e.g. 1,500,000', (v) => v, fmt.numberField)],
      ['Type', choice('type', 'All types', list.map((p) => dealType(p.property_type)))],
      ['City', choice('city', 'All cities', list.map((p) => p.city))],
    ];
    const clearAll = () => {
      search.value = ''; query = '';
      boxes.forEach(([, box]) => { box.value = ''; });
      setFilter(NO_FILTERS);
      search.focus();
    };
    const clearBtn = el('button', { class: 'btn targets-clear', type: 'button', text: 'Clear filters', onclick: clearAll });
    const count = el('p', { class: 'view-note targets-count', role: 'status' });
    // On a phone the filters wait behind this button (project.css), so the listings
    // start on its first screen. Open already when one is set.
    const fold = el('button', { class: 'btn targets-fold', type: 'button', 'aria-expanded': String(filtering()), 'aria-controls': 'targets-filters', text: 'Filters' });
    fold.addEventListener('click', () => fold.setAttribute('aria-expanded', String(fold.getAttribute('aria-expanded') !== 'true')));

    const { loan: { ltv, rate, termYears }, minDscr, cashToInvest } = criteria();
    render(host, [
      el('div', { class: 'toolbar list-toolbar' }, [el('label', { class: 'search' }, [window.House.icon('search'), search]), tabs]),
      fold,
      el('div', { class: 'targets-filters', id: 'targets-filters' }, [...boxes.map(([label, box]) => field(label, box)), clearBtn]),
      count,
      // Folded, so a phone shows the listings on its first screen.
      el('details', { class: 'view-note targets-how' }, [
        el('summary', { text: "The sellers' own numbers, not checked. How they are scored" }),
        el('p', { text: `Loan coverage is the advertised cap rate against a loan of ${fmt.percent(ltv)} at ${fmt.percent2(rate)} ${termYears > 0 ? `over ${termYears} years` : 'with no years set, so there is none to show'}${minDscr > 0 ? `; ${fmt.ratio(minDscr)} or more is green` : ''}. Most to pay is the highest price at which the seller's income still meets your minimum CAP and DSCR on that loan; a kept listing asking that or less is marked. ${cashToInvest > 0 ? 'The cash down is on that loan too, before fees. ' : ''}Change them in Buying criteria.` }),
      ]),
      ...Object.values(panel),
    ]);
    window.House.segmented(tabs);
    draw();
    redraw = (id, patch) => {
      if (!host.isConnected) return;
      const row = rows.find((r) => r.p.id === id);
      if (row && patch) Object.assign(row.p, patch);
      draw();
    };

    function draw() {
      for (const [status, word] of STATUSES) {
        tabBtn[status].textContent = `${word} (${inTab(status).length})`;
        if (status !== tab) render(panel[status], []);
      }
      const all = inTab(tab), q = query.trim().toLowerCase();
      const found = q ? all.filter((r) => r.text.includes(q)) : all;
      const shown = found.filter((r) => filterListing(r.p, filters) === 'pass');
      const unstated = found.filter((r) => filterListing(r.p, filters) === 'unknown').length;
      clearBtn.hidden = !filtering();
      count.textContent = !filtering() || !all.length ? '' : `Showing ${shown.length} of ${all.length}.${
        unstated ? ` ${unstated} left out for not stating ${[filters.minCap && 'a cap rate', filters.maxPrice && 'a price'].filter(Boolean).join(' or ')}.` : ''}`;
      if (!shown.length) {
        window.House.empty(panel[tab], !all.length ? { title: EMPTY[tab][0], text: EMPTY[tab][1] } : {
          title: filtering() ? 'No listings match your filters.' : 'No listings match your search.',
          action: { label: filtering() ? 'Clear filters' : 'Clear search', onClick: clearAll },
        });
        return null;
      }
      return drawTable(shown);
    }

    function drawTable(shown) {
      const keyOf = sortKey === 'name' ? (r) => r.p.name : COLUMNS[sortKey][1];
      const sorted = shown.slice().sort((a, b) => window.House.compare(keyOf(a) ?? null, keyOf(b) ?? null, sortDir));
      const head = el('tr', {}, [
        sortHeader('name', 'Listing', false, sortKey, sortDir),
        ...COLUMNS.map(([label, , , isNum], i) => sortHeader(i, label, isNum, sortKey, sortDir)),
        el('th', { scope: 'col', class: 'compare-actions-col', text: 'Actions' }),
      ]);
      head.firstChild.classList.add('compare-name-col');
      const table = el('table', { class: 'table compare-table compare-table--rows targets-table' }, [
        el('thead', {}, head),
        el('tbody', {}, sorted.map((r) => el('tr', { dataset: { id: r.p.id } }, [
          el('td', { class: 'compare-name-col' }, [listing(r.p)]),
          ...COLUMNS.map((c) => cell(r, c, exchanges)),
          el('td', { class: 'compare-actions-col' }, [actions(r)]),
        ]))),
      ]);
      render(panel[tab], [scrollWrap('table-wrap compare-wrap', table)]);
      bindSort(table, (k, d) => { sortKey = k; sortDir = d; return draw(); });
      for (const [id, { label, why }] of failed) { const b = pressed(id, label); if (b) beside(b, why); }
      return table;
    }

    // One act on one row: the button says what it is doing while the account is
    // written, then the row leaves for its new tab and focus goes to the row that
    // took its place, unless the table was redrawn meanwhile (the user is
    // elsewhere). A failed write leaves the row where it was and says why beside it.
    async function act(r, btn, word, run, said, then) {
      const tr = btn.closest('tr'), at = [...tr.parentNode.children].indexOf(tr), { id } = r.p;
      const job = { label: btn.getAttribute('aria-label'), word, n: presses += 1 };
      failed.delete(id);
      tr.querySelectorAll('.compare-actions-col .inline-msg').forEach((n) => n.remove());
      saving.set(id, job);
      job.done = busy(btn, word, { timed: false });   // timed below: a redraw makes the button anew
      rowButtons(id).forEach((b) => { b.disabled = true; });
      // The row works again, and why shows beside the button that was pressed.
      const stays = (reason) => {
        failed.set(id, { label: job.label, why: reason });
        job.done();
        rowButtons(id).forEach((b) => { b.disabled = false; });
        const again = pressed(id, job.label);
        if (!again) { ctx.say(reason === NO_ANSWER ? `No answer came about ${r.p.name}. Try again.` : reason, { error: true }); return; }   // that row is not on screen now
        beside(again, reason);
        if (document.activeElement === document.body) again.focus();
      };
      const { failed: why, patch } = await within(run(r.p), () => { saving.delete(id); stays(NO_ANSWER); });
      const late = saving.get(id) !== job;   // no answer in time: the row was given back, and may be waiting again
      if (!late) saving.delete(id);
      // A later press was answered first, so this answer may be out of date: ask what the account holds.
      if ((answered.get(id) || 0) > job.n) { recheck(id); return; }
      if (why) {
        if (!saving.has(id)) stays(why);
        return;
      }
      answered.set(id, job.n);
      failed.delete(id);
      Object.assign(r.p, patch);
      ctx.say(said);
      if (host.isConnected) {
        const stayed = tr.isConnected, table = draw();
        if (stayed && !late) {
          const next = table && table.tBodies[0].rows[Math.min(at, table.tBodies[0].rows.length - 1)];
          (next ? next.querySelector('.row-actions button') : tabBtn[tab]).focus();
        }
      } else if (redraw) redraw(id, patch);
      if (then) then(patch);
    }

    function actions(r) {
      const { p } = r, name = p.name;
      const to = (status, word, doing, said, primary) => el('button', {
        class: 'btn' + (primary ? ' btn-primary' : ''), type: 'button', 'aria-label': `${word} ${name}`, text: word,
        onclick: (e) => act(r, e.currentTarget, doing, (x) => ctx.update(x, { status }), `${name} ${said}.`),
      });
      const add = (word) => el('button', {
        class: 'btn btn-primary targets-add', type: 'button', 'aria-label': `${word}: ${name}`, text: word,
        onclick: (e) => act(r, e.currentTarget, 'Adding…', ctx.add, `${name} added to your properties.`, (now) => ctx.offerPapers(now.property_id)),
      });
      const set = {
        new: () => [add('Add to my properties'), to('kept', 'Keep', 'Keeping…', 'kept'), to('dismissed', 'Dismiss', 'Dismissing…', 'dismissed')],
        kept: () => [add('Add to my properties'), to('dismissed', 'Dismiss', 'Dismissing…', 'dismissed')],
        dismissed: () => [to('new', 'Restore', 'Restoring…', 'restored to New')],
        added: () => [ctx.hasDeal(p.property_id)
          ? el('button', { class: 'btn', type: 'button', 'aria-label': `Open ${name}`, text: 'Open', onclick: () => ctx.open(p.property_id) })
          : add('Add again')],
      };
      const buttons = set[p.status]();
      const job = saving.get(p.id);   // the table drawn again while the row waits
      if (job) buttons.forEach((b) => { if (b.getAttribute('aria-label') === job.label) job.done = busy(b, job.word, { timed: false }); else b.disabled = true; });
      return el('div', { class: 'row-actions' }, buttons);
    }
  }
}

// The name, the street under it when the name is not the street, and a link to
// each site it was seen on.
function listing(p) {
  return el('div', { class: 'targets-listing' }, [
    el('strong', { text: p.name }),
    p.address && p.address !== p.name ? el('span', { class: 'targets-sub', text: p.address }) : null,
    p.note ? el('span', { class: 'targets-sub', text: p.note }) : null,
    p.status === 'kept' && atYourPrice(p) ? el('span', { class: 'targets-back' }, [el('span', { class: 'pill pill-success', text: atYourPrice(p) })]) : null,
    cameBack(p) ? el('span', { class: 'targets-back' }, [el('span', { class: 'pill pill-info', text: cameBack(p) })]) : null,
    el('span', { class: 'targets-links' }, (p.links || []).map((l) => {
      const { url, site } = listingLink(l.url) || {};
      return url && el('a', { class: 'link-action', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${p.name} on ${site}, opens in a new tab`, text: `${site} ↗` });
    })),
  ]);
}

// "$360,000 down. Fits your cash", once there is cash to hold it against.
function cashNote(p) {
  const down = cashForListing(p), fit = cashFit(down);
  return fit && el('span', { class: 'targets-sub targets-cash' + (fit.ok ? '' : ' neg'), text: `${fmt.money(down)} down. ${fit.text}` });
}

function cell(r, [label, , text, isNum], exchanges) {
  const { minDscr } = criteria();
  const good = label === 'Loan coverage' && minDscr > 0 && r.coverage >= minDscr;
  return el('td', { class: (isNum ? 'num' : '') + (good ? ' cell--best' : '') || null }, [
    text(r),
    // A site that asks a different price says so under the row's own.
    label === 'Most to pay' ? el('span', { class: 'targets-sub', text: againstAsking(r.most, num(r.p.price)) }) : null,
    label === 'First seen' ? el('span', { class: 'targets-sub', text: weeksListed(r.p) }) : null,
    label === 'Price' && priceChange(r.p) ? el('span', { class: 'targets-sub' + (priceChange(r.p).startsWith('Down') ? ' targets-cut' : ''), text: priceChange(r.p) }) : null,
    label === 'Price' ? cashNote(r.p) : null,
    // Only while it can still be picked: not one put away, or a deal already.
    ...(label === 'Price' && ['new', 'kept'].includes(r.p.status) ? replaces(num(r.p.price), exchanges).map((said) => el('span', { class: 'targets-sub targets-replaces', text: said })) : []),
    ...(label === 'Price' ? otherPrices(r.p).map((l) => el('span', { class: 'targets-sub', text: `${sourceName(l.source)}: ${fmt.money(Number(l.price))}` })) : []),
  ]);
}
