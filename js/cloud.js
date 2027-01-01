// cloud.js — Supabase read/write ops for the `properties` table, shaped for the
// store's cloud backend (js/store.js setSession), and for `prospects`, the
// listings on the Targets page, `shared_reports`, the report links, and `deal-files`, the kept files. The full property object lives
// in the `data` jsonb column; `user_id` defaults to auth.uid() server-side, so the
// client never sends it and RLS scopes every row to the signed-in user.

import { supabase, getSession } from './supabase.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import { folderOf } from './dealfiles.js';

const TABLE = 'properties';
const VERSION = 'data->>updatedAt';   // the version a stored deal is at (js/store.js stamps it)
const DUPLICATE = '23505';            // Postgres: a row with this key already exists
const staleError = () => Object.assign(new Error('The stored deal is a newer version'), { isStale: true });

// A row is { id, name, data }. `data` is the whole property object we already
// export — lossless round-trip: the property IS row.data.
function toRow(property) {
  return { id: property.id, name: property.name || null, data: property };
}
function fromRow(row) {
  // Prefer the embedded object; fall back to a minimal shape if a row predates it.
  // The row's id is text; one inside `data` may be a number from a hand-written backup.
  return row && row.data ? { ...row.data, id: row.id } : { id: row.id, name: row.name };
}

// Normalize a Supabase error so the store can tell an expired session (auth/401)
// from a transient network blip. supabase-js surfaces `status` and PostgREST
// `code`; JWT problems come back 401 / code PGRST301.
function asCloudError(error) {
  const e = new Error(error.message || 'Cloud request failed');
  e.status = error.status;
  e.code = error.code;
  e.isAuth = error.status === 401 || error.code === 'PGRST301' ||
    /jwt|token|not authenticated|auth session/i.test(error.message || '');
  return e;
}

export const cloudOps = {
  async fetchAll() {
    const { data, error } = await supabase.from(TABLE).select('id, name, data');
    if (error) throw asCloudError(error);
    return (data || []).map(fromRow);
  },
  // The library asks again by itself for some seconds; neither of these waits for that.
  /** Every deal's id and version alone, to tell whether anything changed. */
  async versions() {
    const { data, error } = await supabase.from(TABLE).select(`id, updatedAt:${VERSION}`).retry(false);
    if (error) throw asCloudError(error);
    return data;
  },
  /** One deal as the account holds it now, or null when it is not there. */
  async row(id) {
    const { data, error } = await supabase.from(TABLE).select('id, name, data').eq('id', id).retry(false);
    if (error) throw asCloudError(error);
    return data.length ? fromRow(data[0]) : null;
  },
  // Write one deal over the version it was edited from. `base` undefined = a new
  // deal (insert); otherwise the row must still be at `base` (null: a row saved
  // before versions). A row that moved on, or is gone, throws `isStale`.
  async upsert(property, base) {
    const row = toRow(property);
    if (base === undefined) {
      const { error } = await supabase.from(TABLE).insert(row);
      if (error) throw error.code === DUPLICATE ? staleError() : asCloudError(error);
      return;
    }
    const at = supabase.from(TABLE).update({ name: row.name, data: row.data }).eq('id', row.id);
    const { data, error } = await (base === null ? at.is(VERSION, null) : at.eq(VERSION, base)).select('id');
    if (error) throw asCloudError(error);
    if (!data || !data.length) throw staleError();
  },
  async remove(id) {
    const { error } = await supabase.from(TABLE).delete().eq('id', id);
    if (error) throw asCloudError(error);
  },
};

// The Targets page's listings (supabase/migrations/0005_prospects.sql, 0006_prospects_history.sql). The app
// only reads them and changes a row's status; the weekly load adds them. The API
// answers at most 1,000 rows at a time, so the read goes page by page.
const PAGE = 1000;
const PROSPECT_COLUMNS = 'id, name, address, city, state, zip, property_type, price, size_sf, cap_rate, year_built, broker, note, links, status, property_id, first_seen, last_seen, history, updated_at';

export const prospectOps = {
  /** Every listing's id and version alone, to tell whether anything changed. */
  versions: () => prospectOps.fetchAll('', 'id, updated_at'),
  /** Every listing, or those with one `status`. */
  async fetchAll(status = '', columns = PROSPECT_COLUMNS) {
    const all = [];
    for (;;) {
      const rows = supabase.from('prospects').select(columns);
      const { data, error } = await (status ? rows.eq('status', status) : rows).order('id').range(all.length, all.length + PAGE - 1);
      if (error) throw asCloudError(error);
      all.push(...data);
      if (data.length < PAGE) return all;
    }
  },
  /** How many listings still wait for a decision. It asks for one id, not for
   *  headers alone: Chromium can report an answered HEAD as an aborted request. */
  async countNew() {
    const { count, error } = await supabase.from('prospects').select('id', { count: 'exact' }).eq('status', 'new').limit(1);
    if (error) throw asCloudError(error);
    return count;
  },
  /** One listing as the account holds it now. One that is gone is an error. */
  async read(id) {
    const { data, error } = await supabase.from('prospects').select(PROSPECT_COLUMNS).eq('id', id);
    if (error) throw asCloudError(error);
    if (!data.length) throw new Error('That listing is no longer in your account.');
    return data[0];
  },
  /** Decide on a listing: `patch` is { status, property_id? }, `seen` the listing as the person saw
   *  it, `at` the moment kept with the write. The account writes it only over that status and price. Resolves to the listing as it is now, also when it was
   *  decided that way already. Otherwise throws `isStale`, with the newer listing as `row`. */
  async update(id, patch, seen, at) {
    const over = supabase.from('prospects').update({ ...patch, updated_at: at.toISOString() }).eq('id', id).eq('status', seen.status);
    const { data, error } = await (seen.price == null ? over.is('price', null) : over.eq('price', seen.price)).select(PROSPECT_COLUMNS);
    if (error) throw asCloudError(error);
    if (data.length) return data[0];
    const row = await prospectOps.read(id);
    if (Object.entries(patch).every(([k, v]) => row[k] === v)) return row;
    throw Object.assign(new Error('The listing was changed'), { isStale: true, row });
  },
};

// A report behind a link (supabase/migrations/0007_shared_reports.sql). The owner
// makes, lists and removes their own; a visitor's one way in is `read`, by its token.
export const shareOps = {
  /** The deal's links, newest first, ended ones too: [{ token, created_at, expires_at, attempt }], `attempt` as the report was made with. */
  async list(dealId) {
    const { data, error } = await supabase.from('shared_reports').select('token, created_at, expires_at, attempt:report->>attempt')
      .eq('deal_id', dealId).order('created_at', { ascending: false });
    if (error) throw asCloudError(error);
    return data;
  },
  async create(dealId, report) {
    const { data, error } = await supabase.from('shared_reports').insert({ deal_id: dealId, report }).select('token, created_at, expires_at');
    if (error) throw asCloudError(error);
    return data[0];
  },
  async remove(token) {
    const { error } = await supabase.from('shared_reports').delete().eq('token', token);
    if (error) throw asCloudError(error);
  },
  /** { report, until }, or null when the link is wrong, ended or switched off. */
  async read(token) {
    const { data, error } = await supabase.rpc('read_shared_report', { link: token });
    if (error) throw asCloudError(error);
    return data;
  },
};

// The files kept with the deals (supabase/migrations/0008_deal_files.sql): a private
// bucket where an account reaches only the folder named after its own id.
const BUCKET = 'deal-files';
const HOUR = 3600;
const STALLED = 60 * 1000;   // an upload that has not moved for this long is given up
const files = () => supabase.storage.from(BUCKET);
// Storage says in `statusCode` what PostgREST says in `status`.
// Its only refusal of a file in the account's own folder is the 5 GB an account may hold.
const asFileError = (error) => Object.assign(asCloudError({ message: error.message, status: Number(error.statusCode || error.status) || 0, code: error.error }),
  { isFull: /row-level security/i.test(error.message || '') });

export const fileOps = {
  /** Send one file; `onPart(0..1)` as it goes. XMLHttpRequest, since fetch does not
   *  say how much has been sent. */
  async send(path, blob, type, onPart = () => {}) {
    const { session, trouble } = await getSession();
    if (trouble) throw new Error(trouble);   // still signed in, only not renewed just now
    if (!session) throw asCloudError({ message: 'not authenticated', status: 401 });
    return new Promise((done, fail) => {
      const x = new XMLHttpRequest();
      x.open('POST', `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`);
      x.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
      x.setRequestHeader('apikey', SUPABASE_PUBLISHABLE_KEY);
      x.setRequestHeader('Content-Type', type);
      x.setRequestHeader('x-upsert', 'false');
      let still;
      const moved = () => { clearTimeout(still); still = setTimeout(() => x.abort(), STALLED); };
      x.upload.addEventListener('progress', (e) => { moved(); if (e.lengthComputable) onPart(e.loaded / e.total); });
      x.addEventListener('loadend', () => clearTimeout(still));
      x.addEventListener('abort', () => fail(Object.assign(new Error('The upload stopped moving'), { noAnswer: true })));
      x.addEventListener('load', () => {
        if (x.status >= 200 && x.status < 300) { done(); return; }
        let said = {};
        try { said = JSON.parse(x.responseText); } catch (e) { /* no reason given */ }
        fail(asFileError({ message: said.message || 'The file was refused', statusCode: said.statusCode || x.status, error: said.error }));
      });
      x.addEventListener('error', () => fail(new Error('The connection was lost')));
      moved();
      x.send(blob);
    });
  },
  /** [[path, address]] for each that is there. */
  async addresses(paths) {
    const { data, error } = await files().createSignedUrls(paths, HOUR);
    if (error) throw asFileError(error);
    return data.filter((f) => f.signedUrl && !f.error).map((f) => [f.path, f.signedUrl]);
  },
  /** How many went: one that was already gone is not counted. */
  async remove(paths) {
    const { data, error } = await files().remove(paths);
    if (error) throw asFileError(error);
    return data.length;
  },
  /** Everything in one deal's folder. */
  async removeAll(uid, dealId) {
    const folder = folderOf(uid, dealId);
    for (;;) {
      const { data, error } = await files().list(folder, { limit: 100 });
      if (error) throw asFileError(error);
      if (!data.length) return;
      if (!await fileOps.remove(data.map((f) => `${folder}/${f.name}`))) throw new Error('The files could not be deleted');
    }
  },
};
