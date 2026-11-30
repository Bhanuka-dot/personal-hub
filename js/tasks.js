/* Task model. A task:
   { id, title, note, list:'task'|'call'|'wait', status:'open'|'done', due:'YYYY-MM-DD'|'', time:'HH:MM'|'',
     cat, tags:[], pri:1..3|null, priDate:'YYYY-MM-DD'|'', recur:{f:'d'|'w'|'m'|'y', n:1}|null,
     doneAt, src, srcId, snoozes }
   Other modules create tasks with upsertTaskFromSource(src, srcId, fields): idempotent, never duplicates. */
import { db, put, patch, all } from './db.js';
import { today, addDays, addMonths } from './util.js';

export const LISTS = { task: 'Task', call: 'Call', wait: 'Waiting on' };
export const RECUR = { d: 'Every day', w: 'Every week', m: 'Every month', y: 'Every year' };

export async function addTask(fields) {
  return put('tasks', Object.assign({ title: '', note: '', list: 'task', status: 'open', due: '', time: '', cat: '', tags: [], pri: null, priDate: '', recur: null }, fields));
}
export const updateTask = (id, changes) => patch('tasks', id, changes);
export const openTasks = async () => (await all('tasks')).filter(t => t.status === 'open');

export function nextDue(t) {
  const base = t.due || today(), r = t.recur, n = Math.max(1, +r.n || 1);
  let d = r.f === 'd' ? addDays(base, n) : r.f === 'w' ? addDays(base, 7 * n) : r.f === 'm' ? addMonths(base, n) : addMonths(base, 12 * n);
  while (d < today()) d = r.f === 'd' ? addDays(d, n) : r.f === 'w' ? addDays(d, 7 * n) : r.f === 'm' ? addMonths(d, n) : addMonths(d, 12 * n);
  return d;
}

/* complete; recurring tasks spawn the next one (once). Returns {done, next} for Undo. */
export async function completeTask(id) {
  const t = await db.tasks.get(id);
  if (!t || t.status !== 'open') return null;
  const done = await patch('tasks', id, { status: 'done', doneAt: Date.now(), pri: null, priDate: '' });
  let next = null;
  if (t.recur) {
    const root = t.recurRoot || t.id, due = nextDue(t);
    const exists = (await all('tasks')).some(x => x.recurRoot === root && x.due === due && x.status === 'open');
    if (!exists) next = await addTask({ title: t.title, note: t.note, list: t.list, due, time: t.time, cat: t.cat, tags: t.tags, recur: t.recur, recurRoot: root });
  }
  return { done, next };
}
export async function undoComplete(res) {
  if (!res) return;
  await patch('tasks', res.done.id, { status: 'open', doneAt: null });
  if (res.next) await patch('tasks', res.next.id, { del: 1 });
}

export async function snooze(id, how) {
  const t = await db.tasks.get(id); if (!t) return;
  const ch = { snoozes: (t.snoozes || 0) + 1, pri: null, priDate: '' };
  if (how === 'later') {
    const d = new Date(Date.now() + 3 * 3600e3);
    ch.due = today(); ch.time = String(d.getHours()).padStart(2, '0') + ':00';
    if (d.getDate() !== new Date().getDate()) { ch.due = addDays(today(), 1); ch.time = '09:00'; }
    ch.pri = t.pri; ch.priDate = t.priDate;
  } else if (how === 'tomorrow') ch.due = addDays(today(), 1);
  else if (how === 'week') ch.due = addDays(today(), 7);
  return patch('tasks', id, ch);
}

/* Today priorities: max 3, reset each day */
export async function priorities() {
  const t = today();
  return (await openTasks()).filter(x => x.pri && x.priDate === t).sort((a, b) => a.pri - b.pri);
}
/* returns 'full' when 3 are already set (caller asks which to swap) */
export async function setPriority(id, swapOutId) {
  const cur = await priorities();
  if (cur.some(x => x.id === id)) return 'already';
  if (swapOutId) {
    const out = cur.find(x => x.id === swapOutId);
    if (out) { await patch('tasks', out.id, { pri: null, priDate: '' }); await patch('tasks', id, { pri: out.pri, priDate: today() }); return 'ok'; }
  }
  if (cur.length >= 3) return 'full';
  const used = cur.map(x => x.pri); let slot = 1; while (used.indexOf(slot) >= 0) slot++;
  await patch('tasks', id, { pri: slot, priDate: today() });
  return 'ok';
}
export const clearPriority = id => patch('tasks', id, { pri: null, priDate: '' });

/* for later modules: e.g. upsertTaskFromSource('vault', docId, {title:'Renew passport', due}) */
/* opts.update=false: create once, then leave it alone (keeps the user's snoozes and edits) */
export async function upsertTaskFromSource(src, srcId, fields, opts) {
  const hit = await db.tasks.where('[src+srcId]').equals([src, srcId]).first();
  if (hit && hit.del) return hit;            // the user deleted it: never bring it back
  if (hit) return hit.status === 'open' && !(opts && opts.update === false) ? patch('tasks', hit.id, fields) : hit;
  return addTask(Object.assign({ src, srcId }, fields));
}

/* buckets used by Home and Tasks */
export function buckets(list) {
  const t = today(), wk = addDays(t, 7);
  const open = list.filter(x => x.status === 'open');
  const byDue = (a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : (a.time || '99') < (b.time || '99') ? -1 : 1;
  return {
    overdue: open.filter(x => x.due && x.due < t).sort(byDue),
    today: open.filter(x => x.due === t).sort(byDue),
    upcoming: open.filter(x => x.due && x.due > t).sort(byDue),
    week: open.filter(x => x.due && x.due > t && x.due <= wk).sort(byDue),
    anytime: open.filter(x => !x.due && x.list === 'task').sort((a, b) => b.cr - a.cr),
    calls: open.filter(x => x.list === 'call').sort(byDue),
    wait: open.filter(x => x.list === 'wait').sort(byDue),
    done: list.filter(x => x.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0))
  };
}
