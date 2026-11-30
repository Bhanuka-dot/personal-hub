/* Vault model and lock state. The data key lives in memory only while unlocked.
   Plain (needed for alerts while locked): kind, expiry, remind, renewing, archived.
   Encrypted (enc): title, holder, number, issuer, country, issued, notes, fields[]. */
import { db, put, patch, all, get, getSetting, setSetting, fold } from './db.js';
import { createVault, unlockPin, rewrapPin, readRecovery, encJson, decJson, encBytes, decBytes, cryptoOk } from './crypto.js';
import { upsertTaskFromSource } from './tasks.js';
import { today, addDays, daysBetween } from './util.js';
import { registerSource } from './search.js';

export const KINDS = {
  passport: { label: 'Passport', icon: 'book', remind: [90, 30, 7] },
  nid: { label: 'National ID', icon: 'card', remind: [90, 30, 7] },
  licence: { label: 'Driving licence', icon: 'car', remind: [90, 30, 7] },
  permit: { label: 'Work permit', icon: 'badge', remind: [120, 30, 7] },
  visa: { label: 'Visa', icon: 'stamp', remind: [120, 30, 7] },
  insurance: { label: 'Insurance', icon: 'shield', remind: [90, 30, 7] },
  contract: { label: 'Contract', icon: 'doc', remind: [90, 30, 7] },
  travel: { label: 'Travel document', icon: 'plane', remind: [90, 30, 7] },
  cv: { label: 'CV', icon: 'doc', remind: [] },
  cert: { label: 'Certificate', icon: 'star', remind: [] },
  receipt: { label: 'Receipt', icon: 'receipt', remind: [] },
  emergency: { label: 'Emergency info', icon: 'heart', remind: [], fields: ['Blood group', 'Allergies', 'Medication', 'Emergency contact 1', 'Emergency contact 2'] },
  other: { label: 'Other', icon: 'doc', remind: [] }
};
export const kindLabel = k => (KINDS[k] || KINDS.other).label;

/* Documents organiser: every record sits in a folder (plain text, so counts show while locked) */
export const DEFAULT_FOLDERS = ['CV', 'Certificates', 'Receipts', 'IDs & Visas', 'Other'];
export const ID_KINDS = ['passport', 'nid', 'licence', 'permit', 'visa', 'travel', 'insurance'];
const FOLDER_KIND = { 'CV': 'cv', 'Certificates': 'cert', 'Receipts': 'receipt', 'IDs & Visas': 'passport', 'Other': 'other' };
export const kindForFolder = f => FOLDER_KIND[f] || 'other';
export const folderOf = r => r.folder || (ID_KINDS.indexOf(r.kind) >= 0 ? 'IDs & Visas' : r.kind === 'cv' ? 'CV' : r.kind === 'cert' ? 'Certificates' : r.kind === 'receipt' ? 'Receipts' : 'Other');
export async function getFolders() { const extra = await getSetting('docFolders', []); return DEFAULT_FOLDERS.concat(extra.filter(f => DEFAULT_FOLDERS.indexOf(f) < 0)); }
export async function addFolder(name) { const extra = await getSetting('docFolders', []); if (extra.indexOf(name) < 0 && DEFAULT_FOLDERS.indexOf(name) < 0) { extra.push(name); await setSetting('docFolders', extra); } }
export const REMIND_CHOICES = [120, 90, 60, 30, 14, 7];

/* ---------- lock state ---------- */
const S = { dek: null, meta: null, cache: {}, urls: [], timer: null, idleMs: 600000 };   // 10 min unused
const listeners = [];
export const onLockChange = fn => listeners.push(fn);
const emit = () => listeners.forEach(fn => { try { fn(isUnlocked()); } catch (e) {} });

export const isUnlocked = () => !!S.dek;
/* hold off the "left the app" lock while the iPhone photo picker is open (max 3 min) */
export const setHold = on => { S.hold = on ? Date.now() + 180000 : 0; };
export const onHold = () => !!S.hold && Date.now() < S.hold;
export async function getMeta() { if (!S.meta) S.meta = await getSetting('vaultKey', null); return S.meta; }
export const resetMetaCache = () => { S.meta = null; };
export async function isSetup() { return !!(await getMeta()); }
export const vaultSupported = cryptoOk;
export const setIdleMs = ms => { S.idleMs = ms; touch(); };   // test hook
export const idleMs = () => S.idleMs;

export function touch() {
  if (!S.dek) return;
  clearTimeout(S.timer);
  S.timer = setTimeout(lock, S.idleMs);
  S.lastTouch = Date.now();
}
/* timers pause while the iPhone app is in the background: check on return */
export function checkIdle() { if (S.dek && Date.now() >= lockAt()) lock(); }
export const lockAt = () => S.dek ? (S.lastTouch || Date.now()) + S.idleMs : 0;

export function lock() {
  if (!S.dek) return;
  S.dek = null; S.cache = {};
  clearTimeout(S.timer);
  S.urls.forEach(u => URL.revokeObjectURL(u)); S.urls = [];
  emit();
}
async function opened(dek) { S.dek = dek; await loadDocs(); touch(); emit(); }

export async function setupVault(pin) {
  const r = await createVault(pin);
  await setSetting('vaultKey', r.meta); S.meta = r.meta;
  await setSetting('vaultFails', { n: 0, until: 0 });
  await opened(r.dek);
  return r.recovery;
}

/* throttle: after 5 wrong tries wait 30 s, then 1 min, then 5 min each */
export async function waitSeconds() {
  const f = await getSetting('vaultFails', { n: 0, until: 0 });
  return Math.max(0, Math.ceil((f.until - Date.now()) / 1000));
}
async function fail() {
  const f = await getSetting('vaultFails', { n: 0, until: 0 });
  f.n++; if (f.n >= 5) f.until = Date.now() + (f.n === 5 ? 30 : f.n === 6 ? 60 : 300) * 1000;
  await setSetting('vaultFails', f);
}
/* returns 'ok' | 'wrong' | 'wait' */
export async function unlock(pin) {
  if (await waitSeconds()) return 'wait';
  const meta = await getMeta(); if (!meta) return 'wrong';
  const dek = await unlockPin(meta, pin);
  if (!dek) { await fail(); return 'wrong'; }
  await setSetting('vaultFails', { n: 0, until: 0 });
  await opened(dek); return 'ok';
}
export async function changePin(oldPin, newPin) {
  const r = await rewrapPin(await getMeta(), oldPin, 'pin', newPin);
  if (!r) return false;
  await setSetting('vaultKey', r.meta); S.meta = r.meta; await opened(r.dek); return true;
}
export async function recoverWithCode(code, newPin) {
  if (await waitSeconds()) return 'wait';
  const r = await rewrapPin(await getMeta(), code, 'rec', newPin);
  if (!r) { await fail(); return 'wrong'; }
  await setSetting('vaultKey', r.meta); S.meta = r.meta;
  await setSetting('vaultFails', { n: 0, until: 0 });
  await opened(r.dek); return 'ok';
}
export async function showRecovery(pin) {
  const meta = await getMeta(), dek = await unlockPin(meta, pin);
  return dek ? readRecovery(meta, dek) : null;
}

/* ---------- documents ---------- */
async function loadDocs() {
  const rows = await all('vault'); S.cache = {};
  for (const r of rows) {
    try { S.cache[r.id] = Object.assign({}, r, { data: await decJson(S.dek, r.enc) }); }
    catch (e) { S.cache[r.id] = Object.assign({}, r, { data: { title: '(cannot decrypt)' }, bad: true }); }
  }
}
export const docs = () => Object.keys(S.cache).map(k => S.cache[k]);
export const doc = id => S.cache[id] || null;

export async function saveDoc(d) {
  if (!S.dek) throw new Error('locked');
  const enc = await encJson(S.dek, d.data);
  const rec = { kind: d.kind, folder: d.folder || '', expiry: d.expiry || '', remind: d.remind || [], renewing: !!d.renewing, archived: !!d.archived, enc };
  if (d.id) rec.id = d.id;
  const cur = d.id ? await db.vault.get(d.id) : null;
  const saved = await put('vault', Object.assign({}, cur || {}, rec));
  S.cache[saved.id] = Object.assign({}, saved, { data: d.data });
  await syncVaultTasks();
  return saved;
}
export async function setDocFlags(id, flags) {
  const r = await patch('vault', id, flags);
  if (S.cache[id]) Object.assign(S.cache[id], flags, { up: r.up });
  await syncVaultTasks();
}
export async function deleteDoc(id) {
  await patch('vault', id, { del: 1 }); delete S.cache[id];
  const fs = await db.vaultFiles.where('docId').equals(id).toArray();
  for (const f of fs) if (!f.del) await patch('vaultFiles', f.id, { del: 1 });
  await syncVaultTasks();
}
export async function undeleteDoc(id) {
  await patch('vault', id, { del: 0 });
  const fs = await db.vaultFiles.where('docId').equals(id).toArray();
  for (const f of fs) await patch('vaultFiles', f.id, { del: 0 });
  if (S.dek) await loadDocs();
  await syncVaultTasks();
}

/* ---------- files ---------- */
export async function addFile(docId, buf, mime, name) {
  if (!S.dek) throw new Error('locked');
  const enc = await encBytes(S.dek, buf);
  const meta = await encJson(S.dek, { name: name || '', mime, size: buf.byteLength });
  return put('vaultFiles', { docId, enc, meta });
}
export async function filesOf(docId) {
  const rows = (await db.vaultFiles.where('docId').equals(docId).toArray()).filter(f => !f.del).sort((a, b) => a.cr - b.cr);
  const out = [];
  for (const f of rows) { let m = {}; try { m = await decJson(S.dek, f.meta); } catch (e) {} out.push(Object.assign({ id: f.id }, m)); }
  return out;
}
export async function fileBlob(id) {
  const f = await get('vaultFiles', id); if (!f || !S.dek) return null;
  const m = await decJson(S.dek, f.meta);
  return { blob: new Blob([await decBytes(S.dek, f.enc)], { type: m.mime }), name: m.name, mime: m.mime };
}
export async function fileUrl(id) {
  const r = await fileBlob(id); if (!r) return '';
  const u = URL.createObjectURL(r.blob); S.urls.push(u); return u;
}
export const removeFile = id => patch('vaultFiles', id, { del: 1 });

/* ---------- status, alerts, tasks (plain fields only, works while locked) ---------- */
export function statusOf(r) {
  if (r.archived) return { key: 'archived', label: 'Archived' };
  if (!r.expiry) return { key: 'none', label: 'No expiry' };
  const d = daysBetween(today(), r.expiry), lead = Math.max.apply(null, (r.remind && r.remind.length ? r.remind : [30]));
  if (d < 0) return { key: 'expired', label: 'Expired ' + (-d) + 'd ago', days: d };
  if (d <= lead) return { key: 'expiring', label: (r.renewing ? 'Renewing · ' : '') + 'Expires in ' + d + 'd', days: d };
  return { key: 'valid', label: 'Valid', days: d };
}
/* documents to flag on Home: expired, or inside 30 days (or the doc's smallest-but-one reminder) */
export async function expiryAlerts() {
  return (await all('vault')).filter(r => !r.archived && r.expiry && daysBetween(today(), r.expiry) <= 30)
    .sort((a, b) => a.expiry < b.expiry ? -1 : 1)
    .map(r => ({ id: r.id, kind: r.kind, expiry: r.expiry, days: daysBetween(today(), r.expiry), renewing: r.renewing, text: kindLabel(r.kind) + (daysBetween(today(), r.expiry) < 0 ? ' expired' : ' expires in ' + daysBetween(today(), r.expiry) + 'd') }));
}
const taskName = k => ID_KINDS.indexOf(k) < 0 ? 'Renew a document' : 'Renew ' + (k === 'nid' ? 'National ID' : kindLabel(k).toLowerCase());
export async function syncVaultTasks() {
  const t = today(), live = {};
  for (const r of await all('vault')) {
    if (r.archived || !r.expiry || !r.remind || !r.remind.length) continue;
    const key = r.id + ':' + r.expiry; live[key] = 1;
    if (t < addDays(r.expiry, -Math.max.apply(null, r.remind))) continue;
    const due = addDays(r.expiry, -30) > t ? addDays(r.expiry, -30) : t;
    await upsertTaskFromSource('vault', key, { title: taskName(r.kind), due, cat: 'Admin', tags: ['vault'] }, { update: false });
  }
  /* open renewal tasks for a document that was deleted, archived or got a new expiry date: retire them */
  const stale = (await db.tasks.where('src').equals('vault').toArray()).filter(x => !x.del && x.status === 'open' && !live[x.srcId]);
  for (const x of stale) await patch('tasks', x.id, { del: 1 });
}

/* ---------- search: only while unlocked, over the decrypted cache ---------- */
registerSource({
  label: 'Documents', icon: 'lock',
  locked: () => !S.dek,
  lockedTitle: 'Documents locked', lockedSub: 'Unlock to search documents', lockedHref: '#/vault',
  query: words => docs().filter(d => {
    const x = d.data || {};
    const q = fold([kindLabel(d.kind), x.title, x.holder, x.number, x.issuer, x.notes].concat((x.fields || []).map(f => f.k + ' ' + f.v)).join(' '));
    return words.every(w => q.indexOf(w) >= 0);
  }).map(d => ({ title: d.data.title || kindLabel(d.kind), sub: kindLabel(d.kind) + ' · ' + statusOf(d).label, href: '#/vault/' + d.id, id: d.id }))
});
