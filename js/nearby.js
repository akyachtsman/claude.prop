// nearby.js — asks FEMA and the US Census Bureau about one address (FR-62). Called
// only when the person presses the button that says so. The address goes to the
// Census Bureau's address finder; the spot it gives back, and nothing else, goes to
// FEMA's flood map and the Census Bureau's map. All three are free and need no key.

import { findPlaces } from './geocode.js';
import { floodUrl, peopleUrl, readFlood, readPeople } from './around.js';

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
// question is put again after a short wait before it counts as not answered.
const PAUSES_MS = [300, 900, 1800];
async function askUntil(url, read) {
  for (let i = 0; ; i++) {
    try { return read(await ask(url)); } catch (e) {
      if (i === PAUSES_MS.length) return null;
      await new Promise((r) => setTimeout(r, PAUSES_MS[i]));
    }
  }
}

/** { place: 'found', flood, people }, either null when that service did not answer;
 *  { place: 'unknown' } when the address is not known; { place: 'failed' } when the
 *  address finder did not answer. */
export async function lookAround(address) {
  const found = await findPlaces([address]);
  if (!(address in found)) return { place: 'failed' };
  const at = found[address];
  if (!at) return { place: 'unknown' };
  const [flood, people] = await Promise.all([askUntil(floodUrl(at), readFlood), askUntil(peopleUrl(at), (a) => readPeople(a, at))]);
  return { place: 'found', flood, people };
}
