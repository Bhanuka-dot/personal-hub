/* Brief: the assistant screen. Collects every module, asks js/assist.js what matters today, and lets you act.
   #/brief = full brief with nudges · Home page 1 shows briefCard() at the top. Nothing here stores data except
   dismissed nudges (settings 'assistDismiss', for today only) and tasks created by "Chase". */
import { esc, icon, today, $, $$ } from '../js/util.js';
import { all, get, getSetting, setSetting, remove, patch } from '../js/db.js';
import { brief, briefText } from '../js/assist.js';
import { setPriority, snooze, upsertTaskFromSource } from '../js/tasks.js';
import { kindLabel, statusOf } from '../js/vault.js';
import { getCallHome, openWindow, lastCalled, markCalled } from '../js/callhome.js';
import { buildBackup, backupName, markBackedUp, lastBackup } from '../js/backup.js';
import * as W from '../js/wallet.js';
import { daysSinceCheck } from '../js/advice.js';
import { upcomingDates, dueContacts } from './family.js';
import { nextTrip } from './travel.js';
import { mainList, openCount } from './lists.js';
import { taskRow, bindTaskActions, completeWithUndo, prioritize } from './taskui.js';
import { toast, saveFile, copyText } from '../js/ui.js';
import { bus } from '../js/bus.js';

const DKEY = 'assistDismiss';
async function dismissed() { const d = await getSetting(DKEY, null); return d && d.date === today() ? d.keys || {} : {}; }
async function dismiss(key) { const keys = await dismissed(); keys[key] = 1; await setSetting(DKEY, { date: today(), keys }); }

/* everything the assistant looks at, as plain data */
export async function gather() {
  const t = today();
  const [tasks, checkins, vault, people, goals, notes] = await Promise.all(['tasks', 'checkins', 'vault', 'people', 'goals', 'notes'].map(all));
  if (!W.S.loaded) await W.loadWallet();
  const ws = await W.walletSummary();
  let advice = []; try { advice = W.walletAdvice(); } catch (e) { console.error(e); }
  const trip = await nextTrip();
  let tripD = null;
  if (trip) { const pack = trip.packingId ? await get('lists', trip.packingId) : null; tripD = { id: trip.id, title: trip.title, depart: trip.depart, ret: trip.ret, packLeft: pack ? openCount(pack) : 0 }; }
  const main = await mainList(), open = (main.items || []).filter(i => !i.done).sort((a, b) => (b.pri || 0) - (a.pri || 0));
  const ch = await getCallHome(), win = openWindow(ch), callNow = !!win && (await lastCalled()) !== t;
  return {
    tasks, checkins, people, goals, notes,
    docs: vault.filter(r => !r.archived).map(r => ({ id: r.id, kind: kindLabel(r.kind), st: statusOf(r), renewing: !!r.renewing })),
    dates: await upcomingDates(14), contacts: await dueContacts(), trip: tripD,
    listOpen: open.length, listTop: open.slice(0, 3).map(i => i.t),
    wallet: Object.assign({}, ws, { line: ws.received ? W.money(ws.usdBal, 'USD') + ' · ' + W.money(ws.mvrBal, 'MVR') + ' left' : 'Mark it received when it arrives' }),
    advice, acctDays: daysSinceCheck(W.accountsOpen(), today()), callHome: callNow ? ch.label : '', lastBackup: await lastBackup(), dismissed: await dismissed()
  };
}

const TONE = { bad: 'late', warn: 'warn', info: '', ok: 'ok' };
const ACT = { done: 'Done', drop: 'Drop', tomorrow: 'Tomorrow', chase: 'Chase', open: 'Open', backup: 'Back up' };

/* ---------- Home card ---------- */
export async function briefCard() {
  const b = brief(await gather(), today());
  const three = b.top.length ? b.top : b.suggested;
  return '<a class="brief-card" href="#/brief"><div class="bc-h"><b>Brief</b>' + (b.nudges.length ? '<span class="bc-n">' + b.nudges.length + ' to look at</span>' : '') + '</div>' +
    '<ul>' + b.lines.slice(0, 4).map(l => '<li class="' + (TONE[l.tone] || l.tone || '') + '">' + esc(l.text) + '</li>').join('') + '</ul>' +
    (three.length ? '<div class="bc-3"><small>' + (b.top.length ? 'Your top 3' : 'Suggested top 3') + '</small>' + three.map((x, i) => '<span>' + (i + 1) + '. ' + esc(x.title) + '</span>').join('') + '</div>' : '') + '</a>';
}

/* ---------- full screen ---------- */
export async function renderBrief(root) {
  const d = await gather(), b = brief(d, today()), byId = {};
  d.tasks.forEach(x => { byId[x.id] = x; });
  let h = '<header class="top"><a class="disc" href="#/home" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b>Brief</b></div><button class="disc" type="button" id="bShare" aria-label="Share brief">' + icon('send', 20) + '</button></header>';

  /* top 3 */
  h += '<section class="card"><h2>' + icon('star', 16) + 'Top 3 today</h2>';
  if (b.top.length) h += b.top.map(taskRow).join('');
  if (b.suggested.length) h += (b.top.length ? '<p class="muted">Suggested to fill the rest:</p>' : '<p class="muted">Suggested from what is late, moved most and due today:</p>') + b.suggested.map(x => '<div class="sug"><span>' + esc(x.title) + '</span><button class="btn sm" type="button" data-pick="' + x.id + '">Pick</button></div>').join('') +
    '<button class="btn primary wide" type="button" id="bPick3">' + icon('star', 18) + (b.top.length ? 'Add these' : 'Pick these ' + b.suggested.length) + '</button>';
  if (!b.top.length && !b.suggested.length) h += '<p class="empty">Nothing pressing. Pick one thing that moves a goal.</p>';
  h += '</section>';

  /* nudges */
  if (b.nudges.length) h += '<section class="card"><h2>' + icon('bulb', 16) + 'Worth a look <span class="cnt">' + b.nudges.length + '</span></h2>' + b.nudges.map(n =>
    '<div class="nudge ' + (TONE[n.tone] || '') + '" data-key="' + esc(n.key) + '"><div class="nt"><b>' + esc(n.text) + '</b><small>' + esc(n.sub) + '</small></div><div class="na">' +
    n.acts.map(a => '<button class="btn sm' + (a === n.acts[0] ? ' primary' : '') + '" type="button" data-act="' + a + '"' + (n.taskId ? ' data-task="' + n.taskId + '"' : '') + (n.href ? ' data-href="' + esc(n.href) + '"' : '') + '>' + ACT[a] + '</button>').join('') +
    '<button class="btn sm ghost" type="button" data-act="dismiss" aria-label="Hide for today">Later</button></div></div>').join('') + '</section>';

  /* sections */
  b.sections.forEach(s => {
    h += '<section class="card"><h2 class="' + (TONE[s.tone] || '') + '">' + esc(s.title) + '</h2>' + s.items.map(i => {
      if (i.taskId && byId[i.taskId]) return taskRow(byId[i.taskId]);
      if (i.act === 'called') return '<div class="sug"><span><b>' + esc(i.text) + '</b><small>' + esc(i.sub) + '</small></span><button class="btn sm primary" type="button" id="bCalled">Called</button></div>';
      return '<a class="pick row" href="' + esc(i.href || '#/brief') + '"><span><b class="' + (TONE[i.tone] || '') + '">' + esc(i.text) + '</b>' + (i.sub ? '<small>' + esc(i.sub) + '</small>' : '') + '</span>' + icon('chev', 18) + '</a>';
    }).join('') + '</section>';
  });
  if (!b.sections.length) h += '<section class="card"><p class="empty">All clear. Use + to tell me anything: a task, money spent, a list line or a note.</p></section>';
  h += '<div class="row2"><button class="btn" type="button" id="bCopy">' + icon('copy', 18) + 'Copy for Notion</button><button class="btn" type="button" id="bShare2">' + icon('send', 18) + 'Share as text</button></div>';
  root.innerHTML = h;

  bindTaskActions(root);
  const share = async () => { const txt = briefText(b); if (navigator.share) { try { await navigator.share({ text: txt }); return; } catch (e) { if (e && e.name === 'AbortError') return; } } await copyText(txt); toast('Brief copied'); };
  $('#bShare', root).onclick = share; $('#bShare2', root).onclick = share;
  $('#bCopy', root).onclick = async () => { await copyText(briefText(b, true)); toast('Copied · paste under today in Notion'); };
  const p3 = $('#bPick3', root);
  if (p3) p3.onclick = async () => { let n = 0; for (const x of b.suggested) { if ((await setPriority(x.id)) === 'ok') n++; } bus.refresh(); toast(n ? n + ' set as today priority' : 'Already 3 set'); };
  $$('[data-pick]', root).forEach(x => x.onclick = () => prioritize(x.dataset.pick));
  const cd = $('#bCalled', root); if (cd) cd.onclick = async () => { await markCalled(); toast('Logged'); bus.refresh(); };
  root.querySelectorAll('.nudge').forEach(box => box.addEventListener('click', async e => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const a = btn.dataset.act, id = btn.dataset.task, key = box.dataset.key;
    if (a === 'open') { location.hash = btn.dataset.href; return; }
    if (a === 'dismiss') { await dismiss(key); box.remove(); return; }
    if (a === 'backup') { try { if (await saveFile(backupName(), await buildBackup())) { await markBackedUp(); toast('Backup saved'); bus.refresh(); } } catch (er) { toast('Backup failed. Try again.'); } return; }
    if (a === 'done') { await completeWithUndo(id); return; }
    if (a === 'tomorrow') { const before = await get('tasks', id); await snooze(id, 'tomorrow'); bus.refresh(); toast('Moved to tomorrow', 'Undo', async () => { await patch('tasks', id, { due: before.due, snoozes: before.snoozes || 0 }); bus.refresh(); }); return; }
    if (a === 'drop') { await remove('tasks', id); bus.refresh(); toast('Dropped', 'Undo', async () => { await patch('tasks', id, { del: 0 }); bus.refresh(); }); return; }
    if (a === 'chase') {
      const w = await get('tasks', id); if (!w) return;
      const c = await upsertTaskFromSource('assist', 'chase:' + id + ':' + today(), { title: 'Chase: ' + w.title.replace(/^(waiting (on|for)|wait on)\s+/i, ''), list: 'call', due: today(), cat: w.cat || '', tags: w.tags || [] }, { update: false });
      await dismiss(key); bus.refresh();
      toast('Added to Calls for today', 'Undo', async () => { await remove('tasks', c.id); bus.refresh(); });
    }
  }));
}
