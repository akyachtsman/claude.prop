// plan.js — a Closed deal's plan: its numbers as they stood when it closed, kept on
// the deal as `plan` so that later edits to its page don't move it. Pure. Inputs
// only: compute() works the figures out, as it does for the page itself.

import { stageOf, wholeDeal } from './property.js';

const isClosed = (p) => stageOf(p) === 'Closed';
// Everything compute() reads.
const copyOf = ({ info = {}, offer, loans, tenants, expenses, assumptions }) =>
  JSON.parse(JSON.stringify({ info: { rentableSF: info.rentableSF }, offer, loans, tenants, expenses, assumptions }));

/** `next` as it is about to be saved over `held` (absent for a new deal), with the
 *  plan it should carry. Closing takes the copy and a move off Closed drops it. A
 *  deal closed before plans were kept takes its copy from `held`, just before the
 *  first change, and an older state put back by Undo keeps the plan already held. */
export function keepPlan(next, held) {
  if (!isClosed(next)) {
    if (!next.plan) return next;
    const { plan, ...rest } = next;
    return rest;
  }
  if (next.plan) return next;
  return { ...next, plan: held && isClosed(held) ? held.plan || copyOf(wholeDeal(held)) : copyOf(next) };
}

/** The deal with its plan's numbers in place of the page's: for compute(). */
export const planned = (p) => (p.plan ? { ...p, ...p.plan } : p);
