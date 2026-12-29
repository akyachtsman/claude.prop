// views/dashboard-rollover.js — the Income card's Rollover button and its dialog:
// when the leases end (js/leases.js), and what re-leasing the space would cost
// against the deal's cash flow (js/releasing.js). The four re-leasing numbers can
// be changed for this deal; nothing is stored until Save.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { compute, UNKNOWN_DEBT } from '../model.js';
import { leaseSummary } from '../leases.js';
import { HOLD_YEARS, releasingCost, releasingTerms } from '../releasing.js';
import { criteria } from '../criteria.js';
import { RELEASING, numberInput } from './criteria-form.js';
import { cardButton, facts, yearsText } from './dashboard-dialogs.js';

const cells = (values) => values.map((v) => el('td', { class: 'num' + (v < 0 ? ' neg' : ''), text: v ? fmt.money(v) : '—' }));
const head = (names, words) => el('thead', {}, el('tr', {}, names.map((h, i) => el('th', { scope: 'col', class: i >= words ? 'num' : null, text: h }))));

/** Leases by the year they end (byLeaseEnd). */
export function leaseTable(years) {
  return el('table', { class: 'table rollover-table' }, [
    head(['Lease ends', 'Tenants', 'SF', 'Rent / yr', 'Share of rent', 'Running total'], 2),
    el('tbody', {}, years.map((y) => el('tr', {}, [
      el('th', { scope: 'row', text: y.year === null ? 'No date' : String(y.year) }),
      el('td', { text: y.tenants.join(', ') }),
      el('td', { class: 'num', text: fmt.integer(y.sf) }),
      el('td', { class: 'num', text: fmt.money(y.rent) }),
      el('td', { class: 'num', text: fmt.percent(y.share) }),
      el('td', { class: 'num', text: fmt.percent(y.running) }),
    ]))),
  ]);
}

const listed = (years) => years.map((y) => y.year).join(', ').replace(/, (\d+)$/, ' and $1');
// The answer in a sentence, then what was left out of it.
function answer(c, m) {
  if (!c.need) return `No dated lease ends in the next ${HOLD_YEARS} years, so there is nothing to re-lease.`;
  const total = `Re-leasing takes ${fmt.money(c.need)} over ${HOLD_YEARS} years. `;
  return total + (!m.debtKnown ? UNKNOWN_DEBT : c.short.length ? `The deal's cash flow does not cover it in ${c.short.length === 1 ? 'year' : 'years'} ${listed(c.short)}.` : "The deal's cash flow covers it every year.");
}

function releasingTable(c, billed) {
  return el('table', { class: 'table releasing-table' }, [
    head(['Year', 'Leases ending', billed ? 'Rent and share of expenses lost' : 'Rent lost', 'Improvements', 'Commission', 'Cash needed', 'Cash flow', 'Left over'], 2),
    el('tbody', {}, c.years.map((y) => el('tr', {}, [
      el('th', { scope: 'row' }, [`Year ${y.year}`, el('small', { text: `to ${fmt.monthYear(y.ends)}` })]),
      el('td', { text: y.tenants.join(', ') || '—' }),
      ...cells([y.lostRent, y.improvements, y.commission, y.need, y.cash, y.left]),
    ]))),
  ]);
}

export function rolloverButton({ prop, onEdit }) {
  return cardButton('Rollover', 'Lease rollover', (opener) => {
    const m = compute(prop);
    const s = leaseSummary(prop, m);
    const inputs = RELEASING.map(([label, [, key], kind]) => ({ key, label, ...numberInput(kind, releasingTerms(prop)[key]) }));
    const terms = () => Object.fromEntries(inputs.map((i) => [i.key, i.value()]));
    const said = el('p', { class: 'releasing-answer', role: 'status' });
    const table = el('div', {});
    const paint = () => {
      const c = releasingCost(prop, m, terms());
      said.textContent = answer(c, m);
      said.classList.toggle('neg', c.short.length > 0);
      render(table, [scrollWrap('table-wrap', releasingTable(c, m.billed > 0))]);
    };
    const c = releasingCost(prop, m);
    const left = [
      c.undated ? `${c.undated} ${c.undated === 1 ? 'lease has' : 'leases have'} no end date and ${c.undated === 1 ? 'is' : 'are'} left out.` : '',
      c.unsized ? `${c.unsized} ${c.unsized === 1 ? 'tenant has' : 'tenants have'} no SF, so no improvements are counted there.` : '',
    ].filter(Boolean).join(' ');
    const usual = el('button', { class: 'btn', type: 'button', text: 'Use my usual numbers' });
    const save = primaryButton('Save'), cancel = cancelButton();
    const d = houseDialog({
      title: 'Lease rollover', className: 'rollover-modal', opener, initialFocus: s.years.length ? cancel : undefined,   // not a field: it would scroll past the leases
      body: [
        facts([
          ['Occupied', fmt.percent2(s.occupancy), 'Rent-paying SF ÷ rentable SF.'],
          ['Average lease left', yearsText(s.averageYears), s.undated ? 'Add every lease end date to work this out.' : 'Weighted by rent.'],
          ['Ending within 12 months', fmt.percent(s.within12), 'Share of the rent. A lease that has already ended counts.'],
          ['Ending before the loan is due', fmt.percent(s.beforeLoanDue),
            s.loanDue === null ? 'No loan on this deal comes due early. Enter a maturity to see it.' : `Share of the rent. The first loan is due in ${s.loanDue} years.`],
        ]),
        s.years.length ? scrollWrap('table-wrap', leaseTable(s.years)) : el('p', { text: 'No tenant pays rent yet.' }),
        ...(s.years.length ? [
          el('h3', { text: 'The cost of re-leasing' }),
          said,
          el('div', { class: 'desc-grid desc-grid--four' }, inputs.map((i) => field(i.label, i.input))),
          table,
          el('p', { class: 'view-note', text: `At today's rent, in the year each lease ends. Cash flow is after debt. None of this is in CAP, DSCR or IRR.${left ? ' ' + left : ''}` }),
        ] : []),
      ],
      footer: s.years.length ? [cancel, usual, save] : [],
    });
    if (!s.years.length) return;
    paint();
    inputs.forEach((i) => i.input.addEventListener('input', paint));
    viewOnlyOffline(d);
    usual.addEventListener('click', () => { inputs.forEach((i) => i.show(criteria().releasing[i.key])); paint(); d.setDirty(true); });
    save.addEventListener('click', () => {
      const next = terms(), same = (a) => inputs.every((i) => a[i.key] === next[i.key]);
      const usualNow = same(criteria().releasing);
      d.close();
      if (usualNow ? !prop.releasing : same(releasingTerms(prop))) return;   // nothing changed
      // The usual numbers are not copied onto the deal: it follows them.
      if (usualNow) delete prop.releasing; else prop.releasing = next;
      if (onEdit()) toast('Re-leasing numbers saved.');   // a refused save says so itself
    });
  });
}
