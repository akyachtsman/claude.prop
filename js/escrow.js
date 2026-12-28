// escrow.js — a deal between the accepted offer and the closing: the deposit,
// the dates that matter and the papers to collect. Pure (no DOM, no storage).
// Kept on the deal as `escrow`; a deal without one reads as all blank.

import * as fmt from './format.js';

/** The dates, in the order they usually fall: [key, field label, what it is
 *  called among the next steps]. Closing has no "done": the stage says it. */
export const DEADLINES = [
  ['inspection', 'Inspection ends', 'Inspection deadline'],
  ['appraisal', 'Appraisal due', 'Appraisal deadline'],
  ['financing', 'Loan approval due', 'Loan approval deadline'],
  ['refundable', 'Deposit refundable until', 'Last day to get the deposit back'],
  ['closing', 'Closing date', 'Closing date'],
];

/** The papers to collect: [key, name, why it matters]. */
export const DOCUMENTS = [
  ['rentRoll', 'Rent roll', 'Who pays what, and until when.'],
  ['leases', 'Leases', 'Every lease with its amendments and options.'],
  ['estoppels', 'Tenant estoppels', "Each tenant's signed word that the lease stands as told."],
  ['income', '12 months of income and expenses', 'What the building really earned and cost.'],
  ['title', 'Title report', 'Who owns it, and what is recorded against it.'],
  ['survey', 'Survey', 'Boundaries, easements and anything built over them.'],
  ['environmental', 'Environmental report', 'A Phase I, for contamination in the ground.'],
  ['insurance', 'Insurance quote', 'A real price in place of the estimate.'],
];

/** The deal's escrow with every part present: { deposit, dates, met, papers },
 *  only what is set, always in the lists' order (the account returns a saved
 *  deal's keys in its own). */
export function escrowOf(p) {
  const e = p.escrow || {};
  const pick = (list, from = {}) => Object.fromEntries(list.filter(([key]) => from[key]).map(([key]) => [key, from[key]]));
  return { deposit: Number(e.deposit) || 0, dates: pick(DEADLINES, e.dates), met: pick(DEADLINES, e.met), papers: pick(DOCUMENTS, e.papers) };
}

/** The dates still to meet, as next steps: { key, text, date }. */
export function openDeadlines(p) {
  const { deposit, dates, met } = escrowOf(p);
  return DEADLINES.filter(([key]) => dates[key] && !met[key]).map(([key, , step]) => ({
    key, text: key === 'refundable' && deposit > 0 ? `Last day to get the ${fmt.money(deposit)} deposit back` : step,
    date: dates[key],
  }));
}

/** How many of the papers are in. */
export const papersIn = (p) => { const { papers } = escrowOf(p); return DOCUMENTS.filter(([key]) => papers[key]).length; };
