// calendar.js — the dates on the deals as a calendar file (.ics, RFC 5545), which
// Apple, Google and Outlook calendars all read. Pure (no DOM, no storage).
// Every entry keeps its uid from one file to the next, so adding a newer file
// moves an entry instead of adding it twice.

import { nextSteps } from './property.js';
import { payingTenants } from './leases.js';
import { isOwned, ownedProperty } from './owned.js';
import * as fmt from './format.js';

const day = (d) => d.toISOString().slice(0, 10);

/** The dated entries, soonest first: { uid, date, title, note, remind }, `remind`
 *  the days ahead to be told. Every open next step (late ones too: they are still
 *  to do), a 1031 exchange's among them; for a property you own, the leases ending and loans due from today on. */
export function calendarEvents(deals, now = new Date()) {
  const today = now.toLocaleDateString('en-CA');
  return deals.flatMap((p) => {
    const name = p.name || 'Untitled property';
    const entry = (key, date, what, note, remind) => ({ uid: `${p.id}-${key}@property-analytics`, date, title: `${what} (${name})`, note, remind });
    const steps = nextSteps(p).filter((s) => s.date).map((s) => entry(s.key, s.date, s.text || 'Follow up', s.note || '', s.remind || 1));
    if (!isOwned(p)) return steps;
    const leases = payingTenants(p).filter((t) => t.end)
      .map((t) => entry(`lease${t.row + 1}`, day(t.end), `Lease ends: ${t.name || 'Unnamed tenant'}`, `Rent ${fmt.money(t.rent)} a month.`, 180));
    const loans = ownedProperty(p, now).loansDue
      .map((l) => entry(`loan${l.loan}`, day(l.due), `Loan ${l.loan} comes due`, Number.isNaN(l.balance) ? 'Add the loan\'s years to see what is still owed then.' : `${fmt.money(l.balance)} still owed then.`, 180));
    return [...steps, ...[...leases, ...loans].filter((e) => e.date >= today)];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

const escaped = (s) => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');

// A line holds at most 75 bytes; the rest goes on lines that start with a space.
function folded(line) {
  const out = [];
  let now = '', bytes = 0;
  for (const ch of line) {
    const size = new TextEncoder().encode(ch).length;
    if (bytes + size > 75) { out.push(now); now = ' '; bytes = 1; }
    now += ch; bytes += size;
  }
  return [...out, now].join('\r\n');
}

/** The file itself: whole-day entries, each with its reminder. */
export function calendarFile(events, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Property Analytics//Dates//EN', 'CALSCALE:GREGORIAN',
    ...events.flatMap((e) => ['BEGIN:VEVENT', `UID:${escaped(e.uid)}`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`,
      `SUMMARY:${escaped(e.title)}`, ...(e.note ? [`DESCRIPTION:${escaped(e.note)}`] : []), 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escaped(e.title)}`, `TRIGGER:-P${e.remind}D`, 'END:VALARM', 'END:VEVENT']),
    'END:VCALENDAR', ''].map(folded).join('\r\n');
}
