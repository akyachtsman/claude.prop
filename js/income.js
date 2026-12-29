// income.js — the average household income near an address (FR-62), from the Census
// Bureau's American Community Survey. Pure (no DOM, no storage, no network). Its
// figures need the person's own free key (js/nearby.js sends it, only to the Bureau).
//
// Census blocks say who lives within each ring, and block groups what their homes
// earn, so each group counts by the part of its people (both of 2020) inside the ring. An average can
// be added up this way; the Bureau's medians cannot.

import * as fmt from './format.js';
import { RINGS } from './around.js';

/** The survey's last year: it covers the five years up to it, in that year's dollars. */
export const INCOME_YEAR = 2024;
const SURVEY = `https://api.census.gov/data/${INCOME_YEAR}/acs/acs5`;
const [EARNED, HOMES] = ['B19025_001E', 'B11001_001E'];

export const isKey = (t) => /^[0-9a-f]{40}$/i.test(t);

// Connecticut's counties were redrawn between the 2020 blocks and the survey, its tracts
// were not: there the county is left out of the name, and the whole state is asked for.
const isRedrawn = (id) => id.startsWith('09');
const groupOf = (id) => (isRedrawn(id) ? id.slice(0, 2) + id.slice(5, 12) : id.slice(0, 12));

/** One address to ask per county with people inside the widest ring. `blocks`: [{ id, n, miles }]. */
export function incomeUrls(blocks, key) {
  const counties = [...new Set(blocks.filter((b) => b.n > 0 && b.miles <= Math.max(...RINGS)).map(({ id }) => (isRedrawn(id) ? `${id.slice(0, 2)}*` : id.slice(0, 5))))];
  return counties.map((c) => `${SURVEY}?get=${EARNED},${HOMES}&for=block%20group:*&in=state:${c.slice(0, 2)}&in=county:${c.slice(2)}&in=tract:*&key=${encodeURIComponent(key)}`);
}

/** One answer, a table with its headings first → [[group, { earned, homes }]].
 *  Groups whose figures the Bureau holds back (below zero, or none) are left out; one with
 *  no homes, such as a dormitory, has none to count. */
export function readIncome(answer) {
  if (!Array.isArray(answer) || !Array.isArray(answer[0])) throw new Error('No usable answer');
  const at = Object.fromEntries(answer[0].map((h, i) => [h, i]));
  if (![EARNED, HOMES, 'state', 'county', 'tract', 'block group'].every((h) => h in at)) throw new Error('No usable answer');
  return answer.slice(1).map((r) => [groupOf(['state', 'county', 'tract', 'block group'].map((h) => r[at[h]]).join('')),
    { earned: Number(r[at[EARNED]] ?? NaN), homes: Number(r[at[HOMES]] ?? NaN) }])
    .map(([id, g]) => [id, g.homes === 0 ? { earned: 0, homes: 0 } : g])
    .filter(([, g]) => g.earned >= 0 && g.homes >= 0);
}

/** { 1, 3, 5 }: dollars a year for the average home within each, or null where groups
 *  holding under half of the people there have figures. `all`: every block group near,
 *  as the blocks are, each with all of its people. */
export function incomeNear(blocks, all, groups) {
  const known = new Map(groups), whole = new Map(all.map((g) => [groupOf(g.id), g.n]));
  return Object.fromEntries(RINGS.map((r) => {
    let people = 0, told = 0, earned = 0, homes = 0;
    for (const b of blocks) {
      if (b.miles > r) continue;
      people += b.n;
      const g = known.get(groupOf(b.id)), part = b.n / whole.get(groupOf(b.id));
      if (!g || !Number.isFinite(part)) continue;
      told += b.n; earned += part * g.earned; homes += part * g.homes;
    }
    return [r, homes > 0 && told * 2 >= people ? Math.round(earned / homes) : null];
  }));
}

/** In words, to the nearest thousand: "About $84,000", or a dash. */
export const incomeWords = (v) => (Number.isFinite(v) ? `About ${fmt.money(Math.round(v / 1000) * 1000)}` : '—');
