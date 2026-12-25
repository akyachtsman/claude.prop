// kpis.js — the headline metrics, defined once: the dashboard's KPI strip shows
// all of them, and Compare and Archive show those that carry a `better`
// direction (js/views/compare.js METRICS). Pure data over compute()'s result.
//   key      the field of compute()'s result
//   format   its formatter (js/format.js)
//   better   'up' = higher wins, 'down' = lower wins: a Compare column.
//            Absent = shown on the dashboard only
//   note     the small line under the value on the dashboard
//   formula  the hover/focus popup (mirrors workbook-model.md / model.js)
//   verdict  true = pass (green), false = fail (red), null = plain

import * as fmt from './format.js';
import { capVerdict, dscrVerdict, onePctVerdict, BENCHMARK_CAP, BENCHMARK_DSCR } from './model.js';

export const KPIS = [
  { key: 'cap', label: 'CAP', format: fmt.percent2, better: 'up',
    note: `min ${fmt.percent2(BENCHMARK_CAP)}`, formula: 'NOI ÷ Offer Price',
    verdict: (m) => capVerdict(m.cap) },
  { key: 'dscr', label: 'DSCR', format: fmt.ratio, better: 'up',
    note: `min ${fmt.ratio(BENCHMARK_DSCR)}`, formula: '(Rent − collection loss − included expenses) ÷ annual debt service',
    verdict: (m) => dscrVerdict(m.dscr) },
  { key: 'noi', label: 'NOI', format: fmt.money, better: 'up',
    note: 'per year', formula: 'Total rent − included expenses' },
  { key: 'noiDebtService', label: 'NOI − Debt Svc', format: fmt.money, better: 'up',
    note: 'per year', formula: 'NOI − annual debt service' },
  { key: 'noiLessCollection', label: 'NOI − Coll. Loss', format: fmt.money, better: 'up',
    note: 'less collection', formula: '(Rent − collection loss) − included expenses' },
  { key: 'cashOnCash', label: 'Cash on Cash', format: fmt.percent2, better: 'up',
    note: 'on equity', formula: '(NOI − annual debt service) ÷ all-in cost' },
  { key: 'irr', label: 'Annual IRR', format: fmt.percent2, better: 'up',
    note: 'vs WACC', formula: 'Rate where NPV of [−all-in cost, yr 1…5 cashflows] = 0',
    verdict: (m) => (m.irr !== null && m.irr >= m.wacc ? true : null) },
  { key: 'npv', label: '5Y NPV', format: fmt.money, better: 'up',
    note: 'at WACC', formula: '−All-in cost + Σ (yearₜ cashflow ÷ (1 + WACC)ᵗ), t = 1…5',
    verdict: (m) => (m.npv > 0 ? true : m.npv < 0 ? false : null) },
  { key: 'totalReturn', label: '5Y Total Return', format: fmt.money, better: 'up',
    note: 'CF + appr.', formula: 'Sum of the 5-year cashflow + appreciation series (incl. −all-in)' },
  { key: 'wacc', label: 'WACC', format: fmt.percent2, better: 'down',
    note: 'hurdle rate', formula: 'Σ(LTV × rate × (1 − tax)) + (1 − ΣLTV) × min. opportunity cost of equity' },
  { key: 'returnOnCost', label: 'Return on Cost', format: fmt.percent2, better: 'up',
    note: 'NOI / all-in', formula: 'NOI ÷ all-in cost' },
  { key: 'onePctRule', label: '1% Rule', format: fmt.money, better: 'up',
    note: 'rent vs 1% offer', formula: 'Monthly rent − 1% of offer price',
    verdict: (m) => onePctVerdict(m.onePctRule) },
  { key: 'breakevenOccupancy', label: 'Breakeven Occ.', format: fmt.percent2, better: 'down',
    note: 'of gross income', formula: '(Included expenses + annual debt service) ÷ gross annual income' },
  { key: 'expenseRatio', label: 'Expense Ratio', format: fmt.percent2,
    note: 'of gross income', formula: 'Included expenses ÷ gross annual income' },
  { key: 'priceSF', label: 'Price/SF', format: fmt.moneyCents,
    note: 'offer ÷ SF', formula: 'Offer Price ÷ Rentable SF' },
];
