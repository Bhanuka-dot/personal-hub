/* Tasks: Today · Upcoming · Anytime · Waiting · Calls · Done */
import { esc, icon, dayLabel, today } from '../js/util.js';
import { all, get, put } from '../js/db.js';
import { openSheet, closeSheet } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { buckets } from '../js/tasks.js';
import { taskRow, emptyRow, bindTaskActions, reviewSheet, captureSheet } from './taskui.js';

const TABS = [['today', 'Today'], ['upcoming', 'Upcoming'], ['anytime', 'Anytime'], ['wait', 'Waiting'], ['calls', 'Calls'], ['done', 'Done']];

function grouped(items) {
  let h = '', cur = null;
  items.forEach(t => { if (t.due !== cur) { cur = t.due; h += '<h3 class="day">' + esc(dayLabel(t.due)) + '</h3>'; } h += taskRow(t); });
  return h;
}

export async function renderTasks(root, tab) {
  tab = TABS.some(x => x[0] === tab) ? tab : 'today';
  const b = buckets(await all('tasks'));
  const count = { today: b.overdue.length + b.today.length, upcoming: b.upcoming.length, anytime: b.anytime.length, wait: b.wait.length, calls: b.calls.length, done: 0 };
  let h = '<header class="top"><div class="top-t left"><b class="title">Tasks</b></div></header>';
  const add = pre => '<button class="disc sm add-in" type="button" data-add="' + pre + '" aria-label="Add">' + icon('plus', 18) + '</button>';
  h += '<nav class="tabs-x" aria-label="Task lists">' + TABS.map(([k, l]) => '<a href="#/tasks/' + k + '"' + (k === tab ? ' aria-current="page"' : '') + '>' + l + (count[k] ? '<span>' + count[k] + '</span>' : '') + '</a>').join('') + '</nav>';
  let body = '';
  if (tab === 'today') {
    if (b.overdue.length) body += '<section class="card"><h2 class="late">Overdue</h2>' + b.overdue.map(taskRow).join('') + '</section>';
    body += '<section class="card"><h2>Today' + add('today ') + '</h2>' + (b.today.length ? b.today.map(taskRow).join('') : emptyRow('Nothing due today.')) + '</section>';
    const c = await get('checkins', today()), e = c ? c.energy : 0;
    body += '<section class="card"><h2>Daily check-in</h2><p class="muted">Energy today</p><div class="energy" role="group" aria-label="Energy 1 to 5">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-energy="' + n + '" aria-pressed="' + (e === n) + '">' + n + '</button>').join('') + '</div>' +
      (c && c.note ? '<p class="ci-note">' + esc(c.note) + '</p>' : '') + '<button class="btn sm wide" type="button" data-ci-note>' + (c && c.note ? 'Edit note' : 'Add a short note') + '</button></section>';
    body += '<button class="btn wide" type="button" id="tReview">' + icon('moon', 18) + 'End-of-day review</button>';
  } else if (tab === 'upcoming') body = '<section class="card"><h2>Upcoming' + add('tmrw ') + '</h2>' + (b.upcoming.length ? grouped(b.upcoming) : emptyRow('No dated tasks ahead.')) + '</section>';
  else if (tab === 'anytime') body = '<section class="card"><h2>No date' + add('') + '</h2>' + (b.anytime.length ? b.anytime.map(taskRow).join('') : emptyRow('Tasks without a date land here.')) + '</section>';
  else if (tab === 'wait') body = '<section class="card"><h2>Waiting on' + add('@wait ') + '</h2>' + (b.wait.length ? b.wait.map(taskRow).join('') : emptyRow('Add with @wait, e.g. "waiting on cargo receipt @wait".')) + '</section>';
  else if (tab === 'calls') body = '<section class="card"><h2>Calls' + add('@call ') + '</h2>' + (b.calls.length ? b.calls.map(taskRow).join('') : emptyRow('Add with @call or start with "Call …".')) + '</section>';
  else body = '<section class="card"><h2>Done · last 50</h2>' + (b.done.length ? b.done.slice(0, 50).map(taskRow).join('') : emptyRow('Completed tasks show here.')) + '</section>';
  root.innerHTML = h + body;
  root.querySelectorAll('[data-energy]').forEach(x => x.onclick = async () => { const c = (await get('checkins', today())) || { id: today() }; c.energy = +x.dataset.energy; await put('checkins', c); bus.refresh(); });
  const cn = root.querySelector('[data-ci-note]');
  if (cn) cn.onclick = async () => {
    const c = (await get('checkins', today())) || { id: today() };
    openSheet('Check-in note', '<form id="ciF"><textarea class="field" id="ciN" rows="4" autofocus placeholder="How did today go?">' + esc(c.note || '') + '</textarea><button class="btn primary wide" type="submit">Save</button></form>', sh => {
      sh.querySelector('#ciF').onsubmit = async ev => { ev.preventDefault(); c.note = sh.querySelector('#ciN').value.trim(); await put('checkins', c); closeSheet(); bus.refresh(); };
    });
  };
  bindTaskActions(root);
  root.querySelectorAll('[data-add]').forEach(x => x.onclick = () => captureSheet(x.dataset.add));
  const r = root.querySelector('#tReview'); if (r) r.onclick = reviewSheet;
}
