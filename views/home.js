/* Home: two swipe pages. Page 1 = dashboard tiles (Check list, Documents, Today, Coming up, Wallet).
   Page 2 = Apps (big module tiles + backup). Tiles are read-only; tapping opens the module. */
import { esc, icon, longDate, dayLabel, timeLabel, today, daysBetween, $, $$ } from '../js/util.js';
import { all } from '../js/db.js';
import { buckets } from '../js/tasks.js';
import { taskRow, bindTaskActions } from './taskui.js';
import { getCallHome, openWindow, lastCalled, markCalled } from '../js/callhome.js';
import { buildBackup, backupName, markBackedUp, lastBackup } from '../js/backup.js';
import { toast, openSheet, closeSheet, saveFile } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { kindLabel, statusOf } from '../js/vault.js';
import { nextTrip, countdown } from './travel.js';
import { upcomingDates } from './family.js';
import { openCount } from './lists.js';
import { walletSummary, money, rs } from '../js/wallet.js';
import { quarterOf } from './notes.js';

const dots = n => '<div class="dots-nav" aria-hidden="true"><i class="' + (n === 0 ? 'on' : '') + '"></i><i class="' + (n === 1 ? 'on' : '') + '"></i></div>';
const short = s => { const d = daysBetween(today(), s); return d === 0 ? 'today' : d === 1 ? 'tomorrow' : d < 7 ? dayLabel(s).split(' ')[0] : dayLabel(s); };

async function dashboard(b) {
  /* check list: chosen list, else the shopping list with most open items */
  const lists = (await all('lists')).filter(l => l.kind !== 'template');
  const pick = lists.filter(l => l.kind === 'shop').concat(lists).sort((a, x) => openCount(x) - openCount(a))[0];
  const items = pick ? (pick.items || []).filter(i => !i.done).sort((a, x) => x.pri - a.pri) : [];
  let h = '<a class="cl" href="' + (pick ? '#/lists/' + pick.id : '#/lists') + '" aria-label="Check list"><span class="wm" aria-hidden="true">BS</span><h1>Check list</h1>' +
    '<p class="sub">' + (pick ? esc(pick.name) + ' · ' + items.length + ' to get' : 'No lists yet') + '</p><ul>' +
    (items.length ? items.slice(0, 7).map(i => '<li' + (i.pri ? ' class="imp"' : '') + '>' + esc(i.t) + (i.qty ? ' × ' + esc(i.qty) : '') + '</li>').join('') : '<li>All ticked off</li>') + '</ul></a>';

  /* documents */
  const docs = (await all('vault')).filter(r => !r.archived).sort((a, x) => (a.expiry || '9') < (x.expiry || '9') ? -1 : 1).slice(0, 3);
  const docLine = r => { if (!r.expiry) return kindLabel(r.kind) + ' · saved'; const d = daysBetween(today(), r.expiry); return kindLabel(r.kind) + ' · ' + (d < 0 ? 'expired' : statusOf(r).key === 'valid' ? 'OK' : d + 'd'); };
  const docsH = '<a class="docs" href="#/vault"><b>Documents</b>' + (docs.length ? docs.map(r => '<span>' + esc(docLine(r)) + '</span>').join('') : '<span>Add your passport</span>') + '</a>';

  /* today note */
  const doneToday = b.done.filter(t => t.doneAt && new Date(t.doneAt).toDateString() === new Date().toDateString());
  const open = b.overdue.concat(b.today), lines = open.map(t => '<span class="ln">' + esc(t.title) + (t.time ? ' · ' + esc(timeLabel(t.time)) : '') + '</span>').concat(doneToday.map(t => '<span class="ln done">' + esc(t.title) + '</span>'));
  while (lines.length < 6) lines.push('<span class="ln"></span>');
  const note = '<a class="note" href="#/tasks/today"><b>Today</b><span class="lines">' + lines.slice(0, 6).join('') + '</span><span class="pill-d">' + (open.length ? open.length + ' left today' : 'All done today') + '</span></a>';

  /* coming up: call-home window, next task, trip or date — whichever is first */
  const ch = await getCallHome(), win = openWindow(ch), called = (await lastCalled()) === today();
  let soon = null;
  if (win && !called) soon = { label: ch.label + ' · until ' + timeLabel(win.to), href: '#', call: true };
  else {
    const c = [];
    const t = b.upcoming[0]; if (t) c.push({ d: t.due, label: t.title + ' · ' + short(t.due), href: '#/tasks/upcoming' });
    const tr = await nextTrip(); if (tr && tr.depart >= today()) c.push({ d: tr.depart, label: tr.title + ' · ' + countdown(tr), href: '#/travel/' + tr.id });
    const dt = (await upcomingDates(60))[0]; if (dt) c.push({ d: dt.next, label: dt.label + ' · ' + short(dt.next), href: dt.href });
    soon = c.sort((a, x) => a.d < x.d ? -1 : 1)[0] || null;
  }
  const soonH = '<a class="pill-o" href="' + (soon ? soon.href : '#/tasks/upcoming') + '"' + (soon && soon.call ? ' data-call' : '') + '><small>Coming up</small><b>' + esc(soon ? soon.label : 'Nothing scheduled') + '</b></a>';

  /* wallet */
  const w = await walletSummary();
  const wl = (v, s) => '<div class="w"><span><b>' + v + '</b><small>' + esc(s) + '</small></span></div>';
  const walletH = '<a class="wallet" href="#/wallet"><h2>Wallet</h2>' + (w.any
    ? (w.received ? wl(money(w.usdBal, 'USD'), 'USD left · ' + w.name) + wl(money(w.mvrBal, 'MVR'), 'MVR left') : wl(w.name.replace(' salary', ''), 'salary not in yet')) + wl(rs(w.remLkr), 'sent home') + (w.loans ? wl(w.loans + ' loan' + (w.loans === 1 ? '' : 's'), 'open') : '')
    : wl('Set up', 'add your salary')) + '</a>';

  return '<div class="dash">' + h + '<div class="cols"><div class="colL">' + note + soonH + '</div><div class="colR">' + docsH + walletH + '</div></div></div>';
}

async function appsPage(b) {
  const lists = await all('lists'), vault = await all('vault'), notes = await all('notes'), goals = await all('goals');
  const toGet = lists.filter(l => l.kind === 'shop').reduce((s, l) => s + openCount(l), 0);
  const expiring = vault.filter(r => ['expiring', 'expired'].indexOf(statusOf(r).key) >= 0).length;
  const trip = await nextTrip(), dt = (await upcomingDates(30))[0], w = await walletSummary();
  const main = goals.filter(g => g.quarter === quarterOf(today()) && g.main)[0];
  const tile = (href, ic, name, line, light) => '<a class="app-t' + (light ? ' light' : '') + '" href="' + href + '"><span class="ai">' + icon(ic, 26) + '</span><span><b>' + name + '</b><small>' + esc(line) + '</small></span></a>';
  const lb = await lastBackup(), ago = lb ? daysBetween(lb, today()) : null;
  return '<header class="top"><span class="disc ghost"></span><div class="top-t"><b>Apps</b>' + dots(1) + '</div><a class="disc" href="#/search" aria-label="Search">' + icon('search', 22) + '</a></header>' +
    '<div class="apps">' +
    tile('#/tasks/today', 'tasks', 'Tasks', (b.overdue.length + b.today.length) + ' left today', true) +
    tile('#/wallet', 'wallet', 'Wallet', w.any ? w.name + (w.received ? ' · in' : ' · not in yet') : 'Add your salary') +
    tile('#/vault', 'lock', 'Vault', vault.length ? (expiring ? expiring + ' need attention' : vault.length + ' documents') : 'Passport, permit, visa') +
    tile('#/lists', 'bag', 'Lists', toGet + ' to get') +
    tile('#/travel', 'plane', 'Travel', trip ? trip.title + ' ' + countdown(trip) : 'No trip planned') +
    tile('#/family', 'people', 'Family', dt ? dt.label.split(' ·')[0] + ' ' + (dt.in === 0 ? 'today' : 'in ' + dt.in + 'd') : 'Birthdays, keep in touch') +
    tile('#/notes', 'note', 'Notes', notes.length + ' notes') +
    tile('#/goals', 'target', 'Goals', main ? (main.progress || 0) + '% · ' + main.title : 'Set this quarter') +
    '</div>' +
    '<section class="card"><h2>' + icon('shield', 16) + 'Backup</h2><p class="muted">' + (ago === null ? 'No backup yet.' : ago === 0 ? 'Backed up today.' : 'Last backup ' + ago + ' day' + (ago === 1 ? '' : 's') + ' ago.') + ' Deleting the app icon deletes your data, so save one every week.</p>' +
    '<button class="btn primary wide" type="button" id="hBackup">' + icon('up', 18) + 'Save backup file</button></section>' +
    '<a class="pick row card-link" href="#/more"><span class="sicon">' + icon('gear', 20) + '</span><span><b>Settings</b><small>Restore, Call Home, categories, install, privacy</small></span>' + icon('chev', 18) + '</a>';
}

/* page: 0 = dashboard, 1 = apps */
export async function renderHome(root, page) {
  const b = buckets(await all('tasks'));
  root.innerHTML = '<div class="pager" id="pager"><section class="pg" aria-label="Dashboard">' +
    '<header class="top"><button class="disc" type="button" id="bell" aria-label="Alerts">' + icon('bell', 22) + (b.overdue.length ? '<i class="ping"></i>' : '') + '</button>' +
    '<div class="top-t"><b>' + esc(longDate()) + '</b>' + dots(0) + '</div><a class="disc" href="#/search" aria-label="Search">' + icon('search', 22) + '</a></header>' +
    await dashboard(b) + '</section><section class="pg" aria-label="Apps">' + await appsPage(b) + '</section></div>';
  const pager = $('#pager', root);
  const go = (p, smooth) => { const x = p * pager.clientWidth; if (smooth && pager.scrollTo) pager.scrollTo({ left: x, behavior: 'smooth' }); else pager.scrollLeft = x; };
  go(page || 0, false);
  let st = null;
  pager.addEventListener('scroll', () => {
    clearTimeout(st);
    st = setTimeout(() => {
      const p = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
      const want = p ? '#/apps' : '#/home';
      if (location.hash !== want) { history.replaceState(null, '', want); if (window.__navMark) window.__navMark(p ? 'apps' : 'home'); }
    }, 120);
  }, { passive: true });
  root.__pagerGo = go;
  $('#bell', root).onclick = () => alertsSheet(b);
  const call = root.querySelector('[data-call]');
  if (call) call.onclick = e => { e.preventDefault(); openSheet('Call home', '<p class="muted">Your call window is open now.</p><button class="btn primary wide" type="button" id="cDone">I called</button>', sh => { $('#cDone', sh).onclick = async () => { await markCalled(); closeSheet(); toast('Logged'); bus.refresh(); }; }); };
  $('#hBackup', root).onclick = async () => { try { if (await saveFile(backupName(), await buildBackup())) { await markBackedUp(); toast('Backup saved'); bus.refresh(); } } catch (e) { toast('Backup failed. Try again.'); } };
}

function alertsSheet(b) {
  const items = b.overdue.concat(b.today);
  openSheet('Alerts', (items.length ? '<p class="muted">Overdue and due today.</p>' + items.map(taskRow).join('') : '<p class="empty">No alerts. Nothing overdue.</p>') +
    '<p class="hint">iPhone web apps cannot send notifications. For a real alert, open a task and tap <b>Add to Calendar</b>.</p>', sh => bindTaskActions(sh));
}
