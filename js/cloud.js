// cloud.js — Supabase read/write ops for the `properties` table, shaped for the
// store's cloud backend (js/store.js setSession), and for `prospects`, the
// listings on the Targets page, and `shared_reports`, the report links. The full property object lives
// in the `data` jsonb column; `user_id` defaults to auth.uid() server-side, so the
// client never sends it and RLS scopes every row to the signed-in user.

import { supabase } from './supabase.js';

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
const PROSPECT_COLUMNS = 'id, name, address, city, state, zip, property_type, price, size_sf, cap_rate, year_built, broker, note, links, status, property_id, first_seen, last_seen, history';

export const prospectOps = {
  /** Every listing, or those with one `status`. */
  async fetchAll(status = '') {
    const all = [];
    for (;;) {
      const rows = supabase.from('prospects').select(PROSPECT_COLUMNS);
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
  /** `patch` is { status, property_id? }. A row that is gone is an error, not a
   *  silent success. */
  async update(id, patch) {
    const { data, error } = await supabase.from('prospects').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).select('id');
    if (error) throw asCloudError(error);
    if (!data.length) throw new Error('That listing is no longer in your account.');
  },
};

// A report behind a link (supabase/migrations/0007_shared_reports.sql). The owner
// makes, lists and removes their own; a visitor's one way in is `read`, by its token.
export const shareOps = {
  /** The deal's links, newest first, ended ones too: [{ token, created_at, expires_at }]. */
  async list(dealId) {
    const { data, error } = await supabase.from('shared_reports').select('token, created_at, expires_at')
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
