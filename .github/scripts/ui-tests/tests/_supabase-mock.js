// _supabase-mock.js — shared test harness that boots the app SIGNED IN with a
// fully stubbed Supabase (no real backend). The app is now gated behind login,
// so UI scenarios run as an authenticated user against an in-memory REST store
// that persists across page reloads within a test.
//
// It injects a valid-looking session, stubs /auth/v1/** and a stateful
// /rest/v1/properties** (GET/POST-insert/PATCH-by-version/DELETE over an in-Node Map) and
// a stateful /rest/v1/prospects** (GET/PATCH, the Targets page), and
// suppresses the first-sign-in reconcile so the account starts with exactly the
// `seed` rows — making a signed-in empty account behave like the old local
// first-run (same "Load sample deal" / "+ Add property" affordances).

export const PROJECT_REF = 'yucnxlimmrgzbqtdizle';           // must match js/config.js
export const TEST_UID = '00000000-0000-0000-0000-000000000001';
export const CLOUD_KEY = `propanalytics.cloud.${TEST_UID}`;
const AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;
const RECON_KEY = `propanalytics.reconciled.${TEST_UID}`;

/**
 * Install the signed-in stub on `page` BEFORE navigating.
 * @param {import('@playwright/test').Page} page
 * @param {{ email?: string, seed?: object[], prospects?: object[], reconcile?: boolean }} opts
 *        seed = full property objects; prospects = rows of the prospects table; reconcile=true lets the first-sign-in
 *        gap-seed run (default false → suppressed for deterministic tests).
 *        account = what an earlier call returned: this page is then a second device on the same account.
 * @returns {Promise<{ rows: Map, prospectRows: Map, shares: Map, files: object }>}  the live row maps (id -> row)
 */
export async function installSignedIn(page, { email = 'tester@example.com', seed = [], prospects = [], reconcile = false, account } = {}) {
  await page.addInitScript(([authKey, reconKey, addr, suppress]) => {
    if (window.origin === 'null') return;   // the map's sandboxed frame has no storage, by design
    const future = Math.floor(Date.now() / 1000) + 3600 * 24 * 365;
    localStorage.setItem(authKey, JSON.stringify({
      access_token: 'stub', refresh_token: 'stub', token_type: 'bearer',
      expires_in: 3600 * 24 * 365, expires_at: future,
      user: { id: '00000000-0000-0000-0000-000000000001', email: addr, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
    }));
    if (suppress) localStorage.setItem(reconKey, 'test');   // suppress the first-sign-in gap-seed
  }, [AUTH_KEY, RECON_KEY, email, !reconcile]);

  const rows = account ? account.rows : new Map();
  for (const p of seed) rows.set(p.id, { id: p.id, name: p.name || null, data: p });

  await page.route('**/auth/v1/**', (route) => {
    const otp = /\/auth\/v1\/otp/.test(route.request().url());
    route.fulfill({ status: otp ? 200 : 200, contentType: 'application/json', body: '{}' });
  });

  await page.route('**/rest/v1/properties**', (route) => {
    const req = route.request();
    const method = req.method();
    const url = new URL(req.url());
    const idFilter = (url.searchParams.get('id') || '').replace(/^eq\./, '');
    // Only what was asked for: one row by id, or the ids and versions alone.
    const brief = (url.searchParams.get('select') || '').startsWith('id,updatedAt:');
    const list = () => [...rows.values()].filter((r) => !idFilter || r.id === idFilter).map((r) => (brief ? { id: r.id, updatedAt: r.data && r.data.updatedAt } : r));
    const range = () => { const n = rows.size; return `0-${Math.max(0, n - 1)}/${n}`; };

    if (method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': range() }, body: JSON.stringify(list()) });
    }
    if (method === 'POST') {                          // insert (object or array): an id already here is a duplicate key
      let body = [];
      try { body = JSON.parse(req.postData() || '[]'); } catch (e) { /* ignore */ }
      if (!Array.isArray(body)) body = [body];
      if (body.some((row) => rows.has(row.id))) {
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint' }) });
      }
      for (const row of body) rows.set(row.id, { id: row.id, name: row.name ?? null, data: row.data ?? row });
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(body) });
    }
    if (method === 'PATCH') {
      let body = {};
      try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* ignore */ }
      // The version filter (js/cloud.js): only a row still at that version is written.
      const version = url.searchParams.get('data->>updatedAt');
      const row = rows.get(idFilter);
      const held = row && row.data ? row.data.updatedAt : undefined;
      const hit = row && (version === null || (version === 'is.null' ? held == null : version === 'eq.' + held));
      if (hit) rows.set(idFilter, { ...row, ...body });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hit ? [{ id: idFilter }] : []) });
    }
    if (method === 'DELETE') {
      if (idFilter) rows.delete(idFilter);
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });

  const prospectRows = account ? account.prospectRows : new Map(prospects.map((p) => [p.id, { ...p }]));
  await page.route('**/rest/v1/prospects**', (route) => {
    const req = route.request();
    const id = (new URL(req.url()).searchParams.get('id') || '').replace(/^eq\./, '');
    const answer = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    const { searchParams } = new URL(req.url());
    if (req.method() === 'GET' && searchParams.get('limit') === '1') {   // Home's count of one status: the total is in content-range
      const hits = [...prospectRows.values()].filter((r) => 'eq.' + r.status === searchParams.get('status'));
      return route.fulfill({ status: hits.length > 1 ? 206 : 200, contentType: 'application/json', body: JSON.stringify(hits.slice(0, 1).map(({ id: one }) => ({ id: one }))),
        headers: { 'content-range': `${hits.length ? '0-0' : '*'}/${hits.length}`, 'access-control-expose-headers': 'content-range' } });
    }
    const status = searchParams.get('status');
    if (req.method() === 'GET') return answer([...prospectRows.values()].filter((r) => (!status || 'eq.' + r.status === status) && (!id || r.id === id)));
    if (req.method() === 'PATCH' && prospectRows.has(id)) {      // only over the status and price the person saw
      const row = prospectRows.get(id), is = (name, held) => [null, held == null ? 'is.null' : `eq.${held}`].includes(searchParams.get(name));
      if (!is('status', row.status) || !is('price', row.price)) return answer([]);
      prospectRows.set(id, { ...row, ...JSON.parse(req.postData() || '{}') });
      return answer([prospectRows.get(id)]);
    }
    return answer([]);
  });

  const shares = await installShares(page, account && account.shares);
  const files = await installFiles(page);

  // import-listing Edge Function — returns a canned property for a Crexi URL,
  // 400 for anything else (so the URL-import flow is exercised without network).
  await page.route('**/functions/v1/import-listing', (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* ignore */ }
    const url = String(body.url || '');
    if (!/crexi\.com/.test(url)) {
      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Unsupported or invalid listing URL.' }) });
    }
    const property = {
      id: 'imported-' + url.replace(/\D/g, '').slice(-7),
      schemaVersion: 1, name: '3091 Marysville Boulevard',
      info: { propertyType: 'Retail', askingPrice: 950000, rentableSF: 2996, lotSize: '9,259 SF', yearBuilt: '1960', zoning: 'C 2', hvacAge: '', roofAge: 'Newer roof', parking: '', ceilingHeight: '', appraisedValue: 0, apn: '265-0093-012-0000', bedrooms: '', baths: '', subtype: 'Auto Shop', broker: 'Nick Sadek', source: url, photosLink: url, description: 'Prime auto repair / smog shop near HWY-80.' },
      targets: { desiredCap: 0, desiredDscr: 0 },
      offer: { offerPrice: 950000, fees: 0, improvements: 0 },
      loans: [{ ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'CONV' }, { ltv: 0, rate: 0.065, termYears: 25, maturityYears: 0, type: 'IO' }],
      tenants: Array.from({ length: 4 }, () => ({ name: '', sf: 0, monthlyIncome: 0, leaseExpires: '', leaseOptions: '' })),
      expenses: [
        { key: 'insurance', label: 'Insurance', amount: 2996, included: true, estimated: true, useDefault: true },
        { key: 'taxes', label: 'Property taxes', amount: 11400, included: true, estimated: true, useDefault: true },
        { key: 'utilities', label: 'Utilities', amount: 0, included: true, estimated: false },
      ],
      assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 },
      media: { photos: ['https://ex.com/a.jpg', 'https://ex.com/b.jpg'] },
    };
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ property }) });
  });

  return { rows, prospectRows, shares, files };
}

/** The kept files (the private bucket `deal-files`), as Storage answers: what an
 *  account may not reach is refused or missing, never served.
 *  `stored` is path -> type; set `fail` to 'send', 'full' or 'remove' to refuse those. */
export async function installFiles(page) {
  const state = { stored: new Map(), fail: null };
  let signed = 0;   // as in Storage, no two addresses are the same: WebKit does not ask again for one that failed
  const own = (path) => path.startsWith(`${TEST_UID}/`);
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAYAAABe3VzdAAAAW0lEQVR4AezSwQkAIAwEQUlt9mRPNqkVBAL7CWQFX3oQJhf7ntf5xmp+HJAuSEEFqQDN20EFqQDN20EFqQDN20EFqQDN20EFqQDNT+kgdcrzCuY2tRcFa075rw8AAP//3G72ygAAAAZJREFUAwC26F/d7MsUwgAAAABJRU5ErkJggg==', 'base64');
  await page.route('**/storage/v1/**', (route) => {
    const req = route.request(), at = decodeURIComponent(new URL(req.url()).pathname.split('storage/v1/object/')[1] || '');
    const answer = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    const refuse = (statusCode, message) => answer(400, { statusCode, error: 'Refused', message });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (req.method() === 'GET') {   // an address that was signed
      const path = at.replace(/^sign\/deal-files\//, '');
      return state.stored.has(path) ? route.fulfill({ status: 200, contentType: state.stored.get(path).startsWith('image/') ? 'image/png' : state.stored.get(path), body: pixel }) : refuse('404', 'Object not found');
    }
    if (req.method() === 'POST' && at === 'sign/deal-files') {
      const under = new URL(req.url()).pathname.split('storage/v1')[1];   // Storage answers with a path below its own address
      return answer(200, req.postDataJSON().paths.map((path) => (state.stored.has(path) && own(path) ? { path, signedURL: `${under}/${path}?token=t${signed += 1}`, error: null } : { path, signedURL: null, error: 'Either the object does not exist or you do not have access to it' })));
    }
    if (req.method() === 'POST' && at === 'list/deal-files') {
      const { prefix } = req.postDataJSON();
      return answer(200, [...state.stored.keys()].filter((k) => own(k) && k.startsWith(`${prefix}/`)).map((k) => ({ name: k.slice(prefix.length + 1), id: k })));
    }
    if (req.method() === 'POST' && at.startsWith('deal-files/')) {
      const path = at.slice('deal-files/'.length);
      if (state.fail === 'send') return refuse('500', 'Internal');
      if (state.fail === 'full' || !own(path)) return refuse('403', 'new row violates row-level security policy');
      state.stored.set(path, req.headers()['content-type']);
      return answer(200, { Key: at });
    }
    if (req.method() === 'DELETE' && at === 'deal-files') {
      if (state.fail === 'remove') return refuse('500', 'Internal');
      return answer(200, req.postDataJSON().prefixes.filter((k) => own(k) && state.stored.delete(k)).map((name) => ({ name })));
    }
    return refuse('404', 'Not found');
  });
  return state;
}

/** The report links (shared_reports) and read_shared_report(). Pass the Map another
 *  page returned and a visitor with no session reads what the owner's page made. */
export async function installShares(page, shares = new Map()) {
  await page.route('**/rest/v1/shared_reports**', (route) => {
    const req = route.request(), { searchParams } = new URL(req.url());
    const answer = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'POST') {
      const now = Date.now(), token = `00000000-0000-4000-8000-${String(shares.size + 1).padStart(12, '0')}`;
      const sent = JSON.parse(req.postData()), row = { ...sent, attempt: sent.report.attempt, token, created_at: new Date(now + shares.size).toISOString(), expires_at: new Date(now + 30 * 864e5).toISOString() };
      shares.set(token, row);
      return answer(201, [row]);
    }
    if (req.method() === 'DELETE') { shares.delete(searchParams.get('token').replace(/^eq\./, '')); return route.fulfill({ status: 204, body: '' }); }
    return answer(200, [...shares.values()].filter((r) => 'eq.' + r.deal_id === searchParams.get('deal_id')).reverse());
  });
  await page.route('**/rest/v1/rpc/read_shared_report', (route) => {
    const row = shares.get(JSON.parse(route.request().postData()).link);
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row && Date.parse(row.expires_at) > Date.now() ? { report: row.report, until: row.expires_at } : null) });
  });
  return shares;
}

/** Rows of the prospects table (invented listings) for the Targets scenarios:
 *  one with a cap rate that covers its loan, one that does not, one on both
 *  sites at two prices, one with no price or cap rate, one already dismissed. */
export function sampleProspects() {
  const row = (id, name, over) => ({
    id, name, address: name, city: 'Sacramento', state: 'CA', zip: '95800', property_type: 'Storefront', price: null, size_sf: null,
    cap_rate: null, year_built: null, broker: null, note: null, status: 'new', property_id: null, first_seen: '2026-06-04', last_seen: '2026-06-04', history: [],
    links: [{ source: 'loopnet', listingId: '1', url: `https://www.loopnet.com/Listing/${id}/` }], ...over,
  });
  return [
    row('200-low-sacramento', '200 Low St', { price: 1500000, size_sf: 3000, cap_rate: 0.06, history: [
      { on: '2026-06-04', price: 1600000 }, { on: '2026-08-10', price: 1500000, back: '2026-06-11' }] }),
    row('100-high-sacramento', 'Corner Shops', { address: '100 High St', price: 1000000, size_sf: 5000, cap_rate: 0.1, year_built: 1960, broker: 'A Broker' }),
    row('300-two-roseville', '300 Two Prices Rd', { city: 'Roseville', price: 515000, size_sf: 5500, links: [
      { source: 'loopnet', listingId: '3', url: 'https://www.loopnet.com/Listing/3/', price: 515000 },
      { source: 'crexi', listingId: '4', url: 'https://www.crexi.com/properties/4', price: 1325000 }] }),
    row('name-the-plaza', 'The Plaza', { address: null, city: null, zip: null, property_type: null, note: '3 properties.' }),
    row('400-gone-sacramento', '400 Gone Ave', { price: 45000, status: 'dismissed' }),
  ];
}

/**
 * Put one deal in the LOCAL store and clear the once-per-account reconcile key
 * on every navigation, so a signed-in boot with `reconcile: true` shows the
 * "Move your local deals in?" prompt on each load (js/account.js returns early
 * once `propanalytics.reconciled.<uid>` is set). Register it before
 * installSignedIn. Used by auth.spec.js (DISMISS account modal) and fit.spec.js.
 * @param {import('@playwright/test').Page} page
 */
export async function seedLocalDealForReconcile(page) {
  const localDeal = {
    id: 'p-local-dismiss', schemaVersion: 1, name: 'Dismiss Fixture',
    info: { askingPrice: 500000, rentableSF: 5000, lotSize: '', yearBuilt: '', zoning: '', hvacAge: '', roofAge: '', parking: '', ceilingHeight: '', appraisedValue: 0, apn: '', bedrooms: '', baths: '' },
    targets: { desiredCap: 0.06, desiredDscr: 1.25 },
    offer: { offerPrice: 450000, fees: 0, improvements: 0 },
    loans: [{ ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'CONV' }, { ltv: 0, rate: 0.065, termYears: 25, maturityYears: 0, type: 'IO' }],
    tenants: [], expenses: [],
    assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 },
  };
  await page.addInitScript((d) => {
    localStorage.setItem('propanalytics.v1', JSON.stringify(d));
    Object.keys(localStorage)
      .filter((k) => k.startsWith('propanalytics.reconciled.'))
      .forEach((k) => localStorage.removeItem(k));
  }, [localDeal]);
}

/**
 * Stand in for the two outside services the map uses, and record what they were
 * asked. The address finder answers its JSONP for the addresses in `places`
 * ({ [address]: [lat, lng] }, or [[lat, lng, matched address], …]) and "no match" for any other; the map pictures are
 * one grey pixel. `hold` is a promise the address finder waits for.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{ asked: string[], tiles: () => number }>}
 */
export async function installMapServices(page, places = {}, { hold } = {}) {
  const asked = [];
  let tiles = 0;
  await page.route('https://geocoding.geo.census.gov/**', async (route) => {
    const q = new URL(route.request().url()).searchParams, address = q.get('address');
    asked.push(address);
    await hold;
    const at = places[address] || [], hits = Array.isArray(at[0]) ? at : at.length ? [at] : [];   // [lat, lng, its own address], or a list of them
    const body = { result: { addressMatches: hits.map(([y, x, name]) => ({ coordinates: { y, x }, matchedAddress: name || address.toUpperCase().replace(/ (\d{5})$/, ', $1') })) } };
    return route.fulfill({ contentType: 'application/javascript', body: `${q.get('callback')}(${JSON.stringify(body)})` });
  });
  await page.route('https://tile.openstreetmap.org/**', (route) => {
    tiles += 1;
    return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mM8c+bMfwAGgAL+0VQnUQAAAABJRU5ErkJggg==', 'base64') });
  });
  return { asked, tiles: () => tiles };
}
