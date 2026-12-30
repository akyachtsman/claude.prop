// views/owned.js — Owned (#/owned): the deals marked Closed, added together, then
// what is coming (loans due, leases ending) and how each is doing against the
// numbers it was bought on (js/owned.js). Reached from Home and Properties.

import { OPENS, el, render, scrollWrap, houseDialog, field, cancelButton, primaryButton } from '../dom.js';
import { choices } from '../choices.js';
import { lenderNeeds, usualExit } from '../exit.js';
import { conditionsAge, marketData, ratesDate } from '../markets.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { UNKNOWN_DEBT } from '../criteria.js';
import { keepNumber } from './fields.js';
import { boughtOn, portfolio } from '../owned.js';
import { planned } from '../plan.js';
import { backLink, prospect } from './compare.js';
import { facts } from './dashboard-dialogs.js';
import { leaseTable } from './dashboard-rollover.js';
import { headWithCalendar } from './home.js';
import { openSale, soldSection } from './owned-sold.js';
import { unchanged } from './markets.js';

export const nameOf = (p) => p.name || 'Untitled property';

// words: how many of the first columns hold words, not numbers.
export function table(heads, words, rows) {
  return scrollWrap('table-wrap', el('table', { class: 'table owned-table' }, [
    el('thead', {}, el('tr', {}, heads.map((h, i) => el('th', { scope: 'col', class: h === 'Actions' ? 'owned-actions' : i >= words ? 'num' : null, text: h })))),
    el('tbody', {}, rows),
  ]));
}
export const numCell = (text, { bad = false, sub = '' } = {}) => el('td', { class: 'num' + (bad ? ' neg' : '') }, [text, sub ? el('span', { class: 'targets-sub', text: sub }) : null]);

/** The four numbers only the owner knows. Nothing is stored until Save. */
function openUpdate(p, opener, ctx) {
  const o = p.owned || {};
  const money = (v) => keepNumber(el('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: Number.isFinite(v) ? fmt.numberField(v) : '' }), true);
  const day = el('input', { class: 'input', type: 'date', value: boughtOn(p) });
  const value = money(o.valueToday), rent = money(o.rent), expenses = money(o.expenses);
  value.placeholder = `e.g. ${fmt.numberField(planned(p).offer.offerPrice)}`;
  const saveBtn = primaryButton('Save');
  const d = houseDialog({
    title: `Update ${nameOf(p)}`, className: 'owned-modal', opener,
    body: [
      el('div', { class: 'owned-fields' }, [field('Bought on', day), field('Worth today $', value)]),
      el('h3', { text: 'The last 12 months' }),
      el('div', { class: 'owned-fields' }, [field('Rent collected $', rent), field('Expenses paid $', expenses)]),
      el('p', { class: 'view-note', text: "Leave loan payments out of the expenses. With no value typed in, it counts at what you paid." }),
    ],
    footer: [cancelButton(), saveBtn],
  });
  saveBtn.addEventListener('click', () => {
    // Blank stays unknown: 0 is a year with no rent.
    const read = (input) => (input.value.trim() === '' ? null : Math.max(0, commitNumericInput(input.value, { money: true }).value));
    const next = { boughtOn: day.value, valueToday: read(value), rent: read(rent), expenses: read(expenses) };
    if ((next.rent === null) !== (next.expenses === null)) {
      const blank = next.rent === null ? rent : expenses;
      window.House.message(blank, 'Enter both the rent and the expenses, or leave both blank.');
      blank.focus();
      return;
    }
    const now = ctx.current(p);
    if (!unchanged(p.owned, now ? now.owned : null, day)) return;
    if (ctx.save(now, next)) d.close();
  });
}

function propertiesTable(rows, ctx) {
  return table(['Property', 'Bought', 'Value', 'Debt', 'Equity', 'Income after debt', 'DSCR', 'Actions'], 2, rows.map((r) => {
    const label = `Update ${nameOf(r.p)}`;
    return el('tr', {}, [
      el('td', {}, [prospect(r.p, ctx.open)]),
      el('td', { text: r.start ? fmt.shortDate(boughtOn(r.p)) : '—' }),
      numCell(fmt.money(r.value)), numCell(fmt.money(r.debt)), numCell(fmt.money(r.equity), { bad: r.equity < 0 }),
      numCell(fmt.money(r.afterDebt), { bad: r.afterDebt < 0, sub: r.actual ? 'actual' : 'as planned' }),
      numCell(fmt.ratio(r.dscr)),
      el('td', { class: 'owned-actions' }, [el('div', { class: 'row-actions' }, [
        el('button', { class: 'btn', type: 'button', 'data-writes': '', 'aria-label': label, ...OPENS, onclick: (e) => openUpdate(r.p, e.currentTarget, ctx), text: 'Update' }),
        el('button', { class: 'btn', type: 'button', 'data-writes': '', 'aria-label': `Mark ${nameOf(r.p)} sold`, ...OPENS, onclick: (e) => openSale(r.p, e.currentTarget, ctx), text: 'Mark sold' }),
      ])]),
    ]);
  }));
}

// Actual over the plan, red on the wrong side of it.
function planTable(rows) {
  const cell = (r, key, show, lowIsGood) => {
    const now = r.actual[key], was = r.plan[key];
    return numCell(show(now), { bad: lowIsGood ? now > was : now < was, sub: `planned ${show(was)}` });
  };
  return table(['Property', 'Rent collected', 'Expenses', 'Income before loans', 'DSCR'], 1, rows.map((r) => el('tr', {}, [
    el('th', { scope: 'row', text: nameOf(r.p) }),
    cell(r, 'rent', fmt.money), cell(r, 'expenses', fmt.money, true), cell(r, 'income', fmt.money),
    r.actual.dscr === null ? numCell('—') : cell(r, 'dscr', fmt.ratio),
  ])));
}

// Each building three ways, today: kept, sold, or with a new loan (js/choices.js).
function choicesTable(rows) {
  const none = (sub) => numCell('—', { sub });
  return table(['Property', 'Hold: equity earns', 'Sell: you keep', 'Refinance: you take out', 'Income after new loan'], 1, rows.map((r) => {
    const { earns, sell, refi } = choices(r);
    return el('tr', {}, [
      el('th', { scope: 'row', text: nameOf(r.p) }),
      earns === null ? none(!sell ? 'no value yet' : r.equity > 0 ? 'a loan has no type or years' : 'no equity') : numCell(fmt.percent2(earns), { bad: earns < 0, sub: `${fmt.money(r.afterDebt)} a year${r.actual ? '' : ' as planned'}` }),
      sell ? numCell(fmt.money(sell.net), { bad: sell.net < 0, sub: `after ${fmt.money(sell.costs)} to sell` }) : none('no value yet'),
      ...(refi && refi.loan > 0 ? [
        numCell(fmt.money(refi.out), { bad: refi.out < 0, sub: `${fmt.money(refi.loan)} loan at ${fmt.percent2(refi.rate)}` }),
        numCell(fmt.money(refi.after), { bad: refi.after < 0, sub: Number.isFinite(r.afterDebt) ? `${fmt.money(r.afterDebt)} now${r.actual ? '' : ', as planned'}` : '' }),
      ] : [none(!sell ? 'no value yet' : !refi ? 'no rate on Markets' : refi.sizedBy === 'income' ? 'no income to carry a loan' : 'no new loan'), none('')]),
    ]);
  }));
}
function choicesNotes(rows) {
  const t = usualExit(), c = marketData().conditions;
  const undated = rows.filter((r) => !r.start && r.debt > 0).map((r) => nameOf(r.p));
  return [
    `Below zero is money to pay in. A sale counts ${fmt.percentInput(t.selling)}% to sell. A new loan is the smaller of ${fmt.percentInput(t.ltv)}% of the value and what the income carries at ${fmt.ratio(lenderNeeds())} DSCR, less ${fmt.percentInput(t.costs)}% in costs. A property with its own percentages in Sell or refinance uses those.`,
    `Loan rates are the ones on Markets, ${c.ratesAsOf ? 'as of' : 'entered'} ${fmt.shortDate(ratesDate(c))}.${conditionsAge({ asOf: ratesDate(c) }).stale ? ' They are over 30 days old: update them there first.' : ''} Before tax, without any fee for paying a loan off early.`,
    undated.length ? `The whole loan counts as still owed on ${undated.join(', ')}: press Update to enter the day you bought ${undated.length === 1 ? 'it' : 'each'}.` : null,
  ].filter(Boolean);
}

export function renderOwned(container, ctx) {
  const deals = ctx.owned(), sold = ctx.sold();
  if (!deals.length) {
    const host = el('div');
    render(container, [backLink(ctx), el('h1', { text: 'Owned' }), host, ...soldSection(sold, ctx)]);
    window.House.empty(host, { title: sold.length ? 'Nothing owned now.' : 'Nothing owned yet.', text: 'Set a deal\'s Stage to Closed on its page and it is added up here.' });
    return;
  }
  const all = portfolio(deals);
  const known = all.rows.filter((r) => r.actual);
  const waiting = all.rows.length - known.length;
  const paid = (text) => (Number.isFinite(all.afterDebt) ? text : UNKNOWN_DEBT);
  const note = (text) => el('p', { class: 'view-note', text });
  render(container, [
    backLink(ctx),
    el('h1', { text: 'Owned' }),
    el('div', { class: 'card owned-totals' }, [facts([
      ['Value', fmt.money(all.value), 'What each is worth today, or what you paid.'],
      ['Debt', fmt.money(all.debt), paid('Still owed on the loans today.')],
      ['Equity', fmt.money(all.equity), 'Value less debt.'],
      ['Income after debt', fmt.money(all.afterDebt), paid('A year, after expenses and loan payments.')],
      ['Combined DSCR', fmt.ratio(all.dscr), paid('All the income ÷ all the loan payments.')],
    ])]),
    el('h2', { class: 'home-head', text: 'Properties' }),
    propertiesTable(all.rows, ctx),
    ...soldSection(sold, ctx),
    el('h2', { class: 'home-head', text: 'Against the plan' }),
    known.length ? planTable(known) : null,
    waiting ? note(`${waiting === 1 ? '1 property has' : `${waiting} properties have`} no actual rent and expenses yet. Press Update to enter the last 12 months.`)
      : null,
    note('The plan, what you paid and the loans are each deal as it stood when you closed it. Later changes to its page do not move them. To take them again, set its Stage back to Under contract, then to Closed.'),
    headWithCalendar('Loans coming due', deals),
    all.loansDue.length ? table(['Year', 'Loan', 'Balance owed then'], 2, all.loansDue.map((d) => el('tr', {}, [
      el('th', { scope: 'row', class: d.past ? 'neg' : null, text: `${d.year}${d.past ? ' (past)' : ''}` }),
      el('td', { text: `${nameOf(d.p)}, Loan ${d.loan}` }), numCell(fmt.money(d.balance)),
    ]))) : (all.undatedLoans ? null : note('No loan comes due before it is paid off.')),
    all.undatedLoans ? note(`${all.undatedLoans === 1 ? '1 loan is' : `${all.undatedLoans} loans are`} not shown: enter the day you bought the property to date ${all.undatedLoans === 1 ? 'it' : 'them'}.`) : null,
    el('h2', { class: 'home-head', text: 'Hold, sell or refinance' }),
    choicesTable(all.rows),
    ...choicesNotes(all.rows).map(note),
    el('h2', { class: 'home-head', text: 'Leases ending' }),
    all.leases.length ? scrollWrap('table-wrap', leaseTable(all.leases)) : note('No tenant pays rent yet.'),
  ]);
}
