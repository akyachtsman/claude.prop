// nearby.js — asks FEMA and the US Census Bureau about one address (FR-62). Called
// only when the person presses the button that says so. The address goes to the
// Census Bureau's address finder; the spot it gives back, and nothing else, goes to
// FEMA's flood map and the Census Bureau's map. All three are free and need no key.

import { findPlaces } from './geocode.js';
import { firstOfRange, floodUrl, isSameAddress, peopleUrl, readFlood, readPeople } from './around.js';

const WAIT_MS = 10000;

async function ask(url) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal });
    if (!res.ok) throw new Error(`Answered ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

// FEMA's service drops about one connection in four (30 asked, 2026-12-28), so each
// question is put again after a short wait before it counts as not answered. One that
// hangs is not put again, since the other service's answer waits with it.
const PAUSES_MS = [300, 900, 1800], ENOUGH_MS = 9000;
async function askUntil(url, read) {
  const start = Date.now();
  for (let i = 0; ; i++) {
    try { return read(await ask(url)); } catch (e) {
      if (i === PAUSES_MS.length || Date.now() - start > ENOUGH_MS) return null;
      await new Promise((r) => setTimeout(r, PAUSES_MS[i]));
    }
  }
}

/** { place: 'found', name, flood, people }, flood or people null when that service did
 *  not answer and `name` the address as the finder writes it; { place: 'several', names }
 *  when more than one fits; { place: 'other', names } when it knows only different ones;
 *  { place: 'unknown' } when none; { place: 'failed' } when the finder did not answer. */
export async function lookAround(address) {
  let known = [], fits = [];
  for (const ask of [firstOfRange(address), address].filter(Boolean)) {
    const hits = (await findPlaces([ask], { every: true }))[ask];
    if (!hits) return { place: 'failed' };
    known = [...known, ...hits];
    fits = hits.filter((h) => isSameAddress(address, h.name));
    if (fits.length) break;
  }
  const names = [...new Set((fits.length ? fits : known).map((h) => h.name))];
  if (!names.length) return { place: 'unknown' };
  if (!fits.length || names.length > 1) return { place: fits.length ? 'several' : 'other', names };
  const { at, name } = fits[0];
  const [flood, people] = await Promise.all([askUntil(floodUrl(at), readFlood), askUntil(peopleUrl(at), (a) => readPeople(a, at))]);
  return { place: 'found', name, flood, people };
}
