// rates-sql.mjs — reads the newest published rates and prints the one SQL statement
// that puts them in the owner's settings (Market conditions, FR-68).
//
//   node .github/scripts/rates-sql.mjs > rates.sql             the statement that writes
//   node .github/scripts/rates-sql.mjs --preview > rates.sql   the same figures, writing nothing
//
// Sources, both public and official: the 10-year Treasury from Treasury.gov's daily par
// yield curve, the 30-year mortgage from Freddie Mac's weekly survey. Nobody publishes an
// official commercial or apartment loan rate, so those two move by as much as the Treasury
// did, which keeps the distance from it last typed in. Nothing else in the settings changes.
//
// Safe to run twice: each Treasury day writes once, and a mortgage rate published later that
// day comes with the next run. A figure typed in later than the published one stands, a rate left
// blank stays blank (a blank Treasury leaves nothing to move the loan rates by, so nothing is
// written), and settings saved while it runs are not written over (it then writes
// nothing). Either way it answers one row: written, the date, and each rate before and after.

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DEFAULT_CONDITIONS } from '../../js/markets.js';

const TREASURY = (year) => `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;
const MORTGAGE = 'https://www.freddiemac.com/pmms/docs/PMMS_history.csv';
const OLDEST = { treasury: 10, mortgage: 14 };   // days; a source older than this has stopped updating
const RATES = ['treasury10', 'commercialLoan', 'apartmentLoan', 'mortgage30'];

/** The newest { date: 'YYYY-MM-DD', rate: 0.0504 } in a published CSV's column, or null
 *  when it has none. Dates are M/D/YYYY, rates in percent. */
export function newestRate(csv, column) {
  const [head, ...rows] = csv.split(/\r?\n/).filter(Boolean).map((l) => l.split(',').map((c) => c.replace(/"/g, '').trim()));
  const at = head ? head.indexOf(column) : -1;
  if (at < 0) throw new Error(`no "${column}" column: the source has changed`);
  let newest = null;
  for (const row of rows) {
    const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(row[0]);
    if (!d || !row[at]) continue;   // a holiday is a row with no figure
    const date = `${d[3]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`;
    if (!newest || date > newest.date) newest = { date, percent: Number(row[at]) };
  }
  if (!newest) return null;
  if (!(newest.percent > 0.1 && newest.percent < 25)) throw new Error(`"${column}" is not a usable rate: ${newest.percent}`);
  return { date: newest.date, rate: Number((newest.percent / 100).toFixed(4)) };
}

/** Throws unless the figure is from the last `days` days. */
export function mustBeRecent(name, found, days, today) {
  const age = found ? (Date.parse(today) - Date.parse(found.date)) / 86400000 : NaN;
  if (!(age >= -1 && age <= days)) throw new Error(`${name}: the newest figure is ${found ? `from ${found.date}` : 'missing'}, so nothing was written`);
  return found;
}

/** The statement. `treasury` and `mortgage` are what newestRate() found. */
export function ratesSql({ treasury, mortgage }, { preview = false } = {}) {
  for (const r of [treasury, mortgage]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !Number.isFinite(r.rate)) throw new Error('not a usable rate');
  }
  const start = JSON.stringify(Object.fromEntries(['asOf', ...RATES].map((k) => [k, DEFAULT_CONDITIONS[k]])));
  const was = (k) => `(c->>'${k}')::numeric`;
  const moved = (k) => `round(${was(k)} + ${treasury.rate} - ${was('treasury10')}, 6)`;
  const side = (from) => `jsonb_build_object(${RATES.map((k) => `'${k}', ${from}->'${k}'`).join(', ')})`;
  return `with held as (
  select u.id as user_id, p.data, '${start}'::jsonb || coalesce(p.data #> '{values,market,conditions}', '{}') as c
  from (select id from auth.users order by created_at limit 1) u
  left join public.properties p on p.user_id = u.id and p.id = 'app-settings'
), next as (
  select *, to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as stamp,
    ${was('treasury10')} is not null and '${treasury.date}' > greatest(c->>'asOf', c->>'ratesAsOf') as newer,
    jsonb_build_object(
      'ratesAsOf', '${treasury.date}',
      'treasury10', ${treasury.rate},
      'commercialLoan', ${moved('commercialLoan')},
      'apartmentLoan', ${moved('apartmentLoan')},
      'mortgage30', case when ${was('mortgage30')} is not null and '${mortgage.date}' > c->>'asOf' then ${mortgage.rate} else ${was('mortgage30')} end
    ) as rates
  from held
)${preview ? '' : `, saved as (
  insert into public.properties as p (user_id, id, name, data)
  select user_id, 'app-settings', 'Settings',
    coalesce(data, jsonb_build_object('id', 'app-settings', 'name', 'Settings', 'archived', true, 'info', '{}'::jsonb, 'offer', '{}'::jsonb, 'schemaVersion', 1, 'createdAt', stamp))
    || jsonb_build_object('updatedAt', stamp, 'values', coalesce(data->'values', '{}')
      || jsonb_build_object('market', coalesce(data #> '{values,market}', '{"markets": []}')
        || jsonb_build_object('conditions', coalesce(data #> '{values,market,conditions}', '{}') || rates)))
  from next where newer
  on conflict (user_id, id) do update set data = excluded.data, updated_at = now()
    where p.data = (select data from held)
  returning p.id
)`}
select ${preview ? 'false' : 'exists (select 1 from saved)'} as written, newer, '${treasury.date}' as rates_as_of, ${side('c')} as before, case when newer then ${side('rates')} else ${side('c')} end as after
from next;
`;
}

const read = (url) => execFileSync('curl', ['-sSfL', '--max-time', '40', url], { encoding: 'utf8', maxBuffer: 1 << 24 });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const today = new Date().toISOString().slice(0, 10), year = Number(today.slice(0, 4));
  let file;
  try { file = read(TREASURY(year)); }
  catch (e) {   // a new year has no file until its first business day; any other failure stops here
    if (!/error: 404/.test(e.message)) throw e;
    file = read(TREASURY(year - 1));
  }
  const treasury = mustBeRecent('10-year Treasury', newestRate(file, '10 Yr'), OLDEST.treasury, today);
  const mortgage = mustBeRecent('30-year mortgage', newestRate(read(MORTGAGE), 'pmms30'), OLDEST.mortgage, today);
  console.error(`10-year Treasury ${treasury.rate} on ${treasury.date}, 30-year mortgage ${mortgage.rate} on ${mortgage.date}`);
  process.stdout.write(ratesSql({ treasury, mortgage }, { preview: process.argv.includes('--preview') }));
}
