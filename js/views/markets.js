// views/markets.js — the Markets page: where to look under today's conditions.
// The property types first (what each pays against what a buyer needs today),
// then the user's own markets, best first, each with its verdict from
// js/markets.js. Every figure is typed in; nothing is fetched.

import { OPENS, el, render, scrollWrap, houseDialog, field, cancelButton, primaryButton, saving, toast } from '../dom.js';
import { fillWindow, showWindow } from '../live.js';
import * as fmt from '../format.js';
import { evalMath } from '../mathinput.js';
import { MARKET_TYPES, RATE_FIELDS, NATIONAL_FIELDS, conditionsAge, fieldsFor, marketData, neededCap, newMarket, rankMarkets, ratesDate, sameRecord, screenMarket } from '../markets.js';
import { ruleList } from './rule-list.js';

const VERDICT = { Look: 'pill pill-success', Watch: 'pill pill-warning', Skip: 'pill pill-danger' };
const LOOK = { Yield: 'pays now', Growth: 'growing', Both: 'pays and growing' };
const verdictPill = (s) => el('span', { class: VERDICT[s.verdict] || 'pill', text: !s.verdict ? 'Needs data' : s.verdict === 'Look' ? `Look: ${LOOK[s.reason]}` : s.verdict });
// Points between two rates ("+0.46 pt") and the value to sort by.
function gap(rate, need) {
  if (!Number.isFinite(rate) || !Number.isFinite(need)) return ['—', null];
  const v = rate - need;
  return [`${v < 0 ? '-' : '+'}${Math.abs(v * 100).toFixed(2)} pt`, v];
}

// A figure's text box. value() is null when blank, undefined when it is not a number.
function figure(label, kind, start) {
  const input = el('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off' });
  input.value = !Number.isFinite(start) ? '' : kind === 'pct' ? fmt.percentInput(start) : String(start);
  return { input, node: field(kind === 'pct' ? `${label} %` : kind === 'money' ? `${label} $` : label, input), value: () => {
    const r = evalMath(input.value, kind === 'money');
    if (r.empty) return null;
    return r.ok ? (kind === 'pct' ? r.value / 100 : r.value) : undefined;
  } };
}
// Every figure's value, or null after pointing at the first one that is not a number.
function readAll(figures) {
  const bad = figures.find((f) => f.value() === undefined);
  if (!bad) return figures.map((f) => f.value());
  window.House.message(bad.input, 'Enter a number, or leave it blank.');
  bad.input.focus();
  return null;
}

// A form saves over the record it opened. If another device changed that record
// meanwhile, nothing is saved and this says so at `box`; closing the form shows
// the newer one. Returns whether it is safe to save.
export function unchanged(before, now, box) {
  return sameRecord(before, now) || newer(box);
}
function newer(box) {
  window.House.message(box, 'This was changed on another device while it was open here. Close it and open it again to see the latest.');
  box.focus();
  return false;
}

// A plain table: cells are text, [text, sort value], or nodes.
function table(head, rows, sort) {
  const th = ([label, num]) => el('th', { scope: 'col', class: num ? 'num' : null }, [sort ? el('button', { class: 'th-sort', type: 'button', text: label }) : label]);
  const td = (cell, i) => {
    const num = head[i][1] ? 'num' : null;
    if (cell instanceof Node) return el('td', { class: num }, [cell]);
    const [text, by] = Array.isArray(cell) ? cell : [cell];
    return el('td', { class: num, 'data-sort-value': by === undefined ? null : String(by ?? ''), text });
  };
  const t = el('table', { class: 'table markets-table' }, [
    el('thead', {}, [el('tr', {}, head.map(th))]),
    el('tbody', {}, rows.map((r) => el('tr', {}, r.map(td)))),
  ]);
  if (sort) window.House.sortable(t);
  return scrollWrap('table-wrap', t);
}
const pct = (v) => [fmt.percent2(v), v];

export function renderMarkets(container, ctx) {
  const { conditions: c, markets } = marketData();
  const age = conditionsAge(c), before = ctx.saved().conditions;

  // ── today's conditions ──
  function openConditions(opener) {
    const rates = RATE_FIELDS.map(([key, label]) => ({ key, ...figure(label, 'pct', c[key]) }));
    const national = MARKET_TYPES.map((type) => ({ type, figures: NATIONAL_FIELDS.map(([key, label]) => ({ key, ...figure(label, 'pct', c.national[type][key]) })) }));
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Market conditions', className: 'market-modal', opener,
      body: [
        el('p', { text: "Today's rates and national averages. Every market and deal is judged against them. Saving dates them today; a blank one leaves its rule unjudged." }),
        el('div', { class: 'desc-grid' }, rates.map((f) => f.node)),
        ...national.flatMap(({ type, figures }) => [el('h3', { class: 'check-group', text: `${type}, national` }), el('div', { class: 'desc-grid desc-grid--four' }, figures.map((f) => f.node))]),
      ],
      footer: [cancelButton(), save],
    });
    save.addEventListener('click', async () => {
      const all = [...rates, ...national.flatMap((n) => n.figures)];
      const values = readAll(all);
      if (!values) return;
      const at = new Map(all.map((f, i) => [f, values[i]]));
      const pick = (figures) => Object.fromEntries(figures.map((f) => [f.key, at.get(f)]));
      const next = { asOf: new Date().toLocaleDateString('en-CA'), ...pick(rates), national: Object.fromEntries(national.map((n) => [n.type, pick(n.figures)])) };
      const saved = await saving(d, save, () => ctx.saveConditions(next, before));
      if (saved) d.close(); else if (saved === null) newer(rates[0].input);
    });
  }

  // ── one market ──
  function openForm(opener, held) {
    const start = held || newMarket({ id: ctx.newId() });
    const name = el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'e.g. Reno, NV' });
    name.value = start.name;
    const type = el('select', { class: 'input' }, MARKET_TYPES.map((t) => el('option', { value: t, selected: t === start.type, text: t })));
    const rising = el('input', { type: 'checkbox', class: 'checkbox', id: 'market-rising', checked: start.vacancyRising });
    const grid = el('div', { class: 'desc-grid' });
    let figures = [];
    // The fields follow the type; what is typed in one both types ask for stays.
    function draw() {
      const typed = new Map(figures.map((f) => [f.key, f.input.value]));
      figures = fieldsFor(type.value).map(({ key, label, kind }) => {
        const f = { key, ...figure(label, kind, start[key]) };
        if (typed.has(key)) f.input.value = typed.get(key);
        return f;
      });
      render(grid, figures.map((f) => f.node));
    }
    draw();
    type.addEventListener('change', draw);
    const save = primaryButton('Save');
    const d = houseDialog({
      title: held ? 'Edit market' : 'Add a market', className: 'market-modal', opener, initialFocus: name,
      body: [
        el('p', { text: 'Fill in what you know. Broker market reports and the Census Bureau publish most of these; a blank one leaves its rule unjudged.' }),
        el('div', { class: 'desc-grid' }, [field('Market', name), field('Property type', type)]),
        grid,
        el('label', { class: 'market-rising', for: 'market-rising' }, [rising, el('span', { text: 'Vacancy is rising' })]),
      ],
      footer: [cancelButton(), save],
    });
    save.addEventListener('click', async () => {
      if (!name.value.trim()) { window.House.message(name, 'Name the market.'); name.focus(); return; }
      const values = readAll(figures);
      if (!values) return;
      const next = { ...start, name: name.value.trim(), type: type.value, vacancyRising: rising.checked, ...Object.fromEntries(figures.map((f, i) => [f.key, values[i]])) };
      const saved = await saving(d, save, () => ctx.saveMarket(next.id, next, held, `${next.name} saved.`));
      if (saved) d.close(); else if (saved === null) newer(name);
    });
  }

  async function remove(k, opener) {
    const deals = ctx.dealsIn(k).length;
    const yes = await window.House.confirm({
      title: `Delete ${k.name}?`,
      body: `Its figures are deleted.${deals ? ` ${deals === 1 ? '1 deal is' : `${deals} deals are`} compared with it now and will have no market.` : ''} This cannot be undone.`,
      confirm: 'Delete', kind: 'delete', opener,
    });
    if (yes && await ctx.saveMarket(k.id, null, k, `${k.name} deleted.`) === null) toast(`${k.name} was changed on another device, so it is still here. Look at it again.`, { error: true });
  }

  const marketWindow = (k, s, opener, close) => {
    const rules = (g) => s.rules.filter((r) => r.group === g);
    const edit = el('button', { class: 'btn', type: 'button', text: 'Edit' });
    const del = el('button', { class: 'btn', type: 'button', text: 'Delete' });
    edit.addEventListener('click', () => { close(); openForm(opener, k); });
    del.addEventListener('click', () => { close(); remove(k, opener); });
    return {
      title: `${k.name}, ${k.type.toLowerCase()}`, className: 'checks-modal',
      body: [
        el('p', {}, [verdictPill(s), ` ${s.passed} of ${s.judged} rules pass${s.missing ? `, ${s.missing} without data` : ''}.`]),
        ...ruleList('Pays enough today: both must pass', rules('yield')),
        ...ruleList('Set to grow: 4 of 5 must pass', rules('growth')),
        ...ruleList('Cautions: at most 1 may fail', rules('caution')),
      ],
      footer: [del, edit],
    };
  };

  // ── the page ──
  const byType = MARKET_TYPES.map((type) => {
    const n = c.national[type], need = neededCap(type, c);
    return [type, pct(n.capRate), pct(need), gap(n.capRate, need),
      pct(n.rentGrowth), pct(n.vacancy), pct(n.supply)];
  });
  const ranked = rankMarkets(markets.map((market) => ({ market, screen: screenMarket(market, c) })));
  const rows = ranked.map(({ market: k, screen: s }, i) => {
    const need = neededCap(k.type, c);
    const open = el('button', { class: 'row-open', type: 'button', ...OPENS, text: k.name, onclick: () => showWindow(`market ${k.id}`, open, (close) => marketWindow(k, s, open, close)) });
    fillWindow(`market ${k.id}`, open, (close) => marketWindow(k, s, open, close));
    const pill = verdictPill(s);
    return [open, k.type, pill, [`${s.passed} of ${s.judged}`, s.judged ? s.passed / s.judged : null], pct(k.capRate),
      gap(k.capRate, need),
      pct(k.rentGrowth), pct(k.vacancy), pct(k.supply), pct(k.popGrowth), pct(k.jobGrowth), [String(ctx.dealsIn(k).length), ctx.dealsIn(k).length]];
  });

  const add = (e) => openForm(e.currentTarget);
  const mine = el('div');
  render(container, [
    el('h1', { text: 'Markets' }),
    el('div', { class: 'toolbar' }, [
      el('button', { class: 'btn', type: 'button', 'data-writes': '', ...OPENS, onclick: (e) => openConditions(e.currentTarget), text: 'Market conditions' }),
      el('button', { class: 'btn btn-primary toolbar-add', type: 'button', 'data-writes': '', ...OPENS, onclick: add, text: '+ Add market' }),
    ]),
    age.stale ? el('p', { class: 'banner', role: 'status', text: `${conditionsAge({ asOf: ratesDate(c) }).stale ? 'These conditions' : 'The national figures'} were entered ${fmt.shortDate(c.asOf)}, over 30 days ago. Update them in Market conditions before trusting a verdict.` }) : null,
    el('h2', { class: 'markets-head', text: 'By property type today' }),
    el('p', { class: 'view-note', text: `National figures, entered ${fmt.shortDate(c.asOf)}. "Needed" is the cap rate that pays 2 points over the ${fmt.percent2(c.treasury10)} Treasury${c.ratesAsOf ? ` (as of ${fmt.shortDate(c.ratesAsOf)})` : ''} and covers a loan at today's rate; the gap is how far the cap rate is from it. A market has to beat it, or be growing.` }),
    table([['Type'], ['Cap rate', 1], ['Needed', 1], ['Gap', 1], ['Rent growth', 1], ['Vacancy', 1], ['Under construction', 1]], byType, true),
    el('h2', { class: 'markets-head', text: 'Your markets' }),
    markets.length ? el('p', { class: 'view-note', text: 'Best first. Look: it pays enough today or is set to grow. Watch: it misses by one rule, or carries cautions. Press a name to see its rules.' }) : null,
    mine,
  ]);
  if (markets.length) {
    render(mine, [table([['Market'], ['Type'], ['Verdict'], ['Rules passed', 1], ['Cap rate', 1], ['Gap', 1], ['Rent growth', 1], ['Vacancy', 1],
      ['Under construction', 1], ['Population', 1], ['Jobs', 1], ['Deals', 1]], rows, true)]);
  } else {
    const none = window.House.empty(mine, {
      title: 'No markets yet.',
      text: 'Add a place and property type you are considering, with figures from a market report, to see whether it is worth a look.',
      action: { label: '+ Add market', onClick: (e) => openForm(e && e.currentTarget), primary: true },
    });
    for (const [name, value] of Object.entries(OPENS)) none.querySelector('.empty-act').setAttribute(name, value);
  }
}
