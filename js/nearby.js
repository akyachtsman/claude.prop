// nearby.js — asks FEMA and the US Census Bureau about one address (FR-62). Called
// only when the person presses the button that says so. The address goes to the
// Census Bureau's address finder; the spot it gives back, and nothing else, goes to
// FEMA's flood map and the Census Bureau's map. All three are free and need no key.
// With the person's own free key, the Bureau is also asked for the incomes of the counties around.

import { findPlaces } from './geocode.js';
import { firstOfRange, floodUrl, groupsUrl, isSameAddress, peopleIn, peopleUrl, readBlocks, readFlood } from './around.js';
import { INCOME_YEAR, incomeNear, incomeUrls, readIncome } from './income.js';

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
async function askUntil(url, read, pauses = PAUSES_MS) {
  const start = Date.now();
  for (let i = 0; ; i++) {
    try { return read(await ask(url)); } catch (e) {
      if (i === pauses.length || Date.now() - start > ENOUGH_MS) return null;
      await new Promise((r) => setTimeout(r, pauses[i]));
    }
  }
}

/** Where the address is: [{ at, name, exact }], `name` as the finder writes it. One alone
 *  and `exact` is the address; otherwise the person says which, if any, is the building.
 *  null when the finder did not answer. */
export async function findSpots(address) {
  const spots = new Map();
  for (const ask of [address, firstOfRange(address)].filter(Boolean)) {
    const hits = (await findPlaces([ask], { every: true }))[ask];
    if (!hits && !spots.size) return null;
    if (!hits) break;                            // what the whole address found is still offered
    const exact = hits.filter((h) => isSameAddress(address, h.name));
    if (new Set(exact.map((h) => h.name)).size === 1) return [{ ...exact[0], exact: true }];
    hits.forEach((h) => { if (!spots.has(h.name)) spots.set(h.name, { ...h, exact: false }); });
  }
  return [...spots.values()];
}

// Asked twice at most: a key that is wrong fails every time, and the rest waits with it.
async function askIncome(blocks, at, key) {
  const once = PAUSES_MS.slice(0, 1);
  const [all, ...answers] = await Promise.all([askUntil(groupsUrl(at), (a) => readBlocks(a, at), once), ...incomeUrls(blocks, key).map((url) => askUntil(url, readIncome, once))]);
  if (!all) return undefined;
  return answers.every(Boolean) ? { ...incomeNear(blocks, all, answers.flat()), year: INCOME_YEAR } : null;
}

/** What is around a spot: { flood, people, income }, each null when it was not answered;
 *  income undefined when what failed did not depend on the key.
 *  `key` is the person's Census key; without one the income is not asked for. */
export async function lookAround(at, key = '') {
  const [flood, [people, income]] = await Promise.all([askUntil(floodUrl(at), readFlood), (async () => {
    const blocks = await askUntil(peopleUrl(at, !!key), (a) => readBlocks(a, at));
    return blocks ? [peopleIn(blocks), key ? await askIncome(blocks, at, key) : null] : [null, null];
  })()]);
  return { flood, people, income };
}
