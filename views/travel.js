/* Travel: trips with dates, flights/boat/seaplane legs, handover notes,
   a packing list copied from a template, and preparation tasks that land in Daily Command. */
import { esc, icon, today, addDays, daysBetween, dayLabel, timeLabel, uid, $, $$ } from '../js/util.js';
import { all, get, put, patch, db } from '../js/db.js';
import { openSheet, closeSheet, toast, confirmBox } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { upsertTaskFromSource } from '../js/tasks.js';
import { registerSource } from '../js/search.js';
import { taskRow, bindTaskActions } from './taskui.js';
import { copyList, openCount, packingTemplate } from './lists.js';

const LEG = { flight: 'Flight', boat: 'Boat', seaplane: 'Seaplane', car: 'Car / taxi', other: 'Other' };
export const PREP = [
  ['leave', 'Get leave approved', -30], ['docs', 'Check passport and visa dates', -30], ['book', 'Book flights', -30],
  ['transfer', 'Book boat / seaplane transfer', -7], ['handover', 'Hand over work', -3], ['pack', 'Pack', -1], ['backup', 'Back up Personal Hub', -1]
];

export function countdown(t) {
  const d = daysBetween(today(), t.depart);
  if (d > 1) return 'in ' + d + ' days';
  if (d === 1) return 'tomorrow';
  if (d === 0) return 'today';
  if (t.ret && today() <= t.ret) return 'away · back ' + dayLabel(t.ret);
  return 'done';
}
export async function nextTrip() {
  return (await all('trips')).filter(t => t.depart && (t.depart >= today() || (t.ret && t.ret >= today())) && daysBetween(today(), t.depart) <= 60)
    .sort((a, b) => a.depart < b.depart ? -1 : 1)[0] || null;
}

export async function renderTravel(root, sub) {
  if (sub) return renderTrip(root, sub);
  const trips = (await all('trips')).sort((a, b) => (a.depart || '') < (b.depart || '') ? -1 : 1);
  const cur = trips.filter(t => !t.depart || t.depart >= today() || (t.ret && t.ret >= today())), past = trips.filter(t => cur.indexOf(t) < 0).reverse();
  const row = t => '<a class="vrow" href="#/travel/' + t.id + '"><span class="sicon">' + icon('plane', 20) + '</span><span class="vt"><b>' + esc(t.title) + '</b><small>' + esc([t.dest, t.depart ? dayLabel(t.depart) + (t.ret ? ' → ' + dayLabel(t.ret) : '') : 'No date'].filter(Boolean).join(' · ')) + '</small></span>' +
    (t.depart ? '<span class="st ' + (cur.indexOf(t) >= 0 ? 'st-expiring' : '') + '">' + esc(countdown(t)) + '</span>' : '') + '</a>';
  root.innerHTML = '<header class="top"><a class="disc" href="#/apps" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b class="title">Travel</b></div><button class="disc" type="button" id="tNew" aria-label="New trip">' + icon('plus', 22) + '</button></header>' +
    '<section class="card"><h2>Coming up</h2>' + (cur.length ? cur.map(row).join('') : '<p class="empty">No trips planned. Tap + to add your next home leave.</p>') + '</section>' +
    (past.length ? '<section class="card"><h2>Past</h2>' + past.slice(0, 10).map(row).join('') + '</section>' : '') +
    '<button class="pick row card-link" type="button" id="tTpl"><span class="sicon">' + icon('tasks', 20) + '</span><span><b>Packing template</b><small>Edit the list each trip starts from</small></span>' + icon('chev', 18) + '</button>';
  $('#tNew', root).onclick = () => tripForm();
  $('#tTpl', root).onclick = async () => { const t = await packingTemplate(); location.hash = '#/lists/' + t.id; };
}

function tripForm(t) {
  t = t || { title: 'Home leave', dest: '', depart: '', ret: '', notes: '' };
  openSheet(t.id ? 'Edit trip' : 'New trip', '<form id="trF" autocomplete="off"><label class="lbl" for="trT">Trip</label><input class="field" id="trT" required value="' + esc(t.title) + '">' +
    '<label class="lbl" for="trD">Destination</label><input class="field" id="trD" value="' + esc(t.dest) + '">' +
    '<div class="grid2"><div><label class="lbl" for="trA">Leave</label><input class="field" type="date" id="trA" required value="' + esc(t.depart) + '"></div><div><label class="lbl" for="trB">Back</label><input class="field" type="date" id="trB" value="' + esc(t.ret) + '"></div></div>' +
    '<label class="lbl" for="trN">Notes</label><textarea class="field" id="trN" rows="2">' + esc(t.notes) + '</textarea>' +
    '<div class="row2 stick"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', sh => {
    sh.querySelector('[data-cancel]').onclick = closeSheet;
    $('#trF', sh).onsubmit = async e => {
      e.preventDefault();
      const v = { title: $('#trT', sh).value.trim(), dest: $('#trD', sh).value.trim(), depart: $('#trA', sh).value, ret: $('#trB', sh).value, notes: $('#trN', sh).value.trim() };
      if (v.ret && v.ret < v.depart) { toast('Return is before departure'); return; }
      const saved = await put('trips', Object.assign({}, t, v));
      closeSheet();
      if (t.id) bus.refresh(); else location.hash = '#/travel/' + saved.id;
    };
  });
}

async function tripTasks(id) {
  return (await db.tasks.where('src').equals('trip').toArray()).filter(x => !x.del && String(x.srcId).indexOf(id + ':') === 0)
    .sort((a, b) => (a.status === b.status ? (a.due < b.due ? -1 : 1) : a.status === 'open' ? -1 : 1));
}

async function renderTrip(root, id) {
  const t = await get('trips', id);
  if (!t) { root.innerHTML = '<header class="top"><a class="disc" href="#/travel" aria-label="Back">' + icon('back', 22) + '</a></header><p class="empty">That trip no longer exists.</p>'; return; }
  const legs = (t.legs || []).slice().sort((a, b) => ((a.date || '') + (a.time || '')) < ((b.date || '') + (b.time || '')) ? -1 : 1);
  const pack = t.packingId ? await get('lists', t.packingId) : null;
  const tasks = await tripTasks(id);
  let h = '<header class="top"><a class="disc" href="#/travel" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b>Trip</b></div><button class="disc" type="button" id="tEdit" aria-label="Edit trip">' + icon('edit', 20) + '</button></header>';
  h += '<section class="hero static"><p class="eyebrow">' + esc(t.dest || 'Trip') + '</p><h1>' + esc(t.title) + '</h1><div class="chips"><span class="chip light">' + icon('cal', 14) + esc(dayLabel(t.depart)) + (t.ret ? ' → ' + esc(dayLabel(t.ret)) : '') + '</span><span class="chip">' + esc(countdown(t)) + '</span></div></section>';
  h += '<section class="card"><h2>Flights and transfers<button class="more" type="button" id="lgAdd">+ Add</button></h2>' + (legs.length ? legs.map(l =>
    '<button class="pick row" type="button" data-leg="' + l.id + '"><span class="sicon">' + icon(l.kind === 'flight' ? 'plane' : l.kind === 'car' ? 'car' : 'send', 20) + '</span><span><b>' + esc((LEG[l.kind] || 'Leg') + (l.from || l.to ? ': ' + [l.from, l.to].filter(Boolean).join(' → ') : '')) + '</b><small>' + esc([l.date ? dayLabel(l.date) : '', l.time ? timeLabel(l.time) : '', l.ref].filter(Boolean).join(' · ')) + '</small></span></button>').join('') : '<p class="empty">Add your flight, boat or seaplane.</p>') + '</section>';
  h += '<section class="card"><h2>Packing</h2>' + (pack ? '<a class="pick row" href="#/lists/' + pack.id + '"><span class="sicon">' + icon('bag', 20) + '</span><span><b>' + esc(pack.name) + '</b><small>' + openCount(pack) + ' left to pack</small></span>' + icon('chev', 18) + '</a>' : '<button class="btn wide" type="button" id="pkNew">' + icon('bag', 18) + 'Create packing list from template</button>') + '</section>';
  h += '<section class="card"><h2>Before you go' + (tasks.length ? '' : '') + '</h2>' + (tasks.length ? tasks.map(taskRow).join('') : '') + '<button class="btn wide" type="button" id="prAdd">' + icon('plus', 18) + (tasks.length ? 'Add more preparation tasks' : 'Add preparation tasks') + '</button></section>';
  h += '<section class="card"><h2>Handover notes</h2><textarea class="field" id="hoN" rows="4" placeholder="Who covers what while you are away">' + esc(t.handover || '') + '</textarea></section>';
  if (t.notes) h += '<section class="card"><h2>Notes</h2><p class="ci-note">' + esc(t.notes) + '</p></section>';
  h += '<button class="btn danger wide" type="button" id="tDel">' + icon('trash', 18) + 'Delete trip</button>';
  root.innerHTML = h;
  bindTaskActions(root);
  $('#tEdit', root).onclick = () => tripForm(t);
  $('#lgAdd', root).onclick = () => legForm(t);
  $$('[data-leg]', root).forEach(b => b.onclick = () => legForm(t, b.dataset.leg));
  let hoT = null;
  $('#hoN', root).addEventListener('input', e => { clearTimeout(hoT); const v = e.target.value; hoT = setTimeout(() => patch('trips', id, { handover: v }), 500); });
  const pk = $('#pkNew', root); if (pk) pk.onclick = () => packingFrom(t);
  $('#prAdd', root).onclick = () => prepSheet(t, tasks);
  $('#tDel', root).onclick = async () => {
    if (!(await confirmBox('Delete this trip?', 'Its open preparation tasks are removed too. The packing list stays in Lists.', 'Delete', true))) return;
    await patch('trips', id, { del: 1 });
    for (const x of tasks) if (x.status === 'open') await patch('tasks', x.id, { del: 1 });
    location.hash = '#/travel'; toast('Trip deleted');
  };
}

function legForm(t, legId) {
  const l = legId ? (t.legs || []).find(x => x.id === legId) : { kind: 'flight', date: t.depart, time: '', from: '', to: '', ref: '', note: '' };
  openSheet(legId ? 'Edit leg' : 'Add flight or transfer', '<form id="lgF" autocomplete="off"><div class="seg" id="lgK" role="group" aria-label="Type">' + Object.keys(LEG).slice(0, 4).map(k => '<button type="button" data-v="' + k + '" aria-pressed="' + (l.kind === k) + '">' + LEG[k].split(' ')[0] + '</button>').join('') + '</div>' +
    '<div class="grid2"><div><label class="lbl" for="lgFr">From</label><input class="field" id="lgFr" value="' + esc(l.from) + '" placeholder="MLE"></div><div><label class="lbl" for="lgTo">To</label><input class="field" id="lgTo" value="' + esc(l.to) + '" placeholder="CMB"></div></div>' +
    '<div class="grid2"><div><label class="lbl" for="lgD">Date</label><input class="field" type="date" id="lgD" value="' + esc(l.date) + '"></div><div><label class="lbl" for="lgT">Time</label><input class="field" type="time" id="lgT" value="' + esc(l.time) + '"></div></div>' +
    '<label class="lbl" for="lgR">Flight no. / booking ref</label><input class="field mono" id="lgR" value="' + esc(l.ref) + '">' +
    '<label class="lbl" for="lgN">Note</label><input class="field" id="lgN" value="' + esc(l.note) + '" placeholder="Terminal, jetty, baggage…">' +
    '<div class="row2 stick">' + (legId ? '<button class="btn danger" type="button" id="lgDel">Delete</button>' : '<button class="btn" type="button" data-cancel>Cancel</button>') + '<button class="btn primary" type="submit">Save</button></div></form>', sh => {
    let kind = l.kind;
    $$('#lgK button', sh).forEach(b => b.onclick = () => { kind = b.dataset.v; $$('#lgK button', sh).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    const c = sh.querySelector('[data-cancel]'); if (c) c.onclick = closeSheet;
    const d = $('#lgDel', sh); if (d) d.onclick = async () => { await patch('trips', t.id, { legs: (t.legs || []).filter(x => x.id !== legId) }); closeSheet(); bus.refresh(); };
    $('#lgF', sh).onsubmit = async e => {
      e.preventDefault();
      const v = { id: legId || uid(), kind, from: $('#lgFr', sh).value.trim(), to: $('#lgTo', sh).value.trim(), date: $('#lgD', sh).value, time: $('#lgT', sh).value, ref: $('#lgR', sh).value.trim(), note: $('#lgN', sh).value.trim() };
      const legs = (t.legs || []).filter(x => x.id !== v.id).concat([v]);
      await patch('trips', t.id, { legs }); closeSheet(); bus.refresh();
    };
  });
}

async function packingFrom(t) {
  const tpls = (await all('lists')).filter(l => l.kind === 'template');
  if (!tpls.length) { await packingTemplate(); return packingFrom(t); }   // seeds the default template
  const make = async tpl => { const n = await copyList(tpl, 'Packing · ' + t.title + (t.depart ? ' ' + dayLabel(t.depart) : ''), { tripId: t.id }); await patch('trips', t.id, { packingId: n.id }); closeSheet(); toast('Packing list ready'); bus.refresh(); };
  if (tpls.length === 1) return make(tpls[0]);
  openSheet('Start from', tpls.map(l => '<button class="pick row" type="button" data-tpl="' + l.id + '"><span class="sicon">' + icon('bag', 20) + '</span><span><b>' + esc(l.name) + '</b><small>' + (l.items || []).length + ' items</small></span></button>').join(''), sh => {
    $$('[data-tpl]', sh).forEach(b => b.onclick = () => make(tpls.find(x => x.id === b.dataset.tpl)));
  });
}

function prepSheet(t, existing) {
  const have = {}; existing.forEach(x => { have[String(x.srcId).split(':')[1]] = 1; });
  const avail = PREP.filter(p => !have[p[0]]);
  if (!avail.length) { toast('All preparation tasks are already added'); return; }
  openSheet('Preparation tasks', '<p class="muted">Due dates count back from ' + esc(dayLabel(t.depart)) + '. They show in Tasks and on Home.</p>' +
    avail.map(p => '<label class="check"><input type="checkbox" data-p="' + p[0] + '" checked> ' + esc(p[1]) + ' <small class="muted">· ' + (-p[2]) + ' day' + (p[2] === -1 ? '' : 's') + ' before</small></label>').join('') +
    '<button class="btn primary wide" type="button" id="prGo">Add selected</button>', sh => {
    $('#prGo', sh).onclick = async () => {
      let n = 0;
      for (const b of $$('[data-p]', sh)) {
        if (!b.checked) continue; const p = PREP.find(x => x[0] === b.dataset.p);
        const due = addDays(t.depart, p[2]) < today() ? today() : addDays(t.depart, p[2]);
        await upsertTaskFromSource('trip', t.id + ':' + p[0], { title: p[1] + ' · ' + t.title, due, cat: 'Personal', tags: ['travel'] }, { update: false }); n++;
      }
      closeSheet(); toast(n + ' tasks added'); bus.refresh();
    };
  });
}

registerSource({ table: 'trips', label: 'Travel', icon: 'plane',
  title: r => r.title, sub: r => [r.dest, r.depart ? dayLabel(r.depart) : ''].filter(Boolean).join(' · '), href: r => '#/travel/' + r.id });
