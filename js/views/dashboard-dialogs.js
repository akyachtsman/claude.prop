// views/dashboard-dialogs.js — the read-only detail behind two dashboard cards:
// lease rollover (Income) and the lender's view (Offer & Debt Service). Dialogs,
// so the dashboard itself stays on one screen (S11). Each works out its own numbers
// when opened: the press may be what commits an edit, before the page repaints.

import { el, houseDialog, scrollWrap } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { leaseSummary } from '../leases.js';
import { lenderView } from '../lender.js';
import { criteria } from '../criteria.js';

export const yearsText = (v) => (v === null ? '—' : `${v.toFixed(1)} yr`);

const facts = (rows) => el('dl', { class: 'dialog-facts' }, rows.map(([label, value, note]) =>
  el('div', {}, [el('dt', { text: label }), el('dd', { text: value }), note ? el('p', { text: note }) : null])));

export function cardButton(text, label, open) {
  const btn = el('button', { class: 'photos-btn', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': label, text });
  btn.addEventListener('click', () => open(btn));
  return btn;
}

/** The Income card's button. */
export function rolloverButton(prop) {
  return cardButton('Rollover', 'Lease rollover', (opener) => {
    const s = leaseSummary(prop, compute(prop));
    const head = ['Lease ends', 'Tenants', 'SF', 'Rent / yr', 'Share of rent', 'Running total'];
    const table = el('table', { class: 'table rollover-table' }, [
      el('thead', {}, el('tr', {}, head.map((h, i) => el('th', { scope: 'col', class: i > 1 ? 'num' : null, text: h })))),
      el('tbody', {}, s.years.map((y) => el('tr', {}, [
        el('th', { scope: 'row', text: y.year === null ? 'No date' : String(y.year) }),
        el('td', { text: y.tenants.join(', ') }),
        el('td', { class: 'num', text: fmt.integer(y.sf) }),
        el('td', { class: 'num', text: fmt.money(y.rent) }),
        el('td', { class: 'num', text: fmt.percent(y.share) }),
        el('td', { class: 'num', text: fmt.percent(y.running) }),
      ]))),
    ]);
    houseDialog({
      title: 'Lease rollover', className: 'rollover-modal', opener,
      body: [
        facts([
          ['Occupied', fmt.percent2(s.occupancy), 'Rent-paying SF ÷ rentable SF.'],
          ['Average lease left', yearsText(s.averageYears), s.undated ? 'Add every lease end date to work this out.' : 'Weighted by rent.'],
          ['Ending within 12 months', fmt.percent(s.within12), 'Share of the rent. A lease that has already ended counts.'],
          ['Ending before the loan is due', fmt.percent(s.beforeLoanDue),
            s.loanDue === null ? 'No loan on this deal comes due early. Enter a maturity to see it.' : `Share of the rent. The first loan is due in ${s.loanDue} years.`],
        ]),
        s.years.length ? scrollWrap('table-wrap', table) : el('p', { text: 'No tenant pays rent yet.' }),
      ],
    });
  });
}

/** The Offer & Debt Service card's button. */
export function lenderButton(prop) {
  return cardButton('Lender view', 'Lender view', (opener) => {
    const v = lenderView(prop, compute(prop), criteria().minDscr);
    const room = v.room === null ? '' : v.room >= 0 ? `${fmt.money(v.room)} more than Loan 1 today.` : `${fmt.money(-v.room)} less than Loan 1 today.`;
    houseDialog({
      title: 'Lender view', className: 'lender-modal', opener,
      body: [facts([
        ['Debt yield', fmt.percent2(v.debtYield), 'NOI ÷ total loans. Many commercial lenders look for 8% to 10%.'],
        ['Loan to value', fmt.percent2(v.ltv), 'Total loans ÷ offer price.'],
        ['DSCR', fmt.ratio(v.dscr), `Against the ${fmt.ratio(v.need)} minimum in your criteria.`],
        [`Largest loan at ${fmt.ratio(v.need)} DSCR`, fmt.money(v.maxLoan), `On Loan 1's rate and amortization. ${room}`.trim()],
        ...(v.due.length
          ? v.due.map((d) => [`Loan ${d.loan} balance when due`, fmt.money(d.balance), `Due in ${d.years} years, before it is paid off.`])
          : [['Balance when due', '—', 'No loan comes due before it is paid off. Enter a maturity to see it.']]),
      ])],
    });
  });
}
