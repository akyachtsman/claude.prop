// letter.js — a first letter of intent, written from the deal: the property, the
// offer, the deposit and the days each side gets. Pure (no DOM, no storage).
// A starting point to edit and have checked, and it says it binds nobody.

import * as fmt from './format.js';
import { escrowOf } from './escrow.js';
import { stageOf } from './property.js';

/** The letter's own numbers, for a deal without any (kept as `prop.letter`). The
 *  deposit starts from Escrow's. `text` is the person's own wording, '' while
 *  the letter is still written from the numbers. */
const START = { buyer: '', seller: '', deposit: 0, inspectionDays: 30, financing: true, financingDays: 45, closingDays: 60, replyDays: 10, text: '' };
export const letterOf = (p) => ({ ...START, deposit: escrowOf(p).deposit, ...p.letter });

/** A letter comes before the contract. */
export const wantsLetter = (p) => ['Screening', 'Offer made'].includes(stageOf(p));

const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
const longDate = (d) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/** The letter in plain text, one page. `t` is letterOf(p), `now` the day it is written. */
export function letterText(p, t = letterOf(p), now = new Date()) {
  const { address, city, state, zip, apn } = p.info;
  const place = [address, city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const reply = new Date(now);
  reply.setDate(reply.getDate() + t.replyDays);
  const signed = 'after both sides sign a purchase agreement';
  const terms = [
    ['Price', `${p.offer.offerPrice > 0 ? fmt.money(p.offer.offerPrice) : 'To be agreed'}, paid in full at closing.`],
    ['Deposit', `${t.deposit > 0 ? fmt.money(t.deposit) : 'An amount to be agreed'}, paid into escrow within 3 business days ${signed}. It counts toward the price.`],
    ['Inspection', `The buyer has ${days(t.inspectionDays)} ${signed} to inspect the property and review its leases, income and expenses, title and environmental reports. The buyer may cancel for any reason in that time and get the deposit back.`],
    ['Financing', t.financing
      ? `The purchase depends on the buyer getting a loan on terms the buyer accepts, within ${days(t.financingDays)} ${signed}. Without one, the buyer may cancel and get the deposit back.`
      : 'The purchase does not depend on a loan.'],
    ['Closing', `Within ${days(t.closingDays)} ${signed}.`],
    ['Reply', `Please reply by ${longDate(reply)}.`],
  ];
  return [
    'LETTER OF INTENT', longDate(now), '',
    `To: ${t.seller || 'The seller'}`,
    `Property: ${place || p.name || 'The property'}${apn && apn !== '—' ? ` (parcel ${apn})` : ''}`, '',
    `${t.buyer || 'The buyer'} would like to buy the property on these terms:`, '',
    ...terms.flatMap(([name, words], i) => [`${i + 1}. ${name}. ${words}`, '']),
    'This letter sets out the main terms for discussion. It is not a contract and does not bind either side. Only a purchase agreement signed by both sides will.', '',
    'Buyer: ______________________________   Date: ______________', '',
    'Seller: _____________________________   Date: ______________',
  ].join('\n');
}
