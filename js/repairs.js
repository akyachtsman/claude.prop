// repairs.js — the big repairs a building needs in the 5-year hold (a roof, heating
// and cooling, a parking lot) and what is set aside for them each year, held with the
// cost of re-leasing against the deal's own cash flow. Pure. Beside the headline
// figures, never in them (FR-61).

import { HOLD_YEARS } from './releasing.js';

/** The repairs a deal starts with, each without a cost until one is typed. */
export const USUAL_REPAIRS = ['Roof', 'Heating and cooling', 'Parking lot'];

const amount = (v) => Math.max(0, Number(v) || 0);
const yearOf = (v) => Math.min(HOLD_YEARS, Math.max(1, Math.round(Number(v)) || 1));

/** What is kept on the deal as `repairs` (absent until saved), with every part present:
 *  { rows: [{ name, cost, year }], reserve }. `year` is 1 to 5, a year of the hold, as
 *  in the re-leasing table; `reserve` is dollars a year. A row with no cost is left out. */
export function repairsOf(p) {
  const { rows = [], reserve = 0 } = p.repairs || {};
  return {
    rows: rows.map((r) => ({ name: String(r.name || '').trim(), cost: amount(r.cost), year: yearOf(r.year) })).filter((r) => r.cost > 0),
    reserve: amount(reserve),
  };
}

/** `releasing` is releasingCost() of the same deal; `plan` is repairsOf(). Each year's
 *  set-aside goes in first, a repair is paid from it, and the year's cash flow pays the
 *  rest. Costs are as typed, with no inflation, as re-leasing is at today's rent.
 *  years   [{ year, ends, repairs, cost, fromReserve, reserveLeft, releasing, need, cash, left }]
 *          `need` is the set-aside, the part of a repair it does not pay, and re-leasing
 *  cost    all the repairs; fromReserve what the set-aside pays of them
 *  short   the years the cash flow does not cover */
export function repairsPlan(releasing, plan) {
  let held = 0;
  const years = releasing.years.map((r) => {
    const at = plan.rows.filter((x) => x.year === r.year);
    const cost = at.reduce((s, x) => s + x.cost, 0);
    held += plan.reserve;
    const fromReserve = Math.min(held, cost);
    held -= fromReserve;
    const need = plan.reserve + (cost - fromReserve) + r.need;
    return { year: r.year, ends: r.ends, repairs: at.map((x) => x.name || 'Unnamed repair'), cost, fromReserve, reserveLeft: held, releasing: r.need, need, cash: r.cash, left: r.cash - need };
  });
  const sum = (key) => years.reduce((s, y) => s + y[key], 0);
  return { years, cost: sum('cost'), fromReserve: sum('fromReserve'), releasing: sum('releasing'), short: years.filter((y) => y.need > 0 && y.left < 0) };
}
