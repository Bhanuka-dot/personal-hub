/* Home / Daily Command. Layout follows the reference: hero card, two stat tiles, then practical lists. */
import { esc, icon, longDate, dayLabel, timeLabel, today, daysBetween, $, $$ } from '../js/util.js';
import { all, get, put } from '../js/db.js';
import { buckets, priorities } from '../js/tasks.js';
import { taskRow, emptyRow, bindTaskActions, saveCapture, pickPrioritySheet, reviewSheet, completeWithUndo, editSheet, metaLine } from './taskui.js';
import { getCallHome, openWindow, lastCalled, markCalled } from '../js/callhome.js';
import { lastBackup } from '../js/backup.js';
import { getSetting } from '../js/db.js';
import { toast, openSheet, closeSheet } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { expiryAlerts, KINDS } from '../js/vault.js';
import { nextTrip, countdown } from './travel.js';
import { upcomingDates, dueContacts, markContacted } from './family.js';

function docHero(a) {
  return '<a class="hero" href="#/vault/' + a.id + '"><p class="eyebrow">Document · ' + (a.days < 0 ? 'expired' : 'expires soon') + '</p><h1>' + esc(a.text) + '</h1>' +
    '<span class="disc hero-done" aria-hidden="true">' + icon((KINDS[a.kind] || KINDS.other).icon, 22) + '</span>' +
    '<div class="chips"><span class="chip light">' + icon('cal', 14) + esc(dayLabel(a.expiry)) + '</span>' + (a.renewing ? '<span class="chip">Renewal in progress</span>' : '<span class="chip">Open vault</span>') + '</div></a>';
}
function docCard(alerts) {
  if (!alerts.length) return '';
  return '<section class="card"><h2>Documents<a class="more" href="#/vault">Vault</a></h2>' + alerts.map(a =>
    '<a class="vrow" href="#/vault/' + a.id + '"><span class="sicon">' + icon((KINDS[a.kind] || KINDS.other).icon, 20) + '</span><span class="vt"><b>' + esc(a.text) + '</b><small>' + esc(dayLabel(a.expiry)) + (a.renewing ? ' · renewing' : '') + '</small></span>' +
    '<span class="st st-' + (a.days < 0 ? 'expired' : 'expiring') + '">' + (a.days < 0 ? 'Expired' : a.days + 'd') + '</span></a>').join('') + '</section>';
}
function hero(b, pris, alerts) {
  let t = null, eyebrow = '';
  const urgent = alerts.filter(a => a.days <= 7 && !a.renewing)[0];
  if (b.overdue.length) { t = b.overdue[0]; eyebrow = 'Overdue · ' + Math.abs(daysBetween(today(), t.due)) + 'd late'; }
  else if (urgent) return docHero(urgent);
  else if (pris.length) { t = pris[0]; eyebrow = 'Priority 1 today'; }
  else if (b.today.length) { t = b.today[0]; eyebrow = 'Next today'; }
  if (!t) {
    const next = b.upcoming[0];
    return '<section class="hero"><p class="eyebrow">' + esc(longDate()) + '</p><h1>All clear today</h1>' +
      '<div class="chips">' + (next ? '<span class="chip light">Next: ' + esc(next.title) + ' · ' + esc(dayLabel(next.due)) + '</span>' : '<span class="chip light">Nothing scheduled</span>') + '</div></section>';
  }
  const more = b.overdue.length + b.today.length - 1;
  return '<section class="hero" data-open="' + t.id + '" role="button" tabindex="0"><p class="eyebrow">' + esc(eyebrow) + '</p><h1>' + esc(t.title) + '</h1>' +
    '<button class="disc hero-done" type="button" data-done="' + t.id + '" aria-label="Complete ' + esc(t.title) + '">' + icon('check', 22) + '</button>' +
    '<div class="chips">' + (t.due ? '<span class="chip light">' + icon('clock', 14) + esc(dayLabel(t.due)) + (t.time ? ' ' + esc(timeLabel(t.time)) : '') + '</span>' : '') +
    (more > 0 ? '<span class="chip">' + more + ' more due</span>' : '') + '</div></section>';
}

function stats(b) {
  const doneToday = b.done.filter(t => t.doneAt && new Date(t.doneAt).toDateString() === new Date().toDateString()).length;
  const left = b.overdue.length + b.today.length, total = left + doneToday;
  const pct = total ? Math.round(doneToday / total * 100) : 0;
  const waitOld = b.wait.filter(t => (Date.now() - t.cr) > 7 * 864e5).length;
  return '<div class="stats">' +
    '<a class="stat light" href="#/tasks/today"><span class="sicon">' + icon('tasks', 20) + '</span><span class="slbl">Today<br>left</span><b>' + left + '</b><span class="sunit">' + (total ? doneToday + ' of ' + total + ' done' : 'nothing due') + '</span><span class="bar"><i style="width:' + pct + '%"></i></span></a>' +
    '<a class="stat" href="#/tasks/wait"><span class="sicon">' + icon('hourglass', 20) + '</span><span class="slbl">Waiting<br>on</span><b>' + b.wait.length + '</b><span class="sunit">' + (waitOld ? waitOld + ' over a week' : b.calls.length + (b.calls.length === 1 ? ' call open' : ' calls open')) + '</span><span class="bar"><i style="width:' + Math.min(100, b.wait.length * 10) + '%"></i></span></a>' +
    '</div>';
}

function priCard(pris) {
  const slots = [1, 2, 3].map(n => {
    const p = pris.find(x => x.pri === n);
    return p ? taskRow(p) : '<button class="slot" type="button" data-pickpri><span class="pri off">' + n + '</span>Pick a priority</button>';
  }).join('');
  return '<section class="card"><h2>Today’s 3</h2>' + slots + '</section>';
}

function listCard(title, href, items, empty, max) {
  return '<section class="card"><h2>' + esc(title) + (items.length > max ? '<a class="more" href="' + href + '">All ' + items.length + '</a>' : '') + '</h2>' +
    (items.length ? items.slice(0, max).map(taskRow).join('') : emptyRow(empty)) + '</section>';
}

async function checkinCard() {
  const c = await get('checkins', today());
  const e = c ? c.energy : 0;
  return '<section class="card"><h2>Daily check-in' + (c && c.note ? '<button class="more" type="button" data-ci-note>Edit note</button>' : '') + '</h2>' +
    '<p class="muted">Energy today</p><div class="energy" role="group" aria-label="Energy 1 to 5">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-energy="' + n + '" aria-pressed="' + (e === n) + '">' + n + '</button>').join('') + '</div>' +
    (c && c.note ? '<p class="ci-note">' + esc(c.note) + '</p>' : '<button class="btn sm wide" type="button" data-ci-note>Add a short note</button>') + '</section>';
}

export async function renderHome(root) {
  const tasks = await all('tasks');
  const b = buckets(tasks);
  const pris = await priorities();
  const ch = await getCallHome();
  const win = openWindow(ch), called = (await lastCalled()) === today();
  const lb = await lastBackup();
  const reviewed = (await getSetting('lastReview', '')) === today();
  const hour = new Date().getHours();

  let h = '<header class="top"><button class="disc" type="button" id="bell" aria-label="Alerts">' + icon('bell', 22) + (b.overdue.length ? '<i class="ping"></i>' : '') + '</button>' +
    '<div class="top-t"><b>' + esc(longDate()) + '</b></div><a class="disc" href="#/search" aria-label="Search">' + icon('search', 22) + '</a></header>';

  h += '<form class="capture" id="homeCap" autocomplete="off"><input class="field" id="homeCapIn" placeholder="Capture… e.g. pay bill fri" aria-label="Quick capture" enterkeyhint="done"><button class="disc lime" type="submit" aria-label="Add">' + icon('plus', 22) + '</button></form>';

  if (win && !called) h += '<section class="strip"><span class="sicon">' + icon('phone', 20) + '</span><div><b>' + esc(ch.label) + '</b><small>Window open until ' + esc(timeLabel(win.to)) + '</small></div><button class="btn sm primary" type="button" id="called">Called</button></section>';
  if (!lb || daysBetween(lb, today()) >= 7) h += '<a class="strip warn" href="#/more/backup"><span class="sicon">' + icon('shield', 20) + '</span><div><b>Back up your data</b><small>' + (lb ? 'Last backup ' + daysBetween(lb, today()) + ' days ago' : 'No backup yet') + '</small></div>' + icon('chev', 18) + '</a>';

  const alerts = await expiryAlerts();
  h += hero(b, pris, alerts) + stats(b);
  h += '<nav class="mods" aria-label="Modules">' + [['vault', 'lock', 'Vault'], ['lists', 'bag', 'Lists'], ['travel', 'plane', 'Travel'], ['family', 'people', 'Family'], ['notes', 'note', 'Notes']].map(m => '<a href="#/' + m[0] + '">' + icon(m[1], 18) + m[2] + '</a>').join('') + '</nav>';
  const trip = await nextTrip();
  if (trip) h += '<a class="strip" href="#/travel/' + trip.id + '"><span class="sicon">' + icon('plane', 20) + '</span><div><b>' + esc(trip.title) + ' · ' + esc(countdown(trip)) + '</b><small>' + esc([trip.dest, dayLabel(trip.depart)].filter(Boolean).join(' · ')) + '</small></div>' + icon('chev', 18) + '</a>';
  h += docCard(alerts) + priCard(pris);
  const dates = await upcomingDates(14), contacts = await dueContacts();
  if (dates.length) h += '<section class="card"><h2>Important dates · 14 days<a class="more" href="#/family">Family</a></h2>' + dates.map(e => '<a class="vrow" href="' + e.href + '"><span class="sicon">' + icon(e.kind === 'birthday' ? 'cake' : e.kind === 'anniversary' ? 'heart' : 'cal', 20) + '</span><span class="vt"><b>' + esc(e.label) + '</b><small>' + esc(dayLabel(e.next)) + (e.age ? ' · turns ' + e.age : '') + '</small></span><span class="st' + (e.in <= 3 ? ' st-expiring' : '') + '">' + (e.in === 0 ? 'Today' : e.in + 'd') + '</span></a>').join('') + '</section>';
  if (contacts.length) h += '<section class="card"><h2>Keep in touch</h2>' + contacts.slice(0, 3).map(p => '<div class="vrow"><span class="sicon">' + icon('phone', 20) + '</span><span class="vt"><b>' + esc(p.name) + '</b><small>' + (p.last ? 'Last ' + esc(dayLabel(p.last)) : 'Not logged yet') + '</small></span><button class="btn sm primary" type="button" data-touch="' + p.id + '">Done</button></div>').join('') + '</section>';
  if (hour >= 17 && !reviewed && (b.overdue.length + b.today.length)) h += '<button class="strip" type="button" id="review"><span class="sicon">' + icon('moon', 20) + '</span><div><b>End-of-day review</b><small>' + (b.overdue.length + b.today.length) + ' open for today</small></div>' + icon('chev', 18) + '</button>';
  h += listCard('Coming up · 7 days', '#/tasks/upcoming', b.week, 'Nothing in the next 7 days.', 5);
  if (b.calls.length) h += listCard('Calls', '#/tasks/calls', b.calls, '', 4);
  h += listCard('Waiting on', '#/tasks/wait', b.wait, 'Nobody owes you anything right now.', 4);
  h += await checkinCard();
  root.innerHTML = h;

  bindTaskActions(root);
  $('#homeCap', root).onsubmit = async e => { e.preventDefault(); const i = $('#homeCapIn', root); const v = i.value; if (!v.trim()) return; i.value = ''; const t = await saveCapture(v); if (!t) toast('Type something to capture'); };
  $$('[data-pickpri]', root).forEach(x => x.onclick = pickPrioritySheet);
  $$('[data-touch]', root).forEach(x => x.onclick = async () => { await markContacted(x.dataset.touch); toast('Logged'); bus.refresh(); });
  const rv = $('#review', root); if (rv) rv.onclick = reviewSheet;
  const cb = $('#called', root); if (cb) cb.onclick = async () => { await markCalled(); bus.refresh(); toast('Logged. Next window later.'); };
  const heroEl = $('.hero[data-open]', root); if (heroEl) heroEl.addEventListener('keydown', e => { if (e.key === 'Enter') editSheet(heroEl.dataset.open); });
  $('#bell', root).onclick = () => alertsSheet(b);
  $$('[data-energy]', root).forEach(x => x.onclick = async () => {
    const c = (await get('checkins', today())) || { id: today() };
    c.energy = +x.dataset.energy; await put('checkins', c); bus.refresh();
  });
  $$('[data-ci-note]', root).forEach(x => x.onclick = async () => {
    const c = (await get('checkins', today())) || { id: today() };
    openSheet('Check-in note', '<form id="ciF"><textarea class="field" id="ciN" rows="4" autofocus placeholder="How did today go?">' + esc(c.note || '') + '</textarea><button class="btn primary wide" type="submit">Save</button></form>', sh => {
      $('#ciF', sh).onsubmit = async e => { e.preventDefault(); c.note = $('#ciN', sh).value.trim(); await put('checkins', c); closeSheet(); bus.refresh(); };
    });
  });
}

function alertsSheet(b) {
  const items = b.overdue.concat(b.today);
  openSheet('Alerts', (items.length ? '<p class="muted">Overdue and due today.</p>' + items.map(taskRow).join('') : '<p class="empty">No alerts. Nothing overdue.</p>') +
    '<p class="hint">iPhone web apps cannot send notifications. For a real alert, open a task and tap <b>Add to Calendar</b>.</p>', sh => bindTaskActions(sh));
}
