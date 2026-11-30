/* Backup file = every table, including deleted tombstones, so merges stay correct.
   Restore = merge by id; the newer `up` wins. Nothing is wiped. */
import { db, TABLES, mergeRecords, bulkWrite, setSetting, getSetting } from './db.js';
import { today } from './util.js';
import { lock, resetMetaCache, syncVaultTasks } from './vault.js';

export const APP_ID = 'personal-hub';

export async function buildBackup() {
  const tables = {};
  for (const t of TABLES) tables[t] = await db[t].toArray();
  return JSON.stringify({ app: APP_ID, format: 1, schema: db.verno, at: new Date().toISOString(), tables });
}
export const backupName = () => 'PersonalHub_Backup_' + today() + '.json';
export async function markBackedUp() { await setSetting('lastBackup', today()); }
export const lastBackup = () => getSetting('lastBackup', '');

/* step 1: read and count; step 2: apply. Returns null if not a Personal Hub backup. */
export async function previewRestore(text) {
  let o; try { o = JSON.parse(text); } catch (e) { return null; }
  if (!o || o.app !== APP_ID || !o.tables || typeof o.tables !== 'object') return null;
  const plan = {}, sum = { added: 0, updated: 0, total: 0 };
  /* vault: the backup's documents only open with the key they were made with */
  const inSet = Array.isArray(o.tables.settings) ? o.tables.settings : [];
  const inKey = inSet.filter(r => r && r.id === 'vaultKey' && !r.del)[0];
  const localKey = await db.settings.get('vaultKey');
  const localDocs = (await db.vault.toArray()).filter(r => !r.del).length;
  let vaultSkipped = false, forceKey = null;
  if (inKey && localKey && !localKey.del && inKey.v && localKey.v && inKey.v.keyId !== localKey.v.keyId) {
    if (localDocs) vaultSkipped = true; else forceKey = inKey;
  }
  for (const t of TABLES) {
    let rows = Array.isArray(o.tables[t]) ? o.tables[t] : [];
    if (t === 'settings') rows = rows.filter(r => r && r.id !== 'vaultFails' && (r.id !== 'vaultKey' || (!vaultSkipped && !forceKey)));
    if (vaultSkipped && (t === 'vault' || t === 'vaultFiles')) rows = [];
    const m = await mergeRecords(t, rows);
    if (t === 'settings' && forceKey) { m.take.push(forceKey); m.updated++; }
    plan[t] = m.take; sum.added += m.added; sum.updated += m.updated; sum.total += rows.length;
  }
  const unknown = Object.keys(o.tables).filter(t => TABLES.indexOf(t) < 0);
  return { plan, sum, at: o.at, newer: (+o.schema || 1) > db.verno, unknown, vaultSkipped };
}
export async function applyRestore(p) {
  for (const t of TABLES) if (p.plan[t].length) await bulkWrite(t, p.plan[t]);
  if (p.plan.settings.some(r => r.id === 'vaultKey') || p.plan.vault.length) { lock(); resetMetaCache(); }
  await syncVaultTasks();
}
