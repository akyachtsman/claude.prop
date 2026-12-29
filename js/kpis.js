// kpis.js — the headline metrics, defined once: the dashboard's KPI strip shows
// all of them in their groups, and Compare and Archive show those that carry a
// `better` direction (js/views/compare.js METRICS). Pure data over compute()'s result.
//   key      the field of compute()'s result
//   group    which GROUPS heading it sits under on the dashboard
//   format   its formatter (js/format.js)
//   better   'up' = higher wins, 'down' = lower wins: a Compare column
//   note     the small line under the value on the dashboard (text or a function)
//   formula  the hover/focus popup (mirrors workbook-model.md / model.js)
//   verdict  true = pass (green), false = fail (red), null = plain

import * as fmt from './format.js';
import { onePctVerdict } from './model.js';
import { meets, minText } from './criteria.js';

/** The KPI strip's groups, in order. The first, the two numbers a deal is bought
 *  on, is drawn larger and stays in view while a phone scrolls. */
export const GROUPS = [
  { key: 'headline', label: 'Headline' }, { key: 'return', label: 'Return' },
  { key: 'income', label: 'Income' }, { key: 'risk', label: 'Risk and cost' },
];

export const KPIS = [
  { key: 'cap', group: 'headline', label: 'CAP', format: fmt.percent2, better: 'up',
    note: () => minText('cap'), formula: 'NOI ÷ Offer Price',
    verdict: (m) => meets(m, 'cap') },
  { key: 'dscr', group: 'headline', label: 'DSCR', format: fmt.ratio, better: 'up',
    note: () => minText('dscr'), formula: '(Rent and what tenants pay back − collection loss − included expenses) ÷ annual debt service',
    verdict: (m) => meets(m, 'dscr') },
  { key: 'cashOnCash', group: 'return', label: 'Cash on cash', format: fmt.percent2, better: 'up',
    note: () => minText('cashOnCash') || 'on equity', formula: '(NOI − annual debt service) ÷ all-in cost',
    verdict: (m) => meets(m, 'cashOnCash') },
  { key: 'irr', group: 'return', label: 'IRR', format: fmt.percent2, better: 'up',
    note: () => minText('irr') || '5-year hold', formula: 'Rate where NPV of [−all-in cost, yr 1…5 cashflows] = 0. Green when it meets your minimum or, with none set, the cost of capital',
    verdict: (m) => (minText('irr') ? meets(m, 'irr') : m.irr !== null && m.irr >= m.wacc ? true : null) },
  { key: 'npv', group: 'return', label: '5-yr NPV', format: fmt.money, better: 'up',
    note: 'today\u2019s dollars', formula: '−All-in cost + Σ (yearₜ cashflow ÷ (1 + cost of capital)ᵗ), t = 1…5',
    verdict: (m) => (m.npv > 0 ? true : m.npv < 0 ? false : null) },
  { key: 'totalReturn', group: 'return', label: '5-yr return', format: fmt.money, better: 'up',
    note: 'cash + growth', formula: 'Sum of the 5-year cashflow + appreciation series (incl. −all-in)' },
  { key: 'returnOnCost', group: 'return', label: 'Return on cost', format: fmt.percent2, better: 'up',
    note: 'NOI ÷ all-in', formula: 'NOI ÷ all-in cost' },
  { key: 'noi', group: 'income', label: 'NOI', format: fmt.money, better: 'up',
    note: 'per year', formula: 'Total rent + what tenants pay back − included expenses' },
  { key: 'noiDebtService', group: 'income', label: 'NOI after debt', format: fmt.money, better: 'up',
    note: 'per year', formula: 'NOI − annual debt service' },
  { key: 'noiLessCollection', group: 'income', label: 'NOI after loss', format: fmt.money, better: 'up',
    note: 'collection loss', formula: '(Rent and what tenants pay back − collection loss) − included expenses' },
  { key: 'breakevenOccupancy', group: 'risk', label: 'Breakeven', format: fmt.percent2, better: 'down',
    note: 'occupancy', formula: '(Included expenses + annual debt service) ÷ gross annual income' },
  { key: 'expenseRatio', group: 'risk', label: 'Expense ratio', format: fmt.percent2, better: 'down',
    note: 'of income', formula: 'Included expenses ÷ gross annual income' },
  { key: 'wacc', group: 'risk', label: 'Cost of capital', format: fmt.percent2, better: 'down',
    note: 'WACC', formula: 'WACC, the hurdle rate: Σ(LTV × rate × (1 − tax)) + (1 − ΣLTV) × min. opportunity cost of equity' },
  { key: 'onePctRule', group: 'risk', label: '1% rule', format: fmt.money, better: 'up',
    note: 'rent vs 1%', formula: 'Monthly rent − 1% of offer price',
    verdict: (m) => onePctVerdict(m.onePctRule) },
  { key: 'priceSF', group: 'risk', label: 'Price per SF', format: fmt.moneyCents, better: 'down',
    note: 'offer ÷ SF', formula: 'Offer Price ÷ Rentable SF' },
];
