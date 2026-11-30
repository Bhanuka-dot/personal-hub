/* IndexedDB through Dexie (vendor/dexie.min.js, loaded as a classic script before this module).
   Rules:
   - Every record: id (string), cr (created ms), up (updated ms), del (1 = deleted tombstone), _q (search text).
   - Never edit an old db.version(): add a new version with the new tables or an .upgrade() step.
   - Deletes are soft (del:1) so a restore from another device cannot bring a deleted record back. */
import { uid } from './util.js';
/* lower-case, accents removed: "Malé" matches "male" */
export const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const Dexie = window.Dexie;
export const db = new Dexie('personal-hub');

db.version(1).stores({
  tasks: 'id, status, due, list, up, [src+srcId]',
  checkins: 'id, up',          // id = 'YYYY-MM-DD'
  settings: 'id, up'           // id = setting key
});
/* v2 (Phase 2): Vault. Sensitive fields live encrypted in `enc`; only kind/expiry/reminders are plain. */
db.version(2).stores({
  vault: 'id, up, kind, expiry',
  vaultFiles: 'id, up, docId'
});

/* v3: Lists (shopping + packing), Travel, Family & Home, Notes & Goals */
db.version(3).stores({
  lists: 'id, up, kind',
  trips: 'id, up, depart',
  people: 'id, up',
  dates: 'id, up, personId',
  notes: 'id, up, type',
  goals: 'id, up, quarter'
});

/* v4: Wallet (entries, salary months and loans; ported from Finance Hub) */
db.version(4).stores({ money: 'id, up, wk' });

export const TABLES = ['tasks', 'checkins', 'settings', 'vault', 'vaultFiles', 'lists', 'trips', 'people', 'dates', 'notes', 'goals', 'money'];

/* search text per table, kept in the _q field */
const Q = {
  tasks: r => [r.title, r.note, (r.tags || []).join(' '), r.cat, r.list === 'call' ? 'call' : r.list === 'wait' ? 'waiting' : ''].join(' '),
  checkins: r => [r.id, r.note].join(' '),
  settings: () => '',
  vault: () => '',            // never index vault text in plain
  vaultFiles: () => '',
  lists: r => [r.name].concat((r.items || []).map(i => i.t)).join(' '),
  trips: r => [r.title, r.dest, r.notes].concat((r.legs || []).map(l => [l.kind, l.from, l.to, l.ref, l.note].join(' '))).join(' '),
  people: r => [r.name, r.rel, r.phone, r.notes].concat((r.gifts || []).map(g => g.t)).join(' '),
  dates: r => [r.label, r.kind].join(' '),
  notes: r => [r.type, r.title, r.body, (r.tags || []).join(' '), r.reason, r.alts, r.outcome].join(' '),
  goals: r => [r.title, r.why].join(' '),
  money: r => [r.n, r.k, r.party].join(' ')
};

let onError = () => {};
export const setErrorHandler = fn => { onError = fn; };

export let dbOk = true;
export async function openDb() {
  try { await db.open(); return true; }
  catch (e) { dbOk = false; console.error(e); return false; }
}

function stamp(table, r) {
  const now = Date.now();
  const x = Object.assign({}, r);
  if (!x.id) x.id = uid();
  if (!x.cr) x.cr = now;
  x.up = now;
  x._q = fold(Q[table] ? Q[table](x) : '');
  return x;
}

function fail(e) {
  const quota = e && (e.name === 'QuotaExceededError' || (e.inner && e.inner.name === 'QuotaExceededError'));
  onError(quota ? 'Storage is full. Save a backup, then free space on this device.' : 'Could not save. Your change was not stored.');
  console.error(e);
  throw e;
}

export async function put(table, r) {
  const x = stamp(table, r);
  try { await db[table].put(x); return x; } catch (e) { return fail(e); }
}
export async function patch(table, id, changes) {
  const cur = await db[table].get(id);
  if (!cur) return null;
  return put(table, Object.assign({}, cur, changes));
}
export async function remove(table, id) { return patch(table, id, { del: 1 }); }
export async function get(table, id) { const r = await db[table].get(id); return r && !r.del ? r : null; }
export async function all(table) { return (await db[table].toArray()).filter(r => !r.del); }

/* settings: one record per key, value in .v */
export async function getSetting(key, def) { const r = await get('settings', key); return r ? r.v : def; }
export async function setSetting(key, v) { return put('settings', { id: key, v }); }

/* restore: merge by id, newer `up` wins (also for tombstones) */
export async function mergeRecords(table, rows) {
  const ids = rows.map(r => r.id);
  const cur = await db[table].bulkGet(ids);
  const take = [];
  let added = 0, updated = 0;
  rows.forEach((r, i) => {
    if (!r || typeof r.id !== 'string') return;
    const c = cur[i];
    if (!c) { take.push(r); added++; }
    else if ((+r.up || 0) > (+c.up || 0)) { take.push(r); updated++; }
  });
  return { take, added, updated };
}
export async function bulkWrite(table, rows) {
  try { await db[table].bulkPut(rows); } catch (e) { fail(e); }
}
