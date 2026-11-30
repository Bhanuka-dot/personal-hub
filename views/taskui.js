/* Shared task pieces: row, edit sheet, capture sheet, priority picker, end-of-day review. */
import { esc, icon, dayLabel, timeLabel, today, addDays, $, $$ } from '../js/util.js';
import { get, getSetting, setSetting, remove, patch } from '../js/db.js';
import { addTask, updateTask, completeTask, undoComplete, snooze, setPriority, clearPriority, priorities, openTasks, buckets, LISTS, RECUR } from '../js/tasks.js';
import { parseCapture } from '../js/capture.js';
import { openSheet, closeSheet, toast, confirmBox, saveFile } from '../js/ui.js';
import { taskIcs } from '../js/ics.js';
import { bus } from '../js/bus.js';

export const DEFAULT_CATS = ['Personal', 'Home', 'Admin', 'Health', 'Errand', 'Money'];

export function metaLine(t) {
  const bits = [];
  if (t.list === 'call') bits.push(icon('phone', 14) + 'Call');
  if (t.list === 'wait') bits.push(icon('hourglass', 14) + 'Waiting');
  if (t.due) bits.push('<span class="' + (t.status === 'open' && t.due < today() ? 'late' : '') + '">' + esc(dayLabel(t.due)) + (t.time ? ' ' + esc(timeLabel(t.time)) : '') + '</span>');
  if (t.recur) bits.push(icon('repeat', 14));
  if (t.cat) bits.push(esc(t.cat));
  (t.tags || []).forEach(g => bits.push('#' + esc(g)));
  return bits.join('<i class="dot"></i>');
}
export function taskRow(t) {
  const done = t.status === 'done';
  return '<div class="trow' + (done ? ' is-done' : '') + '">' +
    '<button class="tick" type="button" data-done="' + t.id + '" aria-label="' + (done ? 'Done' : 'Complete') + ': ' + esc(t.title) + '"' + (done ? ' disabled' : '') + '>' + icon('check', 16) + '</button>' +
    '<button class="tmain" type="button" data-open="' + t.id + '"><b>' + esc(t.title) + '</b><small>' + metaLine(t) + '</small></button>' +
    (t.pri && t.priDate === today() ? '<span class="pri" aria-label="Priority ' + t.pri + '">' + t.pri + '</span>' : '') +
    '</div>';
}
export const emptyRow = text => '<p class="empty">' + esc(text) + '</p>';

const busy = {};
export async function completeWithUndo(id) {
  if (busy[id]) return;             // double-tap guard
  busy[id] = 1;
  let res; try { res = await completeTask(id); } finally { delete busy[id]; }
  if (!res) return;
  bus.refresh();
  toast(res.next ? 'Done · next one ' + dayLabel(res.next.due) : 'Done', 'Undo', async () => { await undoComplete(res); bus.refresh(); });
}

/* one delegated handler for rows anywhere */
export function bindTaskActions(root) {
  if (root._taskBound) return;      // #view persists across renders: bind once
  root._taskBound = true;
  root.addEventListener('click', e => {
    const d = e.target.closest('[data-done]'); if (d && root.contains(d)) { e.preventDefault(); const r = d.closest('.trow'); if (r && r.closest('#sheet')) r.classList.add('is-done'); completeWithUndo(d.dataset.done); return; }
    const o = e.target.closest('[data-open]'); if (o && root.contains(o)) { e.preventDefault(); editSheet(o.dataset.open); }
  });
}

/* ---------- capture ---------- */
function previewChips(p) {
  const c = [];
  c.push(LISTS[p.list]);
  if (p.due) c.push(dayLabel(p.due) + (p.time ? ' ' + timeLabel(p.time) : ''));
  if (p.recur) c.push(RECUR[p.recur.f]);
  if (p.pri) c.push('Today priority');
  p.tags.forEach(t => c.push('#' + t));
  return c.map(x => '<span class="chip">' + esc(x) + '</span>').join('');
}
export async function saveCapture(text) {
  const p = parseCapture(text);
  if (!p.title) return null;
  const t = await addTask({ title: p.title, list: p.list, due: p.due, time: p.time, tags: p.tags, recur: p.recur });
  let msg = 'Added' + (p.due ? ' · ' + dayLabel(p.due) : '');
  if (p.pri) {
    const r = await setPriority(t.id);
    if (r === 'full') { bus.refresh(); swapSheet(t.id); return t; }
    msg += ' · priority';
  }
  bus.refresh();
  toast(msg, 'Undo', async () => { await remove('tasks', t.id); bus.refresh(); });
  return t;
}
export function captureSheet(prefill) {
  openSheet('Quick capture', '<form id="capForm" autocomplete="off"><input class="field big" id="capIn" enterkeyhint="done" placeholder="Call home tmrw 7pm" value="' + esc(prefill || '') + '" autofocus aria-label="What do you need to remember?"><div class="chips" id="capPrev" aria-live="polite"></div>' +
    '<p class="hint">Try: <code>tmrw</code> <code>fri</code> <code>12 dec</code> <code>7pm</code> <code>@call</code> <code>@wait</code> <code>!</code> <code>#tag</code> <code>every week</code></p>' +
    '<div class="row2"><button class="btn" type="button" id="capMore">More detail</button><button class="btn primary" type="submit">Add</button></div></form>', sh => {
    const inp = $('#capIn', sh), prev = $('#capPrev', sh);
    const upd = () => { const p = parseCapture(inp.value); prev.innerHTML = p.title ? previewChips(p) : ''; };
    inp.addEventListener('input', upd); upd();
    $('#capForm', sh).onsubmit = async e => { e.preventDefault(); if (!parseCapture(inp.value).title) { inp.focus(); return; } const v = inp.value; closeSheet(); await saveCapture(v); };
    $('#capMore', sh).onclick = () => { const p = parseCapture(inp.value); closeSheet(); editSheet(null, p); };
  });
}

/* ---------- edit ---------- */
export async function editSheet(id, preset) {
  const t = id ? await get('tasks', id) : Object.assign({ title: '', note: '', list: 'task', due: '', time: '', cat: '', tags: [], recur: null }, preset || {});
  if (!t) { toast('That task no longer exists'); return; }
  const cats = await getSetting('cats', DEFAULT_CATS);
  const isPri = t.pri && t.priDate === today();
  const opt = (v, l, cur) => '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>';
  const html = '<form id="tForm" autocomplete="off">' +
    '<label class="lbl" for="tTitle">Task</label><input class="field" id="tTitle" required value="' + esc(t.title) + '"' + (id ? '' : ' autofocus') + '>' +
    '<div class="seg" role="group" aria-label="Type" id="tList">' + Object.keys(LISTS).map(k => '<button type="button" data-v="' + k + '" aria-pressed="' + (t.list === k) + '">' + LISTS[k] + '</button>').join('') + '</div>' +
    '<div class="grid2"><div><label class="lbl" for="tDue">Date</label><input class="field" type="date" id="tDue" value="' + esc(t.due) + '"></div>' +
    '<div><label class="lbl" for="tTime">Time</label><input class="field" type="time" id="tTime" value="' + esc(t.time) + '"></div></div>' +
    '<div class="grid2"><div><label class="lbl" for="tRec">Repeat</label><select class="field" id="tRec">' + opt('', 'Never', t.recur ? t.recur.f : '') + Object.keys(RECUR).map(k => opt(k, RECUR[k], t.recur ? t.recur.f : '')).join('') + '</select></div>' +
    '<div><label class="lbl" for="tCat">Category</label><select class="field" id="tCat">' + opt('', 'None', t.cat) + cats.map(c => opt(c, c, t.cat)).join('') + '</select></div></div>' +
    '<label class="lbl" for="tTags">Tags</label><input class="field" id="tTags" placeholder="e.g. leave, boat" value="' + esc((t.tags || []).join(', ')) + '">' +
    '<label class="lbl" for="tNote">Note</label><textarea class="field" id="tNote" rows="3">' + esc(t.note) + '</textarea>' +
    (id && t.status === 'open' ? '<div class="lbl">Snooze</div><div class="row3"><button class="btn sm" type="button" data-sn="later">Later today</button><button class="btn sm" type="button" data-sn="tomorrow">Tomorrow</button><button class="btn sm" type="button" data-sn="week">Next week</button></div>' +
      '<div class="row2"><button class="btn sm" type="button" id="tPri">' + icon('star', 16) + (isPri ? 'Remove priority' : 'Today priority') + '</button>' +
      '<button class="btn sm" type="button" id="tIcs"' + (t.due ? '' : ' disabled') + '>' + icon('cal', 16) + 'Add to Calendar</button></div>' : '') +
    '<div class="row2 stick">' + (id ? '<button class="btn danger" type="button" id="tDel">' + icon('trash', 18) + 'Delete</button>' : '<button class="btn" type="button" data-cancel>Cancel</button>') + '<button class="btn primary" type="submit">Save</button></div>' +
    '</form>';
  openSheet(id ? 'Edit task' : 'New task', html, sh => {
    let list = t.list;
    $$('#tList button', sh).forEach(b => b.onclick = () => { list = b.dataset.v; $$('#tList button', sh).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    const read = () => {
      const rec = $('#tRec', sh).value;
      return {
        title: $('#tTitle', sh).value.trim(), list, due: $('#tDue', sh).value, time: $('#tTime', sh).value,
        recur: rec ? { f: rec, n: 1 } : null, cat: $('#tCat', sh).value, note: $('#tNote', sh).value.trim(),
        tags: $('#tTags', sh).value.split(/[,\s]+/).map(s => s.replace(/^#/, '').toLowerCase()).filter(Boolean)
      };
    };
    $('#tForm', sh).onsubmit = async e => {
      e.preventDefault(); const v = read(); if (!v.title) return;
      if (v.recur && !v.due) v.due = today();
      if (id) await updateTask(id, v); else await addTask(v);
      closeSheet(); bus.refresh(); toast(id ? 'Saved' : 'Added');
    };
    const c = sh.querySelector('[data-cancel]'); if (c) c.onclick = closeSheet;
    $$('[data-sn]', sh).forEach(b => b.onclick = async () => {
      const before = await get('tasks', id);
      await snooze(id, b.dataset.sn); closeSheet(); bus.refresh();
      const after = await get('tasks', id);
      toast('Snoozed to ' + dayLabel(after.due) + (after.time && b.dataset.sn === 'later' ? ' ' + timeLabel(after.time) : ''), 'Undo', async () => { await patch('tasks', id, { due: before.due, time: before.time, pri: before.pri, priDate: before.priDate, snoozes: before.snoozes || 0 }); bus.refresh(); });
    });
    const pb = $('#tPri', sh);
    if (pb) pb.onclick = async () => { closeSheet(); if (isPri) { await clearPriority(id); bus.refresh(); toast('Priority removed'); } else prioritize(id); };
    const ib = $('#tIcs', sh);
    if (ib) ib.onclick = () => { const v = Object.assign({}, t, read()); saveFile('task.ics', taskIcs(v), 'text/calendar'); };
    const del = $('#tDel', sh);
    if (del) del.onclick = async () => {
      if (!(await confirmBox('Delete this task?', t.title, 'Delete', true))) return;
      await remove('tasks', id); closeSheet(); bus.refresh();
      toast('Deleted', 'Undo', async () => { await patch('tasks', id, { del: 0 }); bus.refresh(); });
    };
  });
}

/* ---------- priorities ---------- */
export async function prioritize(id) {
  const r = await setPriority(id);
  if (r === 'full') return swapSheet(id);
  bus.refresh(); if (r === 'ok') toast('Set as today priority');
}
export async function swapSheet(id) {
  const cur = await priorities();
  openSheet('Swap a priority', '<p class="muted">You already have 3 for today. Pick one to swap out.</p>' + cur.map(p => '<button class="pick row" type="button" data-swap="' + p.id + '"><span class="pri">' + p.pri + '</span><b>' + esc(p.title) + '</b></button>').join(''), sh => {
    $$('[data-swap]', sh).forEach(b => b.onclick = async () => { await setPriority(id, b.dataset.swap); closeSheet(); bus.refresh(); toast('Priority swapped'); });
  });
}
export async function pickPrioritySheet() {
  const b = buckets(await openTasks());
  const cur = await priorities();
  const seen = {}; const list = [];
  b.overdue.concat(b.today, b.week, b.anytime, b.calls, b.wait).forEach(t => { if (!seen[t.id] && !cur.some(c => c.id === t.id)) { seen[t.id] = 1; list.push(t); } });
  openSheet('Pick a priority', (list.length ? list.slice(0, 25).map(t => '<button class="pick" type="button" data-p="' + t.id + '"><b>' + esc(t.title) + '</b><small>' + metaLine(t) + '</small></button>').join('') : '<p class="empty">No open tasks yet. Capture one first.</p>') +
    '<button class="btn wide" type="button" id="ppNew">' + icon('plus', 18) + 'New task as priority</button>', sh => {
    $$('[data-p]', sh).forEach(x => x.onclick = () => { closeSheet(); prioritize(x.dataset.p); });
    $('#ppNew', sh).onclick = () => { closeSheet(); captureSheet('! '); };
  });
}

/* ---------- end-of-day review ---------- */
export async function reviewSheet() {
  const b = buckets(await openTasks());
  const list = b.overdue.concat(b.today);
  const row = t => '<div class="rv" data-id="' + t.id + '"><b>' + esc(t.title) + '</b><small>' + metaLine(t) + '</small><div class="row4">' +
    '<button class="btn sm" type="button" data-rv="done">Done</button><button class="btn sm" type="button" data-rv="tomorrow">Tomorrow</button><button class="btn sm" type="button" data-rv="week">Next week</button><button class="btn sm ghost-red" type="button" data-rv="drop">Drop</button></div></div>';
  openSheet('End-of-day review', (list.length ? '<p class="muted">' + list.length + ' still open. Decide each one so tomorrow starts clean.</p>' + list.map(row).join('') : '<p class="empty">Nothing left open for today. Good day.</p>') +
    '<button class="btn primary wide" type="button" id="rvDone">Finish review</button>', sh => {
    sh.addEventListener('click', async e => {
      const btn = e.target.closest('[data-rv]'); if (!btn) return;
      const box = btn.closest('.rv'), id = box.dataset.id, a = btn.dataset.rv;
      if (a === 'done') await completeTask(id);
      else if (a === 'drop') await remove('tasks', id);
      else await snooze(id, a);
      box.classList.add('gone'); box.innerHTML = '<small>' + (a === 'done' ? 'Done' : a === 'drop' ? 'Dropped' : 'Moved to ' + dayLabel(a === 'tomorrow' ? addDays(today(), 1) : addDays(today(), 7))) + '</small>';
      bus.refresh();
    });
    $('#rvDone', sh).onclick = async () => { await setSetting('lastReview', today()); closeSheet(); bus.refresh(); };
  });
}
