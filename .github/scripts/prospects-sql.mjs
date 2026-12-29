// prospects-sql.mjs — turns listings read from LoopNet and Crexi into the one SQL
// statement that loads them into public.prospects (0005_prospects.sql, 0006_prospects_history.sql).
//
//   node .github/scripts/prospects-sql.mjs listings.json > load.sql
//
// listings.json: [{ source: 'loopnet'|'crexi', listingId?, url, name?, address?, city?, state?,
//   zip?, type?, price?, sizeSf?, capRate? (0.07 = 7%), yearBuilt?, broker?, note? }]
// Neither file belongs in the repo: it is public. The rows go to the project's
// first account, the owner's, so no email or id is written down here. Safe to run twice: a property
// already in the table keeps its status, its deal and its first-seen date; it
// gets today as last seen, the newest price, cap rate and link, and any blank filled in. A new price, and a return
// after GONE_DAYS unseen, is added to its `history`.

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { prospectKey } from '../../js/prospects.js';
import { safeImageUrl as safeUrl } from '../../js/media.js';

const GONE_DAYS = 21;   // an alert email lists what is new, so a listing can skip a week or two

const text = (v) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };

function number(v, what, at, ok = () => true) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || !ok(v)) throw new Error(`${at}: ${what} is not a usable number: ${v}`);
  return v;
}

function toRow(l, i) {
  const at = `listing ${i + 1}`;
  if (l.source !== 'loopnet' && l.source !== 'crexi') throw new Error(`${at}: unknown source ${l.source}`);
  const url = safeUrl(l.url);
  if (!url) throw new Error(`${at}: the link is not a web address`);
  const address = text(l.address), name = text(l.name) || address;
  if (!name) throw new Error(`${at}: no name or address`);
  const price = number(l.price, 'price', at);
  const capRate = number(l.capRate, 'cap rate', at, (v) => v < 1);
  return {
    id: prospectKey({ address, city: l.city, name }),
    name, address, city: text(l.city), state: text(l.state), zip: text(l.zip), property_type: text(l.type),
    price, size_sf: number(l.sizeSf, 'size', at), cap_rate: capRate, year_built: number(l.yearBuilt, 'year', at, Number.isInteger),
    broker: text(l.broker), note: text(l.note),
    links: [{ source: l.source, listingId: text(l.listingId), url, price, capRate, capPrice: capRate ? price : null }],
  };
}

/** One row per property. The first listing of a property leads; a later one
 *  fills its blanks and adds its own link. */
export function mergeListings(listings) {
  const byId = new Map();
  for (const row of listings.map(toRow)) {
    const had = byId.get(row.id);
    if (!had) { byId.set(row.id, row); continue; }
    if (had.name === had.address && row.name !== row.address) had.name = row.name;
    for (const k of Object.keys(row)) if (had[k] === null) had[k] = row[k];
    had.links.push(...row.links);
  }
  const rows = [...byId.values()];
  // A cap rate from a site that states no price goes with the property's own.
  for (const { price, links } of rows) for (const l of links) if (l.capRate && !l.capPrice) l.capPrice = price;
  return rows;
}

// Is new link n the same listing as stored link l? An alert email's link hides
// the listing number, so there the site alone decides.
const SAME = `n->>'source' = l->>'source' and (n->>'listingId' is null or l->>'listingId' is null or n->>'listingId' = l->>'listingId')`;

export function loadSql(rows) {
  // Listing text is other people's: it travels as one quoted JSON value, inside
  // a random mark it cannot contain. Blanks are left out, to keep it short.
  const json = JSON.stringify(rows, (k, v) => (v === null ? undefined : v));
  const tag = `$q${randomBytes(12).toString('hex')}$`;
  if (json.includes(tag)) throw new Error('try again');
  const fill = ['address', 'city', 'state', 'zip', 'property_type', 'size_sf', 'year_built', 'broker', 'note'];
  // Every site's link, the stored ones first and brought up to date. A property
  // listed again on a site under a new number: the new link takes the old one's place.
  // A cap rate keeps the price it was stated at (capPrice): a later price alone leaves both standing, a
  // later cap rate alone is taken at the price then held (its site's, else the property's), and a relisting that states none takes both over.
  const quoted = "jsonb_strip_nulls(jsonb_build_object('capRate', l->'capRate', 'capPrice', case when l->>'capRate' is not null then coalesce(l->'capPrice', l->'price') end))";
  const merged = `(
    select l || ${quoted} || coalesce((select jsonb_strip_nulls(case when n->>'listingId' is null then n - 'url' else n end
        || case when n->>'capRate' is not null and n->>'price' is null then jsonb_build_object('capPrice', l->'price') else '{}'::jsonb end)
      from jsonb_array_elements(excluded.links) n where ${SAME} limit 1), '{}'::jsonb) as link, t.ord
    from jsonb_array_elements(p.links) with ordinality t(l, ord)
    where exists (select 1 from jsonb_array_elements(excluded.links) n where ${SAME})
      or not exists (select 1 from jsonb_array_elements(excluded.links) n where n->>'source' = l->>'source')
    union all
    select case when n->>'capRate' is null then coalesce((select ${quoted} from jsonb_array_elements(p.links) with ordinality o(l, ord)
        where n->>'source' = l->>'source' and l->>'capRate' is not null
          and not exists (select 1 from jsonb_array_elements(excluded.links) x(n) where ${SAME}) order by o.ord limit 1), '{}'::jsonb) else '{}'::jsonb end || jsonb_strip_nulls(n),
      coalesce((select min(o.ord) from jsonb_array_elements(p.links) with ordinality o(l, ord) where n->>'source' = l->>'source'), 1000) + t.ord / 1000.0 from jsonb_array_elements(excluded.links) with ordinality t(n, ord)
    where not exists (select 1 from jsonb_array_elements(p.links) l where ${SAME})) s`;
  // The property's own number is the first site's that states one, as in mergeListings.
  const leading = (col, key) => `coalesce((select (s.link->>'${key}')::numeric from ${merged}
    where s.link->>'${key}' is not null order by s.ord limit 1), p.${col})`;
  const price = leading('price', 'price'), back = `p.last_seen <= current_date - ${GONE_DAYS}`;
  return `insert into public.prospects as p (user_id, id, name, ${fill.join(', ')}, price, cap_rate, links, history)
select u.id, r.id, r.name, ${fill.map((c) => 'r.' + c).join(', ')}, r.price, r.cap_rate, r.links,
  case when r.price is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('on', current_date, 'price', r.price)) end
from (select id from auth.users order by created_at limit 1) u
cross join jsonb_to_recordset(${tag}${json}${tag}::jsonb) as r(id text, name text, address text, city text, state text, zip text,
  property_type text, size_sf numeric, cap_rate numeric, year_built integer, broker text, note text, price numeric, links jsonb)
where true
on conflict (user_id, id) do update set
  ${fill.map((c) => `${c} = coalesce(p.${c}, excluded.${c})`).join(',\n  ')},
  price = ${price},
  cap_rate = ${leading('cap_rate', 'capRate')},
  history = p.history || case when ${back} or ${price} is distinct from p.price
    then jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('on', current_date, 'price', ${price}, 'back', case when ${back} then p.last_seen end)))
    else '[]'::jsonb end,
  links = (select coalesce(jsonb_agg(case when s.link->>'capRate' is not null and s.link->>'capPrice' is null
    then s.link || jsonb_strip_nulls(jsonb_build_object('capPrice', ${price})) else s.link end order by s.ord), '[]'::jsonb) from ${merged}),
  last_seen = current_date,
  updated_at = now()
returning p.id, p.name, p.price, (p.xmax = 0) as is_new;
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error('usage: prospects-sql.mjs listings.json'); process.exit(2); }
  const listings = JSON.parse(readFileSync(file, 'utf8'));
  const rows = mergeListings(listings);
  console.error(`${listings.length} listings, ${rows.length} properties`);
  process.stdout.write(loadSql(rows));
}
